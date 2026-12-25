'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
function capture(files, FileReader) {
  const source = fs.readFileSync(require.resolve('../app.js'),'utf8');
  const context=vm.createContext({FileReader, setTimeout, clearTimeout, compareSongTitles:(a,b)=>a.localeCompare(b)});
  for (const name of ['importTimeout','captureImportFiles']) {
    const start=source.indexOf('function '+name+'(');
    vm.runInContext(source.slice(start,source.indexOf('\n}',start)+2),context);
  }
  return context.captureImportFiles(files);
}
test('selection only buffers two files, even when many cloud files resolve immediately',async()=>{
  const reads=[];
  const items=capture(Array.from({length:20},(_,i)=>({name:String(i).padStart(2,'0')+'.xlsx',arrayBuffer:async()=>{reads.push(i);return new Uint8Array([i]).buffer;}})));
  assert.deepEqual(reads,[0,1]);
  for(const [i,item] of items.entries()){
    assert.equal(new Uint8Array((await item.take()).buffer)[0],i);
    assert.equal(reads.length,Math.min(i+2,items.length));
  }
});
test('provider fallback retries only a short read or NotReadableError, never an access denial',async()=>{
  const retries=[];
  class Reader {
    readAsArrayBuffer(file){retries.push(file.name);this.result=new ArrayBuffer(4);this.onload();}
  }
  const files=['M01','M02','M03','M04'].map((name,i)=>({name:name+'.xlsx',size:i===3?5:4,
    arrayBuffer:async()=>{if(i===0||i===3)return new ArrayBuffer(2);throw Object.assign(new Error('test'),{name:i===1?'NotReadableError':'NotAllowedError'});}}));
  const items=capture(files,Reader);
  assert.equal((await items[0].take()).buffer.byteLength,4);
  assert.equal((await items[1].take()).buffer.byteLength,4);
  assert.equal((await items[2].take()).error.name,'NotAllowedError');
  assert.match((await items[3].take()).error.message,/最後まで/);
  assert.deepEqual(retries,['M01.xlsx','M02.xlsx','M04.xlsx']);
});
test('oversized Excel reported before allocating its buffer',async()=>{
  let started=false;
  const [item]=capture([{name:'M01.xlsx',size:16*1024*1024+1,arrayBuffer:()=>{started=true;}}]);
  assert.match((await item.take()).error.message,/16MB/);
  assert.equal(started,false);
});
