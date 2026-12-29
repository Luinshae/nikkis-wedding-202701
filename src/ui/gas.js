/* ---------- 正式站：Google Apps Script 連線與個人邀請登入 ---------- */
const GAS=window.FAMILY_GAS;net.storeKey="family-event-ui2-"+GAS.appKey;
const loginKey="family-login:"+GAS.appKey;let credential="";
function api(path,method="GET",body,withSnapshot=false){
 if(practice&&!["/api/poll","/api/state","/api/auth/logout","/api/bootstrap"].includes(path))return Promise.reject(new Error("請先切回實際時間再操作"));
 if(!navigator.onLine)return Promise.reject(new Error("沒有連上網路。"));
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(new Error("Google 太久沒有回應，還不確定有沒有存到。請再按一次。")),45000),end=f=>v=>{clearTimeout(timer);f(v)};
  google.script.run.withSuccessHandler(end(r=>{if(r?.ok)return resolve(r.result);const e=new Error(r?.error||"Google 暫時沒有回應。");e.code=r?.code;if(!(path==="/api/commands"&&r?.code==="SERVER"))e.status=r?.status||503;reject(e)}))
   .withFailureHandler(end(()=>reject(new Error("連不上 Google，請檢查網路。"))))
   .familyRpc({path,method,...(credential?{token:credential}:{}),...(body===undefined?{}:{body}),...(withSnapshot?{withSnapshot:true}:{})})})}
async function saveLogin(v){credential=v;try{v?localStorage.setItem(loginKey,v):localStorage.removeItem(loginKey)}catch{}await localPut("credential",v)}
async function recall(){try{credential=localStorage.getItem(loginKey)||""}catch{}credential||=await localGet("credential")||""}
const inviteCode=v=>v.includes("#")?new URLSearchParams(v.slice(v.indexOf("#")+1)).get("invite")||"":v.trim();
const linkInvite=()=>new Promise(ok=>{try{google.script.url.getLocation(l=>ok(new URLSearchParams(l.hash||"").get("invite")||""))}catch{ok("")}});
// 個人代碼：可重複使用，換手機或換瀏覽器時用（V15）
const personalCode=v=>{const c=v.replace(/[\s-]/g,"").toLowerCase();return /^[a-f0-9]{24}$/.test(c)?c:""};
const newKey=()=>[...crypto.getRandomValues(new Uint8Array(32))].map(n=>n.toString(16).padStart(2,"0")).join("");
async function usePersonal(code,remember){const key=newKey(),r=await api("/api/auth/personal","POST",{code,credential:key,remember:!!remember});await saveLogin(key);await localPut("snapshot",null);return r.bootstrap}
async function redeem(code){
 // 同一支手機重試同一張邀請時沿用同一把鑰匙，斷線也不會把邀請用掉
 const key="claim:"+code.slice(-16);let claim=await localGet(key);
 if(!claim){claim=newKey();await localPut(key,claim)}
 const r=await api("/api/auth/invite","POST",{code,credential:claim});await saveLogin(claim);await localPut("snapshot",null);
 try{google.script.history.replace({},{},"")}catch{}return r.bootstrap}
function showLogin(msg=""){practice=false;practiceSeen=null;
 person=null;state=null;base=null;if(modal.open)modal.close();el("strip").innerHTML="";el("mobile").innerHTML="";el("mast").innerHTML="";mainHTML="";
 el("main").innerHTML='<div class="page-scroll login"><div class="login-brand"><span class="mark" aria-hidden="true">囍</span><h2>王周府・家宴</h2><p class="muted">姵吟 ＆ 啓瑋</p></div>'+(msg?'<div class="note" role="alert">'+esc(msg)+'</div>':"")+'<form id="inviteForm"><label class="formlabel" for="inviteText">個人連結或個人代碼</label><input id="inviteText" autocomplete="off" autocapitalize="off" spellcheck="false" required><label class="remember"><input id="rememberMe" type="checkbox">這是我自己的手機，用代碼登入時保持 30 天</label><button class="primary fullwidth" type="submit">進入</button></form><p class="muted">第一次請用收到的連結。換手機或瀏覽器時，用你的個人代碼。都沒有的話，請跟小綠拿。</p></div>';
 el("inviteForm").onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector("button");b.disabled=true;b.textContent="開啟中…";try{const v=el("inviteText").value,p=personalCode(v),stay=el("rememberMe").checked;await enter(p?await usePersonal(p,stay):await redeem(inviteCode(v)))}catch(err){showLogin(err.message)}}}
async function enter(b){net.session=b.session;setOnline(true);await openWorkbench(b.snapshot);startPolling();flush()}
async function lock(){clearTimeout(pollTimer);await saveOutbox();const n=outbox.length;await localPut("snapshot",null);await saveLogin("");showLogin("登入已失效，請用個人代碼或新的連結重新進入。"+(n?"還有 "+n+" 筆沒送出，重新登入後會自動補送。":""))}
async function logout(){if(outbox.length){await flush();if(outbox.length){showError(new Error("還有 "+outbox.length+" 筆沒送出，連上網路後再登出。"));return}}try{await api("/api/auth/logout","POST")}catch{}clearTimeout(pollTimer);await localPut("snapshot",null);await saveLogin("");showLogin("已登出。下次用個人代碼就能再進來，沒有代碼的話請小綠給你新的連結。")}
async function boot(){
 el("main").innerHTML='<div class="page-scroll login"><p class="muted">正在開啟…</p></div>';
 const [,code]=await Promise.all([recall(),linkInvite()]);
 try{
  if(code)return await enter(await redeem(code));
  if(!credential)return showLogin(GAS.configured?"":"主辦人還沒完成設定，請晚一點再開。");
  await enter(await api("/api/bootstrap"))
 }catch(err){
  if(err.status&&err.status!==503){if(err.status===401&&!code)await saveLogin("");return showLogin(err.message)}
  const c=await localGet("snapshot");
  if(c?.session?.expires>Date.now()&&!code){net.session=c.session;net.online=false;await openWorkbench(c.snapshot);startPolling()}
  else showLogin("沒有連上網路，請連上後重新開啟。")}}
const demoMenu="";function bindDemo(){}
