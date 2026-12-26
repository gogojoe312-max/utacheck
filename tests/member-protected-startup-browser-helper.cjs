'use strict';
const assert = require('node:assert/strict');

async function checkMemberProtectedStartup(owner,width,{browser,screenshot}) {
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
    await checkMemberLoading(browser,width,app,source,wire,screenshot);
    await checkMemberWithoutStorage(browser,width,app,source,wire);
    await checkSavedMemberHome(browser,width,app,source,wire);
    return {legacyMemberColdReadAndOfflineReload:true,memberLinkWorksWithProtectedOwnerStorage:true,memberReceivesChangesWhileOwnerDataProtected:true,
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

// Simulate an embedded browser with pre-15.4 JS and a slow first response.
// No hits outside the current app and its synthetic member publication.
async function checkMemberLoading(browser,width,app,source,wire,screenshot){
  const ctx=await browser.newContext({viewport:{width,height:760},serviceWorkers:'block'});
  const link=new URL(app);
  link.hash='g='+Buffer.from(JSON.stringify({src:source})).toString('base64url');
  const errors=[],unexpected=[];
  const archive={id:'archive',name:'以前の合成公演',ts:1};
  const history=Array.from({length:250},()=>({showId:archive.id,libIdx:0}));
  const packet={...wire,shows:[{...wire.shows[0],ts:2},archive],songs:wire.songs.concat(history)};
  let releaseCSS,releaseData,reads=0,offline=false;
  const css=new Promise(ok=>{releaseCSS=ok;}),data=new Promise(ok=>{releaseData=ok;});
  try{
    await ctx.addInitScript(()=>{
      delete Array.prototype.at;
      const original=window.fetch;
      window.__reads=0;
      window.fetch=function(url,...args){
        if(String(url).startsWith('https://gist.githubusercontent.com/')) window.__reads++;
        return original.call(window,url,...args);
      };
    });
    await ctx.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(request.method()==='GET' && url.origin===app.origin && !url.pathname.endsWith('/setlist.json')){
        if(url.pathname.endsWith('/ui.css'))await css;
        return route.continue();
      }
      if(request.method()==='GET' && url.origin+url.pathname===source){
        reads++;
        if(offline)return route.abort();
        await data;
        return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':app.origin},body:JSON.stringify(packet)});
      }
      unexpected.push(request.method());return route.abort();
    });
    const pg=await ctx.newPage();
    pg.on('pageerror',e=>errors.push(e.message));
    await pg.goto(link.href,{waitUntil:'commit'});
    await pg.locator('[data-member-link-loading]').waitFor({timeout:15000});
    await pg.waitForFunction(()=>window.__reads===1);
    // Styles were still stalled, yet the reader already had a visible status.
    releaseCSS();
    await pg.waitForLoadState('load');
    await pg.evaluate(()=>{
      window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
      document.dispatchEvent(new Event('visibilitychange'));
      void syncSetlist(false);
    });
    assert.equal(await pg.evaluate(()=>window.__reads),1,'Overlapping refreshes must share a single pending download');
    releaseData();
    const note=pg.locator('.member-note').filter({hasText:wire.notes[0].memo});
    await note.waitFor();
    assert.equal(reads,1);
    await pg.locator('#summary-member').selectOption({index:1});
    await note.waitFor();
    if(screenshot)await screenshot(pg,width,'member-legacy-slow-link');
    await note.click();
    await pg.locator('[data-lyric-line="0"]').first().waitFor();
    assert.equal(await pg.evaluate(()=>VIEW() && !S.recMode && song().title),'選んだ合成曲');
    await pg.locator('[data-act="summary-back"]').click();
    await pg.waitForFunction(()=>Object.keys(localStorage).some(k=>k.startsWith('utacheck.member-cache:')));
    offline=true;
    await pg.reload();
    await note.waitFor();
    assert.equal(await pg.locator('#startup-protection,[data-act="addshow"]').count(),0);
    assert.equal(await pg.evaluate(()=>VIEW() && S.songs.length),packet.songs.length);
    await note.click();
    await pg.locator('[data-lyric-line="0"]').first().waitFor();
    assert.deepEqual(await pg.evaluate(async()=>{
      let count=0;
      const persist=isolatedMemberSession.save;
      isolatedMemberSession.save=s=>{count++;return persist(s);};
      save();
      window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
      window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
      refreshMemberPresentation(true);
      return [count, U.view, song().title, !!U.summaryReturn];
    }),[1,'live','選んだ合成曲',true]);
    await pg.waitForFunction(()=>!activeMemberRead);
    offline=false;
    packet.version++;
    packet.songs=[packet.songs[1],packet.songs[0]];
    packet.notes=[{...wire.notes[0],songIdx:0}];
    packet.lib=[wire.lib[0],{...wire.lib[1],lines:Array.from({length:48},(_,i)=>['相馬','改訂歌詞'+i])}];
    await pg.evaluate(async()=>{await syncSetlist(false);});
    await pg.locator('[data-lyric-line="47"]').first().waitFor();
    assert.equal(await pg.evaluate(()=>U.songIdx),0);
    await pg.evaluate(()=>{document.querySelector('.scroll').scrollTop=360;});
    packet.version++;
    packet.songs=[packet.songs[1],packet.songs[0]];
    packet.notes=[{...wire.notes[0],songIdx:1}];
    await pg.evaluate(async()=>{await syncSetlist(false);});
    await pg.waitForFunction(()=>!pendingRender);
    assert.deepEqual(await pg.evaluate(()=>[U.songIdx, song().title, document.querySelector('.scroll').scrollTop]),
      [1,'選んだ合成曲',360]);
    for(const bad of [null,{...wire.lib[1],lines:[null]}]) {
      packet.version++;
      packet.lib[1]=bad;
      await pg.evaluate(async()=>{await syncSetlist(false);});
      assert.equal(await pg.evaluate(()=>song().lines.length),48);
      assert.equal(await pg.locator('[data-lyric-line="47"]').count(),1);
    }
    packet.version++;
    packet.lib=[wire.lib[0]];packet.songs=[wire.songs[0]];packet.notes=[];
    await pg.evaluate(async()=>{await syncSetlist(false);});
    await pg.locator('#summary-song').waitFor();
    assert.equal(await pg.locator('[data-lyric-line]').count(),0);
    assert.deepEqual(await pg.evaluate(()=>S.songs.map(row=>row.title)),['最初の合成曲']);
    packet.version++;
    packet.lib=[];packet.songs=[];packet.shows=[];
    await pg.evaluate(async()=>{await syncSetlist(false);});
    await pg.getByText('現在、配信中の曲はありません。').waitFor();
    offline=true;
    await pg.reload();
    await pg.locator('[data-act="member-link-retry"]').waitFor();
    assert.equal(await pg.evaluate(()=>S.songs.length),0);
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  }finally{releaseCSS();releaseData();await ctx.close();}
}
