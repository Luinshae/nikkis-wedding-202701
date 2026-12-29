import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Store as NodeStore } from '../src/server/store.js';
import { GasTestStore } from './gas/runtime.mjs';
const Store=process.env.STORE_PLATFORM==='gas'?GasTestStore:NodeStore;
type Store=NodeStore;
import { seed, initialState } from '../src/server/seed.js';
import { applyCommand, requiredVersions, type Command, type CommandType } from '../src/server/commands.js';
import { planDelay, fstart, fend, nowMinute, taskBucket } from '../src/shared/rules.js';
import { AppError, type State } from '../src/shared/model.js';

mkdirSync('test-results',{recursive:true});
function fixture(mode:'training'|'production'='training'){const dir=mkdtempSync(resolve('test-results/db-')),store=new Store(dir,mode);return {store,dir,close(){store.close();rmSync(dir,{recursive:true,force:true});}};}
function cmd(store:Store,type:CommandType,target='',data:Record<string,unknown>={}):Command {const c:Command={id:randomUUID(),type,target,data,expected:{}};const s=store.read();c.expected=Object.fromEntries(requiredVersions(c).map(k=>[k,s.versions[k]||0]));return c;}
function fails(fn:()=>unknown,status:number){assert.throws(fn,(e:unknown)=>e instanceof AppError&&e.status===status);}

test('seed preserves all 35 activities, 78 templates, 33 resources and 11 people',()=>{assert.equal(seed.activities.length,35);assert.equal(seed.tasks.length,78);assert.equal(seed.resources.length,33);assert.equal(seed.people.length,11);assert.equal(new Set(seed.tasks.map(t=>t.id)).size,78);});
test('production seed contains no fictional guests, completions, messages, tables or clock history',()=>{const s=initialState('production');for(const k of ['guests','messages','tables','issues','completed','logs'] as const)assert.equal(s[k].length,0);assert.deepEqual(s.taskState,{});assert.equal(s.started,false);assert.equal(s.settings.eventDate,'');});
test('re-running seed is idempotent and mode mismatch fails closed',()=>{const f=fixture();try{f.store.command('小綠',cmd(f.store,'message.send','',{text:'persistent'}));const second=new Store(f.dir,'training');assert.equal(second.read().messages.at(-1)?.text,'persistent');second.close();assert.throws(()=>new Store(f.dir,'production'));}finally{f.close();}});
test('delay preserves actual starts, historical activities, gaps and the dinner anchor',()=>{const s=initialState('training'),a=seed.activities.find(a=>a.id==='L07')!;const p=planDelay(seed,s,'L07',10,745);assert.deepEqual(p[0],{id:'L07',ds:0,de:10});assert.ok(!p.some(x=>x.id==='L06'));for(const x of p){s.offsets[x.id]=(s.offsets[x.id]||0)+x.ds;s.endOffsets[x.id]=(s.endOffsets[x.id]||0)+x.de-x.ds;}assert.equal(fstart(s,a),722);assert.equal(fend(s,a),760);const q=planDelay(seed,initialState('training'),'L07',-5,745);const dinner=q.find(x=>x.id==='D01')!;assert.equal(1080+dinner.ds,1080);});
test('invalid delay, elapsed activity and early ending are rejected',()=>{const s=initialState('training');for(const [id,d] of [['L06',10],['L07',-20],['L08',0],['L08',1.5],['L08',61]] as [string,number][])fails(()=>planDelay(seed,s,id,d,745),422);});
test('time-aware work preserves 12:15 trigger, carryover and reminder semantics',()=>{const s=initialState('training'),t=seed.tasks.find(t=>t.id==='L07-R02')!;assert.equal(taskBucket(seed,s,t,730),'future');assert.equal(taskBucket(seed,s,t,735),'now');const carry=seed.tasks.find(t=>t.id==='P06-C01')!;s.taskState[carry.id]='pending';assert.equal(taskBucket(seed,s,carry,745),'carry');const reminder=seed.tasks.find(t=>t.id==='P01-R01')!;assert.equal(taskBucket(seed,s,reminder,745),'history');});
test('Taipei server time uses event date and has no client override',()=>{const s=initialState('production');s.settings.eventDate='2026-12-22';assert.equal(nowMinute(s,'production',new Date('2026-12-22T04:25:00Z')),745);assert.equal(nowMinute(s,'production',new Date('2026-12-21T04:25:00Z')),-695);});
test('every role sees guests, only admins see logs, and restricted commands stay restricted',()=>{const f=fixture();try{for(const p of seed.people){const view=f.store.snapshot(p.name);assert.ok(view.state.guests.length>0);if(!p.admin&&!p.guestRead)fails(()=>f.store.command(p.name,cmd(f.store,'guest.move','demo-1-0',{seat:'t8'})),403);assert.equal(view.state.logs.length,0);if(!p.admin){fails(()=>f.store.command(p.name,cmd(f.store,'activity.hold','L07',{hold:true})),403);fails(()=>f.store.command(p.name,cmd(f.store,'settings.update','',{eventDate:'2026-12-22',venue:'',gameRules:'',gameMinutes:8,confirmed:false})),403);}if(!p.admin&&!p.checkin)fails(()=>f.store.command(p.name,cmd(f.store,'guest.checkin','demo-1-0',{arrived:true})),403);}}finally{f.close();}});
test('co-owners cannot confirm another reporter; assignee and admin can',()=>{const f=fixture();try{fails(()=>f.store.command('曉萍',cmd(f.store,'task.set','L01-C03',{status:'pending'})),403);f.store.command('靖翔',cmd(f.store,'task.set','L01-C03',{status:'pending'}));assert.equal(f.store.read().taskState['L01-C03'],'pending');}finally{f.close();}});
test('safety-required tasks cannot be passed with fallback; ordinary fallback requires a reason',()=>{const f=fixture('production');try{fails(()=>f.store.command('小綠',cmd(f.store,'task.set','L03-C01',{status:'fallback',reason:'skip'})),422);fails(()=>f.store.command('小綠',cmd(f.store,'task.set','P06-C01',{status:'fallback',reason:''})),422);f.store.command('小綠',cmd(f.store,'task.set','P06-C01',{status:'fallback',reason:'主持口述，已實際確認'}));assert.equal(f.store.read().taskState['P06-C01'],'fallback');}finally{f.close();}});
test('idempotency survives retry and prevents key reuse for different content',()=>{const f=fixture();try{const c=cmd(f.store,'message.send','',{text:'exactly once'});const first=f.store.command('小綠',c),second=f.store.command('小綠',c);assert.equal(second.duplicate,true);assert.equal(first.revision,second.revision);assert.equal(f.store.read().messages.filter(m=>m.text==='exactly once').length,1);fails(()=>f.store.command('小綠',{...c,data:{text:'different'}}),409);}finally{f.close();}});
test('simultaneous check-in produces one attendance change and no double count',()=>{const f=fixture();try{const a=cmd(f.store,'guest.checkin','demo-1-0',{arrived:true}),b=cmd(f.store,'guest.checkin','demo-1-0',{arrived:true});f.store.command('婕儀',a);f.store.command('資頤',b);assert.equal(f.store.read().guests.filter(g=>g.session==='晚宴'&&g.arrived).length,1);assert.equal(f.store.read().logs.filter(l=>l.type==='guest.checkin').length,1);const staleUndo={...cmd(f.store,'guest.checkin','demo-1-0',{arrived:false,reason:'wrong guest'}),expected:{'guest:demo-1-0':0}};fails(()=>f.store.command('婕儀',staleUndo),409);}finally{f.close();}});
test('conflicting task changes fail without clobbering new state',()=>{const f=fixture();try{const a=cmd(f.store,'task.set','D01-C01',{status:'done'}),b=cmd(f.store,'task.set','D01-C01',{status:'pending'});f.store.command('婕儀',a);fails(()=>f.store.command('小綠',b),409);assert.equal(f.store.read().taskState['D01-C01'],'done');}finally{f.close();}});
test('individual reports merge across people and shared tasks preserve actor',()=>{const f=fixture();try{f.store.command('小綠',cmd(f.store,'extra.create','',{name:'各自驗收',assignees:['靖翔','婕儀'],activity:'D01',completionMode:'individual'}));const t=f.store.read().extra[0];const a=cmd(f.store,'extra.report',t.id,{who:'靖翔',done:true}),b=cmd(f.store,'extra.report',t.id,{who:'婕儀',done:true});f.store.command('靖翔',a);f.store.command('婕儀',b);assert.equal(Object.keys(f.store.read().extra[0].responses).length,2);fails(()=>f.store.command('靖翔',cmd(f.store,'extra.report',t.id,{who:'婕儀',done:false})),403);if(process.env.STORE_PLATFORM==='gas')assert.equal(f.store.snapshot('黃囍').state.extra.length,1);}finally{f.close();}});
test('reassignment invalidates an offline report from former assignee',()=>{const f=fixture();try{const c=cmd(f.store,'task.set','D01-C01',{status:'done'});f.store.command('小綠',cmd(f.store,'task.assign','D01-C01',{who:'靖翔',reason:'支援交接'}));fails(()=>f.store.command('婕儀',c),403);}finally{f.close();}});
test('issue workflow does not mark linked task complete and notifies only relevant people',()=>{const f=fixture();try{f.store.command('婕儀',cmd(f.store,'issue.create','',{title:'設備問題',body:'線材遺失',activity:'D01',task:'D01-C01',priority:'urgent'}));const issue=f.store.read().issues.at(-1)!;assert.equal(f.store.snapshot('黃囍').state.issues.some(x=>x.id===issue.id),false);fails(()=>f.store.command('婕儀',cmd(f.store,'task.set','D01-C01',{status:'done'})),409);f.store.command('婕儀',cmd(f.store,'issue.review',issue.id,{body:'已找回，請確認'}));f.store.command('小綠',cmd(f.store,'issue.resolve',issue.id,{body:'確認恢復'}));assert.equal(f.store.read().taskState['D01-C01'],'pending');}finally{f.close();}});
test('notice read and acknowledgment are distinct, merge and remain separate from task completion',()=>{const f=fixture();try{f.store.command('小綠',cmd(f.store,'notice.create','',{text:'集合確認',targets:['靖翔','婕儀']}));const m=f.store.read().messages.at(-1)!;f.store.command('靖翔',cmd(f.store,'notice.read',m.id,{}));assert.equal(f.store.read().messages.at(-1)!.acks!.length,0);f.store.command('靖翔',cmd(f.store,'notice.ack',m.id,{}));f.store.command('婕儀',cmd(f.store,'notice.ack',m.id,{}));f.store.command('靖翔',cmd(f.store,'notice.ack',m.id,{}));assert.equal(f.store.read().messages.at(-1)!.acks!.length,2);assert.equal(f.store.read().taskState['D01-C01'],undefined);}finally{f.close();}});
test('direct messages are not returned to unrelated staff or administrators',()=>{const f=fixture();try{f.store.command('婕儀',cmd(f.store,'message.send','',{text:'private to camera',audience:['黃囍']}));for(const name of ['小綠','靖翔'])assert.equal(f.store.snapshot(name).state.messages.some(m=>m.text==='private to camera'),false);assert.ok(f.store.snapshot('黃囍').state.messages.some(m=>m.text==='private to camera'));}finally{f.close();}});
test('guest import upserts by stable id while retaining check-in history',()=>{const f=fixture();try{const guest=f.store.read().guests[0];f.store.command('小綠',cmd(f.store,'guest.import','',{guests:[{id:guest.id,name:'匯入測試',session:guest.session,table:3,count:2}]}));const updated=f.store.read().guests.find(g=>g.id===guest.id)!;assert.equal(updated.arrived,true);assert.equal(updated.count,2);assert.equal(f.store.read().guests.length,24);}finally{f.close();}});
test('table ready/completion consistency and immutable completed-table history',()=>{const f=fixture();try{fails(()=>f.store.command('婕儀',cmd(f.store,'table.set','2',{field:'done',value:true})),409);f.store.command('婕儀',cmd(f.store,'table.set','1',{field:'done',value:true}));fails(()=>f.store.command('婕儀',cmd(f.store,'table.set','1',{field:'ready',value:false})),409);fails(()=>f.store.command('小綠',cmd(f.store,'table.configure','',{tables:[]})),409);}finally{f.close();}});
test('session invitation is single use; revocation and disabling invalidate sessions',()=>{const f=fixture();try{const inv=f.store.invite('婕儀','小綠'),s=f.store.redeem(inv.value);assert.equal(f.store.authenticate(s.value).person.name,'婕儀');fails(()=>f.store.redeem(inv.value),401);f.store.revoke('婕儀','小綠');fails(()=>f.store.authenticate(s.value),401);const session=f.store.session('黃囍');f.store.command('小綠',cmd(f.store,'people.update','黃囍',{kind:'staff',role:'攝影',guestRead:false,checkin:false,disabled:true}));fails(()=>f.store.authenticate(session.value),401);}finally{f.close();}});
test('production gates: date required, test clock forbidden and no final closure without handover',()=>{const f=fixture('production');try{fails(()=>f.store.command('小綠',cmd(f.store,'activity.start','P01',{})),422);fails(()=>f.store.command('小綠',cmd(f.store,'training.clock','',{minute:745})),403);const s=initialState('training');s.current='D11';s.started=true;s.actualStarts.D11=700;const c=cmd(f.store,'activity.complete','D11',{});fails(()=>applyCommand(s,s.people.find(p=>p.name==='小綠')!,c,'training'),409);}finally{f.close();}});
test('full day rehearsal: all 35 activities advance, retain actual times and finish all handovers',()=>{const f=fixture();try{
  f.store.transaction(()=>f.store.save(initialState('production')));
  for(const t of seed.tasks.filter(t=>t.type==='勾選'&&t.scope!=='每桌'))f.store.command('小綠',cmd(f.store,'task.set',t.id,{status:'done'}));
  let clock=420;
  for(const a of seed.activities){f.store.command('小綠',cmd(f.store,'training.clock','',{minute:clock}));f.store.command('小綠',cmd(f.store,'activity.start',a.id,{}));clock=Math.max(clock+1,a.end);f.store.command('小綠',cmd(f.store,'training.clock','',{minute:clock}));f.store.command('小綠',cmd(f.store,'activity.complete',a.id,{}));}
  const s=f.store.read();assert.equal(s.completed.length,35);assert.equal(Object.keys(s.actualStarts).length,35);assert.equal(Object.keys(s.actualEnds).length,35);assert.ok(s.logs.every(l=>l.at&&l.who));
}finally{f.close();}});

import { unitsOf } from '../src/shared/units.js';
test('every non-table task can be ticked by its own people; outsiders cannot; repeats are harmless',()=>{const f=fixture('production');try{
  let n=0;const s=f.store.read();
  for(const t of seed.tasks.filter(t=>t.scope!=='每桌')){const us=unitsOf(seed,s,t);assert.ok(us.length>0,t.id+' 沒有負責人');for(const u of us){assert.ok(u.names.length&&u.title,u.key);f.store.command(u.names[0],cmd(f.store,'unit.set',u.key,{done:true}));n++;}}
  const after=f.store.read();for(const t of seed.tasks.filter(t=>t.scope!=='每桌'))for(const u of unitsOf(seed,after,t))assert.ok(u.done,u.key);
  assert.ok(n>=78);
  const key='L07-R01@資頤',v=after.versions['task:'+key];fails(()=>f.store.command('黃囍',cmd(f.store,'unit.set',key,{done:false})),403);
  f.store.command('資頤',cmd(f.store,'unit.set',key,{done:true}));assert.equal(f.store.read().versions['task:'+key],v);
  f.store.command('小綠',cmd(f.store,'unit.set',key,{done:false}));assert.equal(f.store.read().unitDone[key],undefined);
  fails(()=>f.store.command('小綠',cmd(f.store,'unit.set','NOPE@小綠',{done:true})),404);
}finally{f.close();}});
test('two people ticking from the same screen never clobber each other',()=>{const f=fixture('production');try{
  const a=cmd(f.store,'unit.set','D01-C01',{done:true}),b=cmd(f.store,'unit.set','D01-C01',{done:true});f.store.command('婕儀',a);f.store.command('小綠',b);assert.equal(f.store.read().unitDone['D01-C01'].actor,'婕儀');
  const c=cmd(f.store,'unit.set','D01-C01',{done:false}),stale={...cmd(f.store,'unit.set','D01-C01',{done:false})};f.store.command('婕儀',c);f.store.command('婕儀',cmd(f.store,'unit.set','D01-C01',{done:true}));fails(()=>f.store.command('小綠',stale),409);
}finally{f.close();}});
test('ticking a task resolves its open issue and unblocks the next segment',()=>{const f=fixture();try{f.store.command('曉萍',cmd(f.store,'unit.set','L08-C02',{done:true}));const s=f.store.read();assert.equal(s.issues[0].state,'resolved');assert.equal(s.taskState['L08-C02'],'done');}finally{f.close();}});
test('anyone can broadcast; only the sender or an admin can withdraw; time changes and requests broadcast themselves',()=>{const f=fixture();try{
  f.store.command('KOKO',cmd(f.store,'cast.send','',{text:'換電池'}));const m=f.store.read().messages.at(-1)!;assert.equal(m.type,'cast');assert.ok(f.store.snapshot('Hu').state.messages.some(x=>x.id===m.id));
  fails(()=>f.store.command('Hu',cmd(f.store,'cast.withdraw',m.id)),403);f.store.command('KOKO',cmd(f.store,'cast.withdraw',m.id));assert.equal(f.store.read().messages.at(-1)!.withdrawn!.by,'KOKO');
  f.store.command('小綠',cmd(f.store,'activity.delay','L08',{minutes:10}));assert.match(f.store.read().messages.at(-1)!.text,/延後 10 分鐘/);assert.equal(f.store.read().messages.at(-1)!.type,'cast');
  f.store.command('姵吟',cmd(f.store,'extra.create','',{name:'搬椅子',assignees:['KOKO'],activity:'',completionMode:'shared'}));assert.ok(f.store.read().messages.at(-1)!.taskId);
}finally{f.close();}});
test('complete with checkAll ticks what is left in that segment only',()=>{const f=fixture();try{f.store.command('小綠',cmd(f.store,'activity.complete','L07',{checkAll:true}));const s=f.store.read();for(const t of seed.tasks.filter(t=>t.activity==='L07'))for(const u of unitsOf(seed,s,t))assert.ok(u.done,u.key);assert.equal(s.unitDone['L09-R01@小綠'],undefined);}finally{f.close();}});
test('replacing the guest list keeps arrivals, seats move by permission, and bad seats are rejected',()=>{const f=fixture('production');try{
  const g=(id:string,seat='t8')=>({id,name:id,session:'午宴',group:'同事',host:'姵吟',seat,cake:1,rsvp:''});
  f.store.command('小綠',cmd(f.store,'guest.import','',{guests:[g('a'),g('b'),g('c')],tableNames:{'午宴':{t8:'同事桌'}},replace:true}));
  f.store.command('資頤',cmd(f.store,'guest.checkin','a',{arrived:true}));f.store.command('承偉',cmd(f.store,'guest.move','b',{seat:'tA'}));assert.equal(f.store.read().guests[1].seat,'tA');
  f.store.command('小綠',cmd(f.store,'guest.import','',{guests:[g('c','tB')],replace:true}));const s=f.store.read();assert.deepEqual(s.guests.map(x=>x.id),['a','c']);assert.equal(s.guests[0].arrived,true);assert.equal(s.tableNames['午宴'].t8,'同事桌');
  assert.throws(()=>f.store.command('小綠',cmd(f.store,'guest.import','',{guests:[g('d','z9')]})));
}finally{f.close();}});
test('times before the event day still display as clock times',async()=>{const {fmt}=await import('../src/shared/rules.js');assert.equal(fmt(-695),'12:25');assert.equal(fmt(745),'12:25');});

test('agenda preparation is reversible, role scoped and never completes a gate',()=>{
 const f=fixture();
 try{
 const set=(person:string,key:string,done=true)=>f.store.command(person,cmd(f.store,'unit.set',key,{done,early:true}));
 const key='T03-R01@小綠',s=f.store.read();
 fails(()=>set('Hu',key),403);
 fails(()=>set('小綠','T03-R01@姵吟'),403);
 for(const t of seed.tasks.filter(t=>t.scope!=='每桌'&&t.gate!=='不阻擋')){
  for(const u of unitsOf(seed,s,t))fails(()=>set('小綠',u.key),403)
 }
 set('小綠',key);assert.ok(f.store.read().unitDone?.[key]);
 set('小綠',key,false);assert.ok(!f.store.read().unitDone?.[key]);
 set('靖翔','T05-C02');assert.ok(f.store.read().unitDone?.['T05-C02']);
 set('婕儀','T05-C02',false);
 assert.deepEqual(f.store.read().completed,s.completed);
 assert.equal(f.store.read().current,s.current);
 }finally{f.close()}
});
