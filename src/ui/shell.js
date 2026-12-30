/* ---------- 畫面外框 ---------- */
let mainHTML="",renderedViewKey="",viewPositions=new Map(),openStages=new Map();
function viewKey(){return [person.name,page,page==="guests"?guestSession:page==="rundown"?phaseTab:""].join("::")}
function clearViewPositions(){viewPositions.clear();openStages.clear();renderedViewKey=""}
function rememberView(){const s=el("pageScroll");if(s&&renderedViewKey){viewPositions.set(renderedViewKey,s.scrollTop);openStages.set(renderedViewKey,[...s.querySelectorAll("details[data-stage-key][open]")].map(d=>d.dataset.stageKey))}}
function fitAppViewport(){const h=Math.floor(window.visualViewport?.height||window.innerHeight);if(h>0)document.documentElement.style.setProperty("--app-height",h+"px")}
window.addEventListener("resize",fitAppViewport);window.visualViewport?.addEventListener("resize",fitAppViewport);fitAppViewport();
function render(){
 if(!state||!person)return;
 tickClock();
 rememberView();
 if(!practice&&page==="chat")markSeen(casts());if(!practice&&page==="home")markSeen(myAlerts());
 el("mast").innerHTML=appHeader();el("strip").innerHTML=(D.planWarning&&["home","rundown"].includes(page)?'<div class="note" role="status">'+esc(D.planWarning)+'</div>':"")+(practice?practiceStrip():"")+stripUI();
 const counts={chat:unreadCasts().length,home:myAlerts().length};
 el("mobile").innerHTML=navItems().map(([p,i,n])=>btn(ic(i)+n+(counts[p]?'<span class="nav-count" aria-label="'+counts[p]+' 則未讀">'+counts[p]+'</span>':""),"page:"+p,page===p?"active":"",page===p?'aria-current="page"':"")).join("");
 const logs=()=>'<div class="list">'+(state.logs.slice(0,300).map(l=>'<div class="lineitem"><div class="grow">'+esc(l.text)+'<br><small>'+esc(l.who+" · "+l.time)+'</small></div></div>').join("")||'<div class="empty">尚無操作紀錄</div>')+'</div>';
 const views={home,rundown,guests,chat:broadcast,tables,logs};
 const html='<div class="page-scroll" id="pageScroll" tabindex="0" aria-label="'+esc(PAGE_TITLE[page]||"內容")+'">'+pageHead()+(views[page]||home)()+'</div>',key=viewKey();
 if(html===mainHTML&&key===renderedViewKey&&el("pageScroll"))return; // 沒有變化就不重畫，捲動不會被打斷
 const from=renderedViewKey,old=el("pageScroll"),oldScroll=old?.scrollTop||0;mainHTML=html;el("main").innerHTML=html;
 const s=el("pageScroll");
 if(openStages.has(key))s.querySelectorAll("details[data-stage-key]").forEach(d=>d.open=openStages.get(key).includes(d.dataset.stageKey));
 s.querySelectorAll(".tabs").forEach(t=>{const on=t.querySelector(".active");if(on)t.scrollLeft=on.offsetLeft-60});
 renderedViewKey=key;s.scrollTop=viewPositions.get(key)||0;moveView(from,old,oldScroll);
 if(el("guestSearch")){
  el("guestSearch").oninput=e=>{guestEdit="";guestQuery=e.target.value;redrawGuestRows();const scroll=el("pageScroll");if(scroll.scrollTop>0||guestQuery)scroll.scrollTop+=el("guestRows").getBoundingClientRect().top-scroll.getBoundingClientRect().top-66};
  el("guestSearch").onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();guestJump(true)}}
 }
}function resetView(){trail=[];clearViewPositions();page="home";guestSession=clock>=17*60?"晚宴":"午宴";guestQuery="";phaseTab="";justDone.clear();openUnits.clear();if(modal.open)modal.close();render()}
// 存檔後要換頁時用：記得從哪裡來，「返回」才會對
function goTo(p,top=false){if(p!==page){trail.push(place());trail=trail.slice(-30)}page=p;if(modal.open)modal.close();if(top)viewPositions.delete(person.name+"::"+p+"::");render();if(top)el("pageScroll").scrollTop=0}

/* ---------- 返回：記住走過的頁面和彈出視窗 ---------- */
let trail=[],dlgTrail=[],dlgNow="";
const DLG=["prediction","drawpanel","drawpractice","laterplan","flowmenu","rehearse","activity","resource","issue","prep","delay","menu","seat","moveguest","announce","newissue","newtask","confirmcomplete","report","assign","extraassign","day","people","invite","access","accessask","importguests","editresource","castmore","uncast","logout"];
const placeName=p=>PAGE_TITLE[p.page]||"現在";
const place=()=>({page});
function goBack(){const p=trail.pop();if(!p)return;page=p.page;navDir=-1;render()}
function dlgBack(){const s=dlgTrail.pop();if(s){const old=copyBody(),h=modal.offsetHeight,y=modal.scrollTop;dlgNow=s.replace(/^backdelay:([^,]+),.*/,"delay:$1");action(s);dlgHead();stepSheet(old,h,y,-1)}}
function dlgHead(){const h=document.querySelector("#dialogbody .dlg-head");if(!h||!modal.open)return;h.querySelector(".dlg-back")?.remove();if(dlgTrail.length)h.insertAdjacentHTML("afterbegin",btn("‹ 返回","dlgback","ghost dlg-back"))}
function run(s){
 if(!/^(guest|confirmundo:|absentundo:|acceptguest:)/.test(s))guestEdit="";
 if(s==="back"){goBack();return}if(s==="dlgback"){dlgBack();return}
 const from=place(),wasOpen=modal.open,k=s.split(":")[0],title=()=>el("dialogbody").querySelector("h2")?.textContent,before=title(),old=wasOpen&&copyBody(),h=modal.offsetHeight,y=modal.scrollTop;let deeper=false;
 const mins=k==="applydelay"?Number(el("delta")?.value)*Number(document.querySelector('input[name="direction"]:checked')?.value||1):0;
 if(k==="backdelay"&&dlgTrail.at(-1)?.startsWith("backdelay"))dlgTrail.pop();
 if(["go","complete","completeall"].includes(k))justDone.clear();
 action(s);
 if(page!==from.page)justDone.clear();
 if(modal.open){
  if(!wasOpen)dlgTrail=[];
  if(DLG.includes(k)&&s!==dlgNow){deeper=wasOpen;if(wasOpen&&dlgNow)dlgTrail.push(dlgNow);dlgNow=s}
  if(k==="applydelay"&&title()!==before){dlgTrail.push("backdelay:"+s.slice(11)+","+mins);deeper=true}
  dlgHead();if(deeper)stepSheet(old,h,y,1)
 }else{dlgTrail=[];dlgNow=""}
 const to=place();
 if(to.page!==from.page){trail.push(from);trail=trail.slice(-30);render()}
}
modal.addEventListener("close",()=>{if(!modal.open){dlgTrail=[];dlgNow=""}});
