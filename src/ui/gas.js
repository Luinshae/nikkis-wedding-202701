/* ---------- 正式站：Google Apps Script 連線與個人邀請登入 ---------- */
const GAS=window.FAMILY_GAS;net.storeKey="family-event-ui2-"+GAS.appKey;
const loginKey="family-login:"+GAS.appKey;let credential="";
function api(path,method="GET",body,withSnapshot=false){
 if(practice&&!(["/api/draw","/api/drawDinner","/api/participation"].includes(path)&&method==="GET")&&!["/api/prediction","/api/rundown","/api/poll","/api/state","/api/auth/logout","/api/bootstrap"].includes(path))return Promise.reject(new Error("請先切回實際時間再操作"));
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
function showLogin(msg=""){drawFlags=null;el("trends")?.close();el("drawStage")?.close();practice=false;practiceSeen=null;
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

async function predictionDialog(id){
 const g=state.guests.find(x=>x.id===id)
 if(!g)return
 modalOpen("抓周預測",'<div id="predPanel" class="stack"></div>')
 const panel=el("predPanel")
 async function load(data={}){
  panel.textContent="正在讀取…"
  try{
   const r=await api("/api/prediction","POST",{id,...data})
   if(!modal.open||panel!==el("predPanel"))return
   const head='<strong>'+esc(guestLabel(g))+' · '+esc(g.session)+'</strong>'
   if(r.unavailable){panel.innerHTML=head+'<p>無需再收款。如需協助請找主辦人。</p>';return}
   if(drawManager())requestDrawFlags(true)
   const editable=!r.closed&&(drawManager()||!r.version)
   panel.innerHTML=head+(practice?'<p class="note">抓周登記使用共用測試資料，不隨演練重設。</p>':'')+
    (editable?'<label>本次收款（NT$）<input id="predAmount" type="number" min="1" max="9999999" step="1" inputmode="numeric" required></label><button class="primary" id="predSave">'+(r.version?'更新金額':'登記並產生個人 QR Code')+'</button>':'')+
    '<span role="status"></span>'
   const input=panel.querySelector("input")
   if(input){
    input.value=r.amount||""
    panel.querySelector("button").onclick=()=>{if(input.reportValidity()&&(!practice||confirm("將登記至 V16 共用測試站，確定儲存？")))load({amount:input.valueAsNumber,version:r.version})}
   }
   panel.querySelector("span").textContent=r.closed?"預測已截止":r.submitted?"已送出，可掃碼下載紀念卡":r.url?"請讓本人掃碼，勿轉傳":r.version?"連結逾期，請洽主辦人":""
   if(r.url&&(!r.closed||r.submitted)){
    const canvas=document.createElement("canvas")
    await QRCode.toCanvas(canvas,r.url,{width:600,margin:4,errorCorrectionLevel:"M"})
    canvas.style.cssText="width:min(100%,300px);height:auto;margin:auto;display:block"
    canvas.setAttribute("aria-label","個人預測 QR Code")
    panel.append(canvas)
   }
   if(drawManager()&&r.version&&!r.closed){
    const rotate=document.createElement("button")
    rotate.textContent="換發 QR Code"
    rotate.onclick=()=>{if(confirm("舊連結將立即失效，已送出的預測會保留。確定換發？"))load({rotate:true,version:r.version,amount:r.amount})}
    panel.append(rotate)
   }
  }catch(e){
   panel.textContent=e.message
   const retry=document.createElement("button")
   retry.textContent="重新讀取";retry.onclick=()=>load();panel.append(retry)
  }
 }
 await load()
}

const drawItems=['木琴','亞麻球','菠蘿麵包','木製滑鼠','法槌','聽診器','算盤','縫紉蠟線','木尺','水彩筆','外文書','木製相機']
function predCount(){
 return drawFlags?state.guests.filter(g=>g.session===guestSession&&drawFlags.get(g.id)==="已預測").length+' 人':'…'
}
let flagTime=0,flagRequest=0
function updateDrawFlags(rows){
 drawFlags=new Map(rows.map(r=>[r.id,r.done?'已預測':'待送出']))
 if(el("predCount"))el("predCount").textContent=predCount()
 document.querySelectorAll(".pred-state").forEach(n=>n.textContent=drawFlags.get(n.dataset.gid)||"")
}
async function requestDrawFlags(force=false){
 if(!drawManager()||!force&&Date.now()-flagTime<12000)return
 flagTime=Date.now()
 const actor=person.name,n=++flagRequest
 try{
  const rows=await api("/api/participation")
  if(n===flagRequest&&drawManager()&&person.name===actor)updateDrawFlags(rows)
 }catch{if(n===flagRequest&&el("predCount"))el("predCount").textContent="待更新"}
}
setInterval(()=>{if(page==="guests"&&!document.hidden&&drawManager())requestDrawFlags()},15000)

const cashText=n=>'NT$ '+n.toLocaleString('en-US')
const itemsText=p=>p.map(i=>drawItems[i]).join('、')
const drawName=r=>r.name+' · '+r.session
const localDraws=new Map()
const mealPath=m=>m==='晚宴'?'/api/drawDinner':'/api/draw'
function sampleDraw(meal){
 const names=['小桃','阿米','豆豆','樂樂','小禾','可可','小夏','芋圓','柚子','小晴','小宇','米糕','小鹿','星星']
 const rows=[[0,1,2],[0,2,1],[1,2,0],[5,6,8],[6,5,8],[0,4,9],[0,7,9],[0,7,9],[11,8,5],[10,1,9],[3,5,4],[11,0,9],null,null].map((picks,i)=>({id:'sample'+i,name:names[i],session:i%2?'晚宴':'午宴',amount:(i%3+1)*100,picks})).filter(r=>r.session===meal)
 return {meal,rows,total:rows.reduce((a,r)=>a+r.amount,0),submitted:rows.filter(r=>r.picks).length,closed:false,result:null,eligible:[],level:0,winner:null}
}
function runSample(d,action,items){
 if(!action||d.winner)return d
 if(action==='close')d.closed=true
 if(action==='result'&&(!d.fixed||!d.result)&&d.closed&&items.length===3&&new Set(items).size===3){
  d.result=[...items].sort((a,b)=>a-b)
  const matches=k=>d.rows.filter(r=>r.picks&&r.picks.filter(i=>d.result.includes(i)).length===k).map(r=>r.id)
  d.eligible=matches(3)
  if(!d.eligible.length)d.eligible=matches(2)
  if(!d.eligible.length)d.eligible=matches(1)
  d.level=d.eligible.length?d.rows.find(r=>r.id===d.eligible[0]).picks.filter(i=>d.result.includes(i)).length:0
 }
 if(action==='draw'&&d.closed&&d.eligible.length)d.winner=d.eligible.length===1?d.eligible[0]:d.eligible[Math.floor(Math.random()*d.eligible.length)]
 return d
}
function drawPanel(sim=false){
 if(!drawManager())return
 modalOpen(sim?'抓周演練':'抓周控管','<div id="drawBody"></div>')
 const root=el('drawBody'),who=person.name
 const active=()=>drawManager()&&person.name===who&&modal.open&&el('drawBody')===root
 let data,selected=[],busyDraw=false,filter=!sim&&page==='guests'?guestSession:'午宴',query=''
 const click=(id,fn)=>{const b=root.querySelector('#'+id);if(b)b.onclick=fn}
 async function load(action){
  if(busyDraw||!active())return
  if(action==='finalize'){
   if(selected.length!==3||data.winner||!data.closed||(!sim&&practice))return
   if(!confirm((sim?'演練 · ':'')+filter+'確認開獎？\n'+itemsText(selected)+'\n兩場共用這三樣。若有符合者，將立即決定本場得主並鎖定結果。'+(sim?'可重新演練。':'確認後無法重抽。')))return
  }
  if(action==='close'&&!confirm(sim?'模擬截止'+filter+'預測？':'確定截止'+filter+'預測？未送出的賓客將無法再送出，截止後不可重開。'))return
  if(sim){
   if(!localDraws.has(who))localDraws.set(who,{'午宴':sampleDraw('午宴'),'晚宴':sampleDraw('晚宴')})
   const pair=localDraws.get(who),other=pair[filter==='午宴'?'晚宴':'午宴']
   data=runSample(pair[filter],action==='finalize'?'result':action,selected)
   if(action==='close'&&other.result)runSample(data,'result',other.result)
   if(action==='finalize'){
    if(other.closed)runSample(other,'result',selected)
    runSample(data,'draw')
   }
   if(data.winner||other.winner)data.fixed=other.fixed=true
   selected=[...(data.result||[])]
   paint()
   return
  }
  if(action&&practice){toast('請先切回實際時間');return}
  busyDraw=true
  root.textContent=action?'正在儲存…':'正在核對預測…'
  try{
   data=await api(mealPath(filter),action?'POST':'GET',action?{session:filter,version:data.version,action,...(action==='finalize'?{items:selected}:{})}:undefined)
   if(!active())return
   if(page==='guests')requestDrawFlags(true)
   selected=[...(data.result||[])]
   paint()
  }catch(e){
   if(active()){root.innerHTML='<p role="alert">'+esc(e.message)+'</p><button id="drawRetry">重新讀取</button>';click('drawRetry',()=>load())}
  }finally{busyDraw=false}
 }
 function list(){
  const rows=data.rows.filter(r=>(filter==='全部'||filter===r.session)&&r.name.includes(query.trim()))
  const sent=rows.filter(r=>r.picks).length
  el('drawRows').innerHTML='<p class="muted">已登記 '+rows.length+' 人 · 已送出 '+sent+' 人 · 待送出 '+(rows.length-sent)+' 人</p>'+rows.map(r=>'<div class="draw-line"><div><b>'+esc(drawName(r))+'</b><small>'+(!r.picks?'待送出':esc(itemsText(r.picks)))+'</small></div><b>'+cashText(r.amount)+'</b></div>').join('')
 }
 function paint(){
  const d=data,locked=!!d.closed,winner=d.rows.find(r=>r.id===d.winner)
  const writable=sim||!practice
  root.innerHTML='<div class="draw-tools meal-switch">'+['午宴','晚宴'].map(m=>'<button data-meal="'+m+'" aria-pressed="'+(m===filter)+'">'+m+'</button>').join('')+'</div>'+(sim?'<p class="rehearsal-tag">本機演練 · 名單與金額皆為虛構</p>':'')+'<div class="draw-top"><div><small>'+filter+' · 已登記金額</small><strong>'+cashText(d.total)+'</strong></div><button id="drawFresh" class="slim">更新</button></div>'+
   '<p class="muted">已送出 '+d.submitted+' 人 · 待送出 '+(d.rows.length-d.submitted)+' 人</p>'+
   (!writable?'<p class="muted">目前為演練時間，共用開獎操作需先切回實際時間。</p>':'')+
   '<div class="draw-tools"><button id="trendShow">人氣總覽</button>'+
   (writable&&!locked?'<button class="primary" id="sealDraw" '+(!d.submitted?'disabled':'')+'>截止預測</button>':'')+'</div>'+
   (locked?'<h3>'+filter+'已截止 · 兩場共用抓周結果</h3>'+(writable&&!winner&&!d.fixed?'<div class="draw-grid sim-grid">'+drawItems.map((n,i)=>'<button data-choice="'+i+'" aria-pressed="'+selected.includes(i)+'">'+trendArt(i)+esc(n)+'</button>').join('')+'</div>':''):'')+
   (d.result?'<p class="draw-result">'+esc(itemsText(d.result))+'</p>':'')+
   (winner?'<button id="playDraw" class="primary fullwidth">開獎動畫</button><details class="fold"><summary>查看已保存的得主</summary>'+esc(drawName(winner))+'</details>':
    (d.result&&!d.level?'<p id="noDraw" role="status">本場沒有人猜中，未產生得主。</p>':'')+
    (locked&&writable&&(!d.fixed||d.level)?'<button id="saveDraw" class="primary fullwidth" '+(d.level?'':'disabled')+'>確認開獎結果</button>':''))+
   (sim?'<button id="resetSample" class="slim">重新演練</button>':'')+
   '<p class="muted draw-rule">只抽猜中最多的人，依序為三樣、兩樣、一樣。全場都沒猜中就不開獎。每筆已送出預測一籤，金額不影響機會。</p>'+
   '<div class="draw-tools"><input type="search" id="drawQuery" aria-label="搜尋預測姓名" placeholder="搜尋姓名"></div><div id="drawRows"></div>'
  for(const b of root.querySelectorAll('[data-meal]'))b.onclick=()=>{if(!busyDraw&&filter!==b.dataset.meal){filter=b.dataset.meal;query='';load()}}
  el('drawQuery').value=query;el('drawQuery').oninput=e=>{query=e.target.value;list()}
  list()
  click('resetSample',()=>{if(sim&&active()&&confirm('重新演練？將清除午宴與晚宴的模擬結果。')){localDraws.delete(who);query='';load()}})
  click('drawFresh',()=>load())
  click('trendShow',()=>trendBoard(sim?d:false,null,filter))
  click('sealDraw',()=>load('close'))
  click('saveDraw',()=>load('finalize'))
  click('playDraw',()=>{
   if(!active()||d!==data||!winner||d.meal!==filter||!d.eligible.includes(winner.id))return
   lottery(d.rows.filter(r=>d.eligible.includes(r.id)).map(drawName),drawName(winner),sim?d:false,filter)
  })
  for(const b of root.querySelectorAll('[data-choice]'))b.onclick=()=>{
   const i=+b.dataset.choice
   if(selected.includes(i))selected=selected.filter(v=>v!==i)
   else if(selected.length<3)selected.push(i)
   else return toast('請先取消其中一樣')
   b.setAttribute('aria-pressed',String(selected.includes(i)))
   const changed=String([...selected].sort((a,b)=>a-b))!==String(d.result)
   el('saveDraw').disabled=selected.length!==3||(!changed&&!d.level)
   root.querySelectorAll('.draw-result,#noDraw').forEach(n=>n.hidden=changed)
  }
 }
 load()
}

function lottery(names,winner,demo,meal){
 if(!drawManager()||el('drawStage'))return
 const stage=document.createElement('dialog')
 stage.id='drawStage'
 stage.innerHTML='<button aria-label="離開投影">×</button><canvas></canvas><section aria-live="polite"></section><button class="primary">開始播放</button>'
 document.body.append(stage)
 const start=stage.lastChild,canvas=stage.querySelector('canvas'),live=start.previousSibling;let c=canvas.getContext('2d')
 const next=document.createElement('button')
 next.className='trend-next';next.hidden=true;next.textContent='下一頁 · 人氣總覽 ›'
 stage.append(next)
 next.onclick=()=>trendBoard(demo,stage,meal)
 const calm=matchMedia('(prefers-reduced-motion: reduce)').matches
 const ink='#84401d',orange='#d94c12',mint='#238681',gold='#ffc34b',paper='#fff2e0'
 let frame,epoch=0,done=false
 const {sin,cos,PI}=Math,clamp=x=>Math.min(1,Math.max(0,x)),pop=x=>1+2.7*(x-1)**3+1.7*(x-1)**2
 const at=(x,y,a,s,fn)=>{c.save();c.translate(x,y);c.rotate(a);c.scale(s,s);fn();c.restore()}
 function oval(x,y,w,h,color,b=0){c.beginPath();c.ellipse(x,y,w,h,0,0,PI*2);fill(color,b)}
 function fill(color,b){c.fillStyle=color;c.fill();if(b){c.strokeStyle=ink;c.lineWidth=b;c.stroke()}}
 function rect(x,y,w,h,r,color,b=0){c.beginPath();c.roundRect(x,y,w,h,r);fill(color,b)}
 function line(d,color=ink,w=5){c.strokeStyle=color;c.lineWidth=w;c.stroke(new Path2D(d))}
 function label(v,x,y,size,color=ink,max=1500){c.font='900 '+size+'px "Mantou","PingFang TC",sans-serif';c.fillStyle=color;c.fillText(v,x,y,max)}
 function spark(x,y,r,color){at(x,y,.15,r,()=>{c.beginPath();for(let i=0;i<8;i++){const a=i*PI/4,k=i%2?.32:1;c.lineTo(k*cos(a),k*sin(a))}fill(color)})}
 // Render wax and paper tooth once per expression, never per frame.
 const drawings=new Map()
 function crayon(id,paint){
  if(!drawings.has(id)){
   const layer=document.createElement('canvas'),main=c
   layer.width=900;layer.height=700
   c=layer.getContext('2d',{willReadFrequently:true})
   c.lineJoin=c.lineCap='round';c.textAlign='center';c.textBaseline='middle'
   c.translate(450,350);c.scale(2,2)
   paint()
   const pix=c.getImageData(0,0,900,700),out=c.createImageData(900,700)
   let seed=54321
   const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
   for(let y=5;y<695;y++)for(let x=5;x<895;x++){
    const i=(y*900+x)*4
    if(!pix.data[i+3])continue
    const xx=x+Math.round(1.3*sin(y*.09)+3*(rand()-.5)),yy=y+Math.round(1.5*sin(x*.11)+3*(rand()-.5))
    const j=4*(yy*900+xx),tone=rand(),wax=tone<.11?.53:rand()*.16+.055*sin(.48*x+.35*y+sin(x*.08))
    for(let k=0;k<3;k++)out.data[i+k]=pix.data[j+k]*(1-wax)+[255,242,224][k]*wax
    out.data[i+3]=pix.data[j+3]
   }
   c.putImageData(out,0,0);drawings.set(id,layer);c=main
  }
  c.drawImage(drawings.get(id),-225,-175,450,350)
 }
 function baby(t,q,lift,wow){
  oval(0,149,237,19,'#ebc69375')
  at(0,-lift,q*.08,1,()=>{
   oval(0,13,130,127,'#87dcd1',7)
   for(let x=-90;x<120;x+=26)line('M'+x+' -42l-11 51','#fff6df',9)
   oval(-148,110,47,34,paper,6);oval(148,110,47,34,paper,6)
   at(q*13,-156+4*sin(t*4),-.09+q*.18,1,()=>{
    crayon(wow?"oops":"smile",()=>{
    oval(0,0,143,137,paper,7)
    for(let i=-2;i<3;i++)oval(i*21,-118+i*i*2,26,23,'#e9a36a')
    line('M-29 -125q-10 8 -8 16 M-6 -125l-6 14 M21 -127q-2 11 -15 17')
    for(const j of [-1,1])at(65*j,23,0,1,()=>{
     oval(25*j,21,31,15,'#ffa49f')
     for(let i=-6;i<=6;i++)line('M'+(25*j+i*5-4)+' '+(32-Math.abs(i))+'l10 '+(-19+Math.abs(i)*2),'#ff867f',5)
     line('M-15 -37q12 -8 23 -3',ink,4)
     if(wow)oval(0,-4,8,12,ink);else line('M-20 0q19 -17 39 -2',ink,8)
     for(let i=-1;i<2;i++)line('M'+(25*j+i*11)+' 16l-5 10','#ff827b',4)
    })
    oval(0,52,17,wow?21:13,'#fb8470',5)
    if(!wow)line('M-28 38q15 11 28 1q12 10 28 0')
    oval(-13,30,5,11,'#79d9da')
    })
   })
   at(q*22,50,q*.17,1,()=>{
    crayon("box",()=>{
    rect(-148,-48,296,141,16,'#ffb14e',6)
    rect(-162,-64,324,35,12,'#ffd477',6)
    oval(0,-49,95,7,ink)
    rect(-94,-9,188,78,22,paper,4)
    label('幸運籤',0,30,44,orange)
    for(const j of [-1,1]){oval(151*j,0,33,31,paper,6);line('M'+(j*149)+' -10l0 14',ink,4)}
   })
   })
  })
 }
 function slip(name,x,y,a,s,index){
  at(x,y,a,s,()=>{
   rect(-158,-43,320,96,15,'#dba96755')
   rect(-160,-48,320,96,15,'#fffdf4',4)
   rect(-41,-55,82,17,1,[gold,'#86d5ca','#ffa79c'][index%3])
   const parts=name.split(' · ')
   label(parts[0],0,parts[1]?-8:2,44,ink,284)
   if(parts[1])label(parts.slice(1).join(' · '),0,27,21,mint,285)
  })
 }
 const pieces=Array.from({length:Math.min(140,Math.max(46,names.length))},(_,i)=>[sin(79*i)*780,510+270*(1+sin(i*42)),i%7*.045,i*1.83])
 function render(now){
  if(!stage.open)return
  const w=stage.clientWidth,h=stage.clientHeight,dpr=Math.min(2,devicePixelRatio)
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)}
  const portrait=w/h<1, W=portrait?900:1600,H=portrait?1500:900,k=Math.min(w/W,h/H)*dpr
  c.setTransform(k,0,0,k,canvas.width/2,(canvas.height-H*k)/2)
  c.textAlign='center';c.textBaseline='middle';c.lineCap='round';c.lineJoin='round'
  c.fillStyle=paper;c.fillRect(-canvas.width/k,-canvas.height/k,2*canvas.width/k,2*canvas.height/k)
  const t=epoch?(now-epoch)/1000:0,cols=portrait?2:4,n=cols*3,span=5.3,batches=Math.ceil(names.length/n),intro=2.65,p=t-(names.length===1?2.4:intro+batches*span)
  const a=calm?0:now/1000
  for(let i=0;i<24;i++){
   const j=i%2?1:-1,x=j*(W*.47-34*sin(i*31)),y=H*((i*.617)%1)+6*sin(a+i)
   if(i%3)spark(x,y,11+6*cos(i+a),i%2?gold:'#ef9168');else oval(x,y,7,7,'#82cfc5')
  }
  label('饅 頭 的 小 宇 宙   ✦   '+meal+' 開 獎'+(demo?'   ／   演 練':''),0,59,portrait?28:27,mint,W*.87)
  const base=H-(portrait?242:112)
  if(!epoch){
   label('饅頭要開獎囉！',0,H*.23,portrait?90:107,orange,W*.9)
   label('會是誰呢？',0,H*.35,42,ink,W*.88)
   at(0,H*.716,0,portrait?1.49:.93,()=>baby(a,sin(a*2)*.38,0,false))
  }else if(p<0&&names.length===1){
   label('幸運籤，集合！',0,H*.19,portrait?70:78,orange,W*.85)
   at(0,H*.76,0,portrait?1.45:1.05,()=>baby(a,0,0,false))
   if(!calm)for(let i=0;i<28;i++){
    const u=clamp((t-i*.045)/1.12)
    if(!u||u>=1)continue
    const side=i%2?1:-1,x=side*W*(.56-.12*sin(i*4))*(1-u*u)
    const y=H*((.43+.25*cos(i*3))*(1-u)+.76*u-.24*sin(u*PI))
    at(x,y,i+u*5,1-u*.63,()=>{
     c.scale(1,.35+.65*Math.abs(cos(i+u*6)))
     rect(-51,-23,102,46,5,i%4?'#fffdf6':gold,3)
     spark(0,0,13,mint)
    })
   }
  }else if(p<0){
   const batch=Math.max(0,Math.floor((t-intro)/span)),u=t-intro-batch*span
   if(u>2.03){
    const last=batch===batches-1
    label(last?'以上就是猜對的人！':'還有誰呢？',0,148,65,orange,W*.9)
    if(last)label('共 '+names.length+' 位入圍',0,214,31,mint)
   }else if(u>0)label('等等⋯⋯',0,156,62,orange)
   if(u>-.4)at(0,H-(portrait?242:112),0,(portrait?1.29:.60)*pop(clamp((u+.4)/.52)),()=>baby(a,0,0,false))
   if(t<.52)label('開獎！',0,H*.46,149,orange)
   names.slice(batch*n,(batch+1)*n).forEach((v,i,arr)=>{
    const per=Math.min(cols,arr.length-Math.floor(i/cols)*cols)
    const x=(i%cols-(per-1)/2)*355,y=(portrait?355:301)+Math.floor(i/cols)*(portrait?180:119)
    const f=clamp((u-3.83-i*.047)/.82)
    const lead=!batch&&!i,delay=lead?.52:intro+batch*span+(batch?0:.18)+[0,.14,.57,.89,1.1,1.27,1.4,1.51,1.61,1.7,1.78,1.85][i]
    if(t<delay||f>=1)return
    const r=clamp((t-delay)/.29),scale=calm?1:pop(r)
    const z=lead?clamp((t-1.96)/.69):1,e=z*z*(3-2*z)
    const big=(portrait?2.25:3.75)
    if(lead&&e<1){
     for(let k=0;k<12;k++){
      const angle=k*PI/6+.06
      spark(cos(angle)*W*.43,H*.5+sin(angle)*H*.32,(1-e)*(18+7*cos(5*t+k)),k%2?gold:mint)
     }
    }
    slip(v,x*e*(1-f*f),H*.5*(1-e)+y*e+(base-y)*f*f-80*sin(f*PI),-.068*(1-e)+.035*sin(i*45)*e+f*3,scale*(1+(big-1)*(1-e))*(1-.88*f),i)
   })

  }else{
   const z=clamp(p/3),shake=calm?0:p<3.15?sin(10*p+3*p*p)*(.38+z):0
   const burst=p-3.1,win=burst>3.45
   if(!win)label(burst<0?'搖！搖！搖！':'哎呀，飛出來了！',0,168,84,orange,W*.88)
   const lift=calm?0:Math.max(0,1-Math.pow((burst-.13)*3,2))*88
   at(0,H*(win?.83:.76),0,(portrait?1.45:1.05)*(win?.60:1),()=>baby(a,shake,lift,burst>0&&burst<2.9))
   if(!calm&&burst>=0&&burst<4.6)pieces.forEach(([x,hgt,delay,b],i)=>{
    const u=(burst-delay)/3.1
    if(u<0)return
    const y=H*(.73-hgt/900*4*u*(1-u))
    at((x*W/1600)*Math.min(1,u*1.8)+sin(b+12*u)*38,y,b+u*7,1,()=>{
     c.scale(1,.22+.78*Math.abs(cos(u*11+b)));rect(-45,-19,90,38,4,i%3?'#fffdf6':gold,3)
     line('M-26 -4h52 M-26 6h34',mint,3)
    })
   })
   if(win){
    label('恭喜幸運得主',0,H*.17,72,orange,W*.88)
    at(0,H*.42,-.035,calm?1:pop(clamp((burst-3.45)/.65)),()=>{
     rect(-W*.37,-126,W*.74,252,26,'#ffce77',6)
     rect(-W*.37,-140,W*.74,252,26,'#fffef5',6)
     rect(-96,-161,192,41,2,'#8dd9cc')
     const [name,session]=winner.split(' · ')
     label(name,0,session?-31:0,138,ink,W*.66)
     if(session)label(session,0,71,36,mint)
     for(const j of [-1,1])spark(j*W*.37,-85,54,gold)
    })
    if(!done){done=true;next.hidden=false;live.textContent=winner;start.classList.add('again');start.textContent='重播';start.hidden=false}
   }
  }
  if(!done||!calm)frame=requestAnimationFrame(render)
 }
 start.onclick=()=>{next.hidden=true;cancelAnimationFrame(frame);epoch=performance.now();done=false;start.classList.remove("again");start.hidden=true;live.textContent='';frame=requestAnimationFrame(render)}
 stage.onclose=()=>{cancelAnimationFrame(frame);stage.remove()}
 stage.firstChild.onclick=()=>stage.close()
 stage.showModal();frame=requestAnimationFrame(render)
}

// Match the twelve guest ballot illustrations in Guess.html.
const trendJobs=['音樂家','運動家','美食家','工程師','法官','醫師','數學家','服裝設計師','建築師','藝術家','學者','攝影師']
function trendArt(i){
const shapes=[
'M12 14L89 20V49L12 56Z|M22 15V54M33 17V53M44 17V52M55 18V51M66 19V50M77 20V49',
'M50 7A28 28 0 1 1 49.9 7Z|M29 17Q54 9 67 57M50 7Q27 32 42 61M78 32Q52 16 23 42',
'M13 45Q15 10 51 11Q86 12 87 45Q81 61 49 59Q16 59 13 45Z|M21 25L55 56M38 14L76 48M58 13L84 36M75 21L40 56M55 12L19 47M85 34L62 56',
'M16 37Q21 9 66 15Q89 17 84 44Q80 58 30 54Q13 52 16 37Z|M46 16Q33 31 48 41M20 31L39 28M16 42Q83 48 83 26',
'M18 9H41V28H90V36H41V55H18Z|M18 15H41M18 49H41M52 36V28',
'M24 12V34Q41 54 57 34V12H52V33Q41 46 29 33V12Z|M41 44Q39 68 64 60Q78 57 75 30M66 21A9 9 0 1 0 84 21A9 9 0 1 0 66 21',
'M10 14H90V55H10Z|M12 32H88M24 15V54M41 15V54M58 15V54M75 15V54M18 23H81M18 41H81M18 47H81',
'M32 9H68V15H64V53H68V60H32V53H36V15H32Z|M36 17L64 20L36 25L64 28L36 34L64 38L36 42L64 47L36 51M64 46Q93 66 89 44',
'M9 23H91V46H9Z|M16 23V35M24 23V30M32 23V35M40 23V30M48 23V35M56 23V30M64 23V35M72 23V30M80 23V35',
'M9 34Q20 17 35 29L92 33V37L35 40Q23 50 9 34Z|M34 29V40M43 30V39',
'M26 10H72V55L34 61L26 57Z|M34 61V15L72 10M26 10L34 15M43 26L64 23M43 32L58 30',
'M13 21H37L40 11H60L64 21H86V58H13Z|M36 39A14 14 0 1 0 64 39A14 14 0 1 0 36 39M20 28H29M70 29H78']
function icon(i){let [a,b]=shapes[i].split('|');return '<g transform="rotate('+[5,-6,3,-8,10,-6][i%6]+' 50 35)" stroke="#934319" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8"><path fill="'+['#ffac70','#8dded3','#ffbf54','#efb97b','#e89051','#9edacc'][i%6]+'" d="'+a+'"/><path fill="none" d="'+b+'"/><path opacity=".35" transform="translate(1 1)" fill="none" d="'+a+'"/><path stroke="#ffb520" d="M82 8l5 -4M86 13l7 -1"/></g>'}
return '<svg aria-hidden="true" viewBox="-5 -6 110 82">'+icon(i)+'</svg>'
}
function trendStats(rows){
 const amounts=drawItems.map((name,i)=>({name,i,count:0})),groups=new Map()
 let total=0
 for(const {picks} of rows){
  if(!picks)continue
  total++
  const ids=[...picks].sort((a,b)=>a-b),key=ids.join(',')
  ids.forEach(id=>amounts[id].count++)
  if(!groups.has(key))groups.set(key,{ids,count:0})
  groups.get(key).count++
 }
 function rank(list){
  list.sort((a,b)=>b.count-a.count)
  list.forEach((r,i)=>r.rank=i&&list[i-1].count===r.count?list[i-1].rank:i+1)
  return list
 }
 return {total,items:rank(amounts),groups:rank([...groups.values()]).filter(r=>r.rank<=3)}
}
function trendBoard(demo,stage,meal){
 if(!drawManager()||el('trends'))return
 const board=document.createElement('dialog'),owner=person.name
 board.id='trends'
 board.setAttribute('aria-label','抓周人氣總覽')
 board.innerHTML='<button id="trendExit">'+(stage?'‹ 回到開獎':'× 關閉')+'</button><div class="trend-brand">饅 頭 的 小 宇 宙　✦　抓 周 預 測</div><h2>大家猜饅頭長大會做什麼？</h2><div id="trendInfo" role="status">整理預測中…</div><div id="realPicks" hidden></div><div id="trendBody"></div><footer>每人選三樣 · 組合不分順序 · 僅計已送出的預測</footer>'
 document.body.append(board)
 let actual=[],stats,pageNo=0,timer,turn,previous=''
 const valid=()=>board.open&&drawManager()&&person.name===owner
 board.onclose=()=>{clearTimeout(timer);clearInterval(turn);board.remove()}
 el('trendExit').onclick=()=>board.close()
 function combos(){
  // Only the last tied rank needs paging. Keep higher ranks visible.
  const groups=stats.groups
  const rank=groups[groups.length-1].rank
  const pinned=groups.findIndex(g=>g.rank===rank)
  const slots=3-pinned
  const n=Math.ceil((groups.length-pinned)/slots)
  const offset=pinned+pageNo*slots
  const visible=groups.slice(0,pinned).concat(groups.slice(offset,offset+slots))
  const root=board.querySelector('#hotSets')
  root.innerHTML=visible.map(g=>{
   const hits=g.ids.filter(i=>actual.includes(i)).length
   const score=actual.length?' · '+(hits===3?'三樣全中':hits?'猜中 '+hits+' 樣':'未猜中'):''
   return '<div class="hot-set"><b>第 '+g.rank+' 名'+score+'</b><strong>'+g.count+' 人</strong><div>'+g.ids.map(i=>'<span class="'+(actual.includes(i)?'matched':'')+'">'+trendArt(i)+trendJobs[i]+'</span>').join('<em>＋</em>')+'</div></div>'
  }).join('')
  board.querySelector('#setPages').textContent=n>1?'並列第 '+rank+' 名 · '+(pageNo+1)+' / '+n:''
  pageNo=(pageNo+1)%n
 }
 function paint(rows,result){
  actual=result?.length===3?result:[]
  stats=trendStats(rows)
  const key=JSON.stringify([stats,actual])
  if(key===previous)return
  previous=key;pageNo=0;clearInterval(turn)
  const strip=board.querySelector('#realPicks')
  strip.hidden=!actual.length
  board.classList.toggle('revealed',!!actual.length)
  strip.innerHTML=actual.length?'<b>饅頭抓到了</b>'+actual.map(i=>'<div>'+trendArt(i)+'<span>'+trendJobs[i]+'<small>'+drawItems[i]+'</small></span></div>').join(''):''
  const body=board.querySelector('#trendBody')
  if(!stats.total){body.innerHTML='<div class="trend-empty">還在等第一份預測！</div>';return}
  body.innerHTML='<div><h3>✦　熱門職業組合</h3><div id="hotSets"></div><div id="setPages"></div></div><div><h3>✦　熱門職業</h3><div class="trend-list">'+stats.items.map(r=>'<div class="trend-line '+(r.rank===1?'leader':'')+'"><b>'+trendArt(r.i)+'<span>'+trendJobs[r.i]+(actual.includes(r.i)?'<svg class="picked-art" role="img" aria-label="饅頭實際抓到" viewBox="0 0 30 30"><path d="M14 2Q16 0 17 4L20 11L28 12Q30 13 27 15L21 19L22 27Q22 29 19 27L13 23L6 26Q4 27 5 24L7 17L2 11Q1 9 4 9L11 10Z" fill="#ffc94f" stroke="#ad591d" stroke-width="1.7" stroke-linejoin="round" transform="rotate(9 15 15)"/></svg>':'')+'<small>'+r.name+'</small></span></b><strong>'+r.count+' 人</strong><div><i style="width:'+100*r.count/stats.total+'%"></i></div></div>').join('')+'</div></div>'
  combos()
  if(stats.groups.length>3)turn=setInterval(()=>{if(valid())combos()},5400)
 }
 async function refresh(){
  if(!valid())return
  try{
   const d=demo||await api(mealPath(meal))
   if(!valid())return
   paint(d.rows,d.result)
   board.querySelector('#trendInfo').textContent=(demo?'抓周演練':d.closed?(d.result?'最終結果':'預測已截止'):'即時統計')+'　·　'+meal+'共 '+stats.total+' 人'+(!demo&&!d.closed?'　·　'+new Date().toLocaleTimeString('zh-TW',{hour12:false})+' 更新':'')
   if(demo||d.winner)return
  }catch(e){
   if(!valid())return
   if(e.status===401||e.status===403){board.close();return}
   board.querySelector('#trendInfo').textContent='同步中斷 · 暫停更新，稍後自動重試'
  }
  timer=setTimeout(refresh,15000)
 }
 board.showModal()
 refresh()
}
