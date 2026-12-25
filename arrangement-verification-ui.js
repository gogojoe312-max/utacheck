/* Device-side arrangement repair and an audit of saved state and actual DOM. */
(function(root){
 'use strict';
 let running=false,timer=null,lastState=null,lastRevision=-1,lastLightSong=null;
 const reports=new Map(),cache=new WeakMap();
 const allowed=()=>!document.hidden&&typeof S!=='undefined'&&startupPhase==='ready'&&booted&&!bootErr&&recordingInboxCanWrite()
  &&!REC&&!recordingStartPending&&!recordingFinalizePending&&!syncing&&!manualSync&&!U.importing&&!U.busy&&!U.sheet&&!U.menu
  &&!typingNow()&&!recordingInboxIntegration?.gate?.applying;
 const lightOwner=()=>!VIEW()&&!preview&&typeof ownerLightMode==='function'&&ownerLightMode();
 const allSongs=()=>[...(S.songs||[]),...(S.rsongs||[])];
 function text(report){
  if(!report)return 'ワンハーフを確認中…';
  if(report.error)return 'ワンハーフの確認を再試行しています';
  if(!report.display)return 'ワンハーフの表示を確認中…';
  if(!VIEW()&&!preview&&!report.saved)return 'ワンハーフの保存を確認中…';
  return 'ワンハーフ ✓';
 }
 function html(so){
  if(!so)return '';
  const report=reports.get(so.id);
  if(!report)return '';
  return '<div data-arrangement-verification data-song="'+h(so.id)+'" role="status" style="font-size:11px;color:var(--dim)">'+h(text(report))+'</div>';
 }
 function auditDOM(){
  const so=typeof song==='function'?song():null,report=so&&reports.get(so.id);
  if(!report)return;
  if(U.view==='live'){
   const rendered=[...app.querySelectorAll('[data-lyric-line],.ovw[data-i],.txt[data-l]')].map(el=>Number(el.dataset.lyricLine??el.dataset.i??el.dataset.l));
   const checked=ArrangementVerification.audit(so,report.plan,rendered);report.display=checked.ok;
   if(checked.identity&&!checked.missing.length&&checked.visible.length&&Date.now()-(report.lastRenderAttempt||0)>5000){
    report.lastRenderAttempt=Date.now();setTimeout(()=>{if(allowed())render();},100);
   }
  }else if(U.view==='summary'){
   const links=[...app.querySelectorAll('[data-act="summary-note"][data-id]')].filter(el=>el.dataset.id===so.id);
   report.display=links.every(el=>{
    const n=NOTES().find(n=>n.id===el.dataset.note&&n.songId===so.id);
    return !n||noteInArrangement(n);
   })&&ArrangementVerification.audit(so,report.plan).ok;
  }
  for(const el of app.querySelectorAll('[data-arrangement-verification]'))if(el.dataset.song===so.id){
   el.textContent=text(report);el.dataset.checkState=report.display&&(VIEW()||preview||report.saved)?'verified':'pending';
  }
  if(report.display&&report.saved&&!VIEW()&&!preview&&!report.recorded){
   report.recorded=true;
   void idbPut('arrangement-check:v1:'+so.id,{version:1,appVersion:APP_VER,rule:report.plan.rule.id,fingerprint:report.plan.rule.fingerprint,
    expectedCuts:report.plan.indices.length,visibleCuts:0,saved:true,checkedAt:Date.now()}).catch(()=>{report.recorded=false;});
  }
 }
 // Read only the matching rows in the packed library. Expanding every song
 // on every app launch duplicates lyrics across hundreds of performances.
 async function savedCuts(plans){
  const raw=await loadRaw(true);
  const saved=typeof raw==='string'?JSON.parse(raw):raw;
  if(!saved)throw Error('ARRANGEMENT_SAVE_UNVERIFIED');
  let intact=true;
  for(const {so,plan}of plans){
   const row=(saved.songs||[]).find(x=>x.id===so.id)||(saved.rsongs||[]).find(x=>x.id===so.id);
   const lines=row?.lines??saved.songLib?.[row?.L];
   if(!Array.isArray(lines))throw Error('ARRANGEMENT_SAVE_UNVERIFIED');
   const audit=ArrangementVerification.audit({lines},plan);
   // Never overwrite an unrelated version to make verification pass.
   if(!audit.identity)throw Error('ARRANGEMENT_SAVE_UNVERIFIED');
   if(!audit.ok||plan.indices.some(i=>lines[i]?.sourceCut!==plan.lines[i].sourceCut))intact=false;
  }
  return intact;
 }
 async function check(){
  if(running||!allowed())return;
  const current=typeof song==='function'?song():null;
  const light=lightOwner(),scope=light?(current||false):null;
  if(lastState!==S){reports.clear();lastState=S;lastRevision=-1;}
  const currentReport=current&&reports.get(current.id);
  const intact=!currentReport||ArrangementVerification.audit(current,currentReport.plan).ok;
  if(intact&&lastLightSong===scope&&lastRevision===stateRevision&&(!current||reports.has(current.id)||cache.has(current.lines))){auditDOM();return;}
  running=true;const state=S;let release,revision=stateRevision;
  const active=()=>S===state&&revision===stateRevision&&allowed()&&light===lightOwner();
  try{
   const ordered=light?(current?[current]:[]):allSongs().sort((a,b)=>(b===current)-(a===current)),plans=[];
   for(const so of ordered){
    if(!Array.isArray(so.lines))continue;
    // Most restored songs have no matching source arrangement. Do not serialize
    // their full lyrics again after every newly saved feedback note.
    const candidates=ArrangementCatalog.filter(rule=>rule.sheetName===so.sheetName);
    const count=candidates.length?so.lines.reduce((n,line)=>n+(String(line.t||'').trim()?1:0),0):0;
    if(!candidates.some(rule=>rule.rowCount===count)){
     cache.set(so.lines,{noCandidates:true});reports.delete(so.id);continue;
    }
    const content=ArrangementVerification.canonical(so),addresses=JSON.stringify(so.lines.map(l=>l.lcell||''));
    let cached=cache.get(so.lines);
    if(!cached||cached.content!==content||cached.sheet!==so.sheetName||cached.addresses!==addresses){
     cached={content,addresses,sheet:so.sheetName,plan:await ArrangementVerification.plan(so,ArrangementCatalog)};cache.set(so.lines,cached);
    }
    if(cached.plan)plans.push({so,plan:cached.plan});else reports.delete(so.id);
    if(!active())return;
   }
   if(!active())return;
   const writable=!VIEW()&&!preview;
   if(writable)release=recordingInboxAdmitWriter();
   let changed=false,visibleChanged=false,needsSave=false;
   for(const {so,plan}of plans){
    const previous=reports.get(so.id),selected=new Set(plan.indices);
    const differs=plan.indices.some(i=>so.lines[i].cut!==1||so.lines[i].sourceCut!==plan.lines[i].sourceCut);
    if(differs){
     // Merge metadata into the live lines; never replace lyrics, assignments,
     // notes, drawings or a newer edit with a staged whole-state snapshot.
     so.lines=so.lines.map((line,i)=>selected.has(i)?{...line,cut:1,sourceCut:plan.lines[i].sourceCut}:line);changed=true;
     if(U.view==='summary' || so===current)visibleChanged=true;
    }
    const same=!differs&&previous?.plan.content===plan.content&&previous.plan.rule===plan.rule;
    const report={plan,saved:same&&previous.saved===true,display:false,recorded:same&&previous.recorded===true,
      dirty:differs||same&&previous.dirty};
    reports.set(so.id,report);if(!report.saved)needsSave=true;
   }
   if(changed&&visibleChanged)render(true);
   if(writable&&needsSave){
    if(!active())return;
    // An already corrected chart still needs a real readback, not another
    // write of both lyrics and every unrelated show on every cold start.
    const dirty=plans.some(({so})=>reports.get(so.id).dirty);
    if(dirty||!await savedCuts(plans)){
     if(!active()||VIEW()||preview)return;
     save();revision=stateRevision;await saveNow();
     if(!active())return;
     if(saveErr||!await savedCuts(plans))throw Error('ARRANGEMENT_SAVE_UNVERIFIED');
    }
    if(!active()||VIEW()||preview)return;
    for(const {so}of plans){const report=reports.get(so.id);report.saved=true;report.dirty=false;}
   }
   lastLightSong=scope;lastRevision=stateRevision;auditDOM();
  }catch(error){
   lastRevision=-1;
   if(!active())return;
   const so=typeof song==='function'?song():null,report=so&&reports.get(so.id);if(report)report.error=error.message;
   auditDOM();
  }finally{release?.();running=false;}
 }
 function notify(){
  if(document.hidden)return;
  auditDOM();
  if(timer!==null||running)return;
  timer=setTimeout(()=>{timer=null;void check();},40);
 }
 root.ArrangementVerificationUI=Object.freeze({html,notify,check,getStatus:id=>{
  const report=reports.get(id);return report?{rule:report.plan.rule.id,expectedCuts:report.plan.indices.length,saved:!!report.saved,display:!!report.display,error:report.error||null}:null;
 }});
 setInterval(()=>{if(allowed()&&!lightOwner())notify();},5000);document.addEventListener('visibilitychange',notify);notify();
})(typeof globalThis!=='undefined'?globalThis:this);
