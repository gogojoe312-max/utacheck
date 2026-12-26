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

test('the same-source cache keeps all published performances in a quota that fits the unique lyrics', () => {
  const app = require('node:fs').readFileSync(require.resolve('../app.js'),'utf8');
  const pack = app.slice(app.indexOf('function packState('),app.indexOf('function unpackState('));
  const unpackAt = app.indexOf('function unpackState(');
  const unpack = app.slice(unpackAt,app.indexOf('\n}',unpackAt)+2);
  const codec = new Function(pack+'\n'+unpack+'\nreturn {pack:packState,unpack:unpackState}')();
  const entries = new Map([['utacheck.v1','original-editor']]);
  const limit = 42000;
  const storage = {
    getItem:k=>entries.get(k) || null,
    setItem(k,v){if (v.length>limit) throw Error('quota'); entries.set(k,v);}
  };
  const link={src:first}, original=session.open(link,fresh(),storage);
  receive(original.state);
  assert.equal(original.save(original.state),true);
  const current = session.open(link,fresh(),storage,codec);
  assert.equal(current.state.pubNotes[0].memo,'指摘','read an earlier expanded cache');
  current.state.setlistVer++;
  const sharedLines=Array.from({length:100},(_,i)=>({t:'合成歌詞'+i+'a'.repeat(90),parts:['member'],extra:[]}));
  for(let i=0;i<24;i++){
    const showId='show-'+i;
    current.state.shows.push({id:showId,name:'合成公演'+i});
    current.state.songs.push({id:'song-'+i,groupId:current.state.groupId,showId,lines:structuredClone(sharedLines)});
  }
  assert(JSON.stringify(current.state).length>limit*4);
  assert.equal(current.save(current.state),true);
  const restored=session.open(link,fresh(),storage,codec).state;
  assert.deepEqual(restored.shows,current.state.shows);
  assert.deepEqual(restored.songs,current.state.songs);
  assert.deepEqual(restored.pubNotes,current.state.pubNotes);
  assert.notEqual(restored.songs[1].lines,restored.songs[2].lines);
  assert.equal(entries.get('utacheck.v1'),'original-editor');
  assert.equal(session.open({src:other},fresh(),storage,codec).state.songs.length,0);

  const k=[...entries.keys()].find(k=>k.startsWith('utacheck.member-cache:'));
  const damaged=JSON.parse(entries.get(k));
  damaged.data.songs[1].L=99999;
  entries.set(k,JSON.stringify(damaged));
  assert.equal(session.open(link,fresh(),storage,codec).state.songs.length,0);
});

test('returning to an older tab cannot replace a newer source cache with its previous show list',()=>{
  const entries=new Map(), storage={getItem:k=>entries.get(k)||null,setItem:(k,v)=>entries.set(k,v)};
  const link={src:first}, older=session.open(link,fresh(),storage);
  receive(older.state);assert.equal(older.save(older.state),true);
  const newer=session.open(link,fresh(),storage);
  newer.state.setlistVer++;
  newer.state.shows.push({id:'additional',name:'追加の合成公演'});
  newer.state.songs.push({...newer.state.songs[0],id:'additional-song',showId:'additional'});
  assert.equal(newer.save(newer.state),true);
  older.state.seen={song:123};
  assert.equal(older.save(older.state),false);
  assert.deepEqual(session.open(link,fresh(),storage).state.shows,newer.state.shows);
  const peer=session.open(link,fresh(),storage), corrected=session.open(link,fresh(),storage);
  corrected.state.shows.push({id:'same-version',name:'同一版の合成公演'});
  corrected.state.songs.push({...corrected.state.songs[0],id:'third-song',showId:'same-version'});
  assert.equal(corrected.save(corrected.state),true);
  peer.state.seen={first:1};
  assert.equal(peer.save(peer.state),false);
  const current=session.open(link,fresh(),storage);
  assert.deepEqual(current.state.shows,corrected.state.shows);
  current.state.setlistVer=10;
  assert.equal(current.save(current.state),true,'a server reset may replace a cache observed by this session');
});

test('large mobile libraries keep every lyric and note under quota, including varied fields, and reject broken rows',()=>{
  const script=require('node:fs').readFileSync(require.resolve('../app.js'),'utf8');
  const chunk=script.slice(script.indexOf('function packState('),script.indexOf('\n}',script.indexOf('function unpackState('))+2);
  const codec=new Function(chunk+';return {pack:packState,unpack:unpackState}')();
  let stored=null;
  const storage={getItem:()=>stored,setItem:(k,v)=>{if(v.length>2600000)throw new Error('quota');stored=v;}};
  const link={src:first}, view=session.open(link,fresh(),storage,codec);
  const state=view.state;receive(state);
  state.songs=Array.from({length:674},(_,i)=>({id:'s'+i,groupId:state.groupId,showId:state.shows[0].id,
    lines:Array.from({length:85},(_,j)=>({t:'合成 '+(i%240)+' '+j,parts:['a'],extra:[],gap:false,label:'a',pitch:null,sec:'',add:false,cut:false,...(j%3?{}:{other:{nested:'🌸'}})}))}));
  state.pubNotes=Array.from({length:2949},(_,i)=>({id:'n'+i,songId:'s'+(i%674),showId:state.shows[0].id,lineIdx:i%85,memberIds:['a'],
    tags:[],memberNames:['a'],memo:'確認'+i,ro:true,from:null,to:null,at:null,...(i%2?{hand:[{x:0,y:1}]}:{})}));
  assert(JSON.stringify(codec.pack(state)).length>2600000);
  assert(view.save(state));assert(stored.length<2600000);
  const back=session.open(link,fresh(),storage,codec).state;
  assert.deepEqual(back.songs,state.songs);assert.deepEqual(back.pubNotes,state.pubNotes);
  assert.notEqual(back.songs[0].lines[0].parts,back.songs[240].lines[0].parts);
  assert.equal(session.open({src:other},fresh(),storage,codec).state.songs.length,0);
  const broken=JSON.parse(stored);broken.rows.notes[0][0]=-1;stored=JSON.stringify(broken);
  assert.equal(session.open(link,fresh(),storage,codec).state.songs.length,0);
});

test('retiring a publication keeps only the version for that source and blocks delayed saves',()=>{
  const entries=new Map(),storage={getItem:key=>entries.get(key)||null,setItem:(key,val)=>entries.set(key,val)};
  const older=session.open({src:first},fresh(),storage);
  receive(older.state);
  assert(older.save(older.state));
  const separate=session.open({src:other},fresh(),storage);
  receive(separate.state);
  assert(separate.save(separate.state));
  const reader=session.open({src:first},fresh(),storage);
  assert(reader.withdraw(124));
  older.state.seen={song:1};
  assert.equal(older.save(older.state),false);
  const restored=session.open({src:first},fresh(),storage).state;
  assert.equal(restored.setlistVer,124);
  assert.deepEqual(restored.songs,[]);
  assert.deepEqual(restored.pubNotes,[]);
  assert.equal(session.open({src:other},fresh(),storage).state.songs.length,1);
});
