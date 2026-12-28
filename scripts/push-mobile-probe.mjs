import {readSignals} from '../src/server/probe-signals.ts';
// Public surface contains ONLY synthetic device labels and fixed test messages.
// No GAS calls, credentials, event content, family names or original invites.
import {spawn} from 'node:child_process';
import {mkdir,writeFile,open} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID,randomBytes} from 'node:crypto';
import {generateVAPIDKeys} from 'web-push';
import {Store,hash} from '../src/server/store.ts';
import {PushService} from '../src/server/push.ts';
import {createPushProbe} from '../src/server/push-probe.ts';
const port=Number(process.env.PUSH_PORT)||4315;
const directory=resolve('.local/push/mobile-probe-'+Date.now());await mkdir(directory,{recursive:true,mode:0o700});
const log=await open(directory+'/tunnel.log','a',0o600);
const tunnel=spawn(resolve('.local/push/bin/cloudflared'),['tunnel','--no-autoupdate','--url','http://127.0.0.1:'+port,'--protocol','http2'],{stdio:['ignore','pipe','pipe']});
const origin=await new Promise((resolveUrl,reject)=>{
  let output='';const timeout=setTimeout(()=>{tunnel.kill();reject(new Error('HTTPS tunnel startup timed out'));},60000);
  const receive=chunk=>{const t=chunk.toString();void log.write(t);output=(output+t).slice(-10000);const m=output.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);if(m){clearTimeout(timeout);resolveUrl(m[0]);}};
  tunnel.stdout.on('data',receive);tunnel.stderr.on('data',receive);tunnel.on('error',reject);tunnel.on('exit',code=>{clearTimeout(timeout);reject(new Error('HTTPS tunnel exited '+code));});
});
const keys=generateVAPIDKeys();await writeFile(directory+'/vapid.json',JSON.stringify(keys),{mode:0o600});
const store=new Store(directory,'production');
// Wipe the seed identity list before there is any listening socket.
store.transaction(()=>{const s=store.read();s.people=[{name:'iPhone 測試員',kind:'staff',role:'測試裝置'},{name:'Android 測試員',kind:'staff',role:'測試裝置'},{name:'自動測試員',kind:'staff',role:'自動化驗證'}];store.save(s);});
const push=new PushService(store,{...keys,subject:origin,origin,isolated:true,displayTitle:'手機推播驗收',signals:process.env.REHEARSAL_SIGNALS==='1'?readSignals:undefined});
const app=createPushProbe(store,push,origin);
const invites={};for(const [label,person] of [['iphone','iPhone 測試員'],['android','Android 測試員'],['automation','自動測試員']]){
  const value=randomBytes(32).toString('base64url');store.db.prepare('INSERT INTO invites(id,hash,person,expires,revoked,used,created_at) VALUES(?,?,?,?,0,0,?)').run(randomUUID(),hash(value),person,Date.now()+72*3600000,Date.now());invites[label]={person,url:origin+'/#invite='+value};
}
await writeFile(directory+'/invites.json',JSON.stringify(invites,null,2),{mode:0o600});
const server=app.listen(port,'127.0.0.1');await new Promise(r=>server.once('listening',r));push.start();
const metadata={origin,port,directory,runId:push.runId,pid:process.pid,startedAt:new Date().toISOString(),probeOnly:true,realEventData:false,productionChanged:false};
await writeFile('.local/push/mobile-current.json',JSON.stringify(metadata,null,2),{mode:0o600});console.log(JSON.stringify(metadata));
let closing=false;const stop=()=>{if(closing)return;closing=true;push.stop();tunnel.kill('SIGTERM');server.closeAllConnections();server.close(()=>{store.close();void log.close();process.exit(0);});};
process.on('SIGTERM',stop);process.on('SIGINT',stop);tunnel.on('exit',stop);
