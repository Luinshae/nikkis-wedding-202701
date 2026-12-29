import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { runtime } from "./runtime.mjs";
import { seed } from "../../src/gas/seed.js";
function fixture() {
  const dir = mkdtempSync(resolve("test-results/gas-")),
    rt = runtime(dir);
  rt.setup();
  const link = rt.ownerInvite(),
    token = "a".repeat(64);
  assert.equal(
    rt.call({
      path: "/api/auth/invite",
      method: "POST",
      body: { code: link.split("#invite=")[1], credential: token },
    }).ok,
    true,
  );
  return {
    rt,
    token,
    close: () => rmSync(dir, { recursive: true, force: true }),
    api(
      path: string,
      body?: unknown,
      credential = token,
      method = body === undefined ? "GET" : "POST",
    ) {
      return rt.call({ path, method, token: credential, body });
    },
  };
}
test("GAS editor uses a pinned production URL instead of its development deployment", () => {
  const dir = mkdtempSync(resolve("test-results/gas-url-"));
  try {
    const rt = runtime(dir, { url: "https://script.google.com/macros/s/HEAD/dev" });
    rt.setup();
    assert.throws(() => rt.ownerInvite(), /請先完成/);
    rt.properties.setProperty("FAMILY_WEB_APP_URL", "https://script.google.com/macros/s/PRODUCTION/exec");
    assert.match(rt.ownerInvite(), /^https:\/\/script.google.com\/macros\/s\/PRODUCTION\/exec#invite=/);
    rt.properties.setProperty("FAMILY_WEB_APP_URL", "https://example.com/exec");
    assert.throws(() => rt.ownerInvite(), /正式部署網址設定不正確/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
function command(
  f: ReturnType<typeof fixture>,
  type: string,
  target = "",
  data = {},
) {
  return {
    id: randomUUID(),
    type,
    target,
    data,
    expected: { ...f.rt.head().state.versions },
  };
}
test("GAS anonymous entry reveals no people/data; all privileged RPC routes authenticate", () => {
  const f = fixture();
  try {
    assert.deepEqual(f.rt.call({ path: "/api/config" }).result.people, []);
    for (const path of [
      "/api/state",
      "/api/bootstrap",
      "/api/invites",
      "/api/export",
      "/api/commands",
      "/api/files/meta",
    ])
      assert.equal(f.rt.call({ path }).status, 401);
    assert.equal(f.api("/api/auth/google").status, 404);
    assert.equal(f.api("/api/auth/training", { name: "小綠" }).status, 404);
    assert.equal(f.api("/anything").status, 404);
    const s = f.api("/api/state").result.state;
    for (const k of ["guests", "messages", "completed", "issues", "tables"])
      assert.equal(s[k].length, 0);
  } finally {
    f.close();
  }
});
test("GAS bootstrap combines session and role-filtered state without widening access", () => {
  const f = fixture();
  try {
    const invitation = f.api('/api/invites', {name:'黃囍'}).result;
    const credential = 'b'.repeat(64);
    const reply = f.rt.call({path:'/api/auth/invite',method:'POST',body:{code:invitation.value,credential}});
    assert.equal(reply.result.bootstrap.session.person, '黃囍');
    assert.equal(!!reply.result.bootstrap.snapshot.person.admin, false);
    assert.deepEqual(reply.result.bootstrap.snapshot.state.guests, []);
    const reloaded = f.api('/api/bootstrap',undefined,credential).result;
    assert.equal(reloaded.session.person, '黃囍');
    assert.deepEqual(reloaded.snapshot.state.guests, []);
    f.api('/api/invites/revoke',{name:'黃囍'});
    assert.equal(f.api('/api/bootstrap',undefined,credential).status,401);
  } finally { f.close(); }
});
test("GAS command snapshots reflect committed state and preserve private role filtering on retries", () => {
  const f=fixture();
  try {
    const inv=f.api('/api/invites',{name:'黃囍'}).result,credential='c'.repeat(64);
    f.rt.call({path:'/api/auth/invite',method:'POST',body:{code:inv.value,credential}});
    f.api('/api/commands',command(f,'message.send','',{text:'僅主辦人與新人可見',audience:['姵吟']}));
    const c=command(f,'message.send','',{text:'攝影回報'}),request={path:'/api/commands',method:'POST',token:credential,body:c,withSnapshot:true};
    const reply=f.rt.call(request);assert.equal(reply.ok,true);
    const snap=reply.result.snapshot;
    assert.equal(snap.state.revision,reply.result.revision);
    assert.equal(snap.person.name,'黃囍');assert.deepEqual(snap.state.guests,[]);assert.deepEqual(snap.state.logs,[]);
    assert.ok(snap.state.messages.some((m:any)=>m.text==='攝影回報'));
    assert.ok(!snap.state.messages.some((m:any)=>m.text==='僅主辦人與新人可見'));
    const retry=f.rt.call(request);assert.equal(retry.result.duplicate,true);
    assert.equal(retry.result.snapshot.state.messages.filter((m:any)=>m.text==='攝影回報').length,1);
    f.api('/api/invites/revoke',{name:'黃囍'});assert.equal(f.rt.call(request).status,401);
  } finally { f.close(); }
});
test("GAS invitation redemption is retryable only for the same device claim", () => {
  const f = fixture();
  try {
    const inv = f.api("/api/invites", { name: "黃囍" }).result,
      body = { code: inv.value, credential: "b".repeat(64) };
    assert.equal(
      f.rt.call({ path: "/api/auth/invite", method: "POST", body }).ok,
      true,
    );
    assert.equal(
      f.rt.call({ path: "/api/auth/invite", method: "POST", body }).ok,
      true,
    );
    assert.equal(
      f.rt.call({
        path: "/api/auth/invite",
        method: "POST",
        body: { ...body, credential: "c".repeat(64) },
      }).status,
      401,
    );
    const state = f.api("/api/state", undefined, body.credential).result;
    assert.deepEqual(state.state.guests, []);
    assert.equal(f.api("/api/invites", undefined, body.credential).status, 403);
    f.api("/api/invites/revoke", { name: "黃囍" });
    assert.equal(
      f.api("/api/poll", { revision: state.state.revision }, body.credential)
        .status,
      401,
    );
  } finally {
    f.close();
  }
});
test("GAS login burst writes no Drive snapshots; durable claims survive restart and compact with business writes", () => {
  const f = fixture();
  try {
    const people = f.rt.head().state.people.filter((p: any) => p.name !== '小綠');
    const invites = people.map((p: any) => f.api('/api/invites',{name:p.name}).result);
    const files = Object.keys(f.rt.disk.files).length;
    const before = f.rt.head().state.revision;
    const credentials = invites.map((_: any,i: number) => (i+1).toString(16).repeat(64));
    for (let i=0;i<invites.length;i++) {
      assert.equal(f.rt.call({path:'/api/auth/invite',method:'POST',body:{code:invites[i].value,credential:credentials[i]}}).ok,true);
    }
    assert.equal(Object.keys(f.rt.disk.files).length,files);
    assert.equal(f.rt.head().state.revision,before+people.length);
    assert.ok(Buffer.byteLength(f.rt.properties.getProperty('FAMILY_HEAD'))<=8000);
    const restarted = runtime(f.rt.directory);
    for(let i=0;i<invites.length;i++)
      assert.equal(restarted.call({path:'/api/bootstrap',token:credentials[i]}).result.session.person,people[i].name);
    const logIds = f.rt.head().state.logs.filter((l: any)=>l.type==='auth.invite').map((l: any)=>l.id);
    assert.equal(f.api('/api/commands',command(f,'message.send','',{text:'compact journal'})).ok,true);
    assert.equal(f.rt.properties.getProperty('FAMILY_HEAD').startsWith('{'),false);
    assert.deepEqual(f.rt.head().state.logs.filter((l: any)=>l.type==='auth.invite').map((l: any)=>l.id),logIds);
    for (const credential of credentials) assert.equal(f.api('/api/session',undefined,credential).ok,true);
  } finally {f.close();}
});
test("GAS login commit failures and lost acknowledgements keep single-use invitation and exactly one audit", () => {
  const f=fixture();
  try {
    const inv=f.api('/api/invites',{name:'黃囍'}).result;
    const body={code:inv.value,credential:'b'.repeat(64)};
    const redeem=()=>f.rt.call({path:'/api/auth/invite',method:'POST',body});
    const before=f.rt.properties.getProperty('FAMILY_HEAD');
    f.rt.injectCommitFailure();
    assert.equal(redeem().status,503);
    assert.equal(f.rt.properties.getProperty('FAMILY_HEAD'),before);
    assert.equal(f.api('/api/session',undefined,body.credential).status,401);
    f.rt.injectLostCommitReply();
    assert.equal(redeem().status,503);
    f.rt.clearCache();
    assert.equal(redeem().ok,true);
    assert.equal(f.rt.call({path:'/api/auth/invite',method:'POST',body:{...body,credential:'c'.repeat(64)}}).status,401);
    assert.equal(f.rt.head().state.logs.filter((l: any)=>l.type==='auth.invite'&&l.who==='黃囍').length,1);
    assert.equal(f.api('/api/auth/logout',{},body.credential).ok,true);
    assert.equal(redeem().status,401);
  } finally {f.close();}
});
test("GAS bounded login journal spills atomically to Drive without losing previous logins", () => {
  const f=fixture();
  try {
    const env=f.rt.head();
    const owner=env.state.people.find((p: any)=>p.name==='小綠');
    for(let i=0;i<20;i++)env.state.people.push({...owner,name:'容量測試'+i,admin:false});
    f.rt.replace(env);
    const invites=Array.from({length:20},(_,i)=>f.api('/api/invites',{name:'容量測試'+i}).result);
    const files=Object.keys(f.rt.disk.files).length;
    const credentials=invites.map((_,i)=>(i+20).toString(16).repeat(32));
    for(let i=0;i<invites.length;i++) {
      assert.equal(f.rt.call({path:'/api/auth/invite',method:'POST',body:{code:invites[i].value,credential:credentials[i]}}).ok,true);
      assert.ok(Buffer.byteLength(f.rt.properties.getProperty('FAMILY_HEAD'))<=8000);
    }
    assert.ok(Object.keys(f.rt.disk.files).length>files);
    assert.ok(Object.keys(f.rt.disk.files).length<files+20);
    f.rt.clearCache();
    for(let i=0;i<20;i++)assert.equal(f.api('/api/session',undefined,credentials[i]).result.person,'容量測試'+i);
    assert.equal(f.rt.head().state.logs.filter((l: any)=>l.type==='auth.invite'&&l.who.startsWith('容量測試')).length,20);
  } finally {f.close();}
});
test("GAS backup includes unflushed login audit and restore cannot resurrect journal credentials", () => {
  const f=fixture();
  try {
    const inv=f.api('/api/invites',{name:'黃囍'}).result,credential='b'.repeat(64);
    assert.equal(f.rt.call({path:'/api/auth/invite',method:'POST',body:{code:inv.value,credential}}).ok,true);
    assert.equal(f.rt.properties.getProperty('FAMILY_HEAD').startsWith('{'),true);
    const backup=f.rt.context.backupFamilyEvent_();
    f.rt.properties.setProperty('FAMILY_RESTORE_FOLDER',backup);
    f.rt.context.restoreFamilyEvent_();
    assert.equal(f.api('/api/session',undefined,credential).status,401);
    assert.equal(f.api('/api/session').status,401);
    assert.equal(f.rt.head().state.logs.filter((l: any)=>l.type==='auth.invite'&&l.who==='黃囍').length,1);
  } finally {f.close();}
});
test("GAS public shell avoids business initialization and contains no private seed or login data", () => {
  const dir=mkdtempSync(resolve('test-results/gas-shell-'));
  try {
    const rt=runtime(dir);
    const html=rt.context.doGet().getContent();
    assert.equal(rt.context.FamilyRuntime_,undefined);
    assert.ok(!html.includes('__FAMILY_GAS_BOOTSTRAP__'));
    assert.ok(!html.includes('<?!='));
    assert.ok(html.includes('"configured":false'));
    assert.ok(!html.includes('"sessions":'));
    assert.ok(!html.includes('"invites":'));
    // 流程內容與賓客只在登入後由伺服器提供
    for(const a of seed.activities)if(a.description.length>12)assert.ok(!html.includes(a.description),a.id);
    assert.ok(!html.includes('"guests":[{'));
  } finally {rmSync(dir,{recursive:true,force:true});}
});
test("GAS failed snapshot commit preserves prior data and retry writes one command", () => {
  const f = fixture();
  try {
    const c = command(f, "message.send", "", { text: "atomic command" }),
      before = f.rt.properties.getProperty("FAMILY_HEAD");
    f.rt.injectCommitFailure();
    assert.equal(f.api("/api/commands", c).status, 503);
    assert.equal(f.rt.properties.getProperty("FAMILY_HEAD"), before);
    assert.equal(f.api("/api/commands/" + c.id).status, 404);
    assert.equal(f.api("/api/commands", c).ok, true);
    assert.equal(f.api("/api/commands", c).result.duplicate, true);
    f.rt.clearCache();
    assert.equal(
      f
        .api("/api/state")
        .result.state.messages.filter((m: any) => m.text === "atomic command")
        .length,
      1,
    );
    assert.equal(f.api("/api/commands/" + c.id).result.confirmed, true);
  } finally {
    f.close();
  }
});
test("GAS busy writer fails safely without publishing partial state", () => {
  const f = fixture();
  try {
    f.rt.lock();
    assert.equal(
      f.api("/api/commands", command(f, "message.send", "", { text: "busy" }))
        .code,
      "BUSY",
    );
    f.rt.unlock();
    assert.equal(f.rt.head().state.messages.length, 0);
  } finally {
    f.close();
  }
});
test("GAS uploads started with legacy chunk sizes remain resumable after an update", () => {
  const f=fixture();
  try {
    const id=randomUUID(),bytes=Buffer.alloc(300000,101),begin={id,resource:'A04',name:'legacy.txt',type:'text/plain',size:bytes.length,expected:0};
    assert.equal(f.api('/api/uploads/begin',begin).ok,true);
    const env=f.rt.head();delete env.uploads[id].chunkSize;f.rt.replace(env);
    assert.equal(f.api('/api/uploads/begin',begin).result.chunkSize,262144);
    assert.equal(f.api('/api/uploads/chunk',{id,index:0,base64:bytes.toString('base64')}).status,422);
    for(let index=0;index<2;index++)assert.equal(f.api('/api/uploads/chunk',{id,index,base64:bytes.subarray(index*262144,(index+1)*262144).toString('base64')}).ok,true);
    assert.equal(f.api('/api/uploads/commit',{id}).ok,true);
    const parts=[0,1].map(index=>Buffer.from(f.api('/api/files/chunk',{resource:'A04',file:id,index}).result.base64,'base64'));
    assert.deepEqual(Buffer.concat(parts),bytes);
  } finally { f.close(); }
});
test("GAS private attachments support chunk retries, download, and version conflicts", () => {
  const f = fixture();
  try {
    const id = randomUUID(),
      bytes = Buffer.alloc(1048676, 97),
      begin = {
        id,
        resource: "A04",
        name: "流程.txt",
        type: "text/plain",
        size: bytes.length,
        expected: 0,
      };
    const started = f.api("/api/uploads/begin", begin);
    assert.equal(started.ok, true);
    const chunkSize = started.result.chunkSize;
    assert.equal(chunkSize, 1048576);
    assert.equal(
      f.api("/api/uploads/chunk", {
        id,
        index: 0,
        base64: bytes.subarray(0, chunkSize).toString("base64"),
      }).ok,
      true,
    );
    assert.equal(f.api("/api/uploads/commit", { id }).status, 422);
    for (let i = 0; i < 2; i++)
      assert.equal(
        f.api("/api/uploads/chunk", {
          id,
          index: i,
          base64: bytes
            .subarray(i * chunkSize, (i + 1) * chunkSize)
            .toString("base64"),
        }).ok,
        true,
      );
    assert.equal(f.api("/api/uploads/commit", { id }).ok, true);
    assert.equal(f.api("/api/uploads/commit", { id }).result.duplicate, true);
    const m = f.api("/api/files/meta", { resource: "A04" }).result;
    assert.equal(m.chunks, 2);
    const result = Buffer.concat(
      Array.from({ length: 2 }, (_, index) =>
        Buffer.from(
          f.api("/api/files/chunk", { resource: "A04", file: id, index }).result
            .base64,
          "base64",
        ),
      ),
    );
    assert.deepEqual(result, bytes);
    assert.equal(
      f.api("/api/uploads/begin", { ...begin, id: randomUUID() }).status,
      409,
    );
    assert.equal(
      f.rt.call({
        path: "/api/files/chunk",
        method: "POST",
        body: { resource: "A04", file: id, index: 0 },
      }).status,
      401,
    );
    assert.equal(
      f.api("/api/uploads/begin", {
        ...begin,
        id: randomUUID(),
        name: "unsafe.html",
        expected: 1,
      }).status,
      422,
    );
  } finally {
    f.close();
  }
});
test("GAS backup restore preserves records and file bytes but invalidates every session", () => {
  const f = fixture();
  try {
    const id = randomUUID(),
      base64 = Buffer.from("私人附件").toString("base64");
    f.api("/api/uploads/begin", {
      id,
      resource: "A04",
      name: "備援.txt",
      type: "text/plain",
      size: Buffer.from(base64, "base64").length,
      expected: 0,
    });
    f.api("/api/uploads/chunk", { id, index: 0, base64 });
    f.api("/api/uploads/commit", { id });
    f.api(
      "/api/commands",
      command(f, "message.send", "", { text: "backup message" }),
    );
    const backup = f.rt.context.backupFamilyEvent_();
    f.api(
      "/api/commands",
      command(f, "message.send", "", { text: "after backup" }),
    );
    f.rt.properties.setProperty("FAMILY_RESTORE_FOLDER", backup);
    assert.equal(f.rt.context.restoreFamilyEvent_().ok, true);
    assert.equal(f.api("/api/session").status, 401);
    const e = f.rt.head();
    assert.equal(
      e.state.messages.some((m: any) => m.text === "backup message"),
      true,
    );
    assert.equal(
      e.state.messages.some((m: any) => m.text === "after backup"),
      false,
    );
    assert.equal(e.files[id].chunks.length, 1);
    assert.deepEqual(e.sessions, {});
    assert.deepEqual(e.invites, {});
  } finally {
    f.close();
  }
});
test("GAS deploy artifact uses owner execution with private implementation helpers", () => {
  const manifest = JSON.parse(readFileSync("gas-dist/appsscript.json", "utf8"));
  assert.deepEqual(manifest.webapp, {
    access: "ANYONE_ANONYMOUS",
    executeAs: "USER_DEPLOYING",
  });
  assert.deepEqual(manifest.oauthScopes, [
    "https://www.googleapis.com/auth/drive",
    "https://www.googleapis.com/auth/userinfo.email",
  ]);
  const code = readFileSync("gas-dist/Code.gs", "utf8");
  assert.match(code, /function setupFamilyEvent_\(/);
  assert.match(code, /function createOwnerInvite_\(/);
  assert.equal(/\brequire\(|node:crypto|node:fs|node:sqlite/.test(code), false);
  const client = readFileSync("gas-dist/Index.html", "utf8");
  assert.equal(client.includes("navigator.serviceWorker.register"), false);
  assert.match(client, /google\.script\.run/);
});
test("GAS editor maintenance rejects anonymous, other Google users and mismatched execution identity", () => {
  for (const options of [
    {},
    { activeEmail: "someone@example.com" },
    { activeEmail: "owner@example.invalid", effectiveEmail: "someone@example.com" },
    { activeEmail: "owner@example.invalid" },
  ]) {
    const dir = mkdtempSync(resolve("test-results/gas-owner-"));
    try {
      const rt = runtime(dir, options);
      assert.throws(() => rt.context.setupFamilyEvent(), /僅限指定主辦人/);
      rt.properties.setProperty("FAMILY_OWNER_EMAIL","owner@example.invalid");
      if (options.activeEmail === "owner@example.invalid" && !options.effectiveEmail) {
        rt.context.setupFamilyEvent();
        assert.ok(rt.properties.getProperty("FAMILY_HEAD"));
        assert.match(rt.context.createOwnerInvite(), /#invite=/);
      } else {
        for (const fn of ["setupFamilyEvent", "createOwnerInvite", "backupFamilyEvent", "restoreFamilyEvent", "compactFamilyStorage"])
          assert.throws(() => rt.context[fn](), /僅限指定主辦人/);
        assert.equal(rt.properties.getProperty("FAMILY_HEAD"), null);
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});

test("GAS production notices preserve legacy data, enforce audience and keep training and push off",()=>{
 const f=fixture();
 try{
  assert.equal(f.rt.head().mode,'production');
  const submit=(type:string,data={},target='')=>f.api('/api/commands',command(f,type,target,data));
  assert.equal(submit('training.clock',{minute:120}).status,403);
  const data={text:'正式模式測試',audiences:{confirm:{mode:'selected',names:['靖翔']},push:{mode:'none'}}};
  assert.equal(submit('notice.create',{text:'舊版',targets:['靖翔']}).ok,true);
  assert.equal(submit('notice.create',{...data,audiences:{...data.audiences,push:{mode:'all'}}}).ok,false);
  for(const period of ['general','important','activity']){
   assert.equal(submit('notice.create',{...data,period,...(period==='activity'?{untilActivity:'L08'}:{})}).ok,true);
   const m=f.rt.head().state.messages.at(-1);
   assert.equal(m.period,period);assert.deepEqual(m.targets,['靖翔']);
   assert.equal(submit('notice.ack',{},m.id).status,403);
   assert.equal(submit('notice.withdraw',{},m.id).ok,true);
   assert.equal(f.rt.head().state.messages.at(-1).withdrawn.reason,'manual');
  }
  assert.ok(f.rt.head().state.messages.some((m:any)=>m.text==='舊版'));
 }finally{f.close()}
});

test('V12 production-mode role matrix with a populated guest list and real command checks',()=>{
 for(const name of ['姵吟','啓瑋','小綠','靖翔','婕儀','資頤','黃囍','KOKO','曉萍']){
  const f=fixture();
  try{
   const admin=['姵吟','啓瑋','小綠'].includes(name);
   const canSee=true; // 主辦人決定所有工作人員都看得到賓客
   const canCheck=admin||['婕儀','資頤'].includes(name);
   const token=name==='小綠'?f.token:randomUUID().replaceAll('-','').repeat(2);
   if(token!==f.token){
    const code=f.api('/api/invites',{name}).result.value;
    assert.ok(f.api('/api/auth/invite',{code,credential:token}).ok);
   }
   const post=(type:string,data={},target='')=>f.api('/api/commands',command(f,type,target,data),token);
   assert.ok(f.api('/api/commands',{...command(f,'guest.import','',{guests:[{id:'qa',name:'隔離訪客',table:1,session:'午宴'}]}),expected:{guestlist:0}}).ok);
   const s=f.api('/api/bootstrap',undefined,token).result.snapshot;
   assert.equal(s.person.name,name);
   assert.equal(s.state.guests.length,canSee?1:0,name);
   const verify=(r:any,allowed:boolean)=>assert.equal(r.ok?200:r.status,allowed?200:403,name+' '+r.error);
   verify(f.api('/api/invites',undefined,token),admin);
   verify(post('guest.checkin',{arrived:true},'qa'),canCheck);
   verify(post('notice.create',{text:'隔離公告',period:'important',targets:[]}),admin);
   if(!admin)assert.ok(f.api('/api/commands',command(f,'notice.create','',{text:'隔離公告',targets:[name]})).ok);
   verify(post('notice.withdraw',{},f.rt.head().state.messages.at(-1).id),admin);
  }finally{f.close()}
 }
});
test('V12 conflicting edits cannot overwrite another operator and retries return one receipt',()=>{
 const f=fixture();
 try{
  const guest={name:'隔離訪客',table:1,session:'午宴',count:1};
  const send=(c:any)=>f.api('/api/commands',c);
  assert.ok(send({...command(f,'guest.import','',{guests:[{...guest,id:'qa'}]}),expected:{guestlist:0}}).ok);
  const a=command(f,'guest.update','qa',{...guest,table:2}),b=command(f,'guest.update','qa',{...guest,table:3});
  assert.ok(send(a).ok);
  assert.equal(send(a).result.duplicate,true);
  assert.equal(send(b).status,409);
  assert.equal(f.rt.head().state.guests[0].table,2);
 }finally{f.close()}
});

test('upgrading a V14 workspace keeps its people, logins and progress, and adds what is missing',()=>{
 const f=fixture();
 try{
  const inv=f.api('/api/invites',{name:'資頤'}).result,credential='d'.repeat(64);
  assert.ok(f.rt.call({path:'/api/auth/invite',method:'POST',body:{code:inv.value,credential}}).ok);
  const personal=f.api('/api/access',{name:'資頤',action:'rotate'}).result.code;
  const env=f.rt.head();
  env.state.people=env.state.people.filter((p:any)=>!['承偉','Hu'].includes(p.name));
  env.state.people.find((p:any)=>p.name==='KOKO').role='改過的職稱';
  delete env.state.unitDone;delete env.state.tableNames;
  env.state.taskState['P06-C01']='done';
  env.state.guests=[{id:'old',name:'舊賓客',session:'午宴',table:3,count:2,arrived:true,at:'11:00',by:'姿頤'}];
  f.rt.replace(JSON.parse(JSON.stringify(env).replaceAll('資頤','姿頤')));f.rt.clearCache();
  const r=f.api('/api/bootstrap',undefined,credential);assert.ok(r.ok,r.error);
  const s=r.result.snapshot.state;
  assert.equal(r.result.session.person,'資頤');assert.equal(f.api('/api/auth/personal',{code:personal,credential:'e'.repeat(64),remember:true},'').result.bootstrap.session.person,'資頤');assert.equal(s.people.length,11);assert.equal(s.people.find((p:any)=>p.name==='KOKO').role,'改過的職稱');
  assert.equal(s.taskState['P06-C01'],'done');assert.equal(s.guests[0].arrived,true);assert.equal(s.guests[0].by,'資頤');assert.deepEqual(s.unitDone,{});
  const done=f.api('/api/commands',{...command(f,'unit.set','L07-R01@資頤',{done:true}),expected:{'task:L07-R01@資頤':0}},credential);assert.ok(done.ok,done.error);assert.equal(f.rt.head().state.unitDone['L07-R01@資頤'].actor,'資頤');
 }finally{f.close()}
});
test("personal codes isolate identities and preserve existing invite sessions",()=>{
  const f=fixture();
  try{
    const issue=(name:string)=>f.api("/api/access",{name,action:"rotate"});
    const login=(code:string,key:string,remember=true)=>f.api("/api/auth/personal",{code,credential:key.repeat(64),remember},"");
    const session=(key:string)=>f.api("/api/session",undefined,key.repeat(64));
    const code=issue("姵吟").result.code,staff=issue("靖翔").result.code;
    assert.match(code,/^[a-f0-9]{24}$/);
    assert.equal(login(code,"b").ok,true);
    assert.equal(login(code,"c",false).ok,true);
    assert.equal(session("b").result.person,"姵吟");
    assert(session("b").result.expires>Date.now()+29*86400000);
    assert(session("c").result.expires<=Date.now()+72*3600000);
    assert.equal(login(staff,"d").ok,true);
    assert.equal(f.api("/api/access",{name:"姵吟",action:"rotate"},"d".repeat(64)).status,403);
    assert.equal(JSON.stringify(f.api("/api/bootstrap")).includes(code),false);
    assert.equal(f.api("/api/access",{name:"姵吟",action:"others"},"b".repeat(64)).ok,true);
    assert.equal(session("c").status,401);
    assert(session("b").ok);
    const next=issue("姵吟").result.code;
    assert.equal(session("b").status,401);
    assert.equal(login(code,"e").status,401);
    assert(login(next,"e").ok);
    assert(f.api("/api/access",{name:"姵吟",action:"remove"}).ok);
    assert.equal(login(next,"f").status,401);
    assert(session("a").ok&&session("d").ok);
  }finally{f.close();}
});
