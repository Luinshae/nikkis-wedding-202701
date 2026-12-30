/* ---------- 右上角選單與事前設定 ---------- */
function personMenu(){
 const setup=net.demo?"":rowlink("人員與登入","每個人的連結、代碼和裝置","people")+rowlink("賓客名單",state.guests.length?"目前 "+state.guests.length+" 筆":"還沒匯入","importguests")+rowlink("活動日期",state.settings.eventDate||"還沒設定","day")+rowlink("下載備份","整份資料存到這台電腦","backup");
 modalOpen(person.name,'<p class="muted" style="margin-bottom:6px">'+esc(roleLabel(person))+'</p>'+(person.admin?(drawManager()?rowlink("抓周控管","共用名單、收款與開獎","drawpanel")+rowlink("抓周演練","虛構名單、人氣總覽與開獎動畫","drawpractice"):"")+rowlink("演練預覽",practice?"本機演練 · "+fmt(clock):"依角色與時間查看工作","rehearse")+rowlink("逐桌遊戲","每桌道具及完成狀態","page:tables")+rowlink("操作紀錄","誰做了什麼、誰代勾","page:logs")+(setup?fold("setup","事前設定","",setup):""):"")
  +(net.demo?demoMenu():(net.storageLimited?'<div class="note">這個瀏覽器不能暫存資料，沒網路時請不要關掉頁面。</div>':"")+rowlink("我的登入代碼與裝置","換手機登入、登出其他裝置","access:"+person.name)+'<p class="foot">'+syncText()+(outbox.length?"，"+outbox.length+" 筆等待送出":"")+'</p><div class="links">'+btn("重新同步","resync")+btn("登出","logout")+'</div>'));
 bindDemo()}
function dayDialog(){modalOpen("活動日期",'<label class="formlabel" for="eventDate">哪一天辦？（台灣時間）</label><input id="eventDate" type="date" value="'+esc(state.settings.eventDate)+'"><p class="muted" style="margin:10px 0">到了當天才能開始流程，時間會照實際時鐘走。</p>'+btn("儲存日期","saveday","primary fullwidth"))}
async function peopleDialog(){
 modalOpen("人員與登入",'<p class="muted">讀取中…</p>');
 try{const list=await api("/api/invites");if(!modal.open||dlgNow!=="people")return;
  const row=p=>{const i=list.find(x=>x.person===p.name),st=p.disabled?"已停用":!i||i.revoked?"還沒有連結":i.used?"用過連結登入":i.expires<Date.now()?"連結過期了":"連結已產生，還沒登入";return '<div class="lineitem">'+face(p.name)+'<div class="grow"><b>'+esc(p.name)+'</b><br><small>'+st+'</small></div>'+(p.disabled?"":btn("登入方式","access:"+p.name,"slim"))+'</div>'};
  modalOpen("人員與登入",'<p class="muted">第一次用「一次性連結」，換手機用「個人代碼」。</p>'+people.map(row).join(""));dlgHead()
 }catch(err){showError(err)}}
// 個人代碼與裝置：自己可以管自己的，管理者可以管所有人的
function accessDialog(name){const self=name===person.name;if(!self&&!person.admin)return;
 modalOpen(self?"我的登入代碼與裝置":name+" 的登入方式",(person.admin?rowlink("一次性連結","第一次登入用，72 小時內有效","invite:"+name):"")+rowlink("個人代碼","可重複使用，換手機或瀏覽器時用","accessask:rotate,"+name)+rowlink("登出其他裝置","手機遺失時用，"+(self?"這支手機":"你自己的手機")+"不受影響","accessask:others,"+name)+rowlink("停用個人代碼","代碼不再能登入","accessask:remove,"+name))}
const ACCESS={rotate:["產生個人代碼","舊代碼會失效，用舊代碼登入的裝置會登出。新代碼只顯示一次。"],others:["登出其他裝置","其他裝置會登出。如果代碼可能外洩，請再產生新的代碼。"],remove:["停用個人代碼","代碼會失效，用代碼登入的裝置會登出。"]};
function accessAsk(v){const i=v.indexOf(","),[t,note]=ACCESS[v.slice(0,i)];modalOpen(t,'<p><b>'+esc(v.slice(i+1))+'</b></p><p class="muted" style="margin-top:6px">'+note+'</p>'+btn(t,"accessdo:"+v,"primary fullwidth",'style="margin-top:14px"'))}
async function accessDo(v){
 if(busy)return;const i=v.indexOf(","),op=v.slice(0,i),name=v.slice(i+1);setBusy(true);
 try{const r=await api("/api/access","POST",{name,action:op});setBusy(false);
  if(r.code){modalOpen(name+" 的個人代碼",'<p>只顯示這一次，請存進密碼管理器或私下傳給本人，不要給別人。</p><textarea id="inviteUrl" rows="2" readonly>'+esc(r.code.match(/.{4}/g).join("-"))+'</textarea>'+btn("複製代碼","copyinvite","primary fullwidth",'style="margin-top:12px"'));dlgHead()}
  else{modal.close();toast(op==="others"?"其他裝置已登出":"代碼已停用")}
 }catch(err){setBusy(false);if(err.status===401)lock();else showError(err)}}
function inviteDialog(name){const self=name===person.name;modalOpen("給 "+name+" 的登入連結",'<p>產生後，'+(self?"你":esc(name))+'之前的連結和所有登入會失效；個人代碼還能用。</p>'+(self?'<div class="note" style="margin-top:10px">這是你自己的帳號，產生後這支手機會登出。請先把新連結複製起來。</div>':"")+btn("產生連結","makeinvite:"+name,"primary fullwidth",'style="margin-top:14px"'))}
async function makeInvite(name){
 if(busy)return;setBusy(true);
 try{const r=await api("/api/invites","POST",{name});setBusy(false);modalOpen("給 "+name+" 的登入連結",'<p>只傳給 '+esc(name)+' 本人。用過一次就失效。</p><textarea id="inviteUrl" rows="4" readonly>'+esc(r.url)+'</textarea><div class="stack" style="margin-top:12px">'+btn("複製連結","copyinvite","primary fullwidth")+'</div>');dlgHead()}
 catch(err){setBusy(false);showError(err)}}
async function copyInvite(){const t=el("inviteUrl");try{await navigator.clipboard.writeText(t.value);toast("已複製，請只傳給本人")}catch{t.focus();t.select();toast(document.execCommand?.("copy")?"已複製，請只傳給本人":"已選取，請長按複製")}}
function saveFile(name,text,type){const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement("a");a.href=url;a.download=name;a.target="_blank";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
async function backup(){try{toast("準備中…");saveFile("家宴資料備份.json",JSON.stringify(await api("/api/export"),null,2),"application/json")}catch(err){showError(err)}}
async function getFile(id){try{toast("下載中…",60000);const m=await api("/api/files/meta","POST",{resource:id}),parts=[];for(let i=0;i<m.chunks;i++)parts.push(Uint8Array.from(atob((await api("/api/files/chunk","POST",{resource:id,file:m.id,index:i})).base64),c=>c.charCodeAt(0)));saveFile2(m.name,parts,m.type);toast("已下載")}catch(err){showError(err)}}
function saveFile2(name,parts,type){const url=URL.createObjectURL(new Blob(parts,{type})),a=document.createElement("a");a.href=url;a.download=name;a.target="_blank";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
function editResource(id){const r=D.resources.find(x=>x.id===id);modalOpen("更新「"+r.name+"」",'<label class="formlabel" for="resStatus">狀態</label><input id="resStatus" maxlength="200" value="'+esc(r.status||"")+'"><label class="formlabel" for="resUrl">素材連結（雲端硬碟等）</label><input id="resUrl" type="url" placeholder="https://" value="'+esc(r.url||"")+'"><label class="formlabel" for="resNote">備註</label><textarea id="resNote" rows="3">'+esc(r.note||"")+'</textarea>'+btn("儲存","saveresource:"+id,"primary fullwidth",'style="margin-top:12px"'))}

/* 賓客名單 CSV：欄位順序不拘，靠標題列對應。桌名寫在同桌任一人即可。 */
const COLS=["編號","姓名","場次","分組","誰的客人","座位位置","桌名","喜餅","出席狀況"];
function parseCSV(text){const rows=[];let row=[],v="",q=false;text=text.replace(/^\ufeff/,"");for(let i=0;i<text.length;i++){const c=text[i];if(q){if(c==='"'){if(text[i+1]==='"'){v+='"';i++}else q=false}else v+=c}else if(c==='"')q=true;else if(c===","){row.push(v);v=""}else if(c==="\n"||c==="\r"){if(c==="\r"&&text[i+1]==="\n")i++;row.push(v);rows.push(row);row=[];v=""}else v+=c}if(v||row.length){row.push(v);rows.push(row)}return rows.map(r=>r.map(x=>x.trim())).filter(r=>r.some(Boolean))}
function readGuests(text){
 const [head,...rows]=parseCSV(text),at=n=>head?.indexOf(n)??-1,errors=[],guests=[],tableNames={"午宴":{},"晚宴":{}},ids=new Set();
 const missing=["姓名","場次","座位位置"].filter(n=>at(n)<0);if(missing.length)return {errors:["找不到欄位："+missing.join("、")+"。請保留第一列的標題。"],guests,tableNames};
 rows.forEach((r,i)=>{const get=n=>at(n)<0?"":r[at(n)]||"",where="第 "+(i+2)+" 列",name=get("姓名"),session=get("場次"),pos=get("座位位置"),cake=get("喜餅");
  if(!name){errors.push(where+"沒有姓名");return}if(!["午宴","晚宴"].includes(session)){errors.push(where+"（"+name+"）場次要寫「午宴」或「晚宴」");return}
  const seat=pos?SEATS.find(s=>s[2]===pos||s[0]===pos)?.[0]:"";if(pos&&!seat){errors.push(where+"（"+name+"）沒有「"+pos+"」這個位置");return}
  if(cake&&!/^\d{1,2}$/.test(cake)){errors.push(where+"（"+name+"）喜餅要填數字，不知道就留空");return}
  let id=get("編號");if(!id){id="n-"+session+"-"+name;for(let k=2;ids.has(id);k++)id="n-"+session+"-"+name+"-"+k}if(ids.has(id)){errors.push(where+"（"+name+"）編號 "+id+" 重複");return}ids.add(id);
  if(seat&&get("桌名"))tableNames[session][seat]||=get("桌名");
  guests.push({id,name,session,group:get("分組"),host:get("誰的客人"),seat,cake:cake===""?null:Number(cake),rsvp:get("出席狀況")})});
 if(!guests.length&&!errors.length)errors.push("檔案裡沒有賓客。");return {errors,guests,tableNames}}
function guestsCSV(){const q=v=>/[",\n]/.test(v=String(v??""))?'"'+v.replace(/"/g,'""')+'"':v;return "\ufeff"+[COLS,...state.guests.map(g=>[g.id,g.name,g.session,g.group,g.host,seatPos(g.seat),state.tableNames[g.session]?.[g.seat]||"",g.cake,g.rsvp])].map(r=>r.map(q).join(",")).join("\r\n")+"\r\n"}
let pendingGuests=null;
function importDialog(){pendingGuests=null;modalOpen("賓客名單",'<p class="muted">選擇名單檔（CSV）。會用新檔案取代現在的名單和座位，已經報到的紀錄會保留。</p><label class="formlabel" for="guestFile">名單檔案</label><input id="guestFile" type="file" accept=".csv,text/csv"><div id="guestPreview"></div>'+(state.guests.length?'<div class="links">'+btn("下載目前的名單","exportguests")+'</div>':""));
 el("guestFile").onchange=async e=>{const f=e.target.files[0];if(!f)return;const r=readGuests(await f.text()),box=el("guestPreview");pendingGuests=null;
  if(r.errors.length){box.innerHTML='<div class="form-error" role="alert"><b>這份檔案還不能匯入</b>'+r.errors.slice(0,8).map(x=>'<p>'+esc(x)+'</p>').join("")+(r.errors.length>8?'<p>還有 '+(r.errors.length-8)+' 個問題</p>':"")+'</div>';return}
  pendingGuests=r;const ids=new Set(r.guests.map(g=>g.id)),gone=state.guests.filter(g=>!ids.has(g.id)),kept=gone.filter(g=>g.arrived).length,sum=n=>{const l=r.guests.filter(g=>g.session===n&&!g.rsvp);return n+" "+l.length+" 人會來"+(n==="午宴"?"，喜餅 "+l.reduce((a,g)=>a+(g.cake||0),0)+" 份":"")};
  box.innerHTML='<div class="cake-box"><p>'+sum("午宴")+'</p><p>'+sum("晚宴")+'</p></div>'+(gone.length-kept?'<div class="note">會移除 '+(gone.length-kept)+' 位不在新名單的人：'+esc(gone.filter(g=>!g.arrived).slice(0,6).map(g=>g.name).join("、"))+(gone.length-kept>6?"等":"")+'</div>':"")+btn("確認匯入","saveguests","primary fullwidth",'style="margin-top:12px"')}}
