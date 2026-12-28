import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {OAuth2Client} from 'google-auth-library';
import {Store} from '../src/server/store.js';
import {createApp} from '../src/server/app.js';

test('isolated device login: permissions, sessions, OAuth binding and throttling',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'family-device-')),store=new Store(dir,'training');
  const origin='http://localhost:4328';
  process.env.GOOGLE_CLIENT_ID='test-only';
  process.env.GOOGLE_CLIENT_SECRET='test-only';
  const server=createApp(store,origin).listen(0,'127.0.0.1');
  await new Promise<void>(resolve=>server.once('listening',resolve));
  const addr=server.address();assert(addr&&typeof addr!=='string');
  const base='http://127.0.0.1:'+addr.port;
  function post(path:string,data:object,s?:ReturnType<Store['session']>){
    return fetch(base+'/api/'+path,{method:'POST',headers:{origin,'x-family-request':'1','content-type':'application/json',cookie:'family_session='+s?.value,'x-csrf-token':s?.csrf||''},body:JSON.stringify(data)});
  }
  try{
    const staff=store.session('黃囍','training'),owner=store.session('小綠','training');
    const req={action:'rotate',name:'小綠'};
    assert.equal((await post('access',req,staff)).status,403);
    const {code}=await (await post('access',req,owner)).json();
    assert.match(code,/^[a-f0-9]{24}$/);
    assert(!JSON.stringify(store.snapshot('小綠')).includes(code));
    const login=await post('auth/personal',{code,remember:true});
    const key=login.headers.get('set-cookie')!.split(';')[0].split('=')[1];
    assert.equal(store.authenticate(key).person.name,'小綠');
    assert.equal((await post('access',{...req,action:'others'},owner)).status,200);
    assert.throws(()=>store.authenticate(key));
    assert.equal(store.authenticate(staff.value).person.name,'黃囍');
    assert.equal((await post('auth/personal',{code})).status,200);
    assert.equal((await post('access',{...req,action:'remove'},owner)).status,200);
    assert.equal((await post('auth/personal',{code})).status,401);
    t.mock.method(OAuth2Client.prototype,'getToken',async()=>({tokens:{id_token:'fixture'}}));
    t.mock.method(OAuth2Client.prototype,'verifyIdToken',async({audience}:{audience:string})=>{
      assert.equal(audience,'test-only');
      return {getPayload:()=>({sub:'fixture-user',email_verified:true,email:'test@example.invalid'})};
    });
    async function google(session?:typeof owner){
      const cookie=session?'family_session='+session.value:'';
      const first=await fetch(base+'/api/auth/google?remember=1'+(session?'&link=1':''),{redirect:'manual',headers:{cookie}});
      const state=new URL(first.headers.get('location')!).searchParams.get('state');
      const callback=()=>fetch(base+'/api/auth/google/callback?code=test&state='+state,{redirect:'manual',headers:{cookie:first.headers.get('set-cookie')!.split(';')[0]+'; '+cookie}});
      const result=await callback();
      assert.match((await callback()).headers.get('location')!,/authError/);
      return result;
    }
    assert.match((await google()).headers.get('location')!,/authError/);
    assert.equal((await google(owner)).headers.get('location'),'/');
    assert.match((await google(staff)).headers.get('location')!,/authError/);
    const g=await google(),user=store.authenticate(g.headers.get('set-cookie')!.split(';')[0].split('=')[1]);
    assert.equal(user.person.name,'小綠');assert(user.expires>Date.now()+29*86400000);
    for(let i=0;i<7;i++)assert.equal((await post('auth/personal',{code})).status,401);
    assert.equal((await post('auth/personal',{code})).status,429);
  }finally{server.closeAllConnections();server.close();store.close();rmSync(dir,{recursive:true,force:true});}
});
