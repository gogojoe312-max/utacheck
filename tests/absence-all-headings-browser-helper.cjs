'use strict';
const assert=require('node:assert/strict'),X=require('../vendor/xlsx.full.min.js');
const {withBrowserDate}=require('./browser-date.cjs');
const people=['橋田','吉田','小野田','村越','植村','松原','島川','上村','相馬'];
async function checkAbsenceAllHeadings(page,width,options){
 const restoreDate=await withBrowserDate(page,'2026-11-08T03:00:00Z');
 try{return await runAbsenceAllHeadings(page,width,options);}finally{await restoreDate();}
}
async function runAbsenceAllHeadings(page,width,{screenshot,only='',workbook=null,wire=null}){
 const bytes=workbook||(()=>{const b=X.utils.book_new(),rows=[['A','橋田・植村・島川・上村'],['B','吉田・小野田・村越・松原・相馬'],['小野田','全を選ぶ合成の歌詞']];for(const name of people)rows.push(['全','見出しの直前の合成歌詞'],['','#'+name+'自己紹介'],['村越','（お名前は？）'],[name,'「'+name+'の自己紹介」']);rows.push(['A','ブロックの歌詞']);X.utils.book_append_sheet(b,X.utils.aoa_to_sheet(rows),'歌割');return Buffer.from(X.write(b,{type:'buffer',bookType:'xlsx'}));})();
 await page.evaluate(async people=>{S=Object.assign(structuredClone(S0),{viewer:false,recMode:false,ghToken:'',src:'',bkGistId:'',autoPub:false,groupId:'g',showId:'show',groups:[{id:'g',name:'ロージークロニクル'},{id:'private',name:'配信しない',nopub:true}],shows:[{id:'show',groupId:'g',name:'2026/11/8 新宿Reny 小野田欠席',absent:[]}],members:people.map(name=>({id:'p-'+name,name})),rosters:{ロージークロニクル:[...people,'全','A','間奏']},songs:[],rsongs:[],notes:[],pubNotes:[],recs:{kept:{dur:3}},plan:{slots:[]}});startupRecoveryNetworkHold=true;Object.assign(U,{view:'setup',showFilter:'g',menu:null,sheet:null,picker:false,overview:false,draw:false,focus:'',songIdx:0});save();await saveNow();renderPointers.clear();scrollingUntil=0;render(true);},people);
 const chooser=page.waitForEvent('filechooser');await page.locator('[data-act="pickfile"]').click();await(await chooser).setFiles({name:workbook?'M04_バラ色アンソロージー_歌割.xlsx':'自己紹介の合成歌割.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:bytes});await page.waitForFunction(()=>!U.importing&&U.view==='live'&&song()?.lines.some(l=>l.t.includes('自己紹介')));
 const id=await page.evaluate(()=>song().id),headingIndices=await page.evaluate(()=>song().lines.flatMap((l,i)=>/^[#＃].*自己紹介/.test(l.t)?[i]:[]));assert.equal(headingIndices.length,9);
 const source=await page.evaluate(()=>structuredClone({songs:S.songs,members:S.members,rosters:S.rosters,recs:S.recs}));
 await page.evaluate(()=>{U.view='absent';renderPointers.clear();scrollingUntil=0;render(true);});await page.locator('[data-act="toggleabsent"][data-id="p-小野田"]').click();await page.waitForFunction(()=>!U.absencePending&&absentIds().includes('p-小野田'));
 if(only==='headings')await page.evaluate(indices=>{const s=song(),key=S.showId+'|'+s.id;for(const i of indices){Object.assign(s.lines[i],{cont:false,label:'',raw:'',labelRaw:'',parts:s.roster.slice(),main:s.roster.slice()});S.subs[key]||={};S.subs[key][i]=s.roster.filter(id=>id!=='p-小野田');recordAssignmentChange(s,'lines',i,S.subs[key][i]);}save();renderPointers.clear();scrollingUntil=0;render(true);},headingIndices);
 if(only!=='all'){
  const imported=await page.evaluate(indices=>indices.map(i=>({text:song().lines[i].t,parts:partsOf(song(),i),status:lineStatus(song(),i),label:labelOf(song(),i)})),headingIndices);
  await screenshot(page,width,'intro-headings-absence-list');if(only==='headings'){await page.locator('[data-act="go-live"]').click();await page.locator('[data-lyric-line="'+headingIndices[4]+'"]').scrollIntoViewIfNeeded();await screenshot(page,width,'intro-headings-main-reproduction');await page.evaluate(()=>{U.view='absent';renderPointers.clear();scrollingUntil=0;render(true);});}for(const h of imported){assert.deepEqual(h.parts,[],h.text+' has no source assignment');assert.equal(h.status,'');assert.equal(h.label,'');}
  assert.equal(await page.locator('.absence-lyric-link').filter({hasText:/^#.*自己紹介/}).count(),0);
 }
 const solo=await page.evaluate(()=>song().lines.findIndex(l=>l.parts?.includes('p-小野田')&&!l.cont&&l.label==='小野田'));assert(solo>=0);
 await page.locator('[data-act="assign"][data-i="'+solo+'"]').click();
 if(only==='headings'){await page.locator('.mask [data-act="closemenu"]').first().click();return {introHeadingsFreshImport:true};}
 assert.equal(await page.locator('.mask [data-act="setassign-all"]').count(),1,'The actual absence assignment picker must offer 全');await page.locator('.mask [data-act="setassign-all"]').click();await page.waitForFunction(i=>labelOf(song(),i)==='全',solo);assert.equal(await page.locator('.mask [data-act="setassign-all"]').getAttribute('aria-pressed'),'true');
 const present=people.filter(n=>n!=='小野田');assert.deepEqual(await page.evaluate(i=>partsOf(song(),i).map(id=>member(id).name),solo),present);await screenshot(page,width,'absence-all-selected-real-picker');await page.locator('.mask [data-act="closemenu"]').first().click();
 // A personal edit leaves the all mode, and selecting 全 again is explicit.
 await page.locator('[data-act="assign"][data-i="'+solo+'"]').click();await page.locator('.mask [data-act="setassign"][data-id="p-橋田"]').click();await page.waitForFunction(()=>document.querySelector('.mask [data-act="setassign-all"]')?.getAttribute('aria-pressed')==='false');await page.locator('.mask [data-act="setassign-all"]').click();await page.locator('.mask [data-act="closemenu"]').first().click();
 const block=await page.evaluate(()=>Object.keys(song().blocks).find(b=>song().blocks[b].includes('p-小野田'))||Object.keys(song().blocks)[0]);await page.locator('[data-act="assignblock"][data-b="'+block+'"]').click();await page.locator('.mask [data-act="setblock-all"]').click();await page.waitForFunction(b=>assignmentIsAll(song(),'blocks',b),block);await page.locator('.mask [data-act="closemenu"]').first().click();
 const exported=await page.evaluate(async ({solo,block})=>{const s=song(),edits=absentEdits(s),buf=await buildAbsentWorkbook(s,'小野田欠席ver',edits),b=XLSX.read(buf,{type:'array'});return {line:b.Sheets['小野田欠席ver'][s.lines[solo].cell].v,block:b.Sheets['小野田欠席ver'][s.blockCells[block]].v,headerCells:s.lines.filter(l=>/^#.*自己紹介/.test(l.t)).map(l=>b.Sheets['小野田欠席ver'][l.cell]?.v||''),all:assignmentIsAll(s,'lines',solo)};},{solo,block});assert.equal(exported.line,'全');assert.equal(exported.block,'全');assert(exported.headerCells.every(v=>!v));assert(exported.all,'Export confirmation preserves the selected label');
 // Adding an absentee recomputes 全 and never re-adds an absent alias.
 await page.locator('[data-act="toggleabsent"][data-id="p-橋田"]').click();await page.waitForFunction(()=>!U.absencePending);assert(!await page.evaluate(i=>partsOf(song(),i).includes('p-橋田'),solo));assert.equal(await page.evaluate(i=>labelOf(song(),i),solo),'全');await page.locator('[data-act="toggleabsent"][data-id="p-橋田"]').click();await page.waitForFunction(()=>!U.absencePending);
 assert.deepEqual(await page.evaluate(()=>structuredClone({songs:S.songs,members:S.members,rosters:S.rosters,recs:S.recs})),source);
 // Existing owner data, including misleading confirmed legacy overrides, is not erased.
 const ghost=await page.evaluate(indices=>{const s=song(),k=S.showId+'|'+s.id;for(const i of indices){const l=s.lines[i];Object.assign(l,{cont:false,raw:'',labelRaw:'',label:'',parts:s.roster.slice(),main:s.roster.slice()});S.subs[k] ||= {};S.subs[k][i]=s.roster.filter(id=>id!=='p-小野田');recordAssignmentChange(s,'lines',i,S.subs[k][i]);}return JSON.stringify({lines:indices.map(i=>s.lines[i]),subs:indices.map(i=>S.subs[k][i])});},headingIndices);
 await page.evaluate(async()=>{save();await saveNow();});await page.reload();await page.waitForFunction(()=>normalStartupInitialized);await page.evaluate(()=>{Object.assign(U,{view:'absent',menu:null,sheet:null,picker:false});renderPointers.clear();scrollingUntil=0;render(true);});
 assert.equal(await page.evaluate(({id,solo})=>labelOf(S.songs.find(s=>s.id===id),solo),{id,solo}),'全');
 await page.locator('[data-act="absence-lyrics"][data-i="'+solo+'"]').click();await page.locator('[data-lyric-line="'+headingIndices[4]+'"]').scrollIntoViewIfNeeded();
 for(const i of headingIndices){assert.equal(await page.locator('[data-lyric-line="'+i+'"] .lbl').innerText(),'');assert.equal(await page.evaluate(i=>lineStatus(song(),i),i),'');assert.deepEqual(await page.evaluate(i=>partsOf(song(),i),i),[]);}
 await screenshot(page,width,'intro-headings-main-screen-no-assignment');assert.equal(await page.evaluate(indices=>{const s=song(),k=S.showId+'|'+s.id;return JSON.stringify({lines:indices.map(i=>s.lines[i]),subs:indices.map(i=>S.subs[k][i])});},headingIndices),ghost);
 assert.deepEqual(Buffer.from(await page.evaluate(async id=>Array.from(new Uint8Array(await(await getOriginalExcel(S.songs.find(s=>s.id===id))).arrayBuffer())),id)),bytes);
 // Exercise the real publisher/receiver, retaining old misleading wire values too.
 let packet=wire||await page.evaluate(()=>publicationData('g'));
 if(!wire){packet=structuredClone(packet);for(const item of packet.lib){for(const r of item.lines)if(/^#.*自己紹介/.test(r[1]))r[0]='→';}for(const i of headingIndices)packet.subs.push({showId:'show',songIdx:0,lineIdx:i,names:present,confirmed:true});}
 await page.evaluate(async packet=>{S=structuredClone(S0);S.viewer=true;S.groups=[];S.members=[];S.srcGroup=packet.groupName;applySetlist(packet);startupRecoveryNetworkHold=true;const s=S.songs.filter(s=>s.title.normalize('NFC').includes('バラ色')||s.title.includes('合成')).at(-1);S.showId=s.showId;U.songIdx=SONGS().findIndex(x=>x.id===s.id);Object.assign(U,{view:'live',menu:null,sheet:null,picker:false,overview:false,focus:''});save();await saveNow();renderPointers.clear();scrollingUntil=0;render(true);},packet);
 const received=await page.evaluate(()=>{const s=song();return {heads:s.lines.flatMap((l,i)=>/^#.*自己紹介/.test(l.t)?[{i,t:l.t,parts:partsOf(s,i),status:lineStatus(s,i),label:labelOf(s,i)}]:[]),id:s.id,all:s.lines.flatMap((_,i)=>assignmentIsAll(s,'lines',i)?[i]:[])};});assert.equal(received.heads.length,9);for(const h of received.heads){assert.deepEqual(h.parts,[]);assert.equal(h.status,'');assert.equal(h.label,'');}if(!wire){assert(received.all.length);assert.equal(await page.evaluate(i=>labelOf(song(),i),received.all[0]),'全');}
 await page.locator('[data-lyric-line="'+received.heads[4].i+'"]').scrollIntoViewIfNeeded();await screenshot(page,width,'member-intro-headings-and-all-after-receive');await page.reload();await page.waitForFunction(()=>normalStartupInitialized);assert.deepEqual(await page.evaluate(id=>S.songs.find(s=>s.id===id).lines.flatMap((l,i)=>/^#.*自己紹介/.test(l.t)?partsOf(S.songs.find(s=>s.id===id),i):[]),received.id),[]);
 return {absenceAllPickerAndPresentMembers:true,absenceAllBlockAndExcel:true,absenceAllAbsenteeChangesAndNativeReload:true,introHeadingsFreshAndLegacySafe:true,introHeadingsMemberReceiveAndReload:true,absenceAllOriginalExcelAndSourcePreserved:true};
}
module.exports={checkAbsenceAllHeadings};

async function checkMemberLargePicker(page,width,options){
 const restoreDate=await withBrowserDate(page,'2026-11-07T03:00:00Z');
 try{return await runMemberLargePicker(page,width,options);}finally{await restoreDate();}
}
async function runMemberLargePicker(page,width,{screenshot}){
 const names=['橋田','吉田','小野田','村越','植村','松原','島川','上村','相馬'];
 const packet={version:1,authorId:'large-member-fixture',groupName:'ロージークロニクル',members:[...names,'全','A','間奏','お客さん',...Array.from({length:58},(_,i)=>'旧登録名'+i)].map(name=>({name})),rosters:{},focusShow:'large-show-0',
  lib:Array.from({length:19},(_,i)=>({title:'選曲確認の合成曲'+i,order:names,groups:{A:names.slice(0,4),B:names.slice(4)},lines:Array.from({length:12},(_,j)=>[j%3===0?'全':j%3===1?'小野田':'A','保持する合成歌詞'+j,'A'+(j+1),'B'+(j+1),'','','',''])})),
  shows:Array.from({length:27},(_,i)=>({id:'large-show-'+i,name:'2026/11/'+(i===0?'08':'07')+' 合成公演'+i,folder:'受信フォルダ'+i%7,absent:['小野田']})),
  songs:Array.from({length:439},(_,i)=>({showId:'large-show-'+(i<19?0:1+(i-19)%26),libIdx:i<19?i:Math.floor((i-19)/26)%19,take:1})),notes:[],subs:[],gsubs:[],memos:[]};
 packet.rosters['ロージークロニクル']=packet.members.map(m=>m.name);
 packet.notes=Array.from({length:1660},(_,i)=>({songIdx:i%439,showId:packet.songs[i%439].showId,lineIdx:i%12,memberNames:[names[i%9]],tags:['rhythm'],memo:'保持する指摘'+i}));
 await page.evaluate(async d=>{document.activeElement?.blur();S=Object.assign(structuredClone(S0),{viewer:true,recMode:false,groups:[{id:'large-g',name:d.groupName}],groupId:'large-g',members:[],ghToken:'',src:'',bkGistId:'',autoPub:false,rsongs:[{id:'keep-rec',title:'保存済みREC',lines:[{t:'RECを保持'}]}],recs:{kept:{dur:3}},plan:{slots:[]}});startupRecoveryNetworkHold=true;Object.assign(U,{view:'summary',showFilter:'',mode:'member',allShows:false,absenceReturn:null,absenceLyricTarget:null,memberName:'',memberScope:'',sumOpen:'',summaryReturn:null,menu:null,sheet:null,picker:false,overview:false,focus:'',songIdx:0});applySetlist(d);U.view='summary';save();await saveNow();renderPointers.clear();scrollingUntil=0;render(true);},packet);
 const snapshot=()=>page.evaluate(()=>structuredClone({songs:S.songs,shows:S.shows,members:S.members,pubNotes:S.pubNotes,subs:S.subs,gsubs:S.gsubs,rsongs:S.rsongs,recs:S.recs,plan:S.plan}));
 const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
 const digest=async()=>Object.fromEntries(Object.entries(await snapshot()).map(([key,value])=>[key,require('node:crypto').createHash('sha256').update(JSON.stringify(stable(value))).digest('hex')]));
 const before=await digest();assert.deepEqual(await page.evaluate(()=>[S.songs.length,S.pubNotes.length,S.shows.length,S.members.length]),[439,1660,27,71]);
 const openLargeShow=async()=>{
   // The latest mark belongs to a different, 16-song show. Verify the new
   // default before explicitly opening the 19-song stress fixture.
   const last=packet.notes.at(-1).showId;
   assert.equal(await page.locator('#summary-show').inputValue(),last);
   assert.equal(await page.locator('#summary-show option').first().getAttribute('value'),last);
   await page.locator('#summary-show').selectOption('large-show-0');
 };
 await openLargeShow();
 await page.locator('[data-act="summary-lyrics"]').click({timeout:15000});await page.locator('[data-act="songpicker"]').waitFor({state:'visible'});
 await page.evaluate(()=>{window.__largePicker={names:memberAbsenceNames,notes:memberViewNotes,projections:0};const notes=memberViewNotes;memberViewNotes=function(...args){window.__largePicker.projections++;return notes(...args);};});
 const started=Date.now();try{await page.locator('[data-act="songpicker"]').click({timeout:15000});await page.locator('.mask [data-act="jump"]').first().waitFor({state:'visible'});assert.equal(await page.locator('.mask [data-act="jump"]').count(),19);await screenshot(page,width,'member-large-library-picker-open');assert((await page.evaluate(()=>window.__largePicker.projections))<10,'The picker projects received notes once rather than for every unread count');await page.locator('.mask [data-act="jump"][data-i="4"]').click();await page.waitForFunction(()=>U.songIdx===4&&!U.picker);}finally{await page.evaluate(()=>{if(window.__largePicker){memberViewNotes=window.__largePicker.notes;delete window.__largePicker;}});}
 assert.deepEqual(await digest(),before);await page.evaluate(async()=>{save();await saveNow();});await page.reload();await page.waitForFunction(()=>normalStartupInitialized);assert.deepEqual(await digest(),before);await openLargeShow();await page.locator('[data-act="summary-lyrics"]').click({timeout:15000});await page.locator('[data-act="songpicker"]').click({timeout:15000});assert.equal(await page.locator('.mask [data-act="jump"]').count(),19);await screenshot(page,width,'member-large-library-picker-after-reload');
 return {memberLargePickerFullReceivedLibrary:true,memberLargePickerNoRepeatedProjection:true,memberLargePickerSaveReload:true,memberLargePickerElapsedMs:Date.now()-started};
}
module.exports.checkMemberLargePicker=checkMemberLargePicker;
