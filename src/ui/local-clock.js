// V16 isolated build only. Never queue simulated mutations or persist a simulated snapshot.
let practice=false, practiceSeen=null, anchorMinute=420, anchorAt=0;
function setMinute(m){
 anchorMinute=Math.max(0,Math.min(1439,m));anchorAt=Date.now();
 state.trainingClock=clock=anchorMinute;
}
function readMinute(){
 return state.trainingClock=Math.min(1439,anchorMinute+(state.started?Math.max(0,Math.floor((Date.now()-anchorAt)/60000)):0))
}
function setupPractice(){
 if(!V16_CLOCK||!person?.admin||busy||outbox.length||flushing)return false;
 if(!practice)practiceSeen=seenIds;
 practice=true;seenIds=new Set();retry=null;
 state=copy(base.state);
 Object.assign(state,{current:D.activities[0].id,started:false,completed:[],hold:false,schedulePins:{},offsets:{},endOffsets:{},actualStarts:{},actualEnds:{},taskState:{},taskNotes:{},unitDone:{},extra:[],issues:[],messages:[],logs:[],noticeRead:{},seen:{},versions:{}});
 people=state.people;setMinute(420);return true
}
function leavePractice(){
 practice=false;seenIds=practiceSeen||new Set();practiceSeen=null;retry=null;
 rebase();tickClock();resetView();pull()
}
function practiceApply(type,target,data){
 try{
  tickClock();const was=state.started,draft=copy(state);
  applyCommand(draft,person,makeCommand(type,target,data),"training",new Date(),true);
  state=draft;people=state.people;
  if(!was&&state.started)setMinute(clock);
  return true
 }catch(e){toast(e.message,4000);return false}
}
function practiceActions(k,id){
 if(!V16_CLOCK||!person.admin)return false;
 if(k==="realclock"&&practice){leavePractice();return true}
 if(k==="startpractice"){
  if(setupPractice())resetView();else toast("請先完成同步再進入演練");return true
 }
 if(k==="practiceTime"&&practice){
  const input=el("planTime");
  if(!input?.value||!input.validity.valid){toast("請輸入有效時間");return true}
  const [h,m]=input.value.split(":").map(Number);
  const minute=Math.max(0,Math.min(1439,h*60+m+Number(id)));
  if(id==="0"){setMinute(minute);phaseTab="";openUnits.clear();goTo("home",true)}
  else{input.value=fmt(minute);input.oninput()}

  return true
 }
 return false
}
function clockTools(){
 if(!V16_CLOCK)return "";
 if(!practice)return '<p class="muted">目前使用實際時間，操作會同步到測試站。</p>'+btn("進入本機演練 · 07:00","startpractice","solid fullwidth");
 return '<div class="clock-tools">'+btn("−15 分","practiceTime:-15")+btn("+15 分","practiceTime:15")+btn("套用到首頁","practiceTime:0","solid")+'</div><p class="clock-info">按開始才計時。套用時間不會自動換段。切回實際時間或重新整理將清除本機演練。</p>'+btn("切回實際時間","realclock","ghost fullwidth")
}
function practiceStrip(){
 return '<div class="practice-label"><b>本機演練 · '+fmt(clock)+'</b><span>'+(state.started?"僅此裝置":"等待手動開始")+'</span></div>'
}
