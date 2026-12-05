'use strict';
const assert = require('node:assert/strict');

async function checkSongDeliveryChoice(page,width,{browser,screenshot}) {
  const gistId = '3'.repeat(32);
  const api = 'https://api.github.com/gists/'+gistId;
  const source = 'https://gist.githubusercontent.com/qa/'+gistId+'/raw/utacheck.json';
  const appURL = page.url().split('#')[0];
  let wire, patches = 0;
  await page.route(api,async route=>{
    if (route.request().method()==='PATCH') {
      wire=JSON.parse(route.request().postDataJSON().files['utacheck.json'].content);
      patches++;
    }
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      id:gistId,files:{'utacheck.json':{content:JSON.stringify(wire),raw_url:source}}})});
  });
  wire=await page.evaluate(async({gistId,source})=>{
    document.activeElement?.blur();
    const groups=[{id:'hold',name:'配信しない',nopub:true},{id:'rosy',name:'ロージークロニクル',gistId,src:source,key:''},
      {id:'ocha',name:'OCHA NORMA'}];
    const names=['選んで配信する合成曲','本人用の合成曲','まとめて選ぶ合成曲'];
    const songs=names.map((title,i)=>({id:'choice-'+i,title,showId:'mixed',groupId:'hold',roster:['r'],blocks:{},
      lines:[{t:'合成歌詞 '+i,parts:['r'],label:'橋田'}]}));
    const notes=songs.map((so,i)=>({id:'choice-note-'+i,songId:so.id,showId:'mixed',lineIdx:0,
      tags:['音程'],memo:'合成指摘 '+i,memberIds:['r'],at:i+1}));
    S=Object.assign(structuredClone(S0),{viewer:false,recMode:false,autoPub:true,ghToken:'synthetic-test-token',
      bkGistId:'',deviceId:'route-owner',deliveryOwnerDeviceId:'route-owner',src:'',linkSrc:'',
      groups,groupId:'hold',showId:'mixed',shows:[{id:'mixed',name:'12/5 合同公演',groupId:'hold',ts:1}],
      songs,members:[{id:'r',name:'橋田'}],notes,pubNotes:[],subs:{},gsubs:{},rsongs:[],recs:{},plan:{slots:[]}});
    clearTimeout(pushTimer);pushTimer=null;lastPushAt=0;startupRecoveryNetworkHold=false;
    Object.assign(U,{view:'setup',showFilter:'',songIdx:0,markOnly:false,menu:null,sheet:null,
      pick:[],picker:false,overview:false,allShows:false,memberName:'',summaryReturn:null});
    const initial=publicationData('rosy');groups[1].lastKey=payloadKey(initial);
    rememberViewSelection();renderPointers.clear();scrollingUntil=0;render(true);save();await saveNow();
    return initial;
  },{gistId,source});
  const row=i=>page.locator('.settings-song-row[data-drop="g:choice-'+i+'"]');
  const label=i=>row(i).locator('.settings-song-select .trunc');
  const expectLabel=async(i,value)=>{
    await label(i).filter({hasText:value}).waitFor({state:'visible'});
    assert.match(await label(i).innerText(),new RegExp(value));
  };
  const choose=async(i,id)=>{
    await row(i).locator('[data-act="songmenu"]').click();
    await page.locator('[data-act="m-group"]').click();
    await page.locator('[data-act="m-setgroup"][data-id="'+id+'"]').click();
    await page.waitForFunction(()=>!U.menu);
  };
  const visibleSongs=data=>data.songs.map(so=>data.lib[so.libIdx].title);
  assert.deepEqual(wire.songs,[]);
  assert.equal((await label(0).innerText()).trim(),'配信しない');
  await choose(0,'rosy');
  await expectLabel(0,'ロージークロニクル');
  assert.match(await label(1).innerText(),/配信しない/);
  assert.match(await label(2).innerText(),/配信しない/);
  await page.waitForFunction(()=>JSON.parse(S.groups.find(g=>g.id==='rosy').lastKey).notes?.length===1);
  assert(patches>0);assert.deepEqual(visibleSongs(wire),['選んで配信する合成曲']);
  assert.deepEqual(wire.notes.map(n=>n.memo),['合成指摘 0']);
  assert.equal(wire.notes[0].songIdx,0);
  assert.equal(await page.evaluate(()=>publicationData('ocha').songs.length),0);
  await page.evaluate(async()=>{await saveNow();if(saveErr)throw Error('Save failed');});
  await page.reload();await page.waitForFunction(()=>typeof normalStartupInitialized!=='undefined' && normalStartupInitialized);
  await page.locator('[data-act="go-setup"]').click();
  await expectLabel(0,'ロージークロニクル');
  assert.match(await label(1).innerText(),/配信しない/);
  await screenshot(page,width,'selected-song-delivery-survives-reload');

  const member=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
  try {
    const base=new URL(appURL);
    await member.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(route.request().method()==='GET' && url.origin===base.origin)return route.continue();
      if(route.request().method()==='GET' && url.origin+url.pathname===source)return route.fulfill({
        status:200,contentType:'application/json',headers:{'access-control-allow-origin':base.origin},body:JSON.stringify(wire)});
      return route.abort();
    });
    const screen=await member.newPage();screen.setDefaultTimeout(20000);
    base.hash='g='+Buffer.from(JSON.stringify({src:source})).toString('base64url');
    await screen.goto(base.href);
    await screen.waitForFunction(()=>typeof normalStartupInitialized!=='undefined' && normalStartupInitialized && S.srcGroup==='ロージークロニクル' && U.view==='summary');
    const received=screen.locator('.member-note');assert.equal(await received.count(),1);
    assert.match(await received.innerText(),/合成指摘 0/);await received.click();
    const text=await screen.locator('[data-lyric-line="0"] .txt [data-c]').allTextContents();
    assert.equal(text.join('').replace(/\u00a0/g,' '),'合成歌詞 0');
    assert.deepEqual(await screen.evaluate(()=>SONGS().map(so=>so.title)),['選んで配信する合成曲']);
    await screenshot(screen,width,'selected-song-received-on-member-link');
  } finally { await member.close(); }

  for(const i of [0,2])await row(i).locator('[data-act="picksong"]').click();
  assert.deepEqual(await page.evaluate(()=>U.pick.slice().sort()),['choice-0','choice-2']);
  await page.locator('[data-act="pickgroup"]').click();
  await page.locator('[data-act="m-setgroup"][data-id="rosy"]').click();
  await page.waitForFunction(()=>!U.menu);
  assert.equal(await page.evaluate(()=>songDeliveryGroupId(S.songs.find(so=>so.id==='choice-2'))),'rosy');
  await expectLabel(2,'ロージークロニクル');
  assert.match(await label(1).innerText(),/配信しない/);
  await choose(0,'');
  await expectLabel(0,'配信しない');
  assert.deepEqual(await page.evaluate(()=>publicationData('rosy').notes.map(n=>n.memo)),['合成指摘 2']);
  assert.equal(await page.evaluate(()=>S.notes.length),3);
  return {selectedSongRouteSavedAndReceived:true,unselectedSongRemainsPrivate:true};
}
module.exports={checkSongDeliveryChoice};
