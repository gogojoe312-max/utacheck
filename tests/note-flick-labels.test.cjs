'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../app.js'),'utf8');
const input=source.slice(source.indexOf('const KEY ='),source.indexOf('function renderQuickMenu'));
const ctx=vm.createContext({});
vm.runInContext(input,ctx);
const parse=text=>JSON.parse(JSON.stringify(ctx.parseNoteInput(text)));
const labels=text=>parse(text).tags.map(id=>vm.runInContext('tagName('+JSON.stringify(id)+')',ctx));

test('performance shorthand accepts four directions in kana, IME and exact display spellings',()=>{
  for(const [label,examples] of [
    ['長さ揃える',['ながさ','長さ','そろ','ナガサ','ながさそろえる','長さそろえる']],
    ['喉',['のど','ノド','ﾉﾄﾞ']],
    ['ハモ歌う',['はも','ハモ','ﾊﾓ','はもうたう','ハモうたう','はも歌う']],
    ['がならない',['がな','ガナ','ｶﾞﾅ','ガナらない']]
  ]) for(const text of [label,...examples]){
    assert.deepEqual(labels(text),[label],text);
    assert.equal(parse(text).memo,'');
  }
  assert.deepEqual(parse('ながさ そろ 長さ揃える').tags,['lenEq']);
  assert.deepEqual(labels('ながさ、のど ハモ／がな・喉'),['長さ揃える','喉','ハモ歌う','がならない']);
});

test('neighboring abbreviations and free text retain their existing meaning',()=>{
  assert.deepEqual(labels('なが がら うた そろ'),['長い','ガラつき','歌う','長さ揃える']);
  for(const text of ['長さを揃えなくていい','喉に力を入れない','はも ここだけ伸ばす','ハモ歌うのは次から','がなる','がなり','がならないように\n最後まで','のどを休める']){
    assert.deepEqual(parse(text),{tags:[],memo:text});
  }
});
