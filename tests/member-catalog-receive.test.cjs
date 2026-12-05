'use strict';
const {test} = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm');
const app = require('node:fs').readFileSync(require.resolve('../app.js'),'utf8');
const body = app.slice(app.indexOf('let syncErr ='),app.indexOf('/* ---- 共有リンク：セットリスト'));
const source = 'https://example.test/member.json';
function fixture() {
  let id = 0, renders = 0, reads = 0;
  const previous = {id:'old',name:'前の公演',folder:'春'}, current = {id:'new',name:'今回の公演',folder:'冬'};
  const data = {
    version:100,authorId:'author',groupName:'配信先',src:source,focusShow:'new',
    shows:[previous,current],lib:[{title:'合成曲一',lines:[]},{title:'合成曲二',lines:[]}],
    songs:[{showId:'old',libIdx:0},{showId:'new',libIdx:1}],members:[{name:'メンバー'}],
    notes:[{showId:'new',songIdx:1,lineIdx:0,memberNames:['メンバー'],tags:['good']}]
  };
  const S = {viewer:true,deviceId:'member',src:source,key:'',groups:[{id:'dest',src:source,name:'配信先'}],
    groupId:'dest',srcGroup:'配信先',setlistVer:100,memberSourceFocusShow:'new',shows:[{...previous},{...current}],showId:'old',
    songs:[{id:'s1',title:'合成曲一',groupId:'dest',showId:'old'},
      {id:'s2',title:'合成曲二',groupId:'dest',showId:'new'}],notes:[],pubNotes:[],members:[{id:'m',name:'メンバー'}],
    rsongs:[{id:'private-rec'}],plan:{slots:[{name:'予定'}]},recs:{keep:1}};
  const U={view:'summary',mode:'member',sumOpen:'m',memberShowChosen:true};
  const c={S,U,Date,memberLinkTransition:null,VIEW:()=>S.viewer&&!S.groups.some(g=>g.gistId),
    group:()=>S.groups.find(g=>g.id===S.groupId)||S.groups[0]||{},member:id=>S.members.find(m=>m.id===id),
    addMember:name=>S.members.find(m=>m.name===name),srcUrl:()=>S.src,latestRaw:x=>x,enterRecordingInboxEditor:()=>()=>{},
    fetch:async()=>{reads++;return {ok:true,json:async()=>structuredClone(data)};},
    buildSong:p=>({id:'n'+(++id),title:p.title || '無題',lines:[],blocks:{},roster:[]}),uid:()=>String(++id),songSig:()=>'',
    NOTES:()=>S.pubNotes,showsNewestFirst:()=>S.shows,latestPerformance:()=>S.shows[1],normalizeMemberPerformanceSelection(){},restoreViewSelection(){},
    save(){},render(){renders++;},alert(){},todayLabel:()=>'日付'};
  vm.createContext(c);vm.runInContext(body,c);
  return {c,S,U,data,reads:()=>reads,renders:()=>renders};
}
for (const mode of ['absent-show','wrong-song-show','wrong-group','hidden-show','stale-song']) {
  test('same-version automatic receive repairs '+mode+' and leaves an intact catalog alone',async()=>{
    const {c,S,U,renders} = fixture();
    if (mode==='absent-show') S.shows[1]={id:'different',name:'別の公演'};
    if (mode==='wrong-song-show') S.songs[1].showId='old';
    if (mode==='wrong-group') { S.groups.push({id:'old-group',src:'https://example.test/older.json'}); S.groupId='old-group'; S.songs[1].groupId='old-group'; }
    if (mode==='hidden-show') S.shows[1].hidden=true;
    if (mode==='stale-song') S.songs[1].title='旧曲';
    await c.syncSetlist(false);
    assert.equal(S.groupId,'dest');
    assert.deepEqual(Array.from(S.shows,sw=>sw.id),['old','new']); assert(!S.shows[1].hidden);
    assert.deepEqual(Array.from(S.songs,so=>[so.title,so.showId,so.groupId]),[['合成曲一','old','dest'],['合成曲二','new','dest']]);
    assert.equal(S.pubNotes[0].songId,S.songs[1].id);
    assert.equal(S.showId,'old'); assert.equal(U.sumOpen,'m'); assert.equal(S.rsongs[0].id,'private-rec');
    const before=JSON.stringify(S.songs), renderCount=renders();
    await c.syncSetlist(false);
    assert.equal(JSON.stringify(S.songs),before);assert.equal(renders(),renderCount);
  });
}
test('an inherited author ID does not disable reads or omit the publication on a viewer',async()=>{
  const {c,S,reads} = fixture();
  S.deviceId='author';S.songs=[];S.shows=[];await c.syncSetlist(false);
  assert.deepEqual(Array.from(S.shows,s=>s.id),['old','new']);assert.equal(S.pubNotes.length,1);
  S.groups[0].gistId='editor';const count=reads();await c.syncSetlist(true);
  assert.equal(reads(),count,'Bound editor must not be overwritten');
});
test('a late response for the same source cannot restore an old setlist',async()=>{
  const {c,S,data}=fixture();const older=structuredClone(data);
  older.version=98;older.shows=older.shows.slice(0,1);older.songs=older.songs.slice(0,1);older.notes=[];
  let signal,release;const started=new Promise(r=>signal=r);
  c.fetch=async()=>({ok:true,json:()=>new Promise(resolve=>{release=()=>resolve(older);signal();})});
  const slow=c.syncSetlist(false);await started;
  data.version=101;c.fetch=async()=>({ok:true,json:async()=>data});
  await c.syncSetlist(false);const ids=Array.from(S.songs,s=>s.id);release();await slow;
  assert.equal(S.setlistVer,101);assert.deepEqual(Array.from(S.songs,s=>s.id),ids);
  assert.deepEqual(Array.from(S.shows,sw=>sw.id),['old','new']);
});
