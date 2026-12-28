import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { assert, AppError, type Person, type State } from '../shared/model.js';
import { canReadGuests, fmt, nowMinute } from '../shared/rules.js';
import { initialState, seed } from './seed.js';
import { applyCommand, requiredVersions, type Command } from './commands.js';

export const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
export const token=()=>randomBytes(32).toString('base64url');
export class Store {
  db:DatabaseSync;
  commandEffect?: (before:State,after:State,command:Command,actor:string)=>void;
  constructor(public directory:string,public mode:'training'|'production'){
    mkdirSync(directory,{recursive:true,mode:0o700});mkdirSync(join(directory,'files'),{recursive:true,mode:0o700});
    this.db=new DatabaseSync(join(directory,'event.sqlite'));
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
    this.db.exec(readFileSync(resolve('src/server/schema.sql'),'utf8'));
    this.db.prepare('INSERT OR IGNORE INTO app_state(id,mode,version,payload) VALUES(1,?,0,?)').run(mode,JSON.stringify(initialState(mode)));
    const row=this.db.prepare('SELECT mode FROM app_state WHERE id=1').get();
    assert(row?.mode===mode,500,'資料庫模式不符。正式與演練環境必須使用不同 DATA_DIR。');
  }
  close(){this.db.close();}
  read():State{return JSON.parse(this.db.prepare('SELECT payload FROM app_state WHERE id=1').get()!.payload as string);}
  transaction<T>(fn:()=>T):T{this.db.exec('BEGIN IMMEDIATE');try{const result=fn();this.db.exec('COMMIT');return result;}catch(e){this.db.exec('ROLLBACK');throw e;}}
  save(s:State){s.revision++;this.db.prepare('UPDATE app_state SET version=?,payload=? WHERE id=1').run(s.revision,JSON.stringify(s));}
  actor(s:State,name:string){const p=s.people.find(p=>p.name===name&&!p.disabled);assert(p,401,'帳號已停用或不存在。','AUTH');return p;}
  audit(s:State,who:string,text:string,type:string,target=''){s.logs.unshift({id:randomUUID(),who,text,type,target,time:fmt(nowMinute(s,this.mode)),at:new Date().toISOString()});}
  command(name:string,c:Command){return this.transaction(()=>{
    const original=this.read(),p=this.actor(original,name),digest=hash(JSON.stringify({type:c.type,target:c.target,data:c.data,expected:c.expected}));
    const receipt=this.db.prepare('SELECT digest,revision FROM command_receipts WHERE actor=? AND command_id=?').get(name,c.id);
    if(receipt){assert(receipt.digest===digest,409,'操作編號已用於不同內容。','IDEMPOTENCY');return {revision:Number(receipt.revision),duplicate:true};}
    const s=structuredClone(original),result=applyCommand(s,p,c,this.mode);
    if(!result.skipVersion)for(const key of requiredVersions(c))assert(c.expected[key]!==undefined&&c.expected[key]===(original.versions[key]||0),409,'資料已被其他人更新。請檢查最新狀態後再提交。','CONFLICT');
    if(c.type==='people.update'){
      const updated=s.people.find(x=>x.name===c.target)!;
      if(updated.disabled){this.db.prepare('DELETE FROM personal_codes WHERE person=?').run(c.target);this.db.prepare('DELETE FROM sessions WHERE person=?').run(c.target);this.db.prepare('UPDATE invites SET revoked=1 WHERE person=?').run(c.target);}
    }
    this.save(s);this.commandEffect?.(original,s,c,name);this.db.prepare('INSERT INTO command_receipts(actor,command_id,digest,revision,created_at) VALUES(?,?,?,?,?)').run(name,c.id,digest,s.revision,Date.now());
    for(const entry of s.logs.filter(l=>!original.logs.some(o=>o.id===l.id)))this.db.prepare('INSERT INTO audit(id,actor,type,target,at,payload) VALUES(?,?,?,?,?,?)').run(entry.id,entry.who,entry.type,entry.target||'',entry.at,JSON.stringify(entry));
    return {revision:s.revision,duplicate:false};
  });}
  snapshot(name:string){const s=this.read(),p=this.actor(s,name);
    s.extra=s.extra.filter(t=>p.admin||t.createdBy===name||t.assignees.includes(name));
    s.issues=s.issues.filter(x=>p.admin||x.by===name||x.assignee===name||x.participants?.includes(name));
    s.messages=s.messages.filter(m=>!m.audience||m.audience.includes(name));
    if(!canReadGuests(p))s.guests=[];
    if(!p.admin)s.logs=[];
    s.people=s.people.map(x=>{const {googleSub,email,...publicPerson}=x;return {...publicPerson,...(p.admin?{email,googleLinked:!!googleSub}:{})};});
    s.seen={[name]:s.seen[name]||[]};
    s.versions=Object.fromEntries(Object.entries(s.versions).filter(([key])=>!key.startsWith('guest:')||canReadGuests(p)));
    const {googleSub,email,...me}=p;
    return {state:s,person:me,data:{activities:seed.activities,tasks:seed.tasks,resources:seed.resources.map(r=>({...r,...s.resourceEdits[r.id]}))},clock:nowMinute(s,this.mode),serverTime:new Date().toISOString(),mode:this.mode};
  }
  session(person:string,source='google',remember=false){
    const s=this.read();this.actor(s,person);
    const value=token(),csrf=token(),expires=Date.now()+(remember&&this.mode==="training"?720:Math.min(72,Math.max(1,Number(process.env.SESSION_HOURS)||12)))*3600000;
    this.db.prepare('INSERT INTO sessions(hash,person,csrf,expires,source) VALUES(?,?,?,?,?)').run(hash(value),person,csrf,expires,source);
    return {value,csrf,expires};
  }
  authenticate(value:string|undefined){
    if(!value)throw new AppError(401,'請先登入。','AUTH');
    const row=this.db.prepare('SELECT person,csrf,expires,source FROM sessions WHERE hash=? AND expires>?').get(hash(value),Date.now());
    assert(row,401,'登入已逾時，請重新登入。','AUTH');
    return {person:this.actor(this.read(),String(row.person)),csrf:String(row.csrf),expires:Number(row.expires),source:String(row.source)};
  }
  invite(person:string,by:string){return this.transaction(()=>{
    const s=this.read();assert(this.actor(s,by).admin,403,'無權核發邀請。');this.actor(s,person);
    this.revokeInternal(person);const value=token(),id=randomUUID(),expires=Date.now()+72*3600000;
    this.db.prepare('INSERT INTO invites(id,hash,person,expires,revoked,used,created_at) VALUES(?,?,?,?,0,0,?)').run(id,hash(value),person,expires,Date.now());
    this.audit(s,by,'核發／重新核發個人邀請：'+person,'invite.issue',person);this.save(s);return {value,id,expires};
  });}
  revokeInternal(person:string){const ids=this.db.prepare('SELECT id FROM invites WHERE person=?').all(person);for(const row of ids)this.db.prepare('DELETE FROM sessions WHERE source=?').run('invite:'+row.id);this.db.prepare('UPDATE invites SET revoked=1 WHERE person=?').run(person);}
  revoke(person:string,by:string){return this.transaction(()=>{const s=this.read();assert(this.actor(s,by).admin,403,'無權撤銷邀請。');this.revokeInternal(person);this.audit(s,by,'撤銷邀請與該邀請登入狀態：'+person,'invite.revoke',person);this.save(s);});}
  redeem(value:string,remember=false){return this.transaction(()=>{
    const row=this.db.prepare('SELECT id,person FROM invites WHERE hash=? AND expires>? AND revoked=0 AND used=0').get(hash(value),Date.now());assert(row,401,'邀請無效、已使用、已到期或已撤銷。','INVITE');
    const person=String(row.person);this.actor(this.read(),person);this.db.prepare('UPDATE invites SET used=1 WHERE id=?').run(String(row.id));return this.session(person,'invite:'+row.id,remember);
  });}
  inviteList(){return this.db.prepare('SELECT id,person,expires,revoked,used,created_at FROM invites ORDER BY created_at DESC').all();}
}
