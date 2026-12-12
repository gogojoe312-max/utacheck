'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');

async function checkBlockedMemberDelivery(owner,width,{browser}) {
  const gistId = '8'.repeat(32);
  const source = 'https://gist.githubusercontent.com/qa/'+gistId+'/raw/utacheck.json';
  const app = new URL(owner.url().split('#')[0]);
  const calls = [];
  let raw, perturbReads=false, readStarted=false, releaseRead;
  const readGate = new Promise(resolve=>{releaseRead=resolve;});
  await owner.route('https://api.github.com/gists/'+gistId,async route=>{
    const request = route.request();
    const method = request.method();
    const headers = {'access-control-allow-origin':app.origin,'access-control-allow-methods':'GET,PATCH,OPTIONS',
      'access-control-allow-headers':'Authorization,Accept,Content-Type,X-GitHub-Api-Version'};
    if(method==='OPTIONS')return route.fulfill({status:204,headers});
    assert.equal(request.headers().authorization,'Bearer synthetic-test-token');
    assert(['GET','PATCH'].includes(method));
    calls.push(method);
    if(method==='GET' && perturbReads) {
      // A changing private edit neither changes this audience nor enters its publication.
      await owner.evaluate(()=>{
        S.staffMemos['private-rehearsal-field']='非公開メモ'+performance.now();
        save();
      });
      if(!readStarted){readStarted=true;await readGate;}
    }
    if(method==='PATCH'){
      perturbReads=false;
      raw=request.postDataJSON().files['utacheck.json'].content;
    }
    await route.fulfill({status:200,contentType:'application/json',headers,body:JSON.stringify({
      id:gistId,public:false,files:{'utacheck.json':{content:raw,raw_url:source,truncated:false}}
    })});
  });
  const groupName='ロージークロニクル';
  raw = await owner.evaluate(({source,gistId,groupName})=>{
    clearTimeout(pushTimer);pushTimer=null;lastPushAt=0;
    S=Object.assign(structuredClone(S0),{viewer:false,recMode:false,ghToken:'',autoPub:false,
      deviceId:'browser-owner',deliveryOwnerDeviceId:'browser-owner',bkGistId:'',src:'',linkSrc:'',
      groups:[{id:'rosy',name:groupName,gistId,src:source,key:''},{id:'hold',name:'配信しない',nopub:true}],
      groupId:'rosy',showId:'prior',shows:[{id:'prior',groupId:'rosy',recoveredSourceShowId:'prior',name:'以前の合成公演',ts:1}],
      songs:[{id:'prior-song',groupId:'rosy',showId:'prior',title:'以前の合成曲',roster:['r'],blocks:{},
        lines:[{raw:'相馬',label:'相馬',t:'以前の合成歌詞',parts:['r']}]}],
      members:[{id:'r',name:'相馬'}],notes:[],pubNotes:[],rsongs:[],recs:{},plan:{slots:[]},
      staffMemos:{},subs:{},gsubs:{},memos:{},rosters:{},folderOrder:[]});
    Object.assign(U,{view:'live',allShows:false,songIdx:0,markOnly:false,menu:null,sheet:null,picker:false,overview:false});
    const initial=publicationData('rosy',undefined,true);
    S.groups[0].lastKey=payloadKey(initial);
    return JSON.stringify(initial);
  },{source,gistId,groupName});
  const baseline=createHash('sha256').update(raw).digest('hex');
  const member=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
  try {
    await member.route('**/*',route=>{
      const req=route.request(),url=new URL(req.url());
      if(req.method()==='GET' && url.origin===app.origin)return route.continue();
      if(req.method()==='GET' && url.origin+url.pathname===source)return route.fulfill({status:200,
        contentType:'application/json',headers:{'access-control-allow-origin':app.origin,'cache-control':'no-store'},body:raw});
      return route.abort();
    });
    const screen=await member.newPage();
    app.hash='g='+Buffer.from(JSON.stringify({src:source})).toString('base64url');
    await screen.goto(app.href);
    await screen.waitForFunction(()=>typeof normalStartupInitialized!=='undefined' && normalStartupInitialized && S.shows.some(sh=>sh.name==='以前の合成公演') && U.view==='summary');
    assert.deepEqual(await screen.evaluate(()=>SONGS().map(so=>so.title)),['以前の合成曲']);
    await owner.bringToFront();
    await owner.evaluate(async({gistId,source,baseline,groupName})=>{
      const makeSong=(id,title,showId,groupId,extra={})=>({id,title,showId,groupId,roster:['r'],blocks:{},
        lines:[{raw:'相馬',label:'相馬',t:title+'の歌詞',parts:['r']}],...extra});
      const gp={id:'gp',groupId:'hold',deliveryMode:'song',name:'2612/5 大阪GP（合成）',ts:Date.UTC(2026,11,5)};
      const older={id:'older',groupId:'rosy',name:'過去の合成公演',ts:Date.UTC(2026,10,20)};
      S.shows.push(older,gp);
      S.songs.push(makeSong('older-public','過去の公開曲','older','rosy'),
        makeSong('older-private','過去の非公開曲','older','rosy',{deliveryGroupId:''}));
      for(let n=1;n<=16;n++){
        const selected=n===7||n===12;
        S.songs.push(makeSong('gp-'+n,'合成曲'+n,'gp',selected?'rosy':'hold',
          selected?{deliveryGroupId:'rosy',memberDeliveryOverride:true}:{}));
      }
      for(const n of [7,8])S.notes.push({id:'gp-note-'+n,songId:'gp-'+n,showId:'gp',lineIdx:0,
        tags:['good'],from:0,to:1,memo:n+'曲目の合成指摘',memberIds:['r'],at:n});
      const hash='a'.repeat(64);
      S.recoveredShowSources={[hash]:{source:{sha256:hash},focusGroupId:'rosy'}};
      S.recoveryDelivery={version:2,targets:[{groupId:'rosy',groupName,gistId,src:source,sourceSha256:hash,
        expectedRemoteSha256:baseline,sourceShowIds:['prior'],showIds:['prior'],managedLocalShowIds:['prior'],
        preservedShowIds:[],heldLocalShowIds:[],status:'blocked',lastFailure:'保留中の合成公演'}]};
      startupRecoveryNetworkHold=true;
      await idbPut('recovery:network-hold:v1',{v:1,seq:1,slot:1,copyKey:'preserved:recovery:v1:'+hash,sourceKind:'cloud-publication'});
      S.ghToken='synthetic-test-token';S.autoPub=true;S.groupId='rosy';S.showId='gp';
      U.view='live';U.songIdx=6;
      rememberViewSelection();save();await saveNow();
      if(saveErr)throw Error('Owner fixture did not persist');
    },{gistId,source,baseline,groupName});
    await owner.reload();
    await owner.waitForFunction(()=>typeof normalStartupInitialized!=='undefined' && normalStartupInitialized && startupRecoveryNetworkHold);
    await owner.waitForFunction(()=>{
      const group=S.groups.find(g=>g.id==='rosy'),target=S.recoveryDelivery?.targets[0];
      return target?.status==='ready' && group.lastKey && JSON.parse(group.lastKey).notes?.some(n=>n.memo==='7曲目の合成指摘') && !group.publishKeyPending;
    },null,{timeout:60000});
    assert.deepEqual(calls.filter(method=>method==='PATCH'),['PATCH']);
    assert(calls.slice(calls.indexOf('PATCH')+1).includes('GET'),'Owner confirmed the PATCH by reading the bound Gist');
    const wire=JSON.parse(raw),titles=wire.songs.map(so=>wire.lib[so.libIdx].title);
    assert.deepEqual([...titles].sort(),['以前の合成曲','過去の公開曲','合成曲7','合成曲12'].sort());
    assert.deepEqual(wire.notes.map(n=>[titles[n.songIdx],n.tags,n.from,n.to,n.memo]),[['合成曲7',['good'],0,1,'7曲目の合成指摘']]);
    const local=await owner.evaluate(()=>[S.songs.length,S.notes.length]);
    assert.deepEqual(local,[19,2]);
    await screen.bringToFront();
    // A member who already opened the link receives both selected songs with no reload.
    await screen.waitForFunction(()=>S.shows.some(sh=>sh.name==='2612/5 大阪GP（合成）'),null,{timeout:45000});
    const show=screen.locator('#summary-show option',{hasText:'2612/5 大阪GP（合成）'});
    await screen.locator('#summary-show').selectOption(await show.getAttribute('value'));
    assert.deepEqual(await screen.evaluate(()=>SONGS().map(so=>so.title)),['合成曲7','合成曲12']);
    const note=screen.locator('.member-note').filter({hasText:'7曲目の合成指摘'});
    await note.click();
    const lyric=screen.locator('[data-lyric-line="0"] .txt [data-c]');
    assert.equal((await lyric.allTextContents()).join(''),'合成曲7の歌詞');
    await screen.locator('[data-act="next"]').click();
    assert.equal((await lyric.allTextContents()).join(''),'合成曲12の歌詞');
    // Continue the rehearsal on a reconnected editor with the original recipient still open.
    await owner.bringToFront();
    await owner.evaluate(()=>{
      S.groupId='rosy'; S.showId='gp';
      Object.assign(U,{view:'live',songIdx:SONGS().findIndex(so=>so.id==='gp-7'),menu:null,sheet:null,picker:false,overview:false});
      renderPointers.clear();scrollingUntil=0;render(true);
    });
    const commit=async text=>{
      await owner.locator('[data-lyric-line="0"] .txt [data-c="1"]').click();
      await owner.locator('#memo').fill(text);await owner.locator('.note-close').click();
      await owner.waitForFunction(()=>!U.sheet);
    };
    perturbReads=true;
    await commit('リハ中の合成指摘一');
    for(let i=0;i<200&&!readStarted;i++)await owner.waitForTimeout(100);
    assert(readStarted,'A committed rehearsal note reached the bound destination preflight');
    await commit('リハ中の合成指摘二');
    releaseRead();
    await owner.waitForFunction(()=>{
      const group=S.groups.find(g=>g.id==='rosy');
      return !group.publishKeyPending && S.recoveryDelivery.targets[0].status==='ready'
        && JSON.parse(group.lastKey).notes.some(note=>note.memo==='リハ中の合成指摘二');
    },null,{timeout:45000});
    const received=JSON.parse(raw);
    for(const memo of ['リハ中の合成指摘一','リハ中の合成指摘二']){
      assert(received.notes.some(note=>note.memo===memo));
    }
    assert(!raw.includes('非公開メモ'));
    assert(calls.slice(calls.lastIndexOf('PATCH')+1).includes('GET'));
    await screen.bringToFront();await screen.reload();
    const receivedShow=screen.locator('#summary-show option',{hasText:'2612/5 大阪GP（合成）'});
    await receivedShow.waitFor({state:'attached'});
    await screen.locator('#summary-show').selectOption(await receivedShow.getAttribute('value'));
    for(const memo of ['リハ中の合成指摘一','リハ中の合成指摘二']){
      await screen.locator('.member-note').filter({hasText:memo}).waitFor();
    }
    return {blockedRecoveryResumesOnStartup:true,openMemberReceivesOnlySelectedSongs:true,reconnectedRehearsalEditsDuringPreflight:true};
  } finally { perturbReads=false;releaseRead();await member.close(); }
}
module.exports={checkBlockedMemberDelivery};
