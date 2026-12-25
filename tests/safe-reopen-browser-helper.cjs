'use strict';
const assert=require('node:assert/strict');

exports.checkSafeReopen=async function checkSafeReopen(browser,origin,width,screenshot){
  const base=new URL(origin), safe=new URL(origin);
  safe.search='?safe=1';
  const options={viewport:{width,height:844},serviceWorkers:'block'};
  const context=browser.browserType().name()==='webkit'
    ? await browser.browserType().launchPersistentContext('',{...options,headless:true})
    : await browser.newContext(options);
  const errors=[],external=[];
  try {
    await context.route('**/*',route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin===base.origin && req.method()==='GET' && !url.pathname.endsWith('/setlist.json'))return route.continue();
      external.push([url.origin,req.method()]);
      return route.abort('blockedbyclient');
    });
    const tab=async()=>{
      const page=await context.newPage();
      page.setDefaultTimeout(20000);
      page.on('pageerror',e=>errors.push(e.message));
      return page;
    };
    const ready=page=>page.waitForFunction(()=>typeof normalStartupInitialized!=='undefined'&&normalStartupInitialized);
    const snapshot=page=>page.evaluate(()=>{
      const {lib,songs,notes}=publicationData('group');
      return JSON.parse(JSON.stringify({lib,songs,notes,ownerNotes:S.notes,staff:S.staffMemos,show:S.showId,
        linked:!!S.ghToken&&S.bkGistId==='synthetic-backup'}));
    });
    const owner=await tab();
    await owner.goto(base.href);
    await ready(owner);
    assert.equal(await owner.locator('#safe-mode-banner:visible').count(),0);
    await owner.evaluate(async()=>{
      S={...structuredClone(S0),deviceId:'synthetic-owner',autoPub:false,ghToken:'synthetic',bkGistId:'synthetic-backup',
        groupId:'group',showId:'show',groups:[{id:'group',name:'合成組'},{id:'private',name:'配信しない',nopub:true}],
        shows:[{id:'show',name:'合成公演',groupId:'group',folder:'合成フォルダ'}],members:[{id:'member',name:'合成甲'}],
        songs:['甲','乙'].map(id=>({id,title:'合成曲'+id,showId:'show',groupId:'group',roster:['member'],blocks:{},
          lines:[{label:'合成甲',parts:['member'],t:'合成歌詞'+id}]})),
        notes:[{id:'prior',songId:'甲',showId:'show',lineIdx:0,memberIds:['member'],tags:['pitch'],memo:'合成指摘'}],
        staffMemos:{'show|甲':'合成スタッフメモ'}};
      // Only hold this fixture's normal-mode page during navigation. The new
      // safe-mode document starts with a fresh U and the saved connection.
      Object.assign(U,{view:'live',songIdx:0,showFilter:'',busy:'QA'});
      rememberViewSelection();save();await saveNow();
      if(saveErr)throw Error('Failed to seed owner');
    });
    const expected=await snapshot(owner);
    assert.equal(expected.songs.length,2);
    assert.equal(expected.notes[0].memo,'合成指摘');
    await owner.goto(safe.href);
    const verify=async page=>{
      await ready(page);
      const banner=page.locator('#safe-mode-banner');
      await banner.waitFor({state:'visible'});
      assert.match(await banner.innerText(),/軽量/);
      await page.locator('[data-lyric-line="0"] .txt').waitFor();
      assert.deepEqual(await snapshot(page),expected);
    };
    await verify(owner);
    await owner.locator('[data-lyric-line="0"] .txt').filter({hasText:'合成歌詞甲'}).waitFor();
    await owner.locator('[data-lyric-line="0"] .tagpill').filter({hasText:'合成指摘'}).waitFor();
    await owner.evaluate(()=>{window.dispatchEvent(new Event('online'));idleBackupTick();});
    await owner.waitForTimeout(1500);
    assert.equal(await owner.evaluate(()=>!!(backupInFlight||syncing||PrivatePreparationUI.isReceiving())),false);
    await screenshot(owner,width,'safe-owner-saved-feedback');
    await owner.locator('.song-header [data-act="go-setup"]').click();
    await owner.getByText('軽量モードでは保存済みの資料を使います。',{exact:false}).first().waitFor();
    await owner.locator('.settings-song-row[data-drop="g:乙"] [data-act="opensong"]').click();
    await owner.locator('[data-lyric-line="0"] .txt').filter({hasText:'合成歌詞乙'}).waitFor();
    await owner.reload();
    await verify(owner);
    await owner.close();
    const reopened=await tab();
    await reopened.goto(safe.href);
    await verify(reopened);
    await reopened.getByRole('button',{name:'通常に戻す',exact:true}).click();
    await reopened.locator('#safe-mode-banner').waitFor({state:'detached'});
    assert.equal(new URL(reopened.url()).searchParams.has('safe'),false);
    assert.deepEqual(await snapshot(reopened),expected);
    assert.deepEqual(errors,[]);
    assert.deepEqual(external,[],'Lightweight reopening must not start network synchronization');
    return {safeOwnerReopened:true,safeOwnerFeedbackPreserved:true,safeOwnerNetworkQuiet:true};
  } finally {await context.close();}
};
