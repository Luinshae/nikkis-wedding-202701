import { AppError, type Activity, type Person, type State, type Task, type Seed } from './model.js';
// 主辦人決定：所有工作人員都能看賓客座位，方便幫忙聯絡自己的親友。guestRead 現在代表「可以幫賓客換桌」。
export const canReadGuests=(_p:Person)=>true;
export const canMoveGuests=(p:Person)=>!!(p.admin||p.guestRead);
export const canWriteGuests=(p:Person)=>!!(p.admin||p.checkin);
export const canTask=(s:State,p:Person,t:Task)=>!!p.admin||(s.overrides[t.id]||t.reporter)===p.name;
export const resolved=(s:State,t:Task)=>['done','fallback'].includes(s.taskState[t.id]);
export const basis=(s:State,a:Activity)=>s.schedulePins?.[a.id]??a;
export function retainTimes(s:State,activities:Activity[],manual=""){
 for(const a of activities){
  const id=a.id;
  if(id===manual||s.actualStarts[id]!=null||s.actualEnds[id]!=null||s.completed.includes(id)||s.offsets[id]||s.endOffsets[id]){
   (s.schedulePins??={})[id]??={start:a.start,end:a.end};
  }
 }
}
export const fstart=(s:State,a:Activity)=>s.actualStarts[a.id]??(basis(s,a).start+(s.offsets[a.id]||0));
export const fend=(s:State,a:Activity)=>s.actualEnds[a.id]??(basis(s,a).end+(s.offsets[a.id]||0)+(s.endOffsets[a.id]||0));
export const fmt=(v:number)=>{const m=((v%1440)+1440)%1440;return (v>=1440?"次日 ":"")+`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;};
export function nowMinute(s:State,mode:string,at:Date=new Date()):number {
  if(mode==='training')return s.trainingClock;
  const parts=Object.fromEntries(new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(at).map(p=>[p.type,p.value]));
  const date=`${parts.year}-${parts.month}-${parts.day}`;
  const days=s.settings.eventDate?Math.round((Date.parse(date)-Date.parse(s.settings.eventDate))/86400000):0;
  return days*1440+Number(parts.hour)*60+Number(parts.minute);
}
export function planDelay(data:Seed,s:State,id:string,d:number,clock:number){
  const i=data.activities.findIndex(a=>a.id===id),a=data.activities[i],running=id===s.current&&s.started;
  if(!a||s.completed.includes(id)||!Number.isInteger(d)||Math.abs(d)<1||Math.abs(d)>60)throw new AppError(422,'請輸入 1–60 的整數分鐘，且只能調整未結束的活動。');
  if(running&&fend(s,a)+d<Math.max(clock,fstart(s,a)))throw new AppError(422,'預計結束不可早於目前時間或實際開始。');
  if(!running&&fstart(s,a)+d<clock)throw new AppError(422,'預計開始不可早於目前時間。');
  const shifts:{id:string;ds:number;de:number}[]=[];let lastEnd:number|undefined;
  for(const x of data.activities.filter((x,j)=>j>=i&&!s.completed.includes(x.id))){
    if(x.id!==id&&x.phase==='上午準備')continue;
    if(x.id===id){shifts.push({id:x.id,ds:running?0:d,de:d});lastEnd=fend(s,x)+d;continue;}
    let delta=d;
    if(lastEnd!=null){const prev=data.activities[data.activities.indexOf(x)-1];delta=lastEnd+Math.max(0,basis(s,x).start-basis(s,prev).end)-fstart(s,x);}
    if(x.id==='D01'&&id!=='D01'&&fstart(s,x)+delta<x.start)delta=x.start-fstart(s,x);
    shifts.push({id:x.id,ds:delta,de:delta});lastEnd=fend(s,x)+delta;
  }
  const limit=Math.max(1440,...data.activities.map(a=>fend(s,a)));
  if(shifts.some(x=>fstart(s,data.activities.find(a=>a.id===x.id)!)+x.ds<0||fend(s,data.activities.find(a=>a.id===x.id)!)+x.de>(limit>1440?2880:limit)))throw new AppError(422,'調整會超出活動當日，請檢查日期與流程。');
  return shifts;
}
export function taskBucket(data:Seed,s:State,t:Task,clock:number){
  const a=data.activities.find(a=>a.id===t.activity),ended=s.completed.includes(t.activity);
  if(resolved(s,t)||(t.type==='提醒'&&ended))return 'history';
  if(ended)return 'carry';if(!a)return 'now';
  const plan=t.id==='L07-R02'?fstart(s,data.activities.find(a=>a.id==='L08')!)-15:t.when==='開始前'?fstart(s,a)-(t.lead||0):t.when==='交接時'?fend(s,a):fstart(s,a);
  if(t.id==='L07-R02'&&plan>clock)return 'future';
  if((a.id===s.current&&s.started)||s.actualStarts[a.id]!=null)return 'now';
  if(t.when==='開始前'&&(plan<=clock||!!t.trigger&&((s.current===t.trigger&&s.started)||s.completed.includes(t.trigger)||s.actualStarts[t.trigger]!=null)))return 'prep';
  if(t.type==='提醒'&&a.planning==='自行安排'&&fstart(s,a)<=clock&&clock<fend(s,a))return 'parallel';
  return 'future';
}

// Preserve overlapping activities and the original intervals on late starts.
export function alignLateStart(data:Seed,s:State,a:Activity,minute:number,legacy=false){
 const planned=basis(s,a).start+(s.offsets[a.id]||0),delta=minute-planned;
 if(delta<=0||(!legacy&&a.id!==data.activities[0].id&&minute<fend(s,a)))return;
 if(legacy)s.endOffsets[a.id]=0;
 for(const x of data.activities.slice(data.activities.indexOf(a))){
  if(!s.completed.includes(x.id))s.offsets[x.id]=(s.offsets[x.id]||0)+delta;
 }
}
