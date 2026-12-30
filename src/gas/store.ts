import { assert, AppError, type State } from "../shared/model.js";
import {readRundown,type Plan} from "./rundown.js";
import { retainTimes, alignLateStart, fend, canReadGuests, fmt, nowMinute } from "../shared/rules.js";
import {
  applyCommand,
  requiredVersions,
  type Command,
} from "../server/commands.js";
import { reminderMinute, taskRecipients } from "../server/push-policy.js";
import { initialState, seed } from "./seed.js";

export const digest = (value: string): string =>
  Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    value,
    Utilities.Charset.UTF_8,
  )
    .map((n: number) => (n & 255).toString(16).padStart(2, "0"))
    .join("");
export const uuid = (): string => Utilities.getUuid();
export const token = (): string => (uuid() + uuid()).replace(/-/g, "");
export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
// 讀到 V14 留下的資料時補上新欄位。姓名用字統一為「資頤」，邀請與登入紀錄一併對應；
// 名單補上後來加入的人。已存在的人員、權限和紀錄都不更動。
export function migrate(raw: string): Envelope {
  const env = JSON.parse(raw.replace(/姿頤/g, "資頤")) as Envelope, s = env.state;
  const active=seed.activities.find(x=>x.id===s.current);
  if(active && !s.schedulePins?.[active.id] && s.started && !s.completed.includes(active.id) && s.actualStarts[active.id]!=null && fend(s,active)===s.actualStarts[active.id] && active.end>active.start)
    alignLateStart(seed,s,active,s.actualStarts[active.id],true);
  retainTimes(s,seed.activities);
  s.unitDone ??= {};
  s.tableNames ??= {};
  for (const p of seed.people)
    if (!s.people.some((x) => x.name === p.name)) s.people.push(clone(p));
  return env;
}
export interface Envelope {
  schema: 1;
  appId: string;
  mode: "production" | "training";
  state: State;
  personalCodes?: Record<string,string>;
  sessions: Record<
    string,
    { person: string; csrf: string; expires: number; source: string }
  >;
  invites: Record<
    string,
    {
      id: string;
      hash: string;
      person: string;
      expires: number;
      used: boolean;
      revoked: boolean;
      created_at: number;
      claim?: string;
    }
  >;
  receipts: Record<string, { digest: string; revision: number }>;
  uploads: Record<
    string,
    {
      person: string;
      resource: string;
      name: string;
      type: string;
      size: number;
      expected: number;
      // Missing on uploads begun before the 1 MiB transfer optimization.
      chunkSize?: number;
      expires: number;
      chunks: Record<string, { id: string; hash: string; size: number }>;
      committed?: boolean;
    }
  >;
  files: Record<
    string,
    { chunks: string[]; size: number; name: string; type: string }
  >;
}
export function newEnvelope(
  mode: "production" | "training" = "production",
): Envelope {
  return {
    schema: 1,
    appId: uuid(),
    mode,
    state: initialState(mode),
    sessions: {},
    invites: {},
    receipts: {},
    uploads: {},
    files: {},
  };
}
const props = () => PropertiesService.getScriptProperties();
interface LoginCommit {
  invite: string;
  key: string;
  session: Envelope["sessions"][string];
  log: State["logs"][number];
}
function cacheSnapshot(pointer: string, raw: string) {
  try {
    const cache = CacheService.getScriptCache();
    // At most 90 KB UTF-8. A small event needs one cache call instead of a
    // metadata lookup followed by a second chunk fetch; larger events still chunk.
    if (raw.length <= 30000) cache.put("head:" + pointer, raw, 300);
    else {
      const parts: Record<string, string> = {};
      for (let i = 0; i < raw.length; i += 20000)
        parts[pointer + ":" + i / 20000] = raw.slice(i, i + 20000);
      cache.putAll(parts, 300);
      cache.put("head:" + pointer, String(Object.keys(parts).length), 300);
    }
  } catch {}
}
export function locked<T>(fn: () => T): T {
  const lock = LockService.getScriptLock();
  assert(lock.tryLock(25000), 503, "目前有人正在儲存，請稍後重試。", "BUSY");
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

// One property is the commit point: an immutable Drive snapshot, optionally with
// a bounded durable login journal. Login bursts do not create one Drive file per
// person. Every business write folds the journal into the next snapshot and
// clears it in the SAME pointer replacement. Readers can never mix generations.
function loadPlan(){
 const sheet=readRundown(),plan:Plan|null=sheet.plan;
 const warning=sheet.at?"":(sheet.reason==="shape"?"試算表格式或時間有誤":"試算表讀取失敗")+(plan?"，沿用上次排程":"，使用內建排程");
 const version=parseInt(digest(JSON.stringify([plan,warning])).slice(0,12),16);
 return {version,warning,data:{...seed,activities:seed.activities.map(a=>({...a,...plan?.[a.id]}))}}
}
export class GasStore {
  env: Envelope;
  pointer: string;
  private logins: LoginCommit[] = [];
  constructor() {
    const head = props().getProperty("FAMILY_HEAD");
    assert(head, 503, "工作台尚未初始化，請聯絡主辦人。", "SETUP");
    const committed = head.startsWith("{") ? JSON.parse(head) : { file: head, logins: [] },
      pointer = committed.file;
    this.logins = committed.logins;
    this.pointer = pointer;
    let raw: string | null = null;
    try {
      const cache = CacheService.getScriptCache(),
        meta = cache.get("head:" + pointer);
      if (meta?.startsWith("{")) raw = meta;
      else if (meta) {
        const count = Number(meta),
          keys = Array.from({ length: count }, (_, i) => pointer + ":" + i),
          parts = cache.getAll(keys);
        if (keys.every((k) => typeof parts[k] === "string"))
          raw = keys.map((k) => parts[k]).join("");
      }
    } catch {}
    if (!raw) {
      raw = DriveApp.getFileById(pointer).getBlob().getDataAsString("UTF-8");
      cacheSnapshot(pointer, raw!);
    }
    this.env = migrate(raw!);
    assert(this.env.schema === 1, 500, "資料版本不相容。");
    for (const login of this.logins) this.applyLogin(login);
  }
  private applyLogin(login: LoginCommit) {
    const invite = this.env.invites[login.invite];
    assert(invite && !invite.used && !invite.revoked, 500, "登入紀錄與快照不一致。");
    invite.used = true;
    invite.claim = login.key;
    this.env.sessions[login.key] = login.session;
    this.env.state.logs.unshift(login.log);
    this.env.state.revision++;
  }
  get mode() {
    return this.env.mode;
  }
  read() {
    return clone(this.env.state);
  }
  actor(name: string) {
    const p = this.env.state.people.find((p) => p.name === name && !p.disabled);
    assert(p, 401, "帳號已停用或不存在。", "AUTH");
    return p;
  }
  audit(who: string, text: string, type: string, target = "") {
    this.env.state.logs.unshift({
      id: uuid(),
      who,
      text,
      type,
      target,
      time: fmt(nowMinute(this.env.state, this.mode)),
      at: new Date().toISOString(),
    });
  }
  save(changed = true) {
    if (changed) this.env.state.revision++;
    const now = Date.now();
    for (const [k, s] of Object.entries(this.env.sessions))
      if (s.expires < now) delete this.env.sessions[k];
    const raw = JSON.stringify(this.env),
      folder = DriveApp.getFolderById(
        props().getProperty("FAMILY_DATA_FOLDER"),
      );
    const file = folder.createFile(
      Utilities.newBlob(
        raw,
        "application/json",
        "state-" + Date.now() + "-" + uuid() + ".json",
      ),
    );
    // All state, credentials, receipts, and attachment references become visible together.
    props().setProperty("FAMILY_HEAD", file.getId());
    this.pointer = file.getId();
    this.logins = [];
    cacheSnapshot(this.pointer, raw);
  }
  authenticate(value: unknown) {
    assert(
      typeof value === "string" && /^[a-f0-9]{64}$/.test(value),
      401,
      "請使用個人邀請連結登入。",
      "AUTH",
    );
    const s = this.env.sessions[digest(value)];
    assert(
      s && s.expires > Date.now(),
      401,
      "登入已到期，請輸入個人代碼或使用新邀請。",
      "AUTH",
    );
    return { ...s, person: this.actor(s.person) };
  }
  private loadedPlan?: ReturnType<typeof loadPlan>;
  schedule(){return this.loadedPlan??=loadPlan()}
  snapshot(name: string) {
    const plan=this.schedule();
    const s = this.read(),
      p = this.actor(name);
    // 臨時交辦會廣播給所有人並顯示完成狀況，所以每個人都收得到內容。
    s.issues = s.issues.filter(
      (x) =>
        p.admin ||
        x.by === name ||
        x.assignee === name ||
        x.participants?.includes(name),
    );
    s.messages = s.messages.filter(
      (m) => !m.audience || m.audience.includes(name),
    );
    if (!canReadGuests(p)) s.guests = [];
    if (!p.admin) s.logs = [];
    s.people = s.people.map(
      ({ googleSub, email, ...publicPerson }) => publicPerson,
    );
    s.seen = { [name]: s.seen[name] || [] };
    s.versions = Object.fromEntries(
      Object.entries(s.versions).filter(
        ([k]) => !k.startsWith("guest:") || canReadGuests(p),
      ),
    );
    const { googleSub, email, ...me } = p;
    const times:Record<string,number>={};
    for(const t of [...seed.tasks,...s.extra]){
      if(t.scope==='每桌'||s.completed.includes(t.activity))continue;
      const extra=s.extra.find(x=>x.id===t.id);
      if(extra ? !extra.assignees.includes(name) : !taskRecipients(s,t).includes(name))continue;
      const minute=reminderMinute(s,t,plan.data);
      if(minute!==null)times[t.id]=minute;
    }
    return {
      state: s,
      dashboard: {times,alerts:[]},
      person: me,
      data: {
        activities: plan.data.activities,
        planVersion:plan.version,planWarning:plan.warning,
        tasks: seed.tasks,
        resources: seed.resources.map((r) => ({
          ...r,
          ...s.resourceEdits[r.id],
        })),
      },
      clock: nowMinute(s, this.mode),
      serverTime: new Date().toISOString(),
      mode: this.mode,
      appId: this.env.appId,
    };
  }
  command(name: string, c: Command) {
    const p = this.actor(name),
      key = digest(name + "\n" + c.id),
      hash = digest(
        JSON.stringify({
          type: c.type,
          target: c.target,
          data: c.data,
          expected: c.expected,
        }),
      ),
      receipt = this.env.receipts[key];
    if (receipt) {
      assert(
        receipt.digest === hash,
        409,
        "操作編號已用於不同內容。",
        "IDEMPOTENCY",
      );
      return { revision: receipt.revision, duplicate: true };
    }
    const plan=this.schedule();
    if(c.type.startsWith("activity.")&&c.expected.sheet!=null&&c.expected.sheet!==plan.version)
      assert(false,409,"試算表已更新，請重新核對時間。","CONFLICT");
    const original = this.env.state,
      s = clone(original),
      result = applyCommand(s, p, c, this.mode, new Date(), true,plan.data);
    if (!result.skipVersion)
      for (const key of requiredVersions(c))
        assert(
          c.expected[key] !== undefined &&
            c.expected[key] === (original.versions[key] || 0),
          409,
          "資料已被其他人更新。請檢查最新狀態後再提交。",
          "CONFLICT",
        );
    this.env.state = s;
    if (
      c.type === "people.update" &&
      s.people.find((p) => p.name === c.target)?.disabled
    )
      { this.revokeInternal(c.target); this.clearCode(c.target); }
    this.env.receipts[key] = { digest: hash, revision: s.revision + 1 };
    this.save();
    return { revision: s.revision, duplicate: false };
  }
  private clearCode(name:string) {
    const codes=this.env.personalCodes ??= {};
    for(const [key,owner] of Object.entries(codes)) if(owner===name)delete codes[key];
  }
  access(name:string,by:string,keep:string,op:"rotate"|"remove"|"others") {
    assert(name===by||this.actor(by).admin,403,"無權管理此人的登入。","FORBIDDEN");
    this.actor(name);
    let code:string|undefined;
    if(op!=="others"){
      this.clearCode(name);
      if(op==="rotate"){
        code=digest(token()).slice(0,24);
        this.env.personalCodes![digest(code)]=name;
      }
    }
    for(const [k,s] of Object.entries(this.env.sessions))
      if(k!==keep&&s.person===name&&(op==="others"||s.source==="personal"))delete this.env.sessions[k];
    this.audit(by,({rotate:"重設個人代碼",remove:"停用個人代碼",others:"登出其他裝置"})[op]+" · "+name,"access."+op,name);
    this.save();
    return code?{ok:true,code}:{ok:true};
  }
  personal(value:string,credential:string,remember:boolean) {
    const name=this.env.personalCodes?.[digest(value)];
    assert(name,401,"個人代碼無效，請確認或向管理者取得新代碼。","AUTH");
    this.actor(name);
    const key=digest(credential);
    assert(!this.env.sessions[key],409,"請再試一次。");
    this.env.sessions[key]={person:name,csrf:token(),expires:Date.now()+(remember?720:72)*3600000,source:"personal"};
    this.audit(name,"使用個人代碼登入","auth.personal",name);
    this.save();
  }
  revokeInternal(name: string) {
    for (const i of Object.values(this.env.invites))
      if (i.person === name) i.revoked = true;
    for (const [k, s] of Object.entries(this.env.sessions))
      if (s.person === name) delete this.env.sessions[k];
  }
  invite(name: string, by: string) {
    assert(this.actor(by).admin, 403, "無權核發邀請。");
    this.actor(name);
    this.revokeInternal(name);
    const value = token(),
      id = uuid(),
      expires = Date.now() + 72 * 3600000;
    this.env.invites[id] = {
      id,
      hash: digest(value),
      person: name,
      expires,
      used: false,
      revoked: false,
      created_at: Date.now(),
    };
    this.audit(by, "核發個人邀請：" + name, "invite.issue", name);
    this.save();
    return { value, id, expires };
  }
  revoke(name: string, by: string) {
    assert(this.actor(by).admin, 403, "無權撤銷邀請。");
    this.revokeInternal(name);
    this.audit(by, "撤銷個人邀請及登入：" + name, "invite.revoke", name);
    this.save();
    return { ok: true };
  }
  redeem(value: string, credential: string) {
    assert(
      /^[a-f0-9]{64}$/.test(value) && /^[a-f0-9]{64}$/.test(credential),
      401,
      "邀請格式不正確。",
      "INVITE",
    );
    const i = Object.values(this.env.invites).find(
      (i) => i.hash === digest(value),
    );
    assert(
      i && !i.revoked && i.expires > Date.now(),
      401,
      "邀請無效、已到期或已撤銷。",
      "INVITE",
    );
    this.actor(i.person);
    const key = digest(credential);
    if (i.used) {
      assert(
        i.claim === key && this.env.sessions[key]?.expires > Date.now(),
        401,
        "邀請已被使用，請向主辦人取得新邀請。",
        "INVITE",
      );
      return { ok: true };
    }
    const login: LoginCommit = {
      invite: i.id,
      key,
      session: {
        person: i.person,
        csrf: token(),
        expires: Date.now() + 72 * 3600000,
        source: "invite:" + i.id,
      },
      log: {
        id: uuid(), who: i.person, text: "使用個人邀請登入", type: "auth.invite",
        target: i.person, time: fmt(nowMinute(this.env.state, this.mode)),
        at: new Date().toISOString(),
      },
    };
    this.applyLogin(login);
    this.logins.push(login);
    // ASCII serialization makes the byte bound exact, below Google's 9 KB/value.
    const head = JSON.stringify({ file: this.pointer, logins: this.logins })
      .replace(/[^\x00-\x7f]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
    if (head.length <= 8000) props().setProperty("FAMILY_HEAD", head);
    else this.save(false); // Bounded fallback; the login already advanced revision.
    return { ok: true };
  }
  inviteList() {
    return Object.values(this.env.invites)
      .map(({ hash, claim, ...i }) => i)
      .sort((a, b) => b.created_at - a.created_at);
  }
}

export function initialize() {
  return locked(() => {
    const p = props();
    if (p.getProperty("FAMILY_HEAD")) return { alreadyInitialized: true };
    const root = DriveApp.createFolder("王周府家宴・GAS 私人資料"),
      data = root.createFolder("交易快照"),
      files = root.createFolder("附件分塊"),
      backups = root.createFolder("備份");
    p.setProperties({
      FAMILY_ROOT: root.getId(),
      FAMILY_DATA_FOLDER: data.getId(),
      FAMILY_FILES_FOLDER: files.getId(),
      FAMILY_BACKUP_FOLDER: backups.getId(),
    });
    const env = newEnvelope(),
      file = data.createFile(
        Utilities.newBlob(
          JSON.stringify(env),
          "application/json",
          "initial-state.json",
        ),
      );
    p.setProperty("FAMILY_HEAD", file.getId());
    return { alreadyInitialized: false };
  });
}
