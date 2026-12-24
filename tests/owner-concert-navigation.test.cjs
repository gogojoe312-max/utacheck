'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(__dirname+'/../app.js','utf8');

function fixture(){
 const S={groupId:'other',showId:'other-show',groups:[
  {id:'other',name:'Other band'},{id:'off',name:'配信しない',nopub:true},
  {id:'x-group',name:'冬ハロ27 Example Route X',nopub:1},
  {id:'y-group',name:'冬ハロ２７　Example Route Ｙ',nopub:false,src:'synthetic'},
  {id:'rh-group',name:'ハロコン',nopub:true},
  {id:'earlier',name:'冬ハロ99 合成旧組',nopub:true}],
 shows:[
  {id:'x-show',groupId:'x-group',name:'Route X',folder:'Renamed',deliveryMode:'song',ts:1},
  {id:'y-show',groupId:'y-group',name:'Route Y',folder:'Renamed',deliveryGroupId:'other',ts:2},
  {id:'rh-show',groupId:'rh-group',name:'12/23 リハ',folder:'Renamed',deliveryMode:'song',ts:3},
  {id:'other-show',groupId:'other',name:'Other',ts:4}],
 songs:[
  {id:'a',showId:'x-show',groupId:'off',deliveryGroupId:''},
  {id:'b',showId:'y-show',groupId:'other'},
  {id:'c',showId:'rh-show',groupId:'other',deliveryGroupId:'other',memberDeliveryOverride:true},
  {id:'d',showId:'other-show',groupId:'other'}],
 notes:[{id:'saved',showId:'rh-show',songId:'c'}]};
 const c=require('./inbox-test-context.cjs')({S,U:{showFilter:'',songIdx:0},h:String,VIEW:()=>false,preview:null,render(){},renderSheet(){},recordingInboxStorageSet(){}});
 vm.runInContext(src.slice(src.indexOf('function autoShowGroupId('),src.indexOf('const showName =')),c);
 return c;
}
function assertConcerts(c){
 const buttons=c.liveArtistFilterButtons();
 assert.equal(buttons.match(/>ハロコン</g)?.length,1);
 assert.doesNotMatch(buttons,/冬ハロ[2２][7７]/);
 assert.match(buttons,/冬ハロ99 合成旧組/);
 assert.deepEqual(Array.from(c.showsFor(),s=>s.id),['rh-show','y-show','x-show']);
}
test('the owner sees one concert filter without import receipts, regardless of delivery choices',()=>{
 const c=fixture(),state=c.S;
 const before=JSON.stringify(state);
 for(const id of ['x-group','y-group','rh-group']){
  c.U.showFilter=id;assertConcerts(c);
  assert.match(c.liveArtistFilterButtons(),new RegExp('data-id="'+id+'"[^>]*>ハロコン<'));
 }
 assert.equal(JSON.stringify(state),before);
 assert.deepEqual(Array.from(state.songs,c.songDeliveryGroupId),['','other','other','other']);
 c.VIEW=()=>true;
 assert.equal(c.ownerConcertGroupIds().size,0);
});
test('an old route with its group reassigned remains accessible from the combined button after reload',()=>{
 const c=fixture();
 c.S.shows[0].groupId='off';c.S.shows[1].groupId='other';
 c.S.groups.push({id:'unused-group',name:'冬ハロ27',nopub:true});
 c.S.privatePreparations={x:{type:'live-addition',showId:'x-show'}};
 const original=JSON.stringify([c.S.groups,c.S.shows,c.S.songs,c.S.notes]);
 c.setShowFilter('unused-group');
 assertConcerts(c);
 assert.equal(c.S.showId,'y-show');
 c.S=JSON.parse(JSON.stringify(c.S));
 c.S.showId='other-show';
 assert(c.restoreViewSelection('other-show',true));
 assert.equal(c.S.showId,'y-show');
 assertConcerts(c);
 assert.equal(JSON.stringify([c.S.groups,c.S.shows,c.S.songs,c.S.notes]),original);
 c.U.showFilter='other';
 assert.deepEqual(Array.from(c.showsFor(),s=>s.id),['other-show','rh-show','y-show']);
});
