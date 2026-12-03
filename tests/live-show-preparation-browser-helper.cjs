'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');

async function checkLiveShowPreparation(page, width, {screenshot}) {
  const groupName = '合成ステージ';
  const memberNames = ['合甲', '合乙', '合丙', '合丁', '合戊', '合己', '合庚', '合辛'];
  const fixtures = await page.evaluate(async ({groupName, memberNames}) => {
    S.groups.push({id:'qa-stage-group', name:groupName, gistId:'a'.repeat(32)});
    S.groups.find(g => g.id === 'qa-rec-only-fresh').name = groupName;
    const roster = memberNames.map((name, i) => {
      const id = 'qa-stage-person-' + i;
      // Existing owner backups retain display spelling and incomplete song rosters.
      // The actual line assignment still proves which registered singer is used.
      S.members.push({id, name:i === 0 ? '合 甲' : name});
      return id;
    });
    S.shows.push({id:'qa-stage-anchor', groupId:'qa-stage-group', name:'合成の既存公演', ts:1});
    for (let i = 0; i < 2; i++) {
      const song = {id:'qa-stage-anchor-' + i, groupId:'qa-stage-group', showId:'qa-stage-anchor',
        title:'既存の合成曲' + i, take:1, roster:roster.filter((_,index) => index !== 1), blocks:{},
        lines:[{t:'既存の合成テキスト' + i, label:'全', parts:roster.slice()}]};
      song.sig = songSig(song);
      S.songs.push(song);
    }
    Object.assign(S, {viewer:false, recMode:false, showId:'qa-stage-anchor', groupId:'qa-stage-group'});
    Object.assign(U, {view:'live', songIdx:0, showFilter:'', menu:null, sheet:null, picker:false, overview:false});
    recordingInboxProfileRequired = true;
    recordingInboxOwner = {canWrite:true};
    recordingInboxIntegration = setupRecordingInboxIntegration();
    startupRecoveryNetworkHold = true;
    renderPointers.clear(); scrollingUntil = 0; render(true);
    save(); await saveNow();
    if (saveErr) throw Error('Unable to seed the existing LIVE group');
    const originals = [];
    const expected = [];
    const sourceFile = async (name, bytes) => ({
      app:'utacheck-original-excel', version:1, name, size:bytes.length,
      sha256:await startupExcelDigest(bytes), base64:btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')),
    });
    for (let i = 0; i < 10; i++) {
      const wb = XLSX.utils.book_new();
      const rows = [['','作詞：合成'], ['A',memberNames.slice(0,2).join('・')],
        [memberNames[0],'最初の合成フレーズ' + i], ['','続く合成フレーズ' + i],
        [memberNames[1],'三行目の合成フレーズ' + i], ['A','ブロック用の合成フレーズ' + i]];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), '通常歌割');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['別','別の編成の歌詞']]), '別編成');
      const file = {name:'合成曲' + (10 - i) + '.xlsx'};
      const bytes = new Uint8Array(XLSX.write(wb, {type:'array',bookType:'xlsx'}));
      const parsed = await parseXLSX(file, bytes);
      const original = await sourceFile(file.name, bytes);
      originals.push(original);
      expected.push({id:'qa-stage-song-' + i, title:'公演用 ' + parsed.title, parsed, originalSha256:original.sha256});
      if (!i) {
        // Both workbooks match the same first-sheet layout and lyrics. The
        // private show's explicit original must win even if the other arrives first.
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['別の原本の付録']]), '付録');
        const variant = new Uint8Array(XLSX.write(wb, {type:'array',bookType:'xlsx'}));
        originals.unshift(await sourceFile('公演用 ' + parsed.title + '.xlsx', variant));
      }
    }
    return {originals, expected};
  }, {groupName, memberNames});
  // Simulate the owner deliberately moving on to the next song before delivery.
  await page.locator('[data-act="next"]').click();
  await page.waitForFunction(() => song()?.id === 'qa-stage-anchor-1');
  const {originals, expected} = fixtures;
  const songs = expected.map(({id,title,originalSha256}) => ({id,title,originalSha256}));
  const show = {id:'qa-stage-new', name:'合成の追加公演', date:'2031-03-01', ts:Date.UTC(2031,2,1)};
  const packet = {app:'utacheck-live-addition', version:2, target:{groupName, memberNames}, show, songs};
  const makeOperation = (id,type,packet) => ({id,type,packet,sha256:createHash('sha256').update(JSON.stringify(packet)).digest('hex')});
  const operation = makeOperation('qa-stage-live-op','live-addition',packet);
  const workbookOperations = originals.map((p,i) => makeOperation('qa-stage-file-' + i,'original-excel',p));
  const keep = () => page.evaluate(() => {
    const unrelated = Object.fromEntries(['groups','members','rsongs','notes','pubNotes','recs','plan','rosters','recordingUpdateHeads','autoPub','bkGistId'].map(k => [k,S[k]]));
    return JSON.stringify({...unrelated, shows:S.shows.filter(x => x.id !== 'qa-stage-new'),
      songs:S.songs.filter(x => x.showId !== 'qa-stage-new')});
  });
  const publication = () => page.evaluate(() => {
    const data = publicationData('qa-stage-group');
    delete data.version;
    return JSON.parse(JSON.stringify(data));
  });
  const original = await keep();
  const published = await publication();
  assert(published.shows.some(show => show.id === 'qa-stage-anchor'));
  // Only the source and receipt destination are local fakes. The native owner
  // gate, manifest hashes, source recheck, state backup and receipt transaction run.
  await page.evaluate(operations => {
    const report = async ({report}) => {
      window.__qaLiveShowReport = report.operations;
      return {status:'confirmed', sequence:report.sequence};
    };
    const source = {report, read:async ({owner}) => ({status:'ready',sourceSha:'8'.repeat(40),
      manifest:{app:'utacheck-private-preparation',version:1,owner,revision:'qa-existing-stage',
        createdAt:'2031-03-01T00:00:00Z',operations}})};
    window.PrivatePreparationSource = source;
    window.ProgressPreparationSource = source;
    window.PreparationRelaySource = source;
    window.PreparationResults = {...window.PreparationResults,relayReport:report};
  }, [operation, ...workbookOperations]);
  const receive = async () => {
    for (let attempt = 0; attempt < 10; attempt++) {
      await page.evaluate(() => { document.activeElement?.blur(); renderPointers.clear(); scrollingUntil = 0; });
      await page.waitForFunction(() => !PrivatePreparationUI.isReceiving() && !saving && !syncing && !publishInFlight);
      const result = await page.evaluate(() => PrivatePreparationUI.receive(true));
      if (!['busy','deferred'].includes(result.status)) return result;
      await page.waitForTimeout(250);
    }
    throw Error('The owner receiver did not settle');
  };
  const got = await receive();
  assert(['applied','current'].includes(got.status), JSON.stringify({got,status:await page.evaluate(() => PrivatePreparationUI.getStatus())}));
  assert.equal(await page.evaluate(id => window.__qaLiveShowReport?.find(o => o.id === id)?.status, operation.id), 'applied');
  assert.equal(await page.evaluate(() => song()?.id), 'qa-stage-anchor-1', 'Receiving a new show keeps the open lyric');
  assert.equal(await keep(), original, 'Existing LIVE/REC work and publishing targets were altered');
  assert.deepEqual(await publication(), published, 'The new private show leaked into the existing member payload');
  const snapshot = () => page.evaluate(() => ({
    shows:S.shows.filter(s => s.id === 'qa-stage-new'),
    receipt:S.privatePreparations['qa-stage-live-op'],
    receipts:Object.fromEntries(Object.entries(S.privatePreparations).filter(([id]) => id.startsWith('qa-stage-file-'))),
    songs:S.songs.filter(s => s.showId === 'qa-stage-new').map(s => ({
      id:s.id, group:s.groupId, title:s.title, sheet:s.sheetName, pin:s.preparedOriginalSha256 || '', original:s.xlsSourceId, blocks:s.blocks, cells:s.blockCells,
      blockRows:s.blockRows, roster:s.roster, sig:s.sig, reproducible:songSig(s),
      rows:s.lines.map(l => [l.t,l.parts,l.cell,l.lcell,!!l.cont]),
    })),
  }));
  const first = await snapshot();
  assert.equal(first.shows.length, 1);
  assert.equal(first.shows[0].groupId, 'qa-stage-group');
  assert.equal(first.shows[0].nopub, true);
  assert.equal(first.receipt.sha256, operation.sha256);
  assert.deepEqual(first.songs.map(s => s.id), songs.map(s => s.id));
  for (const [i, op] of workbookOperations.entries()) {
    assert.equal(first.receipts[op.id]?.sha256, op.sha256);
    assert.equal(first.receipts[op.id].linked, i === 0 ? 0 : 1, 'A different version attached to a pinned song');
  }
  for (let i = 0; i < songs.length; i++) {
    const received = first.songs[i], parsed = expected[i].parsed;
    const ids = ['qa-stage-person-0','qa-stage-person-1'];
    assert.equal(received.group, 'qa-stage-group');
    assert.equal(received.title, songs[i].title);
    assert.equal(received.pin, songs[i].originalSha256);
    assert.equal(received.original, 'sha256-' + songs[i].originalSha256);
    assert.equal(received.sheet, '通常歌割');
    assert.deepEqual(received.roster, ids);
    assert.deepEqual(received.blocks, {A:ids});
    assert.deepEqual(received.cells, {A:'B2'});
    assert.deepEqual(received.blockRows, [{b:'A',ncell:'A2',lcell:'B2'}]);
    assert.equal(received.sig, received.reproducible);
    assert.deepEqual(received.rows, parsed.lines.map((row, n) => [
      row[1], [[ids[0]],[ids[0]],[ids[1]],ids][n], row[2], row[3], n === 1,
    ]));
  }
  assert.equal((await receive()).status, 'current');
  assert.deepEqual(await snapshot(), first);
  await page.reload();
  await page.waitForFunction(() => normalStartupInitialized);
  assert.deepEqual(await snapshot(), first, 'Owner reload must retain the complete new show and receipt');
  const retained = await page.evaluate(async hashes => {
    return Promise.all(hashes.map(async hash => {
      const blob = await getClip('xls:sha256-' + hash);
      return blob instanceof Blob ? startupExcelDigest(blob) : null;
    }));
  }, originals.map(file => file.sha256));
  assert.deepEqual(retained, originals.map(file => file.sha256), 'Reloaded original bytes must match each source');

  await page.evaluate(() => {
    S.viewer = false; S.recMode = false;
    Object.assign(U, {view:'setup', menu:null, sheet:null, showFilter:'qa-stage-group', overview:false});
    renderPointers.clear(); scrollingUntil = 0; render(true);
  });
  const choice = page.locator('[data-act="useshow"][data-id="qa-stage-new"]');
  await choice.waitFor({state:'visible'});
  await choice.click();
  for (let i = 0; i < songs.length; i++) {
    if (i) await page.locator('[data-act="next"]').click();
    assert.equal(await page.evaluate(() => song().id), songs[i].id);
    assert.deepEqual(await page.locator('[data-lyric-line] .txt').allTextContents(), expected[i].parsed.lines.map(row => row[1]));
  }
  await screenshot(page, width, 'private-show-existing-group-final-song');
  return {privateLiveShowAddedToExistingGroup:true, privateLiveAllSongsAssignedInOrder:true,
    privateLiveWorkbookReferencesAndBytesSurviveReload:true, privateLiveReceiptAndOriginalCellsSurviveReload:true, existingMemberDeliveryUnchanged:true};
}
module.exports = {checkLiveShowPreparation};
