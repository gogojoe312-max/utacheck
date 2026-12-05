'use strict';
const playwright=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {checkMemberProtectedStartup}=require('./member-protected-startup-browser-helper.cjs');
const root=path.resolve(__dirname,'..');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost'),file=path.resolve(root,url.pathname==='/'?'index.html':'.'+url.pathname);
 if(req.method!=='GET'||!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
 try{res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}
});

(async()=>{
 const engine=process.env.BROWSER_ENGINE;
 if(!['chromium','webkit'].includes(engine))throw Error('Unsupported browser');
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 let browser,ctx;
 try{
 browser=await playwright[engine].launch({headless:true});
 ctx=engine==='webkit'?await playwright.webkit.launchPersistentContext(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'utacheck-focused-')),{headless:true,viewport:{width:390,height:844},serviceWorkers:'block'}):await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
 await ctx.route('**/*',route=>new URL(route.request().url()).origin===origin && route.request().method()==='GET'?route.continue():route.abort());
 const page=await ctx.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>console.error(e.message));
 try{
 await page.goto(origin);await page.waitForFunction(()=>typeof normalStartupInitialized!=='undefined'&&normalStartupInitialized);
 console.log(JSON.stringify({engine,...await checkMemberProtectedStartup(page,390,{browser})}));
 console.log(JSON.stringify({engine,...await checkMemberEncryptedHome(page,390,{browser})}));
 }catch(error){console.error(await page.evaluate(()=>({startupPhase,idbOK,canWrite:recordingInboxCanWrite(),hold:startupRecoveryNetworkHold,autoPub:S.autoPub,canPublish:RecoveryDelivery.canPublish('rosy'),status:S.recoveryDelivery?.targets?.[0]?.status,failure:S.recoveryDelivery?.targets?.[0]?.lastFailure,view:U.view,diag:startupDiagnostic.stage,groupPending:S.groups.find(g=>g.id==='rosy')?.publishKeyPending})).catch(()=>({closed:true})));throw error;}
 }finally{if(ctx)await ctx.close();if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});


async function checkMemberEncryptedHome(owner,width,{browser}){
 const assert=require('node:assert/strict');
 const app=new URL(owner.url());
 const source='https://gist.githubusercontent.com/qa/'+'c'.repeat(32)+'/raw/utacheck.json';
 const password='検証用の合言葉';
 const title='暗号化した合成曲',memo='暗号化した合成指摘';
 const wire={version:1,authorId:'qa-owner',src:source,groupName:'ロージークロニクル',focusShow:'show',shows:[{id:'show',name:'12/5 合成公演'}],
 lib:[{title,groups:{},order:['相馬'],lines:[['相馬','合成の歌詞']]}],songs:[{showId:'show',libIdx:0}],
 notes:[{songIdx:0,showId:'show',lineIdx:0,memberNames:['相馬'],tags:['good'],memo}],
 members:[{name:'相馬'}],rosters:{'ロージークロニクル':['相馬']},memos:[],gsubs:[],subs:[]};
 const encrypted=await owner.evaluate(async({wire,password})=>sealJSON(wire,password),{wire,password});
 assert.equal(encrypted.enc,1);
 const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
 let offline=false,remoteReads=0,prompts=0;const unexpected=[];
 try{
 await context.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin===app.origin && req.method()==='GET')return route.continue();
  if(url.origin+url.pathname===source && req.method()==='GET'){
   remoteReads++;if(offline)return route.abort();
   return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':app.origin},body:JSON.stringify(encrypted)});
  }
  unexpected.push([req.method(),url.origin]);return route.abort();
 });
 await context.addInitScript(()=>{window.__ownerPaint=false;
 new MutationObserver(()=>{if(document.querySelector('#startup-protection,#startup-backup-check,[data-act="addshow"],[data-act="bkfile"]'))window.__ownerPaint=true;}).observe(document,{childList:true,subtree:true});});
 const page=await context.newPage();page.setDefaultTimeout(10000);
 page.on('dialog',async d=>{if(d.type()==='prompt'){prompts++;await d.accept(password);}else{unexpected.push(['dialog',d.type()]);await d.dismiss();}});
 const link=new URL(app);link.hash='g='+Buffer.from(JSON.stringify({src:source})).toString('base64url');
 await page.goto(link.href);
 const note=page.locator('.member-note').filter({hasText:memo});
 await note.waitFor();
 assert.equal(prompts,1);assert(remoteReads>0);
 await page.waitForFunction(()=>localStorage.getItem('utacheck.member-home:v1')&&Object.keys(localStorage).some(k=>k.startsWith('utacheck.member-cache:v1:')));
 const home=await page.evaluate(()=>localStorage.getItem('utacheck.member-home:v1'));
 assert.deepEqual(JSON.parse(Buffer.from(home.slice(3),'base64url').toString()),{src:source});
 assert.equal(await page.evaluate(()=>window.__ownerPaint),false);
 offline=true;const before=remoteReads;
 await page.reload();await note.waitFor();
 await page.waitForFunction(()=>typeof normalStartupInitialized!=='undefined'&&normalStartupInitialized);
 assert.equal(await page.evaluate(()=>memberReaderActive()),true);
 assert.equal(await page.evaluate(()=>window.__ownerPaint),false);
 assert.equal(prompts,1);
 await page.goto('about:blank');await page.goto(app.href);
 await note.waitFor();assert.equal(await page.evaluate(()=>memberReaderActive()),true);
 assert.equal(await page.evaluate(()=>S.src),source);
 assert.equal(await page.evaluate(()=>window.__ownerPaint),false);assert.equal(prompts,1);
 assert(remoteReads>before);assert.deepEqual(unexpected,[]);
 return {encryptedMemberPasswordAndReceipt:true,offlineMemberCacheReopen:true,hashlessMemberHomeOnEmptyEditor:true};
 }finally{await context.close();}
}
