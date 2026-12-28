// Private reader. No network listener, no transfer of names, command IDs or text.
import type {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {intentValid, reminderIntents, type PushIntent} from './push-policy.js';
import type {State} from '../shared/model.js';

export function rehearsalReader(db:DatabaseSync, recipient:string, start=Date.now()){
  const aliases=new Map<string,string>();
  let previousMinute:number|undefined;
  const due=new Map<string,{at:number,nonce:string}>();
  return (now=Date.now())=>{
    const row=db.prepare("SELECT payload FROM app_state WHERE id=1 AND mode='training'").get();
    if(!row)throw new Error('Only an isolated rehearsal can emit signals');
    const state=JSON.parse(String(row.payload)) as State;
    const events=db.prepare('SELECT id,intent,created_at FROM push_events WHERE person=? AND created_at>=? ORDER BY created_at DESC LIMIT 100').all(recipient,start);
    const signals=[];
    for(const event of events){
      const intent=JSON.parse(String(event.intent)) as PushIntent;
      const at=Math.max(intent.dueAt,Number(event.created_at));
      if(intent.kind==='test'||intent.person!==recipient||at>now||at<now-90000||!intentValid(state,intent,now))continue;
      const id=String(event.id);
      if(!aliases.has(id))aliases.set(id,randomUUID());
      signals.push({nonce:aliases.get(id)!,kind:intent.kind,at,until:Math.min(at+90000,intent.expiresAt)});
    }
    // In rehearsal the operator changes a simulated minute, independent of wall time.
    // Never deliver tasks that were already due when attaching or rewinding.
    if(!state.settings.eventDate){
      const minute=state.trainingClock;
      const date='2000-01-01', midnight=Date.parse(date+'T00:00:00+08:00');
      const simulatedNow=midnight+minute*60000;
      const active=new Set<string>();
      if(!state.hold)for(const i of reminderIntents({...state,settings:{...state.settings,eventDate:date}},simulatedNow)){
        if(i.person!==recipient||i.dueAt>simulatedNow)continue;
        active.add(i.key);
        if(previousMinute!==undefined&&i.dueAt>midnight+previousMinute*60000&&!due.has(i.key))
          due.set(i.key,{at:now,nonce:randomUUID()});
        const item=due.get(i.key);
        if(item&&now<item.at+90000)signals.push({...item,kind:i.kind,until:item.at+90000});
      }
      for(const key of due.keys())if(!active.has(key))due.delete(key);
      // One generic phone alert per minute for simultaneous tasks.
      const grouped=new Map<number,string>();
      for(const item of signals)if(item.kind==='reminder'){
        if(!grouped.has(item.at))grouped.set(item.at,item.nonce);
        item.nonce=grouped.get(item.at)!;
      }
      previousMinute=minute;
    }else{previousMinute=undefined;due.clear()}
    return {time:now,signals:[...new Map(signals.map(s=>[s.nonce,s])).values()]};
  };
}
