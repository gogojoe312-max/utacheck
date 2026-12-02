const assert=require('node:assert/strict'),fs=require('node:fs'),pw=require('playwright');
(async()=>{
  const url=process.env.TEST_URL,engine=process.env.ENGINE;
  const context=await pw[engine].launchPersistentContext(fs.mkdtempSync('/tmp/member23-'),{headless:true,viewport:{width:390,height:844},serviceWorkers:'block'});
  try{
    await context.route('**/*',r=>new URL(r.request().url()).origin===new URL(url).origin&&r.request().method()==='GET'?r.continue():r.abort());
    const page=await context.newPage();await page.goto(url);await page.waitForFunction(()=>normalStartupInitialized);
    const payload=JSON.parse(fs.readFileSync('/tmp/member23.json','utf8'));
    await page.evaluate(async d=>{
      S=Object.assign(structuredClone(S0),{viewer:true,deviceId:'separate-member',ghToken:'',bkGistId:'',autoPub:false});
      Object.assign(U,{view:'live',picker:false,sheet:null,overview:false,memberShowChosen:false});
      applySetlist(d);U.view='live';U.songIdx=0;renderPointers.clear();scrollingUntil=0;save();await saveNow();render();
    },payload);
    const verify=async()=> {
      await page.evaluate(()=>{U.view='live';U.overview=false;U.songIdx=0;U.sheet=null;U.menu=null;renderPointers.clear();scrollingUntil=0;render();});
      for(let i=0;i<23;i++){
        if(i)await page.locator('[data-act="next"]').click();
        await page.waitForFunction(i=>U.songIdx===i,i);
        const current=await page.evaluate(()=>({title:song().title,notes:S.pubNotes.filter(n=>n.songId===song().id&&n.showId===S.showId).map(n=>n.memo),text:document.querySelector('#app').textContent}));
        const note=i===0?'Correction':'Track '+(i+1)+' correction';
        assert.equal(current.title,i===0?'Song':'Track '+(i+1));assert.deepEqual(current.notes,[note]);assert(current.text.includes(note));
        if(i===22)assert(current.text.includes('Last track summary'));
      }
    };
    await verify();await page.reload();await page.waitForFunction(()=>normalStartupInitialized);await verify();
    console.log(engine+' verified all 23 song screens and same notes after reload');
  }finally{await context.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
