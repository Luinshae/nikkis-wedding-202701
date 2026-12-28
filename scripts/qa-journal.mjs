import {chromium} from 'playwright';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {Store} from '../src/server/store.ts';
import {createApp} from '../src/server/app.ts';
import {PushService} from '../src/server/push.ts';
import {generateVAPIDKeys} from 'web-push';
import {randomUUID} from 'node:crypto';
const out='test-results/journal';
mkdirSync(out,{recursive:true});
const store=new Store(mkdtempSync(out+'/data-'),'training'),origin='http://127.0.0.1:4336';
const push=new PushService(store,{...generateVAPIDKeys(),isolated:true,origin,subject:'mailto:test@example.com'},async()=>{throw Error('no external push')});
const server=createApp(store,origin,{push}).listen(4336,'127.0.0.1');
let browser;
try{
browser=await chromium.launch({channel:'chrome'});
const rows=[],errors=[];
const page=await browser.newPage({viewport:{width:390,height:844},locale:'zh-TW'});
page.on('pageerror',e=>errors.push(e.message));
await page.goto(origin);await page.locator('[data-action="traininglogin:小綠"]').click();await page.locator('.home-context').waitFor();
async function capture(view){
 for(const [width,height] of [[320,568],[390,844],[844,390],[1280,800]]){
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
for(const v of ['home','rundown','work','chat','guests','manage','people','logs','tables','resources']){
 const target=page.locator('[data-action="page:'+v+'"]:visible').first();
 if(!await target.count())await page.locator('#mobile [data-action="page:'+(v==='resources'?'work':'manage')+'"]').click();
 await target.click({timeout:3500});await capture(v);
 console.log(v,await page.locator('#pageScroll').evaluate(e=>[...new Set([...e.querySelectorAll('[class]')].map(n=>n.className).filter(x=>typeof x==='string'))].join('|').slice(0,320)));
}
for(const [name,guest] of [['靖翔',true],['黃囍',false]]){
 await page.selectOption('#persona',name);
 await page.waitForFunction(n=>document.querySelector('#mast').textContent.includes(n),name);
 await page.locator('#mobile [data-action="page:home"]').click();
 if(await page.locator('#mobile [data-action="page:manage"]').count()||!!(await page.locator('#mobile [data-action="page:guests"]').count())!==guest)throw Error('role navigation');
 await capture(name);
}
console.log(errors);writeFileSync(out+'/report.json',JSON.stringify(rows));
const failures=rows.filter(r=>r.overflow>1||r.area<80);
console.log(rows.length,failures);if(errors.length||failures.length)throw Error('layout failed');
}finally{await browser?.close();server.close();server.closeAllConnections();store.close()}
