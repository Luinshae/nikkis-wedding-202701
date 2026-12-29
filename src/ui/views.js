// Only the isolated fixture uses display aliases. Never rewrite records or exports.
const demoLabels=new Map(Object.entries({"陳示範1": "陳雨晴", "鄭示範9": "鄭雅芳", "李示範17": "李文哲", "林示範2": "林佳穎", "周示範10": "周明軒", "黃示範18": "黃思妤", "張示範3": "張志豪", "郭示範11": "郭佩珊", "許示範19": "許家豪", "王示範4": "黃美玲", "何示範12": "朱子涵", "吳示範20": "陳怡君", "李示範5": "王品妍", "陳示範13": "吳正宏", "鄭示範21": "蔡明哲", "黃示範6": "江欣怡", "林示範14": "林子安", "周示範22": "趙佳蓉", "許示範7": "沈安琪", "張示範15": "梁家銘", "郭示範23": "何心怡", "吳示範8": "李嘉恩", "王示範16": "蘇文傑", "何示範24": "鄭凱文"}));
function guestLabel(g){return /^demo-\d+$/.test(g.id)&&/^示範分組\d+$/.test(g.group||"")?(demoLabels.get(g.name)||g.name):g.name}
/* ---------- 廣播：所有人都能發、所有人都看得到 ---------- */
// 有指定對象的訊息（換人負責、異常分派）只提醒相關人員，不放進廣播。「看過了」只記在這支手機。
let seenIds=new Set();
function casts(){return state.messages.filter(m=>(m.type==="cast"||m.type==="notice")&&!m.withdrawn)}
const castBy=m=>m.actor||m.by;
function unseen(m){return castBy(m)!==person.name&&!seenIds.has(m.id)}
function unreadCasts(){return casts().filter(unseen)}
function myAlerts(){return state.messages.filter(m=>m.audience&&!m.taskId&&m.type==="system"&&(m.mentions||[]).includes(person.name)&&unseen(m))}
function markSeen(list){const n=seenIds.size;list.forEach(m=>seenIds.add(m.id));if(seenIds.size!==n)localPut("seen:"+person.name,[...seenIds].slice(-800))}
const dayOf=at=>at?new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Taipei"}).format(new Date(at)):"";
const castWhen=m=>(m.at&&dayOf(m.at)!==dayOf(Date.now()+net.offset)?dayOf(m.at).slice(5).replace("-","/")+" ":"")+m.time;
// 發的人和管理者可以撤下
const castFoot=m=>'<div class="cast-foot"><div class="sender">'+face(castBy(m)||"系統")+'<b>'+esc(castBy(m)||"系統")+'</b><small>'+esc(castWhen(m))+(m.pending?' · 等待送出':'')+'</small></div>'+((person.admin||castBy(m)===person.name)&&!m.pending?toolIcon("more","更多廣播操作","castmore:"+m.id,"ghost"):"")+'</div>';
// 交辦類的廣播會顯示目前完成狀況
function castStatus(m){const t=m.taskId&&state.extra.find(x=>x.id===m.taskId);return t?'<div class="cast-status '+(extraDone(t)?"ok":"")+'">'+(extraDone(t)?"已完成":t.completionMode==="individual"?"完成 "+t.assignees.filter(n=>t.responses?.[n]).length+"／"+t.assignees.length+" 人":"還沒完成")+'</div>':""}
function broadcast(){const list=casts().reverse(),[m,...old]=list;return (m?'<section class="cast" aria-label="最新廣播"><div class="cast-kicker">'+ic("cast")+'最新廣播</div>'+castFoot(m)+'<p>'+esc(m.text)+'</p>'+castStatus(m)+'</section>':'<div class="empty no-cast">'+ic("cast")+'<b>還沒有廣播</b><small>點右上角的編輯圖示發廣播</small></div>')+(old.length?panel("先前的廣播",old.map(m=>'<div class="cast-old">'+castFoot(m)+'<p>'+esc(m.text)+'</p>'+castStatus(m)+'</div>').join("")):"")}
function stripUI(){const s=syncStrip();if(s)return s;const c=unreadCasts().at(-1),a=myAlerts();if(c&&page!=="chat")return '<button class="alert-strip" data-action="page:chat">'+ic("cast")+'<span class="grow"><b>'+esc(castBy(c))+'：</b>'+esc(c.text)+'</span><span>看廣播</span></button>';if(a.length&&page!=="home")return '<button class="alert-strip" data-action="page:home">'+ic("alert")+'<span class="grow">'+esc(a.at(-1).text)+'</span><span>查看</span></button>';return ""}

/* ---------- 共用小元件 ---------- */
function pageOrnament(page){
 const ribbon='<path d="M5 53C33 56 48 35 47 20C46 2 23 11 30 27C38 45 67 44 83 16L77 19L76 12C64 37 42 40 34 26C29 17 41 11 42 21C43 33 24 48 9 45L13 49Z"/><circle cx="16" cy="34" r="2.4"/><circle cx="10" cy="28" r="1.5"/><circle cx="61" cy="49" r="2"/>';
 const blossoms='<path d="M10 61Q42 49 56 23M22 56Q35 42 29 29M35 47Q59 48 72 36M47 37Q49 23 44 16"/><g transform="translate(61 19) rotate(20)"><path d="M0 -5C-13 -21 13 -21 0 -5Z M5 -1C16 -17 25 6 5 -1Z M3 4C22 9 2 24 3 4Z M-3 4C-2 24 -22 9 -3 4Z M-5 -1C-25 6 -16 -17 -5 -1Z"/><circle r="2.7"/></g><path d="M29 29Q17 29 17 18Q27 18 29 29Q20 12 29 9Q36 17 29 29Q31 17 40 16Q39 27 29 29ZM72 36Q75 27 84 29Q81 38 72 36Z"/><circle cx="44" cy="14" r="2"/><circle cx="16" cy="40" r="2.5"/><circle cx="10" cy="34" r="1.6"/><circle cx="65" cy="49" r="2"/>';
 const art=page==="rundown"?ribbon:page==="guests"?blossoms:"";
 return art?'<svg aria-hidden="true" class="page-art" viewBox="0 0 90 68" stroke="currentColor" stroke-width="1.25" fill="none">'+art+'</svg>':""
}
const rowlink=(title,sub,action,o={})=>'<button class="rowlink '+(o.cls||"")+'" data-action="'+esc(action)+'">'+(o.time?'<span class="t">'+o.time+'</span>':"")+'<span class="grow"><b>'+esc(title)+'</b>'+(sub?'<small>'+esc(sub)+'</small>':"")+'</span>'+(o.arrow===false?"":ic("arrow"))+'</button>';
// 頭像上的字
const FACE={"姵吟":"姵","啓瑋":"啓","小綠":"綠","靖翔":"靖","婕儀":"婕","資頤":"頤","黃囍":"囍","KOKO":"Ko","曉萍":"曉","承偉":"偉","Hu":"Hu"};
const face=n=>'<span class="avatar" aria-hidden="true">'+esc(FACE[n]||FACE[n.split("、")[0]]||[...n][0])+'</span>';
// 某段活動裡「我」要做的事（管理者看全部，不另外標）
function myUnits(id){return aTasks(id).flatMap(units).filter(mineUnit)}
const myTitles=id=>person.admin?"":[...new Set(myUnits(id).map(u=>u.title))].join("、");
const panel=(title,body,tone="plain",who="")=>'<section class="panel '+tone+'">'+(who?face(who):"")+'<h2>'+esc(title)+'</h2>'+body+'</section>';
const PHASE_TONE={"上午準備":"tone-blue","午宴":"tone-gold","下午換場":"tone-blue","晚宴":"tone-plum","撤場":""};
const fold=(key,title,n,body,tone="",open=false)=>'<details class="fold '+tone+'" data-stage-key="'+esc(key)+'" '+(open?"open":"")+'><summary>'+esc(title)+(n===""?"":"（"+n+"）")+'</summary>'+body+'</details>';

/* ---------- 流程：分頁籤選時段，預設停在目前時段 ---------- */
let phaseTab="";
function rundown(){
 const a=state.started?curr():null,ended=x=>state.completed.includes(x.id),phases=[...new Set(D.activities.map(x=>x.phase))],tab=phaseTab||(a&&!ended(a)?a:next()||a||D.activities[0]).phase;
 const list=D.activities.filter(x=>tab==="全部"||x.phase===tab),todo=list.filter(x=>!ended(x)),past=list.filter(ended);
 const item=x=>{const on=running(x.id)&&!ended(x),over=on&&!state.hold?clock-fend(x):0,mine=myTitles(x.id),moved=fstart(x)!==x.start&&!ended(x);return '<button class="tl'+(on?" now":"")+(ended(x)?" done":"")+(mine?" mine":"")+'" data-action="activity:'+x.id+'"><span class="tl-top"><span class="tl-time">'+fmt(fstart(x))+'–'+fmt(fend(x))+'</span>'+(over>0?chip("已超時 "+over+" 分鐘","bad"):on?chip(state.hold?"暫停中":"現在",state.hold?"warn":""):state.started&&next()?.id===x.id?chip("下一段","warn"):"")+'</span><b>'+esc(x.name)+'</b>'+(mine?'<small class="tl-mine">你：'+esc(mine)+'</small>':"")+(moved?'<small>系統原排程 '+fmt(x.start)+'</small>':"")+'</button>'};
 const group=l=>{let last="";return l.map(x=>{const h=tab==="全部"&&x.phase!==last?'<div class="phase-label">'+esc(x.phase)+'</div>':"";last=x.phase;return h+item(x)}).join("")};
 return tabs(["全部",...phases],tab,"phase","選擇時段")+'<div class="swap"><div class="timeline">'+group(todo)+'</div>'+(past.length?fold("past","已結束",past.length,'<div class="timeline">'+group(past)+'</div>',"",!todo.length):"")+'</div>'}

/* ---------- 賓客：搜尋、報到、喜餅 ---------- */
// 喜餅份數 cake：數字 = 要給幾份；0 = 沒有喜餅；null = 名單沒有註明。只用在午宴。
function cakeText(g){return g.session!=="午宴"&&!g.cake?"":g.cake==null?"喜餅未註明":g.cake?"喜餅 "+g.cake+" 份":""}
// 名單上會來的人才算「應到」；不出席、詢問中、候補的人平常不顯示，但搜尋得到，臨時出現也能報到。
function expected(g){return !g.rsvp||g.arrived}
function guestMatch(g){
 const q=guestQuery.trim().toLowerCase();
 return guestLabel(g).toLowerCase().includes(q)||([...q].length>1&&[g.host,g.group,seatFull(g.seat,g.session)].some(x=>x?.toLowerCase().includes(q)))
}

// 場地配置在 shared/seats.ts；桌名跟著賓客名單一起匯入。
function seatName(id,session){return state.tableNames[session]?.[id]||seatPos(id)}
function seatFull(id,session){return id?(seatName(id,session)!==seatPos(id)?seatName(id,session)+"（"+seatPos(id)+"）":seatPos(id)):""}
// 位子不夠時的現場說法：可加椅子，也可分坐到空桌
function overBy(id,session){return seated(id,session).length+(COUPLE_SEAT[session]===id?2:0)-(SEATS.find(s=>s[0]===id)?.[1]||0)}
function overNote(id,session){const n=id?overBy(id,session):0;if(n<=0)return "";const free=SEATS.filter(([x])=>!seated(x,session).length&&COUPLE_SEAT[session]!==x).map(([x])=>seatPos(x));return '<div class="note ask"><b>問一下：想一起坐，還是分開坐？</b>這桌多 '+n+' 人。一起坐就加椅子'+(free.length?"；分開坐可以到空桌（"+free.join("、")+"）":"")+'。</div>'}
function seated(id,session=guestSession){return state.guests.filter(g=>g.session===session&&g.seat===id&&expected(g))}
const floorExtras='<div class="fx" style="grid-area:st">樓梯</div><div class="fx" style="grid-area:zw">抓周佈置區</div><div class="fx" style="grid-area:s1">投影幕 1</div>';
// 搜尋只標記原圖，換桌才使用小圖。
function floorMap(hits){
 return '<div class="floor plan">'+SEATS.map(([id])=>{
  const guests=seated(id),couple=COUPLE_SEAT[guestSession]===id,count=guests.filter(g=>g.arrived).length;
  const title=state.tableNames[guestSession]?.[id]||(couple?"新人席":guests.length?"未命名桌":"備用桌");
  const cls=(couple?"honor ":"")+(guests.length?count===guests.length?"all":"":"free")+(hits.has(id)?" match-seat":"");
  return '<button class="tb '+cls+'" style="grid-area:'+id+'" data-action="seat:'+id+'"><small>'+esc((couple?"囍 · ":"")+seatPos(id))+'</small><b>'+esc(title)+'</b>'+(guests.length?'<span>'+count+' / '+guests.length+' 到場</span><i class="track"><i style="width:'+count/guests.length*100+'%"></i></i>':"")+'</button>'
 }).join("")+floorExtras+'</div>'
}
// 小圖：只標出要去哪一桌；pick 有值時每桌可點
function miniMap(ids,session,pick=""){return '<div class="floor mini" role="'+(pick?"group":"img")+'" aria-label="座位位置：'+esc(ids.filter(Boolean).map(x=>seatFull(x,session)).join("、")||"未安排")+'">'+SEATS.map(([id,cap])=>{const on=ids.includes(id),used=seated(id,session).length+(COUPLE_SEAT[session]===id?2:0),status=on?"原桌":used>cap?"超額 "+(used-cap):used===cap?"滿桌":"空 "+(cap-used)+" 位",t='<b>'+esc(seatName(id,session))+'</b>'+(pick?'<span class="'+(used>=cap&&!on?"capacity":"")+'">'+status+' · '+used+'/'+cap+'</span>':"");return pick?'<button class="tb '+(on?"on":"")+'" style="grid-area:'+id+'" data-action="moveto:'+pick+','+id+'" '+(on?"disabled":"")+'>'+t+'</button>':'<div class="tb '+(on?"on":"")+'" style="grid-area:'+id+'">'+t+'</div>'}).join("")+floorExtras+'</div>'}
function gameTables(){return SEATS.map(([id],i)=>({ready:false,done:false,...state.tables.find(t=>t.n===i+1),n:i+1,id})).filter(t=>t.done||seated(t.id,"晚宴").length)}
let guestEdit="";
function needsReview(g){return g.rsvp||!g.seat||(g.session==="午宴"&&g.cake==null)}
function guestRow(g,at=true){const c=cakeText(g),s=seatFull(g.seat,g.session);const info='<div class="guestrow"><div class="guest-main"><b>'+esc(guestLabel(g))+'</b>'+(at?'<span class="seat">'+esc(s||"未安排座位")+'</span>':"")+(c?'<span class="'+(g.cake?"cake":"muted")+'">'+c+(g.arrived&&g.cake?"（已給）":"")+'</span>':"")+'<small>'+esc([g.host&&g.host!=="範例主人"?g.host+"的客人":"",g.group==="模擬組"?"":g.group].filter(Boolean).join(" · "))+'</small>'+(g.rsvp?'<small class="state-bad">名單標示：'+esc(g.rsvp)+'</small>':"")+'</div>';
 const id=g.id,edit=guestEdit===(g.arrived?"undo:":"review:")+id&&writeGuest();
 if(pendingUndo(id))return info+'<span role="status" class="muted">'+(net.online?"取消中…":"取消待同步")+'</span></div>';
 const check=g.arrived?toolIcon("undo","取消報到","guestundo:"+id):toolIcon("check",g.cake?"報到並給餅":"確認報到","guestcheck:"+id);
 const buttons=(writeGuest()?check:"")+(canMove()?toolIcon("move","換桌","moveguest:"+id):"");
 const controls=(!writeGuest()&&!g.arrived?chip("未到","gray"):"")+(buttons?'<div role="group" aria-label="'+esc(guestLabel(g))+'" class="guest-pill'+(writeGuest()&&canMove()?" pair":"")+'">'+buttons+'</div>':"");
 const extra=!edit?"":'<div class="guest-review">'+(g.arrived?
 '<div>選擇原因後取消報到。'+(g.cake?'喜餅 '+g.cake+' 份也會改回未給。':'')+'</div>'+btn("誤按報到","confirmundo:"+id)+btn("賓客未到","absentundo:"+id):
 '<div>'+(g.rsvp?'名單標示「'+esc(g.rsvp)+'」。':'')+(!g.seat?'尚未安排座位。':'')+(g.session==="午宴"&&g.cake==null?'喜餅未註明，請先詢問新人。':'')+'</div>'+btn("仍要報到","acceptguest:"+id,"primary"))+btn("返回","guestcancel","ghost")+'</div>';
 return info.replace('</b>','</b>'+(g.arrived?chip("已到"):""))+controls+extra+'</div>'}

function guestList(){
 const q=guestQuery.trim().toLowerCase();
 if(!q)return '<div class="map-title"><h2>賓客座位圖</h2></div>'+floorMap(new Set());
 const matches=state.guests.filter(guestMatch);
 const rank=g=>guestLabel(g).toLowerCase()===q?0:guestLabel(g).toLowerCase().startsWith(q)?1:2;
 const all=matches.filter(g=>g.session===guestSession).sort((a,b)=>rank(a)-rank(b)||a.arrived-b.arrived);
 const other=matches.length-all.length,target=guestSession==="午宴"?"晚宴":"午宴";
 const ids=new Set(all.filter(expected).map(g=>g.seat).filter(Boolean));
 const title=guestSession+" · "+all.length+" 人";
 const hint=other?btn("切到"+target+"（"+other+"）","matchsession:"+target,"slim"):"";
 const rows=all.map(g=>guestRow(g)).join("")||'<p class="muted">'+(other?"此場沒有符合的賓客":"查無符合的賓客")+'</p>';
 return '<div id="directory" tabindex="-1"><div class="map-title"><h2 aria-live="polite">'+title+'</h2>'+hint+'</div>'+rows+'</div><div class="map-title"><h2>賓客座位圖</h2></div>'+floorMap(ids)
}
function guestJump(list){
 const elTo=el(list?"directory":"guestRows"),scroll=el("pageScroll");
 if(!elTo||!scroll)return;
 el("guestSearch")?.blur();
 scroll.scrollTop+=elTo.getBoundingClientRect().top-scroll.getBoundingClientRect().top-66;
}
function guests(){
 if(!state.guests.length)return '<div class="empty">還沒有賓客名單</div>'+(person.admin?btn("匯入賓客名單","importguests","primary fullwidth"):"");
 const session=state.guests.filter(g=>g.session===guestSession),all=session.filter(expected),yes=all.filter(g=>g.arrived),sum=l=>l.reduce((n,g)=>n+(g.cake||0),0),absent=session.filter(g=>g.cake&&!expected(g)),loose=all.filter(g=>!g.seat);
 return tabs(["午宴","晚宴"],guestSession,"session","選擇場次")+'<div class="swap"><div class="guest-search"><input id="guestSearch" type="search" placeholder="搜尋姓名、桌名或邀請人" value="'+esc(guestQuery)+'" autocomplete="off" aria-label="搜尋姓名、桌名或邀請人"></div><div class="guest-nums"><span>到場 <b>'+yes.length+'／'+all.length+'</b></span>'+(guestSession==="午宴"?'<span>喜餅已給 <b>'+sum(yes)+'／'+sum(all)+'</b></span>':"")+'</div><div id="guestRows">'+guestList()+'</div>'
  +(loose.length?fold("loose","還沒安排座位",loose.length,loose.map(g=>guestRow(g)).join("")):"")
  +(absent.length?fold("absent","不出席 · 預留喜餅",absent.length+" 人 · "+sum(absent)+" 份",absent.map(g=>'<div class="lineitem"><div class="grow">'+esc(guestLabel(g))+(g.group&&g.group!=="模擬組"?'<br><small>'+esc(g.group)+'</small>':"")+'</div><span class="cake">'+g.cake+' 份</span></div>').join("")):"")
  +'</div>'}
function seatSheet(id){const l=seated(id),cap=SEATS.find(s=>s[0]===id)?.[1],host=COUPLE_SEAT[guestSession]===id?2:0;modalOpen(seatName(id,guestSession),'<p class="muted">'+esc(seatPos(id))+' · 已到 '+l.filter(g=>g.arrived).length+' / '+l.length+' 人'+(host?' · 另留新人 2 位':'')+'</p>'+overNote(id,guestSession)+(l.length?l.map(g=>guestRow(g,false)).join(""):'<div class="empty">備用桌，目前沒有人</div>'))}
function moveSheet(id){const g=state.guests.find(v=>v.id===id);if(g)modalOpen(guestLabel(g)+" 換到哪一桌？",miniMap([g.seat],g.session,g.id))}
function redrawGuestRows(){el("guestRows").innerHTML=guestList()}
function tables(){return card('<div class="row spread"><h3>遊戲進度</h3><span class="num">'+gameTables().filter(t=>t.done).length+'/'+gameTables().length+'</span></div>'+bar(gameTables().filter(t=>t.done).length,gameTables().length)+gameTables().map(t=>'<div class="lineitem"><div class="grow"><strong>'+esc(seatFull(t.id,"晚宴"))+'</strong><div class="muted">'+(t.done?"遊戲完成、獎品已發":t.ready?"道具已備妥":"待備妥")+'</div></div>'+btn(t.ready?"✓ 就緒":"道具就緒","tableready:"+t.n,"slim",!t.done&&(person.admin||person.name==="婕儀")?"":"disabled")+btn(t.done?"✓ 完成":"完成本桌","tablefinish:"+t.n,"primary slim",t.ready&&(person.admin||person.name==="婕儀")?"":"disabled")+'</div>').join(""))}
