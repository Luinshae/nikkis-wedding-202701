import { Store } from '../src/server/store.js';
const name=process.argv[2];if(!name)throw new Error('用法：APP_MODE=production DATA_DIR=... npm run bootstrap -- 小禾');
const mode=process.env.APP_MODE==='production'?'production':'training',store=new Store(process.env.DATA_DIR||`data/${mode}`,mode);
if(store.db.prepare('SELECT count(*) AS n FROM invites').get()!.n!==0)throw new Error('已有邀請；請由管理介面重新核發。');
const person=store.read().people.find(p=>p.name===name&&p.admin);if(!person)throw new Error('只能為既有管理者建立第一張邀請。');
const invite=store.invite(name,name);console.log(`一次性邀請（72 小時有效，請私下保存）：\n${process.env.APP_ORIGIN||'http://127.0.0.1:4310'}/#invite=${invite.value}`);store.close();
