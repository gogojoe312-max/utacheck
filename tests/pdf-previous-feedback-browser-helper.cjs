'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function checkPDFPreviousFeedback(page,width,{screenshot}) {
  const saved=await page.evaluate(async()=>{
    document.activeElement?.blur();
    await saveNow();
    return {state:JSON.stringify(S),ui:JSON.stringify(U),hold:startupRecoveryNetworkHold,look:prLook()};
  });
  const checkbox=page.locator('#pdf-include-previous');
  const preview=page.locator('#prpage');
  const current='今回だけの確認メモ', previous='元テイクの確認メモ';
  const exportPreview=async label=>{
    await page.locator('[data-act="doprint"]').click();
    await page.waitForFunction(()=>!U.pdfBuilding&&!!U.pdfExport?.blob);
    const rendered=await page.evaluate(async()=>{
      const bytes=new Uint8Array(await U.pdfExport.blob.arrayBuffer());
      await PrintPDF.prepareReader();pdfjsLib.GlobalWorkerOptions.workerSrc='vendor/pdf.worker.min.js';
      const doc=await pdfjsLib.getDocument({data:bytes.slice()}).promise;
      const sheet=await doc.getPage(1),viewport=sheet.getViewport({scale:1.5});
      const canvas=document.createElement('canvas');
      canvas.width=viewport.width;canvas.height=viewport.height;
      const ctx=canvas.getContext('2d');
      await sheet.render({canvasContext:ctx,viewport}).promise;
      // Compare the rendered sheet rather than PDF IDs and creation dates.
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
      const raster=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pixels)));
      const pages=doc.numPages;
      await doc.destroy();
      return {pages,raster,bytes:btoa(Array.from(bytes,b=>String.fromCharCode(b)).join(''))};
    });
    assert.equal(rendered.pages,1);
    const file=Buffer.from(rendered.bytes,'base64');
    assert.equal(file.subarray(0,5).toString(),'%PDF-');
    if(process.env.QA_OUTPUT) {
      fs.mkdirSync(process.env.QA_OUTPUT,{recursive:true});
      fs.writeFileSync(path.join(process.env.QA_OUTPUT,'pdf-feedback-'+label+'-'+width+'.pdf'),file);
    }
    await page.locator('.sheet [data-act="pdf-export-close"]').click();
    await page.waitForFunction(()=>!U.pdfExport);
    return rendered.raster;
  };
  try {
    const bytes=await page.evaluate(async()=>{
      S=Object.assign(structuredClone(S0),{viewer:false,recMode:false,autoPub:false,ghToken:'',bkGistId:'',src:'',
        groups:[{id:'pdf-artist',name:'合成検証',nopub:true},{id:'pdf-private',name:'配信しない',nopub:true}],groupId:'pdf-artist',
        shows:[{id:'pdf-rehearsal',groupId:'pdf-artist',name:'合成リハ',nopub:true}],showId:'pdf-rehearsal'});
      startupRecoveryNetworkHold=true;
      Object.assign(U,{view:'setup',menu:null,sheet:null,picker:false,overview:false,pick:[],songIdx:0,showFilter:'',focus:'',draw:false,markOnly:false});
      setPrLook('xl');renderPointers.clear();scrollingUntil=0;save();await saveNow();render(true);
      const book=XLSX.utils.book_new();
      const rows=[['合成の歌割確認曲'],['作詞：合成　作曲：合成'],['甲','履歴を確認する一行目'],['乙','今回の指摘を残す二行目'],['甲','合成歌詞の最後の行']];
      const sheet=XLSX.utils.aoa_to_sheet(rows);
      sheet['!cols']=[{wch:12},{wch:58}];
      XLSX.utils.book_append_sheet(book,sheet,'歌割');
      return Array.from(new Uint8Array(XLSX.write(book,{type:'array',bookType:'xlsx'})));
    });
    const chooser=page.waitForEvent('filechooser');
    await page.locator('[data-act="pickfile"]').click();
    await (await chooser).setFiles({name:'合成の歌割確認曲_歌割.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(bytes)});
    await page.waitForFunction(()=>!U.importing&&U.view==='live'&&song()?.lines.some(l=>l.t.includes('二行目')));
    const line=await page.evaluate(previous=>{
      const so=song(),prior={...structuredClone(so),id:'pdf-prior',take:1};
      so.from=prior.id;so.take=2;
      S.songs.unshift(prior);U.songIdx=1;
      const lineIdx=prior.lines.findIndex(l=>l.t.includes('一行目'));
      S.notes.push({id:'pdf-history',showId:S.showId,songId:prior.id,lineIdx,memberIds:prior.lines[lineIdx].parts,tags:['pitch'],memo:previous,at:1});
      S.memos[S.showId+'|'+so.id]='今回の合成総括';
      renderPointers.clear();scrollingUntil=0;save();render(true);
      return so.lines.findIndex(l=>l.t.includes('二行目'));
    },previous);
    await page.locator('[data-lyric-line="'+line+'"] .txt [data-c="1"]').click();
    await page.locator('#memo').fill(current);
    await page.locator('.note-close').click();
    await page.waitForFunction(()=>!U.sheet&&S.notes.length===2);
    const snapshot=()=>page.evaluate(()=>JSON.stringify([S.songs,S.notes,S.shows,S.memos,S.subs,S.gsubs]));
    await page.evaluate(async()=>{await saveNow();});
    const before=await snapshot();
    await page.locator('[data-act="songmenu"]').click();
    await page.locator('[data-act="m-pdf"]').click();
    await page.locator('[data-act="pdf-layout"][data-id="a4"]').click();await page.waitForSelector('#prpage .xlt');
    await page.waitForFunction(()=>!U.lookWait);
    await preview.locator('.prp').first().waitFor();
    assert.equal(await checkbox.count(),1,'The LIVE PDF preview needs a previous-feedback control');
    assert(await checkbox.isChecked());
    assert.equal(await preview.locator('.prp').count(),1);
    const withHistory=await exportPreview('with-history');
    await checkbox.click();
    await page.waitForFunction(()=>!document.querySelector('#prpage .prp'));
    const expectCurrentOnly=async()=>{
      assert.equal(await checkbox.isChecked(),false);
      assert.equal(await preview.locator('.prp').count(),0);
      assert.equal(await preview.locator('.prt').count(),1);
      assert((await preview.locator('.prt').innerText()).includes(current));
      assert((await preview.locator('.prm').innerText()).includes('今回の合成総括'));
      assert(!(await preview.innerText()).includes(previous));
    };
    await expectCurrentOnly();
    if(screenshot)await screenshot(page,width,'pdf-feedback-current-only');
    const currentOnly=await exportPreview('current-only');
    assert.notDeepEqual(currentOnly,withHistory,'Removing the history marker must change the saved sheet');
    await page.locator('[data-act="prlook"]').click();
    await page.waitForSelector('#prpage .prg');
    await expectCurrentOnly();
    await checkbox.click();
    await preview.locator('.prp').first().waitFor();
    await checkbox.click();
    await page.waitForFunction(()=>!document.querySelector('#prpage .prp'));
    await page.locator('[data-act="go-live"]').click();
    await page.waitForSelector('.pastmk');
    assert.equal(await snapshot(),before);
    await page.locator('[data-act="go-setup"]').click();
    await page.locator('[data-act="pickall"]').click();
    await page.locator('[data-act="pdfpicked"]').click();
    await page.waitForFunction(()=>document.querySelectorAll('#prpage .prs').length===2&&!U.lookWait);
    assert.equal(await checkbox.isChecked(),false);
    assert.equal(await preview.locator('.prp').count(),0);
    const pages=preview.locator('.prs');
    assert((await pages.nth(0).innerText()).includes(previous),'An explicitly selected earlier take keeps its own notes');
    assert((await pages.nth(1).innerText()).includes(current));
    assert(!(await pages.nth(1).innerText()).includes(previous));
    await checkbox.click();
    await pages.nth(1).locator('.prp').first().waitFor();
    assert.equal(await snapshot(),before);
    return {pdfHistoryOptional:true,pdfCurrentFeedbackAndSummaryPreserved:true,pdfPreviousTakeRemainsIndependent:true};
  } finally {
    await page.evaluate(async saved=>{
      closePdfExport();S=JSON.parse(saved.state);
      for(const key of Object.keys(U))delete U[key];
      Object.assign(U,JSON.parse(saved.ui));startupRecoveryNetworkHold=saved.hold;
      setPrLook(saved.look);renderPointers.clear();scrollingUntil=0;save();await saveNow();renderSheet();render(true);
    },saved);
  }
}
module.exports={checkPDFPreviousFeedback};
