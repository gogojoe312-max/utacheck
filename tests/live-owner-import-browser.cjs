'use strict';
const assert = require('node:assert/strict');

// Isolate the restored-size state from all other browser checks and profiles.
async function checkLiveOwnerImport({browser, origin, owner, screenshot}) {
  const options = {viewport:{width:390,height:844}, serviceWorkers:'block'};
  const context = browser.browserType().name() === 'webkit'
    ? await browser.browserType().launchPersistentContext('', {...options, headless:true})
    : await browser.newContext(options);
  try {
    const allowed = new URL(origin).origin;
    await context.route('**/*', route => {
      const req = route.request();
      return req.method()==='GET' && new URL(req.url()).origin===allowed
        ? route.continue() : route.abort('blockedbyclient');
    });
    if (context.routeWebSocket) await context.routeWebSocket('**/*', socket => socket.close());
    const page = await context.newPage(), errors = [], confirmations = [];
    page.setDefaultTimeout(90000);
    page.on('pageerror', err => errors.push(err.message));
    page.on('dialog', async dialog => {
      if (dialog.type()==='confirm') {
        confirmations.push(dialog.message());
        await dialog.accept();
      } else {
        errors.push(dialog.message());
        await dialog.dismiss();
      }
    });
    await page.goto(new URL('?openShow=qa-owner-X', origin).href);
    await page.locator('[data-owner-show-waiting]').waitFor();
    await page.waitForFunction(() => normalStartupInitialized && !PrivatePreparationUI.isReceiving() && !saving);
    // A bound destination must not serialize the rest of a restored editor.
    // This separate fixture would exceed 100 MiB as JSON; it shares one string.
    assert.deepEqual(await page.evaluate(() => {
      const api=RecoveryDeliveryScope, gid='qa-live', gistId='a'.repeat(32), hash='b'.repeat(64);
      const src='https://gist.githubusercontent.com/qa/'+gistId+'/raw/utacheck.json';
      const packet={app:'utacheck-existing-delivery',version:2,targets:[{groupName:'QA',gistId,src,
        sourceSha256:hash,expectedRemoteSha256:'c'.repeat(64),sourceShowIds:['original']}]};
      const state={groups:[{id:gid,name:'QA',gistId,src},{id:'private',name:'Workshop',nopub:true}],
        recoveredShowSources:{[hash]:{source:{sha256:hash},focusGroupId:gid}},
        shows:[{id:'restored',name:'Earlier',groupId:gid,recoveredSourceShowId:'original'},
          {id:'workshop',name:'Workshop',groupId:'private',nopub:true,deliveryMode:'song'}],
        songs:[{id:'earlier',showId:'restored',groupId:gid},
          {id:'chosen',showId:'workshop',groupId:gid,deliveryGroupId:gid,memberDeliveryOverride:true},
          {id:'private-row',showId:'workshop',groupId:gid,deliveryGroupId:gid}],
        staffMemos:Array(101).fill('x'.repeat(1024*1024))};
      const scope=api.boundScope(state,packet,gid);
      const rows=state.songs.filter(api.nativeSongFilter(state,gid)).map(song=>song.id);
      state.groups[1].gistId=gistId;
      let collision;
      try { api.boundScope(state,packet,gid); } catch (e) { collision=e.recoveryDeliveryCode; }
      return [scope.groupId,scope.showIds,scope.sourceShowIds,rows,state.shows[1].nopub,collision];
    }), ['qa-live',['restored','workshop'],['original','workshop'],['earlier','chosen'],true,'destination-collision']);
    const raw = await page.evaluate(async owner => {
      // Test the enrolled owner path without a service worker or network credentials.
      recordingInboxProfileRequired = true;
      recordingInboxOwner = {canWrite:true};
      recordingInboxIntegration = setupRecordingInboxIntegration();
      startupRecoveryNetworkHold = true;
      S.groups.push({id:'qa-earlier-group',name:'冬ハロ99 合成旧組',nopub:true});
      S.shows.push({id:'qa-earlier',groupId:'qa-earlier-group',name:'合成旧公演',nopub:true,ts:1});
      S.songs.push({id:'qa-earlier-song',showId:'qa-earlier',groupId:'qa-earlier-group',
        title:'合成旧曲',take:1,roster:[],lines:[{t:'従来の歌詞'}]});
      S.notes.push({id:'qa-earlier-note',songId:'qa-earlier-song',showId:'qa-earlier',lineIdx:0,memo:'従来の指摘'});
      Object.assign(S,{recMode:false,showId:'qa-earlier',groupId:'qa-earlier-group'});
      save(); await saveNow();
      if (saveErr) throw Error('Legacy seed could not be stored');
      window.qaSavedShows = JSON.stringify(S.shows);
      window.qaOriginalStore = window.RecoveryDeliveryStore;
      window.RecoveryDeliveryStore = {...qaOriginalStore, commit:async () => {
        window.qaFailedWrite = true;
        return {status:'held',reason:'storage-read'};
      }};
      const operations = [];
      for (const key of ['X','Y','Z']) {
        const id = 'qa-owner-' + key, member = id+'-member';
        const packet = {app:'utacheck-live-addition',version:1,
          group:{id:id+'-group',name:key==='Z'?'ハロコン':'冬ハロ99 合成組'+key,nopub:true},
          show:{id,name:'合成公演'+key},members:[{id:member,name:'合成'+key}],
          songs:Array.from({length:key==='Z'?13:27}, (_,i) => ({
            id:id+'-song-'+i,title:'合成曲'+key+(i+1),roster:[member],
            lines:[{t:'合成歌詞'+key+(i+1),label:'合成'+key,parts:[member]}]
          }))};
        operations.push({type:'live-addition',id:id+'-op',packet,sha256:await PrivatePreparation.digest(packet)});
      }
      const file = (revision,ops) => JSON.stringify({app:'utacheck-private-preparation',version:1,owner,
        revision,createdAt:new Date().toISOString(),operations:ops});
      return {pair:file('qa-owner-import',operations.slice(0,2)),later:file('qa-later-import',operations.slice(2))};
    }, owner);
    async function choose(file=raw.pair) {
      const picker = page.waitForEvent('filechooser');
      await page.locator('[data-act="owner-live-file"]').first().click();
      await (await picker).setFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(file)});
    }
    await choose();
    const preview = page.locator('dialog[data-live-file-preview]');
    await preview.waitFor({state:'visible'});
    assert.equal(await page.evaluate(() => window.qaFailedWrite), true);
    await page.evaluate(() => {
      window.qaBeforeEdit = automaticBackupBeforeEdit;
      window.qaPreviewWrites = 0;
      automaticBackupBeforeEdit = async () => { window.qaPreviewWrites++; return false; };
    });
    await preview.locator('select[data-live-preview-show]').selectOption({index:1});
    await preview.locator('select[data-live-preview-song]').selectOption({index:26});
    assert.match(await preview.locator('[data-live-preview-lines]').innerText(), /合成歌詞Y27/);
    assert.equal(await page.evaluate(() => {
      automaticBackupBeforeEdit = window.qaBeforeEdit;
      delete window.qaBeforeEdit;
      return window.qaPreviewWrites;
    }), 0, 'Browsing a read-only preview must never require an edit checkpoint');
    await screenshot(page, 390, 'owner-file-preview');
    await preview.locator('[data-live-preview-close]').click();
    await preview.waitFor({state:'hidden'});
    const bytes = await page.evaluate(async () => {
      window.RecoveryDeliveryStore = window.qaOriginalStore;
      delete window.qaOriginalStore;
      const stored = JSON.parse(await loadRaw());
      for (const state of [S, stored]) {
        if (JSON.stringify(state.shows)!==window.qaSavedShows)
          throw Error('Read-only preview changed the show list');
      }
      // Three UTF-8 bytes per character keep the in-memory fixture small.
      S.qaPadding = '仮'.repeat(7*1024*1024);
      save(); await saveNow();
      if (saveErr) throw Error('Large owner seed could not be stored');
      return new TextEncoder().encode(await loadRaw()).byteLength;
    });
    assert(bytes > 20*1024*1024);
    await choose();
    await page.waitForFunction(() => !PrivatePreparationUI.isReceiving() && !saving && !saveDirty &&
      (S.showId==='qa-owner-X' || document.querySelector('dialog[data-live-file-preview][open]')), null, {timeout:60000});
    assert.equal(await preview.isVisible(), false, 'Large owner state should save both shows without falling back to preview');
    assert.equal(confirmations.length, 2);
    for (const message of confirmations) assert.match(message, /合成公演X（27曲）.*合成公演Y（27曲）/);
    await page.reload();
    await page.waitForFunction(() => normalStartupInitialized && S.showId==='qa-owner-X');
    await page.locator('[data-lyric-line] .txt').filter({hasText:'合成歌詞X1'}).first().waitFor();
    await screenshot(page, 390, 'owner-large-reloaded');
    assert(await page.evaluate(() => {
      const old = S.songs.find(s => s.id==='qa-earlier-song'), note = S.notes.find(n => n.id==='qa-earlier-note');
      return S.qaPadding === '仮'.repeat(7*1024*1024) && S.shows.some(s => s.id==='qa-earlier') &&
        old?.lines[0]?.t==='従来の歌詞' && note?.memo==='従来の指摘' && note.songId===old.id &&
        !('parts' in old.lines[0]) && !('memberIds' in note) && !('tags' in note) &&
        ['X','Y'].every(key => {
          const id = 'qa-owner-'+key, songs = S.songs.filter(s => s.showId===id);
          return S.shows.filter(s => s.id===id).length===1 && S.shows.find(s => s.id===id).nopub===true &&
            S.groups.some(g => g.id===id+'-group' && g.nopub===true) &&
            songs.length===27 && songs.every((s,i) => s.id===id+'-song-'+i &&
              s.lines[0].t==='合成歌詞'+key+(i+1) && s.lines[0].parts[0]===id+'-member');
        });
    }), 'Legacy data and both private sets of songs and assignments survived native reload');
    // A subsequent file keeps an independent private group and roster. The
    // unverified older group with a similar name must keep its own button.
    const settings = page.locator('[data-settings-panel="live-materials"]');
    async function checkArtist(panel, action, keys) {
      const buttons = panel.locator('[data-act="showfilter"]');
      const concert = buttons.filter({hasText:/^ハロコン$/});
      assert.equal(await concert.count(),1);
      assert.equal(await buttons.filter({hasText:/冬ハロ99 合成組|冬ハロ27/}).count(),0);
      assert.equal(await buttons.filter({hasText:'冬ハロ99 合成旧組'}).count(),1);
      await concert.click();
      const rows = panel.locator('[data-act="'+action+'"]');
      await rows.nth(keys.length).waitFor({state:'detached',timeout:5000});
      assert.deepEqual(await rows.evaluateAll(nodes=>nodes.map(n=>n.dataset.id).sort()),keys.map(k=>'qa-owner-'+k));
      for (const row of await rows.all()) assert(await row.isVisible());
    }
    await page.locator('[data-act="go-setup"]').click();
    await settings.waitFor();
    await checkArtist(settings,'useshow',['X','Y']);
    await page.evaluate(() => {
      recordingInboxProfileRequired = true;
      recordingInboxOwner = {canWrite:true};
      recordingInboxIntegration = setupRecordingInboxIntegration();
      startupRecoveryNetworkHold = true;
    });
    await page.waitForFunction(() => !saving && !saveDirty && Date.now()>=scrollingUntil);
    await choose(raw.later);
    await page.waitForFunction(() => S.showId==='qa-owner-Z' && !saving && !saveDirty);
    await page.locator('[data-act="go-setup"]').click();
    await settings.waitFor();
    await checkArtist(settings,'useshow',['X','Y','Z']);
    await screenshot(page,390,'owner-concert-settings');
    await settings.locator('[data-act="useshow"][data-id="qa-owner-X"]').click();
    await page.locator('[data-act="songpicker"]').click();
    await page.locator('[data-act="picker"]').first().click();
    const picker = page.locator('.sheet').filter({has:page.locator('[data-act="showfilter"]')});
    await picker.waitFor();
    await checkArtist(picker,'jumpshow',['X','Y','Z']);
    await screenshot(page,390,'owner-concert-picker');
    await picker.locator('[data-act="jumpshow"][data-id="qa-owner-Y"]').click();
    await page.waitForFunction(() => S.showId==='qa-owner-Y' && !saving && !saveDirty);
    await page.reload();
    await page.waitForFunction(() => normalStartupInitialized);
    assert(await page.evaluate(() => S.showId==='qa-owner-Y' && S.groupId==='qa-owner-Y-group'
      && showsFor().length===3 && S.notes.some(n=>n.id==='qa-earlier-note' && n.memo==='従来の指摘')
      && ['X','Y','Z'].every(key => {
        const id='qa-owner-'+key, gid=id+'-group', member=id+'-member';
        return S.groups.some(g=>g.id===gid && g.nopub && g.name===(key==='Z'?'ハロコン':'冬ハロ99 合成組'+key))
          && S.shows.some(s=>s.id===id && s.groupId===gid && s.nopub)
          && S.members.some(m=>m.id===member && m.name==='合成'+key)
          && S.songs.some(s=>s.showId===id && s.groupId===gid && s.lines[0].parts[0]===member)
          && S.privatePreparations[id+'-op'].showId===id;
      })), 'The artist filter preserves the chosen show and independent private groups on reload');
    // Recreate the standalone status overlay and narrow keyboard viewport.
    await page.evaluate(()=>{
      document.documentElement.style.setProperty('--app-status-edge','59px');
      U.view='setup';U.menu=null;U.sheet=null;render(true);
    });
    await page.locator('[data-owner-access]:visible').first().click();
    const opt=page.locator('[data-owner-receipts]');
    const dialog=page.locator('dialog[data-private-preparation-connection]');
    const field=dialog.locator('[data-private-preparation-token]');
    const submit=dialog.locator('[data-act="private-preparation-connect"]');
    const message=dialog.locator('[data-connection-message]');
    assert.equal(await opt.isChecked(),false);
    await dialog.getByText('自動記録',{exact:true}).click();
    assert.equal(await opt.isChecked(),true);
    assert.match(await page.locator('[data-owner-key]').getAttribute('href'),/contents=write/);
    const inside=async()=>dialog.evaluate(el=>{
      const rect=el.getBoundingClientRect(),v=window.visualViewport;
      return rect.top>=59 && rect.bottom<=v.height+1 && rect.left>=8 &&
        rect.right<=v.width-8 && el.scrollWidth<=el.clientWidth &&
        el.querySelector('header').getBoundingClientRect().top>=59;
    });
    assert(await inside());
    await screenshot(page,390,'owner-connection');
    await opt.uncheck();
    assert.match(await page.locator('[data-owner-key]').getAttribute('href'),/contents=read/);
    await opt.check();
    await submit.click();
    assert.match(await message.textContent(),/貼り付け/);
    assert(await field.evaluate(el=>document.activeElement===el && el.type==='password' &&
      el.offsetHeight>=44 && parseFloat(getComputedStyle(el).fontSize)>=16 && parseFloat(getComputedStyle(el).borderWidth)>=1));
    await page.setViewportSize({width:320,height:390});
    await page.waitForFunction(()=>[document.querySelector('[data-private-preparation-token]'),document.querySelector('[data-act="private-preparation-connect"]')].every(el=>{
      const r=el.getBoundingClientRect();
      return r.top>=document.querySelector('dialog[open] header').getBoundingClientRect().bottom && r.bottom<=390;
    }),null,{timeout:6000});
    assert(await inside());
    await screenshot(page,320,'owner-connection-short');
    const fake='github_pat_'+'Z'.repeat(45);
    await page.evaluate(()=>{
      window.PrivatePreparationSource={read:async()=>({status:'unavailable',stage:'repository',code:'HTTP_404'})};
    });
    await field.fill(fake);
    await submit.click();
    await message.filter({hasText:'404'}).waitFor({timeout:16000});
    assert.equal(await field.inputValue(),fake);
    assert(await page.evaluate(()=>!document.querySelector('dialog[open]').outerHTML.includes('Z'.repeat(45))));
    await page.locator('[data-private-preparation-close]').click();
    await dialog.waitFor({state:'detached'});
    await page.locator('[data-owner-access]:visible').first().click();
    assert.equal(await field.inputValue(),'');
    // These existing shows have been renamed, moved, and given per-song
    // destinations. The imported content still matches, even in a legacy save.
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(async raw=>{
      recordingInboxProfileRequired=true;
      recordingInboxOwner={canWrite:true};
      recordingInboxIntegration=setupRecordingInboxIntegration();
      startupRecoveryNetworkHold=true;
      const manifest=JSON.parse(raw.pair);
      manifest.operations.push(...JSON.parse(raw.later).operations);
      for(const k of ['X','Y','Z']){
        const id='qa-owner-'+k, g=S.groups.find(g=>g.id===id+'-group');
        const sw=S.shows.find(s=>s.id===id);
        if(k!=='Z')g.name='冬ハロ27 合成 Route '+k;
        sw.name=k==='Z'?'12/23 リハ':'Route '+k;
        sw.folder='27Hello 合成';sw.deliveryMode='song';delete sw.nopub;
        delete S.privatePreparations[id+'-op'].showId;
      }
      for(let i=0;i<73;i++)S.notes.push({id:'qa-feedback-'+i,showId:'qa-owner-Z',songId:'qa-owner-Z-song-'+(i%4),
        lineIdx:0,memberIds:['qa-owner-Z-member'],tags:[],memo:'Private rehearsal '+i});
      const line=S.songs.find(s=>s.id==='qa-owner-X-song-0').lines[0];
      const label=line.label;delete line.label;line.label=label;
      save();await saveNow();
      window.qaReports=[];
      window.PrivatePreparationSource={read:async()=>({status:'ready',manifest,sourceSha:'a'.repeat(40)})};
      window.PreparationResults={...PreparationResults,write:async({report})=>{
        PreparationResults.validate(report);qaReports.push(report);
        return {status:'confirmed',sequence:report.sequence};
      }};
    },raw);
    await opt.check();
    await field.fill(fake);
    await submit.click();
    await dialog.waitFor({state:'detached',timeout:16000});
    await page.waitForFunction(()=>qaReports.length&&!PrivatePreparationUI.isReceiving(),null,{timeout:30000});
    assert.deepEqual(await page.evaluate(()=>qaReports.at(-1).operations.map(o=>o.code)),Array(3).fill('LIVE_SAVED'));
    await page.evaluate(()=>{U.view='setup';U.showFilter='';U.sheet=null;U.menu=null;render(true);});
    await checkArtist(settings,'useshow',['X','Y','Z']);
    await settings.locator('[data-act="useshow"][data-id="qa-owner-X"]').click();
    await page.waitForFunction(()=>qaReports.at(-1).operations[0].code==='LIVE_RENDERED',null,{timeout:30000});
    assert(await page.evaluate(()=>!JSON.stringify(qaReports).includes('Private rehearsal')&&!JSON.stringify(qaReports).includes('合成歌詞')&&!JSON.stringify(qaReports).includes('Z'.repeat(45))));
    await page.waitForFunction(()=>!saving&&!saveDirty);
    await page.reload();
    await page.waitForFunction(()=>normalStartupInitialized&&!saving);
    await page.evaluate(()=>{
      U.view='setup';U.showFilter='';U.sheet=null;U.menu=null;render(true);
    });
    await checkArtist(settings,'useshow',['X','Y','Z']);
    await screenshot(page,390,'owner-concert-restored');
    await settings.locator('[data-act="useshow"][data-id="qa-owner-X"]').click();
    await page.locator('[data-lyric-line] .txt').filter({hasText:'合成歌詞X1'}).first().waitFor();
    assert(await page.evaluate(()=>S.notes.some(n=>n.id==='qa-earlier-note')&&S.shows.filter(s=>s.folder==='27Hello 合成').length===3&&
      S.songs.filter(s=>s.showId==='qa-owner-Z').length===13&&S.notes.filter(n=>n.showId==='qa-owner-Z').length===73));
    assert.deepEqual(errors, []);
    return {largeOwnerLiveReload:true,ownerFilePreview:true,ownerConcertFilter:true,ownerConnectionVisible:true};
  } finally {
    await context.close();
  }
}
module.exports = {checkLiveOwnerImport};
