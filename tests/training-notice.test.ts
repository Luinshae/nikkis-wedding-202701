import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {initialState} from '../src/server/seed.js';
import {applyCommand, type CommandType} from '../src/server/commands.js';
import {commandIntents,intentValid} from '../src/server/push-policy.js';
test('training only: actual completion archives linked notices and preserves read and receipt history',()=>{
  const s=initialState('training');
  function run(type:CommandType,target='',data:Record<string,unknown>={},by='小禾',mode='training'){
    const c={type,target,data,id:randomUUID(),expected:{}};
    applyCommand(s,s.people.find(p=>p.name===by)!,c,mode);return c;
  }
  const data={period:'activity',untilActivity:'L07',text:'演練公告',targets:['小展','阿光']};
  assert.throws(()=>run('notice.create','',data,'小禾','production'));
  assert.throws(()=>run('notice.create','',{...data,untilActivity:'P01'}));
  const before=structuredClone(s),c=run('notice.create','',data),m=s.messages.at(-1)!;
  const now=Date.now(),intent=commandIntents(before,s,c,'小禾',now).find(i=>i.person==='阿光')!;
  run('notice.read',m.id,{},'阿光');run('notice.ack',m.id,{},'小展');
  run('notice.create','',{...data,untilActivity:'L08'});const later=s.messages.at(-1)!;
  run('activity.delay','L07',{minutes:5});
  assert.equal(m.withdrawn,undefined);assert.ok(intentValid(s,intent,now));
  run('activity.complete','L07');
  assert.equal(s.messages.find(x=>x.id===m.id)?.withdrawn?.reason,'activity');assert.equal(later.withdrawn,undefined);
  assert.equal(intentValid(s,intent,now),false);assert.ok(s.noticeRead['阿光'].includes(m.id));assert.deepEqual(m.acks,['小展']);
  assert.throws(()=>run('notice.ack',m.id,{},'阿光'));assert.throws(()=>run('notice.read',m.id,{},'安安'));
  assert.throws(()=>run('notice.withdraw',later.id,{},'小禾','production'));
  run('notice.withdraw',later.id);assert.equal(s.messages.find(x=>x.id===later.id)?.withdrawn?.by,'小禾');
});

test('all nine audience combinations keep push delivery and required acknowledgement independent',()=>{
  for(const pushMode of ['all','selected','none'])for(const confirmMode of ['all','selected','none']){
    const s=initialState('training');
    const admin=s.people.find(p=>p.name==='小禾')!;
    s.people.find(p=>p.name==='MIMI')!.disabled=true;
    const all=s.people.filter(p=>!p.disabled&&p!==admin).map(p=>p.name);
    const choice=(mode:string,name:string)=>mode==='selected'?{mode,names:[name]}:{mode};
    const expected=(mode:string,name:string)=>mode==='all'?all:mode==='none'?[]:[name];
    const before=structuredClone(s);
    const c={type:'notice.create' as const,id:randomUUID(),target:'',expected:{},data:{text:'全場可見',period:'general',audiences:{push:choice(pushMode,'小展'),confirm:choice(confirmMode,'阿光')}}};
    applyCommand(s,admin,c,'training');
    const m=s.messages.at(-1)!,now=Date.now();
    assert.deepEqual(m.targets,expected(confirmMode,'阿光'));
    assert.deepEqual(m.pushTargets,expected(pushMode,'小展'));
    const intents=commandIntents(before,s,c,admin.name,now);
    assert.deepEqual(intents.filter(i=>intentValid(s,i,now)).map(i=>i.person),m.pushTargets);
    for(const p of s.people.filter(p=>!p.disabled&&p!==admin)){
      const ack=()=>applyCommand(s,p,{id:randomUUID(),type:'notice.ack',target:m.id,expected:{},data:{}},'training');
      if(m.targets!.includes(p.name))ack();else assert.throws(ack,/不在這則公告/);
    }
    assert.deepEqual(m.acks,m.targets);
    assert.throws(()=>applyCommand(s,admin,c,'production'),/演練/);
  }
});
