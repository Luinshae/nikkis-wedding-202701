import {test,expect} from '@playwright/test';
test('V16 local clock, manual start, role preview and shared-state isolation',async({browser})=>{
 test.skip(process.env.V16_CLOCK!=="1");
 for(const name of ['小綠','姵吟','啓瑋','Hu','婕儀','靖翔','黃囍','承偉','KOKO','資頤','曉萍']){
 const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:"reduce"});
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message))
 const r=await(await page.request.get('/__test/invite/'+encodeURIComponent(name))).json()
 await page.goto(r.result.url.replace(/^.*\/exec/,'/exec'))
 const ui=page.frameLocator('iframe'),me=ui.locator('.me'),bar=ui.locator('.practice-label')
 await expect(me).toContainText(name)
 const action=(k:string)=>ui.locator('[data-action="'+k+'"]')
 const menu=async()=>{await me.click();await action('rehearse').click()}
 await expect(action('rehearse')).toHaveCount(0)
 if(!['姵吟','啓瑋','小綠'].includes(name)){
 await me.click();await expect(action('rehearse')).toHaveCount(0);await expect(bar).toHaveCount(0)
 }else{
 await expect(bar).toContainText('07:00')
 await expect(ui.locator('.headline')).toContainText('等待開始')
 await menu()
 const input=ui.locator('#planTime')
 await expect(input).toHaveValue('07:00')
 for(const width of [320,390,430]){
 await page.setViewportSize({width,height:844})
 expect(await ui.locator('dialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBeTruthy()
 }
 await action('practiceTime:15').click();await expect(input).toHaveValue('07:15')
 await action('practiceTime:-15').click();await expect(input).toHaveValue('07:00')
 await ui.locator('#planPerson').selectOption('Hu');await input.fill('07:05')
 await action('practiceTime:0').click()
 await expect(bar).toContainText('07:05')
 const commands:string[]=[];page.on('request',req=>{if(req.postData()?.includes('/api/commands'))commands.push(req.url())})
 await action('go').click()
 await expect(ui.locator('.when')).toContainText('07:05')
 const tick=action('tick:P01-R01@Hu')
 await tick.click();await expect(tick).toHaveAttribute('aria-checked','true')
 await menu();await input.fill('09:00');await action('practiceTime:0').click()
 await expect(ui.locator('.headline')).toHaveText('啓瑋梳化')
 await expect(tick).toHaveAttribute('aria-checked','true')
 expect(commands).toEqual([])
 await menu();await action('realclock').click()
 await expect(bar).toHaveCount(0)
 await expect(ui.locator('.headline')).not.toHaveText('啓瑋梳化')
 await menu();await action('startpractice').click()
 await expect(bar).toContainText('07:00')
 }
 expect(errors).toEqual([]);await page.close()
 }
})
