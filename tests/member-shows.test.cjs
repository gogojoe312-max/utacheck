const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(process.env.QA_APP_SOURCE||require('node:path').join(__dirname,'..','app.js'),'utf8');
const block=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
test('summary changes day while keeping member open and excludes other groups',()=>{
 const c=vm.createContext({rememberViewSelection(){},restoreViewSelection(){},S:{groupId:'g',showId:'today',shows:[{id:'today',name:'今日'},{id:'yesterday',name:'昨日'},{id:'other',name:'別グループ'}],songs:[{showId:'today',groupId:'g'},{showId:'yesterday',groupId:'g'},{showId:'other',groupId:'other'}]},U:{view:'summary',mode:'member',sumOpen:'member1'},VIEW:()=>true,save(){},render(){},h:x=>x});
 c.showsNewestFirst=()=>c.S.shows;
 vm.runInContext(src.slice(src.indexOf('function performanceDateOrder('),src.indexOf('function groupedPerformanceHTML(')),c);
 vm.runInContext(block('function memberAssignmentEndDay(', 'function memberCanReviewAssignments('),c);
 vm.runInContext(block('function memberPerformanceGroups(', 'function viewSummary()'),c);
 vm.runInContext("selectSummaryShow('yesterday')",c);
 assert.equal(c.S.showId,'yesterday');assert.equal(c.U.sumOpen,'member1');assert.equal(c.U.view,'summary');assert.equal(c.U.mode,'member');
 assert(!vm.runInContext('summaryShowPicker()',c).includes('別グループ'));
 vm.runInContext("selectSummaryShow('other')",c);assert.equal(c.S.showId,'yesterday');
 vm.runInContext("selectSummaryShow('')",c);assert.equal(c.U.allShows,true);assert.equal(c.U.sumOpen,'member1');
});
for(const reviewView of ['summary','absent'])test('new received notes preserve selected day and member on '+reviewView,()=>{
 let next=0;
 const c=vm.createContext({rememberViewSelection(){},restoreViewSelection(){},S:{recMode:true,rsongs:[{id:'private-rec',title:'Keep recording'}],plan:{slots:[{id:'keep-slot'}]},recs:{'private-rec':{clip:'keep'}},groups:[],groupId:'g',showId:'yesterday',srcGroup:'group',members:[{id:'m',name:'山田'}],songs:[{id:'old',showId:'yesterday'}],notes:[],shows:[]},U:{view:reviewView,mode:'member',sumOpen:'m',memberShowChosen:true},VIEW:()=>true,Date,
  member:id=>c.S.members.find(m=>m.id===id),addMember:name=>c.S.members.find(m=>m.name===name),group:()=>({id:'g'}),uid:()=>String(++next),
  buildSong:sg=>({...sg,id:String(++next),lines:[],blocks:{},roster:[]}),songSig:()=>'',save(){},render(){},NOTES:()=>c.S.pubNotes||[],showsNewestFirst:()=>c.S.shows,latestPerformance:()=>c.S.shows[0],memberCanReviewAssignments:()=>true,memberPerformanceIsToday:()=>true});
 vm.runInContext(block('function gistRawSource(', '// 入れたトークン'),c);
 vm.runInContext(block('function memberPerformanceGroups(', 'function summaryShowPicker('),c);
 vm.runInContext(block('function applySetlist(d)', 'async function syncSetlist'),c);
 c.data={version:2,groupName:'group',members:[{name:'山田'}],songs:[{showId:'today'},{showId:'yesterday'}],shows:[{id:'today'},{id:'yesterday'}],notes:[],focusShow:'today'};
 const privateRecording=JSON.stringify([c.S.rsongs,c.S.plan,c.S.recs]);
 vm.runInContext('applySetlist(data)',c);
 assert.equal(c.S.recMode,false);assert.equal(JSON.stringify([c.S.rsongs,c.S.plan,c.S.recs]),privateRecording);
 assert.equal(c.S.showId,'yesterday');assert.equal(c.U.view,reviewView);assert.equal(c.U.sumOpen,'m');
 c.data.songs=[{showId:'today'}];c.data.shows=[{id:'today'}];c.justUpdated=0;
 vm.runInContext('applySetlist(data)',c);assert.equal(c.S.showId,'today');assert.equal(c.U.view,reviewView);
});

test('viewer settings, performance picker and summary keep the same received concerts across saved filters',()=>{
 const shows=[{id:'normal',name:'12/5',folder:'Tour',ts:3},{id:'absence',name:'12/5',folder:'Tour',ts:2},
   {id:'other-folder',name:'12/5',folder:'Encore',ts:1,recoverySource:'original-workbooks',groupId:'old-editor-group'},
   {id:'unshared',name:'Other recipient'},{id:'hidden',name:'Hidden',hidden:true}];
 const songs=shows.map(show=>({showId:show.id,groupId:show.id==='unshared'?'other':'recipient'}));
 const S={shows,songs,groupId:'recipient',showId:'removed',groups:[{id:'recipient'},{id:'other'}],memberSourceFocusShow:'absence'};
 const U={showFilter:'__unassigned__',songIdx:2,allShows:false};
 const c=vm.createContext({S,U,preview:null,VIEW:()=>true,showsNewestFirst:()=>S.shows,
   liveGroups:()=>S.groups,readViewSelection:()=>({version:1,showId:'removed',groupId:'other',showFilter:'__unassigned__'}),
   recoveryMaterialShow:sw=>sw.recoverySource==='original-workbooks',showGroupIds:sw=>[sw.groupId||'recipient'],
   showDeliveryGroupId:sw=>sw.groupId||'recipient'});
 const fn=name=>{const start=src.indexOf('function '+name+'(');return src.slice(start,src.indexOf('\n}',start)+2);};
 for(const name of ['memberAssignmentEndDay','memberFeedbackOrder','memberPerformanceGroups','memberAvailableShows','memberPerformanceVersion','normalizeMemberPerformanceSelection',
     'summaryShows','showsFor','latestPerformance','performanceDateOrder','performanceSelectionOrder',
     'memberPerformanceDates','memberPerformanceDateOrder','restoreViewSelection'])vm.runInContext(fn(name),c);
 const before=JSON.stringify([shows,songs]);
 for(const filter of ['__unassigned__','__archive__','other','']){
   U.showFilter=filter;
   assert.deepEqual(Array.from(c.showsFor(),s=>s.id),['absence','other-folder']);
   assert.deepEqual(Array.from(c.summaryShows(),s=>s.id),['absence','other-folder']);
 }
 assert.equal(c.normalizeMemberPerformanceSelection(),true);assert.equal(S.showId,'absence');
 assert.equal(U.songIdx,0);assert.equal(c.normalizeMemberPerformanceSelection(),false);
 c.restoreViewSelection('removed',true);
 assert.equal(U.showFilter,'');assert.equal(S.showId,'absence');
 assert.equal(JSON.stringify([shows,songs]),before);
});
