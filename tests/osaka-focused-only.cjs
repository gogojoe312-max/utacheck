'use strict';
const assert=require('node:assert/strict'),playwright=require('playwright'),fs=require('node:fs'),path=require('node:path');
const {checkBlockedMemberDelivery}=require('./blocked-member-delivery-browser-helper.cjs');
(async()=>{
 const engine=process.env.BROWSER_ENGINE;
 if(!['chromium','webkit'].includes(engine))throw Error('Unsupported browser');
 const publicApp=new URL('https://gogojoe312-max.github.io/utacheck/');
 let browser,ctx;
 try{
 browser=await playwright[engine].launch({headless:true});
 ctx=engine==='webkit'?await playwright.webkit.launchPersistentContext(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'utacheck-focused-')),{headless:true,viewport:{width:390,height:844},serviceWorkers:'block'}):await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
 await ctx.route('**/*',route=>route.request().url().startsWith(publicApp.href) && route.request().method()==='GET'?route.continue():route.abort());
 const page=await ctx.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>console.error(e.message));
 try{
 await page.goto(publicApp.href);await page.waitForFunction(()=>typeof normalStartupInitialized!=='undefined'&&normalStartupInitialized);
 const version=await page.evaluate(()=>APP_VER);assert.equal(version,'16.41.58.96');
 console.log(JSON.stringify({engine,version,site:publicApp.href,...await checkBlockedMemberDelivery(page,390,{browser})}));
 }catch(error){console.error(await page.evaluate(()=>({startupPhase,idbOK,canWrite:recordingInboxCanWrite(),hold:startupRecoveryNetworkHold,autoPub:S.autoPub,canPublish:RecoveryDelivery.canPublish('rosy'),status:S.recoveryDelivery?.targets?.[0]?.status,failure:S.recoveryDelivery?.targets?.[0]?.lastFailure,view:U.view,diag:startupDiagnostic.stage,groupPending:S.groups.find(g=>g.id==='rosy')?.publishKeyPending})).catch(()=>({closed:true})));throw error;}
 }finally{if(ctx)await ctx.close();if(browser)await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
