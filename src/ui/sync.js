/* ---------- 同步：畫面先變、背景送出、沒網路先留在手機 ----------
   base   伺服器最後給的資料
   outbox 這支手機還沒送成功的操作（打勾、報到、廣播）
   state  base 套上 outbox 的結果。套用規則與伺服器是同一份程式。 */
const net={online:true,offset:0,mode:"production",last:0,failures:[],storageLimited:false};
const copy=v=>JSON.parse(JSON.stringify(v));
let base=null,outbox=[],flushing=null,busy=false,retry=null;
function tickClock(){if(state)clock=practice?readMinute():nowMinute(state,net.mode,new Date(Date.now()+net.offset))}
function applySnapshot(s){
 if(base&&person?.name===s.person.name&&s.state.revision<base.state.revision)return;
 if(person&&(person.name!==s.person.name||person.admin!==s.person.admin||person.role!==s.person.role)){drawFlags=null;el("trends")?.close();el("drawStage")?.close();if(el("drawBody")||el("predPanel"))modal.close()}
 base=s;net.mode=s.mode;net.offset=Date.parse(s.serverTime)-Date.now();net.last=Date.now();
 Object.assign(seed,s.data);D=seed;person=s.person;if(!practice)rebase();else if(!person.admin){practice=false;rebase();resetView()}
 localPut("snapshot",{session:net.session,snapshot:s})}
function rebase(){state=copy(base.state);people=state.people;outbox.forEach(optimistic)}
// 更正先排隊，收到伺服器確認後才變更到場和喜餅統計。
const undoEvent=c=>c.type==="guest.checkin"&&c.data.arrived===false;
const pendingUndo=id=>outbox.some(e=>e.command.target===id&&undoEvent(e.command));
function optimistic(e){if(undoEvent(e.command))return;const n=state.messages.length;try{applyCommand(state,person,e.command,net.mode,new Date(e.at),true);state.messages.slice(n).forEach(m=>m.pending=true)}catch{}}
function makeCommand(type,target="",data={}){const c={id:crypto.randomUUID(),type,target,data,expected:{}};if(type.startsWith("activity.")&&D.planVersion!=null)c.expected.sheet=D.planVersion;for(const k of requiredVersions(c))c.expected[k]=state.versions[k]||0;return c}
const saveOutbox=()=>person&&localPut("outbox:"+person.name,outbox);
// 可以離線先記的操作
function tap(type,target="",data={}){
 if(practice)return practiceApply(type,target,data);
 const e={command:makeCommand(type,target,data),at:new Date(Date.now()+net.offset).toISOString()};
 try{applyCommand(copy(state),person,e.command,net.mode,new Date(e.at),true)}catch(err){toast(err.message,4000);return false}
 outbox.push(e);optimistic(e);saveOutbox();flush();return true}
function setOnline(on){if(net.online!==on){net.online=on;refreshSoon()}}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function flush(){return flushing||=(async()=>{await null;try{
 let waits=0;
 while(outbox.length&&person){const e=outbox[0],who=person.name;
  try{const r=await api("/api/commands","POST",e.command,true);if(person?.name!==who)return;outbox.shift();saveOutbox();waits=0;setOnline(true);if(r.snapshot)applySnapshot(r.snapshot)}
  catch(err){
   if(err.status===401){lock();return}
   if(err.code==="BUSY"&&waits++<8){await wait(1500);continue}
   if(!err.status||err.status===503){setOnline(false);return}
   outbox.shift();saveOutbox();net.failures.push(describe(e.command)+"沒有存成功："+err.message);
   try{applySnapshot(await api("/api/state"))}catch{rebase()}}
  refreshSoon()}
 }finally{flushing=null}})()}
function describe(c){const g=state.guests.find(g=>g.id===c.target),x=state.extra.find(t=>t.id===c.target),u=c.type==="unit.set"&&allUnits().find(u=>u.key===c.target);return c.type==="cast.send"?"廣播「"+c.data.text+"」":g?guestLabel(g)+(undoEvent(c)?"的取消報到":"的報到"):x||u?"「"+(x?.name||u.title)+"」":"剛才的操作"}
// 需要立刻確認結果的操作：等伺服器存好才算數
async function send(type,target="",data={},{done="已儲存",after=null,keepOpen=false}={}){
 if(busy)return false;
 if(practice){
  if(!practiceApply(type,target,data))return false;
  if(keepOpen)refresh();else{if(modal.open)modal.close();if(after)after();else render()}
  if(done)toast("本機演練 · "+done);return true
 }
 setBusy(true);
 const sig=JSON.stringify([type,target,data]);let c=null;
 try{
  if(outbox.length||flushing){await flush();if(outbox.length)throw new Error("前面還有 "+outbox.length+" 筆沒送出，連上網路後再試一次。")}
  c=retry?.sig===sig?retry.command:makeCommand(type,target,data);
  const r=await api("/api/commands","POST",c,true);retry=null;setOnline(true);
  if(r.snapshot)applySnapshot(r.snapshot);
  setBusy(false);if(keepOpen)refresh();else{if(modal.open)modal.close();if(after)after();else render()}if(done)toast(done);return true
 }catch(err){
  if(err.status===401){lock();return false}
  // 不確定有沒有存到時保留同一個編號，再按一次不會重複
  if(!err.status&&c){retry={sig,command:c};setOnline(false)}else retry=null;
  if(err.status===409)try{applySnapshot(await api("/api/state"));refresh()}catch{}
  showError(err);return false
 }finally{setBusy(false)}}
function setBusy(on){busy=on;document.body.classList.toggle("busy",on);if(on)toast("儲存中…",60000);else if(el("toast").textContent==="儲存中…")el("toast").classList.add("hide")}
function showError(err){const msg=err.message||String(err);document.getElementById("sendError")?.remove();
 if(modal.open){el("dialogbody").insertAdjacentHTML("beforeend",'<div class="form-error" id="sendError" role="alert">'+esc(msg)+'</div>');el("sendError").scrollIntoView({block:"nearest"})}else toast(msg,4500)}
async function pull(){
 if(!person||flushing||busy)return;
 try{const r=await api("/api/poll","POST",{revision:base.state.revision,...(D.planVersion!=null?{planVersion:D.planVersion}:{})});if(!person)return;net.last=Date.now();net.offset=Date.parse(r.serverTime)-Date.now();setOnline(true);if(r.snapshot&&!flushing&&!busy)applySnapshot(r.snapshot);refreshSoon();if(outbox.length)flush()}
 catch(err){if(err.status===401)lock();else if(err.code!=="BUSY")setOnline(false)}}
let pollTimer=null;
function startPolling(){clearTimeout(pollTimer);const loop=async()=>{await pull();if(person)pollTimer=setTimeout(loop,(document.hidden?60000:net.online?15000:10000)+Math.random()*1500)};pollTimer=setTimeout(loop,15000)}
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&person)pull()});
window.addEventListener("online",()=>person&&pull());window.addEventListener("offline",()=>person&&setOnline(false));
// 別人的更新進來時重畫；手指正按著、或正在搜尋時不打斷
let pressing=false,redrawTimer=null;
document.addEventListener("pointerdown",()=>{pressing=true},true);
for(const t of ["pointerup","pointercancel"])document.addEventListener(t,()=>setTimeout(()=>pressing=false,60),true);
function refreshSoon(){clearTimeout(redrawTimer);redrawTimer=setTimeout(()=>{if(!person)return;if(pressing||moving())return refreshSoon();if(document.activeElement?.id==="guestSearch"){el("strip").innerHTML=(practice?practiceStrip():"")+stripUI();redrawGuestRows();return}refresh()},80)}
setInterval(()=>{if(!person||!state||net.demo)return;const old=clock;tickClock();if(clock!==old)refreshSoon()},5000);
function syncStrip(){
 if(net.failures.length)return '<button class="alert-strip bad" data-action="dismissfail">'+ic("alert")+'<span class="grow">'+esc(net.failures[0])+'</span><span>知道了</span></button>';
 if(!net.online)return '<button class="alert-strip bad" data-action="resync">'+ic("alert")+'<span class="grow">'+(outbox.length?"沒有連上網路，"+outbox.length+" 筆先記在這支手機，不要關掉頁面":"沒有連上網路，畫面可能不是最新")+'</span><span>重試</span></button>';
 return ""}
function syncText(){if(practice)return "本機演練 · 不同步至測試站";return outbox.length?(net.online?"同步中":"等待連線")+" · "+outbox.length+" 筆":net.demo?"示範時間 "+fmt(clock):net.online?"已同步 "+fmt(clock):"沒有連上網路"}
/* 這支手機上的暫存 */
const memory=new Map();let dbReady=null;
function openDB(){return dbReady||=new Promise((ok,no)=>{const r=indexedDB.open(net.storeKey||"family-event",1);r.onupgradeneeded=()=>r.result.createObjectStore("cache");r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}
async function localGet(key){if(net.demo)return memory.get(key);try{const d=await openDB();return await new Promise((ok,no)=>{const r=d.transaction("cache").objectStore("cache").get(key);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}catch{net.storageLimited=true;return memory.get(key)}}
async function localPut(key,value){memory.set(key,copy(value??null));if(net.demo)return;try{const d=await openDB();await new Promise((ok,no)=>{const tx=d.transaction("cache","readwrite");tx.objectStore("cache").put(copy(value??null),key);tx.oncomplete=ok;tx.onerror=()=>no(tx.error)})}catch{net.storageLimited=true}}
async function openWorkbench(s){practice=false;practiceSeen=null;person=null;base=null;outbox=await localGet("outbox:"+s.person.name)||[];seenIds=new Set(await localGet("seen:"+s.person.name)||[]);applySnapshot(s);if(V16_CLOCK&&person.admin)setupPractice();tickClock();resetView()}
