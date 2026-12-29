import { test, expect, type Page, type Browser } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
const roles=['姵吟','啓瑋','小綠','靖翔','婕儀','資頤','黃囍','KOKO','曉萍'];
async function login(page:Page,name='小綠') {await page.goto('/');await page.locator(`[data-action="traininglogin:${name}"]`).click();await expect(page.locator('#mast')).toContainText(name);await expect(page.locator('#connection')).toContainText('已同步');}
async function nav(page:Page,name:string){await page.locator(`#mobile [data-action="page:${name}"]`).click();await expect(page.locator('#main')).toHaveAttribute('data-view',name);}
async function action(page:Page,name:string){await page.locator(`[data-action="${name}"]`).filter({visible:true}).first().click();}
async function newUser(browser:Browser,name:string){const context=await browser.newContext({viewport:{width:390,height:844},locale:'zh-TW',timezoneId:'Asia/Taipei'});const page=await context.newPage();await login(page,name);return {context,page};}
async function settle(page:Page){await expect(page.locator('#connection')).toContainText('已同步');}

test('all 9 roles: permitted navigation, original task views, resources and identity persistence',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await login(page);
  for(const name of roles){
    await page.locator('#persona').selectOption(name);await expect(page.locator('#mast')).toContainText(name);
    const admin=['姵吟','啓瑋','小綠'].includes(name),guest=admin||['靖翔','婕儀','資頤','曉萍'].includes(name);
    await expect(page.locator('#mobile [data-action="page:manage"]')).toHaveCount(admin?1:0);await expect(page.locator('#mobile [data-action="page:guests"]')).toHaveCount(guest?1:0);
    await nav(page,'rundown');await expect(page.getByRole('heading',{name:'動態流程'})).toBeVisible();
    await nav(page,'work');await expect(page.getByRole('heading',{name:'現在要做'})).toBeVisible();await action(page,'workfilter:all');await expect(page.getByRole('button',{name:'未完成確認',exact:true})).toBeVisible();
    await action(page,'page:resources');await expect(page.getByRole('heading',{name:'活動資源'})).toBeVisible();await action(page,'resource:A29');await expect(page.locator('#modal')).toContainText('123木頭人');await action(page,'close');
    await nav(page,'chat');await expect(page.locator('#message')).toBeVisible();
    if(guest){await nav(page,'guests');await page.locator('#guestSearch').fill('林');await expect(page.locator('#guestRows')).toContainText('林先生');if(name==='靖翔'||name==='曉萍')await expect(page.locator('#guestRows [data-action^="guestcheck:"]')).toHaveCount(0);}
    if(admin){await nav(page,'manage');await action(page,'page:people');await expect(page.getByRole('heading',{name:'人員與邀請管理'})).toBeVisible();}
  }
  await page.reload();await expect(page.locator('#mast')).toContainText('曉萍');expect(errors).toEqual([]);
});

test('375, 390, 430, tablet, desktop: fixed header/nav, scroll regions and original design tokens',async({page,browser},testInfo)=>{
  mkdirSync('docs/screenshots',{recursive:true});await login(page);
  const reference=await browser.newPage({viewport:{width:390,height:844}});await reference.goto('http://127.0.0.1:4311/reference');await reference.locator('#persona').selectOption('小綠');
  const tokens=['--paper','--white','--ink','--accent','--gold','--font','--shell'];
  const values=await page.evaluate(keys=>keys.map(k=>getComputedStyle(document.documentElement).getPropertyValue(k)),tokens);
  expect(values).toEqual(await reference.evaluate(keys=>keys.map(k=>getComputedStyle(document.documentElement).getPropertyValue(k)),tokens));
  await expect(reference.locator('#toast')).toBeHidden();
  await reference.screenshot({path:'docs/screenshots/reference-home-390.png'});
  const baseline=testInfo.snapshotPath('v09-home-context.png');mkdirSync(dirname(baseline),{recursive:true});writeFileSync(baseline,await reference.locator('.home-context').screenshot());
  await expect(page.locator('.home-context')).toHaveScreenshot('v09-home-context.png',{maxDiffPixelRatio:0.01});
  for(const width of [375,390,430,768,1280]){
    await page.setViewportSize({width,height:844});
    for(const view of ['home','rundown','work','guests','chat','manage']){
      await nav(page,view);const size=await page.evaluate(()=>({width:innerWidth,doc:document.documentElement.scrollWidth,app:document.querySelector('.app')!.getBoundingClientRect().width,nav:document.querySelector('#mobile')!.getBoundingClientRect().bottom,header:document.querySelector('#mast')!.getBoundingClientRect().top}));
      expect(size.doc).toBeLessThanOrEqual(size.width);expect(size.app).toBeLessThanOrEqual(480);expect(size.nav).toBeLessThanOrEqual(844);
      await page.locator('#pageScroll').evaluate(e=>e.scrollTop=e.scrollHeight);expect(await page.locator('#mast').evaluate(e=>e.getBoundingClientRect().top)).toBe(size.header);
      if(view==='home'||view==='work'||view==='guests'){await page.locator('#pageScroll').evaluate(e=>e.scrollTop=0);await page.screenshot({path:`docs/screenshots/${view}-${width}.png`});}
    }
  }
  await page.setViewportSize({width:390,height:460});await nav(page,'chat');await expect(page.locator('#message')).toBeVisible();await page.locator('#message').focus();await expect(page.locator('#mobile')).toBeVisible();await reference.close();
});

test('stale edit form is rejected instead of overwriting a concurrent resource change',async({browser})=>{
  const a=await newUser(browser,'小綠'),b=await newUser(browser,'姵吟');try{
    for(const x of [a,b]){await nav(x.page,'work');await action(x.page,'page:resources');await action(x.page,'resource:A15');await action(x.page,'editresource:A15');}
    await b.page.locator('#resourceNote').fill('B 的舊表單編輯');await a.page.locator('#resourceNote').fill('A 已確認線材就緒');await action(a.page,'saveresource:A15');
    await expect(a.page.locator('#modal')).toContainText('A 已確認線材就緒');await action(b.page,'saveresource:A15');await expect(b.page.locator('#modal')).toContainText('資料已被其他人更新');
    await action(b.page,'close');await action(b.page,'resource:A15');await expect(b.page.locator('#modal')).toContainText('A 已確認線材就緒');
  }finally{await a.context.close();await b.context.close();}
});

test('two clients: schedule preview/commit and announcement acknowledgement synchronize',async({browser})=>{
  const a=await newUser(browser,'小綠'),b=await newUser(browser,'靖翔');try{
    await action(a.page,'delay:L07');await a.page.locator('#delta').fill('10');await action(a.page,'applydelay:L07');await expect(a.page.locator('#modal')).toContainText('預覽時間調整');await action(a.page,'commitdelay:L07,10');
    await expect(b.page.locator('#main')).toContainText('12:40');
    await nav(a.page,'chat');await action(a.page,'announce');await a.page.locator('#noticeText').fill('E2E 公告：現場集合');await action(a.page,'saveannounce');
    await expect(b.page.locator('#topNotices')).toContainText('E2E 公告');await b.page.locator('#topNotices [data-action^="opennotice:"]').first().click();await b.page.locator('#modal [data-action^="ack:"]').click();
    await a.page.locator('#topNotices [data-action^="opennotice:"]').first().click();await expect(a.page.locator('.notice-person').filter({hasText:'靖翔'})).toContainText('已確認');
  }finally{await a.context.close();await b.context.close();}
});

test('multi-assignee task and issue lifecycle synchronize with private notification',async({browser})=>{
  const a=await newUser(browser,'小綠'),b=await newUser(browser,'靖翔'),c=await newUser(browser,'婕儀');try{
    await nav(a.page,'work');await action(a.page,'newtask');await a.page.locator('#taskname').fill('E2E 共同準備');await a.page.locator('input[name="taskAssignee"][value="靖翔"]').check();await a.page.locator('input[name="taskAssignee"][value="婕儀"]').check();await a.page.locator('#completionMode').selectOption('individual');await action(a.page,'savenew');
    for(const x of [b,c]){await nav(x.page,'work');await action(x.page,'workfilter:exceptions');await expect(x.page.locator('#main')).toContainText('E2E 共同準備');await x.page.locator('.request-row').filter({hasText:'E2E 共同準備'}).getByRole('button').click();await x.page.locator('#modal [data-action^="extrareport:"]').click();await action(x.page,'close');}
    await expect(a.page.locator('.request-row').filter({hasText:'E2E 共同準備'})).toHaveCount(0);await action(a.page,'issuefilter:closed');await expect(a.page.locator('#main')).toContainText('E2E 共同準備');
    await action(b.page,'newissue');await b.page.locator('#issueTitle').fill('E2E 缺少道具');await b.page.locator('#issueBody').fill('請協助拿取備品');await b.page.locator('#issuePriority').selectOption('urgent');await action(b.page,'saveissue');
    await action(a.page,'issuefilter:open');await expect(a.page.locator('#main')).toContainText('E2E 缺少道具');await a.page.locator('.issue-row').filter({hasText:'E2E 缺少道具'}).getByRole('button').click();await a.page.locator('#issueAssignee').selectOption('婕儀');await a.page.locator('[data-action^="saveissueassign:"]').click();await action(a.page,'close');
    await expect(c.page.locator('#main')).toContainText('E2E 缺少道具');await c.page.locator('.issue-row').filter({hasText:'E2E 缺少道具'}).getByRole('button').click();await c.page.locator('#response').fill('備品已送達');await c.page.locator('[data-action^="issuereview:"]').click();await action(c.page,'close');
    await a.page.locator('.issue-row').filter({hasText:'E2E 缺少道具'}).getByRole('button').click();await a.page.locator('#response').fill('確認收到備品');await a.page.locator('[data-action^="issueresolve:"]').click();await expect(a.page.locator('#modal')).toContainText('已處理');
  }finally{await a.context.close();await b.context.close();await c.context.close();}
});

test('offline: queue without fake success, reload cache, reconnect and sync once',async({browser})=>{
  const a=await newUser(browser,'婕儀'),b=await newUser(browser,'小綠');try{
    await a.page.evaluate(()=>navigator.serviceWorker.ready);await nav(a.page,'guests');await action(a.page,'session:晚宴');await a.context.setOffline(true);await expect(a.page.locator('#connection')).toContainText('離線');
    await action(a.page,'guestcheck:demo-1-8');await expect(a.page.locator('#connection')).toContainText('待同步 1');await expect(a.page.locator('.guestrow').filter({hasText:'鄭小姐'})).toContainText('尚未到場');
    await a.page.reload();await expect(a.page.locator('#mast')).toContainText('婕儀');await expect(a.page.locator('#connection')).toContainText('離線');await a.context.setOffline(false);await expect(a.page.locator('#connection')).toContainText('已同步');
    await nav(b.page,'guests');await action(b.page,'session:晚宴');await expect(b.page.locator('.guestrow').filter({hasText:'鄭小姐'})).toContainText('已到場');
    await a.page.close();const reopened=await a.context.newPage();await reopened.goto('/');await expect(reopened.locator('#mast')).toContainText('婕儀');await nav(reopened,'guests');await action(reopened,'session:晚宴');await expect(reopened.locator('.guestrow').filter({hasText:'鄭小姐'})).toContainText('已到場');
  }finally{await a.context.close();await b.context.close();}
});

test('two receptionists check in the same guest concurrently; count changes only once',async({browser})=>{
  const a=await newUser(browser,'婕儀'),b=await newUser(browser,'資頤');try{
    for(const x of [a,b]){await nav(x.page,'guests');await action(x.page,'session:晚宴');}
    await Promise.all([action(a.page,'guestcheck:demo-1-10'),action(b.page,'guestcheck:demo-1-10')]);
    for(const x of [a,b])await expect(x.page.locator('.guestrow').filter({hasText:'郭小姐'})).toContainText('已到場');
    await a.page.reload();await nav(a.page,'guests');await action(a.page,'session:晚宴');await expect(a.page.locator('.guestrow').filter({hasText:'郭小姐'})).toContainText('已到場');
  }finally{await a.context.close();await b.context.close();}
});

test('management: resource file, guest import, table games and invite QR operate',async({page})=>{
  await login(page);await nav(page,'manage');await action(page,'guestimport');await page.locator('#guestCsv').fill('id,name,session,table,count\ne2e-guest,驗收測試家庭,午宴,8,3');await action(page,'previewguestimport');await expect(page.locator('#importPreview')).toContainText('3 人');await action(page,'commitguestimport');
  await nav(page,'guests');await page.locator('#guestSearch').fill('驗收測試');await expect(page.locator('#guestRows')).toContainText('3 人');await action(page,'guestcheck:e2e-guest');await expect(page.locator('.guest-stats')).toContainText('10 / 15 人到場');await nav(page,'home');await page.locator('#overviewDetail summary').click();await expect(page.locator('#overviewDetail')).toContainText('10/15');
  await nav(page,'work');await action(page,'page:resources');await action(page,'resource:A04');await action(page,'editresource:A04');await page.locator('#resourceFile').setInputFiles({name:'uat.txt',mimeType:'text/plain',buffer:Buffer.from('測試流程附件')});await action(page,'uploadresource:A04');await expect(page.locator('#modal')).toContainText('下載 uat.txt');await action(page,'close');
  await nav(page,'manage');await action(page,'page:tables');await action(page,'tableready:2');await action(page,'starttable:2');await action(page,'confirmcommand');await expect(page.locator('.game-timer')).toBeVisible();await action(page,'tablefinish:2');await action(page,'confirmcommand');await expect(page.locator('.lineitem').filter({hasText:'第 2 桌'})).toContainText('遊戲完成');
  await nav(page,'manage');await action(page,'page:people');await action(page,'invite:黃囍');await action(page,'issueinvite:黃囍');await expect(page.locator('.qr-image')).toBeVisible();await expect(page.locator('.invite-code')).toContainText('/#invite=');
});

test('lost response to a high-risk command is reconciled by receipt without replaying it',async({browser})=>{
  const a=await newUser(browser,'小綠'),b=await newUser(browser,'姵吟');try{
    let commandId='';
    await a.page.route('**/api/commands',async route=>{
      const c=route.request().postDataJSON();if(c.type!=='activity.hold'){await route.continue();return;}
      commandId=c.id;await route.fetch();await a.context.setOffline(true);await route.abort('failed');
    });
    await action(a.page,'hold');await expect(a.page.locator('#connection')).toContainText('待同步 1');await expect(b.page.locator('.home-context')).toContainText('暫停／等待');
    await a.page.unroute('**/api/commands');await a.context.setOffline(false);await expect(a.page.locator('#connection')).toContainText('已同步');await expect(a.page.locator('#connection')).not.toContainText('待同步');
    await expect(a.page.locator('.home-context')).toContainText('暫停／等待');expect(commandId).not.toBe('');
    await nav(b.page,'manage');await action(b.page,'page:logs');await expect(b.page.locator('#main .lineitem').filter({hasText:'等待：用餐／準備抓周'})).toHaveCount(1);
  }finally{await a.context.close();await b.context.close();}
});

test('personal invitation logs in once and revocation removes live access',async({browser})=>{
  const a=await newUser(browser,'小綠'),context=await browser.newContext({viewport:{width:390,height:844}}),guest=await context.newPage();try{
    await nav(a.page,'manage');await action(a.page,'page:people');await action(a.page,'newperson');await a.page.locator('#newPersonName').fill('驗收邀請帳號');await a.page.locator('#newPersonRole').fill('演練支援');await action(a.page,'savepersonnew');
    await action(a.page,'invite:驗收邀請帳號');await action(a.page,'issueinvite:驗收邀請帳號');const url=(await a.page.locator('.invite-code').innerText()).trim();await guest.goto(url);await guest.getByRole('button',{name:'使用邀請登入',exact:true}).click();await expect(guest.locator('#mast')).toContainText('驗收邀請帳號');
    await action(a.page,'close');await action(a.page,'invite:驗收邀請帳號');await action(a.page,'revokeinvite:驗收邀請帳號');await action(a.page,'confirmrevoke:驗收邀請帳號');await expect(guest.locator('.login-screen')).toBeVisible();await expect(guest.locator('#mast')).toBeEmpty();
  }finally{await a.context.close();await context.close();}
});

test('personal code works across browsers, survives reload and rotates for one person only',async({page,browser})=>{
  await login(page,'小綠');
  const nikki=await newUser(browser,'姵吟'),second=await browser.newPage({viewport:{width:375,height:812}});
  const issue=async()=>{
    await page.locator('#connection [data-action="account"]').click();
    await action(page,'access:小綠');
    await action(page,'accesscheck:rotate,小綠');
    await action(page,'accessdo:rotate,小綠');
    const code=await page.locator('#newPersonalCode').innerText();
    await action(page,'close');
    return code;
  };
  try{
    const code=await issue();
    await second.goto('/');
    await second.locator('#inviteCode').fill(code);
    await second.locator('#rememberDevice').check();
    await second.locator('#inviteLogin button').click();
    await expect(second.locator('#mast')).toContainText('小綠');
    await second.reload();await settle(second);
    const cookie=(await second.context().cookies()).find(c=>c.name==='family_session');
    expect(cookie!.expires-Date.now()/1000).toBeGreaterThan(29*86400);
    expect(await issue()).not.toBe(code);
    await second.reload();await expect(second.locator('#inviteLogin')).toBeVisible();
    await second.locator('#inviteCode').fill(code);await second.locator('#inviteLogin button').click();
    await expect(second.locator('.login-error')).toContainText('代碼無效');
    await nikki.page.reload();await expect(nikki.page.locator('#mast')).toContainText('姵吟');
    await page.reload();await expect(page.locator('#mast')).toContainText('小綠');
  }finally{await second.close();await nikki.context.close();}
});
