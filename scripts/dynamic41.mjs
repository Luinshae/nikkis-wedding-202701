import {chromium} from 'playwright'
import {readFileSync,mkdtempSync} from 'node:fs'
import {runtime} from '../tests/gas/runtime.mjs'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const rt=runtime(mkdtempSync('test-results/guess-'))
rt.setup()
const link=rt.ownerInvite()
const cred='2'.repeat(64)
const call=(path,body)=>rt.call({token:cred,path,method:'POST',body})
assert(call('/api/auth/invite',{code:link.split('#invite=')[1],credential:cred}).ok)
assert(call('/api/commands',{id:randomUUID(),type:'guest.import',target:'',expected:{guestlist:0},data:{guests:['松松','安安','小橘'].map((name,i)=>({name,id:'qa'+i,table:1,session:'午宴'}))}}).ok)
for(let i=0;i<3;i++){const ticket=call('/api/prediction',{id:'qa'+i,amount:100,version:0}).result.url.split('#ticket=')[1]
assert(call('/api/guess',{ticket,picks:[i===2?5:2,1,0]}).ok)}
const b=await chromium.launch({channel:'chrome'})
try{
async function open(hash,guest=false,width=390){
const p=await b.newPage({viewport:{width,height:790}})
p.setDefaultTimeout(5500)
p.on('pageerror',e=>console.log(e.message.slice(0,120)))
await p.exposeFunction('rpc',q=>{
 if(guest)assert.equal(q.path,'/api/guess')
 const r=rt.call(q)
 if(guest)assert(!/amount|token|version|csrf/.test(JSON.stringify(r)))
 return r
})
const shim='<script>window.google={script:{url:{getLocation:cb=>setTimeout(()=>cb({hash:location.hash.slice(1)}),5)},history:{replace:()=>{}},run:{withSuccessHandler:s=>({withFailureHandler:f=>({familyRpc:q=>rpc(q).then(s,f)})})}}}</script>'
const html=readFileSync('gas-dist/'+(guest?'Guess':'Index')+'.html','utf8').replace('__FAMILY_GAS_BOOTSTRAP__',JSON.stringify({appKey:'isolated',gas:true,configured:true})).replace('<head>','<head>'+shim)
await p.route('https://local.invalid/**',route=>route.fulfill({contentType:'text/html',body:html}))
await p.goto('https://local.invalid/#'+hash)
return p
}
const p=await open(rt.ownerInvite().split('#')[1])
await p.waitForSelector('.me')
if(await p.locator('.practice-label').count()){await p.click('.me');await p.click('[data-action=rehearse]');await p.click('[data-action=realclock]')}
p.on('dialog',d=>d.accept())
await p.click('.me')
await p.click('[data-action=drawpanel]')
await p.evaluate(()=>{window.seen=[];const ctx=CanvasRenderingContext2D.prototype,orig=ctx.fillText;ctx.fillText=function(v,...args){if(!window.seen.includes(v))window.seen.push(v);return orig.call(this,v,...args)}})
await p.click('#sealDraw')
for(let i=0;i<3;i++)await p.click('[data-choice="'+i+'"]')
await p.click('#saveDraw')
await p.click('#playDraw')
await p.click('#drawStage .primary')
await p.waitForTimeout(16700)
const first=await p.innerText('#drawStage section')
const seen=await p.evaluate(()=>window.seen)
assert(seen.includes('松松')&&seen.includes('安安')&&!seen.includes('小橘'))
assert.match(first,/松松|安安/)
assert(seen.indexOf('以上就是猜對的人！')>seen.indexOf('安安'))
await p.click('#drawStage .primary')
await p.waitForTimeout(16600)
assert.equal(await p.innerText('#drawStage section'),first)
console.log('PASS two finalists, excluded partial, delayed reveal, same replay winner')
console.log('PASS isolated draw')
}finally{await b.close()}
