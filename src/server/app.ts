import express, { type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import QRCode from 'qrcode';
import { OAuth2Client } from 'google-auth-library';
import { z, ZodError } from 'zod';
import { randomUUID, randomBytes } from 'node:crypto';
import { existsSync, writeFileSync, unlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { Store, hash, token } from './store.js';
import { seed } from './seed.js';
import { commandSchema } from './commands.js';
import { AppError, assert } from '../shared/model.js';
import { nowMinute, planDelay } from '../shared/rules.js';
import { installPushRoutes, type PushService } from './push.js';

export function createApp(store:Store,origin:string,options:{push?:PushService,polling?:boolean}={}){
  const app=express(),secure=new URL(origin).protocol==='https:',sessionCookie='family_session';
  if(store.mode==='production')assert(secure,500,'正式模式要求 HTTPS APP_ORIGIN。');
  app.disable('x-powered-by');if(process.env.TRUST_PROXY==='1')app.set('trust proxy',1);
  app.use(helmet({contentSecurityPolicy:{directives:{defaultSrc:["'self'"],scriptSrc:["'self'"],styleSrc:["'self'","'unsafe-inline'"],imgSrc:["'self'",'data:','blob:'],connectSrc:["'self'"],fontSrc:["'self'"],objectSrc:["'none'"],frameAncestors:["'none'"],baseUri:["'self'"],formAction:["'self'"],upgradeInsecureRequests:secure?[]:null}},hsts:secure?undefined:false,referrerPolicy:{policy:'no-referrer'}}));
  app.use(cookieParser());app.use(express.json({limit:'2mb'}));
  app.use('/api',(_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  const rate=new Map<string,{count:number;until:number}>();
  app.use('/api',(req,res,next)=>{
    const bucket=(req.ip||'local')+(req.path.startsWith('/auth')?':auth':':api'),now=Date.now();
    if(rate.size>10000)for(const [k,v] of rate)if(v.until<now)rate.delete(k);
    let r=rate.get(bucket);if(!r||r.until<now){r={count:0,until:now+60000};rate.set(bucket,r);}
    if(++r.count>(req.path.startsWith('/auth')?80:1500)){res.status(429).json({error:'操作過於頻繁，請稍後重試。',code:'RATE_LIMIT'});return;}next();
  });
  const originCheck=(req:Request)=>assert(req.get('origin')===origin&&req.get('x-family-request')==='1',403,'請由工作台提交操作。','CSRF');
  const auth=(req:Request,res:Response,next:NextFunction)=>{try{res.locals.session=store.authenticate(req.cookies[sessionCookie]);if(!['GET','HEAD'].includes(req.method)){originCheck(req);assert(req.get('x-csrf-token')===res.locals.session.csrf,403,'登入驗證已更新，請重新載入。','CSRF');}next();}catch(e){next(e);}};
  const admin=(_req:Request,res:Response,next:NextFunction)=>{try{assert(res.locals.session.person.admin,403,'僅管理者可使用此功能。','FORBIDDEN');next();}catch(e){next(e);}};
  const setSession=(res:Response,s:ReturnType<Store['session']>)=>res.cookie(sessionCookie,s.value,{httpOnly:true,sameSite:'lax',secure,path:'/',expires:new Date(s.expires)});
  const multiDevice=store.mode==='training';
  const googleEnabled=!!(process.env.GOOGLE_CLIENT_ID&&process.env.GOOGLE_CLIENT_SECRET);
  const google=()=>new OAuth2Client(process.env.GOOGLE_CLIENT_ID,process.env.GOOGLE_CLIENT_SECRET,origin+'/api/auth/google/callback');
  app.get('/api/health',(_req,res)=>res.json({ok:true,mode:store.mode,revision:store.read().revision}));
  app.get('/api/config',(_req,res)=>res.json({mode:store.mode,multiDevice,googleEnabled,pushEnabled:!!options.push,pushIsolated:!!options.push,polling:!!options.polling,people:store.mode==='training'?seed.people.map(p=>({name:p.name,role:p.role})):[]}));
  app.post('/api/auth/training',(req,res)=>{originCheck(req);assert(store.mode==='training',404,'路徑不存在。');const name=z.string().parse(req.body.name);setSession(res,store.session(name,'training',req.body.remember===true));res.json({ok:true});});
  app.post('/api/auth/invite',(req,res)=>{originCheck(req);const code=z.string().trim().min(32).max(200).parse(req.body.code);setSession(res,options.push&&code.startsWith('install_')?options.push.redeemInstall(code):store.redeem(code,req.body.remember===true));res.json({ok:true});});
  if(multiDevice){
    const attempts=new Map<string,{until:number,count:number}>();
    app.post('/api/auth/personal',(req,res)=>{
      originCheck(req);
      const ip=req.ip||'local',now=Date.now();
      for(const [key,v] of attempts)if(v.until<=now)attempts.delete(key);
      const bucket=attempts.get(ip)??{until:now+600000,count:0};
      attempts.set(ip,bucket);
      assert(bucket.count<8,429,'嘗試次數過多，請稍後再試。');
      bucket.count++;
      const code=z.string().max(64).parse(req.body.code).replace(/[ -]/g,'').toLowerCase();
      const row=store.db.prepare('SELECT person FROM personal_codes WHERE digest=?').get(hash(code));
      assert(row,401,'個人代碼無效，請確認或向管理者取得新代碼。');
      setSession(res,store.session(String(row.person),'personal',req.body.remember===true));
      bucket.count--;
      res.json({ok:true});
    });
    app.post('/api/access',auth,(req,res)=>{
      const {name,action}=z.object({name:z.string(),action:z.enum(['rotate','remove','others'])}).parse(req.body);
      const actor=res.locals.session.person;
      assert(actor.admin||name===actor.name,403,'沒有權限管理此帳號。');
      const result=store.transaction(()=>{
        const state=store.read();
        store.actor(state,name);
        const keep=hash(req.cookies[sessionCookie]);
        let code:string|undefined;
        if(action==='others'){
          store.db.prepare('DELETE FROM sessions WHERE person=? AND hash<>?').run(name,keep);
        }else{
          store.db.prepare('DELETE FROM personal_codes WHERE person=?').run(name);
          store.db.prepare("DELETE FROM sessions WHERE person=? AND source='personal' AND hash<>?").run(name,keep);
          if(action==='rotate'){
            code=randomBytes(12).toString('hex');
            store.db.prepare('INSERT INTO personal_codes VALUES(?,?)').run(name,hash(code));
          }
        }
        store.audit(state,actor.name,({rotate:'換發個人代碼',remove:'停用個人代碼',others:'登出其他裝置'})[action]+' · '+name,'access.'+action,name);
        store.save(state);
        return {ok:true,code};
      });
      res.json(result);
    });
  }
  app.get('/api/auth/google',async(req,res)=>{
    assert(googleEnabled,503,'尚未設定獨立 Google OAuth 專案。');
    const client=google(),state=token(),browser=(multiDevice&&req.query.remember==='1'?'long.':'short.')+token(),codes=await client.generateCodeVerifierAsync();let person:string|null=null;
    if(req.query.link==='1')person=store.authenticate(req.cookies[sessionCookie]).person.name;
    store.db.prepare('INSERT INTO oauth_states(hash,browser_hash,person,verifier,expires) VALUES(?,?,?,?,?)').run(hash(state),hash(browser),person,codes.codeVerifier,Date.now()+600000);
    res.cookie('family_oauth',browser,{httpOnly:true,sameSite:'lax',secure,maxAge:600000,path:'/api/auth/google'});
    res.redirect(client.generateAuthUrl({scope:['openid','email','profile'],state,code_challenge:codes.codeChallenge,code_challenge_method:'S256' as any,prompt:'select_account'}));
  });
  app.get('/api/auth/google/callback',async(req,res)=>{
    try{
      assert(googleEnabled,503,'尚未設定 Google 登入。');const state=z.string().parse(req.query.state),code=z.string().parse(req.query.code),browser=req.cookies.family_oauth;
      const row=store.transaction(()=>{const r=store.db.prepare('SELECT * FROM oauth_states WHERE hash=? AND expires>?').get(hash(state),Date.now());assert(r&&browser&&r.browser_hash===hash(browser),401,'Google 登入工作階段不符或已到期。');store.db.prepare('DELETE FROM oauth_states WHERE hash=?').run(hash(state));return r;});
      const client=google(),{tokens}=await client.getToken({code,codeVerifier:String(row.verifier)});assert(tokens.id_token,401,'Google 未提供身分憑證。');
      const ticket=await client.verifyIdToken({idToken:tokens.id_token,audience:process.env.GOOGLE_CLIENT_ID});const payload=ticket.getPayload();assert(payload?.sub&&payload.email_verified,401,'Google 帳號尚未驗證。');
      const name=store.transaction(()=>{
        const s=store.read();let p=s.people.find(p=>p.googleSub===payload.sub);
        if(row.person){const current=store.authenticate(req.cookies[sessionCookie]);assert(current.person.name===row.person,401,'綁定帳號的登入狀態已失效。');assert(!p||p.name===row.person,409,'此 Google 帳號已綁定其他人員。');p=store.actor(s,String(row.person));assert(!p.googleSub||p.googleSub===payload.sub,409,'已綁定其他 Google 帳號。');p.googleSub=payload.sub;p.email=payload.email;store.audit(s,p.name,'綁定 Google 帳號','auth.link',p.name);store.save(s);}
        assert(p&&!p.disabled,403,'此 Google 帳號尚未受邀。請先使用個人邀請登入並綁定帳號。');return p.name;
      });
      setSession(res,store.session(name,'google',browser.startsWith('long.')));res.clearCookie('family_oauth',{path:'/api/auth/google'});res.redirect('/');
    }catch(e){const message=e instanceof AppError?e.message:'Google 驗證失敗，請重新登入。';res.redirect('/?authError='+encodeURIComponent(message));}
  });
  app.post('/api/auth/logout',auth,(req,res)=>{store.db.prepare('DELETE FROM sessions WHERE hash=?').run(hash(req.cookies[sessionCookie]));res.clearCookie(sessionCookie,{path:'/'});res.json({ok:true});});
  app.get('/api/session',auth,(_req,res)=>res.json({person:res.locals.session.person.name,csrf:res.locals.session.csrf,expires:res.locals.session.expires,googleEnabled}));
  app.get('/api/state',auth,(_req,res)=>{
    const snapshot=store.snapshot(res.locals.session.person.name);
    res.json(options.push?{...snapshot,dashboard:options.push.dashboard(snapshot)}:snapshot);
  });
  if(options.push)installPushRoutes(app,options.push,auth,admin);
  app.post('/api/commands',auth,(req,res)=>res.json(store.command(res.locals.session.person.name,commandSchema.parse(req.body))));
  app.get('/api/commands/:id',auth,(req,res)=>{const receipt=store.db.prepare('SELECT revision FROM command_receipts WHERE actor=? AND command_id=?').get(res.locals.session.person.name,String(req.params.id));assert(receipt,404,'伺服器尚未確認此操作。','NO_RECEIPT');res.json({revision:Number(receipt.revision),confirmed:true});});
  app.post('/api/schedule/preview',auth,admin,(req,res)=>{const v=z.object({id:z.string(),minutes:z.number().int()}).parse(req.body),s=store.read();res.json({shifts:planDelay(seed,s,v.id,v.minutes,nowMinute(s,store.mode)),version:s.versions.schedule||0});});
  app.get('/api/events',auth,(req,res)=>{
    res.set({'Content-Type':'text/event-stream','Connection':'keep-alive','X-Accel-Buffering':'no'});res.flushHeaders();let last=-1,ticks=0;
    const send=()=>{try{store.authenticate(req.cookies[sessionCookie]);const revision=store.read().revision;if(last!==revision){last=revision;res.write(`event: revision\ndata: ${revision}\n\n`);}else if(++ticks%15===0)res.write(': heartbeat\n\n');}catch{res.write('event: revoked\ndata: logout\n\n');res.end();}};
    send();const interval=setInterval(send,1000);req.on('close',()=>clearInterval(interval));
  });
  app.get('/api/invites',auth,admin,(_req,res)=>res.json(store.inviteList()));
  app.post('/api/invites',auth,admin,async(req,res)=>{const name=z.string().parse(req.body.name),invite=store.invite(name,res.locals.session.person.name),url=origin+'/#invite='+invite.value;res.json({...invite,url,qr:await QRCode.toDataURL(url,{width:256,margin:2,errorCorrectionLevel:'M'})});});
  app.post('/api/invites/revoke',auth,admin,(req,res)=>{store.revoke(z.string().parse(req.body.name),res.locals.session.person.name);res.json({ok:true});});
  app.put('/api/resources/:id/file',auth,admin,express.raw({type:'application/octet-stream',limit:`${Math.min(200,Number(process.env.MAX_UPLOAD_MB)||50)}mb`}),(req,res)=>{
    const id=String(req.params.id),name=decodeURIComponent(req.get('x-file-name')||'file'),type=req.get('x-file-type')||'application/octet-stream';
    assert(seed.resources.some(r=>r.id===id),404,'資源不存在。');assert(Buffer.isBuffer(req.body)&&req.body.length,422,'請選擇檔案。');
    assert(/\.(pdf|txt|csv|png|jpe?g|webp|mp4|mov|mp3|m4a|wav|zip|docx|xlsx|pptx)$/i.test(name)&&name.length<240,422,'此檔案格式不支援。');
    const fileId=randomUUID(),path=join(store.directory,'files',fileId);writeFileSync(path,req.body,{mode:0o600});
    try{store.transaction(()=>{const s=store.read();assert(Number(req.get('x-expected-version'))===(s.versions['resource:'+id]||0),409,'資源已更新，請重新載入。','CONFLICT');s.resourceEdits[id]={...s.resourceEdits[id],file:{id:fileId,name,size:req.body.length,type}};s.versions['resource:'+id]=(s.versions['resource:'+id]||0)+1;store.audit(s,res.locals.session.person.name,'上傳資源檔案 '+id,'resource.upload',id);store.save(s);});}catch(e){unlinkSync(path);throw e;}res.json({ok:true});
  });
  app.get('/api/resources/:id/file',auth,(req,res)=>{const file=store.read().resourceEdits[String(req.params.id)]?.file;assert(file,404,'此資源尚未附上檔案。');res.set('Content-Type','application/octet-stream');res.download(join(store.directory,'files',file.id),file.name);});
  app.get('/api/export',auth,admin,(_req,res)=>{const s=store.read();s.people=s.people.map(({googleSub,email,...p})=>p);res.attachment('family-event-backup.json').json({schema:1,mode:store.mode,exportedAt:new Date().toISOString(),data:seed,state:s});});
  app.get('/api/offline-rundown',auth,(_req,res)=>{const s=store.snapshot(res.locals.session.person.name);res.attachment('family-event-rundown.json').json(s);});
  app.get('/manifest.webmanifest',(_req,res)=>res.type('application/manifest+json').sendFile(resolve(options.push?'dist/public/manifest.webmanifest':'public/manifest.webmanifest')));
  const root=existsSync(resolve('dist/public/app.js'))?resolve('dist/public'):resolve('public');
  app.use(express.static(root,{index:false,maxAge:0,setHeaders(res,path){if(path.endsWith('sw.js'))res.setHeader('Cache-Control','no-cache');}}));
  if(store.mode==='training')app.get('/reference',(_req,res)=>{res.set('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'");res.sendFile(resolve('Family-Event-UI-Prototype-V0.9.html'));});
  app.get('/',(_req,res)=>res.sendFile(join(root,'index.html')));
  app.use((_req,res)=>res.status(404).json({error:'路徑不存在。',code:'NOT_FOUND'}));
  app.use((e:unknown,_req:Request,res:Response,_next:NextFunction)=>{
    if(res.headersSent){res.end();return;}
    if(e instanceof ZodError){res.status(422).json({error:e.issues.map(i=>i.path.join('.')+': '+i.message).join('；'),code:'VALIDATION'});return;}
    if(e instanceof AppError){res.status(e.status).json({error:e.message,code:e.code});return;}
    if(e instanceof SyntaxError){res.status(400).json({error:'資料格式錯誤。',code:'VALIDATION'});return;}
    if((e as {type?:string})?.type==='entity.too.large'){res.status(413).json({error:'資料或檔案超過大小限制。',code:'SIZE'});return;}
    console.error('Request failed:',e instanceof Error?e.name:'Unknown');res.status(500).json({error:'伺服器暫時無法完成操作，請重試。',code:'SERVER'});
  });
  return app;
}
