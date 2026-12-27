'use strict';
const assert=require('node:assert/strict');
exports.checkConcert=async function(page,width,{browser,screenshot}){
 const base=new URL(page.url().split('#')[0]);
 // Start an enrolled editor in this isolated browser. The source and result
 // sink stay in memory. Exercise the real lock, transaction, readback and UI.
 await page.reload();
 await page.waitForFunction(()=>normalStartupInitialized&&!PrivatePreparationUI.isReceiving()&&!saving);
 const result=await page.evaluate(async()=>{
  recordingInboxProfileRequired=true;recordingInboxOwner={canWrite:true};
  recordingInboxIntegration=setupRecordingInboxIntegration();
  startupRecoveryNetworkHold=true;
  document.activeElement?.blur();
  const live=[{id:'och',name:'OCHA NORMA',gistId:'a'.repeat(32)},{id:'ros',name:'ロージークロニクル',gistId:'b'.repeat(32)}];
  const groups=[...live,{id:'hx',name:'冬ハロ27 Crossroads Route X',nopub:true},{id:'hy',name:'冬ハロ27 Crossroads Route Y',nopub:true},{id:'hello',name:'ハロコン',nopub:true}];
  const src={id:'anchor',name:'リハ',groupId:'hello',folder:'合同公演',nopub:true};
  S={...structuredClone(S0),viewer:false,groups,shows:[src],groupId:src.groupId,showId:src.id,songs:[],notes:[],members:[],ghToken:'',autoPub:false};
  const prior={id:'previous',groupId:'hello',showId:src.id,title:'合成既存曲',lines:[{t:'前の公演',parts:[]}],roster:[],blocks:{}};
  S.songs.push(prior);
  S.notes.push({id:'old',showId:src.id,songId:prior.id,lineIdx:0,memo:'既存の指摘',tags:[],memberIds:[]});
  S.recs={before:{dur:3}};
  S.ghToken='qa-direct';
  Object.assign(U,{view:'live',songIdx:0,menu:null,sheet:null,picker:false,overview:false,allShows:false,showFilter:'',markOnly:false});
  renderPointers.clear();scrollingUntil=0;render(true);save();await saveNow();
  const items=[
   {title:'確認用合同曲',lines:[['松永','合成合同歌割']],credit:'確認 / シャッフル',groups:{松永:['松永（シャッフル）']}},
   {title:'確認用の個別曲一',lines:[['吉田','確認用歌詞一'],['A','確認用歌詞二']],credit:'確認 / ロージークロニクル 作詞 テスト',groups:{吉田:['吉田（ロージ-クロニクル）'],A:['橋田','上村']}},
   {title:'確認用の個別曲二',lines:[['米村','確認用歌詞三']],credit:'確認 / OCHA NORMA 作詞 テスト'}
  ];
  const operations=[];
  for(const route of ['x','y']){
   const id='qa-concert-'+route;
   const packet={app:'utacheck-live-addition',version:2,target:{groupName:'ハロコン',memberNames:['橋田','上村','吉田（ロージ-クロニクル）','松永（シャッフル）','米村']},
    show:{name:'12/27 GP '+route.toUpperCase(),id,ts:123,date:'2026-12-27',folderFromShowId:src.id},
    songs:Array.from({length:27},(_,i)=>({id:id+'-'+i,originalSha256:String(i%10).repeat(64),
      parsed:items[i]||{title:route+' 合成曲 '+i,lines:[['全','全員の合成歌詞']],credit:'合成 / 全員曲'}}))};
   operations.push({type:'live-addition',id:id+'-op',packet,sha256:await PrivatePreparation.digest(packet)});
  }
  let commits=0,downloads=0;
  const store=window.RecoveryDeliveryStore;
  window.RecoveryDeliveryStore={...store,commit:async args=>{
   const result=await store.commit(args);
   if(result.committed)commits++;
   return result;
  }};
  window.PrivatePreparationSource={read:async({owner,isCurrent})=>{
   const sourceSha='9'.repeat(40);
   if(isCurrent?.(sourceSha))return {status:'unchanged',sourceSha};
   downloads++;
   return {status:'ready',sourceSha,manifest:{app:'utacheck-private-preparation',version:1,owner,
    revision:'qa-pair',createdAt:'2026-12-27T00:00:00Z',operations}};
  }};
  window.PreparationResults={...window.PreparationResults,write:async({report})=>({status:'confirmed',sequence:report.sequence})};
  const status=await PrivatePreparationUI.receive(true);
  window.RecoveryDeliveryStore=store;
  S.ghToken='';
  if(status.status!=='applied')throw Error('Paired LIVE receive failed '+JSON.stringify(status));
  const routes=[];
  for(const op of operations){
   if(PrivatePreparation.apply(S,op,{buildSong,memberNameKey:viewerMemberName,groupDisplayName}).state!==S)throw Error('repeated concert routing');
   if(!openOwnerLiveShow(op.packet.show.id))throw Error('show could not open');
   renderPointers.clear();scrollingUntil=0;render(true);
   routes.push([S.showId,SONGS().length,song().id,SONGS().map(songDeliveryGroupId).filter(g=>['ros','och'].includes(g))]);
  }
  const alias=document.querySelectorAll('.blk .blkc').length;
  const labels=Array.from(document.querySelectorAll('[data-lyric-line] .lbl'),el=>el.textContent);
  U.menu={id:song().id,kind:'group'};renderSheet();
  const choices=Array.from(document.querySelectorAll('[data-act="m-setgroup"]'),b=>b.textContent.trim());
  U.menu=null;renderSheet();U.songIdx=1;render(true);
  const blocks=Array.from(document.querySelectorAll('.blk .blkc b'),el=>el.textContent.trim());
  S.notes.push({id:'qa-marker',songId:'qa-concert-y-1',showId:'qa-concert-y',lineIdx:0,tags:['喉'],memo:'確認用コメント',memberIds:[song().lines[0].parts[0]],at:1});
  save();await saveNow();
  return {commits,downloads,routes,alias,labels,choices,blocks};
 });
 assert.equal(result.alias,0);assert.match(result.labels.join(''),/松永/);assert.deepEqual(result.blocks,['A']);
 assert.deepEqual(result.routes,['x','y'].map(key=>['qa-concert-'+key,27,'qa-concert-'+key+'-0',['ros','och']]));
 assert.deepEqual([result.commits,result.downloads],[1,1]);
 assert.equal(result.choices.some(x=>x.includes('冬ハロ')),false);
 assert.equal(result.choices.filter(x=>x==='ハロコン').length,1);
 await screenshot(page,width,'concert-roster-only');
 await page.reload();await page.waitForFunction(()=>normalStartupInitialized);
 const {wire,other,count,kept}=await page.evaluate(()=>({wire:publicationData('ros'),other:publicationData('och'),count:S.songs.length,
   kept:S.songs[0].title==='合成既存曲'&&S.notes[0].memo==='既存の指摘'&&S.recs.before.dur===3&&
    S.shows.length===3&&['qa-concert-x','qa-concert-y'].every(id=>S.shows.some(sw=>sw.id===id&&sw.folder==='合同公演')&&
     S.songs.some(row=>row.id===id+'-0'&&row.blocks['松永'].length===1)&&S.privatePreparations[id+'-op'])}));
 assert.equal(count,55);assert(kept);
 for(const item of [wire,other])assert.deepEqual(item.songs.map(x=>x.showId).sort(),['qa-concert-x','qa-concert-y']);
 assert.equal(other.notes.length,0);assert.equal(wire.notes.length,1);
 const member=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
 try{
  const source='https://gist.githubusercontent.com/qa/'+'b'.repeat(32)+'/raw/utacheck.json';
  await member.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(route.request().method()!=='GET')return route.abort();
   if(url.origin===base.origin)return route.continue();
   if(url.origin+url.pathname===source)return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':base.origin},body:JSON.stringify(wire)});
   return route.abort();
  });
  const screen=await member.newPage();screen.setDefaultTimeout(15000);
  base.hash='g='+Buffer.from(JSON.stringify({src:source})).toString('base64url');
  await screen.goto(base.href);
  await screen.waitForFunction(()=>normalStartupInitialized&&S.srcGroup==='ロージークロニクル'&&U.view==='summary');
  await screen.locator('#summary-show').selectOption('qa-concert-y');
  await screen.locator('.member-note').first().click();
  assert.deepEqual(await screen.evaluate(()=>[song().title,viewerMembers().some(x=>x.name==='吉田'),document.querySelectorAll('.blk .blkc').length]),['確認用の個別曲一',true,1]);
  assert.match(await screen.locator('[data-lyric-line="0"] .txt').innerText(),/確認用歌詞一/);
  await screenshot(screen,width,'concert-artist-received');
 }finally{await member.close();}
};
