// Shared by GAS and the isolated preview. Use the same clock and assignments as the server.
const liveRender=render, liveLogin=showLogin;
let liveItems=[],liveAnchor=0,liveSnapshot,liveDismissed=new Set();
showLogin=function(...args){
  liveSnapshot=null; liveItems=[]; el('liveAlerts')?.remove();
  return liveLogin(...args);
};
function liveCountdown(delta){
  if(delta<=0)return '已到時間';
  if(delta>=1440)return Math.floor(delta/1440)+' 天 '+Math.floor(delta%1440/60)+' 小時後';
  return (delta>=60?Math.floor(delta/60)+' 小時 ':'')+delta%60+' 分鐘後';
}
function liveRefresh(){
  if(!person||!liveSnapshot||liveSnapshot!==activeSnapshot||document.hidden)return;
  const now=clock+(appConfig.mode==='training'?0:Math.floor(((Date.parse(lastSync)%60000)+Date.now()-liveAnchor)/60000));
  const dateMissing=appConfig.mode==='production'&&!state.settings.eventDate;
  const n=state.started?next():curr();
  const countdown=el('liveNext');
  if(countdown)countdown.textContent=dateMissing?'活動日期待設定':state.hold?'流程暫停':n?(state.started?'下一段':'首段')+' · '+liveCountdown(fstart(n)-now):'最後一段';
  const upcoming=liveItems.find(x=>x.time>now);
  const due=liveItems.filter(x=>x.time<=now&&x.time>now-15);
  const item=dateMissing?liveItems[0]:upcoming||due.at(-1)||liveItems[0];
  const task=el('liveTask');
  if(task&&item){
    task.dataset.action='task:'+item.task.id;
    task.querySelector('span').textContent=personalTaskName(item.task);
    task.querySelector('strong').textContent=fmt(item.time)+(dateMissing?' · 預定時間':' · '+liveCountdown(item.time-now));
  }
  const host=el('liveAlerts');
  if(!host)return;
  const alerts=online?liveSnapshot.dashboard.alerts.filter(x=>x.expires>Date.parse(lastSync)+Date.now()-liveAnchor):[];
  if(online&&!dateMissing&&!state.hold)for(const x of due)alerts.push({kind:'reminder',id:'task:'+x.task.id+':'+x.time+':'+state.settings.eventDate,label:'工作提醒 · '+personalTaskName(x.task),task:x.task.id});
  const candidates=alerts.filter(x=>!liveDismissed.has(person.name+'|'+x.id));
  const alert=candidates.find(x=>x.kind==='urgent')||candidates[0];
  if(!alert){host.hidden=true;host.replaceChildren();delete host.dataset.key;return;}
  const key=person.name+'|'+alert.id;
  if(host.dataset.key===key)return;
  host.dataset.key=key;host.hidden=false;host.className=alert.kind==='urgent'?'live-alert urgent':'live-alert';
  const open=document.createElement('button'),dismiss=document.createElement('button');
  open.textContent=alert.label+' ›';dismiss.textContent='關閉';dismiss.setAttribute('aria-label','關閉這則提醒');
  dismiss.onclick=()=>{liveDismissed.add(key);liveRefresh();};
  open.onclick=async()=>{
    const snapshot=liveSnapshot;
    try{
      if(alert.task)detailTask(alert.task);
      else if(appConfig.pushEnabled){
        const target=await api('/api/push/open/'+alert.id);
        if(!person||snapshot.person.name!==person.name||host.dataset.key!==key)return;
        await showPushTarget(target,alert.id);
      }
      dismiss.click();
    }catch(e){if(e.status===401)await lock();else showError(e);}
  };
  host.replaceChildren(open,dismiss);
}
render=function(){
  liveRender();
  if((!appConfig?.gas&&!appConfig?.pushEnabled)||!activeSnapshot?.dashboard||!person)return;
  if(activeSnapshot!==liveSnapshot){liveSnapshot=activeSnapshot;liveAnchor=Date.now();}
  const times=liveSnapshot.dashboard.times;
  const pending=allTasks().filter(t=>owns(t)&&!isResolved(t)&&!state.completed.includes(t.activity)&&
    !(isExtra(t)&&t.completionMode==='individual'&&t.responses?.[person.name]));
  liveItems=pending.filter(t=>Number.isFinite(times[t.id])).map(task=>({task,time:times[task.id]})).sort((a,b)=>a.time-b.time);
  if(!el('liveAlerts'))el('topNotices').insertAdjacentHTML('beforebegin','<aside id="liveAlerts" aria-live="polite" hidden></aside>');
  const context=document.querySelector('#main .home-context .context-title');
  if(context){
    if(appConfig.gas&&!state.started){
      context.closest('.home-context')?.querySelector('[data-action="confirmcomplete"]')?.remove();
    }
    const done=state.completed.length,total=D.activities.length;
    context.insertAdjacentHTML('afterend','<section class="live-progress"><div class="row spread wrap"><small>全場進度 · '+done+' / '+total+'</small><strong id="liveNext"></strong></div><progress aria-label="已結束活動" value="'+done+'" max="'+total+'"></progress></section>');
    if(done===total)el('liveNext').remove();
    showRehearsalGate(context);
    const anchor=document.querySelector('#main .home-context .context-next');
    anchor?.insertAdjacentHTML('beforebegin','<section class="live-personal"><small>我的工作 · '+pending.length+' 項待辦</small>'+
      (liveItems.length?'<button id="liveTask"><span></span><strong></strong></button>':pending.length?btn('查看未排定時間的工作','page:work','ghost slim'):'')+'</section>');
  }
  liveRefresh();
};
setInterval(()=>{if(appConfig?.gas||appConfig?.pushEnabled)liveRefresh();},5000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)liveRefresh();});

// Informational gate. Keep the original start button, disabled state and confirmation flow.
function showRehearsalGate(context){
  if((!appConfig.gas&&appConfig.mode!=='training')||!state.started||!state.completed.includes(state.current))return;
  const upcoming=next();
  if(!upcoming)return;
  const missing=metrics(upcoming).items.filter(t=>!isResolved(t));
  const panel=document.createElement('section');
  panel.id='rehearsalGate';
  panel.className='gate-panel'+(missing.length?'':' ready');
  const heading=missing.length?'等待 '+missing.length+' 項必要確認':'下一段已就緒';
  panel.innerHTML='<div class="gate-heading" role="status">'+esc(heading)+'</div><h3>'+esc(upcoming.name)+'</h3>';
  for(const t of missing){
    const linked=issueRows().find(x=>x.task===t.id&&issueOpen(x));
    const reporter=t.reporter||'請總控安排';
    const blocked=linked||check(t)==='issue';
    const help=linked?'先由管理者將異常結案，再依判準確認。':
      blocked?'請聯絡總控處理異常，再依判準確認。':
      canTask(t)?'請核對完成判準，再確認。':'請等候負責人或總控確認。';
    const buttons=(linked?btn('查看異常','issue:'+linked.id,'slim'):'')+
      btn(canTask(t)&&!blocked?'前往處理':'查看判準','task:'+t.id,canTask(t)&&!blocked?'primary slim':'slim');
    panel.insertAdjacentHTML('beforeend','<div class="gate-item"><strong>'+esc(taskDisplay(t))+'</strong>'+
      '<div>確認人：'+esc(reporter)+' · '+esc(t.gate)+'</div>'+
      (linked?'<div>異常處理：'+esc(linked.assignee||'待總控分派')+'</div>':'')+
      '<p>'+esc(help)+'</p><div class="row wrap">'+buttons+'</div></div>');
  }
  if(!missing.length)panel.insertAdjacentHTML('beforeend','<p>'+(person.admin?'請確認現場已就緒，再手動開始。':'等待總控開始下一段。')+'</p>');
  const start=context.closest('.home-context').querySelector('[data-action="go"]');
  if(start){
    start.textContent=missing.length?'準備完成後才能開始':'開始下一段 · '+upcoming.name;
    panel.append(start);
  }
  context.after(panel);
  const progress=el('liveNext');
  if(progress)progress.remove();
}
