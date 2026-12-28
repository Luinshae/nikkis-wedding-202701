import express from 'express';
import {mkdirSync,rmSync} from 'node:fs';
import {generateVAPIDKeys} from 'web-push';
import {Store} from '../src/server/store.ts';
import {PushService} from '../src/server/push.ts';
import {createApp} from '../src/server/app.ts';
const directory='test-results/push-ui-data';rmSync(directory,{recursive:true,force:true});mkdirSync(directory,{recursive:true});
const store=new Store(directory,'training');let now=Date.now();
// Explicit transport stub: browser UI tests are NOT physical phone delivery tests.
const push=new PushService(store,{...generateVAPIDKeys(),subject:'mailto:test@example.com',origin:'http://127.0.0.1:4316',isolated:true},async()=>{},()=>now);
const app=express();app.post('/__test/advance',async(_req,res)=>{now+=46000;await push.tick();res.json({ok:true});});
app.use(createApp(store,'http://127.0.0.1:4316',{push,polling:true}));
const server=app.listen(4316,'127.0.0.1');
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{push.stop();server.closeAllConnections();server.close(()=>{store.close();process.exit(0);});});
