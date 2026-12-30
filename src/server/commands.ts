import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { assert, type ExtraTask, type Person, type State, type Message, type Task } from '../shared/model.js';
import { retainTimes, alignLateStart, canTask, canMoveGuests, canWriteGuests, fstart, fend, fmt, nowMinute, planDelay, resolved } from '../shared/rules.js';
import { seed, seed as defaultSeed } from './seed.js';
import { unitsOf, earlyAllowed, canTick, type Unit } from '../shared/units.js';
import { SEATS, isSeat, seatPos } from '../shared/seats.js';

const text=z.string().trim().min(1).max(4000),short=text.max(200),id=z.string().max(100),names=z.array(short).min(1).max(100);
const audienceChoice=z.discriminatedUnion('mode',[
  z.object({mode:z.literal('all')}).strict(),
  z.object({mode:z.literal('selected'),names}).strict(),
  z.object({mode:z.literal('none')}).strict(),
]);
const schemas={
  'unit.set':z.object({done:z.boolean(),early:z.boolean().optional()}),
  'cast.send':z.object({text:z.string().trim().min(1).max(200)}),
  'cast.withdraw':z.object({}),
  'guest.move':z.object({seat:z.string().refine(isSeat,'座位不存在')}),
  'task.set':z.object({status:z.enum(['pending','done','fallback']),reason:z.string().trim().max(2000).default('')}),
  'task.assign':z.object({who:short,reason:z.string().trim().max(2000).default('')}),
  'extra.create':z.object({name:short,assignees:names,activity:id.default(''),completionMode:z.enum(['shared','individual'])}),
  'extra.assign':z.object({assignees:names,reason:z.string().max(2000).default('')}),
  'extra.report':z.object({who:short,done:z.boolean()}),
  'extra.shared':z.object({done:z.boolean()}),
  'issue.create':z.object({title:short,body:text,activity:id.default(''),task:id.default(''),priority:z.enum(['urgent','later']).default('later')}),
  'issue.assign':z.object({who:z.string().max(100),priority:z.enum(['urgent','later'])}),
  'issue.progress':z.object({body:text}), 'issue.review':z.object({body:text}), 'issue.resolve':z.object({body:text}), 'issue.reopen':z.object({body:text}),
  'message.send':z.object({text, audience:z.array(short).max(100).optional()}),
  'notice.create':z.object({text,targets:z.array(short).max(100).optional(),audiences:z.object({push:audienceChoice,confirm:audienceChoice}).strict().optional(),period:z.enum(['general','activity','important']).optional(),untilActivity:short.optional()}),
  'notice.withdraw':z.object({}),
  'notice.read':z.object({}), 'notice.ack':z.object({}), 'chat.read':z.object({ids:z.array(id).max(5000)}),
  'activity.delay':z.object({minutes:z.number().int().min(-60).max(60).refine(n=>n!==0)}),
  'activity.hold':z.object({hold:z.boolean()}), 'activity.complete':z.object({checkAll:z.boolean().default(false)}), 'activity.start':z.object({}),
  'guest.checkin':z.object({arrived:z.boolean(),reason:z.string().trim().max(1000).default('')}),
  'guest.import':z.object({
    guests:z.array(z.object({id:short,name:short,session:z.enum(['午宴','晚宴']),
      group:z.string().trim().max(200).optional(),host:z.string().trim().max(200).optional(),seat:z.string().refine(v=>v===''||isSeat(v),'座位不存在').optional(),
      cake:z.number().int().min(0).max(50).nullable().optional(),rsvp:z.string().trim().max(100).optional(),
      table:z.number().int().min(1).max(200).optional(),count:z.number().int().min(1).max(50).optional()})).min(1).max(2000),
    tableNames:z.partialRecord(z.enum(['午宴','晚宴']),z.record(z.string().refine(isSeat),z.string().trim().max(100))).optional(),
    // 整份取代：新名單沒有的人會移除，但已報到的人一定保留。
    replace:z.boolean().default(false)}),
  'guest.update':z.object({name:short,session:z.enum(['午宴','晚宴']),table:z.number().int().min(1).max(200),count:z.number().int().min(1).max(50)}),
  'table.set':z.object({field:z.enum(['ready','done','started']),value:z.boolean()}),
  'table.configure':z.object({tables:z.array(z.object({n:z.number().int().min(1).max(200),rule:z.string().max(4000).default(''),items:z.string().max(2000).default(''),method:z.string().max(4000).default(''),fallback:z.string().max(2000).default('')})).max(200)}),
  'resource.update':z.object({status:short,note:z.string().max(4000),url:z.string().max(2000).default('')}),
  'people.update':z.object({kind:z.enum(['couple','controller','staff']),role:short,guestRead:z.boolean(),checkin:z.boolean(),disabled:z.boolean()}),
  'people.create':z.object({name:short,role:short,guestRead:z.boolean().default(false),checkin:z.boolean().default(false)}),
  'settings.update':z.object({eventDate:z.string().refine(s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s,'請填寫有效活動日期'),venue:z.string().max(300),gameRules:z.string().max(8000),gameMinutes:z.number().int().min(1).max(60),confirmed:z.boolean()}),
  'training.clock':z.object({minute:z.number().int().min(0).max(1439)})
};
export type CommandType=keyof typeof schemas;
export const commandSchema=z.object({id:z.string().uuid(),type:z.enum(Object.keys(schemas) as [CommandType,...CommandType[]]),target:id.default(''),data:z.record(z.string(),z.unknown()).default({}),expected:z.record(z.string(),z.number().int().min(0)).default({})}).strict();
export type Command=z.infer<typeof commandSchema>;
export function requiredVersions(c:Command){
  const {type:t,target:i}=c;
  if(t.startsWith('activity.'))return ['schedule'];
  if(t==='unit.set')return [`task:${i}`];
  if(t==='cast.withdraw')return [`cast:${i}`];
  if(t==='task.set')return [`task:${i}`,`assignment:${i}`];
  if(t==='task.assign')return [`assignment:${i}`];
  if(t==='extra.report')return [`extra:${i}`,`extra:${i}:${c.data.who}`];
  if(t.startsWith('extra.')&&t!=='extra.create')return [`extra:${i}`];
  if(t.startsWith('issue.')&&t!=='issue.create')return [`issue:${i}`];
  if(t==='guest.checkin'||t==='guest.update'||t==='guest.move')return [`guest:${i}`];
  if(t==='guest.import')return ['guestlist'];
  if(t==='table.set')return ['tables',`table:${i}`];
  if(t==='table.configure')return ['tables'];
  if(t==='resource.update')return [`resource:${i}`];
  if(t.startsWith('people.'))return ['people'];
  if(t==='settings.update')return ['settings'];
  if(t==='training.clock')return ['clock'];
  return [];
}
export function applyCommand(s:State,p:Person,c:Command,mode:string,at=new Date(),gasNotices=false,seed=defaultSeed) {
  // Discriminated schemas reject untrusted payloads before any state change.
  const d=schemas[c.type].parse(c.data) as Record<string,any>;
  const clock=nowMinute(s,mode,at),time=fmt(clock),iso=at.toISOString(),changed=new Set<string>();
  const admin=()=>assert(p.admin,403,'此操作僅限活動主人與總控。','FORBIDDEN');
  const member=(name:string)=>assert(s.people.some(x=>x.name===name&&!x.disabled),422,'找不到可使用的工作人員。');
  const members=(ns:string[])=>{assert(new Set(ns).size===ns.length,422,'人員不可重複。');ns.forEach(member);};
  const activity=(aid:string)=>{const a=seed.activities.find(a=>a.id===aid);assert(a,404,'活動不存在。');return a;};
  const task=()=>{const t=seed.tasks.find(t=>t.id===c.target&&t.type==='勾選'&&t.scope!=='每桌');assert(t,404,'工作不存在或不是單次確認。');return t;};
  const extra=()=>{const t=s.extra.find(t=>t.id===c.target);assert(t,404,'臨時工作不存在。');assert(p.admin||t.assignees.includes(p.name)||t.createdBy===p.name,403,'無權查看此交辦。','FORBIDDEN');return t;};
  const extraDone=(t:ExtraTask)=>t.completionMode==='shared'?!!t.sharedResult:t.assignees.every(n=>!!t.responses[n]);
  const issue=()=>{const x=s.issues.find(x=>x.id===c.target);assert(x,404,'異常不存在。');assert(p.admin||x.by===p.name||x.assignee===p.name||x.participants?.includes(p.name),403,'無權處理此異常。','FORBIDDEN');return x;};
  const message=(text:string,type:Message['type']='system',other:Partial<Message>={})=>s.messages.push({id:randomUUID(),by:type==='system'?'系統':p.name,text,time,at:iso,type,mentions:[],...other});
  const admins=s.people.filter(x=>x.admin&&!x.disabled).map(x=>x.name);
  const audience=(ns:string[])=>[...new Set([...admins,...ns].filter(Boolean))];
  const history=(t:ExtraTask,text:string)=>t.history.push({actor:p.name,time,text});
  const notifyExtra=(t:ExtraTask,verb:string,ns=t.assignees)=>message(`${verb}：「${t.name}」 · 發起：${t.createdBy} · 指派：${t.assignees.join('、')}`,'system',{audience:audience([t.createdBy,...ns]),mentions:ns.filter(n=>n!==p.name),taskId:t.id});
  const cast=(text:string,other:Partial<Message>={})=>message(text,'cast',{actor:p.name,...other});
  // 打勾或取消。提醒類記在 unitDone；確認類同時更新 taskState，因為它會擋住下一段開始。
  const mark=(u:Unit,on:boolean)=>{
    if(on)s.unitDone[u.key]={actor:p.name,time,at:iso};else delete s.unitDone[u.key];
    changed.add(`task:${u.key}`);
    if(u.t.type!=='勾選')return;
    s.taskState[u.t.id]=on?'done':'pending';(s.taskNotes[u.t.id]??=[]).push({who:p.name,time,at:iso,body:on?'已確認':'重新開啟'});
    if(on)for(const x of s.issues.filter(x=>x.task===u.t.id&&x.state!=='resolved')){x.state='resolved';x.notes.push({who:p.name,time,at:iso,body:'工作已打勾完成，狀況解除'});changed.add(`issue:${x.id}`);}
  };
  let description=c.type as string,skipVersion=false;
  switch(c.type){
    case 'unit.set':{
      const t=seed.tasks.find(t=>t.id===c.target.split('@')[0]&&t.scope!=='每桌'),u=t&&unitsOf(seed,s,t).find(u=>u.key===c.target);
      assert(u,404,'這件工作不存在，或已經換人負責。');assert(canTick(p,u),403,'這不是你的工作，請負責人或管理者打勾。','FORBIDDEN');
      if(d.early)assert(earlyAllowed(u),403,"這項工作需要現場確認。","FORBIDDEN");
      if(!!u.done===d.done){skipVersion=true;break;}
      mark(u,d.done);description=`${d.done?'打勾':'取消打勾'}：${u.title}（${u.names.join('、')}）`;break;
    }
    case 'cast.send':{cast(d.text);description='發廣播：'+d.text;break;}
    case 'cast.withdraw':{
      const m=s.messages.find(m=>m.id===c.target&&(m.type==='cast'||m.type==='notice'));assert(m,404,'找不到這則廣播。');
      assert(p.admin||(m.actor||m.by)===p.name,403,'只有發的人或管理者可以撤下。','FORBIDDEN');
      if(m.withdrawn){skipVersion=true;break;}
      m.withdrawn={by:p.name,at:iso,time,reason:'manual'};description='撤下廣播：'+m.text;changed.add(`cast:${m.id}`);break;
    }
    case 'guest.move':{
      assert(canMoveGuests(p),403,'沒有換桌權限。','FORBIDDEN');const g=s.guests.find(g=>g.id===c.target);assert(g,404,'賓客不存在。');
      if(g.seat===d.seat){skipVersion=true;break;}
      const name=(id?:string)=>id?(s.tableNames[g.session]?.[id]||'')+'（'+seatPos(id)+'）':'未安排';
      description=`換桌：${g.name} ${name(g.seat)} → ${name(d.seat)}`;g.seat=d.seat;changed.add(`guest:${g.id}`);break;
    }
    case 'task.set':{
      const t=task();assert(canTask(s,p,t),403,'僅指定回報人或管理者可確認。','FORBIDDEN');
      assert(!s.issues.some(x=>x.task===t.id&&x.state!=='resolved'),409,'請先處理關聯異常，再依實際判準確認。');
      if(d.status==='fallback'){admin();assert(t.gate!=='安全必要',422,'安全必要項目不可略過或採備案通過。');assert(d.reason,422,'請記錄實際採用的備案。');}
      s.taskState[t.id]=d.status;(s.taskNotes[t.id]??=[]).push({who:p.name,time,at:iso,body:`${d.status==='done'?'已確認':d.status==='pending'?'重新開啟':'採用備案'}${d.reason?'：'+d.reason:''}`});
      description=`${t.name} → ${d.status}`;changed.add(`task:${t.id}`);break;
    }
    case 'task.assign':{admin();const t=task();member(d.who);s.overrides[t.id]=d.who;description=`「${t.name}」改由 ${d.who} 負責${d.reason?'：'+d.reason:''}`;(s.taskNotes[t.id]??=[]).push({who:p.name,time,at:iso,body:description});message(description,'system',{audience:audience([t.reporter,d.who]),mentions:[d.who]});changed.add(`assignment:${t.id}`);break;}
    case 'extra.create':{
      admin();members(d.assignees);if(d.activity)activity(d.activity);
      const t:ExtraTask={id:'NEW-'+randomUUID(),activity:d.activity,name:d.name,when:'現場',type:'勾選',owner:d.assignees.join('／'),reporter:'',scope:'單次',gate:'不阻擋',criteria:'完成臨時交辦',createdBy:p.name,createdAt:time,assignees:d.assignees,completionMode:d.completionMode,responses:{},sharedResult:null,history:[]};s.extra.push(t);history(t,'建立交辦：'+t.assignees.join('、'));cast(`臨時交辦：${t.name}\n請 ${t.assignees.join('、')} 協助`,{taskId:t.id});description='新增臨時交辦：'+t.name;changed.add(`extra:${t.id}`);break;
    }
    case 'extra.assign':{admin();const t=extra();assert(!extraDone(t),409,'已完成交辦需先重新開啟。');members(d.assignees);const old=t.assignees;t.assignees=d.assignees;t.owner=d.assignees.join('／');history(t,`調整指派：${old.join('、')} → ${t.owner}；${d.reason}`);cast(`交辦換人：${t.name}\n請 ${t.assignees.join('、')} 協助`,{taskId:t.id});description='調整協助人員：'+t.name;changed.add(`extra:${t.id}`);break;}
    case 'extra.report':{const t=extra();assert(t.completionMode==='individual'&&t.assignees.includes(d.who),422,'不是此人的各自回報工作。');assert(p.admin||p.name===d.who,403,'不能代替他人回報。','FORBIDDEN');if(d.done)t.responses[d.who]={actor:p.name,time,at:iso};else delete t.responses[d.who];description=`${d.who} ${d.done?'已完成':'撤回完成'}：${t.name}`;history(t,description);notifyExtra(t,extraDone(t)?'交辦已全部完成':'交辦進度更新',[t.createdBy,d.who]);changed.add(`extra:${t.id}:${d.who}`);break;}
    case 'extra.shared':{const t=extra();assert(t.completionMode==='shared'&&(p.admin||t.assignees.includes(p.name)),403,'無權回報共同交辦。','FORBIDDEN');assert(d.done||p.admin||t.sharedResult?.actor===p.name,403,'只有原回報者或管理者可撤回。','FORBIDDEN');t.sharedResult=d.done?{actor:p.name,time,at:iso}:null;description=`${d.done?'回報整體完成':'重新開啟'}：${t.name}`;history(t,description);notifyExtra(t,description);changed.add(`extra:${t.id}`);break;}
    case 'issue.create':{
      if(d.activity)activity(d.activity);
      const t=d.task?seed.tasks.find(t=>t.id===d.task):undefined;
      if(d.task){assert(t&&canTask(s,p,t),403,'無權對此工作回報。','FORBIDDEN');assert(t.scope!=='每桌',422,'請使用逐桌遊戲工具。');}
      let x=d.task?s.issues.find(x=>x.task===d.task&&x.state!=='resolved'):undefined;
      if(x)x.notes.push({who:p.name,time,at:iso,body:d.body});else {x={id:randomUUID(),activity:t?.activity||d.activity,task:d.task,title:t?.name||d.title,body:d.body,by:p.name,assignee:t?(s.overrides[t.id]||t.reporter):'',priority:d.priority,state:'open',notes:[]};s.issues.push(x);}
      if(t&&!resolved(s,t)){s.taskState[t.id]='issue';changed.add(`task:${t.id}`);}
      message('回報異常：「'+x.title+'」','system',{audience:audience([x.by,x.assignee]),mentions:audience([x.assignee]).filter(n=>n!==p.name),issueId:x.id});description='回報異常：'+x.title;changed.add(`issue:${x.id}`);break;
    }
    case 'issue.assign':{admin();const x=issue();assert(x.state!=='resolved',409,'異常已結案。');if(d.who)member(d.who);const old=x.assignee;x.assignee=d.who;x.assignedBy=p.name;x.priority=d.priority;x.participants=[...new Set([...(x.participants||[]),old].filter(Boolean))];description=`分派異常 ${x.title}：${old||'未分派'} → ${d.who||'未分派'}`;x.notes.push({who:p.name,time,at:iso,body:description});message(description,'system',{audience:audience([x.by,...x.participants,x.assignee]),mentions:[d.who].filter(Boolean),issueId:x.id});changed.add(`issue:${x.id}`);break;}
    case 'issue.progress': case 'issue.review': case 'issue.resolve': case 'issue.reopen':{
      const x=issue();assert(p.admin||x.by===p.name||x.assignee===p.name,403,'無權回覆此異常。','FORBIDDEN');
      if(c.type==='issue.resolve'||c.type==='issue.reopen')admin();if(c.type==='issue.review')assert(x.assignee===p.name,403,'僅指定處理人可送交確認。');
      assert(c.type==='issue.reopen'?x.state==='resolved':x.state!=='resolved',409,'異常狀態已改變。');
      x.state=c.type==='issue.resolve'?'resolved':c.type==='issue.review'?'review':c.type==='issue.reopen'?'open':'processing';x.notes.push({who:p.name,time,at:iso,body:d.body});
      if(x.task){if(c.type==='issue.resolve'&&s.taskState[x.task]==='issue')s.taskState[x.task]='pending';if(c.type==='issue.reopen')s.taskState[x.task]='issue';changed.add(`task:${x.task}`);}
      description=`異常 ${x.title} → ${x.state}`;message(description,'system',{audience:audience([x.by,x.assignee,...(x.participants||[])]),mentions:audience([x.by,x.assignee]).filter(n=>n!==p.name),issueId:x.id});changed.add(`issue:${x.id}`);break;
    }
    case 'message.send':{if(d.audience)members(d.audience);const scope=d.audience?[...new Set([...d.audience,p.name])]:undefined;message(d.text,'chat',{audience:scope,mentions:s.people.filter(x=>x.name!==p.name&&!x.disabled&&d.text.includes('@'+x.name)&&(!scope||scope.includes(x.name))).map(x=>x.name)});description='傳送訊息';break;}
    case 'notice.create':{
      admin();
      const enabled=mode==='training'||gasNotices;
      assert((d.targets!==undefined)!==(d.audiences!==undefined),422,'請設定推播及確認對象。');
      assert(enabled||!d.audiences,403,'分開設定對象僅開放演練。');
      if(gasNotices&&d.audiences)assert(d.audiences.push.mode==='none',422,'手機推播尚未啟用。');
      const resolveChoice=(choice:z.infer<typeof audienceChoice>)=>{
        if(choice.mode==='none')return [];
        if(choice.mode==='all')return s.people.filter(x=>!x.disabled&&x.name!==p.name).map(x=>x.name);
        members(choice.names);
        assert(!choice.names.includes(p.name),422,'對象不可包含發布者本人。');
        return choice.names;
      };
      if(d.targets)members(d.targets);
      const targets=d.audiences?resolveChoice(d.audiences.confirm):d.targets.filter((n:string)=>n!==p.name);
      const recipients=d.audiences?{pushTargets:resolveChoice(d.audiences.push),pushMode:d.audiences.push.mode,confirmMode:d.audiences.confirm.mode}:{};
      assert(enabled||(!d.period&&!d.untilActivity),403,'公告期限僅開放演練。');
      const period=d.period||'general';
      if(period==='activity'){
        assert(d.untilActivity,422,'請選擇公告結束的活動。');
        activity(d.untilActivity);
        assert(!s.completed.includes(d.untilActivity),409,'這個活動已結束，請重新選擇。');
      }else assert(!d.untilActivity,422,'只有活動公告能指定活動。');
      message(d.text,'notice',{targets,...recipients,acks:[],ackTimes:{},
        ...(enabled?{period,untilActivity:d.untilActivity}:{})});
      description='發布公告';break;
    }
    case 'notice.withdraw':{
      assert(gasNotices||mode==='training',403,'撤下公告僅開放演練。');admin();
      const m=s.messages.find(x=>x.type==='notice'&&x.id===c.target);
      assert(m,404,'公告不存在。');assert(!m.withdrawn,409,'這則公告已撤下。');
      m.withdrawn={by:p.name,at:iso,time,reason:'manual'};description='手動撤下公告';break;
    }
    case 'notice.read':case 'notice.ack':{
      const m=s.messages.find(m=>m.id===c.target&&m.type==='notice');assert(m,404,'公告不存在。');
      assert(!m.withdrawn,409,'公告已撤下，收件紀錄已封存。');
      if(c.type==='notice.ack'&&m.confirmMode)assert(m.targets?.includes(p.name),403,'你不在這則公告的確認名單內。');
      s.noticeRead[p.name]=[...new Set([...(s.noticeRead[p.name]||[]),m.id])];
      if(c.type==='notice.ack'&&m.by!==p.name&&!m.acks?.includes(p.name)){
        (m.acks??=[]).push(p.name);(m.ackTimes??={})[p.name]=time;
      }
      description=c.type==='notice.ack'?'確認收到公告':'閱讀公告';break;
    }
    case 'chat.read':{const visible=s.messages.filter(m=>m.type!=='notice'&&(!m.audience||m.audience.includes(p.name))&&d.ids.includes(m.id));s.seen[p.name]=[...new Set([...(s.seen[p.name]||[]),...visible.map(m=>m.id)])];description='閱讀訊息';break;}
    case 'activity.delay':{admin();assert(mode==='training'||s.settings.eventDate,422,'請先在活動設定填寫正式活動日期。');for(const x of planDelay(seed,s,c.target,d.minutes,clock)){s.offsets[x.id]=(s.offsets[x.id]||0)+x.ds;s.endOffsets[x.id]=(s.endOffsets[x.id]||0)+x.de-x.ds;}description=`${activity(c.target).name} ${d.minutes>0?'延後':'提前'} ${Math.abs(d.minutes)} 分鐘`;cast(`「${activity(c.target).name}」${d.minutes>0?'延後':'提前'} ${Math.abs(d.minutes)} 分鐘，後面的時間一起調整（${p.name}）`);changed.add('schedule');break;}
    case 'activity.hold':{admin();assert(s.started&&!s.completed.includes(s.current),409,'沒有進行中的活動。');s.hold=d.hold;description=(d.hold?'等待：':'解除等待：')+activity(s.current).name;changed.add('schedule');break;}
    case 'activity.complete':{
      admin();assert(c.target===s.current&&s.started&&!s.completed.includes(s.current),409,'目前活動已改變或尚未開始。');const a=activity(s.current);assert(clock>=fstart(s,a),422,'結束時間不可早於開始時間。');
      if(d.checkAll)for(const t of seed.tasks.filter(t=>t.activity===a.id&&t.scope!=='每桌'))for(const u of unitsOf(seed,s,t))if(!u.done)mark(u,true);
      if(a.id==='D11')assert(seed.tasks.filter(t=>t.activity==='D11'&&t.type==='勾選').every(t=>resolved(s,t)),409,'撤場交接尚未全部確認，不能顯示全日結案。');
      const delta=clock-fend(s,a);s.actualEnds[a.id]=clock;s.completed.push(a.id);let shift=delta;
      if(gasNotices||mode==='training')for(const m of s.messages){
        if(m.type==='notice'&&m.period==='activity'&&m.untilActivity===a.id&&!m.withdrawn)
          m.withdrawn={by:p.name,at:iso,time,reason:'activity'};
      }
      for(const x of seed.activities.filter(x=>seed.activities.indexOf(x)>seed.activities.indexOf(a)&&!s.completed.includes(x.id))){if(x.id==='D01'&&fstart(s,x)+shift<x.start)shift=x.start-fstart(s,x);s.offsets[x.id]=(s.offsets[x.id]||0)+shift;}
      description=`結束 ${a.name}，實際 ${time}`;message(description+'，後續預計時間已重算。');changed.add('schedule');break;
    }
    case 'activity.start':{
      admin();assert(mode==='training'||s.settings.eventDate,422,'請先填寫活動日期。');assert(clock>=0&&clock<1440,422,'只能在活動日期開始活動。');
      const n=s.started?seed.activities.find((a,i)=>i>seed.activities.findIndex(a=>a.id===s.current)&&!s.completed.includes(a.id)):seed.activities[0];
      assert(n&&n.id===c.target&&(!s.started||s.completed.includes(s.current)),409,'請先結束目前活動，再開始下一段。');
      assert(seed.tasks.filter(t=>t.activity===n.id&&t.type==='勾選'&&t.when==='開始前'&&t.gate!=='不阻擋'&&t.scope!=='每桌').every(t=>resolved(s,t)),409,'必要準備尚未全部確認。');
      alignLateStart(seed,s,n,clock);s.started=true;s.current=n.id;s.actualStarts[n.id]=clock;s.hold=false;description='開始 '+n.name;message(description);changed.add('schedule');break;
    }
    case 'guest.checkin':{assert(canWriteGuests(p),403,'沒有賓客報到權限。','FORBIDDEN');const g=s.guests.find(g=>g.id===c.target);assert(g,404,'賓客不存在。');if(g.arrived===d.arrived){skipVersion=true;break;}if(!d.arrived)assert(d.reason,422,'請填寫更正原因。');g.arrived=d.arrived;g.at=d.arrived?time:'';g.by=d.arrived?p.name:'';description=`${d.arrived?'確認到場':'撤回報到'}：${g.name} · ${g.session}${d.reason?' · '+d.reason:''}`;changed.add(`guest:${g.id}`);break;}
    case 'guest.import':{admin();const gs=d.guests as Omit<State['guests'][number],'arrived'|'at'|'by'>[];assert(new Set(gs.map(g=>g.id)).size===gs.length,422,'匯入 ID 重複。');for(const g of gs){const old=s.guests.find(x=>x.id===g.id);if(old)Object.assign(old,g);else s.guests.push({...g,arrived:false,at:'',by:''});changed.add(`guest:${g.id}`);}let gone=0;if(d.replace){const keep=new Set(gs.map(g=>g.id)),before=s.guests.length;s.guests=s.guests.filter(g=>keep.has(g.id)||g.arrived);gone=before-s.guests.length;}
      if(d.tableNames)s.tableNames={...s.tableNames,...d.tableNames};
      description='匯入賓客名單 '+gs.length+' 筆'+(gone?'，移除 '+gone+' 筆':'')+'（保留到場紀錄）';changed.add('guestlist');break;}
    case 'guest.update':{admin();const g=s.guests.find(g=>g.id===c.target);assert(g,404,'賓客不存在。');Object.assign(g,d);description='更新賓客：'+g.name;changed.add(`guest:${g.id}`);changed.add('guestlist');break;}
    case 'table.set':{assert(p.admin||p.name==='婕儀',403,'沒有逐桌確認權限。','FORBIDDEN');let t=s.tables.find(t=>t.n===Number(c.target));if(!t&&/^\d+$/.test(c.target)&&SEATS[Number(c.target)-1])s.tables.push(t={n:Number(c.target),ready:false,done:false});assert(t,404,'桌次不存在。');if(d.field==='ready'){assert(!t.done,409,'請先撤回完成狀態再調整道具。');t.ready=d.value;}else if(d.field==='done'){assert(t.ready,409,'請先確認本桌道具。');t.done=d.value;if(d.value){t.finishedAt=iso;t.elapsed=t.startedAt?Math.max(0,Math.floor((at.getTime()-Date.parse(t.startedAt))/1000)):0;}else {delete t.finishedAt;delete t.elapsed;}}else{admin();assert(t.ready&&!t.done,409,'本桌尚未就緒或已完成。');assert(mode==='training'||s.settings.confirmed,409,'正式遊戲規則尚未確認。');if(d.value)t.startedAt=iso;else delete t.startedAt;}description=`第 ${t.n} 桌 ${d.field} → ${d.value}`;changed.add(`table:${t.n}`);break;}
    case 'table.configure':{admin();const ts=d.tables as State['tables'];assert(new Set(ts.map(t=>t.n)).size===ts.length,422,'桌號不可重複。');assert(!s.tables.some(t=>(t.done||t.startedAt)&&!ts.some(x=>x.n===t.n)),409,'已有遊戲紀錄的桌次不能刪除。');s.tables=ts.map(t=>Object.assign({ready:false,done:false},s.tables.find(x=>x.n===t.n)||{},t));description='設定實際遊戲桌次';changed.add('tables');break;}
    case 'resource.update':{admin();assert(seed.resources.some(r=>r.id===c.target),404,'資源不存在。');if(d.url){const u=new URL(d.url);assert(u.protocol==='https:',422,'素材連結必須使用 HTTPS。');}s.resourceEdits[c.target]={...s.resourceEdits[c.target],...d,hasLink:!!d.url};description='更新資源 '+c.target;changed.add(`resource:${c.target}`);break;}
    case 'people.update':{admin();const x=s.people.find(x=>x.name===c.target);assert(x,404,'人員不存在。');const isAdmin=d.kind!=='staff';assert(!(x.name===p.name&&d.disabled),422,'不能停用自己的帳號。');assert(!x.admin||isAdmin&&!d.disabled||s.people.some(y=>y.name!==x.name&&y.admin&&!y.disabled),422,'至少保留一位啟用中的管理者。');Object.assign(x,d,{admin:isAdmin,guestRead:d.guestRead||d.checkin});description='調整人員權限／狀態：'+x.name;changed.add('people');break;}
    case 'people.create':{admin();assert(!s.people.some(p=>p.name===d.name),409,'人員名稱已存在。');s.people.push({name:d.name,role:d.role,kind:'staff',guestRead:d.guestRead||d.checkin,checkin:d.checkin,admin:false});description='新增工作人員：'+d.name;changed.add('people');break;}
    case 'settings.update':{admin();s.settings={...s.settings,...d};description='更新活動設定';changed.add('settings');changed.add('schedule');break;}
    case 'training.clock':{admin();assert(mode==='training',403,'正式環境沒有演練時鐘。');s.trainingClock=d.minute;description='設定演練時鐘 '+fmt(d.minute);changed.add('clock');break;}
  }
  if(c.type.startsWith('activity.'))retainTimes(s,seed.activities,c.type==='activity.delay'?c.target:'');
  if(!['chat.read','notice.read'].includes(c.type)&&!(skipVersion&&changed.size===0))s.logs.unshift({id:randomUUID(),who:p.name,text:description,time,at:iso,type:c.type,target:c.target});
  for(const key of changed)s.versions[key]=(s.versions[key]||0)+1;
  return {changed:[...changed],skipVersion,description};
}
