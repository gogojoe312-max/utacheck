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
        if (method === 'PATCH') {
          const proposal = JSON.parse(request.postDataJSON().files['utacheck.json'].content);
          if (index === 0 && !firstPatchStarted) { firstPatchStarted = true; await firstResponse; }
          patches[index].push(proposal);
          wires[index] = proposal;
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
    const committed = ['合成指摘一','合成指摘二','合成指摘三','送信中に追加'];
    wires[0]={src:sources[0],version:100,groupName:'合成グループ',authorId:'test-owner',focusShow:'stage-0',
      shows:[{id:'stage-0',name:'12/12 合成リハ'}],members:[{name:'合成人物甲'}],rosters:{'合成グループ':['合成人物甲']},
      songs:Array.from({length:23},(_,i)=>({showId:'stage-0',libIdx:i})),
      lib:Array.from({length:23},(_,i)=>({title:'リハ合成曲'+i,order:['合成人物甲'],groups:{},lines:[['合成人物甲','テスト用歌詞'+i]]})),
      notes:committed.map((memo,i)=>({songIdx:0,showId:'stage-0',lineIdx:0,memberNames:['合成人物甲'],memo,tags:['good'],ts:i+1})),
      memos:[],subs:[],gsubs:[]};
    const link=new URL(app);link.hash='g='+Buffer.from(JSON.stringify({src:sources[0]})).toString('base64url');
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
    return {continuousRehearsalEditsDelivered:true,focusedDraftSurvivesLaterDelivery:true,otherGroupExcludedFromRehearsal:true,
      returningMemberCanOpenRehearsal:true,memberRepairsIncompleteRehearsalFeedback:true};
  } finally {
    release();
    await Promise.all(contexts.map(c=>c.close()));
  }
}
module.exports={checkRehearsalSending};
