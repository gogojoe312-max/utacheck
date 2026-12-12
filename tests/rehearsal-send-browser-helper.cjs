'use strict';
const assert = require('node:assert/strict');

async function checkRehearsalSending(basePage, width, {browser, screenshot}) {
  const app = new URL(basePage.url());
  app.hash = ''; app.search = '';
  const destinations = ['a'.repeat(32), 'b'.repeat(32)];
  const sources = destinations.map(id => 'https://gist.githubusercontent.com/qa/'+id+'/raw/utacheck.json');
  const wires = [];
  const patches = [[], []], recipientRequests = [];
  const unexpected = [];
  const contexts = [];
  let firstPatchStarted = false, release;
  const firstResponse = new Promise(resolve => { release = resolve; });

  async function newPage(owner, readWire = index => wires[index], protectEditor = false) {
    const context = await browser.newContext({viewport:{width,height:844}, serviceWorkers:'block'});
    contexts.push(context);
    if (protectEditor) await context.addInitScript(()=>{
      if (!localStorage.getItem('utacheck.v1')) localStorage.setItem('utacheck.v1','{"damaged-synthetic-owner":');
      window.__memberSawRecovery = false;
      new MutationObserver(()=>{
        if(document.querySelector('#startup-protection,#startup-backup-check')) window.__memberSawRecovery = true;
      }).observe(document,{childList:true,subtree:true});
    });
    await context.route('**/*',async route => {
      const request = route.request(), url = new URL(request.url()), method = request.method();
      if (url.origin === app.origin && method === 'GET' && !url.pathname.endsWith('/setlist.json')) return route.continue();
      const index = destinations.findIndex(id => url.origin+url.pathname === 'https://api.github.com/gists/'+id);
      if (owner && index !== -1 && (method === 'GET' || method === 'PATCH')) {
        if (index === 0) recipientRequests.push(method);
        if (method === 'PATCH') {
          const proposal = JSON.parse(request.postDataJSON().files['utacheck.json'].content);
          const loseResponse = index === 0 && !firstPatchStarted;
          if (loseResponse) { firstPatchStarted = true; await firstResponse; }
          patches[index].push(proposal);
          wires[index] = proposal;
          // The server accepted the note, but the sender never received its response.
          if (loseResponse) return route.abort('failed');
        }
        return route.fulfill({json:{id:destinations[index],files:{'utacheck.json':{content:JSON.stringify(wires[index]),raw_url:sources[index]}}}});
      }
      const raw = sources.indexOf(url.origin+url.pathname);
      if (raw !== -1 && method === 'GET') return route.fulfill({json:readWire(raw),headers:{'access-control-allow-origin':app.origin,'cache-control':'no-store'}});
      if (method !== 'GET' || url.origin === 'https://api.github.com' || url.origin === 'https://gist.githubusercontent.com') unexpected.push([method,url.origin,url.pathname]);
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    return page;
  }

  try {
    const editor = await newPage(true);
    await editor.goto(app.href);
    await editor.waitForFunction(() => typeof normalStartupInitialized !== 'undefined' && normalStartupInitialized);
    await editor.clock.install();
    const baseline = await editor.evaluate(async({destinations,sources}) => {
      const groups = ['対象グループ','別グループ'].map((name,i) => ({id:'rehearsal-'+i,name,gistId:destinations[i],src:sources[i]}));
      const shows = groups.map((g,i) => ({id:'stage-'+i,name:i?'別の合成公演':'12/12 合成リハ',groupId:g.id,absent:[]}));
      const members = [{id:'m0',name:'合成人物甲'},{id:'m1',name:'合成人物乙'}];
      const songs = Array.from({length:24},(_,i) => {
        const group = i === 23 ? 1 : 0, m = members[group];
        return {id:'track-'+i,title:(group?'別グループ曲':'リハ合成曲')+i,showId:shows[group].id,groupId:groups[group].id,
          roster:[m.id],blocks:{},lines:[{t:'テスト用歌詞'+i,label:m.name,parts:[m.id]}]};
      });
      const note = {id:'other-note',songId:'track-23',showId:'stage-1',lineIdx:0,memberIds:['m1'],tags:['pitch'],memo:'別の出演者だけのメモ',ts:1};
      S = Object.assign(structuredClone(S0),{deviceId:'synthetic-rehearsal-owner',deliveryOwnerDeviceId:'synthetic-rehearsal-owner',
        viewer:false,autoPub:true,ghToken:'synthetic-test-token',bkGistId:'',recMode:false,src:'',linkSrc:'',
        groups,groupId:groups[0].id,shows,showId:shows[0].id,songs,members,notes:[note],memos:{},subs:{},gsubs:{},pubNotes:[]});
      Object.assign(U,{view:'live',songIdx:0,menu:null,sheet:null,picker:false,overview:false,showFilter:groups[0].id,memberShowChosen:false,summaryReturn:null,memberName:'',sumOpen:'',allShows:false});
      startupRecoveryNetworkHold=false; clearTimeout(pushTimer);pushTimer=null; lastPushAt=0;
      const data = groups.map(g=>publicationData(g.id));
      groups.forEach((g,i)=>{g.lastKey=payloadKey(data[i]);});
      renderPointers.clear();scrollingUntil=0;save();await saveNow();render(true);
      return data;
    },{destinations,sources});
    wires.push(...baseline);
    assert.equal(wires[0].songs.length,23);
    assert.equal(wires[1].notes[0].memo,'別の出演者だけのメモ');

    const lyric = editor.locator('[data-lyric-line="0"] .txt [data-c="1"]');
    const memo = editor.locator('#memo');
    async function commit(text) {
      await lyric.click();
      await memo.fill(text);
      await editor.locator('.note-close').click();
      await editor.waitForFunction(()=>!U.sheet);
    }

    const committed = ['合成指摘一','合成指摘二','合成指摘三','送信中に追加'];
    for (const text of committed.slice(0,3)) {
      await commit(text);
      await editor.clock.runFor(1300);
    }
    await lyric.click();
    await memo.fill('入力中の下書き');
    await editor.clock.runFor(5000);
    // A committed note must be in flight before this still-focused draft is closed.
    for(let n=0;n<50&&!firstPatchStarted;n++) await editor.waitForTimeout(50);
    assert(firstPatchStarted,'続けて入力し、次のメモにフォーカスしたままでも、確定済みの指摘は送信を開始する');
    assert.equal(await memo.inputValue(),'入力中の下書き');
    await memo.fill(committed[3]);
    await editor.locator('.note-close').click();
    await editor.waitForFunction(()=>!U.sheet);
    await lyric.click();
    await memo.fill('まだ配信しない下書き');
    release();
    for(let n=0;n<18 && wires[0].notes.length<4;n++) {
      await editor.clock.runFor(1000);
      await editor.waitForTimeout(40);
    }
    assert.deepEqual(wires[0].notes.map(note=>note.memo),committed);
    assert.equal(patches[0].length,2,'受理済みの内容を重複送信せず、後続の指摘を届ける');
    const firstWrite = recipientRequests.indexOf('PATCH'), secondWrite = recipientRequests.lastIndexOf('PATCH');
    assert(recipientRequests.slice(firstWrite+1,secondWrite).includes('GET'),'応答を失った送信が反映されたことを、同じ配信先から読み直す');
    await editor.waitForFunction(()=>{
      const badge=document.querySelector('[data-push-state][data-publication-group="rehearsal-0"]');
      return !publishInFlight && badge && /公開済|確認済み|送信済/.test(badge.textContent) && !/未送信|保留/.test(badge.textContent);
    });
    assert.equal(patches[1].length,0,'無関係な配信先に書き込まない');
    assert.equal(await memo.inputValue(),'まだ配信しない下書き');
    assert(await memo.evaluate(el=>el===document.activeElement),'配信完了時に編集中の入力欄からフォーカスを奪わない');

    const member = await newPage(false), link = new URL(app);
    link.hash='g='+Buffer.from(JSON.stringify({src:sources[0]})).toString('base64url');
    await member.goto(link.href);
    await member.locator('.member-note').first().waitFor();
    const notes = await member.locator('.member-note').allInnerTexts();
    assert.equal(notes.length,4);
    for(const text of committed)assert(notes.some(value=>value.includes(text)));
    assert.equal(await member.evaluate(()=>SONGS().length),23);
    await member.locator('.member-note').last().click();
    const selectedLyrics=member.locator('[data-lyric-line="0"] .txt [data-c]');
    await selectedLyrics.first().waitFor();
    assert.equal((await selectedLyrics.allTextContents()).join(''),'テスト用歌詞0');
    if(screenshot)await screenshot(member,width,'rehearsal-member-received-during-editing');
    // This link was previously opened on a device with a protected editor profile.
    // First establish a genuine cache of the old concert at the published revision.
    const current = wires[0], oldShow = {...current.shows[0],id:'prior-rehearsal',name:'以前の合成リハ'};
    let cachedVersion = {...current,focusShow:oldShow.id,shows:[oldShow],
      songs:[{...current.songs[0],showId:oldShow.id}],notes:[]};
    const returning = await newPage(false,()=>cachedVersion,true);
    await returning.goto(link.href);
    await returning.locator('#summary-show option[value="prior-rehearsal"]').waitFor({state:'attached'});
    await returning.evaluate(async()=>{await saveNow();});
    assert.equal(await returning.evaluate(()=>window.__memberSawRecovery),false);
    // Same version, missing show: get the 23-song rehearsal. Store that complete catalog
    // with an incomplete set of feedback, as can happen with a stale saved publication.
    cachedVersion = {...current,notes:current.notes.slice(0,3)};
    await returning.reload();
    await returning.locator('#summary-show option[value="stage-0"]').waitFor({state:'attached'});
    await returning.locator('#summary-show').selectOption('stage-0');
    await returning.locator('.member-note').filter({hasText:committed[2]}).waitFor();
    assert.equal(await returning.locator('.member-note').count(),3);
    assert.equal(await returning.locator('#summary-song option').count(),24);
    assert.equal(await returning.evaluate(()=>window.__memberSawRecovery),false);
    await returning.evaluate(async()=>{await saveNow();});
    cachedVersion = current;
    await returning.reload();
    await returning.locator('.member-note').filter({hasText:committed[3]}).waitFor({timeout:30000});
    assert.equal(await returning.locator('#summary-show').inputValue(),'stage-0');
    assert.equal(await returning.locator('.member-note').count(),4);
    await returning.locator('#summary-song').selectOption({label:'リハ合成曲22'});
    const lastLyrics=returning.locator('[data-lyric-line="0"] .txt [data-c]');
    await lastLyrics.first().waitFor();
    assert.equal((await lastLyrics.allTextContents()).join(''),'テスト用歌詞22');
    assert.equal(await returning.evaluate(()=>window.__memberSawRecovery),false);
    assert.deepEqual(unexpected,[]);
    return {continuousRehearsalEditsDelivered:true,ambiguousFirstPatchConfirmed:true,focusedDraftSurvivesLaterDelivery:true,otherGroupExcludedFromRehearsal:true,
      returningMemberCanOpenRehearsal:true,memberRepairsIncompleteRehearsalFeedback:true};
  } finally {
    release();
    await Promise.all(contexts.map(c=>c.close()));
  }
}
module.exports={checkRehearsalSending};
