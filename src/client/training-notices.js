// Shared by the GAS release and isolated preview.
const trialNotices=()=>appConfig?.gas||appConfig?.mode==='training'&&appConfig?.pushIsolated;
const noticePeriod=m=>m.period||'general';
const noticeComplete=m=>noticePeriod(m)==='general'&&m.targets?.length>0&&m.targets.every(n=>m.acks?.includes(n));
function noticeCaption(m){
  const label=noticePeriod(m)==='important'?'重要公告 · 置頂':noticePeriod(m)==='activity'?
    '活動公告 · '+(act(m.untilActivity)?.name||m.untilActivity):'一般公告';
  if(m.withdrawn)return label.replace(' · 置頂','')+' · '+(m.withdrawn.reason==='activity'?'活動結束自動撤下':'手動撤下')+' · '+m.withdrawn.by+' '+m.withdrawn.time;
  return label+(noticeComplete(m)?' · 指定人員已確認，已收合':'');
}
const priorPending=pendingAck,priorRead=markNoticeOpened,priorUnread=unread,priorVisible=messageVisible;
pendingAck=m=>!m.withdrawn&&priorPending(m);
markNoticeOpened=m=>{if(!m.withdrawn)priorRead(m);};
unread=()=>priorUnread().filter(m=>!m.withdrawn);
messageVisible=m=>!m.withdrawn&&priorVisible(m);
const priorTop=topNoticeUI,noticeExpanded=new Map();
function noticeBoard(){
  const active=state.messages.filter(m=>m.type==='notice'&&!m.withdrawn).reverse();
  const pinned=active.filter(m=>m.period==='important');
  return {active,pinned,ordered:[...pinned,...active.filter(m=>m.period==='activity'),...active.filter(m=>noticePeriod(m)==='general')]};
}
topNoticeUI=function(){
  if(!trialNotices())return priorTop();
  el('topNotices').closest('.app').classList.add('rehearsal');
  const {active,pinned,ordered}=noticeBoard(),pending=active.filter(pendingAck).length;
  const tags=unseenMentions().length;
  const latest=ordered[0];
  const title=pinned.length?'重要公告 '+pinned.length+' 則':'公告 '+active.length+' 則';
  const preview=page==='home'&&latest&&!noticeComplete(latest)?
    '<span class="digest-text">'+esc(latest.text)+'</span>':'';
  const summary=latest?btn('<span class="digest-line"><b>'+title+' ›</b>'+
    (pending?'<span>待你確認 '+pending+'</span>':'')+'</span>'+preview,'noticeboard','digest-open','aria-label="'+title+'，待你確認 '+pending+' 則，查看全部公告"'):'';
  const history=state.messages.some(m=>m.type==='notice')?btn('公告紀錄','noticehistory','digest-history'):'';
  const mention=tags?btn('@ '+tags,'page:chat','digest-tag','aria-label="'+tags+' 則訊息提及你"'):'';
  return summary||history||mention?'<div class="notice-digest">'+summary+mention+history+'</div>':'';
};
function openNoticeBoard(){
  const {ordered:shown}=noticeBoard();
  let html=shown.map(m=>{
    const key=person.name+'|'+page+'|'+m.id;
    const complete=noticeComplete(m);
    const expanded=noticeExpanded.get(key+'|'+complete)??!complete;
    const pending=pendingAck(m);
    const waiting=(m.targets||[]).filter(n=>!m.acks?.includes(n)).length;
    return '<section class="notice-banner trial-notice '+(pending?'unread ':'')+(expanded?'':'collapsed')+'" aria-label="'+esc(noticeCaption(m))+'">'+
      '<div class="trial-notice-head">'+btn(esc(noticeCaption(m)),'opennotice:'+m.id,'ghost trial-title')+
      btn(expanded?'收合 ▴':'展開 ▾','trialtoggle:'+m.id,'ghost slim','aria-expanded="'+expanded+'"')+'</div>'+
      (expanded?'<p class="notice-body">'+esc(m.text)+'</p>':'')+
      '<div class="row spread wrap"><small>'+esc(m.by+' · '+m.time)+' · '+(m.acks||[]).length+' 人已確認'+(waiting?' · '+waiting+' 人待確認':'')+'</small>'+
      btn(pending?'查看並確認':'查看','opennotice:'+m.id,'slim '+(pending?'primary':'ghost'))+'</div></section>';
  }).join('');
  modalOpen('全部公告','<div id="noticeBoard">'+(html||'<p>目前沒有有效公告。</p>')+'</div>'+btn('公告紀錄','noticehistory','ghost fullwidth'));
  activeModal={kind:'board'};
}
function trialAudienceLabel(mode,names){
  if(!names?.length)return '無';
  return (mode==='all'?'全體人員':'指定人員')+'（'+names.length+' 人） · '+names.join('、');
}
function trialAudiencePicker(key,label,none){
  const list=people.filter(p=>!p.disabled&&p.name!==person.name);
  return '<fieldset class="trial-audience"><legend>'+label+'</legend>'+
    '<select id="'+key+'Mode" aria-label="'+label+'"><option value="all">全體人員（'+list.length+' 人）</option><option value="selected">指定人員</option><option value="none">'+none+'</option></select>'+
    '<div id="'+key+'List" hidden><div class="trial-members">'+list.map(p=>'<label><input type="checkbox" name="'+key+'" value="'+esc(p.name)+'">'+esc(p.name)+'</label>').join('')+
    '</div><small aria-live="polite"></small></div></fieldset>';
}
function bindTrialAudience(key){
  const select=el(key+'Mode'),list=el(key+'List');
  const update=()=>{
    list.hidden=select.value!=='selected';
    list.querySelector('small').textContent='已選 '+list.querySelectorAll('input:checked').length+' 人';
  };
  select.onchange=update;list.onchange=update;update();
}
function readTrialAudience(key,label){
  const mode=el(key+'Mode').value;
  if(mode!=='selected')return {mode};
  const names=[...el(key+'List').querySelectorAll('input:checked')].map(x=>x.value);
  if(!names.length){showError(new Error('請至少選擇一位'+label+'，或改選不需要。'));el(key+'Mode').focus();return null;}
  return {mode,names};
}
const priorHistory=noticeHistory,priorDetail=noticeDetail;
noticeHistory=function(){
  priorHistory();
  if(!trialNotices())return;
  activeModal={kind:'trialHistory'};
  for(const button of el('dialogbody').querySelectorAll('.notice-history button[data-action]')){
    const m=state.messages.find(x=>x.id===button.dataset.action.split(':')[1]);
    if(!m)continue;
    const label=document.createElement('small');label.textContent=noticeCaption(m);
    button.prepend(label);
  }
};
const previousRefreshModal=refreshModal;
refreshModal=function(){
  if(modal.open&&activeModal?.kind==='board'&&trialNotices()){
    const top=modal.scrollTop,focus=document.activeElement?.dataset?.action;
    openNoticeBoard();
    if(focus)modal.querySelector('[data-action="'+CSS.escape(focus)+'"]')?.focus({preventScroll:true});
    modal.scrollTop=top;return;
  }
  if(modal.open&&activeModal?.kind==='trialHistory'&&trialNotices()){
    const top=modal.scrollTop;noticeHistory();modal.scrollTop=top;return;
  }
  previousRefreshModal();
};
noticeDetail=function(id){
  priorDetail(id);
  if(!trialNotices())return;
  const m=state.messages.find(x=>x.id===id&&x.type==='notice');
  if(!m)return;
  const body=el('dialogbody');
  body.querySelector('.notice-action-footer')?.insertAdjacentHTML('afterend',btn('查看全部公告','noticeboard','ghost fullwidth'));
  body.querySelector('.notice-detail-body')?.insertAdjacentHTML('beforebegin','<p class="note">'+esc(noticeCaption(m))+'</p>'+
    '<div class="trial-summary"><p>推播對象：'+(appConfig.gas?'未啟用':esc(trialAudienceLabel(m.pushMode,m.pushTargets??m.targets)))+'</p>'+
    '<p>確認對象：'+esc(trialAudienceLabel(m.confirmMode,m.targets))+'</p></div>');
  if(m.confirmMode&&!m.targets.includes(person.name)&&person.name!==m.by){
    body.querySelector('.notice-reaction')?.remove();
    if(!m.withdrawn)body.querySelector('.notice-action-footer')?.insertAdjacentHTML('afterbegin','<small>你無需確認這則公告。</small>');
  }
  if(m.withdrawn){
    body.querySelector('.notice-reaction')?.remove();
    body.querySelector('.notice-action-footer')?.insertAdjacentHTML('afterbegin','<small>已撤下，以下為撤下時的紀錄。</small>');
  }else if(person.admin)body.querySelector('.notice-action-footer')?.insertAdjacentHTML('afterend',btn('撤下公告','trialwithdraw:'+id,'danger fullwidth'));
};
const priorNoticeAction=action;
action=async function(s){
  if(!trialNotices()||!person||!state)return priorNoticeAction(s);
  if(s==='noticeboard'){openNoticeBoard();return;}
  const [kind,id]=s.split(':');
  const m=state.messages.find(x=>x.type==='notice'&&x.id===id);
  if(kind==='trialtoggle'&&m){
    const key=person.name+'|'+page+'|'+m.id+'|'+noticeComplete(m);
    const expanded=noticeExpanded.get(key)??!noticeComplete(m);
    noticeExpanded.set(key,!expanded);
    const top=modal.scrollTop;openNoticeBoard();
    modal.querySelector('[data-action="'+CSS.escape(s)+'"]')?.focus({preventScroll:true});
    modal.scrollTop=top;return;
  }
  if(kind==='trialwithdraw'&&person.admin&&m&&!m.withdrawn){
    confirmCommand('撤下公告','撤下「'+m.text+'」後，全場不再顯示這則公告或要求確認。公告紀錄及收件名單會保留。',makeCommand('notice.withdraw',id,{}));return;
  }
  if(s==='announce'&&person.admin){
    modalOpen('發布公告','<label class="formlabel" for="noticeText">公告內容</label><textarea id="noticeText" rows="3"></textarea>'+
      '<p class="note compact">公告全場可見。全體人員不含發布者及停用帳號。'+(appConfig.gas?'手機推播尚未啟用。':'手機推播須先啟用通知。')+'</p>'+
      (appConfig.gas?'':trialAudiencePicker('trialPush','推播對象','不需要推播'))+
      trialAudiencePicker('trialConfirm','確認對象','不需要確認')+
      '<section class="publish-review"><h3>發布前確認</h3><dl id="publishReview" aria-live="polite"></dl></section>'+
      btn('發布公告','saveannounce','primary fullwidth'));
    if(!appConfig.gas)bindTrialAudience('trialPush');bindTrialAudience('trialConfirm');
    const activities=D.activities.filter(a=>!state.completed.includes(a.id));
    el('noticeText').insertAdjacentHTML('afterend','<label class="formlabel" for="trialPeriod">公告期限</label>'+
      '<select id="trialPeriod"><option value="general">一般公告 · 指定人員確認後收合</option><option value="activity" '+(activities.length?'':'disabled')+'>活動公告 · 活動結束後撤下</option><option value="important">重要公告 · 置頂至手動撤下</option></select>'+
      '<div id="trialActivityField" hidden><label class="formlabel" for="trialActivity">在哪個活動結束時撤下？</label><select id="trialActivity"><option value="">請選擇活動</option>'+
      activities.map(a=>'<option value="'+esc(a.id)+'">'+esc(a.phase+' · '+a.name)+'</option>').join('')+'</select></div><p class="muted" id="trialHelp"></p>');
    const change=()=>{
      const period=el('trialPeriod').value;
      el('trialActivityField').hidden=period!=='activity';
      el('trialHelp').textContent={general:'未指定確認人時不自動收合。',activity:'依實際結束操作撤下，時間調整不影響公告。',important:'即使所有人已確認，仍會置頂。'}[period];
    };
    el('trialPeriod').onchange=change;change();
    const review=()=>{
      const group=key=>{
        const mode=el(key+'Mode').value;
        if(mode==='none')return '不需要';
        if(mode==='all')return el(key+'Mode').selectedOptions[0].textContent;
        const names=[...el(key+'List').querySelectorAll('input:checked')].map(x=>x.value);
        return names.length?names.length+' 人 · '+names.join('、'):'尚未選擇人員';
      };
      const period=el('trialPeriod').value;
      const until=period==='activity'?(el('trialActivity').value?el('trialActivity').selectedOptions[0].textContent+' 結束後撤下':'尚未選擇活動'):
        period==='important'?'置頂至管理者撤下':el('trialConfirmMode').value==='none'?'不自動收合':'指定人員確認後收合';
      const rows=[['公告類型',el('trialPeriod').selectedOptions[0].textContent.split(' · ')[0]],['可見範圍','全場'],['手機推播',appConfig.gas?'未啟用':group('trialPush')],['需要確認',group('trialConfirm')],['有效期限',until]];
      el('publishReview').innerHTML=rows.map(([label,value])=>'<dt>'+label+'</dt><dd>'+esc(value)+'</dd>').join('');
    };
    for(const control of modal.querySelectorAll('select,input[type=checkbox]'))control.addEventListener('change',review);
    review();return;
  }
  if(s==='saveannounce'&&el('trialPeriod')){
    const period=el('trialPeriod').value;
    const push=appConfig.gas?{mode:'none'}:readTrialAudience('trialPush','推播對象');
    if(!push)return;
    const confirm=readTrialAudience('trialConfirm','確認對象');
    if(!confirm)return;
    const data={period,text:el('noticeText').value.trim(),audiences:{push,confirm}};
    if(period==='activity'){
      data.untilActivity=el('trialActivity').value;
      if(!data.untilActivity){showError(new Error('請選擇活動。'));return;}
    }
    await submit('notice.create','',data);return;
  }
  return priorNoticeAction(s);
};
