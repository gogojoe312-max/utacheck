'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),{webcrypto}=require('node:crypto');
const A=require('../arrangement-verification.js');
async function setup(){
 const so={id:'song',title:'Synthetic 1Half',sheetName:'Sheet',lines:[{lcell:'B1',t:'Synthetic first',labelRaw:'A'},{lcell:'B2',t:'Synthetic cut',labelRaw:'B'}]};
 const rule={id:'rule',sheetName:'Sheet',rowCount:2,fingerprint:await A.digest(A.canonical(so),webcrypto),cutCells:['B2'],sourceCutCells:['B2']};
 let stored='',saves=0,writes=0,rendered=[0,1];const badge={dataset:{song:'song'}};
 const c={ArrangementVerification:A,ArrangementCatalog:[rule],S:{songs:[so],rsongs:[],notes:[{memo:'Preserve'}],recs:{audio:{dur:30}}},U:{view:'live'},
  startupPhase:'ready',booted:true,bootErr:null,REC:null,recordingStartPending:false,recordingFinalizePending:false,syncing:false,manualSync:false,
  recordingInboxCanWrite:()=>true,typingNow:()=>false,recordingInboxIntegration:{gate:{applying:false}},recordingInboxAdmitWriter:()=>()=>{},
  VIEW:()=>false,preview:null,stateRevision:0,APP_VER:'synthetic',saveErr:false,crypto:webcrypto,
  setInterval:()=>0,setTimeout:()=>1,document:{addEventListener(){}},h:String,
  app:{querySelectorAll:selector=>selector==='[data-arrangement-verification]'?[badge]:rendered.map(i=>({dataset:{lyricLine:String(i)}}))},
  song:()=>c.S.songs[0],render:()=>{rendered=c.S.songs[0].lines.flatMap((l,i)=>l.cut?[]:[i]);},
  save:()=>{saves++;c.stateRevision++;},saveNow:async()=>{if(!c.saveErr)stored=JSON.stringify(c.S);},
  loadRaw:async()=>stored,unpackState:v=>v,idbPut:async()=>{writes++;}};
 vm.createContext(c);vm.runInContext(fs.readFileSync(__dirname+'/../arrangement-verification-ui.js','utf8'),c);
 return {c,badge,check:()=>c.ArrangementVerificationUI.check(),status:()=>c.ArrangementVerificationUI.getStatus('song'),get stored(){return stored;},get saves(){return saves;},get writes(){return writes;}};
}
test('device repairs and checks saved state and actual DOM with no credentials or original-file reception',async()=>{
 const f=await setup(),before=JSON.stringify({notes:f.c.S.notes,recs:f.c.S.recs});await f.check();
 assert.equal(f.c.S.songs[0].lines[1].cut,1);assert.equal(f.status().saved,true);assert.equal(f.status().display,true);assert.equal(f.badge.dataset.checkState,'verified');
 assert.equal(JSON.parse(f.stored).songs[0].lines[1].cut,1);assert.equal(JSON.stringify({notes:f.c.S.notes,recs:f.c.S.recs}),before);assert.equal(f.writes,1);
 const saves=f.saves;await f.check();assert.equal(f.saves,saves);
});
test('failed persistence never claims verified, and retry confirms a real saved copy',async()=>{
 const f=await setup();f.c.saveErr=true;await f.check();assert.equal(f.status().saved,false);assert.equal(f.badge.dataset.checkState,'pending');assert.equal(f.writes,0);
 f.c.saveErr=false;await f.check();assert.equal(f.status().saved,true);assert.equal(f.status().error,null);assert.equal(f.badge.dataset.checkState,'verified');
});
test('stale rendered cut rows cannot receive a success receipt even when storage is correct',async()=>{
 const f=await setup();f.c.render=()=>{};await f.check();assert.equal(f.status().saved,true);assert.equal(f.status().display,false);assert.equal(f.badge.dataset.checkState,'pending');assert.equal(f.writes,0);
});
test('busy input waits and automatically retrying the check keeps the original note intact',async()=>{
 const f=await setup();f.c.U.sheet={draft:'Preserve input'};await f.check();assert.equal(f.status(),null);assert.equal(f.c.S.songs[0].lines[1].cut,undefined);
 f.c.U.sheet=null;await f.check();assert.equal(f.status().saved,true);assert.equal(f.c.S.notes[0].memo,'Preserve');
});
test('member display works without any owner save or network access',async()=>{
 const f=await setup();f.c.VIEW=()=>true;await f.check();assert.equal(f.status().display,true);assert.equal(f.saves,0);assert.equal(f.badge.dataset.checkState,'verified');assert.equal(f.writes,0);
});
test('a lost in-memory cut is detected and repaired even without a state revision',async()=>{
 const f=await setup();await f.check();const revision=f.c.stateRevision;
 delete f.c.S.songs[0].lines[1].cut;assert.equal(f.c.stateRevision,revision);
 await f.check();assert.equal(f.c.S.songs[0].lines[1].cut,1);assert.equal(f.status().saved,true);assert.equal(f.status().display,true);
});
test('an already applied arrangement checks packed rows once without re-saving or expanding a restored library',async()=>{
 const f=await setup(),song=f.c.S.songs[0];Object.assign(song.lines[1],{cut:1,sourceCut:true});f.c.render();
 let reads=0;
 const disk={songLib:[structuredClone(song.lines)],songs:[{id:song.id,L:0}],rsongs:[]};
 Object.defineProperty(disk.songLib,1,{get(){throw Error('unrelated lyrics');}});
 f.c.loadRaw=async parsed=>{assert.equal(parsed,true);reads++;return disk;};
 f.c.unpackState=()=>{throw Error('whole library unpack');};
 await f.check();await f.check();
 assert.equal(f.saves,0);assert.equal(reads,1);assert.equal(f.status().saved,true);assert.equal(f.status().display,true);assert.equal(f.writes,1);
});
test('a missing persisted cut on equivalent saved lyrics is repaired and read back',async()=>{
 const f=await setup(),song=f.c.S.songs[0],old=structuredClone(song);
 Object.assign(song.lines[1],{cut:1,sourceCut:true});f.c.render();
 let reads=0;
 f.c.loadRaw=async()=>{reads++;return f.stored||{songs:[old]};};
 await f.check();assert.equal(f.saves,1);assert.equal(reads,2);assert.equal(f.status().saved,true);assert.equal(f.writes,1);
});
test('a delayed disk check cannot overwrite different lyrics or a newer edit',async()=>{
 for(const edit of [false,true]){
  const f=await setup(),song=f.c.S.songs[0],old=structuredClone(song);
  Object.assign(song.lines[1],{cut:1,sourceCut:true});f.c.render();
  f.c.loadRaw=async()=>{
   if(edit){f.c.S.notes[0].memo='newer';f.c.stateRevision++;}
   else old.lines[0].t='different';
   return {songs:[old]};
  };
  await f.check();assert.equal(f.saves,0);assert.equal(f.writes,0);assert.equal(f.status().saved,false);
  assert.equal(f.c.S.notes[0].memo,edit?'newer':'Preserve');
 }
});
test('hidden tabs defer the audit and resume mandatory repairs on return',async()=>{
 const f=await setup();f.c.document.hidden=true;await f.check();
 assert.equal(f.saves,0);assert.equal(f.status(),null);
 f.c.document.hidden=false;await f.check();assert.equal(f.status().saved,true);assert.equal(f.c.S.songs[0].lines[1].cut,1);
});
test('light owner checks only the current song and resumes other mandatory cuts without losing member checks',async()=>{
 const f=await setup(),other={...structuredClone(f.c.S.songs[0]),id:'other'};
 f.c.S.songs.push(other);f.c.ownerLightMode=()=>true;
 await f.check();assert.equal(f.status().saved,true);assert.equal(f.c.S.songs[0].lines[1].cut,1);assert.equal(other.lines[1].cut,undefined);
 f.c.ownerLightMode=()=>false;await f.check();assert.equal(other.lines[1].cut,1);
 const member=await setup();
 member.c.VIEW=()=>true;member.c.ownerLightMode=()=>true;member.c.S.songs.push({...structuredClone(member.c.S.songs[0]),id:'other'});
 await member.check();assert.equal(member.saves,0);assert.equal(member.c.S.songs[1].lines[1].cut,1);
});
