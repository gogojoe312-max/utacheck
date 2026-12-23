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
    const raw = await page.evaluate(async owner => {
      // Test the enrolled owner path without a service worker or network credentials.
      recordingInboxProfileRequired = true;
      recordingInboxOwner = {canWrite:true};
      recordingInboxIntegration = setupRecordingInboxIntegration();
      startupRecoveryNetworkHold = true;
      S.groups.push({id:'qa-earlier-group',name:'合成旧組',nopub:true});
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
      for (const key of ['X','Y']) {
        const id = 'qa-owner-' + key, member = id+'-member';
        const packet = {app:'utacheck-live-addition',version:1,
          group:{id:id+'-group',name:'合成組'+key,nopub:true},
          show:{id,name:'合成公演'+key},members:[{id:member,name:'合成'+key}],
          songs:Array.from({length:27}, (_,i) => ({
            id:id+'-song-'+i,title:'合成曲'+key+(i+1),roster:[member],
            lines:[{t:'合成歌詞'+key+(i+1),label:'合成'+key,parts:[member]}]
          }))};
        operations.push({type:'live-addition',id:id+'-op',packet,sha256:await PrivatePreparation.digest(packet)});
      }
      return JSON.stringify({app:'utacheck-private-preparation',version:1,owner,
        revision:'qa-owner-import',createdAt:new Date().toISOString(),operations});
    }, owner);
    async function choose() {
      const picker = page.waitForEvent('filechooser');
      await page.locator('[data-act="owner-live-file"]').first().click();
      await (await picker).setFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(raw)});
    }
    await choose();
    const preview = page.locator('dialog[data-live-file-preview]');
    await preview.waitFor({state:'visible'});
    assert.equal(await page.evaluate(() => window.qaFailedWrite), true);
    await preview.locator('select[data-live-preview-show]').selectOption({index:1});
    await preview.locator('select[data-live-preview-song]').selectOption({index:26});
    assert.match(await preview.locator('[data-live-preview-lines]').innerText(), /合成歌詞Y27/);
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
    assert.deepEqual(errors, []);
    return {largeOwnerLiveReload:true,ownerFilePreview:true};
  } finally {
    await context.close();
  }
}
module.exports = {checkLiveOwnerImport};
