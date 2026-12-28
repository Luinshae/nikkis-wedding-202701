import { readFile, writeFile, mkdir, cp } from 'node:fs/promises';
import { parse } from 'acorn';
import { build } from 'esbuild';
const source=await readFile('src/client/prototype.raw.js','utf8');
const ast=parse(source,{ecmaVersion:'latest'});
const omit=new Set(['initial','log','msg','baseAction','action','commitDelay','ackNotice','markChatRead','markNoticeOpened','unread','login','invite','previewDelay','requestNotify','requestHistory']);
const chunks=[];
for(const node of ast.body){
  let code=source.slice(node.start,node.end);
  if(node.type==='FunctionDeclaration'&&omit.has(node.id.name))continue;
  if(node.type==='VariableDeclaration'){
    const name=node.declarations[0].id.name;
    if(name==='names')continue;
    if(name==='D'){chunks.push('let D={activities:[],tasks:[],resources:[]};');continue;}
    if(name==='people'){chunks.push('let people=[];');continue;}
    if(name==='state')code=code.replace('state=initial(),person=people[0]','state,person');
  }
  if(node.type==='ExpressionStatement'&&(/^(document.addEventListener\("click"|el\("persona"\)|el\("loginPreview"\)|el\("reset"\)|render\(\))/.test(code)))continue;
  code=code.replaceAll('示範目前時間','目前時間').replaceAll('示範限制','需另行協調').replaceAll('（示範）','').replaceAll('本次示範操作紀錄','伺服器操作紀錄').replaceAll(' · 模擬名單','').replaceAll('僅示意，未核發真實憑證','帳號、邀請及角色權限').replaceAll('示範使用4桌 · 實際桌數未定案','依實際桌次逐桌確認').replaceAll('UI 0.9 · 模擬資料，未連接 GAS','王周府・家宴｜資料由工作台同步').replaceAll('示範名單','應到人數').replaceAll('模擬名單，不代表實際到場人數','依各場次報到紀錄統計').replaceAll('<time>示範 ','<time>');
  code=code.replace("'<div class=\"dlg-head\"><h2>'","'<div class=\"dlg-head\"><h2 id=\"dialogTitle\">'");
  code=code.replaceAll('a.id===state.current||state.actualStarts[a.id]!=null','a.id===state.current&&state.started||state.actualStarts[a.id]!=null');
  code=code.replaceAll('state.current===t.trigger||state.completed.includes(t.trigger)','state.current===t.trigger&&state.started||state.completed.includes(t.trigger)');
  code=code.replaceAll('const running=id===state.current,','const running=id===state.current&&state.started,');
  chunks.push(code);
}
await mkdir('dist/public',{recursive:true});
await mkdir('dist/generated',{recursive:true});
await writeFile('dist/generated/views.js',chunks.join('\n\n'));
const app=chunks.join('\n\n')+'\n'+await readFile('src/client/app.js','utf8')+(process.env.PUSH_BUILD==='1'?'\n'+await readFile('src/client/push.js','utf8')+'\n'+await readFile('src/client/live.js','utf8')+'\n'+await readFile('src/client/training-notices.js','utf8')+'\n'+await readFile('src/client/journal.js','utf8'):'');
await build({stdin:{contents:app,resolveDir:process.cwd(),sourcefile:'family-event.js'},bundle:true,format:'iife',target:['es2022'],outfile:'dist/public/app.js',minify:false,sourcemap:false});
await writeFile('dist/public/app.css',(await readFile('src/client/design.css','utf8'))+'\n'+await readFile('src/client/app.css','utf8')+(process.env.PUSH_BUILD==='1'?await readFile('src/client/live.css','utf8')+'\n'+await readFile('src/client/journal.css','utf8'):''));
await cp('public','dist/public',{recursive:true});
if(process.env.PUSH_BUILD==='1'){
  const sw=(await readFile('public/sw.js','utf8')).replace("family-shell-v1","family-push-shell-v1");
  await writeFile('dist/public/sw.js',sw+'\n'+await readFile('src/client/push-sw.js','utf8'));
  const manifest=JSON.parse(await readFile('public/manifest.webmanifest','utf8'));
  manifest.id='/';manifest.name='王周府・家宴｜隔離推播測試';manifest.short_name='家宴推播測試';
  manifest.icons=[{src:'/push/icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},{src:'/push/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'}];
  await writeFile('dist/public/manifest.webmanifest',JSON.stringify(manifest));
  await writeFile('dist/public/index.html',(await readFile('public/index.html','utf8')).replace('</head>','<link rel="apple-touch-icon" href="/push/icon-192.png"><meta name="apple-mobile-web-app-capable" content="yes"></head>'));
}
console.log('UI built from V0.9 render functions; production mutations use server commands.');
