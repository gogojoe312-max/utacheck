'use strict';
const assert = require('node:assert/strict');

async function checkMemberProtectedStartup(owner,width,{browser}) {
  const context = await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
  const app = new URL(owner.url());
  app.hash = '';
  app.search = '';
  const fixture = new URL('./__synthetic_owner_storage__',app).href;
  const source = 'https://gist.githubusercontent.com/qa/'+'9'.repeat(32)+'/raw/utacheck.json';
  const link = new URL(app);
  link.hash = 'g='+Buffer.from(JSON.stringify({src:source})).toString('base64url');
  const groupName = 'ロージークロニクル';
  const wire = {
    version:1, authorId:'synthetic-editor', src:source, groupName, focusShow:'gp',
    shows:[{id:'gp',name:'2612/5 大阪GP（合成）',folder:'合成フォルダ'}],
    lib:['最初の合成曲','選んだ合成曲'].map(title=>({title,groups:{},order:['相馬'],lines:[['相馬',title+'の歌詞']]})),
    songs:[{showId:'gp',libIdx:0},{showId:'gp',libIdx:1}],
    notes:[{songIdx:1,showId:'gp',lineIdx:0,memberNames:['相馬'],tags:['good'],memo:'最初の合成指摘'}],
    members:[{name:'相馬'}], rosters:{[groupName]:['相馬']}, memos:[], gsubs:[], subs:[]
  };
  const memberReads = [], unexpected = [];
  await context.route('**/*',async route=>{
    const request=route.request(), url=new URL(request.url());
    if(url.href===fixture)return route.fulfill({contentType:'text/html',body:'<!doctype html><title>fixture</title>'});
    if(url.origin===app.origin && request.method()==='GET')return route.continue();
    if(url.origin+url.pathname===source && request.method()==='GET'){
      memberReads.push(wire.version);
      return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':app.origin},body:JSON.stringify(wire)});
    }
    unexpected.push([request.method(),url.origin]);return route.abort();
  });

  async function ownerSnapshot(page,seed=false) {
    return page.evaluate(async seed=>{
      const request=req=>new Promise((resolve,reject)=>{
        req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
      });
      const open=indexedDB.open('utacheck',2);
      open.onupgradeneeded=()=>{open.result.createObjectStore('state');open.result.createObjectStore('clips');};
      const db=await request(open);
      try {
        if(seed){
          const tx=db.transaction(['state','clips'],'readwrite'), state=tx.objectStore('state');
          state.put({seq:3,txt:'{"private":"owner-generation-marker"','ts':123},'state:0');
          state.put({seq:4,txt:'{"private":"owner-latest-marker"','ts':124},'state:1');
          state.put({seq:4,sourceKind:'local-excel'},'recovery:network-hold:v1');
          tx.objectStore('clips').put(new Uint8Array([6,2,7]),'owner-clip');
          await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
          localStorage.setItem('utacheck.v1','{"private":"owner-legacy-marker"');
        }
        const tx=db.transaction(['state','clips']), state=tx.objectStore('state');
        const [first,latest,hold,clip]=await Promise.all([
          request(state.get('state:0')),request(state.get('state:1')),request(state.get('recovery:network-hold:v1')),
          request(tx.objectStore('clips').get('owner-clip'))]);
        return {first,latest,hold,clip:Array.from(clip),legacy:localStorage.getItem('utacheck.v1')};
      } finally { db.close(); }
    },seed);
  }

  try {
    await context.addInitScript(()=>{
      if(!location.hash.startsWith('#g='))return;
      window.__memberShowedOwnerRecovery=false;
      new MutationObserver(()=>{
        if(document.querySelector('#startup-protection'))window.__memberShowedOwnerRecovery=true;
      }).observe(document,{childList:true,subtree:true});
    });
    const storage=await context.newPage();
    await storage.goto(fixture);
    const before=await ownerSnapshot(storage,true);
    const editor=await context.newPage();
    await editor.goto(app.href);
    await editor.locator('#startup-protection').waitFor();
    await editor.close();
    assert.deepEqual(memberReads,[]);

    const member=await context.newPage();
    await member.goto(link.href);
    const memo=member.locator('.member-note');
    await memo.filter({hasText:'最初の合成指摘'}).waitFor();
    assert.equal(await member.evaluate(()=>window.__memberShowedOwnerRecovery),false);
    assert.deepEqual(await member.locator('#summary-show option:checked').allTextContents(),['2612/5 大阪GP（合成）']);
    assert.deepEqual(await member.locator('#summary-song option').allTextContents(),['曲を選ぶ','最初の合成曲','選んだ合成曲']);
    await member.locator('#summary-song').selectOption({label:'選んだ合成曲'});
    const lyric=member.locator('[data-lyric-line="0"] .txt [data-c]');
    await member.waitForSelector('[data-lyric-line="0"] .txt [data-c]');
    assert.equal((await lyric.allTextContents()).join(''),'選んだ合成曲の歌詞');
    await member.locator('[data-act="summary-back"]').click();

    wire.version=2;
    wire.notes[0].memo='更新後の合成指摘';
    await memo.filter({hasText:'更新後の合成指摘'}).waitFor({timeout:45000});
    assert.equal(await memo.filter({hasText:'最初の合成指摘'}).count(),0);
    assert(memberReads.includes(1)&&memberReads.includes(2));
    await member.reload();
    await memo.filter({hasText:'更新後の合成指摘'}).waitFor();
    assert.equal(await member.evaluate(()=>window.__memberShowedOwnerRecovery),false);
    await member.close();
    assert.deepEqual(await ownerSnapshot(storage),before);
    await storage.goto(app.href);
    await storage.locator('#startup-protection').waitFor();
    // Following a fragment link in the same browser tab is a same-document navigation.
    await storage.evaluate(hash=>{location.hash=hash;},link.hash);
    await storage.locator('.member-note').filter({hasText:'更新後の合成指摘'}).waitFor();
    assert.equal(await storage.locator('#startup-protection').count(),0);
    assert.deepEqual(await ownerSnapshot(storage),before);
    assert.deepEqual(unexpected,[]);
    await checkMemberWithoutStorage(browser,width,app,source,wire);
    await checkSavedMemberHome(browser,width,app,source,wire);
    return {memberLinkWorksWithProtectedOwnerStorage:true,memberReceivesChangesWhileOwnerDataProtected:true,
      legacyMemberRetriesWithoutStorage:true,invalidMemberLinkStaysReadOnly:true};
  } finally { await context.close(); }
}


async function checkMemberWithoutStorage(browser,width,app,source,wire) {
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
  const allowed=new URL(source), reads=[], unexpected=[], errors=[];
  let available=false;
  try {
    await context.addInitScript(()=>{
      for(const key of ['localStorage','indexedDB']){
        Object.defineProperty(window,key,{configurable:true,get(){
          throw new DOMException(key+' is unavailable in this browser','SecurityError');
        }});
      }
      window.__showedOwnerUI=false;
      const ownerControls='#startup-protection,#startup-backup-check,[data-act="addshow"],[data-act="bkfile"]';
      new MutationObserver(()=>{
        if(document.querySelector(ownerControls))window.__showedOwnerUI=true;
      }).observe(document,{childList:true,subtree:true});
    });
    await context.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url());
      if(request.method()==='GET' && url.origin===app.origin && !url.pathname.endsWith('/setlist.json'))return route.continue();
      if(request.method()==='GET' && url.origin===allowed.origin && url.pathname===allowed.pathname){
        reads.push(available?200:503);
        return route.fulfill({status:available?200:503,contentType:'application/json',
          headers:{'access-control-allow-origin':app.origin},body:JSON.stringify(available?wire:{})});
      }
      unexpected.push([request.method(),url.origin,url.pathname]);return route.abort();
    });
    const page=await context.newPage();
    page.on('pageerror',error=>errors.push(error.message));
    const legacy=new URL(app);
    legacy.hash='g='+Buffer.from(source).toString('base64url');
    await page.goto(legacy.href);
    const retry=page.locator('[data-act="member-link-retry"]');
    await retry.waitFor();
    assert(reads.includes(503));
    assert.equal(await page.evaluate(()=>window.__showedOwnerUI),false);
    available=true;
    await retry.click();
    await page.locator('.member-note').filter({hasText:wire.notes[0].memo}).waitFor();
    await page.locator('#summary-song').selectOption({label:'選んだ合成曲'});
    const lyrics=page.locator('[data-lyric-line="0"] .txt [data-c]');
    await lyrics.first().waitFor();
    assert.equal((await lyrics.allTextContents()).join(''),'選んだ合成曲の歌詞');
    assert(reads.includes(200));
    assert.equal(await page.evaluate(()=>window.__showedOwnerUI),false);
    await page.close();

    const before=reads.length;
    const invalid=new URL(app);invalid.hash='g=%%%';
    const malformed=await context.newPage();
    malformed.on('pageerror',error=>errors.push(error.message));
    await malformed.goto(invalid.href);
    await malformed.locator('[data-member-link-invalid]').waitFor();
    assert.equal(await malformed.evaluate(()=>window.__showedOwnerUI),false);
    assert.equal(reads.length,before);
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
  } finally { await context.close(); }
}


async function checkSavedMemberHome(browser,width,app,source,wire) {
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
  const unexpected=[];
  let offline=false;
  try {
    await context.addInitScript(()=>{
      const blocked=sessionStorage.getItem('qa-block-member-idb');
      if (!blocked) return;
      window.__memberDbBlocked=true;
      if (blocked==='hang') {
        Object.defineProperty(window,'indexedDB',{configurable:true,value:{open:()=>({})}});
      } else {
        Object.defineProperty(window,'indexedDB',{configurable:true,get(){throw new DOMException('Blocked','SecurityError');}});
      }
      window.__homeShowedOwnerRecovery=false;
      new MutationObserver(()=>{
        if(document.querySelector('#startup-protection,#recording-inbox-readonly'))window.__homeShowedOwnerRecovery=true;
      }).observe(document,{childList:true,subtree:true});
    });
    await context.route('**/*',route=>{
      const req=route.request(),url=new URL(req.url());
      if(req.method()==='GET' && url.origin===app.origin && !url.pathname.endsWith('/setlist.json'))return route.continue();
      if(req.method()==='GET' && url.origin+url.pathname===source)return route.fulfill({status:offline?503:200,
        contentType:'application/json',headers:{'access-control-allow-origin':app.origin},body:JSON.stringify(offline?{}:wire)});
      unexpected.push([req.method(),url.origin,url.pathname]);return route.abort();
    });
    const page=await context.newPage(),link=new URL(app);
    link.hash='g='+Buffer.from(JSON.stringify({src:source})).toString('base64url');
    await page.goto(link.href);
    await page.locator('.member-note').filter({hasText:wire.notes[0].memo}).waitFor();
    await page.evaluate(async()=>{await saveNow();});
    assert(await page.evaluate(()=>!!localStorage.getItem('utacheck.member-home:v1')));
    offline=true;
    for (const blocked of ['hang','denied']) {
      await page.evaluate(blocked=>{
        sessionStorage.setItem('qa-block-member-idb',blocked);
        history.replaceState(null,'',location.pathname);
      },blocked);
      await page.reload();
      await page.locator('.member-note').filter({hasText:wire.notes[0].memo}).waitFor({timeout:12000});
      assert.equal(await page.locator('#summary-show').inputValue(),'gp');
      assert.equal(await page.evaluate(()=>window.__memberDbBlocked && !window.__homeShowedOwnerRecovery && memberReaderActive()),true);
    }
    assert.deepEqual(unexpected,[]);
  } finally {await context.close();}
}

module.exports={checkMemberProtectedStartup};
