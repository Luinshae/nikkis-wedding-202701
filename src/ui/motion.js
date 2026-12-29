/* ---------- 推移動畫 ----------
   新畫面立刻就位、可以操作；舊畫面只留一份不能點的影子滑出去，播完就刪。
   手機若設定「減少動態效果」就不播。 */
const EASE="cubic-bezier(.32,.72,0,1)",PAGE_MS=360,FOLD_MS=300;
const still=matchMedia("(prefers-reduced-motion: reduce)");
let movingUntil=0,navDir=0;
const moving=()=>performance.now()<movingUntil;
function play(node,frames,ms=PAGE_MS){movingUntil=Math.max(movingUntil,performance.now()+ms);return node.animate(frames,{duration:ms,easing:EASE})}
// 影子不能有 id、name，否則會被當成真的欄位
function shadow(node){node.classList.add("ghost-view");node.inert=true;node.setAttribute("aria-hidden","true");for(const x of [node,...node.querySelectorAll("[id],[name]")]){x.removeAttribute("id");x.removeAttribute("name")}return node}
const slide=(a,b,axis="X")=>[{transform:"translate"+axis+"("+a+")"},{transform:"translate"+axis+"("+b+")"}];
// gap：內容區比畫面窄，要多推兩側留白才會完全離開
function push(fresh,old,dir,gap=0){
 const far=d=>"calc("+d+" * (100% + "+gap+"px))";
 play(fresh,slide(far(dir),"0px"));
 const a=play(old,slide("0px",far(-dir)));a.onfinish=a.oncancel=()=>old.remove()}
// 頁面：位置在選單右邊就往左推，左邊就往右推
const pageOrder=p=>{const i=navItems().findIndex(x=>x[0]===p);return i<0?9:i};
function moveView(from,old,oldScroll){
 const fresh=el("pageScroll"),was=from.split("::"),now=renderedViewKey.split("::"),dir=navDir||0;navDir=0;
 if(still.matches||!old||was[0]!==now[0]||from===renderedViewKey)return;
 if(was[1]!==now[1]){shadow(old);el("main").append(old);old.scrollTop=oldScroll;push(fresh,old,dir||(pageOrder(now[1])>=pageOrder(was[1])?1:-1));return}
 // 同一頁換分頁籤：標題和分頁籤不動，只推下面的內容
 const a=old.querySelector(".swap"),b=fresh.querySelector(".swap");if(!a||!b)return;
 const at=v=>[...v.querySelectorAll(".tabs button")].findIndex(x=>x.classList.contains("active")),on=at(fresh),before=at(old);
 if(on===before)return;
 shadow(a);a.style.top=b.offsetTop-oldScroll+fresh.scrollTop+"px";fresh.append(a);push(b,a,on>before?1:-1,2*parseFloat(getComputedStyle(fresh).paddingLeft))}
// 收合清單：高度撐開，下面的內容跟著被推下去
document.addEventListener("click",e=>{
 const sum=e.target.closest("details.fold>summary");if(!sum||still.matches)return;e.preventDefault();
 const d=sum.parentElement,from=d.offsetHeight,opening=!d.open||d.classList.contains("closing");d.getAnimations().forEach(a=>a.cancel());
 d.classList.toggle("closing",!opening);if(opening)d.open=true;
 const border=d.offsetHeight-d.clientHeight,to=opening?d.offsetHeight:sum.offsetHeight+border;d.style.overflow="hidden";
 const a=play(d,[{height:from+"px"},{height:to+"px"}],FOLD_MS);
 a.onfinish=()=>{if(!opening)d.open=false;d.classList.remove("closing");d.style.overflow=""}});
function unfold(node){if(node&&!still.matches){node.style.overflow="hidden";play(node,[{height:0,paddingTop:0,paddingBottom:0,opacity:0},{height:node.offsetHeight+"px",opacity:1}],FOLD_MS).onfinish=()=>node.style.overflow=""}}
function foldUp(node,then){if(!node||still.matches)return then();node.style.overflow="hidden";const a=play(node,[{height:node.offsetHeight+"px",opacity:1},{height:0,paddingTop:0,paddingBottom:0,opacity:0}],FOLD_MS);a.onfinish=()=>{movingUntil=0;then()}}
const moreOf=key=>{const b=(modal.open?modal:el("main")).querySelector('[data-action="'+CSS.escape("unit:"+key)+'"]')?.closest(".it")?.nextElementSibling;return b?.classList.contains("it-more")?b:null};
// 底部視窗：滑上來、滑下去；裡面換一層時左右推
const closeNow=modal.close.bind(modal);
modal.close=()=>{
 if(!modal.open)return;
 if(!still.matches){const y=modal.scrollTop,g=document.createElement("div"),b=document.createElement("div");g.className="sheet-ghost";b.className="sheet-fade";g.style.height=modal.offsetHeight+"px";g.append(copyBody());shadow(g);document.body.append(b,g);g.scrollTop=y;
  play(b,[{opacity:1},{opacity:0}]);play(g,slide("0","105%","Y")).onfinish=()=>{g.remove();b.remove()}}
 closeNow()};
function sheetUp(){if(!still.matches)play(modal,slide("100%","0","Y"))}
function copyBody(){const src=el("dialogbody"),c=src.cloneNode(true),a=src.querySelectorAll("input,textarea,select"),b=c.querySelectorAll("input,textarea,select");a.forEach((x,i)=>{if(x.type!=="file")b[i].value=x.value});return c}
function stepSheet(old,height,y,dir){
 if(still.matches)return;const body=el("dialogbody"),to=modal.offsetHeight;shadow(old);old.style.top=modal.scrollTop-y+"px";modal.append(old);
 if(to!==height)play(modal,[{height:height+"px"},{height:to+"px"}]);push(body,old,dir,2*parseFloat(getComputedStyle(modal).paddingLeft))}
