'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');

async function checkOwnerShowLink(page, width, {screenshot}) {
  const base = new URL(page.url());
  const link = id => {
    const url = new URL(base);
    url.hash = '';
    url.searchParams.set('openShow', id);
    return url.href;
  };
  const waitForSong = async (showId,songId) => {
    await page.waitForFunction(([showId,songId]) => typeof normalStartupInitialized !== 'undefined'
      && normalStartupInitialized && U.view === 'live' && S.showId === showId && song()?.id === songId
      && !new URL(location.href).searchParams.has('openShow'), [showId,songId]);
    await page.locator('[data-lyric-line] .txt').first().waitFor({state:'visible'});
  };
  const selectAnchor = async () => {
    await page.evaluate(async () => {
      S.showId = 'qa-stage-anchor'; S.groupId = 'qa-stage-group'; S.recMode = false;
      Object.assign(U, {view:'setup', showFilter:'qa-stage-group', songIdx:0,
        picker:false, menu:null, sheet:null, overview:false, performanceFolderOpen:null});
      renderPointers.clear(); scrollingUntil = 0; render(true);
      save(); await saveNow();
    });
  };
  await page.evaluate(() => {
    S.shows.find(sw => sw.id === 'qa-stage-anchor').folder = '先頭の既存フォルダ';
    S.performanceFolderOrders ||= {};
    S.performanceFolderOrders[JSON.stringify(['qa-stage-group'])] = {mode:'manual',names:['先頭の既存フォルダ']};
  });
  await selectAnchor();
  const preserved = () => page.evaluate(() => JSON.stringify({
    shows:S.shows.filter(sw => sw.id !== 'qa-stage-delayed'),
    songs:S.songs.filter(so => so.showId !== 'qa-stage-delayed'),
    folderOrder:S.performanceFolderOrders, groups:S.groups, members:S.members, notes:S.notes,
    rsongs:S.rsongs, plan:S.plan, recs:S.recs, pubNotes:S.pubNotes, bkGistId:S.bkGistId,
  }));
  const before = await preserved();
  const named = page.locator('details[data-performance-folder="先頭の既存フォルダ"]');
  await named.waitFor({state:'visible'});
  const choice = page.locator('[data-act="useshow"][data-id="qa-stage-new"]');
  assert.equal(await choice.count(), 1);
  await choice.waitFor({state:'visible'});
  assert.equal(await page.locator('[data-act="owner-show-open"]').count(), 0);
  assert.equal(await page.getByText('公演の受信状況', {exact:true}).count(), 0);
  await screenshot(page, width, 'normal-private-show-in-manual-folder-list');
  await choice.click();
  await waitForSong('qa-stage-new', 'qa-stage-song-0');
  await selectAnchor();
  await page.goto(link('qa-stage-new'));
  await waitForSong('qa-stage-new', 'qa-stage-song-0');
  assert.equal(await page.locator('[data-lyric-line] .txt').first().innerText(), '最初の合成フレーズ0');
  await page.waitForFunction(() => !saveDirty && !saving);
  await page.reload();
  await waitForSong('qa-stage-new', 'qa-stage-song-0');
  assert.equal(await preserved(), before, 'Opening the link changed existing material or folder order');

  await page.goto(link('qa-stage-delayed'));
  const waiting = page.locator('[data-owner-show-waiting]');
  await waiting.waitFor({state:'visible'});
  assert.equal(await page.evaluate(() => S.shows.filter(sw => sw.id === 'qa-stage-delayed').length), 0);
  await page.locator('[data-act="owner-show-cancel"]').click();
  await page.waitForFunction(() => !new URL(location.href).searchParams.has('openShow'));
  assert(!await waiting.isVisible());
  assert.equal(await preserved(), before);

  await page.goto(link('qa-stage-delayed'));
  await waiting.waitFor({state:'visible'});
  await screenshot(page, width, 'owner-linked-show-waiting-for-receipt');
  const packet = {app:'utacheck-live-addition',version:2,
    target:{groupName:'合成ステージ',memberNames:['合甲','合乙']},
    show:{id:'qa-stage-delayed',name:'未着から届く合成公演',date:'2031-03-02',ts:Date.UTC(2031,2,2)},
    songs:[{id:'qa-stage-delayed-first',parsed:{title:'受信した合成曲',lines:[['合乙','到着した合成歌詞']]}}]};
  const operation = {id:'qa-stage-delayed-op',type:'live-addition',packet,
    sha256:createHash('sha256').update(JSON.stringify(packet)).digest('hex')};
  // Replace only the remote transport. The real receiver, owner gate,
  // source hash check, state transaction, and subsequent navigation all run.
  await page.evaluate(operation => {
    const report = async ({report}) => ({status:'confirmed',sequence:report.sequence});
    const source = {report,read:async ({owner}) => ({status:'ready',sourceSha:'9'.repeat(40),
      manifest:{app:'utacheck-private-preparation',version:1,owner,revision:'qa-delayed-link',
        createdAt:'2031-03-02T00:00:00Z',operations:[operation]}})};
    S.ghToken='qa-direct';window.PrivatePreparationSource = source;
    window.PreparationResults = {...window.PreparationResults,write:report};
    recordingInboxProfileRequired = true;
    recordingInboxOwner = {canWrite:true}; recordingInboxIntegration = setupRecordingInboxIntegration();
    startupRecoveryNetworkHold = true;
  }, operation);
  await page.waitForFunction(() => !PrivatePreparationUI.isReceiving());
  assert.equal(await page.locator('[data-act="owner-show-retry"]').count(),0);
  await page.evaluate(()=>PrivatePreparationUI.receive(true));
  await waitForSong('qa-stage-delayed','qa-stage-delayed-first');
  assert.equal(await page.locator('[data-lyric-line] .txt').first().innerText(), '到着した合成歌詞');
  await page.waitForFunction(() => !PrivatePreparationUI.isReceiving() && !saveDirty && !saving);
  const received = () => page.evaluate(() => ({
    count:S.shows.filter(sw => sw.id === 'qa-stage-delayed').length,
    receipt:S.privatePreparations?.['qa-stage-delayed-op']?.sha256,
    visibleToMembers:publicationData('qa-stage-group').shows.some(sw => sw.id === 'qa-stage-delayed'),
  }));
  assert.deepEqual(await received(), {count:1,receipt:operation.sha256,visibleToMembers:false});
  await page.reload();
  await waitForSong('qa-stage-delayed','qa-stage-delayed-first');
  assert.equal(await preserved(), before);
  assert.deepEqual(await received(), {count:1,receipt:operation.sha256,visibleToMembers:false});
  await screenshot(page,width,'owner-linked-show-after-receipt-and-reload');
  return {ownerNormalShowVisibleInManualFolderList:true, ownerDirectShowOpensExisting:true,
    ownerDirectShowWaitsForConfirmedReception:true, ownerDirectShowReloadPreservesFolderOrder:true};
}
module.exports = {checkOwnerShowLink};
