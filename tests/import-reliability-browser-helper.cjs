'use strict';
const assert = require('node:assert/strict');
const XLSX = require('../vendor/xlsx.full.min.js');

function fixture(i) {
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([['甲','合成歌詞の最初'+i],['乙','合成歌詞の最後'+i]]);
  if (i === 1) {
    sheet.A20001 = {t:'s',v:'表外の値'};
    sheet['!ref'] = 'A1:B20001';
  }
  XLSX.utils.book_append_sheet(book,sheet,'歌割');
  return {name:'M0'+i+'.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer:Buffer.from(XLSX.write(book,{type:'array',bookType:'xlsx',compression:true}))};
}
async function checkImportReliability(page,width,{screenshot}) {
  const saved = await page.evaluate(async()=>{
    document.activeElement?.blur();
    await saveNow();
    return {state:JSON.stringify(S),ui:JSON.stringify(U),hold:startupRecoveryNetworkHold};
  });
  try {
    await page.evaluate(async()=>{
      S={...structuredClone(S0),viewer:false,recMode:false,autoPub:false,ghToken:'',src:'',bkGistId:'',
        groupId:'import-live',showId:'import-test',groups:[{id:'import-live',name:'合成取込',nopub:true}],
        shows:[{id:'import-test',groupId:'import-live',name:'合成公演',nopub:true}],
        songs:[],rsongs:[],notes:[],pubNotes:[],members:[],plan:{slots:[]}};
      startupRecoveryNetworkHold=true;
      Object.assign(U,{view:'setup',songIdx:0,menu:null,sheet:null,picker:false,overview:false,showFilter:'',draw:false,fileReport:null});
      renderPointers.clear();scrollingUntil=0;save();await saveNow();render(true);
    });
    const picking = page.waitForEvent('filechooser');
    await page.locator('[data-act="pickfile"]').click();
    const batch=[3,1,4,2].map(fixture);
    await (await picking).setFiles(batch);
    const dialog=page.getByRole('dialog',{name:'ファイル処理結果'});
    await dialog.waitFor();
    assert.match(await dialog.innerText(),/成功 3件.*失敗 1件/);
    assert.match(await dialog.innerText(),/M01.xlsx.*[\s\S]*A1:B20001/);
    await screenshot(page,width,'live-import-sparse-report');
    await dialog.locator('button.chip[data-act="closemenu"]').click();
    await page.locator('[data-lyric-line] .txt').first().waitFor();
    assert.match(await page.locator('#app').innerText(),/合成歌詞の最後4/);
    const songs = await page.evaluate(()=>JSON.parse(JSON.stringify(S.songs)));
    assert.deepEqual(songs.map(s=>s.title),['M02','M03','M04']);
    await page.reload();
    await page.waitForFunction(()=>normalStartupInitialized);
    const restored=await page.evaluate(async()=>({
      songs:JSON.parse(JSON.stringify(S.songs)),
      originals:await Promise.all(S.songs.map(async s=>[...new Uint8Array(await(await getOriginalExcel(s)).arrayBuffer())]))
    }));
    assert.deepEqual(restored.songs,songs);
    restored.originals.forEach((data,i)=>assert.deepEqual(Buffer.from(data),batch.find(f=>f.name===songs[i].title+'.xlsx').buffer));
    return {liveImportSparseFailureIsolated:true,liveBatchLyricsAndBytesReloaded:true};
  }finally{
    await page.evaluate(async saved=>{
      S=JSON.parse(saved.state);Object.keys(U).forEach(k=>delete U[k]);Object.assign(U,JSON.parse(saved.ui));
      startupRecoveryNetworkHold=saved.hold;saveErr=false;renderPointers.clear();scrollingUntil=0;save();await saveNow();
      window.qaContent=()=>JSON.stringify(Object.fromEntries(['groups','shows','songs','rsongs','notes','memos','staffMemos','recs','plan'].map(k=>[k,S[k]])));
      render(true);
    },saved);
  }
}
module.exports={checkImportReliability};
