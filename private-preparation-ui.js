/* Private preparation reads use a verified, device-local credential or the existing login. */
(function(root){
 'use strict';
 const config=Object.freeze({owner:'gogojoe312-max',repo:'shinkou-data'});
 const credentialKey='private-preparation:read-credential:v1';
 let credentialLoaded=false,dedicatedToken=null,receiptAccess=false,connectionBlocked=false,connectionPending=false;
 const sourceToken=()=>dedicatedToken||S.ghToken;
 const readSource=options=>PrivatePreparationSource.read(options);
 const lightMode=()=>typeof ownerLightMode==='function'&&ownerLightMode();
 // Use the parsed, still-packed durable slot. Expanding the entire song library
 // or parsing the same slot twice is unnecessary for a read-only observation.
 async function savedPacket(){
  const saved=await loadRaw(true);
  return typeof saved==='string'?JSON.parse(saved):saved;
 }
 const resultWriter=()=>receiptAccess?dedicatedToken:S.ghToken;
 const validReadToken=token=>typeof token==='string'&&/^github_pat_[A-Za-z0-9_]{20,300}$/.test(token);
 async function loadCredential(){
  if(credentialLoaded)return;
  const record=await idbGet(credentialKey);
  if(record!==undefined&&record!==null){
   if(!(record.version===1||record.version===2&&record.receipts===true)||record.owner!==config.owner||record.repo!==config.repo||!validReadToken(record.token))throw failure('CREDENTIAL_UNREADABLE');
   dedicatedToken=record.token;receiptAccess=record.version===2;
  }
  credentialLoaded=true;
 }
 let running=false,applying=false,lastAttempt=0,status={kind:'waiting'},started=false,manualPending=false,resumePending=false,interactionRetry=null;
 const failure=code=>Object.assign(new Error(code),{preparationCode:code});
 function waitingReason(){
  if(connectionBlocked)return 'connection';
  if(typeof S==='undefined'||startupPhase!=='ready'||!booted||bootErr)return 'startup';
  if(!recordingInboxCanWrite())return 'readonly';
  if(document.hidden)return 'hidden';
  if(VIEW()||preview||previewLoading)return 'preview';
  if(REC||recordingStartPending||recordingFinalizePending)return 'recording';
  if(pitchStartPending||PT.on||micStream)return 'microphone';
  if(saving||syncing||manualSync||backupInFlight||publishInFlight||recordingInboxWriters)return 'saving';
  if(U.importing||U.busy)return 'importing';
  if(U.sheet||typingNow())return 'editing';
  if(reader)return 'reading';
  if(U.menu)return 'menu';
  if(U.showRecovery)return 'recovery';
  if(renderPointers.size||Date.now()<scrollingUntil)return 'interaction';
  if(recordingInboxIntegration?.gate?.activeEditors||recordingInboxIntegration?.gate?.applying)return 'editor';
  if(typeof RecordingScheduleUI!=='undefined'&&RecordingScheduleUI.isApplying())return 'schedule';
  return '';
 }
 function ready(){return !waitingReason();}
 let lastPreviewRead=0;
 function queueResume(reason){
  // A local interruption has not finished this check. Resume it after the
  // interaction settles instead of applying the network polling cooldown.
  resumePending=true;
  if(!reason){if(interactionRetry===null)interactionRetry=setTimeout(()=>{interactionRetry=null;void receive();},15000);return;}
  if(!['interaction','saving','editor','schedule',''].includes(reason)||interactionRetry!==null)return;
  interactionRetry=setTimeout(()=>{interactionRetry=null;void receive();},250);
 }
 function waitingText(reason){
  const messages={
   connection:'接続の保存結果を確認できません。アプリを開き直してください。',
   startup:'アプリの起動と保存確認を待っています。',readonly:'この画面の編集権限を確認できず、更新を待っています。',
   hidden:'アプリを開いているときに更新を確認します。',preview:'本人用の編集画面に戻ると更新を確認します。',
   recording:'録音が終わると更新を確認します。',microphone:'マイクを使用する機能が終わると更新を確認します。',
   saving:'保存・配信処理が終わると更新を確認します。',importing:'ファイルの取り込み・処理が終わると更新を確認します。',
   reading:'資料を閉じた後に録音一覧を更新します。',
   editing:'入力中の画面を保存して閉じると更新を確認します。',menu:'開いているメニューを閉じると更新を確認します。',
   recovery:'復旧画面を閉じると更新を確認します。',interaction:'画面の操作が落ち着くと更新を確認します。',
   editor:'編集中の処理が終わると更新を確認します。',schedule:'進行表の保存が終わると更新を確認します。'
  };
  return messages[reason]||'更新を反映できる状態になるのを待っています。';
 }
 function sourceFailureText(){
  const stage={identity:'GitHubの本人確認',repository:'非公開の保存先の確認',contents:'更新ファイルの確認',blob:'更新ファイル本体の読取'}[status.stage];
  const reasons={
   HTTP_401:'保存済みのGitHub接続を受け付けてもらえませんでした（401）。',
   HTTP_403:'GitHubに拒否されました（403）。アクセスの条件または一時的な制限を確認できません。',
   HTTP_404:'対象が見つからないか、この接続からは読み取れません（404）。',
   HTTP_429:'受信回数の制限です（429）。自動で間隔を空けて再試行します。',
   OWNER_MISMATCH:'保存済みの接続が、予定された本人アカウントと一致しません。',
   REPOSITORY_NOT_PRIVATE:'予定された非公開の保存先であることを確認できません。',
   REPOSITORY_MISMATCH:'保存先の識別情報が予定と一致しません。',
   INVALID_CONFIG:'この端末に保存された接続設定の形式を確認できません。',
   TIMEOUT:'応答を待つ時間を超えました。接続が戻ってから再確認してください。',
   FETCH_FAILED:'通信が完了しませんでした。ネットワークまたはブラウザ側で止まった可能性があります。',
   ABORTED:'確認が中断されました。',
   INACTIVE:'確認中に端末の状態が変わったため停止しました。'
  };
  const reason=Object.prototype.hasOwnProperty.call(reasons,status.code)?reasons[status.code]:(/^HTTP_5[0-9]{2}$/.test(status.code||'')?'GitHub側でエラーが発生しました。時間をおいて再確認してください。':'受信内容を安全に確認できなかったため停止しました。');
  return '本人用の資料をまだ受信できません。'+(stage?stage+'：':'')+reason+' 現在の記録と接続情報は保持しています。';
 }
 let sourceStamp="";
 function statusText(){
  const label=preparationText();
  if(typeof S==='undefined'||!S.recMode)return label;
  return (sourceStamp?"配信資料の作成日時 "+sourceStamp+" ｜ ":"")+label;
 }
 function preparationText(){
  if(lightMode()&&status.kind==='waiting')return '軽量モードでは保存済みの資料を使います。「再確認」で新着を確認できます。';
  if(lightMode()&&status.kind==='connected')return '本人用の接続を保存しました。「再確認」で新着を確認できます。';
  if(typeof S!=='undefined'&&S.recMode){
   if(status.code==='HTTP_429'||status.code==='RATE_LIMITED')return '自動受信は一時停止中です。REC資料は直接追加できます。';
   if(status.code==='LOCAL_SAVE_UNCONFIRMED'&&held)return '録音用の登録を保留しました。既存の記録は保持しています。';
   if(status.kind==='waiting')return '歌詞・歌割・REC日を本人用に保存します。';

  }
  if(status.kind==='connected')return '本人用の読み取り接続を保存しました。更新を自動で確認します。';
  if(status.kind==='connection-error')return '接続を保存できませんでした。アプリを開き直して確認してください。';
  if(status.kind==='invalid-read-token')return 'GitHubで作成した本人用の fine-grained token を入力してください。';
  const originals=status.originals,originalText=originals?.files?' 元Excel '+originals.files+'件を保存、'+originals.linked+'曲にリンクしました。'+(originals.unmatched?' '+originals.unmatched+'件は一致する曲がなく、原本を保管しています。':''):'';
  if(status.kind==='applied')return '本人用の資料を取り込みました。'+originalText+(status.conflicts?'既存の内容と重なる資料は保留しています。':'');
  if(status.kind==='current')return (originals?.unmatched?'資料の受信は完了しましたが、曲とリンクできていない元Excelが残っています。':'本人用の資料は、この端末に反映済みです。')+originalText;
  if(status.kind==='checking')return ({waiting:'本人用の資料の応答を待っています…',slow:'資料の応答に時間がかかっています。そのまま受信を待っています…',retrying:'通信を自動で再確認しています…',receiving:'本人用の資料を受信しています…'})[status.phase]||'本人用の資料を確認しています…';
  if(status.kind==='active-plan')return '進行中の枠が残っているため、予定の反映を待っています。実際には未開始なら、その枠の「その他」から開始状態だけ解除できます。';
  if(status.kind==='deferred')return waitingText(status.reason);
  if(status.kind==='missing-token')return '本人用の自動受信は未接続です。保存済みの公演は引き続き開けます。';
  if(status.kind==='access')return sourceFailureText();
  if(status.kind==='conflict'){
   const saveMessage=Object.values(saveReasons).find(([code])=>code===status.code)?.[1]||
    (status.code==='LOCAL_SAVE_UNCONFIRMED'?'この端末で保存を確認できませんでした。':'');
   if(saveMessage)return (status.operationType==='original-excel'?'元Excel':status.operationType?.startsWith('recording-')?'REC資料':'資料')+'の更新を保留中です。'+saveMessage+' 既存の記録は保持しています。';
  }
  if(status.kind==='conflict')return '更新を保留しています。現在の記録は保持しています。'+(status.operationTitle?' 対象：'+status.operationTitle+'。':'')+(status.code?' 理由：'+String(status.code).replace(/[^A-Za-z0-9_-]/g,'').slice(0,100)+'。':'');
  if(status.kind==='owner-required')return '安全な編集状態を確認するため、ほかの歌チェックを閉じて、この画面を開き直してください。';
  if(status.kind==='multiple-windows')return 'ほかの歌チェックの画面を閉じてから、この画面を開き直してください。現在の記録は保持しています。';
  if(status.kind==='unsupported')return 'このブラウザでは安全な自動反映を確認できません。現在の記録は保持しています。';
  if(status.kind==='unverified')return '更新内容の保存後確認が必要です。アプリを開き直してください。';
  if(status.kind==='offline')return sourceFailureText();
  return '本人用の資料を、録音・入力をしていないときに自動で確認します。';
 }
 // Owner-only reference for a rejected session. Never part of LIVE or the editor ledger.
 // A day packet is a private, read-only source. It never replaces a take,
 // a manual edit or a full editor slot. Migrate the old pointer lazily.
 const dayPrefix='private-preparation:day:v2:';
 async function dayKey(){return dayPrefix+await PrivatePreparation.digest([config.owner,S.deviceId||'']);}
 const pendingKey='private-preparation:held-rec:v1';
 let held=null,referenceBatch=[];
 function sameSession(a,b){return a.packet.plan.slots[0]?.date===b.packet.plan.slots[0]?.date&&a.packet.songs[0]?.recArtist===b.packet.songs[0]?.recArtist;}
 function ownerREC(){return typeof S!=='undefined'&&S.recMode&&recordingInboxCanWrite()&&!VIEW()&&!preview&&recordingInboxOwner?.canWrite;}
 let reader=null;
 function readerButton(song,names,title){
  const button=document.createElement('button');
  button.type='button';button.className='ghost';button.dataset.recOpenLyrics=song.id;
  button.style.cssText='display:block;width:100%;min-height:48px;text-align:left;white-space:normal;touch-action:manipulation;margin:6px 0';
  button.textContent=title+'　歌詞・歌割を開く ›';
  button.onclick=event=>{
   event.preventDefault();event.stopPropagation();
   if(!ownerREC()||reader||!button.isConnected)return;
   const dialog=document.createElement('dialog'),close=document.createElement('button'),head=document.createElement('h3');
   reader=dialog;dialog.dataset.recReader=song.id;dialog.setAttribute('aria-label','歌詞・歌割');
   dialog.style.cssText='width:94vw;max-width:640px;max-height:85dvh;overflow:auto;overscroll-behavior:contain;box-sizing:border-box;background:#171923;color:#fff;border:1px solid #777;border-radius:14px;padding:12px';
   close.type='button';close.textContent='閉じる';close.style.cssText='position:sticky;top:0;background:#334155;color:white;min-height:44px;width:100%';
   head.textContent=song.title;dialog.append(close,head);
   for(const line of song.lines){
    if(!line.t)continue;
    const row=document.createElement('div'),who=document.createElement('b');
    who.textContent=(line.parts||[]).map(id=>names.get(id)||'未確認').join('・')||line.label||'未登録';
    who.style.cssText='display:block;color:#84d7ff;font-size:13px';
    row.style.cssText='padding:10px 0;border-top:1px solid #8884;overflow-wrap:anywhere';
    row.append(who,document.createTextNode(line.t));dialog.append(row);
   }
   const end=()=>{if(reader===dialog)reader=null;dialog.remove();};
   close.onclick=end;dialog.onclose=end;
   document.body.append(dialog);
   if(dialog.showModal)dialog.showModal();else{dialog.open=true;dialog.style.position='fixed';dialog.style.zIndex='2147483647';}
   dialog.scrollTop=0;
  };
  return button;
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&reader){reader.remove();reader=null;}});
 let openingSong='';
 async function openForRecording(op,id,button){
  if(openingSong||!ownerREC()||!held||held.token!==sourceToken())return;
  const token=held.token,valid=()=>ownerREC()&&sourceToken()===token&&U.view==='setup'&&!document.hidden;
  openingSong=id;button.textContent='録音用の保存を確認中…';button.disabled=true;
  const registered=()=>S.privatePreparations?.[op.id]?.sha256===op.sha256&&S.rsongs.filter(x=>x.id===id&&x.groupId===op.packet.group.id&&x.lines?.length).length===1;
  try{
   // Hand off only a persisted song. Never use the cached reference as editable state.
   for(let attempt=0;attempt<160&&valid()&&(running||!ready());attempt++){
    if(registered()&&ready()&&!applying)break;
    await new Promise(resolve=>setTimeout(resolve,125));
   }
   if(!valid())return;
   if(!registered()&&!running&&ready())await receive(true);
   if(!valid())return;
   if(!registered()||applying||U.menu||U.sheet||REC||recordingStartPending||recordingFinalizePending){
    root.alert('録音用の保存を確認できません。'+(waitingReason()?waitingText(waitingReason()):statusText()));return;
   }
   const saved=await savedPacket();
   if(!valid()||!registered()||saved.privatePreparations?.[op.id]?.sha256!==op.sha256||
    !saved.rsongs?.some(s=>s.id===id&&s.groupId===op.packet.group.id&&s.lines?.length))throw failure('SAVE_UNVERIFIED');
   U.recArtistFilter='';render(true);
   const target=Array.from(document.querySelectorAll('[data-settings-panel="rec-materials"] [data-act="ruse"]')).find(el=>el.dataset.id===id);
   if(!target||target.closest('[inert]'))throw failure('REC_ROWS_MISSING');
   target.click();
  }catch(_){if(valid())root.alert('REC一覧への保存を確認できませんでした。既存の記録は保持しています。');}
  finally{openingSong='';button.disabled=false;button.textContent=op.packet.songs.find(x=>x.id===id)?.title||'登録';}
 }
 function showHeld(){
  const bar=document.querySelector?.('[data-rec-toolbar]');
  if(!bar||!ownerREC())return;
  const old=bar.parentElement.querySelector('[data-rec-reference]');
  if(!held||held.token!==sourceToken()){old?.remove();return;}
  const {ops,persisted,reason}=held;
  const pending=ops.filter(op=>!S.privatePreparations?.[op.id]||!op.packet.songs.every(song=>S.rsongs?.some(x=>x.id===song.id)));
  if(!pending.length){old?.remove();return;}
  const signature=pending.map(op=>op.sha256).join(':')+persisted+reason;
  if(old?.dataset.recReference===signature)return;
  old?.remove();
  const card=document.createElement('section');card.className='card';card.dataset.recReference=signature;
  const heading=document.createElement('h4');
  heading.textContent=pending[0].packet.plan.slots[0].date+' ｜ REC資料 '+pending.reduce((n,o)=>n+o.packet.songs.length,0)+'件（登録待ち）';
  card.append(heading);
  for(const op of pending){
  const names=new Map(op.packet.members.map(m=>[m.id,String(m.name).split('（')[0]]));
  for(const song of op.packet.songs){
   const title=document.createElement('strong');title.textContent=song.title;
   const edit=document.createElement('button');edit.type='button';edit.className='primary';
   edit.style.cssText='width:100%;min-height:46px;margin:6px 0';edit.textContent='登録';
   edit.dataset.recRegister=song.id;edit.onclick=()=>void openForRecording(op,song.id,edit);
   edit.textContent=song.title;card.append(edit);
   const d=readerButton(song,names,'閲覧のみ');
   d.textContent='閲覧のみ · '+song.lines.length+'行';d.style.cssText='margin:0 0 16px;font-size:13px;min-height:40px';
   d.dataset.recReferenceSong=song.id;
   card.append(d);
  }}
  const note=document.createElement('p');note.className='note';
  note.textContent=(persisted?'資料のみ端末に保存済み':'一時表示・未保存')+'。録音用の登録は保留中です。'+reason;
  card.append(note);const shelf=bar.parentElement.querySelector('[data-rec-day-shelf]');if(shelf)shelf.append(card);else bar.after(card);
 }
 // Verify the private material independently of this device's schedule.
 // The scratch state is never committed, and no receipt is created on S.
 function validateReference(op){
  PrivatePreparation.apply({groups:[],members:[],rsongs:[],songs:[],plan:{slots:[]}},op,operationAdapters([op]));
 }
 async function holdConflict(op,token,reason){
  if(!ownerREC()||!token||sourceToken()!==token||op.type!=='recording-addition')return;
  try{validateReference(op);}catch(_){return;}
  await keepHeld(op,token,reason);
 }
 async function keepHeld(op,token,reason){
  if(!ownerREC()||sourceToken()!==token||op.type!=='recording-addition'||!op.packet.group?.nopub||!op.packet.songs.every(x=>x.recSession?.label)||S.privatePreparations?.[op.id])return;
  const ops=[op];
  for(const other of referenceBatch){
   if(other.id===op.id||S.privatePreparations?.[other.id])continue;
   try{validateReference(other);if(sameSession(op,other))ops.push(other);}catch(_){}
  }
  if(held?.token===token&&held.persisted&&held.ops.length===ops.length&&ops.every(x=>held.ops.some(y=>y.sha256===x.sha256))){
   held.reason=reason;showHeld();return;
  }
  held={ops,token,reason,persisted:false};showHeld();
  try{
   const index=await dayKey(),date=op.packet.plan.slots[0].date;
   const key=index+':'+date+':'+await PrivatePreparation.digest(ops.map(x=>x.sha256));
   const raw=JSON.stringify({ops,reason});
   if(!ownerREC()||sourceToken()!==token)return;
   if(await idbGet(key)!==raw)await idbPut(key,raw);
   if(await idbGet(key)!==raw||held?.ops!==ops||!ownerREC()||sourceToken()!==token)return;
   const pointer=JSON.stringify({date,key});
   await idbPut(index,pointer);
   if(await idbGet(index)===pointer&&held?.ops===ops){held.persisted=true;showHeld();}
  }catch(_){}
 }
 async function restoreHeld(){
  if(!ownerREC())return;
  if(held)return showHeld();
  const token=sourceToken();
  try{
   const index=await dayKey(),pointer=await idbGet(index);
   let raw;
   if(pointer){
    const {date,key}=JSON.parse(pointer);
    if(typeof key==='string'&&key.startsWith(index+':'+date+':'))raw=await idbGet(key);
   }
   if(!raw)raw=await idbGet(pendingKey+':'+await PrivatePreparation.digest([config.owner,S.deviceId||'']));
   if(!raw)return;
   const box=JSON.parse(raw),ops=box.ops||[box.op];
   if(!Array.isArray(ops)||!ops.length||ops.length>100)return;
   for(const op of ops){
    if(op.type!=='recording-addition'||!op.packet.group?.nopub||await PrivatePreparation.digest(op.packet)!==op.sha256)return;
    validateReference(op);
   }
   if(held||!ownerREC()||sourceToken()!==token)return;
   held={ops,token,reason:'前回の参照用コピーです。最新の登録状況は受信欄で確認できます。',persisted:true};showHeld();
  }catch(_){}
 }
 function setStatus(value){
  status=value;
  document.querySelectorAll?.('[data-private-preparation-status]').forEach(el=>el.textContent=statusText());
 }
 document.addEventListener('click',e=>{
  if(!e.target.closest?.('[data-rec-local-add]')||!S.recMode||!recordingInboxCanWrite())return;
  const input=document.createElement('input');input.type='file';input.accept='.json,application/json';
  input.hidden=true;document.body.append(input);
  input.oncancel=()=>input.remove();
  input.onchange=async()=>{const file=input.files[0];input.remove();if(!file)return;const r=await importFile(file,true);
   if(r.status==='applied'){render();root.alert('REC資料を追加しました。REC日からご確認ください。');}
   else if(r.status!=='cancelled')root.alert(r.status==='current'?'登録済みです。':'追加できませんでした。録音・編集状況と受信欄をご確認ください。');};
  input.click();
 });
 function accessHTML(){return '<button class="chip sm" data-owner-access data-act="private-preparation-setup">本人用の受信設定</button>'}
 function settingsHTML(){
  if(S.recMode&&recordingInboxCanWrite())Promise.resolve().then(()=>{
   const panel=document.querySelector?.('[data-settings-panel="rec-materials"]');
   const btn=panel?.querySelector('[data-rec-local-add]');
   if(!btn||panel.querySelector('[data-rec-toolbar]'))return;
   const bar=document.createElement('div');bar.dataset.recToolbar='1';
   bar.style.cssText='display:flex;gap:8px;margin:0 0 12px';
   btn.textContent='＋ REC資料を追加';btn.className='chip';
   const build=document.createElement('small');build.textContent='REC '+(typeof APP_VER==='string'?APP_VER:'');bar.append(btn,build);panel.prepend(bar);void restoreHeld();
   const status=panel.querySelector('[data-private-preparation-status]');
   if(status)bar.after(status);
   for(const row of panel.querySelectorAll('[data-rec-song]')){
    const song=S.rsongs.find(x=>x.id===row.dataset.recSong);
    if(!song?.lines?.some(l=>l.parts?.length)||!S.groups.some(g=>g.id===song.groupId&&g.nopub))continue;
    const edit=row.querySelector('[data-act="ruse"]');
    if(!edit||edit.dataset.id!==song.id)continue;
    edit.dataset.recOpenLyrics=song.id;
   }
  });
  return (S.recMode&&recordingInboxCanWrite()?'<button class="ghost" data-rec-local-add>REC日・歌割をまとめて追加（JSON）</button>':'')+'<p class="note" data-private-preparation-status role="status">'+h(statusText())+'</p><p class="note" data-preparation-result-status role="status">'+h(resultText())+'</p>';
 }
 function openConnection(){
  if(document.querySelector('[data-private-preparation-connection]'))return;
  const dialog=document.createElement('dialog');
  dialog.setAttribute('data-private-preparation-connection','');dialog.setAttribute('aria-label','本人用の接続設定');
  const tokenURL='https://github.com/settings/personal-access-tokens/new?name=utacheck-preparation-read&target_name=gogojoe312-max&contents=read&expires_in=90';
  dialog.innerHTML=`
    <header><h2>本人用の受信設定</h2><button type="button" data-private-preparation-close>閉じる</button></header>
    <div class="owner-setup-body">
      <label class="owner-option"><input type="checkbox" data-owner-receipts>
        <span><b>自動記録</b><small>資料の保存と歌詞の表示を本人用の保存先に報告します。</small></span></label>
      <h3>1　GitHubでキーを作成</h3>
      <p>「Only select repositories」で <strong>shinkou-data</strong> だけを選択してください。</p>
      <p data-owner-permission></p>
      <div class="owner-links"><a data-owner-key target="_blank" rel="noopener noreferrer">GitHubを開く ↗</a>
        <button type="button" data-copy-owner-link>URLをコピー</button></div>
      <p data-copy-status role="status"></p>
      <label class="owner-input"><b>2　本人用キーを貼り付け</b>
        <input type="password" class="field" data-private-preparation-token autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" placeholder="ここに貼り付け"></label>
      <p>キーはこの端末に保存します。チャットには送らないでください。</p>
      <button type="button" class="primary" data-act="private-preparation-connect">接続を確認して保存</button>
      <p data-connection-message role="status"></p>
    </div>`;
  const consent=dialog.querySelector('[data-owner-receipts]'),link=dialog.querySelector('[data-owner-key]');
  const field=dialog.querySelector('[data-private-preparation-token]'),copyStatus=dialog.querySelector('[data-copy-status]');
  const message=dialog.querySelector('[data-connection-message]');
  const body=dialog.querySelector('.owner-setup-body');
  const connect=dialog.querySelector('[data-act="private-preparation-connect"]');
  consent.checked=receiptAccess;
  consent.onchange=()=>{
   link.href=consent.checked?tokenURL.replace('contents=read','contents=write').replace('preparation-read','preparation-receipts'):tokenURL;
   dialog.querySelector('[data-owner-permission]').textContent=consent.checked
    ?'Contents は Read and write。保存先全体に書き込み権限が付きます。このキーで書くのは確認記録だけです。'
    :'受信のみの場合は Contents を Read-only にします。';
   copyStatus.textContent='';message.textContent='';
  };
  consent.onchange();
  dialog.querySelector('[data-copy-owner-link]').onclick=async()=>{
   const url=link.href;
   try{
    await navigator.clipboard.writeText(url);
    if(link.href===url)copyStatus.textContent='作成ページのURLをコピーしました。Safariに貼り付けてください。';
   }catch(_){if(link.href===url)copyStatus.textContent='「GitHubを開く」を長押ししてリンクをコピーしてください。';}
  };
  field.oninput=()=>{message.textContent='';};
  field.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();connect.click();}};
  const reveal=()=>{
   if(document.activeElement!==field||!dialog.open)return;
   const box=body.getBoundingClientRect(),input=field.getBoundingClientRect();
   const delta=Math.min(input.top-box.top-8,connect.getBoundingClientRect().bottom-box.bottom+8);
   if(input.top<box.top||delta>0)body.scrollTop+=delta;
  };
  const schedule=()=>requestAnimationFrame(reveal);
  field.addEventListener('focus',schedule);
  window.visualViewport?.addEventListener('resize',schedule);
  window.addEventListener('resize',schedule);
  dialog.querySelector('[data-private-preparation-close]').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{
   window.visualViewport?.removeEventListener('resize',schedule);
   window.removeEventListener('resize',schedule);
   field.value='';dialog.remove();
  });
  document.body.append(dialog);dialog.showModal();
 }
 async function connectReadCredential(candidate,isOpen=()=>true,receipts=false){
  if(running)return {status:'busy'};
  const token=typeof candidate==='string'?candidate.trim():'';
  if(!validReadToken(token)){setStatus({kind:'invalid-read-token'});return {status:'invalid-read-token'};}
  if(!ready()){setStatus({kind:'deferred',reason:waitingReason()});return {status:'deferred'};}
  running=true;let release,releaseGate,writeAttempted=false;
  try{
   await loadCredential();
   const before=JSON.stringify(S),previous=sourceToken();
   const active=()=>isOpen()&&ready()&&JSON.stringify(S)===before&&sourceToken()===previous;
   setStatus({kind:'checking'});
   const result=await PrivatePreparationSource.read({...config,token,isActive:active});
   if(result.status!=='ready'){
    const code=result.code,stage=['identity','repository','contents','blob'].includes(result.stage)?result.stage:undefined;
    setStatus({kind:'access',code,stage});return {status:'access',code};
   }
   await PrivatePreparation.validate(result.manifest,config.owner);
   if(!active())throw failure('DEFERRED');
   await establishOwner();
   if(!active())throw failure('DEFERRED');
   releaseGate=recordingInboxIntegration?.gate?.acquire();
   if(!releaseGate)throw failure('DEFERRED');
   release=recordingInboxAdmitWriter();applying=true;
   const record={version:1,owner:config.owner,repo:config.repo,token};
   if(receipts===true)Object.assign(record,{version:2,receipts:true});
   writeAttempted=true;
   await idbPut(credentialKey,record);
   const saved=await idbGet(credentialKey);
   if(JSON.stringify(saved)!==JSON.stringify(record))throw failure('CREDENTIAL_UNVERIFIED');
   dedicatedToken=token;receiptAccess=record.version===2;credentialLoaded=true;lastAttempt=0;
   setStatus({kind:'connected'});return {status:'connected'};
  }catch(error){
   if(writeAttempted)connectionBlocked=true;
   const code=error?.preparationCode;
   setStatus({kind:writeAttempted?'connection-error':code==='CREDENTIAL_UNREADABLE'?'connection-error':code==='DEFERRED'?'deferred':code==='MULTIPLE_WINDOWS'?'multiple-windows':code==='OWNER_REQUIRED'?'owner-required':code==='UNSUPPORTED'?'unsupported':'connection-error',reason:waitingReason()});
   return {status:status.kind};
  }finally{release?.();releaseGate?.();applying=false;running=false;}
 }

 async function singleEditorClient(){
  const controller=navigator.serviceWorker?.controller;
  if(!controller||typeof MessageChannel!=='function')throw failure('DEFERRED');
  const url=new URL(controller.scriptURL),expected=new URL('./sw.js',location.href);
  if(url.origin!==expected.origin||url.pathname!==expected.pathname)throw failure('UNSUPPORTED');
  const nonce=[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('');
  const channel=new MessageChannel();
  try{return await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{reject(failure('DEFERRED'));},5000);
   channel.port1.onmessage=event=>{const value=event.data;if(value?.type!=='utacheck-private-preparation-client-check-v1'||value.nonce!==nonce)return;
    clearTimeout(timer);if(navigator.serviceWorker.controller!==controller)return reject(failure('DEFERRED'));resolve(value.single===true);};
   try{controller.postMessage({type:'utacheck-private-preparation-client-check-v1',nonce},[channel.port2]);}catch(_){clearTimeout(timer);reject(failure('DEFERRED'));}
  });}finally{channel.port1.close();channel.port2.close();}
 }
 async function establishOwner(){
  if(recordingInboxProfileRequired)return !!recordingInboxOwner?.canWrite;
  if(!navigator.locks||typeof navigator.locks.request!=='function')throw failure('UNSUPPORTED');
  if(!ready())throw failure('DEFERRED');
  if(!await singleEditorClient())throw failure('MULTIPLE_WINDOWS');
  if(!ready())throw failure('DEFERRED');
  const original=JSON.stringify(S),packed=JSON.stringify(packState(S));
  const prior=await Promise.all([idbGet('state:0'),idbGet('state:1')]);
  if(!ready()||JSON.stringify(S)!==original||Math.max(...prior.map(x=>x?.seq||0))>saveSeq)throw failure('LOCAL_SAVE_UNCONFIRMED');
  await saveNow();
  const durableBefore=await loadRaw();
  if(saveErr||!ready()||JSON.stringify(S)!==original||typeof durableBefore!=='string')throw failure('LOCAL_SAVE_UNCONFIRMED');
  if(!ready()||JSON.stringify(S)!==original)throw failure('DEFERRED');
  const app=document.getElementById('app');if(app)app.inert=true;
  // Existing tabs already understand this durable writer marker and deny writes
  // on storage notification. Acquire the same lifetime lock before any merge.
  let marked=false;
  try{
   localStorage.setItem(recordingInboxWriterKey,'1');marked=true;recordingInboxProfileRequired=true;
   if(!await singleEditorClient())throw failure('MULTIPLE_WINDOWS');
   await initializeRecordingInboxOwner({raw:durableBefore,state:original,revision:stateRevision});
   if(!recordingInboxOwner?.canWrite)throw failure('OWNER_REQUIRED');
   // The locked reload moves each song's lines to the end of the object.
   // Compare the exact packed storage form so only key placement is ignored.
   if(await loadRaw()!==durableBefore||JSON.stringify(packState(S))!==packed)throw failure('LOCAL_SAVE_UNCONFIRMED');
   const locked=JSON.stringify(S);
   if(durableBefore!==packed){
    // Boot may add defaults to an older state. Persist them only after acquiring
    // the exclusive writer and verifying a recoverable pre-edit checkpoint.
    if(!await automaticBackupBeforeEdit('private-preparation-owner'))throw failure('LOCAL_SAVE_UNCONFIRMED');
    if(!ready()||JSON.stringify(S)!==locked)throw failure('DEFERRED');
    save();await saveNow();
    if(saveErr||JSON.stringify(S)!==locked||await loadRaw()!==packed)throw failure('LOCAL_SAVE_UNCONFIRMED');
   }
   return true;
  }catch(error){
   if(marked&&!recordingInboxOwner?.canWrite){recordingInboxStale=true;recordingInboxOwnerUI();if(error.preparationCode!=='MULTIPLE_WINDOWS')throw failure('OWNER_REQUIRED');}
   throw error;
  }finally{if(app)app.inert=!recordingInboxCanWrite();}
 }
 async function originalExcelPresent(packet){
  PrivatePreparation.checkOriginalExcel(packet);
  for(const file of [packet,...(packet.exportFile?[packet.exportFile]:[])]){
   const blob=await getClip('xls:sha256-'+file.sha256);
   if(!(blob instanceof Blob)||blob.size!==file.size||await startupExcelDigest(blob)!==file.sha256)return false;
  }
  return true;
 }
 async function originalTargetFingerprint(current,packet){
  // Track matching inputs across reloads, including deliberate cell edits and
  // new performance/take copies. Notes, recordings and attachment timestamps
  // cannot change which workbook belongs to a song and do not trigger parsing.
  const keys=['id','title','artist','groupId','showId','take','xlsSourceId','preparedOriginalSha256','preparedWorkbookMembers','sheetName','micSheet','micMap','blocks','blockCells','blockRows','roster','lines'];
  const title=value=>String(value||'').normalize('NFKC').replace(/\.(xlsx|xls|xlsb)$/i,'').replace(/\s/g,'').toLowerCase();
  const targets=[...(current.songs||[]),...(current.rsongs||[])];
  const eligible=so=>!packet||!so.preparedOriginalSha256||so.preparedOriginalSha256===packet.sha256;
  const matching=packet?new Set(targets.filter(so=>eligible(so)&&(so.preparedOriginalSha256===packet.sha256||so.xlsSourceId==='sha256-'+packet.sha256||so.xlsSourceId==='sha256-'+packet.exportFile?.sha256||title(so.title)===title(packet.name))).map(so=>so.id)):null;
  const songs=items=>(items||[]).filter(so=>eligible(so)&&(!matching?.size||matching.has(so.id))&&!so.hidden&&Array.isArray(so.lines)&&(so.xls||so.xlsSourceId||so.sheetName||so.lines.some(line=>line.cell||line.lcell)))
   .map(so=>Object.fromEntries(keys.filter(key=>Object.prototype.hasOwnProperty.call(so,key)).map(key=>[key,so[key]])));
  return PrivatePreparation.digest({originalMatcherVersion:3,songs:songs(current.songs),rsongs:songs(current.rsongs),members:(current.members||[]).map(member=>[member.id,member.name])});
 }
 function originalSummary(manifest){
  const result={files:0,linked:0,stored:0,unmatched:0};
  for(const op of manifest.operations){const receipt=S.privatePreparations?.[op.id];
   if(op.type!=='original-excel'||receipt?.type!==op.type||receipt.sha256!==op.sha256)continue;
   result.files++;for(const key of ['linked','stored','unmatched'])if(Number.isSafeInteger(receipt[key])&&receipt[key]>=0)result[key]+=receipt[key];
  }
  return result;
 }
 async function readOriginalExcelPackets(options={}){
  const unavailable=(code,stage)=>({status:'unavailable',code,...(stage?{stage}:{})});
  if(!options||typeof options!=='object'||options.isActive!==undefined&&typeof options.isActive!=='function')return unavailable('INVALID_CONFIG');
  try{
   if(connectionBlocked)throw failure('CREDENTIAL_UNREADABLE');
   await loadCredential();const token=sourceToken();
   const active=()=>startupPhase==='ready'&&!document.hidden&&!VIEW()&&!preview&&!previewLoading&&sourceToken()===token&&(!options.isActive||options.isActive());
   if(!active())throw failure('DEFERRED');
   if(!token)return unavailable('MISSING_TOKEN');
   // Exports may already own the editor gate or display a result menu. This
   // path only verifies and returns owner-only bytes; it never applies a state
   // operation, saves a receipt, closes a menu, or changes an export selection.
   const source=await readSource({...config,token,isActive:active});
   if(source.status!=='ready')return unavailable(source.code,source.stage);
   const manifest=await PrivatePreparation.validate(source.manifest,config.owner);
   if(!active())throw failure('DEFERRED');
   return {status:'ready',operations:manifest.operations.filter(op=>op.type==='original-excel'),sourceSha:source.sourceSha,sourcePath:source.sourcePath||'utacheck/prepared.json'};
  }catch(error){return unavailable(error?.preparationCode||'PREPARATION_CONFLICT');}
 }
 async function confirmOriginalSource(operation,token,sourceSha,batch,isActive){
  if(batch?.confirmed?.get(operation.id)!==JSON.stringify(operation)){
   const fresh=await readSource({...config,token,isActive});
   if(!isActive())throw failure('DEFERRED');
   if(fresh.status!=='ready'){
     const code=fresh.code||'FETCH_FAILED';
     if(code==='INACTIVE'||code==='ABORTED')throw failure('DEFERRED');
     const error=failure('PREPARATION_SOURCE_RECHECK_FAILED');error.sourceCode=code;error.sourceStage=fresh.stage;throw error;
    }
    if(fresh.sourceSha!==sourceSha)throw failure('PREPARATION_SOURCE_CHANGED');
   const checked=await PrivatePreparation.validate(fresh.manifest,config.owner);
   const confirmed=new Map(checked.operations.filter(op=>op.type==='original-excel').map(op=>[op.id,JSON.stringify(op)]));
   if(confirmed.get(operation.id)!==JSON.stringify(operation))throw failure('PREPARATION_SOURCE_CHANGED');
   if(batch)batch.confirmed=confirmed;
  }
  if(!isActive())throw failure('DEFERRED');
 }
 const saveReasons={
  'candidate-invalid':['EDITOR_STATE_LIMIT','保存できるサイズまたは形式を確認してください。'],
  'storage-changed':['EDITOR_STORAGE_CHANGED','保存中に別の変更がありました。'],
  'storage-read':['EDITOR_STORAGE_READ','保存データを読み取れませんでした。'],
  'preservation-failed':['EDITOR_BACKUP_FAILED','更新前の記録を退避できませんでした。'],
  'immutable-conflict':['EDITOR_BACKUP_CHANGED','更新前の記録が退避した内容と一致しません。'],
  'hold-invalid':['EDITOR_HOLD','復旧時の保護設定を確認できませんでした。']
 };
 async function applyOriginalBatch(operations,token,sourceSha,batch={}){
  if(!ready()||sourceToken()!==token||!operations.length)throw failure('DEFERRED');
   if(typeof prepareOriginalExcelAttachment!=='function')throw failure('UNSUPPORTED');
   const state=S,revision=stateRevision,viewState=U,original=JSON.stringify(S),view=JSON.stringify(U);
   // Parsing and immutable blob storage do not modify the editor. Let a click,
   // input or another edit interrupt this work instead of freezing the page.
   // Cheap checks run inside the song loop; complete snapshots are checked at
   // its boundaries and again under the exclusive gate before committing.
   const responsive=()=>ready()&&sourceToken()===token&&S===state&&stateRevision===revision&&U===viewState;
   const unchanged=()=>responsive()&&JSON.stringify(S)===original&&JSON.stringify(U)===view;
  let next=state;const preparedResults=[];
  for(const operation of operations){
   if(!responsive())throw failure('DEFERRED');
   const prepared=await prepareOriginalExcelAttachment(next,operation.packet,{isActive:responsive});
   next=PrivatePreparation.apply(next,operation,{originalExcel:()=>prepared}).state;
   preparedResults.push({operation,prepared});
   // Give pending pointer/input events a turn between workbooks. An input
   // invalidates the whole staged state, while verified blobs remain reusable.
   await new Promise(resolve=>setTimeout(resolve,0));
  }
  if(!unchanged())throw failure('DEFERRED');
  for(const {operation,prepared}of preparedResults){const targetSha256=await originalTargetFingerprint(next,operation.packet);next=PrivatePreparation.apply(next,operation,{originalExcel:()=>({...prepared,state:next,targetSha256})}).state;}
  await confirmOriginalSource(operations[0],token,sourceSha,batch,responsive);
  for(const operation of operations)if(batch.confirmed.get(operation.id)!==JSON.stringify(operation))throw failure('PREPARATION_SOURCE_CHANGED');
  if(!unchanged())throw failure('DEFERRED');
  const gate=recordingInboxIntegration?.gate,releaseGate=gate?.acquire();if(!releaseGate)throw failure('DEFERRED');
  let release,committed=false;applying=true;const app=document.getElementById('app');if(app)app.inert=true;
  try{
   release=recordingInboxAdmitWriter();await saveNow();if(saveErr)throw failure('LOCAL_SAVE_UNCONFIRMED');
   const active=()=>startupPhase==='ready'&&recordingInboxCanWrite()&&recordingInboxOwner?.canWrite&&!document.hidden&&sourceToken()===token&&S===state&&stateRevision===revision&&JSON.stringify(S)===original&&JSON.stringify(U)===view&&!REC&&!recordingStartPending&&!recordingFinalizePending&&!pitchStartPending&&!saving&&!syncing&&!manualSync&&!backupInFlight&&!publishInFlight&&!U.busy&&!U.importing&&!U.sheet&&!U.menu&&!U.showRecovery;
   if(!active())throw failure('DEFERRED');
   // Recheck originals after acquiring the gate: a cleanup could run during
   // the responsive phase. The one transaction owns all links and receipts.
   for(const operation of operations)if(!await originalExcelPresent(operation.packet))throw failure('ORIGINAL_EXCEL_NOT_SAVED');
   if(!active())throw failure('DEFERRED');
   if(JSON.stringify(next)===original)return operations.length;
   const selectedSongId=!S.recMode&&typeof song==='function'?song()?.id:null;
   const slots=await Promise.all([idbGet('state:0'),idbGet('state:1')]),hold=await idbGet('recovery:network-hold:v1'),legacy=localStorage.getItem(KEY);
   const nextRaw=JSON.stringify(packState(next));recoveryValidateCloudState(JSON.parse(nextRaw));
   const stored=await RecoveryDeliveryStore.commit({database:()=>DB,hash:backupDigest,isActive:active,readLegacy:()=>localStorage.getItem(KEY),expectedLegacyRaw:legacy,
    expectedSlotsRaw:JSON.stringify(slots),expectedHoldRaw:JSON.stringify(hold),allowMissingHold:true,originalStateRaw:original,nextStateRaw:nextRaw,remoteCopies:[],localPreparationEdit:true});
   committed=stored.committed===true;
   if(stored.status!=='committed'||!active())throw failure(committed?'SAVE_UNVERIFIED':stored.reason==='cancelled'&&stateRevision===revision&&JSON.stringify(S)===original?'DEFERRED':saveReasons[stored.reason]?.[0]||'LOCAL_SAVE_UNCONFIRMED');
   S=next;saveSeq=stored.seq;stateRevision++;saveDirty=false;savePend=null;
   if(selectedSongId&&typeof SONGS==='function'){const selectedIndex=SONGS().findIndex(x=>x.id===selectedSongId);if(selectedIndex>=0)U.songIdx=selectedIndex;}
   U.recScheduleInputUntil=Date.now()+2000;render();return operations.length;
  }catch(error){if(committed){startupPhase='blocked';setStatus({kind:'unverified'});throw failure('SAVE_UNVERIFIED');}throw error;}
  finally{release?.();releaseGate();applying=false;if(app)app.inert=!recordingInboxCanWrite();}
 }
 async function prepareLiveOriginals(operation,operations,isActive){
  const refs=operation.packet.songs.filter(item=>!Object.prototype.hasOwnProperty.call(item,'parsed'));
  const hashes=new Set(refs.map(item=>item.originalSha256)),sources=new Map();
  for(const op of operations){
   if(op.type!=='original-excel'||!hashes.has(op.packet.sha256))continue;
   const earlier=sources.get(op.packet.sha256);
   if(earlier&&(earlier.packet.size!==op.packet.size||earlier.packet.base64!==op.packet.base64))throw failure('LIVE_ORIGINAL_AMBIGUOUS');
   if(!earlier)sources.set(op.packet.sha256,op);
  }
  if(sources.size!==hashes.size)throw failure('LIVE_ORIGINAL_MISSING');
  const checked=()=>{if(!isActive())throw failure('DEFERRED');};
  const cache=new Map(),prepared=new Map();
  for(const item of refs){
   checked();
   const sha=item.originalSha256,source=sources.get(sha);
   if(!cache.has(sha)){
    const file=source.packet;
    PrivatePreparation.checkOriginalExcel(file);
    const binary=atob(file.base64),bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    if(bytes.length!==file.size||await startupExcelDigest(bytes)!==sha)throw failure('LIVE_ORIGINAL_HASH_MISMATCH');
    checked();
    if(!startupExcelWithinBudget(bytes))throw failure('LIVE_ORIGINAL_INVALID');
    // Use the native LIVE parser outside the writer gate, with no editor or
    // file-picker changes. Only the first worksheet supplies the arrangement.
    let parsed;
    try{parsed=await parseXLSX({name:item.title+'.xlsx'},bytes);}
    catch{throw failure('LIVE_ORIGINAL_INVALID');}
    cache.set(sha,parsed);
    await new Promise(resolve=>setTimeout(resolve,0));
   }
   checked();
   prepared.set(item.id,{sha256:sha,parsed:cache.get(sha),sourceId:source.id,sourceHash:source.sha256});
  }
  return prepared;
 }
 function operationAdapters(operations=[],preparedLiveSongs){
  return {schedule:RecordingScheduleUpdate.apply,recording:mergeRecordingAddition,operations,preparedLiveSongs,
   buildSong:typeof buildSong==='function'?buildSong:undefined,groupDisplayName:typeof groupDisplayName==='function'?groupDisplayName:undefined,
   memberNameKey:typeof viewerMemberName==='function'?viewerMemberName:undefined,
   recordingUpdate:(current,packet,context)=>{
    if(typeof root.RecordingPreparationUpdate?.apply!=='function')throw failure('REC_UPDATE_UNSUPPORTED');
    return root.RecordingPreparationUpdate.apply(current,packet,context);
   }};
 }
 function needsLiveDeliveryRepair(operation){
  return operation.type==='live-addition' && PrivatePreparation.repairLiveShowDelivery(S,operation,{groupDisplayName:typeof groupDisplayName==='function'?groupDisplayName:undefined})!==S;
 }
 const privateLive=op=>op?.type==='live-addition'&&op.packet.version===1&&op.packet.group?.nopub===true;
 // A native append may contain old notes or lyrics without modern cloud
 // fields. Check the existing prefix by identity, then validate the entire
 // persisted shape and strictly check every incoming item.
 function validateLiveAppend(current,next,packed){
  validateStartupState(packed);
  const added={};
  for(const k of ['shows','songs','groups','members']){
   const old=current[k]||[];
   if(next[k].length<old.length||old.some((v,i)=>next[k][i]!==v))throw failure('ADDITION_CONFLICT');
   added[k]=next[k].slice(old.length);
  }
  for(const k of Object.keys(current)){
   if(!(k in added)&&k!=='privatePreparations'&&current[k]!==next[k])throw failure('ADDITION_CONFLICT');
  }
  recoveryValidateCloudState(added);
 }
 // Reconfirm the authenticated file before taking the editor lock. The
 // first read validated every packet. An unchanged blob needs no second
 // download or full editor comparison on each chunk of a large response.
 async function recheckConcertBatch(batch,token,sourceSha){
  const available=()=>startupPhase==='ready'&&!document.hidden&&recordingInboxCanWrite()&&sourceToken()===token;
  const fresh=await readSource({...config,token,isActive:available,isCurrent:sha=>available()&&sha===sourceSha});
  if(!available()||fresh.code==='INACTIVE'||fresh.code==='ABORTED')throw failure('DEFERRED');
  if(fresh.status!=='ready'&&fresh.status!=='unchanged'){
   const error=failure('PREPARATION_SOURCE_RECHECK_FAILED');
   error.sourceCode=fresh.code||'FETCH_FAILED';error.sourceStage=fresh.stage;throw error;
  }
  if(!sourceSha||fresh.sourceSha!==sourceSha)throw failure('PREPARATION_SOURCE_CHANGED');
  if(fresh.status==='ready'){
   const checked=await PrivatePreparation.validate(fresh.manifest,config.owner);
   if(!batch.every(op=>checked.operations.some(item=>item.id===op.id&&item.type===op.type&&item.sha256===op.sha256)))throw failure('PREPARATION_SOURCE_CHANGED');
  }
  if(!ready()||!available())throw failure('DEFERRED');
 }
 async function applyOne(operation,token,sourceSha,localSource,operations=[],preparedLiveSongs,concertBatch){
  if(!ready()||sourceToken()!==token)throw failure('DEFERRED');
  const receipt=S.privatePreparations?.[operation.id];
  if(receipt){if(receipt.sha256!==operation.sha256||receipt.type!==operation.type)throw failure('OPERATION_ID_REUSED');if(!needsLiveDeliveryRepair(operation))return false;}
  if(concertBatch){
   if(localSource||receipt||concertBatch[0]!==operation||!concertBatch.every(op=>operations.includes(op)&&concertLive(op)&&!S.privatePreparations?.[op.id]))throw failure('INVALID_OPERATION');
   await recheckConcertBatch(concertBatch,token,sourceSha);
   if(concertBatch.some(op=>S.privatePreparations?.[op.id]))throw failure('DEFERRED');
  }
  const gate=recordingInboxIntegration?.gate,releaseGate=gate?.acquire();if(!releaseGate)throw failure('DEFERRED');
  let release,committed=false;applying=true;const app=document.getElementById('app');if(app)app.inert=true;
  try{
   // ready() checks for no admitted writers before this operation is admitted.
   release=recordingInboxAdmitWriter();
   await saveNow();if(saveErr){
    if(operation.type==='recording-addition')await keepHeld(operation,token,'既存の編集内容が未保存です。');
    throw failure('LOCAL_SAVE_UNCONFIRMED');
   }
   const original=JSON.stringify(S),revision=stateRevision,view=JSON.stringify(U);
   const selectedSongId=!S.recMode && typeof song==='function' ? song()?.id : null;
   const active=()=>startupPhase==='ready'&&recordingInboxCanWrite()&&recordingInboxOwner?.canWrite&&!document.hidden&&sourceToken()===token&&stateRevision===revision&&JSON.stringify(S)===original&&JSON.stringify(U)===view&&!REC&&!recordingStartPending&&!recordingFinalizePending&&!pitchStartPending&&!saving&&!syncing&&!manualSync&&!backupInFlight&&!publishInFlight&&!U.busy&&!U.importing&&!U.sheet&&!U.menu&&!U.showRecovery;
   const edits=concertBatch||(localSource?.live?localSource.pending:[operation]);
   const personal=edits.length>0&&edits.every(privateLive);
   if(localSource?.live&&!personal)throw failure('INVALID_OPERATION');
   let next=S;
   for(const edit of edits)next=PrivatePreparation.apply(next,edit,operationAdapters(operations,preparedLiveSongs)).state;
   const slots=await Promise.all([idbGet('state:0'),idbGet('state:1')]),hold=await idbGet('recovery:network-hold:v1'),legacy=localStorage.getItem(KEY);
   if(!active())throw failure('DEFERRED');
   if(localSource){
    // Keep the immutable, selected bytes as the source of truth. Never read a
    // remote source or acquire credentials for an explicitly local import.
    if(operation.type!==(localSource.live?'live-addition':localSource.session?'recording-addition':'recording-song')||await PrivatePreparation.digest(localSource.raw)!==localSource.sha256)throw failure('PREPARATION_SOURCE_CHANGED');
    const fresh=await PrivatePreparation.validate(JSON.parse(localSource.raw),config.owner);
    for(const edit of edits){
     const matched=fresh.operations.find(op=>op.id===edit.id);
     if(!matched||JSON.stringify(matched)!==JSON.stringify(edit))throw failure('PREPARATION_SOURCE_CHANGED');
    }
    if(!active())throw failure('DEFERRED');
   }else if(!concertBatch&&(['material-update','recording-song','recording-update'].includes(operation.type)||operation.type==='live-addition'&&operation.packet.version===2)){
    const fresh=await readSource({...config,token,isActive:active});
    if(fresh.status!=='ready'){
     const code=fresh.code||'FETCH_FAILED';
     if(code==='INACTIVE'||code==='ABORTED')throw failure('DEFERRED');
     const error=failure('PREPARATION_SOURCE_RECHECK_FAILED');error.sourceCode=code;error.sourceStage=fresh.stage;throw error;
    }
    if(fresh.sourceSha!==sourceSha)throw failure('PREPARATION_SOURCE_CHANGED');
    const verified=await PrivatePreparation.validate(fresh.manifest,config.owner);
    if(preparedLiveSongs){
     const byId=new Map(verified.operations.map(op=>[op.id,op]));
     if(byId.get(operation.id)?.sha256!==operation.sha256)throw failure('PREPARATION_SOURCE_CHANGED');
     for(const entry of preparedLiveSongs.values()){
      const source=byId.get(entry.sourceId);
      if(source?.type!=='original-excel'||source.sha256!==entry.sourceHash||source.packet.sha256!==entry.sha256)throw failure('PREPARATION_SOURCE_CHANGED');
     }
    }
    if(!active())throw failure('DEFERRED');
   }
   const nextRaw=JSON.stringify(packState(next));
   if(personal||concertBatch)validateLiveAppend(S,next,JSON.parse(nextRaw));
   else recoveryValidateCloudState(JSON.parse(nextRaw));
   const stored=await RecoveryDeliveryStore.commit({database:()=>DB,hash:backupDigest,isActive:active,readLegacy:()=>localStorage.getItem(KEY),expectedLegacyRaw:legacy,
    expectedSlotsRaw:JSON.stringify(slots),expectedHoldRaw:JSON.stringify(hold),allowMissingHold:true,originalStateRaw:original,nextStateRaw:nextRaw,remoteCopies:[],localPreparationEdit:true,localPrivateLiveEdit:personal,localRecordingEdit:operation.type==='recording-addition'||operation.type==='recording-update'});
   committed=stored.committed===true;
   if(stored.status!=='committed'||!active()){
    if(!committed&&active()&&stored.reason!=='cancelled'&&stored.reason!=='storage-changed'&&operation.type==='recording-addition'){
     const why={'candidate-invalid':(new TextEncoder().encode(nextRaw).length>100*1024*1024?'更新後のデータが100 MiBを超えています。':'保存データの検証で停止しました。'),'storage-read':'保存領域の読込エラー。','preservation-failed':'既存記録の保全に失敗しました。','immutable-conflict':'保全記録が一致しません。','hold-invalid':'保護設定を確認してください。'}[stored.reason]||'保存確認エラー。';
     await keepHeld(operation,token,why);
    }
    if(!committed&&personal&&stored.reason!=='cancelled'){
     const detail={'candidate-invalid':'LIVE_STATE_LIMIT','storage-changed':'LIVE_STORAGE_CHANGED','storage-read':'LIVE_STORAGE_READ','preservation-failed':'LIVE_BACKUP_FAILED','hold-invalid':'LIVE_HOLD','immutable-conflict':'LIVE_BACKUP_CHANGED'}[stored.reason];
     throw failure(detail||'LOCAL_SAVE_UNCONFIRMED');
    }
    throw failure(committed?'SAVE_UNVERIFIED':stored.reason==='cancelled'&&stateRevision===revision&&JSON.stringify(S)===original?'DEFERRED':saveReasons[stored.reason]?.[0]||'LOCAL_SAVE_UNCONFIRMED');
   }
   S=next;saveSeq=stored.seq;stateRevision++;saveDirty=false;savePend=null;
   if(selectedSongId && typeof SONGS==='function'){const selectedIndex=SONGS().findIndex(x=>x.id===selectedSongId);if(selectedIndex>=0)U.songIdx=selectedIndex;}
   U.recScheduleInputUntil=Date.now()+2000;render();return true;
  }catch(error){if(committed){startupPhase='blocked';setStatus({kind:'unverified'});throw failure('SAVE_UNVERIFIED');}throw error;}
  finally{release?.();releaseGate();applying=false;if(app)app.inert=!recordingInboxCanWrite();}
 }
 const resultKey='private-preparation:results:v1';
 let resultDelivery={status:'waiting'},liveSummary='';
 function sameMaterial(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.prototype.hasOwnProperty.call(b,k)&&sameMaterial(a[k],b[k]));
 }
 const concertLive=op=>op?.type==='live-addition'&&op.packet?.version===2&&op.packet.target?.groupName==='ハロコン'
  &&op.packet.songs?.length&&op.packet.songs.every(x=>x.originalSha256&&x.parsed);
 // A receipt for a packet is not proof that its rows survived storage or were rendered.
 function liveEvidence(state,op){
  const {show}=op.packet;
  let songs=op.packet.songs;
  if(concertLive(op)){
   const saved=new Map((state.songs||[]).filter(x=>x.showId===show.id).map(x=>[x.id,x]));
   // Rebuild only the expected assignments, using the original workbook
   // spellings. Never add a member to the owner's live state in a read check.
   try{
    songs=songs.map(item=>{
     const row=saved.get(item.id);
     if(row?.preparedOriginalSha256!==item.originalSha256)throw Error();
     const ids=new Map((row.preparedWorkbookMembers||[]).map(([id,,name])=>[name,id]));
     const source=buildSong(item.parsed,{uid:()=>item.id,addMember:name=>{
      if(!ids.has(name))throw Error();
      return {id:ids.get(name),name};
     }});
     if(!sameMaterial(row.blocks,source.blocks))throw Error();
     return {id:item.id,title:source.title,lines:JSON.parse(JSON.stringify(source.lines)),roster:source.roster};
    });
   }catch(_){return 'LIVE_MISSING_OR_CHANGED';}
  }
  const stored=state.shows?.find(x=>x.id===show.id&&!x.hidden);
  if(!stored||!Array.isArray(songs)||!songs.length||!songs.every(item=>{
   const row=state.songs?.find(x=>x.id===item.id&&x.showId===show.id&&!x.hidden);
   const lines=row?.lines??state.songLib?.[row?.L];
   return row&&row.title===item.title&&sameMaterial(lines,item.lines)&&sameMaterial(row.roster,item.roster);
  }))return 'LIVE_MISSING_OR_CHANGED';
  if(S.recMode||U.view!=='live'||S.showId!==show.id||U.menu||U.sheet||U.picker||U.overview||typeof song!=='function')return 'LIVE_SAVED';
  const selected=song(),item=songs.find(x=>x.id===selected?.id);
  if(!item||!sameMaterial(JSON.parse(JSON.stringify(selected.lines||[])),item.lines))return 'LIVE_SAVED';
  const rows=Array.from(document.querySelectorAll('[data-lyric-line] .txt'));
  const needsLabels=item.lines.some(l=>!l.gap&&!l.cut&&l.t?.trim()&&(l.label?.trim()||l.parts?.length));
  if(needsLabels&&!rows.some(el=>{
   const label=el.closest('[data-lyric-line]').querySelector('.lbl');
   return label?.textContent.trim()&&label.getClientRects().length&&getComputedStyle(label).visibility==='visible';
  }))return 'LIVE_SAVED';
  const visible=rows.some(el=>{
   const idx=Number(el.closest('[data-lyric-line]').dataset.lyricLine);
   const line=item.lines[idx],rect=el.getBoundingClientRect();
   const top=Math.max(0,rect.top),bottom=Math.min(innerHeight,rect.bottom);
   const hit=bottom>top&&document.elementFromPoint(rect.left+rect.width/2,(top+bottom)/2);
   const cells=Array.from(el.querySelectorAll('[data-c]'));
   const displayed=cells.length?cells.map(c=>c.textContent).join(''):el.textContent;
   return hit&&el.contains(hit)&&line?.t?.trim()&&displayed.replace(/\u00a0/g,' ').trim()===line.t.replace(/\u00a0/g,' ').trim()&&rect.height>0&&rect.width>0&&rect.bottom>0&&rect.top<innerHeight&&rect.right>0&&rect.left<innerWidth&&getComputedStyle(el).visibility==='visible';
  });
  return visible?'LIVE_RENDERED':'LIVE_SAVED';
 }
 const renderedChecks=new WeakMap();
 async function reportResults(manifest,sourceSha,outcomes={}){
  if(!root.PreparationResults)return;
  // Separate the existing editor result credential from a device's read-only credential.
  // Always verify the account and private repository in PreparationResults.write.
  const writer=resultWriter();
  try{
   const startToken=sourceToken(),editor=S,context=idleContext();
   const activeReport=()=>startupPhase==='ready'&&!document.hidden&&recordingInboxCanWrite()&&!VIEW()&&!preview&&sourceToken()===startToken&&resultWriter()===writer;
   if(!activeReport())return;
   let state=await savedPacket();if(!activeReport())return;
   if(JSON.stringify(state.privatePreparations||{})!==JSON.stringify(S.privatePreparations||{})||JSON.stringify(state.recordingUpdateHeads||{})!==JSON.stringify(S.recordingUpdateHeads||{}))throw failure('RESULT_SAVE_UNVERIFIED');
   let box=await idbGet(resultKey);
   if(box&&(!/^device-[a-f0-9]{32}$/.test(box.clientId)||!Number.isSafeInteger(box.sequence)||box.sequence<0))throw failure('RESULT_STORAGE_UNVERIFIED');
   if(!box){const bytes=crypto.getRandomValues(new Uint8Array(16));box={clientId:'device-'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(''),sequence:0};}
   const report=root.PreparationResults.build({state,manifest,sourceSha,clientId:box.clientId,sequence:box.sequence+1,appVersion:APP_VER,outcomes});
   const liveOps=manifest.operations.filter(op=>privateLive(op)||concertLive(op));
   for(const op of liveOps){
    const result=report.operations.find(x=>x.id===op.id);
    if(!result)continue;
    // A restored editor may predate the import ledger. Report only a full
    // match of saved material, without inventing an application time or editing it.
    if(result.status!=='applied'&&(state.privatePreparations?.[op.id]||!state.shows?.some(s=>s.id===op.packet.show.id)))continue;
    const prefix=/iPhone/.test(navigator.userAgent||'')?'IPHONE_':'';
    const evidence=liveEvidence(state,op);
    const prior=box.report?.operations?.find(x=>x.id===op.id&&x.sha256===op.sha256&&x.appliedAt===result.appliedAt);
    result.code=prefix+evidence;
    if(evidence==='LIVE_SAVED'&&prior?.code===prefix+'LIVE_RENDERED'&&box.report.appVersion===APP_VER)result.code=prior.code;
    if(evidence==='LIVE_MISSING_OR_CHANGED')result.status='held';
   }
   const liveResults=report.operations.filter(r=>liveOps.some(op=>op.id===r.id));
   const saved=liveResults.filter(r=>/LIVE_(SAVED|RENDERED)$/.test(r.code)).length;
   const rendered=liveResults.filter(r=>/LIVE_RENDERED$/.test(r.code)).length;
   liveSummary=liveResults.length?'本人用公演の保存 '+saved+'/'+liveResults.length+'件・歌割を開いた公演 '+rendered+'件。':'';
   // Only assert list presence after a durable read and a real owner list render.
   if(ownerREC()&&document.querySelector?.('[data-settings-panel="rec-materials"]')){
    const visible=new Set(Array.from(document.querySelectorAll('[data-rec-song]'),el=>el.dataset.recSong));
    const refs=new Set(Array.from(document.querySelectorAll('[data-rec-reference-song]'),el=>el.dataset.recReferenceSong));
    const byId=new Map(manifest.operations.map(op=>[op.id,op]));
    for(const result of report.operations){
     const op=byId.get(result.id);
     if(op?.type!=='recording-addition'||!op.packet.group?.nopub||!op.packet.songs.every(x=>x.recSession?.label))continue;
     const songs=op.packet.songs,stored=songs.every(x=>state.rsongs?.some(y=>y.id===x.id&&y.lines?.length));
     const readable=songs.every(x=>Array.from(document.querySelectorAll('[data-rec-open-lyrics]')).some(el=>el.dataset.recOpenLyrics===x.id&&el.isConnected&&!el.disabled));
     if(result.status==='applied'){
      if(!stored){result.status='held';delete result.appliedAt;result.code='REC_ROWS_MISSING';}
      else result.code=songs.every(x=>visible.has(x.id))?(readable?'REC_LIST_PRESENT':'REC_READER_MISSING'):'REC_LIST_NOT_SHOWN';
     }else if(readable&&songs.every(x=>refs.has(x.id))&&!outcomes[op.id])result.code='REC_REFERENCE_ONLY';
    }
   }
   // Do not retain the decoded library during asynchronous network writes.
   state=null;
   const confirmed=()=>{
    if(activeReport()&&editor===S&&context===idleContext()&&resultDelivery.status==='confirmed'){
     if(U.view==='live'&&!S.recMode&&liveOps.some(op=>op.packet.show.id===S.showId&&
       liveResults.some(x=>x.id===op.id&&x.status==='applied'&&/LIVE_RENDERED$/.test(x.code))))
      renderedChecks.set(S,{sourceSha,context,writer});
     return context;
    }
   };
   if(liveOps.length&&!displayBusy){
    // Retain only result metadata plus standalone LIVE rows. The REC comparison
    // depends on its own packets, so request a fresh report on the next full read.
    const brief=manifest.operations.map(op=>liveOps.includes(op)?op:{id:op.id,type:op.type,sha256:op.sha256,packet:{supersedes:op.packet?.supersedes}});
    lastLiveSource={manifest:{...manifest,operations:brief},sha:sourceSha,token:startToken,outcomes:{...outcomes}};
   }
   if(!activeReport())return;
   if(!writer){resultDelivery={status:'pending',code:'RESULT_WRITER_UNAVAILABLE'};refreshResults();return;}
   const identity={...report};delete identity.sequence;delete identity.observedAt;
   const digest=await PrivatePreparation.digest(identity);
   if(box.digest!==digest){box={clientId:box.clientId,sequence:box.sequence+1,digest,report};await idbPut(resultKey,box);if(JSON.stringify(await idbGet(resultKey))!==JSON.stringify(box))throw failure('RESULT_STORAGE_UNVERIFIED');}
   if(box.confirmed===box.digest){resultDelivery={status:'confirmed',path:'utacheck/results/'+box.clientId+'.json',sequence:box.sequence};refreshResults();return confirmed();}
   if(!activeReport())return;
   const response=await root.PreparationResults.write({report:box.report,token:writer,isActive:activeReport});
   if(!activeReport())return;
   resultDelivery=response;
   if(response.status==='confirmed'){box.confirmed=box.digest;await idbPut(resultKey,box);refreshResults();return confirmed();}
  }catch(error){resultDelivery={status:'pending',code:error.preparationCode||'RESULT_STORAGE_UNVERIFIED'};}
  refreshResults();
 }
 function refreshResults(){
  document.querySelectorAll?.('[data-preparation-result-status]').forEach(el=>el.textContent=resultText());
 }
 function resultText(){return (typeof S!=='undefined'&&!S.recMode?liveSummary:'')+deliveryText();}
 function deliveryText(){if(resultDelivery.code==='RESULT_WRITER_UNAVAILABLE')return '本人用の受領報告先が書き込み未設定です。端末の反映は外部から確認できません。';return resultDelivery.status==='confirmed'?'確認結果を本人用の保存先に記録しました。':resultDelivery.status==='pending'?'dotへの結果送信は未確認です。次の受信確認時に再試行します（'+resultDelivery.code+'）。':'適用結果は受信後に非公開の保存先で確認します。';}
 // A newly arrived show can finish normal LIVE startup until the owner starts working.
 let selectingAtLaunch = true;
 const keepCurrentShow = () => { selectingAtLaunch = false; };
 for (const event of ['pointerdown','click','keydown','input','wheel','touchstart','drop']) {
  document.addEventListener(event,keepCurrentShow,{capture:true,once:true,passive:true});
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)keepCurrentShow();});
 // Keep only the receipt summary, never another copy of the library. A full
 // audit still runs on manual checks, foregrounding, edits and every 10 minutes.
 let idleAudit=null;
 function idleContext(){
  return JSON.stringify([stateRevision,saveSeq,S.recMode,S.showId,S.rsongId,U.view,U.songIdx,U.overview]);
 }
 let retryAt=0,delay=0;
 async function receive(force=false){
  if(!force&&!manualPending&&lightMode())return {status:'deferred',reason:'light-mode'};
  if(Date.now()<retryAt)return {status:'throttled'};
  if(connectionPending)return {status:'busy'};
  if(force){manualPending=true;keepCurrentShow();}
  if(running||displayBusy)return {status:'busy'};
  const reason=waitingReason();
  // A blocked editor must never suppress a verified, read-only refresh.
  const referenceOnly=!!reason&&['saving','editor','menu','editing','interaction','schedule','reading'].includes(reason)
   &&ownerREC()&&document.querySelector?.('[data-rec-toolbar]')&&Date.now()-lastPreviewRead>=60000;
  if(referenceOnly)lastPreviewRead=Date.now();
  if(reason&&!referenceOnly){
   if(manualPending||resumePending||Date.now()-lastAttempt>=60000){
    setStatus({kind:'deferred',reason});
    queueResume(reason);
   }
   return {status:'deferred',reason};
  }
  if(!referenceOnly&&!manualPending&&!resumePending&&Date.now()-lastAttempt<60000)return {status:'throttled'};
  clearTimeout(interactionRetry);interactionRetry=null;
  const passive=!manualPending&&!resumePending&&!referenceOnly&&lastAttempt>0&&status.kind==='current';
  const previous=passive?idleAudit:null;
  idleAudit=null;
  manualPending=false;resumePending=false;lastAttempt=Date.now();running=true;let token,currentOperation=null,reportSource=null;
  const addedLiveShows=[],outcomes={};
  let changedLiveDelivery=false;
  const openAddedShow=()=>{
   if(!selectingAtLaunch||!addedLiveShows.length)return false;
   keepCurrentShow();
   const previous=S.showId;
   if(typeof openLatestOwnerLaunchShow==='function')openLatestOwnerLaunchShow(addedLiveShows);
   return S.showId!==previous;
  };
  try{
   await loadCredential();token=sourceToken();
   if(!token){setStatus({kind:'missing-token'});return {status:'missing-token'};}
   setStatus({kind:'checking'});
   const context=idleContext();
   const stillCurrent=sha=>!!previous&&previous.sha===sha&&previous.token===token&&sourceToken()===token
    &&previous.context===context&&idleContext()===context&&ready()&&!manualPending&&!saveErr
    &&Date.now()>=previous.at&&Date.now()-previous.at<600000&&resultDelivery.status!=='pending';
   const source=await readSource({...config,token,isCurrent:stillCurrent,isActive:()=>startupPhase==='ready'&&!document.hidden&&recordingInboxCanWrite()&&sourceToken()===token,
    onProgress:progress=>{if(startupPhase==='ready'&&!document.hidden&&sourceToken()===token)setStatus({kind:'checking',phase:progress.phase});}});
   if(source.status==='unchanged'){
    if(!stillCurrent(source.sourceSha))throw failure('DEFERRED');
    idleAudit=previous;setStatus(previous.status);return {status:'current'};
   }
   if(source.status!=='ready'){
    if(['HTTP_429','RATE_LIMITED'].includes(source.code)){delay=Math.min(900000,Math.max(90000,delay*2));retryAt=Date.now()+delay;}
    const code=source.code,stage=['identity','repository','contents','blob'].includes(source.stage)?source.stage:undefined;setStatus({kind:code==='MISSING_TOKEN'?'missing-token':['OWNER_MISMATCH','REPOSITORY_NOT_PRIVATE','REPOSITORY_MISMATCH','HTTP_401','HTTP_403','HTTP_404'].includes(code)?'access':code==='UNSUPPORTED'?'unsupported':'offline',code,stage});
    return {status:status.kind,code};
   }
   const manifest=await PrivatePreparation.validate(source.manifest,config.owner);
   // Owner-only reference material is independent of the write gate. A scroll
   // during a long read must not discard the verified same-day bundle.
   if(source.recMarks&&ownerREC()&&sourceToken()===token&&typeof lyricCues!=='undefined')void lyricCues.accept(source.recMarks,manifest);
   sourceStamp=manifest.createdAt?new Date(Date.parse(manifest.createdAt)+32400000).toISOString().slice(0,16).replace('T',' ')+' JST':'';
   reportSource={manifest,sha:source.sourceSha};
   if(lastLiveSource?.sha!==source.sourceSha||lastLiveSource?.token!==token){lastLiveSource=null;liveSummary='';}
   if(startupPhase==='ready'&&!document.hidden&&ownerREC()&&sourceToken()===token&&!REC&&!recordingStartPending&&!recordingFinalizePending){
    const today=new Date(Date.now()+32400000).toISOString().slice(0,10);
    const upcoming=manifest.operations.filter(op=>op.type==='recording-addition'&&op.packet.group?.nopub&&
     op.packet.songs?.every(s=>s.recSession?.label)&&op.packet.plan?.slots?.[0]?.date>=today&&
     !S.privatePreparations?.[op.id]&&!PrivatePreparation.superseded(S,op,manifest.operations))
     .sort((a,b)=>a.packet.plan.slots[0].date.localeCompare(b.packet.plan.slots[0].date));
    const first=upcoming[0];
    if(first){
     referenceBatch=upcoming;
     const same=upcoming.filter(op=>sameSession(first,op));
     if(!held?.persisted||held.reason.startsWith("前回")||held.token!==token||same.some(op=>!held.ops.some(old=>old.sha256===op.sha256))){
      try{validateReference(first);await keepHeld(first,token,'受信済み。録音への登録は端末の保存確認後に完了します。');}catch(_){}
     }else showHeld();
    }
   }
   if(referenceOnly&&waitingReason()){
    queueResume(waitingReason());
    setStatus({kind:'deferred',reason:waitingReason()||reason});
    await reportResults(manifest,source.sourceSha);
    return {status:'deferred',reason};
   }
   if(!ready()||sourceToken()!==token)throw failure('DEFERRED');
   const activeSlots=(S.plan?.slots||[]).filter(x=>x.a0!=null&&x.a1==null),activePlan=activeSlots.length>0;
   // Commit owner-only additions before spending time checking unrelated originals.
   // Use the normal writer gate and durable transaction, including on resumed reads.
   const standalone=op=>privateLive(op)||concertLive(op);
   const requested=typeof ownerLinkedShowId==='function'?ownerLinkedShowId():'';
   const fast=manifest.operations.filter(op=>standalone(op)&&!S.privatePreparations?.[op.id]);
   const early=new Set();
   if(fast.length&&(!S.recMode||fast.some(concertLive))){
    fast.sort((a,b)=>Number(b.packet.show.id===requested)-Number(a.packet.show.id===requested));
    await establishOwner();
    // Stage independent routes against the same editor. Invalid or edited
    // operations go to the ordinary conflict path without blocking a sibling.
    const batch=[];
    let staged=S;
    for(const op of fast.filter(concertLive)){
     try{staged=PrivatePreparation.apply(staged,op,operationAdapters(manifest.operations)).state;batch.push(op);}
     catch(e){if(e.preparationCode==='OPERATION_ID_REUSED')throw e;}
    }
    staged=null;
    const bundles=batch.length?[batch]:[];
    if(!S.recMode)for(const op of fast.filter(privateLive))bundles.push([op]);
    for(const bundle of bundles){
     const op=bundle[0];currentOperation=op;
     if(bundle!==batch){
      try{PrivatePreparation.apply(S,op,operationAdapters(manifest.operations))}
      catch(e){if(e.preparationCode==='OPERATION_ID_REUSED')throw e;continue}
     }
     if(await applyOne(op,token,source.sourceSha,null,manifest.operations,undefined,bundle===batch?batch:null)){
      for(const edit of bundle){
       const showId=edit.packet.show.id;
       early.add(edit.id);addedLiveShows.push(showId);
       if(bundle===batch&&typeof showHasPublishedSongOverride==='function'&&showHasPublishedSongOverride(S.shows.find(sw=>sw.id===showId)))changedLiveDelivery=true;
       if(requested===showId&&ownerLinkedShowId()===requested&&ready()&&openOwnerLiveShow(requested)){
        clearOwnerShowLink();keepCurrentShow();render(true);await saveNow();
       }
      }
     }
    }
    if(early.size){
     if(openAddedShow())await saveNow();
     if(typeof refreshOwnerRecentLive==='function')refreshOwnerRecentLive();
     setStatus({kind:'applied',count:early.size,sourceSha:source.sourceSha});
     await reportResults(manifest,source.sourceSha);
    }
    currentOperation=null;
   }
   // Previously imported shows need a durable readback too. Do it before
   // unrelated REC sessions or original workbooks can interrupt this pass.
   let checkedContext;
   if(!S.recMode&&!lastLiveSource&&manifest.operations.some(op=>(privateLive(op)||concertLive(op))&&S.shows.some(s=>s.id===op.packet.show.id))){
    checkedContext=await reportResults(manifest,source.sourceSha);
   }
   const unapplied=[];
   for(const op of manifest.operations){
    if(PrivatePreparation.superseded(S,op,manifest.operations))continue;
    const receipt=S.privatePreparations?.[op.id];
    if(!receipt||receipt.sha256!==op.sha256||receipt.type!==op.type||needsLiveDeliveryRepair(op)||op.type==='original-excel'&&(receipt.targetSha256!==await originalTargetFingerprint(S,op.packet)||!await originalExcelPresent(op.packet)))unapplied.push(op);
    if(!ready()||sourceToken()!==token)throw failure('DEFERRED');
   }
   // A past slot left started must not hide an independent future session.
   // Append-only future dates preserve every existing slot and selected song.
   // Same-day corrections and dates we cannot compare still wait.
   const futureAddition=op=>op.type==='recording-addition'&&Array.isArray(op.packet.plan?.slots)&&op.packet.plan.slots.length>0
    &&activeSlots.every(current=>/^\d{4}-\d{2}-\d{2}$/.test(current.date||'')&&op.packet.plan.slots.every(next=>/^\d{4}-\d{2}-\d{2}$/.test(next.date||'')&&next.date>current.date));
   // Adding a separate LIVE show cannot change the active REC slot or its material.
   const eligible=unapplied.filter(op=>!activePlan||['recording-song','original-excel','recording-update'].includes(op.type)
    ||op.type==='live-addition'&&(op.packet.version===2||op.packet.version===1&&op.packet.group?.nopub===true)||futureAddition(op));
   // Prioritize independent, private dated sessions before unrelated workbooks.
   const dated=op=>op.type==='recording-addition'&&op.packet.group?.nopub&&op.packet.songs?.every(song=>song.recSession?.label);
   const dateKey=op=>op.packet.plan?.slots?.[0]?.date||'';
   const today=new Date(Date.now()+32400000).toISOString().slice(0,10);
   const rank=op=>dateKey(op)>=today?0:1;
   referenceBatch=unapplied.filter(dated);
   const blocked=unapplied.filter(op=>dated(op)&&!eligible.includes(op)&&dateKey(op)>=today);
   if(blocked.length)await holdConflict(blocked[0],token,'進行中の録音予定を保持しています。');
   const pending=[...eligible.filter(dated).sort((a,b)=>rank(a)-rank(b)),...eligible.filter(op=>!dated(op))];
   if(requested&&pending.some(op=>standalone(op)&&op.packet.show.id===requested)){
    const rankLive=op=>standalone(op)?(op.packet.show.id===requested?0:1):2;
    pending.sort((a,b)=>rankLive(a)-rankLive(b));
   }
   const receivedAt=Date.now();
   if(unapplied.length&&!pending.length){setStatus({kind:'active-plan'});await reportResults(manifest,source.sourceSha);return {status:'deferred'};}
   if(!pending.length&&early.size)return {status:'applied',count:early.size,conflicts:0};
   if(!pending.length){
    setStatus({kind:'current',sourceSha:source.sourceSha,originals:originalSummary(manifest)});
    if(checkedContext!==idleContext())await reportResults(manifest,source.sourceSha);
    if(!referenceOnly&&!unapplied.length&&ready()&&!saveErr&&sourceToken()===token&&context===idleContext()&&resultDelivery.status!=='pending')
     idleAudit={sha:source.sourceSha,token,context,status,at:Date.now()};
    return {status:'current'};
   }
   await establishOwner();if(sourceToken()!==token)throw failure('DEFERRED');
   let count=early.size,conflicts=0,addedRecording=false,firstConflict=null;
   let checkedREC=false;
   for(const operation of pending.filter(op=>op.type!=='original-excel')){
    // Check each independent addition against the current device. An older
    // conflicting packet must not keep a later, unrelated session out forever.
    if(!checkedREC&&!dated(operation)&&addedRecording&&S.recMode){
     checkedREC=true;U.recArtistFilter='';render();await reportResults(manifest,source.sourceSha,outcomes);
    }
    currentOperation=operation;let preparedLiveSongs;
    try{
     try{PrivatePreparation.apply(S,operation,operationAdapters(manifest.operations));}
     catch(error){
      if(error.preparationCode!=='LIVE_ORIGINAL_NOT_PREPARED')throw error;
      const before=S,revision=stateRevision;
      preparedLiveSongs=await prepareLiveOriginals(operation,manifest.operations,()=>S===before&&stateRevision===revision&&ready()&&sourceToken()===token);
      PrivatePreparation.apply(S,operation,operationAdapters(manifest.operations,preparedLiveSongs));
     }
    }catch(error){
     if(['OPERATION_ID_REUSED','DEFERRED'].includes(error.preparationCode))throw error;
     if(dated(operation)&&dateKey(operation)>=today)
      await holdConflict(operation,token,'既存の予定・編集内容と競合したため、資料だけを表示しています。');
     outcomes[operation.id]={status:'held',code:error.preparationCode||'PREPARATION_CONFLICT'};
     if(!firstConflict)firstConflict={code:outcomes[operation.id].code,operationTitle:operation.packet?.songs?.[0]?.title||operation.packet?.song?.title||operation.id};
     conflicts++;continue;
    }
    const existingReceipt=S.privatePreparations?.[operation.id];
    // Revalidate the authenticated immutable packet locally. Older snapshots use the usual network recheck.
    let snapshot;
    if(dated(operation)&&Date.now()-receivedAt<15000){
     const raw=JSON.stringify({...manifest,operations:[operation]});
     snapshot=Object.freeze({raw,session:true,sha256:await PrivatePreparation.digest(raw)});
    }
    if(await applyOne(operation,token,source.sourceSha,snapshot,manifest.operations,preparedLiveSongs)){
     if(dated(operation)&&S.recMode){
      U.recArtistFilter='';render();
     }
     count++;
     if(['recording-song','recording-addition'].includes(operation.type))addedRecording=true;
     if(operation.type==='live-addition'){
      const showId=operation.packet.show.id;
      if(!existingReceipt)addedLiveShows.push(showId);
      if(requested===showId&&standalone(operation)&&ownerLinkedShowId()===showId&&ready()&&openOwnerLiveShow(showId)){
       clearOwnerShowLink();keepCurrentShow();render(true);await saveNow();
      }
      const savedShow=S.shows.find(show=>show.id===showId);
      if(savedShow && (!savedShow.nopub || typeof showHasPublishedSongOverride==='function'&&showHasPublishedSongOverride(savedShow)))changedLiveDelivery=true;
     }
    }
   }
   // Confirm REC before potentially slow or conflicting workbook imports.
   if(!checkedREC&&addedRecording&&S.recMode){U.recArtistFilter='';render();await reportResults(manifest,source.sourceSha,outcomes);}
   // The playable set is saved. Open it before background workbook attachments or reporting.
   if(openAddedShow())await saveNow();
   const currentTitles=new Set((S.songs||[]).filter(so=>so.showId===S.showId).map(so=>String(so.title).normalize('NFKC').replace(/\s/g,'')));
   const priority=op=>op.packet.displayCuts?0:currentTitles.has(op.packet.name.normalize('NFKC').replace(/\.(xlsx|xls|xlsb)$/i,'').replace(/\s/g,''))?1:2;
   const originalOperations=pending.filter(op=>op.type==='original-excel').sort((a,b)=>priority(a)-priority(b)),batch={};
   // Commit bounded batches. A later touch must not discard already verified
   // workbooks, and each receipt tracks only the corresponding source's songs.
   for(let i=0;i<originalOperations.length;i+=3){
    currentOperation=originalOperations[i];
    count+=await applyOriginalBatch(originalOperations.slice(i,i+3),token,source.sourceSha,batch);
   }
   if(addedRecording){U.recArtistFilter='';render();}
   const originals=originalSummary(manifest);setStatus({kind:count?'applied':conflicts?'conflict':'current',count,conflicts,...(count?{}:firstConflict||{}),sourceSha:source.sourceSha,originals});await reportResults(manifest,source.sourceSha,outcomes);return {status:status.kind,count,conflicts,originals};
  }catch(error){const code=error.preparationCode||error.code||'PREPARATION_CONFLICT';
   const reason=code==='DEFERRED'?waitingReason():undefined;
   if(['HTTP_429','RATE_LIMITED'].includes(error.sourceCode)){delay=Math.min(900000,Math.max(90000,delay*2));retryAt=Date.now()+delay;}
   setStatus({kind:code==='PREPARATION_SOURCE_RECHECK_FAILED'?'offline':code==='CREDENTIAL_UNREADABLE'?'connection-error':code==='DEFERRED'?'deferred':code==='MULTIPLE_WINDOWS'?'multiple-windows':code==='OWNER_REQUIRED'?'owner-required':code==='UNSUPPORTED'?'unsupported':code==='SAVE_UNVERIFIED'?'unverified':'conflict',code:error.sourceCode||code,stage:error.sourceStage,reason,operationType:currentOperation?.type,operationTitle:currentOperation?.packet?.songs?.[0]?.title||currentOperation?.packet?.song?.title||currentOperation?.id});
   if(code==='DEFERRED')queueResume(reason);
   if(reportSource&&sourceToken()===token&&(ownerREC()||addedLiveShows.length||reportSource.manifest.operations.some(privateLive))&&code!=='SAVE_UNVERIFIED'){
    const reason=/^[A-Z][A-Z_0-9]{0,79}$/.test(code)?code:'REC_SAVE_PENDING';
    if(currentOperation)outcomes[currentOperation.id]={status:code==='DEFERRED'?'deferred':'held',code:reason};
    await reportResults(reportSource.manifest,reportSource.sha,outcomes);

   }
   return {status:status.kind,code};
  }finally{
   referenceBatch=[];running=false;
   if(resumePending&&!waitingReason()&&status.reason)queueResume('');
   if(ownerREC())showHeld();
   if(addedLiveShows.length&&typeof refreshOwnerRecentLive==='function')refreshOwnerRecentLive();
   if(changedLiveDelivery && typeof schedulePush==='function')schedulePush();
   openAddedShow();
   if(['current','applied','conflict'].includes(status.kind))keepCurrentShow();
   if(typeof ownerLinkedShowId==='function'&&ownerLinkedShowId()&&document.querySelector('[data-owner-show-waiting]'))render(true);
  }
 }
 // A failed write must not prevent reading the verified file the owner just
 // selected. This dialog never edits state, writes a receipt or publishes data.
 function previewLiveFile(ops,code){
  if(VIEW()||preview||previewLoading||/^#[ge]=/.test(location.hash))return;
  const reason=({LIVE_STATE_LIMIT:'保存可能なサイズまたは形式を超えました。',LIVE_STORAGE_CHANGED:'保存中に別の変更がありました。',LIVE_STORAGE_READ:'保存先を読み取れませんでした。',LIVE_BACKUP_FAILED:'元の記録を退避できませんでした。',LIVE_BACKUP_CHANGED:'退避した記録と一致しません。',LIVE_HOLD:'復旧処理が保留中です。',MULTIPLE_WINDOWS:'別の画面で開いています。',DEFERRED:'ほかの処理が進行中です。',LIVE_NOT_OPEN:'公演を直接開けませんでした。'})[code]||'端末への保存を確認できませんでした。';
  const d=document.createElement('dialog');d.dataset.liveFilePreview='';
  d.style.cssText='margin:auto;inset:0;width:min(96vw,700px);height:90dvh;box-sizing:border-box;padding:14px;border:1px solid #495567;border-radius:16px;background:#15171d;color:#fff;overflow:hidden';
  d.innerHTML='<div style="display:flex;flex-direction:column;height:100%;gap:8px"><div style="display:flex;align-items:center;gap:10px"><b style="flex:1">歌割を表示中</b><button class="chip" data-live-preview-close>閉じる</button></div><small></small><select aria-label="公演" data-live-preview-show></select><select aria-label="曲" data-live-preview-song></select><div data-live-preview-lines style="flex:1;overflow:auto;overscroll-behavior:contain;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6"></div></div>';
  d.querySelector('small').textContent=reason+' 選んだファイルを閲覧しています。';
  const [show,song]=d.querySelectorAll('select'),lines=d.querySelector('[data-live-preview-lines]');
  for(const el of [show,song])el.style.cssText='width:100%;min-height:44px;font-size:16px;background:#30343e;color:white;border-radius:10px;padding:6px';
  for(const {packet} of ops)show.add(new Option(packet.show.name));
  function draw(){
   const p=ops[show.selectedIndex].packet,people=new Map(p.members.map(m=>[m.id,m.name]));
   lines.replaceChildren();
   for(const line of p.songs[song.selectedIndex].lines){
    const row=document.createElement('div'),who=document.createElement('div');
    row.style.cssText='padding:8px 0;border-bottom:1px solid #323742';
    who.style.cssText='font-size:14px;font-weight:bold;color:#a6ccff';
    who.textContent=line.label||line.parts.map(id=>people.get(id)).filter(Boolean).join('・');
    if(line.cut)row.style.textDecoration='line-through';
    row.append(who,document.createTextNode(line.t));lines.append(row);
   }
   lines.scrollTop=0;
  }
  show.onchange=()=>{song.replaceChildren();ops[show.selectedIndex].packet.songs.forEach((s,i)=>song.add(new Option((i+1)+'　'+s.title)));draw();};
  song.onchange=draw;d.querySelector('button').onclick=()=>d.close();
  d.onclose=()=>d.remove();document.body.append(d);d.showModal();show.onchange();
 }
 async function importFile(file,session=false,live=false){
  let confirmedLive;
  if(running)return {status:'busy'};
  if(!ready()){setStatus({kind:'deferred',reason:waitingReason()});return {status:'deferred'};}
  running=true;const token=sourceToken();
  try{
   if(!file||typeof file.text!=='function'||!Number.isSafeInteger(file.size)||file.size<1||file.size>20*1024*1024)throw failure('INVALID_MANIFEST');
   const raw=await file.text();
   if(typeof raw!=='string'||new TextEncoder().encode(raw).byteLength>20*1024*1024)throw failure('INVALID_MANIFEST');
   const manifest=await PrivatePreparation.validate(JSON.parse(raw),config.owner);
   // This entry point is deliberately lyrics-only: old schedules and LIVE
   // operations in an exported manifest must not run as a side effect.
   if(live&&(!manifest.operations.length||!manifest.operations.every(op=>op.type==='live-addition'&&op.packet.version===1&&op.packet.group?.nopub===true)))throw failure('INVALID_MANIFEST');
   const operations=manifest.operations.filter(op=>op.type===(live?'live-addition':session?'recording-addition':'recording-song'));
   if(session){
    if(operations.length!==1||manifest.operations.length!==1)throw failure('INVALID_MANIFEST');
    if(S.plan?.slots?.some(x=>x.a0!=null&&x.a1==null))throw failure('ACTIVE_RECORDING');
    const p=operations[0].packet;
    if(!p.songs?.length||!p.songs.every(x=>x.recSession?.label&&x.lines?.length&&x.lines.every(l=>!l.t||l.parts?.length)&&p.plan?.slots?.some(y=>y.songId===x.id&&y.date?.replaceAll('-','/')===x.recSession.label)))throw failure('INVALID_RECORDING');
   }
   if(!operations.length)throw failure('NO_RECORDING_SONGS');
   if(!ready()||sourceToken()!==token)throw failure('DEFERRED');
   let candidate=S;const pending=[];
   for(const op of operations){const result=PrivatePreparation.apply(candidate,op,operationAdapters(operations));candidate=result.state;if(result.status!=='already-applied')pending.push(op);}
   if(!pending.length){if(live)return {status:'current',operations};if(!session)setStatus({kind:'current'});return {status:'current'};}
   const titles=live?pending.map(op=>op.packet.show.name+'（'+op.packet.songs.length+'曲）').join('、'):session?pending[0].packet.songs.map(x=>x.recSession.label+' '+x.title+' '+x.lines.length+'行').join('、')+' ／ '+pending[0].packet.plan.slots.map(y=>y.name+' '+y.place).join('、')+' の予定も追加':pending.map(op=>op.packet.song.title).join('、');
   if(!root.confirm(live?titles+' を本人用に追加しますか？ 既存の公演は保持します。':'REC曲 '+pending.length+'曲（'+titles+'）をこの端末に追加します。\n既存の曲・録音・予定は保持し、ファイルは送信しません。\n追加しますか？'))return {status:'cancelled'};
   if(live)confirmedLive=operations;
   if(!ready()||sourceToken()!==token)throw failure('DEFERRED');
   const localSource=Object.freeze({raw,session,live,pending,sha256:await PrivatePreparation.digest(raw)});
   await establishOwner();if(!ready()||sourceToken()!==token)throw failure('DEFERRED');
   // One selected file is one transaction, including the backup and reread.
   if(live){await applyOne(pending[0],token,null,localSource);return {status:"applied",operations};}
   let count=0;for(const op of pending)if(await applyOne(op,token,null,localSource))count++;
   // Reveal newly added artists without changing the current song or take.
   U.recArtistFilter='';render();
   setStatus({kind:'applied',count});return {status:'applied',count};
  }catch(error){const code=error.preparationCode||error.code||'PREPARATION_CONFLICT';
   setStatus({kind:code==='CREDENTIAL_UNREADABLE'?'connection-error':code==='DEFERRED'?'deferred':code==='MULTIPLE_WINDOWS'?'multiple-windows':code==='OWNER_REQUIRED'?'owner-required':code==='UNSUPPORTED'?'unsupported':code==='SAVE_UNVERIFIED'?'unverified':'conflict',code,reason:code==='DEFERRED'?waitingReason():undefined});return {status:status.kind,code,confirmedLive};
  }finally{running=false;}
 }
 document.addEventListener('click',event=>{
  if(!event.target.closest?.('[data-act="owner-live-file"]')||VIEW()||preview||previewLoading)return;
  event.preventDefault();event.stopImmediatePropagation();
  const input=document.createElement('input');input.type='file';input.accept='.json,application/json';
  input.onchange=async()=>{
   if(!input.files?.[0])return;
   const result=await importFile(input.files[0],false,true);
   if(result.status==='cancelled')return;
   if(!result.operations){
    if(result.confirmedLive){previewLiveFile(result.confirmedLive,result.code);return;}
    root.alert(({busy:'ほかの資料を受信中です。',deferred:'保存中または編集中です。',conflict:'このファイルの内容か、同じ公演の登録に相違があります。'})[result.status]||statusText());return;
   }
   const id=ownerLinkedShowId();
   const selected=result.operations.find(op=>op.packet.show.id===id)||result.operations[0];
   if(openOwnerLiveShow(selected.packet.show.id)){if(id)clearOwnerShowLink();render(true);}
   else previewLiveFile(result.operations,'LIVE_NOT_OPEN');
  };
  input.click();
 },true);
 function chooseFile(){
  if(running)return;
  const input=document.createElement('input');input.type='file';input.accept='.json,application/json';
  input.onchange=()=>{if(input.files?.[0])void importFile(input.files[0]);};input.click();
 }
 // Inert blocks ordinary input; the capture guard also covers programmatic
 // clicks during the short state-only transaction without altering app handlers.
 for(const name of ['click','input','change','keydown','submit','pointerdown','drop'])document.addEventListener(name,event=>{if(applying){event.preventDefault();event.stopImmediatePropagation();}},true);
 document.addEventListener('click',event=>{if(!event.target.closest?.('[data-act="private-preparation-check"]'))return;event.preventDefault();event.stopImmediatePropagation();void receive(true);},true);
 document.addEventListener('click',event=>{if(!event.target.closest?.('[data-act="private-preparation-file"]'))return;event.preventDefault();event.stopImmediatePropagation();chooseFile();},true);
 document.addEventListener('click',event=>{if(!event.target.closest?.('[data-act="private-preparation-setup"]'))return;event.preventDefault();event.stopImmediatePropagation();openConnection();},true);
 document.addEventListener('click',async event=>{
  const button=event.target.closest?.('[data-act="private-preparation-connect"]');if(!button)return;
  event.preventDefault();event.stopImmediatePropagation();
  if(connectionPending)return;
  const dialog=button.closest('[data-private-preparation-connection]');
  if(!dialog?.open)return;
  const field=dialog.querySelector('[data-private-preparation-token]'),option=dialog.querySelector('[data-owner-receipts]');
  const message=dialog.querySelector('[data-connection-message]');
  const show=text=>{message.textContent=text;message.scrollIntoView({block:'nearest'});};
  if(!validReadToken(field.value.trim())){
   field.focus();show('GitHubで作成した github_pat_ から始まる本人用キーを貼り付けてください。');return;
  }
  if(dialog.contains(document.activeElement))document.activeElement.blur();
  const consent=option.checked;
  connectionPending=true;button.disabled=field.disabled=option.disabled=true;
  show('接続を確認しています…');
  try{
   for(let i=0;i<60&&dialog.open;i++){
    const reason=waitingReason();
    if(!running&&!reason||['readonly','connection','startup','preview'].includes(reason))break;
    await new Promise(resolve=>setTimeout(resolve,180));
   }
   if(!dialog.open)return;
   const result=await connectReadCredential(field.value,()=>dialog.isConnected&&dialog.open&&option.checked===consent,consent);
   if(result.status==='connected'){
    field.value='';dialog.close();setTimeout(()=>void receive(true),250);
   }else if(dialog.open){
    if(result.code==='HTTP_404')show('保存先を開けません（404）。GitHubで shinkou-data が対象に含まれているか確認してください。');
    else if(result.code==='HTTP_401')show('このキーを確認できません（401）。有効期限と貼り付けた内容を確認してください。');
    else show(result.status==='busy'?'ほかの処理が終わってから、もう一度保存してください。':statusText());
   }
  }finally{connectionPending=false;button.disabled=field.disabled=option.disabled=false;}
 },true);
 // Screen changes after reception should not have to wait for another full download.
 let lastLiveSource=null,reportTimer=null,displayBusy=false;
 function queueDisplay(retries=0){
  if(lightMode()||!lastLiveSource||document.hidden||typeof S==='undefined'||S.recMode)return;
  clearTimeout(reportTimer);
  reportTimer=setTimeout(async()=>{
   const src=lastLiveSource;
   if(lightMode()||!src||src.token!==sourceToken()||U.view!=='live'||!src.manifest.operations.some(op=>op.packet?.show?.id===S.showId))return;
   if(running||displayBusy||!ready()){
    if(retries<30&&(running||displayBusy||['saving','interaction'].includes(waitingReason())))queueDisplay(retries+1);
    return;
   }
   const previous=renderedChecks.get(S);
   if(previous&&previous.sourceSha===src.sha&&previous.context===idleContext()&&previous.writer===resultWriter()
    &&resultDelivery.status==='confirmed'&&!saveErr&&!saveDirty)return;
   displayBusy=true;
   try{await reportResults(src.manifest,src.sha,src.outcomes)}finally{displayBusy=false}
  },950)
 }
 document.addEventListener('click',()=>queueDisplay(),true);
 document.addEventListener('visibilitychange',()=>queueDisplay());
 function start(){if(started)return;started=true;setInterval(()=>{void receive();},10000);setTimeout(()=>{void receive();},1200);navigator.serviceWorker?.addEventListener?.('controllerchange',()=>{lastAttempt=0;void receive();});window.addEventListener('online',()=>{lastAttempt=0;void receive();});document.addEventListener('visibilitychange',()=>{if(!document.hidden){lastAttempt=0;void receive();}});}
 root.PrivatePreparationUI=Object.freeze({settingsHTML,accessHTML,receive,readOriginalExcelPackets,importFile,connectReadCredential,start,isReceiving:()=>running||displayBusy,isApplying:()=>applying,getStatus:()=>({...status}),getResultStatus:()=>({...resultDelivery})});start();
})(globalThis);
