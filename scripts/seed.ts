import { Store } from '../src/server/store.js';
const mode=process.env.APP_MODE==='production'?'production':'training';
const store=new Store(process.env.DATA_DIR||`data/${mode}`,mode),s=store.read();
console.log(JSON.stringify({mode,revision:s.revision,people:s.people.length,guests:s.guests.length,message:'Seed 完成；既有設定及操作資料保留。'}));store.close();
