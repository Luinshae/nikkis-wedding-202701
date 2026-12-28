import {test,expect,type Page} from '@playwright/test';
import {createECDH,randomUUID} from 'node:crypto';
async function login(page:Page,name='小展'){await page.goto('/');await page.locator(`[data-action="traininglogin:${name}"]`).click();await expect(page.locator('#mast')).toContainText(name);}
async function settings(page:Page){await page.getByRole('button',{name:'帳號',exact:true}).click();await page.locator('[data-action="pushsettings"]').click();await expect(page.locator('#modal')).toContainText('尚未啟用');}
async function post(page:Page,path:string,body:unknown){return page.evaluate(async({path,body})=>{const s=await(await fetch('/api/session')).json();const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-Family-Request':'1','X-CSRF-Token':s.csrf},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};},{path,body});}
test('notification permission is opt-in; declining retains all existing work features',async({page})=>{
  await page.addInitScript(()=>{(window as any).permissionCalls=0;Notification.requestPermission=async()=>{(window as any).permissionCalls++;return 'denied';};});
  await login(page);await settings(page);expect(await page.evaluate(()=>(window as any).permissionCalls)).toBe(0);
  await page.locator('[data-action="pushenable"]').click();expect(await page.evaluate(()=>(window as any).permissionCalls)).toBe(1);
  await page.locator('[data-action="close"]').click();await page.locator('#mobile [data-action="page:work"]').click();await expect(page.locator('#main')).toContainText('我的工作');
  await expect(page.locator('#connection')).toContainText('隔離推播測試');
});
test('iPhone installation instructions and one-use login handoff preserve the person',async({browser})=>{
  const context=await browser.newContext({viewport:{width:375,height:812},userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 Version/18.6 Mobile/15E148 Safari/604.1'}),page=await context.newPage();
  await login(page,'阿光');await settings(page);await expect(page.locator('#modal')).toContainText('加入主畫面');await expect(page.locator('[data-action="pushenable"]')).toBeDisabled();
  await page.locator('[data-action="pushhandoff"]').click();const url=await page.locator('#pushInstallLink').inputValue();expect(url).toContain('#invite=install_');
  const installed=await browser.newContext(),p=await installed.newPage();await p.goto(url);await expect(p.locator('#mast')).toContainText('阿光');await expect(p.locator('.login-screen')).toHaveCount(0);
  await page.reload();await expect(page.locator('#mast')).toContainText('阿光');
  await context.close();await installed.close();
});
test('delayed test has explicit provider status and never auto-confirms phone receipt',async({page,context})=>{
  await context.grantPermissions(['notifications']);await login(page);
  const e=createECDH('prime256v1');e.generateKeys();
  const registration=await post(page,'/api/push/subscribe',{subscription:{endpoint:'https://fcm.googleapis.com/fcm/send/ui-fixture',keys:{p256dh:e.getPublicKey().toString('base64url'),auth:Buffer.alloc(16,1).toString('base64url')}},platform:'Desktop'});
  expect(registration.status).toBe(200);await page.evaluate(value=>localStorage.setItem('family-push-device',JSON.stringify(value)),registration.data);
  await page.getByRole('button',{name:'帳號',exact:true}).click();await page.locator('[data-action="pushsettings"]').click();await expect(page.locator('#modal')).toContainText('本裝置已啟用');
  await page.locator('[data-action="pushtest"]').click();await expect(page.locator('#pushFeedback')).toContainText('現在鎖定手機');await expect(page.locator('[data-action="pushconfirm"]')).toHaveCount(0);
  await page.request.post('/__test/advance');await page.locator('[data-action="pushsettings"]').click();await expect(page.locator('#modal')).toContainText('尚未確認手機收到');
  await expect(page.locator('[data-action="pushconfirm"]')).toBeVisible();await expect(page.locator('#modal')).not.toContainText('已記錄你的實機確認');
});
test('notification deep link rechecks recipient, and original UI stays usable at small widths',async({page,context})=>{
  await login(page,'小禾');
  for(const width of [320,375,430,768]){await page.setViewportSize({width,height:844});await page.getByRole('button',{name:'帳號',exact:true}).click();await page.locator('[data-action="pushsettings"]').click();await expect(page.locator('[data-action="pushenable"]')).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);if(width===375)await page.screenshot({path:'docs/screenshots/push-settings-375.png',fullPage:true});await page.locator('[data-action="close"]').click();}
  await page.goto('/#push='+'a'.repeat(64));await expect(page.locator('#modal')).toContainText('不屬於目前登入身分');
  await page.locator('[data-action="close"]').click();await page.locator('#mobile [data-action="page:rundown"]').click();await expect(page.locator('#main')).toContainText('動態流程');
});
test('live progress and personal reminder follow the rehearsal clock on narrow screens',async({page})=>{
  await page.setViewportSize({width:320,height:820});
  await login(page,'小禾');
  await expect(page.locator('.live-progress progress')).toHaveAttribute('max','35');
  await expect(page.locator('#liveTask')).toBeVisible();
  const first=await page.locator('#liveNext').innerText();
  await page.locator('[data-action="trainingclock"]').click();
  await page.locator('#trainingTime').fill('12:20');
  await page.locator('[data-action="savetrainingclock"]').click();
  await expect(page.locator('#liveNext')).not.toHaveText(first);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.setViewportSize({width:390,height:1200});
  await expect(page.locator('#toast')).toBeHidden();
  await page.locator('.home-context').screenshot({path:'docs/screenshots/live-card.png'});
  await page.locator('#liveTask').click();
  await expect(page.locator('#modal')).toBeVisible();
});
test('targeted announcement appears without push permission and dismissing does not acknowledge it',async({page,browser})=>{
  await login(page,'小禾');
  const recipient=await browser.newPage(),other=await browser.newPage();
  try{
    await login(recipient,'小展');await login(other,'阿光');
    const res=await post(page,'/api/commands',{id:randomUUID(),type:'notice.create',target:'',data:{targets:['小展'],text:'限定提醒驗收'},expected:{}});
    expect(res.status).toBe(200);
    await recipient.reload();await other.reload();
    await expect(recipient.locator('#liveAlerts')).toContainText('重要公告');
    await expect(other.locator('#mast')).toContainText('阿光');
    await expect(other.locator('#liveAlerts')).not.toContainText('重要公告');
    await recipient.getByRole('button',{name:'關閉這則提醒'}).click();
    await expect(recipient.locator('#liveAlerts')).not.toContainText('重要公告');
    const last=await recipient.evaluate(async()=> (await (await fetch('/api/state')).json()).state.messages.at(-1));
    expect(last.acks).toEqual([]);
    await recipient.reload();await recipient.locator('#liveAlerts button').first().click();
    await expect(recipient.locator('#modal')).toContainText('限定提醒驗收');
  }finally{await recipient.close();await other.close();}
});
test('handoff lists pending safety work, restricts issue visibility and still requires manual start',async({page,browser})=>{
  await login(page,'小禾');
  await page.locator('[data-action="confirmcomplete"]').click();
  await page.locator('[data-action="confirmcommand"]').click();
  const gate=page.locator('#rehearsalGate'),go=gate.locator('[data-action="go"]');
  await expect(gate).toContainText('等待 1 項必要確認');
  await expect(gate).toContainText('確認人：小禾');
  await expect(go).toBeDisabled();
  const staff=await browser.newPage({viewport:{width:320,height:800}});
  try{
    await login(staff,'小展');
    const info=staff.locator('#rehearsalGate');
    await expect(info).toContainText('寶寶適合開始抓周');
    await expect(info.getByText('查看異常')).toHaveCount(0);
    await expect(info.locator('[data-action="go"]')).toHaveCount(0);
    await info.getByText('查看判準').click();
    await expect(staff.locator('#modal')).toContainText('完成判準');
    await expect(staff.locator('#modal [data-action^="check:"]')).toHaveCount(0);
  }finally{await staff.close();}
  await expect(page.locator('#toast')).toBeHidden();
  await gate.screenshot({path:'docs/screenshots/rehearsal-gate.png'});
  await gate.getByText('查看異常').click();
  await page.locator('#response').fill('演練測試結案');
  await page.locator('[data-action^="issueresolve:"]').click();
  await expect(page.locator('#modal')).toContainText('已處理');
  await page.locator('#modal [data-action="close"]').first().click();
  await expect(go).toBeDisabled();
  await gate.getByText('前往處理').click();
  await page.locator('#modal [data-action="check:L08-C02"]').click();
  await expect(page.locator('#modal')).toContainText('安全必要確認');
  await page.locator('[data-action="confirmcommand"]').click();
  await expect(gate).toContainText('下一段已就緒');
  await expect(go).toBeEnabled();
  await go.click();
  await expect(page.locator('#modal')).toContainText('開始活動');
  await page.locator('[data-action="confirmcommand"]').click();
  await expect(gate).toHaveCount(0);
  await expect(page.locator('.home-context h2').first()).toContainText('寶寶抓周');
});
test('rehearsal notice periods, sticky notices, archive and withdrawal permissions',async({page,browser})=>{
  await login(page,'小禾');
  const staff=await browser.newPage({viewport:{width:375,height:812}});
  await login(staff,'小展');
  const publish=async(period:string,text:string)=>{
    await page.locator('#mobile [data-action="page:chat"]').click();
    await page.locator('[data-action="announce"]').click();
    await page.locator('#noticeText').fill(text);
    await page.locator('#trialPeriod').selectOption(period);
    if(period==='activity')await page.locator('#trialActivity').selectOption('L08');
    await page.locator('#trialConfirmMode').selectOption('selected');
    await page.locator('input[name=trialConfirm][value="小展"]').check();
    await page.locator('[data-action="saveannounce"]').click();
    await expect(page.locator('#modal')).not.toBeVisible();
  };
  try{
    await publish('important','置頂測試甲');await publish('important','置頂測試乙');
    await publish('activity','指定活動公告');await publish('general','一般收合測試');
    await staff.reload();
    await expect(staff.locator('.notice-digest')).toContainText('重要公告 2 則');
    await staff.locator('.digest-open').click();
    const banners=staff.locator('#noticeBoard .trial-notice');
    await expect(banners.first()).toContainText('置頂測試乙');
    await expect(banners.nth(1)).toContainText('置頂測試甲');
    await expect(banners.nth(2)).toContainText('指定活動公告');
    const general=banners.filter({hasText:'一般公告'}).first();
    await expect(general).toContainText('一般收合測試');
    await general.getByText('查看並確認').click();
    await expect(staff.locator('[data-action^="trialwithdraw:"]')).toHaveCount(0);
    await staff.locator('#modal [data-action^="ack:"]').click();
    await expect(staff.locator('#modal')).toContainText('已收合');
    await staff.locator('#modal [data-action="noticeboard"]').click();
    await expect(general).toContainText('已收合');
    await expect(general.locator('.notice-body')).toHaveCount(0);
    await general.getByText('展開',{exact:false}).click();
    await expect(general).toContainText('一般收合測試');
    const notice=(await staff.evaluate(async()=> (await (await fetch('/api/state')).json()).state.messages.at(-1)));
    expect((await post(staff,'/api/commands',{id:randomUUID(),type:'notice.withdraw',target:notice.id,data:{},expected:{}})).status).toBe(403);
    await page.locator('#topNotices [data-action="noticehistory"]').click();
    await page.locator('.notice-history button').filter({hasText:'一般收合測試'}).click();
    await page.locator('#modal [data-action^="trialwithdraw:"]').click();
    await page.locator('[data-action="confirmcommand"]').click();
    await expect(page.locator('#modal')).toBeHidden();
    await staff.reload();
    await expect(staff.locator('#topNotices')).not.toContainText('一般收合測試');
    await staff.locator('#topNotices [data-action="noticehistory"]').click();
    await staff.locator('.notice-history button').filter({hasText:'一般收合測試'}).click();
    await expect(staff.locator('#modal')).toContainText('手動撤下');
    await expect(staff.locator('#modal .notice-person').filter({hasText:'小展'})).toContainText('已確認');
    await expect(staff.locator('#modal [data-action^="ack:"]')).toHaveCount(0);
  }finally{await staff.close();}
});
test('independent audience selectors validate empty choices and keep silent notices actionable',async({page,browser})=>{
  await login(page,'小禾');
  const staff=await browser.newPage();
  try{
    await login(staff,'小展');
    await page.locator('#mobile [data-action="page:chat"]').click();
    await page.locator('[data-action="announce"]').click();
    await page.locator('#noticeText').fill('分開設定驗收');
    await page.locator('#trialPushMode').selectOption('selected');
    await page.locator('#trialConfirmMode').selectOption('selected');
    await page.locator('[data-action="saveannounce"]').click();
    await expect(page.locator('#actionError')).toContainText('推播對象');
    await page.locator('input[name=trialPush][value="阿光"]').check();
    await page.locator('[data-action="saveannounce"]').click();
    await expect(page.locator('#actionError')).toContainText('確認對象');
    await page.locator('input[name=trialConfirm][value="小展"]').check();
    await expect(page.locator('#publishReview')).toContainText('1 人 · 阿光');
    await expect(page.locator('#publishReview')).toContainText('1 人 · 小展');
    await page.locator('#trialPushMode').selectOption('none');
    await expect(page.locator('#publishReview')).not.toContainText('阿光');
    await expect(page.locator('#publishReview')).toContainText('不需要');
    await page.locator('[data-action="saveannounce"]').click();
    await expect(page.locator('#modal')).toBeHidden();
    await staff.reload();
    await staff.locator('.digest-open').click();
    const notice=staff.locator('.trial-notice').filter({hasText:'分開設定驗收'});
    await notice.getByText('查看並確認').click();
    await expect(staff.locator('.trial-summary')).toContainText('推播對象：無');
    await expect(staff.locator('.trial-summary')).toContainText('確認對象：指定人員（1 人） · 小展');
    await expect(staff.locator('#modal [data-action^="ack:"]')).toBeVisible();
    await page.locator('[data-action="announce"]').click();
    await page.locator('#noticeText').fill('推播不必回覆');
    await page.locator('#trialConfirmMode').selectOption('none');
    await page.locator('[data-action="saveannounce"]').click();
    await expect(page.locator('#modal')).toBeHidden();
    await staff.reload();
    await staff.locator('.digest-open').click();
    await staff.locator('.trial-notice').filter({hasText:'推播不必回覆'}).locator('.trial-title').click();
    await expect(staff.locator('.trial-summary')).toContainText('推播對象：全體人員');
    await expect(staff.locator('#modal')).toContainText('你無需確認');
    await expect(staff.locator('#modal [data-action^="ack:"]')).toHaveCount(0);
  }finally{await staff.close();}
});
