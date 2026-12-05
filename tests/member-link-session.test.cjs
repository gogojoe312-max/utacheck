'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const session = require('../member-link-session.js');

const first = 'https://gist.githubusercontent.com/example/abc123/raw/utacheck.json';
const other = 'https://gist.githubusercontent.com/example/def456/raw/utacheck.json';
const hash = value => '#g=' + Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
const fresh = () => ({deviceId:'member-device',groups:[],shows:[],songs:[],members:[],notes:[],pubNotes:[],rsongs:[],staffMemos:{},ghToken:'',bkGistId:'',viewer:false});
function receive(state) {
  state.groups[0].name = state.srcGroup = 'Example group';
  state.members = [{id:'member',name:'相馬'}];
  state.shows = [{id:'show',name:'大阪',absent:['member']}];
  state.showId = 'show';
  state.songs = [{id:'song',groupId:state.groupId,showId:'show',title:'Track',lines:[{t:'詞',parts:['member']}]}];
  state.pubNotes = [{id:'note',showId:'show',songId:'song',memo:'指摘'}];
  state.assignmentEdits = {'show|song':{lines:{0:true}}};
  state.subs = {'show|song':{0:['member']}};
  state.setlistVer = 123;
}

test('parses existing JSON and plain member links, including pinned sources and Japanese passphrases', () => {
  const pinned = first.replace('/raw/', '/raw/' + 'a'.repeat(40) + '/');
  assert.deepEqual(session.parse(hash({src:pinned,key:'合言葉'})), {src:first,key:'合言葉'});
  assert.deepEqual(session.parse(hash(first)), {src:first,key:''});
  assert.deepEqual(session.parse(hash('http://127.0.0.1:8080/setlist.json')), {src:'http://127.0.0.1:8080/setlist.json',key:''});
  assert.equal(session.parse(''),null);
  assert.equal(session.parse('#e=abc'),null);
  for (const bad of ['#g=', '#g=%%%=',hash({key:'missing'}),hash('data:text/plain,demo'),hash('http://example.com/data'),hash('https://user:pass@example.com/data')]) {
    assert.deepEqual(session.parse(bad),{src:'',key:''});
  }
});

test('round-trips only the member publication for the exact linked source and accepts a replaced state object', () => {
  const entries = new Map([['utacheck.v1','owner-data']]),reads=[];
  const storage = {getItem(key){reads.push(key);return entries.get(key) || null;},setItem(key,value){entries.set(key,value);}};
  const seed = fresh(), link = session.parse(hash(first)), current = session.open(link,seed,storage);
  assert.equal(current.state.viewer,true);
  assert.equal(current.state.autoPub,false);
  assert.equal(current.save(current.state),false);
  assert.deepEqual(seed,fresh());
  const data = JSON.parse(JSON.stringify(current.state));
  receive(data);
  data.key = '閲覧の合言葉';
  data.ghToken = 'OWNER_SECRET';
  data.notes = [{memo:'PRIVATE_NOTE'}];
  data.staffMemos = {x:'PRIVATE_SUMMARY'};
  data.rsongs = [{id:'PRIVATE_REC'}];
  assert.equal(current.save(data),true);
  const raw = entries.get(reads[0]);
  assert.doesNotMatch(raw,/OWNER_SECRET|PRIVATE_/);
  assert.equal(entries.get('utacheck.v1'),'owner-data');
  const offline = session.open(link,fresh(),storage).state;
  assert.equal(offline.groups[0].name,'Example group');
  assert.deepEqual(offline.pubNotes,data.pubNotes);
  assert.deepEqual(offline.subs,data.subs);
  assert.deepEqual(offline.assignmentEdits,data.assignmentEdits);
  assert.equal(offline.key,'閲覧の合言葉');
  assert.deepEqual(offline.notes,[]);
  assert.equal(session.open({src:first,key:'新しい合言葉'},fresh(),storage).state.key,'新しい合言葉');
  const different = session.open({src:other},fresh(),storage).state;
  assert.deepEqual(different.songs,[]);
  assert.equal(different.key,'');
  assert.equal(current.save({...data,linkSrc:other}),false);
  assert.equal(current.save({...data,viewer:false}),false);
  assert.equal(current.save({...data,groups:[{...data.groups[0],gistId:'owner'}]}),false);
  assert(reads.every(key=>key.startsWith('utacheck.member-cache:v1:')));
});

test('denied or damaged viewer storage permits fresh use without consulting or writing the editor', () => {
  for (const storage of [null, {getItem(){throw Error('denied');},setItem(){throw Error('quota');}},
    {getItem(){return 'broken JSON';},setItem(){throw Error('quota');}},
    {getItem(){return JSON.stringify({src:other,data:{songs:[]}});},setItem(){throw Error('quota');}}]) {
    const open = session.open({src:first},fresh(),storage);
    receive(open.state);
    assert.equal(open.state.pubNotes[0].memo,'指摘');
    assert.equal(open.save(open.state),false);
  }
  let reads=0;
  session.open({src:''},fresh(),{getItem(){reads++;}});
  assert.equal(reads,0);
  assert.throws(()=>session.open({src:first},{...fresh(),groups:[{id:'editor'}]},null),/fresh/);
});
