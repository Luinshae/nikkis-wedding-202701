let openLater,planWho="",planPhase="";
function flowMenu(){
 if(!person.admin||!state.started||state.completed.includes(state.current)){if(modal.open)modal.close();return}
 modalOpen("流程控制",'<p class="muted">'+esc(curr().name)+'</p>'+rowlink("調整時間","修改預計結束時間","delay:"+state.current)+rowlink(state.hold?"解除暫停":"暫停",state.hold?"繼續目前活動":"暫時停在這一段","hold",{arrow:false})+rowlink("結束這一段","先查看未完成工作，再確認結束","confirmcomplete",{arrow:false}))
}
/* ---------- 工作單位（規則在 shared/units.ts） ---------- */
const units=t=>unitsOf(D,state,t);
function allUnits(){return allTasks().flatMap(units)}
function unitWhen(u){const a=act(u.t.activity);
 if(!a||isExtra(u.t))return "now";if(practice&&!state.started)return "future";if(state.completed.includes(a.id))return "carry";
 if((u.t.id==="L07-R02"||u.t.id==="P02-R01")&&unitTime(u)>clock)return "future";
 if(practice&&fstart(a)<=clock&&clock<fend(a)&&a.id!==state.current&&fstart(a)<fend(curr()))return "now";
 if(running(a.id)||state.actualStarts[a.id]!=null)return "now";
 if(u.t.when==="開始前"&&(unitTime(u)<=clock||triggerActive(u.t)))return "now";
 if(a.planning==="自行安排"&&fstart(a)<=clock&&clock<fend(a))return "now";
 return "future"}
const mineUnit=u=>u.names.includes(person.name);
const canTick=u=>sharedCanTick(person,u);
function canTask(t){return person.admin||units(t).some(mineUnit)}
let openUnits=new Set(),justDone=new Set();
const linkedIssue=t=>state.issues.find(x=>x.task===t.id&&issueOpen(x));
// 打勾：畫面先變，再送到伺服器；沒網路時先記在這支手機。
function setDone(u,on){
 const t=u.t;
 if(isExtra(t))return t.completionMode==="individual"?tap("extra.report",t.id,{who:u.names[0],done:on}):tap("extra.shared",t.id,{done:on});
 if(!net.online&&t.gate==="安全必要"){toast("這是安全確認，要連上網路才能打勾",4000);return false}
 return tap("unit.set",u.key,{done:on})}
function unitRow(u,showWho=false,compact=false){
 const d=u.done,open=openUnits.has(u.key),a=act(u.t.activity),late=!d&&unitWhen(u)==="carry",issue=!d&&linkedIssue(u.t),proxy=d?.actor&&!u.names.includes(d.actor);
 const others=u.names.filter(n=>n!==person.name&&!(person.admin&&u.who.includes(n)));
 const prep=a&&!late&&!isExtra(u.t)&&(u.t.id==="L07-R02"||(u.t.when==="開始前"&&!running(a.id)&&state.actualStarts[a.id]==null));
 const sub=[compact?"":fmt(unitTime(u)),!compact&&prep?"提前準備 · "+(u.t.id==="L07-R02"?act("L08").name:a.name):"",late?"前一段沒勾："+a.name:"",isExtra(u.t)?u.t.createdBy+" 臨時交辦":"",showWho?u.names.join("、"):!compact&&others.length&&!d?"和 "+others.join("、")+" 一起，一人勾就好":"",proxy?d.actor+" 代勾 "+d.time:""].filter(Boolean).join(" · ");
 return '<div class="it '+(compact?"compact-task ":"")+(d?"is-done":"")+'">'+(!canTick(u)?"":'<button class="tick" role="checkbox" aria-checked="'+!!d+'" aria-label="'+esc(u.title)+'" data-action="tick:'+esc(u.key)+'"><i></i></button>')+'<button class="it-main" aria-expanded="'+open+'" data-action="unit:'+esc(u.key)+'">'+(compact?'<time>'+fmt(unitTime(u))+'</time>':"")+'<b>'+esc(u.title)+'</b>'+(sub?'<small class="'+(late?"state-bad":"")+'">'+esc(sub)+'</small>':"")+(issue?'<small class="state-bad">有狀況，處理中</small>':"")+'</button></div>'+(open?unitMore(u):"")}
function unitMore(u){const t=u.t,line=(k,v)=>v?'<p><b>'+k+'</b><span>'+esc(v)+'</span></p>':"";return '<div class="it-more">'+(a=>a?line("環節",a.name+" · "+fmt(fstart(a))+" 開始")+line("共同負責",u.names.length>1?u.names.join("、")+(isExtra(t)&&t.completionMode==="individual"?"":"（一人勾選即可）"):""):"")(act(t.activity))+(isExtra(t)?line("進度",extraProgress(t)) :t.sheetDetail?line("工作內容",t.criteria)+line("出狀況時",t.fallback):(t.id==="L07-R02"?"":line(t.id==="P02-R01"?"原訂時間":"完成標準",t.id==="P02-R01"?t.criteria.replace("，","\n"):t.criteria)+line("出狀況時",t.fallback)))+'<div class="row wrap">'+(canTick(u)&&!isExtra(t)?btn(ic("alert")+" 回報狀況","report:"+t.id,"slim"):"")+(person.admin&&isExtra(t)&&!extraDone(t)?btn("調整人員","extraassign:"+t.id,"slim"):person.admin&&t.type==="勾選"&&!isResolved(t)?btn("換人負責","assign:"+t.id,"slim"):"")+'</div></div>'}

/* ---------- 活動還沒開始 ---------- */
function beforeCard(controls){
 const day=practice?"演練":state.settings.eventDate,n=D.activities[0],left=clock<0?Math.ceil(-clock/1440):0,missing=metrics(n).items.filter(t=>!isResolved(t)).length;
 const head=practice?"等待開始":!day?"還沒設定活動日期":left?"還有 "+left+" 天":"還沒開始";
 const sub=practice?"原訂 "+fmt(n.start)+"–"+fmt(n.end)+" · "+n.name:!day?(person.admin?"設定後才能開始流程":"等主辦人設定"):day.replaceAll("-","/")+"　"+fmt(fstart(n))+" "+n.name;
 const go=!controls||!person.admin?"":!day?'<div class="actions">'+btn("設定活動日期","day","solid")+'</div>':left||clock>=1440?'<div class="actions">'+btn("修改日期","day")+'</div>':'<div class="actions">'+btn("開始「"+esc(n.name)+"」","go","solid",missing?"disabled":"")+'</div>'+(missing?'<div class="row spread" style="margin-top:8px"><span>還差 '+missing+' 項必要確認</span>'+btn("去確認","prep")+'</div>':"");
 return hero("","準備中","",head,'<div class="when"><span>'+esc(sub)+'</span></div>')+(go?'<div class="focus-tools">'+go+'</div>':"")}

/* ---------- 目前環節（現在、流程共用），超時整塊變紅 ---------- */
function nowCard(controls){
 if(!state.started)return beforeCard(controls);
 const a=curr(),n=next(),ended=state.completed.includes(a.id),over=ended||state.hold?0:clock-fend(a),left=ended?0:-over;
 const missing=ended&&n?metrics(n).items.filter(t=>!isResolved(t)).length:0;
 const zero=!ended&&!state.hold&&fend(a)<=fstart(a),flag="",soon=!ended&&!state.hold&&over<=0&&left<=5;
 const canControl=controls&&person.admin&&!ended;
 const buttons=controls&&person.admin&&ended?(n?'<div class="actions">'+btn("開始「"+esc(n.name)+"」","go","solid",missing?"disabled":"")+'</div>'+(missing?'<div class="row spread" style="margin-top:8px"><span>還差 '+missing+' 項必要確認</span>'+btn("去確認","prep")+'</div>':""):""):"";
 const shifted=fstart(a)!==a.start||fend(a)!==a.end;
 const planned=shifted?'<small class="muted">系統原排程 '+fmt(a.start)+'–'+fmt(a.end)+'</small>':"";
 return flag+hero("",(ended?"剛結束":"現在")+" · "+a.phase,ended?"":state.hold?chip("暫停中","warn"):zero?chip("結束時間待確認","warn"):over>0?chip("已超時 "+over+" 分鐘","bad"):soon?chip("剩 "+left+" 分鐘","warn"):chip("進行中"),a.name,
  '<div class="when"><span>'+(zero?fmt(fstart(a))+" 開始":(ended?"實際 "+fmt(fstart(a))+"–"+fmt(fend(a)):"開始 "+fmt(fstart(a))+" · 預計結束 "+fmt(fend(a))))+'</span>'+btn("活動詳情","activity:"+a.id,"ghost slim")+'</div>'+planned+progress(canControl)+(n?'<div class="next-line"><small>下一段 · '+(state.hold?'暫停中':fmt(fstart(n)))+'</small><b>'+esc(n.name)+'</b>'+btn('工作 ›','jumpnext','ghost slim','aria-label="查看下一段工作"')+'</div>':""))+(over>=10&&person.admin?'<div class="note">已超時 '+over+' 分鐘，請確認是否調整時間或結束這一段。</div>':"")+(buttons?'<div class="focus-tools">'+buttons+'</div>':"")}
function hero(cls,label,badge,title,body){return '<section class="focus sprig '+cls+'"><div class="row spread"><span class="label">'+esc(label)+'</span>'+badge+'</div><h2 class="headline">'+esc(title)+'</h2>'+body+'</section>'}
// 全場進度與到場人數；到場看目前這一餐
function progress(withControl=false){const done=state.completed.length,all=D.activities.length,session=["晚宴","撤場"].includes(curr().phase)?"晚宴":"午宴",g=state.guests.filter(x=>x.session===session&&expected(x));
 const attendance=g.length?'<div class="attendance-count"><small>'+session+'已到場</small><b>'+g.filter(x=>x.arrived).length+' / '+g.length+' 人</b></div>':"";
 return '<div class="overall"><div><small>全場進度　<span>'+done+' / '+all+' 段</span></small><div class="track" role="img" aria-label="已結束 '+done+' 段，共 '+all+' 段"><i style="width:'+Math.round(done/all*100)+'%"></i></div></div>'+attendance+(withControl?btn('<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h3m5 0h10M3 17h10m5 0h3"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/></svg>',"flowmenu","flow-control",'aria-label="流程控制" title="調整時間、暫停或結束這一段" aria-haspopup="dialog"'):"")+'</div>'}

/* ---------- 現在：環節 → 該做的事 ---------- */
function home(){
 const list=allUnits().filter(u=>person.admin||mineUnit(u)).map(u=>({...u,at:unitWhen(u)})),show=list.filter(u=>u.at!=="future"&&(!u.done||justDone.has(u.key))).sort((x,y)=>isExtra(y.t)-isExtra(x.t)||(y.at==="carry")-(x.at==="carry")||unitTime(x)-unitTime(y));
 const done=list.filter(u=>u.done&&u.at==="now"&&!justDone.has(u.key)),next1=list.filter(u=>mineUnit(u)&&u.at==="future"&&!u.done).sort((x,y)=>unitTime(x)-unitTime(y))[0];
 const issues=issueRows().filter(issueOpen).sort((a,b)=>issueUrgent(b)-issueUrgent(a)),urgent=issues.filter(issueUrgent),later=issues.filter(x=>!issueUrgent(x));
 const red=urgent.map(x=>'<button class="urgent" data-action="issue:'+x.id+'">'+ic("alert")+'<span class="grow">'+esc(x.title)+'</span>'+ic("arrow")+'</button>').join("");
 let body;
 if(person.admin){
  const extra=show.filter(u=>isExtra(u.t)),rest=show.filter(u=>!isExtra(u.t)),groups=new Map();const g0=person.name;groups.set(g0,[]);
  for(const p of people)for(const u of rest){const k=u.who.includes(g0)&&u.who.length===1?g0:u.who.join("、");if(u.who[0]===p.name){if(!groups.has(k))groups.set(k,[]);groups.get(k).push(u)}}
  for(const u of rest)if(!people.some(p=>p.name===u.who[0])){const k=u.who.join("、")||"未指定";if(!groups.has(k))groups.set(k,[]);groups.get(k).push(u)}
  const idle=!state.started?[]:people.filter(p=>!p.disabled&&here(D,p.name,state.current)&&!show.some(u=>u.names.includes(p.name))).map(p=>p.name),n=show.filter(u=>!u.done).length;
  body='<div class="preview-link"><p class="section-title">'+(n?"待辦工作 · "+n+" 件":state.started?"大家現在的事都做完了":"開始後，這裡會列出每個人要做的事")+'</p>'+'</div>'+(extra.length?panel("臨時交辦",extra.map(u=>unitRow(u,true,true)).join(""),"tone-gold"):"")+[...groups].filter(([,l])=>l.length).map(([k,l])=>panel(k===g0?k+"（你）":k,l.map(u=>unitRow(u,false,true)).join(""),"who",k)).join("")+(idle.length?'<details class="idle-summary" data-stage-key="idle"><summary>目前無待辦 · '+idle.length+' 人</summary>'+esc(idle.join("、"))+'</details>':"")
 }else body=panel("你現在要做",show.map(u=>unitRow(u,false,true)).join("")||'<div class="empty">現在沒有你的工作</div>',"tone-blue")+(next1&&(!state.started||next1.t.activity!==next()?.id)?panel("你的下一件",'<div class="next1"><b>'+fmt(unitTime(next1))+'　'+esc(next1.title)+'</b>'+(act(next1.t.activity)?.name!==next1.title?'<small>'+esc(act(next1.t.activity)?.name||"")+'</small>':"")+'</div>',"tone-green"):"");
 const future=list.filter(u=>u.at==="future"&&!u.done).sort((a,b)=>unitTime(a)-unitTime(b));
 
 const upcoming=state.started?next():null;
 const soon=future.filter(u=>u.t.activity===upcoming?.id);
 const planned=list.filter(u=>u.at==="future"&&(!u.done||earlyAllowed(u))).sort((a,b)=>unitTime(a)-unitTime(b));
 const lookup=btn(ic("time")+"後續工作安排","laterplan","schedule-entry");
 openLater=(name=person.name)=>{
 const options=person.admin?[person,...people.filter(p=>p.name!==person.name&&!p.disabled)]:[person];
 const target=options.find(p=>p.name===name)||person;
 planWho=target.name;
 const rows=planned.filter(u=>u.names.includes(target.name));
 const phases=[...new Set(rows.map(u=>act(u.t.activity).phase))];
 const picker=person.admin?'<select id="laterWho" aria-label="查看人員">'+options.map(p=>'<option '+(p===target?"selected":"")+' value="'+esc(p.name)+'">'+esc(p.name)+(p===person?"（你）":"")+'</option>').join("")+'</select>':"";
 modalOpen("後續工作安排",picker+(rows.length?'<div class="phasebar">'+phases.map(ph=>'<button type="button">'+esc(ph)+'</button>').join("")+'</div><div id="phaseRows"></div>':'<p class="muted">目前沒有後續工作</p>'));
 const tabs=[...document.querySelectorAll('.phasebar button')];
 function selectPhase(i){
 planPhase=phases[i];
 tabs.forEach((t,j)=>t.setAttribute('aria-pressed',String(i===j)));
 const current=rows.filter(u=>act(u.t.activity).phase===planPhase);
 el("phaseRows").innerHTML=current.map(u=>{
 const ready=canTick(u)&&earlyAllowed(u);
 const tick=ready?'<button class="tick" role="checkbox" aria-checked="'+!!u.done+'" aria-label="'+esc(u.title)+'" data-action="early:'+esc(u.key)+'"><i></i></button>':"";
 const label=ready?(u.done?"已備妥":"可提前完成")+(u.names.length>1?" · 共用一份紀錄":""):act(u.t.activity).name;
 return '<div class="agenda"><time>'+fmt(unitTime(u))+'</time><div>'+esc(u.title)+'<small>'+esc(label)+'</small></div>'+tick+'</div>'
 }).join("");
 }
 tabs.forEach((t,i)=>t.onclick=()=>selectPhase(i));
 if(tabs.length){selectPhase(Math.max(0,phases.indexOf(planPhase)));const tab=tabs[phases.indexOf(planPhase)];tab.parentNode.scrollLeft=Math.max(0,tab.offsetLeft-tab.parentNode.offsetLeft-60)}
 if(el("laterWho"))el("laterWho").onchange=e=>{planPhase="";openLater(e.target.value)};
 };
 if(upcoming){
 const times=new Map();
 for(const u of soon){const t=unitTime(u);if(!times.has(t))times.set(t,[]);times.get(t).push(u)}
 body+='<section id="upnext" tabindex="-1" aria-label="下一段工作"><h3><span class="stage-name"><small>下一段 · '+fmt(fstart(upcoming))+' 開始</small>'+esc(upcoming.name)+'</span></h3>'+(upcoming.prep?'<p class="muted prep-note">'+esc(upcoming.prep)+'</p>':'')+([...times].map(([t,items])=>'<div class="timeslot"><time>'+esc(fmt(t))+(t<fstart(upcoming)?'<small>準備</small>':'')+'</time><div>'+items.map(u=>'<div class="assignment"><span>'+esc(u.title)+'</span>'+(person.admin?'<small>'+esc(u.names.join("、"))+'</small>':"")+'</div>').join("")+'</div></div>').join("")||'<p class="muted">這一段沒有其他待辦</p>')+'</section>'
 }

  const games=(person.admin||person.name==="婕儀")&&running("D08")?btn("逐桌遊戲","page:tables"):"";
 return red+nowCard(true)+body+'<div class="work-tail">'+(later.length?fold("later","其他狀況",later.length,later.map(issueRow).join("")):"")+(done.length?fold("done","已完成",done.length,done.map(u=>unitRow(u,person.admin)).join("")):"")+'<div class="links">'+btn("回報狀況","newissue")+(person.admin?btn("臨時交辦","newtask"):"")+lookup+'</div>'+games+'</div><p class="foot">'+syncText()+'</p>'}
function prepDetail(){const n=next();if(!n)return;modalOpen("開始前的必要確認",'<p class="muted">'+esc(n.name)+'</p>'+metrics(n).items.flatMap(units).sort((a,b)=>!!a.done-!!b.done).map(u=>unitRow(u,true)).join(""))}
function endDialog(){
 const a=curr(),left=aTasks(a.id).flatMap(units).filter(u=>!u.done||justDone.has(u.key)),n=left.filter(u=>!u.done).length;
 modalOpen("結束「"+a.name+"」？",(n?'<p>還有 '+n+' 件待辦，做完的請勾起來：</p>'+left.map(u=>unitRow(u,true)).join(""):'<p>這一段的工作都打勾了。</p>')+'<div class="stack" style="margin-top:16px">'+(n?btn("全部打勾並結束","completeall","primary")+(a.id==="D11"?"":btn("先結束，之後再補勾","complete")):btn("確認結束","complete","primary"))+'</div>')}
// 打勾後重畫；開著的視窗也重畫，但正在填的表單不動，免得打到一半的字不見
const FORM=["prediction","drawpanel","drawpractice","rehearse","delay","announce","newissue","newtask","report","assign","extraassign","issue","day","people","invite","access","accessask","importguests","editresource","castmore","uncast","logout","menu"];
function refresh(){render();if(modal.open&&dlgNow&&!FORM.includes(dlgNow.split(":")[0])){const y=modal.scrollTop,open=[...modal.querySelectorAll("details[data-stage-key][open]")].map(d=>d.dataset.stageKey);action(dlgNow);modal.querySelectorAll("details[data-stage-key]").forEach(d=>d.open=open.includes(d.dataset.stageKey));dlgHead();modal.scrollTop=y}}

// Read-only detail overlay. Never replace the shared seed or mutate stored commands.
let runSheet=null,runAt=0,runPending=false,runError=""
function syncDetail(){
 if(net.demo||runPending||!person||!navigator.onLine||Date.now()-runAt<30000)return
 runPending=true
 api("/api/rundown").then(r=>{
  if(!r?.at){runError=r?.reason==="shape"?"表格欄位或 ID 不一致":"試算表暫時無法讀取";return}
  runSheet=r;runError=""
 }).catch(()=>{runError="同步失敗"}).finally(()=>{
  runAt=Date.now();runPending=false
  if(person&&modal.open&&dlgNow.startsWith("activity:"))refreshSoon()
 })
}
setInterval(()=>{if(!document.hidden&&modal.open&&dlgNow.startsWith("activity:"))syncDetail()},5000)
function dutyRows(raw){
 const rows=[]
 for(const line of raw.split(/[；;\n]+/).map(x=>x.trim()).filter(Boolean)){
  const pair=/^([^：:]{1,80})[：:](.*)$/.exec(line)
  if(!pair||/^\d+$/.test(pair[1])){
   rows.push({who:"",what:line,mine:false});continue
  }
  const who=pair[1].trim(),what=pair[2].trim()
  const ids=who.replace(/姿頤/g,"資頤").replace(/啟瑋/g,"啓瑋")
  const mine=namesIn(ids).includes(person.name)||ids.includes("工作人員")&&person.kind!=="couple"
  rows.push({who,what,mine})
 }
 return rows
}
function actDetail(id){
 const a=act(id);if(!a)return
 syncDetail()
 const sheet=runSheet?.activities[id]||a
 const duties=dutyRows(sheet.people||"")
 const row=d=>'<div class="rd-duty">'+(d.who?'<strong>'+esc(d.who)+'</strong>':'')+'<span>'+esc(d.what)+'</span></div>'
 const mine=duties.filter(d=>d.mine),others=duties.filter(d=>!d.mine)
 const over=state.completed.includes(id)
 const rs=D.resources.filter(r=>(r.activities?.includes(id)||aTasks(id).some(t=>t.resources?.includes(r.id)))&&(person.admin||namesIn(r.owner||"").includes(person.name)))
 const res=rs.length?fold("res","會用到的東西",rs.length,rs.map(r=>rowlink(r.name,"","resource:"+r.id,{cls:"plain"})).join("")):""
 const perTable=D.tasks.filter(t=>t.activity===id&&t.scope==="每桌")
 const gameNotes=perTable.length?fold("table-notes","逐桌確認與提醒",perTable.length,perTable.map(t=>'<p class="other">'+esc((runSheet?.tasks[t.id]||t).name)+'</p>').join("")):""
 const games=id==="D08"&&(person.admin||person.name==="婕儀")?btn("開啟逐桌遊戲","page:tables","fullwidth"):""
 const top=(state.schedulePins?.[id]&&(fstart(a)!==a.start||fend(a)!==a.end)?'<small class="muted">原訂 '+fmt(a.start)+'–'+fmt(a.end)+' · 以下為現場時間</small>':'')+'<div class="row spread"><p class="muted">'+esc(a.phase)+' · '+fmt(fstart(a))+'–'+fmt(fend(a))+(over?" · 已結束":"")+'</p>'+(person.admin&&!over?btn("調整時間","delay:"+id,"slim"):"")+'</div>'
 const us=aTasks(id).flatMap(units)
 const checks=us.filter(u=>u.t.type==="勾選"&&!isExtra(u.t))
 const reminders=us.filter(u=>!isExtra(u.t)&&u.t.type!=="勾選"&&(person.admin||mineUnit(u)))
 const extras=us.filter(u=>isExtra(u.t))
 function renderUnit(u){
  const info=runSheet?.tasks[u.t.id]
  const unit=info?{...u,title:info.name,t:{...u.t,...info,sheetDetail:true}}:u
  return unitRow(unit,true)
 }
 const section=(title,arr)=>arr.length?panel(title,arr.map(renderUnit).join("")):""
 const status=!navigator.onLine?"離線":runError
 const note=status?status+(runSheet?" · 顯示上次同步":" · 顯示內建資料"):runSheet?"已同步試算表 · "+new Date(runSheet.at).toLocaleTimeString("zh-TW",{timeZone:"Asia/Taipei",hour12:false,hour:"2-digit",minute:"2-digit"}):net.demo?"示範資料":"正在同步試算表…"
 const prep=a.prep?'<section><h3>提前準備／提醒</h3><p class="rd-desc">'+esc(a.prep)+'</p></section>':""
 const info='<div class="rd-detail"><section><h3>活動說明</h3><p class="rd-desc">'+esc(sheet.description||"尚未填寫說明")+'</p></section><section class="rd-mine"><h3>我的分工</h3>'+(mine.map(row).join("")||'<p class="muted">這一段沒有指定你的分工</p>')+'</section>'+prep+(others.length?'<section><h3>其他人的分工</h3>'+others.map(row).join("")+'</section>':"")+'</div>'
 const taskList=section("現場確認",checks.filter(u=>person.admin||mineUnit(u)))+
 (!person.admin&&checks.some(u=>!mineUnit(u))?fold("teamchecks","其他人的確認事項",checks.filter(u=>!mineUnit(u)).length,checks.filter(u=>!mineUnit(u)).map(renderUnit).join("")):"")+
 (reminders.length?fold("reminders","工作提醒",reminders.length,reminders.map(renderUnit).join("")):"")+section("臨時交辦",extras)
 modalOpen(a.name,top+info+taskList+gameNotes+games+res+(person.admin&&a.fallback?'<p class="muted">出狀況時：'+esc(a.fallback)+'</p>':"")+'<p class="rd-source muted">'+esc(note)+'</p>')
}
