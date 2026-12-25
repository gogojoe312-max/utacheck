'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const Preparation = require('../private-preparation.js');

function operation(publish, groupName = '合成グループ') {
  const packet = {app:'utacheck-live-addition',version:2,
    target:{groupName,memberNames:['合甲'],...(publish === undefined ? {} : {publish})},
    show:{id:'new-show',name:'合成公演',date:'2032-05-05',ts:Date.UTC(2032,4,5)},
    songs:['first','second'].map((id,i) => ({id,title:'合成曲'+i,originalSha256:String(i+1).repeat(64)}))};
  return {id:'synthetic-show-operation',type:'live-addition',packet,
    sha256:createHash('sha256').update(JSON.stringify(packet)).digest('hex')};
}
function originalState() {
  return {groups:[{id:'target',name:'合成グループ',gistId:'existing-destination'},
      {id:'other',name:'別グループ',gistId:'separate-destination'}],
    shows:[{id:'old-show',name:'既存',groupId:'target'},
      {id:'other-show',name:'別公演',groupId:'other',nopub:true}],
    members:[{id:'member-a',name:'合甲'}],
    songs:[{id:'anchor',showId:'old-show',groupId:'target',roster:['member-a'],lines:[{t:'合成',parts:['member-a']}]}],
    showId:'old-show', groupId:'target', notes:[{id:'note',songId:'anchor',memo:'手修正'}],
    recs:{clip:{id:'local-recording'}}, plan:{slots:[]}, privatePreparations:{}, pubNotes:[]};
}
function receive(state, op) {
  const preparedLiveSongs = new Map(op.packet.songs.map(entry => [entry.id,
    {sha256:entry.originalSha256,parsed:{title:entry.title,order:['合甲'],lines:[['合甲','合成歌詞']]}}]));
  return Preparation.apply(state,op,{preparedLiveSongs,buildSong:(parsed,{uid,addMember}) => {
    const person = addMember('合甲').id;
    return {id:uid(),title:parsed.title,roster:[person],blocks:{},
      lines:parsed.lines.map(row => ({t:row[1],parts:[person]}))};
  }}, 1234).state;
}
function withLegacyHold(op) {
  const state=receive(originalState(),op);
  state.shows.at(-1).nopub=true;
  return state;
}

test('a prepared LIVE setlist is eligible for its existing group only on explicit delivery intent', () => {
  for (const publish of [true,false,undefined]) {
    const state=originalState(),before=structuredClone(state),op=operation(publish);
    const next=receive(state,op),show=next.shows.at(-1);
    assert.equal(show.groupId,'target');
    assert.equal(!!show.nopub,publish!==true);
    assert.deepEqual(next.songs.slice(1).map(s=>[s.id,s.showId,s.groupId]),
      [['first','new-show','target'],['second','new-show','target']]);
    assert.equal(next.shows[1].nopub,true);
    assert.deepEqual(next.groups,before.groups);
    assert.deepEqual(state,before);
  }
  for (const privateGroup of [{nopub:1},{name:'配信しない'}]) {
    const state=originalState();Object.assign(state.groups[0],privateGroup);
    const added=receive(state,operation(true,state.groups[0].name));
    assert.ok(added.shows.at(-1).nopub);
  }
});

test('verified delivery repair removes only the old automatic hold and preserves local edits and song opt-outs', () => {
  const op=operation(true),state=withLegacyHold(op);
  state.shows.at(-1).folder='手動フォルダ';
  state.songs[1].lines[0].t='本人の歌詞修正';
  state.songs[2].deliveryGroupId='';
  state.notes.push({id:'new-note',songId:'first',memo:'手書きの指摘'});
  const before=structuredClone(state);
  const fixed=Preparation.repairLiveShowDelivery(state,op);
  const expected=structuredClone(state);delete expected.shows.at(-1).nopub;
  assert.deepEqual(fixed,expected);
  assert.deepEqual(state,before,'Never mutate state before its verified save');
  assert.equal(Preparation.repairLiveShowDelivery(fixed,op),fixed);
  assert.equal(fixed.songs[2].deliveryGroupId,'');
  assert.deepEqual(fixed.privatePreparations,state.privatePreparations);
});

test('repair requires an authorized operation, matching receipt and unambiguous normal LIVE destination', () => {
  for (const publish of [undefined,false]) {
    const op=operation(publish),state=withLegacyHold(op);
    assert.equal(Preparation.repairLiveShowDelivery(state,op),state);
  }
  const op=operation(true);
  const cases=[
    ['missing receipt',s=>{delete s.privatePreparations[op.id];}],
    ['different receipt digest',s=>{s.privatePreparations[op.id].sha256='a'.repeat(64);}],
    ['different receipt type',s=>{s.privatePreparations[op.id].type='recording-addition';}],
    ['user disabled this show',s=>{s.shows.at(-1).nopub=1;}],
    ['group opted out',s=>{s.groups[0].nopub=1;}],
    ['reassigned show',s=>{s.shows.at(-1).groupId='other';}],
    ['reassigned destination',s=>{s.shows.at(-1).deliveryGroupId='other';}],
    ['reassigned song',s=>{s.songs[1].groupId='other';}],
    ['song routed to another group',s=>{s.songs[1].deliveryGroupId='other';}],
    ['wrong original digest',s=>{s.songs[1].preparedOriginalSha256='f'.repeat(64);}],
    ['hidden show',s=>{s.shows.at(-1).hidden=true;}],
    ['recovered source',s=>{s.shows.at(-1).recoverySource='original-workbooks';}],
    ['REC-only destination',s=>{s.groups[0].recordingOnly=true;}],
    ['ambiguous LIVE destinations with the same display name',s=>{
      s.groups[1].name=s.groups[0].name;
      s.songs.push({id:'other-song',showId:'other-show',groupId:'other',
        roster:['member-a'],lines:[{t:'合成',parts:['member-a']}]});
    }],
    ['duplicate show ID',s=>{s.shows.push({...s.shows.at(-1)});}],
  ];
  for(const [label,change] of cases) {
    const state=withLegacyHold(op);change(state);
    const before=structuredClone(state);
    assert.equal(Preparation.repairLiveShowDelivery(state,op),state,label);
    assert.deepEqual(state,before,label);
  }
});

test('private folders follow owner renames without moving existing data',()=>{
 for(const fields of [{folder:'初日'},{folderFromShowId:'old-show'},{}]){
  const state=originalState(),op=operation(false);
  state.shows[0].folder='本人編集';
  state.recordings=[{id:'keep'}];
  const before=structuredClone(state);
  Object.assign(op.packet.show,fields);
  op.sha256=createHash('sha256').update(JSON.stringify(op.packet)).digest('hex');
  const next=receive(state,op),added=next.shows.at(-1);
  assert.equal(added.folder,fields.folderFromShowId?'本人編集':fields.folder);
  assert.equal(added.nopub,true);
  assert.ok(!('folderFromShowId' in added));
  for(const key of ['groups','recordings','notes'])assert.deepEqual(next[key],before[key]);
  assert.deepEqual(next.shows.slice(0,-1),before.shows);
  assert.deepEqual(state,before);
 }
});
test('unsafe or ambiguous folder requests cannot append',()=>{
 for(const fields of [{folder:'__proto__'},{folder:''},{folderFromShowId:'other-show'},{folderFromShowId:'missing'},{folderFromShowId:'old-show'},{folder:'X',folderFromShowId:'old-show'}]){
  const state=originalState(),op=operation(false),before=structuredClone(state);
  Object.assign(op.packet.show,fields);
  op.sha256=createHash('sha256').update(JSON.stringify(op.packet)).digest('hex');
  assert.throws(()=>receive(state,op));
  assert.deepEqual(state,before);
 }
});
