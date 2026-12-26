'use strict';
const assert=require('node:assert/strict');

exports.checkOwnerStays=async function checkOwnerStays(browser,origin,width,screenshot) {
  const base=new URL(origin),safe=new URL(origin);
  safe.search='?safe=1';
  const options={viewport:{width,height:844},serviceWorkers:'block'};
  const context=browser.browserType().name()==='webkit'
    ? await browser.browserType().launchPersistentContext('',{...options,headless:true})
    : await browser.newContext(options);
  const errors=[];
  try {
    let slowReader=false;
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin===base.origin&&req.method()==='GET'&&!url.pathname.endsWith('/setlist.json')){
        // When storage wins the race against later scripts, drawing song 1
        // before boot used to overwrite the saved song and scroll position.
        if(slowReader && url.pathname.endsWith('/reading.js'))await new Promise(done=>setTimeout(done,700));
        return route.continue();
      }
      errors.push([req.method(),url.origin]);return route.abort();
    });
    const ready=page=>page.waitForFunction(()=>typeof normalStartupInitialized!=='undefined'&&normalStartupInitialized);
    const open=async href=>{
      const page=await context.newPage();
      page.setDefaultTimeout(20000);
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(href);await ready(page);return page;
    };
    const owner=await open(base.href);
    await owner.evaluate(async()=>{
      S={...structuredClone(S0),deviceId:'synthetic-owner',autoPub:false,groupId:'g',showId:'stage',
        groups:[{id:'g',name:'合成組'},{id:'silent',name:'配信しない',nopub:true}],
        shows:[{id:'stage',name:'合成本番',date:'2027-01-07',ts:2},{id:'rh',name:'合成リハ',date:'2026-12-26',ts:1}]
          .map(sw=>({...sw,groupId:'g',folder:'合成公演'})),
        members:[{id:'m',name:'合成甲'}],
        songs:['a','b','c','d'].map(id=>({id,title:'合成曲'+id,showId:id==='d'?'stage':'rh',groupId:'g',roster:['m'],blocks:{},
          lines:Array.from({length:70},(_,i)=>({label:'合成甲',parts:['m'],t:'合成歌詞 '+id+' '+i}))})),
        notes:[{id:'prior',songId:'b',showId:'rh',lineIdx:31,memberIds:['m'],tags:['pitch'],memo:'合成指摘'}]};
      Object.assign(U,{view:'live',songIdx:0,showFilter:'',picker:false,menu:null,overview:false});
      rememberViewSelection();save();await saveNow();render();
    });
    const setup=()=>owner.locator('.song-header [data-act="go-setup"]').click();
    await setup();
    await owner.locator('[data-act="useshow"][data-id="rh"]').click();
    await setup();
    await owner.locator('.settings-song-row[data-drop="g:b"] [data-act="opensong"]').click();
    const line=page=>page.locator('[data-lyric-line="31"]');
    await line(owner).locator('.tagpill').filter({hasText:'合成指摘'}).waitFor();
    await line(owner).evaluate(row=>row.scrollIntoView({block:'center',behavior:'instant'}));
    await owner.waitForFunction(()=>document.querySelector('#app > .scroll')?.scrollTop>300);
    await owner.waitForTimeout(350);
    const offset=page=>line(page).evaluate(row=>row.getBoundingClientRect().top-row.closest('.scroll').getBoundingClientRect().top);
    const top=await offset(owner);
    const snapshot=page=>page.evaluate(()=>{
      const {songs,lib,notes,members}=publicationData('g');
      const published=songs.map(so=>lib[so.libIdx].title);
      return JSON.parse(JSON.stringify({members,ownerNotes:S.notes,lib:lib.sort((a,b)=>a.title.localeCompare(b.title)),
        notes:notes.map(({songIdx,...note})=>({...note,title:published[songIdx]}))}));
    });
    const expected=await snapshot(owner);
    assert.equal(expected.notes[0].title,'合成曲b');
    const verify=async page=>{
      await ready(page);
      assert.deepEqual(await page.evaluate(()=>[S.showId,song()?.id,U.view]),['rh','b','live'],'reopen must retain the chosen rehearsal and song');
      await page.waitForFunction(target=>{
        const row=document.querySelector('[data-lyric-line="31"]');
        return row&&Math.abs(row.getBoundingClientRect().top-row.closest('.scroll').getBoundingClientRect().top-target)<5;
      },top,{timeout:4000});
      assert.match(await line(page).innerText(),/合成歌詞\s+b\s+31/);
      assert.deepEqual(await snapshot(page),expected);
    };
    slowReader=true;
    await owner.reload();await verify(owner);
    slowReader=false;
    // A killed WebKit process leaves the marker behind without pagehide.
    // Seed it before startup since a controlled reload does run pagehide.
    await owner.addInitScript(()=>{
      sessionStorage.setItem('utacheck:owner-live-tab:v1',String(Date.now()-3500));
    });
    await owner.reload();await verify(owner);
    assert.equal(await owner.locator('#safe-mode-banner').isVisible(),true);
    await owner.goto(safe.href);await verify(owner);
    assert.equal(await owner.locator('#safe-mode-banner').isVisible(),true);
    await screenshot(owner,width,'owner-rehearsal-reopened');
    await owner.close();

    // Reorder the synthetic setlist while no app is running. The last song's
    // saved index is now stale, but its identity and lyrics have not changed.
    const fixture=await context.newPage();
    await fixture.route(base.href,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Fixture</title>'}));
    await fixture.goto(base.href);
    await fixture.evaluate(()=>new Promise((resolve,reject)=>{
      const request=indexedDB.open('utacheck');
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result,tx=db.transaction('state','readwrite'),store=tx.objectStore('state');
        tx.oncomplete=()=>{db.close();resolve()};tx.onabort=()=>reject(tx.error);
        for(const key of ['state:0','state:1']){
          const slot=store.get(key);
          slot.onsuccess=()=>{
            if(!slot.result)return;
            const saved=JSON.parse(slot.result.txt);
            saved.songs.unshift(saved.songs.splice(1,1)[0]);
            store.put({...slot.result,txt:JSON.stringify(saved)},key);
          };
        }
      };
    }));
    await fixture.close();
    const cold=await open(base.href);
    await verify(cold);
    assert.equal(await cold.evaluate(()=>U.songIdx),0);
    assert.deepEqual(errors,[]);
  } finally {await context.close();}
};
