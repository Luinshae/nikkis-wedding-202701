// 工作單位：每一件都能打勾。畫面、伺服器和示範檔共用這一份規則。
// 各做各的工作 → 每人一個勾；一起做同一件事 → 一人勾就算完成。
import type { ExtraTask, Person, Result, Seed, State, Task } from './model.js';
import { resolved } from './rules.js';
export interface Unit { key: string; t: Task|ExtraTask; names: string[]; who: string[]; title: string; done: Partial<Result>|null }
const XP:Record<string,string>={"P02-R01":"曉萍梳化（個人行程）","L01-C03":"配合核對二樓桌牌與帶位區","L01-R01":"與饅頭、承偉在二樓迎賓及帶位","L02-C01":"協助確認主要賓客入座","L03-C01":"配合確認安全的寶寶交接方式","L03-R02":"新人進場後，把饅頭交給新人","L07-R02":"配合家人確認饅頭抓周前的狀況","L08-C02":"與家人確認饅頭適合開始抓周","L08-R01":"配合家人陪伴饅頭抓周","L09-R01":"逐桌敬酒時陪顧饅頭","T01-R01":"帶饅頭回家"};
const LABELS:Record<string,Record<string,string>>={
 "L07-R01":{"小綠":"播放用餐背景音樂","資頤":"發放四份工作餐"},
 "L07-R02":{"小綠":"準備抓周轉播與流程","靖翔":"準備抓周區與道具","黃囍":"準備抓周攝影鏡位","KOKO":"準備抓周解說","姵吟":"配合家人確認饅頭狀況","啓瑋":"配合家人確認饅頭狀況","曉萍":"配合家人確認饅頭狀況"},
 "L08-R01":{"小綠":"即時轉播與流程控制","黃囍":"拍攝並記錄抓周結果","KOKO":"抓周解說","姵吟":"配合家人陪伴饅頭抓周","啓瑋":"配合家人陪伴饅頭抓周","曉萍":"配合家人陪伴饅頭抓周"},
 "L09-R01":{"小綠":"敬酒流程及背景音樂","姵吟":"逐桌敬酒、拍照","啓瑋":"逐桌敬酒、拍照","黃囍":"逐桌拍照","曉萍":"逐桌敬酒時陪顧饅頭"},
 "T01-R01":{"曉萍":"帶饅頭回家","小綠":"保留晚宴影音設備","靖翔":"整理午宴物資","婕儀":"整理午宴物資","Hu":"依原安排補妝"},
 "T02-R01":{"姵吟":"依原安排補拍婚紗照","啓瑋":"依原安排補拍婚紗照","黃囍":"補拍婚紗照","小綠":"接收抓周素材、試播及休息"},
 "T03-R01":{"姵吟":"晚宴換妝及換禮服","啓瑋":"晚宴換妝及換禮服","黃囍":"依原安排用餐","小綠":"準備晚宴素材"}
 };
const TOGETHER:Record<string,string[]>={"L07-R02":["曉萍","姵吟","啓瑋"],"L08-R01":["曉萍","姵吟","啓瑋"]};
const COUPLE=["姵吟","啓瑋"];
const COUPLE_LABELS:Record<string,string>={"L01-R01":"迎賓","L03-R02":"進場後，從曉萍手上接過饅頭"};
// 不參加的時段：這些時段不會排工作給他
const AWAY:Record<string,string[]>={"承偉":["晚宴","撤場"]};
export const isExtra=(t:Task|ExtraTask):t is ExtraTask=>t.id.startsWith("NEW-");
export const extraDone=(t:ExtraTask)=>t.completionMode==="individual"?t.assignees.length>0&&t.assignees.every(n=>!!t.responses?.[n]):!!t.sharedResult;
export function namesIn(people:Person[],s:string){return people.filter(p=>!p.disabled&&(s.includes(p.name)||p.kind==="couple"&&s.includes("新人")||p.kind!=="couple"&&s.includes("所有幫手")||p.role.startsWith("機動")&&s.includes("機動組"))).map(p=>p.name);}
export function here(data:Seed,name:string,activity:string){return !(AWAY[name]||[]).includes(data.activities.find(a=>a.id===activity)?.phase||"");}
function dutyFor(data:Seed,people:Person[],t:Task,name:string){for(const part of (data.activities.find(a=>a.id===t.activity)?.people||"").split("；")){const i=part.indexOf("：");if(i>0&&namesIn(people,part.slice(0,i)).includes(name))return part.slice(i+1);}return "";}
const labelFor=(t:Task,name:string)=>LABELS[t.id]?.[name]||(name==="曉萍"?XP[t.id]:"")||"";
export function unitsOf(data:Seed,s:State,t:Task|ExtraTask):Unit[]{
  if(isExtra(t))return t.completionMode==="individual"
    ?t.assignees.map(n=>({key:t.id+"@"+n,t,names:[n],who:[n],title:t.name,done:t.responses?.[n]||null}))
    :[{key:t.id,t,names:t.assignees,who:t.assignees,title:t.name,done:t.sharedResult}];
  const done=s.unitDone||{},on=namesIn(s.people,t.owner||"").filter(n=>here(data,n,t.activity));
  if(t.type==="勾選"){
    const names=s.overrides[t.id]?[s.overrides[t.id]]:[...new Set([t.reporter,...on])].filter(Boolean);
    return [{key:t.id,t,names,who:[names[0]],title:t.name,done:resolved(s,t)?done[t.id]||{}:null}];
  }
  let left=on;const groups:string[][]=[];
  for(const team of [TOGETHER[t.id]||[],COUPLE]){const g=team.filter(n=>left.includes(n));if(g.length>1){groups.push(g);left=left.filter(n=>!g.includes(n));}}
  left.forEach(n=>groups.push([n]));
  return groups.map(g=>({key:t.id+"@"+g[0],t,names:g,who:g,title:(g[0]==="姵吟"&&COUPLE_LABELS[t.id])||labelFor(t,g[0])||(groups.length>1&&dutyFor(data,s.people,t,g[0]))||t.name,done:done[t.id+"@"+g[0]]||null}));
}
export const canTick=(p:Person,u:Unit)=>!!p.admin||u.names.includes(p.name);

// Only independent preparation work. Never include gates or combined on-site duties.
const earlyKeys=new Set(["P03-R01@啓瑋","T03-R01@小綠","T05-C02",
 "L07-R02@靖翔","L07-R02@黃囍","L07-R02@KOKO","L07-R02@小綠"]);
export function earlyAllowed(u:Unit){
 return !isExtra(u.t)&&u.t.gate==="不阻擋"&&earlyKeys.has(u.key);
}
