import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Store } from '../src/server/store.js';
import { createApp } from '../src/server/app.js';
import type { AddressInfo } from 'node:net';
mkdirSync('test-results',{recursive:true});
test('HTTP: authentication, CSRF, session persistence, privacy, commands, SSE and uploads',async()=>{
  const directory=mkdtempSync(resolve('test-results/http-')),store=new Store(directory,'training');
  const origin='http://localhost:4999',app=createApp(store,origin),server=app.listen(0,'127.0.0.1');
  await new Promise<void>(r=>server.once('listening',r));const base='http://127.0.0.1:'+(server.address() as AddressInfo).port;
  async function user(name:string){const login=await fetch(base+'/api/auth/training',{method:'POST',headers:{Origin:origin,'X-Family-Request':'1','Content-Type':'application/json'},body:JSON.stringify({name})});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie')!.split(';')[0],session=await(await fetch(base+'/api/session',{headers:{Cookie:cookie}})).json();return {Cookie:cookie,Origin:origin,'X-Family-Request':'1','X-CSRF-Token':session.csrf,'Content-Type':'application/json'};}
  try{
    assert.equal((await fetch(base+'/api/state')).status,401);
    const admin=await user('小綠'),staff=await user('黃囍');
    assert.equal((await fetch(base+'/api/commands',{method:'POST',headers:{Cookie:admin.Cookie,'Content-Type':'application/json'},body:'{}'})).status,403);
    const view=await(await fetch(base+'/api/state',{headers:staff})).json();assert.ok(view.state.guests.length>0);assert.deepEqual(view.state.logs,[]);
    assert.equal((await fetch(base+'/api/invites',{headers:staff})).status,403);
    assert.equal((await fetch(base+'/api/commands',{method:'POST',headers:staff,body:JSON.stringify({id:randomUUID(),type:'activity.hold',target:'L07',data:{hold:true},expected:{schedule:0}})})).status,403);
    const controller=new AbortController(),events=await fetch(base+'/api/events',{headers:staff,signal:controller.signal});assert.match(events.headers.get('content-type')!,/^text\/event-stream/);const reader=events.body!.getReader();const first=await reader.read();assert.match(new TextDecoder().decode(first.value),/event: revision/);
    const changed=await fetch(base+'/api/commands',{method:'POST',headers:admin,body:JSON.stringify({id:randomUUID(),type:'activity.hold',target:'L07',data:{hold:true},expected:{schedule:0}})});assert.equal(changed.status,200);
    const update=await reader.read();assert.match(new TextDecoder().decode(update.value),/data: 1/);controller.abort();
    const invite=await(await fetch(base+'/api/invites',{method:'POST',headers:admin,body:JSON.stringify({name:'靖翔'})})).json();assert.match(invite.qr,/^data:image\/png;base64,/);
    const upload=await fetch(base+'/api/resources/A04/file',{method:'PUT',headers:{...admin,'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent('流程.txt'),'X-File-Type':'text/plain','X-Expected-Version':'0'},body:'測試附件'});assert.equal(upload.status,200);
    assert.equal((await fetch(base+'/api/resources/A04/file')).status,401);assert.equal(await(await fetch(base+'/api/resources/A04/file',{headers:staff})).text(),'測試附件');
    const bad=await fetch(base+'/api/resources/A04/file',{method:'PUT',headers:{...admin,'Content-Type':'application/octet-stream','X-File-Name':'unsafe.html','X-Expected-Version':'1'},body:'<script>alert(1)</script>'});assert.equal(bad.status,422);
    assert.equal((await fetch(base+'/api/auth/google')).status,503);
    const response=await fetch(base+'/');assert.ok(response.headers.get('content-security-policy')?.includes("script-src 'self'"));
    await fetch(base+'/api/auth/logout',{method:'POST',headers:admin,body:'{}'});assert.equal((await fetch(base+'/api/state',{headers:admin})).status,401);
  }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));store.close();rmSync(directory,{recursive:true,force:true});}
});

test('production HTTP exposes no role switch or demo data and uses secure invitation sessions',async()=>{
  const directory=mkdtempSync(resolve('test-results/production-')),store=new Store(directory,'production'),origin='https://event.example.test';
  const app=createApp(store,origin),server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));const base='http://127.0.0.1:'+(server.address() as AddressInfo).port;
  try{
    const config=await(await fetch(base+'/api/config')).json();assert.deepEqual(config.people,[]);assert.equal(config.mode,'production');assert.equal((await fetch(base+'/reference')).status,404);
    const headers={Origin:origin,'X-Family-Request':'1','Content-Type':'application/json'};
    assert.equal((await fetch(base+'/api/auth/training',{method:'POST',headers,body:JSON.stringify({name:'小綠'})})).status,404);
    const invitation=store.invite('小綠','小綠'),login=await fetch(base+'/api/auth/invite',{method:'POST',headers,body:JSON.stringify({code:invitation.value})});assert.equal(login.status,200);assert.match(login.headers.get('set-cookie')!,/HttpOnly; Secure; SameSite=Lax/);
    const cookie=login.headers.get('set-cookie')!.split(';')[0],view=await(await fetch(base+'/api/state',{headers:{Cookie:cookie}})).json();for(const key of ['guests','messages','issues','tables','completed'])assert.equal(view.state[key].length,0);
    assert.equal((await fetch(base+'/api/auth/invite',{method:'POST',headers,body:JSON.stringify({code:invitation.value})})).status,401);
  }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));store.close();rmSync(directory,{recursive:true,force:true});}
});
