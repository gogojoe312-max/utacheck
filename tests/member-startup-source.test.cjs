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

test('hashless member home uses a validated same-source member cache only after editor reads fail',async()=>{
 const vm=require('node:vm'),member=require('../member-link-session.js');
 const rememberedCode=app.slice(app.indexOf('function rememberedMemberHome()'),app.indexOf('function beginMemberSession('));
 const loadCode=app.slice(app.indexOf('async function load()'),app.indexOf('\n}',app.indexOf('async function load()'))+2);
 const rawUrl=app.slice(app.indexOf('function gistRawSource('),app.indexOf('\n}',app.indexOf('function gistRawSource('))+2);
 async function check({home=src,cached=true,owner=false,legacy=null,enrolled=false,hold}={}) {
  const mark='#g='+Buffer.from(JSON.stringify({src:home})).toString('base64url');
  const moves=[],storage={getItem:k=>k==='utacheck.member-home:v1'?mark:k==='utacheck.v1'?legacy:null};
  const c=vm.createContext({MemberLinkSession:member,location:{hash:'',search:''},memberHomeKey:'utacheck.member-home:v1',KEY:'utacheck.v1',
   localStorage:storage,URL,S:{},initialMemberEntry:null,startupPhase:'loading',startupDiagnostic:{slots:[{status:owner?'present':'failed'},{status:'failed'}]},
   recordingInboxProfileRequired:enrolled,recordingInboxStale:false,startupRecordFailure(){},startupSetStage(){},blockStartup(){moves.push('protected');},
   readStartupStorage:async()=>{throw Error('storage-read');},idbGet:async()=>hold,memberStartupRead:promise=>promise,
   beginMemberSession(entry,remember,requireCache){assert.equal(entry.src,src);assert.equal(entry.key,'');assert(remember&&requireCache);
     if(!cached)return false;moves.push('member');return true;}});
  vm.runInContext(rawUrl+'\n'+rememberedCode+'\n'+loadCode,c);
  await c.load();return moves;
 }
 assert.deepEqual(await check(),['member']);
 for(const unavailable of [{cached:false},{home:'https://example.invalid/unrelated'},{legacy:'{}'},{enrolled:true},{owner:true},{hold:{seq:3}}]) {
  assert.deepEqual(await check(unavailable),['protected']);
 }
});
