import {signalLabel,type Signal} from './probe-signals.js';
import { randomUUID, randomBytes } from 'node:crypto';
import * as webpush from 'web-push';
import { z } from 'zod';
import type { Express, RequestHandler } from 'express';
import { Store, hash } from './store.js';
import { assert } from '../shared/model.js';
import { seed } from './seed.js';
import { reminderMinute, taskRecipients, commandIntents, reminderIntents, intentValid, targetVisible, pushLabels, type PushIntent } from './push-policy.js';

export interface PushConfig { publicKey: string; privateKey: string; subject: string; origin: string; isolated: true; displayTitle?: string; signals?:(now:number)=>Signal[] }
export type PushSender = (subscription: webpush.PushSubscription, payload: string, options: webpush.RequestOptions) => Promise<unknown>;
const registrationSchema = z.object({
  subscription: z.object({endpoint: z.string().url().max(2500), keys: z.object({p256dh: z.string().max(100), auth: z.string().max(30)}).strict(), expirationTime: z.number().nullable().optional()}).strict(),
  platform: z.enum(['iPhone', 'iPad', 'Android', 'Desktop', 'Other']),
  deviceToken: z.string().min(40).max(100).optional(),
}).strict();
export function validateSubscription(s: webpush.PushSubscription) {
  const url = new URL(s.endpoint), host = url.hostname;
  // Only actual browser push services: never turn a subscription into an SSRF proxy.
  assert(url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash &&
    (host === 'fcm.googleapis.com' || host === 'updates.push.services.mozilla.com' || host === 'web.push.apple.com' ||
      host.endsWith('.push.apple.com')), 422, '不支援這個瀏覽器推播服務。');
  const key = Buffer.from(s.keys.p256dh, 'base64url'), auth = Buffer.from(s.keys.auth, 'base64url');
  assert(/^[A-Za-z0-9_-]+={0,2}$/.test(s.keys.p256dh) && key.length === 65 && key[0] === 4 &&
    /^[A-Za-z0-9_-]+={0,2}$/.test(s.keys.auth) && auth.length === 16, 422, '裝置通知資料不完整，請重新啟用。');
}

export class PushService {
  readonly runId: string;
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private stopped = false;
  lastTick = 0;
  lastError = '';
  constructor(readonly store: Store, readonly config: PushConfig,
    private sender: PushSender = (s, p, o) => webpush.sendNotification(s, p, o), private clock = Date.now) {
    assert(config.isolated === true, 500, '推播仍在隔離驗收，禁止直接啟用於正式資料。');
    assert(/^https:\/\//.test(config.origin) || /^http:\/\/(127\.0\.0\.1|localhost):/.test(config.origin), 500, '推播來源必須使用 HTTPS。');
    store.db.exec(`
      CREATE TABLE IF NOT EXISTS push_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS push_devices (
        id TEXT PRIMARY KEY, endpoint_hash TEXT UNIQUE NOT NULL, subscription TEXT NOT NULL,
        token_hash TEXT NOT NULL, person TEXT NOT NULL, session_hash TEXT NOT NULL,
        platform TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL,
        enabled_at INTEGER NOT NULL, last_error TEXT NOT NULL DEFAULT '', confirmed_at INTEGER,
        confirmation TEXT
      );
      CREATE TABLE IF NOT EXISTS push_events (
        id TEXT PRIMARY KEY, intent TEXT NOT NULL, person TEXT NOT NULL, created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS push_deliveries (
        event_id TEXT NOT NULL REFERENCES push_events(id), device_id TEXT NOT NULL REFERENCES push_devices(id),
        status TEXT NOT NULL, due_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
        lease TEXT, lease_until INTEGER, accepted_at INTEGER, opened_at INTEGER,
        last_error TEXT NOT NULL DEFAULT '', PRIMARY KEY(event_id,device_id)
      );
      CREATE INDEX IF NOT EXISTS push_due ON push_deliveries(status,due_at);
      CREATE TABLE IF NOT EXISTS push_install_links (
        hash TEXT PRIMARY KEY, parent_session TEXT NOT NULL, expires INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS push_confirmations (
        event_id TEXT NOT NULL, device_id TEXT NOT NULL, scenario TEXT NOT NULL,
        os_version TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(event_id,device_id,scenario)
      );
    `);
    store.db.prepare('INSERT OR IGNORE INTO push_meta(key,value) VALUES(?,?)').run('run', randomUUID());
    this.runId = String(store.db.prepare('SELECT value FROM push_meta WHERE key=?').get('run')!.value);
    if(config.signals)store.db.exec('CREATE TABLE IF NOT EXISTS probe_links(device TEXT PRIMARY KEY, session TEXT NOT NULL, since INTEGER NOT NULL, until INTEGER NOT NULL)');
    const previousOrigin = store.db.prepare('SELECT value FROM push_meta WHERE key=?').get('origin');
    assert(!previousOrigin || previousOrigin.value === config.origin, 500, '推播來源已改變；請建立新的隔離資料夾，不能混用裝置訂閱。');
    store.db.prepare('INSERT OR IGNORE INTO push_meta(key,value) VALUES(?,?)').run('origin', config.origin);
    // This hook runs INSIDE the existing command transaction. Never enqueue a
    // rejected command, and never acknowledge a command before its outbox is durable.
    store.commandEffect = (before, after, c, by) => {
      if (c.type === 'people.update') store.db.prepare("UPDATE push_devices SET active=0,last_error='ROLE_CHANGED' WHERE person=?").run(c.target);
      for (const intent of commandIntents(before, after, c, by, this.clock())) this.enqueue(intent);
      this.reconcile();
    };
  }
  private enqueue(intent: PushIntent, onlyDevice?: string) {
    const id = hash(this.runId + ':' + intent.key);
    this.store.db.prepare('INSERT OR IGNORE INTO push_events(id,intent,person,created_at) VALUES(?,?,?,?)')
      .run(id, JSON.stringify(intent), intent.person, this.clock());
    const devices = this.store.db.prepare('SELECT id FROM push_devices WHERE person=? AND active=1').all(intent.person);
    for (const d of devices) if (!onlyDevice || d.id === onlyDevice) this.store.db.prepare(
      'INSERT OR IGNORE INTO push_deliveries(event_id,device_id,status,due_at) VALUES(?,?,?,?)')
      .run(id, d.id, 'queued', intent.dueAt);
    if (intent.kind === 'reminder') for (const d of devices) this.store.db.prepare(
      "UPDATE push_deliveries SET status='queued',due_at=?,attempts=0,last_error='' WHERE event_id=? AND device_id=? AND status='cancelled'")
      .run(intent.dueAt, id, d.id);
    return id;
  }
  register(sessionValue: string, input: unknown) {
    const d = registrationSchema.parse(input), session = this.store.authenticate(sessionValue);
    validateSubscription(d.subscription);
    return this.store.transaction(() => {
      const previous = this.store.db.prepare('SELECT * FROM push_devices WHERE endpoint_hash=?').get(hash(d.subscription.endpoint));
      assert(!previous || previous.session_hash === hash(sessionValue) ||
        d.deviceToken && hash(d.deviceToken) === previous.token_hash, 409, '此裝置已綁定其他登入，請從原裝置重新啟用。');
      const id = previous ? String(previous.id) : randomUUID(), deviceToken = randomBytes(32).toString('base64url');
      if (previous && (previous.person !== session.person.name || previous.session_hash !== hash(sessionValue))) this.store.db.prepare("UPDATE push_deliveries SET status='cancelled',last_error='DEVICE_REBOUND' WHERE device_id=? AND status IN ('queued','retry','sending')").run(id);
      this.store.db.prepare(`INSERT INTO push_devices(id,endpoint_hash,subscription,token_hash,person,session_hash,platform,created_at,enabled_at)
        VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(endpoint_hash) DO UPDATE SET subscription=excluded.subscription,
        token_hash=excluded.token_hash,person=excluded.person,session_hash=excluded.session_hash,platform=excluded.platform,
        active=1,enabled_at=excluded.enabled_at,last_error='',confirmed_at=NULL,confirmation=NULL`)
        .run(id, hash(d.subscription.endpoint), JSON.stringify(d.subscription), hash(deviceToken), session.person.name,
          hash(sessionValue), d.platform, this.clock(), this.clock());
      this.reconcile();
      return {id, deviceToken, runId: this.runId};
    });
  }
  private ownDevice(sessionValue: string, deviceId: string) {
    const session = this.store.authenticate(sessionValue);
    const d = this.store.db.prepare('SELECT * FROM push_devices WHERE id=? AND person=? AND session_hash=?').get(deviceId, session.person.name, hash(sessionValue));
    assert(d, 404, '找不到此登入綁定的裝置。');
    return d;
  }
  installLink(sessionValue: string) {
    this.store.authenticate(sessionValue);
    const code = 'install_' + randomBytes(32).toString('base64url');
    this.store.transaction(() => {
      this.store.db.prepare('DELETE FROM push_install_links WHERE parent_session=? OR expires<?').run(hash(sessionValue), this.clock());
      this.store.db.prepare('INSERT INTO push_install_links(hash,parent_session,expires) VALUES(?,?,?)').run(hash(code), hash(sessionValue), this.clock() + 600000);
    });
    return {url: this.config.origin + '/#invite=' + code};
  }
  redeemInstall(code: string) {
    return this.store.transaction(() => {
      const link = this.store.db.prepare('SELECT parent_session FROM push_install_links WHERE hash=? AND expires>? AND used=0').get(hash(code), this.clock());
      assert(link, 401, '安裝接續連結已失效，請由原登入重新取得。');
      const parent = this.store.db.prepare('SELECT person,source,expires FROM sessions WHERE hash=? AND expires>?').get(link.parent_session, this.clock());
      assert(parent, 401, '原登入已失效，請使用新的個人邀請。');
      this.store.actor(this.store.read(), String(parent.person));
      this.store.db.prepare('UPDATE push_install_links SET used=1 WHERE hash=?').run(hash(code));
      const session = this.store.session(String(parent.person), String(parent.source));
      session.expires = Math.min(session.expires, Number(parent.expires));
      this.store.db.prepare('UPDATE sessions SET expires=? WHERE hash=?').run(session.expires, hash(session.value));
      return session;
    });
  }
  linkProbe(sessionValue:string,input:unknown){
    assert(this.config.signals,404,'測試未開放');
    const {deviceId,enabled}=z.object({deviceId:z.string().uuid(),enabled:z.boolean()}).strict().parse(input);
    const d=this.ownDevice(sessionValue,deviceId);
    assert(d.active&&['iPhone 測試員','Android 測試員'].includes(String(d.person)),403,'僅供已啟用的測試手機使用');
    const now=this.clock(),until=enabled?now+30*60000:0;
    this.store.db.prepare('INSERT OR REPLACE INTO probe_links VALUES(?,?,?,?)').run(deviceId,d.session_hash,now,until);
    return {until};
  }
  private linkUntil(id:string){
    if(!this.config.signals)return 0;
    return Number(this.store.db.prepare('SELECT l.until FROM probe_links l JOIN push_devices d ON d.id=l.device AND d.session_hash=l.session WHERE d.active=1 AND l.device=?').get(id)?.until||0);
  }
  private syncProbe(now:number){
    if(!this.config.signals)return;
    const links=this.store.db.prepare('SELECT d.id,d.person,d.enabled_at,l.since,l.until FROM probe_links l JOIN push_devices d ON d.id=l.device AND d.session_hash=l.session WHERE d.active=1 AND l.until>?').all(now);
    if(!links.length)return;
    const signals=this.config.signals(now);
    for(const l of links)for(const e of signals){
      if(e.at<Math.max(Number(l.since),Number(l.enabled_at))||e.until<=now)continue;
      this.enqueue({key:'signal:'+e.nonce+':'+l.id,person:String(l.person),kind:'test',version:e.kind,target:String(l.id),
        dueAt:e.at,expiresAt:Math.min(e.until,Number(l.until))},String(l.id));
    }
  }
  private stillLinked(intent:PushIntent,now:number){
    if(!intent.key.startsWith('signal:'))return true;
    return this.linkUntil(intent.target)>now&&!!this.config.signals?.(now).some(s=>
      intent.key==='signal:'+s.nonce+':'+intent.target&&s.kind===intent.version&&s.until>now);
  }
  disable(sessionValue: string, id: string) {
    this.ownDevice(sessionValue, id);
    if(this.config.signals)this.store.db.prepare("DELETE FROM probe_links WHERE device=?").run(id);
    this.store.db.prepare('UPDATE push_devices SET active=0,last_error=? WHERE id=?').run('USER_DISABLED', id);
    this.store.db.prepare("UPDATE push_deliveries SET status='cancelled',last_error='USER_DISABLED' WHERE device_id=? AND status IN ('queued','retry','sending')").run(id);
  }
  test(sessionValue: string, input: unknown) {
    const d = z.object({deviceId: z.string().uuid(), requestId: z.string().uuid(), delaySeconds: z.number().int().min(30).max(120).default(45)}).strict().parse(input);
    const device = this.ownDevice(sessionValue, d.deviceId);
    assert(device.active, 409, '請先啟用此裝置通知。');
    const now = this.clock(), key = 'test:' + d.deviceId + ':' + d.requestId;
    const existing = this.store.db.prepare('SELECT id FROM push_events WHERE id=?').get(hash(this.runId + ':' + key));
    if (existing) return {id: String(existing.id), duplicate: true};
    const recent = this.store.db.prepare('SELECT e.id FROM push_events e JOIN push_deliveries d ON d.event_id=e.id WHERE d.device_id=? AND e.created_at>? AND json_extract(e.intent,\'$.kind\')=?').get(d.deviceId, now - 30000, 'test');
    assert(!recent, 429, '測試通知已排程，請等候 30 秒再試。');
    const intent: PushIntent = {key, person: String(device.person), kind: 'test', target: d.deviceId,
      version: '1', dueAt: now + d.delaySeconds * 1000, expiresAt: now + 5 * 60000};
    const id = this.store.transaction(() => this.enqueue(intent, d.deviceId));
    return {id, dueAt: intent.dueAt, duplicate: false};
  }
  confirmTest(sessionValue: string, input: unknown) {
    const d = z.object({deviceId: z.string().uuid(), eventId: z.string().regex(/^[a-f0-9]{64}$/),
      scenario: z.enum(['locked', 'other-app']), osVersion: z.string().trim().min(1).max(80),
      observed: z.literal(true)}).strict().parse(input);
    const device=this.ownDevice(sessionValue, d.deviceId);
    const sent = this.store.db.prepare("SELECT e.intent FROM push_deliveries d JOIN push_events e ON e.id=d.event_id WHERE d.device_id=? AND d.event_id=? AND d.status='accepted' AND e.person=? AND e.created_at>=?").get(d.deviceId, d.eventId,device.person,device.enabled_at);
    assert(sent && JSON.parse(String(sent.intent)).kind === 'test', 409, '此測試尚未獲推播服務接受，不能標記驗收。');
    const confirmation = {scenario: d.scenario, osVersion: d.osVersion, eventId: d.eventId, source: 'user-attestation', at: this.clock()};
    this.store.db.prepare('UPDATE push_devices SET confirmed_at=?,confirmation=? WHERE id=?').run(this.clock(), JSON.stringify(confirmation), d.deviceId);
    this.store.db.prepare('INSERT OR REPLACE INTO push_confirmations(event_id,device_id,scenario,os_version,at) VALUES(?,?,?,?,?)')
      .run(d.eventId,d.deviceId,d.scenario,d.osVersion,this.clock());
    return {ok: true, confirmation};
  }
  resolve(sessionValue: string, eventId: string) {
    const session = this.store.authenticate(sessionValue);
    const row = this.store.db.prepare('SELECT intent FROM push_events WHERE id=? AND person=?').get(eventId, session.person.name);
    assert(row, 404, '此通知不屬於目前登入身分。');
    const intent: PushIntent = JSON.parse(String(row.intent));
    assert(targetVisible(this.store.read(), intent, session.person.name), 403, '你目前沒有權限查看這項通知。');
    return {kind: intent.kind, target: intent.target, runId: this.runId,...(intent.key.startsWith('signal:')?{label:signalLabel(intent.version)}:{})};
  }
  opened(sessionValue: string, eventId: string) {
    this.resolve(sessionValue, eventId);
    this.store.db.prepare('UPDATE push_deliveries SET opened_at=? WHERE event_id=? AND device_id IN (SELECT id FROM push_devices WHERE session_hash=?)')
      .run(this.clock(), eventId, hash(sessionValue));
  }
  status(sessionValue: string, all = false) {
    const session = this.store.authenticate(sessionValue);
    assert(!all || session.person.admin, 403, '僅管理者可查看全場通知狀態。');
    const devices = this.store.db.prepare(`SELECT id,person,platform,active,enabled_at,confirmed_at,confirmation,last_error FROM push_devices ${all ? '' : 'WHERE session_hash=?'}`)
      .all(...(all ? [] : [hash(sessionValue)]));
    const statuses = devices.map(d => ({...d,...(this.config.signals?{linkedUntil:this.linkUntil(String(d.id))}:{}), confirmation: d.confirmation ? JSON.parse(String(d.confirmation)) : null,
      confirmations: this.store.db.prepare('SELECT c.event_id,c.scenario,c.os_version,c.at FROM push_confirmations c JOIN push_events e ON e.id=c.event_id WHERE c.device_id=? AND e.person=? ORDER BY c.at DESC').all(d.id,d.person),
      tests: this.store.db.prepare("SELECT d.event_id,d.status,d.accepted_at,d.opened_at FROM push_deliveries d JOIN push_events e ON e.id=d.event_id WHERE d.device_id=? AND e.person=? AND e.created_at>=? AND json_extract(e.intent,'$.kind')='test' ORDER BY e.created_at DESC LIMIT 5").all(d.id,d.person,d.enabled_at),
      recent: this.store.db.prepare('SELECT d.event_id,d.status,d.attempts,d.accepted_at,d.opened_at,d.last_error FROM push_deliveries d JOIN push_events e ON e.id=d.event_id WHERE d.device_id=? AND e.person=? ORDER BY e.created_at DESC LIMIT 6').all(d.id,d.person)}));
    return {runId: this.runId, isolated: true, publicKey: this.config.publicKey, devices: statuses,
      worker: {lastTick: this.lastTick, lastError: this.lastError}};
  }
  dashboard(snapshot: ReturnType<Store['snapshot']>) {
    const {state:s,person:{name}}=snapshot, now=this.clock();
    const times:Record<string,number>={};
    for(const t of [...seed.tasks,...s.extra]){
      if(t.scope==='每桌'||s.completed.includes(t.activity))continue;
      const extra=s.extra.find(x=>x.id===t.id);
      if(extra ? !extra.assignees.includes(name) : !taskRecipients(s,t).includes(name))continue;
      const minute=reminderMinute(s,t);
      if(minute!==null)times[t.id]=minute;
    }
    const alerts=this.store.db.prepare(`SELECT id,intent FROM push_events WHERE person=? AND created_at>=?
      ORDER BY created_at DESC,rowid DESC LIMIT 100`).all(name,now-3600000).flatMap(row=>{
      const i:PushIntent=JSON.parse(String(row.intent));
      if(i.kind==='test'||i.kind==='reminder'||!intentValid(s,i,now)||!targetVisible(s,i,name))return [];
      return [{id:String(row.id),kind:i.kind,label:pushLabels[i.kind],expires:i.expiresAt}];
    });
    return {times,alerts};
  }
  reconcile() {
    const state = this.store.read(), now = this.clock();
    this.store.db.prepare(`UPDATE push_devices SET active=0,last_error='SESSION_REVOKED' WHERE active=1 AND
      session_hash NOT IN (SELECT hash FROM sessions WHERE expires>?)`).run(now);
    for (const p of state.people.filter(p => p.disabled)) this.store.db.prepare("UPDATE push_devices SET active=0,last_error='PERSON_DISABLED' WHERE person=?").run(p.name);
    for (const intent of reminderIntents(state, now)) this.enqueue(intent);
    this.syncProbe(now);
    const rows = this.store.db.prepare("SELECT d.event_id,d.device_id,e.intent,x.active,x.person FROM push_deliveries d JOIN push_events e ON e.id=d.event_id JOIN push_devices x ON x.id=d.device_id WHERE d.status IN ('queued','retry','sending')").all();
    for (const row of rows) {
      const i: PushIntent = JSON.parse(String(row.intent));
      if (!row.active || row.person !== i.person || !this.stillLinked(i,now) || !intentValid(state, i, now))
        this.store.db.prepare("UPDATE push_deliveries SET status='cancelled',last_error='NO_LONGER_VALID',lease=NULL WHERE event_id=? AND device_id=?").run(row.event_id, row.device_id);
    }
  }
  async tick() {
    if (this.running || this.stopped) return;
    this.running = true;
    try {
      this.store.transaction(() => this.reconcile());
      const now = this.clock();
      const jobs = this.store.transaction(() => {
        this.store.db.prepare("UPDATE push_deliveries SET status='retry',lease=NULL WHERE status='sending' AND lease_until<?").run(now);
        const rows = this.store.db.prepare(`SELECT d.event_id,d.device_id,e.intent,x.subscription,x.person,x.session_hash FROM push_deliveries d
          JOIN push_events e ON e.id=d.event_id JOIN push_devices x ON x.id=d.device_id
          WHERE d.status IN ('queued','retry') AND d.due_at<=? AND x.active=1 ORDER BY d.due_at LIMIT 18`).all(now);
        return rows.map(row => {
          const lease = randomUUID();
          this.store.db.prepare("UPDATE push_deliveries SET status='sending',lease=?,lease_until=?,attempts=attempts+1 WHERE event_id=? AND device_id=?")
            .run(lease, now + 30000, row.event_id, row.device_id);
          return {intent: String(row.intent), subscription: String(row.subscription),
            event_id: String(row.event_id), device_id: String(row.device_id), lease};
        });
      });
      for (let start = 0; start < jobs.length; start += 6) await Promise.all(jobs.slice(start, start + 6).map(async job => {
        const i: PushIntent = JSON.parse(String(job.intent));
        // Recheck immediately before network delivery; leases never confer access.
        const current = this.store.db.prepare("SELECT d.status,x.active,x.person FROM push_deliveries d JOIN push_devices x ON x.id=d.device_id JOIN sessions s ON s.hash=x.session_hash WHERE d.event_id=? AND d.device_id=? AND d.lease=? AND s.expires>?")
          .get(job.event_id, job.device_id, job.lease, this.clock());
        if (!current || !current.active || current.person !== i.person || current.status !== 'sending' || !this.stillLinked(i,this.clock()) || !intentValid(this.store.read(), i, this.clock())) {
          this.store.db.prepare("UPDATE push_deliveries SET status='cancelled',lease=NULL,last_error='NO_LONGER_VALID' WHERE event_id=? AND device_id=? AND lease=?").run(job.event_id, job.device_id, job.lease); return;
        }
        const payload = JSON.stringify({id: job.event_id, runId: this.runId, kind: i.kind,
          title: this.config.displayTitle || '王周府・家宴｜推播測試', body: i.key.startsWith('signal:')?'演練 · '+signalLabel(i.version)+'，點此核對收件。':pushLabels[i.kind] + '，請開啟工作台查看。',
          url: '/#push=' + job.event_id, expiresAt: i.expiresAt});
        try {
          await this.sender(JSON.parse(String(job.subscription)), payload, {
            TTL: Math.max(1, Math.min(3600, Math.floor((i.expiresAt - this.clock()) / 1000))),
            urgency: i.kind === 'urgent' || i.kind === 'test' ? 'high' : 'normal',
            topic: String(job.event_id).slice(0, 32), timeout: 10000,
            vapidDetails: {subject: this.config.subject, publicKey: this.config.publicKey, privateKey: this.config.privateKey},
          });
          // Accepted by the service is NOT proof that the phone displayed it.
          this.store.db.prepare("UPDATE push_deliveries SET status='accepted',accepted_at=?,lease=NULL,last_error='' WHERE event_id=? AND device_id=? AND lease=?")
            .run(this.clock(), job.event_id, job.device_id, job.lease);
        } catch (e) {
          const status = Number((e as {statusCode?: number}).statusCode || 0);
          const dead = status === 404 || status === 410;
          const permanent = dead || status === 400 || status === 401 || status === 403;
          const attempts = Number(this.store.db.prepare('SELECT attempts FROM push_deliveries WHERE event_id=? AND device_id=?').get(job.event_id, job.device_id)!.attempts);
          const error = status ? 'PUSH_HTTP_' + status : 'PUSH_NETWORK';
          this.store.db.prepare("UPDATE push_deliveries SET status=?,due_at=?,lease=NULL,last_error=? WHERE event_id=? AND device_id=? AND lease=?")
            .run(permanent || attempts >= 5 ? 'failed' : 'retry', this.clock() + Math.min(120000, 5000 * 2 ** attempts), error, job.event_id, job.device_id, job.lease);
          if (dead) this.store.db.prepare('UPDATE push_devices SET active=0,last_error=? WHERE id=?').run('SUBSCRIPTION_EXPIRED', job.device_id);
        }
      }));
      this.lastTick = this.clock(); this.lastError = '';
    } catch { this.lastError = 'PUSH_WORKER_FAILED'; }
    finally { this.running = false; }
  }
  start() { this.stopped = false; void this.tick(); this.timer = setInterval(() => void this.tick(), 5000); this.timer.unref(); }
  stop() { this.stopped = true; if (this.timer) clearInterval(this.timer); }
}

export function installPushRoutes(app: Express, push: PushService, auth: RequestHandler, admin: RequestHandler) {
  const credential = (req: {cookies: Record<string, string>}) => req.cookies.family_session;
  app.get('/api/push/status', auth, (req, res) => res.json(push.status(credential(req))));
  app.get('/api/push/admin', auth, admin, (req, res) => res.json(push.status(credential(req), true)));
  app.post('/api/push/subscribe', auth, (req, res) => res.json(push.register(credential(req), req.body)));
  app.post('/api/push/install-link', auth, (req, res) => res.json(push.installLink(credential(req))));
  app.post('/api/push/disable', auth, (req, res) => {push.disable(credential(req), z.object({deviceId: z.string().uuid()}).strict().parse(req.body).deviceId); res.json({ok: true});});
  app.post('/api/push/test', auth, (req, res) => res.json(push.test(credential(req), req.body)));
  app.post('/api/push/confirm-test', auth, (req, res) => res.json(push.confirmTest(credential(req), req.body)));
  app.get('/api/push/open/:id', auth, (req, res) => res.json(push.resolve(credential(req), z.string().regex(/^[a-f0-9]{64}$/).parse(req.params.id))));
  app.post('/api/push/opened', auth, (req, res) => {push.opened(credential(req), z.object({id: z.string().regex(/^[a-f0-9]{64}$/)}).strict().parse(req.body).id); res.json({ok: true});});
}
