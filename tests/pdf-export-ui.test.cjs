'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/../app.js','utf8');
const fn=name=>{const i=source.indexOf('function '+name+'(');return source.slice(source.lastIndexOf('\n',i)+1,source.indexOf('\n}',i)+2);};
function fixture(options={}){
 const alerts=[],downloads=[],revoked=[],page={id:'prpage'},button={disabled:false,textContent:'PDFで保存'};let shares=0,prints=0;
 const c=vm.createContext({S:{recMode:false,notes:[{memo:'Keep'}]},U:{view:'print',printPick:null},Blob,File,
 document:{fonts:{ready:Promise.resolve()},querySelectorAll:()=>[button],getElementById:()=>page},
 URL:{createObjectURL:()=> 'blob:pdf-test',revokeObjectURL:x=>revoked.push(x)},window:{print:()=>prints++},
 navigator:{canShare:()=>true,share:async()=>{shares++;if(options.shareError)throw Object.assign(Error('test'),{name:options.shareError});}},
 showName:()=> 'Synthetic show',songName:s=>s.title,SONGS:()=>[],fitPrintDOM(){},renderSheet(){},
 alert:x=>alerts.push(x),downloadBlob:(...args)=>downloads.push(args),
 PrintPDF:{prepareExport:async()=>{c.enginesReady=true;},create:async()=>{assert.equal(c.enginesReady,true);await options.build?.(c);if(options.error)throw Error('render failure');return {blob:new Blob(['%PDF-1.4 test'],{type:'application/pdf'}),filename:'Synthetic.pdf',pages:2};}}
 });
 for(const name of ['closePdfExport','sharePdfExport','savePrintPDF','autoPrint'])vm.runInContext(fn(name),c);
 return {c,alerts,downloads,revoked,button,shares:()=>shares,prints:()=>prints};
}
test('PDF button creates a real file-ready UI without printing, saving app data or auto-sharing',async()=>{
 const f=fixture(),before=JSON.stringify(f.c.S);f.c.autoPrint();await f.c.savePrintPDF();
 assert.equal(f.prints(),0);assert.equal(f.shares(),0);assert.equal(f.c.U.pdfExport.blob.type,'application/pdf');assert.equal(f.c.U.pdfExport.pages,2);assert.equal(f.c.U.menu.kind,'pdf-export');
 assert.equal(JSON.stringify(f.c.S),before);assert.equal(f.button.disabled,false);assert.equal(f.c.U.pdfBuilding,false);
 await f.c.sharePdfExport();assert.equal(f.shares(),1);assert.equal(f.c.U.pdfExport.url,'blob:pdf-test');f.c.closePdfExport();assert.deepEqual(f.revoked,['blob:pdf-test']);
});
test('share cancellation keeps the PDF and download fallback available',async()=>{
 for(const name of ['AbortError','NotAllowedError']){const f=fixture({shareError:name});await f.c.savePrintPDF();await f.c.sharePdfExport();assert(f.c.U.pdfExport.blob);assert.equal(f.c.U.sharingPdf,false);assert.equal(f.alerts.length,name==='AbortError'?0:1);}
 const f=fixture();f.c.navigator.canShare=()=>false;await f.c.savePrintPDF();await f.c.sharePdfExport();assert.equal(f.downloads.length,1);assert.equal(f.downloads[0][1].type,'application/pdf');
});
test('render failure or changing content never replaces the last successfully prepared PDF',async()=>{
 for(const options of [{error:true},{build:c=>{c.S.notes.push({memo:'New edit'});}},{build:c=>{c.U.view='live';}}]){
  const f=fixture(options),old={url:'blob:old',blob:new Blob(['old']),name:'old.pdf'};f.c.U.pdfExport=old;await f.c.savePrintPDF();assert.equal(f.c.U.pdfExport,old);assert.equal(f.c.U.pdfBuilding,false);assert.equal(f.button.disabled,false);assert.equal(f.alerts.length,1);
 }
});

// Exercise the same viewPrint source used by both LIVE entry points and the PDF renderer.
function previewFixture() {
  const songs = ['one','two'].map(id=>({
    id, title:'Synthetic '+id, showId:'current', from:'previous-'+id,
    lines:[{t:'A',label:'Singer'},{t:'B',label:'Singer'},{t:'C',label:'Singer'}]
  }));
  const notes = songs.flatMap(song=>[
    {songId:song.id,showId:'current',lineIdx:0,tags:[],memo:'Keep '+song.id},
    {songId:song.from,showId:'earlier',lineIdx:0,tags:['pitch']},
    {songId:song.from,showId:'earlier',lineIdx:1,tags:['rhythm']},
    {songId:song.from,showId:'earlier',lineIdx:2,tags:['good']}
  ]);
  const c=vm.createContext({
    U:{view:'print',printPick:songs.map(song=>song.id)},
    S:{songs,notes,showId:'current',shows:[],groups:[]},
    SONGS:()=>songs,NOTES:()=>notes,VIEW:()=>false,XLOOK:{},
    lastFeedback:(song,all)=>all.filter(n=>n.songId===song.from&&!n.tags.includes('good')),songMemo:id=>'Summary '+id,songName:s=>s.title,
    showName:()=>'Rehearsal',prLook:()=>'plain',covers:(n,i)=>n.lineIdx===i,
    blocksOf:()=>[],subOf:()=>null,lineStatus:()=>'',lyricBreakOffsets:()=>[],h:String,
    pastHits:()=>({count:1})
  });
  vm.runInContext(fn('sectionBlocks')+fn('viewPrint'),c);
  return c;
}
test('LIVE print preview toggles only earlier feedback for all picked songs, including cells with current notes',()=>{
  const c=previewFixture(),before=JSON.stringify(c.S);
  const full=c.viewPrint();
  assert.match(full,/id="pdf-include-previous"[^>]*checked/);
  assert.equal((full.match(/class="prp"/g)||[]).length,4);
  c.U.printIncludePrevious=false;
  const current=c.viewPrint();
  assert.doesNotMatch(current,/class="prp"|（前回）|id="pdf-include-previous"[^>]*checked/);
  assert.equal((current.match(/class="prt"/g)||[]).length,2);
  for(const id of ['one','two']){
    assert(current.includes('Keep '+id));
    assert(current.includes('Summary '+id));
  }
  assert.equal(JSON.stringify(c.S),before);
  c.U.printIncludePrevious=true;
  assert.equal(c.viewPrint(),full);
});
test('a stale preview cannot export previous feedback after it has been switched off',async()=>{
  const f=fixture();
  f.c.U.printIncludePrevious=false;
  const option={checked:false},page={dataset:{includePrevious:'true'}};
  f.c.document.getElementById=id=>id==='prpage'?page:option;
  await f.c.savePrintPDF();
  assert.equal(f.alerts.length,1);
  assert.equal(f.c.U.pdfExport,undefined);
  assert.equal(option.disabled,false);
  page.dataset.includePrevious='false';
  await f.c.savePrintPDF();
  assert.equal(f.c.U.pdfExport.pages,2);
  assert.equal(option.disabled,false);
});

test('the original Excel layout keeps formatting on a line with only an omitted previous marker',()=>{
  const c=previewFixture();
  c.U.printPick=['one'];
  c.XLOOK.one={};c.prLook=()=>'xl';
  const song=c.S.songs[0];
  song.lines.forEach((line,i)=>{line.cell='A'+(i+1);line.lcell='B'+(i+1);});
  c.xlLookHTML=(so,look,fx)=>({w:500,h:200,html:so.lines.map((line,i)=>
    fx.cell(line,i,[],`<em>original ${line.t}</em>`)).join('')});
  const previous=c.viewPrint();
  assert.match(previous,/class="prp"/);
  assert.doesNotMatch(previous,/<em>original B<\/em>/);
  c.U.printIncludePrevious=false;
  const current=c.viewPrint();
  assert.match(current,/<em>original B<\/em>/);
  assert.match(current,/Keep one/);
  assert.doesNotMatch(current,/class="prp"|Keep two/);
});
