'use strict';
const assert = require('node:assert/strict');

async function checkRehearsalSending(basePage, width, {browser, screenshot}) {
  const app = new URL(basePage.url());
  app.hash = ''; app.search = '';
  const destinations = ['a'.repeat(32), 'b'.repeat(32)];
  const sources = destinations.map(id => 'https://gist.githubusercontent.com/qa/'+id+'/raw/utacheck.json');
  const wires = [];
  const patches = [[], []];
  const unexpected = [];
  const contexts = [];
  let firstPatchStarted = false, release;
  const firstResponse = new Promise(resolve => { release = resolve; });

  async function newPage(owner) {
    const context = await browser.newContext({viewport:{width,height:844}, serviceWorkers:'block'});
    contexts.push(context);
    await context.route('**/*',async route => {
      const request = route.request(), url = new URL(request.url()), method = request.method();
      if (url.origin === app.origin && method === 'GET' && !url.pathname.endsWith('/setlist.json')) return route.continue();
      const index = destinations.findIndex(id => url.origin+url.pathname === 'https://api.github.com/gists/'+id);
      if (owner && index !== -1 && (method === 'GET' || method === 'PATCH')) {
        if (method === 'PATCH') {
          const proposal = JSON.parse(request.postDataJSON().files['utacheck.json'].content);
          if (index === 0 && !firstPatchStarted) { firstPatchStarted = true; await firstResponse; }
          patches[index].push(proposal);
          wires[index] = proposal;
        }
        return route.fulfill({json:{id:destinations[index],files:{'utacheck.json':{content:JSON.stringify(wires[index]),raw_url:sources[index]}}}});
      }
      const raw = sources.indexOf(url.origin+url.pathname);
      if (raw !== -1 && method === 'GET') return route.fulfill({json:wires[raw],headers:{'access-control-allow-origin':app.origin,'cache-control':'no-store'}});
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
    assert(patches[0].length>=2,'送信中に確定した指摘を後続の配信で届ける');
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
    assert.equal((await member.locator('[data-lyric-line="0"] .txt [data-c]').allTextContents()).join(''),'テスト用歌詞0');
    if(screenshot)await screenshot(member,width,'rehearsal-member-received-during-editing');
    assert.deepEqual(unexpected,[]);
    return {continuousRehearsalEditsDelivered:true,focusedDraftSurvivesLaterDelivery:true,otherGroupExcludedFromRehearsal:true};
  } finally {
    release();
    await Promise.all(contexts.map(c=>c.close()));
  }
}
module.exports={checkRehearsalSending};
