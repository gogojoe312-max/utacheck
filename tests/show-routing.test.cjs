const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(require('node:path').join(__dirname,'..','app.js'),'utf8');
const block=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
function setup(){
 let pushes=0;
 const c=require('./inbox-test-context.cjs')({recordingInboxCanWrite:()=>true,preview:null,S:{groupId:'rose',showId:'r',groups:[{id:'ocha',name:'OCHA NORMA'},{id:'rose',name:'ロージークロニクル'},{id:'off',name:'配信しない',nopub:true}],
 shows:[{id:'o',name:'OCHA 公演',ts:2},{id:'r',name:'ロージークロニクル 公演',ts:1}],songs:[{id:'a',title:'曲A',showId:'o',groupId:'ocha',lines:[],blocks:{}},{id:'b',title:'曲B',showId:'r',groupId:'rose',lines:[],blocks:{}}],notes:[{songId:'a',showId:'o',memberIds:[],tags:['fast'],lineIdx:0,memo:'指摘A'}],memos:{'o|a':'総括A'},gsubs:{},subs:{}},U:{},VIEW:()=>false,save(){},render(){},schedulePush(){pushes++;},member:()=>null});
 c.group=id=>c.S.groups.find(g=>g.id===id);c.showsNewestFirst=()=>c.S.shows;
 vm.runInContext(block('function autoShowGroupId(', 'function showsFor()'),c);
 vm.runInContext(block('function showsFor()', 'const showsNewestFirst ='),c);
 vm.runInContext(block('function publicationData(', 'async function gh('),c);
 return {c,run:s=>vm.runInContext(s,c),pushes:()=>pushes};
}
test('choosing OCHA show switches import group and publication contains only its songs, notes and summary',()=>{
 const {c,run,pushes}=setup();run("selectShow('o')");assert.equal(c.S.groupId,'ocha');assert.equal(c.S.showId,'o');assert.equal(pushes(),1);
 const p=run("publicationData('ocha')");assert.equal(p.songs.length,1);assert.equal(p.songs[0].showId,'o');assert.equal(p.notes[0].memo,'指摘A');assert.equal(p.memos[0].text,'総括A');assert.equal(p.focusShow,'o');
 assert.equal(run("publicationData('rose').notes.length"),0);
 run("selectShow('o')");assert.equal(c.S.showId,'o');
});
test('explicit override reroutes the whole show without changing source song ownership and auto restores it',()=>{
 const {c,run}=setup();run("selectShow('o');setShowDelivery('o','rose')");assert.equal(c.S.groupId,'rose');assert.equal(c.S.songs[0].groupId,'ocha');
 assert.equal(run("publicationData('ocha').songs.length"),0);assert.equal(run("publicationData('rose').notes.length"),1);
 run("selectShow('r');selectShow('o')");assert.equal(c.S.groupId,'rose');
 run("setShowDelivery('o','')");assert.equal(c.S.groupId,'ocha');assert.equal(run("publicationData('ocha').notes.length"),1);
});
test('legacy single-group shows infer correctly; ambiguous data requires an explicit group before publishing',()=>{
 const {c,run}=setup();c.S.shows[0].name='9/23';assert.equal(run('autoShowGroupId(S.shows[0])'),'ocha');
 c.S.songs.push({id:'mix',showId:'o',groupId:'rose',title:'混合',lines:[],blocks:{}});assert.equal(run('autoShowGroupId(S.shows[0])'),'');
 assert.equal(run("publicationData('ocha').songs.length"),0);assert.equal(run("publicationData('rose').songs.length"),1);
 run("setShowDelivery('o','__songs__')");assert.equal(run("publicationData('ocha').songs.length"),1);assert.equal(run("publicationData('rose').songs.length"),2);
});
test('hidden/non-public shows stay excluded, invalid targets do not change routing, viewers never publish',()=>{
 const {c,run,pushes}=setup();run("setShowDelivery('o','missing')");assert.equal(c.S.shows[0].deliveryGroupId,undefined);
 c.S.shows[0].nopub=true;assert.equal(run("publicationData('ocha').songs.length"),0);
 c.S.shows[0].nopub=false;c.S.shows[0].hidden=true;assert.equal(run("publicationData('ocha').songs.length"),0);
 c.VIEW=()=>true;run("selectShow('o');setShowDelivery('o','rose')");assert.equal(pushes(),0);assert.equal(c.S.groupId,'rose');assert.equal(c.S.shows[0].deliveryGroupId,undefined);
});
test('previous correction is automatically fixed if no correction is recorded this time',()=>{
 const {c,run}=setup();c.S.songs[0].lines=[{t:'歌詞'}];c.prevShowId=()=> 'r';c.summaryHeader=()=>'';c.SONGS=()=>[c.S.songs[0]];c.prevSongOf=()=>({id:'prev',title:'前回',showId:'r',lines:[{t:'歌詞'}]});
 c.NOTES=()=>[{id:'n',songId:'prev',showId:'r',lineIdx:0,tags:['fast'],memberIds:[],memo:'前回の指摘'}];
 Object.assign(c,{h:String,names:()=>'',tagName:x=>x,handHTML:()=>'',songName:so=>so.title,showName:()=>''});
 vm.runInContext(block('function noteInArrangement(', 'const shownNotes ='),c);
 vm.runInContext(block('function viewDiff()', '// 古い曲から'),c);const html=run('viewDiff()');assert(html.includes('直った 1'));assert(!html.includes('未確認'));assert(!html.includes('続いている 1'));
});
test('selecting the group changes both the current show destination and subsequent import group',()=>{
 const {c,run,pushes}=setup();c.S.showId='o';c.S.groupId='ocha';
 run("setCurrentShowGroup('rose')");assert.equal(c.S.groupId,'rose');assert.equal(c.S.shows[0].groupId,'rose');
 assert.equal(run("songDeliveryGroupId(S.songs[0])"),'rose');
 assert.equal(run("publicationData('ocha').songs.length"),0);assert.equal(run("publicationData('rose').notes.length"),1);assert.equal(pushes(),1);
 run("selectShow('r');selectShow('o')");assert.equal(c.S.groupId,'rose');
});
test('loading a saved import selection does not silently rewrite an existing performance destination',()=>{
 const {c,run}=setup();c.S.showId='o';c.S.shows[0].groupId='ocha';c.S.groupId='rose';
 run('syncShowGroup()');assert.equal(c.S.groupId,'ocha');assert.equal(c.S.shows[0].groupId,'ocha');assert.equal(run("publicationData('ocha').songs.length"),1);
});
test('a mixed Hello concert is visible to both groups and each gets only their songs, notes and summaries',()=>{
 const {c,run}=setup();c.S.shows[0].name='ハロコン';c.S.shows[0].groupId='ocha';c.S.showId='o';c.S.songs[1].showId='o';
 c.S.notes.push({songId:'b',showId:'o',memberIds:[],tags:['fast'],lineIdx:0,memo:'指摘B'});c.S.memos['o|b']='総括B';
 run("setShowDelivery('o','__songs__')");
 const a=run("publicationData('ocha')"),b=run("publicationData('rose')");
 assert.equal(a.shows[0].name,'ハロコン');assert.equal(b.shows[0].name,'ハロコン');
 assert.equal(a.songs.length,1);assert.equal(b.songs.length,1);assert.equal(a.notes[0].memo,'指摘A');assert.equal(b.notes[0].memo,'指摘B');
 assert.equal(a.memos[0].text,'総括A');assert.equal(b.memos[0].text,'総括B');
 assert.equal(a.focusShow,'o');assert.equal(b.focusShow,'o');
});
test('explicit song selection beats the show default and no-publication songs remain private',()=>{
 const {c,run}=setup();c.S.showId='o';c.S.shows[0].groupId='ocha';c.S.songs[1].showId='o';
 run("setSongDelivery(['b'],'rose')");assert.equal(run("publicationData('rose').songs.length"),1);assert.equal(run("publicationData('ocha').songs.length"),1);
 run("setSongDelivery(['b'],'')");assert.equal(run("publicationData('rose').songs.length"),0);assert.equal(run("publicationData('ocha').songs.length"),1);
 run("setShowDelivery('o','rose')");assert.equal(run("songDeliveryGroupId(S.songs[1])"),'');assert.equal(run("publicationData('rose').songs.length"),1);
});
test('changing import group in a mixed concert preserves existing per-song destinations',()=>{
 const {c,run}=setup();c.S.showId='o';c.S.shows[0].name='ハロコン';c.S.songs[1].showId='o';
 run("setShowDelivery('o','__songs__');setCurrentShowGroup('rose')");
 assert.equal(c.S.groupId,'rose');assert.equal(c.S.shows[0].deliveryMode,'song');
 assert.equal(run("publicationData('ocha').songs.length"),1);assert.equal(run("publicationData('rose').songs.length"),1);
});
test('staff memos never enter either group publication, even when attached to published songs',()=>{
 const {c,run}=setup();c.S.staffMemos={'o|a':'PRIVATE_STAFF_OCHA','r|b':'PRIVATE_STAFF_ROSE'};
 for(const id of ['ocha','rose']) {
   const payload=run(`publicationData('${id}')`);
   assert.equal(payload.staffMemos,undefined);assert(!JSON.stringify(payload).includes('PRIVATE_STAFF'));
 }
});
test('publication keeps explicit section positions and deduplicates different section maps separately',()=>{
 const {c,run}=setup();c.S.songs[0].lines=[{t:'同じ歌詞',sec:'1A'},{gap:true,t:'',sec:'2サビ'},{t:'続き'}];
 c.S.songs.push({...c.S.songs[0],id:'copy',lines:[{t:'同じ歌詞',sec:'2A'},{gap:true,t:'',sec:'大サビ'},{t:'続き'}]});
 const p=run("publicationData('ocha')");assert.equal(p.lib.length,2);
 assert.equal(p.lib[0].sections[1].lineIdx,1);assert.equal(p.lib[0].sections[1].name,'2サビ');
 assert.equal(p.lib[1].sections[0].name,'2A');assert.equal(p.lib[1].sections[1].name,'大サビ');
 assert(!JSON.stringify(run("publicationData('rose')")).includes('大サビ'));
});
test('a release event follows its actual destination and never the stale import group',()=>{
 const {c,run}=setup();c.S.shows[1].name='リリイベ';c.S.shows[1].groupId='rose';c.S.shows[1].deliveryGroupId='ocha';c.S.showId='o';
 run("setShowFilter('rose')");assert(!run('showsFor()').some(sw=>sw.name==='リリイベ'));
 run("setShowFilter('ocha')");assert(run('showsFor()').some(sw=>sw.name==='リリイベ'));
});
test('group navigation opens its latest performance without publishing; All opens folders and ignores stale saved filters',()=>{
 const {c,run,pushes}=setup();c.S.showFilter='ocha';c.S.folders={ロージー:false};c.S.shows[1].folder='ロージー';
 assert.equal(run('showsFor().length'),2);
 for(let i=0;i<20;i++)c.S.shows.push({id:'old'+i,name:'古い公演'+i});
 const before=JSON.stringify([c.S.shows,c.S.songs,c.S.notes,c.S.memos]),current=c.S.showId,group=c.S.groupId;
 run("setShowFilter('ocha');setShowFilter('')");assert.equal(run('showsFor().length'),22);assert.equal(c.S.folders.ロージー,true);
 assert.equal(c.S.showId,'o');assert.equal(c.S.groupId,'ocha');assert.equal(pushes(),0);assert.equal(JSON.stringify([c.S.shows,c.S.songs,c.S.notes,c.S.memos]),before);
 assert(!src.includes('allShows.slice(0, 12)'));
});

test('OCHA excludes the current Rosy show, stale OCHA song overrides, unrelated empty shows and hidden recording shows',()=>{
 const {c,run}=setup();c.S.showId='r';c.S.shows[1].groupId='rose';c.S.shows[1].name='Bookmark9/6 東京';
 c.S.songs[1].groupId='ocha';c.S.songs[1].deliveryGroupId='ocha';
 c.S.shows.push({id:'empty-rose',name:'リリイベ',groupId:'rose'},{id:'unknown',name:'グループ未設定'},{id:'rec',hidden:true,groupId:'ocha'});
 c.S.folders={};const before=JSON.stringify(c.S);
 run("setShowFilter('ocha')");assert.deepEqual(Array.from(run('showsFor()'),x=>x.id),['o']);
 const pub=run("publicationData('ocha')");assert.equal(pub.songs.length,1);assert.equal(pub.shows[0].id,'o');
 run("setShowFilter('rose')");assert.deepEqual(Array.from(run('showsFor()'),x=>x.id),['r','empty-rose']);
 assert.equal(run("publicationData('rose').songs.length"),1);assert.equal(JSON.stringify(c.S),before);
});
test('mixed concert lists only actual song destinations, plus its organizing group',()=>{
 const {c,run}=setup();c.S.groups.push({id:'hello',name:'ハロコン'});c.S.shows[0].groupId='hello';c.S.shows[0].deliveryMode='song';c.S.songs[1].showId='o';
 run("setShowFilter('ocha')");assert.deepEqual(Array.from(run('showsFor()'),x=>x.id),['o']);
 run("setShowFilter('rose')");assert(run('showsFor()').some(x=>x.id==='o'));
 run("setShowFilter('hello')");assert.deepEqual(Array.from(run('showsFor()'),x=>x.id),['o']);
 run("setShowFilter('off')");assert.equal(run('showsFor().length'),0);
});

test('an ambiguous old show preserves its published version while new shows and corrections continue',()=>{
 const {c,run}=setup();const old=run("publicationData('ocha')");
 c.S.groups[0].gistId='existing';c.S.groups[0].lastKey=JSON.stringify(old);
 c.S.shows[0].name='9/23';c.S.songs.push({id:'mix',showId:'o',groupId:'rose',title:'混合',lines:[],blocks:{}});
 c.S.shows.push({id:'new',name:'今日',groupId:'ocha',ts:3});
 c.S.songs.push({id:'new-song',title:'新曲',showId:'new',groupId:'ocha',lines:[],blocks:{}});
 c.S.notes.push({songId:'new-song',showId:'new',memberIds:[],tags:['fast'],lineIdx:0,memo:'今日の指摘'});
 const before=JSON.stringify(c.S);const d=run("publicationData('ocha')");
 assert.deepEqual(Array.from(d.shows,x=>x.id),['new','o']);assert.equal(d.notes.find(n=>n.memo==='今日の指摘').songIdx,0);
 assert.equal(d.notes.find(n=>n.memo==='指摘A').songIdx,1);assert.equal(d.memos[0].songIdx,1);
 assert.equal(d.lib[d.songs[1].libIdx].title,'曲A');assert.equal(JSON.stringify(c.S),before);
 assert(!JSON.stringify(d).includes('混合'));
 // Explicitly assigning the show releases the held update and removes it from the old group.
 run("setShowDelivery('o','rose')");assert.deepEqual(Array.from(run("publicationData('ocha').shows"),x=>x.id),['new']);
});
test('missing previous payload requests a read instead of erasing unresolved published shows',()=>{
 const {c,run}=setup();c.S.groups[0].gistId='existing';c.S.shows[0].name='9/23';
 c.S.songs.push({id:'mix',showId:'o',groupId:'rose',title:'混合',lines:[],blocks:{}});
 assert.throws(()=>run("publicationData('ocha')"),e=>e.code==='NEED_PREVIOUS_PUBLICATION');
 c.S.groups[0].lastKey=JSON.stringify({groupName:'別のグループ',shows:[],songs:[],lib:[]});
 assert.throws(()=>run("publicationData('ocha')"),/既存データを保持/);
});
test('automatic sending fetches missing previous publication and then patches the resolved shows',async()=>{
 const {c,run}=setup();const old=run("publicationData('ocha')");c.S.groups[0].gistId='existing';c.S.ghToken='test';
 c.S.shows[0].name='9/23';c.S.songs.push({id:'mix',showId:'o',groupId:'rose',title:'混合',lines:[],blocks:{}});
 c.S.shows.push({id:'new',name:'今日',groupId:'ocha'});c.S.songs.push({id:'new-song',title:'新曲',showId:'new',groupId:'ocha',lines:[],blocks:{}});
 const calls=[];c.gh=async(path,opts)=>{calls.push({path,opts});return {files:{'utacheck.json':{content:JSON.stringify(old)}}};};c.wrap=async d=>d;
 vm.runInContext(block('function gistRawSource(', '// 入れたトークン'),c);
 vm.runInContext(block('async function verifyPublicationSnapshot(', 'function payloadKey('),c);
 vm.runInContext(block('function payloadKey(', '// 送りすぎるとGitHub'),c);
 assert.equal(await run("gistPush('ocha')"),'sent');assert.equal(calls.length,3);
 const d=JSON.parse(JSON.parse(calls[2].opts.body).files['utacheck.json'].content);
 assert.deepEqual(d.shows.map(x=>x.id),['new','o']);assert.match(c.S.groups[0].publishWarning,/9\/23/);
 assert.equal(await run("gistPush('ocha')"),'same');assert.equal(calls.length,3);
});
test('large destination publication retains old permitted shows and their notes',()=>{
 const {c,run}=setup();c.S.shows[0].name='最新公演';c.S.shows.push({id:'older-permitted',name:'保存済みの古い公演',groupId:'ocha',ts:0});
 c.S.songs.push({id:'older-song',title:'古い曲',showId:'older-permitted',groupId:'ocha',lines:[],blocks:{}});
 c.S.notes[0].memo='synthetic-size-fixture'.repeat(40000);c.S.notes.push({songId:'older-song',showId:'older-permitted',memberIds:[],tags:[],lineIdx:0,memo:'old correction'});
 const before=JSON.stringify(c.S);const p=run("publicationData('ocha')");
 assert(p.shows.some(sw=>sw.id==='older-permitted'));assert(p.notes.some(n=>n.memo==='old correction'));assert(!p.shows.some(sw=>sw.id==='r'));assert.equal(JSON.stringify(c.S),before);
});
test('legacy private song stays private until the owner explicitly assigns the destination',()=>{
 const {c,run}=setup();
 c.S.groups[2].nopub=false;
 Object.assign(c.S.songs[0],{groupId:'off',deliveryGroupId:'rose'});
 Object.assign(c.S.shows[0],{groupId:'ocha',deliveryMode:'song'});
 const before=JSON.stringify(c.S);
 assert.equal(run('songDeliveryGroupId(S.songs[0])'),'off');
 assert.equal(run("publicationData('rose').songs.length"),1);
 assert.throws(()=>run("publicationData('off')"),e=>e.code==='PRIVATE_PUBLICATION_BLOCKED');
 assert.equal(JSON.stringify(c.S),before);
 run("setSongDelivery(['a'],'rose')");
 assert.equal(run('songDeliveryGroupId(S.songs[0])'),'rose');
 assert.equal(run("publicationData('rose').notes[0].memo"),'指摘A');
 assert.equal(run("publicationData('ocha').songs.length"),0);
});

for (const [description,show] of [
 ['private default group',{groupId:'off'}],
 ['disabled show in a public group',{groupId:'ocha',nopub:1}],
]) {
 test('explicit song destinations in a '+description+' survive reload and leave all other songs private',()=>{
  const {c,run}=setup();
  const performance=c.S.shows[0];
  Object.assign(performance,show);
  Object.assign(c.S.songs[1],{showId:'o',groupId:'rose',deliveryGroupId:'rose'});
  c.S.songs.push({...c.S.songs[0],id:'third',title:'未選択曲',groupId:'ocha',deliveryGroupId:'ocha'});
  c.S.notes.push({showId:'o',songId:'third',memberIds:[],tags:[],lineIdx:0,memo:'未選択曲の指摘'});
  c.S.memos['o|third']='未選択曲の総括';
  const contents=()=>JSON.stringify([c.S.notes,c.S.memos,c.S.songs.map(x=>[x.id,x.title,x.lines])]);
  const original=contents();
  const packet=group=>run("publicationData('"+group+"')");
  const titles=group=>{
   const data=packet(group);
   return Array.from(data.songs,song=>data.lib[song.libIdx].title);
  };
  assert.deepEqual(titles('rose'),[]);assert.deepEqual(titles('ocha'),[]);
  run("setSongDelivery(['a'],'rose')");
  assert.equal(performance.groupId,show.groupId);assert.equal(performance.nopub,show.nopub);
  assert.deepEqual(titles('rose'),['曲A']);assert.deepEqual(titles('ocha'),[]);
  assert.deepEqual(Array.from(packet('rose').notes,n=>n.memo),['指摘A']);
  assert(!JSON.stringify(packet('rose')).includes('未選択曲'));
  run("setSongDelivery(['b'],'ocha')");
  c.S=JSON.parse(JSON.stringify(c.S));
  assert.equal(run('songDeliveryGroupId(S.songs[0])'),'rose');
  assert.equal(run('songDeliveryGroupId(S.songs[1])'),'ocha');
  assert.deepEqual(titles('rose'),['曲A']);assert.deepEqual(titles('ocha'),['曲B']);
  assert(!JSON.stringify(packet('ocha')).includes('未選択曲'));
  run("setSongDelivery(['a'],'ocha')");
  assert.deepEqual(titles('rose'),[]);assert.deepEqual(titles('ocha'),['曲A','曲B']);
  run("setSongDelivery(['a'],'off');setSongDelivery(['b'],'')");
  assert.deepEqual(titles('rose'),[]);assert.deepEqual(titles('ocha'),[]);
  assert.equal(contents(),original);
 });
}

test('song selection cannot publish on behalf of a viewer or target a missing group or archived recovery material',()=>{
 const {c,run}=setup();c.S.showId='o';
 const original=JSON.stringify(c.S);
 run("setSongDelivery(['a'],'missing')");
 c.VIEW=()=>true;run("setSongDelivery(['a'],'rose')");
 assert.equal(JSON.stringify(c.S),original);
 c.VIEW=()=>false;
 Object.assign(c.S.shows[0],{hidden:true,recoverySource:'original-workbooks'});
 const privateState=JSON.stringify(c.S);
 run("setSongDelivery(['a'],'rose')");
 assert.equal(JSON.stringify(c.S),privateState);
 assert.deepEqual(Array.from(run("publicationData('rose').songs"),so=>so.showId),['r']);
});
test('private show cannot escape through group switch, whole-show override or mixed-song mode',()=>{
 const {c,run}=setup();c.S.shows[0].groupId='off';c.S.shows[0].deliveryGroupId='ocha';c.S.showId='o';
 for(const code of ["setShowDelivery('o','rose')","setShowDelivery('o','__songs__')","setCurrentShowGroup('rose')"]){run(code);assert.equal(c.S.shows[0].groupId,'off');assert.equal(run("publicationData('ocha').songs.length"),0);assert.equal(run('songDeliveryGroupId(S.songs[0])'),'off');}
});
test('navigation group order and Rosy display preserve stored names and IDs',()=>{
 const {c,run}=setup();c.S.groups.reverse();c.S.groups.find(g=>g.id==='rose').name='Rosie';const before=JSON.stringify(c.S);
 assert.deepEqual(Array.from(run('liveGroups()'),g=>g.id),['ocha','rose','off']);assert.equal(run("groupDisplayName(S.groups.find(g=>g.id==='rose'))"),'Rosy');assert.equal(JSON.stringify(c.S),before);
});
test('legacy private overrides survive whole-show group changes and explicitly opting out the song',()=>{
 const {c,run}=setup();c.S.groups[2].nopub=false;c.S.showId='o';c.S.shows[0].groupId='ocha';c.S.songs[0].deliveryGroupId='off';
 run("setCurrentShowGroup('rose')");assert.equal(c.S.songs[0].deliveryGroupId,'off');assert.equal(run("publicationData('rose').songs.length"),1);
 run("setShowDelivery('o','ocha')");assert.equal(c.S.songs[0].deliveryGroupId,'off');
 run("setSongDelivery(['a'],'')");assert.equal(run('songDeliveryGroupId(S.songs[0])'),'');
 assert.equal(run("publicationData('ocha').songs.length"),0);assert.equal(run("publicationData('rose').songs.length"),1);
});
test('private folder metadata and mismatched private-show annotations never enter a public payload',()=>{
 const {c,run}=setup();c.S.shows[0].folder='public folder';c.S.shows.push({id:'private-show',name:'private show',groupId:'off',nopub:true,folder:'PRIVATE FOLDER'});c.S.folderOrder=['PRIVATE FOLDER','public folder'];
 c.S.notes.push({songId:'a',showId:'private-show',memberIds:[],tags:[],lineIdx:0,memo:'PRIVATE NOTE'});c.S.memos['private-show|a']='PRIVATE MEMO';const before=JSON.stringify(c.S);
 const payload=run("publicationData('ocha')");assert.deepEqual(Array.from(payload.folderOrder),['public folder']);assert(!JSON.stringify(payload).includes('PRIVATE'));assert.equal(JSON.stringify(c.S),before);
});

test('hidden and recovery-only songs in a normal mixed show do not block its chosen live song',()=>{
 const {c,run}=setup();Object.assign(c.S.shows[0],{groupId:'ocha',deliveryMode:'song'});
 for(const [id,flag] of [['archive','archive'],['hidden','hidden'],['private','nopub'],['source','recoveredFromOriginalExcel']]){
  c.S.songs.push({...c.S.songs[0],id,title:id,groupId:'rose',deliveryGroupId:'rose',[flag]:true});
 }
 run("setSongDelivery(['a'],'rose')");
 assert.deepEqual(Array.from(run("publicationData('rose').lib"),entry=>entry.title),['曲A','曲B']);
});

test('opting out of an unresolved legacy show never infers a new recipient for an untouched sibling',()=>{
 const {c,run}=setup();c.S.shows[0].name='合同公演';c.S.songs[1].showId='o';
 assert.equal(run("songDeliveryGroupId(S.songs[1])"),'');
 run("setSongDelivery(['a'],'')");
 assert.equal(run("songDeliveryGroupId(S.songs[1])"),'');assert.equal(run("publicationData('rose').songs.length"),0);
});

test('recovery publishes only permitted native songs and drops unresolved history from the outgoing projection',()=>{
 const {c,run}=setup();
 c.member=id=>({name:id==='absent-secret'?'EXCLUDED absent member':id});
 c.S.shows[0].absent=['absent-secret'];
 c.previous=run("publicationData('ocha')");
 // This formerly public show now has an ambiguous destination. The regular
 // publisher retains its historical copy. Recipient recovery must not copy it.
 c.S.shows[0].name='合同公演';
 c.S.songs.push({id:'mixed',groupId:'rose',showId:'o',title:'別の曲',lines:[],blocks:{}});
 c.S.shows.push({id:'keep',groupId:'ocha',name:'対象公演'},{id:'skip',groupId:'ocha',name:'EXCLUDED show',folder:'EXCLUDED folder',absent:['absent-secret']});
 c.S.folderOrder=['EXCLUDED folder'];
 for(const [id,showId,title] of [['selected','keep','選んだ曲'],['sibling','keep','EXCLUDED sibling'],['all-excluded','skip','EXCLUDED song']]){
  c.S.songs.push({id,showId,groupId:'ocha',title,lines:[{t:title}],blocks:{}});
  c.S.notes.push({songId:id,showId,memberIds:[],tags:[],lineIdx:0,memo:title+' 指摘'});
  c.S.memos[showId+'|'+id]=title+' 総括';
 }
 c.S.songs.find(song=>song.id==='selected').from='sibling';
 c.S.subs['keep|sibling']={0:['absent-secret']};
 c.S.gsubs['keep|sibling']={A:['absent-secret']};
 c.routed=[];
 const before=JSON.stringify(c.S);
 const normal=run("publicationData('ocha',previous)");
 assert(normal.shows.some(show=>show.id==='o'));
 assert(normal.notes.some(note=>note.memo==='指摘A'));
 const recovered=run("publicationData('ocha',previous,false,routed,song=>song.id==='selected')");
 assert.deepEqual(Array.from(c.routed),['selected']);
 assert.deepEqual(Array.from(recovered.shows,show=>show.id),['keep']);
 assert.deepEqual(Array.from(recovered.lib,entry=>entry.title),['選んだ曲']);
 assert.equal(recovered.songs.length,1);
 assert.equal(recovered.songs[0].fromIdx,null);
 assert.equal(recovered.focusShow,'keep');
 assert.deepEqual(Array.from(recovered.notes,n=>[n.songIdx,n.memo]),[[0,'選んだ曲 指摘']]);
 assert.deepEqual(Array.from(recovered.memos,m=>[m.songIdx,m.text]),[[0,'選んだ曲 総括']]);
 assert.equal(recovered.subs.length+recovered.gsubs.length,0);
 assert.doesNotMatch(JSON.stringify(recovered),/EXCLUDED|指摘A|総括A|曲A/);
 assert.equal(JSON.stringify(c.S),before);
});
