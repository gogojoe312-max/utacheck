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
 }catch(error){console.error(await page.evaluate(()=>({startupPhase,idbOK,canWrite:recordingInboxCanWrite(),hold:startupRecoveryNetworkHold,autoPub:S.autoPub,canPublish:RecoveryDelivery.canPublish('rosy'),status:S.recoveryDelivery?.targets?.[0]?.status,failure:S.recoveryDelivery?.targets?.[0]?.lastFailure,view:U.view,diag:startupDiagnostic.stage,groupPending:S.groups.find(g=>g.id==='rosy')?.publishKeyPending})).catch(()=>({closed:true})));throw error;}
 }finally{if(ctx)await ctx.close();if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
