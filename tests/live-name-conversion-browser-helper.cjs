'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');

async function checkLiveNameConversion(page,width,{screenshot}) {
  const groupId = 'qa-name-group', groupName = 'OCHA NORMA', showId = 'qa-name-show';
  const books = await page.evaluate(async ({groupId,groupName}) => {
    S.groups.push({id:groupId,name:groupName,gistId:'d'.repeat(32)});
    const registered = [
      {id:'qa-saito',name:'斎藤'}, {id:'qa-ambiguous-1',name:'合丁'},
      {id:'qa-ambiguous-2',name:'合丁'}, {id:'qa-foreign',name:'北原'},
    ];
    S.members.push(...registered);
    for (const [id, group, roster] of [['qa-name-anchor',groupId,registered.slice(0,3).map(m=>m.id)],
      ['qa-name-foreign','qa-stage-group',['qa-foreign']]]) {
      S.shows.push({id,groupId:group,name:id,ts:1});
      const so = {id:id+'-song',groupId:group,showId:id,title:id,take:1,roster,
        blocks:{},lines:[{t:'以前からある合成の歌詞',parts:roster.slice()}]};
      so.sig = songSig(so); S.songs.push(so);
    }
    Object.assign(S,{ghToken:'qa-direct',viewer:false,recMode:false,showId:'qa-name-anchor',groupId});
    Object.assign(U,{view:'setup',showFilter:groupId,songIdx:0,sheet:null,menu:null,picker:false,overview:false});
    recordingInboxProfileRequired=true; recordingInboxOwner={canWrite:true};
    recordingInboxIntegration=setupRecordingInboxIntegration(); startupRecoveryNetworkHold=true;
    renderPointers.clear(); scrollingUntil=0; rememberViewSelection(); render(true); save(); await saveNow();
    const files=[];
    for (const [index,spelling] of ['斉藤','斎藤'].entries()) {
      const rows = [['','作詞：合成'],[spelling,'表記違いの歌詞'+index],['北原','未登録の担当の歌詞'+index],
        ['合丁','同名の担当の歌詞'+index],['客演','別の担当の歌詞'+index]];
      const wb=XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),'歌割');
      const bytes=new Uint8Array(XLSX.write(wb,{type:'array',bookType:'xlsx'}));
      files.push({app:'utacheck-original-excel',version:1,name:'合成演目'+index+'.xlsx',size:bytes.length,
        sha256:await startupExcelDigest(bytes),base64:btoa(Array.from(bytes,b=>String.fromCharCode(b)).join(''))});
    }
    return files;
  },{groupId,groupName});
  const op=(id,type,packet)=>({id,type,packet,sha256:createHash('sha256').update(JSON.stringify(packet)).digest('hex')});
  const add=op('qa-name-op','live-addition',{app:'utacheck-live-addition',version:2,
    target:{groupName,memberNames:['斉藤','北原','合丁'],publish:true},
    show:{id:showId,name:'合成の追加公演（表記違い）',date:'2031-03-05',ts:Date.UTC(2031,2,5)},
    songs:books.map((b,i)=>({id:'qa-remap-song-'+i,title:'合成演目'+i,originalSha256:b.sha256}))});
  const operations=[add,...books.map((b,i)=>op('qa-name-file-'+i,'original-excel',b))];
  const previousIds=await page.evaluate(()=>S.members.map(p=>p.id));
  const preserved=()=>page.evaluate(({previousIds,showId})=>JSON.stringify({
    groups:S.groups,members:S.members.filter(m=>previousIds.includes(m.id)),shows:S.shows.filter(s=>s.id!==showId),
    songs:S.songs.filter(s=>s.showId!==showId),rsongs:S.rsongs,notes:S.notes,recs:S.recs,plan:S.plan,
    scope:S.groupId,publication:publicationData('qa-name-group').shows.map(s=>s.id).filter(id=>id!==showId),
  }),{previousIds,showId});
  const sourceSha='c'.repeat(40), manifest={app:'utacheck-private-preparation',version:1,owner:'gogojoe312-max',
    revision:'qa-name-retry',createdAt:'2031-03-05T00:00:00Z',operations};
  // Restore the previous release's held result before the ordinary next launch.
  await page.evaluate(async ({manifest,sourceSha})=>{
    const key='private-preparation:results:v1',clientId='device-'+'c'.repeat(32);
    const report=PreparationResults.build({state:S,manifest,sourceSha,clientId,sequence:1,appVersion:'16.41.58.91',
      outcomes:{'qa-name-op':{status:'held',code:'UNKNOWN_MEMBER'}}});
    const comparable={...report}; delete comparable.observedAt; delete comparable.sequence;
    await idbPut(key,{clientId,sequence:1,digest:await PrivatePreparation.digest(comparable),report});
  },{manifest,sourceSha});
  await page.addInitScript(({manifest,sourceSha})=>{
    document.addEventListener('DOMContentLoaded',()=>{
      let release;
      const available=new Promise(resolve=>{release=resolve;});
      window.__qaReleaseShow=release;
      const report=async ({report})=>({status:'confirmed',sequence:report.sequence});
      const source={read:async()=>({status:'ready',sourceSha,manifest:await available || manifest}),report};
      S.ghToken='qa-direct';window.PrivatePreparationSource=source;
      window.PreparationResults={...window.PreparationResults,write:report};
      recordingInboxProfileRequired=true;recordingInboxOwner={canWrite:true};
      recordingInboxIntegration=setupRecordingInboxIntegration();startupRecoveryNetworkHold=true;
    },{once:true});
  },{manifest,sourceSha});
  await page.reload();
  await page.waitForFunction(()=>normalStartupInitialized && U.view==='live' && S.showId==='qa-name-anchor');
  assert.equal(new URL(page.url()).searchParams.has('openShow'),false);
  assert.equal(await page.evaluate(()=>!!S.privatePreparations?.['qa-name-op']),false);
  const before=await preserved();
  // An unattended launch must prepare the new show without taking over the open one.
  await page.evaluate(()=>window.__qaReleaseShow());
  await page.waitForFunction(()=>!!S.privatePreparations?.['qa-name-op'] && !PrivatePreparationUI.isReceiving());
  assert.deepEqual(await page.evaluate(()=>[U.view,S.showId,song()?.id]),['live','qa-name-anchor','qa-name-anchor-song']);
  await page.locator('.song-header [data-act="go-setup"]').click();
  await page.locator('[data-act="useshow"][data-id="'+showId+'"]').click();
  await page.waitForFunction(showId=>U.view==='live' && S.showId===showId && song()?.id==='qa-remap-song-0',showId);
  const snapshot=()=>page.evaluate(async ({previousIds,showId})=>{
    const songs=S.songs.filter(so=>so.showId===showId);
    const files=[];
    for(const song of songs){
      const blob=await getClip('xls:'+song.xlsSourceId);
      files.push(blob instanceof Blob && await inspectOriginalExcel(song,blob,{},S) ? await startupExcelDigest(blob) : '');
    }
    return {shows:S.shows.filter(sw=>sw.id===showId).length, songs:songs.map(so=>({id:so.id,rows:so.lines.map(l=>l.parts)})),
      added:S.members.filter(m=>!previousIds.includes(m.id)).map(m=>({id:m.id,name:m.name})),files,
      applied:S.privatePreparations?.['qa-name-op']?.sha256};
  },{previousIds,showId});
  const first=await snapshot();
  assert.equal(first.shows,1); assert.equal(first.applied,add.sha256);
  assert.deepEqual(first.files,books.map(b=>b.sha256));
  assert.deepEqual(first.added.map(m=>m.name).sort(),['北原','合丁','客演'].sort());
  const idOf=name=>first.added.find(m=>m.name===name).id;
  const rows=[['qa-saito'],[idOf('北原')],[idOf('合丁')],[idOf('客演')]];
  assert.deepEqual(first.songs,books.map((_,i)=>({id:'qa-remap-song-'+i,rows})));
  assert.equal(await preserved(),before);
  for(let i=0;i<books.length;i++){
    if(i)await page.locator('[data-act="next"]').click();
    await page.waitForFunction(i=>song()?.id==='qa-remap-song-'+i,i);
    assert.deepEqual(await page.locator('[data-lyric-line] .txt').allTextContents(),
      ['表記違いの歌詞','未登録の担当の歌詞','同名の担当の歌詞','別の担当の歌詞'].map(s=>s+i));
  }
  await screenshot(page,width,'owner-received-unknown-performers');
  // Reproduce the previous importer on a device which already wrote a song 2 note.
  await page.evaluate(async showId=>{
    const show=S.shows.find(sw=>sw.id===showId);
    if(show.nopub)throw Error('Explicitly group-targeted set was created private');
    show.nopub=true;
    S.notes.push({id:'qa-held-live-note',showId,songId:'qa-remap-song-1',lineIdx:0,memberIds:['qa-saito'],
      tags:['音程'],memo:'二曲目の合成指摘',at:1});
    save();await saveNow();
    if(publicationData('qa-name-group').notes.some(note=>note.memo==='二曲目の合成指摘'))throw Error('Fixture did not reproduce held note');
  },showId);
  await page.reload();
  await page.waitForFunction(showId=>normalStartupInitialized && U.view==='live' && S.showId===showId,showId);
  await page.evaluate(()=>window.__qaReleaseShow());
  assert.deepEqual(await snapshot(),first,'Reload must preserve all originals and the same scoped performer IDs');
  await page.waitForFunction(showId=>!S.shows.find(sw=>sw.id===showId).nopub && !PrivatePreparationUI.isReceiving(),showId);
  const delivery=await page.evaluate(showId=>{
    const target=publicationData('qa-name-group'),other=publicationData('qa-stage-group');
    const note=target.notes.find(row=>row.memo==='二曲目の合成指摘'),wire=target.songs[note?.songIdx];
    return {copies:target.shows.filter(sw=>sw.id===showId).length,show:wire?.showId,title:target.lib[wire?.libIdx]?.title,
      tagged:note?.tags,foreign:other.shows.some(sw=>sw.id===showId)||other.notes.some(n=>n.memo==='二曲目の合成指摘')};
  },showId);
  assert.deepEqual(delivery,{copies:1,show:showId,title:'合成演目1',tagged:['音程'],foreign:false});
  for (const recMode of [false,true]) {
    // Start once in another artist's LIVE group and once in the intended artist's REC.
    const expected=await page.evaluate(async recMode=>{
      setShowFilter(recMode?'qa-name-group':'qa-stage-group');
      if(recMode){
        S.recMode=true;S.rsongId=S.rsongs[0].id;U.recArtistFilter='';U.songIdx=0;
        rememberRecordingSelection();
      }
      save();await saveNow();
      return {group:S.groupId,show:S.showId,song:song().id};
    },recMode);
    await page.reload();
    await page.waitForFunction(({recMode,expected})=>normalStartupInitialized && S.recMode===recMode
      && S.groupId===expected.group && S.showId===expected.show && song()?.id===expected.song,{recMode,expected});
    const id=recMode?'qa-name-rec':'qa-name-other';
    const next=op(id,'live-addition',{...add.packet,show:{id,name:id,date:'2032-03-05',ts:Date.UTC(2032,2,5)},
      songs:[{id:id+'-song',parsed:{title:'追加の曲',lines:[['斉藤','追加の歌詞']]}}]});
    await page.evaluate(packet=>window.__qaReleaseShow(packet),{...manifest,revision:id,operations:[next]});
    await page.waitForFunction(id=>!!S.privatePreparations?.[id] && !PrivatePreparationUI.isReceiving(),id);
    assert.deepEqual(await page.evaluate(()=>({group:S.groupId,show:S.showId,song:song().id})),expected);
    assert.equal(await page.evaluate(()=>S.recMode),recMode);
  }
  return {heldLiveShowReceivedWithMemberConversion:true,normalLaunchReceivesWithoutSwitching:true,
    normalLaunchPreservesOtherGroupAndRecordingSelection:true};
}
module.exports={checkLiveNameConversion};
