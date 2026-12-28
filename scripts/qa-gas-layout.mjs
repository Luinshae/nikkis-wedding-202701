import {chromium,expect} from '@playwright/test';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,mkdir} from 'node:fs/promises';
const dir='test-results/gas-ui',base='http://127.0.0.1:4388';
await mkdir(dir,{recursive:true});
const server=spawn(process.execPath,['--import','tsx','scripts/gas-preview.mjs'],{env:{...process.env,GAS_PREVIEW_PORT:'4388',GAS_PREVIEW_TRAINING:'0',GAS_PREVIEW_DATA:await mkdtemp(dir+'/data-')},stdio:['ignore','pipe','inherit']});
let browser;
try{
 await new Promise((ok,no)=>{server.stdout.once('data',ok);server.once('exit',()=>no(Error('preview did not start')))});
 browser=await chromium.launch({channel:'chrome'});
 const page=await browser.newPage({viewport:{width:390,height:844}}),rows=[],errors=[];
 page.setDefaultTimeout(5000);page.on('pageerror',e=>errors.push(e.message));
 const link=(await (await page.request.get(base+'/__test/invite/小禾')).json()).result.url;
 await page.goto(link);
 const f=page.frames().find(x=>x.url().includes('/frame'));
 await f.locator('#mast').filter({hasText:'小禾'}).waitFor();
 await expect(f.locator('.journal .journal-hero')).toBeVisible();
 await expect(f.locator('#mobile svg')).toHaveCount(6);
 const open=async name=>f.locator('#mobile [data-action="page:'+name+'"],#nav [data-action="page:'+name+'"]').filter({visible:true}).first().click();
 if(process.env.CHECK_UNDATED==='1'){
  await expect(f.locator('[data-action="confirmcomplete"]')).toHaveCount(0);
  await expect(f.locator('[data-action="startevent"]')).toBeVisible();
  await expect(f.locator('#liveNext')).toHaveText('活動日期待設定');
  await expect(f.locator('#liveTask')).toContainText('預定時間');
  await expect(f.locator('#liveAlerts')).toBeHidden();
 }
 await open('chat');
 let sends=0;
 await page.route('**/rpc',async route=>{
  if(route.request().postDataJSON().body?.type==='message.send'){sends++;await new Promise(r=>setTimeout(r,500))}
  await route.continue();
 });
 await f.locator('#message').fill('延遲連點檢查');
 await f.locator('[data-action="send"]').dblclick();
 await expect(f.locator('#message')).toHaveValue('');
 expect(sends).toBe(1);
 await f.locator('#toast').waitFor({state:'hidden'});
 for(const [width,height] of [[320,568],[390,844],[844,390],[768,1024],[1440,900]]){
  await page.setViewportSize({width,height});
  for(const view of ['home','rundown','work','chat','guests','manage']){
   await open(view);
   await f.locator('#main[data-view="'+view+'"]').waitFor();
   await page.waitForTimeout(100);
   const m=await f.evaluate(()=>{
    const rect=id=>document.querySelector(id).getBoundingClientRect();
    return {overflow:document.documentElement.scrollWidth-innerWidth,nav:Math.round(rect('#mobile').bottom),height:Math.round(rect('#main').height)};
   });
   rows.push({width,view,...m});
   await page.screenshot({path:dir+'/'+view+'-'+width+'.png'});
  }
 }
 if(process.env.CHECK_UNDATED==='1'){
  await f.evaluate(async()=>{
   const token=localStorage.getItem('family-login:'+window.FAMILY_GAS.appKey);
   const body={id:crypto.randomUUID(),type:'settings.update',target:'',expected:{settings:0},data:{eventDate:'2099-01-01',venue:'隔離',gameRules:'',gameMinutes:10,confirmed:false}};
   const result=await (await fetch('/rpc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,path:'/api/commands',method:'POST',body})})).json();
   if(!result.ok)throw Error('fixture settings failed');
  });
  await page.goto(base+'/exec');
  await expect(page.frameLocator('iframe').locator('#liveNext')).toContainText('天');
 }
 for(const name of ['安安','阿辰','小禾','小展','小琪','小雅','阿光','MIMI','小葵']){
  const admin=['安安','阿辰','小禾'].includes(name);
  const guests=!['阿光','MIMI'].includes(name);
  const rolePage=await browser.newPage({viewport:{width:375,height:812}});
  try{
   rolePage.on('pageerror',e=>errors.push(e.message));
   const url=(await (await rolePage.request.get(base+'/__test/invite/'+encodeURIComponent(name))).json()).result.url;
   await rolePage.goto(url);
   const ui=rolePage.frameLocator('iframe');
   await expect(ui.locator('#mast')).toContainText(name);
   await expect(ui.locator('.journal-hero')).toBeVisible();
   await expect(ui.locator('#mobile svg')).toHaveCount(4+Number(admin)+Number(guests));
   await expect(ui.locator('#mobile [data-action="page:guests"]')).toHaveCount(Number(guests));
   await expect(ui.locator('#mobile [data-action="page:manage"]')).toHaveCount(Number(admin));
   await expect(ui.locator('.journal-hero').getByText(/已到場/)).toHaveCount(Number(guests));
   await expect(ui.locator('[data-action="startevent"]')).toHaveCount(Number(admin));
   await expect(ui.locator('#trainingBar')).toBeHidden();
   await ui.locator('#mobile [data-action="page:chat"]').click();
   await expect(ui.locator('[data-action="announce"]')).toHaveCount(Number(admin));
  }finally{await rolePage.close()}
 }
 console.log('GAS production role views passed: 9');
 await writeFile(dir+'/report.json',JSON.stringify({rows,errors,sends},null,2));
 console.log(rows.length,'views',errors,'double click writes',sends,rows.filter(r=>r.overflow>1||r.height<90));
 expect(errors).toEqual([]);expect(rows.filter(r=>r.overflow>1||r.height<90)).toEqual([]);
}finally{await browser?.close();server.kill()}
