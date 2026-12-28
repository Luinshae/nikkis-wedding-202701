import { backup } from 'node:sqlite';
import { mkdirSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { Store } from '../src/server/store.js';
const mode=process.env.APP_MODE==='production'?'production':'training',directory=process.env.DATA_DIR||`data/${mode}`;
const out=process.argv[2];if(!out)throw new Error('用法：npm run backup -- /absolute/backup-directory');
const store=new Store(directory,mode);mkdirSync(out,{recursive:true,mode:0o700});
await backup(store.db,join(out,'event.sqlite'));cpSync(join(directory,'files'),join(out,'files'),{recursive:true});store.close();console.log('資料庫與資源檔案已備份。');
