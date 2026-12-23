/* Plan a bounded reconnection to existing delivery destinations. No I/O or credentials. */
(function(root){
  'use strict';
  const own=(value,key)=>Object.prototype.hasOwnProperty.call(value,key);
  const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
  const unsafe=new Set(['__proto__','prototype','constructor']);
  const privateFields=new Set(['creds','credentials','ghToken','token','apiKey','password','passphrase','secret','key',
    'bkKey','bkGistId','editPass','srcKey','srcGist','srcGroup','linkSrc','lastKey','gistId','recs','rsongs','rsongId',
    'staffMemos','draws','trash','plan','subLib','subsMan','assignmentEdits','pubNotes','songLib','xls','xlsAt','xlsSourceId','micSheet','micMap',
    'originalText','recoveredShowSources','recoveredFromOriginalExcel','archive','archived']);
  const HASH=/^[a-f0-9]{64}$/;
  const GIST=/^[a-f0-9]{32}$/;
  const MAX_DEPTH=128,MAX_NODES=1000000,MAX_STATE_NODES=2000000,MAX_STATE_BYTES=100*1024*1024,MAX_PUBLICATION_BYTES=20*1024*1024;
  const failures=new WeakSet();
  // Capture this engine's intrinsic formatting: WebKit uses multiline native bodies.
  const functionSource=Function.prototype.toString;
  const nativeObjectSource=functionSource.call(Object),nativeArraySource=functionSource.call(Array);
  const fail=(code,targetNumber)=>{const error=new Error(code);error.code=code;error.recoveryDeliveryCode=code;if(Number.isSafeInteger(targetNumber)&&targetNumber>0&&targetNumber<=100)error.targetNumber=targetNumber;failures.add(error);throw error;};
  const ident=value=>typeof value==='string'&&value.length>0&&value.length<=512&&!/[|\x00-\x1f]/.test(value)&&!unsafe.has(value);
  const name=value=>typeof value==='string'&&value.trim().length>0&&value.length<=4096&&!/[\x00-\x1f]/.test(value)&&!unsafe.has(value);
  const strings=value=>Array.isArray(value)&&value.every(item=>typeof item==='string');
  function plainPrototype(value){
    const proto=Object.getPrototypeOf(value);
    if(proto===null)return !Array.isArray(value);
    const descriptor=Object.getOwnPropertyDescriptor(proto,'constructor');
    if(!descriptor||!own(descriptor,'value')||typeof descriptor.value!=='function')return false;
    if(functionSource.call(descriptor.value)!==(Array.isArray(value)?nativeArraySource:nativeObjectSource))return false;
    const prototype=Object.getOwnPropertyDescriptor(descriptor.value,'prototype');
    return !!prototype&&own(prototype,'value')&&prototype.value===proto;
  }
  // Inspect descriptors first. No accessor, toJSON, or inherited hook is executed.
  function copy(value,mode='json',kind=''){
    let nodes=0;
    const ancestors=new Set();
    function visit(item,depth,path=[]){
      if(++nodes>(mode==='state'?MAX_STATE_NODES:MAX_NODES)||depth>MAX_DEPTH)fail('data-limit');
      if(item===undefined&&mode==='state')return undefined;
      if(item===undefined&&mode==='publication')return null;
      if(item===null||typeof item==='string'||typeof item==='boolean')return item;
      if(typeof item==='number'){if(!Number.isFinite(item))fail('unsafe-data');return item;}
      if(typeof item!=='object'||ancestors.has(item)||!plainPrototype(item))fail('unsafe-data');
      ancestors.add(item);
      const array=Array.isArray(item),out=array?[]:Object.getPrototypeOf(item)===null?Object.create(null):{};
      const keys=Reflect.ownKeys(item);
      if(array&&keys.length!==item.length+1)fail('unsafe-data');
      for(const key of keys){
        if(array&&key==='length')continue;
        if(typeof key!=='string'||unsafe.has(key))fail('unsafe-key');
        if(mode==='publication'&&privateFields.has(key)
          &&!(['micSheet','micMap'].includes(key)&&path.length===2&&path[0]==='lib'&&/^(0|[1-9]\d*)$/.test(path[1])))fail('publication-private-field');
        const descriptor=Object.getOwnPropertyDescriptor(item,key);
        if(!descriptor||!own(descriptor,'value')||!descriptor.enumerable)fail('unsafe-data');
        if(array&&(!/^(0|[1-9]\d*)$/.test(key)||Number(key)>=item.length))fail('unsafe-data');
        // publicationData intentionally leaves optional object fields undefined.
        // The actual JSON wire representation omits those fields.
        if(!array&&mode==='publication'&&descriptor.value===undefined)continue;
        out[key]=visit(descriptor.value,depth+1,path.concat(key));
      }
      ancestors.delete(item);return out;
    }
    return visit(value,0,kind==='library'?['lib','0']:[]);
  }
  function bytes(value,limit){if(new TextEncoder().encode(JSON.stringify(value)).byteLength>limit)fail('data-limit');}
  function only(value,allowed,code){if(!object(value)||Object.keys(value).some(key=>!allowed.includes(key)))fail(code);}
  function exact(value,allowed,code){only(value,allowed,code);if(allowed.some(key=>!own(value,key)))fail(code);}
  function ids(value,code){
    if(!Array.isArray(value)||!value.length||value.some(id=>!ident(id))||new Set(value).size!==value.length)fail(code);
    return new Set(value);
  }
  function source(src,gistId){
    // Matching the original string rejects ports, query strings, fragments,
    // escaped separators, revision URLs, and URL-normalized traversal.
    if(typeof src!=='string'||src.length>2048||!GIST.test(gistId))fail('destination-invalid');
    const match=src.match(/^https:\/\/gist\.githubusercontent\.com\/([A-Za-z0-9_-]+)\/([a-f0-9]{32})\/raw\/utacheck\.json$/);
    if(!match||match[2]!==gistId)fail('destination-invalid');
    return src;
  }
  function existingSourceId(value){
    if(typeof value!=='string'||!value)return '';
    // Collision detection is deliberately broader than target validation: an
    // old cache query, fragment, explicit port or pinned revision must not hide
    // another binding to the same Gist. Never use this normalization for I/O.
    try{
      const url=new URL(value);
      if(!['https:','http:'].includes(url.protocol)||url.hostname.toLowerCase()!=='gist.githubusercontent.com')return '';
      const parts=[];
      for(const part of decodeURIComponent(url.pathname).split('/')){
        if(!part||part==='.')continue;
        if(part==='..')parts.pop();else parts.push(part);
      }
      const path='/'+parts.join('/');
      const match=path.match(/^\/[A-Za-z0-9_-]+\/([a-f0-9]{32})\/raw\/(?:[a-f0-9]{40}\/)?utacheck\.json$/i);
      return match?match[1].toLowerCase():'';
    }catch(_){return '';}
  }
  function index(rows,claimed){
    if(!Array.isArray(rows))fail('state-invalid');
    const result=new Map();
    for(const row of rows){
      if(!object(row)||!ident(row.id))fail('state-identity');
      if(result.has(row.id)||claimed.has(row.id))fail('state-identity-collision');
      result.set(row.id,row);claimed.add(row.id);
    }
    return result;
  }
  const excluded=show=>!!show.hidden||show.recoverySource==='original-workbooks'||!!show.archive||!!show.archived;
  function implementationPlan(current,packet){
    const next=copy(current,'state'),input=copy(packet);
    if(!object(next))fail('state-invalid');
    bytes(next,MAX_STATE_BYTES);bytes(input,1024*1024);
    exact(input,['app','version','targets'],'packet-invalid');
    if(input.app==='utacheck-existing-delivery'&&input.version===1)fail('packet-version');
    if(input.app!=='utacheck-existing-delivery'||input.version!==2||!Array.isArray(input.targets)||!input.targets.length||input.targets.length>100)fail('packet-invalid');
    const claimed=new Set(),groups=index(next.groups,claimed),shows=index(next.shows,claimed),songs=index(next.songs,claimed);
    if(!object(next.recoveredShowSources))fail('source-receipt-missing');
    const showSongs=new Map();
    for(const song of songs.values()){
      if(!showSongs.has(song.showId))showSongs.set(song.showId,[]);
      showSongs.get(song.showId).push(song);
    }
    const ownership=show=>{
      if(show.groupId!=null&&show.groupId!=='')return groups.has(show.groupId)?show.groupId:'';
      const rows=showSongs.get(show.id)||[];
      const groupIds=new Set(rows.map(song=>song.groupId));
      return groupIds.size===1&&groups.has(rows[0]?.groupId)?rows[0].groupId:'';
    };
    const targets=[],targetGroups=new Set(),targetGists=new Set(),targetShows=new Set();
    const changes={groups:0,shows:0,songs:0,connections:0,groupFlags:0,showFlags:0};
    for(const [targetIndex,target] of input.targets.entries()){
      exact(target,['sourceSha256','expectedRemoteSha256','groupName','gistId','src','sourceShowIds'],'target-invalid');
      if(typeof target.sourceSha256!=='string'||!HASH.test(target.sourceSha256)||typeof target.expectedRemoteSha256!=='string'||!HASH.test(target.expectedRemoteSha256))fail('source-hash-invalid');
      if(!name(target.groupName))fail('group-name-invalid');
      source(target.src,target.gistId);
      const requested=ids(target.sourceShowIds,'source-show-identity');
      const receipt=own(next.recoveredShowSources,target.sourceSha256)?next.recoveredShowSources[target.sourceSha256]:null;
      if(!object(receipt)||!object(receipt.source)||receipt.source.sha256!==target.sourceSha256||!ident(receipt.focusGroupId)||!groups.has(receipt.focusGroupId))fail('source-receipt-mismatch',targetIndex+1);
      const group=groups.get(receipt.focusGroupId);
      if(group.name!==target.groupName)fail('group-name-mismatch');
      if(targetGroups.has(group.id))fail('duplicate-target-group');
      if(targetGists.has(target.gistId))fail('duplicate-target-destination');
      targetGroups.add(group.id);targetGists.add(target.gistId);
      if(group.key!=null&&group.key!==''||group.enc||group.encrypted)fail('encrypted-destination-unsupported');
      for(const field of ['gistId','src'])if(group[field]!=null&&group[field]!==''&&group[field]!==target[field])fail('existing-destination-conflict');
      for(const other of groups.values())if(other.id!==group.id&&(
        typeof other.gistId==='string'&&other.gistId.toLowerCase()===target.gistId||existingSourceId(other.src)===target.gistId))fail('destination-collision');
      const matches=new Map();
      for(const show of shows.values()){
        if(excluded(show)||!own(show,'recoveredSourceShowId')||ownership(show)!==group.id)continue;
        if(!ident(show.recoveredSourceShowId))fail('source-show-identity');
        if(matches.has(show.recoveredSourceShowId))fail('source-show-collision');
        matches.set(show.recoveredSourceShowId,show);
      }
      if(matches.size!==requested.size||[...matches.keys()].some(id=>!requested.has(id)))fail('source-show-set-mismatch');
      const localIds=[];
      for(const id of target.sourceShowIds){
        const show=matches.get(id);
        if(!show)fail('source-show-set-mismatch');
        if(targetShows.has(show.id))fail('duplicate-target-show');
        targetShows.add(show.id);localIds.push(show.id);
        if(show.deliveryMode!=null&&show.deliveryMode!==''&&show.deliveryMode!=='show')fail('show-delivery-conflict');
        if(own(show,'deliveryGroupId')&&show.deliveryGroupId!==undefined&&show.deliveryGroupId!==null&&show.deliveryGroupId!==group.id)fail('show-delivery-conflict');
        const rows=showSongs.get(show.id)||[];
        if(!rows.length)fail('show-has-no-songs');
        for(const song of rows){
          if(song.recoveredFromOriginalExcel||song.hidden||song.archived||song.archive)fail('song-not-public');
          if(song.deliveryMode!=null&&song.deliveryMode!==''&&song.deliveryMode!=='show')fail('song-delivery-conflict');
          if(own(song,'deliveryGroupId')&&song.deliveryGroupId!==undefined&&song.deliveryGroupId!==null&&song.deliveryGroupId!==group.id)fail('song-delivery-conflict');
          if(song.groupId!=null&&song.groupId!==''&&!groups.has(song.groupId))fail('song-group-unresolved');
          if(song.groupId&&song.groupId!==group.id&&groups.get(song.groupId)?.nopub)fail('song-delivery-conflict');
          // Explicit show ownership (or all songs' one valid group) is required.
          // Unlike the UI, this planner never guesses a group from a title.
          if(ownership(show)!==group.id)fail('song-group-unresolved');
        }
        changes.songs+=rows.length;
      }
      targets.push({groupId:group.id,groupName:target.groupName,gistId:target.gistId,src:target.src,
        showIds:localIds,sourceShowIds:target.sourceShowIds.slice(),sourceSha256:target.sourceSha256,expectedRemoteSha256:target.expectedRemoteSha256});
    }
    // All destinations and routes are validated before changing even the copy.
    for(const target of targets){
      const group=groups.get(target.groupId);
      if(group.gistId!==target.gistId||group.src!==target.src)changes.connections++;
      if(group.nopub!==false)changes.groupFlags++;
      group.nopub=false;group.gistId=target.gistId;group.src=target.src;
      for(const id of target.showIds){const show=shows.get(id);if(show.nopub!==false)changes.showFlags++;show.nopub=false;}
      changes.groups++;changes.shows+=target.showIds.length;
    }
    return {state:next,targets,changes};
  }
  const fields={
    publication:['version','authorId','src','groupName','members','rosters','alert','groupOrder','folderOrder','lib','songs','shows','gsubs','subs','notes','memos','focusShow'],
    show:['id','name','date','ts','folder','from','nopub','hidden','absent','recoveredSourceShowId','recoverySource'],
    song:['showId','libIdx','take','fromIdx'],
    library:['title','credit','useWorkbookArrangement','groups','order','lines','sections','lyricBreaks','displayCuts','groupRows','sheetName','micSheet','micMap','groupCells'],
    note:['songIdx','lineIdx','memberNames','tags','memo','hand','pitch','lineEnd','from','to','showId','at'],
    memo:['showId','songIdx','text'],sub:['showId','songIdx','lineIdx','names','confirmed','all'],gsub:['showId','songIdx','block','names','confirmed','all']
  };
  function validateHand(hand,bad){
    // Historical public handwriting is kept intact, but it is not an escape
    // hatch for arbitrary editor/private objects. These legacy shapes are
    // covered by the app's recovery, note-layout and recording fixtures.
    only(hand,['text','state','v','cells','paths','points','strokes','x'],bad);
    for(const key of ['text','state'])if(hand[key]!=null&&typeof hand[key]!=='string')fail(bad);
    if(hand.v!=null&&(!Number.isSafeInteger(hand.v)||hand.v<0))fail(bad);
    function geometry(value){
      if(value===null||typeof value==='number')return;
      if(Array.isArray(value)){value.forEach(geometry);return;}
      if(object(value)){
        only(value,['x','y'],bad);
        if(!own(value,'x')||!own(value,'y')||typeof value.x!=='number'||typeof value.y!=='number')fail(bad);
        return;
      }
      fail(bad);
    }
    for(const key of ['cells','paths','points','strokes','x'])if(hand[key]!=null){
      if(!Array.isArray(hand[key]))fail(bad);geometry(hand[key]);
    }
  }
  function validatePublication(publication,target,remote){
    const bad=remote?'remote-publication-invalid':'payload-publication-invalid';
    only(publication,fields.publication,bad);
    if(publication.groupName!==target.groupName)fail(remote?'remote-group-mismatch':'payload-group-mismatch');
    if(!Array.isArray(publication.shows)||!Array.isArray(publication.songs)||!Array.isArray(publication.lib))fail(bad);
    if(!publication.shows.length||!publication.songs.length||!publication.lib.length)fail(remote?'remote-publication-empty':'payload-publication-empty');
    if(own(publication,'version')&&(!Number.isSafeInteger(publication.version)||publication.version<0))fail(bad);
    if(own(publication,'authorId')&&typeof publication.authorId!=='string')fail(bad);
    if(own(publication,'src')&&(typeof publication.src!=='string'||publication.src&&publication.src!==target.src))fail(remote?'remote-source-mismatch':'payload-source-mismatch');
    const sourceIds=new Set(target.sourceShowIds),localIds=new Set(target.showIds),localToSource=new Map(target.showIds.map((id,i)=>[id,target.sourceShowIds[i]]));
    const showMap=new Map(),sourceSeen=new Set();
    for(const show of publication.shows){
      only(show,fields.show,bad);
      if(!ident(show.id)||showMap.has(show.id)||typeof show.name!=='string'||!show.name||excluded(show)||show.nopub)fail(bad);
      if(own(show,'hidden')&&![false,0,null].includes(show.hidden)||own(show,'nopub')&&![false,0,null].includes(show.nopub))fail(bad);
      if(own(show,'date')){
        const date=typeof show.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(show.date)?new Date(show.date+'T00:00:00Z'):null;
        if(!date||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==show.date)fail(bad);
      }
      if(show.ts!=null&&(typeof show.ts!=='number'||!Number.isFinite(show.ts)||show.ts<0))fail(bad);
      if(show.folder!=null&&typeof show.folder!=='string'||own(show,'absent')&&!strings(show.absent))fail(bad);
      if(own(show,'from')&&show.from!==null&&show.from!==''&&!ident(show.from))fail(bad);
      if(show.recoverySource!=null&&typeof show.recoverySource!=='string')fail(bad);
      if(show.recoveredSourceShowId!=null&&show.recoveredSourceShowId!==''&&!ident(show.recoveredSourceShowId))fail(bad);
      if(remote){
        const original=show.recoveredSourceShowId||show.id;
        if(!sourceIds.has(original)||sourceSeen.has(original)||show.id!==original&&localToSource.get(show.id)!==original)fail('remote-show-out-of-scope');
        sourceSeen.add(original);
      }else if(!localIds.has(show.id)||show.recoveredSourceShowId&&show.recoveredSourceShowId!==localToSource.get(show.id))fail('payload-show-out-of-scope');
      showMap.set(show.id,show);
    }
    if(!remote&&(showMap.size!==localIds.size||[...localIds].some(id=>!showMap.has(id))))fail('payload-show-set-mismatch');
    if(!remote&&[...showMap.values()].some(show=>show.from!=null&&show.from!==''&&!localIds.has(show.from)))fail('payload-show-reference-out-of-scope');
    for(const entry of publication.lib){
      only(entry,fields.library,bad);
      if(typeof entry.title!=='string'||!Array.isArray(entry.lines)||entry.lines.some(row=>!Array.isArray(row)||row.length<2||row.length>9||row[0]!==null&&typeof row[0]!=='string'||typeof row[1]!=='string'||row.some(cell=>cell!==null&&typeof cell!=='string')))fail(bad);
      if(own(entry,'useWorkbookArrangement')&&typeof entry.useWorkbookArrangement!=='boolean')fail(bad);
      if(entry.credit!=null&&typeof entry.credit!=='string'||own(entry,'order')&&!strings(entry.order)||own(entry,'groups')&&!object(entry.groups))fail(bad);
      // The ordinary Excel importer emits these layout references. They are
      // required for reattaching the original workbook after a publication
      // restore; workbook bytes and private editor/source IDs stay forbidden.
      for(const key of ['sheetName','micSheet'])if(own(entry,key)&&(typeof entry[key]!=='string'||!entry[key].length||entry[key].length>255||/[\x00-\x1f]/.test(entry[key])))fail(bad);
      if(own(entry,'micMap')&&(!object(entry.micMap)||Object.entries(entry.micMap).some(([key,value])=>!name(key)||typeof value!=='string'||value.length>4096)))fail(bad);
      if(own(entry,'groupCells')&&(!object(entry.groupCells)||Object.entries(entry.groupCells).some(([key,value])=>!name(key)||typeof value!=='string'||value!==''&&!/^\$?[A-Z]{1,3}\$?[1-9]\d{0,6}$/.test(value))))fail(bad);
      for(const names of Object.values(entry.groups||{}))if(!strings(names))fail(bad);
      if(own(entry,'sections')){
        if(!Array.isArray(entry.sections))fail(bad);
        for(const section of entry.sections){only(section,['lineIdx','name'],bad);if(!Number.isSafeInteger(section.lineIdx)||section.lineIdx<0||section.lineIdx>=entry.lines.length||typeof section.name!=='string')fail(bad);}
      }
      if(own(entry,'lyricBreaks')){
        if(!Array.isArray(entry.lyricBreaks))fail(bad);
        const seen=new Set();
        for(const row of entry.lyricBreaks){
          only(row,['lineIdx','offsets'],bad);
          if(!Number.isSafeInteger(row.lineIdx)||row.lineIdx<0||row.lineIdx>=entry.lines.length||seen.has(row.lineIdx)||!Array.isArray(row.offsets)||!row.offsets.length)fail(bad);
          seen.add(row.lineIdx);
          const length=Array.from(entry.lines[row.lineIdx][1]).length;
          let prior=0;
          for(const offset of row.offsets){if(!Number.isSafeInteger(offset)||offset<=prior||offset>=length)fail(bad);prior=offset;}
        }
      }
      if(own(entry,'displayCuts')){
        if(!Array.isArray(entry.displayCuts))fail(bad);
        const seen=new Set();
        for(const row of entry.displayCuts){
          only(row,['lineIdx','hidden','sourceCut'],bad);
          if(!Number.isSafeInteger(row.lineIdx)||row.lineIdx<0||row.lineIdx>=entry.lines.length||seen.has(row.lineIdx)
            ||typeof row.hidden!=='boolean'||typeof row.sourceCut!=='boolean')fail(bad);
          seen.add(row.lineIdx);
        }
      }
      if(own(entry,'groupRows')){
        if(!Array.isArray(entry.groupRows))fail(bad);
        for(const row of entry.groupRows){only(row,['b','ncell','lcell'],bad);if(typeof row.b!=='string'||own(row,'ncell')&&typeof row.ncell!=='string'||own(row,'lcell')&&typeof row.lcell!=='string')fail(bad);}
      }
    }
    const usedShows=new Set(),usedLib=new Set();
    for(const [i,song] of publication.songs.entries()){
      only(song,fields.song,bad);
      if(!showMap.has(song.showId)||!Number.isSafeInteger(song.libIdx)||song.libIdx<0||song.libIdx>=publication.lib.length)fail(bad);
      if(own(song,'take')&&(!Number.isSafeInteger(song.take)||song.take<1))fail(bad);
      if(song.fromIdx!=null&&(!Number.isSafeInteger(song.fromIdx)||song.fromIdx<0||song.fromIdx>=publication.songs.length||song.fromIdx===i))fail(bad);
      usedShows.add(song.showId);usedLib.add(song.libIdx);
    }
    if(usedShows.size!==showMap.size||usedLib.size!==publication.lib.length)fail(bad);
    const visited=new Set();
    for(let i=0;i<publication.songs.length;i++){
      let at=i;const path=new Set();
      while(at!=null&&!visited.has(at)){if(path.has(at))fail(bad);path.add(at);at=publication.songs[at].fromIdx;}
      for(const at of path)visited.add(at);
    }
    if(own(publication,'members')){
      if(!Array.isArray(publication.members))fail(bad);
      for(const member of publication.members){only(member,['name'],bad);if(!name(member.name))fail(bad);}
    }
    if(own(publication,'rosters')&&(!object(publication.rosters)||Object.entries(publication.rosters).some(([key,names])=>key!==target.groupName||!strings(names))))fail(bad);
    for(const field of ['folderOrder','groupOrder'])if(own(publication,field)&&!strings(publication[field]))fail(bad);
    if(publication.groupOrder?.some(value=>value!==target.groupName))fail(bad);
    if(!remote){
      const folders=new Set([...showMap.values()].map(show=>show.folder).filter(Boolean));
      if(publication.folderOrder?.some(value=>!folders.has(value)))fail('payload-folder-out-of-scope');
    }
    if(own(publication,'focusShow')&&(typeof publication.focusShow!=='string'||publication.focusShow&&!showMap.has(publication.focusShow)))fail(bad);
    if(publication.alert!=null){
      only(publication.alert,['id','text','at','to'],bad);
      if(!ident(publication.alert.id)||typeof publication.alert.text!=='string'||!Number.isSafeInteger(publication.alert.at)||publication.alert.at<0||own(publication.alert,'to')&&!strings(publication.alert.to))fail(bad);
      if(!remote&&publication.alert.to?.some(id=>id!==target.groupId))fail('payload-alert-out-of-scope');
    }
    for(const field of ['notes','memos','subs','gsubs']){
      if(own(publication,field)&&!Array.isArray(publication[field]))fail(bad);
      const seen=new Set();
      for(const row of publication[field]||[]){
        only(row,fields[field==='notes'?'note':field==='memos'?'memo':field==='subs'?'sub':'gsub'],bad);
        if((field==='subs'||field==='gsubs')&&own(row,'all')&&(typeof row.all!=='boolean'||row.all===true&&(row.confirmed!==true||!row.names?.length)))fail(bad);
        if((field==='subs'||field==='gsubs')&&own(row,'confirmed')&&typeof row.confirmed!=='boolean')fail(bad);
        if(!Number.isSafeInteger(row.songIdx)||row.songIdx<0||row.songIdx>=publication.songs.length)fail('publication-song-reference');
        const song=publication.songs[row.songIdx],entry=publication.lib[song.libIdx];
        if(row.showId!=null&&row.showId!==''&&row.showId!==song.showId)fail('publication-show-reference');
        if((field==='notes'||field==='subs')&&(!Number.isSafeInteger(row.lineIdx)||row.lineIdx<0||row.lineIdx>=entry.lines.length))fail('publication-line-reference');
        if(field==='notes'){
          if(own(row,'memberNames')&&!strings(row.memberNames)||own(row,'tags')&&!strings(row.tags)||own(row,'memo')&&typeof row.memo!=='string'||row.pitch!=null&&typeof row.pitch!=='string'||row.hand!=null&&!object(row.hand))fail(bad);
          if(row.hand!=null)validateHand(row.hand,bad);
          if(row.lineEnd!=null&&(!Number.isSafeInteger(row.lineEnd)||row.lineEnd<row.lineIdx||row.lineEnd>=entry.lines.length)||row.at!=null&&(typeof row.at!=='number'||!Number.isFinite(row.at)||row.at<0))fail(bad);
          for(const position of [row.from,row.to])if(position!=null&&(!Number.isSafeInteger(position)||position<0||position>entry.lines[row.lineIdx][1].length))fail(bad);
          if((row.from==null)!==(row.to==null)||row.from!=null&&row.from>row.to)fail(bad);
        }else{
          if(field==='memos'&&typeof row.text!=='string'||(field==='subs'||field==='gsubs')&&!strings(row.names)||field==='gsubs'&&(!ident(row.block)||!own(entry.groups||{},row.block)))fail(bad);
          const key=row.songIdx+'|'+(field==='subs'?row.lineIdx:field==='gsubs'?row.block:'');
          if(seen.has(key))fail('publication-reference-collision');seen.add(key);
        }
      }
    }
    return {shows:publication.shows.length,songs:publication.songs.length,notes:(publication.notes||[]).length,memos:(publication.memos||[]).length};
  }
  function validatedScope(target){
    const scope=copy(target);
    exact(scope,['groupId','groupName','gistId','src','showIds','sourceShowIds','sourceSha256','expectedRemoteSha256'],'target-invalid');
    if(!ident(scope.groupId)||!name(scope.groupName)||!HASH.test(scope.sourceSha256)||!HASH.test(scope.expectedRemoteSha256))fail('target-invalid');
    source(scope.src,scope.gistId);ids(scope.showIds,'target-invalid');ids(scope.sourceShowIds,'target-invalid');
    if(scope.showIds.length!==scope.sourceShowIds.length)fail('target-invalid');
    return scope;
  }
  const privateGroup=g=>!!g&&(!!g.nopub||String(g.name||'').normalize('NFKC').replace(/\s/g,'')==='配信しない');
  function nativeRoutes(state,gid){
    const groups=new Map(state.groups.map(group=>[group.id,group]));
    const target=groups.get(gid),routes=new Map(),byShow=new Map();
    for(const song of state.songs){
      if(!byShow.has(song.showId))byShow.set(song.showId,[]);
      byShow.get(song.showId).push(song);
    }
    for(const show of state.shows){
      if(excluded(show)||show.recoverySource||show.recoveredSourceShowId)continue;
      const songs=new Set(),rows=byShow.get(show.id)||[];
      routes.set(show.id,songs);
      if(!target||privateGroup(target))continue;
      const mixed=show.deliveryMode==='song';
      if(!mixed&&show.deliveryMode&&show.deliveryMode!=='show')continue;
      const privateParent=show.nopub||[show.groupId,show.deliveryGroupId].some(id=>privateGroup(groups.get(id)));
      if(!mixed){
        if(privateParent)continue;
        const explicit=show.deliveryGroupId||show.groupId;
        if(explicit){if(explicit!==gid)continue;}
        else{
          // A title alone cannot prove ownership. An unbound legacy show
          // needs one consistent, known song group across all its rows.
          if(!rows.length||rows.some(song=>song.groupId!==gid))continue;
          const norm=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[\s・･_—–-]/g,'');
          const title=norm(show.name+' '+(show.folder||''));
          const named=state.groups.filter(group=>{
            if(group.nopub||!group.name)return false;
            const full=norm(group.name),short=(group.name.match(/^[A-Za-z]{4,}\b/)||[])[0];
            return full.length>1&&(title.includes(full)||short&&title.includes(norm(short)));
          });
          if(named.length===1&&named[0].id!==gid)continue;
        }
      }
      for(const song of rows){
        if(excluded(song)||song.nopub||song.recoveredFromOriginalExcel||song.deliveryGroupId==='')continue;
        const privateSong=[song.groupId,song.deliveryGroupId].some(id=>privateGroup(groups.get(id)));
        if(mixed){
          const marked=!target.recordingOnly&&song.memberDeliveryOverride===true&&song.deliveryGroupId===gid&&song.groupId===gid;
          if(!marked&&(privateParent||privateSong))continue;
          if((groups.has(song.deliveryGroupId)?song.deliveryGroupId:song.groupId)!==gid)continue;
        }else if(privateSong)continue;
        songs.add(song.id);
      }
    }
    return routes;
  }
  function nativeSongFilter(state,gid){
    const routes=nativeRoutes(state,gid);
    const restored=new Set(state.shows.filter(show=>show.recoveredSourceShowId&&!excluded(show)).map(show=>show.id));
    return song=>restored.has(song.showId)||routes.get(song.showId)?.has(song.id)===true;
  }
  // Wire rows lack editor IDs. Check the serializer's separate ID list so a
  // duplicate title cannot authorize a private sibling.
  function checkMixedRows(state,gid,payload,routedIds){
    const routes=nativeRoutes(state,gid);
    for(const [index,row] of payload.songs.entries()){
      const songs=routes.get(row.showId);
      if(songs&&!songs.delete(routedIds[index]))fail('mixed-song-route-mismatch');
    }
    for(const songs of routes.values())if(songs.size)fail('mixed-song-route-mismatch');
  }
  function implementationExtend(state,target){
    const next=copy(state,'state'),scope=validatedScope(target);
    bytes(next,MAX_STATE_BYTES);
    const claimed=new Set(),groups=index(next.groups,claimed);
    index(next.shows,claimed);index(next.songs,claimed);
    const group=groups.get(scope.groupId);
    if(!group||privateGroup(group)||group.name!==scope.groupName||group.gistId!==scope.gistId||group.src!==scope.src)fail('existing-destination-conflict');
    const existing=new Set(scope.showIds);
    for(const [id,songs] of nativeRoutes(next,scope.groupId))if(songs.size&&!existing.has(id)){
      scope.showIds.push(id);scope.sourceShowIds.push(id);
    }
    return validatedScope(scope);
  }
  // An already bound editor needs a route check, not a second restore.
  // Inspect every routing row (including hidden rows and other groups for
  // collisions), without cloning lyrics, recordings, workbooks or backups.
  // Never put this projection in the editor or serialize it as a publication.
  function boundScope(state,packet,gid,expectedShowIds){
    const input=copy(packet);
    if(!ident(gid)||!Array.isArray(input?.targets)||input.targets.length!==1)fail('target-invalid');
    const sha=input.targets[0]?.sourceSha256;
    if(typeof sha!=='string'||!HASH.test(sha))fail('source-hash-invalid');
    function record(x){
      if(!object(x)||!plainPrototype(x))fail('unsafe-data');
      return x;
    }
    function get(obj,k){
      const d=Object.getOwnPropertyDescriptor(obj,k);
      if(!d||!own(d,'value')||!d.enumerable)fail('unsafe-data');
      return d.value;
    }
    function project(rows,fields){
      if(!Array.isArray(rows)||!plainPrototype(rows)||rows.length>MAX_STATE_NODES||Reflect.ownKeys(rows).length!==rows.length+1)fail('state-invalid');
      const out=[];
      for(let i=0;i<rows.length;i++){
        const row=record(get(rows,i)),item=Object.create(null);
        for(const key of fields){
          if(!own(row,key)){if(key in row)fail('unsafe-data');continue;}
          const value=get(row,key);
          if(value!=null&&!['string','number','boolean'].includes(typeof value))fail('unsafe-data');
          item[key]=key==='key'&&value!=null&&value!==''?true:value;
        }
        out.push(item);
      }
      return out;
    }
    record(state);
    if(!own(state,'recoveredShowSources'))fail('source-receipt-missing');
    const receipts=record(get(state,'recoveredShowSources'));
    if(!own(receipts,sha))fail('source-receipt-mismatch');
    const receipt=record(get(receipts,sha)),source=record(get(receipt,'source'));
    const fields=['id','groupId','deliveryGroupId','deliveryMode','hidden','archived','archive','nopub'];
    const routes={
      groups:project(get(state,'groups'),['id','name','nopub','gistId','src','key','enc','encrypted','recordingOnly']),
      shows:project(get(state,'shows'),[...fields,'name','folder','recoverySource','recoveredSourceShowId']),
      songs:project(get(state,'songs'),[...fields,'showId','memberDeliveryOverride','recoveredFromOriginalExcel']),
      recoveredShowSources:{[sha]:{source:{sha256:get(source,'sha256')},focusGroupId:get(receipt,'focusGroupId')}}
    };
    const target=implementationPlan(routes,input).targets[0];
    if(target.groupId!==gid||expectedShowIds!==undefined&&JSON.stringify(copy(expectedShowIds))!==JSON.stringify(target.showIds))fail('existing-destination-conflict');
    // Use the unchanged routing snapshot. The reconnect planner's output state
    // must never enable a disconnected or private destination here.
    return implementationExtend(routes,target);
  }
  // This is a shape/scope check, not an authenticity or freshness check.
  // The transport must hash the exact fetched bytes against expectedRemoteSha256
  // and check that same version again immediately before writing.
  function implementationVerify(target,remote,payload){
    const scope=validatedScope(target),prior=copy(remote,'publication'),next=copy(payload,'publication');
    bytes(prior,MAX_PUBLICATION_BYTES);bytes(next,MAX_PUBLICATION_BYTES);
    return {ok:true,remote:validatePublication(prior,scope,true),payload:validatePublication(next,scope,false)};
  }
  // Compare validated wire content, not editor IDs, global array indexes or
  // compact-library layout. Only explicit, known wire defaults are equivalent.
  // No text trimming, title matching, arbitrary omission or roster sorting is used.
  function canonicalShows(publication,libraryIdentities){
    const sources=new Map(publication.shows.map(show=>[show.id,show.recoveredSourceShowId||show.id]));
    const positions=new Map(),counts=new Map(),songsByShow=new Map(),records=new Map();
    const stable=value=>{
      if(Array.isArray(value))return '['+value.map(stable).join(',')+']';
      if(object(value))return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+stable(value[key])).join(',')+'}';
      return JSON.stringify(value);
    };
    const optional=value=>value==null?null:value;
    const empty=value=>value==null?'':value;
    const sourceReference=value=>value==null||value===''?null:(sources.get(value)||value);
    publication.songs.forEach((song,index)=>{
      const ordinal=counts.get(song.showId)||0;counts.set(song.showId,ordinal+1);
      positions.set(index,[sources.get(song.showId),ordinal]);
      if(!songsByShow.has(song.showId))songsByShow.set(song.showId,[]);
      songsByShow.get(song.showId).push(index);
      records.set(index,{notes:[],memos:[],subs:[],gsubs:[]});
    });
    for(const field of ['notes','memos','subs','gsubs'])for(const row of publication[field]||[]){
      // showId is a checked, redundant locator and songIdx becomes this bucket.
      let normalized;
      if(field==='notes')normalized={lineIdx:row.lineIdx,memberNames:row.memberNames||[],tags:row.tags||[],memo:empty(row.memo),
        hand:optional(row.hand),pitch:row.pitch||null,lineEnd:optional(row.lineEnd),
        from:optional(row.from),to:optional(row.to),at:optional(row.at)};
      else if(field==='memos')normalized={text:row.text};
      else if(field==='subs')normalized={lineIdx:row.lineIdx,names:row.names,confirmed:row.confirmed===true,...(row.all===true?{all:true}:{})};
      else normalized={block:row.block,names:row.names,confirmed:row.confirmed===true,...(row.all===true?{all:true}:{})};
      records.get(row.songIdx)[field].push(normalized);
    }
    for(const rows of records.values()){
      // These two collections are keyed dictionaries in the editor. Their
      // iteration order is wire layout; singer order inside each value is not.
      rows.subs.sort((a,b)=>a.lineIdx-b.lineIdx);
      rows.gsubs.sort((a,b)=>a.block<b.block?-1:a.block>b.block?1:0);
    }
    const libraries=publication.lib.map(entry=>{
      const content=stable({title:entry.title,credit:empty(entry.credit),useWorkbookArrangement:entry.useWorkbookArrangement===true,
      sheetName:empty(entry.sheetName),micSheet:empty(entry.micSheet),micMap:entry.micMap||{},groupCells:entry.groupCells||{},
      // Block insertion order can affect performer ordering, so retain it too.
      groups:Object.entries(entry.groups||{}),order:entry.order||[],
      lines:entry.lines.map(row=>Array.from({length:9},(_,index)=>index===1?row[index]:empty(row[index]))),
      sections:entry.sections||[],lyricBreaks:(entry.lyricBreaks||[]).slice().sort((a,b)=>a.lineIdx-b.lineIdx),
      ...(entry.displayCuts?.length?{displayCuts:entry.displayCuts.slice().sort((a,b)=>a.lineIdx-b.lineIdx)}:{}),
      groupRows:(entry.groupRows||[]).map(row=>({b:row.b,ncell:empty(row.ncell),lcell:empty(row.lcell)}))});
      // Intern full strings across both sides, without lossy hashes or expanding
      // a large aliased library again for every show/song that references it.
      if(!libraryIdentities.has(content))libraryIdentities.set(content,libraryIdentities.size);
      return libraryIdentities.get(content);
    });
    const result=new Map();
    for(const show of publication.shows){
      const content={show:{id:sources.get(show.id),name:show.name,date:optional(show.date),ts:optional(show.ts),folder:empty(show.folder),
        from:sourceReference(show.from),absent:show.absent||[]},songs:(songsByShow.get(show.id)||[]).map(index=>{
          const song=publication.songs[index];
          return {library:libraries[song.libIdx],take:song.take==null?1:song.take,
            from:song.fromIdx==null?null:positions.get(song.fromIdx),...records.get(index)};
        })};
      // The library token identifies its full exact canonical content. Song
      // and note order stays meaningful, without global wire index coupling.
      result.set(sources.get(show.id),stable(content));
    }
    return result;
  }
  // A changed digest may be metadata/layout or an update to protected shows.
  // Resume only when every remotely managed show still equals the last sent
  // content; protected shows are kept by mergePublication, never overwritten.
  function implementationUnchangedManaged(target,remote,baseline,preservedShowIds){
    const scope=validatedScope(target),prior=copy(remote,'publication'),base=copy(baseline,'publication');
    bytes(prior,MAX_PUBLICATION_BYTES);bytes(base,MAX_PUBLICATION_BYTES);
    const snapshot=value=>{
      if(!Array.isArray(value?.shows)||!value.shows.length)fail('remote-publication-invalid');
      return {...scope,showIds:value.shows.map(sw=>sw.id),sourceShowIds:value.shows.map(sw=>sw.recoveredSourceShowId||sw.id)};
    };
    validatePublication(prior,snapshot(prior),true);validatePublication(base,snapshot(base),true);
    if(!Array.isArray(preservedShowIds)||new Set(preservedShowIds).size!==preservedShowIds.length
      ||preservedShowIds.some(id=>!prior.shows.some(sw=>sw.id===id)))return false;
    const protectedIds=new Set(preservedShowIds),allowed=new Set(scope.sourceShowIds),libraries=new Map();
    const before=canonicalShows(base,libraries),now=canonicalShows(prior,libraries);
    for(const show of prior.shows){
      if(protectedIds.has(show.id))continue;
      const source=show.recoveredSourceShowId||show.id;
      if(!allowed.has(source)||!before.has(source)||before.get(source)!==now.get(source))return false;
    }
    // A managed show disappearing is a remote change too.
    for(const show of base.shows){
      const source=show.recoveredSourceShowId||show.id;
      if(allowed.has(source)&&!prior.shows.some(sw=>(sw.recoveredSourceShowId||sw.id)===source))return false;
    }
    return true;
  }
  function implementationMerge(target,remote,local,preservedShowIds,singleOwner=false,previousMixed){
    const scope=validatedScope(target),prior=copy(remote,'publication'),candidate=copy(local,'publication');
    bytes(prior,MAX_PUBLICATION_BYTES);bytes(candidate,MAX_PUBLICATION_BYTES);
    const sourceId=show=>show.recoveredSourceShowId||show.id;
    function snapshotScope(value){
      if(!object(value)||!Array.isArray(value.shows)||!value.shows.length)fail('remote-publication-invalid');
      const showIds=[],sourceShowIds=[];
      for(const show of value.shows){
        if(!object(show)||!ident(show.id)||!ident(sourceId(show)))fail('remote-publication-invalid');
        showIds.push(show.id);sourceShowIds.push(sourceId(show));
      }
      if(new Set(showIds).size!==showIds.length||new Set(sourceShowIds).size!==sourceShowIds.length)fail('merge-remote-identity-collision');
      // This expanded scope is derived solely from the exact fetched snapshot,
      // never from a caller-supplied extra destination or guessed show name.
      return {...scope,showIds,sourceShowIds};
    }
    validatePublication(prior,snapshotScope(prior),true);
    validatePublication(candidate,scope,false);
    const remoteShows=new Map(prior.shows.map(show=>[show.id,show]));
    const localSourceMap=new Map(scope.showIds.map((id,i)=>[id,scope.sourceShowIds[i]]));
    for(const show of candidate.shows)if(sourceId(show)!==localSourceMap.get(show.id))fail('merge-local-source-mismatch');
    const equivalentIds=new Set();
    let protectedIds;
    if(singleOwner){
      // This installation has one editor. Its verified bound source shows use
      // the phone's current content; other remote shows remain intact.
      const owned=new Set(scope.sourceShowIds);
      const mixed=new Set(previousMixed?.ids||[]),withdrawn=new Set();
      if(prior.shows.some(show=>mixed.has(show.id))){
        // Only this destination's previous confirmed local projection proves a
        // shortened set belongs to this editor. Preserve an unknown richer copy.
        let before=new Map();
        const libraries=new Map(),current=canonicalShows(prior,libraries);
        try{
          const saved=copy(JSON.parse(previousMixed.lastKey),'publication');
          bytes(saved,MAX_PUBLICATION_BYTES);validatePublication(saved,snapshotScope(saved),true);
          before=canonicalShows(saved,libraries);
        }catch(_){ /* No comparable receipt for an existing remote projection. */ }
        const protectedBefore=new Set(previousMixed.protectedIds||[]);
        for(const show of prior.shows){
          if(!mixed.has(show.id))continue;
          const id=show.id;
          if(sourceId(show)!==id||protectedBefore.has(id)||!before.has(id)||before.get(id)!==current.get(id)){
            owned.delete(sourceId(show));continue;
          }
          if(!owned.has(id)){
            // A protected performance may depend on the old song order/parent.
            const referenced=prior.shows.some(s=>s.id!==id&&s.from===id)
              ||prior.songs.some(s=>s.showId!==id&&s.fromIdx!=null&&prior.songs[s.fromIdx]?.showId===id);
            if(!referenced)withdrawn.add(id);
          }
        }
      }
      protectedIds=prior.shows.filter(show=>!owned.has(sourceId(show))&&!withdrawn.has(show.id)).map(show=>show.id);
      for(const show of prior.shows)if(owned.has(sourceId(show))||withdrawn.has(show.id))equivalentIds.add(show.id);
    }else if(preservedShowIds===undefined){
      const libraryIdentities=new Map(),remoteContent=canonicalShows(prior,libraryIdentities),localContent=canonicalShows(candidate,libraryIdentities);
      protectedIds=[];
      for(const show of prior.shows){
        const original=sourceId(show);
        if(localContent.has(original)&&remoteContent.get(original)===localContent.get(original))equivalentIds.add(show.id);
        else protectedIds.push(show.id);
      }
      // Existing protected content must retain its ancestry. The merge cannot
      // map song links across protected/managed subsets, so hold both ends of
      // such links; for show links only a protected child's ancestor needs to
      // stay at its old ID (managed show links can already be mapped safely).
      const held=new Set(protectedIds),dependencies=[];
      for(const show of prior.shows)if(remoteShows.has(show.from))dependencies.push([show.id,show.from]);
      for(const song of prior.songs)if(song.fromIdx!=null){
        const ancestor=prior.songs[song.fromIdx].showId;
        if(song.showId!==ancestor){dependencies.push([song.showId,ancestor]);dependencies.push([ancestor,song.showId]);}
      }
      const dependents=new Map();
      for(const [from,to] of dependencies){if(!dependents.has(from))dependents.set(from,[]);dependents.get(from).push(to);}
      const pending=[...held];
      for(let at=0;at<pending.length;at++)for(const id of dependents.get(pending[at])||[])if(!held.has(id)){held.add(id);pending.push(id);}
      protectedIds=prior.shows.filter(show=>held.has(show.id)).map(show=>show.id);
      for(const id of protectedIds)equivalentIds.delete(id);
    }else{
      protectedIds=copy(preservedShowIds);
      if(!Array.isArray(protectedIds)||protectedIds.some(id=>!ident(id))||new Set(protectedIds).size!==protectedIds.length)fail('merge-protection-invalid');
      if(protectedIds.some(id=>!remoteShows.has(id)))fail('merge-protected-show-missing');
    }
    const protectedSet=new Set(protectedIds);
    for(const show of prior.shows)if(!protectedSet.has(show.id)&&!equivalentIds.has(show.id)&&localSourceMap.get(show.id)!==sourceId(show))fail('merge-unidentified-remote-show');
    const protectedSources=new Map(prior.shows.filter(show=>protectedSet.has(show.id)).map(show=>[sourceId(show),show.id]));
    const heldSet=new Set(),managedSet=new Set(),localToOutput=new Map();
    for(const show of candidate.shows){
      if(protectedSources.has(sourceId(show))){heldSet.add(show.id);localToOutput.set(show.id,protectedSources.get(sourceId(show)));}
      else{
        if(protectedSet.has(show.id))fail('merge-show-identity-collision');
        managedSet.add(show.id);localToOutput.set(show.id,show.id);
      }
    }
    // publicationData's ordinary compact library can alias multiple shows
    // without considering every metadata field. A held show must never supply
    // a managed show's credit, roster or block metadata through that alias.
    // Reconnection uses the app's isolated-library publication path instead.
    const heldLibrary=new Set(candidate.songs.filter(song=>heldSet.has(song.showId)).map(song=>song.libIdx));
    if(candidate.songs.some(song=>managedSet.has(song.showId)&&heldLibrary.has(song.libIdx)))fail('merge-shared-local-library');
    const payload=copy(prior,'publication');
    payload.shows=[];payload.songs=[];payload.lib=[];
    for(const field of ['notes','memos','subs','gsubs'])payload[field]=[];
    const deferredParents=[];
    function append(value,selected,protectedPart){
      const songMap=new Map(),libraryMap=new Map(),libraryUsed=new Set();
      value.songs.forEach((song,index)=>{if(selected.has(song.showId)){songMap.set(index,payload.songs.length+songMap.size);libraryUsed.add(song.libIdx);}});
      value.lib.forEach((entry,index)=>{if(libraryUsed.has(index)){libraryMap.set(index,payload.lib.length);payload.lib.push(copy(entry,'publication','library'));}});
      for(const show of value.shows)if(selected.has(show.id)){
        const next=copy(show,'publication');
        if(singleOwner&&protectedPart&&next.from!=null&&next.from!==''){
          const ancestor=remoteShows.get(next.from),source=ancestor&&sourceId(ancestor);
          const localIndex=scope.sourceShowIds.indexOf(source);
          if(localIndex>=0)next.from=scope.showIds[localIndex];
        }
        if(!protectedPart&&next.from!=null&&next.from!==''){
          if(!localToOutput.has(next.from))fail('merge-local-show-reference');
          next.from=localToOutput.get(next.from);
        }
        payload.shows.push(next);
      }
      value.songs.forEach((song,index)=>{
        if(!songMap.has(index))return;
        const next=copy(song,'publication');next.libIdx=libraryMap.get(song.libIdx);
        if(song.fromIdx!=null){
          if(!songMap.has(song.fromIdx)){
            if(protectedPart){
              if(!singleOwner)fail('merge-protected-song-reference');
              const ancestor=prior.songs[song.fromIdx],show=ancestor&&remoteShows.get(ancestor.showId);
              const localIndex=show ? scope.sourceShowIds.indexOf(sourceId(show)) : -1;
              if(localIndex<0)fail('merge-protected-song-reference');
              const ordinal=prior.songs.slice(0,song.fromIdx).filter(row=>row.showId===ancestor.showId).length;
              deferredParents.push({row:next,showId:scope.showIds[localIndex],ordinal,title:prior.lib[ancestor.libIdx].title});
            }
            next.fromIdx=null;
          }
          else next.fromIdx=songMap.get(song.fromIdx);
        }
        payload.songs.push(next);
      });
      for(const field of ['notes','memos','subs','gsubs'])for(const row of value[field]||[])if(songMap.has(row.songIdx)){
        payload[field].push({...copy(row,'publication'),songIdx:songMap.get(row.songIdx)});
      }
      return libraryUsed;
    }
    append(prior,protectedSet,true);
    const managedLibrary=append(candidate,managedSet,false);
    for(const parent of deferredParents){
      const indexes=payload.songs.flatMap((song,index)=>song.showId===parent.showId?[index]:[]),index=indexes[parent.ordinal];
      if(index===undefined||payload.lib[payload.songs[index].libIdx].title!==parent.title)fail('merge-protected-song-reference');
      parent.row.fromIdx=index;
    }
    const requiredNames=new Set();
    const addNames=values=>{for(const value of values||[])if(typeof value==='string'&&value)requiredNames.add(value);};
    for(const index of managedLibrary){
      const entry=candidate.lib[index];addNames(entry.order);
      for(const names of Object.values(entry.groups||{}))addNames(names);
    }
    for(const show of candidate.shows)if(managedSet.has(show.id))addNames(show.absent);
    for(const field of ['notes','subs','gsubs'])for(const row of candidate[field]||[]){
      if(managedSet.has(candidate.songs[row.songIdx].showId))addNames(field==='notes'?row.memberNames:row.names);
    }
    // Direct labels can name singers without a block/order entry. Adding only
    // known names actually present in a managed label avoids held-only names.
    const knownNames=[...(candidate.members||[]).map(member=>member.name),...Object.values(candidate.rosters||{}).flat()];
    const labelNames=new Set();
    for(const index of managedLibrary){
      const entry=candidate.lib[index],blocks=entry.groups||{};
      for(const row of entry.lines)for(const column of [0,4,6,7])if(typeof row[column]==='string'){
        const label=row[column].trim();
        if(label&&!own(blocks,label))labelNames.add(label);
        for(const token of label.split(/[・、，,･\/／＋+\s]+/))if(token&&!own(blocks,token))labelNames.add(token);
      }
    }
    for(const known of knownNames)if(known&&labelNames.has(known))requiredNames.add(known);
    payload.members=copy(prior.members||[],'publication');
    const memberNames=new Set(payload.members.map(member=>member.name));
    // Song labels, blocks and substitution text are references, not a source
    // of new people. Only explicit candidate member/roster entries can extend
    // the lyric participants, and only when a managed show actually uses them.
    const localNames=[...(candidate.members||[]).map(member=>member.name),...(candidate.rosters?.[scope.groupName]||[])];
    for(const name of localNames)if(requiredNames.has(name)&&!memberNames.has(name)){payload.members.push({name});memberNames.add(name);}
    // Recovery restores performances to an existing destination. It never
    // authorizes changing that group's formal membership or creating a roster.
    if(own(prior,'rosters'))payload.rosters=copy(prior.rosters,'publication');
    else delete payload.rosters;
    payload.groupName=scope.groupName;payload.src=scope.src;payload.groupOrder=[scope.groupName];
    const folders=new Set(payload.shows.map(show=>show.folder).filter(Boolean));
    payload.folderOrder=[];
    for(const folder of [...(prior.folderOrder||[]),...(candidate.folderOrder||[]),...folders])if(folders.has(folder)&&!payload.folderOrder.includes(folder))payload.folderOrder.push(folder);
    // Metadata describing this new version can advance. Current alerts, even
    // null or absent alerts, are retained exactly and never replaced locally.
    for(const field of ['version','authorId'])if(own(candidate,field))payload[field]=candidate[field];
    const outputIds=new Set(payload.shows.map(show=>show.id));
    if(own(prior,'focusShow')&&(prior.focusShow===''||outputIds.has(prior.focusShow)))payload.focusShow=prior.focusShow;
    else if(managedSet.has(candidate.focusShow))payload.focusShow=candidate.focusShow;
    else payload.focusShow=payload.shows[0]?.id||'';
    bytes(payload,MAX_PUBLICATION_BYTES);validatePublication(payload,snapshotScope(payload),true);
    return {payload,preservedShowIds:protectedIds.slice(),heldLocalShowIds:scope.showIds.filter(id=>heldSet.has(id)),
      managedLocalShowIds:scope.showIds.filter(id=>managedSet.has(id)),preservedShowNames:protectedIds.map(id=>remoteShows.get(id).name),
      equivalentRemoteShowIds:[...equivalentIds]};
  }
  function guarded(fn,args){try{return fn(...args);}catch(error){if(failures.has(error))throw error;fail('unsafe-data');}}
  const api=Object.freeze({boundScope:(...args)=>guarded(boundScope,args),nativeSongFilter:(...args)=>guarded(nativeSongFilter,args),checkMixedRows:(...args)=>guarded(checkMixedRows,args),mergeOwnerPublication:(target,remote,local,previousMixed)=>guarded(implementationMerge,[target,remote,local,undefined,true,previousMixed]),verifyUnchangedManaged:(...args)=>guarded(implementationUnchangedManaged,args),plan:(...args)=>guarded(implementationPlan,args),extendForOwnedShows:(...args)=>guarded(implementationExtend,args),verifyPublication:(...args)=>guarded(implementationVerify,args),mergePublication:(...args)=>guarded(implementationMerge,args)});
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.RecoveryDeliveryScope=api;
})(typeof globalThis!=='undefined'?globalThis:this);

