/* Owner-only prepared changes. Data stays in the authenticated private source.
 * Every operation has an immutable content hash and a local receipt. Never
 * replace the editor or infer a schedule/lyric assignment. */
(function(root){
 'use strict';
 const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
 const bad=new Set(['__proto__','constructor','prototype']);
 const secrets=new Set(['ghToken','bkKey','bkGistId','editPass','token','password','secret','credentials','gistId','src','key','deliveryGroupId','deliveryMode']);
 const fail=code=>{throw Object.assign(new Error(code),{preparationCode:code});};
 const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
 const id=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,199}$/.test(v)&&!bad.has(v);
 function check(value,depth=0){
  if(depth>60)fail('INVALID_MANIFEST');
  if(value===null||typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))return;
  if(!value||typeof value!=='object')fail('INVALID_MANIFEST');
  const p=Object.getPrototypeOf(value);if(!Array.isArray(value)&&p!==null&&Object.getPrototypeOf(p)!==null)fail('INVALID_MANIFEST');
  for(const k of Reflect.ownKeys(value)){if(Array.isArray(value)&&k==='length')continue;
   const d=Object.getOwnPropertyDescriptor(value,k);
   if(typeof k!=='string'||bad.has(k)||!d.enumerable||!own(d,'value'))fail('INVALID_MANIFEST');
   if(Array.isArray(value)&&(!/^(0|[1-9]\d*)$/.test(k)||Number(k)>=value.length))fail('INVALID_MANIFEST');
   check(d.value,depth+1);
  }
  if(Array.isArray(value))for(let i=0;i<value.length;i++)if(!own(value,i))fail('INVALID_MANIFEST');
 }
 const clone=v=>JSON.parse(JSON.stringify(v));
 function only(value,required,optional=[]){if(!object(value)||Object.keys(value).some(k=>![...required,...optional].includes(k))||required.some(k=>!own(value,k)))fail('INVALID_MANIFEST');}
 function safePacket(v){check(v);const todo=[v];while(todo.length){const x=todo.pop();for(const [k,val]of Object.entries(x)){if(secrets.has(k))fail('PRIVATE_CONNECTION_FIELD');if(val&&typeof val==='object')todo.push(val);}}}
 function checkOriginalExcel(packet){
  safePacket(packet);only(packet,['app','version','name','size','sha256','base64'],['exportFile','displayCuts']);
  if(packet.app!=='utacheck-original-excel'||packet.version!==1)fail('INVALID_OPERATION');
  const file=(value,extension)=>{
   if(typeof value.name!=='string'||!value.name||value.name.length>1000||/[\\/\x00-\x1f\x7f]/.test(value.name)||!extension.test(value.name)
    ||!Number.isSafeInteger(value.size)||value.size<1||value.size>16*1024*1024||!/^[a-f0-9]{64}$/.test(value.sha256||'')
    ||typeof value.base64!=='string'||value.base64.length!==Math.ceil(value.size/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(value.base64))fail('INVALID_OPERATION');
   const padding=(3-value.size%3)%3,alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
   if((value.base64.match(/=*$/)?.[0].length||0)!==padding||padding&&(alphabet.indexOf(value.base64.at(-padding-1))&((1<<(padding*2))-1)))fail('INVALID_OPERATION');
  };
  file(packet,/\.(xlsx|xls|xlsb)$/i);
  if(own(packet,'exportFile')){only(packet.exportFile,['name','size','sha256','base64']);if(!/\.(xls|xlsb)$/i.test(packet.name))fail('INVALID_OPERATION');file(packet.exportFile,/\.xlsx$/i);}
  if(own(packet,'displayCuts')){
   if(!Array.isArray(packet.displayCuts)||!packet.displayCuts.length||packet.displayCuts.length>20)fail('INVALID_OPERATION');
   for(const range of packet.displayCuts){
    only(range,['sheetName','fromCell','toCell','fromText','toText','fromSinger','toSinger']);
    if(Object.values(range).some(v=>typeof v!=='string'||!v.trim()||v.length>4000)||![range.fromCell,range.toCell].every(v=>/^[A-Z]{1,3}[1-9]\d{0,6}$/.test(v)))fail('INVALID_OPERATION');
   }
  }
  return packet;
 }
 async function digest(value,cryptoProvider=root.crypto){const result=await cryptoProvider.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));return [...new Uint8Array(result)].map(x=>x.toString(16).padStart(2,'0')).join('');}
 async function validate(input,owner,cryptoProvider=root.crypto){
  check(input);only(input,['app','version','owner','revision','createdAt','operations']);
  if(input.app!=='utacheck-private-preparation'||input.version!==1||input.owner!==owner||!id(input.revision)||typeof input.createdAt!=='string'||!Number.isFinite(Date.parse(input.createdAt))||!Array.isArray(input.operations)||input.operations.length>100)fail('INVALID_MANIFEST');
  if(new TextEncoder().encode(JSON.stringify(input)).byteLength>20*1024*1024)fail('MANIFEST_TOO_LARGE');
  const manifest=clone(input),seen=new Set();
  for(const op of manifest.operations){
   only(op,['id','type','sha256','packet']);
   if(!id(op.id)||seen.has(op.id)||!['recording-song','recording-schedule','recording-addition','recording-update','live-addition','live-update','material-update','original-excel'].includes(op.type)||!/^[a-f0-9]{64}$/.test(op.sha256))fail('INVALID_OPERATION');
   seen.add(op.id);safePacket(op.packet);if(await digest(op.packet,cryptoProvider)!==op.sha256)fail('HASH_MISMATCH');
   if(op.type==='original-excel')checkOriginalExcel(op.packet);
  }
  return manifest;
 }
 // Group-targeted sets use the same destination as shows created in the editor.
 function publicationRequested(operation){
  const target=operation.packet.target;
  // The owner explicitly released this existing immutable set. Other older
  // packets omitted publication intent and keep their original private scope.
  const released=operation.id==='live-ocha-shigacolle-20261205-v1'
   &&operation.sha256==='4d93a297b05e47fa60c7c2671572614d8aeaafd39f47b232821128a4c13d4468';
  return target.publish===true||!own(target,'publish')&&released;
 }
 function publishesLiveShows(group){
  return !group.nopub&&!group.recordingOnly&&String(group.name||'').normalize('NFKC').replace(/\s/g,'')!=='配信しない';
 }
 function existingLiveGroup(current,groupName,adapters){
  const groups=current.groups||[],shows=current.shows||[],songs=current.songs||[];
  const names=groups.filter(g=>g.id&&(groupName==='ハロコン'?g.name:adapters.groupDisplayName?adapters.groupDisplayName(g):g.name)===groupName);
  const showsById=new Map(shows.map(sw=>[sw.id,sw]));
  if(showsById.size!==shows.length)return null;
  const evidence=new Map(names.map(group=>[group.id,new Set()])),boundLiveGroups=new Set();
  for(const song of songs){
   const sw=showsById.get(song.showId);
   if(!sw||sw.hidden||sw.recoverySource==='original-workbooks'||song.hidden||song.recoveredFromOriginalExcel)continue;
   // Never infer a LIVE registration from REC rows, an unrelated imported song,
   // or a mixed show's folder/name. Require an explicit, consistent binding.
   const bindings=sw.deliveryMode==='song'?[song.groupId,song.deliveryGroupId]
    :[sw.groupId,sw.deliveryGroupId,song.groupId,song.deliveryGroupId];
   const explicit=new Set(bindings.filter(Boolean));
   if(explicit.size!==1)continue;
   const groupId=[...explicit][0],scoped=evidence.get(groupId);
   if(!scoped)continue;
   boundLiveGroups.add(groupId);
   // A restored roster can omit people who still have assignments in this song.
   const collect=ids=>{if(Array.isArray(ids))for(const memberId of ids)scoped.add(memberId);};
   collect(song.roster);
   for(const ids of Object.values(song.blocks||{}))collect(ids);
   for(const line of song.lines||[]){collect(line?.parts);collect(line?.main);collect(line?.extra);}
  }
  const withPeople=names.filter(g=>evidence.get(g.id)?.size);
  // An explicitly named, unique LIVE group can receive its first populated roster.
  // A REC-only registration with the same display name is never a fallback.
  const recordingGroups=new Set([...(current.rsongs||[]).map(song=>song.groupId),
   ...Object.values(current.recordingUpdateHeads||{}).map(head=>head?.groupId)]);
  const withSongs=names.filter(g=>boundLiveGroups.has(g.id));
  const candidates=withPeople.length?withPeople:withSongs.length?withSongs:names.filter(g=>!g.recordingOnly&&!recordingGroups.has(g.id));
  if(candidates.length!==1||groups.filter(g=>g.id===candidates[0].id).length!==1)return null;
  const group=candidates[0];return {group,scoped:evidence.get(group.id)};
 }
 // Only an unambiguous sole performing artist in the source credit authorizes
 // this default. Never infer from a title, a member, or a partial match.
 function concertDestination(state,credit){
  const text=String(credit||'').normalize('NFKC').split('/');
  if(text.length>2)return '';
  const key=value=>String(value||'').normalize('NFKC').replace(/\s/g,'').toLowerCase().replace(/^ロージ-クロニクル$/,'ロージークロニクル');
  const artist=key(text.at(-1).split(/作詞|作曲|編曲/)[0]);
  if(!['ochanorma','ロージークロニクル'].includes(artist))return '';
  const matches=(state.groups||[]).filter(g=>key(g.name)===artist&&g.id&&g.gistId&&!g.hidden&&!g.archived&&!g.archive&&publishesLiveShows(g));
  return matches.length===1&&state.groups.filter(g=>g.id===matches[0].id).length===1?matches[0].id:'';
 }
 function routeConcert(state,operation,sw,receipt){
  const packet=operation.packet;
  if(packet.target.publish===false||receipt.concertRouting||sw.archive||sw.archived||
    !state.groups?.some(g=>g.id===sw.groupId&&g.name==='ハロコン'&&!g.recordingOnly))return state;
  const originals=new Map(packet.songs.map(item=>[item.id,item]));
  let routed=false;
  const songs=state.songs.map(so=>{
   if(so.showId!==sw.id||so.groupId!==sw.groupId||so.nopub||so.hidden||so.archive||so.archived||so.recoveredFromOriginalExcel||
      own(so,'memberDeliveryOverride')||own(so,'deliveryGroupId'))return so;
   const item=originals.get(so.id);
   if(!item||item.originalSha256!==so.preparedOriginalSha256||so.title!==(item.parsed?.title||item.title)||
     (item.parsed&&so.credit!==item.parsed.credit))return so;
   const id=concertDestination(state,so.credit);
   if(!id)return so;
   routed=true;
   return {...so,groupId:id,deliveryGroupId:id,memberDeliveryOverride:true};
  });
  if(!routed)return state;
  return {...state,songs,shows:state.shows.map(x=>x===sw?{...sw,deliveryMode:'song'}:x),
   privatePreparations:{...state.privatePreparations,[operation.id]:{...receipt,showId:sw.id,concertRouting:true}}};
 }
 // A validated v2 packet plus its original receipt identifies the old importer flag.
 // Native show-level opt-outs use numeric 1. Song-level opt-outs stay on the songs.
 function repairLiveShowDelivery(state,operation,adapters={}){
  if(operation?.type!=='live-addition'||operation.packet?.app!=='utacheck-live-addition'||operation.packet.version!==2)return state;
  const receipt=state.privatePreparations?.[operation.id],{show,target,songs}=operation.packet;
  if(!receipt||receipt.type!==operation.type||receipt.sha256!==operation.sha256||!show?.id||!target||!songs?.length)return state;
  const matches=(state.shows||[]).filter(sw=>sw.id===show.id),sw=matches[0];
  if(matches.length!==1||sw.nopub!==true||sw.hidden||sw.recoverySource||sw.recoveredSourceShowId||sw.deliveryMode
   ||own(sw,'deliveryGroupId')&&sw.deliveryGroupId!==sw.groupId)return state;
  if(target.groupName==='ハロコン')return routeConcert(state,operation,sw,receipt);
  if(!publicationRequested(operation))return state;
  const group=existingLiveGroup(state,target.groupName,adapters)?.group;
  if(!group||group.id!==sw.groupId||!publishesLiveShows(group))return state;
  const owned=(state.songs||[]).filter(song=>song.showId===sw.id);
  if(!owned.length||owned.some(song=>song.groupId!==group.id||song.recoveredFromOriginalExcel
   ||song.deliveryGroupId&&song.deliveryGroupId!==group.id))return state;
  const originals=new Map(songs.map(item=>[item.id,item]));
  const matching=owned.filter(song=>originals.has(song.id));
  if(!matching.length||matching.some(song=>originals.get(song.id).originalSha256&&song.preparedOriginalSha256!==originals.get(song.id).originalSha256))return state;
  const nextShow={...sw};delete nextShow.nopub;
  return {...state,shows:state.shows.map(item=>item===sw?nextShow:item)};
 }
 function mergeExistingLiveShow(current,operation,adapters){
  const packet=operation.packet;
  safePacket(packet);
  only(packet,['app','version','target','show','songs']);
  only(packet.target,['groupName','memberNames'],['publish']);only(packet.show,['id','name','date','ts'],['folder','folderFromShowId']);
  const named=value=>typeof value==='string'&&value.length>0&&value.length<=400&&value===value.trim()&&!/[\x00-\x1f\x7f]/.test(value);
  const {groupName,memberNames}=packet.target,show=packet.show;
  if(packet.app!=='utacheck-live-addition'||packet.version!==2||!named(groupName)||!Array.isArray(memberNames)
   ||own(packet.target,'publish')&&typeof packet.target.publish!=='boolean'
   ||!memberNames.length||memberNames.length>200||!memberNames.every(named)||new Set(memberNames).size!==memberNames.length
   ||!id(show.id)||!named(show.name)||typeof show.date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(show.date)
   ||!Number.isFinite(Date.parse(show.date+'T00:00:00Z'))||new Date(show.date+'T00:00:00Z').toISOString().slice(0,10)!==show.date
   ||!Number.isSafeInteger(show.ts)||show.ts<0||!Array.isArray(packet.songs)||!packet.songs.length||packet.songs.length>300)fail('INVALID_OPERATION');
  if(typeof adapters.buildSong!=='function')fail('LIVE_BUILD_UNSUPPORTED');

  const existing=existingLiveGroup(current,groupName,adapters);
  if(!existing)fail('ADDITION_CONFLICT');
  const {group,scoped}=existing,newMembers=[],resolved=new Map();
  const shows=current.shows||[],songs=current.songs||[],members=current.members||[];
  const scopedMembers=members.filter(m=>scoped.has(m.id)||m.preparedLiveGroupId===group.id);
  const memberIdCounts=new Map();
  for(const member of members)memberIdCounts.set(member.id,(memberIdCounts.get(member.id)||0)+1);
  const artistKey=value=>value.normalize('NFKC').replace(/\s/g,'').toLowerCase();
  const ocha=artistKey(groupName)==='ochanorma';
  const spellingKey=name=>{
   if(typeof name!=='string')return '';
   const normalized=name.normalize('NFKC'),qualifier=normalized.match(/\(([^()]*)\)\s*$/);
   if(qualifier&&artistKey(qualifier[1])!==artistKey(groupName))return normalized.replace(/\s/g,'');
   const key=adapters.memberNameKey?adapters.memberNameKey(name):normalized.replace(/﨑/g,'崎').replace(/\s/g,'');
   if(ocha&&/^[斉齊斎齋]藤$/.test(key))return '斉藤';
   if(ocha&&key==='廣本')return '広本';
   return key;
  };
  const declared=new Map();
  for(const name of memberNames){
   const key=spellingKey(name);
   if(!declared.has(key))declared.set(key,name);
   else if(declared.get(key)!==name)declared.set(key,null);
  }
  const sourceMember=name=>{
   if(!named(name))fail('INVALID_OPERATION');
   const key=spellingKey(name);
   const formal=ocha&&key==='西崎'?'西﨑':ocha&&['斉藤','広本'].includes(key)?key:declared.get(key)||name;
   if(resolved.has(formal))return resolved.get(formal);
   // An unambiguous exact saved name wins over alternate kanji in old shows.
   // Never choose the first of several existing IDs for the same singer.
   const exact=scopedMembers.filter(member=>member.name===formal);
   const matches=exact.length?exact:scopedMembers.filter(member=>spellingKey(member.name)===key);
   const match=matches.length===1?matches[0]:null;
   // Existing local IDs can contain Unicode. Check the native state format.
   let member=match&&typeof match.id==='string'&&match.id&&!/[|\x00-\x1f]/.test(match.id)&&memberIdCounts.get(match.id)===1?match:null;
   if(!member){
    // Stable for the group and source name across retries and subsequent shows.
    // If an unrelated record already owns the ID, leave it intact.
    let hash=2166136261;
    const identity=JSON.stringify([group.id,formal]);
    for(let i=0;i<identity.length;i++)hash=Math.imul(hash^identity.charCodeAt(i),16777619);
    const stem='live-member-'+(hash>>>0).toString(36);
    let suffix=0,localId=stem;
    while(memberIdCounts.has(localId)){
     const previous=members.find(m=>m.id===localId&&m.preparedLiveGroupId===group.id&&m.name===formal);
     if(previous&&memberIdCounts.get(localId)===1){member=previous;break;}
     localId=stem+'-'+(++suffix);
    }
    if(!member){
     member={id:localId,name:formal,preparedLiveGroupId:group.id};
     newMembers.push(member);memberIdCounts.set(localId,1);scopedMembers.push(member);
    }
   }
   resolved.set(formal,member);
   return member;
  };

  // Resolve the owner's current folder once, on first receipt only.
  const {folderFromShowId,...incoming}=show;
  const validFolder=name=>named(name)&&!(name in Object.prototype);
  if(own(show,'folderFromShowId')){
   if(!id(folderFromShowId)||own(show,'folder'))fail('INVALID_OPERATION');
   const matches=shows.filter(sw=>sw.id===folderFromShowId);
   const anchor=matches[0];
   if(matches.length!==1||anchor.groupId!==group.id||anchor.hidden||anchor.archived||anchor.archive
    ||!validFolder(anchor.folder))fail('ADDITION_CONFLICT');
   incoming.folder=anchor.folder;
  }else if(own(show,'folder')){
   if(!validFolder(show.folder))fail('INVALID_OPERATION');
   const key=show.folder.normalize('NFC');
   const names=new Set([...shows.map(sw=>sw.folder),...Object.keys(current.folders||{})]
    .filter(name=>typeof name==='string'&&name.normalize('NFC')===key));
   if(names.size>1)fail('ADDITION_CONFLICT');
   incoming.folder=[...names][0]||key;
  }
  const usedIds=new Set([...shows,...songs,...(current.rsongs||[])].map(item=>item.id));
  for(const entry of current.trash||[])for(const item of [...(entry.shows||[]),...(entry.songs||[])])usedIds.add(item.id);
  if(usedIds.has(show.id))fail('ADDITION_CONFLICT');
  usedIds.add(show.id);
  const boundShows=new Set(songs.filter(song=>song.groupId===group.id||song.deliveryGroupId===group.id).map(song=>song.showId));
  if(shows.some(sw=>(sw.groupId===group.id||sw.deliveryGroupId===group.id||boundShows.has(sw.id))
   &&String(sw.name||'').trim().normalize('NFC')===show.name.normalize('NFC')&&(!sw.date||sw.date===show.date)))fail('ADDITION_CONFLICT');

  for(const item of packet.songs){
   if(!object(item))fail('INVALID_MANIFEST');
   if(own(item,'parsed'))only(item,['id','parsed'],['originalSha256']);
   else{only(item,['id','title','originalSha256']);if(!named(item.title))fail('INVALID_OPERATION');}
   if(own(item,'originalSha256')&&(typeof item.originalSha256!=='string'||!/^[a-f0-9]{64}$/.test(item.originalSha256)))fail('INVALID_OPERATION');
   if(!id(item.id)||usedIds.has(item.id))fail('ADDITION_CONFLICT');
   usedIds.add(item.id);
  }
  const added=packet.songs.map(item=>{
   let p=item.parsed;
   if(!own(item,'parsed')){
    const original=adapters.preparedLiveSongs?.get(item.id);
    if(!original||original.sha256!==item.originalSha256||!object(original.parsed))fail('LIVE_ORIGINAL_NOT_PREPARED');
    p={...original.parsed,title:item.title};
   }
   only(p,['title','lines'],['credit','order','groups','groupCells','groupRows','sheetName','micSheet','micMap','cutRows']);
   const cell=value=>typeof value==='string'&&/^(?:[A-Z]{0,3}[1-9]\d{0,6})?$/.test(value);
   if(!named(p.title)||!Array.isArray(p.lines)||!p.lines.length||p.lines.length>5000
    ||own(p,'credit')&&(typeof p.credit!=='string'||p.credit.length>12000)
    ||own(p,'sheetName')&&(typeof p.sheetName!=='string'||!p.sheetName.trim()||p.sheetName.length>400||/[\x00-\x1f\x7f]/.test(p.sheetName))||own(p,'micSheet')&&p.micSheet!==''
    ||own(p,'micMap')&&p.micMap!==null&&(!object(p.micMap)||Object.keys(p.micMap).length)
    ||own(p,'cutRows')&&(!Number.isSafeInteger(p.cutRows)||p.cutRows<0||p.cutRows>5000)
    ||own(p,'order')&&(!Array.isArray(p.order)||p.order.length>200||!p.order.every(named)))fail('INVALID_OPERATION');
   if(own(p,'groups')&&(!object(p.groups)||Object.keys(p.groups).length>200
    ||Object.entries(p.groups).some(([name,people])=>!named(name)||Object.prototype.hasOwnProperty.call(Object.prototype,name)
     ||!Array.isArray(people)||!people.length||people.length>200||!people.every(named))))fail('INVALID_OPERATION');
   if(own(p,'groupCells')&&(!object(p.groupCells)||Object.entries(p.groupCells).some(([name,addr])=>!own(p.groups||{},name)||!cell(addr))))fail('INVALID_OPERATION');
   if(own(p,'groupRows')){
    if(!Array.isArray(p.groupRows)||p.groupRows.length>5000)fail('INVALID_OPERATION');
    for(const row of p.groupRows){only(row,['b','ncell','lcell']);if(typeof row.b!=='string'||!own(p.groups||{},row.b)||!cell(row.ncell)||!cell(row.lcell))fail('INVALID_OPERATION');}
   }
   if(!p.lines.every(row=>Array.isArray(row)&&row.length>=2&&row.length<=9
    &&row.every(value=>typeof value==='string'&&value.length<=16000)
    &&[2,3,5].every(index=>row.length<=index||cell(row[index]))
    &&(row.length<9||['','blank','cut'].includes(row[8])))
    ||!p.lines.some(row=>row[1].trim()))fail('INVALID_OPERATION');
   // Use the native import with an isolated member lookup. This retains Excel
   // cells, block boundaries, continuation rows and the native song signature.
   const spellings=new Map();
   const addMember=name=>{
    const member=sourceMember(name);
    if(item.originalSha256)spellings.set(name,member);
    return member;
   };
   const built=adapters.buildSong(p,{addMember,uid:()=>item.id});
   if(!built||built.id!==item.id||built.lines?.length!==p.lines.length)fail('INVALID_OPERATION');
   const originalMembers=[...spellings].map(([name,member])=>[member.id,member.name,name]);
   return {...built,groupId:group.id,showId:show.id,take:1,...(item.originalSha256?{preparedOriginalSha256:item.originalSha256}:{}),
    ...(originalMembers.length?{preparedWorkbookMembers:originalMembers}:{})};
  });
  return {state:{...current,members:newMembers.length?members.concat(newMembers):members,
   shows:[...shows,{...incoming,groupId:group.id,...(groupName!=='ハロコン'&&publicationRequested(operation)&&publishesLiveShows(group)?{}:{nopub:true})}],songs:[...songs,...added]},shows:1,songs:added.length};
 }
 function mergeLive(current,packet){
  only(packet,['app','version','group','show','members','songs'],['source']);
  if(packet.app!=='utacheck-live-addition'||packet.version!==1)fail('INVALID_OPERATION');
  only(packet.group,['id','name','nopub']);only(packet.show,['id','name'],['date','ts','folder']);
  if(!id(packet.group.id)||typeof packet.group.name!=='string'||!packet.group.name.trim()||packet.group.nopub!==true||!id(packet.show.id)||typeof packet.show.name!=='string'||!packet.show.name.trim())fail('INVALID_OPERATION');
  if(own(packet.show,'date')){const date=packet.show.date;if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)fail('INVALID_OPERATION');}
  if(own(packet.show,'ts')&&(!Number.isSafeInteger(packet.show.ts)||packet.show.ts<0))fail('INVALID_OPERATION');
  if(own(packet.show,'folder')&&typeof packet.show.folder!=='string')fail('INVALID_OPERATION');
  if(!Array.isArray(packet.members)||!Array.isArray(packet.songs)||!packet.songs.length||packet.songs.length>300)fail('INVALID_OPERATION');
  const next={...current},groups=current.groups||[],shows=current.shows||[],songs=current.songs||[],members=current.members||[];
  if(groups.some(x=>x.id===packet.group.id)||shows.some(x=>x.id===packet.show.id))fail('ADDITION_CONFLICT');
  const newIds=new Set(),map=new Map(),newMembers=[];
  for(const m of packet.members){only(m,['id','name']);if(!id(m.id)||typeof m.name!=='string'||!m.name.trim()||newIds.has(m.id))fail('INVALID_OPERATION');newIds.add(m.id);
   // New private groups keep their explicit IDs; never merge people by surname.
   if(members.some(x=>x.id===m.id))fail('ADDITION_CONFLICT');map.set(m.id,m.id);newMembers.push(clone(m));
  }
  const refs=v=>{if(!Array.isArray(v)||v.some(x=>typeof x!=='string'||!map.has(x)))fail('UNKNOWN_MEMBER');return v.slice();};
  const added=[],songIds=new Set();
  for(const song of packet.songs){
   only(song,['id','title','lines','roster'],['credit','blocks','take']);
   if(!id(song.id)||typeof song.title!=='string'||!song.title.trim()||songIds.has(song.id)||songs.some(x=>x.id===song.id)||(current.rsongs||[]).some(x=>x.id===song.id)||!Array.isArray(song.lines)||!song.lines.length||song.lines.length>5000)fail('ADDITION_CONFLICT');
   songIds.add(song.id);if(own(song,'take')&&(!Number.isSafeInteger(song.take)||song.take<1))fail('INVALID_OPERATION');
   const out={...clone(song),groupId:packet.group.id,showId:packet.show.id,take:song.take||1};out.roster=refs(song.roster);
   out.blocks={};for(const [k,v]of Object.entries(song.blocks||{})){if(!k||bad.has(k))fail('INVALID_OPERATION');out.blocks[k]=refs(v);}
   out.lines=song.lines.map(line=>{only(line,['t','parts'],['sec','label','main','extra','cut','gap','cont','tag']);if(typeof line.t!=='string')fail('INVALID_OPERATION');const l=clone(line);l.parts=refs(line.parts);for(const k of ['main','extra'])if(own(l,k))l[k]=refs(l[k]);return l;});added.push(out);
  }
  next.groups=[...groups,clone(packet.group)];next.shows=[...shows,{...clone(packet.show),groupId:packet.group.id,nopub:true}];next.songs=[...songs,...added];next.members=[...members,...newMembers];
  return {state:next,songs:added.length,shows:1};
 }
 // Existing LIVE material has numeric line addresses, not durable lyric IDs.
 // Permit explicit permutations and same-index text corrections only. Check the
 // complete prior material before building a new state; never remap annotations.
 function mergeLiveUpdate(current,packet){
  if(!object(packet))fail('INVALID_MANIFEST');
  safePacket(packet);only(packet,['app','version','groupId','showId'],['order','songs','source']);
  if(packet.app!=='utacheck-live-update'||packet.version!==1||!id(packet.groupId)||!id(packet.showId)
   ||!own(packet,'order')&&!own(packet,'songs'))fail('INVALID_OPERATION');
  const rows=key=>{const value=current[key]===undefined?[]:current[key];if(!Array.isArray(value))fail('LIVE_IDENTITY_CONFLICT');return value;};
  const groups=rows('groups'),shows=rows('shows'),songs=rows('songs'),rsongs=rows('rsongs');
  const unique=(list,target)=>{const hits=list.filter(x=>x?.id===target);if(hits.length!==1)fail('LIVE_IDENTITY_CONFLICT');return hits[0];};
  const group=unique(groups,packet.groupId),show=unique(shows,packet.showId);
  if(![true,1].includes(group.nopub)||![true,1].includes(show.nopub))fail('LIVE_NOT_PRIVATE');
  if(show.groupId!==group.id)fail('LIVE_MEMBERSHIP_CONFLICT');
  const inShow=songs.filter(song=>song?.showId===show.id);
  if(!inShow.length)fail('LIVE_IDENTITY_CONFLICT');
  for(const song of inShow){
   if(!id(song.id)||unique(songs,song.id)!==song||rsongs.some(x=>x?.id===song.id))fail('LIVE_IDENTITY_CONFLICT');
   if(song.groupId!==group.id)fail('LIVE_MEMBERSHIP_CONFLICT');
  }
  const ids=inShow.map(song=>song.id),same=(a,b)=>{
   if(a===b)return true;
   if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
   const ak=Object.keys(a),bk=Object.keys(b);
   return ak.length===bk.length&&ak.every(k=>own(b,k)&&same(a[k],b[k]));
  };
  let order=ids;
  if(own(packet,'order')){
   only(packet.order,['before','after']);
   const {before,after}=packet.order;
   for(const value of [before,after])if(!Array.isArray(value)||value.length!==ids.length||value.some(x=>!id(x))||new Set(value).size!==value.length)fail('INVALID_OPERATION');
   if(!same(before,ids))fail('LIVE_BEFORE_CONFLICT');
   if(after.some(value=>!ids.includes(value)))fail('LIVE_MEMBERSHIP_CONFLICT');
   order=after;
  }
  const patches=own(packet,'songs')?packet.songs:[];
  if(!Array.isArray(patches)||own(packet,'songs')&&!patches.length||patches.length>300)fail('INVALID_OPERATION');
  const seen=new Set(),prepared=new Map();
  for(const patch of patches){
   only(patch,['id','expectedTitle','beforeLines','afterText']);
   if(!id(patch.id)||seen.has(patch.id)||typeof patch.expectedTitle!=='string'||!patch.expectedTitle.trim()
    ||!Array.isArray(patch.beforeLines)||!patch.beforeLines.length||patch.beforeLines.length>5000
    ||!Array.isArray(patch.afterText)||patch.afterText.length!==patch.beforeLines.length||patch.afterText.some(t=>typeof t!=='string'))fail('INVALID_OPERATION');
   seen.add(patch.id);
   const song=unique(songs,patch.id);
   if(song.groupId!==group.id||song.showId!==show.id||!ids.includes(song.id))fail('LIVE_MEMBERSHIP_CONFLICT');
   if(song.title!==patch.expectedTitle||!same(song.lines,patch.beforeLines))fail('LIVE_BEFORE_CONFLICT');
   const members=rows('members'),refs=value=>{
    if(!Array.isArray(value)||value.some(mid=>!id(mid)||members.filter(m=>m?.id===mid).length!==1))fail('LIVE_IDENTITY_CONFLICT');
   };
   if(own(song,'roster'))refs(song.roster);
   if(own(song,'blocks')){if(!object(song.blocks))fail('LIVE_IDENTITY_CONFLICT');Object.values(song.blocks).forEach(refs);}
   const changed=new Set();
   patch.beforeLines.forEach((line,i)=>{
    if(!object(line)||typeof line.t!=='string')fail('INVALID_OPERATION');refs(line.parts);
    for(const key of ['main','extra'])if(own(line,key))refs(line[key]);
    if(line.t!==patch.afterText[i]){if(line.gap)fail('INVALID_OPERATION');changed.add(i);}
   });
   if(!changed.size)continue;
   for(const note of [...rows('notes'),...rows('pubNotes')]){
    if(note?.songId!==song.id)continue;
    const start=note.lineIdx,end=note.lineEnd==null?start:note.lineEnd;
    if(note.showId!==show.id||!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<start||end>=song.lines.length
     ||[...changed].some(i=>i>=start&&i<=end))fail('LIVE_ANNOTATION_CONFLICT');
   }
   // Handwriting uses pixel positions, so even an unannotated text correction
   // can move a later stroke. Keep the entire song unchanged in that case.
   const draws=current.draws===undefined?{}:current.draws;
   if(!object(draws))fail('LIVE_ANNOTATION_CONFLICT');
   for(const [key,value]of Object.entries(draws))if(key.split('|')[1]===song.id&&(!Array.isArray(value)||value.length))fail('LIVE_ANNOTATION_CONFLICT');
   const lines=song.lines.map((line,i)=>changed.has(i)?{...line,t:patch.afterText[i]}:line);
   // Match app.js songSig exactly so cached previous-song matching stays valid.
   const body=lines.map(line=>line.gap?'':(line.parts||[]).join(',')+'\u0001'+(line.t||'')).join('\u0002');
   let sig=0;for(let i=0;i<body.length;i++)sig=(sig*31+body.charCodeAt(i))|0;
   prepared.set(song.id,{...song,lines,sig});
  }
  const byId=new Map(inShow.map(song=>[song.id,prepared.get(song.id)||song]));let index=0;
  const nextSongs=songs.map(song=>song?.showId===show.id?byId.get(order[index++]):song);
  return {state:{...current,songs:nextSongs},songs:prepared.size,orderChanged:!same(order,ids)};
 }
 function mergeMaterialUpdate(current,packet){
  safePacket(packet);only(packet,['app','version','scope','groupId','songId','expectedTitle','beforeLines','afterLines','source'],['showId']);
  if(packet.app!=='utacheck-material-update'||packet.version!==1||!['live','recording'].includes(packet.scope)||!id(packet.groupId)||!id(packet.songId))fail('INVALID_OPERATION');
  only(packet.source,['revision','files']);
  if(typeof packet.source.revision!=='string'||!packet.source.revision.trim()||!Array.isArray(packet.source.files)||!packet.source.files.length)fail('SOURCE_REQUIRED');
  for(const f of packet.source.files){only(f,['name','sha256']);if(typeof f.name!=='string'||!f.name.trim()||!/^[a-f0-9]{64}$/.test(f.sha256))fail('SOURCE_REQUIRED');}
  const groups=current.groups||[],members=current.members||[],key=packet.scope==='live'?'songs':'rsongs',list=current[key]||[];
  const hits=list.filter(song=>song.id===packet.songId),group=groups.filter(g=>g.id===packet.groupId);
  if(hits.length!==1||group.length!==1||!([true,1].includes(group[0].nopub)||String(group[0].name||'').normalize('NFKC').replace(/\s/g,'')==='配信しない'))fail('MATERIAL_IDENTITY_CONFLICT');
  const song=hits[0],same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  if(song.groupId!==packet.groupId||song.title!==packet.expectedTitle||!same(song.lines,packet.beforeLines))fail('MATERIAL_BEFORE_CONFLICT');
  if(packet.scope==='live'){
   const shows=(current.shows||[]).filter(sw=>sw.id===packet.showId);
   if(shows.length!==1||shows[0].groupId!==packet.groupId||![true,1].includes(shows[0].nopub)||song.showId!==packet.showId)fail('MATERIAL_NOT_PRIVATE');
  }else if(own(packet,'showId'))fail('INVALID_OPERATION');
  if(!Array.isArray(packet.afterLines)||!packet.afterLines.length||packet.afterLines.length!==song.lines.length)fail('MATERIAL_LINE_IDENTITY_CONFLICT');
  const roster=new Set(song.roster||song.lines.flatMap(line=>line.parts||[]));
  const editable=new Set(['t','parts','main','extra','label','labelRaw','raw','extraRaw']);
  const changed=[];
  packet.afterLines.forEach((line,i)=>{
   const before=song.lines[i];if(!object(line)||typeof line.t!=='string'||!same(line.id,before.id)||before.gap&&line.t!==before.t)fail('MATERIAL_LINE_IDENTITY_CONFLICT');
   for(const k of new Set([...Object.keys(before),...Object.keys(line)]))if(!editable.has(k)&&!same(before[k],line[k]))fail('MATERIAL_LINE_IDENTITY_CONFLICT');
   for(const k of ['parts','main','extra'])if(own(line,k)&&(!Array.isArray(line[k])||line[k].some(mid=>members.filter(m=>m.id===mid).length!==1||!roster.has(mid))))fail('UNKNOWN_MEMBER');
   for(const k of ['label','labelRaw','raw','extraRaw'])if(own(line,k)&&typeof line[k]!=='string')fail('INVALID_OPERATION');
   if(!same(line,before))changed.push(i);
  });
  if(changed.length){
   for(const note of [...(current.notes||[]),...(current.pubNotes||[])])if(note.songId===song.id){
    const end=note.lineEnd==null?note.lineIdx:note.lineEnd;
    if(!Number.isInteger(note.lineIdx)||!Number.isInteger(end)||changed.some(i=>i>=note.lineIdx&&i<=end))fail('MATERIAL_ANNOTATION_CONFLICT');
   }
   for(const [name,value]of Object.entries(current.recs||{}))if(name.split('|').includes(song.id)||value?.songId===song.id)fail('MATERIAL_RECORDING_CONFLICT');
   for(const store of ['draws','subs','subsMan','gsubs'])for(const [name,value]of Object.entries(current[store]||{}))if(name.split('|').includes(song.id)&&JSON.stringify(value)!=='[]'&&JSON.stringify(value)!=='{}')fail('MATERIAL_ANNOTATION_CONFLICT');
  }
  const next={...song,lines:clone(packet.afterLines)};
  if(own(song,'sig'))delete next.sig;
  return {state:{...current,[key]:list.map(x=>x.id===song.id?next:x)},songs:changed.length?1:0};
 }
 function checkedRecording(packet,current){
  if(!packet||packet.app!=='utacheck-recording-addition'||packet.version!==1||!id(packet.group?.id)||typeof packet.group.name!=='string'||!packet.group.name.trim()||![true,1].includes(packet.group.nopub)
   ||!Array.isArray(packet.members)||packet.members.length>500||!Array.isArray(packet.roster)||packet.roster.some(x=>typeof x!=='string')
   ||!Array.isArray(packet.songs)||!packet.songs.length||packet.songs.length>300||!Array.isArray(packet.plan?.slots)||!packet.plan.slots.length||packet.plan.slots.length>500
   ||!Number.isInteger(packet.plan.year)||packet.plan.year<1900||packet.plan.year>9999||typeof packet.plan.timezone!=='string')fail('INVALID_OPERATION');
  try{new Intl.DateTimeFormat('en',{timeZone:packet.plan.timezone});}catch(_){fail('INVALID_OPERATION');}
  const mids=new Set(),songIds=new Set(),slotIds=new Set();
  for(const m of packet.members){if(!id(m.id)||mids.has(m.id)||typeof m.name!=='string'||!m.name.trim())fail('INVALID_OPERATION');mids.add(m.id);}
  for(const song of packet.songs){
   if(!id(song.id)||songIds.has(song.id)||typeof song.title!=='string'||!song.title.trim()||song.groupId!==packet.group.id||!Array.isArray(song.lines)||!song.lines.length||song.lines.length>5000
    ||song.lines.some(l=>!object(l)||typeof l.t!=='string'||!Array.isArray(l.parts)))fail('INVALID_OPERATION');
   if((current.songs||[]).some(x=>x.id===song.id))fail('ADDITION_CONFLICT');songIds.add(song.id);
  }
  for(const slot of packet.plan.slots){const date=slot.date,day=/^(\d{1,2})\/(\d{1,2})$/.exec(slot.day||'');
   if(!id(slot.id)||slotIds.has(slot.id)||typeof slot.name!=='string'||!slot.name.trim()||!['member','break'].includes(slot.kind)||typeof slot.place!=='string'
    ||typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date
    ||Number(date.slice(0,4))!==packet.plan.year||!day||Number(day[1])!==Number(date.slice(5,7))||Number(day[2])!==Number(date.slice(8,10))
    ||!Number.isInteger(slot.at)||slot.at<0||slot.at>=2880||!Number.isInteger(slot.min)||slot.min<=0||slot.min>1440||slot.at+slot.min>2880)fail('INVALID_OPERATION');slotIds.add(slot.id);
  }
 }
 function mergeRecordingSong(current,packet){
  safePacket(packet);only(packet,['app','version','group','song','source']);
  if(packet.app!=='utacheck-recording-song'||packet.version!==1)fail('INVALID_OPERATION');
  only(packet.group,['id','name','nopub']);
  if(!id(packet.group.id)||packet.group.name!=='配信しない'||packet.group.nopub!==true)fail('INVALID_OPERATION');
  only(packet.song,['id','title','artist','credit','lines']);
  const so=packet.song;
  if(!id(so.id)||typeof so.title!=='string'||!so.title.trim()||typeof so.artist!=='string'||typeof so.credit!=='string'||!Array.isArray(so.lines)||!so.lines.length||so.lines.length>5000)fail('INVALID_OPERATION');
  for(const line of so.lines){only(line,['t','parts']);if(typeof line.t!=='string'||!Array.isArray(line.parts)||line.parts.length)fail('INVALID_OPERATION');}
  const groups=current.groups||[],matches=groups.filter(g=>g.name==='配信しない');
  if(matches.length>1||matches.length&&(!matches[0].nopub||matches[0].src||matches[0].gistId||matches[0].key))fail('ADDITION_CONFLICT');
  if((current.rsongs||[]).some(s=>s.id===so.id)||(current.songs||[]).some(s=>s.id===so.id))fail('ADDITION_CONFLICT');
  if(!matches.length&&groups.some(g=>g.id===packet.group.id))fail('ADDITION_CONFLICT');
  const group=matches[0]||clone(packet.group);
  const song={...clone(so),groupId:group.id,roster:[],blocks:{},source:clone(packet.source)};
  return {state:{...current,groups:matches.length?groups:[...groups,group],rsongs:[...(current.rsongs||[]),song]},songs:1,slots:0};
 }
 function superseded(state,operation,operations=[]){
  if(operation.type!=='recording-update'||state.privatePreparations?.[operation.id])return false;
  return operations.some(next=>{
   if(next.type!=='recording-update'||next.packet?.supersedes?.id!==operation.id||next.packet.supersedes.sha256!==operation.sha256||next.packet.sessionId!==operation.packet.sessionId||next.packet.revision!==operation.packet.revision)return false;
   const receipt=state.privatePreparations?.[next.id],head=state.recordingUpdateHeads?.[next.packet.sessionId];
   return !!receipt&&receipt.type===next.type&&receipt.sha256===next.sha256&&Number.isSafeInteger(head?.revision)&&head.revision>=next.packet.revision;
  });
 }
 function apply(current,operation,adapters={},now=Date.now()){
  const ledger=current.privatePreparations||{};if(!object(ledger))fail('INVALID_RECEIPTS');
  const receipt=own(ledger,operation.id)?ledger[operation.id]:null;
  if(receipt){
   if(receipt.sha256!==operation.sha256||receipt.type!==operation.type)fail('OPERATION_ID_REUSED');
   if(operation.type!=='original-excel'){
    const state=repairLiveShowDelivery(current,operation,adapters);
    return {state,status:state===current?'already-applied':'applied'};
   }
  }
  else if(own(ledger,operation.id))fail('OPERATION_ID_REUSED');
  for(const head of Object.values(current.recordingUpdateHeads||{})){
   const protectedSlots=new Set(head.snapshot?.slots?.map(s=>s.id)||[]),protectedSongs=new Set(head.snapshot?.songs?.map(s=>s.id)||[]);
   if(operation.type==='recording-schedule'&&[...(operation.packet.updates||[]),...(operation.packet.unconfirmed||[])].some(s=>protectedSlots.has(s.id))
    ||operation.type==='material-update'&&operation.packet.scope==='recording'&&protectedSongs.has(operation.packet.songId))fail('REC_UPDATE_LEGACY_VERSION');
  }
  let result;
  if(operation.type==='recording-song')result=mergeRecordingSong(current,operation.packet);
  else if(operation.type==='recording-schedule'){
   result=adapters.schedule(current,operation.packet);
   if(result.skipped?.length)fail('SCHEDULE_TARGET_MISSING');
  }else if(operation.type==='recording-addition'){
   checkedRecording(operation.packet,current);
   const packet=operation.packet,groups=(current.groups||[]).filter(g=>g.id===packet.group?.id);if(groups.length>1)fail('ADDITION_CONFLICT');const group=groups[0];
   const already=group&&group.nopub&&Array.isArray(packet.songs)&&packet.songs.length&&Array.isArray(packet.plan?.slots)&&packet.plan.slots.length
    &&packet.songs.every(so=>{const hits=(current.rsongs||[]).filter(x=>x.id===so.id);return hits.length===1&&hits[0].title===so.title&&hits[0].groupId===so.groupId&&Array.isArray(hits[0].lines)&&hits[0].lines.length===so.lines?.length&&hits[0].lines.every((l,i)=>l.t===so.lines[i].t);})
    &&packet.plan.slots.every(slot=>{const hits=(current.plan?.slots||[]).filter(x=>x.id===slot.id);return hits.length===1&&['name','date','day','kind','place'].every(k=>hits[0][k]===slot[k]);});
   if(group&&!already)fail('ADDITION_CONFLICT');
   result=already?{state:{...current},songs:0,slots:0}:adapters.recording(current,packet,{strictMemberIdentity:true});
   // This preparation is personal; all new recording groups must remain private.
   if(result.state.groups.slice((current.groups||[]).length).some(g=>!g.nopub||g.src||g.gistId||g.key))fail('PRIVATE_CONNECTION_FIELD');
  }else if(operation.type==='live-addition')result=operation.packet?.version===2?mergeExistingLiveShow(current,operation,adapters):mergeLive(current,operation.packet);
  else if(operation.type==='live-update')result=mergeLiveUpdate(current,operation.packet);
  else if(operation.type==='material-update')result=mergeMaterialUpdate(current,operation.packet);
  else if(operation.type==='recording-update'){
   if(typeof adapters.recordingUpdate!=='function')fail('REC_UPDATE_UNSUPPORTED');
   result=adapters.recordingUpdate(current,operation.packet,{operation,operations:adapters.operations||[]});
  }
  else if(operation.type==='original-excel'){
   checkOriginalExcel(operation.packet);
   if(typeof adapters.originalExcel!=='function')fail('ORIGINAL_EXCEL_NOT_PREPARED');
   result=adapters.originalExcel(current,operation.packet);
   if(!object(result)||!object(result.state)||!Number.isSafeInteger(result.linked)||result.linked<0
    ||result.stored!==(operation.packet.exportFile?2:1)||![0,1].includes(result.unmatched)||result.unmatched!==(result.linked===0?1:0)
    ||own(result,'targetSha256')&&(typeof result.targetSha256!=='string'||!/^[a-f0-9]{64}$/.test(result.targetSha256)))fail('INVALID_OPERATION');
   if(receipt&&(!result.targetSha256||result.targetSha256===receipt.targetSha256)&&(result.state===current||JSON.stringify(result.state)===JSON.stringify(current)))return {...result,state:current,status:'already-applied'};
  }
  else fail('INVALID_OPERATION');
  if(!result?.state||result.state===current&&!['recording-schedule','original-excel'].includes(operation.type))fail('INVALID_OPERATION');
  const counts=operation.type==='original-excel'?{linked:result.linked,stored:result.stored,unmatched:result.unmatched,...(result.targetSha256?{targetSha256:result.targetSha256}:{})}:{};
  const updatedReceipt=receipt?(operation.type==='original-excel'&&result.targetSha256&&result.targetSha256!==receipt.targetSha256?{...receipt,...counts}:receipt):{sha256:operation.sha256,type:operation.type,at:now,...counts,
    ...(operation.type==='live-addition'&&(operation.packet.version===1||operation.packet.target?.groupName==='ハロコン')?{showId:operation.packet.show.id}:{})};
  const state={...result.state,privatePreparations:{...ledger,[operation.id]:updatedReceipt}};
  return {...result,status:'applied',state:operation.packet?.target?.groupName==='ハロコン'?repairLiveShowDelivery(state,operation,adapters):state};
 }
 const api=Object.freeze({validate,apply,digest,superseded,concertDestination,repairLiveShowDelivery,checkOriginalExcel,mergeLive,mergeLiveUpdate,mergeMaterialUpdate,mergeRecordingSong});if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.PrivatePreparation=api;
})(typeof globalThis!=='undefined'?globalThis:this);

