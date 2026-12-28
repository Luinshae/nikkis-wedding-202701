import {test,expect} from '@playwright/test';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
test('large-data UI: all main pages, 35 activity details, 33 resources, search and input under CPU throttling',async({page,context})=>{
 test.setTimeout(240000);
 await page.request.post('/__test/capacity');
 const invite=await (await page.request.get('/__test/invite/'+encodeURIComponent('小綠'))).json();
 const cdp=await context.newCDPSession(page);await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(invite.result.url);
 const app=page.frameLocator('iframe');await expect(app.locator('#mast')).toContainText('小綠');
 const frame=page.frames().find(f=>f.url().includes('/frame'))!;
 const rows:{name:string,ms:number}[]=[];
 async function paint(){await frame.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));}
 async function openPage(name:string){
   const target=app.locator('[data-action="page:'+name+'"]').filter({visible:true}).first();
   if(!await target.count())await app.locator('#mobile [data-action="page:'+(name==='resources'?'work':'manage')+'"]').click();
   const start=performance.now();await target.click();await paint();rows.push({name:'page:'+name,ms:Math.round(performance.now()-start)});
 }
 for(const name of ['home','rundown','work','chat','guests','manage','people','logs','tables','resources'])await openPage(name);
 const seed=JSON.parse(readFileSync('seed/event.json','utf8'));
 await openPage('rundown');
 for(const activity of seed.activities){
   const start=performance.now();await app.locator('[data-action="activity:'+activity.id+'"]').first().click();
   await expect(app.locator('#modal')).toBeVisible();await paint();
   rows.push({name:'activity:'+activity.id,ms:Math.round(performance.now()-start)});
   await app.locator('#modal [data-action="close"]').first().click();
 }
 await openPage('resources');
 for(const resource of seed.resources){
   const start=performance.now();await app.locator('#main [data-action="resource:'+resource.id+'"]').click();
   await expect(app.locator('#modal')).toBeVisible();await paint();
   rows.push({name:'resource:'+resource.id,ms:Math.round(performance.now()-start)});
   await app.locator('#modal [data-action="close"]').first().click();
 }
 await openPage('guests');
 const start=performance.now();await app.locator('#guestSearch').fill('效能測試賓客100');await paint();
 rows.push({name:'guest-search-2000-records',ms:Math.round(performance.now()-start)});
 await expect(app.locator('#guestRows')).toContainText('效能測試賓客100');
 await expect(app.locator('#guestRows')).not.toContainText('效能測試賓客300');
 await app.locator('#guestSearch').fill('同名賓客');
 const duplicateRows=app.locator('#guestRows .guestrow');
 await expect(duplicateRows).toHaveCount(2);
 for(const [id,count] of [[100,2],[102,5]]){
   const row=duplicateRows.filter({has:app.locator('[data-action="editguest:perf-guest-'+id+'"]')});
   await expect(row).toContainText(count+' 人');
   await expect(row.locator('[data-action^="editguest:"]')).toHaveCount(1);
 }
 expect(await frame.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 expect(errors).toEqual([]);
 mkdirSync('.local/performance-full',{recursive:true});
 writeFileSync('.local/performance-full/local-ui.json',JSON.stringify({cpuSlowdown:4,fixture:{guests:2000,messages:1000,logs:2000,tables:200},rows,errors,passed:true},null,2));
});

test('large guest list keeps full search, complete scroll order and separate sessions',async({page})=>{
 await page.request.post('/__test/capacity');
 const invite=await (await page.request.get('/__test/invite/'+encodeURIComponent('小綠'))).json();
 await page.goto(invite.result.url);
 const app=page.frameLocator('iframe');
 await app.locator('#mobile [data-action="page:guests"]').click();
 const rows=app.locator('#guestRows .guestrow'),search=app.locator('#guestSearch');
 await expect(rows).toHaveCount(48);
 const frame=page.frames().find(f=>f.url().includes('/frame'))!;
 await frame.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
 await expect(rows).toHaveCount(1000);
 await frame.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
 await expect(rows).toHaveCount(48);
 await search.fill('效能測試賓客1998');
 await expect(rows).toHaveCount(1);
 await expect(rows.first()).toContainText('效能測試賓客1998');
 await search.fill('');
 for(let count=48;count<1000;count+=48){
  await app.locator('#pageScroll').evaluate(el=>el.scrollTop=el.scrollHeight);
  await expect(rows).toHaveCount(Math.min(1000,count+48),{timeout:4000});
 }
 const ids=await app.locator('#guestRows [data-action^="editguest:"]').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('data-action')));
 expect(ids).toEqual(Array.from({length:1000},(_,i)=>'editguest:perf-guest-'+i*2));
 await expect(app.locator('#moreGuests')).toHaveCount(0);
 await search.fill('同名賓客');
 await expect(rows).toHaveCount(2);
 await expect(rows.first()).toBeInViewport();
 await app.locator('[data-action="session:晚宴"]').click();
 await expect(rows).toHaveCount(48);
 await search.fill('效能測試賓客1999');
 await expect(rows).toHaveCount(1);
 await expect(rows.first()).toContainText('效能測試賓客1999');
});
