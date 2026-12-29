'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

async function checkPhonePDF(page,width,{screenshot}={}) {
  const saved=await page.evaluate(async()=>{
    document.activeElement?.blur();
    await saveNow();
    return {state:JSON.stringify(S),ui:JSON.stringify(U),hold:startupRecoveryNetworkHold};
  });
  const snapshot=()=>page.evaluate(()=>JSON.stringify([S.shows,S.songs,S.members,S.subs,S.gsubs,S.notes,S.pubNotes,S.memos,S.staffMemos,S.recs]));
  const phone=page.locator('#prpage[data-layout="phone"] .prs');
  const history=page.locator('#pdf-include-previous');
  try {
    // Eighty visible rows plus a reversible cut. Both takes keep the same
    // source cells, so the selected take and Unicode range matter.
    const expected=await page.evaluate(async()=>{
      const groupId='pdf-group',showId='pdf-live';
      S={...structuredClone(S0),autoPub:false,deviceId:'pdf-owner',groupId,showId,
        groups:[{id:groupId,name:'合成グループ'}],shows:[{id:showId,groupId,name:'合成公演'}],
        recs:{kept:{size:12,dur:3}}};
      startupRecoveryNetworkHold=true;
      const lyrics=Array.from({length:80},(_,i)=>'合成歌詞'+(i+1)+'・折り返す長い文字列を末尾まで確認');
      lyrics[1]='😀合成歌詞の文字指定';
      lyrics[79]='最終行 FINAL-80';
      const lines=lyrics.map((text,i)=>[i%2?'乙':'甲',text]);
      lines.splice(8,0,['乙','非表示の歌詞']);
      const prior={...buildSong({title:'合成の長い曲',groups:{A:['甲'],B:['乙'],'仮名':['甲']},lines:lines.map(([name,t],i)=>[name,t,'A'+(i+1),'B'+(i+1)]),
        displayCuts:[{lineIdx:8,hidden:true,sourceCut:false}]}),id:'pdf-before',groupId,showId,take:1};
      const current={...structuredClone(prior),id:'pdf-now',from:prior.id,take:2};
      S.songs=[prior,current];
      const note=(so,lineIdx,memo)=>({id:'pdf-note-'+lineIdx,songId:so.id,showId,lineIdx,
        memberIds:so.lines[lineIdx].parts,tags:['pitch'],memo,at:lineIdx+1});
      S.notes=[note(prior,0,'旧テイク'),{...note(current,1,'今回の指摘'),from:1,to:2},
        note(current,8,'非表示の指摘'),note(current,80,'最後の指摘')];
      S.staffMemos[showId+'|'+current.id]='スタッフ限定';
      Object.assign(U,{view:'live',songIdx:1,menu:null,sheet:null,picker:false,overview:false,pick:[],
        focus:'',markOnly:false,draw:false,printIncludePrevious:true,pdfLayout:undefined});
      renderPointers.clear();scrollingUntil=0;pendingRender=false;
      save();await saveNow();render(true);
      const other={...structuredClone(prior),id:'outside',showId:'elsewhere',title:'M09 合成の長い曲'};
      const old={...structuredClone(prior),id:'local',showId:'near'};
      const target={...structuredClone(current),title:'M03 合成の長い曲',from:null};
      const original=S;
      try {
        S={...S,shows:[...S.shows,{id:'near',folder:'same'},{id:'elsewhere',folder:'other'}],
          songs:[old,other,target],notes:[]};
        S.shows[0]={...S.shows[0],folder:'same'};
        const when=Date.UTC(2026,11,24);
        S.notes=[{...note(old,0,'older'),showId:old.showId,ts:when-10000},
          {...note(other,0,'latest'),showId:other.showId,ts:when},
          {...note(other,1,'different singer'),showId:other.showId,ts:when+1}];
        target.lines[1].parts=target.lines[0].parts;
        target.lines.unshift({t:'追加行',parts:[]});
        const hits=lastFeedback(target);
        if(hits.length!==1||hits[0].memo!=='latest'||hits[0].lineIdx!==1||hits[0].previousDate!=='12/24')throw Error('Cross-folder feedback selection failed');
      } finally {S=original;}
      return lyrics;
    });

    async function inspectPreview() {
      await phone.first().waitFor();
      assert.equal(await phone.count(),1,'One page for the selected take');
      const view=await phone.evaluate(async sheet=>{
        await document.fonts.ready;
        const box=sheet.getBoundingClientRect(),family=getComputedStyle(document.body).fontFamily;
        const all=selector=>Array.from(sheet.querySelectorAll(selector));
        const rows=all('.phone-lyric');
        const bad=all('.phone-who,.phone-lyric,.phone-note,.phone-previous').filter(el=>{
          const r=el.getBoundingClientRect();
          return r.left<box.left-1||r.right>box.right+1||r.bottom>box.bottom+1||
            getComputedStyle(el).fontFamily!==family;
        });
        const lyrics=rows.map(row=>row.textContent.replace(/\u00a0/g,' '));
        return {lyrics,who:all('.phone-who').map(el=>el.innerText.trim()),text:sheet.innerText,
          notes:all('.phone-note').map(el=>el.innerText),previous:all('.phone-previous').length,
          marked:Array.from(rows[1]?.querySelectorAll('u')||[],el=>el.textContent).join(''),
          fits:box.left>=-1&&box.right<=innerWidth+1,bad:bad.slice(0,3).map(el=>el.outerHTML),
          height:box.height,aspect:box.height/box.width,
          size:rows.length?parseFloat(getComputedStyle(rows[0]).fontSize)*box.width/sheet.offsetWidth:0};
      });
      assert.deepEqual(view.lyrics,expected);
      assert.doesNotMatch(view.text,/仮名/);
      assert.match(view.text,/A\s+甲.*B\s+乙/s);
      assert.equal(await phone.locator('.phone-note').first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 107, 74)');
      assert.equal(await phone.locator('.phone-lyric u').first().evaluate(el=>getComputedStyle(el).borderBottomColor),'rgb(255, 107, 74)');
      assert.equal(await phone.locator('.phone-who').first().evaluate(el=>getComputedStyle(el).color),'rgb(0, 0, 0)');
      assert.deepEqual(view.who.slice(0,2),['甲','乙']);
      assert.equal(view.marked,'合成','Underline follows Unicode characters, not UTF-16 units');
      assert.match(view.notes.join(' '),/旧テイク.*今回の指摘.*最後の指摘/s);
      assert.equal(view.previous,1);
      assert.doesNotMatch(view.text,/非表示の歌詞|非表示の指摘|スタッフ限定/);
      assert.deepEqual(view.bad,[],'All phone content fits and uses the app font');
      assert(view.fits&&view.height>2500&&view.size>=14,'Phone preview should grow vertically without shrinking text');
      return view.aspect;
    }

    const before=await snapshot();
    await page.locator('.song-header [data-act="songmenu"]').click();
    await page.locator('[data-act="m-pdf"]').click();
    await inspectPreview();
    if(screenshot)await screenshot(page,width,'phone-pdf-owner');
    await history.uncheck();
    await phone.locator('.phone-previous').waitFor({state:'detached'});
    assert.match(await phone.innerText(),/今回の指摘/);
    assert.doesNotMatch(await phone.innerText(),/旧テイク/);
    await history.check();
    await phone.locator('.phone-previous').waitFor();
    await page.locator('[data-act="pdf-layout"][data-id="a4"]').click();
    await page.locator('#prpage[data-layout="a4"] .prs .prbox').waitFor();
    await page.locator('[data-act="pdf-layout"][data-id="phone"]').click();
    const aspect=await inspectPreview();

    await page.locator('[data-act="doprint"]').click();
    await page.waitForFunction(()=>!U.pdfBuilding&&!!U.pdfExport?.blob);
    const pdf=await page.evaluate(async keep=>{
      const data=new Uint8Array(await U.pdfExport.blob.arrayBuffer());
      const file=keep?await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onerror=()=>reject(reader.error);
        reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(U.pdfExport.blob);
      }):null;
      await PrintPDF.prepareReader();
      pdfjsLib.GlobalWorkerOptions.workerSrc='vendor/pdf.worker.min.js';
      const doc=await pdfjsLib.getDocument({data}).promise;
      try {
        const sheet=await doc.getPage(1),scale=390/sheet.getViewport({scale:1}).width;
        const viewport=sheet.getViewport({scale}),canvas=document.createElement('canvas');
        canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
        const ctx=canvas.getContext('2d');
        await sheet.render({canvasContext:ctx,viewport}).promise;
        // Check the actual exported raster at the final lyric. A PDF with
        // the right page count can still contain a blank or truncated strip.
        const preview=document.querySelector('#prpage .prs'),bounds=preview.getBoundingClientRect();
        const last=Array.from(preview.querySelectorAll('.phone-lyric')).at(-1).getBoundingClientRect();
        const sx=canvas.width/bounds.width,sy=canvas.height/bounds.height;
        const pixels=ctx.getImageData((last.left-bounds.left)*sx,(last.top-bounds.top)*sy,
          last.width*sx,last.height*sy).data;
        let ink=0;
        for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]>192&&Math.max(pixels[i],pixels[i+1],pixels[i+2])<170)ink++;
        return {pages:doc.numPages,aspect:viewport.height/viewport.width,ink,file};
      } finally {await doc.destroy();}
    },!!process.env.QA_OUTPUT);
    assert.equal(pdf.pages,1);
    assert(Math.abs(pdf.aspect/aspect-1)<0.02,'The saved PDF must retain the tall preview proportions');
    assert(pdf.ink>30,'Rendered PDF must still have text at the last lyric');
    if(pdf.file)fs.writeFileSync(path.join(process.env.QA_OUTPUT,'phone-pdf-'+width+'.pdf'),Buffer.from(pdf.file,'base64'));
    await page.locator('.sheet [data-act="pdf-export-close"]').click();
    await page.waitForFunction(()=>!U.pdfExport);
    assert.equal(await snapshot(),before,'Changing the layout and exporting must not edit the source');

    // Exercise the real wire format without contacting a delivery service.
    await page.evaluate(async()=>{
      const wire=JSON.parse(JSON.stringify(publicationData(S.groupId)));
      S={...structuredClone(S0),viewer:true,autoPub:false,deviceId:'pdf-viewer',groups:S.groups,groupId:S.groupId};
      applySetlist(wire);
      Object.assign(U,{view:'live',songIdx:1,picker:false,menu:null,sheet:null,pdfLayout:undefined});
      renderPointers.clear();scrollingUntil=0;pendingRender=false;await saveNow();render(true);
    });
    const received=await snapshot();
    await page.locator('.song-header [data-act="gopdf"]').click();
    await inspectPreview();
    if(screenshot)await screenshot(page,width,'phone-pdf-member');
    assert.equal(await snapshot(),received,'Member preview must preserve the received content');
    return {phonePDFTallSinglePage:true,phonePDFLastLyricRendered:true,phonePDFMemberReceive:true};
  } finally {
    await page.evaluate(async saved=>{
      closePdfExport();S=JSON.parse(saved.state);
      for(const key of Object.keys(U))delete U[key];
      Object.assign(U,JSON.parse(saved.ui),{pdfLayout:undefined});
      startupRecoveryNetworkHold=saved.hold;renderPointers.clear();scrollingUntil=0;pendingRender=false;
      save();await saveNow();renderSheet();render(true);
    },saved);
  }
}
module.exports={checkPhonePDF};
