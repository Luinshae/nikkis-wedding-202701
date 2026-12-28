import { resolve } from 'node:path';
import { Store } from './store.js';
import { createApp } from './app.js';
import { assert } from '../shared/model.js';
const mode=process.env.APP_MODE||'training';assert(mode==='training'||mode==='production',500,'APP_MODE 必須為 training 或 production。');
const host=process.env.HOST||'127.0.0.1',port=Number(process.env.PORT)||4310;
assert(mode!=='training'||['127.0.0.1','localhost','::1'].includes(host),500,'演練模式僅允許綁定本機。公開預覽請使用獨立正式模式及邀請。');
const origin=process.env.APP_ORIGIN||`http://127.0.0.1:${port}`;
const store=new Store(resolve(process.env.DATA_DIR||`data/${mode}`),mode),app=createApp(store,origin);
const server=app.listen(port,host,()=>console.log(`Family Event (${mode}) ${origin}`));
function stop(){server.close(()=>{store.close();process.exit(0);});server.closeAllConnections();}
process.on('SIGTERM',stop);process.on('SIGINT',stop);
