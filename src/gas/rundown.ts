import {seed} from "./seed.js";
type Rows=string[][];
const value=(s:unknown)=>String(s??"").trim();
function keyed(rows:Rows,headers:Record<number,string>){
 if(!rows.length||Object.entries(headers).some(([k,v])=>value(rows[0][+k])!==v))throw Error("header");
 const by=new Map<string,string[]>();
 for(const row of rows.slice(1)){
  const id=value(row[0]);
  if(!id)continue;
  if(by.has(id))throw Error("duplicate");
  by.set(id,row.map(value))
 }
 return by;
}
// Times are local minutes. Parallel activities are allowed; activity order stays ID-based.
function minute(v:string){
 const m=/^([01]?\d|2[0-3]):([0-5]\d)(?::00)?$/.exec(v);
 if(!m)throw Error("time");
 return Number(m[1])*60+Number(m[2])
}
export type PlanRow={start:number,end:number,name:string,prep:string};
export type Plan=Record<string,PlanRow>;
function schedule(rows:Map<string,string[]>):Plan{
 const plan:Plan={};
 for(const {id} of seed.activities){
  const row=rows.get(id);
  if(!row)throw Error("activity");
  const start=minute(row[2]),end=minute(row[3]),name=row[4],prep=row[8]||"";
  if(end<=start||!name||name.length>120||/[<>]/.test(name))throw Error("time");
  plan[id]={start,end,name,prep};
 }
 return plan;
}
const lastKey="V27_VALID_PLAN";
function remember(plan:Plan){
 const p=PropertiesService.getScriptProperties(),raw=JSON.stringify(plan);
 if(p.getProperty(lastKey)!==raw&&Utilities.newBlob(raw).getBytes().length<=8500)p.setProperty(lastKey,raw);
}
function lastPlan():Plan|undefined{
 try{return JSON.parse(PropertiesService.getScriptProperties().getProperty(lastKey)||"null")||undefined}catch{return undefined}
}
export function readRundown(){
 const sheet=PropertiesService.getScriptProperties().getProperty("FAMILY_RUNDOWN_SHEET_ID")?.trim();
 if(!sheet)return {at:0,plan:null,reason:"read"};
 const cache=CacheService.getScriptCache(),key="v41.rundown."+sheet;
 const cached=cache.get(key);
 if(cached)return JSON.parse(cached);
 try{
  const result=Sheets.Spreadsheets.Values.batchGet(sheet,{
   ranges:["'Rundown｜執行整理'!A3:I","'Activity Checklist｜現場確認'!A5:N"],
   valueRenderOption:"FORMATTED_VALUE"
  });
  const activities=keyed(result.valueRanges[0].values,{0:"活動ID",2:"預計開始",3:"預計結束",4:"活動／橋段",8:"提前準備／提醒",6:"原表活動安排",7:"現場分工"});
  const tasks=keyed(result.valueRanges[1].values,{0:"項目ID",1:"活動ID",4:"操作類型",5:"確認項目／工作提醒",12:"完成判準／工作內容",13:"異常處理／備案"});
  if(activities.size!==seed.activities.length||tasks.size!==seed.tasks.length)throw Error("count");
  const plan=schedule(activities);
  const data={plan,
   at:Date.now(),
   activities:Object.fromEntries(seed.activities.map(a=>{
    const row=activities.get(a.id);
    if(!row)throw Error("activity");
    return [a.id,{description:row[6]||"",people:row[7]||""}]
   })),
   tasks:Object.fromEntries(seed.tasks.map(t=>{
    const row=tasks.get(t.id);
    if(!row||row[1]!==t.activity||row[4]!==t.type||!row[5])throw Error("task");
    return [t.id,{name:row[5],criteria:row[12]||"",fallback:row[13]||""}]
   }))
  };
  try{remember(plan)}catch{}
  try{cache.put(key,JSON.stringify(data),30)}catch{}
  return data
 }catch(e){
  const failed={at:0,plan:lastPlan()||null,reason:e instanceof Error&&["count","header","duplicate","activity","task","time"].includes(e.message)?"shape":"read"};
  if(typeof Sheets!=="undefined")try{cache.put(key,JSON.stringify(failed),10)}catch{}
  return failed
 }
}
