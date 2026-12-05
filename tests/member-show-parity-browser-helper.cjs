'use strict';
const assert=require('node:assert/strict');

async function checkMemberShowParity(owner,width,{browser,screenshot}) {
  const app=new URL(owner.url()); app.hash=''; app.search='';
  const source='https://gist.githubusercontent.com/qa/'+'3'.repeat(32)+'/raw/utacheck.json';
  const foreign=source.replace('3'.repeat(32),'4'.repeat(32));
  const link=new URL(app); link.hash='g='+Buffer.from(JSON.stringify({src:source})).toString('base64url');
  const seedPage=new URL('./__member_parity_storage__',app).href;
  const names=['橋田','吉田'], group='ロージークロニクル';
  const shows=[
    {id:'prior',name:'12/1 合成初日',folder:'合成ツアー'},
    {id:'normal',name:'12/3 合成公演',folder:'合成ツアー',ts:2},
    {id:'absence',name:'12/3 合成公演',folder:'合成ツアー',ts:3,absent:['吉田']},
    {id:'another',name:'12/3 合成公演',folder:'別の合成フォルダ',ts:4},
    {id:'latest',name:'12/5 合成公演',folder:'合成ツアー',ts:5,groupId:'former-owner-group',recoverySource:'original-workbooks'}
  ];
  function publication(showList) {
    return {version:27,authorId:'synthetic-author',groupName:group,src:source,focusShow:showList.at(-1).id,
      shows:showList,lib:showList.map(sw=>({title:'合成曲 '+sw.id,groups:{},order:names,lines:[['橋田','合成歌詞'+sw.id]]})),
      songs:showList.map((sw,i)=>({showId:sw.id,libIdx:i})),members:names.map(name=>({name})),rosters:{[group]:names},
      notes:showList.flatMap((sw,i)=>names.map(name=>({songIdx:i,showId:sw.id,lineIdx:0,memberNames:[name],tags:['good'],memo:name+'宛ての合成指摘'+sw.id}))),
      memos:[],subs:[],gsubs:[]};
  }
  const complete=publication(shows), fullIds=['absence','another','latest','prior'];
  let wire=publication(shows.slice(0,1));
  const contexts=[],unexpected=[];
  async function newMember() {
    const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
    contexts.push(context);
    await context.route('**/*',route=>{
      const req=route.request(),url=new URL(req.url());
      if(req.method()==='GET' && url.href===seedPage)return route.fulfill({contentType:'text/html',body:'<title>fixture</title>'});
      if(req.method()==='GET' && url.origin===app.origin && !url.pathname.endsWith('/setlist.json'))return route.continue();
      if(req.method()==='GET' && url.origin+url.pathname===source)return route.fulfill({
        contentType:'application/json',headers:{'access-control-allow-origin':app.origin,'cache-control':'no-store'},body:JSON.stringify(wire)});
      unexpected.push([req.method(),url.origin,url.pathname]);return route.abort();
    });
    return context.newPage();
  }
  async function visibleCatalog(page, selectedMember) {
    await page.bringToFront();
    await page.waitForFunction(()=>document.querySelector('#summary-show option[value="latest"]'),null,{timeout:45000});
    const ids=await page.locator('#summary-show option').evaluateAll(options=>options.map(o=>o.value).filter(Boolean).sort());
    assert.deepEqual(ids,fullIds);
    await page.locator('#summary-show').selectOption('latest');
    await page.waitForFunction(name=>document.querySelector('#summary-member option:checked')?.textContent.trim()===name,selectedMember);
    const notes=page.locator('.member-note');
    assert.equal(await notes.count(),1);
    assert((await notes.innerText()).includes(selectedMember+'宛ての合成指摘latest'));
    await page.locator('#summary-song').selectOption({label:'合成曲 latest'});
    const text=page.locator('[data-lyric-line="0"] .txt [data-c]');
    await text.first().waitFor();
    assert.equal((await text.allTextContents()).join(''),'合成歌詞latest');
    await page.locator('[data-act="go-setup"]').click();
    const settings=page.locator('.performance-folder [data-act="useshow"]');
    assert.deepEqual(await settings.evaluateAll(rows=>rows.map(row=>row.dataset.id).sort()),fullIds);
    await page.locator('[data-act="go-summary"]').click();
  }
  try {
    // Older member genuinely receives a smaller publication, chooses a singer and saves.
    const returning=await newMember();
    await returning.goto(link.href);await returning.locator('#summary-show option[value="prior"]').waitFor({state:'attached'});
    await returning.locator('#summary-member').selectOption({label:names[0]});
    const oldState=await returning.evaluate(async()=>{
      await saveNow();
      localStorage.setItem(viewSelectionKey(),JSON.stringify({version:1,showId:S.showId,groupId:S.groupId,showFilter:'__unassigned__'}));
      return structuredClone(S);
    });
    await returning.reload();
    await returning.locator('#summary-show option[value="prior"]').waitFor({state:'attached'});
    assert.equal(await returning.locator('#summary-member option:checked').innerText(),names[0]);
    wire=complete; // same publication version, some older devices still have only the first show
    await visibleCatalog(returning,names[0]);

    // Reopening the same complete cache must land on the current show with the member preference intact.
    await returning.locator('#summary-show').selectOption('prior');
    await returning.evaluate(async()=>{await saveNow();});await returning.reload();
    await returning.waitForFunction(()=>document.querySelector('#summary-show')?.value==='latest');
    assert.equal(await returning.locator('#summary-member option:checked').innerText(),names[0]);

    const fresh=await newMember();await fresh.goto(link.href);
    await fresh.waitForFunction(()=>document.querySelector('#summary-show')?.value==='latest');
    await fresh.locator('#summary-member').selectOption({label:names[1]});
    await visibleCatalog(fresh,names[1]);

    // Before isolated member storage existed, a shared viewer save could retain the editor's
    // device ID and a different active group from the source chosen at the member URL.
    const legacy=await newMember();await legacy.goto(seedPage);
    await legacy.evaluate(({oldState,source,foreign,member})=>{
      oldState.deviceId='synthetic-author';
      oldState.groupId='old-group';
      oldState.groups.push({id:'old-group',name:'過去の合成グループ',src:foreign});
      localStorage.setItem('utacheck.v1',JSON.stringify(oldState));
      localStorage.setItem('utacheck.member:'+source,member);
      localStorage.setItem('utacheck.selection:viewer:'+source,JSON.stringify({version:1,showId:'prior',groupId:'old-group',showFilter:'__unassigned__'}));
    },{oldState,source,foreign,member:names[1]});
    await legacy.goto(link.href);
    await visibleCatalog(legacy,names[1]);

    await returning.bringToFront();
    await returning.locator('#summary-song').selectOption({label:'合成曲 latest'});
    await returning.locator('[data-act="songpicker"]').click();
    await returning.locator('[data-act="picker"]').click();
    const choices=returning.locator('.sheet [data-act="jumpshow"]');
    assert.deepEqual(await choices.evaluateAll(rows=>rows.map(row=>row.dataset.id).sort()),fullIds);
    await fresh.bringToFront();
    await fresh.locator('[data-act="go-setup"]').click();
    wire={...publication([...shows,{id:'encore',name:'12/6 合成追加公演',folder:'合成ツアー',ts:6}]),version:28};
    const expected=[...fullIds,'encore'].sort();
    await fresh.locator('.performance-folder [data-act="useshow"][data-id="encore"]').waitFor({state:'attached',timeout:45000});
    assert.deepEqual(await fresh.locator('.performance-folder [data-act="useshow"]').evaluateAll(rows=>rows.map(row=>row.dataset.id).sort()),expected);
    await returning.bringToFront();
    await returning.locator('.sheet [data-act="jumpshow"][data-id="encore"]').waitFor({state:'attached',timeout:45000});
    assert.deepEqual(await choices.evaluateAll(rows=>rows.map(row=>row.dataset.id).sort()),expected);
    if(screenshot)await screenshot(returning,width,'member-full-picker-received-show');
    assert.deepEqual(unexpected,[]);
    return {samePublishedPerformancesAcrossMemberDevices:true,memberCatalogRepairsSameVersionCache:true,memberCatalogUpdatesInOpenPickerAndSettings:true};
  } finally { await Promise.all(contexts.map(context=>context.close())); }
}
module.exports={checkMemberShowParity};
