// V0.9 owns presentation. This adapter owns authentication, persistence and commands.
let sessionInfo=null,appConfig=null,stream=null,online=false,loading=false,submitting=false;
let outbox=[],lastSync='',pendingConfirm=null,previewSchedule=null,refreshTimer=null;
let deviceDB=null,activeSnapshot=null,closed=false;
let activeModal=null,modalVersions=null,modalDirty=false;
const oldModalOpen=modalOpen;
modalOpen=function(title,content){activeModal=null;modalDirty=false;modalVersions=state?{...state.versions}:null;oldModalOpen(title,content);el('dialogbody').querySelectorAll('.formlabel').forEach((label,i)=>{if(label.htmlFor)return;const field=label.nextElementSibling;if(field?.matches('input,select,textarea')){field.id||='dialogField'+i;label.htmlFor=field.id;}});};
document.addEventListener('input',e=>{if(modal.contains(e.target))modalDirty=true;});
document.addEventListener('change',e=>{if(modal.contains(e.target))modalDirty=true;});
const localKey='family-event-cache-v1';
async function db(){
  if(deviceDB)return deviceDB;
  deviceDB=await new Promise((resolve,reject)=>{const r=indexedDB.open(localKey,1);r.onupgradeneeded=()=>r.result.createObjectStore('cache');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});return deviceDB;
}
async function localGet(key){const d=await db();return new Promise((resolve,reject)=>{const r=d.transaction('cache').objectStore('cache').get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function localPut(key,value){const d=await db();return new Promise((resolve,reject)=>{const tx=d.transaction('cache','readwrite');tx.objectStore('cache').put(value,key);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});}
async function clearSnapshot(){await localPut('snapshot',null);sessionInfo=null;activeSnapshot=null;}
async function persistQueue(){if(sessionInfo?.person)await localPut('outbox:'+sessionInfo.person,outbox);}
async function clearLocal(){try{const d=await db();await new Promise((resolve,reject)=>{const tx=d.transaction('cache','readwrite');tx.objectStore('cache').clear();tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});}catch{}outbox=[];sessionInfo=null;activeSnapshot=null;}
async function api(path,options={}){
  const headers={'X-Family-Request':'1',...(sessionInfo?.csrf?{'X-CSRF-Token':sessionInfo.csrf}:{}),...(options.body?{'Content-Type':'application/json'}:{}),...options.headers};
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{const response=await fetch(path,{...options,headers,credentials:'same-origin',signal:options.signal||controller.signal});let body;try{body=await response.json();}catch{body={error:'伺服器回應格式異常。'};}if(!response.ok){const e=new Error(body.error||'操作失敗');e.status=response.status;e.code=body.code;throw e;}return body;}finally{clearTimeout(timer);}
}
function connection(message=''){
  const node=el('connection');if(!node)return;
  const failed=outbox.filter(x=>x.status==='failed').length;
  node.className='connection '+(!online?'offline':failed?'error':outbox.length?'pending':'');
  const text=message||(!person?'請登入活動工作台':!online?'離線閱讀 · 操作尚未同步':outbox.length?`${outbox.length} 筆待同步${failed?' · 請處理衝突':''}`:`已同步${appConfig?.mode==='training'?' · 獨立演練環境':''} · ${lastSync?new Date(lastSync).toLocaleTimeString('zh-TW',{hour:'2-digit',minute:'2-digit',hour12:false}):''}`);
  node.innerHTML='<span class="grow">'+esc(text)+'</span>'+(person?btn(outbox.length?'待同步 '+outbox.length:'帳號','account','ghost'):btn('重試','reload','ghost'));
}
function showError(error){toast(error.message||String(error));const old=el('actionError');if(old)old.remove();if(modal.open){const d=document.createElement('p');d.id='actionError';d.className='field-error';d.setAttribute('role','alert');d.textContent=error.message||String(error);el('dialogbody').append(d);}}
const legacyRender=render;
render=function(){
  if(!state||!person)return;
  const focus=document.activeElement,focusId=focus?.id,selection=focus?.selectionStart;
  const draft=el('message')?.value||'',mention=el('mentionPicker')?.value||'',scope=el('chatAudience')?.value||'';
  legacyRender();
  if(el('message'))el('message').value=draft;if(el('mentionPicker'))el('mentionPicker').value=mention;
  if(el('chatAudience'))el('chatAudience').value=scope;
  const nextFocus=focusId&&el(focusId);if(nextFocus&&focus!==nextFocus){nextFocus.focus({preventScroll:true});if(typeof selection==='number'&&nextFocus.setSelectionRange)try{nextFocus.setSelectionRange(selection,selection);}catch{}}
  document.querySelectorAll('svg').forEach(svg=>svg.setAttribute('aria-hidden','true'));
  document.querySelectorAll('button').forEach(b=>{if(!b.textContent.trim()&&!b.getAttribute('aria-label'))b.setAttribute('aria-label',b.dataset.action?.startsWith('check:')?'確認工作':'查看詳細');});
  connection();
};
const oldHeader=appHeader;
appHeader=function(){return oldHeader().replace('<div class="avatar" aria-hidden="true">','<button class="account-button avatar" data-action="account" aria-label="帳號與同步狀態">').replace('</div></div></div>','</button></div></div>');};
const oldHome=home;
home=function(){let value=oldHome();if(!state.started){value=value.replace('進行中','尚未開始');value='<div class="note warnbox section">活動尚未開始。'+(person.admin?btn('開始第一個活動','startevent','primary slim'):'請等候總控開始流程。')+'</div>'+value;}return value;};
const oldResources=resourceDetail;
resourceDetail=function(id){oldResources(id);const r=D.resources.find(x=>x.id===id);if(!r)return;const note=el('dialogbody').querySelector('p.note');if(note)note.remove();el('dialogbody').insertAdjacentHTML('beforeend','<div class="resource-links">'+(r.url?'<a href="'+esc(r.url)+'" target="_blank" rel="noopener noreferrer">開啟素材連結</a>':'')+(r.file?'<a href="/api/resources/'+encodeURIComponent(id)+'/file">下載 '+esc(r.file.name)+'（'+Math.ceil(r.file.size/1024)+' KB）</a>':'')+(!r.url&&!r.file?'<p class="muted">尚未提供素材連結或檔案；原始準備說明已完整保留。</p>':'')+(person.admin?btn('更新資源／附上檔案','editresource:'+id,'primary'):'')+'</div>');};
const oldActDetail=actDetail;
actDetail=function(id){oldActDetail(id);const a=act(id);if(!a)return;el('dialogbody').insertAdjacentHTML('beforeend','<div class="rule"></div><h3>完整執行資料</h3>'+[['原訂時間',fmt(a.start)+'–'+fmt(a.end)],['預計時間',fmt(a.start+(state.offsets[id]||0))+'–'+fmt(a.end+(state.offsets[id]||0)+(state.endOffsets[id]||0))],['實際時間',(state.actualStarts[id]!=null?fmt(state.actualStarts[id]):'尚未開始')+' / '+(state.actualEnds[id]!=null?fmt(state.actualEnds[id]):'尚未結束')],['前置準備',a.prep],['就緒條件',a.ready],['開始 Cue',a.cue],['結束條件',a.endCondition],['道具',a.items],['備援方式',a.fallback],['安排',a.planning]].map(([label,value])=>'<div class="detail-section"><strong>'+esc(label)+'</strong>'+esc(value||'依現場分工')+'</div>').join(''));};
const oldDetailTask=detailTask;
detailTask=function(id){oldDetailTask(id);const t=allTasks().find(t=>t.id===id);if(!t||isExtra(t))return;const rs=(t.resources||'').split(',').filter(Boolean);el('dialogbody').insertAdjacentHTML('beforeend',(person.admin&&t.type==='勾選'&&t.gate!=='安全必要'?'<div class="rule"></div>'+btn('記錄採用備案','fallback:'+id,'slim'):'')+(rs.length?'<div class="rule"></div><h3>相關資源</h3>'+rs.map(r=>btn(esc(r+' · '+(D.resources.find(x=>x.id===r)?.name||'')),'resource:'+r,'ghost')).join(''):'')+'<div class="rule"></div><h3>工作歷程</h3>'+((state.taskNotes[id]||[]).map(n=>'<div class="issue-note"><small>'+esc(n.who+' · '+n.time)+'</small><p>'+esc(n.body)+'</p></div>').join('')||'<p class="muted">尚無回報紀錄。</p>'));};
const oldManagement=management;
management=function(){return oldManagement()+(person.admin?'<div class="manage-list">'+[['settings','活動設定','日期、遊戲規則及桌次'],['guestimport','賓客資料維護','匯入名單、修正桌次與人數']].map(([p,n,s])=>btn(ic('gear')+'<div class="grow">'+n+'<small style="display:block;text-align:left">'+s+'</small></div>'+ic('arrow'),p,'quick-row')).join('')+'<a class="download-link fullwidth" href="/api/export">下載活動資料備份</a></div>':'');};
const oldGuests=guests;
guests=function(){let html=oldGuests();const gs=state.guests.filter(g=>g.session===guestSession),total=gs.reduce((n,g)=>n+g.count,0),arrived=gs.filter(g=>g.arrived).reduce((n,g)=>n+g.count,0);html=html.replace('<div class="guest-stats">','<div class="guest-stats">'+arrived+' / '+total+' 人到場 · ');return html;};
const oldGuestRows=guestRows;
// Decorate each row once. Scanning the growing full list was quadratic and also
// attached duplicate-name guests' controls to the first matching person.
function guestBatch(rows){return rows.length?rows.map(g=>oldGuestRows([g]).replace('<b>'+esc(g.name)+'</b>','<b>'+esc(g.name)+'</b> <small>'+g.count+' 人</small>'+(person.admin?btn('編輯','editguest:'+g.id,'ghost slim'):''))).join(''):oldGuestRows(rows);};
// Keep filtering and totals on the full list. Only build controls as rows approach the viewport.
const guestBatchSize=48;
let guestWindowKey='',guestWindowSize=guestBatchSize,guestObserver;
guestRows=function(rows){
  const key=JSON.stringify([person.name,guestSession,guestTable,guestFilter,guestQuery]);
  const reset=key!==guestWindowKey;
  if(reset){guestWindowKey=key;guestWindowSize=guestBatchSize;}
  guestObserver?.disconnect();
  let shown=Math.min(rows.length,guestWindowSize);
  const more=()=>shown<rows.length?'<button type="button" class="ghost fullwidth" id="moreGuests">顯示更多賓客（已顯示 '+shown+' / '+rows.length+' 筆）</button>':'';
  queueMicrotask(()=>{
    const host=el('guestRows'),scroll=el('pageScroll');
    if(!host||!scroll||key!==guestWindowKey)return;
    if(reset)scroll.scrollTop=0;
    function bind(){
      const button=host.querySelector('#moreGuests');
      if(!button)return;
      const append=()=>{
        if(!button.isConnected||key!==guestWindowKey)return;
        guestObserver?.disconnect();
        const start=shown;
        shown=guestWindowSize=Math.min(rows.length,shown+guestBatchSize);
        const focused=button===document.activeElement;
        button.insertAdjacentHTML('beforebegin',guestBatch(rows.slice(start,shown))+more());
        const first=host.children[start];
        button.remove();
        if(focused&&first){first.tabIndex=-1;first.focus({preventScroll:true});}
        bind();
      };
      button.onclick=append;
      // Printing must include matching rows that have not yet entered the viewport.
      button.printRemaining=()=>{
        if(el('guestPrintTail'))return;
        button.insertAdjacentHTML('beforebegin','<div id="guestPrintTail">'+guestBatch(rows.slice(shown))+'</div>');
      };
      if('IntersectionObserver' in window){
        guestObserver=new IntersectionObserver(entries=>{
          if(entries.some(entry=>entry.isIntersecting))append();
        },{root:scroll,rootMargin:'450px 0px'});
        guestObserver.observe(button);
      }
    }
    bind();
  });
  return guestBatch(rows.slice(0,shown))+more();
};
window.addEventListener('beforeprint',()=>el('moreGuests')?.printRemaining?.());
window.addEventListener('afterprint',()=>el('guestPrintTail')?.remove());
guestCount=function(session){const rows=state.guests.filter(g=>g.session===session);return {total:rows.reduce((n,g)=>n+g.count,0),arrived:rows.filter(g=>g.arrived).reduce((n,g)=>n+g.count,0)};};
const oldChat=chat;
chat=function(){return oldChat().replace('<div class="message-compose">','<div class="message-compose"><select id="chatAudience" aria-label="訊息範圍"><option value="">全場聊天室</option>'+people.filter(p=>p.name!==person.name&&!p.disabled).map(p=>'<option value="'+esc(p.name)+'">只傳給 '+esc(p.name)+'</option>').join('')+'</select>');};
const oldTables=tables;
tables=function(){return oldTables()+'<div class="rule"></div><h3>遊戲規則與執行</h3><p style="white-space:pre-wrap">'+esc(state.settings.gameRules||'原型玩法尚未定案，請在活動設定補上最終規則。')+'</p><p class="muted">每桌 '+state.settings.gameMinutes+' 分鐘 · '+(state.settings.confirmed?'規則已確認':'待確認')+'</p>'+state.tables.map(t=>'<div class="detail-section"><strong>第 '+t.n+' 桌</strong><p>'+esc(t.rule||state.settings.gameRules||'規則待定案')+'</p><p>道具：'+esc(t.items||'依 A28 定案')+'</p><p>執行：'+esc(t.method||'依 A29 定案')+'</p><p>備案：'+esc(t.fallback||'與新人及總控協調')+'</p>'+(t.startedAt?'<div class="game-timer" data-started="'+esc(t.startedAt)+'" data-finished="'+esc(t.finishedAt||'')+'"></div>':'')+(person.admin&&!t.done?btn(t.startedAt?'重新計時':'開始本桌計時','starttable:'+t.n,'slim',t.ready?'':'disabled'):'')+'</div>').join('');};
const oldPeoplePage=peoplePage;
peoplePage=function(){return oldPeoplePage()+btn('新增工作人員','newperson','primary fullwidth','style="margin-top:12px"');};
function unread(){return state.messages.filter(m=>m.by!==person.name&&(m.type==='notice'?!noticeSeen(m):!(state.seen[person.name]||[]).includes(m.id)));}
const oldNoticeDetail=noticeDetail;
noticeDetail=function(id){oldNoticeDetail(id);activeModal={kind:'notice',id};};
const oldRequestDetail=requestDetail;
requestDetail=function(t){oldRequestDetail(t);activeModal={kind:'request',id:t.id};};
const oldIssueDetail=issueDetail;
issueDetail=function(id){oldIssueDetail(id);activeModal={kind:'issue',id};};
function refreshModal(){
  if(!modal.open||!activeModal||modalDirty)return;
  const open=activeModal,top=modal.scrollTop,focused=document.activeElement?.dataset?.action;
  if(open.kind==='notice')noticeDetail(open.id);
  else if(open.kind==='request'){const t=state.extra.find(t=>t.id===open.id);if(t)requestDetail(t);else modal.close();}
  else if(open.kind==='issue'){const x=state.issues.find(x=>x.id===open.id);if(x)issueDetail(open.id);else modal.close();}
  modal.scrollTop=top;if(focused)modal.querySelector('[data-action="'+CSS.escape(focused)+'"]')?.focus({preventScroll:true});
}
function markChatRead(){const ids=state.messages.filter(m=>m.type!=='notice'&&!(state.seen[person.name]||[]).includes(m.id)).map(m=>m.id);if(ids.length)quietCommand('chat.read','',{ids});}
function markNoticeOpened(m){if(!noticeSeen(m))quietCommand('notice.read',m.id,{});}
function applySnapshot(snapshot){
  const ui=state?Object.fromEntries(['urgentCollapsed','prepExpanded','overviewExpanded','noticeLayout'].map(k=>[k,state[k]])):{};
  activeSnapshot=snapshot;state={...snapshot.state,...ui};person=snapshot.person;people=state.people;D=snapshot.data;clock=snapshot.clock;lastSync=snapshot.serverTime;appConfig={...appConfig,mode:snapshot.mode};
  if((page==='guests'&&!readGuest())||(['manage','people','logs'].includes(page)&&!person.admin))page='home';
  render();refreshModal();localPut('snapshot',{snapshot,session:sessionInfo,config:appConfig}).catch(()=>connection('本機快取不可用；連線操作正常'));
}
async function refresh(){
  if(loading||closed)return;loading=true;
  try{const snapshot=await api('/api/state');online=true;applySnapshot(snapshot);}
  catch(e){if(e.status===401){await lock();return;}online=false;connection();}
  finally{loading=false;}
}
function connectStream(){
  stream?.close();if(!person)return;stream=new EventSource('/api/events');
  stream.addEventListener('revision',event=>{online=true;if(Number(event.data)!==state?.revision){clearTimeout(refreshTimer);refreshTimer=setTimeout(refresh,40);}else connection();});
  stream.addEventListener('revoked',()=>lock());
  stream.onopen=()=>{online=true;connection();flushQueue();};stream.onerror=()=>{online=false;connection();};
}
function commandKeys(type,target,data){
  if(type.startsWith('activity.'))return ['schedule'];
  if(type==='task.set')return ['task:'+target,'assignment:'+target];
  if(type==='task.assign')return ['assignment:'+target];
  if(type==='extra.report')return ['extra:'+target,'extra:'+target+':'+data.who];
  if(type.startsWith('extra.')&&type!=='extra.create')return ['extra:'+target];
  if(type.startsWith('issue.')&&type!=='issue.create')return ['issue:'+target];
  if(type==='guest.checkin'||type==='guest.update')return ['guest:'+target];
  if(type==='guest.import')return ['guestlist'];if(type==='table.set')return ['tables','table:'+target];if(type==='table.configure')return ['tables'];
  if(type==='resource.update')return ['resource:'+target];if(type.startsWith('people.'))return ['people'];if(type==='settings.update')return ['settings'];if(type==='training.clock')return ['clock'];return [];
}
function makeCommand(type,target='',data={},expected){const versions=modal.open&&modalVersions?modalVersions:state.versions;return {id:crypto.randomUUID(),type,target,data,expected:expected||Object.fromEntries(commandKeys(type,target,data).map(k=>[k,versions[k]||0]))};}
function queueable(c){return c.type==='message.send'||c.type==='notice.ack'||c.type==='notice.read'||c.type==='chat.read'||c.type==='guest.checkin'&&c.data.arrived||c.type==='task.set'&&c.data.status==='done'&&D.tasks.find(t=>t.id===c.target)?.gate!=='安全必要';}
async function queue(c,status='pending',error=''){
  outbox.push({command:c,person:person.name,status,error,at:new Date().toISOString()});await persistQueue();connection();
}
async function submit(type,target='',data={},options={}){
  if(submitting)return false;submitting=true;
  const c=options.command||makeCommand(type,target,data,options.expected);
  try{
    if(!online||!navigator.onLine){if(!queueable(c))throw new Error('此操作需要連線並確認伺服器狀態，請連線後重試。');await queue(c);if(options.close!==false)modal.close();toast('已暫存，尚未完成同步');return true;}
    connection('正在儲存…');
    const result=await api('/api/commands',{method:'POST',body:JSON.stringify(c),withSnapshot:true});
    if(options.close!==false)modal.close();if(result.snapshot)applySnapshot(result.snapshot);else await refresh();toast(options.success||'已儲存並同步');return true;
  }catch(e){
    if(!e.status){online=false;await queue(c,queueable(c)?'pending':'uncertain','尚未確認伺服器是否完成此操作');if(options.close!==false)modal.close();toast('連線中斷，已保留操作編號，尚未確認完成');return queueable(c);}
    if(e.status===409){await refresh();if(modal.open)el('dialogbody').insertAdjacentHTML('beforeend','<p class="note warnbox">資料已更新。請關閉並重新開啟此表單，檢查最新內容後再提交。</p>');}if(e.status===401)await lock();showError(e);return false;
  }finally{submitting=false;connection();}
}
async function quietCommand(type,target,data){
  const c=makeCommand(type,target,data);try{if(online)await api('/api/commands',{method:'POST',body:JSON.stringify(c)});else if(!outbox.some(x=>x.command.type===type&&x.command.target===target))await queue(c);}catch(e){if(!e.status)await queue(c);}
}
let flushing=false;
async function flushQueue(){
  if(flushing||!online||!person)return;flushing=true;
  try{for(const entry of [...outbox]){
    if(entry.person!==person.name||entry.status==='failed')continue;
    try{if(entry.status==='uncertain')await api('/api/commands/'+entry.command.id);else await api('/api/commands',{method:'POST',body:JSON.stringify(entry.command)});outbox=outbox.filter(x=>x!==entry);await persistQueue();}
    catch(e){if(e.status===401){await lock();return;}if(!e.status){online=false;break;}entry.status='failed';entry.error=e.code==='NO_RECEIPT'?'伺服器沒有完成紀錄，請檢查最新資料後手動重新提交。':e.message;await persistQueue();}
  }await refresh();}finally{flushing=false;connection();}
}
async function lock(){stream?.close();stream=null;await persistQueue();person=null;state=null;await clearSnapshot();outbox=[];modal.close();showLogin('登入已失效，請重新登入。待同步操作會保留給原帳號。');}
function showLogin(error=''){
  person=null;state=null;el('trainingBar').classList.add('hide');el('topNotices').innerHTML='';el('mobile').innerHTML='';el('mast').innerHTML='';
  const authError=new URLSearchParams(location.search).get('authError');
  el('main').innerHTML='<div class="login-screen"><div class="login-brand"><span class="brandmark" aria-hidden="true">囍</span><h2>王周府・家宴</h2><p class="muted">姵吟 ＆ 啓瑋</p></div><p class="login-copy">工作人員登入後，即可查看最新流程、回報工作並與現場夥伴協作。</p><div class="login-error" role="alert">'+esc(error||authError||'')+'</div>'+(appConfig?.googleEnabled?'<a class="download-link" href="/api/auth/google">使用 Google 帳號登入</a>':'<p class="muted">Google 登入尚未設定，可先使用個人邀請。</p>')+'<form id="inviteLogin"><label class="formlabel" for="inviteCode">個人邀請碼</label><input id="inviteCode" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="貼上邀請碼或邀請連結" required><button class="primary" type="submit">使用邀請登入</button></form>'+(appConfig?.mode==='training'?'<div class="rule"></div><strong>獨立演練環境</strong><p class="muted">以下僅用於角色驗收；賓客與現場紀錄為示範，操作會儲存在獨立測試資料庫。</p><div class="training-choices">'+appConfig.people.map(p=>btn(esc(p.name)+'<small style="display:block">'+esc(p.role)+'</small>','traininglogin:'+p.name)).join('')+'</div>':'')+'</div>';
  if(appConfig?.multiDevice){
    const input=el('inviteCode');
    input.type='password';
    input.placeholder='貼上個人代碼或邀請連結';
    input.labels[0].textContent='個人代碼或單次邀請';
    const submit=el('inviteLogin').querySelector('button');
    if(!new URLSearchParams(location.hash.slice(1)).has('invite'))submit.textContent='進入家宴';
    submit.insertAdjacentHTML('beforebegin','<label style="display:flex;align-items:center;gap:8px;margin:12px 0;font-size:14px"><input id="rememberDevice" type="checkbox" style="width:18px;height:18px;margin:0">在私人裝置保持登入 30 天</label>');
    const google=document.querySelector('.login-screen a[href="/api/auth/google"]');
    if(google)el('rememberDevice').onchange=()=>{google.href='/api/auth/google?remember='+(el('rememberDevice').checked?'1':'0');};
  }
  el('inviteLogin').onsubmit=async e=>{e.preventDefault();let code=el('inviteCode').value.trim();if(code.includes('#invite='))code=code.split('#invite=')[1];try{await api(appConfig?.multiDevice&&code.length<32?'/api/auth/personal':'/api/auth/invite',{method:'POST',body:JSON.stringify({code,remember:!!el('rememberDevice')?.checked})});await clearSnapshot();await boot();}catch(e){showLogin(e.message);}};
  const fragment=new URLSearchParams(location.hash.slice(1));if(fragment.has('invite')){el('inviteCode').value=fragment.get('invite');history.replaceState(null,'',location.pathname);}
  connection(error||'請登入活動工作台');
}
function trainingBar(){const node=el('trainingBar');if(appConfig?.mode!=='training'){node.classList.add('hide');return;}node.classList.remove('hide');node.innerHTML='<label for="persona">角色驗收</label><select id="persona" aria-label="切換演練身分">'+people.filter(p=>!p.disabled).map(p=>'<option '+(p.name===person.name?'selected':'')+' value="'+esc(p.name)+'">'+esc(p.name+' · '+p.role)+'</option>').join('')+'</select>'+btn('演練時鐘','trainingclock','slim');el('persona').onchange=e=>action('traininglogin:'+e.target.value);}
async function boot(){
  closed=false;
  try{appConfig=await api('/api/config');sessionInfo=await api('/api/session');outbox=await localGet('outbox:'+sessionInfo.person)||[];const snapshot=await api('/api/state');online=true;applySnapshot(snapshot);trainingBar();connectStream();await flushQueue();}
  catch(e){if(e.status===401){await clearSnapshot();showLogin();return;}const cache=await localGet('snapshot').catch(()=>null);if(cache?.session?.expires>Date.now()){sessionInfo=cache.session;appConfig=cache.config;outbox=await localGet('outbox:'+sessionInfo.person)||[];online=false;applySnapshot(cache.snapshot);trainingBar();connectStream();}else showLogin('無法連線，且本機沒有可使用的離線資料。');}
}
function confirmCommand(title,body,c){pendingConfirm=c;modalOpen(title,'<p>'+esc(body)+'</p><div class="row" style="margin-top:16px">'+btn('取消','close')+btn('確認','confirmcommand','primary')+'</div>');}
function account(){modalOpen('帳號與同步','<h3>'+esc(person.name)+'</h3><p class="muted">'+esc(roleLabel(person))+'</p><p class="version-label">'+(appConfig.mode==='training'?'隔離演練環境':'正式資料環境')+' · 版本 '+state.revision+'</p>'+(appConfig.multiDevice?'<p class="muted">此裝置登入至 '+esc(new Date(sessionInfo.expires).toLocaleString('zh-TW'))+'</p>'+btn('個人代碼與裝置','access:'+person.name,'fullwidth'):'')+(appConfig.googleEnabled?'<a class="download-link fullwidth" href="/api/auth/google?link=1'+(appConfig.multiDevice&&sessionInfo.expires>Date.now()+72*3600000?'&amp;remember=1':'')+'" >綁定此 Google 帳號</a>':'')+'<div class="rule"></div><h3>待同步操作 · '+outbox.length+'</h3>'+outbox.map((x,i)=>'<div class="issue-note"><strong>'+esc(x.command.type)+'</strong><p>'+esc(x.status==='failed'?x.error:'等待重新連線，尚未正式完成')+'</p>'+btn('捨棄','discardqueue:'+i,'ghost slim')+(x.status==='failed'?btn('檢查後重新提交','retryqueue:'+i,'slim'):'')+'</div>').join('')+btn('重新連線／重試','reconnect','primary fullwidth')+'<div class="rule"></div><a class="download-link fullwidth" href="/api/offline-rundown">下載我的流程與工作備份</a><p class="muted">此裝置保留最近同步資料供離線閱讀；登出時會清除本機快取。</p>'+btn('登出並清除本機資料','logout','danger fullwidth','style="margin-top:10px"'));}
async function invite(name){
  if(!person.admin)return;
  try{const list=await api('/api/invites'),latest=list.find(x=>x.person===name),p=people.find(p=>p.name===name);modalOpen(name+' · 邀請管理','<p>帳號：'+(p.disabled?'已停用':'啟用中')+'</p><p>Google 綁定：'+(p.googleLinked?esc(p.email||'已綁定'):'尚未綁定')+'</p><p>邀請：'+(!latest?'未核發':latest.revoked?'已撤銷':latest.used?'已使用':latest.expires<Date.now()?'已到期':'等待使用')+'</p><p class="muted">邀請單次使用，72 小時有效。重新核發會撤銷舊邀請與其登入狀態。請自行私下分享。</p><div class="row wrap" style="margin-top:12px">'+btn('產生／重新核發邀請','issueinvite:'+name,'primary')+btn('撤銷邀請','revokeinvite:'+name,'danger')+(appConfig.multiDevice?btn('個人代碼與裝置','access:'+name):'')+btn('角色與帳號設定','editperson:'+name)+'</div>');}catch(e){showError(e);}
}
function settingsForm(){
  const s=state.settings;modalOpen('活動設定','<div class="form-grid"><label for="eventDate">活動日期（台北時間）</label><input id="eventDate" type="date" value="'+esc(s.eventDate)+'"><label for="venue">場地／補充位置</label><input id="venue" value="'+esc(s.venue)+'"><label for="gameRules">已定案遊戲規則</label><textarea id="gameRules" rows="5">'+esc(s.gameRules)+'</textarea><label for="gameMinutes">每桌分鐘</label><input id="gameMinutes" type="number" min="1" max="60" value="'+s.gameMinutes+'"><label class="checkbox-row"><input id="gameConfirmed" type="checkbox" '+(s.confirmed?'checked':'')+'>規則、判勝及備案已與新人確認</label></div>'+btn('儲存活動設定','savesettings','primary fullwidth')+'<div class="rule"></div><h3>遊戲桌次與每桌安排</h3><p class="muted">每行：桌號 | 規則 | 道具 | 執行方式 | 備案。只填桌號時沿用共用規則。已開始或完成的桌次不可刪除。</p><label class="formlabel" for="tableConfig">實際桌次</label><textarea id="tableConfig" rows="7">'+esc(state.tables.map(t=>[t.n,t.rule||'',t.items||'',t.method||'',t.fallback||''].join(' | ')).join('\n'))+'</textarea>'+btn('儲存桌次','savetableconfig','primary fullwidth'));
}
function guestImportForm(){modalOpen('匯入賓客名單','<p class="muted">貼上 CSV，欄位為 id,name,session,table,count。session 請填「午宴」或「晚宴」。同 ID 更新基本資料並保留報到紀錄；新 ID 一律尚未到場。</p><label class="formlabel" for="guestCsv">賓客 CSV</label><textarea id="guestCsv" rows="10" placeholder="id,name,session,table,count"></textarea><div id="importPreview"></div>'+btn('預覽匯入','previewguestimport','primary fullwidth'));}
function parseCsv(input){
  const rows=[];let row=[],field='',quoted=false;
  for(let i=0;i<input.length;i++){const c=input[i];if(c==='"'){if(quoted&&input[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){row.push(field);field='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&input[i+1]==='\n')i++;row.push(field);if(row.some(x=>x.trim()))rows.push(row);row=[];field='';}else field+=c;}
  if(quoted)throw new Error('CSV 引號未成對。');row.push(field);if(row.some(x=>x.trim()))rows.push(row);return rows;
}
let importGuests=[];
function previewGuests(){const rows=parseCsv(el('guestCsv').value.trim());if(rows[0]?.join(',').replace(/^\uFEFF/,'')!=='id,name,session,table,count')throw new Error('第一列必須為 id,name,session,table,count');importGuests=rows.slice(1).map((r,i)=>{if(r.length!==5)throw new Error('第 '+(i+2)+' 列必須有五個欄位');return {id:r[0].trim(),name:r[1].trim(),session:r[2].trim(),table:Number(r[3]),count:Number(r[4]||1)};});if(!importGuests.length)throw new Error('名單不可為空。');el('importPreview').innerHTML='<div class="note section">將匯入 '+importGuests.length+' 筆、'+importGuests.reduce((n,g)=>n+g.count,0)+' 人。新增 '+importGuests.filter(g=>!state.guests.some(x=>x.id===g.id)).length+' 筆；其餘更新基本資料。</div>'+importGuests.slice(0,8).map(g=>'<p>'+esc(g.name+' · '+g.session+' · 第 '+g.table+' 桌 · '+g.count+' 人')+'</p>').join('')+btn('確認匯入','commitguestimport','primary fullwidth');}
function editPerson(name){const p=people.find(p=>p.name===name);if(!p)return;modalOpen('角色與帳號：'+name,'<label class="formlabel" for="personKind">角色</label><select id="personKind">'+[['staff','工作人員'],['couple','活動主人（管理者）'],['controller','現場總控（管理者）']].map(([v,n])=>'<option value="'+v+'" '+(p.kind===v?'selected':'')+'>'+n+'</option>').join('')+'</select><label class="formlabel" for="personRole">分工</label><input id="personRole" value="'+esc(p.role)+'"><label class="checkbox-row"><input id="guestRead" type="checkbox" '+(p.guestRead?'checked':'')+'>可查詢賓客</label><label class="checkbox-row"><input id="checkin" type="checkbox" '+(p.checkin?'checked':'')+'>可確認到場／更正</label><label class="checkbox-row"><input id="disabledPerson" type="checkbox" '+(p.disabled?'checked':'')+'>停用帳號並撤銷登入</label>'+btn('儲存角色與權限','saveperson:'+name,'primary fullwidth'));}
function editResource(id){const r=D.resources.find(r=>r.id===id);modalOpen('更新資源：'+r.name,'<label class="formlabel" for="resourceStatus">準備狀態</label><input id="resourceStatus" value="'+esc(r.status)+'"><label class="formlabel" for="resourceNote">備註／備援資訊</label><textarea id="resourceNote" rows="4">'+esc(r.note)+'</textarea><label class="formlabel" for="resourceUrl">素材連結（HTTPS）</label><input id="resourceUrl" type="url" value="'+esc(r.url||'')+'">'+btn('儲存資源資訊','saveresource:'+id,'primary fullwidth','style="margin-top:12px"')+'<div class="rule"></div><label class="formlabel" for="resourceFile">附上檔案（最多 50 MB）</label><input id="resourceFile" type="file" accept=".pdf,.txt,.csv,.png,.jpg,.jpeg,.webp,.mp4,.mov,.mp3,.m4a,.wav,.zip,.docx,.xlsx,.pptx">'+btn('上傳檔案','uploadresource:'+id,'slim fullwidth','style="margin-top:8px"'));}
async function previewDelay(id){
  const n=Number(el('delta')?.value),dir=Number(document.querySelector('input[name="direction"]:checked')?.value||1);
  if(!Number.isInteger(n)||n<1||n>60){showDelayError('請輸入 1–60 的整數分鐘。');return;}
  try{const p=await api('/api/schedule/preview',{method:'POST',body:JSON.stringify({id,minutes:n*dir})});previewSchedule={id,minutes:n*dir,version:p.version};modalOpen('預覽時間調整','<p><strong>'+esc(act(id).name)+'</strong> · '+(dir>0?'延後 ':'提前 ')+n+' 分鐘</p><p class="muted">尚未儲存；原訂與實際時間保留，不會自動開始下一段。</p><div class="delay-preview">'+p.shifts.filter(x=>x.ds||x.de).map(x=>{const a=act(x.id);return '<div class="lineitem"><div class="grow"><strong>'+esc(a.name)+'</strong><div class="muted">'+fmt(fstart(a))+'–'+fmt(fend(a))+'</div></div><strong class="times">'+fmt(fstart(a)+x.ds)+'–'+fmt(fend(a)+x.de)+'</strong></div>';}).join('')+'</div><div class="delay-footer">'+btn('返回調整','backdelay:'+id+','+n*dir)+btn('確認並更新','commitdelay:'+id+','+n*dir,'primary')+'</div>');}catch(e){showDelayError(e.message);}
}
async function action(s){
  const i=s.indexOf(':'),k=i<0?s:s.slice(0,i),id=i<0?'':s.slice(i+1);
  const value=id=>el(id)?.value?.trim()||'';
  const showExceptions=()=>{page='work';workFilter='exceptions';issueFilter='open';modal.close();render();};
  try{
    if(k==='close'){modal.close();pendingConfirm=null;return;}
    if(k==='reload'){await boot();return;}
    if(k==='traininglogin'){
      if(outbox.length){showError(new Error('仍有待同步操作，請先同步或在帳號頁捨棄後再切換身分。'));return;}
      stream?.close();await api('/api/auth/training',{method:'POST',body:JSON.stringify({name:id,remember:!!el('rememberDevice')?.checked})});await clearSnapshot();clearViewPositions();page='home';workFilter='mine';modal.close();await boot();return;
    }
    if(!person)return;
    if(k==='account'){account();return;}
    if(appConfig.multiDevice&&k==='access'){
      modalOpen(id+' · 登入管理','<p>換瀏覽器時，用同一組個人代碼即可登入。請勿分享給其他人。</p><div style="display:grid;gap:10px">'+btn('產生或重設個人代碼','accesscheck:rotate,'+id,'primary')+btn('停用個人代碼','accesscheck:remove,'+id)+btn('登出其他裝置','accesscheck:others,'+id,'danger')+'</div>');return;
    }
    if(appConfig.multiDevice&&k==='accesscheck'){
      const op=id.split(',')[0],name=id.slice(op.length+1);
      const note=op==='others'?'將登出此人的其他裝置。若代碼可能外洩，請一併重設。':'舊代碼會失效，其他使用舊代碼登入的裝置將登出。邀請及 Google 登入不受影響。';
      modalOpen(name+' · '+({rotate:'重設個人代碼',remove:'停用個人代碼',others:'登出其他裝置'})[op],'<p>'+note+'</p>'+btn('取消','access:'+name)+btn('確認','accessdo:'+id,'primary'));return;
    }
    if(appConfig.multiDevice&&k==='accessdo'){
      const op=id.split(',')[0],name=id.slice(op.length+1);
      {
        const result=await api('/api/access',{method:'POST',body:JSON.stringify({name,action:op})});
        if(result.code){
          modal.addEventListener('close',()=>{el('newPersonalCode')?.remove();},{once:true});
          modalOpen(name+' · 個人代碼','<p>只顯示這一次，請存入密碼管理器。代碼可重複使用，直到重設或停用。</p><output id="newPersonalCode" style="display:block;overflow-wrap:anywhere;letter-spacing:1px;margin:18px 0">'+esc(result.code.match(/.{4}/g).join('-'))+'</output>'+btn('複製代碼','copyaccess','primary fullwidth'));
        }else modalOpen(name+' · 已完成','<p>'+(op==='others'?'其他裝置已登出。':'個人代碼已停用。')+'</p>');
      }
      return;
    }
    if(k==='copyaccess'){await navigator.clipboard.writeText(el('newPersonalCode').textContent);toast('已複製個人代碼');return;}
    if(k==='logout'){
      if(outbox.length){showError(new Error('尚有未同步操作，請先同步或明確捨棄。'));return;}
      await api('/api/auth/logout',{method:'POST',body:'{}'});stream?.close();await clearLocal();modal.close();showLogin();return;
    }
    if(k==='reconnect'){await refresh();connectStream();await flushQueue();if(person)account();return;}
    if(k==='discardqueue'){outbox.splice(Number(id),1);await persistQueue();connection();account();return;}
    if(k==='retryqueue'){
      const entry=outbox[Number(id)];if(!entry)return;await refresh();const c=makeCommand(entry.command.type,entry.command.target,entry.command.data);
      pendingConfirm={...c,queueIndex:Number(id)};modalOpen('重新提交待同步操作','<p>請先確認最新資料。重新提交將使用目前版本，原操作內容：</p><pre style="white-space:pre-wrap">'+esc(JSON.stringify(c.data,null,2))+'</pre>'+btn('返回','account')+btn('確認重新提交','confirmcommand','primary'));return;
    }
    if(k==='confirmcommand'){
      if(!pendingConfirm)return;const {queueIndex,...c}=pendingConfirm;pendingConfirm=null;
      const ok=await submit(c.type,c.target,c.data,{command:c});if(ok&&queueIndex!==undefined){outbox.splice(queueIndex,1);await persistQueue();connection();}return;
    }
    if(k==='page'){
      if(id==='issues'){showExceptions();return;}
      if(['people','manage','logs'].includes(id)&&!person.admin||id==='guests'&&!readGuest())throw new Error('此身分沒有權限。');
      page=id;modal.close();render();if(page==='chat')markChatRead();history.replaceState(null,'','#'+id);return;
    }
    if(k==='opennotice'||k==='notice'){noticeDetail(id);return;}
    if(k==='noticehistory'){noticeHistory();return;}
    if(k==='ack'){if(await submit('notice.ack',id,{}, {close:false}))noticeDetail(id);return;}
    if(k==='collapsenotice'||k==='expandnotice'){state.noticeLayout??={};state.noticeLayout[noticePrefKey()]={id,collapsed:k==='collapsenotice'};render();return;}
    if(k==='history'){showHistory=!showHistory;render();return;}
    if(k==='phase'){phaseFilter=id;render();return;}
    if(k==='workfilter'){workFilter=id;render();return;}
    if(k==='workhub'||k==='mywork'||k==='allwork'){page='work';workFilter=k==='allwork'?'all':'mine';modal.close();render();return;}
    if(k==='exceptions'){showExceptions();return;}
    if(k==='issuefilter'){issueFilter=id;render();return;}
    if(k==='issuescope'){issueScope=issueScope==='all'?'mine':'all';render();return;}
    if(k==='toggleurgent'){state.urgentCollapsed??={};state.urgentCollapsed[person.name]=!state.urgentCollapsed[person.name];render();return;}
    if(k==='session'){guestSession=id;guestTable='';guestFilter='all';guestQuery='';render();return;}
    if(k==='guestfilter'){guestFilter=id;render();return;}
    if(k==='guesttable'){guestTable=guestTable===id?'':id;render();return;}
    if(k==='clearsearch'){guestQuery='';render();return;}
    if(k==='activity'){actDetail(id);return;}
    if(k==='task'){detailTask(id);return;}
    if(k==='resource'){resourceDetail(id);return;}
    if(k==='resourcesearch'){resourceQuery=value('resourceSearch');render();return;}
    if(k==='issue'){issueDetail(id);return;}
    if(k==='invite'){await invite(id);return;}
    if(k==='delay'){delayUI(id);return;}
    if(k==='quickmin'){el('delta').value=id;el('delayError')?.classList.add('hide');return;}
    if(k==='backdelay'){const [aid,n]=id.split(',');delayUI(aid,Number(n));return;}
    if(k==='applydelay'){await previewDelay(id);return;}
    if(k==='commitdelay'){
      if(!previewSchedule)throw new Error('請先預覽調整結果。');
      await submit('activity.delay',previewSchedule.id,{minutes:previewSchedule.minutes},{expected:{schedule:previewSchedule.version}});return;
    }
    if(k==='confirmcomplete'||k==='complete'){confirmCommand('結束目前活動','將記錄「'+curr().name+'」實際結束於 '+fmt(clock)+'。未完成工作會保留；後續預計時間重新計算。',makeCommand('activity.complete',state.current,{}));return;}
    if(k==='go'||k==='startevent'){const n=k==='startevent'?D.activities[0]:next();if(n)confirmCommand('開始活動','確認必要準備已就緒，開始「'+n.name+'」？',makeCommand('activity.start',n.id,{}));return;}
    if(k==='hold'){await submit('activity.hold',state.current,{hold:!state.hold});return;}
    if(k==='check'){
      const t=allTasks().find(x=>x.id===id);if(!t)return;if(isExtra(t)){requestDetail(t);return;}
      const linked=issueRows().find(x=>x.task===id&&issueOpen(x));if(linked){issueDetail(linked.id);return;}
      const status=isResolved(t)?'pending':'done';
      if(t.gate==='安全必要'||status==='pending')confirmCommand(status==='pending'?'重新開啟工作':'安全必要確認',t.criteria,makeCommand('task.set',id,{status}));
      else await submit('task.set',id,{status});return;
    }
    if(k==='fallback'){const t=allTasks().find(t=>t.id===id);modalOpen('記錄採用備案','<p>'+esc(t.fallback)+'</p><label class="formlabel" for="fallbackReason">實際採用方式及確認人</label><textarea id="fallbackReason" rows="4"></textarea>'+btn('確認採用備案','savefallback:'+id,'primary'));return;}
    if(k==='savefallback'){await submit('task.set',id,{status:'fallback',reason:value('fallbackReason')});return;}
    if(k==='guestcheck'){await submit('guest.checkin',id,{arrived:true});return;}
    if(k==='guestundo'){const g=state.guests.find(g=>g.id===id);modalOpen('更正到場紀錄','<p>確認撤回 '+esc(g.name)+' 的'+esc(g.session)+'報到？</p><label class="formlabel" for="undoReason">更正原因</label><input id="undoReason" placeholder="例如：誤勾同名賓客"><div class="row" style="margin-top:12px">'+btn('確認撤回','confirmundo:'+id,'danger')+btn('取消','close')+'</div>');return;}
    if(k==='confirmundo'){await submit('guest.checkin',id,{arrived:false,reason:value('undoReason')});return;}
    if(k==='assign'){const t=allTasks().find(t=>t.id===id);if(isExtra(t)){requestForm(t);return;}modalOpen('任務轉派','<p>'+esc(t.name)+'</p><label class="formlabel" for="assignee">新負責人</label><select id="assignee">'+people.filter(p=>!p.disabled).map(p=>'<option>'+esc(p.name)+'</option>').join('')+'</select><label class="formlabel" for="assignreason">原因</label><input id="assignreason">'+btn('確認轉派','saveassign:'+id,'primary'));return;}
    if(k==='saveassign'){await submit('task.assign',id,{who:value('assignee'),reason:value('assignreason')});return;}
    if(k==='newtask'){requestForm();return;}
    if(k==='assigneesall'||k==='assigneesclear'){document.querySelectorAll('input[name="taskAssignee"]').forEach(x=>x.checked=k==='assigneesall');el('assigneeCount').textContent='已選 '+selectedAssignees().length+' 人';return;}
    if(k==='savenew'){
      const assignees=selectedAssignees(),name=value('taskname');if(!name||!assignees.length){el('requestError').textContent=!name?'請填寫需要協助的事項。':'請至少選擇一位協助人員。';return;}
      if(await submit('extra.create','',{name,assignees,activity:value('taskact'),completionMode:value('completionMode')}))showExceptions();return;
    }
    if(k==='extraassign'){requestForm(state.extra.find(x=>x.id===id));return;}
    if(k==='saveextraassign'){if(await submit('extra.assign',id,{assignees:selectedAssignees(),reason:value('assignReason')},{close:false}))requestDetail(state.extra.find(x=>x.id===id));return;}
    if(k==='extrareport'){const [tid,who]=id.split(','),t=state.extra.find(x=>x.id===tid);if(await submit('extra.report',tid,{who,done:!t.responses[who]},{close:false}))requestDetail(state.extra.find(x=>x.id===tid));return;}
    if(k==='extracomplete'||k==='extraopen'){if(await submit('extra.shared',id,{done:k==='extracomplete'},{close:false}))requestDetail(state.extra.find(x=>x.id===id));return;}
    if(k==='report'){const t=allTasks().find(t=>t.id===id);modalOpen('回報問題','<p>'+esc(t.name)+'</p><label class="formlabel" for="issuebody">問題內容</label><textarea id="issuebody" rows="3"></textarea>'+btn('送出回報','sendreport:'+id,'primary'));return;}
    if(k==='newissue'){modalOpen('回報異常','<label class="formlabel" for="issueTitle">發生什麼事</label><input id="issueTitle"><label class="formlabel" for="issueActivity">關聯活動</label><select id="issueActivity"><option value="">不指定</option>'+D.activities.map(a=>'<option value="'+esc(a.id)+'" '+(a.id===state.current?'selected':'')+'>'+esc(a.name)+'</option>').join('')+'</select><label class="formlabel" for="issuePriority">需要立即處理嗎？</label><select id="issuePriority"><option value="later">稍後處理／依活動時間</option><option value="urgent">需要立即處理</option></select><label class="formlabel" for="issueBody">補充說明</label><textarea id="issueBody" rows="3"></textarea>'+btn('送出給管理者','saveissue','primary fullwidth','style="margin-top:12px"'));return;}
    if(k==='saveissue'||k==='sendreport'){
      const t=k==='sendreport'?allTasks().find(t=>t.id===id):null;
      if(await submit('issue.create','',{title:t?.name||value('issueTitle'),body:t?value('issuebody'):value('issueBody'),activity:t?.activity||value('issueActivity'),task:t?.id||'',priority:t?'later':value('issuePriority')}))showExceptions();return;
    }
    if(k==='saveissueassign'){if(await submit('issue.assign',id,{who:value('issueAssignee'),priority:value('issuePriority')},{close:false}))issueDetail(id);return;}
    if(['issueprogress','issuereview','issueresolve','issuereopen'].includes(k)){const types={issueprogress:'issue.progress',issuereview:'issue.review',issueresolve:'issue.resolve',issuereopen:'issue.reopen'};if(await submit(types[k],id,{body:value('response')},{close:false}))issueDetail(id);return;}
    if(k==='send'){
      const text=value('message');if(!text)return;const scope=value('chatAudience');
      if(await submit('message.send','',{text,...(scope?{audience:[scope]}:{})},{close:false})){if(el('message'))el('message').value='';chatFollow=true;render();markChatRead();}return;
    }
    if(k==='announce'){modalOpen('發布公告','<label class="formlabel" for="noticeText">公告內容</label><textarea id="noticeText" rows="3"></textarea><div class="note compact">公告全場可見。請勾選需要確認收到的人；確認收到不代表工作完成。</div><label class="formlabel">需確認收到的人員</label>'+people.filter(p=>p.name!==person.name&&!p.disabled).map(p=>'<label class="notice-req"><input type="checkbox" name="target" value="'+esc(p.name)+'" checked>'+esc(p.name)+'</label>').join('')+btn('發布公告','saveannounce','primary fullwidth'));return;}
    if(k==='saveannounce'){await submit('notice.create','',{text:value('noticeText'),targets:[...document.querySelectorAll('input[name=target]:checked')].map(x=>x.value)});return;}
    if(k==='issueinvite'){
      if(!online)throw new Error('核發邀請需要連線。');const r=await api('/api/invites',{method:'POST',body:JSON.stringify({name:id})});
      modalOpen(id+' · 個人邀請','<p class="muted">單次使用，有效至 '+esc(new Date(r.expires).toLocaleString('zh-TW'))+'。請自行私下分享；系統不會寄送。</p><img class="qr-image" src="'+esc(r.qr)+'" alt="'+esc(id)+' 的個人邀請 QR Code"><div class="invite-code">'+esc(r.url)+'</div>'+btn('複製邀請連結','copyinvite','primary fullwidth','data-url="'+esc(r.url)+'" style="margin-top:10px"'));await refresh();return;
    }
    if(k==='copyinvite'){const url=document.querySelector('[data-action="copyinvite"]').dataset.url;await navigator.clipboard.writeText(url);toast('已複製邀請連結');return;}
    if(k==='revokeinvite'){modalOpen('撤銷邀請','<p>確認撤銷 '+esc(id)+' 的邀請與由邀請建立的登入狀態？</p>'+btn('取消','close')+btn('確認撤銷','confirmrevoke:'+id,'danger'));return;}
    if(k==='confirmrevoke'){await api('/api/invites/revoke',{method:'POST',body:JSON.stringify({name:id})});await refresh();await invite(id);return;}
    if(k==='tableready'||k==='tablefinish'||k==='starttable'){
      const t=state.tables.find(t=>t.n===Number(id));if(!t)return;const field=k==='tableready'?'ready':k==='tablefinish'?'done':'started',v=field==='started'?true:!t[field];
      if(field==='ready'&&v)await submit('table.set',id,{field,value:v});else confirmCommand('更新第 '+id+' 桌',field==='done'?(v?'確認遊戲已完成，獎品已發？':'確認撤回本桌完成狀態？'):field==='started'?'確認開始本桌計時？':'確認撤回道具就緒？',makeCommand('table.set',id,{field,value:v}));return;
    }
    if(k==='settings'){settingsForm();return;}
    if(k==='savesettings'){await submit('settings.update','',{eventDate:value('eventDate'),venue:value('venue'),gameRules:value('gameRules'),gameMinutes:Number(value('gameMinutes')),confirmed:el('gameConfirmed').checked});return;}
    if(k==='savetableconfig'){const tables=value('tableConfig').split('\n').filter(s=>s.trim()).map(s=>{const [n,rule='',items='',method='',fallback='']=s.split('|').map(v=>v.trim());return {n:Number(n),rule,items,method,fallback};});await submit('table.configure','',{tables});return;}
    if(k==='guestimport'){guestImportForm();return;}
    if(k==='previewguestimport'){previewGuests();return;}
    if(k==='commitguestimport'){await submit('guest.import','',{guests:importGuests});return;}
    if(k==='editguest'){const g=state.guests.find(g=>g.id===id);modalOpen('編輯賓客','<label class="formlabel" for="guestName">姓名／家庭</label><input id="guestName" value="'+esc(g.name)+'"><label class="formlabel" for="guestEditSession">場次</label><select id="guestEditSession">'+['午宴','晚宴'].map(x=>'<option '+(x===g.session?'selected':'')+'>'+x+'</option>').join('')+'</select><label class="formlabel" for="guestEditTable">桌號</label><input id="guestEditTable" type="number" value="'+g.table+'"><label class="formlabel" for="guestCount">人數</label><input id="guestCount" type="number" min="1" value="'+g.count+'">'+btn('儲存','saveguest:'+id,'primary fullwidth'));return;}
    if(k==='saveguest'){await submit('guest.update',id,{name:value('guestName'),session:value('guestEditSession'),table:Number(value('guestEditTable')),count:Number(value('guestCount'))});return;}
    if(k==='editperson'){editPerson(id);return;}
    if(k==='saveperson'){confirmCommand('變更角色與帳號','變更會立即影響此人的權限；停用會撤銷所有登入。',makeCommand('people.update',id,{kind:value('personKind'),role:value('personRole'),guestRead:el('guestRead').checked,checkin:el('checkin').checked,disabled:el('disabledPerson').checked}));return;}
    if(k==='newperson'){modalOpen('新增工作人員','<label class="formlabel" for="newPersonName">人員名稱（不可重複）</label><input id="newPersonName"><label class="formlabel" for="newPersonRole">分工</label><input id="newPersonRole">'+btn('新增','savepersonnew','primary fullwidth'));return;}
    if(k==='savepersonnew'){await submit('people.create','',{name:value('newPersonName'),role:value('newPersonRole')});return;}
    if(k==='editresource'){editResource(id);return;}
    if(k==='saveresource'){if(await submit('resource.update',id,{status:value('resourceStatus'),note:value('resourceNote'),url:value('resourceUrl')},{close:false}))resourceDetail(id);return;}
    if(k==='uploadresource'){
      const file=el('resourceFile').files[0];if(!file)throw new Error('請選擇檔案。');if(file.size>50*1024*1024)throw new Error('檔案不可超過 50 MB。');
      connection('正在上傳檔案…');await api('/api/resources/'+encodeURIComponent(id)+'/file',{method:'PUT',body:file,headers:{'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(file.name),'X-File-Type':file.type,'X-Expected-Version':String(state.versions['resource:'+id]||0)}});await refresh();resourceDetail(id);toast('檔案已上傳');return;
    }
    if(k==='trainingclock'){if(!person.admin){toast('演練時鐘由管理者調整');return;}modalOpen('演練時鐘','<p class="muted">只影響獨立演練環境，用於驗收工作觸發及流程時間；正式環境使用伺服器台北時間。</p><label class="formlabel" for="trainingTime">演練時間</label><input id="trainingTime" type="time" value="'+fmt(clock)+'">'+btn('更新演練時間','savetrainingclock','primary fullwidth'));return;}
    if(k==='savetrainingclock'){const [h,m]=value('trainingTime').split(':').map(Number);await submit('training.clock','',{minute:h*60+m});return;}
    throw new Error('操作不存在，請重新載入最新版本。');
  }catch(e){showError(e);}
}
document.addEventListener('click',async e=>{const b=e.target.closest('button[data-action]');if(!b||b.disabled)return;const previous=b.disabled;b.disabled=true;try{await action(b.dataset.action);}finally{if(b.isConnected)b.disabled=previous;}});
window.addEventListener('online',async()=>{await refresh();if(person){connectStream();await flushQueue();}});
window.addEventListener('offline',()=>{online=false;connection();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&person){refresh();connectStream();}});
window.addEventListener('beforeunload',()=>{closed=true;stream?.close();});
setInterval(()=>{if(!person)return;document.querySelectorAll('.game-timer').forEach(x=>{const end=x.dataset.finished?Date.parse(x.dataset.finished):Date.now();const seconds=Math.max(0,Math.floor((end-Date.parse(x.dataset.started))/1000));x.textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+(seconds>=state.settings.gameMinutes*60?' · 已到計時上限':'');});},1000);
setInterval(()=>{if(person&&navigator.onLine)refresh();},30000);
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
boot();
