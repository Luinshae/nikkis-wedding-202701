// Opt-in isolated build only. Reuse the original renderers, modal and API/session.
let pushStatus, pushBusy = false, pushRouteBusy = false, pushPollTimer, pushSettingsRequest=0;
const pushPlatform = () => /iPad/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : 'Desktop';
const pushStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSupported = () => isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const pushDeviceKey = 'family-push-device';
const pushSaved = () => {try{return JSON.parse(localStorage.getItem(pushDeviceKey)||'null');}catch{return null;}};
const pushDevice = () => pushStatus?.devices.find(d => d.id === pushSaved()?.id);
const pushStatusLabel = s => ({queued:'等待發送',sending:'正在發送',retry:'等待重試',accepted:'推播服務已接受（尚未確認手機收到）',failed:'發送失敗',cancelled:'已取消'})[s]||s;
const originalPushLogin=showLogin;
showLogin=function(error=''){
  const invited=new URLSearchParams(location.hash.slice(1)).has('invite');
  originalPushLogin(error);
  if(appConfig?.pushIsolated){
    document.querySelectorAll('.login-screen .muted').forEach(p=>{if(p.textContent.includes('Google 登入尚未設定'))p.textContent='隔離推播測試：使用個人測試邀請即可登入。';});
    if(invited&&!error)el('inviteLogin').requestSubmit();
  }
};
const originalPushConnection=connection;
connection=function(message=''){originalPushConnection(message);if(appConfig?.pushIsolated){const c=el('connection');if(c&&!c.querySelector('[data-push-isolation]'))c.insertAdjacentHTML('afterbegin','<span data-push-isolation>隔離推播測試 · </span>');}};
const originalPushAccount=account;
account=function(){originalPushAccount();if(appConfig?.pushEnabled){
  const label=el('dialogbody').querySelector('.version-label');if(label)label.textContent='隔離推播測試 · 版本 '+state.revision;
  el('dialogbody').insertAdjacentHTML('beforeend','<div class="rule"></div><h3>手機背景通知</h3><p class="muted">依個人分工提醒重要事項。未啟用也可使用全部工作功能。</p>'+btn('通知設定與測試','pushsettings','primary fullwidth')+(person.admin?btn('全場通知啟用狀態','pushadmin','fullwidth','style="margin-top:8px"'):''));
}};
const originalPushRender=render;
render=function(){originalPushRender();if(appConfig?.pushIsolated){
  const c=el('connection');if(c&&!c.querySelector('[data-push-isolation]'))c.insertAdjacentHTML('afterbegin','<span data-push-isolation>隔離推播測試 · </span>');
}};
const originalPushStream=connectStream;
connectStream=function(){
  if(!appConfig?.polling)return originalPushStream();
  stream?.close();clearTimeout(pushPollTimer);
  const tick=async()=>{if(closed||!person)return;await refresh();pushPollTimer=setTimeout(tick,document.hidden?60000:15000);};
  pushPollTimer=setTimeout(tick,15000);
};
async function pushSettings(){
  if(!appConfig?.pushEnabled||!person)return;
  const request=String(++pushSettingsRequest);
  modalOpen('手機背景通知','<p role="status">正在取得通知狀態…</p>');
  activeModal={kind:'push',id:request};
  try{
    pushStatus=await api('/api/push/status');
    if(!modal.open||activeModal?.kind!=='push'||activeModal.id!==request)return;
    const device=pushDevice(),ios=['iPhone','iPad'].includes(pushPlatform()),needsHome=ios&&!pushStandalone();
    const supported=pushSupported(),permission='Notification' in window?Notification.permission:'unsupported';
    const latest=device?.tests.find(r=>r.event_id===pushSaved()?.testId);
    const instructions=needsHome?'<div class="note">請用 Safari 開啟這個測試站，按「分享 → 加入主畫面」，再從主畫面圖示進入並使用個人測試邀請登入。原邀請若已使用，可在下方取得一次性的安裝接續連結。</div>':'';
    modalOpen('手機背景通知','<p class="version-label">隔離測試 · 不影響正式家宴資料</p>'+instructions+
      '<p>只提醒重要公告、個人工作、時間異動、指派、緊急異常與 @。</p><p class="muted">手機鎖屏僅顯示提醒類型；內容需登入後查看。未啟用不影響站內操作。</p>'+
      '<div class="note" role="status">'+(!supported?'此開啟方式尚不支援背景推播。':permission==='denied'?'通知已被拒絕，請到手機／瀏覽器設定允許本站通知。':device?.active&&permission==='granted'?'本裝置已啟用；請完成鎖屏測試。':'尚未啟用本裝置通知。')+'</div>'+
      (needsHome?btn('取得主畫面登入接續連結','pushhandoff','fullwidth','style="margin-top:8px"'):'')+
      btn(device?.active?'重新綁定此裝置':'啟用此裝置通知','pushenable','primary fullwidth','style="margin-top:12px" '+(!supported||needsHome||permission==='denied'?'disabled':''))+
      (device?.active?btn('45 秒後發送測試通知','pushtest','fullwidth','style="margin-top:8px"')+btn('停用此裝置通知','pushdisable','ghost fullwidth','style="margin-top:8px"'):'')+
      (latest?'<div class="note" style="margin-top:12px">測試狀態：'+esc(pushStatusLabel(latest.status))+'</div>':'')+
      (latest?.status==='accepted'?'<div class="rule"></div><h3>實機測試確認</h3><p>只在你確實看到通知後填寫。此紀錄不會替公告按「已收到」。</p><label class="formlabel" for="pushScenario">剛才的手機狀態</label><select id="pushScenario"><option value="locked">手機已鎖屏</option><option value="other-app">已切換到其他 App</option></select><label class="formlabel" for="pushOS">系統版本</label><input id="pushOS" placeholder="例如：iOS 18.6／Android 15" maxlength="80">'+btn('我確實看到這次測試通知','pushconfirm','primary fullwidth','style="margin-top:8px"'):'')+
      (device?.confirmed_at?'<p class="note">已記錄你的實機確認：'+esc(device.confirmation?.osVersion||'')+' · '+(device.confirmation?.scenario==='locked'?'鎖屏':'切換 App')+'</p>':'')+
      '<div id="pushFeedback" role="status" aria-live="polite"></div><div class="rule"></div>'+btn('重新查詢狀態','pushsettings','fullwidth')+
      '<p class="muted" style="margin-top:10px">請先排程，再鎖屏或切換 App。專注模式、系統設定與網路可能影響顯示；緊急事項仍用 LINE 或口頭確認。</p>');
  }catch(e){showError(e);}
}
async function pushAdmin(){
  const data=await api('/api/push/admin');
  modalOpen('全場通知狀態','<p class="muted">「服務已接受」與「本人確認看到」分別記錄，不等於公告已讀。</p>'+
    (data.devices.length?data.devices.map(d=>'<div class="detail-section"><strong>'+esc(d.person)+' · '+esc(d.platform)+'</strong><p>'+(d.active?'已啟用':'已停用')+' · '+(d.confirmed_at?'本人已確認測試':'尚未完成實機確認')+'</p>'+(d.confirmation?'<p>'+esc(d.confirmation.osVersion)+' · '+(d.confirmation.scenario==='locked'?'鎖屏':'切換 App')+'</p>':'')+
    (d.recent.length?'<p class="muted">最近一次：'+esc(pushStatusLabel(d.recent[0].status))+(d.recent[0].last_error?' · '+esc(d.recent[0].last_error):'')+'</p>':'')+'</div>').join(''):'<p>尚無人啟用通知。</p>')+btn('更新狀態','pushadmin','fullwidth'));
}
function pushKeyBytes(value){const bytes=atob(value.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-value.length%4)%4));return Uint8Array.from(bytes,c=>c.charCodeAt(0));}
async function pushEnable(){
  if(!pushSupported())throw new Error('請使用支援推播的瀏覽器；iPhone 請從主畫面開啟。');
  // First async operation is the user-gesture permission request, never on load.
  const permission=await Notification.requestPermission();
  if(permission!=='granted'){await pushSettings();return;}
  const status=pushStatus||await api('/api/push/status');
  await navigator.serviceWorker.register('/sw.js');
  const registration=await navigator.serviceWorker.ready;
  const subscription=await registration.pushManager.getSubscription()||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:pushKeyBytes(status.publicKey)});
  const result=await api('/api/push/subscribe',{method:'POST',body:JSON.stringify({subscription:subscription.toJSON(),platform:pushPlatform(),deviceToken:pushSaved()?.deviceToken})});
  localStorage.setItem(pushDeviceKey,JSON.stringify(result));
  await pushSettings();
}
const originalPushAction=action;
action=async function(s){
  if(!s.startsWith('push'))return originalPushAction(s);
  if(pushBusy)return;pushBusy=true;
  try{
    if(s==='pushsettings')return await pushSettings();
    if(s==='pushadmin')return await pushAdmin();
    if(s==='pushenable')return await pushEnable();
    if(s==='pushhandoff'){
      const r=await api('/api/push/install-link',{method:'POST',body:'{}'});
      modalOpen('主畫面登入接續','<p>請先複製下方連結，再把本站加入主畫面。從主畫面圖示開啟後，在登入頁貼上整個連結即可。10 分鐘內有效且只能使用一次；不會撤銷目前登入。</p><label class="formlabel" for="pushInstallLink">個人接續連結</label><input id="pushInstallLink" readonly value="'+esc(r.url)+'"><p class="muted">僅供本人裝置使用，請勿轉傳。</p>');return;
    }
    const saved=pushSaved();if(!saved?.id)throw new Error('請先啟用此裝置通知。');
    if(s==='pushtest'){
      const r=await api('/api/push/test',{method:'POST',body:JSON.stringify({deviceId:saved.id,requestId:crypto.randomUUID(),delaySeconds:45})});
      localStorage.setItem(pushDeviceKey,JSON.stringify({...saved,testId:r.id}));await pushSettings();
      el('pushFeedback').textContent='已排程。請現在鎖定手機或切換 App，約 45 秒後發送。';return;
    }
    if(s==='pushdisable'){
      await api('/api/push/disable',{method:'POST',body:JSON.stringify({deviceId:saved.id})});
      const registration=await navigator.serviceWorker.ready;await(await registration.pushManager.getSubscription())?.unsubscribe();await pushSettings();return;
    }
    if(s==='pushconfirm'){
      await api('/api/push/confirm-test',{method:'POST',body:JSON.stringify({deviceId:saved.id,eventId:saved.testId,scenario:el('pushScenario').value,osVersion:el('pushOS').value.trim(),observed:true})});
      await pushSettings();toast('已記錄本人實機確認');return;
    }
  }catch(e){showError(e);}finally{pushBusy=false;}
};
async function openPushRoute(){
  const match=location.hash.match(/^#push=([a-f0-9]{64})$/);
  if(!match||!person||!online||pushRouteBusy||!appConfig?.pushEnabled)return;
  pushRouteBusy=true;
  try{
    const r=await api('/api/push/open/'+match[1]);
    await api('/api/push/opened',{method:'POST',body:JSON.stringify({id:match[1]})});
    history.replaceState(null,'',location.pathname+'#home');
    await showPushTarget(r,match[1]);
  }catch(e){history.replaceState(null,'',location.pathname+'#home');if(e.status===401)await lock();else modalOpen('無法開啟通知','<p role="alert">'+esc(e.message)+'</p>'+btn('返回工作台','page:home','primary fullwidth'));}finally{pushRouteBusy=false;}
}
async function showPushTarget(r,eventId){
    if(r.kind==='test'){const saved=pushSaved();if(saved)localStorage.setItem(pushDeviceKey,JSON.stringify({...saved,testId:eventId}));await pushSettings();}
    else if(r.kind==='notice')noticeDetail(r.target);
    else if(r.kind==='urgent')issueDetail(r.target);
    else if(r.kind==='schedule')actDetail(r.target);
    else if(r.kind==='mention'){const m=state.messages.find(m=>m.id===r.target);if(!m)throw new Error('訊息已變更，請查看最新通訊。');modalOpen('@ 提及你的訊息','<p class="muted">'+esc(m.by+' · '+m.time)+'</p><p style="white-space:pre-wrap">'+esc(m.text)+'</p>'+btn('前往通訊','page:chat','primary fullwidth'));quietCommand('chat.read','',{ids:[m.id]});}
    else {const t=allTasks().find(t=>t.id===r.target);if(t)detailTask(t.id);else throw new Error('工作已變更，請查看最新工作清單。');}

}
const originalPushSnapshot=applySnapshot;
applySnapshot=function(s){originalPushSnapshot(s);queueMicrotask(openPushRoute);};
window.addEventListener('hashchange',openPushRoute);
navigator.serviceWorker?.addEventListener('message',e=>{if(e.data?.type==='family-push-open')openPushRoute();});
