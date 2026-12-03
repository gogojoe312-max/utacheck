'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto').webcrypto;
const XLSX = require('../vendor/xlsx.full.min.js');
const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');

function setup() {
  const clips = new Map();
  const context = vm.createContext({XLSX, Blob, Uint8Array, DataView, TextEncoder, TextDecoder, crypto, atob, btoa, setTimeout,
    startupExcelWithinBudget:() => true, songSig:() => 'fixture-signature',
    storeOriginalExcel:async blob => {
      const digest = await context.startupExcelDigest(blob);
      clips.set('xls:sha256-' + digest, blob);
      return 'sha256-' + digest;
    },
    getClip:async key => clips.get(key)});
  for (const name of ['NAMESEP', 'HAMO_RE', 'cleanName', 'looksName'])
    vm.runInContext(source.match(new RegExp('^const ' + name + ' = .+$', 'm'))[0], context);
  for (const name of ['cleanText','softText','stripParens','splitNames','nameScore','pickSheet','trimExcelRange','readBubbles','parseXLSX','finalize','buildSong',
    'compactMemberLabel','viewerMemberName','startupExcelDigest','readOriginalExcel','originalExcelSheet','originalExcelLayout','inspectOriginalExcel','originalExcelGroupRepair','originalExcelAttachment',
    'attachOriginalExcelMetadata','applyOriginalDisplayCuts','prepareOriginalExcelAttachment']) {
    const start = source.indexOf('function ' + name + '(');
    assert.notEqual(start, -1, name);
    vm.runInContext(source.slice(source.lastIndexOf('\n', start) + 1, source.indexOf('\n}', start) + 2), context);
  }
  return context;
}

function book(extraSheetValue = '原本の版') {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['甲', '合成の最初の歌詞です'], ['乙', '合成の二行目です'],
    ['甲・乙（ハモ）', '合成の三行目です'], ['', 'その続きの合成歌詞です'], ['全', '最後の合成歌詞です']
  ]), '歌割');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[extraSheetValue]]), '補足');
  return XLSX.write(wb, {type:'buffer', bookType:'xlsx'});
}

async function material(context, bytes, legacy = false) {
  const members = [];
  const options = legacy ? {namesOf:name => context.splitNames(name, true)} : {};
  const parsed = await context.parseXLSX({name:'M01_テスト.xlsx'}, bytes, options);
  const so = context.buildSong(parsed, {...options,uid:() => 'new-song',addMember:name => {
    let member = members.find(row => row.name === name);
    if (!member) { member = {id:'p' + members.length, name}; members.push(member); }
    return member;
  }});
  return {members, songs:[so], notes:[{songId:so.id,lineIdx:2,memo:'記録'}]};
}

test('harmony after a named singer preserves the source label without adding a member, including original Excel rechecks for earlier imports', async () => {
  const c = setup(), bytes = book(), blob = new Blob([bytes]), prepared = await c.readOriginalExcel(blob);
  for (const legacy of [false,true,false]) {
    const state = await material(c, bytes, legacy), so = state.songs[0], before = JSON.stringify(state);
    const names = ids => Array.from(ids, id => state.members.find(m => m.id === id).name);
    assert.deepEqual(names(so.roster), legacy ? ['甲','乙','乙ハモ'] : ['甲','乙']);
    assert.deepEqual(names(so.lines[2].parts), ['甲', legacy ? '乙ハモ' : '乙']);
    assert.deepEqual(names(so.lines[3].parts), names(so.lines[2].parts));
    assert.deepEqual(names(so.lines[4].parts), names(so.roster));
    assert.equal(so.lines[2].labelRaw, '甲・乙（ハモ）');
    assert.equal(so.lines[2].cell, 'A3');
    assert.equal(await c.inspectOriginalExcel(so,blob,prepared,state), true);
    assert.ok(await c.originalExcelAttachment(so,blob,prepared,state));
    assert.equal(JSON.stringify(state), before);
    const changed = JSON.parse(JSON.stringify(so));
    changed.lines[2].parts = [state.members[0].id];
    assert.equal(await c.inspectOriginalExcel(changed,blob,prepared,state), false);
  }
});

test('a private show only links its assigned Full workbook, even if another version would give identical lyric/assignment cells', async () => {
  const c = setup(), full = book('Full'), variant = book('別サイズ'), state = await material(c, full);
  const packet = async bytes => ({app:'utacheck-original-excel',version:1,name:'歌割.xlsx',size:bytes.length,
    sha256:await c.startupExcelDigest(new Blob([bytes])),base64:Buffer.from(bytes).toString('base64')});
  const correct = await packet(full), other = await packet(variant), so = state.songs[0];
  assert.notEqual(correct.sha256,other.sha256);
  so.preparedOriginalSha256 = correct.sha256;
  const person = state.members[0], sourceName = person.name;
  person.name = sourceName + '（OCHA NORMA）';
  so.preparedWorkbookMembers = [[person.id,person.name,sourceName]];
  assert.equal(await c.inspectOriginalExcel(so,new Blob([full]),{},state), true);
  assert.equal(await c.inspectOriginalExcel(so,new Blob([variant]),{},state), false);
  const edited = structuredClone(state);
  edited.members[0].name = '別の人';
  assert.equal(await c.inspectOriginalExcel(edited.songs[0],new Blob([full]),{},edited), false);
  assert.equal((await c.prepareOriginalExcelAttachment(state,other)).linked, 0);
  assert.equal(so.xlsSourceId, undefined);
  const result = await c.prepareOriginalExcelAttachment(state,correct);
  assert.equal(result.linked, 1);
  assert.equal(result.state.songs[0].xlsSourceId,'sha256-' + correct.sha256);
  assert.equal((await c.prepareOriginalExcelAttachment(result.state,other)).linked, 0);
});

test('prepared LIVE intake keeps old identities and imports missing or ambiguous source labels without holding the show', () => {
  const P = require('../private-preparation.js');
  const context = setup();
  const names = ['合甲','合乙','西﨑'];
  const state = {
    groups:[{id:'live',name:'OCHA NORMA'}, {id:'rec',name:'OCHA NORMA',recordingOnly:true}],
    shows:[{id:'stage',groupId:'live'}, {id:'rec-show',groupId:'rec',hidden:true}],
    members:[{id:'person-a',name:'合甲（OCHA NORMA）'}, {id:'person-b',name:'合 乙'},
      {id:'person-c',name:'西崎'}, {id:'rec-c',name:'西﨑'}],
    songs:[{id:'anchor',showId:'stage',groupId:'live',roster:['person-a'],blocks:{B:['person-b']},
      lines:[{parts:[],main:[],extra:['person-c']}]},
      {id:'hidden',showId:'rec-show',groupId:'rec',roster:['rec-c'],lines:[]}],
    rsongs:[{id:'rec-song',groupId:'rec',roster:['rec-c']}],
  };
  const op = {type:'live-addition',id:'add-legacy-live',sha256:'1'.repeat(64),packet:{
    app:'utacheck-live-addition',version:2,target:{groupName:'OCHA NORMA',memberNames:names},
    show:{id:'next',name:'追加公演',date:'2031-12-05',ts:10},
    songs:[{id:'next-song',parsed:{title:'合成',order:names,lines:[['全','合成']]}}],
  }};
  const apply = (existing, packet = op) => P.apply(existing, packet, {buildSong:context.buildSong,memberNameKey:context.viewerMemberName});
  const roster = existing => Array.from(apply(existing).state.songs.at(-1).roster);
  const original = structuredClone(state);
  assert.deepEqual(roster(state), ['person-a','person-b','person-c']);
  assert.deepEqual(state, original);

  // With both forms in the LIVE song, the exact stored one keeps precedence.
  const both = structuredClone(state);
  both.members.push({id:'exact-c',name:'西﨑'});
  both.songs[0].lines[0].main.push('exact-c');
  assert.deepEqual(roster(both), ['person-a','person-b','exact-c']);

  const addedPerson=(result,sourceName)=>result.state.members.filter(m=>m.name===sourceName&&m.preparedLiveGroupId==='live');
  const ambiguous = structuredClone(state);
  ambiguous.members.push({id:'another-c',name:'西崎（OCHA NORMA）'});
  ambiguous.songs[0].lines[0].parts.push('another-c');
  const ambiguousResult=apply(ambiguous);
  const [separate]=addedPerson(ambiguousResult,'西﨑');
  assert.ok(separate);
  assert.deepEqual(Array.from(ambiguousResult.state.songs.at(-1).roster),['person-a','person-b',separate.id]);
  assert.deepEqual(ambiguousResult.state.members.slice(0,ambiguous.members.length),ambiguous.members);
  assert.equal(addedPerson(ambiguousResult,'西﨑').length,1);
  assert.equal(apply(ambiguousResult.state).status,'already-applied');

  const missing = structuredClone(state);
  missing.songs[0].lines[0].extra = [];
  const [newPerson]=addedPerson(apply(missing),'西﨑');
  assert.ok(newPerson);
  assert.notEqual(newPerson.id, 'rec-c');
  // An unrelated ID collision cannot hijack the new person's assignments.
  missing.members.push({id:newPerson.id,name:'他公演の人'});
  const collision=apply(missing), [disambiguated]=addedPerson(collision,'西﨑');
  assert.notEqual(disambiguated.id,newPerson.id);
  assert.deepEqual(collision.state.members.slice(0,missing.members.length),missing.members);

  const otherArtist=structuredClone(state),otherPacket=structuredClone(op);
  otherArtist.groups[0].name='他グループ';
  otherPacket.packet.target.groupName='他グループ';
  const otherResult=apply(otherArtist,otherPacket);
  assert.ok(addedPerson(otherResult,'合甲').length);
  assert.notEqual(otherResult.state.songs.at(-1).roster[0],'person-a');
  const short=structuredClone(state);
  short.members[0].name='合';
  assert.notEqual(roster(short)[0],'person-a');

  const raw=structuredClone(op);
  raw.packet.target.memberNames=['斉藤','西﨑','未使用'];
  raw.packet.songs=[{id:'next-song',originalSha256:'2'.repeat(64),parsed:{
    title:'追加曲',order:['齋藤','飛入'],lines:[['齊藤','前'],['斎藤','中'],['飛入','後']]}}];
  const imported=apply(state,raw);
  const [saito]=addedPerson(imported,'斉藤'),[guest]=addedPerson(imported,'飛入');
  assert.ok(saito&&guest);
  assert.equal(addedPerson(imported,'未使用').length,0);
  const received=imported.state.songs.at(-1);
  assert.deepEqual(Array.from(received.roster),[saito.id,guest.id]);
  assert.deepEqual(Array.from(received.lines,l=>Array.from(l.parts)),[[saito.id],[saito.id],[guest.id]]);
  assert.deepEqual(new Map(received.preparedWorkbookMembers.map(([id,name,source])=>[source,[id,name]])),
    new Map([['齋藤',[saito.id,'斉藤']],['飛入',[guest.id,'飛入']],['齊藤',[saito.id,'斉藤']],['斎藤',[saito.id,'斉藤']]]));
  const additional=structuredClone(raw);
  additional.id='another-op'; additional.packet.show={...additional.packet.show,id:'next-2',name:'次の公演'};
  additional.packet.songs[0].id='next-song-2';
  const again=apply(imported.state,additional);
  assert.deepEqual(again.state.members,imported.state.members);
  assert.deepEqual(Array.from(again.state.songs.at(-1).roster),[saito.id,guest.id]);
  const empty=structuredClone(state); empty.songs=[];
  assert.ok(addedPerson(apply(empty,raw),'斉藤').length);
  empty.groups.push({id:'duplicate',name:'OCHA NORMA'});
  assert.throws(()=>apply(empty,raw),{preparationCode:'ADDITION_CONFLICT'});
});

test('one saved member can retain two workbook spellings in the same row, block and different rows', () => {
  const c = setup(), sha = 'a'.repeat(64);
  const make = (parts, extra = {}) => ({sheetName:'歌割', blocks:{A:parts}, ...extra,
    lines:parts.map((id,i) => ({cell:'A'+(i+1),lcell:'B'+(i+1),t:'合成'+i,parts:[id]}))
      .concat({cell:'A3',lcell:'B3',t:'合成ユニゾン',parts})});
  const source = make(['斎藤','斉藤']), saved = make(['id-a','id-a'], {preparedOriginalSha256:sha,
    preparedWorkbookMembers:[['id-a','斉藤','斎藤'],['id-a','斉藤','斉藤']]});
  saved.blocks.A = ['id-a']; saved.lines[2].parts = ['id-a'];
  const compare = () => c.originalExcelLayout(saved, () => '斉藤', source, sha) === c.originalExcelLayout(source, name => name);
  assert.equal(compare(), true);
  saved.lines[0].parts = ['other-id'];
  assert.equal(compare(), false, 'A different ID with the same display name cannot replace the assigned singer');
  saved.lines[0].parts = ['id-a'];
  saved.lines[2].parts = [];
  assert.equal(compare(), false, 'A missing unison singer cannot match');
});
