import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
function worker(){
  const listeners:Record<string,(event:any)=>void>={},shown:any[]=[],opened:string[]=[];
  const self={location:{origin:'https://isolated.example.test'},registration:{showNotification:async(title:string,options:unknown)=>{shown.push({title,options});}},
    clients:{matchAll:async()=>[],openWindow:async(url:string)=>{opened.push(url);}},addEventListener:(type:string,fn:any)=>{listeners[type]=fn;}};
  runInNewContext(readFileSync('src/client/push-sw.js','utf8'),{self,URL,Date,Number,String});
  const run=async(name:string,payload:any)=>{let done=Promise.resolve();listeners[name]({...payload,waitUntil:(p:Promise<void>)=>{done=p;}});await done;};return {shown,opened,run,self};
}
test('service worker: push event displays a visible, deduplicated notification without a webpage',async()=>{
  const w=worker(),id='a'.repeat(64),payload={id,runId:'run',body:'測試通知',expiresAt:Date.now()+60000,url:'https://evil.test'};
  await w.run('push',{data:{json:()=>payload}});assert.equal(w.shown.length,1);assert.equal(w.shown[0].options.tag,'family-run-'+id);
  assert.equal(w.shown[0].options.data.url,'/#push='+id);assert.equal(w.shown[0].options.renotify,false);
});
test('service worker: delayed or malformed payload never repeats stale instructions',async()=>{
  const w=worker();await w.run('push',{data:{json:()=>({id:'a'.repeat(64),runId:'run',body:'STALE DETAILS',expiresAt:0})}});
  await w.run('push',{data:{json:()=>{throw new Error('bad');}}});assert.equal(w.shown.length,2);
  assert.ok(w.shown.every(n=>!n.options.body.includes('STALE')));
});
test('service worker: notification click cannot navigate to an arbitrary external URL',async()=>{
  const w=worker();await w.run('notificationclick',{notification:{close(){},data:{id:'bad',url:'https://evil.test'}}});
  assert.equal(w.opened[0],'https://isolated.example.test/');
  await w.run('notificationclick',{notification:{close(){},data:{id:'b'.repeat(64)}}});
  assert.equal(w.opened[1],'https://isolated.example.test/#push='+'b'.repeat(64));
});
