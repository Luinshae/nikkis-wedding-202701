import {z} from "zod";
import {assert} from "../shared/model.js";
import {digest, token, GasStore, locked} from "./store.js";
import {canWriteGuests} from "../shared/rules.js";
import {guestLabel} from "../prediction/label.js";
const properties=()=>PropertiesService.getScriptProperties();
type Operator=Parameters<typeof canWriteGuests>[0];
function controller(person:Operator){
 return !!person.admin&&["小綠","姵吟","啓瑋"].includes(person.name)
}
type RecordData={id:string,key:string,amount:number,version:number,expires:number,by:string,picks?:number[],sentAt?:string};
function record(slot:string):RecordData|null{
  return JSON.parse(properties().getProperty("prediction:"+slot)||"null")
}
function save(slot:string,r:RecordData){
  properties().setProperty("prediction:"+slot, JSON.stringify(r))
}
function address(store:GasStore,id:string){
  const g=store.env.state.guests.find(v=>v.id===id);
  assert(g,404,"查無這位賓客。");
  return {session:g.session,name:guestLabel(g),slot:digest(JSON.stringify([store.env.appId,g.id,g.name,g.session])).slice(0,32)}
}
export function staffPrediction(store:GasStore,person:Parameters<typeof canWriteGuests>[0],body:unknown,url:string){
  assert(canWriteGuests(person),403,"需要報到權限。","FORBIDDEN");
  const d=z.object({id:z.string().min(1),amount:z.number().int().min(1).max(9999999).optional(),version:z.number().int().optional(),rotate:z.boolean().optional()}).strict().parse(body);
  const {slot,session}=address(store,d.id);
  let r=record(slot);
  const manage=controller(person),closed=!!getDraws(store)[session].closed;
  if(d.amount!==undefined){
    assert(!closed,409,"預測已截止。","CLOSED");
    assert(manage||(!r&&!d.rotate),403,"已登記，請聯絡管理者更正。","FORBIDDEN");
    assert(d.version===(r?.version||0),409,"登記已更新，請重新開啟查看。","CONFLICT");
    const renew=!r||d.rotate||r.expires<=Date.now();
    r={...r,id:d.id,amount:d.amount,version:d.version+1,by:person.name,key:renew?token():r!.key,expires:renew?Date.now()+30*86400000:r!.expires};
    save(slot,r);
  }
  if(!manage&&(closed||r?.picks))return {unavailable:true};
  return {closed,version:r?.version||0,...(manage?{amount:r?.amount||null,submitted:!!r?.picks}:{}),
    url:r&&r.expires>Date.now()?url+"?view=guess#ticket="+slot+r.key:""};
}
export function guestPrediction(body:unknown){
  const d=z.object({ticket:z.string().regex(/^[0-9a-f]{96}$/),picks:z.array(z.number().int().min(0).max(11)).length(3).optional()}).strict().parse(body);
  const run=()=>{
    const slot=d.ticket.slice(0,32),r=record(slot);
    assert(r&&r.key===d.ticket.slice(32)&&r.expires>Date.now(),403,"連結失效，請洽報到人員重新掃碼。","EXPIRED");
    const store=new GasStore(),a=address(store,r.id);
    if(!r.picks)assert(!getDraws(store)[a.session].closed,409,"抓周預測已截止，謝謝參與。","CLOSED");
    assert(a.slot===slot,403,"名單已更動，請洽報到人員。","EXPIRED");
    if(d.picks){
      const picks=d.picks.sort((a,b)=>a-b);
      assert(new Set(picks).size===3,422,"請選三樣不同道具。");
      if(!r.picks){
        r.picks=picks;r.sentAt=new Date().toISOString();save(slot,r);
      }
    }
    return {name:a.name,picks:r.picks||null};
  };
  return d.picks?locked(run):run()
}

type Entry={id:string,name:string,session:string,amount:number,picks:number[]|null}
type Draw={version:number,closed?:string,result?:number[],winner?:Entry,by?:string,at?:string,archive?:string,parts?:number};
const keyFor=(s:GasStore)=>"mantouDraw:"+s.env.appId
type Meal="午宴"|"晚宴"
type Draws=Record<Meal,Draw>
function getDraws(s:GasStore):Draws{
 const prev=JSON.parse(properties().getProperty(keyFor(s))||'{"version":0}')
 if(prev["午宴"])return prev
 // Preserve already frozen combined archives and assign a prior winner only to their meal.
 const restore=(meal:Meal)=>({...prev,winner:prev.winner?.session===meal?prev.winner:undefined})
 return {"午宴":restore("午宴"),"晚宴":restore("晚宴")}
}
function entries(s:GasStore,d:Draw):Entry[]{
 const all=properties().getProperties()
 if(d.archive){
  const rows:Entry[]=[]
  for(let i=0;i<d.parts!;i++)rows.push(...JSON.parse(all[d.archive+i]))
  return rows
 }
 const rows:Entry[]=[]
 for(const g of s.env.state.guests){
  const k=digest(JSON.stringify([s.env.appId,g.id,g.name,g.session])).slice(0,32)
  const v=all["prediction:"+k]
  if(!v)continue
  const r:RecordData=JSON.parse(v)
  rows.push({id:g.id,name:guestLabel(g),session:g.session,amount:r.amount,picks:r.picks||null})
 }
 return rows
}
function pool(rows:Entry[],result:number[]){
 const scored=rows.filter(r=>r.picks).map(r=>({r,n:r.picks!.filter(x=>result.includes(x)).length}))
 const level=scored.reduce((best,x)=>Math.max(best,x.n),0)
 return {level,eligible:scored.filter(x=>level>0&&x.n===level).map(x=>x.r)}
}
function pickIndex(n:number){
 const span=2**32,limit=span-span%n
 let i:number
 do{i=parseInt(Utilities.getUuid().slice(0,8),16)}while(i>=limit)
 return i%n
}
export function drawControl(s:GasStore,person:Operator,body:unknown,meal:Meal="午宴"){
 assert(controller(person),403,"僅限指定主辦人。","FORBIDDEN")
 const both=getDraws(s),d=both[meal],other=both[meal==="午宴"?"晚宴":"午宴"]
 const rows=entries(s,d).filter(r=>r.session===meal)
 if(body!==undefined){
  const op=z.object({session:z.literal(meal),action:z.enum(["close","result","draw","finalize"]),version:z.number().int(),items:z.array(z.number().int().min(0).max(11)).length(3).optional()}).strict().parse(body)
  assert(op.version===d.version&&!d.winner,409,"狀態已改變，請重新讀取。","CONFLICT")
  if(op.action==="close"){
   assert(!d.closed&&rows.some(r=>r.picks),409,"尚無完成預測，或已截止。","CONFLICT")
   const stamp=Utilities.getUuid()
   d.archive="mantouList:"+stamp+":"
   d.parts=Math.ceil(rows.length/15)
   const batch:Record<string,string>={}
   for(let i=0;i<d.parts;i++)batch[d.archive+i]=JSON.stringify(rows.slice(i*15,i*15+15))
   properties().setProperties(batch)
   d.closed=new Date().toISOString()
   if(other.result)d.result=other.result
  }else{
   assert(d.closed,409,"請先截止預測。","CONFLICT")
   if(op.action==="result"||op.action==="finalize"){
    assert(op.items&&new Set(op.items).size===3,422,"請選三樣不同的道具。")
    const picks=op.items.sort((a,b)=>a-b)
    if(other.winner){
     assert(op.action==="finalize"&&String(picks)===String(other.result),409,"另一場已有得主，請使用已鎖定的三樣。","CONFLICT")
    }
    d.result=picks
    if(other.closed){other.result=d.result;other.version++}
   }
   if(op.action==="draw"||op.action==="finalize"){
    assert(d.result,409,"請先記錄抓周結果。","CONFLICT")
    const {eligible}=pool(rows,d.result)
    if(eligible.length){
     d.winner=eligible.length===1?eligible[0]:eligible[pickIndex(eligible.length)]
     other.version++
    }else assert(op.action==="finalize",409,"本場沒有人猜中，暫不抽獎。","EMPTY")
   }
  }
  d.by=person.name;d.at=new Date().toISOString();d.version++
  properties().setProperty(keyFor(s),JSON.stringify(both))
 }
 const {level,eligible}=pool(rows,d.result||[])
 return {meal,fixed:!!(other.winner||d.winner),rows,total:rows.reduce((n,r)=>n+r.amount,0),submitted:rows.filter(r=>r.picks).length,version:d.version,
  result:d.result||null,closed:d.closed||null,winner:d.winner?.id||null,eligible:eligible.map(r=>r.id),level:eligible.length?level:0,by:d.by||"",at:d.at||""}
}
