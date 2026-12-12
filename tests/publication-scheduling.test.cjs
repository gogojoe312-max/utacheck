'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const source = readFileSync(require.resolve('../app.js'), 'utf8');
const schedule = source.slice(source.indexOf('function schedulePush()'), source.indexOf('// 1つのグループにだけ送る'));
const timerStart = source.indexOf('// アプリを開いている間、自動でやりとりする');
const timerEnd = source.indexOf('}, 6000);', timerStart);
assert(timerStart >= 0 && timerEnd > timerStart && schedule.includes('function schedulePush()'));

function fixture() {
  let now = 10000, nextId = 0, interval, online;
  const timers = new Map(), sends = [];
  const context = vm.createContext({
    S:{ghToken:'fixture', groups:[{gistId:'fixture'}], autoPub:true}, U:{},
    preview:false, VIEW:()=>false, recordingInboxCanWrite:()=>true, document:{hidden:false},
    renderPointers:new Set(), scrollingUntil:0, typingNow:()=>false,
    window:{addEventListener(name,fn){ if (name === 'online') online=fn; }},
    Date:class extends Date { static now(){return now;} }, pushTimer:null, lastPushAt:0, pushState:'', publishInFlight:false,
    setTimeout(fn,delay) { const id=++nextId; timers.set(id,{fn,at:now+delay}); return id; },
    clearTimeout(id) { timers.delete(id); },
    setInterval(fn) { interval=fn; }
  });
  let revision = 0, delivered = 0;
  context.hasPending = () => delivered < revision;
  context.doPush = () => {
    if (context.publishInFlight) return;
    context.lastPushAt = now;
    sends.push({at:now,revision});
    delivered = revision;
  };
  vm.runInContext(schedule,context);
  const onlineStart = source.indexOf('window.addEventListener("online"');
  vm.runInContext(source.slice(onlineStart,source.indexOf('// 変わっていない相手には送らない',onlineStart)),context);
  vm.runInContext(source.slice(timerStart,timerEnd+'}, 6000);'.length),context);
  function advance(until) {
    while (now < until) {
      now += 100;
      for (const [id,task] of timers) {
        if (task.at > now) continue;
        timers.delete(id); task.fn();
      }
      if (now % 6000 === 0) interval();
    }
  }
  return {context,sends,advance,online:()=>online(),edit(){ revision++; context.schedulePush(); },tick:()=>interval()};
}

test('a continuous rehearsal sends the first batch on time and drains the last edit while a field stays focused',()=>{
  const f = fixture(); f.context.typingNow = () => true;
  // Commit another note every two seconds, sooner than the three-second send timer.
  for (let at=10000; at<=42000; at+=2000) { f.advance(at); f.edit(); }
  f.advance(52000);
  assert.equal(f.sends[0]?.at,13000);
  assert.equal(f.sends.at(-1)?.revision,17);
  assert(f.sends.length >= 2 && f.sends.every((s,i)=>i===0 || s.at-f.sends[i-1].at>=8000));
});

test('an edit made during an in-flight publish drains while the song picker remains open',()=>{
  const f = fixture(); f.context.U.picker = 'songs'; f.context.publishInFlight = true;
  f.edit(); f.advance(15000); assert.equal(f.sends.length,0);
  f.context.publishInFlight = false; f.advance(18000);
  assert.deepEqual(f.sends,[{at:18000,revision:1}]);
});

test('additional edits honor the existing rate-limit retry timer',()=>{
  const f = fixture();
  f.context.pushState = '順番待ち';
  f.context.pushTimer = f.context.setTimeout(()=>{f.context.pushTimer=null; f.context.doPush(true);},45000);
  f.edit(); f.advance(18000); f.edit(); f.advance(54000);
  assert.equal(f.context.pushState,'順番待ち');
  assert.deepEqual(f.sends,[]);
  f.advance(56000); assert.deepEqual(f.sends,[{at:55000,revision:2}]);
});

test('switching automatic publication off or hiding the app before dispatch keeps pending notes local',()=>{
  for (const stop of [c=>{c.S.autoPub=false;},c=>{c.document.hidden=true;},c=>{c.preview=true;}]) {
    const f = fixture(); f.edit(); stop(f.context); f.advance(22000);
    assert.deepEqual(f.sends,[]);
  }
});

test('reconnection uses the saved content difference after relaunch and respects active retry deadlines',()=>{
  const f = fixture();
  f.context.hasPending=()=>true; // An unsent note is saved. Status text is empty on a new launch.
  f.online(); assert.deepEqual(f.sends,[{at:10000,revision:0}]);
  f.context.lastPushAt=0;
  f.context.pushState='未送信';
  f.context.pushTimer=f.context.setTimeout(()=>{},45000);
  f.online(); assert.equal(f.sends.length,1);
  f.context.pushTimer=null;
  for (const stop of [c=>{c.S.autoPub=false;},c=>{c.document.hidden=true;},c=>{c.preview=true;}]) {
    const other = fixture(); other.context.hasPending=()=>true;
    other.context.pushState='未送信'; stop(other.context); other.online(); assert.deepEqual(other.sends,[]);
  }
});

test('queued automatic rate-limit retries recheck visibility, owner preview and the automation setting',async()=>{
  const statusStart = source.indexOf('const groupSendAttempts =');
  const statusEnd = source.indexOf('function publicationStatusText(',statusStart);
  const publishStart = source.indexOf('async function publishGroups(');
  const publishEnd = source.indexOf('window.addEventListener("online"',publishStart);
  for (const stop of [c=>{c.S.autoPub=false;},c=>{c.document.hidden=true;},c=>{c.preview=true;},()=>{}]) {
    const f = fixture(), c = f.context;
    Object.assign(c,{privateDeliveryGroup:()=>false,publicationStatusText:()=>c.pushState,
      recoveryPublicationHolds:()=>[],renderPublishStatus(){},publishIssues:[],limitedAt:'',
      gistPush:async()=>{ throw Object.assign(new Error('fixture'),{status:429,after:43}); }});
    vm.runInContext(source.slice(statusStart,statusEnd),c);
    vm.runInContext(source.slice(publishStart,publishEnd),c);
    await c.publishGroups(true); assert.match(c.pushState,/順番待ち/);
    stop(c); f.advance(56000);
    assert.equal(f.sends.length,c.S.autoPub && !c.document.hidden && !c.preview ? 1 : 0);
  }
});
