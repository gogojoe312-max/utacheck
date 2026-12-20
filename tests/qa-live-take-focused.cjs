'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {checkLiveTake}=require('./live-take-browser-helper.cjs');
const {checkPDFPreviousFeedback}=require('./pdf-previous-feedback-browser-helper.cjs');
const engine=process.env.BROWSER_ENGINE,root=process.cwd(),publicSite=process.env.TEST_SITE==='public';
const expected=fs.readFileSync('index.html','utf8').match(/app\.js\?v=([\d.]+)/)[1];
const dir='qa-live-evidence';fs.mkdirSync(dir,{recursive:true});
const types={'.html':'text/html','.css':'text/css','.json':'application/json','.js':'text/javascript','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
(async()=>{
 const server=http.createServer((req,res)=>{
   const pathname=new URL(req.url,'http://localhost').pathname,file=path.resolve(root,pathname==='/'?'index.html':'.'+pathname);
   if(req.method!=='GET'||!file.startsWith(root+path.sep))return res.writeHead(403).end();
   try{res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));}
   catch{res.writeHead(404).end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin=publicSite?'https://gogojoe312-max.github.io/utacheck/':'http://127.0.0.1:'+server.address().port+'/';
 const browser=await require('playwright')[engine].launch({headless:true}),failures=[];
 const screenshot=(page,width,label)=>page.screenshot({path:path.join(dir,width+'-'+label+'.png'),timeout:8000});
 try {
  console.log('Testing',expected,engine,process.env.TEST_SITE);
  if(publicSite){
    let found;
    for(let n=0;n<30&&found!==expected;n++){
      const res=await fetch(origin+'?qa='+Date.now());
      if(res.ok)found=(await res.text()).match(/app\.js\?v=([\d.]+)/)?.[1];
      if(found!==expected)await new Promise(resolve=>setTimeout(resolve,3000));
    }
    assert.equal(found,expected);
  }
  for(const width of process.env.TEST_WIDTHS.split(',').map(Number)){
   for(const check of [checkLiveTake,checkPDFPreviousFeedback]) {
    const options={viewport:{width,height:844},serviceWorkers:'block'};
    const context=engine==='webkit'?await require('playwright').webkit.launchPersistentContext('',{headless:true,...options}):await browser.newContext(options);
    const errors=[];
    await context.route('**/*',route=>{
      const req=route.request();
      return req.method()==='GET'&&new URL(req.url()).origin===new URL(origin).origin?route.continue():route.abort('blockedbyclient');
    });
    const page=await context.newPage();
    page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.stack||e.message));page.on('dialog',d=>d.dismiss());
    try {
     await page.goto(origin);
     await page.waitForFunction(()=>typeof normalStartupInitialized!=='undefined'&&normalStartupInitialized);
     assert.equal(await page.evaluate(()=>APP_VER),expected);
     const result=await check(page,width,{browser,screenshot});
     assert.deepEqual(errors,[]);
     console.log('Passed',width,check.name,result);
    } catch(e) {
     failures.push([width,check.name]);console.error('Failed',width,check.name,errors,e.stack||e.message);
     for(const ctx of browser.contexts())for(const p of ctx.pages())await screenshot(p,width,'failure-'+check.name).catch(()=>{});
    } finally {await context.close();}
   }
  }
  assert.deepEqual(failures,[]);
 } finally {await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});