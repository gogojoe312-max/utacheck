'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {concertDestination,apply}=require('../private-preparation.js');
const groups=[{id:'hello',name:'ハロコン',nopub:true},{id:'o',name:'OCHA NORMA',gistId:'a'.repeat(32)},{id:'r',name:'ロージークロニクル',gistId:'b'.repeat(32)}];
test('only exact artist credits select an existing connected LIVE group',()=>{
 const select=credit=>concertDestination({groups},credit);
 assert.equal(select('公演／ＯＣＨＡ　ＮＯＲＭＡ 作詞 甲'),'o');
 assert.equal(select('公演/ロージークロニクル　作詞 甲'),'r');
 for(const credit of ['','シャッフル','合同/OCHA NORMA・ロージークロニクル','全員/シャッフル 作詞 OCHA NORMA','他/OCHA NORMA/全員','ロージークロニクル旧資料'])assert.equal(select(credit),'');
 for(const list of [[{...groups[2],nopub:true}],[{...groups[2],recordingOnly:true}],[{...groups[2],gistId:''}],[...groups,{...groups[2],id:'another'}]])assert.equal(concertDestination({groups:list},'ロージークロニクル'),'');
});
test('concert receipt upgrade is scoped, idempotent and keeps manual settings and original assets',()=>{
 const id='prepared',sha256='b'.repeat(64),type='live-addition';
 const show={id:'concert',name:'合成',nopub:true,groupId:'hello'},parsed={title:'検証',credit:'素材/OCHA NORMA　作詞 記号'};
 const packet={app:'utacheck-live-addition',version:2,target:{groupName:'ハロコン'},show,songs:[{id:'a',parsed,originalSha256:sha256}]};
 const op={id,type,sha256,packet},so={...parsed,id:'a',showId:show.id,groupId:'hello',preparedOriginalSha256:sha256,lines:[]};
 const state={groups,shows:[show],songs:[so,{...so,id:'untouched'}],notes:[{songId:'a'}],privatePreparations:{[id]:{type,sha256,at:100}}};
 const changed=apply(state,op).state;
 assert.equal(changed.songs[0].deliveryGroupId,'o');assert.equal(changed.songs[0].memberDeliveryOverride,true);
 assert.equal(changed.shows[0].nopub,true);assert.equal(changed.shows[0].deliveryMode,'song');
 assert.equal(state.songs[0].deliveryGroupId,undefined);assert.equal(changed.songs[0].lines,so.lines);
 assert.equal(changed.notes,state.notes);assert.equal(changed.songs[1],state.songs[1]);
 assert.equal(apply(changed,op).state,changed);
 for(const patch of [{deliveryGroupId:''},{memberDeliveryOverride:true},{hidden:1},{archived:1},{credit:'他'},{preparedOriginalSha256:'c'.repeat(64)}]){
  const held={...state,songs:[{...so,...patch}]};assert.equal(apply(held,op).state,held);
 }
 for(const patch of [{deliveryMode:'song'},{nopub:1},{recoverySource:'legacy'}]){
  const held={...state,shows:[{...show,...patch}]};assert.equal(apply(held,op).state,held);
 }
 packet.target.publish=false;assert.equal(apply(state,op).state,state);
});
