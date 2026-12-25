'use strict';
const assert = require('node:assert/strict');

async function checkLiveTake(page, width, {browser, screenshot}) {
  const base = new URL(page.url());
  base.hash = ''; base.search = '';
  const source = 'https://gist.githubusercontent.com/qa/'+'b'.repeat(32)+'/raw/utacheck.json';
  const contexts = [], errors = [];
  let publication;
  async function client(member) {
    // WebKit's private contexts reject IndexedDB writes that contain workbook Blobs.
    const options={viewport:{width,height:844},serviceWorkers:'block'};
    const context=!member && browser.browserType().name()==='webkit'
      ? await browser.browserType().launchPersistentContext('',{...options,headless:true})
      : await browser.newContext(options);
    contexts.push(context);
    await context.route('**/*', route=>{
      const req=route.request(), url=new URL(req.url());
      if (req.method()==='GET' && url.origin===base.origin && !url.pathname.endsWith('/setlist.json')) return route.continue();
      if (member && req.method()==='GET' && url.origin+url.pathname===source) return route.fulfill({
        json:publication,headers:{'access-control-allow-origin':base.origin,'cache-control':'no-store'}});
      return route.abort();
    });
    const screen=await context.newPage();
    screen.on('pageerror',error=>errors.push(error.message));
    screen.setDefaultTimeout(20000);
    const url=new URL(base);
    if (member) url.hash='g='+Buffer.from(JSON.stringify({src:source})).toString('base64url');
    await screen.goto(url.href);
    await screen.waitForFunction(()=>typeof normalStartupInitialized!=='undefined' && normalStartupInitialized);
    return screen;
  }

  try {
    const owner=await client(false);
    const fileId=await owner.evaluate(async src=>{
      const sheet=XLSX.utils.aoa_to_sheet([['合成甲','合成歌詞'],['合成乙','表示範囲外']]);
      const book=XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book,sheet,'配役');
      const xlsSourceId=await storeOriginalExcel(new Blob([XLSX.write(book,{type:'array',bookType:'xlsx'})]));
      const song={id:'original',title:'合成曲',groupId:'live',showId:'show',take:1,
        deliveryGroupId:'live',memberDeliveryOverride:true,xls:1,xlsAt:10,xlsSourceId,sheetName:'配役',
        lines:[{t:'合成歌詞',label:'合成甲',parts:['a'],extra:['b'],cell:'B1',lcell:'A1'},
          {t:'表示範囲外',label:'合成乙',parts:['b'],cell:'B2',cut:true}],
        roster:['a','b'],blocks:{A:['a']}};
      S=Object.assign(structuredClone(S0),{viewer:false,autoPub:false,recMode:false,deviceId:'take-owner',
        groups:[{id:'hold',name:'配信しない',nopub:true},{id:'live',name:'合成組',src}],
        groupId:'hold',showId:'show',shows:[{id:'show',name:'合成公演',groupId:'hold',deliveryMode:'song',absent:[]}],
        members:[{id:'a',name:'合成甲'},{id:'b',name:'合成乙'}],rosters:{'合成組':['合成甲','合成乙']},
        songs:[song,{id:'private',title:'本人用合成曲',groupId:'live',deliveryGroupId:'',showId:'show',
          roster:['a'],blocks:{},lines:[{t:'非公開の合成歌詞',label:'合成甲',parts:['a']}]}],
        notes:[{id:'prior',songId:'original',showId:'show',lineIdx:0,memberIds:['b'],tags:['pitch'],memo:'最初の合成指摘'}],
        subs:{'show|original':{0:['b']}},subsMan:{'show|original':{0:1}},gsubs:{'show|original':{A:['b']}},
        memos:{'show|original':'最初の総括'},staffMemos:{'show|original':'最初のスタッフ用メモ'}});
      recordAssignmentChange(song,'lines',0,['b'],true);
      recordAssignmentChange(song,'blocks','A',['b'],false);
      Object.assign(U,{view:'live',songIdx:0,overview:false,menu:null,sheet:null,picker:false,pick:[],showFilter:'',allShows:false});
      renderPointers.clear();scrollingUntil=0;render();save();await saveNow();
      return xlsSourceId;
    },source);
    const add=async button=>{
      await button.click();
      const menu=owner.getByRole('dialog',{name:'曲の操作',exact:true});
      await menu.waitFor();
      assert.equal(await menu.locator('[data-act="practice-sheets"]').count(),0);
      const action=menu.locator('[data-act="m-take"]');
      await action.waitFor();
      assert.match(await action.innerText(),/テイクを追加/);
      await action.click();
      await menu.waitFor({state:'hidden'});
    };
    await add(owner.locator('.song-header [data-act="songmenu"]'));
    await owner.locator('.song-header .tkmk').filter({hasText:'テイク2'}).waitFor();
    await owner.locator('[data-lyric-line="0"] .pastmk').waitFor();
    assert.equal(await owner.locator('[data-lyric-line="1"]').count(),0);
    assert.equal(await owner.locator('#songmemo').inputValue(),'');
    assert.equal(await owner.locator('#staffmemo').inputValue(),'');
    const status=await owner.evaluate(()=>{
      const next=song(), prev=prevSongOf(next), key='show|'+next.id;
      return {link:next.from, count:S.notes.length, name:songName(prev), route:songDeliveryGroupId(next),
        file:next.xlsSourceId, sheet:next.sheetName, lines:partsOf(next,0), distinct:next.lines[0].extra!==prev.lines[0].extra,
        edits:['subs','subsMan','assignmentEdits','gsubs'].every(field=>S[field][key]!==S[field]['show|original'] &&
          JSON.stringify(S[field][key])===JSON.stringify(S[field]['show|original']))};
    });
    assert.deepEqual(status,{link:'original',count:1,name:'テイク1　合成曲',route:'live',file:fileId,sheet:'配役',
      lines:['b'],distinct:true,edits:true});
    await owner.locator('[data-lyric-line="0"] .txt [data-c="1"]').click();
    await owner.locator('#memo').fill('二回目の合成指摘');
    await owner.locator('.note-close').click();
    await owner.waitForFunction(()=>!U.sheet && S.notes.length===2);
    await screenshot(owner,width,'live-take-current-and-previous');
    await owner.locator('.song-header [data-act="go-setup"]').click();
    const row=id=>owner.locator('.settings-song-row[data-drop="g:'+id+'"] [data-act="songmenu"]');
    await add(row('original'));
    await owner.waitForFunction(()=>U.view==='setup' && song().take===3 && song().from==='original');
    await add(row('private'));
    await owner.waitForFunction(()=>U.view==='setup' && song().from==='private');
    assert.equal(await owner.evaluate(()=>songDeliveryGroupId(song())),'');
    await owner.evaluate(async()=>{await saveNow();if(saveErr)throw Error('Live take save failed');});
    await owner.reload();
    await owner.waitForFunction(()=>typeof normalStartupInitialized!=='undefined' && normalStartupInitialized);
    const saved=await owner.evaluate(async id=>{
      const blob=await getClip('xls:'+id);
      return {songs:SONGS().map(so=>[so.title,so.take||1]), notes:S.notes.map(n=>[S.songs.find(so=>so.id===n.songId).take,n.memo]),
        bytes:blob && 'sha256-'+await startupExcelDigest(blob),wire:publicationData('live')};
    },fileId);
    assert.deepEqual(saved.songs,[['合成曲',3],['合成曲',2],['合成曲',1],['本人用合成曲',2],['本人用合成曲',1]]);
    assert.deepEqual(saved.notes,[[1,'最初の合成指摘'],[2,'二回目の合成指摘']]);
    assert.equal(saved.bytes,fileId);
    publication=saved.wire;
    assert.deepEqual(publication.songs.map(so=>[so.take,so.fromIdx]),[[3,2],[2,2],[1,null]]);
    assert(!/本人用合成曲|非公開の合成歌詞|スタッフ用メモ/.test(JSON.stringify(publication)));
    // Send the actual edited take to an existing show, then pull another song
    // from that show's empty-library workflow. No new member publication.
    await owner.evaluate(()=>{
      S.shows.push({id:'dest',name:'本番',groupId:'live',folder:'合成ツアー',ts:20},
        {id:'hidden',name:'非表示',groupId:'live',hidden:true});
      S.showId='show';U.view='live';U.songIdx=SONGS().findIndex(x=>x.id==='original');
      U.picker=false;U.menu=null;U.overview=false;renderPointers.clear();scrollingUntil=0;render();
    });
    await owner.locator('.song-header [data-act="songmenu"]').click();
    await owner.locator('[data-act="copy-send"]').click();
    const picker=owner.locator('.copy-live-sheet');
    assert.equal(await picker.locator('.copy-row').count(),1);
    await picker.locator('input').fill('ツアー');
    await picker.locator('.copy-row').click();
    await picker.locator('[data-act="copy-apply"]').click();
    await owner.locator('[data-act="copy-open"]').click();
    await owner.waitForFunction(()=>S.showId==='dest' && song()?.title==='合成曲');
    await owner.locator('[data-lyric-line="0"] .txt').waitFor();
    assert.deepEqual(await owner.evaluate(()=>{
      const so=song(),k=S.showId+'|'+so.id;
      return [so.xlsSourceId,so.take,!!so.from,songDeliveryGroupId(so),S.notes.some(n=>n.songId===so.id),
        S.subs[k][0],S.gsubs[k].A,S.assignmentEdits[k].lines[0].all,so.lines[1].cut,
        so.lines[0]!==S.songs.find(x=>x.id==='original').lines[0]];
    }),[fileId,1,false,'',false,['b'],['b'],true,true,true]);
    await owner.locator('.song-header [data-act="go-setup"]').click();
    await owner.locator('#app [data-act="copy-browse"]').click();
    await picker.locator('input').fill('合成曲');
    assert.equal(await picker.locator('.copy-row:disabled').count(),3);
    await picker.locator('input').fill('本人用');
    await picker.locator('.copy-row').first().click();
    assert(await picker.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await screenshot(owner,width,'copy-existing-arrangement');
    await picker.locator('[data-act="copy-apply"]').click();
    await owner.locator('[data-act="copy-open"]').click();
    await owner.waitForFunction(()=>song()?.title==='本人用合成曲' && S.showId==='dest');
    await owner.evaluate(async()=>{await saveNow();if(saveErr)throw Error('copy save');});
    await owner.reload();
    await owner.waitForFunction(()=>typeof normalStartupInitialized!=='undefined'&&normalStartupInitialized);
    const after=await owner.evaluate(()=>({
      rows:S.songs.filter(so=>so.showId==='dest').map(so=>[so.title,songDeliveryGroupId(so)]),
      wire:publicationData('live'),count:S.notes.length,clips:S.songs.find(so=>so.showId==='dest').xlsSourceId
    }));
    assert.deepEqual(after.rows,[['合成曲',''],['本人用合成曲','']]);
    assert.equal(after.count,2);assert.equal(after.clips,fileId);
    assert.deepEqual(after.wire.songs,publication.songs);
    publication=after.wire;
    const viewer=await client(true);
    await viewer.waitForFunction(()=>document.querySelectorAll('#summary-song option').length===4);
    const second=viewer.locator('#summary-song option').filter({hasText:'テイク2'});
    await viewer.locator('#summary-song').selectOption(await second.getAttribute('value'));
    await viewer.locator('.song-header .tkmk').filter({hasText:'テイク2'}).waitFor();
    await viewer.locator('[data-lyric-line="0"] .reading-notes').filter({hasText:'二回目の合成指摘'}).waitFor();
    assert.equal(await viewer.locator('[data-act="copy-send"],[data-act="copy-browse"],[data-act="m-take"],[data-act="dupsong"],[data-act="practice-sheets"]').count(),0);
    assert.deepEqual(await viewer.evaluate(()=>[song().take,prevSongOf(song()).take,SONGS().length]),[2,1,3]);
    assert.deepEqual(errors,[]);
    return {liveTakeFromLyricsAndSettings:true,liveTakeAssignmentAndOriginalPreserved:true,memberTakeReceivedAndPrivateExcluded:true};
  } finally { await Promise.all(contexts.map(context=>context.close())); }
}
module.exports={checkLiveTake};
