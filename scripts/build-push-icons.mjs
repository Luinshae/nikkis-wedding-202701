// Rasterize the existing SVG app identity for iOS/Android installation.
import {chromium} from '@playwright/test';
import {mkdir,readFile} from 'node:fs/promises';
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  await mkdir('public/push',{recursive:true});
  const svg=await readFile('public/icon.svg','utf8');
  for(const size of [192,512]){
    const page=await browser.newPage({viewport:{width:size,height:size},deviceScaleFactor:1});
    await page.setContent('<style>html,body{margin:0;background:#F2EBDD}svg{display:block;width:100vw;height:100vh}</style>'+svg);
    await page.screenshot({path:'public/push/icon-'+size+'.png'});await page.close();
  }
}finally{await browser.close();}
