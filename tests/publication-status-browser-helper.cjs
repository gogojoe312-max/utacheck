'use strict';
const assert=require('node:assert/strict');
async function checkPublicationStatus(page,width,{screenshot}){
 await page.evaluate(async()=>{
  document.activeElement?.blur();
  S=Object.assign(structuredClone(S0),{viewer:false,recMode:false,deviceId:'status-owner',deliveryOwnerDeviceId:'status-owner',ghToken:'synthetic-only',autoPub:false,bkGistId:'',bkAt:Date.now(),src:'',groupId:'ocha',showId:'ocha-show',groups:[
   {id:'ocha',name:'OCHA NORMA',gistId:'11111111111111111111111111111111',src:'https://gist.githubusercontent.com/synthetic/11111111111111111111111111111111/raw/utacheck.json'},
   {id:'rosy',name:'ロージークロニクル',gistId:'22222222222222222222222222222222',src:'https://gist.githubusercontent.com/synthetic/22222222222222222222222222222222/raw/utacheck.json'}],
   members:[{id:'ocha-member',name:'斉藤'},{id:'rosy-member',name:'橋田'}],rosters:{'OCHA NORMA':['斉藤'],'ロージークロニクル':['橋田']},
   shows:[{id:'ocha-show',groupId:'ocha',name:'OCHA 合成LIVE',ts:2,absent:[]},{id:'rosy-show',groupId:'rosy',name:'ロージー 合成LIVE',ts:1,absent:[]}],songs:[],rsongs:[],notes:[],pubNotes:[],memos:{},staffMemos:{keep:'本人メモ'},recs:{keep:{dur:3}},plan:{slots:[]}});
  const make=(id,gid)=>Object.assign(buildSong({title:gid+' 合成曲',order:[gid==='ocha'?'斉藤':'橋田'],lines:[[gid==='ocha'?'斉藤':'橋田','保持する合成歌詞','A1','B1','','','','']]}),{id,groupId:gid,showId:gid+'-show',take:1});
  S.songs=[make('ocha-song','ocha'),make('rosy-song','rosy')];S.notes=[{id:'keep-note',songId:'ocha-song',showId:'ocha-show',lineIdx:0,memberIds:['ocha-member'],tags:['rhythm'],memo:'保存済みの指摘'}];
  S.recoveryDelivery={version:2,targets:S.groups.map(g=>({groupId:g.id,groupName:g.name,gistId:g.gistId,src:g.src,status:g.id==='ocha'?'ready':'blocked',sourceSha256:'a'.repeat(64),expectedRemoteSha256:'b'.repeat(64),sourceShowIds:[g.id+'-show'],preservedShowIds:[],heldLocalShowIds:[]}))};
  const data=publicationData('ocha',undefined,true);data.folderOrder=(data.folderOrder||[]).filter(name=>data.shows.some(sw=>sw.folder===name));S.groups[0].lastKey=payloadKey(data);S.groups[0].publishKeyPending=false;
  startupRecoveryNetworkHold=true;publishIssues=[];pushState='配信保留（1件）';Object.assign(U,{view:'live',showFilter:'',songIdx:0,menu:null,sheet:null,picker:false,overview:false,focus:'',draw:false});
  save();await saveNow();await idbPut('recovery:network-hold:v1',{sourceKind:'cloud-publication',seq:0});renderPointers.clear();scrollingUntil=0;render(true);
 });
 const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
 const snapshot=async()=>stable(await page.evaluate(()=>JSON.parse(JSON.stringify({songs:S.songs,shows:S.shows,members:S.members,notes:S.notes,memos:S.memos,staffMemos:S.staffMemos,recs:S.recs,plan:S.plan}))));
 const before=await snapshot(),status=page.locator('[data-push-state]');
 await screenshot(page,width,'ocha-live-confirmed-other-group-held');
 assert.equal(await status.textContent(),' ・ 配信内容を確認済み');
 assert.equal(await page.evaluate(()=>publicationStatusText()),'配信保留（1件）');
 for(const gid of ['rosy','ocha']){
  await page.locator('[data-act="songpicker"]').click();await page.locator('[data-act="picker"]').click();await page.locator('.mask [data-act="jumpshow"][data-id="'+gid+'-show"]').click();await page.locator('.mask [data-act="cancel"]').click();
  assert.equal(await page.locator('[data-push-state]').textContent(),gid==='ocha'?' ・ 配信内容を確認済み':' ・ 配信保留（1件）');
 }
 await page.evaluate(()=>{window.keptStatusLyric=document.querySelector('.scroll');S.groups[0].publishKeyPending=true;renderPublishStatus();});
 assert.equal(await status.textContent(),' ・ 未送信');assert(await page.evaluate(()=>window.keptStatusLyric===document.querySelector('.scroll')));
 await page.evaluate(()=>{S.groups[0].publishKeyPending=false;S.recoveryDelivery.targets[0].status='uncertain';renderPublishStatus();});
 assert.match(await status.textContent(),/配信結果の確認待ち（1件）/);await screenshot(page,width,'ocha-own-unconfirmed-publication-stays-visible');
 await page.evaluate(async()=>{S.recoveryDelivery.targets[0].status='ready';save();await saveNow();renderPublishStatus();});
 assert.deepEqual(await snapshot(),before);await page.reload();await page.waitForFunction(()=>normalStartupInitialized);assert.equal(await page.evaluate(()=>startupRecoveryNetworkHold),true,'The persisted recovery hold remains active after native reload');
 await page.evaluate(()=>{U.view='live';U.songIdx=0;U.picker=false;renderPointers.clear();scrollingUntil=0;render(true);});
 assert.equal(await page.locator('[data-push-state]').textContent(),' ・ 配信内容を確認済み');
 assert.equal(await page.evaluate(()=>S.recoveryDelivery.targets.find(t=>t.groupId==='rosy').status),'blocked');
 assert.deepEqual(await snapshot(),before);await screenshot(page,width,'ocha-live-status-after-reload');
 // Both groups are ready. The aggregate is dirty because Rosy has work pending;
 // the completed OCHA receipt and its header must stay scoped to OCHA.
 await page.evaluate(()=>{
  const other=S.recoveryDelivery.targets.find(t=>t.groupId==='rosy');
  other.status='ready';S.groups.find(g=>g.id==='rosy').publishKeyPending=true;
  pushState='未送信';renderPublishStatus();
 });
 assert.equal(await status.textContent(),' ・ 配信内容を確認済み');
 assert.equal(await page.evaluate(()=>publicationStatusText('rosy')),'未送信');
 await page.evaluate(()=>{
  const other=S.recoveryDelivery.targets.find(t=>t.groupId==='rosy');
  other.status='blocked';delete S.groups.find(g=>g.id==='rosy').publishKeyPending;
  pushState='配信保留（1件）';renderPublishStatus();
 });
 await page.locator('[data-act="songpicker"]').click();
 assert.equal(await page.locator('.mask [data-act="jumpshow"]').count(),0);
 await page.locator('.mask [data-act="jump"]').first().click();
 const input=page.locator('#songmemo');
 await input.focus();assert.equal(await input.evaluate(el=>el.readOnly),false);
 await input.fill('総括の入力テスト');
 await page.waitForFunction(()=>songMemo(song().id)==='総括の入力テスト');
 assert.equal(await input.evaluate(el=>el===document.activeElement),true);
 await page.evaluate(async()=>{document.activeElement.blur();save();await saveNow();});
 await page.reload();await page.waitForFunction(()=>normalStartupInitialized);
 assert.equal(await page.evaluate(()=>songMemo(song().id)),'総括の入力テスト');
 // A timed-out dispatch left a durable intent. The authenticated API returns only
 // the file metadata for large payloads; its raw download must be a simple GET.
 const receipt=await page.evaluate(async()=>{
  const target=S.recoveryDelivery.targets.find(t=>t.groupId==='rosy');
  const other=S.recoveryDelivery.targets.find(t=>t.groupId==='ocha');
  const oldFetch=window.fetch, requests=[];
  const api='https://api.github.com/gists/'+target.gistId;
  const rawURL=target.src.replace('/raw/','/raw/'+'c'.repeat(40)+'/');
  S.ghToken='';S.autoPub=false;
  const template=S.songs.find(s=>s.id==='rosy-song');
  S.songs=S.songs.filter(s=>s.showId!=='rosy-show');
  for(let n=1;n<=22;n++){
   const row=structuredClone(template);
   row.id='rh-'+n;row.title='M'+n+' 合成ゲネ';
   if(n===12)row.lines=Array.from({length:70},(_,i)=>({...row.lines[0],t:'合成行 '+i}));
   S.songs.push(row);
  }
  S.notes.push({id:'rh-note',songId:'rh-12',showId:'rosy-show',lineIdx:31,memberIds:['rosy-member'],tags:['rhythm'],memo:'保持する合成指摘'});
  S.groupId='rosy';S.showId='rosy-show';
  Object.assign(U,{view:'live',songIdx:11,showFilter:'',picker:false,overview:false,sheet:null,menu:null});
  rememberViewSelection();
  const packet=publicationData('rosy',undefined,true);
  packet.folderOrder=(packet.folderOrder||[]).filter(name=>packet.shows.some(sw=>sw.folder===name));
  const raw=JSON.stringify(packet),digest=await backupDigest(raw);
  Object.assign(target,{status:'uncertain',pendingDigest:digest,pendingKey:payloadKey(packet)});
  save();await saveNow();
  const prior=JSON.stringify(other);
  window.fetch=async(url,options={})=>{
   const method=options.method||'GET',headers=new Headers(options.headers);
   if(method==='GET'&&url===api&&headers.has('authorization')){
    requests.push('metadata');
    return new Response(JSON.stringify({id:target.gistId,public:false,files:{'utacheck.json':{truncated:true,content:'{',raw_url:rawURL}}}));
   }
   if(method==='GET'&&url===rawURL){
    if(headers.has('authorization')||headers.has('x-github-api-version')||options.credentials!=='omit'||options.redirect!=='error'){
     requests.push('unsafe raw');throw Error('Raw host must not receive API headers');
    }
    requests.push('raw');return new Response(raw);
   }
   if(String(url).includes('/gists/'))requests.push('unexpected '+method);
   throw Error('No live network');
  };
  try{
   S.ghToken='synthetic-only';renderPointers.clear();scrollingUntil=0;render(true);
   const scroll=document.querySelector('#app > .scroll'),header=()=>document.querySelector('[data-push-state]').textContent;
   scroll.scrollTop=480;const offset=scroll.scrollTop,initial=header();
   const confirmed=await RecoveryDelivery.reconcilePending({receiptsOnly:true});
   return {requests,initial,confirmed,final:header(),otherUnchanged:JSON.stringify(other)===prior,
    position:offset>0&&scroll===document.querySelector('#app > .scroll')&&scroll.scrollTop===offset,
    show:S.showId,song:song().id,count:SONGS().length,cleared:target.status==='ready'&&!target.pendingDigest&&target.expectedRemoteSha256===digest};
  }finally{window.fetch=oldFetch;}
 });
 assert.deepEqual(receipt,{requests:['metadata','raw'],initial:' ・ 配信結果の確認待ち（1件）',confirmed:true,final:' ・ 配信内容を確認済み',
  otherUnchanged:true,position:true,show:'rosy-show',song:'rh-12',count:22,cleared:true});
 await screenshot(page,width,'rosy-live-receipt-no-resend');
 await page.reload();await page.waitForFunction(()=>normalStartupInitialized);
 assert.deepEqual(await page.evaluate(()=>[S.showId,song()?.id,S.notes.find(n=>n.id==='rh-note')?.memo,
  S.recoveryDelivery.targets.find(t=>t.groupId==='rosy').status]),['rosy-show','rh-12','保持する合成指摘','ready']);
 return {uncertainRawReceiptConfirmedWithoutResend:true,livePublicationStatusScopedToDeliveryGroup:true,otherGroupHoldPreserved:true,ownPendingAndUnknownRemainVisible:true,livePublicationStatusReload:true};
}
module.exports={checkPublicationStatus};
