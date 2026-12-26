'use strict';
const assert=require('node:assert/strict');
exports.checkConcert=async function(page,width,{browser,screenshot}){
 const base=new URL(page.url().split('#')[0]);
 const result=await page.evaluate(async()=>{
  const live=[{id:'och',name:'OCHA NORMA',gistId:'a'.repeat(32)},{id:'ros',name:'ロージークロニクル',gistId:'b'.repeat(32)}];
  const groups=[...live,{id:'hx',name:'冬ハロ27 Crossroads Route X',nopub:true},{id:'hy',name:'冬ハロ27 Crossroads Route Y',nopub:true},{id:'hello',name:'ハロコン',nopub:true}];
  const src={id:'anchor',name:'リハ',groupId:'hello',folder:'合同公演',nopub:true};
  S={...structuredClone(S0),viewer:false,groups,shows:[src],groupId:src.groupId,showId:src.id,songs:[],notes:[],members:[],ghToken:'',autoPub:false};
  const items=[
   {title:'確認用合同曲',lines:[['松永','合成合同歌割']],credit:'確認 / シャッフル',groups:{松永:['松永（シャッフル）']}},
   {title:'確認用の個別曲一',lines:[['吉田','確認用歌詞一'],['A','確認用歌詞二']],credit:'確認 / ロージークロニクル 作詞 テスト',groups:{吉田:['吉田（ロージ-クロニクル）'],A:['橋田','上村']}},
   {title:'確認用の個別曲二',lines:[['米村','確認用歌詞三']],credit:'確認 / OCHA NORMA 作詞 テスト'}
  ];
  const packet={app:'utacheck-live-addition',version:2,target:{groupName:'ハロコン',memberNames:['橋田','上村','吉田（ロージ-クロニクル）','松永（シャッフル）','米村']},
   show:{name:'テスト通し',id:'concert',ts:123,date:'2026-12-27',folderFromShowId:src.id},
   songs:items.map((parsed,i)=>({id:'qa-concert-'+i,parsed,originalSha256:String(i).repeat(64)}))};
  const op={type:'live-addition',id:'concert-prepared',packet,sha256:await PrivatePreparation.digest(packet)};
  const adapters={buildSong,memberNameKey:viewerMemberName,groupDisplayName};
  S=PrivatePreparation.apply(S,op,adapters).state;
  const first=S.songs.map(songDeliveryGroupId);
  if(PrivatePreparation.apply(S,op,adapters).state!==S)throw Error('repeated concert routing');
  selectShow('concert');Object.assign(U,{view:'live',songIdx:0,menu:null,sheet:null,picker:false,overview:false,allShows:false,showFilter:'',markOnly:false});
  renderPointers.clear();scrollingUntil=0;render(true);
  const alias=document.querySelectorAll('.blk .blkc').length;
  const labels=Array.from(document.querySelectorAll('[data-lyric-line] .lbl'),el=>el.textContent);
  U.menu={id:song().id,kind:'group'};renderSheet();
  const choices=Array.from(document.querySelectorAll('[data-act="m-setgroup"]'),b=>b.textContent.trim());
  U.menu=null;renderSheet();U.songIdx=1;render(true);
  const blocks=Array.from(document.querySelectorAll('.blk .blkc b'),el=>el.textContent.trim());
  S.notes.push({id:'qa-marker',songId:'qa-concert-1',showId:'concert',lineIdx:0,tags:['喉'],memo:'確認用コメント',memberIds:[song().lines[0].parts[0]],at:1});
  save();await saveNow();
  return {first,alias,labels,choices,blocks};
 });
 assert.equal(result.alias,0);assert.match(result.labels.join(''),/松永/);assert.deepEqual(result.blocks,['A']);
 assert.deepEqual(result.first.slice(1),['ros','och']);assert.equal(result.choices.some(x=>x.includes('冬ハロ')),false);
 assert.equal(result.choices.filter(x=>x==='ハロコン').length,1);
 await screenshot(page,width,'concert-roster-only');
 await page.reload();await page.waitForFunction(()=>normalStartupInitialized);
 const {wire,other,count,kept}=await page.evaluate(()=>({wire:publicationData('ros'),other:publicationData('och'),count:S.songs.length,
   kept:S.songs[0].blocks['松永'].length===1&&S.shows.find(sw=>sw.id==='concert').folder==='合同公演'}));
 assert.equal(count,3);assert(kept);assert.equal(wire.songs.length,1);assert.equal(other.songs.length,1);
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
  await screen.locator('.member-note').first().click();
  assert.deepEqual(await screen.evaluate(()=>[song().title,viewerMembers().some(x=>x.name==='吉田'),document.querySelectorAll('.blk .blkc').length]),['確認用の個別曲一',true,1]);
  assert.match(await screen.locator('[data-lyric-line="0"] .txt').innerText(),/確認用歌詞一/);
  await screenshot(screen,width,'concert-artist-received');
 }finally{await member.close();}
};
