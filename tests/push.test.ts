import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createECDH, randomUUID} from 'node:crypto';
import * as webpush from 'web-push';
import {Store, hash} from '../src/server/store.js';
import {PushService, validateSubscription, type PushSender} from '../src/server/push.js';
import {commandSchema, requiredVersions} from '../src/server/commands.js';
import {commandIntents, reminderIntents, intentValid} from '../src/server/push-policy.js';
import {seed, initialState} from '../src/server/seed.js';
import {createApp} from '../src/server/app.js';
import {createPushProbe} from '../src/server/push-probe.js';
import type {AddressInfo} from 'node:net';

function subscription(name='a') {
  const e=createECDH('prime256v1');e.generateKeys();
  return {endpoint:'https://fcm.googleapis.com/fcm/send/'+name,keys:{p256dh:e.getPublicKey().toString('base64url'),auth:Buffer.alloc(16,1).toString('base64url')}};
}
function fixture(sender?:PushSender) {
  const dir=mkdtempSync(join(tmpdir(),'family-push-test-')),store=new Store(dir,'production'),keys=webpush.generateVAPIDKeys();
  let now=Date.now();const sent:{s:any,p:any,o:any}[]=[];
  const push=new PushService(store,{...keys,subject:'mailto:test@example.com',origin:'https://event.example.test',isolated:true},sender|| (async(s,p,o)=>{sent.push({s,p:JSON.parse(p),o});}),()=>now);
  const session=(name='靖翔')=>store.session(name,'invite:test');
  const register=(name='靖翔',endpoint=name)=>{const s=session(name),device=push.register(s.value,{subscription:subscription(endpoint),platform:'Android'});return {...device,session:s};};
  const cmd=(type:string,target='',data:any={},by='小綠',id=randomUUID())=>{
    const c=commandSchema.parse({id,type,target,data});c.expected=Object.fromEntries(requiredVersions(c).map(k=>[k,store.read().versions[k]||0]));return {c,result:store.command(by,c)};
  };
  return {dir,store,push,sent,session,register,cmd,advance:(ms:number)=>now+=ms,now:()=>now,
    close:()=>{push.stop();store.close();rmSync(dir,{recursive:true,force:true});}};
}
const statuses=(f:ReturnType<typeof fixture>)=>f.store.db.prepare('SELECT * FROM push_deliveries').all();

test('push: atomic command/outbox, exact targets, duplicate receipt, generic lock-screen payload',async()=>{
  const f=fixture();try{
    f.register();f.register('黃囍');const {c}=f.cmd('notice.create','',{text:'private guest/contact details must stay off screen',targets:['靖翔']});
    f.store.command('小綠',c);assert.equal(statuses(f).length,1);
    await f.push.tick();assert.equal(f.sent.length,1);assert.match(f.sent[0].s.endpoint,/靖翔$/);
    assert.equal(statuses(f)[0].status,'accepted');assert.equal(statuses(f)[0].opened_at,null);
    assert.ok(!JSON.stringify(f.sent[0].p).includes('private guest'));assert.ok(!JSON.stringify(f.sent[0].p).includes('靖翔'));
    assert.deepEqual(f.store.read().messages.at(-1)?.acks,[]);
  }finally{f.close();}
});
test('push: ordinary messages, task confirmations and guest checkins do not send pushes',async()=>{
  const f=fixture();try{
    f.register();f.cmd('message.send','',{text:'ordinary message'});
    const t=seed.tasks.find(t=>t.type==='勾選'&&t.scope!=='每桌')!;f.cmd('task.set',t.id,{status:'done'});
    f.cmd('guest.import','',{guests:[{id:'testguest',name:'測試',session:'午宴',table:1}]});f.cmd('guest.checkin','testguest',{arrived:true});
    await f.push.tick();assert.equal(f.sent.length,0);
  }finally{f.close();}
});
test('push: private @ messages never notify a non-recipient, including admins',async()=>{
  const f=fixture();try{
    f.register();f.register('小綠');f.register('黃囍');
    f.cmd('message.send','',{text:'@靖翔 @小綠',audience:['靖翔']},'黃囍');await f.push.tick();
    assert.equal(f.sent.length,1);assert.match(f.sent[0].s.endpoint,/靖翔$/);
    const admin=f.session('小綠');assert.throws(()=>f.push.resolve(admin.value,f.sent[0].p.id),/不屬於/);
  }finally{f.close();}
});
test('push: failed authorization and version conflicts never enqueue events',()=>{
  const f=fixture();try{
    f.register();assert.throws(()=>f.cmd('notice.create','',{text:'no',targets:['靖翔']},'黃囍'));
    const t=seed.tasks.find(t=>t.type==='勾選'&&t.scope!=='每桌')!;
    const c=commandSchema.parse({id:randomUUID(),type:'task.assign',target:t.id,data:{who:'靖翔',reason:'test'},expected:{['assignment:'+t.id]:999}});
    assert.throws(()=>f.store.command('小綠',c));assert.equal(statuses(f).length,0);
  }finally{f.close();}
});
test('push: reassignment and completed work invalidate queued notifications',async()=>{
  const f=fixture();try{
    f.register();f.register('黃囍');const t=seed.tasks.find(t=>t.type==='勾選'&&t.scope!=='每桌')!;
    f.cmd('task.assign',t.id,{who:'靖翔',reason:'first'});f.cmd('task.assign',t.id,{who:'黃囍',reason:'second'});
    await f.push.tick();assert.equal(f.sent.length,1);assert.match(f.sent[0].s.endpoint,/黃囍$/);
    f.cmd('extra.create','',{name:'test',assignees:['靖翔'],completionMode:'shared'});
    f.cmd('extra.shared',f.store.read().extra[0].id,{done:true});await f.push.tick();assert.equal(f.sent.length,1);
  }finally{f.close();}
});
test('push: urgent issues notify only current responsible people and admins',async()=>{
  const f=fixture();try{
    f.register('靖翔');f.register('小綠');f.register('啓瑋');f.register('姵吟');f.register('黃囍');
    f.cmd('issue.create','',{title:'safety',body:'details',priority:'urgent'},'靖翔');await f.push.tick();
    assert.equal(f.sent.length,3);assert.ok(f.sent.every(x=>x.p.kind==='urgent'));
    const x=f.store.read().issues[0];f.cmd('issue.assign',x.id,{who:'黃囍',priority:'urgent'});
    f.cmd('issue.resolve',x.id,{body:'resolved'});await f.push.tick();assert.equal(f.sent.length,3);
  }finally{f.close();}
});
test('push: logout, session expiry, revocation and role changes stop future delivery',async()=>{
  for(const reason of ['logout','expiry','revoke','role']){
    const f=fixture();try{
      const invite=f.store.invite('靖翔','小綠'),session=f.store.redeem(invite.value);
      f.push.register(session.value,{subscription:subscription(),platform:'iPhone'});
      f.cmd('notice.create','',{text:'test',targets:['靖翔']});
      if(reason==='logout')f.store.db.prepare('DELETE FROM sessions WHERE hash=?').run(hash(session.value));
      if(reason==='expiry')f.store.db.prepare('UPDATE sessions SET expires=0 WHERE hash=?').run(hash(session.value));
      if(reason==='revoke')f.store.revoke('靖翔','小綠');
      if(reason==='role')f.cmd('people.update','靖翔',{kind:'staff',role:'new role',guestRead:false,checkin:false,disabled:false});
      await f.push.tick();assert.equal(f.sent.length,0,reason);assert.equal(statuses(f)[0].status,'cancelled');
    }finally{f.close();}
  }
});
test('push: transient errors retry durably; invalid subscription is disabled',async()=>{
  let calls=0;const f=fixture(async()=>{if(++calls===1)throw {statusCode:503};});
  try{
    f.register();f.cmd('notice.create','',{text:'test',targets:['靖翔']});await f.push.tick();assert.equal(statuses(f)[0].status,'retry');
    await f.push.tick();assert.equal(calls,1);f.advance(20001);await f.push.tick();assert.equal(calls,2);assert.equal(statuses(f)[0].status,'accepted');
  }finally{f.close();}
  const dead=fixture(async()=>{throw {statusCode:410};});try{
    const d=dead.register();dead.cmd('notice.create','',{text:'test',targets:['靖翔']});await dead.push.tick();
    assert.equal(dead.push.status(d.session.value).devices[0].active,0);assert.equal(statuses(dead)[0].status,'failed');
  }finally{dead.close();}
});
test('push: dispatch concurrency and expired leases do not lose durable jobs',async()=>{
  const f=fixture();try{
    const names=seed.people.filter(p=>p.name!=='小綠').map(p=>p.name);for(const n of names)f.register(n);
    f.cmd('notice.create','',{text:'burst',targets:names});
    const first=statuses(f)[0];f.store.db.prepare("UPDATE push_deliveries SET status='sending',lease='crashed',lease_until=0 WHERE event_id=?").run(first.event_id);
    await Promise.all([f.push.tick(),f.push.tick(),f.push.tick()]);assert.equal(f.sent.length,names.length);assert.equal(new Set(f.sent.map(x=>x.p.id)).size,names.length);
  }finally{f.close();}
});
test('push: reminders reschedule, trigger early, deduplicate, and cancel completed work',()=>{
  const s=initialState('production');s.settings.eventDate='2026-12-22';const now=Date.parse('2026-12-22T00:00:00+08:00');
  const old=reminderIntents(s,now).find(i=>i.target==='L07-R02')!;assert.ok(old);
  s.offsets.L08=10;const delayed=reminderIntents(s,now).find(i=>i.target==='L07-R02'&&i.person===old.person)!;
  assert.equal(delayed.dueAt-old.dueAt,600000);assert.equal(intentValid(s,old,now),false);
  const triggered=seed.tasks.find(t=>t.trigger&&t.when==='開始前'&&t.scope!=='每桌'&&taskHasPerson(t))!;
  function taskHasPerson(t:any){return seed.people.some(p=>t.owner.includes(p.name)||t.reporter===p.name);}
  s.actualStarts[triggered.trigger!]=400;
  const early=reminderIntents(s,now).find(i=>i.target===triggered.id)!;
  assert.ok(early.dueAt<=now+400*60000);assert.equal(new Set(reminderIntents(s,now).map(i=>i.key)).size,reminderIntents(s,now).length);
  s.taskState['L07-R02']='done';assert.ok(!reminderIntents(s,now).some(i=>i.target==='L07-R02'));
  s.completed=seed.activities.map(a=>a.id);assert.equal(reminderIntents(s,now).length,0);
});
test('push: only affected people receive one schedule-change event per command',()=>{
  const before=initialState('production'),after=structuredClone(before);after.offsets.D11=10;after.versions.schedule=1;
  const c=commandSchema.parse({id:randomUUID(),type:'activity.delay',target:'D11',data:{minutes:10}});
  const events=commandIntents(before,after,c,'小綠',Date.now());assert.ok(events.length>0);assert.ok(events.length<seed.people.length);
  assert.equal(new Set(events.map(i=>i.person)).size,events.length);assert.ok(events.every(i=>i.kind==='schedule'&&i.target==='D11'));
});
test('push: device endpoint validation and rebind require original device proof',()=>{
  const f=fixture();try{
    for(const endpoint of ['https://127.0.0.1/a','http://fcm.googleapis.com/a','https://fcm.googleapis.com.evil.test/a','https://fcm.googleapis.com:444/a'])
      assert.throws(()=>validateSubscription({...subscription(),endpoint}));
    const a=f.register('靖翔','same'),other=f.session('黃囍'),same=subscription('same');
    assert.throws(()=>f.push.register(other.value,{subscription:same,platform:'Android'}));
    const next=f.push.register(other.value,{subscription:same,platform:'Android',deviceToken:a.deviceToken});assert.equal(next.id,a.id);
    assert.throws(()=>f.push.disable(a.session.value,next.id));
  }finally{f.close();}
});
test('push: tests require explicit truthful confirmation and never alter announcement acknowledgement',async()=>{
  const f=fixture();try{
    const d=f.register(),request={deviceId:d.id,requestId:randomUUID(),delaySeconds:45};
    const t=f.push.test(d.session.value,request);assert.equal(f.push.test(d.session.value,request).id,t.id);
    const confirm={deviceId:d.id,eventId:t.id,scenario:'locked',osVersion:'test-only simulated device',observed:true};
    assert.throws(()=>f.push.confirmTest(d.session.value,confirm));await f.push.tick();assert.equal(f.sent.length,0);
    f.advance(45001);await f.push.tick();assert.equal(f.sent.length,1);
    assert.equal(f.push.status(d.session.value).devices[0].confirmed_at,null);
    f.push.confirmTest(d.session.value,confirm);assert.ok(f.push.status(d.session.value).devices[0].confirmed_at);
    assert.deepEqual(f.store.read().noticeRead,{});
  }finally{f.close();}
});
test('push: re-enabling the same device preserves queued notices and restores only current reminders',()=>{
  const f=fixture();try{
    const state=f.store.read();state.settings.eventDate=new Date(f.now()+86400000).toISOString().slice(0,10);f.store.save(state);
    const task=seed.tasks.find(t=>t.type==='勾選'&&t.scope!=='每桌')!;
    f.cmd('task.assign',task.id,{who:'靖翔',reason:'reminder registration regression'});
    const session=f.session(),sub=subscription('same-session'),register=()=>f.push.register(session.value,{subscription:sub,platform:'Android'});
    const first=register();f.cmd('notice.create','',{text:'queued notice',targets:['靖翔']});
    const notice=f.store.db.prepare("SELECT d.event_id FROM push_deliveries d JOIN push_events e ON e.id=d.event_id WHERE json_extract(e.intent,'$.kind')='notice'").get()!;
    const reminder=f.store.db.prepare("SELECT d.event_id FROM push_deliveries d JOIN push_events e ON e.id=d.event_id WHERE json_extract(e.intent,'$.kind')='reminder' AND json_extract(e.intent,'$.target')=?").get(task.id)!;
    const status=(id:unknown)=>f.store.db.prepare('SELECT status FROM push_deliveries WHERE event_id=? AND device_id=?').get(String(id),first.id)!.status;
    assert.equal(register().id,first.id);assert.equal(status(notice.event_id),'queued');
    f.push.disable(session.value,first.id);assert.equal(status(reminder.event_id),'cancelled');
    assert.equal(register().id,first.id);assert.equal(status(reminder.event_id),'queued');assert.equal(status(notice.event_id),'cancelled');
  }finally{f.close();}
});
test('push: installation handoff is one-use, short-lived and follows original invite revocation',()=>{
  const f=fixture();try{
    const invite=f.store.invite('靖翔','小綠'),a=f.store.redeem(invite.value);
    const code=f.push.installLink(a.value).url.split('#invite=')[1],b=f.push.redeemInstall(code);
    assert.equal(f.store.authenticate(b.value).person.name,'靖翔');assert.throws(()=>f.push.redeemInstall(code));
    f.store.revoke('靖翔','小綠');assert.throws(()=>f.store.authenticate(b.value));
    const s=f.session(),expired=f.push.installLink(s.value).url.split('#invite=')[1];f.advance(600001);assert.throws(()=>f.push.redeemInstall(expired));
  }finally{f.close();}
});
test('push: HTTP retains CSRF, admin restrictions and anonymous denial',async()=>{
  const f=fixture(),origin='https://event.example.test';const app=createApp(f.store,origin,{push:f.push}),server=app.listen(0,'127.0.0.1');
  await new Promise<void>(r=>server.once('listening',r));const base='http://127.0.0.1:'+(server.address() as AddressInfo).port;
  try{
    assert.equal((await fetch(base+'/api/push/status')).status,401);const s=f.session();
    const h={Cookie:'family_session='+s.value,Origin:origin,'X-Family-Request':'1','X-CSRF-Token':s.csrf,'Content-Type':'application/json'};
    assert.equal((await fetch(base+'/api/push/admin',{headers:h})).status,403);
    assert.equal((await fetch(base+'/api/push/test',{method:'POST',headers:{Cookie:h.Cookie,'Content-Type':'application/json'},body:'{}'})).status,403);
    assert.equal((await fetch(base+'/api/push/install-link',{method:'POST',headers:h,body:'{}'})).status,200);
    const status=await(await fetch(base+'/api/push/status',{headers:h})).json();assert.equal(status.isolated,true);assert.ok(!JSON.stringify(status).includes(f.push.config.privateKey));
  }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));f.close();}
});

test('push: public phone probe has only synthetic identities and no family app/data routes',async()=>{
  const f=fixture(),origin='https://event.example.test';
  f.store.transaction(()=>{const s=f.store.read();s.people=[{name:'iPhone 測試員',kind:'staff',role:'測試裝置'},{name:'Android 測試員',kind:'staff',role:'測試裝置'}];f.store.save(s);});
  const app=createPushProbe(f.store,f.push,origin),server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));
  const base='http://127.0.0.1:'+(server.address() as AddressInfo).port;
  try{
    for(const path of ['/api/state','/api/export','/api/config','/app.js','/app.css','/reference','/.local/gmail-clasp.json','/api/resources/A04/file','/api/commands'])assert.equal((await fetch(base+path)).status,404,path);
    for(const path of ['/','/probe.js','/probe.css','/sw.js','/manifest.webmanifest']){
      const r=await fetch(base+path);assert.equal(r.status,200);const text=await r.text();
      for(const name of [...seed.people.map(p=>p.name),'owner@example.invalid','王周府','姵吟','啓瑋'])assert.ok(!text.includes(name),path+' exposes '+name);
    }
    assert.equal((await fetch(base+'/api/push/status')).status,401);
    assert.equal((await fetch(base+'/api/auth/google')).status,404);
    const s=f.store.session('iPhone 測試員','invite:synthetic');
    const h={Cookie:'family_session='+s.value,Origin:origin,'X-Family-Request':'1','X-CSRF-Token':s.csrf,'Content-Type':'application/json'};
    assert.equal((await fetch(base+'/api/push/admin',{headers:h})).status,403);
    const session=await(await fetch(base+'/api/session',{headers:h})).json();assert.equal(session.person,'iPhone 測試員');
    assert.deepEqual(f.store.read().guests,[]);assert.deepEqual(f.store.read().messages,[]);
  }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));f.close();}
});

import {rehearsalReader} from '../src/server/rehearsal-relay.js';
import {frameSchema} from '../src/server/probe-signals.js';
test('isolated rehearsal to phone: explicit opt-in, actual targets, privacy, archive and expiry',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'relay-'));
 const source=new Store(join(dir,'local'),'training'),mobile=new Store(join(dir,'mobile'),'production');
 let now=Date.now();
 const clock=()=>now;
 const sent:any[]=[];
 const config={...webpush.generateVAPIDKeys(),origin:'https://example.test',subject:'mailto:test@example.com',isolated:true as const};
 const sourcePush=new PushService(source,config,async()=>{},clock);
 const read=rehearsalReader(source.db,'靖翔',now);
 const phone='iPhone 測試員';
 mobile.transaction(()=>{const s=mobile.read();s.people=[{name:phone,role:'測試',kind:'staff'}];mobile.save(s)});
 const dest=new PushService(mobile,{...config,signals:t=>frameSchema.parse(read(t)).signals},async(_,p)=>sent.push(JSON.parse(p)),clock);
 try{
  assert.throws(()=>rehearsalReader(mobile.db,phone)());
  const session=mobile.session(phone,'invite:test');
  const deviceId=dest.register(session.value,{subscription:subscription(),platform:'iPhone'}).id;
  const link=(enabled:boolean)=>dest.linkProbe(session.value,{deviceId,enabled});
  const post=(target:string)=>{
    now+=100;
    source.command('小綠',{id:randomUUID(),type:'notice.create',target:'',expected:{},data:{text:'不可外傳的活動內容',period:'important',audiences:{push:{mode:'selected',names:[target]},confirm:{mode:'selected',names:['黃囍']}}}});
    return source.read().messages.at(-1)!.id;
  };
  post('靖翔');await dest.tick();assert.equal(sent.length,0);
  now+=100;link(true);post('黃囍');await dest.tick();assert.equal(sent.length,0);
  const withdrawn=post('靖翔');dest.reconcile();
  source.command('小綠',{id:randomUUID(),type:'notice.withdraw',target:withdrawn,expected:{},data:{}});
  await dest.tick();assert.equal(sent.length,0);
  post('靖翔');await dest.tick();await dest.tick();
  assert.equal(sent.length,1);assert.match(sent[0].body,/公告/);
  assert.doesNotMatch(JSON.stringify([sent,read(now)]),/小綠|靖翔|不可外傳|黃囍/);
  assert.equal(dest.resolve(session.value,sent[0].id).target,deviceId);
  dest.opened(session.value,sent[0].id);
  assert.ok(dest.status(session.value).devices[0].tests[0].opened_at);
  assert.deepEqual(source.read().messages.at(-1)?.acks,[]);
  link(false);post('靖翔');await dest.tick();assert.equal(sent.length,1);
  now+=100;link(true);now+=1800001;post('靖翔');await dest.tick();assert.equal(sent.length,1);
  now+=100;link(true);post('靖翔');dest.disable(session.value,deviceId);await dest.tick();assert.equal(sent.length,1);
 }finally{sourcePush.stop();dest.stop();source.close();mobile.close();rmSync(dir,{recursive:true,force:true})}
});

test('rehearsal minute crossing emits a single anonymous reminder, not a backlog',()=>{
 const dir=mkdtempSync(join(tmpdir(),'clock-test-')),s=new Store(dir,'training');
 try{
  new PushService(s,{...webpush.generateVAPIDKeys(),subject:'mailto:test@example.com',origin:'https://example.test',isolated:true},async()=>{});
  const reader=rehearsalReader(s.db,'靖翔');
  const minute=(v:number)=>s.transaction(()=>{const state=s.read();state.trainingClock=v;s.save(state)});
  const now=Date.now();
  minute(1064);assert.equal(reader(now).signals.length,0);
  minute(1065);const first=reader(now+1000).signals;
  assert.equal(first.length,1);assert.equal(first[0].kind,'reminder');
  assert.deepEqual(reader(now+2000).signals,first);
  assert.equal(reader(now+92000).signals.length,0);
 }finally{s.close();rmSync(dir,{recursive:true,force:true})}
});
