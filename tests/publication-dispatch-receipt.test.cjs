'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), {webcrypto} = require('node:crypto');
const app = fs.readFileSync(require.resolve('../app.js'),'utf8');
const block = (start,end) => { const a=app.indexOf(start), b=app.indexOf(end,a); assert(a>=0 && b>a); return app.slice(a,b); };
const initial = {version:1,groupName:'fixture',shows:[{id:'show'}],songs:[{showId:'show',title:'fixture'}],notes:[]};
function fixture() {
  let remote=JSON.stringify(initial), saved, mode='ok', patches=0;
  const group={id:'g',gistId:'fixture',src:'https://example.test/member',lastKey:JSON.stringify(initial)};
  let state={groups:[group],shows:initial.shows,ghToken:'test',data:structuredClone(initial)};
  async function fetch(url,opts) {
    if (opts.method!=='PATCH') return {ok:true,json:async()=>({files:{'utacheck.json':{content:remote}}})};
    patches++;
    if (mode==='denied') return {ok:false,status:401,text:async()=>'fixture denied'};
    if (mode!=='lost-before-apply') remote=JSON.parse(opts.body).files['utacheck.json'].content;
    if (mode.startsWith('lost-')) throw TypeError('synthetic connection interrupted');
    return {ok:true,json:async()=>({})};
  }
  function open() {
    const c=vm.createContext({S:state,fetch,URL,TextEncoder,crypto:webcrypto,AbortController,setTimeout,clearTimeout,
      recordingInboxCanWrite:()=>true,recordingInboxAdmitWriter:()=>()=>{},privateDeliveryGroup:g=>!!g?.nopub,
      gistRawSource:()=>null,publicationData:()=>structuredClone(state.data),unresolvedPublicationShows:()=>[],
      wrap:async data=>data,save:()=>{},saveNow:async()=>{saved=JSON.stringify(state);},stateRevision:1});
    vm.runInContext(block('async function gh(path, opts)','// raw_url は'),c);
    vm.runInContext(block('async function verifyPublicationSnapshot(','// 送りすぎるとGitHub'),c);
    const start=app.indexOf('async function backupDigest(');vm.runInContext(app.slice(start,app.indexOf('\n}',start)+2),c);
    vm.runInContext(block('let pendingCheck = null;', '// アプリを開いている間'),c);
    return c;
  }
  let c=open();
  return {get c(){return c;},get state(){return state;},get group(){return state.groups[0];},get patches(){return patches;},
    get remote(){return JSON.parse(remote);},wire(raw){remote=raw;},mode(next){mode=next;},
    async lose(next='lost-after-apply') {mode=next;state.data.notes.push('fixture first');await assert.rejects(c.gistPush('g',false),e=>e.publicationUnknown===true);mode='ok';},
    reopen(){state=JSON.parse(saved || JSON.stringify(state));c=open();}};
}
test('a lost PATCH response survives native state reload and lets the next note through',async()=>{
  const f=fixture();await f.lose();assert.equal(f.patches,1);
  assert.deepEqual(Object.keys(f.group.publicationAttempt).sort(),['before','gistId','sent','src']);
  assert.match(f.group.publicationAttempt.sent,/^[a-f0-9]{64}$/);f.reopen();f.state.data.notes.push('fixture second');
  assert.equal(await f.c.gistPush('g',false),'sent');assert.equal(f.patches,2);
  assert.deepEqual(f.remote.notes,['fixture first','fixture second']);assert.equal(f.group.publicationAttempt,undefined);
});
test('the issued payload already on the destination is acknowledged without a duplicate write',async()=>{
  const f=fixture();await f.lose();f.reopen();
  assert.equal(await f.c.gistPush('g',false),'same');assert.equal(f.patches,1);assert.equal(f.c.hasPending(),false);
});
test('an undone unsent note still reconciles its unknown write even when the old signature matches',async()=>{
  const f=fixture();await f.lose();f.reopen();f.state.data.notes=[];assert.equal(f.c.hasPending(),true);
  await f.c.gistPush('g',false);assert.deepEqual(f.remote.notes,[]);assert.equal(f.patches,2);
});
test('an undispatched read or encryption failure cannot create a receipt, and a definite rejection clears it',async()=>{
  const f=fixture();f.state.data.notes.push('fixture');
  const wrap=f.c.wrap;f.c.wrap=async()=>{throw Error('fixture encryption');};
  await assert.rejects(f.c.gistPush('g',false),/fixture encryption/);assert.equal(f.group.publicationAttempt,undefined);assert.equal(f.patches,0);
  f.c.wrap=wrap;f.mode('denied');await assert.rejects(f.c.gistPush('g',false),e=>e.status===401);
  assert.equal(f.group.publicationAttempt,undefined);
});
test('a rejected connection with an unchanged server baseline can send the latest notes',async()=>{
  const f=fixture();await f.lose('lost-before-apply');f.reopen();f.state.data.notes.push('fixture second');
  assert.equal(await f.c.gistPush('g',false),'sent');assert.deepEqual(f.remote.notes,['fixture first','fixture second']);
});
test('a foreign write cannot be adopted using an old local receipt',async()=>{
  const f=fixture();await f.lose();f.reopen();f.wire(JSON.stringify({...f.remote,notes:['fixture other editor']}));
  await assert.rejects(f.c.gistPush('g',true),e=>e.code==='PUBLICATION_SOURCE_CHANGED');
  assert.equal(f.patches,1);assert(f.group.publicationAttempt);assert.deepEqual(f.remote.notes,['fixture other editor']);
});
test('an opt-out or new encryption setting survives reconciliation',async()=>{
  const f=fixture();await f.lose();f.reopen();f.group.nopub=true;
  assert.equal(await f.c.gistPush('g',false),'skip');assert.equal(f.patches,1);assert(f.group.publicationAttempt);
  f.group.nopub=false;f.group.key='new-test-key';f.group.publishKeyPending=true;
  f.c.wrap=async data=>({...data,fixtureNewCipher:true});
  assert.equal(await f.c.gistPush('g',false),'sent');assert.equal(f.remote.fixtureNewCipher,true);assert.equal(f.patches,2);
});

test('the LIVE header stays pending after reload and undo until this destination acknowledges the outstanding write',async()=>{
  const f=fixture();await f.lose();f.reopen();f.state.data.notes=[];
  vm.runInContext(block('function recoveryPublicationHolds()','function renderPublishStatus()'),f.c);
  assert.equal(f.c.publicationStatusText('g'),'未送信');
  const {src}=f.group;
  f.group.src='https://example.test/other';
  assert.equal(f.c.publicationStatusText('g'),'配信内容を確認済み');
  f.group.src=src;
  f.c.startupRecoveryNetworkHold=true;
  f.c.RecoveryDelivery={canPublish:()=>true,pending:()=>false};
  assert.equal(f.c.publicationStatusText('g'),'配信内容を確認済み');
  f.c.startupRecoveryNetworkHold=false;
  assert.equal(await f.c.gistPush('g',false),'sent');
  assert.equal(f.c.publicationStatusText('g'),'配信内容を確認済み');
});

function legacyOwner(f) {
  const identity={src:f.group.src,authorId:'rehearsal-owner'};
  Object.assign(f.state,{deviceId:identity.authorId,deliveryOwnerDeviceId:identity.authorId,autoPub:true});
  Object.assign(f.state.data,identity);
  f.group.lastKey=f.c.payloadKey(f.state.data);
  return structuredClone(f.state.data);
}
test('a pre-receipt editor can confirm its matching previous send and append later feedback',async()=>{
  const f=fixture(), base=legacyOwner(f);
  f.wire(JSON.stringify({...base,notes:['one']}));
  f.state.data.notes=['one'];
  assert.equal(await f.c.gistPush('g',false),'same');assert.equal(f.patches,0);
  f.group.lastKey=f.c.payloadKey(base);
  f.state.data.notes.push('two');
  assert.equal(await f.c.gistPush('g',false),'sent');assert.deepEqual(f.remote.notes,['one','two']);assert.equal(f.patches,1);
});
test('an earlier editor cannot overwrite a changed recipient or unrelated remote feedback without proof',async()=>{
  for (const change of [data=>{data.authorId='another owner';}, data=>{data.notes=['other feedback'];}, data=>{data.groupName='different';}]) {
    const f=fixture(),base=legacyOwner(f), remote={...base,notes:['one']};
    change(remote);f.wire(JSON.stringify(remote));f.state.data.notes=['one','two'];
    await assert.rejects(f.c.gistPush('g',false),e=>e.code==='PUBLICATION_SOURCE_CHANGED');assert.equal(f.patches,0);
  }
});
test('privacy changes during a normal live preflight invalidate its unissued body, while appended notes still advance',async()=>{
  for (const mode of ['withdraw','hide','off','append']) {
    const f=fixture(),base=legacyOwner(f);f.wire(JSON.stringify(base));
    f.state.data.notes=['one']; const wrap=f.c.wrap;
    f.c.wrap=async d=>{
      if(mode==='withdraw')f.state.data.notes=[];
      if(mode==='hide')f.state.data.songs=[];
      if(mode==='off')f.state.autoPub=false;
      if(mode==='append')f.state.data.notes.push('two');
      ++f.c.stateRevision;return wrap(d);
    };
    assert.equal(await f.c.gistPush('g',false),mode==='append'?'sent':'queued');
    assert.equal(f.patches,mode==='append'?1:0);
    if(mode==='append'){
      assert.deepEqual(f.remote.notes,['one']);f.c.wrap=wrap;
      await f.c.gistPush('g',false);assert.deepEqual(f.remote.notes,['one','two']);
    } else assert.equal(f.group.publicationAttempt,undefined);
  }
});
