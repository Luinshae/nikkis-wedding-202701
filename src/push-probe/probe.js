const $=id=>document.getElementById(id),deviceKey='mobile-push-probe',platform=()=>/iPad/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1?'iPad':/iPhone/.test(navigator.userAgent)?'iPhone':/Android/.test(navigator.userAgent)?'Android':'Desktop';
let session,status,busy=false;
const saved=()=>{try{return JSON.parse(localStorage.getItem(deviceKey)||'null');}catch{return null;}};
const own=()=>status?.devices.find(d=>d.id===saved()?.id);
const supported=()=>isSecureContext&&'Notification'in window&&'PushManager'in window&&'serviceWorker'in navigator;
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
async function api(path,body){const r=await fetch(path,{method:body?'POST':'GET',credentials:'same-origin',headers:{'X-Family-Request':'1',...(body?{'Content-Type':'application/json'}:{}),...(session?{'X-CSRF-Token':session.csrf}:{})},...(body?{body:JSON.stringify(body)}:{})});const data=await r.json();if(!r.ok)throw new Error(data.error||'操作失敗');return data;}
function showError(e){$('error').textContent=e.message||String(e);}
async function refresh(){
  status=await api('/api/push/status');const d=own(),s=saved(),latest=d?.tests.find(t=>t.event_id===s?.testId),needHome=['iPhone','iPad'].includes(platform())&&!standalone();
  $('pairing').hidden=!d?.active||d.linkedUntil===undefined||session.person==='自動測試員';
  const linked=d?.linkedUntil>Date.now();
  $('link').textContent=linked?'停止接收演練通知':'接收演練通知 30 分鐘';
  $('linked').textContent=linked?'已連接，至 '+new Date(d.linkedUntil).toLocaleTimeString()+' 自動停止。':'';
  $('iosHelp').hidden=!needHome;
  $('enable').disabled=!supported()||needHome||Notification.permission==='denied';
  $('test').disabled=!d?.active||!supported()||Notification.permission!=='granted';
  $('permission').textContent=!supported()?'此瀏覽器尚不支援推播，iPhone 請從主畫面開啟。':Notification.permission==='denied'?'通知已被拒絕，請到系統設定允許此網站通知。':d?.active?'本裝置已啟用通知。':'尚未啟用此裝置通知。';
  const labels={queued:'已排程，等待發送',sending:'正在發送',accepted:'推播服務已接受；請由你確認手機是否看到',retry:'暫時失敗，正在等候重試',failed:'發送失敗，請重新啟用通知再測試',cancelled:'測試已取消或登入已失效'};
  $('delivery').textContent=latest?labels[latest.status]||latest.status:'';
  $('confirmation').hidden=latest?.status!=='accepted';
  if(d?.confirmation)$('status').textContent='已記錄本人確認：'+d.confirmation.osVersion+' · '+(d.confirmation.scenario==='locked'?'鎖屏':'切換 App');
}
async function boot(){
  try{session=await api('/api/session');$('login').hidden=true;$('controls').hidden=false;$('identity').textContent='測試身分：'+session.person;$('status').textContent='已登入隔離測試站';await refresh();
    await openTestNotification().catch(showError);
  }catch(e){session=null;$('login').hidden=false;$('controls').hidden=true;$('status').textContent='請使用個人測試邀請';const code=new URLSearchParams(location.hash.slice(1)).get('invite');if(code){history.replaceState(null,'','/');$('invite').value=code;$('loginForm').requestSubmit();}}
}
$('loginForm').addEventListener('submit',async e=>{e.preventDefault();if(busy)return;busy=true;try{let code=$('invite').value.trim();if(code.includes('#invite='))code=code.split('#invite=')[1];await api('/api/auth/invite',{code});$('error').textContent='';await boot();}catch(e){showError(e);}finally{busy=false;}});
function on(id,fn){$(id).addEventListener('click',async()=>{if(busy)return;busy=true;$(id).disabled=true;$('error').textContent='';try{await fn();}catch(e){showError(e);}finally{busy=false;$(id).disabled=false;if(id==='enable')$(id).disabled=!supported()||['iPhone','iPad'].includes(platform())&&!standalone()||Notification.permission==='denied';if(id==='test')$(id).disabled=!own()?.active||!supported()||Notification.permission!=='granted';}});}
on('link',async()=>{const d=own();await api('/api/probe/link',{deviceId:d.id,enabled:!(d.linkedUntil>Date.now())});await refresh();});
on('enable',async()=>{
  const permission=await Notification.requestPermission();if(permission!=='granted'){await refresh();return;}
  await navigator.serviceWorker.register('/sw.js');const registration=await navigator.serviceWorker.ready;
  const b=atob(status.publicKey.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-status.publicKey.length%4)%4));
  const subscription=await registration.pushManager.getSubscription()||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(b,c=>c.charCodeAt(0))});
  const r=await api('/api/push/subscribe',{subscription:subscription.toJSON(),platform:platform(),deviceToken:saved()?.deviceToken});localStorage.setItem(deviceKey,JSON.stringify(r));await refresh();
});
on('test',async()=>{const s=saved();if(!s)throw new Error('請先啟用通知');const r=await api('/api/push/test',{deviceId:s.id,requestId:crypto.randomUUID(),delaySeconds:45});localStorage.setItem(deviceKey,JSON.stringify({...s,testId:r.id}));await refresh();$('status').textContent='已排程。現在請鎖定手機或切換 App，約 45 秒後發送。';});
on('refresh',refresh);
on('installLink',async()=>{const r=await api('/api/push/install-link',{});$('handoff').value=r.url;$('handoff').hidden=false;$('handoffLabel').hidden=false;$('handoff').select();});
on('disable',async()=>{const s=saved();if(!s)return;await api('/api/push/disable',{deviceId:s.id});const reg=await navigator.serviceWorker.ready;await(await reg.pushManager.getSubscription())?.unsubscribe();await refresh();});
on('logout',async()=>{await api('/api/auth/logout',{});session=null;await boot();});
$('confirmation').addEventListener('submit',async e=>{e.preventDefault();if(busy)return;busy=true;try{const s=saved();await api('/api/push/confirm-test',{deviceId:s.id,eventId:s.testId,scenario:$('scenario').value,osVersion:$('os').value.trim(),observed:true});await refresh();}catch(e){showError(e);}finally{busy=false;}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&session)refresh().catch(showError);});
if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(showError);
let opening=false;
async function openTestNotification(){
  const p=new URLSearchParams(location.hash.slice(1)).get('push');
  if(!session||opening||!p||!/^[a-f0-9]{64}$/.test(p))return;
  opening=true;
  try{
    const target=await api('/api/push/open/'+p);
    if(target.kind!=='test'||target.target!==saved()?.id)throw new Error('此通知不屬於本裝置。');
    await api('/api/push/opened',{id:p});
    localStorage.setItem(deviceKey,JSON.stringify({...saved(),testId:p}));
    if(new URLSearchParams(location.hash.slice(1)).get('push')===p)history.replaceState(null,'','/');
    await refresh();
    $('status').textContent=(target.label?'已開啟演練通知 · '+target.label:'已開啟這次測試通知')+' · '+p.slice(0,6);
    $('status').scrollIntoView({block:'center'});
  }finally{opening=false;}
}
window.addEventListener('hashchange',()=>openTestNotification().catch(showError));
boot();
