/* 共用狀態與小工具。state 是「伺服器最新資料＋這支手機還沒送出的操作」，畫面一律只讀不改。 */
let D=seed,people=[],state=null,person=null,page="home",guestSession="午宴",guestQuery="",clock=0;
const iconPaths={home:'<path d="M3 11 12 3l9 8v10h-6v-6H9v6H3z"/>',time:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4m8-4v4M8 14h3m3 0h3m-9 4h3"/>',work:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="m8 8 1 1 2-2m2 2h3m-8 5 1 1 2-2m2 2h3"/>',chat:'<path d="M21 11a8 8 0 0 1-8 8H8l-5 3 1-6a8 8 0 1 1 17-5Z"/>',guest:'<circle cx="10" cy="7" r="4"/><path d="M2 21v-2a7 7 0 0 1 14 0v2m1-15a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v1"/>',gear:'<circle cx="12" cy="12" r="3"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8 3 3M5 19l3-3m8-8 3-3"/>',cast:'<path d="M3 10v4h4l9 5V5l-9 5zM19.5 9a4 4 0 0 1 0 6"/>',check:'<path d="m5 12 4 4 10-10"/>',alert:'<path d="M12 3 2 21h20L12 3zM12 9v5m0 3v1"/>',folder:'<path d="M3 6h6l3 3h9v12H3z"/>',arrow:'<path d="m9 18 6-6-6-6"/>',heart:'<path d="M20.8 5.6a5.5 5.5 0 0 0-7.8 0L12 6.7l-1.1-1.1a5.5 5.5 0 1 0-7.8 7.8L12 22l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',send:'<path d="m22 2-7 20-4-9-9-4 20-7zM22 2 11 13"/>'};
function ic(n){return '<span class="icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+(iconPaths[n]||iconPaths.arrow)+'</svg></span>'}
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const el=id=>document.getElementById(id);
const modal=el("modal");
function toast(msg,ms=2600){el("toast").classList.toggle("guest-success",String(msg).includes("已報到"));el("toast").textContent=msg;el("toast").classList.remove("hide");clearTimeout(toast.timer);toast.timer=setTimeout(()=>el("toast").classList.add("hide"),ms)}
function act(id){return D.activities.find(a=>a.id===id)}
function curr(){return act(state.current)}
function idx(id){return D.activities.findIndex(a=>a.id===id)}
function next(){return state.started?D.activities.find((a,i)=>i>idx(state.current)&&!state.completed.includes(a.id)):D.activities[0]}
const running=id=>state.started&&id===state.current;
const fstart=a=>sharedStart(state,a),fend=a=>sharedEnd(state,a);
function allTasks(){return D.tasks.filter(t=>t.scope!=="每桌").map(t=>({...t,reporter:state.overrides[t.id]||t.reporter})).concat(state.extra)}
function aTasks(id){return allTasks().filter(t=>t.activity===id)}
function check(t){return isExtra(t)?(extraDone(t)?"done":state.taskState[t.id]==="issue"?"issue":"pending"):state.taskState[t.id]||"pending"}
function isResolved(t){return check(t)==="done"||check(t)==="fallback"}
const drawManager=()=>!!person?.admin&&!net.demo&&["小綠","姵吟","啓瑋"].includes(person.name)
let drawFlags=null
const writeGuest=()=>canWriteGuests(person),canMove=()=>canMoveGuests(person);
function metrics(a){const ts=aTasks(a?.id).filter(t=>t.type==="勾選"&&t.when==="開始前"&&t.gate!=="不阻擋");return {done:ts.filter(isResolved).length,total:ts.length,items:ts}}
function navItems(){return [["home","home","現在"],["rundown","time","流程"],["chat","cast","廣播"],["guests","guest","賓客"]]}
const BRAND=Object.freeze({name:"王周府・家宴",subtitle:"姵吟 ＆ 啓瑋",mark:"囍"});
const PAGE_TITLE=Object.freeze({rundown:"流程",chat:"廣播",guests:"賓客",tables:"逐桌遊戲",logs:"操作紀錄"});
function roleLabel(p){return p.admin?(p.kind==="couple"?"活動主人・管理者":"現場總控・管理者"):p.role}
// 沒有上一頁時放品牌；有上一頁時放返回。頁面大標題跟著內容捲動，不佔固定空間。
function appHeader(){return '<div class="mast-left"><span class="mark" aria-hidden="true">囍</span><div class="brand"><b>'+esc(BRAND.name)+'</b><small>'+esc(BRAND.subtitle)+'</small></div></div><div class="mast-right">'+btn('<span class="who-am"><b>'+esc(person.name)+'</b><small>'+esc(roleLabel(person))+'</small></span>'+face(person.name),"menu","me",'aria-label="'+esc(person.name)+'，開啟選單"')+'</div>'}
function toolIcon(kind,label,action,cls=""){
 const paths={
 qr:'<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM21 14v4m-6 3h6"/>',
 check:'<circle cx="9" cy="7" r="3.4"/><path d="M2 20v-1a6 6 0 0 1 6-6h2q2 0 3 1m1-4 2.5 2.5L22 7"/>',
 move:'<path d="M3 8h17l-4-4M21 16H4l4 4"/>',
 undo:'<path d="M4 9h10a5 5 0 0 1 0 10M9 4l-5 5 5 5"/>',
 close:'<path d="M6 6l12 12M6 18 18 6"/>',
 compose:'<path d="M13 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M9 15l1-4 9-9 3 3-9 9z"/>',
 more:'<path stroke-width="3.5" d="M5 12h.01M12 12h.01M19 12h.01"/>'};
 return btn('<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+paths[kind]+'</svg>',action,'tool-icon icon-'+kind+' '+cls,'aria-label="'+esc(label)+'" title="'+esc(label)+'"')
}
const pageHead=()=>page==="home"?"":page==="tables"||page==="logs"?
 '<div class="page-head"><h1>'+esc(PAGE_TITLE[page])+'</h1>'+(trail.length?btn("返回","back","ghost secondary-back"):"")+'</div>': '<div class="page-head"><h1>'+esc(PAGE_TITLE[page])+'</h1>'+(page==="chat"?toolIcon("compose","發廣播","announce"):pageOrnament(page))+'</div>';
const tabs=(list,now,action,label)=>'<div class="tabs" role="group" aria-label="'+label+'">'+list.map(x=>btn(esc(x),action+":"+x,x===now?"active":"",'aria-pressed="'+(x===now)+'"')).join("")+'</div>';
const btn=(label,action,cls="",extra="")=>'<button class="'+cls+'" data-action="'+esc(action)+'" '+extra+'>'+label+'</button>';
const card=(body,cls="")=>'<section class="card '+cls+'">'+body+'</section>';
const bar=(n,d)=>'<div class="bar"><i style="width:'+(d?Math.round(n/d*100):0)+'%"></i></div>';
function modalOpen(title,content){el("dialogbody").innerHTML='<div class="dlg-head"><h2>'+esc(title)+'</h2>'+toolIcon("close","關閉","close","ghost")+'</div>'+content;if(!modal.open){modal.showModal();sheetUp()}modal.scrollTop=0}
function issueRelevant(x){return person.admin||x.assignee===person.name||x.by===person.name||(x.participants||[]).includes(person.name)}
function issueOpen(x){return x.state!=="resolved"}
function issueUrgent(x){return x.priority==="urgent"||running(x.activity)||x.activity===next()?.id}
function issueRows(){return state.issues.filter(issueRelevant)}
function issueStatus(x){return x.state==="resolved"?"已處理":x.state==="review"?"待確認":x.state==="processing"?"處理中":"待處理"}
function issueMine(x){return x.assignee===person.name||x.by===person.name}
function issueRow(x){return rowlink(x.title,(issueUrgent(x)&&issueOpen(x)?"立即處理 · ":"")+issueStatus(x)+" · 負責 "+(x.assignee||"待分派"),"issue:"+x.id)}
function extraProgress(t){return t.completionMode==="individual"?t.assignees.filter(n=>!!t.responses?.[n]).length+"/"+t.assignees.length+" 人已回報":t.sharedResult?"共同完成":"待共同完成"}
function taskPlanTime(t,start=fstart,end=fend){
 const a=act(t.activity);if(!a)return createdMinute(t);
 if(t.id==="L07-R02"){const n=act("L08");return start(n)-15}
 if(isExtra(t))return Math.max(start(a),createdMinute(t));
 if(t.when==="開始前")return start(a)-(t.lead||0);
 if(t.when==="交接時")return end(a);
 return start(a)
}
function unitTime(u,start=fstart,end=fend){
 const t=u.t;
 if(t.id==="P02-R01"&&u.names.includes("曉萍"))return start(act("P02"))+90;
 return taskPlanTime(t,start,end)
}
function triggerActive(t){return !!t.trigger&&(running(t.trigger)||state.completed.includes(t.trigger)||state.actualStarts[t.trigger]!=null)}
function createdMinute(t){const [h,m]=(t.createdAt||"0:0").split(":").map(Number);return h*60+m}
const chip=(s,cls="")=>'<span class="chip '+cls+'">'+esc(s)+'</span>';
