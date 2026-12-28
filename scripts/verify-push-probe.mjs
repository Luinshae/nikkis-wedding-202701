import {chromium} from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import {Store,hash} from '../src/server/store.ts';
const meta=JSON.parse(await readFile('.local/push/mobile-current.json','utf8'));
const autoStore=new Store(meta.directory,'production'),autoCode=randomBytes(32).toString('base64url');
autoStore.db.prepare('INSERT INTO invites(id,hash,person,expires,revoked,used,created_at) VALUES(?,?,?,?,0,0,?)').run(randomUUID(),hash(autoCode),'自動測試員',Date.now()+3600000,Date.now());autoStore.close();
const report={origin:meta.origin,at:new Date().toISOString(),realEventData:false,physicalPhoneVerification:false,checks:[],errors:[]};
const context=await chromium.launchPersistentContext(meta.directory+'/automation-profile',{channel:'chrome',headless:true,permissions:['notifications'],viewport:{width:390,height:844},locale:'zh-TW'});
try{
  const page=await context.newPage();page.on('pageerror',e=>report.errors.push(e.message));
  await page.goto(meta.origin+'/#invite='+autoCode,{waitUntil:'domcontentloaded'});
  await page.locator('#identity').filter({hasText:'自動測試員'}).waitFor({timeout:30000});
  report.checks.push('HTTPS synthetic invitation login without Google OAuth');
  await page.screenshot({path:meta.directory+'/probe-ready.png',fullPage:true});
  for(const path of ['/api/state','/api/export','/app.js','/.local/gmail-clasp.json']){
    const r=await context.request.get(meta.origin+path);if(r.status()!==404)throw new Error('Unexpected exposed route: '+path);
  }
  report.checks.push('No original family app/data routes');
  await page.locator('#enable').click();
  try{await page.locator('#permission').filter({hasText:'本裝置已啟用通知'}).waitFor({timeout:30000});}
  catch{throw new Error('Subscription unavailable: '+await page.locator('#error').innerText());}
  report.checks.push('Real browser push service subscription');
  await page.locator('#test').click();
  await page.locator('#status').filter({hasText:'已排程'}).waitFor();
  await context.storageState({path:meta.directory+'/automation-browser-state.json'});
  const start=Date.now();let state='';
  while(Date.now()-start<90000){
    await page.waitForTimeout(5000);await page.locator('#refresh').click();state=await page.locator('#delivery').innerText();
    if(state.includes('服務已接受'))break;if(state.includes('發送失敗'))throw new Error(state);
  }
  report.transportStatus=state;
  if(!state.includes('服務已接受'))throw new Error('Push was not accepted during the bounded test');
  report.checks.push('Real Web Push provider accepted a delayed server-side test');
  report.desktopNotifications=await page.evaluate(async()=>{const reg=await navigator.serviceWorker.ready;return(await reg.getNotifications()).map(n=>({title:n.title,body:n.body}));});
  report.checks.push('Acceptance remains unconfirmed until a person reports actual phone display');
  await page.screenshot({path:meta.directory+'/probe-sent.png',fullPage:true});
  await context.close();
}catch(e){report.errors.push(e.message);process.exitCode=1;}
finally{await context.close();await writeFile(meta.directory+'/browser-report.json',JSON.stringify(report,null,2),{mode:0o600});console.log(JSON.stringify(report,null,2));}
