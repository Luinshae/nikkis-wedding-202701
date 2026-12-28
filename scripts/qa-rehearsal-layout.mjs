import {chromium} from 'playwright';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {Store} from '../src/server/store.ts';
import {createApp} from '../src/server/app.ts';
import {PushService} from '../src/server/push.ts';
import {generateVAPIDKeys} from 'web-push';
import {randomUUID} from 'node:crypto';
const out='test-results/rehearsal-optimized';
mkdirSync(out,{recursive:true});
const store=new Store(mkdtempSync(out+'/data-'),'training'),origin='http://127.0.0.1:4322';
const push=new PushService(store,{...generateVAPIDKeys(),isolated:true,origin,subject:'mailto:test@example.com'},async()=>{throw Error('no external push')});
const server=createApp(store,origin,{push}).listen(4322,'127.0.0.1');
let browser;
try{
browser=await chromium.launch({channel:'chrome'});
const rows=[],errors=[];
const page=await browser.newPage({viewport:{width:390,height:844},locale:'zh-TW'});
page.on('pageerror',e=>errors.push(e.message));
await page.goto(origin);await page.locator('[data-action="traininglogin:小綠"]').click();await page.locator('.home-context').waitFor();
async function capture(view){
 for(const [width,height] of [[320,568],[390,844],[768,1024],[1440,900]]){
  await page.setViewportSize({width,height});
  if(view==='form')await page.locator('[data-action="saveannounce"]').scrollIntoViewIfNeeded();
  await page.screenshot({path:out+'/'+view+'-'+width+'.png',animations:'disabled'});
  rows.push({view,width,...await page.evaluate(()=>{
    const root=document.querySelector('dialog[open]')||document.querySelector('#pageScroll');
    const box=root.getBoundingClientRect();
    const buttons=[...root.querySelectorAll('button')].filter(b=>b.offsetWidth&&!b.disabled);
    return {area:Math.round(box.height),overflow:root.scrollWidth-root.clientWidth,small:buttons.filter(b=>b.offsetHeight<40).length,buttons:buttons.length,nav:document.querySelector('#mobile').getBoundingClientRect().top};
  })});
 }
}
await capture('home');
store.command('小綠',{type:'notice.withdraw',id:randomUUID(),target:'n1',data:{},expected:{}});
await page.reload();await page.locator('.home-context').waitFor();await capture('zero');
store.command('小綠',{type:'notice.create',id:randomUUID(),target:'',data:{period:'general',text:'請各組確認現場集合位置',targets:['靖翔']},expected:{}});
await page.reload();await page.locator('.home-context').waitFor();
for(const v of ['work','guests','chat']){
 await page.locator('[data-action="page:'+v+'"]:visible').first().click();await capture(v);
}
await page.locator('[data-action="announce"]').click();
for(const id of ['trialPushMode','trialConfirmMode'])await page.locator('#'+id).selectOption('selected');
await page.locator('input[name=trialPush][value="靖翔"]').check();
await page.locator('input[name=trialConfirm][value="黃囍"]').check();
await page.locator('#publishReview').scrollIntoViewIfNeeded();
await capture('form');
await page.locator('#modal [data-action="close"]').first().click();
for(let i=1;i<=3;i++)store.command('小綠',{type:'notice.create',id:randomUUID(),target:'',data:{period:'important',text:'測試公告 '+i+'｜請各組確認現場集合位置，並於活動開始前五分鐘完成準備。',targets:['靖翔']},expected:{}});
await page.goto(origin+'/#home');await page.reload();await page.locator('#topNotices .notice-digest').first().waitFor();await capture('pinned');
for(let i=4;i<=10;i++)store.command('小綠',{type:'notice.create',id:randomUUID(),target:'',data:{period:'important',text:'測試公告 '+i+'｜請各組確認現場集合位置。',targets:['靖翔']},expected:{}});
await page.reload();await page.locator('.digest-open').waitFor();await capture('ten');
await page.locator('.digest-open').click();
if(await page.locator('#noticeBoard .trial-notice').count()!==11)throw Error('missing notices');
if(rows.some(x=>x.overflow>1||x.area<95||x.nav>=({320:568,390:844,768:1024,1440:900})[x.width]))throw Error('layout regression '+JSON.stringify(rows));
console.log(JSON.stringify(rows.map(x=>[x.view,x.width,x.area,x.overflow,x.small,x.buttons])));console.log(errors);
writeFileSync(out+'/report.json',JSON.stringify({rows,errors},null,2));
}finally{await browser?.close();server.closeAllConnections();server.close();store.close()}
