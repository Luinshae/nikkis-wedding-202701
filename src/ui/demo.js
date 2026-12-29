/* ---------- 示範檔：伺服器換成這一頁自己，規則完全相同；重新整理就會還原 ---------- */
net.demo=true;net.mode="training";
let demoState,demoWho="姵吟";
function demoInitial(){
 const s=initialState("training"),at=s.current,i0=demoSeed.activities.findIndex(a=>a.id===at);
 s.settings.eventDate="2027-01-01";s.guests=DEMO_GUESTS.guests.map(g=>({...g,arrived:false,at:"",by:""}));s.tableNames=DEMO_GUESTS.tableNames;s.tables=[];s.noticeRead={};
 const cast=(id,by,text,time)=>({id,by,actor:by,text,time,at:"",type:"cast",mentions:[]});
 s.messages=[cast("m1","小綠","請各組準備下一個抓周環節。","12:21"),cast("m2","婕儀","靖翔，請再確認一下抓周道具的位置。","12:22"),cast("m3","姵吟","請各組確認抓周準備狀況，開始時間以最新流程為準。","12:23")];
 for(const t of demoSeed.tasks)if(t.type!=="勾選"&&demoSeed.activities.findIndex(a=>a.id===t.activity)<i0)for(const u of unitsOf(demoSeed,s,t))s.unitDone[u.key]={actor:u.names[0],time:"",at:""};
 return s}
function demoSnapshot(name){const s=copy(demoState),p=s.people.find(p=>p.name===name);s.issues=s.issues.filter(x=>p.admin||x.by===name||x.assignee===name||x.participants?.includes(name));s.messages=s.messages.filter(m=>!m.audience||m.audience.includes(name));if(!p.admin)s.logs=[];return {state:s,person:p,data:{activities:demoSeed.activities,tasks:demoSeed.tasks,resources:demoSeed.resources.map(r=>({...r,...s.resourceEdits[r.id]}))},clock:s.trainingClock,serverTime:new Date().toISOString(),mode:"training"}}
async function api(path,method="GET",body){
 const fail=(e)=>{throw Object.assign(new Error(e.message),{status:e.status||422,code:e.code})};
 if(path==="/api/commands"){
  Object.assign(seed,demoSeed);const s=copy(demoState),p=s.people.find(p=>p.name===demoWho);
  try{const r=applyCommand(s,p,body,"training",new Date(),true);if(!r.skipVersion)for(const k of requiredVersions(body))if(body.expected[k]!==(demoState.versions[k]||0))throw Object.assign(new Error("資料已被其他人更新。請檢查最新狀態後再提交。"),{status:409})}catch(e){fail(e)}
  s.revision++;demoState=s;return {revision:s.revision,snapshot:demoSnapshot(demoWho)}}
 if(path==="/api/state")return demoSnapshot(demoWho);
 fail({message:"示範檔沒有這個功能。",status:404})}
async function demoSwitch(name){await flush();demoWho=name;base=null;await openWorkbench(demoSnapshot(name))}
async function demoClock(n){await flush();demoState.trainingClock+=n;demoState.revision++;applySnapshot(demoSnapshot(demoWho));modal.close();render();toast("示範時間 "+fmt(clock))}
async function demoReset(){outbox=[];memory.clear();demoState=demoInitial();await demoSwitch(demoWho);toast("示範已重設")}
function lock(){}function logout(){}
const demoMenu=()=>'<label class="formlabel" for="persona">切換身分（示範用）</label><select id="persona">'+people.map(p=>'<option value="'+esc(p.name)+'" '+(p.name===person.name?"selected":"")+'>'+esc(p.name+" · "+p.role)+'</option>').join("")+'</select><div class="links">'+btn("時間 +10 分鐘","clock:10")+btn("重設示範","reset")+'</div>';
function bindDemo(){el("persona").onchange=e=>demoSwitch(e.target.value)}
function boot(){demoState=demoInitial();return demoSwitch(demoWho)}
