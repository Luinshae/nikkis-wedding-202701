import express, {type RequestHandler} from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {z,ZodError} from 'zod';
import {Store,hash} from './store.js';
import {PushService,installPushRoutes} from './push.js';
import {AppError,assert} from '../shared/model.js';

// Deliberately NOT createApp(): there are no event/state/export/file/command APIs,
// original frontend files, real people, event records or Google credentials here.
export function createPushProbe(store:Store,push:PushService,origin:string){
  const app=express(),secure=new URL(origin).protocol==='https:';
  app.disable('x-powered-by');
  app.use(helmet({contentSecurityPolicy:{directives:{defaultSrc:["'self'"],scriptSrc:["'self'"],styleSrc:["'self'"],imgSrc:["'self'"],connectSrc:["'self'"],objectSrc:["'none'"],frameAncestors:["'none'"],upgradeInsecureRequests:secure?[]:null}},hsts:secure?undefined:false,referrerPolicy:{policy:'no-referrer'}}));
  app.use(express.json({limit:'8kb'}),cookieParser());
  app.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  const buckets=new Map<string,{count:number,until:number}>();
  app.use('/api',(req,res,next)=>{const key=req.ip||'local',now=Date.now();let r=buckets.get(key);if(!r||r.until<now){r={count:0,until:now+60000};buckets.set(key,r);}if(++r.count>150){res.status(429).json({error:'請稍後再試'});return;}next();});
  const originCheck=(req:express.Request)=>assert(req.get('origin')===origin&&req.get('x-family-request')==='1',403,'請由測試頁提交。');
  const auth:RequestHandler=(req,res,next)=>{try{res.locals.session=store.authenticate(req.cookies.family_session);if(req.method!=='GET'){originCheck(req);assert(req.get('x-csrf-token')===res.locals.session.csrf,403,'請重新登入。');}next();}catch(e){next(e);}};
  const admin:RequestHandler=(_req,_res,next)=>next(new AppError(403,'此測試站沒有管理者或活動資料。'));
  app.get('/api/health',(_req,res)=>res.json({ok:true,probe:true,realEventData:false}));
  app.post('/api/auth/invite',(req,res)=>{originCheck(req);const code=z.string().min(32).max(100).parse(req.body.code);const s=code.startsWith('install_')?push.redeemInstall(code):store.redeem(code);res.cookie('family_session',s.value,{httpOnly:true,secure,sameSite:'lax',path:'/',expires:new Date(s.expires)}).json({ok:true});});
  app.get('/api/session',auth,(_req,res)=>res.json({person:res.locals.session.person.name,csrf:res.locals.session.csrf,expires:res.locals.session.expires}));
  app.post('/api/auth/logout',auth,(req,res)=>{store.db.prepare('DELETE FROM sessions WHERE hash=?').run(hash(req.cookies.family_session));push.reconcile();res.clearCookie('family_session',{path:'/'}).json({ok:true});});
  if(push.config.signals)app.post('/api/probe/link',auth,(req,res)=>res.json(push.linkProbe(req.cookies.family_session,req.body)));
  installPushRoutes(app,push,auth,admin);
  for(const [route,file] of [['/','index.html'],['/probe.js','probe.js'],['/probe.css','probe.css']])app.get(route,(_req,res)=>res.sendFile(resolve('src/push-probe',file)));
  app.get('/sw.js',(_req,res)=>res.type('application/javascript').send(readFileSync('src/client/push-sw.js','utf8').replaceAll('王周府・家宴｜推播測試','手機推播驗收')));
  app.get('/manifest.webmanifest',(_req,res)=>res.type('application/manifest+json').json({id:'/push-probe',name:'手機推播驗收',short_name:'推播測試',start_url:'/',scope:'/',display:'standalone',theme_color:'#536B5A',background_color:'#F8F7F3',icons:[192,512].map(n=>({src:'/push/icon-'+n+'.png',sizes:n+'x'+n,type:'image/png'}))}));
  for(const n of [192,512])app.get('/push/icon-'+n+'.png',(_req,res)=>res.sendFile(resolve('public/push/icon-'+n+'.png')));
  app.use((_req,res)=>res.status(404).json({error:'測試路徑不存在'}));
  app.use((e:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{
    if(e instanceof AppError){res.status(e.status).json({error:e.message});return;}
    if(e instanceof ZodError||e instanceof SyntaxError){res.status(422).json({error:'請檢查輸入資料'});return;}
    res.status(500).json({error:'測試服務暫時無法使用'});
  });return app;
}
