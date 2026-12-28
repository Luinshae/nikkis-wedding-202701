import {DatabaseSync} from 'node:sqlite';
import {writeFileSync,renameSync} from 'node:fs';
import {rehearsalReader} from '../src/server/rehearsal-relay.ts';
const [dir,person]=process.argv.slice(2);
if(!/^live-preview-[a-zA-Z0-9]+$/.test(dir)||!person)throw Error('Missing rehearsal or recipient');
const db=new DatabaseSync('.local/push/'+dir+'/event.sqlite',{readOnly:true});
const read=rehearsalReader(db,person),path='.local/push/rehearsal-signals.json';
function sync(){
 const frame=read();
 writeFileSync(path+'.tmp',JSON.stringify(frame),{mode:0o600});
 renameSync(path+'.tmp',path);
}
sync();console.log('Isolated event signals active');
setInterval(()=>{try{sync()}catch{console.error('Rehearsal signal paused')}},1000);
