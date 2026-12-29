/* Schedule only. No clock, session, progress, or command queue mutations. */
function plannedRows(viewer,minute){
 const plan={people:state.people,overrides:state.overrides,unitDone:{},taskState:{}};
 const start=a=>a.start,end=a=>a.end;
 const rows=[];
 for(const t of D.tasks){
  const a=act(t.activity);
  if(!a||t.scope==="每桌"||minute>=a.end)continue;
  for(const u of unitsOf(D,plan,t)){
   if(!viewer.admin&&!u.names.includes(viewer.name))continue;
   const time=unitTime(u,start,end);
   const trigger=t.when==="開始前"&&t.trigger?act(t.trigger):null;
   const reveal=t.when==="開始前"?Math.min(time,trigger?.start??time):
    t.id==="L07-R02"||t.id==="P02-R01"?time:a.start;
   const prep=minute<a.start||t.id==="L07-R02";
   const target=t.id==="L07-R02"?act("L08"):a;
   rows.push({u,a,target,time,reveal,section:minute<reveal?"later":prep?"prep":"now"})
  }
 }
 return rows.sort((x,y)=>x.reveal-y.reveal||x.time-y.time)
}
function rehearsalBody(viewer,minute){
 const rows=plannedRows(viewer,minute);
 const active=D.activities.filter(a=>a.start<=minute&&minute<a.end);
 const nextStage=D.activities.find(a=>a.start>minute);
 const heading=active.length?active.map(a=>esc(a.name)).join("、"):nextStage?"下一段 "+fmt(nextStage.start)+" "+esc(nextStage.name):"今天的流程已結束";
 function line(r){
  const {u,a,target,time,reveal}=r;
  const timeLabel=u.t.when==="交接時"?"交接 "+fmt(time):fmt(time);
  const early=reveal<time&&u.t.when==="開始前"?" · "+fmt(reveal)+" 起提醒":"";
  return '<li data-plan-task="'+esc(u.t.id)+'"><span>'+timeLabel+'</span><div><b>'+esc(u.title)+'</b><small>'+esc(target.name)+early+'</small></div></li>'
 }
 function group(items){
  if(!viewer.admin)return items.map(line).join("");
  const groups=new Map([[viewer.name,[]]]);
  for(const item of items){const k=item.u.who.join("、")||"未指定";if(!groups.has(k))groups.set(k,[]);groups.get(k).push(item)}
  return [...groups].filter(([,l])=>l.length).map(([k,l])=>'<li class="plan-who">'+esc(k)+(k===viewer.name?"（你）":"")+'</li>'+l.map(line).join("")).join("")
 }
 const section=(key,title,items)=>'<section data-plan="'+key+'"><h3>'+title+'</h3>'+(items.length?'<ul>'+group(items)+'</ul>':'<p class="muted">這個時段沒有'+title+'</p>')+'</section>';
 const upcoming=rows.filter(r=>r.section==="later"&&r.u.names.includes(viewer.name)).slice(0,1);
 return '<div class="plan-heading"><strong>'+fmt(minute)+'</strong><span>'+heading+'</span></div><p class="plan-scope">'+esc(viewer.name)+(viewer.admin?" · 管理者，顯示全場":" · 個人工作")+'</p>'+
 section("now","目前工作",rows.filter(r=>r.section==="now"))+
 section("prep","提前準備",rows.filter(r=>r.section==="prep"))+
 (upcoming.length?section("later","個人下一件",upcoming):"")
}
function rehearse(){
 if(!person?.admin)return;
 const names=people.filter(p=>!p.disabled);
 const options=names.map(p=>'<option '+(p.name===person.name?"selected":"")+' value="'+esc(p.name)+'">'+esc(p.name)+'</option>').join("");
 const stages=D.activities.map(a=>'<option value="'+fmt(a.start)+'">'+fmt(a.start)+"　"+esc(a.name)+'</option>').join("");
 modalOpen("演練預覽",'<div class="plan-tools"><div><label>查看角色<select id="planPerson">'+options+'</select></label><label>演練時間<input type="time" id="planTime" value="07:00" required></label></div>'+
 '<select aria-label="跳到環節" id="planStage"><option value="">跳到環節…</option>'+stages+'</select>'+
 '<div class="plan-jump">'+["07:00","07:30","09:00","12:15","18:00"].map(v=>'<button data-minute="'+v+'">'+v+'</button>').join("")+'</div></div>'+
 clockTools()+'<p class="muted plan-note">依原排程預覽，不含臨時交辦或現場進度。角色切換只供查閱。</p><div id="planOutput" aria-live="polite"></div>')
 const time=el("planTime"),who=el("planPerson"),stage=el("planStage"),output=el("planOutput");
 if(practice)time.value=fmt(clock);
 function draw(){
  const viewer=people.find(p=>!p.disabled&&p.name===who.value);
  if(!person?.admin||!viewer){output.textContent="無法查看此角色";return}
  const [h,m]=time.value.split(":").map(Number);
  output.innerHTML=time.value&&time.validity.valid?rehearsalBody(viewer,h*60+m):"請輸入有效時間";
  modal.querySelectorAll("[data-minute]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.minute===time.value)))
 }
 time.oninput=who.onchange=draw;
 stage.onchange=()=>{if(stage.value)time.value=stage.value;stage.value="";draw()};
 modal.querySelectorAll("[data-minute]").forEach(b=>b.onclick=()=>{time.value=b.dataset.minute;draw()});
 draw()
}
