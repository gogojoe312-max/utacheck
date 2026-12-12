'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const engine=process.env.BROWSER_ENGINE,root=process.cwd();
const {checkRehearsalSending}=require('./rehearsal-send-browser-helper.cjs');
(async()=>{
  const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
  const server=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost'),file=path.resolve(root,url.pathname==='/'?'index.html':'.'+url.pathname);
    if(req.method!=='GET'||!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
    try{res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await require('playwright')[engine].launch({headless:true});
  const origins=process.env.SOURCE_SITE==='public'?'https://gogojoe312-max.github.io/utacheck/':'http://127.0.0.1:'+server.address().port+'/';
  try{
    const expected=fs.readFileSync('index.html','utf8').match(/app\.js\?v=([\d.]+)/)[1];
    if(process.env.SOURCE_SITE==='public'){
      let found;
      for (let i=0;i<35&&found!==expected;i++){
        const response=await fetch(origins+'?qa='+Date.now());
        if(response.ok)found=(await response.text()).match(/app\.js\?v=([\d.]+)/)?.[1];
        if(found!==expected)await new Promise(resolve=>setTimeout(resolve,3000));
      }
      assert.equal(found,expected);
    }
    fs.mkdirSync('qa-evidence',{recursive:true});
    const screenshot=async(page,width,name)=>{await page.screenshot({path:'qa-evidence/'+engine+'-'+name+'.png',timeout:10000});};
    const wrapped={newContext:async options=>{
      const ctx=await browser.newContext(options),close=ctx.close.bind(ctx);ctx.close=async()=>{
        for(const page of ctx.pages()){
          const snapshot=await page.evaluate(()=>({state:typeof S==='object'?{notes:S.notes?.length,groups:S.groups?.length,viewer:S.viewer}:null,appVer:typeof APP_VER==='string'?APP_VER:'',view:typeof U==='object'?U.view:'',status:document.querySelector('[data-push-state]')?.textContent||'',draftFocused:document.activeElement?.id==='memo'})).catch(()=>null);
          console.log('Synthetic client',snapshot);if(snapshot?.appVer)assert.equal(snapshot.appVer,expected);
          await screenshot(page,390,snapshot?.state?.viewer?'member-final':'owner-final').catch(()=>{});
        }
        return close();
      }; return ctx;
    }};
    console.log('Version',expected,'engine',engine);
    if (process.env.CASE!=='guarded') console.log(await checkRehearsalSending({url:()=>origins},390,{browser:wrapped,screenshot}));
    if (process.env.CASE!=='ordinary') {
      const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
      await ctx.route('**/*',route=>{const r=route.request();if(r.method()==='GET'&&new URL(r.url()).origin===new URL(origins).origin)return route.continue();return route.abort();});
      try{
        const owner=await ctx.newPage();owner.setDefaultTimeout(18000);
        owner.on('dialog',dialog=>dialog.dismiss());
        await owner.goto(origins);await owner.waitForFunction(()=>typeof normalStartupInitialized!=='undefined'&&normalStartupInitialized);
        const {checkBlockedMemberDelivery}=require('./blocked-member-delivery-browser-helper.cjs');
        console.log(await checkBlockedMemberDelivery(owner,390,{browser:wrapped}));
      }finally{await ctx.close();}
    }
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
