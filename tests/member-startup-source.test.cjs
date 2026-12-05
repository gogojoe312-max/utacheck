'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const app=fs.readFileSync(require.resolve('../app.js'),'utf8');
const start=app.indexOf('function startupStateObject('),end=app.indexOf('function startupCandidate(',start);
assert(start>=0&&end>start);
const saved=new Function(app.slice(start,end)+'\nreturn savedMemberEntry')();
const src='https://gist.githubusercontent.com/fixture-member/'+'a'.repeat(32)+'/raw/utacheck.json',other=src.replace('a'.repeat(32),'b'.repeat(32));
const viewer={viewer:true,songs:[],src,linkSrc:src,key:'fixture-key'},absent={present:false};
const slot=v=>({present:true,value:{seq:2,txt:JSON.stringify(v)}});
const snapshot=(a,b=absent,legacy=null)=>({slots:[a,b],legacy,broken:[]});
test('a no-hash empty viewer save recovers only its existing recipient',()=>{
 const pinned=src.replace('/raw/','/raw/'+'c'.repeat(40)+'/');
 const s=snapshot(slot(viewer),slot({...viewer,linkSrc:pinned,groups:[{src}]}),JSON.stringify(viewer)),before=structuredClone(s);
 assert.deepEqual(saved(s),{src,key:'fixture-key'});assert.deepEqual(s,before);
 assert.deepEqual(saved(snapshot(absent,absent,JSON.stringify({...viewer,src:''}))),{src,key:''});
 assert.deepEqual(saved(snapshot(slot(viewer),slot({...viewer,key:'rotated'}))),{src,key:''});
});
test('any owner, unreadable, broken or conflicting saved generation prevents implicit member mode',()=>{
 for(const bad of [{...viewer,viewer:false},{...viewer,viewer:'true'},{...viewer,bkGistId:'backup'},{...viewer,ghToken:'example'},
  {...viewer,groups:[{gistId:'writer'}]},{...viewer,notes:[{}]},{...viewer,songs:[{lines:'broken'}]},
  {...viewer,src:other,linkSrc:other},{...viewer,src:other},{...viewer,groups:[{src:other}]},
  {...viewer,src:'https://example.invalid/member.json',linkSrc:''},{...viewer,src:src+'?query=yes',linkSrc:''},{...viewer,src:'http://example.invalid/',linkSrc:''}]){
  assert.equal(saved(snapshot(slot(viewer),slot(bad))),null);assert.equal(saved(snapshot(slot(viewer),absent,JSON.stringify(bad))),null);
 }
 assert.equal(saved(snapshot(slot(viewer),absent,'{')),null);
 assert.equal(saved({...snapshot(slot(viewer)),broken:['broken:original']}),null);
 assert.equal(saved(snapshot(slot(viewer),{present:true,value:{txt:JSON.stringify(viewer),seq:-1}})),null);
 assert.equal(saved(snapshot(absent)),null);
});
