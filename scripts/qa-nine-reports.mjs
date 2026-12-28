import {Store} from '../src/server/store.ts';
import {createApp} from '../src/server/app.ts';
import {PushService} from '../src/server/push.ts';
import {generateVAPIDKeys} from 'web-push';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {once} from 'node:events';
mkdirSync('test-results',{recursive:true});
const store=new Store(mkdtempSync('test-results/nine-'),'training');
const origin='http://127.0.0.1:4323';
const push=new PushService(store,{...generateVAPIDKeys(),origin,subject:'mailto:test@example.com',isolated:true},async()=>{throw Error('no external push')});
const server=createApp(store,origin,{push}).listen(4323,'127.0.0.1');
try{
await once(server,'listening');
const people=store.read().people.map(p=>p.name);assert.equal(people.length,9);
const headers=people.map(name=>{const s=store.session(name,'training');return {Cookie:'family_session='+s.value,Origin:origin,'X-Family-Request':'1','X-CSRF-Token':s.csrf,'Content-Type':'application/json'}});
const results=[];
for(let i=0;i<5;i++){
 store.command('小綠',{id:randomUUID(),type:'extra.create',target:'',expected:{},data:{name:'九人回報 '+i,assignees:people,completionMode:'individual'}});
 const t=store.read().extra.at(-1);
 const requests=people.map(who=>({id:randomUUID(),type:'extra.report',target:t.id,expected:{['extra:'+t.id]:store.read().versions['extra:'+t.id],['extra:'+t.id+':'+who]:0},data:{who,done:true}}));
 const start=performance.now();
 const batch=await Promise.allSettled(requests.map(async(c,j)=>{
 const r=await fetch(origin+'/api/commands',{method:'POST',headers:headers[j],body:JSON.stringify(c)});assert.equal(r.status,200);await r.json();
 const snapshot=await (await fetch(origin+'/api/state',{headers:headers[j]})).json();
 assert.ok(snapshot.state.extra.find(x=>x.id===t.id).responses[people[j]]);
 }));
 for(const r of batch)if(r.status==='rejected')throw r.reason;
 assert.deepEqual(Object.keys(store.read().extra.at(-1).responses).sort(),[...people].sort());
 results.push(Math.round(performance.now()-start));
}
console.log(results);writeFileSync('test-results/nine-reports.json',JSON.stringify({localOnly:true,batchMs:results,people:9,rounds:5}));
}finally{server.closeAllConnections();server.close();store.close()}
