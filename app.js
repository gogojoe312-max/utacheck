/* 歌チェック — ライブ本番用 歌割チェックアプリ (offline PWA) */
"use strict";
// A failed or unfinished startup must never write an empty replacement state.
let startupPhase = 'loading';
const initialMemberEntry = typeof MemberLinkSession !== 'undefined' && typeof location !== 'undefined'
  ? MemberLinkSession.parse(location.hash) : null;
let isolatedMemberSession = null, memberCacheTimer = null, memberCacheDirty = false, rememberMemberHome = false;
const memberHomeKey = 'utacheck.member-home:v1';
function memberReaderActive() {
  return startupPhase === 'member' && !!isolatedMemberSession;
}
function memberUIAvailable() { return memberReaderActive() || recordingInboxCanWrite(); }
let startupRecoveryNetworkHold=true,startupRecoverySourceKind='',startupOriginalSnapshotRaw=null,startupRecoveryExcelSummary=null,startupRecoveryRestoredView=false;
function startupCanCommunicate(){return recordingInboxCanWrite()&&!startupRecoveryNetworkHold;}
function startupRecoveryCanAct(){return startupPhase==='blocked'&&!document.hidden&&!recordingInboxStale&&(!recordingInboxProfileRequired||!!recordingInboxOwner?.canWrite);}
/* Must precede app state initialization and boot. Unenrolled profiles keep legacy behavior. */
const recordingInboxEnrollmentKey = 'utacheck:recording-inbox:device-v1';
const recordingInboxWriterKey = 'utacheck:recording-inbox:writer-required-v1';
let recordingInboxProfileRequired = false, recordingInboxStale = false, recordingInboxOwner = null;
try {
  recordingInboxProfileRequired = localStorage.getItem(recordingInboxEnrollmentKey) !== null || localStorage.getItem(recordingInboxWriterKey) !== null;
} catch (_) { recordingInboxProfileRequired = true; recordingInboxStale = true; }
let recordingInboxWriters = 0, recordingInboxDrainWaiters = [], recordingInboxInvalidated = () => {};
let recordingInboxResolveBoot;
const recordingInboxBootReady = new Promise(resolve => { recordingInboxResolveBoot = resolve; });
function recordingInboxCanWrite() {
  return startupPhase === 'ready' && !recordingInboxStale && (!recordingInboxProfileRequired || !!recordingInboxOwner?.canWrite);
}
function recordingInboxAssertWriter() {
  if (!recordingInboxCanWrite()) { const error = new Error('この画面は読み取り専用です。編集用の画面を確認してください。'); error.code = 'EDITOR_READ_ONLY'; throw error; }
}
function recordingInboxAdmitWriter() {
  recordingInboxAssertWriter();
  recordingInboxWriters++;
  let done = false;
  return () => {
    if (done) return; done = true;
    recordingInboxWriters--;
    if (!recordingInboxWriters) { const ready = recordingInboxDrainWaiters; recordingInboxDrainWaiters = []; ready.forEach(resolve => resolve()); }
  };
}
function recordingInboxStorageSet(key, value) { recordingInboxAssertWriter(); return localStorage.setItem(key, value); }
function recordingInboxStorageRemove(key) { recordingInboxAssertWriter(); return localStorage.removeItem(key); }
function recordingInboxBeforeBoot() { return recordingInboxProfileRequired ? recordingInboxBootReady : Promise.resolve(true); }
function recordingInboxOwnerUI() {
  const memberOpening = memberReaderActive() || (startupPhase === 'loading' && initialMemberEntry);
  const denied = !memberOpening && (recordingInboxStale || (recordingInboxProfileRequired && !recordingInboxOwner?.canWrite)), appElement = document.getElementById('app');
  if (appElement) appElement.inert = !memberUIAvailable();
  let notice = document.getElementById('recording-inbox-readonly');
  if (!denied) { if (notice) notice.remove(); return; }
  const checking = !recordingInboxStale && (!recordingInboxOwner || ['pending','reloading'].includes(recordingInboxOwner.status));
  const ownerStatus = checking ? 'loading' : 'denied';
  if (notice?.dataset.ownerStatus === ownerStatus || !document.body) return;
  if (notice) notice.remove();
  notice = document.createElement('div'); notice.id = 'recording-inbox-readonly';
  notice.dataset.ownerStatus = ownerStatus;
  notice.setAttribute('role', checking ? 'status' : 'alert');
  notice.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#111215;color:#f3f4f7;padding:32px;overflow:auto;color-scheme:dark';
  const message = document.createElement('p');
  message.textContent = checking ? '読み込み中…' : 'この画面は読み取り専用です。ほかの歌チェックのタブを閉じてから、この画面を再読み込みしてください。自動受信には対応ブラウザが必要です。';
  const reload = document.createElement('button'); reload.dataset.inboxOwnerReload = '1'; reload.textContent = '再読み込み'; reload.onclick = () => location.reload();
  reload.hidden = checking;
  notice.append(message, reload); document.body.appendChild(notice);
}
async function recordingInboxDenyAndDrain() {
  recordingInboxStale = true;
  recordingInboxInvalidated();
  recordingInboxOwnerUI();
  if (recordingInboxWriters) await new Promise(resolve => recordingInboxDrainWaiters.push(resolve));
  if (recordingInboxOwner) recordingInboxOwner.release();
}
// No pagehide release: the app's existing handler starts an asynchronous save.
// Browser context destruction releases its lifetime lock only after this context ends.
window.addEventListener('storage', event => {
  if (memberReaderActive()) return;
  if (event.key === null || [recordingInboxEnrollmentKey, recordingInboxWriterKey].includes(event.key)) {
    recordingInboxProfileRequired = true;
    void recordingInboxDenyAndDrain();
  }
});
for (const type of ['click','input','change','keydown','submit','pointerdown','drop']) document.addEventListener(type, event => {
  const originalBackup=event.target.closest?.('#recovery-original-backup-check');
  if(type==='click'&&originalBackup&&startupPhase==='ready'){
    event.preventDefault();event.stopImmediatePropagation();if(!originalBackup.disabled)void recoveryInspectOriginalBackup();return;
  }
  if (recordingInboxCanWrite() || (typeof memberReaderActive === 'function' && memberReaderActive()) || event.target.closest?.('[data-inbox-owner-reload]')) return;
  const fileControl=event.target.closest?.('#startup-file-input,#startup-file-password,#startup-file-label,#startup-file-visibility,#startup-file-check,#startup-file-cancel,#startup-file-restore');
  if(startupPhase==='blocked'&&fileControl?.closest?.('#startup-protection')){
    event.stopImmediatePropagation();
    if(typeof startupAutomaticRecoveryActive!=='undefined'&&startupAutomaticRecoveryActive){event.preventDefault();return;}
    const id=fileControl.id;
    if(type==='pointerdown')return;
    if(type==='click'&&(id==='startup-file-password'||id==='startup-file-label'))return;
    if(type==='keydown'&&event.key==='Tab'&&!event.altKey&&!event.ctrlKey&&!event.metaKey)return;
    if(id==='startup-file-password'&&['input','change','keydown'].includes(type)){
      if(type==='keydown'&&event.key==='Enter'&&!event.isComposing&&event.keyCode!==229
          &&!(typeof startupFileIMEActive==='function'&&startupFileIMEActive())){event.preventDefault();void startupCheckLocalFile();}
      return;
    }
    if(id==='startup-file-input'&&type==='click'){startupCancelLocalFileInspection();return;}
    if(type==='keydown'&&['Enter',' '].includes(event.key)&&!event.altKey&&!event.ctrlKey&&!event.metaKey)return;
    event.preventDefault();
    if(id==='startup-file-input'&&type==='change')startupSelectLocalFile(fileControl.files?.[0]);
    if(id==='startup-file-check'&&type==='click'&&!fileControl.disabled)void startupCheckLocalFile();
    if(id==='startup-file-visibility'&&type==='click')startupTogglePassphrase();
    if(id==='startup-file-cancel'&&type==='click')startupCancelLocalFileInspection();
    if(id==='startup-file-restore'&&type==='click'&&!fileControl.disabled)void startupRestoreLocalFile();
    return;
  }
  const backupCheck = event.target.closest?.('#startup-backup-check');
  if (startupPhase === 'blocked' && backupCheck?.closest?.('#startup-protection')) {
    event.stopImmediatePropagation();
    if(typeof startupAutomaticRecoveryActive!=='undefined'&&startupAutomaticRecoveryActive){event.preventDefault();return;}
    if (type === 'pointerdown' || (type === 'keydown' && ['Enter',' '].includes(event.key) && !event.altKey && !event.ctrlKey && !event.metaKey)) return;
    event.preventDefault();
    if (type === 'click' && !backupCheck.disabled) void startupInspectBackups();
    return;
  }
  // The protection panel contains only static text. Keep editor handlers blocked,
  // while allowing the browser's own scrolling on this non-inert panel.
  if (startupPhase === 'blocked' && type === 'pointerdown'
      && event.target.closest?.('#startup-protection')) {
    event.stopImmediatePropagation(); return;
  }
  event.preventDefault(); event.stopImmediatePropagation();
}, true);
recordingInboxOwnerUI();


const KEY = "utacheck.v1";
const APP_VER = "16.41.58.136";
const uid = () => Math.random().toString(36).slice(2, 9);
const h = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const TAGS = [
  { c: "音程",    id: "pitch",  l: "音程"       },
  { c: "音程",    id: "pHi",    l: "音程高い"     },
  { c: "音程",    id: "pLo",    l: "音程低い"     },
  { c: "音程",    id: "pUn",    l: "不自然"     },
  { c: "音程",    id: "pWob",   l: "音程不安定" },

  { c: "タイミング", id: "rhythm", l: "リズム"   },
  { c: "タイミング", id: "fast",   l: "リズム速い"     },
  { c: "タイミング", id: "slow",   l: "リズム遅い"     },
  { c: "タイミング", id: "long",   l: "長い"     },
  { c: "タイミング", id: "short",  l: "短い"     },

  { c: "出音",    id: "attack", l: "アタック"   },
  { c: "出音",    id: "accent", l: "アクセント" },
  { c: "出音",    id: "diction",l: "滑舌"       },
  // 以前のメンバー画面は未登録のIDをそのまま表示するため、新しい指示はIDも表示名にする。
  { c: "出音",    id: "喉",      l: "喉" },
  { c: "出音",    id: "がならない", l: "がならない" },

  { c: "表情",    id: "strong", l: "強い"       },
  { c: "表情",    id: "weak",   l: "弱い"       },
  { c: "表情",    id: "nuance", l: "ニュアンス" },
  { c: "表情",    id: "dark",   l: "暗い"       },
  { c: "表情",    id: "bright", l: "明るい"     },
  { c: "表情",    id: "face",   l: "顔"         },

  { c: "ミス",    id: "flip",   l: "裏返り"     },
  { c: "ミス",    id: "nuke",   l: "抜けた"     },
  { c: "ミス",    id: "lyric",  l: "歌詞"       },
  { c: "ミス",    id: "gara",   l: "ガラつき"   },
  { c: "ミス",    id: "mic",    l: "マイク"     },
  { c: "ミス",    id: "noise",  l: "ノイズ"     },

  { c: "バランス", id: "level",  l: "レベル"     },
  { c: "バランス", id: "lvHi",   l: "レベル大きい" },
  { c: "バランス", id: "lvLo",   l: "レベル小さい" },
  { c: "バランス", id: "lenEq",  l: "長さ揃える" },
  { c: "バランス", id: "ハモ歌う", l: "ハモ歌う" },

  { c: "良い",    id: "good",   l: "◎良い"     },
  { c: "良い",    id: "close",  l: "惜しい"     },
  { c: "良い",    id: "oke",    l: "オケ聴く"   },
  { c: "良い",    id: "swap",   l: "差し替え"   },
  { c: "良い",    id: "sing",   l: "歌う"       },
];
const CATCOL = {
  "音程": "#FF6B4A", "タイミング": "#F0B23C", "出音": "#3FC7C0",
  "表情": "#A98BFF", "ミス": "#FF3B6B", "バランス": "#4C9BFF", "良い": "#5BC98A",
};
const catOf = (id) => (TAGS.find((t) => t.id === id) || {}).c || "";
const noteColor = (n) => {
  if (n.tags.includes("good")) return CATCOL["良い"];
  const c = (n.tags || []).map(catOf).find(Boolean);
  return CATCOL[c] || "var(--bad)";
};
// 以前つけた記録が生IDで出ないように
const LEGACY = { breath: "ブレス", volume: "声量", tone: "声色" };
const tagName = (id) => (TAGS.find((t) => t.id === id) || {}).l || LEGACY[id] || id;

// 指摘はこの4つで固定。詳しい指示はiPhoneの文字入力ですぐ残す。既存の手書き記録は表示だけ維持する。
// 現場用の短縮語。完全一致を先に、語尾/語頭の定型を次に展開する。
// 例: 「たかい」→「音程高い」。自由文はそのまま残す。
const NOTE_SHORTHAND = new Map([
  ["たかい","音程高い"],["高い","音程高い"],["ひくい","音程低い"],["低い","音程低い"],
  ["おんてい","音程"],["音程","音程"],["ふあんてい","音程不安定"],["不安定","音程不安定"],
  ["はやい","リズム速い"],["早い","リズム速い"],["速い","リズム速い"],["おそい","リズム遅い"],["遅い","リズム遅い"],
  ["ながい","長い"],["長い","長い"],["みじかい","短い"],["短い","短い"],
  ["つよい","強い"],["強い","強い"],["よわい","弱い"],["弱い","弱い"],
  ["くらい","暗い"],["暗い","暗い"],["あかるい","明るい"],["明るい","明るい"],
  ["かつぜつ","滑舌"],["滑舌","滑舌"],["かし","歌詞"],["歌詞","歌詞"],
  ["うらがえり","裏返り"],["裏返り","裏返り"],["がらつき","ガラつき"],["のいず","ノイズ"],
  ["おおきい","レベル大きい"],["大きい","レベル大きい"],["ちいさい","レベル小さい"],["小さい","レベル小さい"],
  ["りずむ","リズム"],["にゅあんす","ニュアンス"],["よい","良い"],["いい","良い"],["ぶれす","ブレス"],
  ["おしい","惜しい"],["惜しい","惜しい"],["おけ","オケ聴く"],["うたう","歌う"],["さしかえ","差し替え"]
]);
// 入力の省略形は、既存の指摘IDにだけ対応させる。
const NOTE_ALIASES = [
  ["pHi",["たか","たかい","高い"]], ["pLo",["ひく","ひくい","低い"]],
  ["fast",["はや","はやい","早い","速い"]], ["slow",["おそ","おそい","遅い"]],
  ["long",["なが","ながい"]], ["short",["みじ","みじかい"]],
  ["mic",["まい","まいく"]], ["pitch",["おん","おんてい"]],
  ["pWob",["ふあ","ふあんてい"]], ["pUn",["ふし","ふしぜん"]],
  ["rhythm",["りず","りずむ"]], ["nuance",["にゅ","にゅあんす"]],
  ["attack",["あた","あたっく"]], ["accent",["あく","あくせんと"]],
  ["diction",["かつ","かつぜつ"]], ["strong",["つよ","つよい"]],
  ["weak",["よわ","よわい"]], ["dark",["くら","くらい"]],
  ["bright",["あか","あかるい"]], ["face",["かお"]],
  ["flip",["うら","うらがえり"]], ["nuke",["ぬけ","ぬけた"]],
  ["lyric",["かし"]], ["gara",["がら","がらつき"]], ["noise",["のい","のいず"]],
  ["level",["れべ","れべる"]], ["lvHi",["おお","おおきい"]],
  ["lvLo",["ちい","ちいさい"]], ["lenEq",["そろ","そろえる","ながさ","長さ","ながさそろえる","長さそろえる","ながさ揃える"]],
  ["喉",["のど"]], ["ハモ歌う",["はも","はもうたう","はも歌う"]], ["がならない",["がな","がならない"]],
  ["good",["よい","いい"]], ["close",["おし","おしい"]],
  ["oke",["おけ"]], ["swap",["さし","さしかえ"]], ["sing",["うた","うたう"]],
  ["breath",["ぶれ","ぶれす"]]
];
const noteInputKey = value => String(value).normalize("NFKC")
  .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
const NOTE_INPUT_TAGS = new Map();
for (const tag of TAGS) NOTE_INPUT_TAGS.set(noteInputKey(tag.l), tag.id);
for (const [id, words] of NOTE_ALIASES) for (const word of words) {
  NOTE_INPUT_TAGS.set(noteInputKey(word), id);
  NOTE_SHORTHAND.set(word, id === "good" ? "良い" : tagName(id));
}
NOTE_INPUT_TAGS.set("良い", "good");
NOTE_INPUT_TAGS.set("ブレス", "breath");
NOTE_INPUT_TAGS.set("ぶれす", "breath");

function parseNoteInput(value) {
  const text = String(value ?? "").trim();
  if (!text) return {tags: [], memo: ""};
  const parts = noteInputKey(text).split(/[\s、,／/・]+/).filter(Boolean);
  const ids = parts.map(part => NOTE_INPUT_TAGS.get(part));
  if (ids.length && ids.every(Boolean)) return {tags: [...new Set(ids)], memo: ""};
  return {tags: [], memo: expandNoteMemo(text)};
}

function expandNoteMemo(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  // 表記ゆれだけを照合用に揃える。自由文そのものは書き換えない。
  const key = raw.normalize("NFKC").replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const lookup = text => NOTE_SHORTHAND.get(text.replace(/[\s　]+/g, ""));
  const exact = lookup(key);
  if (exact) return exact;
  // 複数の短縮語はすべて解釈できるときだけ変換する。
  const tokens = key.split(/[\s、,／/・]+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every(t => lookup(t))) return tokens.map(lookup).join(" / ");
  const locations = "(語尾|ごび|出だし|でだし|頭|あたま|入り|いり|最後|さいご|全体|ぜんたい|さび|Aめろ|Bめろ)";
  const degrees = "(少し|すこし|ちょっと|やや|かなり|もっと)?";
  const term = "(たかい|高い|ひくい|低い|はやい|早い|速い|おそい|遅い|ふあんてい|不安定|ながい|長い|みじかい|短い)";
  const compact = key.replace(/[\s　]+/g, "");
  const names = {ごび:"語尾",でだし:"出だし",あたま:"頭",いり:"入り",さいご:"最後",ぜんたい:"全体",さび:"サビ","Aめろ":"Aメロ","Bめろ":"Bメロ",すこし:"少し"};
  const name = x => names[x] || x || "";
  // 語尾たかい / 少し低い のような、明確な定型だけを認識する。
  let match = compact.match(new RegExp("^" + locations + "(?:が|は)?" + degrees + term + "$"));
  if (match) return name(match[1]) + " " + name(match[2]) + lookup(match[3]);
  match = compact.match(new RegExp("^" + degrees + term + "$"));
  if (match) return name(match[1]) + lookup(match[2]);
  match = compact.match(new RegExp("^" + term + locations + "$"));
  if (match) return name(match[2]) + " " + lookup(match[1]);
  match = compact.match(/^(音程|おんてい)(たかい|高い|ひくい|低い|ふあんてい|不安定)$/);
  if (match) return lookup(match[2]);
  match = compact.match(/^(リズム|りずむ)(はやい|早い|速い|おそい|遅い)$/);
  if (match) return lookup(match[2]);
  // 「あたたかい」「高くしない」「たかい声で」などは意味を推測しない。
  return raw;
}

function renderQuickMenu(sh, contextText) {
  overlay = document.createElement("div");
  overlay.className = "mask note-quick-mask";
  overlay.innerHTML = `<button class="quick-backdrop" data-act="cancel" aria-label="指摘画面を閉じる"></button>
    <section class="quick-note" role="dialog" aria-modal="true" aria-label="指摘">
      <button class="quick-context" data-act="note-detail" data-id="range" aria-label="歌詞の範囲・メモ・記録"><span>${h(contextText)}</span><b id="note-recognized" aria-live="polite" hidden></b><i aria-hidden="true">›</i></button>
      ${!VIEW() && song()?.lines[sh.rangeLine ?? sh.lineIdx]?.t ? `<button class="chip sm" data-act="lyric-breaks" data-i="${sh.rangeLine ?? sh.lineIdx}">歌詞の改行</button>` : ""}
      <div class="quick-four">
        ${[["pitch","音程"],["rhythm","リズム"],["nuance","ニュアンス"],["good","良い"]].map(([id, label]) => `<button data-act="tag-choice" data-id="${id}" style="--tag-color:${CATCOL[catOf(id)]}">${label}</button>`).join("")}
      </div>
      <div class="quick-type"><input class="field" id="memo" enterkeyhint="done" autocomplete="off" autocorrect="on"
        placeholder="フリック入力" value="${h(sh.memo)}"><button class="note-close" data-act="cancel" aria-label="閉じる"><span aria-hidden="true">×</span></button></div>
    </section>`;
  document.body.appendChild(overlay);
  positionQuickNote();
  // 歌詞を選んだ同じユーザー操作の中でフリックを開く。visualViewport追従で位置は固定する。
  const memo = overlay.querySelector("#memo");
  try { memo?.focus({preventScroll:true}); } catch (_) { memo?.focus(); }
  requestAnimationFrame(positionQuickNote);
}

function handHTML(n) {
  // 旧版で保存済みの手書きだけは文字が読めていた場合に限りテキストとして残す。
  // 新しい手書き入力・認識処理はもう読み込まない。
  const text = String(n?.hand?.text || "").trim();
  return text ? `<div class="legacy-hand-text">${h(text)}</div>` : "";
}

/* ---------------- state ---------------- */
let S = {
  members: [], songs: [], notes: [],
  shows: [], showId: "",
  setlistVer: 0,
  deviceId: "", pubNotes: [], alertMsg: null, pubAlert: null, alertSeen: "",
  bkGistId: "", bkAt: 0, bkKey: "", bkHash: 0, bkSeen: 0, editPass: "",
  ghToken: "", autoPub: true,
  groups: [], groupId: "",
  src: "", key: "", keyInLink: true,
  memos: {}, staffMemos: {}, recs: {}, kbps: 128, preroll: 5, viewer: false, srcGroup: "",
  draws: {}, folders: {}, folderOrder: [], performanceFolderOrders: {}, rfolders: {}, rfolderOrder: [], recordingDateFolderOrders: {}, recordingFolders: [], subs: {}, subsMan: {}, assignmentEdits: {}, subLib: {}, gsubs: {},
  recMode: false, recOvSize: 14, rsongs: [], rsongId: "", recBars: true, liveShow: "", recEdit: false, linkSrc: "", groupOrder: [], pubAt: 0, syncAt: 0, seen: {}, planMin: 90, planPrep: 10, rosters: {}, secWords: [], trash: [], secAll: false, secHide: [], tagHide: [],
  plan: { start: "10:00", slots: [] },
  size: 19,
};
let U = { view: "live", songIdx: 0, sheet: null, mode: "member", allShows: false, picker: false, overview: false, ovSize: 9, recPick: null, sumOpen: "", draw: false, erase: false, pick: [], menu: null, printPick: null, focus: "", busy: "", showFilter: "", pdfBack: "", swapId: "", markOnly: false, planDay: "", planSec: "", vtN: 1, rmore: false, wordEdit: "", secOrd: false, secView: "", lookWait: null };

const S0 = JSON.parse(JSON.stringify(S));

// Read-only startup inspection. A failed read is never treated as an absent slot.
// Diagnostics contain only fixed labels, safe error names and numeric counts.
// No original text, credentials, personal names, URLs or error messages are retained here.
let startupDiagnostic = {
  stage:'initializing', failure:null,
  slots:[{status:'not-read'},{status:'not-read'}], legacy:{status:'not-read'},
  legacyRelation:'not-checked', brokenCount:null, preservation:'not-started'
};
let startupBackupInspector = null;
function startupBackupResultText(result) {
  const status = {checking:'確認中',checked:'確認終了（送信・復元なし）','no-existing-connection':'既存接続なし',
    cancelled:'中止','storage-changed':'端末の保存内容が変わったため中止','connection-invalid':'既存接続の形式を確認できず','connection-unconfirmed':'既存接続を確認できず',
    'http-401':'既存の接続情報では認証できず','http-403':'アクセス確認できず','http-404':'保存先を取得できず',
    'http-429':'取得制限のため未確認','http-error':'保存先を取得できず','network-failed':'通信未確認',
    'network-timeout':'通信時間切れ','response-format':'保存先の応答未確認','response-limit':'応答が確認上限を超過',
    'backup-missing':'この版のバックアップ未確認','backup-format':'バックアップ形式未確認','backup-limit':'確認上限を超過',
    'part-missing':'分割ファイル未確認','part-url':'分割ファイルの取得先未確認','part-integrity':'分割内容の整合未確認',
    'saved-key-missing':'保存済みの復号情報なし','decrypt-failed':'保存済み情報では復号未確認','state-format':'保存内容の形式未確認',
    'compression-unavailable':'この端末ではバックアップの展開を確認できず',
    'work-present':'制作データあり','empty':'曲・記録などの制作件数は0'};
  const lines=[status[result.status] || '未確認'];
  const description = n => '公演 '+n.shows+' / 曲 '+n.songs+' / 録音曲 '+n.rsongs+' / 記録 '+n.notes+' / 受信記録 '+n.pubNotes
    +'\n  管理メモ '+n.staffMemos+' / 総括 '+n.memos+' / 手書き '+n.draws+' / 録音管理 '+n.recs+' / 予定 '+n.planSlots+' / 削除保留 '+n.trash;
  for(const item of result.local || [])lines.push('端末世代'+item.generation+'：'+(item.counts?description(item.counts):'読み取り未確認'));
  if(result.ancillary)lines.push('端末ファイル数：'+(result.ancillary.clips??'未確認')+' / 起動時保全コピー数：'+(result.ancillary.preserved??'未確認'));
  for(const [index,candidate] of (result.candidates || []).entries()) {
    const when = candidate.at && candidate.at<=8640000000000000 ? new Date(candidate.at).toLocaleString('ja-JP') : '時刻未確認';
    lines.push('保存先候補'+(index+1)+'（接続'+(candidate.connection+1)+'・'+(candidate.current?'現在版':'過去版')+'） '+when+'\n  '+(status[candidate.status]||'未確認'));
    if(candidate.counts)lines.push('  '+description(candidate.counts));
  }
  if(result.connections)lines.push('履歴の確認範囲は各接続の現在版と、取得できた直近10更新までです。');
  if(result.limited)lines.push('容量・取得件数・履歴の確認上限に達した部分は未確認です。');
  lines.push('候補はまだ取り込んでいません。ダウンロード・送信・復元は行いません。');
  return lines.join('\n');
}
function startupBackupAncillary() {
  if (!DB || !DB.objectStoreNames.contains('state') || !DB.objectStoreNames.contains('clips')) return Promise.resolve({status:'read-failed',clips:null,preserved:null});
  return new Promise((resolve,reject)=>{
    const tx=DB.transaction(['state','clips'],'readonly');let clips=null,preserved=0;
    const count=tx.objectStore('clips').count(),cursor=tx.objectStore('state').openKeyCursor();
    count.onsuccess=()=>{clips=count.result;};
    cursor.onsuccess=()=>{const current=cursor.result;if(!current)return;
      if(typeof current.key==='string'&&current.key.startsWith('preserved:startup:v1:'))preserved++;current.continue();};
    tx.oncomplete=()=>resolve({status:'read',clips,preserved});
    tx.onerror=tx.onabort=()=>reject(new Error('storage-read'));
  });
}
async function startupBackupReadSlot(key) {
  if(!DB || !DB.objectStoreNames.contains('state'))throw new Error('storage-read');
  return new Promise((resolve,reject)=>{
    const tx=DB.transaction('state','readonly'),request=tx.objectStore('state').get(key);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=tx.onabort=()=>reject(new Error('storage-read'));
  });
}
async function startupInspectBackups() {
  if(startupPhase!=='blocked'||document.hidden||startupBackupInspector?.busy)return;
  const output=document.getElementById('startup-backup-result'),button=document.getElementById('startup-backup-check');
  if(!output||!button)return;
  if(typeof StartupBackupInspection==='undefined'){output.textContent='確認機能を読み込めませんでした。保存・復元はしていません。';return;}
  if(!startupBackupInspector)startupBackupInspector=StartupBackupInspection.create({
    readSlots:()=>Promise.allSettled(['state:0','state:1'].map(key=>startupBackupReadSlot(key))),
    readAncillary:startupBackupAncillary,fetch:(url,options)=>fetch(url,options),
    unpackBackup:(raw,key,context)=>StartupBackupInspection.decodeBackup(raw,key,{...context,openJSON,base64Decode:b64d}),
    digest:backupDigest,isActive:()=>startupPhase==='blocked'&&!document.hidden,
    onUpdate:result=>{const target=document.getElementById('startup-backup-result');if(target)target.textContent=startupBackupResultText(result);}
  });
  button.disabled=true;
  try{await startupBackupInspector.run();}finally{button.disabled=false;}
}
function startupCancelBackupInspection() {
  if(!startupBackupInspector?.busy)return;
  startupBackupInspector.cancel();
  const output=document.getElementById('startup-backup-result');if(output)output.textContent='確認を中止しました。送信・復元はしていません。';
}
if(typeof window!=='undefined')window.addEventListener('pagehide',()=>{startupCancelAutomaticRecovery();startupCancelBackupInspection();startupCancelLocalFileInspection();});
if(typeof document!=='undefined'&&document.addEventListener)document.addEventListener('visibilitychange',()=>{if(document.hidden){startupCancelAutomaticRecovery();startupCancelBackupInspection();startupCancelLocalFileInspection();}});
let startupFileInspector=null;
let startupLocalRestorer=null;
let recoveryOriginalBackupInspector=null,recoveryOriginalBackupReport='',recoveryOriginalBackupCandidates=[],recoveryOriginalRestorer=null,recoveryOriginalWriteCommitted=false;
function recoveryOriginalBackupCanRead(){return startupPhase==='ready'&&startupRecoveryNetworkHold&&!document.hidden
  &&!recordingInboxStale&&(!recordingInboxProfileRequired||!!recordingInboxOwner?.canWrite);}
function recoveryOriginalBackupText(result){
  const flag=value=>value===true?'あり':value===false?'なし':'未確認';
  const lines=['復旧前の保存情報（値は表示しません）','GitHub認証情報：'+flag(result.tokenStored),
    '全体バックアップの保存先：'+flag(result.backupTargetStored),'全体バックアップの保存鍵：'+flag(result.backupKeyStored),
    'ほかの保存鍵（用途の一致は未確認）：'+flag(result.savedKeyStored),
    '配信先の保存情報：'+flag(result.groupTargetStored)];
  if(result.status==='no-existing-connection')lines.push('元の保存世代から全体バックアップの保存先IDを確認できません。トークンだけでは復旧先を確定できません。');
  else if(result.status==='checking')lines.push('元の保存先を読み取り確認中です。');
  else if(result.status==='storage-changed')lines.push('編集または保存内容が変わったため中止しました。現在の作業を保持しています。');
  else if(result.status==='local-work-present')lines.push('復旧資料への追加・変更があるため置き換えていません。現在の作業とバックアップ候補を保持しています。');
  else if(result.status==='candidate-conflict')lines.push('異なるバックアップ候補があるため自動選択を停止しています。');
  else if(result.status==='restoring')lines.push('元のバックアップを確認しました。現在の保存世代も保全して復旧中です。');
  else if(result.status==='restore-unconfirmed')lines.push('原本保全・復旧後の再読確認を完了できませんでした。自動送受信は停止中です。');
  else if(!['checked','cancelled'].includes(result.status))lines.push('元の保存情報または既存保存先の読み取りは未確認です。');
  if(result.candidates?.length)lines.push(startupBackupResultText(result).split('\n').slice(1,-1).join('\n'));
  if(result.status!=='restoring')lines.push('現在の作業と原ファイルを保持しています。認証情報の再設定はせず、自動送受信は停止中です。');
  return lines.join('\n');
}
function recoveryOriginalBackupShow(result){
  recoveryOriginalBackupReport=recoveryOriginalBackupText(result);
  const output=document.getElementById('recovery-original-backup-output');if(output)output.textContent=recoveryOriginalBackupReport;
}
async function recoveryOriginalBackupSnapshot(){
  const values=await Promise.all(['state:0','state:1','recovery:network-hold:v1'].map(key=>startupBackupReadSlot(key)));
  return JSON.stringify({values,legacy:localStorage.getItem(KEY),editor:S,draft:U.sheet||null,stateRevision});
}
function recoveryProductionText(state){
  const normalized=Object.assign(JSON.parse(JSON.stringify(S0)),unpackState(JSON.parse(JSON.stringify(state))));
  // Account only for deterministic startup conversions; unknown fields stay in
  // the comparison, so later edits cannot disappear from the restored editor.
  normalized.kbps=128;normalized.planAuto=false;
  if(normalized.preroll==null||normalized.preroll>10)normalized.preroll=5;
  if(!normalized.recOvSize)normalized.recOvSize=14;if(!normalized.planMin)normalized.planMin=90;
  if(normalized.planPrep==null)normalized.planPrep=10;
  if(normalized.recBars==null)normalized.recBars=true;if(normalized.secAll==null)normalized.secAll=false;
  normalized.tagWords=(normalized.tagWords||[]).map(word=>TAGMAP[word]||word);
  for(const songs of [normalized.songs,normalized.rsongs])for(const song of songs||[]){
    const tags={};for(const line of song.lines||[]){
      if(line.tag&&!/\d$/.test(line.tag)){const base=TAGMAP[line.tag]||line.tag;tags[base]=(tags[base]||0)+1;line.tag=base+tags[base];}
      if(line.solo&&!line.vt)line.vt='ソロ';
    }
    if(!song.roster?.length)song.roster=songRoster(song);if(!song.sig)song.sig=songSig(song);
  }
  delete normalized.show;
  for(const key of ['showId','groupId','deviceId','ghToken','bkAt','bkSeen','bkHash','bkError','bkFileAt','bkPendingParts'])delete normalized[key];
  const sorted=value=>Array.isArray(value)?value.map(sorted):startupStateObject(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,sorted(value[key])])):value;
  return JSON.stringify(sorted(normalized));
}
function recoverySafeCandidate(value){
  if(Array.isArray(value)){value.forEach(recoverySafeCandidate);return;}
  if(startupStateObject(value))for(const key of Object.keys(value)){
    if(['__proto__','prototype','constructor'].includes(key))throw new Error('candidate-invalid');recoverySafeCandidate(value[key]);
  }
}
function recoveryValidateCloudState(value){
  const invalid=()=>{const error=new Error('state-format');error.inspectionCode='state-format';throw error;};
  validateStartupState(value);const state=unpackState(JSON.parse(JSON.stringify(value)));
  const id=value=>typeof value==='string'&&value.length>0&&!/[|\x00-\x1f]/.test(value);
  const ids=rows=>Array.isArray(rows)&&rows.every(id);
  for(const member of state.members||[])if(!id(member.id)||typeof member.name!=='string')invalid();
  for(const group of state.groups||[])if(!id(group.id)||typeof group.name!=='string')invalid();
  for(const show of state.shows||[])if(!id(show.id)||typeof show.name!=='string')invalid();
  for(const [list,recording] of [[state.songs||[],false],[state.rsongs||[],true]])for(const song of list){
    if(!id(song.id)||typeof song.title!=='string'||!Array.isArray(song.lines))invalid();
    // REC text imports create {t,bars} and gap rows without singer parts.
    // Preserve that native format; a supplied parts array must still be valid.
    for(const line of song.lines)if(typeof line.t!=='string'||(!recording||line.parts!==undefined)&&!ids(line.parts))invalid();
  }
  for(const song of state.songs||[])if(!id(song.showId))invalid();
  for(const note of [...(state.notes||[]),...(state.pubNotes||[])])
    if(!id(note.songId)||!id(note.showId)||!Array.isArray(note.tags)||note.tags.some(tag=>typeof tag!=='string')||!ids(note.memberIds))invalid();
}
async function recoveryAdoptOriginalBackup(result,baseline){
  if(!recoveryOriginalBackupCanRead()||result.limited||result.status!=='checked'||!recoveryOriginalBackupCandidates.length)return;
  const unique=new Map();for(const candidate of recoveryOriginalBackupCandidates){
    const key=startupComparableText(JSON.stringify(candidate.packet.state)),previous=unique.get(key);
    if(!previous||candidate.metadata.current&&!previous.metadata.current)unique.set(key,candidate);
  }
  if(unique.size!==1){recoveryOriginalBackupShow({...result,status:'candidate-conflict'});return;}
  const live=JSON.parse(baseline),hold=live.values[2];
  if(hold?.sourceKind!=='local-excel'||! /^preserved:startup:v1:[a-f0-9]{64}$/.test(hold.startupKey||''))return;
  const initialCopy=await startupBackupReadSlot(hold.startupKey);
  if(!initialCopy||await backupDigest(JSON.stringify(initialCopy))!==hold.startupKey.slice('preserved:startup:v1:'.length))return;
  const initialEnvelope=initialCopy.slots?.[hold.slot]?.value;
  if(initialEnvelope?.seq!==hold.seq||typeof initialEnvelope.txt!=='string')return;
  const initial=unpackState(JSON.parse(initialEnvelope.txt));validateStartupState(initial);
  if(recoveryProductionText(S)!==recoveryProductionText(initial)||(U.sheet&&sheetHasInput())){
    recoveryOriginalBackupShow({...result,status:'local-work-present'});return;
  }
  if(await recoveryOriginalBackupSnapshot()!==baseline){recoveryOriginalBackupShow({...result,status:'storage-changed'});return;}
  const originalEditorRaw=JSON.stringify(S),draftRaw=JSON.stringify(U.sheet||null),revision=stateRevision;
  let restoring=false;
  const active=()=>!document.hidden&&!recordingInboxStale&&(!recordingInboxProfileRequired||!!recordingInboxOwner?.canWrite)
    &&startupRecoveryNetworkHold&&(startupPhase==='ready'||restoring&&startupPhase==='blocked')
    &&stateRevision===revision&&JSON.stringify(S)===originalEditorRaw&&JSON.stringify(U.sheet||null)===draftRaw;
  const packet=JSON.parse(JSON.stringify(unique.values().next().value.packet));packet.sourceKind='cloud-backup';
  const context={isActive:active,expectedOriginalRaw:JSON.stringify({slots:live.values.slice(0,2).map(value=>value===undefined?{present:false}:{present:true,value}),legacy:live.legacy}),
    expectedHoldRaw:JSON.stringify(hold),editorOriginalRaw:originalEditorRaw};
  recoveryOriginalRestorer=StartupFileRestoration.create({database:()=>DB,readLegacy:()=>localStorage.getItem(KEY),
    validate:validateStartupState,hasWork:startupHasWork,hash:backupDigest,isActive:active});
  if(!await recoveryOriginalRestorer.prepare(packet,context)||!active()){
    recoveryOriginalBackupShow({...result,status:'restore-unconfirmed'});return;
  }
  recoveryOriginalBackupShow({...result,status:'restoring'});
  restoring=true;startupPhase='blocked';const app=document.getElementById('app');if(app)app.inert=true;
  const saved=await recoveryOriginalRestorer.commit(context);
  if(saved.status==='restored'&&active()){location.reload();return;}
  recoveryOriginalBackupShow({...result,status:'restore-unconfirmed'});
  // The original editor remains available only after a confirmed transaction
  // rollback; a failed postcommit verification stays protected.
  if(saved.committed===false){
    startupPhase='ready';if(app)app.inert=false;
  }else{recoveryOriginalWriteCommitted=saved.committed===true;blockStartup(new Error('startup-changed'));}
}
async function recoveryInspectOriginalBackup(){
  if(!recoveryOriginalBackupCanRead()||recoveryOriginalBackupInspector?.busy||typeof StartupPreservedBackupInspection==='undefined')return;
  recoveryOriginalBackupCandidates=[];
  const button=document.getElementById('recovery-original-backup-check');if(button)button.disabled=true;
  let baseline;
  const active=()=>recoveryOriginalBackupCanRead();
  try{
    baseline=await recoveryOriginalBackupSnapshot();if(!active())return;
    recoveryOriginalBackupInspector=StartupPreservedBackupInspection.create({database:()=>DB,digest:backupDigest,
      inspection:StartupBackupInspection,fetch:(url,options)=>fetch(url,options),
      unpackBackup:(raw,key,context)=>StartupBackupInspection.decodeBackup(raw,key,{...context,openJSON,base64Decode:b64d}),
      isActive:active,onUpdate:recoveryOriginalBackupShow,
      onCandidate:(packet,metadata)=>{recoverySafeCandidate(packet);recoveryValidateCloudState(packet.state);recoveryOriginalBackupCandidates.push({packet,metadata});}});
    const result=await recoveryOriginalBackupInspector.run();if(!active())return;
    if(await recoveryOriginalBackupSnapshot()!==baseline){recoveryOriginalBackupCandidates=[];recoveryOriginalBackupShow({...result,status:'storage-changed',candidates:[]});return;}
    recoveryOriginalBackupShow(result);
    await recoveryAdoptOriginalBackup(result,baseline);
  }catch(_){recoveryOriginalBackupCandidates=[];if(active())recoveryOriginalBackupShow({status:'storage-read'});}
  finally{if(button)button.disabled=false;}
}
function recoveryOriginalBackupHTML(){
  if(!startupRecoveryNetworkHold)return '';
  return '<div class="card" style="margin-bottom:16px"><h4>元のGitHubバックアップから復旧</h4><p class="note">復旧前の保存先を読み、安全な候補が一つで追加変更がない場合は、現在の作業も保全して元の内容へ戻します。自動送受信は停止したままです。</p>'+
    '<button id="recovery-original-backup-check" type="button" class="ghost" '+(recoveryOriginalBackupInspector?.busy?'disabled':'')+'>元の保存先を確認して復旧（送信なし）</button>'+
    '<pre id="recovery-original-backup-output" role="status" style="white-space:pre-wrap;font:12px/1.7 inherit;overflow-wrap:anywhere">'+h(recoveryOriginalBackupReport||'自動送受信は停止中です。')+'</pre></div>';
}
let recoveryShowAdditionRestorer=null,recoveryShowAdditionBusy=false,recoveryShowFileReading=false;
async function recoveryImportShowAddition(rawText,addition){
  if(!recoveryOriginalBackupCanRead()||recoveryShowAdditionBusy||typeof StartupRecoveredShowAddition==='undefined')
    throw new Error('復旧資料を取り込める状態ではありません。現在の作業を保持しています。');
  if(REC||(U.sheet&&sheetHasInput()))throw new Error('録音または書きかけの指摘を終えてから取り込んでください。');
  if(typeof rawText!=='string'||new TextEncoder().encode(rawText).byteLength>20*1024*1024)
    throw new Error('復旧ファイルの大きさを確認できません。取り込んでいません。');
  recoveryShowAdditionBusy=true;let restoring=false,committed=false;
  try{
    addition=JSON.parse(rawText);
    await saveNow();
    if(saveErr)throw new Error('現在の作業の保存を確認できません。取り込んでいません。');
    const baseline=await recoveryOriginalBackupSnapshot();
    if(!recoveryOriginalBackupCanRead())throw new Error('確認を中止しました。現在の作業を保持しています。');
    if(typeof addition?.originalText!=='string'||await backupDigest(addition.originalText)!==addition.source?.sha256)
      throw new Error('配信原本の整合性を確認できません。取り込んでいません。');
    let merged;
    try{merged=StartupRecoveredShowAddition.merge(S,addition,{validateState:recoveryValidateCloudState,packState});}
    catch(error){throw new Error(error?.recoveryCode==='source-already-added'
      ?'この救出ファイルは追加済みです。二重に取り込んでいません。'
      :'公演・指摘の参照または形式を確認できません。現在の作業を保持しています。');}
    if(await recoveryOriginalBackupSnapshot()!==baseline)
      throw new Error('編集中の内容が変わったため中止しました。現在の作業を保持しています。');
    const live=JSON.parse(baseline),hold=live.values[2],originalEditorRaw=JSON.stringify(S),draftRaw=JSON.stringify(U.sheet||null),revision=stateRevision;
    const active=()=>!document.hidden&&!recordingInboxStale&&(!recordingInboxProfileRequired||!!recordingInboxOwner?.canWrite)
      &&startupRecoveryNetworkHold&&(startupPhase==='ready'||restoring&&startupPhase==='blocked')
      &&stateRevision===revision&&JSON.stringify(S)===originalEditorRaw&&JSON.stringify(U.sheet||null)===draftRaw;
    const packet={app:'utacheck',at:addition.source.at,sourceKind:'cloud-publication',state:merged.state};
    packet.state.showId=merged.focusShowId;packet.state.groupId=merged.focusGroupId;packet.state.viewer=false;
    // Preserve the selected REC song, current takes and timetable. REC can be
    // reopened after the recovered original performances are shown.
    packet.state.recMode=false;
    packet.state=packState(packet.state);
    const context={isActive:active,expectedOriginalRaw:JSON.stringify({slots:live.values.slice(0,2).map(value=>value===undefined?{present:false}:{present:true,value}),legacy:live.legacy}),
      expectedHoldRaw:JSON.stringify(hold),editorOriginalRaw:originalEditorRaw,sourceOriginalRaw:rawText,preserveEditorCredentials:true};
    recoveryShowAdditionRestorer=StartupFileRestoration.create({database:()=>DB,readLegacy:()=>localStorage.getItem(KEY),
      validate:recoveryValidateCloudState,hasWork:startupHasWork,hash:backupDigest,isActive:active});
    if(!await recoveryShowAdditionRestorer.prepare(packet,context)||!active())
      throw new Error('原本保全の準備を確認できません。取り込んでいません。');
    startupCancelBackupInspection();recoveryOriginalBackupInspector?.cancel();
    restoring=true;startupPhase='blocked';const app=document.getElementById('app');if(app)app.inert=true;
    const saved=await recoveryShowAdditionRestorer.commit(context);committed=saved.committed!==false;
    if(saved.status==='restored'&&active()){location.reload();return true;}
    if(saved.committed===false){startupPhase='ready';if(app)app.inert=false;}
    else{recoveryOriginalWriteCommitted=saved.committed===true;blockStartup(new Error('startup-changed'));}
    throw new Error('原本保全・取り込み後の再読確認を完了できません。自動送受信は停止中です。');
  }finally{
    if(!restoring||!committed)recoveryShowAdditionRestorer?.cancel();
    recoveryShowAdditionBusy=false;
  }
}
let startupAutomaticRecoveryStarted=false,startupAutomaticRecoveryActive=false,startupAutomaticRecoveryController=null;
function startupAutomaticRecoveryOutput(text){
  const output=document.getElementById('startup-local-recovery-result');if(output)output.textContent=text;
}
function startupLocalRecoveryText(inventory,result,remote){
  const status={ready:'端末内の配信コピーを確認しました。', 'publication-empty':'端末内の配信コピーには曲を確認できませんでした。',
    'no-valid-state':'保存内容の確認を完了できませんでした。','original-nonempty':'作業内容が残る原本候補があります。自動選択を停止しています。',
    'identity-unconfirmed':'配信コピーはありますが、編集元との一致は未確認です。','identity-conflict':'編集元の情報が一致しないため自動選択を停止しています。',
    'publication-conflict':'異なる配信コピーがあるため自動選択を停止しています。','show-conflict':'公演の情報が異なるため自動選択を停止しています。',
    'base-conflict':'元の保存世代が異なるため自動選択を停止しています。','member-conflict':'担当者の対応が異なるため自動選択を停止しています。',
    'publication-invalid':'配信コピーの参照・形式を確認できませんでした。','candidate-invalid':'復旧候補の確認を完了できませんでした。'};
  const lines=[status[result?.status]||'端末内の保存コピーを確認しています。'];
  const n=inventory?.summary,count=value=>Number.isSafeInteger(value)&&value>=0?String(value):'未確認';
  if(n){lines.push('保存キー '+count(n.stateKeys)+' / 保存内容候補 '+count(n.records)+' / 配信コピー '+count(n.lastKeyCopies));
    lines.push('端末ファイル '+count(n.clipsTotal)+' / 元Excel形式 '+count(n.workbookClips)+' / 音声形式 '+count(n.audioClips)+' / JSON形式 '+count(n.jsonClips));
    lines.push('旧受信先の記録 '+count(n.memberRecords)+' / 旧表示先の記録 '+count(n.viewerSelections)+' / 正規の既存配信先 '+count(n.endpoints));
    if(n.partial)lines.push('読み取り失敗または確認上限のため未確認の保存領域があります。');
    if(n.cacheEnumeration==='partial')lines.push('キャッシュは既知の保存先のみ照合し、全エントリーの列挙は未確認です。');
  }
  const c=result?.summary?.counts;
  if(c)lines.push('候補：公演 '+count(c.shows)+' / 曲 '+count(c.songs)+' / 指摘 '+count(c.notes)+' / 総括 '+count(c.memos));
  if(remote){lines.push('既存配信先の確認：候補 '+count(remote.publications)+' / 読取 '+count(remote.requests));
    const labels={'publication-present':'配信コピーを読取確認','publication-empty':'曲を確認できず','encrypted-unconfirmed':'暗号化原本はありますが復号は未確認',
      'publication-missing':'対象ファイル未確認','publication-invalid':'参照・形式未確認','http-401':'取得許可未確認','http-403':'取得許可未確認',
      'http-404':'既存保存先の読取未確認','http-429':'取得制限','network-failed':'通信未確認','network-timeout':'通信時間内の確認未完了'};
    for(const item of remote.candidates||[])lines.push('  '+(labels[item.status]||'未確認'));
    if(remote.limited)lines.push('配信先・履歴・容量の確認上限に達したため、未確認の範囲があります。');
  }
  lines.push('原本と端末ファイルを保持しています。追加の入力やファイル選択は不要です。');
  return lines.join('\n');
}
function startupSavedPublicationEndpoints(inventory){
  const map=new Map(),add=(id,url,key)=>{
    if(typeof id!=='string'||! /^[a-f0-9]{5,40}$/i.test(id))return;
    id=id.toLowerCase();let endpoint=map.get(id);if(!endpoint){endpoint={id,keys:[]};map.set(id,endpoint);}
    if(url)endpoint.url=url;
    if(typeof key==='string'&&key.length>0&&key.length<=4096&&!endpoint.keys.includes(key)&&endpoint.keys.length<24)endpoint.keys.push(key);
  };
  for(const {state} of inventory.records||[])for(const group of state.groups||[]){
    const source=gistRawSource(group.src||'');
    if(source&&group.gistId&&source.id!==String(group.gistId).toLowerCase())continue;
    const id=source?.id||group.gistId;add(id,source?.url,group.key);add(id,source?.url,state.key);
  }
  for(const endpoint of inventory.endpoints||[])add(endpoint.id,endpoint.url);
  return [...map.values()];
}
function startupRecordsWithPublications(records,publications){
  const bodies=new Map(),sorted=value=>Array.isArray(value)?value.map(sorted):value&&typeof value==='object'
    ?Object.fromEntries(Object.keys(value).sort().map(key=>[key,sorted(value[key])])):value;
  for(const publication of publications){
    const payload=publication.payload||publication.data,id=publication.id||gistRawSource(payload?.src||'')?.id;
    if(!payload||!id)continue;
    const copy={...payload};delete copy.version;
    const key=JSON.stringify(sorted(copy)),previous=bodies.get(id.toLowerCase());
    if(previous!==undefined&&previous!==key)return null;bodies.set(id.toLowerCase(),key);
  }
  return records.map(record=>{
    const state=JSON.parse(JSON.stringify(record.state));
    for(const publication of publications){
      const payload=publication.payload||publication.data,id=publication.id||gistRawSource(payload?.src||'')?.id;
      if(!payload||!id)continue;
      const source=gistRawSource(payload.src||'');if(source&&source.id!==id.toLowerCase())continue;
      const groups=(state.groups||[]).filter(group=>String(group.gistId||'').toLowerCase()===id.toLowerCase()||gistRawSource(group.src||'')?.id===id.toLowerCase());
      if(groups.length===1&&groups[0].name===payload.groupName)groups[0].lastKey=JSON.stringify(payload);
      else if(groups.length===0&&state.deviceId&&payload.authorId===state.deviceId&&typeof payload.groupName==='string'&&payload.groupName){
        state.groups.push({id:'local-publication-source-'+id.toLowerCase(),name:payload.groupName,gistId:id.toLowerCase(),
          src:source?.url||'',key:'',lastKey:JSON.stringify(payload)});
      }
    }
    return {...record,state};
  });
}
async function startupExcelDigest(value){
  const bytes=value instanceof Blob?new Uint8Array(await value.arrayBuffer()):value;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
}
function startupExcelWithinBudget(bytes){
  if(bytes.byteLength>16*1024*1024)return false;
  if(bytes[0]!==0x50||bytes[1]!==0x4b)return true;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let end=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(view.getUint32(i,true)===0x06054b50){end=i;break;}
  if(end<0||view.getUint16(end+4,true)||view.getUint16(end+6,true))return false;
  const count=view.getUint16(end+10,true),size=view.getUint32(end+12,true),offset=view.getUint32(end+16,true);
  if(!count||count>4096||offset+size>end)return false;
  let at=offset,total=0;
  for(let i=0;i<count;i++){
    if(at+46>offset+size||view.getUint32(at,true)!==0x02014b50)return false;
    const expanded=view.getUint32(at+24,true);total+=expanded;
    if(expanded>32*1024*1024||total>64*1024*1024)return false;
    at+=46+view.getUint16(at+28,true)+view.getUint16(at+30,true)+view.getUint16(at+32,true);
  }
  return at===offset+size;
}
async function startupExcelSourcesUnchanged(sources,context){
  if(!context.isActive())return false;
  const blobs=await new Promise((resolve,reject)=>{
    const tx=DB.transaction('clips','readonly'),store=tx.objectStore('clips'),requests=sources.map(item=>store.get(item.key));
    tx.oncomplete=()=>resolve(requests.map(q=>q.result));tx.onerror=tx.onabort=()=>reject(new Error('excel-read'));
  });
  for(let i=0;i<sources.length;i++){
    if(!context.isActive()||!(blobs[i] instanceof Blob)||blobs[i].size!==sources[i].bytes
      ||await startupExcelDigest(blobs[i])!==sources[i].digest)return false;
  }
  return context.isActive();
}
async function startupRecoverOriginalExcel(inventory,context){
  if(typeof StartupLocalExcelRecovery==='undefined'||typeof XLSX==='undefined')return {status:'excel-unavailable'};
  const entries=[],sources=[],clips=inventory.clips.filter(item=>item.kind==='workbook'&&typeof item.key==='string'&&item.key.startsWith('xls:'));
  if(!clips.length)return {status:'excel-empty'};
  const base=inventory.records.slice().sort((a,b)=>(b.seq||0)-(a.seq||0))[0]?.state;
  if(!base)return {status:'no-valid-state'};
  let failed=0,totalBytes=0;
  for(let index=0;index<clips.length;index++){
    if(!context.isActive())return {status:'cancelled'};
    const clip=clips[index];startupAutomaticRecoveryOutput('元Excelの本文を読み取っています。 '+(index+1)+' / '+clips.length+'\n元ファイルを保持しています。追加操作は不要です。');
    try{
      if(!(clip.value instanceof Blob)||clip.value.size>16*1024*1024||totalBytes+clip.value.size>256*1024*1024)throw new Error('excel-limit');
      totalBytes+=clip.value.size;
      const bytes=new Uint8Array(await clip.value.arrayBuffer());
      if(!context.isActive())return {status:'cancelled'};
      const digest=await startupExcelDigest(bytes);sources.push({key:clip.key,bytes:bytes.length,digest,blob:clip.value});
      if(!startupExcelWithinBudget(bytes))throw new Error('excel-limit');
      let wb;try{wb=XLSX.read(bytes,{type:'array',cellStyles:true,bookFiles:true});}catch(_){wb=XLSX.read(bytes,{type:'array',bookFiles:true});}
      if(!Array.isArray(wb.SheetNames)||!wb.SheetNames.length||wb.SheetNames.length>32||new Set(wb.SheetNames).size!==wb.SheetNames.length
        ||!wb.Sheets||wb.SheetNames.some(name=>typeof name!=='string'||!wb.Sheets[name]))throw new Error('excel-format');
      let cells=0,gridCells=0;for(const sheet of Object.values(wb.Sheets)){
        for(const address of Object.keys(sheet))if(/^[A-Z]+[1-9]\d*$/.test(address)){
          const point=XLSX.utils.decode_cell(address);if(point.r>=20000||point.c>=512||++cells>250000)throw new Error('excel-limit');
        }
        trimExcelRange(sheet);
        if(sheet['!ref']){const range=XLSX.utils.decode_range(sheet['!ref']);gridCells+=(range.e.r+1)*(range.e.c+1);if(gridCells>1500000)throw new Error('excel-limit');}
      }
      const named=wb.SheetNames.filter(name=>/歌割|唄割|うたわり/.test(name));
      const possible=wb.SheetNames.filter(name=>!/マイク|ﾏｲｸ|番号|MC|表紙|メモ/i.test(name)&&wb.Sheets[name]['!ref']);
      const matched=possible.filter(name=>(base.groups||[]).some(group=>group.name&&name.includes(group.name))||Object.keys(base.rosters||{}).some(name0=>name0&&name.includes(name0)));
      const sheetName=named.length===1?named[0]:possible.length===1?possible[0]:matched.length===1?matched[0]:null;
      if(!sheetName)throw new Error('excel-sheet-unconfirmed');
      let title=typeof wb.Props?.Title==='string'&&wb.Props.Title.trim()?wb.Props.Title:'';
      if(!title){const grid=XLSX.utils.sheet_to_json(wb.Sheets[sheetName],{header:1,blankrows:true,defval:''});
        const titles=new Set();for(const row of grid.slice(0,12))for(let column=0;column<row.length;column++){
          const label=String(row[column]??''),inline=/^\s*(?:曲名|タイトル)\s*[:：]\s*(\S[\s\S]*)$/.exec(label);
          if(inline)titles.add(inline[1]);else if(/^\s*(?:曲名|タイトル)\s*[:：]?\s*$/.test(label)&&typeof row[column+1]==='string'&&row[column+1].trim())titles.add(row[column+1]);
        }
        if(titles.size===1)title=[...titles][0];
      }
      if(!title)title='復旧資料'+String(index+1).padStart(3,'0');
      const parsed=await parseXLSX({name:title+'.xlsx'},bytes,{state:base,workbook:wb,sheetName});
      const textRows=parsed.lines.map(row=>String(row[1]||'').trim()).filter(Boolean);
      const numerical=textRows.filter(text=>/^[\d０-９\s.,，．￥¥$€£+＋\-－()%％円]+$/.test(text)).length;
      if(numerical>=Math.ceil(textRows.length/2)&&!textRows.some(text=>text.length>=8&&/[A-Za-z\u3040-\u30ff\u4e00-\u9fff]/.test(text)))throw new Error('excel-lyrics-unconfirmed');
      parsed.title=title;entries.push({key:clip.key,parsed,index,bytes:bytes.length,digest});
    }catch(_){failed++;}
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  if(!context.isActive())return {status:'cancelled'};
  const result=StartupLocalExcelRecovery.build(inventory.records,S0,entries,{buildSong,validateState:validateStartupState,hasWork:startupHasWork,now:Date.now()});
  result.excelSummary={total:clips.length,read:entries.length,failed};
  if(result.status==='ready'){
    result.packet.sourceKind='local-excel';result.packet.sourceDateUnknown=true;
    result.packet.excelSummary=result.excelSummary;
    context.sourceSnapshots=sources;context.verifySources=()=>startupExcelSourcesUnchanged(sources,context);context.hashBlob=startupExcelDigest;
  }
  return result;
}
async function startupAutomaticLocalRecovery(){
  if(startupAutomaticRecoveryStarted||!startupRecoveryCanAct()||startupDiagnostic.failure?.code!=='empty-saved-state')return;
  startupAutomaticRecoveryStarted=true;
  for(const id of ['startup-file-input','startup-backup-check']){
    const control=document.getElementById(id);if(control?.parentElement)control.parentElement.hidden=true;
  }
  if(typeof StartupLocalStorageInventory==='undefined'||typeof StartupLocalPublicationRecovery==='undefined')return;
  startupCancelBackupInspection();startupCancelLocalFileInspection();startupAutomaticRecoveryActive=true;
  const controller=new AbortController();startupAutomaticRecoveryController=controller;
  const active=()=>startupAutomaticRecoveryActive&&!controller.signal.aborted&&startupRecoveryCanAct();
  const context={signal:controller.signal,isActive:active,expectedOriginalRaw:startupOriginalSnapshotRaw};
  try{
    startupAutomaticRecoveryOutput('端末内の保存コピーを自動確認しています。入力・ファイル選択は不要です。');
    const inventory=await StartupLocalStorageInventory.inspect({database:DB,storage:localStorage,
      cacheStorage:typeof caches==='undefined'?null:caches,indexedDB:window.indexedDB,...context,validateState:validateStartupState,unpackState});
    if(!active())return;
    const build=records=>StartupLocalPublicationRecovery.build(records,S0,{buildSong,validateState:validateStartupState,hasWork:startupHasWork,now:Date.now()});
    let result=build(inventory.records),remote;
    const safeInventory=typeof context.expectedOriginalRaw==='string'&&!inventory.summary.partial&&!inventory.summary.invalidJSON&&!inventory.summary.invalidState;
    if(safeInventory&&result.status==='publication-empty'){
      if(typeof StartupSavedPublicationReader!=='undefined'){
        const endpoints=startupSavedPublicationEndpoints(inventory);
        if(endpoints.length){const read=await StartupSavedPublicationReader.read(endpoints,{fetch:(url,options)=>fetch(url,options),openJSON,...context});
          if(!active())return;remote=read.summary;
          if(read.publications.length){const records=startupRecordsWithPublications(inventory.records,read.publications);result=records?build(records):{status:'publication-conflict'};}
        }
      }
      if(result.status==='publication-empty'){
        const cached=startupRecordsWithPublications(inventory.records,inventory.publications||[]);
        result=cached?build(cached):{status:'publication-conflict'};
      }
    }
    if(safeInventory&&!remote?.limited&&result.status==='publication-empty'&&inventory.summary.workbookClips){
      result=await startupRecoverOriginalExcel(inventory,context);if(!active())return;
    }
    const excel=result.excelSummary;
    const excelReasons={'candidate-invalid':'候補の形式未確認','original-nonempty':'既存作業が残存','base-conflict':'保存世代の競合',
      'identity-conflict':'保存元の不一致','source-identity-conflict':'元資料IDの競合','member-conflict':'担当者IDの競合',
      'parsed-workbook-invalid':'本文の形式未確認','candidate-too-large':'候補の容量上限','excel-unavailable':'解析機能未読込','excel-empty':'対象資料未確認'};
    startupAutomaticRecoveryOutput(excel?'元Excel本文の読取成功 '+excel.read+' / 元資料 '+excel.total+'。残りの原本も保持しています。\n'+
      (result.status==='ready'?'過去の指摘・管理メモ・公演の対応は推測せず、復旧資料として再開します。':'保護停止を維持しています（'+(excelReasons[result.status]||'本文の確認未完了')+'）。'):startupLocalRecoveryText(inventory,result,remote));
    if(!safeInventory||remote?.limited||result.status!=='ready'||!result.packet||!active())return;
    if(!await startupPrepareLocalRestore(result.packet,context)||!active())return;
    startupAutomaticRecoveryOutput(excel?'元Excelから曲・歌詞・歌割を再構成し、原本を保全して再開しています。':'配信コピーを確認しました。元の保存世代と端末ファイルを保全して復旧しています。');
    const saved=await startupLocalRestorer.commit(context);
    if(!active())return;
    if(saved.status==='restored'){startupAutomaticRecoveryOutput(excel?'元Excelからの曲・歌詞・歌割の救出を確認しました。自動送受信を停止して再開します。':'配信コピーの部分復旧を確認しました。自動送受信を停止して再開します。');location.reload();}
    else startupAutomaticRecoveryOutput(startupLocalRecoveryText(inventory,result,remote)+'\n保全・再読確認を完了できなかったため、保護停止を維持しています。');
  }catch(_){if(active())startupAutomaticRecoveryOutput('端末内の読み取り・保全確認を完了できませんでした。原本を保持して保護停止を維持しています。追加の入力は不要です。');}
  finally{startupAutomaticRecoveryActive=false;if(startupAutomaticRecoveryController===controller)startupAutomaticRecoveryController=null;}
}
function startupCancelAutomaticRecovery(){
  recoveryShowAdditionRestorer?.cancel();
  recoveryOriginalBackupInspector?.cancel();recoveryOriginalRestorer?.cancel();recoveryOriginalBackupCandidates=[];
  startupAutomaticRecoveryController?.abort();if(startupAutomaticRecoveryActive)startupLocalRestorer?.cancel();startupAutomaticRecoveryActive=false;
}
let startupFileComposing=false;
const startupIMEFields=new WeakSet();
function startupFileIMEActive(){return startupFileComposing;}
function startupBindPassphraseIME(field){
  if(!field?.addEventListener||startupIMEFields.has(field))return;
  startupIMEFields.add(field);
  for(const type of ['compositionstart','compositionupdate','compositionend','beforeinput','paste','cut','select'])field.addEventListener(type,event=>{
    if(startupPhase!=='blocked')return;
    event.stopImmediatePropagation();
    if(type==='compositionstart')startupFileComposing=true;
    if(type==='compositionend')startupFileComposing=false;
  });
}
function startupPassphraseMode(show){
  const {password}=startupFileControls(),button=document.getElementById('startup-file-visibility'),notice=document.getElementById('startup-file-visible-notice');
  if(password){const value=password.value;password.type=show?'text':'password';password.inputMode='text';password.lang='ja';password.value=value;}
  if(button){button.textContent=show?'合言葉を隠す':'日本語で入力（表示）';button.setAttribute?.('aria-pressed',show?'true':'false');}
  if(notice)notice.hidden=!show;
}
function startupTogglePassphrase(){
  if(startupPhase!=='blocked'||document.hidden||startupFileInspector?.busy||startupFileComposing)return;
  const {password}=startupFileControls();if(!password)return;
  startupBindPassphraseIME(password);
  let start,end;try{start=password.selectionStart;end=password.selectionEnd;}catch(_){}
  password.blur?.();
  startupPassphraseMode(password.type!=='text');
  try{password.focus({preventScroll:true});}catch(_){password.focus?.();}
  if(Number.isInteger(start)&&Number.isInteger(end))try{password.setSelectionRange(start,end);}catch(_){}
}
function startupClearPassphrase(){
  const {password}=startupFileControls();if(password){password.blur?.();password.value='';}startupFileComposing=false;startupPassphraseMode(false);
}
function startupLocalFileText(result){
  const labels={selected:'ファイルを選択しました。まず入力せず件数確認を押すと、保存済みの合言葉を端末内で確認します。',checking:'端末内で確認中（送信・復元なし）',
    checked:'このファイルの候補確認ができました（復元はまだしていません）。',cancelled:'確認を中止しました。',
    'file-limit':'ファイルの容量を確認できないか、32MiBの確認上限を超えています。','file-read-failed':'ファイルを読み取れませんでした。',
    'backup-format':'バックアップの形式を確認できませんでした。','backup-limit':'展開後の容量が20MiBの確認上限を超えています。',
    'decrypt-failed':'保存済みの合言葉と旧形式の文字表現では復号を確認できませんでした。元データは保持されています。',
    'saved-key-missing':'端末内に使える保存済みの合言葉を確認できませんでした。','compression-unavailable':'この端末では展開を確認できませんでした。',
    'state-format':'保存内容の形式を確認できませんでした。','password-format':'合言葉の入力を確認してください。'};
  const lines=[labels[result.status]||'未確認'];
  if(Number.isSafeInteger(result.bytes))lines.push('ファイル容量：'+result.bytes+' bytes');
  if(result.status==='checked'&&result.counts){const n=result.counts;
    lines.push('保存日時：'+new Date(result.at).toLocaleString('ja-JP'));
    if(result.restoreAvailable)lines.push('この日時の内容へ戻せます。以降の変更はこのファイルに含まれません。端末ファイルを保持し、自動同期は停止して再開します。');
    else if(result.restoreAvailable===false)lines.push('件数は確認できましたが、元の保存世代の保全準備は未確認です。保護停止を維持します。');
    lines.push('公演 '+n.shows+' / 曲 '+n.songs+' / 録音曲 '+n.rsongs+' / 記録 '+n.notes+' / 受信記録 '+n.pubNotes);
    lines.push('管理メモ '+n.staffMemos+' / 総括 '+n.memos+' / 手書き '+n.draws+' / 録音管理 '+n.recs+' / 予定 '+n.planSlots+' / 削除保留 '+n.trash);
    lines.push('バックアップ内の保存先ID：'+(result.backupIdPresent?'形式確認済み（通信していません）':'未確認'));
    if(result.ancillary){const a=result.ancillary,count=n=>n===null?'未確認':String(n);
      lines.push('端末ファイル：'+count(a.total)+' / 音声形式 '+count(a.audio)+' / Excelキー '+count(a.workbooks)+' / その他 '+count(a.other)+' / 未分類 '+count(a.unclassified));
      lines.push('サイズを確認できた分の合計：'+count(a.bytes)+' bytes / この候補の録音参照と同じキー：'+count(a.matchedRecordings));
      lines.push('参照が一致しないファイルもすべて保持しています。');
    }
  }
  lines.push('件数確認では保存・送信しません。復元ボタンを押すと原本を保全して端末内の内容を戻します。端末ファイルは保持します。');return lines.join('\n');
}
function startupReadLocalFile(file,signal){
  return new Promise((resolve,reject)=>{const reader=new FileReader();let listening=false;
    const cleanup=()=>{if(listening){signal.removeEventListener('abort',abort);listening=false;}};
    const abort=()=>{cleanup();try{reader.abort();}catch(_){}reject(new Error('cancelled'));};
    if(signal.aborted){abort();return;}signal.addEventListener('abort',abort,{once:true});
    listening=true;
    reader.onload=()=>{cleanup();resolve(reader.result);};reader.onerror=reader.onabort=()=>{cleanup();reject(new Error('file-read-failed'));};
    try{reader.readAsArrayBuffer(file);}catch(_){cleanup();reject(new Error('file-read-failed'));}
  });
}
function startupLocalClipMetadata(recordingKeys,context){
  if(!DB||!DB.objectStoreNames.contains('clips'))return Promise.reject(new Error('storage-read'));
  return new Promise((resolve,reject)=>{
    const tx=DB.transaction('clips','readonly'),references=new Set(recordingKeys),result={total:0,audio:0,workbooks:0,other:0,unclassified:0,bytes:0,matchedRecordings:0};
    const request=tx.objectStore('clips').openCursor(),abort=()=>{try{tx.abort();}catch(_){}};
    context.signal?.addEventListener('abort',abort,{once:true});
    const cleanup=()=>context.signal?.removeEventListener('abort',abort);
    request.onsuccess=()=>{if(!context.isActive()){abort();return;}const row=request.result;if(!row)return;
      result.total++;if(references.has(row.key))result.matchedRecordings++;
      const value=row.value,isBlob=typeof Blob!=='undefined'&&value instanceof Blob;
      const size=isBlob?value.size:ArrayBuffer.isView(value)||value instanceof ArrayBuffer?value.byteLength:null;
      if(Number.isSafeInteger(size)&&size>=0&&Number.isSafeInteger(result.bytes+size))result.bytes+=size;else result.unclassified++;
      if(typeof row.key==='string'&&row.key.startsWith('xls:'))result.workbooks++;
      else if(isBlob&&/^audio\//i.test(value.type))result.audio++;
      else if(size!==null)result.other++;
      row.continue();};
    tx.oncomplete=()=>{cleanup();resolve(result);};tx.onabort=tx.onerror=()=>{cleanup();reject(new Error('storage-read'));};
  });
}
function startupFileControls(){
  return {file:document.getElementById('startup-file-input'),password:document.getElementById('startup-file-password'),
    check:document.getElementById('startup-file-check'),output:document.getElementById('startup-file-result')};
}
function startupReadSavedLocalKeys(context){
  if(!DB||!DB.objectStoreNames.contains('state'))return Promise.resolve([]);
  return new Promise(resolve=>{
    const tx=DB.transaction('state','readonly'),store=tx.objectStore('state'),requests=['state:0','state:1'].map(key=>store.get(key));
    const abort=()=>{try{tx.abort();}catch(_){}},cleanup=()=>context.signal?.removeEventListener('abort',abort);
    context.signal?.addEventListener('abort',abort,{once:true});
    tx.onerror=tx.onabort=()=>{cleanup();resolve([]);};
    tx.oncomplete=()=>{cleanup();if(!context.isActive()){resolve([]);return;}const keys=[],add=key=>{if(typeof key==='string'&&key.length>0&&key.length<=4096&&!keys.includes(key)&&keys.length<24)keys.push(key);};
      for(const request of requests)try{const state=JSON.parse(request.result?.txt||'null');if(!startupStateObject(state))continue;add(state.bkKey);add(state.key);if(Array.isArray(state.groups))for(const group of state.groups)add(group?.key);}catch(_){}
      resolve(keys);};
  });
}
async function startupPrepareLocalRestore(packet,context){
  if(typeof StartupFileRestoration==='undefined'||!DB||!startupRecoveryCanAct())return false;
  startupLocalRestorer??=StartupFileRestoration.create({database:()=>DB,readLegacy:()=>localStorage.getItem(KEY),
    validate:validateStartupState,hasWork:startupHasWork,hash:backupDigest,isActive:startupRecoveryCanAct});
  return startupLocalRestorer.prepare(packet,context);
}
async function startupRestoreLocalFile(){
  const button=document.getElementById('startup-file-restore'),output=startupFileControls().output;
  if(!startupRecoveryCanAct()||!startupLocalRestorer||startupLocalRestorer.busy||startupFileInspector?.busy||button?.disabled)return;
  if(button)button.disabled=true;startupCancelBackupInspection();startupClearPassphrase();
  if(output)output.textContent='元の保存世代を保全して端末内で復元中です。';
  const result=await startupLocalRestorer.commit({isActive:startupRecoveryCanAct});
  if(result.status==='restored'&&startupRecoveryCanAct()){if(output)output.textContent='保全コピーと復元内容を再確認しました。自動同期を停止して開き直します。';location.reload();return;}
  if(output)output.textContent='復元の確認を完了できませんでした（'+result.status+'）。保護停止を維持しています。';
}
function startupEnsureFileInspector(){
  startupBindPassphraseIME(startupFileControls().password);
  if(startupFileInspector)return true;
  if(typeof StartupFileInspection==='undefined'||typeof StartupBackupInspection==='undefined')return false;
  startupFileInspector=StartupFileInspection.create({readFile:startupReadLocalFile,
    decodeBackup:(raw,key,context)=>StartupBackupInspection.decodeBackup(raw,key,{...context,openJSON,base64Decode:b64d}),
    counts:StartupBackupInspection.counts,readAncillary:startupLocalClipMetadata,readSavedKeys:startupReadSavedLocalKeys,
    prepareRestore:startupPrepareLocalRestore,onDiscard:()=>startupLocalRestorer?.cancel(),
    isActive:()=>startupPhase==='blocked'&&!document.hidden,
    onUpdate:result=>{const restore=document.getElementById('startup-file-restore');if(restore){restore.hidden=result.restoreAvailable!==true;restore.disabled=result.restoreAvailable!==true;}const {output,check}=startupFileControls();if(output)output.textContent=startupLocalFileText(result);if(check)check.disabled=result.status==='checking'||result.status==='checked';}
  });return true;
}
function startupSelectLocalFile(file){
  if(startupPhase!=='blocked')return;startupCancelBackupInspection();const controls=startupFileControls();
  if(controls.file)controls.file.value='';startupClearPassphrase();
  if(!file)return;if(!startupEnsureFileInspector()){if(controls.output)controls.output.textContent='確認機能を読み込めませんでした。';return;}
  startupFileInspector.select(file);
}
async function startupCheckLocalFile(){
  const controls=startupFileControls();if(startupPhase!=='blocked'||document.hidden||startupFileInspector?.busy||startupFileComposing||controls.check?.disabled)return;
  if(!startupEnsureFileInspector())return;const password=controls.password?.value||'';startupClearPassphrase();
  await startupFileInspector.check(password);
}
function startupCancelLocalFileInspection(){
  startupFileInspector?.cancel();startupLocalRestorer?.cancel();const restore=document.getElementById('startup-file-restore');if(restore){restore.hidden=true;restore.disabled=true;}const controls=startupFileControls();
  if(controls.file)controls.file.value='';startupClearPassphrase();if(controls.check)controls.check.disabled=true;
  if(controls.output&&controls.output.textContent)controls.output.textContent='確認を中止しました。送信・復元はしていません。';
}
function startupSafeError(error) {
  const names = ['Error','TypeError','SyntaxError','RangeError','DOMException','AbortError','DataError',
    'InvalidStateError','NotFoundError','NotReadableError','NotSupportedError','QuotaExceededError',
    'SecurityError','TransactionInactiveError','UnknownError','VersionError','ConstraintError'];
  const codes = ['storage-read','slot-format','state-format','lyric-reference','lyric-format',
    'ambiguous-generations','ambiguous-storage','empty-saved-state','recovery-originals',
    'preservation-failed','startup-stopped','startup-changed','unexpected-error'];
  let name = 'Error', code = 'unexpected-error';
  try {
    if (names.includes(error?.name)) name = error.name;
    if (codes.includes(error?.code)) code = error.code;
    else if (codes.includes(error?.message)) code = error.message;
  } catch (_) { /* Arbitrary error properties cannot become diagnostic text. */ }
  return {name,code};
}
function startupRecordFailure(error, stage = startupDiagnostic.stage) {
  if (!startupDiagnostic.failure) startupDiagnostic.failure = {stage,...startupSafeError(error)};
}
function startupSetStage(stage) { if (!startupDiagnostic.failure) startupDiagnostic.stage = stage; }
function startupPreservationError(error) {
  const failure = new Error('preservation-failed');
  failure.name = startupSafeError(error).name;
  return failure;
}
const startupDecoded = new WeakMap();
function startupReadSummary(value, envelope = false, keep = false) {
  const result = {status:'present',seq:null,at:null,validJSON:false,validState:false,counts:null};
  if (envelope) {
    result.seq = Number.isSafeInteger(value?.seq) && value.seq >= 0 ? value.seq : null;
    result.at = Number.isSafeInteger(value?.at) && value.at >= 0 ? value.at : null;
    result.seqStatus = value?.seq === undefined ? 'not-set' : result.seq === null ? 'invalid' : 'valid';
    result.atStatus = value?.at === undefined ? 'not-set' : result.at === null ? 'invalid' : 'valid';
  }
  const txt = envelope ? value?.txt : value;
  if (typeof txt !== 'string') return result;
  try {
    const decoded = JSON.parse(txt);
    result.validJSON = true;
    if (startupStateObject(decoded)) {
      result.counts = Object.fromEntries(['shows','songs','rsongs','notes','pubNotes','trash'].map(key =>
        [key,Array.isArray(decoded[key]) ? decoded[key].length : decoded[key] === undefined ? 0 : null]));
      for(const key of ['memos','staffMemos','draws','recs'])result.counts[key]=decoded[key]===undefined?0:startupStateObject(decoded[key])?Object.keys(decoded[key]).length:null;
      result.counts.planSlots=decoded.plan?.slots===undefined?0:Array.isArray(decoded.plan.slots)?decoded.plan.slots.length:null;
    }
    try {
      validateStartupState(decoded); result.validState = true;
      if (keep && envelope) startupDecoded.set(value,{txt,decoded});
    }
    catch (error) { result.formatError = startupSafeError(error).code; }
  } catch (_) { /* JSON contents and parse messages remain private. */ }
  return result;
}
function startupComparableText(txt) {
  const decoded = JSON.parse(txt);
  validateStartupState(decoded);
  const sorted = value => Array.isArray(value) ? value.map(sorted)
    : startupStateObject(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key,sorted(value[key])])) : value;
  return JSON.stringify(sorted(unpackState(decoded)));
}
function startupInspectLegacyRelation(snapshot) {
  if (snapshot.legacy === null) return 'absent';
  const candidates = snapshot.slots.filter(slot => slot.present).map(slot => slot.value);
  if (!candidates.length) return 'legacy-only';
  if (candidates.some(value => !startupStateObject(value) || typeof value.txt !== 'string'
      || (value.seq !== undefined && (!Number.isSafeInteger(value.seq) || value.seq < 0)))) return 'unconfirmed';
  candidates.sort((a,b) => (b.seq || 0) - (a.seq || 0));
  if (candidates.length === 2 && (candidates[0].seq || 0) === (candidates[1].seq || 0)
      && candidates[0].txt !== candidates[1].txt) return 'unconfirmed';
  if(candidates[0].txt===snapshot.legacy && startupDecoded.get(candidates[0])?.txt===snapshot.legacy) return 'same';
  try { return startupComparableText(candidates[0].txt) === startupComparableText(snapshot.legacy) ? 'same' : 'different'; }
  catch (_) { return 'unconfirmed'; }
}
async function readStartupStorage() {
  const reads = await Promise.allSettled(['state:0','state:1'].map((key,index) => Promise.resolve().then(async () => {
    const value = await idbGet(key);
    // A second slot can be stalled while this one already identifies editor data.
    if (value !== undefined) startupDiagnostic.slots[index] = {status:'present'};
    return value;
  })));
  const preferred = reads.filter(x=>x.status==='fulfilled' && startupStateObject(x.value))
    .map(x=>x.value).sort((a,b)=>(Number.isSafeInteger(b.seq)?b.seq:0)-(Number.isSafeInteger(a.seq)?a.seq:0))[0];
  startupDiagnostic.slots = reads.map((read,index) => {
    if (read.status !== 'fulfilled') {
      startupRecordFailure(read.reason,'read-state:' + index);
      return {status:'failed',error:startupSafeError(read.reason)};
    }
    return read.value === undefined ? {status:'absent'} : startupReadSummary(read.value,true,read.value===preferred);
  });
  let legacy = null, broken = [], failed = reads.some(read => read.status !== 'fulfilled');
  try {
    legacy = localStorage.getItem(KEY);
    startupDiagnostic.legacy = legacy === null ? {status:'absent'} : startupReadSummary(legacy);
  } catch (error) {
    failed = true; startupDiagnostic.legacy = {status:'failed',error:startupSafeError(error)};
    startupRecordFailure(error,'read-legacy');
  }
  try {
    broken = Object.keys(localStorage).filter(key => key.startsWith(KEY + ':broken:'));
    startupDiagnostic.brokenCount = broken.length;
  } catch (error) { failed = true; startupRecordFailure(error,'read-recovery-index'); }
  if (failed) throw new Error('storage-read');
  const snapshot = {slots:reads.map(read => read.value === undefined ? {present:false} : {present:true,value:read.value}), legacy, broken};
  startupDiagnostic.legacyRelation = startupInspectLegacyRelation(snapshot);
  return snapshot;
}
function startupStateObject(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }
function validateStartupState(value) {
  if (!startupStateObject(value)) throw new Error('state-format');
  for (const key of ['songs','rsongs','notes','pubNotes','shows','members','groups','trash']) {
    if (value[key] === undefined) continue;
    if (!Array.isArray(value[key]) || value[key].some(item => !startupStateObject(item))) throw new Error('state-format');
  }
  for (const key of ['memos','staffMemos','draws','recs','folders','rfolders','subs','subsMan','assignmentEdits','subLib','gsubs','rosters','plan']) {
    if (value[key] !== undefined && !startupStateObject(value[key])) throw new Error('state-format');
  }
  if (value.plan?.slots !== undefined && (!Array.isArray(value.plan.slots) || value.plan.slots.some(item => !startupStateObject(item)))) throw new Error('state-format');
  if (value.songLib !== undefined && !Array.isArray(value.songLib)) throw new Error('state-format');
  for (const [list, packed] of [[value.songs || [], true],[value.rsongs || [], false]]) for (const song of list) {
    let lines = song.lines;
    if (packed && song.L != null) {
      if (!Number.isInteger(song.L) || song.L < 0 || !Array.isArray(value.songLib?.[song.L])) throw new Error('lyric-reference');
      lines = value.songLib[song.L];
    }
    if (!Array.isArray(lines) || lines.some(line => !startupStateObject(line))) throw new Error('lyric-format');
  }
}
function startupHasWork(value) {
  return ['songs','rsongs','notes','pubNotes','trash'].some(key => value[key]?.length)
    || !!value.plan?.slots?.length || ['memos','staffMemos','draws','recs'].some(key => Object.keys(value[key] || {}).length);
}
function savedMemberEntry(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.slots) || snapshot.slots.length !== 2 ||
      !Array.isArray(snapshot.broken) || snapshot.broken.length) return null;
  const texts = [];
  for (const slot of snapshot.slots) {
    if (slot?.present === false) continue;
    const value = slot?.value;
    if (slot?.present !== true || typeof value?.txt !== 'string' ||
        [value.seq, value.at].some(n => n !== undefined && (!Number.isSafeInteger(n) || n < 0))) return null;
    texts.push(value.txt);
  }
  if (snapshot.legacy !== null) texts.push(snapshot.legacy);
  let src = '', key;
  const source = value => {
    if (typeof value !== 'string') return '';
    const match = /^https:\/\/gist\.githubusercontent\.com\/([A-Za-z0-9_-]+)\/([0-9a-f]{5,40})\/raw\/(?:[0-9a-f]{6,40}\/)?utacheck\.json$/i.exec(value);
    return match && match[0] === value ? 'https://gist.githubusercontent.com/' + match[1].toLowerCase() + '/' + match[2].toLowerCase() + '/raw/utacheck.json' : '';
  };
  try {
    for (const text of new Set(texts)) {
      if (typeof text !== 'string') return null;
      const state = JSON.parse(text);
      if (state?.viewer !== true) return null;
      validateStartupState(state);
      if (['ghToken','gistId','bkGistId','bkKey','editPass','deliveryOwnerDeviceId','recoveryDelivery'].some(field => state[field]) ||
          (state.groups || []).some(g => g.gistId || g.lastKey || g.publishKeyPending) ||
          ['notes','rsongs','trash'].some(field => state[field]?.length) || state.plan?.slots?.length ||
          ['staffMemos','recs','draws','recoveredShowSources'].some(field => Object.keys(state[field] || {}).length)) return null;
      const link = source(state.linkSrc), selected = source(state.src), route = link || selected;
      if (!route || state.linkSrc && !link || state.src && !selected ||
          link && selected && link !== selected || src && src !== route ||
          (state.groups || []).some(group => group.src && source(group.src) !== route)) return null;
      src = route;
      const candidate = selected === route && typeof state.key === 'string' ? state.key : '';
      key = key === undefined || key === candidate ? candidate : '';
    }
  } catch (_) { return null; }
  return src ? {src, key:key || ''} : null;
}
function startupCandidate(snapshot) {
  const candidates = [];
  for (const slot of snapshot.slots) {
    if (!slot.present) continue;
    const value = slot.value;
    if (!startupStateObject(value) || typeof value.txt !== 'string' || !value.txt
        || (value.seq !== undefined && (!Number.isSafeInteger(value.seq) || value.seq < 0))) throw new Error('slot-format');
    candidates.push(value);
  }
  candidates.sort((a,b) => (b.seq || 0) - (a.seq || 0));
  if (candidates.length === 2 && (candidates[0].seq || 0) === (candidates[1].seq || 0)
      && candidates[0].txt !== candidates[1].txt) throw new Error('ambiguous-generations');
  // Do not silently promote an older generation over unreadable newer work.
  const txt = candidates.length ? candidates[0].txt : snapshot.legacy;
  if (txt === null) {
    if (snapshot.broken.length) throw new Error('recovery-originals');
    return {state:JSON.parse(JSON.stringify(S0)),seq:0};
  }
  const cached = candidates.length && startupDecoded.get(candidates[0]);
  if (cached) startupDecoded.delete(candidates[0]);
  const decoded = cached?.txt === txt ? cached.decoded : JSON.parse(txt);
  validateStartupState(decoded);
  if (candidates.length && snapshot.legacy !== null && snapshot.legacy !== txt
      && startupInspectLegacyRelation(snapshot)!=='same') throw new Error('ambiguous-storage');
  if (!startupHasWork(decoded)) throw new Error('empty-saved-state');
  return {state:Object.assign(JSON.parse(JSON.stringify(S0)),unpackState(decoded,true)),seq:candidates[0]?.seq || 0};
}
// Compare the exact envelope structure and key order. The large txt fields are
// already strings; escaping and joining both generations again spikes memory.
function sameStartupEnvelope(left,right) {
  if (left===right) return true;
  if (!left || !right || typeof left!=='object'||typeof right!=='object'
      || Array.isArray(left)!==Array.isArray(right)) return false;
  const a=Object.keys(left),b=Object.keys(right);
  return a.length===b.length && a.every((key,i)=>key===b[i] && sameStartupEnvelope(left[key],right[key]));
}
async function preserveStartupStorage(snapshot) {
  // Exact raw envelopes are retained under an immutable, content-addressed key.
  // No state slot or legacy/broken key is modified by this transaction.
  const expected = {slots:snapshot.slots,legacy:snapshot.legacy};
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(expected)));
  const key = 'preserved:startup:v1:' + Array.from(new Uint8Array(digest),x => x.toString(16).padStart(2,'0')).join('');
  const database = await db();
  if (startupPhase !== 'loading') throw new Error('startup-stopped');
  await new Promise((resolve,reject) => {
    const tx = database.transaction('state','readwrite'), store = tx.objectStore('state');
    let failure;
    const fail = error => { failure = startupPreservationError(error); try { tx.abort(); } catch (_) {} };
    tx.oncomplete = () => failure ? reject(failure) : resolve();
    tx.onerror = tx.onabort = () => reject(failure || startupPreservationError(tx.error));
    const requests = [store.get('state:0'),store.get('state:1'),store.get(key)];
    let remaining = requests.length;
    for (const request of requests) request.onsuccess = () => {
      if (--remaining) return;
      try {
        if (startupPhase !== 'loading') return fail();
        const current = {slots:requests.slice(0,2).map(q => q.result === undefined ? {present:false} : {present:true,value:q.result}),legacy:localStorage.getItem(KEY)};
        if (!sameStartupEnvelope(current,expected)) return fail();
        if (requests[2].result !== undefined) {
          if (!sameStartupEnvelope(requests[2].result,expected)) return fail();
        } else if (snapshot.slots.some(slot => slot.present) || snapshot.legacy !== null) store.add(current,key);
      } catch (error) { fail(error); }
    };
  });
}
function startupDiagnosticText() {
  const stages = {initializing:'起動準備','read-storage':'保存領域の読み取り','read-state:0':'世代0の読み取り',
    'read-state:1':'世代1の読み取り','read-legacy':'旧保存の読み取り','read-recovery-index':'退避領域の確認',
    'select-state':'保存内容の選択','prepare-state':'旧形式の変換（メモリ内）','validate-state':'変換後の形式確認',
    'preserve-copy':'保全コピー','verify-startup':'起動前の再確認',script:'起動スクリプト'};
  const status = {'not-read':'未確認',absent:'なし',present:'読み取り成功',failed:'読み取り失敗'};
  const failure = startupDiagnostic.failure;
  const lines = ['診断 v' + APP_VER,
    '停止段階：' + (stages[failure?.stage || startupDiagnostic.stage] || '起動確認'),
    '理由：' + (failure ? failure.code + ' / ' + failure.name : '未確認')];
  const count = value => value === null || value === undefined ? '未確認' : String(value);
  const item = (label,summary,envelope) => {
    lines.push(label + '：' + status[summary.status]);
    if (summary.status === 'failed') lines.push('  原因：' + summary.error.code + ' / ' + summary.error.name);
    if (summary.status !== 'present') return;
    if (envelope) {
      const number = (value,state) => state === 'valid' ? String(value) : state === 'not-set' ? '未設定' : '形式不正';
      lines.push('  seq：' + number(summary.seq,summary.seqStatus) + ' / at：' + number(summary.at,summary.atStatus));
    }
    lines.push('  JSON：' + (summary.validJSON ? '読取可' : '形式不正') + ' / データ形式：' + (summary.validState ? '確認済み' : '未確認'));
    if (summary.counts) {
      const n = summary.counts;
      lines.push('  公演 ' + count(n.shows) + ' / 曲 ' + count(n.songs) + ' / 録音曲 ' + count(n.rsongs));
      lines.push('  記録 ' + count(n.notes) + ' / 受信記録 ' + count(n.pubNotes) + ' / 削除保留 ' + count(n.trash));
      lines.push('  管理メモ '+count(n.staffMemos)+' / 総括 '+count(n.memos)+' / 手書き '+count(n.draws)+' / 録音管理 '+count(n.recs)+' / 予定 '+count(n.planSlots));
    }
  };
  startupDiagnostic.slots.forEach((summary,index) => item('保存世代' + index,summary,true));
  item('旧保存',startupDiagnostic.legacy,false);
  const relation = {'not-checked':'未確認',absent:'旧保存なし','legacy-only':'旧保存のみ',same:'一致',different:'差異あり（選択停止）',unconfirmed:'比較できず'};
  lines.push('世代と旧保存：' + relation[startupDiagnostic.legacyRelation]);
  lines.push('既存退避キー数：' + count(startupDiagnostic.brokenCount));
  const preservation = {'not-started':'未実施',attempting:'確認中',succeeded:'確認済み',failed:'失敗'};
  lines.push('起動時保全コピー：' + preservation[startupDiagnostic.preservation]);
  return lines.join('\n');
}
function blockStartup(error) {
  if (error) startupRecordFailure(error);
  startupPhase = 'blocked';
  bootErr = '保存データを確認できないため、保護のため停止しました。入力・保存・同期は停止しています。';
  const target = document.getElementById('app');
  if (target) {
    target.inert = true;
    const markup = '<div style="max-width:720px;margin:0 auto;padding:32px 20px calc(32px + env(safe-area-inset-bottom));color:#EDEDED;font:16px/1.8 -apple-system,sans-serif"><h2 style="font-size:22px">データの保護を優先して停止しました</h2><p>保存データの読み込み・確認を完了できませんでした。</p><p>' + (recoveryOriginalWriteCommitted?'入力・保存・自動送受信は停止しています。原本を保全した復元結果の再読確認で停止しました。復元前の保存世代と作業コピーは保持されています。':'入力・保存・自動送信・自動受信は停止しています。この起動処理では既存データを削除・置換していません。') + '</p><pre style="margin:16px 0;padding:16px;background:#202020;border-radius:12px;font:13px/1.8 -apple-system,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere">' + h(startupDiagnosticText()) + '</pre><p>読み取り失敗は、データがないことを意味しません。件数は読み取れた保存内容の確認です。</p><p>この画面を保ったまま、復旧の確認をお待ちください。</p></div>';
    // #app remains inert. A separate text-only panel can scroll on small screens
    // without enabling an editor, a recovery action or any storage operation.
    target.innerHTML = markup;
    if (document.body) {
      let panel = document.getElementById('startup-protection');
      if (!panel) {
        panel = document.createElement('div'); panel.id = 'startup-protection';
        panel.setAttribute('role','alert');
        panel.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#07080A;overflow-y:auto;touch-action:pan-y;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding-top:env(safe-area-inset-top)';
        document.body.appendChild(panel);
      }
      const inspection = '<div style="max-width:720px;margin:0 auto;padding:0 20px 32px"><button id="startup-backup-check" type="button" style="padding:14px;background:#283A52;border:1px solid #67798F;border-radius:12px;line-height:1.6">保存先のバックアップを確認（送信・復元なし）</button><pre id="startup-backup-result" role="status" aria-live="polite" style="margin-top:16px;white-space:pre-wrap;font:13px/1.8 -apple-system,sans-serif;overflow-wrap:anywhere"></pre></div>';
      const fileInspection='<div style="max-width:720px;margin:0 auto;padding:0 20px 40px;border-top:1px solid #344152"><h3 style="margin:20px 0 12px">手元のファイルを確認（送信・復元なし）</h3><p>端末のFilesにあるバックアップを選んで確認してください。保存済みの合言葉があれば端末内で使用します。入力した文字は保存・送信しません。</p><input id="startup-file-input" type="file" accept=".json,application/json" style="display:block;max-width:100%;margin:16px 0"><label id="startup-file-label" for="startup-file-password">合言葉（保存・送信しません）</label><input id="startup-file-password" type="password" inputmode="text" lang="ja" maxlength="4096" autocomplete="off" spellcheck="false" autocapitalize="off" autocorrect="off" style="display:block;width:100%;padding:14px;background:#202020;border:1px solid #67798F;border-radius:10px;margin:8px 0 16px"><button id="startup-file-visibility" type="button" aria-pressed="false" style="padding:12px;border:1px solid #67798F;border-radius:12px;margin-bottom:12px">日本語で入力（表示）</button><p id="startup-file-visible-notice" hidden style="margin-bottom:12px;color:#FFCE99">日本語入力中は合言葉が画面に表示されます。周囲から見えない場所で入力してください。</p><button id="startup-file-check" type="button" disabled style="padding:14px;background:#283A52;border:1px solid #67798F;border-radius:12px">このファイルの件数を確認</button> <button id="startup-file-cancel" type="button" style="padding:14px;border:1px solid #67798F;border-radius:12px">確認を中止</button><button id="startup-file-restore" type="button" hidden disabled style="padding:14px;margin-top:16px;background:#4A5534;border:1px solid #819A59;border-radius:12px">この日時の内容に戻す（端末ファイル保持・同期停止）</button><pre id="startup-file-result" role="status" aria-live="polite" style="margin-top:16px;white-space:pre-wrap;font:13px/1.8 -apple-system,sans-serif;overflow-wrap:anywhere"></pre></div>';
      const localRecovery='<pre id="startup-local-recovery-result" role="status" aria-live="polite" style="max-width:680px;margin:0 auto 24px;padding:16px 20px;white-space:pre-wrap;font:14px/1.8 -apple-system,sans-serif;overflow-wrap:anywhere"></pre>';
      if (!panel.querySelector?.('#startup-file-input')) panel.innerHTML = markup + localRecovery + inspection + fileInspection;
    }
  }
  if(!(typeof ownerLightMode==='function'&&ownerLightMode())&&typeof startupAutomaticLocalRecovery==='function')Promise.resolve().then(()=>startupAutomaticLocalRecovery()).catch(()=>{});
}
async function loadRaw() {
  const decoded = arguments[0] === true;
  // まずIndexedDB。新しい方を採り、読めなければ古い方。
  try {
    const a = await idbGet("state:0"), b = await idbGet("state:1");
    idbOK = true;
    const cands = [a, b].filter((x) => x && x.txt).sort((x, y) => (y.seq || 0) - (x.seq || 0));
    for (const c of cands) {
      try { const value=JSON.parse(c.txt); saveSeq = Math.max(saveSeq, c.seq || 0); return decoded ? value : c.txt; }
      catch (e) { /* 壊れていたら次 */ }
    }
  } catch (e) { idbOK = false; }
  try { const value=localStorage.getItem(KEY); return decoded && value!==null ? JSON.parse(value) : value; } catch (e) { return null; }
}
let normalStartupInitialized = false;
let booted = false;      // 起動の読み込みが済んだか
let touched = false;     // 読み込みの前に、こちらで何か触ったか
async function load() {
  if (startupPhase !== 'loading') return false;
  const original = S;
  let entry = typeof initialMemberEntry !== 'undefined' ? initialMemberEntry : null;
  let snapshot, recoveryHold;
  try {
    if (entry && (!entry.src || recordingInboxProfileRequired)) return beginMemberSession(entry);
    startupSetStage('read-storage');
    const savedHome = !entry && typeof MemberLinkSession !== 'undefined' && !recordingInboxProfileRequired
      && !recordingInboxStale && !location.hash && !location.search ? rememberedMemberHome() : null;
    if (savedHome) {
      const probe = Promise.allSettled([
        readStartupStorage().then(value => { snapshot = value; }),
        idbGet('recovery:network-hold:v1').then(value => { recoveryHold = value; })
      ]).then(results => {
        const failure = results.find(result => result.status === 'rejected');
        if (failure) throw failure.reason;
      });
      try { await memberStartupRead(probe); }
      catch (error) {
        // An editor generation or recovery record takes priority over an old member bookmark.
        const editorFound = recoveryHold !== undefined || snapshot?.legacy != null || snapshot?.broken?.length
          || snapshot?.slots.some(slot => slot.present) || startupDiagnostic.slots.some(slot => slot.status === 'present');
        if (!editorFound && !recordingInboxProfileRequired && !recordingInboxStale && rememberedMemberHome()?.src === savedHome.src
            && beginMemberSession(savedHome,true,true)) return true;
        if (!editorFound) throw error;
        await probe;
      }
    } else {
      snapshot = entry ? await memberStartupRead(readStartupStorage()) : await readStartupStorage();
      recoveryHold = entry ? await memberStartupRead(idbGet('recovery:network-hold:v1')) : await idbGet('recovery:network-hold:v1');
    }
    startupOriginalSnapshotRaw=null;
    if (entry && recoveryHold !== undefined) return beginMemberSession(entry);
    const emptyEditor = recoveryHold === undefined && snapshot.legacy === null && !snapshot.broken.length &&
      snapshot.slots.every(slot => !slot.present);
    if (emptyEditor && typeof MemberLinkSession !== 'undefined' && !recordingInboxProfileRequired) {
      if (!entry && !location.hash && !location.search) {
        try { entry = MemberLinkSession.parse(localStorage.getItem(memberHomeKey)); } catch (_) {}
      }
      if (entry?.src) return beginMemberSession(entry,true);
    }
    startupRecoveryNetworkHold=recoveryHold!==undefined;
    startupRecoverySourceKind=['local-publication','local-excel','cloud-backup','cloud-publication'].includes(recoveryHold?.sourceKind)?recoveryHold.sourceKind:'';
    startupRecoveryExcelSummary=recoveryHold?.sourceKind==='local-excel'&&Number.isSafeInteger(recoveryHold.excelSummary?.read)&&recoveryHold.excelSummary.read>=0
      &&Number.isSafeInteger(recoveryHold.excelSummary?.total)&&recoveryHold.excelSummary.total>=recoveryHold.excelSummary.read?recoveryHold.excelSummary:null;
    startupSetStage('select-state');
    const candidate = startupCandidate(snapshot);
    if (entry && (candidate.state.viewer !== true || candidate.state.ghToken || candidate.state.bkGistId ||
        candidate.state.groups.some(g => g.gistId))) return beginMemberSession(entry);
    startupRecoveryRestoredView=recoveryHold?.sourceKind==='cloud-publication'&&candidate.seq===recoveryHold.seq;
    // The first reopen must verify the workbook sources even if the previous
    // page closed between the atomic commit and its final reread. Later local
    // edits advance the state sequence and remain editable without this check.
    if(recoveryHold?.sourceKind==='local-excel'&&candidate.seq===recoveryHold.seq){
      if(!Array.isArray(recoveryHold.excelSources)||!recoveryHold.excelSources.length||recoveryHold.excelSources.length>1024
        ||recoveryHold.excelSources.some(source=>typeof source.key!=='string'||!source.key.startsWith('xls:')||!Number.isSafeInteger(source.bytes)
          ||source.bytes<0||! /^[a-f0-9]{64}$/.test(source.digest)))throw new Error('startup-changed');
      const localContext={isActive:()=>startupPhase==='loading'&&!document.hidden&&!recordingInboxStale
        &&(!recordingInboxProfileRequired||!!recordingInboxOwner?.canWrite)};
      if(!await startupExcelSourcesUnchanged(recoveryHold.excelSources,localContext))throw new Error('startup-changed');
    }
    if (startupPhase !== 'loading') throw new Error('startup-stopped');
    S = candidate.state;
    startupSetStage('prepare-state');
    migrate({preserve:true,keepPublicationBindings:startupRecoverySourceKind==='cloud-publication'});
    startupSetStage('validate-state');
    validateStartupState(S);
    startupSetStage('preserve-copy'); startupDiagnostic.preservation = 'attempting';
    if (entry) await memberStartupRead(preserveStartupStorage(snapshot));
    else await preserveStartupStorage(snapshot);
    startupDiagnostic.preservation = 'succeeded'; startupSetStage('verify-startup');
    if (recordingInboxStale || (recordingInboxProfileRequired && !recordingInboxOwner?.canWrite)
        || startupPhase !== 'loading' || localStorage.getItem(KEY) !== snapshot.legacy) throw new Error('startup-changed');
    saveSeq = candidate.seq; idbOK = true; touched = false; saveErr = false;
    if (!S.viewer && typeof memberHomeKey !== 'undefined') {
      try { localStorage.removeItem(memberHomeKey); } catch (_) { /* Storage can be read-only. */ }
    }
    startupPhase = 'ready';
    recordingInboxOwnerUI();
    return true;
  } catch (error) {
    if (startupDiagnostic.preservation === 'attempting') startupDiagnostic.preservation = 'failed';
    startupRecordFailure(error);
    S = original;
    // The automatic recovery comparator needs the two exact envelopes only
    // on a failed start. Never pin the editor's entire history in a live tab.
    if (snapshot) {
      try { startupOriginalSnapshotRaw=JSON.stringify({slots:snapshot.slots,legacy:snapshot.legacy}); }
      catch (_) { startupOriginalSnapshotRaw=null; }
    }
    // A home-screen launch can lose its fragment. Only a consistent saved
    // viewer identity may recover that route without an explicit link.
    if (!entry && snapshot && !recoveryHold && typeof MemberLinkSession !== 'undefined' &&
        !recordingInboxProfileRequired && !location.hash && !location.search) entry = savedMemberEntry(snapshot);
    if (entry) return beginMemberSession(entry);
    blockStartup();
    return false;
  }
}

let bootErr = "";
function migrate({preserve = false,keepPublicationBindings = false} = {}) {
  // 表記を日本語から英語へ、そして連番へ。
  // 「ガヤ」が2行あれば Gaya1 Gaya2 になる。Pro Tools のマーカー名と揃えるため。
  try {
    [S.songs, S.rsongs].forEach((list) => {
      (list || []).forEach((so) => {
        const cnt = {};
        (so.lines || []).forEach((l) => {
          if (!l || !l.tag) return;
          if (/\d$/.test(l.tag)) return;               // すでに番号付きなら触らない
          const base = TAGMAP[l.tag] || l.tag;
          cnt[base] = (cnt[base] || 0) + 1;
          l.tag = base + cnt[base];
        });
      });
    });
    S.tagWords = (S.tagWords || []).map((x) => TAGMAP[x] || x);
  } catch (e) {
    if (preserve) throw e;
    /* Explicit legacy conversions retain their previous tolerant behavior. */
  }

  // 旧データの引き継ぎ：公演名の文字列しか無かったものを公演として作り直す
  if (!S.shows || !S.shows.length) {
    const id = uid();
    S.shows = [{ id, name: S.show || todayLabel(), ts: Date.now() }];
    S.notes.forEach((n) => { if (!n.showId) n.showId = id; });
  }
  if (!S.shows.some((x) => x.id === S.showId)) S.showId = S.shows[0].id;
  if (!S.deviceId) S.deviceId = uid() + uid();
  if (!S.memos) S.memos = {};
  if (!S.staffMemos) S.staffMemos = {};
  // 差し替えの時に一時的にメモへ書き足していた ［元：〜］ を片付ける。
  // 元の歌詞が残っているので、合う行があればそこへ戻してから消す。
  // メンバー側の指摘は S.pubNotes に入る。両方を見る。
  [].concat(S.notes || [], S.pubNotes || []).forEach((n) => {
    if(keepPublicationBindings)return;
    const m = /^［元：([\s\S]*?)］[\s　]*/.exec(n.memo || "");
    if (!m) return;
    n.memo = String(n.memo).slice(m[0].length);
    const so = (S.songs || []).find((x) => x.id === n.songId);
    if (!so || !so.lines) return;
    const a = normT(m[1]);
    let j = so.lines.findIndex((l) => aliveLine(l) && normT(l.t) === a);
    if (j < 0) {
      let bv = 0.6;
      so.lines.forEach((l, k) => {
        if (!aliveLine(l)) return;
        const v = overlapRate(a, normT(l.t));
        if (v > bv) { bv = v; j = k; }
      });
    }
    if (j >= 0) { n.lineIdx = j; n.lineEnd = null; n.from = null; n.to = null; }
  });
  if (!S.recs) S.recs = {};
  if (!S.draws) S.draws = {};
  if (!S.folders) S.folders = {};
  if (!S.folderOrder) S.folderOrder = [];
  if (!S.performanceFolderOrders || typeof S.performanceFolderOrders !== "object" || Array.isArray(S.performanceFolderOrders)) S.performanceFolderOrders = {};
  if (!S.rfolders) S.rfolders = {};
  if (!S.rfolderOrder) S.rfolderOrder = [];
  if (!S.recordingDateFolderOrders || typeof S.recordingDateFolderOrders !== "object" || Array.isArray(S.recordingDateFolderOrders)) S.recordingDateFolderOrders = {};
  if (!Array.isArray(S.recordingFolders)) S.recordingFolders = [];
  if (!S.subs) S.subs = {};
  if (!S.subsMan) S.subsMan = {};
  if (!S.subLib) S.subLib = {};
  if (!S.gsubs) S.gsubs = {};
  if (!S.rsongs) S.rsongs = [];
  if (!S.recOvSize) S.recOvSize = 14;
  if (!S.plan) S.plan = { start: "10:00", slots: [] };
  S.planAuto = false; // 進行は必ず手動。旧版の自動オンも引き継がない。
  if (!S.planMin) S.planMin = 90;
  if (S.planPrep == null) S.planPrep = 10;
  if (!S.secWords) S.secWords = [];
  if (!S.trash) S.trash = [];
  if (!preserve) purgeTrash();
  if (!S.rosters) S.rosters = {};
  if (!S.seen) S.seen = {};
  if (!preserve) purgeRecs();
  if (!S.plan.slots) S.plan.slots = [];
  if (S.recBars == null) S.recBars = true;
  if (S.secAll == null) S.secAll = false;
  if (!S.secHide) S.secHide = [];
  if (!S.tagHide) S.tagHide = [];
  // 「ソロ想定」だけだった頃のデータを、想定の一つとして引き継ぐ
  [].concat(S.rsongs || [], S.songs || []).forEach((so) => {
    (so.lines || []).forEach((l) => { if (l.solo && !l.vt) l.vt = "ソロ"; });
  });
  // 古いデータにも、その曲に出てくる人の名簿を持たせる
  if (!keepPublicationBindings&&orderTakes()&&!preserve) save();
  S.songs.forEach((so) => {
    if (!so.roster || !so.roster.length) so.roster = songRoster(so);
    if (!so.sig) so.sig = songSig(so);
    // 古い取り込みには歌詞のセル番地が無い。名前の列から推し量って補う。
    if (so.lines.some((l) => l.cell && !l.lcell)) {
      const cn = (t) => { let n = 0; for (let i = 0; i < t.length; i++) n = n * 26 + (t.charCodeAt(i) - 64); return n; };
      const cs = (n) => { let t = ""; while (n > 0) { const m = (n - 1) % 26; t = String.fromCharCode(65 + m) + t; n = (n - m - 1) / 26; } return t; };
      const cols = [];
      so.lines.forEach((l) => {
        const m = /^([A-Z]+)(\d+)$/.exec(l.cell || "");
        if (m && !cols.includes(m[1])) cols.push(m[1]);
      });
      cols.sort((a, b) => cn(a) - cn(b));
      // 名前の列が2つなら、その間隔から歌詞の列を割り出す（名前・空欄・歌詞 の並び）
      const gap = cols.length >= 2 ? cn(cols[1]) - cn(cols[0]) : 3;
      so.lines.forEach((l) => {
        const m = /^([A-Z]+)(\d+)$/.exec(l.cell || "");
        if (!m || l.lcell) return;
        l.lcell = cs(cn(m[1]) + Math.max(1, Math.min(3, gap - 1))) + m[2];
      });
    }
  });
  if (!preserve) sweep();
  S.kbps = 128;
  if (S.preroll == null || S.preroll > 10) S.preroll = 5;
  // 旧データの引き継ぎ：グループが無ければ1つ作り、既存の曲と配信設定を移す
  if (!S.groups || !S.groups.length) {
    const gid = uid();
    S.groups = [{ id: gid, name: "グループ1", gistId: S.gistId || "", src: S.src || "", key: S.key || "", keyInLink: S.keyInLink !== false }];
    S.groupId = gid;
    S.songs.forEach((x) => { if (!x.groupId) x.groupId = gid; });
    if (S.gistId) { S.src = ""; S.key = ""; }
    delete S.gistId;
  }
  if (!S.groups.some((g) => g.id === S.groupId)) S.groupId = S.groups[0].id;
  S.songs.forEach((x) => { if (!x.groupId) x.groupId = S.groupId; });
  // 曲は公演ごとに持つ。旧データは今の公演に入れる。
  S.songs.forEach((x) => { if (!x.showId) x.showId = S.showId; });
  syncShowGroup();
  // 原文の「全」等は歌割ラベル。保存済みID・担当・指摘を全グループへ展開しない。
  if (!Array.isArray(S.pubNotes)) S.pubNotes = [];
  delete S.show;
}
function todayLabel() {
  const d = new Date();
  return `${d.getMonth() + 1}/${d.getDate()} 公演`;
}
// 接続リンクから開いた端末は閲覧専用。配信元（Gistを持つ端末）は編集できる。
const VIEW = () => !!S.viewer && !S.groups.some((g) => g.gistId);
const group = (id) => S.groups.find((g) => g.id === (id || S.groupId)) || S.groups[0] || {};
// いま開いている公演が「配信しない」か
const showNoPub = () => !!((S.shows.find((x) => x.id === S.showId) || {}).nopub);
// グループごとの公演表示は showGroupIds で判定する。
// 歌詞と担当の並びから、その曲の指紋を作る。曲名は見ない。
function songSig(so) {
  if (!so) return 0;
  const body = so.lines.map((l) => (l.gap ? "" : ((l.parts || []).join(",") + "\u0001" + (l.t || "")))).join("\u0002");
  return hash32(body);
}
const sigOf = (so) => { if (!so) return 0; if (!so.sig) so.sig = songSig(so); return so.sig; };
// 何行目か。Excelから取り込んだ曲は、Excelの行番号そのもの（資料と同じ数字で話せるように）。番地が無ければ画面の並びの番号。
function rowNo(so, i) {
  const l = so && so.lines ? so.lines[i] : null;
  const m = l && /^[A-Z]+(\d+)$/.exec(l.lcell || l.cell || "");
  return m ? Number(m[1]) : i + 1;
}

// その曲に出てくる人
function songRoster(so) {
  if (!so) return [];
  if (so.roster && so.roster.length) return so.roster;
  const out = [];
  so.lines.forEach((l) => {
    if (/^(?:全|zenn\b)/i.test(l.label || "")) return;      // 「全」の行は全員が入っているので数えない
    (l.parts || []).forEach((p) => { if (!out.includes(p)) out.push(p); });
  });
  return out;
}
const showRoster = () => {
  const out = [];
  SONGS().forEach((so) => songRoster(so).forEach((p) => { if (!out.includes(p)) out.push(p); }));
  return out;
};

const folderOf = (sw) => (sw && sw.folder) ? sw.folder : "";
// レコーディングの曲をフォルダごとにまとめる（ライブの公演と同じ並べ方）
function groupRSongs(list) {
  const map = new Map();
  list.forEach((x) => {
    const k = folderOf(x);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(x);
  });
  if (!VIEW()) (S.rfolderOrder || []).forEach(k => { if (k && !S.rsongs.some(x => folderOf(x) === k)) map.set(k, []); });
  const keys = [...map.keys()].filter(Boolean);
  const newest = (k) => Math.max(0, ...map.get(k).map(x => Number(x.at || 0)));
  const ord = S.rfolderOrder || [];
  keys.sort((a, b) => {
    const ia = ord.indexOf(a), ib = ord.indexOf(b);
    if (ia >= 0 || ib >= 0) return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
    return newest(b) - newest(a);
  });
  if (map.has("")) keys.push("");
  return keys.map((k) => [k, map.get(k)]);
}
function groupShows(list) {
  const map = new Map();
  list.forEach((sw) => {
    const k = folderOf(sw);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(sw);
  });
  if (!VIEW() && !U.showFilter) (S.folderOrder || []).forEach(k => { if (k && !S.shows.some(x => folderOf(x) === k)) map.set(k, []); });
  const keys = [...map.keys()].filter(Boolean);
  const newest = (k) => Math.max(0, ...map.get(k).map(x => Number(x.ts || 0)));
  const ord = S.folderOrder || [];
  keys.sort((a, b) => {
    const ia = ord.indexOf(a), ib = ord.indexOf(b);
    if (ia >= 0 || ib >= 0) return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);   // 手で並べたものが先
    return newest(b) - newest(a);                                              // それ以外は新しい順
  });
  if (map.has("")) keys.push("");
  return keys.map((k) => [k, map.get(k)]);
}

// Navigation labels and order are derived; stored IDs, names and sync keys stay intact.
function groupDisplayName(g) {
  if (!g?.recordingOnly && /^冬ハロ27CrossroadsRoute[XY]$/i.test(String(g?.name || '').normalize('NFKC').replace(/\s/g,''))) return 'ハロコン';
  return /^(rosie|rosy)$/i.test(String(g && g.name || '').trim()) ? 'Rosy' : String(g && g.name || '');
}
function privateDeliveryGroup(g) {
  return !!g && (!!g.nopub || String(g.name || '').normalize('NFKC').replace(/\s/g,'') === '配信しない');
}
function editCheckpointContent(state) {
  const copy=JSON.parse(JSON.stringify(state));
  for(const key of ['bkAt','bkHash','bkSeen','bkError','bkFileAt','syncAt'])delete copy[key];
  for(const g of copy.groups||[])for(const key of ['lastKey','publishKeyPending','publishWarning','publicationAttempt'])delete g[key];
  for(const target of copy.recoveryDelivery?.targets||[])for(const key of ['status','expectedRemoteSha256','pendingDigest','pendingKey','lastFailure'])delete target[key];
  return JSON.stringify(copy);
}
let verifiedEditBackup = null;
async function automaticBackupBeforeEdit(reason) {
  if (VIEW() || preview) return false;
  if (typeof VerifiedEditBackup === 'undefined') { alert('保存の保護を読み込めません。入力せず、画面を開き直してください。'); return false; }
  verifiedEditBackup ||= VerifiedEditBackup.create({
    active:()=>recordingInboxCanWrite() && booted && !bootErr && !preview && !VIEW() && !syncing && !manualSync,
    snapshot:()=>JSON.stringify(backupState()), hash:backupDigest,
    unchanged:raw=>editCheckpointContent(backupState())===editCheckpointContent(JSON.parse(raw)),
    encode:async raw=>packBackup(JSON.parse(raw)),
    decode:async backup=>JSON.stringify((await unpackBackup(backup)).state),
    read:idbGet,
    add:async (key,value)=>{
      const release=recordingInboxAdmitWriter();
      try { const database=await db(); await new Promise((resolve,reject)=>{
        const tx=database.transaction('state','readwrite');tx.objectStore('state').add(value,key);
        tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error||new Error('復元点を保存できません。'));
      }); } finally { release(); }
    }
  });
  const checkpointSnapshot=reason==='song-memo' ? null : backupState();
  const finishProgress=reason!=="song-memo" && typeof OperationProgress!=="undefined" ? OperationProgress.begin("保存中…") : ()=>{};
  try { await verifiedEditBackup.checkpoint(reason); U.backupError=''; U.backupFailureCode=''; return true; }
  catch(error) { const after=checkpointSnapshot ? backupState() : {};U.backupChangedFields=Object.keys({...checkpointSnapshot,...after}).filter(k=>JSON.stringify(checkpointSnapshot[k])!==JSON.stringify(after[k])); U.backupFailureCode=error.backupCode||error.name||'BACKUP_FAILED'; U.backupError='編集前の保存を確認できないため、変更を止めました。空き容量・ほかの画面の編集中の状態を確認し、画面を開き直してください。'; alert(U.backupError); return false; }
  finally { finishProgress(); }
}

function ensurePersonalPrivateGroup() {
  if (VIEW() || !recordingInboxCanWrite()) return false;
  const existing = S.groups.find(g => String(g.name || '').normalize('NFKC').replace(/\s/g,'') === '配信しない');
  if (existing) return false;
  S.groups.push({id:uid(),name:'配信しない',nopub:true,gistId:'',src:'',key:'',keyInLink:true});
  save(); return true;
}
function performanceDateOrder(sw) {
  // Only dates explicitly written in the saved date or performance name count.
  const text = String(sw.date || sw.day || sw.name || '').normalize('NFKC');
  let match = text.match(/(?:^|[^0-9])(20[0-9]{2})[年/.-](\d{1,2})[月/.-](\d{1,2})(?:日|[^0-9]|$)/);
  let year, month, day;
  if (match) [,year,month,day] = match.map(Number);
  else if ((match = text.match(/^(\d{2})(\d{2})(?:[月/](\d{1,2})|(\d{2}))(?!\d)/))) {
    year = 2000 + Number(match[1]); month = Number(match[2]); day = Number(match[3] || match[4]);
  } else if ((match = text.match(/(?:^|[^0-9])(\d{1,2})[月/](\d{1,2})(?:日|[^0-9]|$)/))) {
    // Yearless labels remain yearless; no date is manufactured from creation time.
    month = Number(match[1]); day = Number(match[2]);
  } else return null;
  if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year || 2000,month,0)).getUTCDate()) return null;
  return {year:year || null, month, day};
}
function performanceSelectionOrder(list, dateOf=performanceDateOrder) {
  // Yearless dates are ordered by the month/day actually shown to the user.
  const dated = list.map((show,index)=>({show,index,date:dateOf(show)}));
  const years = new Set(dated.filter(x=>x.date?.year).map(x=>x.date.year));
  return dated.sort((a,b)=>{
    if (!a.date || !b.date) return Number(!!b.date)-Number(!!a.date) || a.index-b.index;
    const ay=a.date.year, by=b.date.year;
    if (ay && by && ay !== by) return by-ay;
    if (years.size > 1 && !!ay !== !!by) return Number(!!by)-Number(!!ay);
    return b.date.month-a.date.month || b.date.day-a.date.day || a.index-b.index;
  }).map(x=>x.show);
}
function performanceFolderGroups(list, includeEmpty = false, scope = null) {
  const groups = new Map();
  // Member lists already have the received feedback order, including unfiled shows.
  const memberList = scope === null && typeof VIEW === "function" && VIEW();
  (memberList ? list : performanceSelectionOrder(list)).forEach(show => {
    const name = show.folder || "";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(show);
  });
  if (includeEmpty) {
    performanceEmptyFolderNames(scope || "").forEach(name => {
      if (!groups.has(name)) groups.set(name, []);
    });
  }
  if (memberList) return [...groups];
  // First appearance after the one date sort is the folder's newest performance.
  // Manual order belongs to the visible group, never to another group's list.
  const saved = scope === null ? null : S.performanceFolderOrders?.[JSON.stringify([scope])];
  const order = saved?.mode === "manual" && Array.isArray(saved.names)
    ? [...new Set(saved.names.filter(name => name && groups.has(name)))] : [];
  for (const name of groups.keys()) if (name && !order.includes(name)) order.push(name);
  if (groups.has("")) order.push("");
  return order.map(name => [name, groups.get(name)]);
}
function groupedPerformanceHTML(list, row, options = {}) {
  const scope = U.showFilter || "", remembered = U.performanceFolderOpen;
  const editable = !!options.editable && scope !== "__archive__";
  const orderScope = editable || typeof VIEW === "function" && !VIEW() ? scope : null;
  const groups = performanceFolderGroups(list, editable, orderScope);
  const unfiled = editable ? groups.find(([name]) => !name) : null;
  const directRows = unfiled ? '<div data-drop="f:">' + unfiled[1].map(row).join("") + '</div>' : "";
  return directRows + groups.filter(([name]) => !editable || name).map(([name, shows]) => {
    const key = JSON.stringify([scope, name]);
    const open = remembered?.folders && remembered.showId === S.showId && Object.prototype.hasOwnProperty.call(remembered.folders, key)
      ? remembered.folders[key] : shows.some(show => show.id === S.showId);
    return `<details class="performance-folder" data-performance-folder="${h(name)}" data-performance-scope="${h(scope)}" ${editable && name ? `data-folder-drop="pf:${h(name)}"` : ""} ${open ? "open" : ""}>
      <summary ${editable ? `data-drop="f:${h(name)}"` : ""}>${editable && name ? `<span class="grip" data-drag="performance-folder:${h(name)}" title="ドラッグして並べ替え" aria-label="${h(name)}を並べ替え">⣿</span>` : ""}<span class="performance-folder-name">${h(name || "フォルダなし")}</span><span class="performance-folder-count">${shows.length ? shows.length + "公演" : "空"}</span>${editable && name ? `<button class="organize-more" data-act="folder-actions" data-id="${h(name)}" aria-label="${h(name)}の操作">⋯</button>` : ""}</summary>
      <div class="performance-folder-body">${shows.map(row).join("") || '<p class="note">公演はありません</p>'}
      ${editable && !shows.length ? `<div class="performance-folder-actions"><button class="chip sm" data-act="newshow" data-folder="${h(name)}">ここに公演を追加</button></div>` : ""}</div></details>`;
  }).join("");
}

// Each show owns its default delivery group. A manual override affects delivery only.
function autoShowGroupId(sw) {
  if (!sw) return "";
  const valid = id => S.groups.some(g => g.id === id);
  if (valid(sw.groupId)) return sw.groupId;
  const norm = v => String(v || "").normalize("NFKC").toLowerCase().replace(/[\s・･_—–-]/g, "");
  const title = norm(sw.name + " " + (sw.folder || ""));
  const named = S.groups.filter(g => {
    if (g.nopub || !g.name) return false;
    const full = norm(g.name), short = (g.name.match(/^[A-Za-z]{4,}\b/) || [])[0];
    return full.length > 1 && (title.includes(full) || (short && title.includes(norm(short))));
  });
  if (named.length === 1) return named[0].id;
  const ids = [...new Set(S.songs.filter(so => so.showId === sw.id).map(so => so.groupId).filter(valid))];
  return ids.length === 1 ? ids[0] : "";
}
// Keep recovery materials and REC-only groups out of live navigation. This is
// a derived view: no original row, file, connection or publication flag is changed.
function recoveryMaterialShow(sw) {
  return !!sw && (sw.recoverySource === "original-workbooks" || !!sw.hidden && !!sw.recoveredSourceShowId);
}
function liveGroups({choices = false, selected = ""} = {}) {
  const groups = S.groups.filter(g => {
    if (String(g.name || '').normalize('NFKC').replace(/\s/g,'') === '配信しない') return true;
    const liveSongs = (S.songs || []).filter(so => so.groupId === g.id || so.deliveryGroupId === g.id);
    const liveShows = (S.shows || []).filter(sw => sw.groupId === g.id || sw.deliveryGroupId === g.id);
    const normalSongs = liveSongs.some(so => {
      const sw = S.shows.find(sw => sw.id === so.showId);
      return !sw?.hidden && !recoveryMaterialShow(sw);
    });
    // REC notes used a hidden show in older saves. Neither that show/song nor
    // an empty restored show proves this preparation is used for LIVE. Keep
    // genuine mixed-use LIVE songs accessible without rewriting any source.
    if (normalSongs) return true;
    const recording = g.recordingOnly === true
      || (S.rsongs || []).some(so => so.groupId === g.id)
      || Object.values(S.recordingUpdateHeads || {}).some(head => head?.groupId === g.id);
    if (recording) return false;
    const normalShows = liveShows.some(sw => !sw.hidden && !recoveryMaterialShow(sw));
    if (normalShows) return true;
    if (liveShows.some(recoveryMaterialShow) || liveSongs.some(so => so.recoveredFromOriginalExcel)) return false;
    // A deliberately named or connected empty group remains available.
    return !!(g.gistId || g.src || !/^グループ[0-9０-９]+$/.test(String(g.name || "").trim()));
  }).sort((a,b) => {
    const rank = g => /^OCHA/i.test(g.name || '') ? 0 : /ロージー|rosie|rosy/i.test(g.name || '') ? 1 : privateDeliveryGroup(g) ? 2 : 3;
    return rank(a) - rank(b);
  });
  if (!choices) return groups;
  // Keep old IDs for saved filters, roster lookup and publication. Editing
  // only a show's name must not silently change its stored group either.
  const pinned = selected && S.groups.find(g => g.id === selected);
  if (pinned && !groups.includes(pinned)) groups.push(pinned);
  const legacy = g => groupDisplayName(g) === "ハロコン" && g.name !== "ハロコン";
  const pinnedRoute = pinned && legacy(pinned);
  return groups.filter(g => g === pinned || (!legacy(g) && !(pinnedRoute && g.name === "ハロコン")));
}
// Owner navigation only. A manual import may lack receipts, and editing
// delivery must not split the concert filter. Never rewrite the groups.
function ownerConcertGroupIds() {
  const ids = new Set();
  if (VIEW()) return ids;
  const eligible = new Set();
  for (const g of S.groups) {
    if (g.recordingOnly) continue;
    const name = String(g.name || "").normalize("NFKC").trim();
    if (/^(?:ハロコン|冬ハロ27(?:\s.*)?|冬ハロ\d{2}.*route\s*[xy])$/i.test(name)) ids.add(g.id);
    else if (g.nopub === true && !g.gistId && !g.src && /^冬ハロ\d/.test(name)) eligible.add(g.id);
  }
  if (!eligible.size || !S.privatePreparations) return ids;
  const received = new Set(Object.values(S.privatePreparations)
    .filter(r => r?.type === "live-addition" && r.showId && /^[a-f0-9]{64}$/.test(r.sha256))
    .map(r => r.showId));
  if (!received.size) return ids;
  for (const sw of S.shows) {
    if (received.has(sw.id) && eligible.has(sw.groupId) && sw.nopub === true && !sw.hidden && !sw.archive && !sw.archived
        && !recoveryMaterialShow(sw)) ids.add(sw.groupId);
  }
  return ids;
}
function ownerConcertShow(sw, ids) {
  // Imported show and group share a stem even after a group reassignment.
  return ids.has(sw.groupId) || (typeof sw.id === "string" && sw.id.endsWith("-show")
    && ids.has(sw.id.slice(0, -5) + "-group"));
}
function liveArtistFilterButtons() {
  const concerts = ownerConcertGroupIds();
  let shown = false;
  return liveGroups().map(g => {
    const concert = concerts.has(g.id);
    if (concert && shown) return "";
    if (concert) shown = true;
    const active = concert ? concerts.has(U.showFilter) : U.showFilter === g.id;
    const id = active ? U.showFilter : g.id;
    return `<button class="chip sm" data-act="showfilter" data-id="${h(id)}"
      style="${active ? "background:var(--accent);color:#0A0A0A" : ""}">${concert ? "ハロコン" : h(groupDisplayName(g))}</button>`;
  }).join("");
}
function showDeliveryGroupId(sw) {
  if (!sw) return "";
  const privateId = [sw.groupId, sw.deliveryGroupId].find(id => privateDeliveryGroup(S.groups.find(g => g.id === id)));
  if (privateId) return privateId;
  if (sw.deliveryMode === "song") return "";
  return S.groups.some(g => g.id === sw.deliveryGroupId) ? sw.deliveryGroupId : autoShowGroupId(sw);
}
function editableLiveDeliverySong(so, sw) {
  return !!sw && !sw.hidden && !sw.archived && !sw.archive && !sw.recoverySource && !sw.recoveredSourceShowId
    && !so.hidden && !so.archived && !so.archive && !so.nopub && !so.recoveredFromOriginalExcel;
}
function songDeliveryGroupId(so) {
  if (so.deliveryGroupId === "") return "";
  const sw = S.shows.find(sw => sw.id === so.showId);
  // Archived rows and recovery workbooks can coexist with live songs in older saves.
  if (so.hidden || so.archive || so.archived || so.nopub || so.recoveredFromOriginalExcel) return "";
  // Only a scoped song choice can override the private default of a mixed show.
  if (so.memberDeliveryOverride === true && sw?.deliveryMode === "song" && so.groupId === so.deliveryGroupId
      && editableLiveDeliverySong(so, sw) && S.groups.some(g => g.id === so.deliveryGroupId && !g.recordingOnly)) return so.deliveryGroupId;
  const privateId = [so.groupId, so.deliveryGroupId, sw && sw.groupId, sw && sw.deliveryGroupId].find(id => privateDeliveryGroup(S.groups.find(g => g.id === id)));
  if (privateId) return privateId;
  if (sw?.nopub) return "";
  // A normal show has one destination. Old song import groups cannot override it.
  const showGroup = showDeliveryGroupId(sw);
  if (showGroup) return showGroup;
  if (sw && sw.deliveryMode !== "song") return "";
  if (S.groups.some(g => g.id === so.deliveryGroupId)) return so.deliveryGroupId;
  return S.groups.some(g => g.id === so.groupId) ? so.groupId : "";
}
function showGroupIds(sw) {
  const id = showDeliveryGroupId(sw);
  if (id && sw.deliveryMode !== "song") return [id];
  return [...new Set(S.songs.filter(so => so.showId === sw.id).map(songDeliveryGroupId).filter(Boolean))];
}
function setCurrentShowGroup(groupId) {
  if (VIEW() || !S.groups.some(g => g.id === groupId)) return;
  if (U.showFilter && !showsFor().some(sw => sw.id === S.showId)) return;
  S.groupId = groupId;
  if (!S.recMode) {
    const sw = S.shows.find(x => x.id === S.showId);
    if (sw && privateDeliveryGroup(S.groups.find(g => g.id === showDeliveryGroupId(sw))) && !privateDeliveryGroup(S.groups.find(g => g.id === groupId))) { render(); return; }
    if (sw && sw.deliveryMode !== "song") {
      sw.groupId = groupId; delete sw.deliveryGroupId; delete sw.deliveryMode;
      S.songs.filter(so => so.showId === sw.id).forEach(so => {
        if (so.deliveryGroupId !== "" && !S.groups.some(g => g.id === so.deliveryGroupId && privateDeliveryGroup(g))) delete so.deliveryGroupId;
      });
    }
  }
  rememberViewSelection(); save(); schedulePush(); render();
}
// Apply to new songs only. Leave existing manual destinations untouched.
function newConcertSong(so,sw) {
  if(!sw||sw.nopub===1||VIEW()||S.recMode||!editableLiveDeliverySong(so,sw)
    ||typeof PrivatePreparation==='undefined'||!PrivatePreparation.concertDestination
    ||!S.groups.some(g=>g.id===sw.groupId&&g.name==='ハロコン'&&!g.recordingOnly)
    ||sw.deliveryGroupId!==undefined&&sw.deliveryGroupId!==sw.groupId)return false;
  const id=PrivatePreparation.concertDestination(S,so.credit);
  if(!id)return false;
  if(sw.deliveryMode!=='song'){
    for(const sibling of S.songs)if(sibling.showId===sw.id)sibling.deliveryGroupId=songDeliveryGroupId(sibling);
    sw.deliveryMode='song';
  }
  so.groupId=so.deliveryGroupId=id;
  so.memberDeliveryOverride=true;
  return true;
}
function setSongDelivery(ids, groupId) {
  if (VIEW() || S.recMode || (groupId && !S.groups.some(g => g.id === groupId && !g.recordingOnly))) return;
  let changed = false;
  for (const id of ids) {
    const so = S.songs.find(x => x.id === id);
    const sw = so && S.shows.find(show => show.id === so.showId);
    if (!so || !editableLiveDeliverySong(so, sw)) continue;
    if (sw.deliveryMode !== "song" && (sw.nopub || groupId !== showDeliveryGroupId(sw) || !groupId && !sw.groupId)) {
      // Freeze the effective defaults before changing the meaning of stored import groups.
      const siblings = S.songs.filter(x => x.showId === sw.id);
      const routes = siblings.map(songDeliveryGroupId);
      siblings.forEach((sibling, index) => {
        sibling.deliveryGroupId = routes[index];
        delete sibling.memberDeliveryOverride;
      });
      sw.deliveryMode = "song";
    }
    so.groupId = groupId;
    so.deliveryGroupId = groupId;
    so.memberDeliveryOverride = true;
    changed = true;
  }
  if (changed) { save(); schedulePush(); }
  return changed;
}
function showHasPublishedSongOverride(sw) {
  return sw?.deliveryMode === "song" && S.songs.some(so => {
    if (so.showId !== sw.id || so.memberDeliveryOverride !== true) return false;
    const id = songDeliveryGroupId(so);
    return !!id && S.groups.some(g => g.id === id && !privateDeliveryGroup(g));
  });
}
function showDeliveryLabel(sw) {
  if(S.recoveryDelivery&&S.recoveryDelivery.version!==2&&S.recoveryDelivery.targets?.some(t=>t.showIds?.includes(sw.id)))return "配信停止・接続ファイル更新待ち";
  if(S.recoveryDelivery?.targets?.some(t=>t.heldLocalShowIds?.includes(sw.id)))return "現配信保持・端末差分は保留";
  if (sw.nopub && !showHasPublishedSongOverride(sw)) return sw.recoveredSourceShowId ? "復旧済み・配信再接続待ち" : "配信しない";
  const songs = S.songs.filter(so => so.showId === sw.id);
  if (songs.length && songs.every(so => {
    const id = songDeliveryGroupId(so);
    return !id || S.groups.some(g => g.id === id && g.nopub);
  })) return "配信しない（全曲対象外）";
  if (sw.deliveryMode === "song") return "曲ごとのグループ";
  const targets = new Set(S.songs.filter(so => so.showId === sw.id).map(songDeliveryGroupId).filter(Boolean));
  if (targets.size > 1) return `曲ごと（${targets.size}グループ）`;
  const id = targets.size === 1 ? [...targets][0] : showDeliveryGroupId(sw), g = S.groups.find(g => g.id === id);
  return g ? (g.nopub ? "配信しない" : g.name) : "グループ未設定";
}
function syncShowGroup() {
  if (VIEW() || S.recMode) return;
  const id = showDeliveryGroupId(S.shows.find(sw => sw.id === S.showId));
  if (id) S.groupId = id;
}
// Navigation belongs to this device, not to a cloud backup or publication.
// Write this small record immediately so closing before the IndexedDB debounce
// finishes still remembers the last deliberate selection. Never store secrets.
const viewSelections = new Map();
function viewSelectionKey() {
  return "utacheck.selection:" + (VIEW() ? "viewer:" + (S.linkSrc || S.src || S.groupId || "default") : "editor");
}
function readViewSelection() {
  const key = viewSelectionKey();
  if (viewSelections.has(key)) return viewSelections.get(key);
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key) || "null"); } catch (_) { return null; }
  if (!saved || saved.version !== 1 || ![saved.showId, saved.groupId, saved.showFilter].every(x => typeof x === "string")) return null;
  viewSelections.set(key, saved);
  return saved;
}
function rememberViewSelection() {
  if (preview || S.recMode) return;
  const saved = {version: 1, showId: S.showId || "", groupId: S.groupId || "", showFilter: U.showFilter || ""};
  viewSelections.set(viewSelectionKey(), saved);
  try {
    if (typeof memberReaderActive === 'function' && memberReaderActive()) localStorage.setItem(viewSelectionKey(), JSON.stringify(saved));
    else recordingInboxStorageSet(viewSelectionKey(), JSON.stringify(saved));
  } catch (_) { /* The normal state save remains available when storage is blocked. */ }
}
function restoreViewSelection(previousShowId = S.showId, initial = false) {
  if (preview) return false;
  if (initial && VIEW()) S.recMode = false;
  const saved = readViewSelection();
  if (!saved) {
    if (initial && VIEW() && !S.recMode) {
      const latest = latestPerformance(S.groupId);
      if (latest) { S.showId = latest.id; U.songIdx = 0; U.allShows = false; }
    }
    return false;
  }
  const validGroup = id => S.groups.some(g => g.id === id);
  U.showFilter = !VIEW() && (saved.showFilter === "__unassigned__" || saved.showFilter === "__archive__" || liveGroups().some(g => g.id === saved.showFilter)) ? saved.showFilter : "";
  // Restore the LIVE artist even when booting in REC, without changing its song.
  if (S.recMode) return false;
  // A viewer can only reopen a performance included in this source's data.
  const available = S.shows.filter(sw => (!sw.hidden || U.showFilter === "__archive__" && !VIEW() && recoveryMaterialShow(sw)) && (!VIEW() || S.songs.some(so =>
    so.showId === sw.id && (!so.groupId || so.groupId === S.groupId))));
  const selected = available.find(sw => sw.id === saved.showId);
  const fallback = available.find(sw => sw.id === S.showId) || available[0];
  S.showId = (selected || fallback || {}).id || "";
  // The member landing page follows the latest performance. An owner may
  // still be checking an older rehearsal, including one for the same artist.
  if (initial && VIEW()) {
    const latest = latestPerformance(S.groupId);
    if (latest) { S.showId = latest.id; U.allShows = false; }
  }
  if (!VIEW()) {
    if (selected && validGroup(saved.groupId)) S.groupId = saved.groupId;
    else if (!validGroup(S.groupId)) S.groupId = (S.groups[0] || {}).id || "";
    // Resolve the actual destination without modifying show/song ownership.
    syncShowGroup();
  }
  if (S.showId !== previousShowId) U.songIdx = 0;
  if (initial && selected && !VIEW()) restoreOwnerReading();
  // Keep a missing preference: its show may arrive with the next cloud read.
  // Only a new deliberate selection replaces it.
  return !!selected;
}
// This device's reading position is independent of edits, backups and delivery.
// Never use song order as identity, even within a single show.
const ownerReadingKey = "utacheck.selection:editor:live";
let pendingReading = null, activeReading = null, readingTimer = 0, lastReading = "";
function restoreOwnerReading() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(ownerReadingKey)); } catch (_) { return; }
  if (saved?.version !== 1 || saved.showId !== S.showId || !saved.songId ||
      typeof saved.songId !== "string" || !Number.isFinite(saved.top) || saved.top < 0) return;
  const index = S.songs.filter(row => row.showId === S.showId).findIndex(row => row.id === saved.songId);
  if (index < 0) return;
  U.songIdx = index;
  pendingReading = saved;
}
function saveOwnerReading() {
  clearTimeout(readingTimer); readingTimer = 0;
  const row = activeReading;
  if (!row || !row.sc.isConnected || preview || previewLoading || VIEW() || S.recMode ||
      row.showId !== S.showId || !recordingInboxCanWrite()) return;
  const value = JSON.stringify({version:1, showId:row.showId, songId:row.songId, top:Math.max(0,row.sc.scrollTop)});
  if (lastReading === value) return;
  try { recordingInboxStorageSet(ownerReadingKey, value); lastReading = value; } catch (_) {}
}
function trackOwnerReading(sc) {
  clearTimeout(readingTimer); readingTimer = 0;
  activeReading = null;
  // Never save a provisional first song while scripts are still loading.
  if (!booted || !sc || preview || previewLoading || S.recMode || VIEW() || U.view !== "live" || U.overview ||
      !S.showId || readViewSelection()?.showId !== S.showId) return;
  const songId = song()?.id;
  if (!songId) return;
  activeReading = {sc, showId:S.showId, songId};
  sc.addEventListener("scroll", () => {
    if (sc === activeReading?.sc && !readingTimer) readingTimer = setTimeout(saveOwnerReading, 100);
  }, {passive:true});
  if (pendingReading?.showId === S.showId && pendingReading.songId === songId) sc.scrollTop = pendingReading.top;
  pendingReading = null;
  saveOwnerReading();
}
function readRecordingSelection() {
  if (preview || VIEW()) return null;
  const key = viewSelectionKey() + ":recording";
  if (viewSelections.has(key)) return viewSelections.get(key);
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key) || "null"); } catch (_) { return null; }
  if (!saved || saved.version !== 1 || typeof saved.artist !== "string" || typeof saved.songId !== "string") return null;
  viewSelections.set(key, saved); return saved;
}
function rememberRecordingSelection() {
  if (preview || VIEW() || !S.recMode) return;
  const key = viewSelectionKey() + ":recording";
  const saved = {version:1, artist:U.recArtistFilter || "", songId:S.rsongId || ""};
  viewSelections.set(key, saved);
  try { recordingInboxStorageSet(key, JSON.stringify(saved)); } catch (_) {}
}
function restoreRecordingSelection() {
  const saved = readRecordingSelection();
  if (!saved) return false;
  const songs = S.rsongs || [];
  U.recArtistFilter = songs.some(song => recordingClassification(song).artist === saved.artist) ? saved.artist : "";
  if (!S.recMode) return false;
  const candidates = songs.filter(song => !U.recArtistFilter || recordingClassification(song).artist === U.recArtistFilter);
  const selected = candidates.find(song => song.id === saved.songId) || candidates.find(song => song.id === S.rsongId) || candidates[0];
  if (selected) {
    S.rsongId = selected.id; U.songIdx = songs.indexOf(selected);
  }
  // Missing materials can arrive later; only a new deliberate choice replaces this preference.
  return !!selected;
}

function ownerLinkedShowId() {
  if (!location.search?.includes("openShow=") || /^#[ge]=/.test(location.hash) || VIEW() || preview || previewLoading) return "";
  const id = new URL(location.href).searchParams.get("openShow") || "";
  return /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,179}$/.test(id) ? id : "";
}
function clearOwnerShowLink() {
  const url = new URL(location.href);
  url.searchParams.delete("openShow");
  history.replaceState(history.state, "", url);
}
function openOwnerLiveShow(id) {
  if (!recordingInboxCanWrite() || VIEW() || preview || previewLoading || /^#[ge]=/.test(location.hash)
      || REC || recordingStartPending || recordingFinalizePending || U.sheet || U.menu || U.busy || U.importing || U.showRecovery) return false;
  const matches = S.shows.filter(sw => sw.id === id && !sw.hidden && !recoveryMaterialShow(sw));
  if (matches.length !== 1 || !S.songs.some(so => so.showId === id && !so.hidden)) return false;
  const sw = matches[0];
  const groupId = showDeliveryGroupId(sw) || sw.groupId || "";
  if (U.showFilter && U.showFilter !== groupId) U.showFilter = groupId;
  S.recMode = false;
  S.showId = id;
  U.view = "live"; U.songIdx = 0; U.picker = false; U.allShows = false; U.overview = false;
  syncShowGroup(); rememberViewSelection(); save();
  return true;
}
// The owner can receive a private show into a brand-new group. Keep this
// shortcut independent of the currently selected group and its folder order.
function ownerPrivateLiveRows(addedIds) {
  if (VIEW() || preview || previewLoading || /^#[ge]=/.test(location.hash) || !recordingInboxCanWrite()) return [];
  const receipts = Object.values(S.privatePreparations || {}).filter(r => r?.type === "live-addition");
  const received = new Map(receipts.filter(r => r.showId).map(r => [r.showId, r.at || 0]));
  const legacy = receipts.some(r => !r.showId);
  if (!received.size && !legacy && !addedIds) return [];
  const groups = new Set(S.groups.filter(g => g.nopub && !g.recordingOnly && !g.gistId && !g.src).map(g => g.id));
  const shows = S.shows.filter(sw => sw.nopub && groups.has(sw.groupId) && !sw.hidden && !sw.archive && !sw.archived
    && !recoveryMaterialShow(sw) && (addedIds ? addedIds.includes(sw.id) : received.has(sw.id) || legacy));
  const counts = new Map();
  for (const so of S.songs) if (!so.hidden && !so.archived && !so.archive)
    counts.set(so.showId,(counts.get(so.showId) || 0) + 1);
  return performanceSelectionOrder(shows.filter(sw => counts.has(sw.id)))
    .map(sw => ({show:sw, count:counts.get(sw.id), at:received.get(sw.id) || 0}))
    .sort((a,b) => b.at - a.at);
}
function openLatestOwnerLaunchShow(addedIds) {
  if (!normalStartupInitialized || S.recMode || VIEW() || preview || previewLoading || document.hidden ||
      U.view !== "live" || U.overview || U.picker || U.showFilter === "__archive__" || U.showFilter === "__unassigned__" ||
      ownerLinkedShowId() || /^#[ge]=/.test(location.hash) || startupRecoverySourceKind || typingNow() ||
      renderPointers.size || Date.now() < scrollingUntil || pitchStartPending || PT.on || micStream) return;
  const selected = S.shows.find(sw => sw.id === S.showId);
  // A silent receipt may populate a blank device, never take over an open show.
  if (selected && !selected.hidden && S.songs.some(row => row.showId === selected.id)) return;
  const fresh = ownerPrivateLiveRows(addedIds)[0]?.show;
  const latest = fresh || latestPerformance(U.showFilter || showDeliveryGroupId(selected) || S.groupId);
  if (latest && latest.id !== S.showId && addedIds.includes(latest.id) && openOwnerLiveShow(latest.id)) render();
}
function ownerRecentLiveHTML() {
  const rows = ownerPrivateLiveRows().slice(0, 3);
  return rows.length ? '<div class="note">本人用の公演</div>' + rows.map(({show, count}) =>
    `<button class="card row" data-act="owner-recent-open" data-id="${h(show.id)}" style="width:100%;text-align:left;gap:8px;padding:10px 12px;margin-bottom:5px;min-height:44px">
      <span class="grow" style="min-width:0;overflow-wrap:anywhere">${h(show.name)}</span>
      <span style="white-space:nowrap;color:var(--accent)">${count}曲 ›</span></button>`).join("") : "";
}
function refreshOwnerRecentLive() {
  const target = document.querySelector('[data-owner-recent-live]');
  if (target && !S.recMode && !VIEW() && !preview) target.innerHTML = ownerRecentLiveHTML();
}
function ownerReceiveHTML() {
  if (VIEW() || preview || previewLoading || !recordingInboxCanWrite()) return "";
  if (typeof PrivatePreparationUI === "undefined") return '<p class="note">受信機能を読み込めませんでした。保存済みの公演はそのままです。</p>';
  const status = S.recMode ? '<p class="note" data-private-preparation-status role="status">公演の受信を確認しています。</p>' : PrivatePreparationUI.settingsHTML();
  return `<div class="row" style="gap:8px;margin-bottom:8px">
    <div class="grow" style="min-width:0;overflow-wrap:anywhere">${status}${PrivatePreparationUI.accessHTML?.() || ""}</div>
    <button class="chip sm" style="flex:none;min-height:40px" data-act="owner-receive-now">再確認</button></div>`;
}
function linkedOwnerShowWaitingHTML() {
  return '<div class="hd"><b>公演を開く</b></div><div class="scroll pad" data-owner-show-waiting><p>この端末にはまだ指定の公演がありません。受信すると自動で開きます。</p>'
    + ownerReceiveHTML() + '<button class="primary" data-act="owner-live-file">公演ファイルを追加</button>'
    + '<button class="ghost" data-act="owner-show-cancel">戻る</button></div>';
}

function selectShow(id) {
  if (!S.shows.some(sw => sw.id === id)) return;
  S.showId = id; U.songIdx = 0;
  if (VIEW()) U.memberShowChosen = true;
  syncShowGroup(); rememberViewSelection(); save();
  if (!VIEW()) schedulePush();
}
function setShowDelivery(id, groupId) {
  if (VIEW() || (groupId && groupId !== "__songs__" && !S.groups.some(g => g.id === groupId))) return;
  const sw = S.shows.find(sw => sw.id === id); if (!sw) return;
  const privateDefault = privateDeliveryGroup(S.groups.find(g => g.id === showDeliveryGroupId(sw)));
  if (privateDefault && groupId && groupId !== "__songs__" && !privateDeliveryGroup(S.groups.find(g => g.id === groupId))) return;
  if (groupId === "__songs__") {
    sw.deliveryMode = "song";
    if (!privateDefault) delete sw.deliveryGroupId;
  } else {
    delete sw.deliveryMode;
    if (groupId) sw.deliveryGroupId = groupId;
    else delete sw.deliveryGroupId;
    S.songs.filter(so => so.showId === id).forEach(so => {
      delete so.memberDeliveryOverride;
      if (so.deliveryGroupId !== "" && !S.groups.some(g => g.id === so.deliveryGroupId && privateDeliveryGroup(g))) delete so.deliveryGroupId;
    });
  }
  syncShowGroup(); rememberViewSelection(); U.menu = null; save(); schedulePush(); render();
}

function showsFor() {
  // All member screens navigate the same performances from this publication.
  if (VIEW()) return summaryShows();
  const gid = U.showFilter;
  const all = showsNewestFirst().filter((x) => !x.hidden);
  if (gid === "__archive__") return VIEW() ? [] : showsNewestFirst().filter(recoveryMaterialShow);
  const liveIds = new Set(liveGroups().map(g => g.id));
  const regular = all.filter(sw => !recoveryMaterialShow(sw)
    && (!showGroupIds(sw).length || showGroupIds(sw).some(id => liveIds.has(id))
      || S.songs.some(so => so.showId === sw.id && !so.hidden)));
  if (gid === "__unassigned__") return regular.filter(sw => sw.deliveryMode !== "song" && !showDeliveryGroupId(sw));
  if (!gid || !liveIds.has(gid)) return regular;
  const concerts = ownerConcertGroupIds();
  const concert = concerts.has(gid);
  const matches = concert ? id => concerts.has(id) : id => id === gid;
  return regular.filter(sw => showGroupIds(sw).some(matches)
    || (concert ? ownerConcertShow(sw, concerts) : sw.deliveryMode === "song" && sw.groupId === gid));
}
function latestPerformance(groupId, pool = showsNewestFirst()) {
  // Received shows can retain the editor's old group/archive metadata. Their
  // already received songs, scoped to this source, define viewer navigation.
  const list = pool.filter(sw => !sw.hidden && (VIEW()
    ? S.songs.some(so => so.showId === sw.id && (!groupId || !so.groupId || so.groupId === groupId))
    : !recoveryMaterialShow(sw) && (!groupId || showGroupIds(sw).includes(groupId) || sw.deliveryMode === "song" && sw.groupId === groupId)));
  const actual = list.filter(sw => !/リハ|通し|ゲネ|rehearsal|(?:^|\s)(?:GP|RH)(?:\s|$)/i.test(sw.name || ""));
  const candidates = VIEW() ? memberPerformanceGroups(list).map(row => row.show) : actual.length ? actual : list;
  return (VIEW() ? memberFeedbackOrder(candidates) : candidates)[0] || null;
}
function setShowFilter(id) {
  const previous = U.showFilter;
  U.showFilter = id === "__unassigned__" || id === "__archive__" && !VIEW() || liveGroups().some(g => g.id === id) ? id : "";
  if (id && id !== previous && liveGroups().some(g => g.id === id)) {
    const concerts = ownerConcertGroupIds().has(id) ? showsFor() : null;
    const latest = !concerts ? latestPerformance(id)
      : concerts.some(sw => sw.id === S.showId) ? null : latestPerformance("", concerts);
    if (latest) { S.showId = latest.id; U.songIdx = 0; syncShowGroup(); }
  }
  // Browsing never changes the current performance or its publication destination.
  // "All" also opens folders so a saved performance can always be found.
  if (!U.showFilter) S.shows.forEach(sw => { if (sw.folder) S.folders[sw.folder] = true; });
  rememberViewSelection();
  render(); if (U.picker) renderSheet();
}
const showsNewestFirst = () => S.shows.map((show,index)=>({show,index})).sort((a,b)=>{
  const time=value=>{const n=Number(value);return Number.isFinite(n)&&n>0?n:0;};
  return time(b.show.ts)-time(a.show.ts)||b.index-a.index;
}).map(row=>row.show);
const showName = (id) => (S.shows.find((x) => x.id === (id || S.showId)) || {}).name || "";
function memberViewNotes(notes) {
  if (!VIEW()) return notes;
  const formal=viewerMembers(),permitted=new Set(formal.map(m=>m.id));
  const songs=new Map(S.songs.filter(so=>!so.groupId||so.groupId===S.groupId).map(so=>[so.id,so]));
  return notes.filter(n=>songs.has(n.songId)).flatMap(n=>{
    const memberIds=viewerAssignmentIds(n.memberIds,songs.get(n.songId),false,formal).filter(id=>permitted.has(id));
    return memberIds.length||!(n.memberIds||[]).length?[{...n,memberIds}]:[];
  });
}
const NOTES = () => memberViewNotes(S.notes.concat(S.pubNotes));
// いま録っているテイク。指摘や手書きは、テイクごとに分けて覚える。
// ライブモードでは使わない（空文字＝テイクの区別なし）。
function takeCtx() {
  if (!S.recMode || !S.plan) return "";
  const live = (S.plan.slots || []).find((x) => x.a0 != null && x.a1 == null);
  if (!live || !live.secCur) return "";
  const n = Math.max(1, Number((live.takes || {})[live.secCur] || 1));
  return live.id + "/" + live.secCur + "#" + n;
}
// その指摘が、いま見ているテイクのものか
const inTake = (n) => {
  const t = takeCtx();
  if (!t) return !n.tk;             // ライブモードでは、テイク付きの記録は出さない
  return (n.tk || "") === t;
};

/* ---- 欠席対応 ---- */
const absentIds = (showId) => ((S.shows.find((x) => x.id === (showId || S.showId)) || {}).absent || []);
const subKey = (songId) => S.showId + "|" + songId;
// A/B などのブロックは、ブロックの中身から欠席者を抜く（行ごとには触らない）
const blockOf = (so, i) => {
  const l = so.lines[i] || {};
  const lb = (l.label || "").trim();
  return (so.blocks && so.blocks[lb]) ? lb : "";
};
const gsubOf = (songId, b) => {
  const m = S.gsubs[subKey(songId)];
  return m && m[b] ? m[b] : null;
};
const blockParts = (so, b) => gsubOf(so.id, b) || (so.blocks ? so.blocks[b] : []) || [];
const subOf = (songId, i) => {
  const m = S.subs[subKey(songId)];
  return m && m[i] ? m[i] : null;
};
// その行を実際に歌う人
const partsOf = (so, i) => {
  if (typeof AbsenceChanges !== 'undefined' && AbsenceChanges.heading(so.lines[i])) return [];
  const key = (so.showId || S.showId) + "|" + so.id;
  const sub = (S.subs || {})[key]?.[i];
  if (Array.isArray(sub)) return sub;
  const b = blockOf(so, i);
  if (b) return (S.gsubs || {})[key]?.[b] || (so.blocks || {})[b] || [];
  return (so.lines[i] || {}).parts || [];
};
// 画面に出す名前。差し替えがあればその名前を出す。
// 差し替え後の顔ぶれを、本編とハモに振り分ける。
// 欠けたのがハモ側だけなら、補充した人もハモ側に置く。
function splitAssign(so, i) {
  const l = so.lines[i] || {};
  const now = partsOf(so, i);
  const oldMain = l.main || l.parts || [];
  const oldExtra = l.extra || [];
  if (!oldExtra.length) return { main: now, extra: [] };
  const ab = absentIds();
  const lostMain = oldMain.filter((p) => ab.includes(p)).length;
  const lostExtra = oldExtra.filter((p) => ab.includes(p)).length;
  const keepMain = now.filter((p) => oldMain.includes(p));
  const keepExtra = now.filter((p) => oldExtra.includes(p));
  const added = now.filter((p) => !oldMain.includes(p) && !oldExtra.includes(p));
  const toExtra = (lostExtra && !lostMain);
  return {
    main: toExtra ? keepMain : keepMain.concat(added),
    extra: toExtra ? keepExtra.concat(added) : keepExtra,
  };
}

// その曲の指摘の中身をひとまとめにした印。変わったかどうかの判定に使う。
function noteSig(so, projectedNotes) {
  if (!so) return 0;
  const ns = (Array.isArray(projectedNotes) ? projectedNotes : NOTES()).filter((n) => n.songId === so.id)
    .map((n) => [n.lineIdx, n.lineEnd, n.from, n.to, (n.tags || []).join(","), n.memo, n.pitch,
      (n.memberIds || []).map((m) => (member(m) || {}).name).sort().join("・")].join(":") + (n.hand ? ":" + JSON.stringify(n.hand) : ""))
    .sort().join("|");
  // 曲は公演に属するので、今どの公演を開いているかに関係なく、その曲の総括を見る
  const mk = (so.showId || S.showId) + "|" + so.id;
  return hash32(ns + "//" + ((S.memos || {})[mk] || ""));
}
const seenKey = (so) => so ? (so.showId + "|" + so.title + "|" + (so.take || 1)) : "";
const isUnread = (so, projectedNotes) => VIEW() && so && noteSig(so,projectedNotes) !== (S.seen || {})[seenKey(so)];
const unreadSongs = (projectedNotes) => {
  if (!VIEW()) return [];
  const notes=Array.isArray(projectedNotes)?projectedNotes:NOTES();
  return SONGS().filter(so=>isUnread(so,notes));
};
function markRead(so) {
  if (!VIEW() || !so) return;
  const k = seenKey(so), sig = noteSig(so);
  if ((S.seen || {})[k] === sig) return;
  S.seen = S.seen || {};
  S.seen[k] = sig;
  // もう無い曲の分は捨てる。
  // ここで今の公演の曲だけを見ると、他の公演の既読が毎回消えて、
  // 公演を切り替えるたびに全部が未読に戻ってしまう。全公演を対象にする。
  const alive = S.songs.map(seenKey);
  Object.keys(S.seen).forEach((x) => { if (!alive.includes(x)) delete S.seen[x]; });
  save();
}

// メンバーが「最新を見ているか」を一目で分かるようにする
function freshLine() {
  if (!VIEW() || !S.pubAt) return "";
  const when = new Date(S.pubAt);
  const stamp = `${when.getMonth() + 1}/${when.getDate()} ${String(when.getHours()).padStart(2, "0")}:${String(when.getMinutes()).padStart(2, "0")}`;
  const last = S.syncAt || syncAt || 0;
  const late = last ? Math.floor((Date.now() - last) / 60000) : 999;
  const un = unreadSongs().length;
  const stale = late >= 3 ? `<span style="color:var(--bad)">　${late > 60 ? "1時間以上" : late + "分"}前から未接続</span>` : "";
  return un
    ? `<span style="color:var(--accent);font-weight:700">未読 ${un}曲</span><span style="color:var(--dim)">　${stamp} の歌割</span>${stale}`
    : `<span style="color:var(--good)">すべて確認済み</span><span style="color:var(--dim)">　${stamp} の歌割</span>${stale}`;
}

// 注目するメンバーは、その曲のグループの名簿にいる人だけ
function focusList() {
  const so = song();
  if (!so) return [];
  const gn = (S.groups.find((g) => g.id === so.groupId) || {}).name || "";
  const ros = (S.rosters || {})[gn];
  const inSong = songRoster(so).map((mid) => member(mid)).filter(Boolean);
  if (!ros || !ros.length) return inSong;
  return ros.map((nm) => inSong.find((m) => m.name === nm)).filter(Boolean);
}

const isAgeri = (l) => (l || {}).label === "煽り" || (l || {}).labelRaw === "煽り";
// 歌詞の無い空きにも指摘を付けられる。
// 何の区間かは資料に書いていないので、こちらで名前を付けない（間奏とは限らない）。
// 記録シートでだけ、前後の歌詞から場所が分かるようにする。
function gapWhere(so, i) {
  if (!so || !(so.lines[i] || {}).gap) return "";
  const has = (l) => l && !l.gap && l.t;
  for (let k = i - 1; k >= 0; k--) if (has(so.lines[k])) return "「" + so.lines[k].t + "」のあと";
  for (let k = i + 1; k < so.lines.length; k++) if (has(so.lines[k])) return "「" + so.lines[k].t + "」のまえ";
  return "";
}
// 名前を出す。「ハモ ◯◯」の部分は色を変えて、ひと目で分かるようにする。
function recordingAssignmentHintText(hint) {
  if (!hint || typeof hint !== "object") return "";
  if (hint.type === "count" && Number.isInteger(hint.count) && hint.count > 0 && hint.count < 100) return hint.count === 1 ? "ソロ" : "ユニゾン・" + hint.count + "人";
  if (hint.type === "group" && /^[AB]$/.test(hint.label)) return "ユニゾン・" + hint.label;
  if (hint.type === "all") return "ユニゾン・全員";
  return "";
}
function recordingAssignmentCue(so, i) {
  const hint = so?.lines?.[i]?.recAssignmentHint, text = recordingAssignmentHintText(hint);
  if (!text) return null;
  const kind = hint.type === "count" && hint.count === 1 ? "solo" : "unison";
  let previous = i - 1;
  while (previous >= 0 && (so.lines[previous].gap || so.lines[previous].cut || !String(so.lines[previous].t || "").trim())) previous--;
  return {kind,text,start:previous < 0 || recordingAssignmentHintText(so.lines[previous].recAssignmentHint) !== text};
}
function recordingAssignmentBadge(so, i, continuation = false) {
  const cue = recordingAssignmentCue(so,i);
  return cue?.start && !continuation ? '<b class="rec-assignment-hint" data-recording-cue="' + cue.kind + '">' + h(cue.text) + '</b>' : "";
}
function recordingSingerKind(so, i) {
  const line = so?.lines?.[i];
  if (!line || line.gap || line.cut || !String(line.t || "").trim()) return "";
  if (line.vt === "ソロ" || line.vt === "ユニゾン") return line.vt === "ソロ" ? "solo" : "unison";
  const hint = line.recAssignmentHint;
  if (recordingAssignmentHintText(hint)) return hint.type === "count" && hint.count === 1 ? "solo" : "unison";
  const ids = [...new Set(partsOf(so,i))];
  if (!ids.length || ids.some(id => !member(id) || /^[AB]$/.test(String(member(id).name || "").trim()))) return "";
  return ids.length === 1 ? "solo" : "unison";
}
// The assignment column's merged cells define one singer's phrase. Legacy REC
// imports lost that grouping, so recover it from the pinned original without
// rewriting lyrics, numbering, notes or any saved source rows.
const recordingAssignmentWorkbookCache = new Map();
function recordingSourceAssignmentGroup(so, line) {
  const source = recordingAssignmentWorkbookCache.get(so.xlsSourceId), sh = source?.wb?.Sheets[so.sheetName];
  if (!sh || !/^[A-Z]+[1-9]\d*$/.test(line.cell || "") || !/^[A-Z]+[1-9]\d*$/.test(line.lcell || "")) return "";
  if (softText(sh[line.lcell]?.v ?? "") !== softText(line.t || "")) return "";
  const at = XLSX.utils.decode_cell(line.cell), lyric = XLSX.utils.decode_cell(line.lcell);
  if (at.r !== lyric.r || at.c >= lyric.c) return "";
  const merged = (sh['!merges'] || []).find(m => m.s.c === at.c && m.e.c === at.c && m.s.r <= at.r && m.e.r >= at.r);
  if (merged) return XLSX.utils.encode_cell(merged.s);
  let row = at.r;
  while (row >= 0 && at.r-row < 5000) {
    const cell = XLSX.utils.encode_cell({r:row,c:at.c});
    if (String(sh[cell]?.v ?? "").trim()) return cell;
    if (!String(sh[XLSX.utils.encode_cell({r:row,c:lyric.c})]?.v ?? "").trim()) break;
    row--;
  }
  return "";
}
async function ensureRecordingAssignmentGroups(so) {
  if (!so || !/^sha256-[a-f0-9]{64}$/.test(so.xlsSourceId || "") || !so.sheetName) return;
  const key=so.xlsSourceId;
  if (recordingAssignmentWorkbookCache.has(key)) return;
  const source={wb:null};recordingAssignmentWorkbookCache.set(key,source);
  try {
    const blob=await getClip('xls:'+key);
    if (!blob || await startupExcelDigest(blob)!==key.slice(7)) return;
    source.wb=XLSX.read(new Uint8Array(await blob.arrayBuffer()),{type:'array'});
    if (S.recMode && recSong()?.xlsSourceId===key && U.view==='live' && !U.overview) {
      const current=recSong();
      app.querySelectorAll('[data-lyric-line]').forEach(row=>row.classList.toggle('rec-assignment-start',recordingAssignmentBoundary(current,Number(row.dataset.lyricLine))));
    }
  } catch (_) { /* Unknown source boundaries stay unmarked. Never invent them. */ }
}
function recordingSectionKinds(ctx) {
  const kinds=new Set(ctx ? linesInSec(ctx.so,ctx.section).map(i=>recordingSingerKind(ctx.so,i)).filter(Boolean) : []);
  return {solo:kinds.has('solo'),unison:kinds.has('unison'),mixed:kinds.has('solo') && kinds.has('unison')};
}
function recordingSectionContext(so = recSong(), section = focusSec(), selectedSlot = null) {
  if (!S.recMode || !so || !Array.isArray(so.lines)) return null;
  const slots = S.plan?.slots || [], selected = slots.filter(s => s.id === S.planFocus);
  const slot = selectedSlot || focusRow()?.s || (selected.length === 1 ? selected[0] : null);
  if (!slot || slot.kind === "break" || !slot.id || !String(slot.name || "").trim() || (slot.kind === "unscheduled" ? slot.songId !== so.id : slots.filter(s => s.id === slot.id).length !== 1)) return null;
  const songId = typeof recordingPlanSourceId === "function" ? recordingPlanSourceId(so.id) : so.id;
  if (slot.songId && slot.songId !== songId && slot.songId !== so.id) return null;
  section ||= slot.secCur || "";
  if (!section || !linesInSec(so,section).some(i => !so.lines[i].gap && !so.lines[i].cut && String(so.lines[i].t || "").trim())) return null;
  return {so,slot,section,key:JSON.stringify([songId,section])};
}
function recordingSectionRecord(ctx) {
  if (!ctx) return null;
  const records = ctx.slot.sectionChecks,done=ctx.slot.secLog?.[ctx.section]!=null,initial={version:1,split:false,whole:done,solo:done,unison:done};
  if (records === undefined) return initial;
  if (!records || typeof records !== "object" || Array.isArray(records)) return null;
  if (!Object.prototype.hasOwnProperty.call(records,ctx.key)) return initial;
  const value = records[ctx.key];
  return value && value.version === 1 && ["split","whole","solo","unison"].every(k => typeof value[k] === "boolean") ? value : null;
}
function recordingSectionSummary(ctx) {
  const value = recordingSectionRecord(ctx);
  const split=!!value?.split && recordingSectionKinds(ctx).mixed,done=!!value && (split ? value.solo && value.unison : value.whole || ctx.slot.secLog?.[ctx.section]!=null);
  return {value,done,partial:!!value && !done && (value.solo || value.unison)};
}
function updatedRecordingSectionState(value, action) {
  if (!value || !["split","merge"].includes(action)) return null;
  const next={...value,split:action==='split'};
  if (action==='merge') next.whole=next.solo && next.unison;
  return next;
}

function changeRecordingSectionProgress(action, button) {
  if (VIEW() || preview || U.view !== "live" || U.overview || U.sheet || U.menu || !recordingInboxCanWrite()) return false;
  if (!["split","merge"].includes(action)) return false;
  const ctx = recordingSectionContext();
  if (!ctx || ctx.slot.kind === "unscheduled" && !ctx.so.freeRecSlots?.includes(ctx.slot) || action === "split" && !recordingSectionKinds(ctx).mixed) return false;
  const next = updatedRecordingSectionState(recordingSectionRecord(ctx),action);
  if (!ctx || !next || button?.dataset.slot !== ctx.slot.id || button.dataset.song !== ctx.so.id || button.dataset.section !== ctx.section) return false;
  pushUndo();ctx.slot.sectionChecks = {...ctx.slot.sectionChecks,[ctx.key]:next};
  if (action === "split") {
    if (!focusSec()) U.secView = ctx.section;
    U.recSingerSongId = ctx.so.id;U.recSingerSlotId = ctx.slot.id;U.recSingerSection = ctx.section;U.recSingerFilter = "unison";
  } else if (action === "merge") U.recSingerFilter = "";
  save();render();return true;
}
function recordingSectionDone(slot, section) {
  const ctx=recordingSectionContext(recSong(),section,slot);
  return ctx ? recordingSectionSummary(ctx).done : slot.secLog?.[section]!=null;
}
function completeRecordingSection(button) {
  const live=focusRow();
  if (button?.dataset.song && (button.dataset.song !== recSong()?.id || button.dataset.slot !== live?.s.id || button.dataset.section !== live?.s.secCur)) return false;
  if (VIEW() || preview || !S.recMode || !recordingInboxCanWrite() || !live?.live || live.s.kind==='break' || !live.s.secCur) return false;
  const slot=live.s, section=slot.secCur,ctx=recordingSectionContext(recSong(),section,slot), value=recordingSectionRecord(ctx);
  if (ctx && !value) return false;
  const split=!!value?.split && recordingSectionKinds(ctx).mixed,selected=split ? recordingSingerFilter(recSong()) : '';
  pushUndo();
  if (ctx) {
    const next={...value};
    if (selected) next[selected]=true;
    else next.solo=next.unison=true;
    next.whole=next.solo && next.unison;
    slot.sectionChecks={...slot.sectionChecks,[ctx.key]:next};
    if (!next.whole) {
      U.secView=section;U.recSingerSongId=ctx.so.id;U.recSingerSlotId=slot.id;U.recSingerSection=section;
      U.recSingerFilter=next.unison ? 'solo' : 'unison';
      save();render();return true;
    }
  }
  slot.secLog={...slot.secLog,[section]:slot.secStart ? Math.max(1,Math.round((Date.now()-slot.secStart)/60000)) : 0};
  const next=sectionsOf(slot).find(x=>!x.done && !x.skip && x.name!==section);
  if (next) { slot.secCur=next.name;slot.secStart=Date.now();U.secView=next.name; }
  else { finishSlot(slot);if (slot.kind !== "unscheduled") S.planFocus=slot.id; }
  save();render();
  if (next) setTimeout(()=>document.getElementById('sec-'+next.name)?.scrollIntoView?.({block:'start'}),0);
  return true;
}
function recordingSectionControlsHTML(so) {
  const ctx = recordingSectionContext(so), state = recordingSectionSummary(ctx);
  if (!ctx || !state.value || ctx.slot.kind === "unscheduled" && !so.freeRecSlots?.includes(ctx.slot) || !recordingSectionKinds(ctx).mixed) return "";
  const value = state.value, selected = recordingSingerFilter(so);
  const attributes = ' data-slot="'+h(ctx.slot.id)+'" data-song="'+h(so.id)+'" data-section="'+h(ctx.section)+'"';
  if (!value.split) return '<div class="rec-section-controls"><button class="chip sm" data-act="rec-section-progress" data-id="split"'+attributes+'>ソロ／ユニゾンに分ける</button></div>';
  const filters = [["","すべて"],["unison","ユニゾン"],["solo","ソロ"]].map(([kind,label])=>'<button class="chip sm'+(kind&&value[kind]?' is-recorded':'')+'" data-act="rec-singer-filter" data-id="'+kind+'" aria-pressed="'+(selected===kind)+'">'+label+(kind&&value[kind]?' ✓済':'')+'</button>').join('');
  return '<div class="rec-section-controls"><div class="rec-singer-filter">'+filters+'<button class="chip sm" data-act="rec-section-progress" data-id="merge"'+attributes+'>まとめる</button></div></div>';
}
function recordingAssignmentBoundary(so, i) {
  const line=so.lines[i],previous=so.lines[i-1];
  if (!line || line.gap || line.cut || !previous) return false;
  const currentGroup=recordingSourceAssignmentGroup(so,line),previousGroup=recordingSourceAssignmentGroup(so,previous);
  if (currentGroup && previousGroup) return currentGroup !== previousGroup;
  if (previous.gap || previous.cut) return !!currentGroup;
  if (JSON.stringify(partsOf(so,i))!==JSON.stringify(partsOf(so,i-1))) return true;
  if (line.cont === true) return false;
  return recordingSingerKind(so,i)!==recordingSingerKind(so,i-1);
}
function recordingSingerFilter(so) {
  const ctx=recordingSectionContext(so), value=recordingSectionRecord(ctx);
  return value?.split && recordingSectionKinds(ctx).mixed && so?.id===U.recSingerSongId && ctx.slot.id===U.recSingerSlotId && ctx.section===U.recSingerSection && ["solo","unison"].includes(U.recSingerFilter) ? U.recSingerFilter : "";
}
function recordingSingerFilterHTML(so) { return recordingSectionControlsHTML(so); }
function updateRecordingAssignmentIndicator() {
  const indicator = app.querySelector('[data-recording-current]'), scroll = app.querySelector('#app > .scroll');
  if (!indicator || !scroll) return;
  const edge = scroll.getBoundingClientRect().top;
  const rows = scroll.querySelectorAll('[data-recording-kind]');
  const active = [...rows].find(row => row.getBoundingClientRect().bottom > edge + 1);
  const label = active?.querySelector('[data-recording-cue]');
  const show = !!active && (!label || label.getBoundingClientRect().bottom <= edge);
  indicator.hidden = !show;
  if (show) {
    if (indicator.textContent !== active.dataset.recordingText) indicator.textContent = active.dataset.recordingText;
    if (indicator.dataset.recordingCurrent !== active.dataset.recordingKind) indicator.dataset.recordingCurrent = active.dataset.recordingKind;
  }
}
let recordingAssignmentIndicatorFrame = 0;
function queueRecordingAssignmentIndicator() {
  if (recordingAssignmentIndicatorFrame) return;
  recordingAssignmentIndicatorFrame = requestAnimationFrame(() => { recordingAssignmentIndicatorFrame = 0;updateRecordingAssignmentIndicator(); });
}
function labelHTML(so, i) {
  const t = labelOf(so, i);
  if (!t) return "";
  const predicted = S.recMode && recordingAssignmentHintText(so.lines[i]?.recAssignmentHint);
  if (predicted) return h(t.slice(0,t.length-predicted.length)) + recordingAssignmentBadge(so,i);
  const m = /^([\s\S]*?)[\s　]*((?:ハモ|コーラス|Cho)[\s\S]*)$/.exec(t);
  if (!m) return h(t);
  return `${h(m[1])}${m[1] ? "<br>" : ""}<b class="hamomk">${h(m[2])}</b>`;
}

function labelOf(so, i) {
  const l = so.lines[i] || {};
  if (!S.recMode && typeof AbsenceChanges !== 'undefined' && AbsenceChanges.heading(l)) return "";
  if (S.recMode) {
    const b = barsOf(so)[i];
    const position = (l.sec ? l.sec + " " : "") + (S.recBars && b != null ? b : "");
    const assignment = l.labelRaw || l.label || (so.recSession?.id && Array.isArray(l.parts) && typeof partsOf === "function"
      ? partsOf(so,i).map(id=>String(member(id)?.name||"").split("（")[0]).filter(Boolean).join("・") : "");
    const extra = l.extraRaw && !assignment.includes(l.extraRaw) ? " " + l.extraRaw : "";
    const predicted = typeof recordingAssignmentHintText === "function" ? recordingAssignmentHintText(l.recAssignmentHint) : "";
    return position + (predicted ? "　" + predicted : (assignment ? " " + assignment : "") + extra);
  }
  // 続きの行（結合セルの2行目以降）は、元と同じで名前を出さない。
  // ここで名前を出すと、ひとまとまりの歌割が行ごとに分かれて見える。
  if (l.cont) {
    // If a size cut hides the start of a merged assignment, its first visible
    // continuation still needs a performer label without changing source rows.
    for (let k = i - 1; k >= 0 && !so.lines[k].gap; k--) {
      if (!so.lines[k].cut) return l.label || "";
      if (!so.lines[k].cont) break;
    }
    return assignmentIsAll(so,"lines",i) ? "全" : names(partsOf(so,i)) || l.label || "";
  }
  if (assignmentIsAll(so,"lines",i)) return "全";
  if (/^(?:全|zenn\b)/i.test(l.labelRaw || l.raw || l.label || '')) return l.labelRaw || l.raw || l.label;
  if (subOf(so.id, i)) {
    const sp = splitAssign(so, i);
    return (names(sp.main) || "—") + (sp.extra.length ? "　ハモ " + names(sp.extra) : "");
  }
  return l.label || "";
}

// 赤＝まだ決まっていない、黄＝変更済み
function lineStatus(so, i) {
  if (VIEW() && !memberCanReviewAssignments(so.showId)) return "";
  if (VIEW() && typeof AbsenceChanges !== "undefined") return AbsenceChanges.line(so,i,memberAbsenceContext(so))?.status === "changed" ? "changed" : "";
  const l = so.lines[i] || {};
  if (typeof AbsenceChanges !== 'undefined' && AbsenceChanges.heading(l)) return "";
  if (l.gap || l.cut) return "";                            // カット（グレー）の行は歌わないので触らない
  if (assignmentIsAll(so,"lines",i)) return "changed";
  if (/^(?:全|zenn\b)/i.test(l.labelRaw || l.label || "")) return "";   // 「全」は見れば分かるので触らない
  // 歌割が書かれていない行（カットした所など）は触らない
  if (!(l.parts || []).length && !(l.labelRaw || l.label)) return "";
  const sub = subOf(so.id, i);
  if (sub && (new Set(sub).size !== new Set(l.parts || []).size || sub.some(id=>!(l.parts || []).includes(id)))) return "changed";
  const ab = absentIds();
  if (!ab.length) return "";
  if (blockOf(so, i)) return "";   // A/B の行は「全」と同じ。ブロックの中身の方を直す。
  return (l.parts || []).some((p) => ab.includes(p)) ? "need" : "";
}
// ブロックの状態
function blockStatus(so, b) {
  if (VIEW() && !memberCanReviewAssignments(so.showId)) return "";
  if (VIEW() && typeof AbsenceChanges !== "undefined") return AbsenceChanges.block(so,b,memberAbsenceContext(so))?.status === "changed" ? "changed" : "";
  const ab = absentIds();
  const sub = gsubOf(so.id, b), original = so.blocks?.[b] || [];
  if (assignmentIsAll(so,"blocks",b)) return "changed";
  if (sub && (new Set(sub).size !== new Set(original).size || sub.some(id=>!original.includes(id)))) return "changed";
  if (!ab.length) return "";
  return ((so.blocks && so.blocks[b]) || []).some((p) => ab.includes(p)) ? "need" : "";
}
const blocksOf = (so) => Object.keys((so && so.blocks) || {});
// その歌割をいつ取り込んだか。古いデータは xlsAt しか持っていない。
const impOf = (so) => (so && (so.impAt || so.xlsAt)) || 0;
const impLabel = (t) => t ? new Date(t).toLocaleDateString("ja-JP", { month: "numeric", day: "numeric" }) : "";
// 同じ曲名で、もっと新しく取り込んだものが他の公演にあるか
function staleBy(so) {
  const mine = impOf(so);
  if (!mine) return 0;
  let newest = 0;
  S.songs.forEach((x) => {
    if (x.id === so.id || x.title !== so.title) return;
    const t = impOf(x);
    if (t > newest) newest = t;
  });
  return newest > mine ? newest : 0;
}
// A / B などのブロックの中身を、歌詞の上に細く出す
function sectionBlocks(so) {
  return blocksOf(so).filter(b => /^(?:[A-Z]|[1-9]\d?)(?:班|組|チーム|グループ)?$/i.test(b.normalize('NFKC').trim()));
}
function blockBar(so) {
  const bs = sectionBlocks(so);
  if (!bs.length) return "";
  return `<div class="blk">${bs.map((b) => {
    const st = blockStatus(so, b);
    const col = st === "need" ? "var(--bad)" : st === "changed" ? "#F0B23C" : "var(--dim)";
    return `<button class="blkc" ${VIEW() ? "" : `data-act="assignblock" data-id="${so.id}" data-b="${h(b)}"`}
      style="color:${col}"><b style="color:${st ? col : "var(--text)"}">${h(b)}</b> ${h((assignmentIsAll(so,"blocks",b) ? "全" : names(blockParts(so, b))) || "—")}</button>`;
  }).join("")}</div>`;
}
// 2人以上の行から欠席者を抜く。ソロと全員欠席の行は赤のまま残す。
function autoSubs(songs = SONGS(), showId = S.showId, persist = true) {
  const ab = absentIds(showId);
  if (!ab.length) return 0;
  let n = 0;
  songs.forEach((so) => {
    const k = showId + "|" + so.id;
    // まずブロックの中身から欠席者を抜く
    blocksOf(so).forEach((b) => {
      const g = S.gsubs[k];
      if (g && g[b]) return;
      const cur = so.blocks[b] || [];
      if (!cur.some((p) => ab.includes(p))) return;
      const rest = cur.filter((p) => !ab.includes(p));
      if (!rest.length) return;                // 全員抜けたら赤のまま
      S.gsubs[k] = S.gsubs[k] || {};
      S.gsubs[k][b] = rest;
      n++;
    });
    so.lines.forEach((l, i) => {
      if (l.gap || l.cut || !l.parts || !l.parts.length || typeof AbsenceChanges !== 'undefined' && AbsenceChanges.heading(l)) return;
      if (/^(?:全|zenn\b)/i.test(l.labelRaw || l.label || "")) return;   // 「全」は触らない
      if (blockOf(so, i)) return;              // ブロックの行はブロック側で扱う
      if (S.subs[k] && S.subs[k][i]) return;
      if (!l.parts.some((p) => ab.includes(p))) return;
      const rest = l.parts.filter((p) => !ab.includes(p));
      if (l.parts.length > 1 && rest.length) {
        S.subs[k] = S.subs[k] || {};
        S.subs[k][i] = rest;
        n++;
      }
    });
  });
  if (n && persist) save();
  return n;
}
// Reconcile newly received/imported songs against their own show's absence list.
// Cache identities, not a whole-library serialization, and never reset manual edits.
function reconcileNewAbsenceSongs() {
  if (VIEW() || preview || !recordingInboxCanWrite()) return 0;
  const shows = (S.shows || []).filter(sw => sw.absent?.length);
  if (!shows.length) return 0;
  const all = reconcileNewAbsenceSongs.cache ||= new WeakMap();
  let seen = all.get(S);if (!seen) { seen = new WeakMap();all.set(S,seen); }
  let count = 0;
  for (const sw of shows) {
    const signature = sw.absent.join("|");
    const fresh = (S.songs || []).filter(so => {
      if (so.showId !== sw.id) return false;
      const old = seen.get(so);
      if (old?.lines === so.lines && old?.blocks === so.blocks && old.absent === signature) return false;
      seen.set(so,{lines:so.lines,blocks:so.blocks,absent:signature});return true;
    });
    count += autoSubs(fresh,sw.id,false);
  }
  return count;
}
// 一度決めた振り分けは覚えておく。曲名・グループ・欠席の顔ぶれが同じなら次も使う。
const libKey = (so) => `${sigOf(so)}|${so.groupId}|${absentIds().slice().sort().join(",")}`;
function rememberSub(so, i, ids, all=false) {
  const l = so.lines[i] || {};
  const k = libKey(so);
  const e = S.subLib[k] && S.subLib[k].lines ? S.subLib[k] : { lines: {} };
  e.lines[i] = { t: l.t || "", from: (l.parts || []).join(","), to: ids.slice(),...(all?{all:true}:{}) };
  e.showId = S.showId;
  e.name = showName();
  e.at = Date.now();
  S.subLib[k] = e;
}
// 覚えている振り分けを当てはめる。歌詞と元の歌割が一致する行だけ。
function applyLib() {
  if (!absentIds().length) return { n: 0, from: "" };
  let n = 0, from = "", at = 0;
  SONGS().forEach((so) => {
    const box = S.subLib[libKey(so)];
    if (!box) return;
    const lib = box.lines || box;
    if (box.showId === S.showId) return;      // 同じ公演のものは引き継ぎではない
    if ((box.at || 0) > at) { at = box.at || 0; from = box.name || ""; }
    const k = subKey(so.id);
    Object.keys(lib).forEach((i) => {
      const e = lib[i], l = so.lines[i];
      if (!l || l.t !== e.t || (l.parts || []).join(",") !== e.from) return;
      if (S.subsMan[k] && S.subsMan[k][i]) return;
      S.subs[k] = S.subs[k] || {};
      S.subs[k][i] = e.all===true ? allAssignmentParts(so) : e.to.slice();
      if(e.all===true)recordAssignmentChange(so,"lines",Number(i),S.subs[k][i],true);
      S.subsMan[k] = S.subsMan[k] || {};
      S.subsMan[k][i] = 1;
      n++;
    });
  });
  return { n, from };
}
let libFrom = "";

// 欠席が変わった時に組み直す。自分で決めた分は、まだ必要なときだけ残す。
function rebuildSubs() {
  const ab = absentIds();
  SONGS().forEach((so) => {
    const k = subKey(so.id);
    const allLines=so.lines.flatMap((_,i)=>assignmentIsAll(so,'lines',i)?[i]:[]),allBlocks=blocksOf(so).filter(b=>assignmentIsAll(so,'blocks',b));
    for(const i of allLines){S.subs[k][i]=allAssignmentParts(so);recordAssignmentChange(so,'lines',i,S.subs[k][i],true);}
    for(const b of allBlocks){S.gsubs[k][b]=allAssignmentParts(so);recordAssignmentChange(so,'blocks',b,S.gsubs[k][b],true);}
    // ブロックは自動で作り直すので、いったん全部捨てる
    if (S.gsubs[k]) {
      Object.keys(S.gsubs[k]).forEach((b) => {
        if (allBlocks.includes(b)) return;
        const cur = (so.blocks && so.blocks[b]) || [];
        if (!ab.length || !cur.some((p) => ab.includes(p))) delete S.gsubs[k][b];
      });
      if (!Object.keys(S.gsubs[k]).length) delete S.gsubs[k];
    }
    const m = S.subs[k];
    if (!m) return;
    Object.keys(m).forEach((i) => {
      if (allLines.includes(Number(i))) return;
      const l = so.lines[i] || {};
      const still = ab.length && (l.parts || []).some((p) => ab.includes(p));
      const manual = S.subsMan[k] && S.subsMan[k][i];
      if (!still || !manual) {
        delete m[i];
        if (S.subsMan[k]) delete S.subsMan[k][i];
      }
    });
    if (!Object.keys(m).length) delete S.subs[k];
    if (S.subsMan[k] && !Object.keys(S.subsMan[k]).length) delete S.subsMan[k];
  });
  autoSubs();
  libFrom = applyLib().from;
}

// 同じ歌割が続く行のまとまりを返す
function runAt(so, i) {
  const st = lineStatus(so, i);
  if (!st) return [i];
  const sig = (j) => ((so.lines[j] || {}).parts || []).join(",") + "|" + lineStatus(so, j);
  const base = sig(i);
  const idx = [i];
  for (let j = i - 1; j >= 0 && sig(j) === base; j--) idx.unshift(j);
  for (let j = i + 1; j < so.lines.length && sig(j) === base; j++) idx.push(j);
  return idx;
}

const needCount = () => SONGS().reduce((a, so) => a
  + so.lines.filter((l, i) => lineStatus(so, i) === "need" && !blockOf(so, i)).length
  + blocksOf(so).filter((b) => blockStatus(so, b) === "need").length, 0);
const changedCount = () => SONGS().reduce((a, so) => a
  + so.lines.filter((l, i) => lineStatus(so, i) === "changed" && !blockOf(so, i)).length
  + blocksOf(so).filter((b) => blockStatus(so, b) === "changed").length, 0);

// 録音と救出用の原本は自動削除しない。
const REC_DAYS = 30;
function purgeRecs() {
  // A date or quota cannot authorize deletion of an original recording.
  return 0;
}

/* ---- ゴミ箱（本人が確認するまで原本保持） ---- */
const TRASH_DAYS = 30;
const trashClips = () => {
  const out = [];
  (S.trash || []).forEach((t) => (t.clips || []).forEach((k) => out.push(k)));
  return out;
};
function purgeTrash() {
  // Retain original notes, songs and clip references until explicit review.
  return;
}
// 消す前に、戻せるように控えておく
function toTrash(kind, label, songs, shows) {
  const sids = songs.map((x) => x.id);
  const shids = (shows || []).map((x) => x.id);
  const pick = (obj) => {
    const o = {};
    Object.keys(obj || {}).forEach((k) => {
      const p = k.split("|");
      if (sids.includes(p[1]) || shids.includes(p[0])) o[k] = obj[k];
    });
    return o;
  };
  const clips = [];
  songs.forEach((x) => { if (x.xls) clips.push("xls:" + x.id); });
  const recs = pick(S.recs);
  Object.keys(recs).forEach((k) => clips.push(k));
  S.trash.unshift({
    id: uid(), at: Date.now(), kind, label,
    songs: JSON.parse(JSON.stringify(songs)),
    shows: JSON.parse(JSON.stringify(shows || [])),
    notes: JSON.parse(JSON.stringify(S.notes.filter((n) => sids.includes(n.songId) || shids.includes(n.showId)))),
    memos: pick(S.memos), staffMemos: pick(S.staffMemos), draws: pick(S.draws), subs: pick(S.subs),
    subsMan: pick(S.subsMan), gsubs: pick(S.gsubs), recs,
    clips,
  });
  if (S.trash.length > 200) S.trash.pop();
}
function fromTrash(tid) {
  const t = (S.trash || []).find((x) => x.id === tid);
  if (!t) return;
  (t.shows || []).forEach((sw) => { if (!S.shows.some((x) => x.id === sw.id)) S.shows.push(sw); });
  (t.songs || []).forEach((so) => {
    if (t.kind === "rec") { if (!S.rsongs.some((x) => x.id === so.id)) S.rsongs.push(so); }
    else if (!S.songs.some((x) => x.id === so.id)) S.songs.push(so);
  });
  (t.notes || []).forEach((n) => { if (!S.notes.some((x) => x.id === n.id)) S.notes.push(n); });
  ["memos", "staffMemos", "draws", "subs", "subsMan", "gsubs", "recs"].forEach((k) => {
    Object.keys(t[k] || {}).forEach((kk) => { S[k][kk] = t[k][kk]; });
  });
  S.trash = S.trash.filter((x) => x.id !== tid);
  save(); schedulePush();
}
function dropTrash(tid) {
  const t = (S.trash || []).find((x) => x.id === tid);
  if (!t) return;
  (t.clips || []).forEach((k) => delClip(k));
  S.trash = S.trash.filter((x) => x.id !== tid);
  save();
}

// 同じ曲のテイクは、新しいものから順に並べる
function orderTakes() {
  const key = (x) => x.showId + "|" + x.groupId + "|" + x.title;
  const groups = {};
  S.songs.forEach((x, i) => { const k = key(x); (groups[k] = groups[k] || []).push(i); });
  let moved = false;
  Object.keys(groups).forEach((k) => {
    const pos = groups[k];
    if (pos.length < 2) return;
    const items = pos.map((i) => S.songs[i]);
    const sorted = items.slice().sort((a, b) => Number(b.take || 1) - Number(a.take || 1));
    if (sorted.some((x, i) => x !== items[i])) moved = true;
    pos.forEach((i, n) => { S.songs[i] = sorted[n]; });
  });
  return moved;
}

// 曲や公演を消したときに残る、行き場のないデータを片付ける
function sweep() {
  // Missing IDs may mean a partial device/recovery source, not unwanted data.
  // Soft-deleted material is already captured by toTrash; restoration dedupes IDs.
  return;
}

const covers = (n, i) => i >= n.lineIdx && i <= (n.lineEnd != null ? n.lineEnd : n.lineIdx);
// 同じ曲の同じ行に、過去の公演でも指摘があったか
// 前回の指摘。1つ前（同じ公演で複製した元、なければ前の公演の同じ曲）だけを見る。
// それより前まで遡ると、公演を重ねるたびに同じ指摘が何回も積み上がってしまう。
// Read-only projection. n.at is an audio offset, not a check date.
function lastFeedback(so, notes = NOTES()) {
  if (!so || S.recMode) return [];
  const title = x => String(x.title || '').normalize('NFKC').toLowerCase().trim()
    .replace(/^(?:共通\s*)?(?:m|en)\s*\d+(?:\s*\([xy]\))?[\s.、:・-]*/,'').replace(/\s+/g,'');
  const stamp = n => Number.isFinite(+n.ts) && +n.ts > 0 ? +n.ts : 0;
  const bySong = new Map();
  let cutoff = Infinity;
  const copied = new Set();
  for (const n of notes) {
    // A copy is not a new check. Do not also show its original as previous feedback.
    if (n.copiedFromNoteId) {
      if (n.songId===so.id) copied.add(n.copiedFromNoteId);
      continue;
    }
    if (n.songId === so.id) {
      if (stamp(n)) cutoff = Math.min(cutoff,stamp(n));
      continue;
    }
    if (n.tags?.includes('good')) continue;
    if (!bySong.has(n.songId)) bySong.set(n.songId,[]);
    bySong.get(n.songId).push(n);
  }
  const shows = new Map(S.shows.map(sw=>[sw.id,sw]));
  const key = title(so);
  let best,rank = -1;
  for (const x of S.songs) {
    const rows = bySong.get(x.id);
    if (!rows || x.groupId !== so.groupId || !x.lines?.length) continue;
    const direct = so.from === x.id;
    if (!direct && (!key || title(x)!==key)) continue;
    if (x.showId===so.showId && !direct && Number(x.take||1)>Number(so.take||1)) continue;
    if (x.from===so.id) continue;
    const valid = rows.filter(n=>!n.showId || n.showId===x.showId);
    if (!valid.length) continue;
    const ts = valid.reduce((a,n)=>Math.max(a,stamp(n)),0);
    const order = ts || Number(shows.get(x.showId)?.ts || 0);
    if (order && order>=cutoff && !direct) continue;
    if (!ts && !direct && !order) continue;
    if (!ts && !direct && order>=Number(shows.get(so.showId)?.ts||0)) continue;
    if (order<rank || (order===rank && !direct)) continue;
    best = {x,valid}; rank = order;
  }
  if (!best) return [];
  const {x,valid} = best;
  const index = lines => {
    const map=new Map();
    lines.forEach((l,i)=>{if(l.t && !l.gap) {
      if(!map.has(l.t)) map.set(l.t,[]);
      map.get(l.t).push(i);
    }});
    return map;
  };
  const before=index(x.lines), now=index(so.lines);
  const singers=(song,i)=>{
    const ids=partsOf(song,i);
    const l=song.lines[i];
    return JSON.stringify([ids.length ? [...ids].sort() : l.label || l.labelRaw || l.raw || '',l.extraRaw || '']);
  };
  const target=i=>{
    const line=x.lines[i];
    if(!line || line.cut || !line.t) return -1;
    const a=before.get(line.t), b=now.get(line.t);
    if(!a || a.length!==b?.length) return -1;
    const j=b[a.indexOf(i)];
    if(so.lines[j]?.cut || singers(x,i)!==singers(so,j)) return -1;
    return j;
  };
  return valid.flatMap(n=>{
    if (copied.has(n.id)) return [];
    const j=target(n.lineIdx), end=n.lineEnd ?? n.lineIdx;
    if(j<0 || !Number.isInteger(end) || end>=x.lines.length || end<n.lineIdx) return [];
    for(let i=n.lineIdx+1;i<=end;i++) if(target(i)!==j+i-n.lineIdx) return [];
    const d=stamp(n)>100000000000 ? new Date(stamp(n)+32400000) : null;
    const date=d && Number.isFinite(+d) ? (d.getUTCMonth()+1)+'/'+d.getUTCDate() : '';
    return [{...n,tags:n.tags||[],lineIdx:j,lineEnd:n.lineEnd==null?null:j+end-n.lineIdx,previousDate:date}];
  });
}

function pastHits(songId,lineIdx) {
  const ns=lastFeedback(S.songs.find(x=>x.id===songId)).filter(n=>n.lineIdx===lineIdx);
  return {count:ns.length?1:0,notes:ns};
}
const memoKey = (songId) => S.showId + "|" + songId;
const songMemo = (songId, showId = S.showId) => (S.memos || {})[showId + "|" + songId] || "";
// Staff notes live outside songs and public notes so delivery/export cannot include them.
function staffMemoCard(so) {
  if (!so || VIEW() || S.recMode) return "";
  const value = (S.staffMemos || {})[memoKey(so.id)] || "";
  return `<div class="card" style="margin:12px 12px 0">
    <label for="staffmemo" style="display:block;font-size:12px;font-weight:600;margin-bottom:6px">スタッフ用メモ</label>
    <p id="staffmemo-help" class="note" style="margin-bottom:8px">メンバーには配信されません。</p>
    <textarea class="field" id="staffmemo" aria-describedby="staffmemo-help" rows="3" placeholder="スタッフへの連絡・確認事項" style="resize:vertical">${h(value)}</textarea>
  </div>`;
}
function noteInArrangement(n) {
  const lines = S.songs.find(so => so.id === n.songId)?.lines;
  if (!lines || !Number.isInteger(n.lineIdx) || !lines[n.lineIdx]) return true;
  const end = n.from == null && Number.isInteger(n.lineEnd) ? Math.max(n.lineIdx, Math.min(n.lineEnd, lines.length - 1)) : n.lineIdx;
  return lines.slice(n.lineIdx, end + 1).some(line => !line.cut);
}
const shownNotes = () => (U.allShows ? NOTES() : NOTES().filter((n) => n.showId === S.showId)).filter(noteInArrangement);
let pushTimer = null, pushState = "", publishIssues = [];
let undoStack = [];
let readTimer = null;
function pushUndo(songId, notesOnly = false, includeSongOrder = false) {
  const snap = { notes: S.notes };
  if (includeSongOrder) snap.songOrder = S.songs.map(song => song.id);
  if (!notesOnly) Object.assign(snap, { rsongs: S.rsongs, plan: S.plan,
    shows: S.shows, folders: S.folders, folderOrder: S.folderOrder,
    performanceFolderOrders: S.performanceFolderOrders || {}, recordingDateFolderOrders: S.recordingDateFolderOrders || {}, recordingFolders: S.recordingFolders || [] });
  // 歌割を差し替える時だけ、その1曲と代役も控える。
  // 全曲を毎回控えるとメモリを食うので、必要な時に限る。
  if (songId) {
    const so = S.songs.find((x) => x.id === songId);
    if (so) snap.song = so;
    snap.subs = S.subs; snap.subsMan = S.subsMan; snap.assignmentEdits = S.assignmentEdits || {};
  }
  undoStack.push(JSON.stringify(snap));
  if (undoStack.length > 40) undoStack.shift();
}
let saveErr = false;
let previewLoading = false, recordingStartPending = false, recordingFinalizePending = false, pitchStartPending = false;
let preview = null;                    // メンバーの見え方を確認中は、手元に保存しない
let memberLinkTransition = null;
function incomingMemberSource() {
  try {
    const match = location.hash.match(/^#g=(.+)$/);
    if (!match) return "";
    const text = new TextDecoder().decode(b64d(match[1]));
    return latestRaw(text.startsWith("{") ? JSON.parse(text).src || "" : text);
  } catch (_) { return ""; }
}
// An explicit member link can still read its own publication if the editor
// store is unavailable. The editor's write gate stays closed in this session.
function saveMemberCache() {
  clearTimeout(memberCacheTimer);
  memberCacheTimer = null;
  // visibilitychange and pagehide often fire together. Retry failed writes
  // on the next flush, but never compress an unchanged library twice.
  if (!memberReaderActive() || !memberCacheDirty || !isolatedMemberSession.save(S)) return;
  memberCacheDirty = false;
  if (!rememberMemberHome) return;
  // Only an originally empty editor store may use this source for a home-screen launch.
  // Persist the link without its passphrase, after a successful member cache save.
  try { localStorage.setItem(memberHomeKey, '#g=' + b64e(new TextEncoder().encode(JSON.stringify({src:S.linkSrc})))); }
  catch (_) { /* The link still works in memory. */ }
}
function rememberedMemberHome() {
  try {
    if (localStorage.getItem(KEY) !== null || Object.keys(localStorage).some(key => key.startsWith(KEY + ':broken:'))) return null;
    const entry = MemberLinkSession.parse(localStorage.getItem(memberHomeKey));
    const canonical = entry?.src && gistRawSource(entry.src);
    return canonical && !entry.key && canonical.url === entry.src && !new URL(entry.src).search ? entry : null;
  } catch (_) { return null; }
}
function beginMemberSession(entry, home = rememberMemberHome, requireCache = false) {
  if (memberReaderActive()) saveMemberCache();
  let storage;
  try { storage = window.localStorage; } catch (_) { /* Memory-only browser. */ }
  const link = {...entry, src:latestRaw(entry.src)};
  const session = MemberLinkSession.open(link, {...S0,deviceId:uid()+uid()}, storage, {pack:packState,unpack:unpackState});
  if (requireCache && !session.state.songs.length) return false;
  isolatedMemberSession = session;
  memberCacheDirty = false;
  rememberMemberHome = home;
  startupOriginalSnapshotRaw = null;
  const viewer = isolatedMemberSession.state;
  S = viewer;
  startupPhase = 'member';
  startupRecoveryNetworkHold = true;
  memberLinkTransition = link.src && !viewer.songs.length ? {src:link.src, error:""} : null;
  askedKey = false; syncBackoff = 0;
  Object.assign(U, {view:"summary", mode:"member", allShows:false, songIdx:0, memberShowChosen:false,
    memberName:"", memberScope:"", sumOpen:"", menu:null, sheet:null, picker:false, overview:false,
    summaryReturn:null, lyricTarget:null, showFilter:""});
  if (viewer.songs.length) restoreViewSelection(viewer.showId, true);
  restoreViewerMember();
  recordingInboxOwnerUI();
  return true;
}
async function receiveMemberEntry() {
  const state = S;
  if (memberLinkTransition) memberLinkTransition.error = "";
  if (state.linkSrc) keepLinkInURL();
  render(true);
  if (!state.linkSrc) return false;
  await syncSetlist(false);
  if (state !== S || memberLinkTransition) return false;
  if (U.view === "live" && !U.memberShowChosen) { U.view = "summary"; U.mode = "member"; render(true); }
  return true;
}
// A blocked IndexedDB upgrade in an embedded browser need not delay the
// read-only link. A late database read has no authority to replace the session.
async function memberStartupRead(read) {
  let timer;
  try {
    return await Promise.race([read, new Promise((_,reject) => {
      timer=setTimeout(() => reject(new Error("member-storage-timeout")), 1500);
    })]);
  } finally { clearTimeout(timer); }
}
function memberLinkScreen() {
  if (typeof memberReaderActive === 'function' && memberReaderActive() && !S.linkSrc) {
    return '<div class="hd"><b>指摘</b></div><p class="card" data-member-link-invalid role="alert">メンバー用リンクを読み取れませんでした。共有されたリンクを開き直してください。</p>';
  }
  if (preview || S.groups.some(g => g.gistId)) return "";
  const source = incomingMemberSource();
  if (!source) { memberLinkTransition = null; return ""; }
  const cached = latestRaw((group() || {}).src || S.linkSrc || S.src);
  if (source !== cached && !memberLinkTransition || memberLinkTransition && memberLinkTransition.src !== source) memberLinkTransition = {src:source, error:""};
  if (!memberLinkTransition) return "";
  const error = memberLinkTransition.error;
  return '<div class="hd"><b>指摘</b></div><div class="card" data-member-link-loading role="status" aria-live="polite" style="margin:24px 12px">'
    + (error ? '<p>'+h(error)+'</p><button class="primary" data-act="member-link-retry">もう一度読み込む</button>'
      + (/合言葉/.test(error) ? '<button class="chip" data-act="askkey">合言葉を入れる</button>' : '')
      : '<p style="display:flex;align-items:center;gap:10px"><span class="operation-progress-spinner" aria-hidden="true"></span>メンバー画面を読み込み中…</p>') + '</div>';
}

// 同じ曲を公演の数だけ持つと、歌詞が丸ごと複製されて保存領域を食い潰す。
// 保存する時だけ歌詞を1か所にまとめ、読み込む時に配り直す。
// （曲ごとに別の複製を渡すので、片方を直してももう片方は変わらない）
function packState(src) {
  const c = Object.assign({}, src);
  const lib = [], seen = new Map();
  c.songs = (src.songs || []).map((x) => {
    const y = Object.assign({}, x);
    const k = JSON.stringify(x.lines || []);
    let key = k.length;
    for (let j=0;j<k.length;j+=Math.max(1,k.length>>>6)) key=Math.imul(key^k.charCodeAt(j),16777619);
    const bucket=seen.get(key);
    let i = bucket?.find(index => lib[index]===x.lines || JSON.stringify(lib[index])===k);
    if (i == null) {
      i = lib.length; lib.push(x.lines || []);
      if (bucket) bucket.push(i); else seen.set(key,[i]);
    }
    delete y.lines; y.L = i;
    return y;
  });
  c.songLib = lib;
  return c;
}
function unpackState(o) {
  if (!o || !Array.isArray(o.songLib)) return o;
  // Only an exclusively owned JSON.parse result can donate its first copy.
  // Subsequent shows always receive independent, deep copies.
  const owned = arguments[1] === true ? new Set() : null;
  const lib = o.songLib;
  o.songs = (o.songs || []).map((x) => {
    const y = Object.assign({}, x);
    if (y.L != null) {
      const rows = lib[y.L] || [];
      if (owned && !owned.has(y.L)) { owned.add(y.L); y.lines = rows; }
      else y.lines = JSON.parse(JSON.stringify(rows));
      delete y.L;
    }
    if (!Array.isArray(y.lines)) y.lines = [];
    return y;
  });
  delete o.songLib;
  return o;
}

// 保存に失敗したら、まず自分で空きを作ってから もう一度試す。
// 消すのは「読めなくなった取り残し」だけ。中身が残っているものは勝手に消さない。
function freeSpace() {
  // Unreadable/recording-only originals may be the only recovery source.
  return 0;
}
// 保存はIndexedDBへ。書き込みは非同期なので、呼ばれた直後の分をまとめて書く。
// 交互に2か所へ書き、片方が途中で切れても もう片方が残るようにする。
let idbOK = false;                 // IndexedDBが使えるか（起動時に判定）
let saveTimer = null, saveSeq = 0, saving = false, savePend = null, saveDirty = false, stateRevision = 0;
async function flushSave() {
  if (!recordingInboxCanWrite()) { saveErr = true; return false; }
  if (saving) return;
  if (saveDirty) {
    // 連続操作をまとめてから直列化する。閲覧プレビュー中は元の編集データを保存する。
    savePend = JSON.stringify(packState(preview ? JSON.parse(preview) : S));
    saveDirty = false;
  }
  if (savePend == null) return;
  saving = true;
  const txt = savePend; savePend = null;
  try {
    saveSeq++;
    await idbPut("state:" + (saveSeq % 2), { at: Date.now(), seq: saveSeq, txt });
    saveErr = false;
  } catch (e) {
    // IndexedDBが使えない端末では、今まで通りlocalStorageに置く
    try { recordingInboxStorageSet(KEY, txt); saveErr = false; }
    catch (e2) {
      if (freeSpace()) { try { recordingInboxStorageSet(KEY, txt); saveErr = false; } catch (e3) { saveErr = true; } }
      else saveErr = true;
    }
  }
  saving = false;
  if (saveDirty || savePend != null) await flushSave();
}
function save() {
  if (typeof memberReaderActive === 'function' && memberReaderActive()) {
    stateRevision++;
    memberCacheDirty = true;
    clearTimeout(memberCacheTimer);
    memberCacheTimer = setTimeout(saveMemberCache, 120);
    return;
  }
  if (!recordingInboxCanWrite()) { saveErr = true; return false; }
  if (preview) return;
  if (typeof reconcileNewAbsenceSongs === "function") reconcileNewAbsenceSongs();
  stateRevision++;
  if (!booted) touched = true;      // 起動の読み込みより先に触った
  if (!idbOK) {                    // IndexedDBが使えない時だけ、今まで通り
    const txt = JSON.stringify(packState(S));
    try { recordingInboxStorageSet(KEY, txt); saveErr = false; return; }
    catch (e) { /* 空きを作って もう一度 */ }
    if (freeSpace()) {
      try { recordingInboxStorageSet(KEY, txt); saveErr = false; return; }
      catch (e) { /* それでも足りない */ }
    }
    saveErr = true;
    return;
  }
  saveDirty = true;
  saveErr = false;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 120);
}
// 画面を閉じる時など、待たずに書き切る
async function saveNow() {
  if (typeof memberReaderActive === 'function' && memberReaderActive()) { saveMemberCache(); return; }
  clearTimeout(saveTimer);
  // 復元直後の再読み込みは、進行中の書き込みと後続分の完了を待つ。
  while (saving) await new Promise(resolve => setTimeout(resolve, 10));
  return flushSave();
}

const REC_SHOW = "rec";
const SONGS = () => (S.recMode
  ? S.rsongs.slice()
  : S.songs.filter((x) => x.showId === S.showId));
// 同じ曲に複数テイクがあれば、テイク1にも番号を出す。
// 1本しかない曲には付けない（全曲に「テイク1」が並ぶと読みにくいため）。
// RECでは既存のテイク情報を保持し、番号の表示と操作は出さない。
// ライブでは、同じ曲に複数テイクがある時だけ出す。
const takeLabel = (x) => {
  if (!x) return "";
  if (S.recMode) return "";
  const n = Number(x.take || 1);
  if (n > 1) return `テイク${n}`;
  const same = (S.songs || []).filter((y) => y && y.title === x.title
    && y.showId === x.showId && y.groupId === x.groupId);
  return same.length > 1 ? `テイク${n}` : "";
};
const songName = (x) => x ? ((takeLabel(x) ? takeLabel(x) + "　" : "") + x.title) : "";
function ancestorsOf(so) {
  const out = []; let cur = so;
  while (cur && cur.from) {
    const p = S.songs.find((x) => x.id === cur.from);
    if (!p || out.includes(p.id)) break;
    out.push(p.id); cur = p;
  }
  return out;
}
// 前の回：同じ公演で複製した元 → なければ前の公演の同じ曲
function prevSongOf(so) {
  if (!so) return null;
  if (so.from) { const p = S.songs.find((x) => x.id === so.from); if (p) return p; }
  const pid = prevShowId();
  if (!pid) return null;
  // 前の公演にテイクが複数あれば、いちばん新しいテイク（最後に録った／直した方）を前回とみなす
  const same = S.songs.filter((x) => x.showId === pid && sigOf(x) === sigOf(so) && x.groupId === so.groupId);
  return same.length ? same.reduce((a, b) => (Number(b.take || 1) > Number(a.take || 1) ? b : a)) : null;
}
// この曲をもう1回ぶん複製する（歌割りだけ引き継ぎ、記録は空）
const nextTake = (so) => {
  if (!so) return 2;
  if (S.recMode) return Number(so.take || 1) + 1;          // レコーディングは曲ごとの通し番号
  const same = S.songs.filter((x) => x.showId === so.showId && x.title === so.title && x.groupId === so.groupId);
  return same.reduce((max, x) => {
    const n = Number(x.take);
    return Number.isSafeInteger(n) && n > max ? n : max;
  }, 1) + 1;
};

// EN1、EN2…は本編の後。全角・小文字・番号前の空白も同じ表記として扱う。
function compareSongTitles(a, b) {
  const key = title => String(title || "").normalize("NFKC").trim()
    .replace(/^(M|EN)\s*(\d+)/i, (_, prefix, number) => prefix.toUpperCase() + number);
  const ak = key(a), bk = key(b);
  return Number(/^EN\d/.test(ak)) - Number(/^EN\d/.test(bk))
    || ak.localeCompare(bk, "ja", { numeric: true });
}

// この公演の曲を曲名順に並べ替える（数字は数として扱い、アンコールは最後）
function sortSongsByTitle() {
  const cur = SONGS();
  if (cur.length < 2) return;
  const sorted = cur.slice().sort((a, b) =>
    compareSongTitles(a.title, b.title) || ((b.take || 1) - (a.take || 1)));
  const idxs = cur.map((x) => S.songs.indexOf(x)).sort((a, b) => a - b);
  idxs.forEach((pos, i) => { S.songs[pos] = sorted[i]; });
  if (cur[U.songIdx]) U.songIdx = sorted.indexOf(cur[U.songIdx]);
  save();
}

// Copy only a performance's arrangement. References to the immutable workbook
// may be shared. A new performance does not inherit takes, feedback or routing.
function arrangementCopy(src, destination) {
  const copy = {
    id:uid(), take:1, showId:destination.id, groupId:autoShowGroupId(destination),
    deliveryGroupId:"", impAt:impOf(src)
  };
  copyArrangementFields(src,copy);
  const edits = [];
  for (const table of [S.subs,S.subsMan,S.gsubs,S.assignmentEdits]) {
    const original = table?.[src.showId+"|"+src.id];
    if (original != null) edits.push([table, destination.id+"|"+copy.id, JSON.parse(JSON.stringify(original))]);
  }
  return {copy,edits};
}
function copyArrangementFields(src,copy) {
  copy.xlsSourceId = src.xlsSourceId || (src.preparedOriginalSha256 && "sha256-"+src.preparedOriginalSha256) || src.id;
  for (const field of [
    "title","credit","sig","xls","xlsAt","sheetName","preparedOriginalSha256",
    "preparedWorkbookMembers","useWorkbookArrangement","blockCells","blockRows",
    "blocks","roster","micSheet","micMap","cols","lines"
  ]) if (src[field] !== undefined) copy[field] = JSON.parse(JSON.stringify(src[field]));
}
function canCopyLive() {
  return !S.recMode && !VIEW() && !preview && !previewLoading && recordingInboxCanWrite()
    && !U.importing && !U.busy && !U.sheet && !U.showRecovery;
}
function copyLiveShows() {
  const groups=new Set(S.groups.filter(g=>g.recordingOnly).map(g=>g.id));
  return showsNewestFirst().filter(sw=>!sw.hidden && !sw.archive && !sw.archived && !recoveryMaterialShow(sw)
    && !sw.recoveredSourceShowId && sw.id!==REC_SHOW && !groups.has(sw.groupId));
}
function copyLiveSongAllowed(so) {
  return so && so.title && !so.hidden && !so.archive && !so.archived && !so.recoveredFromOriginalExcel
    && Array.isArray(so.lines) && so.lines.length;
}
function openSongCopy(ids) {
  if (!canCopyLive()) return;
  const current=copyLiveShows().find(sw=>sw.id===S.showId);
  if (!current) return;
  const songs=ids && SONGS().filter(so=>ids.includes(so.id)&&copyLiveSongAllowed(so));
  if (ids && (!songs.length || songs.length!==ids.length)) return;
  commitFields();
  U.menu={kind:"copy-live",current,songs,selection:[],query:"",withNotes:false};
  U.picker=false;
  renderSheet();
}
function copyTitleKey(so) {
  return String(so.title).normalize("NFKC").trim().toLowerCase();
}
// Count exactly the songs and owner notes that can be copied, including mixed batches.
function songCopyPlan(src,dest) {
  const used=new Set(S.songs.filter(so=>so.showId===dest?.id).map(copyTitleKey));
  const entries=new Map();
  for (const so of src) {
    const key=copyTitleKey(so);
    if (used.has(key)) continue;
    used.add(key);
    entries.set(so.id,{so,notes:[]});
  }
  if (entries.size) for (const n of S.notes) {
    const entry=entries.get(n.songId);
    if (entry && n.showId===entry.so.showId && !n.tk) entry.notes.push(n);
  }
  return [...entries.values()];
}
function copySongNote(n,copy) {
  // Keep the original check date, but never link a recording or its take/offset.
  const note={id:uid(),songId:copy.id,showId:copy.showId,copiedFromNoteId:n.copiedFromNoteId||n.id,
    lineIdx:n.lineIdx,lineEnd:n.lineEnd??null,from:n.from??null,to:n.to??null,
    memberIds:[...(n.memberIds||[])],tags:[...(n.tags||[])],memo:n.memo||"",pitch:n.pitch||null,at:null,ts:n.ts};
  if(n.hand) note.hand=JSON.parse(JSON.stringify(n.hand));
  return note;
}
function renderSongCopy(m) {
  const send=!!m.songs, current=m.current;
  const label=(sw,includeName=true)=>[sw.folder,includeName&&sw.name,sw.date,(S.groups.find(g=>g.id===sw.groupId)||{}).name].filter(Boolean).join(" · ");
  const subject=send ? (m.songs.length===1?songName(m.songs[0]):m.songs.length+"曲") : label(current);
  const others=copyLiveShows().filter(sw=>sw.id!==current.id);
  const rows=[],byShow=new Map(others.map(sw=>[sw.id,[]]));
  for (const so of S.songs) if (copyLiveSongAllowed(so)) byShow.get(so.showId)?.push(so);
  const normalize=text=>text.normalize("NFKC").toLowerCase().replace(/\s+/g,"");
  const taken=new Set(SONGS().map(copyTitleKey));
  for (const sw of others) {
    const songs=byShow.get(sw.id), detail=label(sw,!send);
    if (send) {
      const existing=new Set(songs.map(copyTitleKey));
      rows.push({item:sw,title:sw.name,detail,disabled:m.songs.every(so=>existing.has(copyTitleKey(so)))});
    } else {
      const counts=new Map();
      for (const so of songs) counts.set(so.title,(counts.get(so.title)||0)+1);
      for (const so of songs) rows.push({item:so,title:so.title+(counts.get(so.title)>1||so.take>1?"　テイク"+(so.take||1):""),
        detail:detail+(impOf(so)?" · "+impLabel(impOf(so))+"取込":""),disabled:taken.has(copyTitleKey(so))});
    }
  }
  for (const row of rows) row.search=normalize(row.title+" "+row.detail);
  const heading=send?"別の公演にコピー":"他の公演から追加";
  overlay=document.createElement("div");overlay.className="mask organize-mask";
  overlay.innerHTML=`<button class="sp" data-act="closemenu" aria-label="閉じる"></button>
    <div class="sheet copy-live-sheet" role="dialog" aria-modal="true" aria-label="${heading}">
      <div class="row"><b class="grow">${heading}</b><button class="chip sm" data-act="closemenu">閉じる</button></div>
      <p class="copy-subject">${send?"コピーする曲":"追加先"}　${h(subject)}</p>
      <input type="search" class="field" aria-label="コピー候補を検索" placeholder="${send?"公演名・フォルダで検索":"曲名・公演名で検索"}" autocomplete="off">
      <div class="copy-results"></div>
      <label class="copy-notes"><input type="checkbox">指摘もコピー<span></span></label>
      <div class="note" role="status"></div>
      <button class="primary" data-act="copy-apply" disabled>コピーする</button>
    </div>`;
  document.body.appendChild(overlay);
  const input=overlay.querySelector('input[type="search"]'),list=overlay.querySelector(".copy-results"),apply=overlay.querySelector(".primary");
  const toggle=overlay.querySelector(".copy-notes input"),badge=overlay.querySelector(".copy-notes span"),hint=overlay.querySelector('[role="status"]');
  toggle.onchange=()=>{if(!m.pending)m.withNotes=toggle.checked;updateButton();};
  input.value=m.query;
  let limit=40;
  function updateButton(){
    const dest=send?m.selection[0]:current,src=m.songs||m.selection;
    const plan=songCopyPlan(src,dest),count=plan.length;
    const total=plan.reduce((sum,row)=>sum+row.notes.length,0);
    toggle.disabled=!total;
    if(!total)m.withNotes=false;
    toggle.checked=m.withNotes;
    badge.textContent=src.length?"（"+total+"件）":"";
    hint.textContent=(m.withNotes?"録音・総括は含めず、配信オフで保存します。":"歌詞と歌割のみ。")+
      (dest&&count<src.length?"同名の"+(src.length-count)+"曲を除きます。":"同名曲はスキップします。");
    apply.disabled=!dest||!count;
    apply.textContent=!dest?"コピー先を選んでください":count?count+"曲"+(m.withNotes?"と指摘"+total+"件":"")+"をコピー":"曲を選んでください";
  }
  function display(){
    const term=normalize(input.value);
    const matches=rows.filter(row=>row.search.includes(term));
    list.innerHTML=matches.slice(0,limit).map((r,i)=>`<button type="button" class="copy-row" data-choice="${i}" ${r.disabled?"disabled":""} aria-pressed="${m.selection.includes(r.item)}">
      <span><b>${h(r.title)}</b><small>${h(r.detail)}</small></span>${r.disabled?"<small>追加済み</small>":""}</button>`).join("")
      || '<p class="note">'+(term?"一致する候補がありません":send?"先に設定からコピー先の公演を追加してください":"他の公演に曲がありません")+'</p>';
    if(matches.length>limit) list.insertAdjacentHTML('beforeend','<button class="ghost" type="button" data-more>さらに表示</button>');
    list.onclick=e=>{
      if(e.target.closest('[data-more]')){limit+=40;display();return;}
      const b=e.target.closest('[data-choice]');if(!b||b.disabled||m.pending)return;
      const item=matches[+b.dataset.choice].item;
      const old=m.selection.indexOf(item);
      if(old>=0)m.selection.splice(old,1);
      else if(send)m.selection=[item];
      else {
        m.selection=m.selection.filter(so=>copyTitleKey(so)!==copyTitleKey(item));
        m.selection.push(item);
      }
      list.querySelectorAll('[data-choice]').forEach(el=>el.setAttribute('aria-pressed',String(m.selection.includes(matches[+el.dataset.choice].item))));
      updateButton();
    };
  }
  input.oninput=()=>{m.query=input.value;limit=40;list.scrollTop=0;display();};
  display();
  updateButton();
}
async function applySongCopy(m) {
  if (m?.kind!=="copy-live" || !m.selection.length || m.pending || !canCopyLive() || S.showId!==m.current.id) return;
  if (m.withNotes) {
    m.pending=true;
    try {
      if (!await automaticBackupBeforeEdit("copy-apply") || U.menu!==m || !canCopyLive() || S.showId!==m.current.id) return;
    } finally {m.pending=false;}
  }
  const shows=copyLiveShows(),dest=m.songs?m.selection[0]:m.current,src=m.songs||m.selection;
  if (!shows.includes(m.current) || !shows.includes(dest) || src.some(so=>!S.songs.includes(so)
    || !copyLiveSongAllowed(so) || !shows.some(sw=>sw.id===so.showId) || so.showId===dest.id)) {
    U.menu=null;renderSheet();alert("公演が変更されました。選び直してください。");return;
  }
  const withNotes=m.withNotes===true;
  const additions=songCopyPlan(src,dest).map(({so,notes})=>{
    const item=arrangementCopy(so,dest);
    item.notes=withNotes?notes.map(n=>copySongNote(n,item.copy)):[];
    return item;
  });
  if(!additions.length){U.menu=null;renderSheet();alert("同名の曲がすでにあります。");return;}
  const release=enterRecordingInboxEditor();
  if(!release)return;
  m.pending=true;
  try{
    let routed=false;
    let noteCount=0;
    for(const {copy,edits,notes} of additions){
      if(!withNotes&&typeof newConcertSong==='function'&&newConcertSong(copy,dest))routed=true;
      S.songs.push(copy);
      for(const note of notes) S.notes.push(note);
      noteCount+=notes.length;
      for(const [table,key,value] of edits)table[key]=value;
    }
    U.pick=[];U.markOnly=false;
    save();await saveNow();
    if(saveErr)throw Error("save");
    if(routed)schedulePush();
    if(U.menu!==m)return;
    U.menu={kind:"copy-done",dest,id:additions[0].copy.id,count:additions.length,noteCount,routed,skip:src.length-additions.length};
    render();
  }catch(_){
    if(U.menu===m)U.menu=null;
    render();alert("コピーの保存を確認できません。画面を閉じずに保存状況を確認してください。");
  }finally{release();}
}

function dupSong(id) {
  if (!id || S.recMode || VIEW() || preview || !recordingInboxCanWrite()) return;
  const src = SONGS().find(x => x.id === id);
  if (!src || !Array.isArray(src.lines)) return;
  commitFields();
  // Share only the immutable source workbook. A take has its own arrangement,
  // delivery choice and lyric edits, with no notes, memos or import identity.
  const copy = {id:uid(), take:nextTake(src), from:src.id, impAt:impOf(src)};
  copyArrangementFields(src,copy);
  for (const field of [
    "showId", "groupId", "mark",
    "deliveryGroupId", "memberDeliveryOverride", "nopub", "hidden", "archive", "archived", "recoveredFromOriginalExcel"
  ]) {
    if (src[field] !== undefined) copy[field] = JSON.parse(JSON.stringify(src[field]));
  }
  const source = subKey(src.id), target = subKey(copy.id);
  for (const table of [S.subs, S.subsMan, S.gsubs, S.assignmentEdits]) {
    if (table?.[source] != null) table[target] = JSON.parse(JSON.stringify(table[source]));
  }
  const at = S.songs.findIndex(x => x.showId === src.showId && x.title === src.title && x.groupId === src.groupId);
  S.songs.splice(at, 0, copy);
  U.songIdx = SONGS().indexOf(copy);
  U.picker = false;
  save(); schedulePush(); render();
}
const song = () => { if (S.recMode) return recSong(); const a = SONGS(); return a[Math.min(U.songIdx, a.length - 1)] || null; };
const member = (id) => S.members.find((m) => m.id === id);
// Display-only abbreviation. Stable member IDs and stored names stay unchanged.
function compactMemberLabel(value) {
  return String(value == null ? "" : value).replace(/\s*[（(]OCHA\s*NORMA[）)]\s*$/i, "");
}
const names = (ids) => typeof VIEW==='function'&&VIEW()&&typeof viewerAssignmentNames==='function'
  ? viewerAssignmentNames(ids,typeof song==='function'?song():null)
  : (ids || []).map((i) => (member(i) || {}).name).filter(Boolean).join("・");

function addMember(name) {
  let m = S.members.find((x) => x.name === name);
  if (!m) { m = { id: uid(), name }; S.members.push(m); }
  return m;
}

/* ---------------- 歌割データ → 曲 ---------------- */
// rows: [[label, text], ...]  label "→" は上の行の続き、["",""] は段落の切れ目
function buildSong(parsed, local) {
  const addName=local?.addMember||addMember, makeSongId=local?.uid||uid;
  const namesOf = local?.namesOf || splitNames;
  const groups = {};
  Object.keys(parsed.groups || {}).forEach((k) => { groups[k] = (parsed.groups[k] || []).map((n) => addName(n).id); });

  // この曲に出てくる人だけを名簿にする。他の曲・他のグループの人は入れない。
  const roster = [];
  const put = (id) => { if (id && !roster.includes(id)) roster.push(id); };
  (parsed.order || []).forEach((n) => put(addName(n).id));
  Object.keys(groups).forEach((k) => groups[k].forEach(put));
  (parsed.lines || []).forEach((r) => {
    const label = (r[0] || "").trim();
    if (!label || label === "→" || /^(?:全|zenn\b)/i.test(label)) return;
    namesOf(label).forEach((k) => { if (!groups[k]) put(addName(k).id); });
  });

  let carry = [];
  const lines = (parsed.lines || []).map((r) => {
    const label = (r[0] || "").trim();
    const t = (r[1] || "").trim();
    if (!label && !t) return { gap: true, label: "", t: "", parts: [], cell: r[2] || "", lcell: r[3] || "" };
    const exRaw = r[4] || "";
    if (typeof AbsenceChanges !== 'undefined' && AbsenceChanges.heading({t,label,labelRaw:r[6] || '',extraRaw:exRaw})) {
      carry=[];
      return {label:"",raw:"",labelRaw:"",t,parts:[],main:[],extra:[],cell:r[2] || "",lcell:r[3] || "",...(r[8] === 'cut' ? {cut:1} : {})};
    }
    const exIds = [];
    if (exRaw) namesOf(exRaw.replace(/(ハモ|ハーモニー|コーラス|ｺｰﾗｽ|Cho|cho)/gi, " ")).forEach((k) => {
      (groups[k] || [addName(k).id]).forEach((n) => { if (!exIds.includes(n)) exIds.push(n); });
    });
    if (label === "→") {
      return { label: exRaw ? "　" + exRaw : "", raw: "", labelRaw: "", extraRaw: r[7] || "", t,
        parts: carry.concat(exIds.filter((x) => !carry.includes(x))),
        main: carry.slice(), extra: exIds, cont: true, cell: r[2] || "", lcell: r[3] || "", extraCell: r[5] || "",
        cut: r[8] === "cut" ? 1 : undefined };
    }
    let parts = [];
    if (/^(?:全|zenn\b)/i.test(label)) {
      parts = roster.slice();
      // 「全（広本以外）」のような書き方は、その人を外す
      const ex = label.match(/[（(]([^）)]*)以外[）)]/);
      if (ex) {
        const out2 = namesOf(ex[1]).map((n) => addName(n).id);
        parts = parts.filter((p) => !out2.includes(p));
      }
      // 「全（広本以外）・広本」のように後ろに名前が続く場合（ハモなど）は足す
      namesOf(label).filter((n) => !/^(?:全|zenn\b)/i.test(n)).forEach((k) => {
        (groups[k] || [addName(k).id]).forEach((n) => { if (!parts.includes(n)) parts.push(n); });
      });
    }
    else namesOf(label).forEach((k) => {
      if (groups[k]) groups[k].forEach((n) => parts.push(n));
      else parts.push(addName(k).id);
    });
    carry = parts.slice();
    const all2 = parts.concat(exIds.filter((x) => !parts.includes(x)));
    return { label: label + (exRaw ? "　" + exRaw : ""), raw: label, labelRaw: r[6] || label, extraRaw: r[7] || "", t, parts: all2,
      main: parts.slice(), extra: exIds, cell: r[2] || "", lcell: r[3] || "", extraCell: r[5] || "",
      cut: r[8] === "cut" ? 1 : undefined };
  });
  const so = { id: makeSongId(), title: parsed.title || "無題", credit: parsed.credit || "", lines,
    roster, blocks: groups, blockCells: parsed.groupCells || {}, blockRows: parsed.groupRows || [], sheetName: parsed.sheetName || "",
    micSheet: parsed.micSheet || "", micMap: parsed.micMap || null };
  if (parsed.useWorkbookArrangement === true) so.useWorkbookArrangement = true;
  // Section markers are optional in older publications. Preserve explicit names only.
  (Array.isArray(parsed.sections) ? parsed.sections : []).forEach(section => {
    if (Number.isInteger(section.lineIdx) && lines[section.lineIdx] && typeof section.name === "string" && section.name.trim()) {
      lines[section.lineIdx].sec = section.name.trim();
    }
  });
  // Display-only wrapping keeps the lyric text and annotation offsets intact.
  // Keep source gray-fill cuts separate from the user's reversible display cuts.
  (Array.isArray(parsed.displayCuts) ? parsed.displayCuts : []).forEach(row => {
    if (!row || !Number.isInteger(row.lineIdx) || !lines[row.lineIdx]
      || typeof row.hidden !== "boolean" || typeof row.sourceCut !== "boolean") return;
    Object.assign(lines[row.lineIdx], {cut:row.hidden ? 1 : 0, sourceCut:row.sourceCut});
  });
  (Array.isArray(parsed.lyricBreaks) ? parsed.lyricBreaks : []).forEach(row => {
    if (!row || !Number.isInteger(row.lineIdx) || !lines[row.lineIdx] || !Array.isArray(row.offsets)) return;
    const line = lines[row.lineIdx];
    const original = parsed.lines[row.lineIdx]?.[1];
    const text = typeof original === "string" ? original : line.t;
    const offsets = lyricBreakOffsets({t:text, lyricBreaks:[...(line.lyricBreaks || []), ...row.offsets]});
    if (offsets.length) {
      line.t = text; line.lyricBreaks = offsets;
      if (text) delete line.gap;
    }
  });
  so.sig = songSig(so);
  return so;
}

// 拡張子が二重についていても落とす
// 名前欄の区切りは「・」「、」「,」「/」「空白」いずれもあり得る
// 資料によって、部首だけの異体字・全角記号・変換できない文字が混ざる
function cleanText(t) {
  t = String(t == null ? "" : t);
  if (t.normalize) t = t.normalize("NFKC");           // ⼭→山、⼸→弓、全角→半角
  t = t.replace(/\(cid:\d+\)/g, "");                  // 対応表のない文字
  t = t.replace(/[\uFFFD\u0000-\u001F\uE000-\uF8FF]/g, " "); // 化けた文字・外字
  return t.replace(/\s+/g, " ").trim();
}

// 歌詞は元の表記を保つ。直すのは部首だけの異体字と、化けた文字だけ。
function softText(t) {
  t = String(t == null ? "" : t);
  t = t.replace(/[\u2E80-\u2FDF\uFF66-\uFF9F]/g, (ch) => (ch.normalize ? ch.normalize("NFKC") : ch));
  t = t.replace(/\(cid:\d+\)/g, "");
  t = t.replace(/[\uFFFD\u0000-\u001F\uE000-\uF8FF]/g, " ");
  return t.replace(/[ \t\u00A0]+/g, " ").trim();
}

// 研修生発表会の歌割は「橋田・相馬＋吉田光・根本」のように「＋」でメンバーと研修生をつなぐ
const NAMESEP = /[・、，,･\/／＋+\s]+/;
// 括弧は、短ければ人名（(平)）、長ければ指示（(ウィスパー里)）とみなす。
// 「（Hey）全」のような掛け声（英字だけ）は名前ではないので外す。
function stripParens(t) {
  return t.replace(/[（(]([^）)]*)[）)]/g, (m, inner) => {
    const s = inner.trim();
    return s.length <= 3 && /[぀-ヿ㐀-䶿一-鿿豈-﫿]/.test(s) ? s : "";
  });
}
function splitNames(label, legacyHarmony = false) {
  // 括弧の中に「＋」があることがある（全（松原＋坂本Oct下））ので、区切る前に括弧を外す
  const source = String(label || "");
  // A parenthesized harmony role qualifies the preceding singer. Keep the
  // source label intact for display and original Excel verification.
  const names = legacyHarmony ? source : source.replace(/[（(]\s*ハモ\s*[）)]/g, "");
  return stripParens(names).split(NAMESEP)
    .map((t) => t.trim())
    .filter((t) => t && t.length < 6 && !/[（()）※★☆]/.test(t)); // 長いもの・括弧や記号は名前ではない
}

const cleanName = (n) => String(n || "").replace(/(\.(pdf|docx|docm|doc|xlsx|xlsm|xlsb|xls|csv|json))+$/i, "").trim() || "無題";

/* ---------------- PDF 取り込み ---------------- */
async function parsePDF(file) {
  if (typeof pdfjsLib === "undefined") await PrintPDF.prepareReader();
  pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
  const doc = await pdfjsLib.getDocument({ data: await file.arrayBuffer(),
    cMapUrl: "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/", cMapPacked: true }).promise;
  let title = "", credit = "", allRows = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const vh = page.getViewport({ scale: 1 }).height;
    const tc = await page.getTextContent();
    const INK = /^[ー－—~〜√ノヽ丶'`|\\\/]$/; // 手書きの線が1文字として拾われることがある
    const items = tc.items
      .map((i) => ({ x: i.transform[4], top: vh - i.transform[5], s: cleanText(i.str) }))
      .filter((i) => i.s && !INK.test(i.s));
    const r = parsePage(items, p === 1, vh);
    if (p === 1) { title = r.title; credit = r.credit; }
    allRows = allRows.concat(r.rows);
  }
  // 曲名はファイル名。内題は歌詞から外すためだけに使う。
  const readable = allRows.some((r) => r[1] && r[1].trim());
  if (!readable) {
    const e = new Error("PDFから文字を取り出せませんでした。画像のみのPDFや文字情報のないPDFは、文字入りのPDFまたはWord・Excelで保存し直してください。");
    e.unreadable = true;
    throw e;
  }
  return finalize(cleanName(file.name), [title, credit].filter(Boolean).join("　"), allRows);
}

// 歌割表の名前は、そのまとまりの縦の「真ん中」に置かれる（結合セル＋中央揃え）。
// 近い方の名前にぶら下げるだけだと、3行のまとまりの一番下の行が
// 次の名前とほぼ等距離になり、そちらに取られてしまう。
// （例：上村［吹き硝子／映らない／透明水晶］の「透明水晶」が
//   次の「小野田・松原」に0.6pt差で取られていた）
// そこで、名前の位置を中心にして、上下へ同時に広げていく。
function assignOwners(list, med) {
  const lyr = [];
  list.forEach((r) => { r.owner = null; if (r.t) lyr.push(r); });
  const labels = list.filter((r) => r.label);
  if (!lyr.length || !labels.length) return;
  const far = med * 1.7;                        // これ以上あいていたら段落の切れ目
  const owner = new Array(lyr.length).fill(null);

  const runs = labels.map((L) => {
    let k = 0, bd = Infinity;
    lyr.forEach((r, i) => { const d = Math.abs(r.top - L.top); if (d < bd) { bd = d; k = i; } });
    let lo = k, hi = k;
    // 行と行のちょうど間にいるなら、上下2行でひとまとまり（偶数行のまとまり）
    if (bd > med * 0.35) {
      if (lyr[k].top < L.top) hi = Math.min(k + 1, lyr.length - 1);
      else lo = Math.max(k - 1, 0);
    }
    return { L, lo, hi, k };
  });

  // まず名前そのものの位置を押さえる
  runs.forEach((rn) => {
    for (let i = rn.lo; i <= rn.hi; i++) if (owner[i] == null) owner[i] = rn.L;
    while (rn.lo <= rn.hi && owner[rn.lo] !== rn.L) rn.lo++;
    while (rn.hi >= rn.lo && owner[rn.hi] !== rn.L) rn.hi--;
  });
  // 取り合いに負けて行が無くなった名前は、近くの空いている行を拾う
  runs.forEach((rn) => {
    if (rn.lo <= rn.hi) return;
    for (let d = 1; d <= 2; d++) {
      for (const i of [rn.k - d, rn.k + d]) {
        if (i >= 0 && i < lyr.length && owner[i] == null) {
          owner[i] = rn.L; rn.lo = rn.hi = i; return;
        }
      }
    }
  });
  // 上下へ同時に広げる。片側でも埋まっていたら止める（＝中央揃えの対称性を保つ）
  let moved = true;
  while (moved) {
    moved = false;
    runs.forEach((rn) => {
      if (rn.lo > rn.hi) return;
      const a = rn.lo - 1, b = rn.hi + 1;
      if (a < 0 || b >= lyr.length) return;
      if (owner[a] != null || owner[b] != null) return;
      if (lyr[a + 1].top - lyr[a].top > far) return;      // 段落をまたがない
      if (lyr[b].top - lyr[b - 1].top > far) return;
      owner[a] = rn.L; owner[b] = rn.L; rn.lo = a; rn.hi = b;
      moved = true;
    });
  }
  // どこにも入らなかった行は、すぐ上の名前の続きとして扱う
  let cur = null;
  lyr.forEach((r, i) => {
    if (owner[i]) cur = owner[i];
    r.owner = owner[i] || cur;
  });
}

function parsePage(items, isFirstPage, pageH) {
  if (!items.length) return { title: "", credit: "", rows: [] };
  // 行にまとめる
  const rowMap = new Map();
  items.forEach((i) => {
    const k = Math.round(i.top / 4);
    if (!rowMap.has(k)) rowMap.set(k, []);
    rowMap.get(k).push(i);
  });
  const rows = [...rowMap.entries()].map(([k, v]) => ({ top: Math.min(...v.map((i) => i.top)), items: v.sort((a, b) => a.x - b.x) }))
    .sort((a, b) => a.top - b.top);

  // 歌詞列の開始 x を推定（同じ x に何度も揃う位置）
  const hist = new Map();
  items.forEach((i) => { const k = Math.round(i.x / 3) * 3; hist.set(k, (hist.get(k) || 0) + 1); });
  // 名前は右揃え、歌詞は左揃えで並ぶ。近い候補はひとつの段とみなし、その中で最も右＝歌詞の開始位置を採る。
  const cand = [...hist.entries()].filter(([, c]) => c >= 4).sort((a, b) => a[0] - b[0]);
  const clusters = [];
  cand.forEach((e) => {
    const last = clusters[clusters.length - 1];
    if (last && e[0] - last[last.length - 1][0] < 100) last.push(e);
    else clusters.push([e]);
  });
  let lyricX = clusters.map((cl) => {
    const best = cl.reduce((a, b) => (b[1] > a[1] ? b : a));
    const right = cl[cl.length - 1];
    return right[1] >= best[1] / 3 ? right[0] : best[0];
  });
  if (!lyricX.length) lyricX.push(0);

  const colOf = (x) => {
    let best = 0, bd = Infinity;
    lyricX.forEach((lx, j) => { const d = Math.abs(x - lx); if (d < bd) { bd = d; best = j; } });
    return best;
  };

  // 各列ごとに 行 → {label, text}
  const per = lyricX.map(() => []);
  rows.forEach((row) => {
    const bucket = new Map();
    row.items.forEach((i) => {
      const c = colOf(i.x);
      if (!bucket.has(c)) bucket.set(c, []);
      bucket.get(c).push(i);
    });
    bucket.forEach((its, c) => {
      const lab = its.filter((i) => i.x < lyricX[c] - 6);
      const txt = its.filter((i) => i.x >= lyricX[c] - 6);
      per[c].push({
        top: row.top,
        label: lab.map((i) => i.s).join(" ").trim(),
        t: txt.map((i) => i.s).join(" ").replace(/\s+/g, " ").trim(),
      });
    });
  });

  // ヘッダ（最初にラベルが出る行より上）
  const firstLabelTop = Math.min(...per.flat().filter((r) => r.label).map((r) => r.top), Infinity);
  const head = [];

  // 右端が名前ばかりの欄（コーラス指定など）は歌詞列ではない。近い行の名前に足す。
  if (per.length > 1) {
    let main = 0, best = -1;
    per.forEach((l, c) => {
      const v = l.reduce((a, r) => a + r.t.length, 0);
      if (v > best) { best = v; main = c; }
    });
    for (let c = per.length - 1; c >= 0; c--) {
      if (c === main) continue;
      const txts = per[c].filter((r) => r.t);
      if (txts.length < 3) continue;
      const nameish = txts.filter((r) => r.t.length <= 12 && NAMECELL.test(r.t)).length;
      if (nameish / txts.length < 0.75) continue;
      txts.forEach((r) => {
        if (!(r.t.length <= 12 && NAMECELL.test(r.t))) return; // 欄の見出しなどは捨てる
        let near = null, nd = Infinity;
        per[main].forEach((m) => { const d = Math.abs(m.top - r.top); if (d < nd) { nd = d; near = m; } });
        if (near && nd < 14) near.label = near.label ? near.label + "・" + r.t : r.t;
      });
      per.splice(c, 1);
      lyricX.splice(c, 1);
    }
  }

  // 曲名・作家名は紙の上でも下でも出る。作家名らしい行と、その隣の題名らしい行を外す
  const CREDIT2 = /作詞|作曲|編曲|訳詞|Words|Music|Arr/i;
  per.forEach((list) => {
    for (let i = list.length - 1; i >= 0; i--) {
      if (!CREDIT2.test(list[i].label + " " + list[i].t)) continue;
      head.unshift((list[i].label + " " + list[i].t).trim());
      list.splice(i, 1);
      // 作家名の直前にある、名前の付いていない行（題名・副題）も外す
      let k = i - 1, took = 0;
      while (Number.isFinite(firstLabelTop) && k >= 0 && took < 2 && !list[k].label && list[k].t
             && (/[／/]/.test(list[k].t) || took === 0 || list[k].t.length < 30)) {
        head.unshift(list[k].t); list.splice(k, 1); k--; took++; i--;
      }
    }
  });

  // 誤って歌詞を題名として抜かないよう、紙の上端にあり、かつ題名・クレジットらしい行だけを外す
  const CREDIT = /作詞|作曲|編曲|訳詞|Words|Music|Arr/i;
  if (isFirstPage) {
    const limit = (pageH || 842) * 0.16;
    per.forEach((list) => {
      for (let i = list.length - 1; i >= 0; i--) {
        if (head.length >= 2) break;
        const r = list[i];
        if (r.label || r.top >= firstLabelTop - 2 || r.top > limit) continue;
        const isTop = r.top < limit * 0.55;
        if ((!isTop || !Number.isFinite(firstLabelTop)) && !CREDIT.test(r.t)) continue;
        head.unshift(r.t); list.splice(i, 1);
      }
    });
  }

  const out = [];
  per.forEach((list) => {
    if (!list.length) return;
    // 段落の切れ目
    const gaps = [];
    for (let i = 1; i < list.length; i++) gaps.push(list[i].top - list[i - 1].top);
    const med = gaps.length ? gaps.slice().sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : 12;
    assignOwners(list, med);
    const seen = new Set();
    list.forEach((r, i) => {
      if (i > 0 && list[i].top - list[i - 1].top > med * 1.7) out.push(["", ""]);
      if (!r.t) return;
      if (r.owner && !seen.has(r.owner)) { seen.add(r.owner); out.push([r.owner.label, r.t]); }
      else out.push(["→", r.t]);
    });
    out.push(["", ""]);
  });

  return { title: head[0] || "", credit: head.slice(1).join(" "), rows: out };
}

/* ---------------- Excel の書き換え ---------------- */
// ZIP は同梱の読取器で展開。圧縮非対応の端末でも無圧縮で保存する。
const CRCT = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(u8) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < u8.length; i++) c = CRCT[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
async function deflateRaw(u8) {
  const cs = new CompressionStream("deflate-raw");
  const w = cs.writable.getWriter(); w.write(u8); w.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}
async function unzip(buf) {
  // Use the bundled reader, including on Safari without deflate-raw support.
  const archive = XLSX.CFB.read(buf instanceof Uint8Array ? buf : new Uint8Array(buf), {type:"array"});
  const root = archive.FullPaths[0], files = Object.create(null), order = [];
  archive.FullPaths.forEach((path, i) => {
    const name = new TextDecoder().decode(Uint8Array.from(path.slice(root.length), c => c.charCodeAt(0))), entry = archive.FileIndex[i];
    if (!name || entry.type !== 2 || name === "\u0001Sh33tJ5") return;
    files[name] = new Uint8Array(entry.content); order.push(name);
  });
  if (!order.length) throw new Error("Excelのファイルとして読めません。");
  return {files, order};
}
async function zip(files, order, compress = true) {
  const names = order || Object.keys(files);
  const chunks = [], central = [];
  const now=new Date(),year=Math.max(1980,Math.min(2107,now.getFullYear()));
  const stampDate=((year-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
  const stampTime=(now.getHours()<<11)|(now.getMinutes()<<5)|Math.floor(now.getSeconds()/2);
  let off = 0;
  for (const name of names) {
    const raw = files[name];
    if (!raw) continue;
    const comp = compress ? await deflateRaw(raw).catch(() => raw) : raw;
    const use = comp.length < raw.length ? comp : raw;
    const method = use !== raw ? 8 : 0;
    const crc = crc32(raw);
    const nb = new TextEncoder().encode(name);
    const lh = new Uint8Array(30 + nb.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); lv.setUint16(8, method, true);
    lv.setUint16(10,stampTime,true);lv.setUint16(12,stampDate,true);
    lv.setUint32(14, crc, true); lv.setUint32(18, use.length, true); lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nb.length, true);
    lh.set(nb, 30);
    chunks.push(lh, use);
    const ch = new Uint8Array(46 + nb.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true); cv.setUint16(10, method, true);
    cv.setUint16(12,stampTime,true);cv.setUint16(14,stampDate,true);
    cv.setUint32(16, crc, true); cv.setUint32(20, use.length, true); cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nb.length, true);
    cv.setUint32(42, off, true);
    ch.set(nb, 46);
    central.push(ch);
    off += lh.length + use.length;
  }
  const cdSize = central.reduce((a, c) => a + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, central.length, true); ev.setUint16(10, central.length, true);
  ev.setUint32(12, cdSize, true); ev.setUint32(16, off, true);
  const all = chunks.concat(central, [end]);
  const total = all.reduce((a, c) => a + c.length, 0);
  const res = new Uint8Array(total);
  let p = 0;
  for (const c of all) { res.set(c, p); p += c.length; }
  return res;
}



const dec = (u8) => new TextDecoder().decode(u8);
const enc = (s) => new TextEncoder().encode(s);
const esc = (s) => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

// 元のExcelに「○○欠席ver」タブを一番左に足す。元のタブと書式には一切触らない。
// edits: { "A7": "島川", "E12": "" } セル番地 → 新しい名前
async function addVersionTab(buf, tabName, edits, srcSheet) {
  const { files, order } = await unzip(buf);
  const names = order.slice();
  const wbxml = dec(files['xl/workbook.xml']);
  let rels  = dec(files['xl/_rels/workbook.xml.rels']);
  let ct    = dec(files['[Content_Types].xml']);

  // A named source must never fall back to the cover or a different arrangement.
  const xmlText = text => text.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);/g,entity => {
    const named = {"&amp;":"&","&lt;":"<","&gt;":">","&quot;":'"',"&apos;":"'"};
    if (named[entity]) return named[entity];
    const number = entity.startsWith("&#x") ? parseInt(entity.slice(3,-1),16) : Number(entity.slice(2,-1));
    return Number.isInteger(number) && number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : entity;
  });
  const attr = (tag,name) => {
    const match = new RegExp("(?:^|\\s)" + name + "\\s*=\\s*([\"'])([\\s\\S]*?)\\1").exec(tag);
    return match ? xmlText(match[2]) : "";
  };
  const setAttr = (tag,name,value) => tag.replace(new RegExp("(\\s"+name+"\\s*=\\s*)([\"'])([\\s\\S]*?)\\2"),
    (_,prefix,quote) => prefix+quote+esc(value).replace(/"/g,"&quot;").replace(/'/g,"&apos;")+quote);
  const sheets = wbxml.match(/<sheet\b[^>]*>/g) || [];
  const first = srcSheet ? sheets.find(tag => attr(tag,"name") === srcSheet) : sheets[0];
  const rid = first && attr(first,"r:id");
  if (!rid) throw new Error("元Excelの対象シートが見つかりません。");
  const relationship = (rels.match(/<Relationship\b[^>]*>/g) || []).find(tag => attr(tag,"Id") === rid);
  const target = relationship && attr(relationship,"Target");
  if (!target || attr(relationship,"TargetMode") === "External" || target.includes("..")) throw new Error("元Excelのシート参照を確認できません。");
  const srcPath = "xl/" + target.replace(/^\/?xl\//,"");
  if (!files[srcPath]) throw new Error("元Excelの対象シートを読み込めません。");
  let sheet = dec(files[srcPath]);

  // 共有文字列に新しい名前を足す
  let ss = files['xl/sharedStrings.xml'] ? dec(files['xl/sharedStrings.xml']) : null;
  if (!ss) {
    ss = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="0" uniqueCount="0"></sst>';
    names.push('xl/sharedStrings.xml');
    const ids = (rels.match(/Id="rId(\d+)"/g) || []).map(x => Number(x.replace(/\D/g, '')));
    const rid = 'rId' + (Math.max(0, ...ids) + 1);
    rels = rels.replace('</Relationships>', '<Relationship Id="' + rid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>');
    ct = ct.replace('</Types>', '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>');
  }
  let count = (ss.match(/<si>/g) || []).length;
  // edits は { セル番地: "文字" } か { セル番地: {v:"文字", fill:"FFFFF3B0"} }
  const norm = {};
  Object.keys(edits).forEach((ref) => {
    const e = edits[ref];
    norm[ref] = (e && typeof e === "object") ? { v: e.v == null ? "" : String(e.v), fill: e.fill || "FFFFF3B0" }
                                            : { v: String(e == null ? "" : e), fill: "FFFFF3B0" };
  });
  const add = [];
  const idxOf = {};
  Object.keys(norm).forEach((ref) => {
    const v = norm[ref].v;
    if (v === '') return;
    if (idxOf[v] == null) { idxOf[v] = count + add.length; add.push('<si><t xml:space="preserve">' + esc(v) + '</t></si>'); }
  });
  if (add.length) {
    ss = ss.replace('</sst>', add.join('') + '</sst>');
    const total = count + add.length;
    ss = ss.replace(/count="\d+"/, 'count="' + total + '"').replace(/uniqueCount="\d+"/, 'uniqueCount="' + total + '"');
  }

  // 黄色の塗りを「追加」する（既存の書式番号はずらさない）
  let st = dec(files['xl/styles.xml']);
  const fillsM = /<fills count="(\d+)">([\s\S]*?)<\/fills>/.exec(st);
  const xfsM   = /<cellXfs count="(\d+)">([\s\S]*?)<\/cellXfs>/.exec(st);
  let fillCount = Number(fillsM[1]);
  const newFills = [];
  const fillIdOf = {};
  const ensureFill = (rgb) => {
    if (fillIdOf[rgb] != null) return fillIdOf[rgb];
    const id = fillCount + newFills.length;
    newFills.push('<fill><patternFill patternType="solid"><fgColor rgb="' + rgb + '"/><bgColor indexed="64"/></patternFill></fill>');
    fillIdOf[rgb] = id;
    return id;
  };
  const xfList = xfsM[2].match(/<xf [^>]*\/>|<xf [^>]*>[\s\S]*?<\/xf>/g) || [];
  const baseXfCount = xfList.length;
  const styleOf = {};           // 元の書式番号＋色 → 新しい書式番号
  const newXfs = [];
  const ensureStyle = (base, rgb) => {
    const key = base + "/" + rgb;
    if (styleOf[key] != null) return styleOf[key];
    const fid = ensureFill(rgb);
    let x = xfList[base] || '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>';
    x = /fillId="\d+"/.test(x) ? x.replace(/fillId="\d+"/, 'fillId="' + fid + '"')
                              : x.replace('<xf ', '<xf fillId="' + fid + '" ');
    x = /applyFill=/.test(x) ? x.replace(/applyFill="\d"/, 'applyFill="1"') : x.replace('<xf ', '<xf applyFill="1" ');
    const id = baseXfCount + newXfs.length;
    newXfs.push(x);
    styleOf[key] = id;
    return id;
  };

  // セルを差し替える
  let changed = 0;
  Object.keys(norm).forEach((ref) => {
    const v = norm[ref].v;
    const re = new RegExp('<c r="' + ref + '"([^>]*?)(/>|>([\\s\\S]*?)</c>)');
    const m = re.exec(sheet);
    let attr = m ? m[1] : '';
    const sm = /s="(\d+)"/.exec(attr);
    const yid = ensureStyle(sm ? Number(sm[1]) : 0, norm[ref].fill);
    attr = attr.replace(/\s*s="\d+"/, '').replace(/\s*t="\w+"/, '');
    const body = v === '' ? '' : '<v>' + idxOf[v] + '</v>';
    const cell = '<c r="' + ref + '"' + attr + ' s="' + yid + '"' + (v === '' ? '' : ' t="s"') + '>' + body + '</c>';
    if (m) sheet = sheet.slice(0, m.index) + cell + sheet.slice(m.index + m[0].length);
    else {
      // セルが無い場合は、その行の末尾に足す（列の順序を崩さないため）
      const row = ref.match(/\d+$/)[0];
      const rre = new RegExp('<row r="' + row + '"[^>]*>[\\s\\S]*?</row>');
      const rm = rre.exec(sheet);
      if (rm) {
        sheet = sheet.slice(0, rm.index) + rm[0].replace('</row>', cell + '</row>') + sheet.slice(rm.index + rm[0].length);
      } else {
        // 行ごと無い場合は、最後の行の後ろに作る
        const last = /<\/row>(?![\s\S]*<\/row>)/.exec(sheet);
        if (last) sheet = sheet.slice(0, last.index + 6) + '<row r="' + row + '">' + cell + '</row>' + sheet.slice(last.index + 6);
      }
    }
    changed++;
  });
  if (newFills.length) {
    st = st.replace(/<fills count="\d+">/, '<fills count="' + (fillCount + newFills.length) + '">')
           .replace('</fills>', newFills.join('') + '</fills>');
  }
  if (newXfs.length) {
    st = st.replace(/<cellXfs count="\d+">/, '<cellXfs count="' + (baseXfCount + newXfs.length) + '">')
           .replace('</cellXfs>', newXfs.join('') + '</cellXfs>');
  }
  // 追加した列が読み飛ばされないよう、シートの範囲と行の幅を広げる
  const colNum = (t) => { let n = 0; for (let i = 0; i < t.length; i++) n = n * 26 + (t.charCodeAt(i) - 64); return n; };
  const colStr = (n) => { let t = ''; while (n > 0) { const m = (n - 1) % 26; t = String.fromCharCode(65 + m) + t; n = (n - m - 1) / 26; } return t; };
  let maxC = 1, maxR = 1;
  Object.keys(norm).forEach((ref) => {
    const m2 = /^([A-Z]+)(\d+)$/.exec(ref);
    if (!m2) return;
    maxC = Math.max(maxC, colNum(m2[1]));
    maxR = Math.max(maxR, Number(m2[2]));
  });
  const dm = /<dimension ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"\s*\/>/.exec(sheet);
  if (dm) {
    const ec = Math.max(colNum(dm[3]), maxC), er = Math.max(Number(dm[4]), maxR);
    sheet = sheet.replace(dm[0], '<dimension ref="' + dm[1] + dm[2] + ':' + colStr(ec) + er + '"/>');
  }
  sheet = sheet.replace(/<row r="(\d+)"([^>]*?)spans="(\d+):(\d+)"/g, (all, r, rest, a, b) => {
    const need = Object.keys(norm).some((ref) => {
      const m3 = /^([A-Z]+)(\d+)$/.exec(ref);
      return m3 && m3[2] === r && colNum(m3[1]) > Number(b);
    });
    if (!need) return all;
    let mx = Number(b);
    Object.keys(norm).forEach((ref) => {
      const m3 = /^([A-Z]+)(\d+)$/.exec(ref);
      if (m3 && m3[2] === r) mx = Math.max(mx, colNum(m3[1]));
    });
    return '<row r="' + r + '"' + rest + 'spans="' + a + ':' + mx + '"';
  });

  // 新しいシートを登録して一番左に置く
  const nums = names.map((n) => (/xl\/worksheets\/sheet(\d+)\.xml/.exec(n) || [])[1]).filter(Boolean).map(Number);
  const newNum = (nums.length ? Math.max.apply(null, nums) : 0) + 1;
  const rids = (rels.match(/Id="rId(\d+)"/g) || []).map((x) => Number(x.replace(/\D/g, '')));
  const newRid = 'rId' + ((rids.length ? Math.max.apply(null, rids) : 0) + 1);
  const sids = (wbxml.match(/sheetId="(\d+)"/g) || []).map((x) => Number(x.replace(/\D/g, '')));
  const newSid = (sids.length ? Math.max.apply(null, sids) : 0) + 1;
  const baseName = tabName.replace(/[\\\/\?\*\[\]:]/g, '-').slice(0, 31);
  const existingNames = new Set(XLSX.read(buf, {type:"array", bookSheets:true}).SheetNames.map(n => n.toLowerCase()));
  let safe = baseName, suffix = 2;
  while (existingNames.has(safe.toLowerCase())) {
    const tail = ` (${suffix++})`; safe = baseName.slice(0, 31 - tail.length) + tail;
  }

  const newPath = 'xl/worksheets/sheet' + newNum + '.xml';
  const relPath = part => part.replace(/([^/]+)$/, '_rels/$1.rels');
  const putPart = (path,bytes) => { files[path] = bytes; if (!names.includes(path)) names.push(path); };
  const resolvePart = (part,target) => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) || /[\\?#]/.test(target)) throw new Error("元Excelの図形参照を確認できません。");
    const path = target.startsWith('/') ? [] : part.split('/').slice(0,-1);
    for (const encoded of target.split('/')) {
      const segment = decodeURIComponent(encoded);
      if (!segment || segment === '.') continue;
      if (segment === '..') { if (!path.length) throw new Error("元Excelの図形参照を確認できません。"); path.pop(); }
      else { if (/[\\/]/.test(segment)) throw new Error("元Excelの図形参照を確認できません。"); path.push(segment); }
    }
    return path.join('/');
  };
  const relativePart = (part,target) => {
    const from = part.split('/').slice(0,-1), to = target.split('/');
    while (from.length && to.length && from[0] === to[0]) { from.shift(); to.shift(); }
    return [...from.map(() => '..'),...to].map(encodeURIComponent).join('/');
  };
  const copied = new Map();
  const clonePart = part => {
    if (copied.has(part)) return copied.get(part);
    if (!files[part]) throw new Error("元Excelの図形・コメントを読み込めません。");
    const dot = part.lastIndexOf('.'), stem = dot > part.lastIndexOf('/') ? part.slice(0,dot) : part;
    const extension = part.slice(stem.length);
    let index = 1, next;
    do { next = stem + '_copy' + index++ + extension; } while (files[next] || files[relPath(next)]);
    copied.set(part,next); putPart(next,files[part]);
    const type = (ct.match(/<Override\b[^>]*>/g) || []).find(tag => resolvePart('',attr(tag,'PartName')) === part);
    if (type) ct = ct.replace('</Types>',setAttr(type,'PartName','/'+next)+'</Types>');
    const dependencies = files[relPath(part)];
    if (dependencies) {
      const nextRels = dec(dependencies).replace(/<Relationship\b[^>]*>/g,tag => {
        if (attr(tag,'TargetMode') === 'External') return tag;
        const child = clonePart(resolvePart(part,attr(tag,'Target')));
        return setAttr(tag,'Target',relativePart(next,child));
      });
      putPart(relPath(next),enc(nextRels));
    }
    return next;
  };
  const sourceRels = files[relPath(srcPath)];
  if (sourceRels) {
    const nextRels = dec(sourceRels).replace(/<Relationship\b[^>]*>/g,tag => {
      if (attr(tag,'TargetMode') === 'External') return tag;
      const original = resolvePart(srcPath,attr(tag,'Target'));
      // These parts belong to the copied sheet. Unrelated shared workbook parts
      // (for example tables with global IDs) must not be duplicated blindly.
      const owned = /\/(?:drawing|vmlDrawing|comments|printerSettings)$/.test(attr(tag,'Type'));
      const destination = owned ? clonePart(original) : original;
      return setAttr(tag,'Target',relativePart(newPath,destination));
    });
    putPart(relPath(newPath),enc(nextRels));
  }

  // localSheetId is a zero-based position, not sheetId. Inserting at the front
  // shifts every old scope; copy the source's local names for the new sheet.
  const sourceIndex = sheets.indexOf(first), sourceName = attr(first,'name'), localNames = [];
  const newReference = "'" + safe.replace(/'/g,"''") + "'!";
  const renameReferences = formula => formula.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'!|[^\s!"'()+\-*/^&=<>%,;{}]+!/g,token => {
    if (token.startsWith('"')) return token;
    const name = token.startsWith("'") ? token.slice(1,-2).replace(/''/g,"'") : token.slice(0,-1);
    return name.toLowerCase() === sourceName.toLowerCase() ? newReference : token;
  });
  let nextWorkbook = wbxml.replace(/<definedName\b[^>]*(?:\/>|>[\s\S]*?<\/definedName>)/g,entry => {
    const end = entry.indexOf('>'), opening = entry.slice(0,end+1), local = attr(opening,'localSheetId');
    if (!/^\d+$/.test(local)) return entry;
    if (Number(local) === sourceIndex) {
      const copy = setAttr(opening,'localSheetId',0);
      const body = entry.slice(end+1,-'</definedName>'.length);
      localNames.push(opening.endsWith('/>') ? copy : copy+esc(renameReferences(xmlText(body)))+'</definedName>');
    }
    return setAttr(opening,'localSheetId',Number(local)+1)+entry.slice(end+1);
  });
  if (localNames.length) nextWorkbook = nextWorkbook.replace('</definedNames>',localNames.join('')+'</definedNames>');
  files['xl/workbook.xml'] = enc(nextWorkbook.replace('<sheets>', '<sheets><sheet name="' + esc(safe).replace(/"/g, '&quot;') + '" sheetId="' + newSid + '" r:id="' + newRid + '"/>'));
  files['xl/_rels/workbook.xml.rels'] = enc(rels.replace('</Relationships>',
    '<Relationship Id="' + newRid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + newNum + '.xml"/></Relationships>'));
  files['[Content_Types].xml'] = enc(ct.replace('</Types>',
    '<Override PartName="/xl/worksheets/sheet' + newNum + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'));
  files['xl/styles.xml'] = enc(st);
  files['xl/sharedStrings.xml'] = enc(ss);
  files[newPath] = enc(sheet);
  if (names.indexOf(newPath) < 0) names.push(newPath);
  return { data: await zip(files, names), changed };
}


/* ---------------- Excel 取り込み ---------------- */
// 社内の歌割は「名前・空白・歌詞」の3列を1組として、横に2〜3組並ぶ形。
// 列位置は資料ごとに違うので、中身から名前列と歌詞列を見分ける。
const NAMECELL = /^[^\s、,，・･\/／＋+]{1,4}([\s、,，・･\/／＋+]+[^\s、,，・･\/／＋+]{1,4})*$/;
// セルが「名前の欄」らしいかを 0〜1 で返す。
//   漢字だけの短い語（橋田・吉田光）、A/B のような組の記号、「全」 … 1
//   かなや英字が混じる短い語（この胸・Wow）は歌詞にもあるので … 0.4
//   4文字を超える語が1つでもあれば歌詞 … 0
// 「橋田・相馬＋吉田光・根本」「全（松原＋坂本Oct下）」のような長い並びも名前の欄として通す。
const HAMO_RE = /(ハモ|ハーモニー|コーラス|ｺｰﾗｽ|Cho|cho)/g;
function nameScore(v) {
  if (!v) return 0;
  const s = stripParens(v).replace(HAMO_RE, " ").trim();   // 「広本ハモ」も名前の欄
  if (!s || s.length > 40) return 0;
  const toks = s.split(NAMESEP).filter(Boolean);
  if (!toks.length) return 0;
  let sum = 0;
  for (const t of toks) {
    if (t.length > 4) return 0;
    if (/^(?:全|zenn\b)/i.test(t) || /^[A-Za-z]$/.test(t) || /^[㐀-䶿一-鿿豈-﫿々〆]+$/.test(t)) sum += 1;
    else if (/[぀-ヿ㐀-䶿一-鿿豈-﫿]/.test(t) || /^[A-Za-z]+$/.test(t)) sum += 0.4;
    else return 0;                                   // 記号や数字だけ
  }
  return sum / toks.length;
}
const looksName = (v) => nameScore(v) >= 0.6;

// 新しい歌割は、ファイル名に関係なく先頭のタブから取り込む。
function pickSheet(wb) {
  return wb.SheetNames[0];
}

// Excelの吹き出し（テキストボックス）を読む。煽りがここに書かれていることがある。
function readBubbles(files, sheetIdx) {
  try {
    if (!files) return [];
    const dec3 = (entry) => new TextDecoder().decode(new Uint8Array(entry.content));
    const relPath = "xl/worksheets/_rels/sheet" + (sheetIdx + 1) + ".xml.rels";
    if (!files[relPath]) return [];
    const m = /Target="([^"]*drawings\/drawing\d+\.xml)"/.exec(dec3(files[relPath]));
    if (!m) return [];
    const key = "xl/" + m[1].replace(/^\.\.\//, "");
    if (!files[key]) return [];
    const x = dec3(files[key]);
    const out = [];
    const re2 = /<xdr:(?:two|one)CellAnchor[\s\S]*?<\/xdr:(?:two|one)CellAnchor>/g;
    let g;
    while ((g = re2.exec(x))) {
      const seg = g[0];
      const f2 = /<xdr:from>[\s\S]*?<xdr:col>(\d+)<\/xdr:col>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>/.exec(seg);
      if (!f2) continue;
      const t = (seg.match(/<a:t>([^<]*)<\/a:t>/g) || []).map((y) => y.replace(/<[^>]+>/g, "")).join("");
      const txt = t.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
      if (txt) out.push({ c: Number(f2[1]), r: Number(f2[2]), t: txt });
    }
    return out;
  } catch (e) { return []; }
}

function trimExcelRange(sheet) {
  let row = -1, col = -1;
  // Avoid a second array of every styled cell on memory-constrained phones.
  for (const address in sheet) {
    if (!Object.prototype.hasOwnProperty.call(sheet,address)) continue;
    const cell = sheet[address];
    if (!/^[A-Z]+[1-9]\d*$/.test(address) || cell.v == null || String(cell.v).trim() === "") continue;
    const at = XLSX.utils.decode_cell(address);
    row = Math.max(row, at.r); col = Math.max(col, at.c);
  }
  if (row >= 0) sheet["!ref"] = XLSX.utils.encode_range({s:{r:0,c:0},e:{r:row,c:col}});
  else delete sheet["!ref"];
}

async function parseXLSX(file, buf, local) {
  const namesOf = local?.namesOf || splitNames;
  const raw0 = buf || new Uint8Array(await file.arrayBuffer());
  // Check the same compressed/expanded bounds as original storage, BEFORE
  // SheetJS allocates the uncompressed files and parses their styles.
  if (!local?.workbook && !startupExcelWithinBudget(raw0 instanceof Uint8Array ? raw0 : new Uint8Array(raw0)))
    throw new Error("Excelのサイズまたは内部形式を確認できません。歌割シートだけを別のExcelに保存して選んでください。");
  // cellStyles を付けると、セルの塗りつぶしの色が読める。
  // 歌割表ではワンハーフでカットした箇所をグレーで塗ってあるので、それを歌詞から外す。
  let wb=local?.workbook;
  if(!wb){try { wb = XLSX.read(raw0, { sheets: 0, type: "array", cellStyles: true, bookFiles: true }); }
  catch (e) { wb = XLSX.read(raw0, { sheets: 0, type: "array", bookFiles: true }); }}
  const pickedName = local?.sheetName || pickSheet(wb);
  const sh = wb.Sheets[pickedName];
  if (!sh) throw new Error("先頭のタブを読み取れません。");
  trimExcelRange(sh);
  // A single stray value at the far corner can expand a tiny workbook into
  // billions of blank cells. Never truncate a song or silently drop a row.
  if (sh["!ref"]) {
    const end = XLSX.utils.decode_range(sh["!ref"]).e;
    if (end.r >= 20000 || end.c >= 512 || (end.r + 1) * (end.c + 1) > 1500000)
      throw new Error("歌割のセル範囲が広すぎます（" + sh["!ref"] + "）。表から離れたセルに値が残っていないか確認してください。");
  }
  const bubbles = readBubbles(wb.files, wb.SheetNames.indexOf(pickedName));
  const isGray = (ri, ci) => {
    const cell = sh[XLSX.utils.encode_cell({ r: ri, c: ci })];
    const f = cell && cell.s && (cell.s.fgColor || (cell.s.fill && cell.s.fill.fgColor));
    let rgb = f && f.rgb;
    if (!rgb || typeof rgb !== "string") return false;
    if (rgb.length === 8) rgb = rgb.slice(2);            // 先頭は透明度
    if (rgb.length !== 6) return false;
    const R = parseInt(rgb.slice(0, 2), 16), G = parseInt(rgb.slice(2, 4), 16), B = parseInt(rgb.slice(4, 6), 16);
    if ([R, G, B].some((x) => isNaN(x))) return false;
    // 色味が無く（R≒G≒B）、白でも黒でもない＝グレー
    const flat = Math.abs(R - G) < 18 && Math.abs(G - B) < 18 && Math.abs(R - B) < 18;
    const mid = R > 0x40 && R < 0xF0;
    return flat && mid;
  };
  const grid = XLSX.utils.sheet_to_json(sh, { header: 1, blankrows: true, defval: "" })
    .map((r) => (r || []).map((v) => String(v == null ? "" : v).replace(/\s*\n\s*/g, " ")));
  const w = grid.reduce((m, r) => Math.max(m, r.length), 0);
  grid.forEach((r) => { while (r.length < w) r.push(""); });

  // 列ごとに「名前の欄」か「歌詞の欄」かを見分ける。
  // 「全」が結合セルで1つしか入っていない列もあるので、値の数では切らない。
  const kind = [];
  const colVals = [];
  for (let c = 0; c < w; c++) {
    const vals = grid.map((r) => cleanText(r[c])).filter(Boolean);
    colVals.push(vals);
    if (!vals.length) { kind.push("."); continue; }
    const sc = vals.reduce((a, v) => a + nameScore(v), 0) / vals.length;
    kind.push(sc >= 0.6 ? "N" : "L");
  }
  // REC drafts use the assignment column for head counts instead of names.
  // Keep this opt-in: microphone numbers and ordinary LIVE sheets retain their interpretation.
  const predictedCols = new Set();
  if (local?.recording && !/マイク|ﾏｲｸ|番号/i.test(pickedName)) {
    const count = value => /^[1-9]\d?(?:人)?$/.test(String(value).normalize("NFKC").trim());
    for (let c = 0; c < w; c++) {
      const vals = colVals[c];
      if (!vals.some(count) || !vals.every(v => count(v) || /^(?:[ABＡＢ]|全)$/.test(v))) continue;
      if (![c+1,c+2].some(d => d < w && kind[d] === "L" && colVals[d].some(v => !count(v) && nameScore(v) < 0.6))) continue;
      predictedCols.add(c);kind[c] = "N";
    }
  }
  // 名前列の右隣（2列以内）にある歌詞列を組にする。1つの歌詞列は1つの組にしか入れない。
  const blocks = [];
  const usedL = new Set();
  for (let c = 0; c < w; c++) {
    if (kind[c] !== "N") continue;
    for (let d = c + 1; d < Math.min(c + 3, w); d++) {
      if (kind[d] === "N") break;                    // 名前列が続く時は、その先の歌詞列は次の名前列のもの
      if (kind[d] === "L" && !usedL.has(d)) { blocks.push([c, d]); usedL.add(d); break; }
    }
  }
  if (!blocks.length) {
    const L = kind.indexOf("L");
    if (L >= 0) { blocks.push([L === 0 ? -1 : Math.max(0, L - 2), L]); usedL.add(L); }
  }
  // 名前の付いていない歌詞列（右側の WOW WOW など）も落とさない。
  // 左隣が空の列なら、そこを（空の）名前列として組にする。担当は空のまま。
  for (let c = 0; c < w; c++) {
    if (kind[c] !== "L" || usedL.has(c)) continue;
    const nc = c - 1;
    if (nc < 0 || kind[nc] !== ".") continue;
    blocks.push([nc, c]); usedL.add(c);
  }
  if (!blocks.length && colVals.filter(v => v.length).length === 1) blocks.push([-1, colVals.findIndex(v => v.length)]);
  blocks.sort((a, b) => a[0] - b[0]);
  const orphan = new Set();
  blocks.forEach(([nc, lc], bi) => { if (nc < 0 || kind[nc] === ".") orphan.add(bi); });
  // 歌詞列のすぐ右にある「名前だけの列」は、ハモなどの追加担当とみなす
  const inBlock = new Set();
  blocks.forEach(([a, b]) => { inBlock.add(a); inBlock.add(b); });
  const annex = blocks.map(() => []);
  // ただし「橋田｜根本」のように、名前だけの列が2つ並んで同じ行に1人ずつ入っている表は
  // メンバーと研修生の組み合わせの一覧（凡例）なので、ハモとしては読まない。
  const rowsOf = (c) => grid.map((r, i) => (cleanText(r[c]) ? i : -1)).filter((i) => i >= 0);
  const singleNames = (c) => colVals[c].every((v) => namesOf(v).length === 1);
  const isLegendPair = (c1, c2) => {
    if (kind[c1] !== "N" || kind[c2] !== "N") return false;
    const r1 = rowsOf(c1), r2 = rowsOf(c2);
    if (r1.length < 4 || r1.length !== r2.length || r1.some((v, i) => v !== r2[i])) return false;
    if (!singleNames(c1) || !singleNames(c2)) return false;
    const n1 = colVals[c1].map((v) => namesOf(v)[0]), n2 = colVals[c2].map((v) => namesOf(v)[0]);
    if (new Set(n1).size !== n1.length || new Set(n2).size !== n2.length) return false;
    return !n1.some((n) => n2.includes(n));
  };
  blocks.forEach(([nc, lc], bi) => {
    const cand = [];
    for (let c = lc + 1; c < Math.min(lc + 3, w); c++) {
      if (inBlock.has(c) || kind[c] !== "N") continue;
      cand.push(c);
    }
    if (cand.length === 2 && isLegendPair(cand[0], cand[1])) return;
    cand.forEach((c) => { annex[bi].push(c); inBlock.add(c); });
  });
  const HAMO = /(ハモ|ハーモニー|コーラス|ｺｰﾗｽ|Cho|cho)/gi;

  const CREDIT = /作詞|作曲|編曲|訳詞|Words|Music|Arr/i;
  const col = (n) => { if (n < 0) return ""; let t = ""; n++; while (n > 0) { const m = (n - 1) % 26; t = String.fromCharCode(65 + m) + t; n = (n - m - 1) / 26; } return t; };
  const head = [];
  const rows = [];
  let lead = [];              // 作家名より前の、名前の付いていない行（題名・副題）
  const bubbleAt = {};
  bubbles.forEach((b) => { (bubbleAt[b.r] = bubbleAt[b.r] || []).push(b.t); });
  let cutRows = 0;            // グレー＝ワンハーフでカットした行
  const pend = [];            // まだ入れていない煽り
  const flushPend = () => {
    while (pend.length) rows.push(["煽り", softText(pend.shift()), "", "", "", "", "煽り", ""]);
  };
  // 見出し（曲名・作家・メンバー一覧）は、どの組でも最初の名前が出る行より上にある
  let bodyStart = grid.length;
  blocks.forEach(([nc, lc], bi) => {
    if (orphan.has(bi)) return;
    for (let ri = 0; ri < grid.length; ri++) {
      const v = cleanText(grid[ri][nc] || "");
      if (v && (nameScore(v) >= 0.6 || predictedCols.has(nc))) { bodyStart = Math.min(bodyStart, ri); break; }
    }
  });
  blocks.forEach(([nc, lc], bi) => {
    const noName = orphan.has(bi);   // 名前列の無い組（担当は空のまま入れる）
    let topRun = !noName;     // まだ名前が出ていない（＝見出しの範囲）
    grid.forEach((r, ri) => {
      let nv = cleanText(r[nc] || "");
      let nvRaw = softText(r[nc] || "");
      const lv = softText(r[lc] || "");
      // 「（Hey）全」は全員の掛け声。「全」を頭にして、全員の行として扱えるようにする
      const hm = /^[（(]([^）)]*)[）)]\s*(全.*)$/.exec(nv);
      if (hm) nv = hm[2] + "(" + hm[1] + ")";
      // 「（空欄） A  吉田・服部…」のように、間の列にブロック名が書かれていることがある
      if (!nv && lv) {
        for (let c = nc + 1; c < lc; c++) {
          const v2 = cleanText(r[c] || "");
          if (v2 && v2.length <= 2) { nv = v2; nvRaw = softText(r[c] || ""); break; }
        }
      }
      const ac = annex[bi].find((c) => cleanText(r[c] || ""));
      const extraRaw = ac != null ? cleanText(r[ac] || "") : "";
      const extraCell = ac != null ? col(ac) + (ri + 1) : "";
      if (!nv && !lv) {
        // 空行は見出しの連なりを切らない（題名の上に空行がある資料もある）
        flushPend();
        // 空行（番地つき）。続けて空く分はあとで1つにまとめる。
        if (rows.length) rows.push(["", "", col(nc) + (ri + 1), col(lc) + (ri + 1), "", "", "", "", "blank"]);
        return;
      }
      if (!nv && CREDIT.test(lv)) { head.push(lv); lead.forEach((x) => head.unshift(x[1])); lead = []; return; }
      // ワンハーフでカットした箇所（グレー）は、行の位置がExcelとずれないよう残しつつ「カット」の印をつける
      const cut = !!(lv && isGray(ri, lc));
      if (cut) cutRows++;
      if (bi === 0 && bubbleAt[ri]) {
        // 吹き出し（煽り）は別の行として入れる。ただしすぐには入れない。
        // ひとつの歌割のまとまり（名前の無い続きの行）の途中に割り込ませると
        // まとまりが分断されるので、まとまりが終わるまで持っておく。
        bubbleAt[ri].forEach((t2) => pend.push(t2));
        delete bubbleAt[ri];
      }
      // 新しいまとまりが始まる行の手前で、持っていた煽りを出す
      if (pend.length && nv) flushPend();
      // 名前列の上のほうに「2026年9月研修生発表会」のような見出しだけが入っていることがある
      if (nv && !lv && topRun && nameScore(nv) < 0.6 && !predictedCols.has(nc)) { head.push(nvRaw); return; }
      if (nv) topRun = false;
      // いちばん上から続く、名前の無い行は見出し（曲名・メンバー一覧など）
      if (!nv && topRun && bi > 0 && ri < bodyStart) { head.push(lv); return; }
      if (!nv && !noName && !rows.length && lead.length < 3 && ri < bodyStart) { lead.push(["→", lv, col(nc) + (ri + 1), col(lc) + (ri + 1), "", "", "", ""]); return; }
      // 名前がまだ一度も出ていない組の歌詞は、前の組の担当を引き継がず、担当なしで入れる
      rows.push([nv || (noName || topRun || typeof AbsenceChanges !== 'undefined' && AbsenceChanges.heading({t:lv,label:nv,extraRaw}) ? "" : "→"), lv, col(nc) + (ri + 1), col(lc) + (ri + 1), extraRaw, extraCell, nvRaw, softText(ac != null ? (r[ac] || "") : ""), cut ? "cut" : "", ...(predictedCols.has(nc) ? ["predicted"] : [])]);
    });
    flushPend();
  });
  // 作家名が見つからなかった場合、拾っておいた行は歌詞に戻す
  lead.reverse().forEach((x) => rows.unshift(x));
  // 一番左のシートを読んでいる
  const sheetName = pickedName;
  // マイク番号のシートは歌割と同じ並びで、名前の代わりに番号が入っている。
  // 書き出しの時に、そちらも直せるよう覚えておく。
  const micName = local?.inspectOriginal ? wb.SheetNames.find((n) => n !== pickedName && /マイク|ﾏｲｸ/i.test(n)) || "" : "";
  // どの行にも当てはまらなかった吹き出しは、最後にまとめて入れる
  Object.keys(bubbleAt).forEach((k) => bubbleAt[k].forEach((t2) => rows.push(["煽り", softText(t2), "", "", "", "", "煽り", ""])));
  const parsed0 = finalize(cleanName(file.name), head.join("　"), rows, namesOf);
  if (!parsed0.lines.some(r => r[1] && r[1].trim())) throw new Error("Excelに読み取れる歌詞がありません。");
  if (cutRows) parsed0.cutRows = cutRows;   // グレー＝カットとして外した行数
  parsed0.sheetName = sheetName;
  parsed0.micSheet = micName;
  if (micName) {
    // 名前 ↔ マイク番号 の対応を、同じ行の同じ列から拾う
    const msh = wb.Sheets[micName];
    const mg = XLSX.utils.sheet_to_json(msh, { header: 1, blankrows: true, defval: "" })
      .map((r) => (r || []).map((v) => String(v == null ? "" : v).trim()));
    const map = {};
    grid.forEach((r, ri) => {
      const mr = mg[ri]; if (!mr) return;
      r.forEach((v, ci) => {
        const nm = cleanText(v), mv = mr[ci];
        if (!nm || !mv || nm === mv) return;
        if (!looksName(nm)) return;
        namesOf(nm).forEach((one) => { if (!map[one]) map[one] = mv; });
      });
    });
    parsed0.micMap = map;
  }
  return parsed0;
}

/* ---------------- Excel の見た目を読む ---------------- */
// 取り込み時に保管した元の .xlsx から、塗り・罫線・結合・列幅・行の高さ・文字の書式を
// そのまま拾う。紙／PDFで「元のExcelと同じ見た目」に組むために使う。
// SheetJS（無料版）は書式を読まないので、中のXMLを自分で読む。
const XL_INDEXED = ["000000","FFFFFF","FF0000","00FF00","0000FF","FFFF00","FF00FF","00FFFF",
  "000000","FFFFFF","FF0000","00FF00","0000FF","FFFF00","FF00FF","00FFFF",
  "800000","008000","000080","808000","800080","008080","C0C0C0","808080",
  "9999FF","993366","FFFFCC","CCFFFF","660066","FF8080","0066CC","CCCCFF",
  "000080","FF00FF","FFFF00","00FFFF","800080","800000","008080","0000FF",
  "00CCFF","CCFFFF","CCFFCC","FFFF99","99CCFF","FF99CC","CC99FF","FFCC99",
  "3366FF","33CCCC","99CC00","FFCC00","FF9900","FF6600","666699","969696",
  "003366","339966","003300","333300","993300","993366","333399","333333"];
const XL_THEME_ORDER = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];

// 色に明るさの補正（tint）をかける。Excelと同じHSLの明度で計算する。
function xlTint(hex, tint) {
  if (!tint) return hex;
  let r = parseInt(hex.slice(0, 2), 16) / 255, g = parseInt(hex.slice(2, 4), 16) / 255, b = parseInt(hex.slice(4, 6), 16) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  let hh = 0, s = 0, l = (mx + mn) / 2;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) hh = (g - b) / d + (g < b ? 6 : 0);
    else if (mx === g) hh = (b - r) / d + 2;
    else hh = (r - g) / d + 4;
    hh /= 6;
  }
  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  const f = (p, q, t) => { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; };
  let R, G, B;
  if (s === 0) R = G = B = l;
  else { const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; R = f(p, q, hh + 1 / 3); G = f(p, q, hh); B = f(p, q, hh - 1 / 3); }
  const hx = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0").toUpperCase();
  return hx(R) + hx(G) + hx(B);
}

async function parseXlsxLook(raw, sheetName) {
  if (typeof DOMParser === "undefined") return null;
  const { files } = await unzip(raw);
  const txt = (p) => (files[p] ? new TextDecoder().decode(files[p]) : "");
  const X = (s) => new DOMParser().parseFromString(s, "application/xml");
  const Q = (el, tag) => Array.from(el ? el.getElementsByTagNameNS("*", tag) : []);
  const Q1 = (el, tag) => (el ? el.getElementsByTagNameNS("*", tag)[0] : null) || null;
  const A = (el, k, d) => (el && el.hasAttribute(k)) ? el.getAttribute(k) : d;

  // どのシートか（名前 → rId → ファイル）
  const wbx = X(txt("xl/workbook.xml"));
  const rels = X(txt("xl/_rels/workbook.xml.rels"));
  const relMap = {};
  Q(rels, "Relationship").forEach((r) => { relMap[A(r, "Id", "")] = A(r, "Target", ""); });
  const sheets = Q(wbx, "sheet");
  let sh = sheets.find((s) => A(s, "name", "") === sheetName) || sheets[0];
  if (!sh) return null;
  const rid = sh.getAttribute("r:id") || sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || "";
  let target = relMap[rid] || "worksheets/sheet1.xml";
  target = target.replace(/^\/?xl\//, "").replace(/^\//, "");
  const sheetPath = "xl/" + target;
  if (!files[sheetPath]) return null;

  // テーマの色
  const theme = {};
  const thx = X(txt("xl/theme/theme1.xml"));
  const cs = Q1(thx, "clrScheme");
  if (cs) Array.from(cs.children || []).forEach((n) => {
    const nm = n.localName;
    const sys = Q1(n, "sysClr"), srgb = Q1(n, "srgbClr");
    theme[nm] = (sys && A(sys, "lastClr", null)) || (srgb && A(srgb, "val", null)) || null;
  });
  const colorOf = (el) => {
    if (!el) return null;
    if (A(el, "auto", null) === "1") return null;
    let hex = null;
    if (el.hasAttribute("rgb")) { hex = A(el, "rgb", ""); if (hex.length === 8) hex = hex.slice(2); }
    else if (el.hasAttribute("theme")) { const k = XL_THEME_ORDER[Number(A(el, "theme", "0"))]; hex = theme[k] || null; }
    else if (el.hasAttribute("indexed")) hex = XL_INDEXED[Number(A(el, "indexed", "0"))] || null;
    if (!hex || hex.length !== 6) return null;
    const tint = Number(A(el, "tint", "0")) || 0;
    return "#" + xlTint(hex.toUpperCase(), tint);
  };

  // 書式（フォント・塗り・罫線・配置）
  const stx = X(txt("xl/styles.xml"));
  const fontOf = (fe) => {
    if (!fe) return {};
    const o = {};
    const sz = Q1(fe, "sz"); if (sz) o.sz = Number(A(sz, "val", "11"));
    const nm = Q1(fe, "name"); if (nm) o.name = A(nm, "val", "");
    if (Q1(fe, "b")) o.b = A(Q1(fe, "b"), "val", "1") !== "0";
    if (Q1(fe, "i")) o.i = A(Q1(fe, "i"), "val", "1") !== "0";
    if (Q1(fe, "u")) o.u = A(Q1(fe, "u"), "val", "single") !== "none";
    if (Q1(fe, "strike")) o.strike = A(Q1(fe, "strike"), "val", "1") !== "0";
    const c = colorOf(Q1(fe, "color")); if (c) o.color = c;
    return o;
  };
  const fonts = Q(Q1(stx, "fonts"), "font").map(fontOf);
  const fills = Q(Q1(stx, "fills"), "fill").map((fe) => {
    const p = Q1(fe, "patternFill");
    if (!p) return null;
    const pt = A(p, "patternType", "none");
    if (pt === "none") return null;
    const fg = colorOf(Q1(p, "fgColor")), bg = colorOf(Q1(p, "bgColor"));
    if (pt === "solid") return fg || bg || null;
    // 網掛けは、色を薄めて塗っておく
    return fg ? "#" + xlTint(fg.slice(1), 0.5) : (bg || null);
  });
  const BW = { thin: "1px solid", medium: "2px solid", thick: "3px solid", hair: "1px solid", dashed: "1px dashed", mediumDashed: "2px dashed",
    dotted: "1px dotted", double: "3px double", dashDot: "1px dashed", mediumDashDot: "2px dashed", dashDotDot: "1px dashed", mediumDashDotDot: "2px dashed", slantDashDot: "2px dashed" };
  const borders = Q(Q1(stx, "borders"), "border").map((be) => {
    const o = {};
    ["left", "right", "top", "bottom"].forEach((side) => {
      const s = Q1(be, side);
      const st = s && A(s, "style", "");
      if (!st || !BW[st]) return;
      const c = colorOf(Q1(s, "color")) || "#000";
      o[side] = BW[st] + " " + c;
    });
    return o;
  });
  const xfs = Q(Q1(stx, "cellXfs"), "xf").map((xe) => {
    const al = Q1(xe, "alignment");
    return {
      font: fonts[Number(A(xe, "fontId", "0"))] || fonts[0] || {},
      fill: fills[Number(A(xe, "fillId", "0"))] || null,
      border: borders[Number(A(xe, "borderId", "0"))] || {},
      h: al ? A(al, "horizontal", "") : "", v: al ? A(al, "vertical", "") : "",
      wrap: al ? A(al, "wrapText", "0") === "1" : false,
      rot: al ? Number(A(al, "textRotation", "0")) : 0,
      indent: al ? Number(A(al, "indent", "0")) : 0,
    };
  });
  const defFont = fonts[0] || { sz: 11, name: "" };

  // 共有文字列（部分ごとの色・太字も拾う）。読み仮名（rPh）は文字ではないので拾わない。
  const T = (el) => Q(el, "t").filter((t) => { for (let p = t.parentNode; p && p !== el; p = p.parentNode) if (p.localName === "rPh") return false; return true; })
    .map((t) => t.textContent).join("");
  const sst = Q(X(txt("xl/sharedStrings.xml")), "si").map((si) => {
    const runs = Q(si, "r");
    if (!runs.length) return [{ t: T(si), f: {} }];
    return runs.map((r) => ({ t: T(r), f: fontOf(Q1(r, "rPr")) }));
  });

  // シート本体
  const sx = X(txt(sheetPath));
  const fmt = Q1(sx, "sheetFormatPr");
  const defRowPt = Number(A(fmt, "defaultRowHeight", "0")) || (/ゴシック|明朝|Meiryo|メイリオ|Yu|游|MS/i.test(defFont.name || "") ? 18.75 : 15);
  // 1文字ぶんの幅（px）。日本語フォントは少し広い。
  const mdw = /ゴシック|明朝|Meiryo|メイリオ|Yu|游|MS/i.test(defFont.name || "") ? 8 : 7;
  const defColW = Number(A(fmt, "defaultColWidth", "0")) || (Number(A(fmt, "baseColWidth", "8")) + 5 / mdw);
  const colPx = (w) => Math.trunc(((256 * w + Math.trunc(128 / mdw)) / 256) * mdw);
  const view = Q1(sx, "sheetView");
  const showGrid = !view || A(view, "showGridLines", "1") !== "0";

  const colDefs = [];
  Q(Q1(sx, "cols"), "col").forEach((c) => {
    const mn = Number(A(c, "min", "1")), mx = Number(A(c, "max", "1"));
    for (let i = mn; i <= mx && i <= 500; i++) colDefs[i - 1] = { w: Number(A(c, "width", defColW)), hidden: A(c, "hidden", "0") === "1", s: Number(A(c, "style", "-1")) };
  });

  const cellRef = (a) => { const m = /^([A-Z]+)(\d+)$/.exec(a || ""); if (!m) return null; let n = 0; for (let i = 0; i < m[1].length; i++) n = n * 26 + (m[1].charCodeAt(i) - 64); return { c: n - 1, r: Number(m[2]) - 1 }; };
  const merges = Q(Q1(sx, "mergeCells"), "mergeCell").map((m) => {
    const [a, b] = A(m, "ref", "").split(":");
    const p = cellRef(a), q = cellRef(b || a);
    return p && q ? { r0: p.r, c0: p.c, r1: q.r, c1: q.c } : null;
  }).filter(Boolean);

  const rows = [];
  let maxC = -1, maxR = -1;
  Q(Q1(sx, "sheetData"), "row").forEach((re) => {
    const ri = Number(A(re, "r", "0")) - 1;
    if (ri < 0 || ri > 2000) return;
    const row = { r: ri, ht: A(re, "ht", null) != null ? Number(A(re, "ht", "0")) : null, hidden: A(re, "hidden", "0") === "1", cells: {} };
    Q(re, "c").forEach((ce) => {
      const p = cellRef(A(ce, "r", ""));
      if (!p) return;
      const s = Number(A(ce, "s", "0"));
      const t = A(ce, "t", "n");
      let runs = null;
      const ve = Q1(ce, "v");
      if (t === "s") { const k = Number(ve ? ve.textContent : "-1"); runs = sst[k] || null; }
      else if (t === "inlineStr") { const is = Q1(ce, "is"); runs = is ? (Q(is, "r").length ? Q(is, "r").map((r) => ({ t: T(r), f: fontOf(Q1(r, "rPr")) })) : [{ t: T(is), f: {} }]) : null; }
      else if (ve) {
        let v = ve.textContent;
        if (t === "b") v = v === "1" ? "TRUE" : "FALSE";
        else if (t === "n" && /^-?\d+\.\d{6,}$/.test(v)) v = String(Math.round(Number(v) * 10000) / 10000);
        runs = [{ t: v, f: {} }];
      }
      const text = runs ? runs.map((x) => x.t).join("") : "";
      const xf = xfs[s] || xfs[0] || {};
      const has = text || xf.fill || Object.keys(xf.border || {}).length;
      if (!has) return;
      row.cells[p.c] = { s, runs, text, xf, num: t === "n" && !!ve };
      if (text || xf.fill) { if (p.c > maxC) maxC = p.c; if (ri > maxR) maxR = ri; }
    });
    rows[ri] = row;
  });
  merges.forEach((m) => { if (m.c1 > maxC) maxC = m.c1; if (m.r1 > maxR) maxR = m.r1; });
  if (maxC < 0 || maxR < 0) return null;

  // 吹き出し・図形（煽りなど）
  const shapes = [];
  try {
    const relPath = sheetPath.replace(/worksheets\/([^/]+)$/, "worksheets/_rels/$1.rels");
    const m = /Target="([^"]*drawings\/drawing\d+\.xml)"/.exec(txt(relPath));
    if (m) {
      const dx = X(txt("xl/" + m[1].replace(/^\.\.\//, "").replace(/^\/?xl\//, "")));
      const EMU = 9525;
      const anchors = Q(dx, "twoCellAnchor").concat(Q(dx, "oneCellAnchor"));
      anchors.forEach((an) => {
        const fr = Q1(an, "from"), to = Q1(an, "to"), ext = Q1(an, "ext");
        if (!fr) return;
        const num = (el, tag) => Number((Q1(el, tag) || {}).textContent || 0);
        const sp = Q1(an, "sp");
        if (!sp) return;
        const paras = Q(Q1(sp, "txBody"), "p").map((p) => Q(p, "t").map((t) => t.textContent).join(""));
        const text = paras.join("\n").trim();
        if (!text) return;
        const spPr = Q1(sp, "spPr");
        let bg = "#FFFFFF", ln = "#555555";
        const sf = spPr ? Array.from(spPr.children || []).find((x) => x.localName === "solidFill") : null;
        if (sf) { const c = Q1(sf, "srgbClr"); if (c) bg = "#" + A(c, "val", "FFFFFF"); const sc = Q1(sf, "schemeClr"); if (sc && theme[A(sc, "val", "")]) bg = "#" + theme[A(sc, "val", "")]; }
        const lnEl = Q1(spPr, "ln");
        if (lnEl) { const c = Q1(lnEl, "srgbClr"); if (c) ln = "#" + A(c, "val", "555555"); if (Q1(lnEl, "noFill")) ln = "transparent"; }
        const rpr = Q1(sp, "rPr");
        const fsz = rpr && A(rpr, "sz", null) ? Number(A(rpr, "sz", "1100")) / 100 : (defFont.sz || 11);
        const shape = { c0: num(fr, "col"), c0off: num(fr, "colOff") / EMU, r0: num(fr, "row"), r0off: num(fr, "rowOff") / EMU, text, bg, ln, sz: fsz };
        if (to) { shape.c1 = num(to, "col"); shape.c1off = num(to, "colOff") / EMU; shape.r1 = num(to, "row"); shape.r1off = num(to, "rowOff") / EMU; }
        else if (ext) { shape.cx = Number(A(ext, "cx", "0")) / EMU; shape.cy = Number(A(ext, "cy", "0")) / EMU; }
        shapes.push(shape);
      });
    }
  } catch (e) { /* 図形は無くても表は出せる */ }

  return { rows, merges, colDefs, defColW, colPx, defRowPt, maxC, maxR, showGrid, defFont, shapes };
}

// 部分ごとの書式 → CSS
function xlRunCSS(f, base) {
  const o = [];
  const b = f.b != null ? f.b : base.b, i = f.i != null ? f.i : base.i, u = f.u != null ? f.u : base.u;
  if (f.color) o.push("color:" + f.color);
  if (f.sz && f.sz !== base.sz) o.push("font-size:" + (f.sz * 96 / 72).toFixed(1) + "px");
  if (f.name && f.name !== base.name) o.push(`font-family:'${f.name.replace(/['"]/g, "")}'`);
  if (b != null && b !== !!base.b) o.push("font-weight:" + (b ? "700" : "400"));
  if (i) o.push("font-style:italic");
  if (u) o.push("text-decoration:underline");
  if (f.strike) o.push("text-decoration:line-through");
  return o.join(";");
}

// 歌詞の文字ごとの書式。取り込み時の整形（改行→空白、余分な空白の圧縮）を
// 同じ順で文字の並びに施し、l.t と一致した時だけ使う。
function xlCharStyles(runs, base, want) {
  if (!runs || !want) return null;
  let arr = [];
  runs.forEach((r) => Array.from(r.t).forEach((ch) => arr.push({ ch, st: xlRunCSS(r.f, base) })));
  const rep = (re, to) => {
    const s = arr.map((x) => x.ch).join("");
    const out = [];
    let last = 0, m;
    re.lastIndex = 0;
    // 文字の位置（UTF-16）→ 配列の位置
    const idx = []; let p = 0; arr.forEach((x, k) => { idx[p] = k; p += x.ch.length; }); idx[p] = arr.length;
    while ((m = re.exec(s))) {
      const a = idx[m.index], b = idx[m.index + m[0].length];
      if (a == null || b == null) return;
      for (let k = last; k < a; k++) out.push(arr[k]);
      const t = typeof to === "function" ? to(m[0]) : to;
      Array.from(t).forEach((ch) => out.push({ ch, st: arr[a] ? arr[a].st : "" }));
      last = b;
      if (!m[0].length) re.lastIndex++;
    }
    for (let k = last; k < arr.length; k++) out.push(arr[k]);
    arr = out;
  };
  rep(/\s*\n\s*/g, " ");
  rep(/[\u2E80-\u2FDF\uFF66-\uFF9F]+/g, (t) => (t.normalize ? t.normalize("NFKC") : t));
  rep(/\(cid:\d+\)/g, "");
  rep(/[\uFFFD\u0000-\u001F\uE000-\uF8FF]/g, " ");
  rep(/[ \t\u00A0]+/g, " ");
  while (arr.length && /\s/.test(arr[0].ch)) arr.shift();
  while (arr.length && /\s/.test(arr[arr.length - 1].ch)) arr.pop();
  if (arr.map((x) => x.ch).join("") !== want) return null;
  return arr.map((x) => x.st);
}

// 読んだ見た目は曲ごとに覚えておく（null＝元のExcelが無い）
const XLOOK = {};
async function ensureLooks(songs) {
  const todo = songs.filter((so) => (so.xls || so.xlsSourceId || so.sheetName) && XLOOK[so.id] === undefined);
  if (!todo.length) return false;
  for (const so of todo) {
    XLOOK[so.id] = null;
    try {
      const blob = await getOriginalExcel(so);
      if (!blob) continue;
      XLOOK[so.id] = await parseXlsxLook(new Uint8Array(await blob.arrayBuffer()), so.sheetName || "");
    } catch (e) { XLOOK[so.id] = null; }
  }
  return true;
}

// 元のExcelそのままの表を組む。歌詞・名前のセルには、今の画面と同じ印（下線・タグ・欠席の差し替え）を重ねる。
// cellFn(l, i, charStyles) / nameFn(l, i) は viewPrint のもの。
function xlLookHTML(so, look, fx) {
  const rowPx = (rw) => ((rw && rw.ht != null ? rw.ht : look.defRowPt) * 96 / 72);
  const cols = [];
  for (let c = 0; c <= look.maxC; c++) {
    const d = look.colDefs[c];
    cols.push(d && d.hidden ? 0 : look.colPx(d ? d.w : look.defColW));
  }
  const rowsPx = [];
  for (let r = 0; r <= look.maxR; r++) { const rw = look.rows[r]; rowsPx.push(rw && rw.hidden ? 0 : rowPx(rw)); }
  const totalW = cols.reduce((a, b) => a + b, 0);
  const totalH = rowsPx.reduce((a, b) => a + b, 0);

  const covered = {}, mergeAt = {};
  look.merges.forEach((m) => {
    mergeAt[m.r0 + ":" + m.c0] = m;
    for (let r = m.r0; r <= m.r1; r++) for (let c = m.c0; c <= m.c1; c++) if (r !== m.r0 || c !== m.c0) covered[r + ":" + c] = true;
  });
  const base = look.defFont || {};
  const famOf = (f) => `'${(f.name || base.name || "").replace(/['"]/g, "")}','Hiragino Sans','Yu Gothic','Meiryo',sans-serif`;
  const colName = (c) => { let t = ""; c++; while (c > 0) { const m = (c - 1) % 26; t = String.fromCharCode(65 + m) + t; c = (c - m - 1) / 26; } return t; };

  const runsHTML = (runs, bf) => (runs || []).map((r) => {
    const css = xlRunCSS(r.f, bf);
    const t = h(r.t);
    return css ? `<span style="${css}">${t}</span>` : t;
  }).join("");

  const trs = [];
  for (let r = 0; r <= look.maxR; r++) {
    const rw = look.rows[r];
    if (rw && rw.hidden) continue;
    const tds = [];
    for (let c = 0; c <= look.maxC; c++) {
      if (covered[r + ":" + c]) continue;
      const d = look.colDefs[c];
      if (d && d.hidden) continue;
      const cell = rw && rw.cells[c];
      const xf = (cell && cell.xf) || {};
      const m = mergeAt[r + ":" + c];
      const addr = colName(c) + (r + 1);
      const hit = fx.at(addr);
      const st = [];
      // 罫線は紙には引かない（塗り・文字・並びだけを再現する）
      if (xf.fill) st.push("background:" + xf.fill);
      const f = xf.font || base;
      st.push("font-family:" + famOf(f));
      st.push("font-size:" + ((f.sz || base.sz || 11) * 96 / 72).toFixed(1) + "px");
      if (f.b) st.push("font-weight:700");
      if (f.i) st.push("font-style:italic");
      if (f.u) st.push("text-decoration:underline");
      if (f.color) st.push("color:" + f.color);
      const hz = xf.h || (cell && cell.num ? "right" : "left");
      st.push("text-align:" + (hz === "centerContinuous" || hz === "center" ? "center" : hz === "right" ? "right" : "left"));
      st.push("vertical-align:" + (xf.v === "top" ? "top" : xf.v === "center" ? "middle" : "bottom"));
      // Preserve source columns, merges and typography, while allowing every
      // cell (including headings) to grow for the available fonts and feedback.
      // Excel's nowrap/hidden cells otherwise lose lyrics or annotation tails.
      st.push("white-space:pre-wrap;overflow-wrap:anywhere;overflow:visible");
      if (xf.rot === 255) st.push("writing-mode:vertical-rl");
      if (xf.indent) st.push("padding-left:" + (xf.indent * 9 + 2) + "px");
      let inner = "";
      if (hit && hit.kind === "lyric" && hit.l.t) {
        const cs = xlCharStyles(cell && cell.runs, f, hit.l.t);
        inner = fx.cell(hit.l, hit.i, cs, cell && cell.runs && !cs ? runsHTML(cell.runs, f) : "");
      } else if (hit && hit.kind === "name") {
        inner = fx.name(hit.l, hit.i) || runsHTML(cell && cell.runs, f);
      } else if (hit && hit.kind === "block") {
        inner = fx.block(hit.br, hit.side) || runsHTML(cell && cell.runs, f);
      } else if (cell) inner = runsHTML(cell.runs, f);
      // はみ出した文字は、隣のセルの枠線より手前に出す（Excelと同じ）
      const span = m ? ` colspan="${m.c1 - m.c0 + 1}" rowspan="${m.r1 - m.r0 + 1}"` : "";
      tds.push(`<td${span} style="${st.join(";")}">${inner}</td>`);
    }
    trs.push(`<tr data-xl-row="${r}" style="height:${rowsPx[r].toFixed(2)}px">${tds.join("")}</tr>`);
  }
  const cg = cols.map((w, c) => (look.colDefs[c] && look.colDefs[c].hidden) ? "" : `<col style="width:${w}px">`).join("");

  // 吹き出し・図形
  const x0 = (c, off) => cols.slice(0, c).reduce((a, b) => a + b, 0) + (off || 0);
  const y0 = (r, off) => rowsPx.slice(0, r).reduce((a, b) => a + b, 0) + (off || 0);
  const shapes = look.shapes.map((s) => {
    const L = x0(s.c0, s.c0off), T = y0(s.r0, s.r0off);
    const W = s.c1 != null ? Math.max(20, x0(s.c1, s.c1off) - L) : (s.cx || 120);
    const H = s.r1 != null ? Math.max(14, y0(s.r1, s.r1off) - T) : (s.cy || 30);
    return `<div class="xlshape" data-xl-from="${s.r0}" data-xl-from-offset="${s.r0off || 0}" data-xl-to="${s.r1 ?? ''}" data-xl-to-offset="${s.r1off || 0}" data-xl-height="${H}" style="left:${L}px;top:${T}px;width:${W}px;height:${H}px;background:${s.bg};border:1px solid ${s.ln};font-size:${(s.sz * 96 / 72).toFixed(1)}px;font-family:${famOf({})}">${h(s.text).replace(/\n/g, "<br>")}</div>`;
  }).join("");

  const html = `<div class="prxl" style="width:${totalW}px;height:${totalH}px">
    <table class="xlt" style="width:${totalW}px"><colgroup>${cg}</colgroup>${trs.join("")}</table>${shapes}</div>`;
  return { html, w: totalW, h: totalH };
}

/* ---------------- A/B などのブロック定義を拾う ---------------- */
function finalize(title, credit, rows, namesOf = splitNames) {
  // 空行は続けて2つ以上にしない（1番と2番の間などが間延びしないように）。
  // 歌っている行の位置はカット行を残すことで合わせ、何行目かはExcelの行番号で出す。
  rows = rows.filter((r, i) => !(r[0] === "" && r[1] === "" && (i === 0 || (rows[i - 1][0] === "" && rows[i - 1][1] === ""))));
  while (rows.length && !rows[0][0] && !rows[0][1]) rows.shift();
  while (rows.length && !rows[rows.length - 1][0] && !rows[rows.length - 1][1]) rows.pop();

  const labelNames = new Set();
  const labelUse = {};
  rows.forEach((r) => {
    const lb = (r[0] || "").trim();
    if (lb && lb !== "→") labelUse[lb] = (labelUse[lb] || 0) + 1;
    namesOf(lb).forEach((t) => labelNames.add(t));
  });

  // 煽りは「広本　オイ！オイ！」のように、担当と掛け声が1つの吹き出しに入っている。
  // 先頭が名前なら切り離して、その人の担当として扱う（集計にも出るようにする）。
  rows.forEach((r) => {
    if (r[0] !== "煽り") return;
    const t = String(r[1] || "").trim();
    // 資料ごとに書き方が違うので、担当と掛け声の区切り方を一通り見る。
    //   島川：盛り上がっていくぞー！ ／ 広本　「オイ！」 ／ 広本「オイ！」 ／ （島川）オイ！
    // 「・」は名前どうしの区切り（小野田・植村）なので、ここには入れない
    const SEP = "：:／/→⇒>＞";
    const m = new RegExp(`^([^\\s　${SEP}「『”"]+)[\\s　]*[${SEP}][\\s　]*(.+)$`).exec(t)
      || /^[（(]([^）)]{1,14})[）)][\s　]*(.+)$/.exec(t)
      || /^([^\s　「『”"]+)[\s　]+(.+)$/.exec(t)
      || /^([^\s　「『”"]{1,14})([「『”"].+)$/.exec(t);
    if (!m) return;
    const who = namesOf(m[1]);
    // 全部が既に出てくる名前の時だけ切り離す（掛け声を名前と読み違えないように）
    if (!who.length || !who.every((n) => labelNames.has(n))) return;
    r[0] = m[1];          // 表示上の担当
    r[6] = "煽り";        // 煽りであることは別に持っておく
    r[1] = m[2].trim();
  });

  // 「A ＝ 小野田・植村・島川・相馬」のようなブロック定義行を拾って、歌詞から外す
  const groups = {};
  const groupCells = {};
  const groupRows = [];
  rows = rows.filter((r) => {
    const toks = namesOf(r[1]);
    if (r[6] === "煽り" || r[8] === "cut") return true;
    if (!r[0] || r[0] === "→" || r[0].length > 2 || toks.length < 2) return true;
    if (!toks.every((t) => t.length <= 5 && !/[。、！？「」ぁ-ん]{3,}/.test(t))) return true;
    const known = toks.filter((t) => labelNames.has(t)).length;
    if (known / toks.length < 0.5) {
      // 「B ＝ 坂本・大野・樋口・染谷」のように、その4人が他で歌っていない場合もある。
      // 記号1文字の見出し＋中黒で区切られた短い名前が3つ以上、なら定義行とみなす。
      const isTag = /^[A-Za-zＡ-Ｚａ-ｚ]$/.test(r[0]) && (labelUse[r[0]] || 0) >= 2;
      const listy = /[・、]/.test(r[1]) && toks.length >= 3 && toks.every((t) => t.length <= 4);
      if (!(isTag && listy)) return true;
    }
    groups[r[0]] = toks;
    groupCells[r[0]] = r[3] || "";
    groupRows.push({ b: r[0], ncell: r[2] || "", lcell: r[3] || "" });
    return false;
  });

  const order = [];
  Object.values(groups).forEach((g) => g.forEach((n) => order.includes(n) || order.push(n)));
  rows.forEach((r) => {
    if (/^(?:全|zenn\b)/i.test(r[0]) || r[0] === "→") return;
    namesOf(r[0]).forEach((t) => {
      if (!groups[t] && !order.includes(t)) order.push(t);
    });
  });

  return { title: (title || "").trim() || "無題", credit: (credit || "").trim(), groups, groupCells, groupRows, order, lines: rows };
}

/* ---------------- ピアノ ---------------- */
// 正しい音を鳴らして、その音を指摘に添える
let AC = null;
const SCALE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
function freqOf(id) {
  const m = id.match(/^([A-G]#?)(\d)$/);
  if (!m) return 440;
  return 440 * Math.pow(2, ((SCALE.indexOf(m[1]) - 9) + (Number(m[2]) - 4) * 12) / 12);
}
// Audio is initialized only by an explicit sound/microphone action. A global
// touch unlock or silent media loop takes audio focus from other iPhone apps.
let micStream = null;
function unlockAudio() {
  try {
    // Ambient audio mixes with other playback where the browser supports it.
    // Do not change the audio session during startup, navigation or restoration.
    if (navigator.audioSession) navigator.audioSession.type = "ambient";
  } catch (_) { /* Unsupported session types must not disable requested sound. */ }
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    if (AC.state !== "running" && AC.resume) { const pending=AC.resume();if(pending?.catch)pending.catch(()=>{}); }
  } catch (e) { /* 音を出せない端末 */ }
}

// 使っている間は画面を消させない
let wakeLock = null;
async function keepAwake() {
  try {
    if (!navigator.wakeLock || document.hidden) return;
    if (wakeLock && !wakeLock.released) return;
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLock.addEventListener("release", () => { wakeLock = null; });
  } catch (e) { /* 対応していない端末では何もしない */ }
}
document.addEventListener("visibilitychange", () => {
  if (!recordingInboxCanWrite() && !(typeof memberReaderActive === 'function' && memberReaderActive())) return;
  if (document.hidden) { if (VIEW()) markRead(song()); if (memberReaderActive()) saveMemberCache(); return; }
  keepAwake();
  // ホーム画面から開き直した時に、待たずに最新を取りに行く
  if (!(typeof ownerLightMode==='function' && ownerLightMode()) && S.src && !S.groups.some((g) => g.gistId)) syncSetlist(false);
  if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
    navigator.serviceWorker.getRegistration().then((r) => { if (r) r.update(); }).catch(() => {});
  }
});
// どこかで例外が出ても、真っ白のままにしない
function showFatal(msg, error) {
  if (startupPhase !== 'ready' && startupPhase !== 'member') { startupRecordFailure(error,'script'); blockStartup(); return; }
  try {
    document.body.innerHTML = `<div style="padding:40px 24px;color:#EDEDED;font:15px/1.7 -apple-system,sans-serif">
      <div style="font-size:17px;font-weight:700;margin-bottom:12px">うまく開けませんでした</div>
      <div style="color:#9A9A9A;font-size:13px;white-space:pre-wrap;margin-bottom:20px">${String(msg || "").slice(0, 300)}</div>
      <button onclick="location.reload()" style="width:100%;padding:14px;border-radius:12px;background:#D97757;color:#0A0A0A;font-weight:700;border:0;margin-bottom:10px">開き直す</button>
    </div>`;
  } catch (e) { /* これ以上は打つ手なし */ }
}
window.addEventListener("error", (e) => {
  if (document.getElementById("app") && document.getElementById("app").innerHTML) return;
  showFatal((e && e.message) || "不明な理由", e && e.error);
});
window.addEventListener("unhandledrejection", (e) => {
  if (document.getElementById("app") && document.getElementById("app").innerHTML) return;
  showFatal((e && e.reason && e.reason.message) || "不明な理由", e && e.reason);
});

window.addEventListener("pageshow", event => {
  if (!event.persisted && typeof memberReaderActive === 'function' && memberReaderActive()) return;
  if (!recordingInboxCanWrite() && !(typeof memberReaderActive === 'function' && memberReaderActive())) return;
  keepLinkInURL();
  if (!(typeof ownerLightMode==='function' && ownerLightMode()) && S.ghToken && S.bkGistId) checkOther(false, true);
  if (!(typeof ownerLightMode==='function' && ownerLightMode()) && S.src && !S.groups.some((g) => g.gistId)) syncSetlist(false);
});
document.addEventListener("pointerdown", keepAwake, true);

function tone(id) {
  try {
    freeMic();
    unlockAudio();
    if (!AC) return;
    const t = AC.currentTime;
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = "triangle";
    o.frequency.value = freqOf(id);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
    o.connect(g); g.connect(AC.destination);
    o.start(t); o.stop(t + 1.35);
  } catch (e) { /* 無音 */ }
}

// 表示は音名だけ（オクターブの数字は出さない）
const pitchLabel = (p) => {
  if (!p) return "";
  const arr = Array.isArray(p) ? p : String(p).split("-");
  return arr.map((x) => String(x).replace(/\d+/g, "")).join("-");
};

function playSeq(arr, i) {
  if (!arr || !arr.length) return;
  i = i || 0;
  if (i >= arr.length) return;
  tone(arr[i]);
  if (i + 1 < arr.length) setTimeout(() => playSeq(arr, i + 1), 420);
}

// どの画面でも同じ位置（C4のあたり）から鍵盤を見せる
function showPianoAtC4(root) {
  const el = (root || document).querySelector("#pno");
  if (el) el.scrollLeft = 34 * 7 - 20;
}

// 設定の一番下に置く署名と版
const footerHTML = () => `
    <div style="text-align:center;color:var(--dim);font-size:11px;letter-spacing:.04em;margin:26px 0 4px">
      Created by Joe Takasaki
    </div>
    <div style="text-align:center;color:var(--dim);font-size:11px;margin-bottom:10px">
      ${VIEW() ? APP_VER : `<details data-settings-panel="app-info" ${U.appInfoOpen ? "open" : ""}><summary>バージョン ${APP_VER}</summary>
        <div class="card"><button class="chip sm" data-act="app-update-check">更新を確認</button>
          ${U.appUpdateText ? `<p class="note" role="status">${h(U.appUpdateText)}</p>` : ''}
          ${U.appUpdateVersion && U.appUpdateVersion !== APP_VER ? '<button class="primary" data-act="app-update-reload">保存して開き直す</button>' : ''}
          ${!S.recMode && typeof PrivatePreparationUI !== "undefined" ? PrivatePreparationUI.settingsHTML() : ""}
        </div></details>`}
    </div>`;

async function checkAppUpdate() {
  const finishProgress = typeof OperationProgress !== "undefined" ? OperationProgress.begin("更新を確認中…") : ()=>{};
  try {
    const url = new URL('./index.html', location.href); url.searchParams.set('app-update-check', Date.now());
    const response = await fetch(url.href, {cache:'no-store'});
    if (!response.ok || response.url !== url.href) throw new Error('offline');
    const match = (await response.text()).match(/app\.js\?v=([0-9]+(?:\.[0-9]+)+)/);
    if (!match) throw new Error('invalid-version');
    U.appUpdateVersion = match[1];
    if ('serviceWorker' in navigator) { const registration = await navigator.serviceWorker.getRegistration(); if (registration) await registration.update(); }
    U.appUpdateText = match[1] === APP_VER ? 'この画面は公開版 ' + APP_VER + ' を読み込んでいます。'
      : 'この画面は ' + APP_VER + '、公開版は ' + match[1] + ' です。録音・入力を終えてから開き直してください。';
  } catch (_) { U.appUpdateVersion = ''; U.appUpdateText = '公開版を確認できませんでした。オンラインで再確認してください。この画面は ' + APP_VER + ' です。'; }
  finally { finishProgress(); }
  U.appInfoOpen = true;
  render();
}
async function reloadForAppUpdate() {
  const canReload = () => recordingInboxCanWrite() && !VIEW() && !preview && !typingNow() && !U.sheet && !U.menu && !U.busy && !U.importing && !REC && !recordingStartPending && !recordingFinalizePending && !pitchStartPending && !PT.on && !micStream && !saving && !syncing && !manualSync && !publishInFlight && !backupInFlight;
  const stopBusy = () => { alert('録音・入力・保存が終わってから開き直してください。'); return false; };
  if (!canReload()) return stopBusy();
  if (!await automaticBackupBeforeEdit('app-code-update')) return false;
  if (!canReload()) return stopBusy();
  const expected = JSON.stringify(packState(S)); save(); await saveNow();
  if (!canReload()) return stopBusy();
  const stored = await loadRaw();
  if (!canReload()) return stopBusy();
  if (saveErr || stored !== expected || JSON.stringify(packState(S)) !== expected) {
    alert('保存の確認が終わっていないため、開き直していません。'); return false;
  }
  location.reload(); return true;
}

function pianoHTML(sel) {
  const W = ["C", "D", "E", "F", "G", "A", "B"], B = ["C", "D", "F", "G", "A"];
  let white = "", black = "", i = 0;
  [3, 4, 5].forEach((o) => {
    W.forEach((n) => {
      const id = n + o;
      white += `<button class="wk${sel === id ? " on" : ""}" data-act="key" data-id="${id}">${n === "C" ? "C" : ""}</button>`;
      if (B.includes(n)) {
        const bid = n + "#" + o;
        black += `<button class="bk${sel === bid ? " on" : ""}" data-act="key" data-id="${bid}" style="left:${(i + 1) * 34 - 11}px"></button>`;
      }
      i++;
    });
  });
  return `<div class="pno" id="pno"><div class="pnoin" style="width:${i * 34}px">${white}${black}</div></div>`;
}

/* ---------------- レコーディング：Wordの歌詞 ---------------- */
function wordParagraphText(xml) {
  const unesc = t => t.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|quot|apos|amp);/gi, (m, v) => {
    if (v[0] === "#") {
      const n = v[1].toLowerCase() === "x" ? parseInt(v.slice(2),16) : Number(v.slice(1));
      return n <= 0x10ffff ? String.fromCodePoint(n) : "";
    }
    return ({lt:"<",gt:">",quot:'"',apos:"'",amp:"&"})[v] || m;
  });
  const out = [];
  xml.replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, "")
    .replace(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)\b([^>]*)\/>/g, (m, t, tag, attrs) => {
      out.push(t != null ? unesc(t) : tag === "tab" ? "\t" : /w:type=["']column["']/.test(attrs) ? "\f" : "\n");
      return "";
    });
  return out.join("");
}

// Word 97–2003: use the FIB/CLX piece table, never scan binary bytes for guessed text.
function parseLegacyDoc(file, archive) {
  const fail = () => { throw new Error("このWord形式を読み取れません。.docx形式で保存し直してください。"); };
  const word = new Uint8Array(XLSX.CFB.find(archive, "WordDocument").content);
  if (word.length < 34) return fail();
  const d = new DataView(word.buffer,word.byteOffset,word.byteLength);
  const u16 = n => { if(n + 2 > word.length) return fail(); return d.getUint16(n,true); };
  const u32 = n => { if(n + 4 > word.length) return fail(); return d.getUint32(n,true); };
  if (u16(0) !== 0xa5ec || u16(2) < 0xc1) return fail();
  const flags = u16(10);
  if (flags & 0x8100) throw new Error("パスワード付きのWordです。保護を解除して保存してください。");
  const lw = 34 + u16(32) * 2 + 2;
  const ccp = u32(lw + 12);
  const pairs = lw + u16(lw - 2) * 4 + 2;
  if (u16(pairs - 2) <= 33) return fail();
  const start = u32(pairs + 33 * 8), size = u32(pairs + 33 * 8 + 4);
  const entry = XLSX.CFB.find(archive, flags & 0x200 ? "1Table" : "0Table");
  if (!entry) return fail();
  const table = new Uint8Array(entry.content);
  if (!size || start + size > table.length) return fail();
  const v = new DataView(table.buffer, table.byteOffset, table.byteLength);
  let at = start;
  while (at + 3 <= start + size && table[at] === 1) at += 3 + v.getUint16(at + 1,true);
  if (at + 5 > start + size || table[at] !== 2) return fail();
  const len = v.getUint32(at + 1,true), count = (len - 4) / 12;
  at += 5;
  if (!Number.isInteger(count) || count < 1 || at + len > start + size) return fail();
  let text = "";
  for (let i=0;i<count;i++) {
    const from=v.getUint32(at+i*4,true), to=v.getUint32(at+(i+1)*4,true);
    if (to < from) return fail();
    if (from >= ccp) break;
    const fc=v.getUint32(at+(count+1)*4+i*8+2,true), compressed=!!(fc & 0x40000000);
    const off=(fc & 0x3fffffff)/(compressed?2:1), bytes=(Math.min(to,ccp)-from)*(compressed?1:2);
    if (!Number.isInteger(off) || off+bytes>word.length) return fail();
    text += new TextDecoder(compressed?"windows-1252":"utf-16le").decode(word.subarray(off,off+bytes));
  }
  // Hide field instructions but retain displayed field results.
  text=text.replace(/\x13[^\x14\x15]*(?:\x14([^\x15]*))?\x15/g, (m,result)=>result||"");
  const lines=[];
  text.split(/[\r\n\v\f\x07]/).forEach(part=>{
    const t=softText(part);
    if(t) lines.push({t,bars:4});
    else if(lines.length&&!lines.at(-1).gap) lines.push({gap:true,t:""});
  });
  while(lines.length&&lines.at(-1).gap) lines.pop();
  if(!lines.some(l=>l.t)) throw new Error("Wordに読み取れる本文がありません。");
  return {id:uid(),title:cleanName(file.name),credit:"",intro:8,lines,cols:1,colBreaks:[],at:Date.now()};
}

// .docx は zip の中の XML。既に持っている zip の読み書きをそのまま使う。
async function parseDocx(file, buf) {
  // SheetJS already includes a portable ZIP/CFB reader; no Safari compression API required.
  const raw = new Uint8Array(buf || await file.arrayBuffer());
  let archive;
  try { archive = XLSX.CFB.read(raw, {type:"array"}); }
  catch (e) { throw new Error("Wordファイルを開けません。Wordで開いて保存し直してください。"); }
  if (XLSX.CFB.find(archive, "EncryptedPackage") || XLSX.CFB.find(archive, "EncryptionInfo"))
    throw new Error("パスワード付きのWordです。保護を解除して保存してください。");
  if (XLSX.CFB.find(archive, "WordDocument")) return parseLegacyDoc(file, archive);
  const files = {};
  const root = archive.FullPaths[0];
  archive.FullPaths.forEach((path, i) => { files[path.slice(root.length)] = archive.FileIndex[i].content; });
  const dec2 = (u8) => new TextDecoder().decode(new Uint8Array(u8));
  const doc = files["word/document.xml"];
  if (!doc) throw new Error("Wordの本文が見つかりません。.docx形式で保存し直してください。");
  const xml = dec2(doc);
  const textOf = wordParagraphText;
  const paras = xml.match(/<w:p\b[^>]*\/>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || [];
  const lines = [];
  paras.forEach((p) => {
    let brk = false;
    textOf(p).split(/([\n\f])/).forEach((part) => {
      if (part === "\f") { brk = true; return; }
      if (part === "\n") return;
      const t = softText(part);
      if (t) { lines.push({t, bars:4, ...(brk ? {brk:1} : {})}); brk = false; }
      else if (lines.length && !lines[lines.length - 1].gap) lines.push({gap:true,t:""});
    });
    if (brk) lines.push({gap:true,t:"",brk:1});
  });
  while (lines.length && lines.at(-1).gap) lines.pop();
  if (!lines.some(l => l.t)) throw new Error("Wordに読み取れる文字がありません。画像だけの資料は文字入りのWordで保存してください。");

  // 曲名と作家名はヘッダに入っていることが多い
  let head = "";
  Object.keys(files).forEach((n) => {
    if (/^word\/header\d+\.xml$/.test(n)) head += textOf(dec2(files[n]));
  });
  const m = head.match(/[「『]([^」』]+)[」』]/);
  const title = m ? m[1] : cleanName(file.name);
  const credit = head.replace(/^.*?[」』]/, "").trim() || head.trim();

  // Wordの段組を読み取り、紙面の設定から「どこで段が変わるか」も割り出す
  let cols = 1, colSpace = 425;
  const cm = xml.match(/<w:cols[^>]*w:num="(\d+)"/);
  if (cm) cols = Math.max(1, Math.min(4, Number(cm[1])));
  const cs = xml.match(/<w:cols[^>]*w:space="(\d+)"/);
  if (cs) colSpace = Number(cs[1]);

  const num = (re2, dflt) => { const m2 = xml.match(re2); return m2 ? Number(m2[1]) : dflt; };
  const pgW = num(/<w:pgSz[^>]*w:w="(\d+)"/, 11906);
  const pgH = num(/<w:pgSz[^>]*w:h="(\d+)"/, 16838);
  const mTop = num(/<w:pgMar[^>]*w:top="(\d+)"/, 720);
  const mBot = num(/<w:pgMar[^>]*w:bottom="(-?\d+)"/, 720);
  const mLef = num(/<w:pgMar[^>]*w:left="(\d+)"/, 720);
  const mRig = num(/<w:pgMar[^>]*w:right="(\d+)"/, 720);
  const pitch = num(/w:linePitch="(\d+)"/, 290);
  let pt = 10.5;
  const stf = Object.keys(files).find((n2) => n2 === "word/styles.xml");
  if (stf) { const m3 = dec2(files[stf]).match(/<w:sz w:val="(\d+)"/); if (m3) pt = Number(m3[1]) / 2; }

  const colW = (pgW - mLef - mRig - colSpace * (cols - 1)) / cols;
  const perLine = Math.max(8, Math.floor(colW / 20 / pt));      // 1行に入る全角の文字数
  const rowsPerCol = Math.max(5, Math.floor((pgH - mTop - mBot) / pitch));

  // 明示的な改段があればそれを優先、無ければ紙面の高さから割り出す
  const colBreaks = [];
  let used = 0;
  lines.forEach((l, i) => {
    if (l.brk) { colBreaks.push(i); used = 0; return; }
    const n2 = l.gap ? 1 : Math.max(1, Math.ceil(Array.from(l.t).length / perLine));
    if (used + n2 > rowsPerCol) { colBreaks.push(i); used = n2; return; }
    used += n2;
  });

  return { id: uid(), title, credit, intro: 8, lines, cols, colBreaks, perLine, rowsPerCol, at: Date.now() };
}

// Empty Word paragraphs arrive without a gap flag. Keep stored indexes intact;
// only plain empty rows without musical or assignment data can be omitted.
function recordingEmptyTextLine(line) {
  if (!line || String(line.t ?? "").trim()) return false;
  if (line.gap || line.at != null || line.bars != null || line.add || line.cut || line.skip || line.brk || line.cont || line.solo || line.vh) return false;
  if (["sec", "tag", "vt", "label", "labelRaw", "extraRaw", "raw"].some(key => String(line[key] ?? "").trim())) return false;
  return !["parts", "main", "extra"].some(key => (line[key] || []).length);
}
function recordingHiddenLineIndexes(so) {
  const hidden = new Set();
  // Freehand ink uses page coordinates rather than line anchors. Preserve its
  // layout in every take, including before the first stroke is captured.
  if (U.draw || Object.entries(S.draws || {}).some(([key, strokes]) => key.split("|")[1] === so.id && strokes?.length)) return hidden;
  const notes = [...(S.notes || []), ...(S.pubNotes || [])].filter(note => note.songId === so.id);
  const assigned = new Set();
  for (const field of [S.subs, S.subsMan]) for (const [key, lines] of Object.entries(field || {})) {
    if (key.split("|")[1] === so.id) Object.keys(lines || {}).forEach(index => assigned.add(Number(index)));
  }
  (so.lines || []).forEach((line, index) => {
    if (recordingEmptyTextLine(line) && !assigned.has(index) && !notes.some(note => index >= note.lineIdx && index <= (note.lineEnd ?? note.lineIdx))) hidden.add(index);
  });
  return hidden;
}

// 改行は元の歌詞・指摘の位置を保ち、追加行の小節設定だけを文字位置に保存する。
function recordingLineSegments(line) {
  const chars = Array.from(String(line?.t || ""));
  const starts = [0, ...lyricBreakOffsets(line)];
  return starts.map((from, index) => {
    const to = starts[index + 1] ?? chars.length;
    const override = index ? line?.recBarOverrides?.[from] : null;
    const bars = Number.isSafeInteger(override?.bars) && override.bars > 0 ? override.bars : Number(line?.bars || 4);
    const at = index ? (Number.isSafeInteger(override?.at) && override.at > 0 ? override.at : null) : (line?.at == null ? null : Number(line.at));
    const sec = index ? override?.sec : line?.sec;
    return { index, from, to, text: chars.slice(from, to).join(""), bars, at, ...(sec ? {sec} : {}) };
  });
}
function recordingBarRows(so) {
  let next = Number(so.intro || 0) + 1;
  return (so.lines || []).map(line => {
    const eligible = !line.gap && !line.cut && !recordingEmptyTextLine(line);
    // Added cues are untimed until the owner gives them a start or duration.
    // Keep add/source rows intact; a numbered cue follows the normal sequence.
    let counted = !line.add || Number.isSafeInteger(line.at) && line.at > 0 || Number(line.bars) > 0;
    return recordingLineSegments(line).map(segment => {
      const override = segment.index ? line.recBarOverrides?.[segment.from] : null;
      if (Number.isSafeInteger(override?.at) && override.at > 0 || Number.isSafeInteger(override?.bars) && override.bars > 0) counted = true;
      if (!eligible || !counted) return { ...segment, number: null };
      if (segment.at != null) next = segment.at;
      const number = typeof lyricCues!=="undefined" && lyricCues.scoped(so) && segment.at==null ? null : next;
      next += segment.bars;
      return { ...segment, number };
    });
  });
}
// 従来の呼び出し元には元の各行の先頭番号を返す。
function barsOf(so) {
  return recordingBarRows(so).map(segments => segments[0].number);
}
function pruneRecordingBarOverrides(line) {
  const kept = {};
  for (const offset of lyricBreakOffsets(line)) {
    const old = line.recBarOverrides?.[offset], entry = {};
    for (const field of ["at", "bars"]) if (Number.isSafeInteger(old?.[field]) && old[field] > 0) entry[field] = old[field];
    if (typeof old?.sec === "string" && old.sec.trim()) entry.sec = old.sec;
    if (Object.keys(entry).length) kept[offset] = entry;
  }
  if (Object.keys(kept).length) line.recBarOverrides = kept;
  else delete line.recBarOverrides;
}
function setRecordingSegmentBar(line, segmentIndex, field, value) {
  const segment = recordingLineSegments(line)[segmentIndex];
  if (!segment || !["at", "bars"].includes(field) || (value != null && (!Number.isSafeInteger(value) || value < 1))) return false;
  if (!segment.index) {
    if (value == null) delete line[field]; else line[field] = value;
  } else {
    pruneRecordingBarOverrides(line);
    const entries = line.recBarOverrides || {}, entry = entries[segment.from] || {};
    if (value == null) delete entry[field]; else entry[field] = value;
    entries[segment.from] = entry; line.recBarOverrides = entries;
    pruneRecordingBarOverrides(line);
  }
  return true;
}
function setRecordingSegmentSection(line, segmentIndex, value) {
  const segment = recordingLineSegments(line)[segmentIndex];
  if (!segment || typeof value !== "string") return false;
  const sec = value.trim();
  if (!segment.index) {
    if (sec) line.sec = sec; else delete line.sec;
  } else {
    const entries = line.recBarOverrides || {}, entry = entries[segment.from] || {};
    if (sec) { entry.sec = sec; if (line.sec === sec) delete line.sec; }
    else delete entry.sec;
    entries[segment.from] = entry; line.recBarOverrides = entries;
    pruneRecordingBarOverrides(line);
  }
  return true;
}
// Repair only the exact legacy source signature confirmed in the supplied backup.
// Source text and annotation offsets are never rewritten.
function repairRecordingSectionMarker(line, digest) {
  if (digest !== "0e139f9c935ceb8f1046a7dc2f3b46c5ba77168d28989d4abd0201901065ef9b"
    || Array.from(line.t || "").length !== 16 || line.sec !== "Rap"
    || !lyricBreakOffsets(line).includes(9) || line.recBarOverrides?.[9]?.sec) return false;
  return setRecordingSegmentSection(line, lyricBreakOffsets(line).indexOf(9) + 1, "Rap");
}
const checkedRecordingSections = new WeakSet();
let repairingRecordingSection = false;
async function repairCurrentRecordingSection() {
  if (repairingRecordingSection || syncing || manualSync || U.busy || U.importing || recordingStartPending || recordingFinalizePending || recordingInboxIntegration?.gate?.applying || !S.recMode || VIEW() || preview || U.menu || U.sheet || typingNow() || REC || !recordingInboxCanWrite()) return;
  const state = S, so = recSong(); if (!so) return;
  repairingRecordingSection = true;
  try {
    let changed = false;
    for (const line of so.lines) {
      if (checkedRecordingSections.has(line) || line.sec !== "Rap" || Array.from(line.t || "").length !== 16 || !lyricBreakOffsets(line).includes(9)) continue;
      const before = JSON.stringify(line);
      const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(line.t));
      if (S !== state || recSong() !== so || U.menu || U.sheet || typingNow() || REC || !recordingInboxCanWrite() || JSON.stringify(line) !== before) return;
      checkedRecordingSections.add(line);
      changed = repairRecordingSectionMarker(line, Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,"0")).join("")) || changed;
    }
    if (changed) { save(); await saveNow(); if (!saveErr && S === state && recSong() === so) render(true); }
  } finally { repairingRecordingSection = false; }
}
function recordingBarMenuTarget() {
  const so = recSong(), menu = U.menu;
  if (!so || menu?.kind !== "rbar" || !Number.isSafeInteger(menu.i)) return null;
  const line = so.lines[menu.i], segmentIndex = menu.segment ?? 0;
  if (!line || !Number.isSafeInteger(segmentIndex) || segmentIndex < 0) return null;
  const rows = recordingBarRows(so), segment = rows[menu.i]?.[segmentIndex];
  if (!segment || line.gap || line.cut || recordingEmptyTextLine(line)) return null;
  let start = Number(so.intro || 0) + 1;
  for (let i = 0; i <= menu.i; i++) for (const prior of rows[i]) {
    if (i === menu.i && prior.index >= segmentIndex) break;
    if (prior.number != null) start = prior.number + prior.bars;
  }
  return { so, line, segment, lineIndex: menu.i, start: segment.number ?? start };
}
function setRecordingBarLengths(so, lineIndex, segmentIndex, bars) {
  if (!Number.isSafeInteger(lineIndex) || lineIndex < 0 || !so.lines[lineIndex] || !Number.isSafeInteger(segmentIndex) || segmentIndex < 0 || !Number.isSafeInteger(bars) || bars < 1 || !recordingLineSegments(so.lines[lineIndex])[segmentIndex]) return false;
  for (let i = lineIndex; i < so.lines.length; i++) {
    const line = so.lines[i];
    if (line.gap || line.cut || recordingEmptyTextLine(line) || line.add && i !== lineIndex) continue;
    if (i === lineIndex && segmentIndex > 0) {
      recordingLineSegments(line).forEach(segment => { if (segment.index >= segmentIndex) setRecordingSegmentBar(line, segment.index, "bars", bars); });
    } else {
      line.bars = bars;
      for (const entry of Object.values(line.recBarOverrides || {})) if (entry && typeof entry === "object") delete entry.bars;
      pruneRecordingBarOverrides(line);
    }
    // Added vocals have their own duration; never rewrite following source bars.
    if (line.add) break;
  }
  return true;
}
const recSong = () => S.recMode ? (S.rsongs.find((x) => x.id === S.rsongId) || S.rsongs[0] || null) : null;

/* ---------------- ピッチを見る ---------------- */
const PT = { on: false, rec: null, chunks: [], buf: null, notes: [], t0: 0, playing: false, sel: -1, dur: 0, hist: [] };

const hzToMidi = (hz) => 69 + 12 * Math.log2(hz / 440);
const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const NOTE_JP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const midiName = (m) => {
  const r = Math.round(m);
  return NOTE_JP[((r % 12) + 12) % 12] + (Math.floor(r / 12) - 1);
};

// 1フレームぶんの基本周波数を求める（YINを簡略にしたもの）
function detectHz(buf, rate) {
  const n = buf.length;
  const maxLag = Math.min(Math.floor(rate / 65), n - 1);     // 65Hzまで
  const minLag = Math.max(2, Math.floor(rate / 1200));       // 1200Hzまで
  let rms = 0;
  for (let i = 0; i < n; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / n);
  if (rms < 0.008) return 0;                                 // 無音

  const d = new Float32Array(maxLag + 1);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < n; i++) { const x = buf[i] - buf[i + lag]; sum += x * x; }
    d[lag] = sum;
  }
  const cum = new Float32Array(maxLag + 1);
  let run = 0;
  cum[0] = 1;
  for (let lag = 1; lag <= maxLag; lag++) { run += d[lag]; cum[lag] = run ? d[lag] * lag / run : 1; }

  let best = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (cum[lag] < 0.15) {
      while (lag + 1 <= maxLag && cum[lag + 1] < cum[lag]) lag++;
      best = lag; break;
    }
  }
  if (best < 0) {
    let mn = Infinity;
    for (let lag = minLag; lag <= maxLag; lag++) if (cum[lag] < mn) { mn = cum[lag]; best = lag; }
    if (mn > 0.5) return 0;
  }
  // 山の頂点を放物線で補う
  const a = cum[best - 1], b2 = cum[best], c = cum[best + 1];
  const shift = (a + c - 2 * b2) ? (a - c) / (2 * (a + c - 2 * b2)) : 0;
  return rate / (best + shift);
}

// 録音全体を音高の並びにして、言葉のかたまりに分ける
function analyzePitch(chan, rate) {
  const hop = Math.floor(rate * 0.01);          // 10ms
  const win = Math.floor(rate * 0.046);         // 46ms
  const pts = [];
  for (let i = 0; i + win < chan.length; i += hop) {
    const hz = detectHz(chan.subarray(i, i + win), rate);
    pts.push({ t: i / rate, hz, m: hz ? hzToMidi(hz) : 0 });
  }
  // オクターブの取り違えを直す（周りと12半音ずれていたら寄せる）
  const near = (i) => {
    const w = [];
    for (let k = Math.max(0, i - 6); k < Math.min(pts.length, i + 7); k++) if (pts[k].m) w.push(pts[k].m);
    if (!w.length) return 0;
    w.sort((a, b) => a - b);
    return w[Math.floor(w.length / 2)];
  };
  for (let i = 0; i < pts.length; i++) {
    if (!pts[i].m) continue;
    const c = near(i);
    if (!c) continue;
    let best = pts[i].m, bd = Math.abs(pts[i].m - c);
    [-24, -12, 12, 24].forEach((o) => {
      const v = pts[i].m + o;
      if (Math.abs(v - c) < bd) { bd = Math.abs(v - c); best = v; }
    });
    if (best !== pts[i].m) { pts[i].m = best; pts[i].hz = midiToHz(best); }
  }
  // 細かい揺れを均す（5点の中央値）。ビブラートの形は線の方で見せる。
  const raw = pts.map((p) => p.m);
  const sm = raw.slice();
  for (let i = 0; i < pts.length; i++) {
    if (!raw[i]) continue;
    const w = [];
    for (let k = Math.max(0, i - 2); k <= Math.min(pts.length - 1, i + 2); k++) if (raw[k]) w.push(raw[k]);
    w.sort((a, b) => a - b);
    sm[i] = w[Math.floor(w.length / 2)];
  }
  pts.forEach((p, i) => { p.raw = raw[i]; p.m = sm[i]; });
  // つながっているところをひとかたまりにする
  const notes = [];
  let cur = null;
  pts.forEach((p) => {
    if (!p.m) { if (cur && cur.pts.length >= 4) notes.push(cur); cur = null; return; }
    if (!cur) { cur = { pts: [p], pend: [] }; return; }
    // 今の音の中央値から半音の7割以上ずれた点が2つ続いたら、そこから別の音
    const ms2 = cur.pts.map((x) => x.m).sort((x, y) => x - y);
    const med = ms2[Math.floor(ms2.length / 2)];
    if (Math.abs(p.m - med) < 0.8) { cur.pts = cur.pts.concat(cur.pend, [p]); cur.pend = []; return; }
    cur.pend.push(p);
    if (cur.pend.length >= 3) {
      if (cur.pts.length >= 4) notes.push(cur);
      cur = { pts: cur.pend.slice(), pend: [] };
    }
  });
  if (cur) { cur.pts = cur.pts.concat(cur.pend || []); if (cur.pts.length >= 4) notes.push(cur); }

  // 短すぎるかたまりは、前後の近い方に混ぜる（細切れを防ぐ）
  const MIN = 12;                      // 0.12秒
  for (let i = 0; i < notes.length; i++) {
    if (notes[i].pts.length >= MIN) continue;
    const me = notes[i].pts;
    const mid = (x) => { const a = x.pts.map((y) => y.m).sort((p, q) => p - q); return a[Math.floor(a.length / 2)]; };
    const prev = notes[i - 1], next = notes[i + 1];
    const gapP = prev ? Math.abs(mid(prev) - mid(notes[i])) : 99;
    const gapN = next ? Math.abs(mid(next) - mid(notes[i])) : 99;
    const near = Math.min(gapP, gapN);
    if (near > 2.5) continue;          // どちらとも離れていれば、そのまま残す
    if (gapP <= gapN) prev.pts = prev.pts.concat(me); else next.pts = me.concat(next.pts);
    notes.splice(i, 1); i--;
  }

  return notes.map((nt) => {
    const ms = nt.pts.map((x) => x.m).sort((a, b) => a - b);
    const mid = ms[Math.floor(ms.length / 2)];               // 中央値（揺れに強い）
    return {
      t0: nt.pts[0].t, t1: nt.pts[nt.pts.length - 1].t + 0.01,
      m: mid, shift: 0, pts: nt.pts,
    };
  });
}

// 音の高さを変えて鳴らす。声の周期に合わせて切り貼りする（PSOLA）。
// 声の周期の「山」に合わせて切り貼りする（PSOLA）。
// 山の位置を実際の波形から探すので、ぶつぶつが出にくい。
function psola(seg, rate, hzAt, outHzAt) {
  const n = seg.length;
  if (!n) return new Float32Array(0);
  const P0 = Math.max(16, Math.round(rate / Math.max(50, hzAt(0))));

  // 最初の山を探す
  let off = 0, best = 0;
  for (let i = 0; i < Math.min(n, P0 * 2); i++) { const v = Math.abs(seg[i]); if (v > best) { best = v; off = i; } }

  // 切り出す位置を、前の周期といちばん形が似た所に合わせる。
  // ここがずれると、周期ごとに波形が変わって声がざらつく。
  const marks = [off];
  let pos = off;
  while (true) {
    const P = Math.max(16, Math.round(rate / Math.max(50, hzAt(pos))));
    const next = pos + P;
    if (next >= n) break;
    const r = Math.max(2, Math.floor(P * 0.3));
    const len = Math.min(P, n - pos - 1);
    if (len < 8) break;
    let bp = next, bs = -2;
    for (let d = -r; d <= r; d++) {
      const c = next + d;
      if (c < pos + 8 || c + len >= n) continue;
      let dot = 0, e1 = 0, e2 = 0;
      for (let k = 0; k < len; k += 2) {          // 1つ飛ばしで足りる（速さのため）
        const a2 = seg[pos + k], b2 = seg[c + k];
        dot += a2 * b2; e1 += a2 * a2; e2 += b2 * b2;
      }
      const sc = (e1 > 0 && e2 > 0) ? dot / Math.sqrt(e1 * e2) : -1;
      if (sc > bs) { bs = sc; bp = c; }
    }
    marks.push(bp);
    pos = bp;
  }
  if (marks.length < 2) return seg.slice();

  const out = new Float32Array(n), acc = new Float32Array(n);
  let sp = marks[0], mi = 0, carry = 0;
  while (sp < n) {
    // その時刻にいちばん近い、元の側の山
    while (mi + 1 < marks.length && Math.abs(marks[mi + 1] - sp) <= Math.abs(marks[mi] - sp)) mi++;
    const am = marks[mi];
    const P = Math.max(16, Math.round(rate / Math.max(50, hzAt(am))));
    const win = P * 2;
    for (let k = 0; k < win; k++) {
      const si = am - P + k, oi = sp - P + k;
      if (si < 0 || si >= n || oi < 0 || oi >= n) continue;
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / (win - 1));
      out[oi] += seg[si] * w;
      acc[oi] += w;
    }
    // 端数を持ち越して進める（丸めの積み重ねで音が濁るのを防ぐ）
    carry += rate / Math.max(50, outHzAt(sp));
    const adv = Math.max(8, Math.round(carry));
    carry -= adv;
    sp += adv;
  }
  for (let k = 0; k < n; k++) out[k] = acc[k] > 0.06 ? out[k] / acc[k] : seg[k];
  return out;
}


// その時刻の高さ（録った時の線から）
function hzAtTime(nt, t) {
  const pts = nt.pts;
  if (!pts || !pts.length) return midiToHz(nt.m);
  let k = 0;
  while (k + 1 < pts.length && pts[k + 1].t < t) k++;
  const p0 = pts[k], p1 = pts[Math.min(pts.length - 1, k + 1)];
  const m0 = p0.raw != null ? p0.raw : p0.m;
  const m1 = p1.raw != null ? p1.raw : p1.m;
  const span = p1.t - p0.t;
  const f = span > 0 ? Math.max(0, Math.min(1, (t - p0.t) / span)) : 0;
  return midiToHz(m0 + (m1 - m0) * f);
}

// 録音全体を一度に作り直す。かたまりごとに貼り合わせないので、継ぎ目のノイズが出ない。
function buildPitch(src, rate, notes, from, to) {
  const a = Math.max(0, Math.floor(from * rate));
  const b = Math.min(src.length, Math.ceil(to * rate));
  const seg = src.subarray(a, b);
  if (!seg.length) return new Float32Array(0);
  if (!notes.some((n) => n.shift || n.flat)) return seg.slice();

  // 各サンプルが、どのかたまりに属するか
  const find = (t) => {
    for (let i2 = 0; i2 < notes.length; i2++) if (t >= notes[i2].t0 && t < notes[i2].t1) return notes[i2];
    return null;
  };
  let cache = null, cacheT0 = -1, cacheT1 = -1;
  const noteAt = (t) => {
    if (cache && t >= cacheT0 && t < cacheT1) return cache;
    const n = find(t);
    cache = n; cacheT0 = n ? n.t0 : t; cacheT1 = n ? n.t1 : t + 0.001;
    return n;
  };
  const hzAt = (i2) => {
    const t = from + i2 / rate;
    const n = noteAt(t);
    return n ? hzAtTime(n, t) : 0;
  };
  const one = (n, t) => {
    if (!n) return 0;
    if (n.flat) return midiToHz(n.m + (n.shift || 0));
    return hzAtTime(n, t) * Math.pow(2, (n.shift || 0) / 12);
  };
  // かたまりの境目で高さが急に変わると、そこだけ音がうねる。
  // 20msかけて滑らかにつなぐ。
  const RAMP = 0.02;
  const outHzAt = (i2) => {
    const t = from + i2 / rate;
    const n = noteAt(t);
    if (!n) return 0;
    const v = one(n, t);
    if (!v) return 0;
    let other = null, f = 0;
    if (t - n.t0 < RAMP) { other = find(n.t0 - 0.001); f = 0.5 - 0.5 * ((t - n.t0) / RAMP); }
    else if (n.t1 - t < RAMP) { other = find(n.t1 + 0.001); f = 0.5 - 0.5 * ((n.t1 - t) / RAMP); }
    if (!other || other === n) return v;
    const ov = one(other, t);
    if (!ov) return v;
    return v * (1 - f) + ov * f;
  };
  // 音の無い所は元の周期が測れないので、近くのかたまりの値で埋める
  const fill = (fn) => (i2) => {
    let v = fn(i2);
    if (v) return v;
    for (let d = 1; d < rate; d += 64) {
      v = fn(i2 - d) || fn(i2 + d);
      if (v) return v;
    }
    return 220;
  };
  return psola(seg, rate, fill(hzAt), fill(outHzAt));
}

async function playPitch(only) {
  if (!PT.buf) return;
  freeMic();
  unlockAudio();
  if (!AC) return;
  try { if (AC.state === "suspended") await AC.resume(); } catch (e) {}
  const rate = PT.buf.sampleRate;
  const src = PT.buf.getChannelData(0);
  const t0 = only != null ? PT.notes[only].t0 : 0;
  const t1 = only != null ? PT.notes[only].t1 : PT.dur;
  const list = only != null ? [PT.notes[only]] : PT.notes;
  const dst0 = buildPitch(src, rate, list, t0, t1);

  const off = AC.createBuffer(1, Math.max(1, dst0.length), rate);
  const dst = off.getChannelData(0);
  dst.set(dst0);
  // 頭と終わりを短く絞る（鳴らし始め・鳴らし終わりの「ブチッ」を消す）
  const ed = Math.min(Math.floor(rate * 0.005), Math.floor(dst.length / 4));
  for (let k = 0; k < ed; k++) {
    const w = 0.5 - 0.5 * Math.cos((Math.PI * k) / ed);
    dst[k] *= w;
    dst[dst.length - 1 - k] *= w;
  }

  // 録った声は小さいので持ち上げる（割れないように頭を丸める）
  let peak = 0;
  for (let i = 0; i < dst.length; i += 7) { const v = Math.abs(dst[i]); if (v > peak) peak = v; }
  const gain = Math.max(1, Math.min(12, peak > 0.001 ? 0.9 / peak : 1));

  if (PT.src) { try { PT.src.stop(); } catch (e) {} }
  const node = AC.createBufferSource();
  node.buffer = off;
  const g2 = AC.createGain();
  g2.gain.value = gain;
  const sh = AC.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = (i / 512) - 1; curve[i] = Math.tanh(x * 1.6); }
  sh.curve = curve;
  node.connect(g2); g2.connect(sh); sh.connect(AC.destination);
  node.onended = () => { PT.playing = false; render(); };
  node.start();
  PT.src = node; PT.playing = true; render();
}

async function startPitch() {
  if (PT.on || preview || previewLoading || pitchStartPending) return;
  pitchStartPending=true;
  try {
    unlockAudio();
    const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    micStream = st;
    const mr = new MediaRecorder(st);
    PT.chunks = [];
    mr.ondataavailable = (e) => { if (e.data.size) PT.chunks.push(e.data); };
    mr.onstop = async () => {
      st.getTracks().forEach((t2) => t2.stop());
      micStream = null;
      resetAudio();                    // 録り終わったらスピーカーに戻す
      PT.on = false;
      U.busy = "調べています…"; render();
      try {
        const blob = new Blob(PT.chunks, { type: mr.mimeType || "audio/webm" });
        PT.buf = await AC.decodeAudioData(await blob.arrayBuffer());
        PT.dur = PT.buf.duration;
        PT.chunks = [];                 // 解析したら、録った断片は捨てる
        PT.notes = analyzePitch(PT.buf.getChannelData(0), PT.buf.sampleRate);
        PT.sel = -1; PT.hist = [];
        pitchFit();
      } catch (e) { alert("うまく調べられませんでした。\n" + e.message); }
      U.busy = ""; render();
    };
    mr.start(200);                       // こまめに受け取る（途中で切れても残る）
    PT.rec = mr; PT.on = true; PT.t0 = Date.now(); render();
    clearInterval(PT.tick); clearTimeout(PT.timer);
    PT.tick = setInterval(() => { if (PT.on) render(); else clearInterval(PT.tick); }, 1000);
    PT.timer = setTimeout(() => { if (PT.on && PT.rec === mr) stopPitch(); }, 10000);
  } catch (e) {
    alert("マイクを使えませんでした。\n設定でマイクを許可してください。");
  } finally { pitchStartPending=false; }
}
function stopPitch() {
  clearTimeout(PT.timer); clearInterval(PT.tick);
  try { if (PT.rec && PT.rec.state === "recording") PT.rec.stop(); } catch (e) {}
}

// ---- ピッチの画面（Canvasで描いて、指で操作する） ----
const PV = { x0: 0, sec: 4, lo: 55, hi: 72, drag: null, cv: null, w: 0, h: 0 };
// 元に戻せるように、直前の状態を控える
function ptPush() {
  PT.hist.push(PT.notes.map((n) => ({ t0: n.t0, t1: n.t1, m: n.m, shift: n.shift, flat: !!n.flat, pts: n.pts })));
  if (PT.hist.length > 30) PT.hist.shift();
}
function ptPop() {
  const h2 = PT.hist.pop();
  if (!h2) return;
  PT.notes = h2.map((x) => ({ t0: x.t0, t1: x.t1, m: x.m, shift: x.shift, flat: x.flat, pts: x.pts }));
  if (PT.sel >= PT.notes.length) PT.sel = -1;
}

// かたまりを、その時刻で2つに切る
function splitNote(i, t) {
  const n = PT.notes[i];
  if (!n) return false;
  const pad = 0.05;
  if (t <= n.t0 + pad || t >= n.t1 - pad) return false;   // 端すぎる所では切らない
  const a = n.pts.filter((p) => p.t < t);
  const b = n.pts.filter((p) => p.t >= t);
  if (a.length < 4 || b.length < 4) return false;
  const mid = (arr) => { const v = arr.map((x) => x.m).sort((p, q) => p - q); return v[Math.floor(v.length / 2)]; };
  ptPush();
  PT.notes.splice(i, 1,
    { t0: n.t0, t1: t, m: mid(a), shift: n.shift, flat: n.flat, pts: a },
    { t0: t, t1: n.t1, m: mid(b), shift: n.shift, flat: n.flat, pts: b });
  PT.sel = i;
  return true;
}

// 隣とくっつける
function joinNote(i) {
  const a = PT.notes[i], b = PT.notes[i + 1];
  if (!a || !b) return false;
  ptPush();
  const pts = a.pts.concat(b.pts);
  const v = pts.map((x) => x.m).sort((p, q) => p - q);
  PT.notes.splice(i, 2, { t0: a.t0, t1: b.t1, m: v[Math.floor(v.length / 2)], shift: a.shift, flat: a.flat, pts });
  PT.sel = i;
  return true;
}

function pitchHTML() {
  const on = PT.on;
  const has = PT.notes.length > 0;
  const sel = PT.sel >= 0 ? PT.notes[PT.sel] : null;
  return `<div class="card">
    <div class="row" style="margin-bottom:8px;flex-wrap:wrap">
      ${on
        ? `<b class="grow" style="color:var(--bad)">録音中 ${Math.max(0, Math.floor((Date.now() - PT.t0) / 1000))}秒</b>
           <button class="chip sm" data-act="ptstop" style="background:var(--bad);color:#fff">■ 止める</button>`
        : `<button class="chip sm" data-act="ptstart" style="background:var(--bad);color:#fff">● 録音</button>
           ${has ? `<button class="chip sm" data-act="ptplay" style="background:var(--accent);color:#0A0A0A">${PT.playing ? "■" : "▶"}</button>
           <button class="chip sm" data-act="ptundo" ${PT.hist.length ? "" : 'style="opacity:.35"'}>戻る</button>
           <button class="chip sm" data-act="ptreset" style="color:var(--dim)">消す</button>` : ""}
           <span class="grow"></span>
           <button class="chip sm" data-act="ptzoom" data-id="-1">−</button>
           <button class="chip sm" data-act="ptzoom" data-id="1">＋</button>
           <button class="chip sm" data-act="ptfit">全体</button>`}
    </div>
    <canvas id="ptcv" class="ptcv"></canvas>
    ${has ? `<div class="row" style="margin-top:8px;flex-wrap:wrap">
      ${sel
        ? `<b style="font-size:14px;min-width:56px">${midiName(sel.m + sel.shift)}</b>
           <span style="font-size:11px;color:var(--dim);min-width:60px">${(() => { const c = Math.round(((sel.m + sel.shift) - Math.round(sel.m + sel.shift)) * 100); return c ? (c > 0 ? "+" : "") + c + "セント" : "ぴったり"; })()}</span>
           <button class="chip sm" data-act="ptstep" data-id="-1">−1</button>
           <button class="chip sm" data-act="ptstep" data-id="1">＋1</button>
           <button class="chip sm" data-act="ptflat" style="${sel.flat ? "background:var(--accent);color:#0A0A0A" : ""}">まっすぐ</button>
           <button class="chip sm" data-act="ptsplit">切る</button>
           ${PT.sel < PT.notes.length - 1 ? `<button class="chip sm" data-act="ptjoin">つなぐ</button>` : ""}
           <button class="chip sm" data-act="ptclear" style="color:var(--dim)">戻す</button>`
        : `<span style="font-size:11px;color:var(--dim)">音を押すと鳴ります。押したまま上下で高さを変えられます。</span>`}
    </div>` : `<div style="font-size:11px;color:var(--dim);margin-top:8px">「● 録音」を押して歌ってください。止めるまで録れます（最長10秒）。</div>`}
    ${has && PT.dur < 1 ? `<div style="font-size:11px;color:var(--bad);margin-top:6px">${PT.dur.toFixed(1)}秒しか録れていません。</div>` : ""}
  </div>`;
}

// 画面の縦位置と音の高さを行き来する
const pvY = (m) => PV.h - ((m - PV.lo) / Math.max(1, PV.hi - PV.lo)) * PV.h;
const pvX = (t) => ((t - PV.x0) / PV.sec) * PV.w;
const pvT = (x) => PV.x0 + (x / PV.w) * PV.sec;

function drawPitch() {
  const cv = document.getElementById("ptcv");
  if (!cv || typeof cv.getContext !== "function") return;
  PV.cv = cv;
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth || 320, h = 260;
  if (cv.width !== Math.floor(w * dpr) || cv.height !== Math.floor(h * dpr)) {
    cv.width = Math.floor(w * dpr); cv.height = Math.floor(h * dpr);
    cv.style.height = h + "px";
  }
  PV.w = w; PV.h = h;
  const g = cv.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);

  // 鍵盤の帯
  const rowH = h / Math.max(1, PV.hi - PV.lo);
  for (let m = Math.floor(PV.lo); m <= Math.ceil(PV.hi); m++) {
    const black = [1, 3, 6, 8, 10].indexOf(((m % 12) + 12) % 12) >= 0;
    const y = pvY(m + 0.5);
    g.fillStyle = black ? "rgba(255,255,255,.045)" : "rgba(255,255,255,.012)";
    g.fillRect(0, y, w, rowH);
    if (rowH > 11) {
      g.fillStyle = "rgba(255,255,255,.30)";
      g.font = "9px -apple-system,sans-serif";
      g.fillText(midiName(m), 3, y + rowH / 2 + 3);
    }
    g.strokeStyle = ((m % 12) + 12) % 12 === 0 ? "rgba(255,255,255,.16)" : "rgba(255,255,255,.05)";
    g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
  }

  if (!PT.notes.length) {
    g.fillStyle = "rgba(255,255,255,.22)";
    g.font = "12px -apple-system,sans-serif";
    const msg = PT.on ? "録音中…" : "ここに歌った音が出ます";
    g.fillText(msg, w / 2 - g.measureText(msg).width / 2, h / 2);
    return;
  }

  // 音のかたまり
  PT.notes.forEach((n, i) => {
    const x1 = pvX(n.t0), x2 = pvX(n.t1);
    if (x2 < -20 || x1 > w + 20) return;
    const sel = i === PT.sel;
    const y = pvY(n.m + n.shift);
    const bh = Math.max(10, rowH * 0.82);
    g.fillStyle = sel ? "rgba(217,119,87,.95)" : "rgba(217,119,87,.42)";
    g.beginPath();
    const r = Math.min(4, (x2 - x1) / 2);
    g.moveTo(x1 + r, y - bh / 2);
    g.arcTo(x2, y - bh / 2, x2, y + bh / 2, r);
    g.arcTo(x2, y + bh / 2, x1, y + bh / 2, r);
    g.arcTo(x1, y + bh / 2, x1, y - bh / 2, r);
    g.arcTo(x1, y - bh / 2, x2, y - bh / 2, r);
    g.fill();
    if (sel) { g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.stroke(); }

    // ビブラートやしゃくりの線
    g.strokeStyle = sel ? "#fff" : "rgba(255,255,255,.55)";
    g.lineWidth = 1.4;
    g.beginPath();
    n.pts.forEach((p, k) => {
      const px = pvX(p.t), py = pvY(n.flat ? (n.m + n.shift) : ((p.raw || p.m) + n.shift));
      if (k) g.lineTo(px, py); else g.moveTo(px, py);
    });
    g.stroke();

    // かたまりの切れ目
    if (i > 0) {
      g.strokeStyle = "rgba(255,255,255,.25)";
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(x1, 0); g.lineTo(x1, h - 12); g.stroke();
    }
    if (x2 - x1 > 26 && rowH > 9) {
      g.fillStyle = sel ? "#0A0A0A" : "rgba(0,0,0,.65)";
      g.font = "bold 9px -apple-system,sans-serif";
      g.fillText(midiName(n.m + n.shift), x1 + 3, y + 3);
    }
  });

  // 目盛り（秒）
  g.fillStyle = "rgba(255,255,255,.28)";
  g.font = "9px -apple-system,sans-serif";
  for (let t2 = Math.ceil(PV.x0); t2 <= PV.x0 + PV.sec; t2++) {
    const x = pvX(t2);
    g.fillRect(x, h - 10, 1, 10);
    g.fillText(t2 + "s", x + 2, h - 2);
  }
}

// 表示範囲を中身に合わせる
function pitchFit() {
  if (!PT.notes.length) { PV.x0 = 0; PV.sec = 4; PV.lo = 55; PV.hi = 72; return; }
  const ms = [];
  PT.notes.forEach((n) => n.pts.forEach((p) => ms.push(p.m + n.shift)));
  const lo = Math.min.apply(null, ms), hi = Math.max.apply(null, ms);
  const pad = Math.max(1.5, (hi - lo) * 0.25);
  PV.lo = Math.floor(lo - pad); PV.hi = Math.ceil(hi + pad);
  if (PV.hi - PV.lo < 6) { const c = (PV.hi + PV.lo) / 2; PV.lo = c - 3; PV.hi = c + 3; }
  PV.x0 = 0; PV.sec = Math.max(1, PT.dur);
}

// 指の操作
function pitchTouch(cv) {
  let mode = "", startD = 0, startSec = 0, startSpan = 0, startX = 0, startY = 0, startX0 = 0, startLo = 0, moved = false, hitI = -1, startC = { x: 0, y: 0 }, holdT = null, held = false;
  const pos = (e, k) => {
    const r = cv.getBoundingClientRect();
    const t2 = e.touches ? e.touches[k || 0] : e;
    return { x: t2.clientX - r.left, y: t2.clientY - r.top };
  };
  const hit = (p) => {
    for (let i = PT.notes.length - 1; i >= 0; i--) {
      const n = PT.notes[i];
      const x1 = pvX(n.t0), x2 = pvX(n.t1), y = pvY(n.m + n.shift);
      const bh = Math.max(14, (PV.h / Math.max(1, PV.hi - PV.lo)) * 0.9);
      if (p.x >= x1 - 4 && p.x <= x2 + 4 && Math.abs(p.y - y) <= bh) return i;
    }
    return -1;
  };
  cv.addEventListener("touchstart", (e) => {
    if (e.touches.length === 2) {
      mode = "zoom";
      const a = pos(e, 0), b = pos(e, 1);
      startD = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      startSec = PV.sec; startSpan = PV.hi - PV.lo;
      startX0 = PV.x0; startLo = PV.lo;
      startC = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      e.preventDefault(); return;
    }
    const p = pos(e);
    hitI = hit(p);
    moved = false;
    startX = p.x; startY = p.y; startX0 = PV.x0;
    mode = hitI >= 0 ? "note" : "pan";
    clearTimeout(holdT);
    if (hitI >= 0) {
      // 長押しでその場所を切る
      const at = pvT(p.x), idx2 = hitI;
      holdT = setTimeout(() => {
        if (moved || mode !== "note") return;
        if (splitNote(idx2, at)) { held = true; drawPitch(); render(); }
      }, 550);
    }
    if (hitI >= 0) {
      PT.sel = hitI; ptPush();
      PV.drag = { i: hitI, m0: PT.notes[hitI].shift, y0: p.y };
      drawPitch();                       // 描き直すだけ。画面は作り直さない。
    }
    e.preventDefault();
  }, { passive: false });
  cv.addEventListener("touchmove", (e) => {
    if (mode === "zoom" && e.touches.length === 2) {
      const a = pos(e, 0), b = pos(e, 1);
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const k = d / startD;
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      const tAt = startX0 + (cx / PV.w) * startSec;
      const mAt = startLo + ((PV.h - cy) / PV.h) * startSpan;
      // つまむ動きが小さい時は、2本指の移動として扱う
      if (Math.abs(d - startD) < 12) {
        PV.x0 = startX0 - ((cx - startC.x) / PV.w) * PV.sec;
        PV.lo = startLo + ((cy - startC.y) / PV.h) * startSpan;  // 指を下げたら表示も下がる
        PV.hi = PV.lo + startSpan;
      } else {
        PV.sec = Math.max(0.3, Math.min(30, startSec / k));
        const span = Math.max(3, Math.min(48, startSpan / k));
        PV.x0 = tAt - (cx / PV.w) * PV.sec;
        PV.lo = mAt - ((PV.h - cy) / PV.h) * span;
        PV.hi = PV.lo + span;
      }
      drawPitch(); e.preventDefault(); return;
    }
    const p = pos(e);
    if (Math.abs(p.x - startX) > 4 || Math.abs(p.y - startY) > 4) { moved = true; clearTimeout(holdT); }
    if (mode === "note" && PV.drag) {
      const n2 = PT.notes[PV.drag.i];
      const dm = (startY - p.y) / (PV.h / Math.max(1, PV.hi - PV.lo));
      // 半音ずつ動かし、その音の真ん中にぴたりと合わせる
      const want = n2.m + PV.drag.m0 + dm;
      n2.shift = Math.max(-24, Math.min(24, Math.round(want) - n2.m));
      drawPitch();
    } else if (mode === "pan") {
      PV.x0 = startX0 - ((p.x - startX) / PV.w) * PV.sec;
      drawPitch();
    }
    e.preventDefault();
  }, { passive: false });
  cv.addEventListener("touchend", (e) => {
    clearTimeout(holdT);
    if (held) { held = false; mode = ""; PV.drag = null; e.preventDefault(); return; }
    if (mode === "note" && !moved && hitI >= 0) { PT.hist.pop(); playPitch(hitI); }   // 押しただけなら鳴らす
    if (mode === "note") render();       // 離した時にだけ整える
    mode = ""; PV.drag = null;
    e.preventDefault();
  }, { passive: false });
}

/* ---------------- メトロノーム ---------------- */
// 鳴らす時刻をあらかじめ音の仕組みに渡すので、画面の重さに影響されず正確に刻む。
// 1小節を4拍とし、2＝2分音符 / 4＝4分音符 / 8＝8分音符 / 16＝16分音符 で刻む。
let met = null;
const metBpm = () => S.bpm || 120;
const metSub = () => S.sub || 4;

function metClick(t, accent) {
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = "square";
  o.frequency.value = accent ? 1800 : 1100;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(accent ? 0.5 : 0.24, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
  o.connect(g); g.connect(AC.destination);
  o.start(t); o.stop(t + 0.05);
}
const metStep = () => (60 / metBpm()) * 4 / metSub();

function metStart() {
  freeMic();
  unlockAudio();
  if (!AC) return;
  metStop(true);
  met = { next: AC.currentTime + 0.12, n: 0, beat: 0 };
  met.timer = setInterval(() => {
    if (!met || !AC) return;
    const sub = metSub();
    while (met.next < AC.currentTime + 0.15) {
      metClick(met.next, met.n % sub === 0);
      met.beat = met.n % sub;
      met.next += metStep();
      met.n++;
      const el = document.getElementById("metbeat");
      if (el) el.textContent = String(met.beat + 1);
    }
  }, 25);
  keepAwake();
  render();
}
function metStop(quiet) {
  if (met) { clearInterval(met.timer); met = null; }
  if (!quiet) render();
}
function metSet(bpm) {
  S.bpm = Math.max(30, Math.min(280, Math.round(bpm)));
  save(); render();
}
let taps = [];
function metTap() {
  const now = Date.now();
  if (taps.length && now - taps[taps.length - 1] > 2500) taps = [];
  taps.push(now);
  if (taps.length > 5) taps.shift();
  if (taps.length >= 2) {
    let sum = 0;
    for (let i = 1; i < taps.length; i++) sum += taps[i] - taps[i - 1];
    metSet(60000 / (sum / (taps.length - 1)));
  } else render();
}
function metroHTML() {
  return `<div class="card">
    <div class="row" style="margin-bottom:10px">
      <div class="grow" style="font-size:34px;font-weight:700;line-height:1;letter-spacing:-.03em">${metBpm()}<span style="font-size:11px;color:var(--dim);font-weight:400;margin-left:6px">BPM</span></div>
      <div id="metbeat" style="font-size:26px;color:${met ? "var(--accent)" : "var(--dim)"};width:32px;text-align:center">${met ? met.beat + 1 : "–"}</div>
      <button class="chip" data-act="${met ? "metstop" : "metstart"}"
        style="${met ? "background:var(--bad);color:#0A0A0A" : "background:var(--accent);color:#0A0A0A"}">${met ? "停止" : "開始"}</button>
    </div>
    <div class="row" style="margin-bottom:8px">
      <button class="chip sm" data-act="bpm" data-id="-5">−5</button>
      <button class="chip sm" data-act="bpm" data-id="-1">−1</button>
      <button class="chip sm grow" data-act="mettap">タップでテンポ</button>
      <button class="chip sm" data-act="bpm" data-id="1">＋1</button>
      <button class="chip sm" data-act="bpm" data-id="5">＋5</button>
    </div>
    <div class="row">
      ${[2, 4, 8, 16].map((b) => `<button class="chip sm grow" data-act="metsub" data-id="${b}"
        style="${metSub() === b ? "background:var(--accent);color:#0A0A0A" : ""}">${b}ビート</button>`).join("")}
    </div>
  </div>`;
}

/* ---------------- 音声メモ（この端末の中だけ） ---------------- */
let DB = null;
function db() {
  return new Promise((res, rej) => {
    if (DB) return res(DB);
    if (!window.indexedDB) return rej(new Error("この端末では音声を保存できません。"));
    const r = indexedDB.open("utacheck", 2);
    r.onupgradeneeded = () => {
      const d2 = r.result;
      if (!d2.objectStoreNames.contains("clips")) d2.createObjectStore("clips");
      if (!d2.objectStoreNames.contains("state")) d2.createObjectStore("state");
    };
    r.onsuccess = () => { DB = r.result; res(DB); };
    r.onerror = () => rej(r.error);
  });
}
async function putClip(id, blob) {
  const recordingInboxDone = recordingInboxAdmitWriter();
  try {
  const d = await db();
  return await new Promise((res, rej) => {
    const t = d.transaction("clips", "readwrite");
    t.objectStore("clips").put(blob, id);
    t.oncomplete = () => { if (id.startsWith("xls:") && typeof recordingAssignmentWorkbookCache !== "undefined") recordingAssignmentWorkbookCache.delete(id.slice(4));res(); }; t.onerror = t.onabort = () => rej(t.error || new Error("保存が中断されました"));
  });
  } finally { recordingInboxDone(); }
}
async function getClip(id) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction("clips", "readonly");
    const q = t.objectStore("clips").get(id);
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
  });
}
// The original workbook belongs to its imported song, even after show/take duplication.
function excelSourceCandidates(so) {
  const songs = [...(S.songs || []), ...(S.rsongs || []), ...(S.trash || []).flatMap(t => t.songs || [])];
  const shows = [...(S.shows || []), ...(S.trash || []).flatMap(t => t.shows || [])];
  const out = [], seen = new Set([so.id]);
  const add = id => { if (id && !seen.has(id)) { seen.add(id); out.push(id); } };
  add(so.xlsSourceId);
  let parent = so.from;
  const visitedParents = new Set([so.id]);
  while (parent && !visitedParents.has(parent)) {
    visitedParents.add(parent);
    const prev = songs.find(x => x.id === parent);
    if (prev?.groupId && so.groupId && prev.groupId !== so.groupId) break;
    add(parent); add(prev?.xlsSourceId); parent = prev?.from;
  }
  const layout = x => JSON.stringify([x.title, x.sheetName || "", (x.lines || []).map(l =>
    [l.t || "", l.cell || "", l.lcell || "", l.raw || l.labelRaw || l.label || "", l.extraCell || "", l.extraRaw || ""])]);
  const signature = layout(so);
  const matches = songs.filter(x => x.id !== so.id && (!so.groupId || !x.groupId || x.groupId === so.groupId) && layout(x) === signature);
  const visitedShows = new Set();
  let show = shows.find(x => x.id === so.showId);
  while (show?.from && !visitedShows.has(show.from)) {
    visitedShows.add(show.from);
    const source = matches.filter(x => x.showId === show.from);
    if (source.length === 1) { add(source[0].xlsSourceId); add(source[0].id); }
    show = shows.find(x => x.id === show.from);
  }
  // Never choose by title alone: two arrangements can have the same title.
  const originals = matches.filter(x => x.xls && !x.xlsSourceId);
  if (originals.length === 1) add(originals[0].id);
  return out;
}
// Original Excel recovery only compares exact sheet/row data. It never remaps lyrics.
function originalExcelLayout(so, resolveName = id => member(id)?.name, original, verifiedDigest) {
  if (!so || !so.sheetName || !Array.isArray(so.lines) || !so.lines.some(l => l.t && l.lcell)) return "";
  const text = value => String(value == null ? "" : value);
  // Multiple workbook spellings may refer to one saved singer. Check the
  // explicit bindings for this workbook on each row before comparing labels.
  const bindings = new Map();
  if (verifiedDigest && so.preparedOriginalSha256 === verifiedDigest && Array.isArray(so.preparedWorkbookMembers)) {
    for (const binding of so.preparedWorkbookMembers) {
      if (!Array.isArray(binding) || binding.length !== 3) return "";
      const [id, storedName, sourceName] = binding;
      if (!id || !storedName || !sourceName || (bindings.has(sourceName) && bindings.get(sourceName).id !== id)) return "";
      bindings.set(sourceName, {id,storedName});
    }
  }
  const named = (ids = [], sourceNames) => {
    const people = ids.map(id => {
      const name = resolveName(id);
      if (typeof name !== "string" || !name) throw new Error("元Excelの担当名を確認できません。");
      return {id,name};
    });
    if (!bindings.size || !Array.isArray(sourceNames)) return people.map(person => person.name).sort();
    const sourceCounts = new Map();
    for (const name of sourceNames) {
      const entry = bindings.get(name);
      const matches = people.filter(person => entry ? person.id === entry.id && person.name === entry.storedName : person.name === name);
      if (!matches.length || matches.some(person => person.id !== matches[0].id)) return null;
      const id = matches[0].id;
      sourceCounts.set(id, (sourceCounts.get(id) || 0) + 1);
    }
    for (const {id} of people) {
      const count = sourceCounts.get(id);
      if (!count) return null;
      sourceCounts.set(id, count - 1);
    }
    return sourceNames.slice().sort();
  };
  const pairs = obj => Object.keys(obj || {}).sort().map(k => [k, obj[k]]);
  return JSON.stringify({
    sheet:so.sheetName, micSheet:so.micSheet || "", micMap:pairs(so.micMap),
    blocks:Object.keys(so.blocks || {}).sort().map(k => [k,named(so.blocks[k],original?.blocks?.[k])]),
    blockCells:pairs(so.blockCells), blockRows:(so.blockRows || []).map(r => [r.b,r.ncell || "",r.lcell || ""]),
    // An empty separator has no editable Excel content. Older imports chose
    // different empty cells at a printed-column break for the same separator.
    lines:so.lines.map((l,i) => {
      const heading=typeof AbsenceChanges!=='undefined' && AbsenceChanges.heading(l);
      return [!!l.gap,text(l.t),l.gap && !l.t && !(l.parts || []).length ? "" : text(l.cell),l.gap && !l.t && !(l.parts || []).length ? "" : text(l.lcell),
      heading ? "" : text(l.raw == null ? l.labelRaw == null ? l.label : l.labelRaw : l.raw),
      heading ? "" : text(l.labelRaw == null ? l.raw == null ? l.label : l.raw : l.labelRaw),
      // Older publications omitted the gray-fill-derived cut marker. Infer it
      // only for comparison when absent; never change the saved song or accept
      // a contradictory explicit marker. Lyrics, owners and cells still match.
      text(l.extraCell),text(l.extraRaw),heading ? false : !!l.cont,!!(l.sourceCut ?? l.cut ?? original?.lines[i]?.cut),heading ? [] : named(l.parts,original?.lines?.[i]?.parts)];
    })
  });
}
function originalExcelSourceGroupAllowed(so,key) {
  const songs = [...(S.songs || []),...(S.rsongs || []),...(S.trash || []).flatMap(t => t.songs || [])];
  const shows = [...(S.shows || []),...(S.trash || []).flatMap(t => t.shows || [])];
  const groupOf = item => item.groupId || shows.find(show => show.id === item.showId)?.groupId || "";
  const target = groupOf(so);
  const owner = key.startsWith("xls:") && songs.find(item => "xls:" + item.id === key);
  if (owner && groupOf(owner)) return groupOf(owner) === target;
  const aliases = songs.filter(item => item.xlsSourceId && "xls:" + item.xlsSourceId === key);
  const known = aliases.map(groupOf).filter(Boolean);
  return !known.length || !!target && known.includes(target);
}
async function readOriginalExcel(blob, prepared = {}) {
  if (!(blob instanceof Blob) || !blob.size || blob.size > 16 * 1024 * 1024) return null;
  if (prepared.validated) return prepared;
  const bytes = prepared.bytes || new Uint8Array(await blob.arrayBuffer());
  // Byte-addressed parsing cache: IDB reads return fresh Blob objects, but the
  // same verified workbook need not be decompressed for every tap or song.
  const digest = await startupExcelDigest(blob), cache = readOriginalExcel.cache ||= new Map();
  if (cache.has(digest)) {
    const source = cache.get(digest); cache.delete(digest); cache.set(digest,source); return source;
  }
  if (!startupExcelWithinBudget(bytes)) return null;
  let wb = prepared.workbook;
  if (!wb) {
    try { wb = XLSX.read(bytes,{type:"array",cellStyles:true,bookFiles:true}); }
    catch (_) { wb = XLSX.read(bytes,{type:"array",bookFiles:true}); }
  }
  if (!Array.isArray(wb.SheetNames) || new Set(wb.SheetNames).size !== wb.SheetNames.length || wb.SheetNames.length > 32) return null;
  const originalRanges = Object.fromEntries(Object.entries(wb.Sheets || {}).map(([name,sheet]) => [name,sheet["!ref"] || ""]));
  let cells = 0, gridCells = 0;
  for (const sheet of Object.values(wb.Sheets || {})) {
    for (const address of Object.keys(sheet)) if (/^[A-Z]+[1-9]\d*$/.test(address)) {
      const point = XLSX.utils.decode_cell(address);
      if (point.r >= 20000 || point.c >= 512 || ++cells > 250000) return null;
    }
    trimExcelRange(sheet);
    if (sheet["!ref"]) {
      const range = XLSX.utils.decode_range(sheet["!ref"]);
      gridCells += (range.e.r + 1) * (range.e.c + 1);
      if (gridCells > 1500000) return null;
    }
  }
  Object.assign(prepared,{bytes,workbook:wb,originalRanges,digest,validated:true});
  prepared.songs ||= new Map(); prepared.layouts ||= new Map();
  cache.set(digest,prepared);
  while (cache.size > 12 || [...cache.values()].reduce((n,value) => n + value.bytes.byteLength,0) > 32*1024*1024) cache.delete(cache.keys().next().value);
  return prepared;
}
async function originalExcelSheet(prepared, sheetName, current = S, savedSong) {
  if (!prepared.workbook.SheetNames.includes(sheetName)) return null;
  // Before role-aware imports a literal name such as "乙（ハモ）" was
  // registered as "乙ハモ". Only reproduce that interpretation for an
  // existing song which actually references that old identity on that label.
  const legacy = savedSong?.lines?.some(line => {
    const label = line.raw || line.labelRaw || line.label || "";
    if (!/[（(]\s*ハモ\s*[）)]/.test(label)) return false;
    const names = splitNames(label);
    return splitNames(label,true).some(name => !names.includes(name) &&
      (current.members || []).some(person => person.name === name && (line.parts || []).includes(person.id)));
  });
  const cacheKey = legacy ? "\0legacy-harmony\0" + sheetName : sheetName;
  if (!prepared.songs.has(cacheKey)) {
    const options = legacy ? {namesOf:label => splitNames(label,true)} : {};
    const parsed = await parseXLSX({name:"original.xlsx"},prepared.bytes,{...options,state:current,workbook:prepared.workbook,sheetName,inspectOriginal:true});
    const candidate = buildSong(parsed,{...options,addMember:name => ({id:name}),uid:() => "original-excel-inspection"});
    prepared.songs.set(cacheKey,candidate);
    prepared.layouts.set(candidate,originalExcelLayout(candidate,id => id));
  }
  return prepared.songs.get(cacheKey);
}
async function inspectOriginalExcel(so, blob, prepared, current = S) {
  if (!originalExcelLayout(so,id => (current.members || []).find(m => m.id === id)?.name)) return false;
  const source = await readOriginalExcel(blob,prepared);
  if (!source || !source.workbook.SheetNames.includes(so.sheetName)
    || so.micSheet && !source.workbook.SheetNames.includes(so.micSheet)) return false;
  const candidate = await originalExcelSheet(source,so.sheetName,current,so);
  const expected = originalExcelLayout(so,id => (current.members || []).find(m => m.id === id)?.name,candidate,source.digest);
  return source.layouts.get(candidate) === expected;
}
// Expand only missing A/B definitions proven by the original workbook.
// The full row/cell/lyric comparison below still has to succeed.
function originalExcelGroupRepair(so,expected,current) {
  const definitions={...so.blocks},missing=Object.keys(expected.blocks||{}).filter(label=>!Object.prototype.hasOwnProperty.call(definitions,label));
  if(!missing.length)return so;
  const members=current.members||[],aliases=new Map();
  const used=new Set([...(so.roster||[]),...so.lines.flatMap(line=>[...(line.parts||[]),...(line.main||[]),...(line.extra||[])])]);
  for(const label of missing){
    const ids=[];
    for(const name of expected.blocks[label]){
      const named=members.filter(member=>member.name===name),scoped=named.filter(member=>used.has(member.id));
      const matches=scoped.length?scoped:named;
      if(matches.length!==1)return null;
      ids.push(matches[0].id);
    }
    definitions[label]=ids;
    for(const member of members.filter(member=>member.name===label))aliases.set(member.id,ids);
  }
  const expand=ids=>[...new Set((ids||[]).flatMap(id=>aliases.get(id)||[id]))];
  return {...so,blocks:definitions,roster:expand(so.roster),lines:so.lines.map(line=>({...line,
    parts:expand(line.parts),...(Array.isArray(line.main)?{main:expand(line.main)}:{}),...(Array.isArray(line.extra)?{extra:expand(line.extra)}:{})}))};
}
// Reattach only after original rows, singers and cell positions have matched.
// Existing addresses must still match; an ambiguous worksheet is not guessed.
async function originalExcelAttachment(so, blob, prepared = {}, current = S) {
  if (!Array.isArray(so.lines) || !so.lines.some(l => l.t)) return null;
  const source = await readOriginalExcel(blob,prepared);
  if (!source) return null;
  const candidates = [];
  for (const sheetName of source.workbook.SheetNames) {
    if (so.sheetName && so.sheetName !== sheetName) continue;
    let candidate;
    try { candidate = await originalExcelSheet(source,sheetName,current,so); } catch (_) { continue; }
    if(candidate.lines.length!==so.lines.length){
      const empty=line=>line.gap&&!line.t&&!(line.parts||[]).length&&!line.extraCell;
      const currentContent=so.lines.filter(line=>!empty(line)),sourceContent=candidate.lines.filter(line=>!empty(line));
      if(currentContent.length!==sourceContent.length)continue;
      let at=0;candidate={...candidate,lines:so.lines.map(line=>empty(line)?{...line}:sourceContent[at++])};
    }
    // Reject unrelated songs before resolving hundreds of singer references.
    // This is only a necessary check; matching rows still pass every original
    // assignment, address and worksheet check below before anything is linked.
    if(so.lines.some((line,i)=>!!line.gap!==!!candidate.lines[i].gap||String(line.t??'')!==String(candidate.lines[i].t??'')))continue;
    const repair = expected => {
      const base=originalExcelGroupRepair(so,expected,current);if(!base)return null;
      return ({...base,
      sheetName:so.sheetName || expected.sheetName,
      micSheet:so.micSheet || expected.micSheet,
      micMap:so.micMap || expected.micMap,
      blockCells:{...expected.blockCells,...so.blockCells},
      blockRows:so.blockRows?.length ? so.blockRows : expected.blockRows,
      lines:base.lines.map((line,i) => ({...line,...(line.cut==null&&expected.lines[i].cut?{cut:1}:{}),cell:line.cell || expected.lines[i].cell,
        lcell:line.lcell || expected.lines[i].lcell,extraCell:line.extraCell || expected.lines[i].extraCell,
        raw:line.raw ?? expected.lines[i].raw,labelRaw:line.labelRaw ?? expected.lines[i].labelRaw,extraRaw:line.extraRaw ?? expected.lines[i].extraRaw}))});};
    const matches = (repaired,expected) => !!repaired && originalExcelLayout(repaired,id => (current.members || []).find(m => m.id === id)?.name,expected,source.digest) === originalExcelLayout(expected,id => id);
    let repaired = repair(candidate);
    if (matches(repaired,candidate)) { candidates.push(repaired); continue; }
    // Before range trimming was introduced, sheet_to_json started at !ref's
    // first row but the parser numbered it as row 1. Recover only that exact
    // workbook-proven offset, with all lyrics, owners and shifted cells equal.
    const range = source.originalRanges?.[sheetName];
    const rowOffset = range ? XLSX.utils.decode_range(range).s.r : 0;
    if (!rowOffset) continue;
    const shift = address => {
      if (!address) return address;
      const point = XLSX.utils.decode_cell(address); point.r -= rowOffset;
      return point.r >= 0 ? XLSX.utils.encode_cell(point) : "__invalid__";
    };
    const legacy = {...candidate,
      blockCells:Object.fromEntries(Object.entries(candidate.blockCells || {}).map(([name,address]) => [name,shift(address)])),
      blockRows:(candidate.blockRows || []).map(row => ({...row,ncell:shift(row.ncell),lcell:shift(row.lcell)})),
      lines:candidate.lines.map(line => ({...line,cell:shift(line.cell),lcell:shift(line.lcell),extraCell:shift(line.extraCell)}))};
    repaired = repair(legacy);
    if (matches(repaired,legacy)) candidates.push({...repaired,blockCells:candidate.blockCells,blockRows:candidate.blockRows,
      lines:repaired.lines.map((line,i) => ({...line,cell:candidate.lines[i].cell,lcell:candidate.lines[i].lcell,extraCell:candidate.lines[i].extraCell}))});
  }
  // A filename explicitly requesting 1Half can identify that worksheet after
  // every lyric, assignment and cell has already matched. Other matching full
  // sheets do not erase the requested arrangement when old publications lack
  // sheetName. Never use this title hint to accept a nonmatching worksheet.
  if (!so.sheetName && /1[\s_-]*half|ワンハーフ/i.test(String(so.title || "").normalize("NFKC"))) {
    const isHalf = name => /^(?:(?:歌|唄)割り?[\s_-]*)?(?:1[\s_-]*half|ワンハーフ)(?:[\s_-]*(?:歌|唄)割り?)?$/i.test(name.normalize("NFKC").trim());
    if (source.workbook.SheetNames.some(isHalf)) {
      const half = candidates.filter(item => isHalf(item.sheetName));
      return half.length === 1 ? half[0] : null;
    }
  }
  if (candidates.length === 1) return candidates[0];
  // Older publications also omitted sheet names. A normal song may share its
  // exact cells with explicitly named short versions in the same workbook.
  // Prefer the sole standard 歌割 sheet only in that narrow case; unknown
  // duplicate sheets and a requested short version remain ambiguous.
  const shortVersion = /アニメ|anime|TV[\s._-]*size|テレビサイズ|1[\s_-]*half|ワンハーフ|ハーフ/i;
  if (!so.sheetName && !shortVersion.test(String(so.title || "").normalize("NFKC"))) {
    const standard = candidates.filter(item => /^(?:歌|唄)割り?$/.test(item.sheetName.normalize("NFKC").trim()));
    if (standard.length === 1 && candidates.every(item => item === standard[0] || shortVersion.test(item.sheetName.normalize("NFKC")))) return standard[0];
  }
  return null;
}
function attachOriginalExcelMetadata(so, repaired, sourceId, at) {
  // The existing objects and annotation indexes remain stable.
  for (const key of ["sheetName","micSheet","micMap","blockCells","blockRows","blocks","roster"]) {
    if (JSON.stringify(so[key]) !== JSON.stringify(repaired[key])) so[key] = repaired[key];
  }
  so.lines.forEach((line,i) => {
    for (const key of ["cell","lcell","extraCell","raw","labelRaw","extraRaw","parts","main","extra","cut","sourceCut"]) if (repaired.lines[i][key] != null && line[key] !== repaired.lines[i][key]) line[key] = repaired.lines[i][key];
  });
  so.xlsSourceId = sourceId; so.xls = 1; so.xlsAt = at;
}
async function storedOriginalExcelEntries() {
  const d = await db();
  return new Promise((resolve,reject) => {
    const tx = d.transaction(["clips","state"],"readonly"), items = []; let bytes = 0, failed = false;
    for (const [storeName,prefix] of [["clips","xls:"],["state","preserved:excel:v1:"]]) {
      const request = tx.objectStore(storeName).openCursor(IDBKeyRange.bound(prefix,prefix + "\uffff"));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        const key = cursor.key, blob = cursor.value;
        if (typeof key === "string" && key.startsWith(prefix) && blob instanceof Blob
          && (storeName === "clips" || /^preserved:excel:v1:[a-f0-9]{64}$/.test(key))) {
          bytes += blob.size;
          if (items.length >= 1024 || bytes > 256 * 1024 * 1024) { failed = true; tx.abort(); return; }
          items.push({key,blob});
        }
        cursor.continue();
      };
    }
    tx.oncomplete = () => resolve(items);
    tx.onerror = tx.onabort = () => reject(new Error(failed ? "保管済みExcelが多いため、元Excelを選んで再添付してください。" : "保管済みExcelを確認できませんでした。"));
  });
}
async function getOriginalExcel(so, searchStored = false, isActive = () => true) {
  const sourceId = so.xlsSourceId || (so.preparedOriginalSha256 && "sha256-" + so.preparedOriginalSha256);
  const keys = [...new Set([sourceId && "xls:" + sourceId,"xls:" + so.id,
    ...excelSourceCandidates(so).map(id => "xls:" + id)].filter(Boolean))];
  const checked = new Set(), expectedDigest = /^sha256-([a-f0-9]{64})$/.exec(sourceId || "")?.[1];
  const matches = async (key,blob) => {
    checked.add(key);
    if (!isActive() || !originalExcelSourceGroupAllowed(so,key) || !blob || !await inspectOriginalExcel(so,blob).catch(() => false) || !isActive()) return false;
    const pinned = /^(?:xls:sha256-|preserved:excel:v1:)([a-f0-9]{64})$/.exec(key);
    const digest = (pinned || expectedDigest) && await startupExcelDigest(blob);
    return isActive() && (!pinned || digest === pinned[1]) && (!expectedDigest || digest === expectedDigest);
  };
  let found = null, digest = "";
  const collect = async (key,blob) => {
    if (!await matches(key,blob)) return true;
    const next = await startupExcelDigest(blob);
    if (found && digest !== next) return false;
    found = blob; digest = next; return true;
  };
  for (const key of keys) {
    if (!isActive()) return null;
    const blob = await getClip(key);
    if (!await collect(key,blob) || !isActive()) return null;
    // New immutable bindings pin the exact workbook bytes, including its formatting.
    if (found && key === "xls:" + sourceId && expectedDigest) return found;
  }
  if (found || !searchStored) return found;
  for (const item of await storedOriginalExcelEntries()) {
    if (!isActive()) return null;
    if (checked.has(item.key)) continue;
    await new Promise(resolve => setTimeout(resolve,0));
    if (!await collect(item.key,item.blob) || !isActive()) return null;
  }
  return found;
}
function originalExcelExportContext() {
  const state = S, revision = stateRevision, showId = S.showId, groupId = S.groupId, snapshot = JSON.stringify(S);
  const isActive = () => S === state && stateRevision === revision && S.showId === showId && S.groupId === groupId
    && recordingInboxCanWrite() && !VIEW() && !preview;
  return {isActive,assertUnchanged:() => {
    if (!isActive() || JSON.stringify(S) !== snapshot) throw new Error("確認中に公演・歌割・記録が変わりました。Excel出力をもう一度押してください。");
  }};
}

async function originalExcelExportSource(so, context = {}) {
  const active = () => !context.isActive || context.isActive();
  const assertActive = () => { if (!active()) throw new Error("確認中に画面の状態が変わりました。Excel出力をもう一度押してください。"); };
  const complete = value => { assertActive(); context.assertUnchanged?.(); return value; };
  assertActive();
  const local = await getOriginalExcel(so,false,active); assertActive();
  if (local) return complete({blob:local,song:so});
  const signature = JSON.stringify([so,(S.members || []).map(m => [m.id,m.name])]);
  const cache = originalExcelExportSource.cache ||= new WeakMap(), prior = cache.get(so);
  if (prior?.signature === signature) {
    const blob = await getClip("xls:"+prior.id); assertActive();
    if (blob instanceof Blob && await startupExcelDigest(blob) === prior.id.slice(7)) { return complete({blob,song:prior.song}); }
    cache.delete(so);
  }
  let remote;
  if (typeof PrivatePreparationUI !== "undefined" && PrivatePreparationUI.readOriginalExcelPackets) {
    // This owner-authenticated read is allowed while the export dialog is open.
    // It does not apply schedules or acquire the editor's state transaction.
    context.originals ||= PrivatePreparationUI.readOriginalExcelPackets({isActive:active});
    remote = await context.originals; assertActive();
  }
  const remember = async (blob,repaired) => {
    assertActive(); const id = await storeOriginalExcel(blob); assertActive();
    const result = complete({blob,song:repaired}); cache.set(so,{signature,id,song:repaired}); return result;
  };
  const normalize = value => String(value || "").normalize("NFC").replace(/\.(xlsx|xlsb|xls)$/i,"").trim().toLowerCase();
  const stem = value => normalize(value).replace(/^(?:m|en)\d+[_\s]*/i,"").replace(/[_\s]*(?:new)?(?:歌割り?|唄割り?)$/i,"").replace(/[\s_]+/g,"");
  const packetMatch = async operation => {
    assertActive(); const packet = operation.packet;
    const decode = async file => {
      const binary = atob(file.base64), bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const blob = new Blob([bytes]);
      if (blob.size !== file.size || await startupExcelDigest(blob) !== file.sha256) throw new Error("受信した元Excelの内容が一致しません。");
      return blob;
    };
    const original = await decode(packet), repaired = await originalExcelAttachment(so,original,{},S); assertActive();
    if (!repaired) return null;
    const blob = packet.exportFile ? await decode(packet.exportFile) : original;
    const outputSong = packet.exportFile ? await originalExcelAttachment(repaired,blob,{},S) : repaired; assertActive();
    if (!outputSong) return null;
    return {blob,song:outputSong,original,id:"sha256-"+(packet.exportFile || packet).sha256};
  };
  if (remote?.status === "ready") {
    const all = (remote.operations || []).filter(op => !so.preparedOriginalSha256 || op.packet.sha256 === so.preparedOriginalSha256 ||
      "sha256-"+(op.packet.exportFile || op.packet).sha256 === so.xlsSourceId);
    const pinned = all.filter(op => "sha256-"+(op.packet.exportFile || op.packet).sha256 === so.xlsSourceId);
    const exact = all.filter(op => normalize(op.packet.name) === normalize(so.title));
    const named = exact.length ? exact : all.filter(op => stem(op.packet.name) === stem(so.title));
    // A unique source filename narrows the search; lyrics, singers and cells
    // still have to match. It never authorizes a title-only attachment.
    const primary = pinned.length ? pinned : named;
    const sets = primary.length ? [primary,all.filter(op => !primary.includes(op))] : [all];
    for (const operations of sets) {
      const matches = [];
      for (const op of operations) {
        const match = await packetMatch(op); if (match) matches.push(match);
        await new Promise(resolve => setTimeout(resolve,0)); assertActive();
      }
      if (!matches.length) continue;
      const pinned = matches.find(match => match.id === so.xlsSourceId);
      const unique = new Map(matches.map(match => [match.id,match]));
      if (!pinned && unique.size !== 1) throw Object.assign(new Error("一致する元Excelが複数あるため、原本を一意に決められません。曲・指摘は保持しています。"),{originalExcelMissing:true});
      const match = pinned || unique.values().next().value;
      if (match.original !== match.blob) { await storeOriginalExcel(match.original); assertActive(); }
      return remember(match.blob,match.song);
    }
  }
  // Older local uploads may predate the immutable link metadata.
  let found = null, digest = "";
  for (const item of await storedOriginalExcelEntries()) {
    assertActive(); if (!originalExcelSourceGroupAllowed(so,item.key)) continue;
    const expected = /^(?:xls:sha256-|preserved:excel:v1:)([a-f0-9]{64})$/.exec(item.key)?.[1];
    const pinned = /^sha256-([a-f0-9]{64})$/.exec(so.xlsSourceId || "")?.[1] || so.preparedOriginalSha256;
    if (expected || pinned) {
      const actual = await startupExcelDigest(item.blob);
      if (expected && actual !== expected || pinned && actual !== pinned) continue;
    }
    const repaired = await originalExcelAttachment(so,item.blob,{},S).catch(() => null);
    if (repaired) {
      const nextDigest = await startupExcelDigest(item.blob);
      if (found && nextDigest !== digest) { found = null; break; }
      found = {blob:item.blob,song:repaired}; digest = nextDigest;
    }
    await new Promise(resolve => setTimeout(resolve,0));
  }
  assertActive(); if (found) return remember(found.blob,found.song);
  const message = remote?.status === "ready"
    ? "原本を確認しましたが、この曲の歌詞・担当・セル位置との一致を確認できません。曲・指摘は保持しています。"
    : remote ? "元Excelを受信できませんでした（" + (remote.code || "通信未完了") + "）。接続が戻ってからExcel出力を押してください。曲・指摘は保持しています。"
    : "端末に一致する元Excelがありません。元Excelを再添付してください。曲・歌詞・指摘はそのまま残っています。";
  throw Object.assign(new Error(message),{originalExcelMissing:true});
}

async function storeOriginalExcel(blob) {
  if (!(blob instanceof Blob) || !blob.size || blob.size > 16 * 1024 * 1024
    || !startupExcelWithinBudget(new Uint8Array(await blob.arrayBuffer()))) throw new Error("元Excelを安全に保管できるサイズ・形式ではありません。");
  const digest = await startupExcelDigest(blob), id = "sha256-" + digest, key = "xls:" + id;
  const old = await getClip(key);
  if (old) {
    if (!(old instanceof Blob) || old.size !== blob.size || await startupExcelDigest(old) !== digest)
      throw new Error("同じ保存先の元Excelが一致しません。既存ファイルは上書きしていません。");
  } else await putClip(key,blob);
  const check = await getClip(key);
  if (!(check instanceof Blob) || check.size !== blob.size || await startupExcelDigest(check) !== digest)
    throw new Error("元Excelの保存後確認に失敗しました。曲との紐付けは変更していません。");
  return id;
}
function originalExcelRepairHTML(ids) {
  if (VIEW()) return "";
  const songs = [...new Set(ids || [])].map(id => S.songs.find(so => so.id === id)).filter(Boolean);
  return songs.length ? '<p class="note">元Excelの歌詞・担当・セル位置が一致した曲は、曲・歌詞・指摘を保って再添付できます。別端末へJSONだけを復元した場合、元ファイルは含まれていません。</p>'
    + '<button class="organize-action" data-act="excel-reattach-batch" data-id="' + h(songs[0].id) + '">このグループの元Excelをまとめて再添付</button>'
    + songs.map(so => '<button class="organize-action" data-act="excel-reattach" data-id="' + h(so.id) + '">' + h(songName(so)) + '：元Excelを再添付</button>').join("") : "";
}
function originalExcelFileInput(songId, batch = false) {
  if (VIEW() || preview || U.importing) return;
  if (!(batch && songId === "__all__") && !S.songs.some(so => so.id === songId)) return;
  U.excelAttachId = songId; U.excelAttachBatch = batch;
  let input = document.getElementById("exceloriginalfile");
  if (!input) {
    input = document.createElement("input");
    input.type = "file"; input.id = "exceloriginalfile"; input.hidden = true;
    input.accept = ".xlsx,.xlsm,.xlsb,.xls,.csv";
    document.body.appendChild(input);
  }
  input.multiple = batch; input.value = ""; input.click();
}
async function reattachOriginalExcel(songId,file) {
  const release = enterRecordingInboxEditor();
  if (!release) return false;
  try {
    const so = S.songs.find(item => item.id === songId);
    if (!so || VIEW() || preview) return false;
    const state = S, before = JSON.stringify(S);
    const draft = () => JSON.stringify([U.view,U.songIdx,U.showFilter,U.sheet || null,U.wordEdit || null]);
    const beforeDraft = draft();
    const unchanged = () => S === state && S.songs.find(item => item.id === songId) === so
      && JSON.stringify(S) === before && draft() === beforeDraft && !typingNow() && !VIEW() && !preview && recordingInboxCanWrite();
    if (!/\.(xlsx|xlsm|xlsb|xls|csv)$/i.test(file.name)) throw new Error("元のExcelファイルを選んでください。");
    U.busy = "元Excelと歌詞・担当・セル位置を照合しています…"; render();
    if (file.size > 16 * 1024 * 1024) throw new Error("元Excelが大きすぎます。16MB以下の元ファイルを選んでください。");
    const blob = new Blob([await file.arrayBuffer()]);
    const repaired = await originalExcelAttachment(so,blob);
    if (!repaired) throw new Error("歌詞・担当・セル位置が現在の曲と一致しません。このファイルは紐付けていません。取り込み前の元Excelを選んでください。");
    if (!unchanged()) throw new Error("確認中に曲が変わりました。もう一度元Excelを選んでください。");
    if (!await automaticBackupBeforeEdit("original-excel-reattach")) return false;
    if (!unchanged()) throw new Error("保存前に曲が変わりました。もう一度元Excelを選んでください。");
    const sourceId = await storeOriginalExcel(blob);
    if (!unchanged()) throw new Error("保存中に曲が変わりました。元Excelは保管しましたが紐付けは変更していません。");
    attachOriginalExcelMetadata(so,repaired,sourceId,Date.now());
    delete XLOOK[so.id];
    const expected = JSON.stringify(packState(S)); save(); await saveNow();
    if (saveErr || await loadRaw() !== expected || JSON.stringify(packState(S)) !== expected)
      throw new Error("元Excelは保管しましたが、曲の紐付けを保存できませんでした。保存領域を確認してください。");
    U.menu = null;
    alert("元Excelを再添付し、保存後の一致を確認しました。\n曲・歌詞・指摘はそのままです。Excel出力をもう一度押してください。");
    return true;
  } finally { U.busy = ""; render(); release(); }
}

function originalExcelGroupTargets(songId) {
  const all = songId === "__all__";
  const selected = S.songs.find(so => so.id === songId);
  const groupOf = so => so.groupId || S.shows.find(sh => sh.id === so.showId)?.groupId || "";
  const groupId = selected && groupOf(selected);
  if (!all && !groupId) throw new Error("対象グループを確認できません。公演を選び直してください。");
  const songs = [...S.songs,...(all ? S.rsongs || [] : [])].filter(so => !so.hidden && (all || groupOf(so) === groupId)
    && (so.xls || so.xlsSourceId || so.sheetName || so.lines?.some(l => l.cell || l.lcell)));
  if (new Set(songs.map(so => so.id)).size !== songs.length) throw new Error("曲IDが重複しているため、紐付けを変更していません。");
  return songs;
}

async function reattachOriginalExcelBatch(songId, files) {
  const release = enterRecordingInboxEditor();
  if (!release) return false;
  try {
    if (VIEW() || preview) return false;
    const selected = Array.from(files || []);
    if (!selected.length || selected.length > 100 || selected.some(f => !Number.isSafeInteger(f.size) || f.size < 1 || f.size > 16*1024*1024)
      || selected.reduce((n,f) => n+f.size,0) > 64*1024*1024) throw new Error("100ファイル・合計64MB以内で元Excelを選んでください。");
    const songs = originalExcelGroupTargets(songId), state = S, before = JSON.stringify(S);
    const draft = () => JSON.stringify([U.view,U.songIdx,U.showFilter,S.showId,S.groupId,U.sheet || null,U.wordEdit || null]);
    const beforeDraft = draft(), unchanged = () => S === state && JSON.stringify(S) === before && draft() === beforeDraft
      && !typingNow() && !VIEW() && !preview && recordingInboxCanWrite();
    const assertCurrent = () => { if (!unchanged()) throw new Error("照合中に編集内容が変わりました。紐付けは変更していません。"); };
    const layouts = new Map(), matches = new Map(), repairs = new Map(), blobs = new Map(), failed = [], warnings = [];
    for (const so of songs) {
      let layout = ""; try { layout = originalExcelLayout({...so,sheetName:so.sheetName || "__missing__",lines:so.lines.map(l => ({...l,lcell:l.lcell || "__missing__"}))}); } catch (_) {}
      if (!layout) { warnings.push(songName(so) + "：元Excelのセル対応を確認できないため保留"); continue; }
      if (!layouts.has(layout)) layouts.set(layout,[]);
      layouts.get(layout).push(so); matches.set(so.id,new Set()); repairs.set(so.id,new Map());
    }
    for (let i=0; i<selected.length; i++) {
      assertCurrent();
      const file = selected[i]; U.busy = "元Excelを照合中 " + (i+1) + "/" + selected.length; render();
      if (!/\.(xlsx|xlsm|xlsb|xls|csv)$/i.test(file.name)) { failed.push(file.name + "：Excelではありません"); continue; }
      try {
        const bytes = new Uint8Array(await importTimeout(file.arrayBuffer(),60000,"元Excelを読み取れませんでした。"));
        if (bytes.byteLength !== file.size) throw new Error("読み取りサイズが一致しません");
        const blob = new Blob([bytes]), digest = await startupExcelDigest(blob);
        assertCurrent();
        if (blobs.has(digest)) continue;
        const prepared = {bytes,layouts:new Map()}; let count = 0;
        for (const group of layouts.values()) {
          const repaired = await originalExcelAttachment(group[0],blob,prepared);
          if (!repaired) continue;
          for (const so of group) {
            matches.get(so.id).add(digest); repairs.get(so.id).set(digest,repaired); count++;
          }
        }
        assertCurrent(); blobs.set(digest,blob);
        if (!count) warnings.push(file.name + "：既存の曲に一致する原本なし");
      } catch (error) { assertCurrent(); failed.push(file.name + "：" + fileFailureReason(error)); }
      await new Promise(resolve => setTimeout(resolve,0));
    }
    assertCurrent();
    const plan = [];
    for (const so of songs) {
      const candidates = matches.get(so.id);
      const pinned = /^sha256-([a-f0-9]{64})$/.exec(so.xlsSourceId || "")?.[1];
      if (candidates?.has(pinned)) plan.push({so,digest:pinned});
      else if (candidates?.size === 1) plan.push({so,digest:[...candidates][0]});
      else if (candidates?.size > 1) warnings.push(songName(so) + "：一致する原本が複数あるため保留");
      else warnings.push(songName(so) + "：今回のファイルでは原本を確認できませんでした");
    }
    if (!plan.length) { showFileReport("元Excelの復旧結果",[],failed,warnings.concat("一致した曲はありません。")); return {restored:0}; }
    if (!await automaticBackupBeforeEdit("original-excel-batch-reattach")) return false;
    assertCurrent();
    for (const digest of new Set(plan.map(x => x.digest))) {
      const sourceId = await storeOriginalExcel(blobs.get(digest));
      if (sourceId !== "sha256-" + digest) throw new Error("元Excelの保存後確認が一致しません。");
      assertCurrent();
    }
    const at = Date.now();
    for (const {so,digest} of plan) { attachOriginalExcelMetadata(so,repairs.get(so.id).get(digest),"sha256-" + digest,at); delete XLOOK[so.id]; }
    const expected = JSON.stringify(packState(S)); save(); await saveNow();
    if (saveErr || await loadRaw() !== expected || JSON.stringify(packState(S)) !== expected)
      throw new Error("元Excelは保管しましたが、紐付けの保存後確認を完了できませんでした。");
    showFileReport("元Excelの復旧結果",plan.map(({so}) => (S.shows.find(sh => sh.id === so.showId)?.name || "") + " · " + songName(so)),failed,warnings);
    return {restored:plan.length,files:new Set(plan.map(x => x.digest)).size};
  } finally { U.busy = ""; render(); release(); }
}

function applyOriginalDisplayCuts(so,ranges,current) {
  if(!ranges)return so;
  const applicable=ranges.filter(range=>range.sheetName===so.sheetName);
  if(!applicable.length)return so;
  const canonical=value=>String(value||'').normalize('NFKC').replace(/﨑/g,'崎').trim();
  const cuts=new Set();
  for(const range of applicable){
    const endpoint=(cell,text,singer)=>so.lines.flatMap((line,index)=>line.lcell===cell&&canonical(line.t)===canonical(text)
      &&(line.main||line.parts||[]).some(id=>canonical((current.members||[]).find(m=>m.id===id)?.name)===canonical(singer))?[index]:[]);
    const start=endpoint(range.fromCell,range.fromText,range.fromSinger),end=endpoint(range.toCell,range.toText,range.toSinger);
    if(start.length!==1||end.length!==1||start[0]>end[0])throw new Error('カット範囲の歌詞・担当・セル位置を確認できません。');
    for(let i=start[0];i<=end[0];i++)cuts.add(i);
  }
  return {...so,lines:so.lines.map((line,i)=>cuts.has(i)?{...line,sourceCut:line.sourceCut??!!line.cut,cut:1}:line)};
}
async function prepareOriginalExcelAttachment(current, packet, {isActive = () => true} = {}) {
  const active = () => {
    if (!isActive()) { const error = new Error("原本の受信を再開します。"); error.code = "DEFERRED"; throw error; }
  };
  if (!packet || packet.app !== "utacheck-original-excel" || packet.version !== 1) throw new Error("元Excelの配信形式を確認できません。");
  const decode = async file => {
    active();
    if (!file || typeof file.name !== "string" || /[\\/\x00-\x1f]/.test(file.name) || !/\.(xlsx|xlsm|xlsb|xls|csv)$/i.test(file.name)
      || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > 16*1024*1024 || !/^[a-f0-9]{64}$/.test(file.sha256)
      || typeof file.base64 !== "string" || file.base64.length !== 4*Math.ceil(file.size/3)
      || !/^[A-Za-z0-9+/]*={0,2}$/.test(file.base64)) throw new Error("元Excelの配信内容を確認できません。");
    const binary = atob(file.base64);
    if (btoa(binary) !== file.base64) throw new Error("元Excelの配信内容を確認できません。");
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes]);
    if (bytes.length !== file.size || await startupExcelDigest(blob) !== file.sha256) throw new Error("受信した元Excelが原本と一致しません。");
    const prepared = await readOriginalExcel(blob,{bytes});
    if (!prepared) throw new Error("受信した元Excelを読み取れません。");
    active(); return {blob,prepared,id:"sha256-"+file.sha256};
  };
  const original = await decode(packet);
  if (packet.exportFile && (!/\.(xls|xlsb)$/i.test(packet.name) || !/\.xlsx$/i.test(packet.exportFile.name))) throw new Error("元Excelの出力用コピーを確認できません。");
  const exported = packet.exportFile ? await decode(packet.exportFile) : original;
  // Keep both uploaded bytes and the layout-preserving copy for legacy Excel.
  for (const source of new Set([original,exported])) {
    if (await storeOriginalExcel(source.blob) !== source.id) throw new Error("元Excelの保管後確認が一致しません。");
    active();
  }
  const next = {...current}, targets = [...(current.songs || []),...(current.rsongs || [])];
  if (new Set(targets.map(so => so.id)).size !== targets.length) throw new Error("曲IDが重複しているため、原本のリンクを保留しました。");
  const updates = new Map();
  for (let i=0; i<targets.length; i++) {
    const so = targets[i]; active();
    if (so.preparedOriginalSha256 && so.preparedOriginalSha256 !== packet.sha256) continue;
    if (so.hidden || !Array.isArray(so.lines) || !(so.xls || so.xlsSourceId || so.sheetName || so.lines.some(l => l.cell || l.lcell))) continue;
    let repaired;
    try {
      repaired = await originalExcelAttachment(so,original.blob,original.prepared,current);
      if (repaired && exported !== original) repaired = await originalExcelAttachment(repaired,exported.blob,exported.prepared,current);
    } catch (_) { repaired = null; }
    if (repaired) {
      repaired=applyOriginalDisplayCuts(repaired,packet.displayCuts,current);
      // Automatic delivery must not replace an intact, verified formatting choice.
      // Explicit reattachment can still select a different matching original.
      if (/^sha256-[a-f0-9]{64}$/.test(so.xlsSourceId || "") && so.xlsSourceId !== exported.id) {
        const pinned = await getClip("xls:" + so.xlsSourceId);
        if (pinned instanceof Blob && await startupExcelDigest(pinned) === so.xlsSourceId.slice(7)
          && await inspectOriginalExcel(so,pinned,undefined,current).catch(() => false)) continue;
      }
      const updated = {...so,lines:so.lines.map(l => ({...l}))};
      attachOriginalExcelMetadata(updated,repaired,exported.id,so.xlsSourceId === exported.id && so.xlsAt ? so.xlsAt : Date.now());
      const restored=Object.keys(updated.blocks||{}).filter(label=>!Object.prototype.hasOwnProperty.call(so.blocks||{},label));
      if(restored.length){
        const key=(so.showId||current.showId)+'|'+so.id,absent=(current.shows||[]).find(show=>show.id===so.showId)?.absent||[];
        const aliases=new Map((current.members||[]).filter(member=>restored.includes(member.name)).map(member=>[member.id,updated.blocks[member.name]]));
        const substitutions=(next.subs||{})[key];
        if(substitutions){
          const mapped=Object.fromEntries(Object.entries(substitutions).map(([index,ids])=>[index,[...new Set(ids.flatMap(id=>aliases.has(id)?aliases.get(id).filter(pid=>!absent.includes(pid)):[id]))]]));
          if(JSON.stringify(mapped)!==JSON.stringify(substitutions))next.subs={...next.subs,[key]:mapped};
        }
        const groups={...(next.gsubs||{})[key]};
        for(const label of restored){
          if(Array.isArray(groups[label]))continue;
          const before=updated.blocks[label],after=before.filter(id=>!absent.includes(id));
          if(after.length&&after.length<before.length)groups[label]=after;
        }
        if(Object.keys(groups).length)next.gsubs={...next.gsubs,[key]:groups};
      }
      updates.set(so.id,updated);
    }
    if (i%25===24) await new Promise(resolve => setTimeout(resolve,0));
  }
  active();
  for (const key of ["songs","rsongs"]) if (Array.isArray(current[key])) next[key] = current[key].map(so => updates.get(so.id) || so);
  return {state:next,linked:updates.size,stored:exported === original ? 1 : 2,unmatched:updates.size ? 0 : 1};
}

function delClip(id) {
  if(typeof startupRecoveryNetworkHold!=='undefined'&&startupRecoveryNetworkHold)return;
  if (id.startsWith("xls:") && [...(S.songs || []), ...(S.rsongs || []), ...(S.trash || []).flatMap(t => t.songs || [])]
    .some(so => so.xlsSourceId && "xls:" + so.xlsSourceId === id)) return;
  let done;
  try { done = recordingInboxAdmitWriter(); } catch (_) { return; }
  db().then(d => new Promise((resolve, reject) => {
    const tx = d.transaction("clips", "readwrite");
    tx.objectStore("clips").delete(id);
    tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error);
  })).catch(() => {}).finally(done); }

// 本体のデータの置き場所。localStorageは端末の上限（数MB）が小さすぎるので、
// IndexedDBに置く。こちらは桁違いに入る。
async function idbPut(key, val) {
  const recordingInboxDone = recordingInboxAdmitWriter();
  try {
  const d = await db();
  return await new Promise((res, rej) => {
    const t = d.transaction("state", "readwrite");
    t.objectStore("state").put(val, key);
    t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error || new Error("保存が中断されました"));
  });
  } finally { recordingInboxDone(); }
}
async function idbGet(key) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction("state", "readonly");
    const q = t.objectStore("state").get(key);
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
  });
}

let REC = null, recChunks = [], recTick = null, recT0 = 0, recKey = "";
let AU = null, auKey = "", auTick = null;

// 録音は押すたびに別のものとして残す
const recKeysOf = (so) => {
  if (!so) return [];
  const pre = S.showId + "|" + so.id;
  return Object.keys(S.recs || {}).filter((k) => k === pre || k.indexOf(pre + "|") === 0)
    .sort((a, b) => (S.recs[a].ts || 0) - (S.recs[b].ts || 0));
};
const recKeyOf = (so) => { const ks = recKeysOf(so); return ks[Math.min(U.recPick != null ? U.recPick : ks.length - 1, ks.length - 1)] || ""; };
const hasRec = (so) => recKeysOf(so).length > 0;
const mmss = (sec) => {
  sec = Math.max(0, Math.floor(sec || 0));
  return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
};

async function startRec() {
  if (VIEW() || previewLoading || REC || recordingStartPending || recordingFinalizePending) return;
  const so = song();
  if (!so) return;

  if (!navigator.mediaDevices || !window.MediaRecorder) { alert("この端末では録音できません。"); return; }
  recordingStartPending=true;
  try {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    // エコー除去・ノイズ抑制・自動音量は通話用の加工で、歌が潰れる原因になる
    const st = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false, noiseSuppression: false, autoGainControl: false,
        channelCount: 2, sampleRate: 48000,
      },
    });
    const types = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"];
    const mt = types.find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t));
    const opt = { audioBitsPerSecond: (S.kbps || 128) * 1000 };
    if (mt) opt.mimeType = mt;
    REC = new MediaRecorder(st, opt);
    recChunks = [];
    recKey = S.showId + "|" + so.id + "|" + Date.now();
    REC.ondataavailable = (e) => { if (e.data && e.data.size) recChunks.push(e.data); };
    REC.onstop = async () => {
      recordingFinalizePending=true;
      try {
      st.getTracks().forEach((t) => t.stop());
      const blob = new Blob(recChunks, { type: (REC && REC.mimeType) || "audio/mp4" });
      const dur = (Date.now() - recT0) / 1000;
      clearInterval(recTick); REC = null; recChunks = [];
      if (blob.size) {
        try {
          await putClip(recKey, blob);
          S.recs[recKey] = { size: blob.size, dur, ts: Date.now() };
          U.recPick = null;
          save();
        } catch (e) { alert("保存できませんでした。端末の空き容量を確認してください。"); }
      }
      render();
      } finally { recordingFinalizePending=false; }
    };
    REC.start(1000);
    recT0 = Date.now();
    recTick = setInterval(() => {
      const el = document.getElementById("rectime");
      if (el) el.textContent = "● " + mmss((Date.now() - recT0) / 1000);
    }, 500);
    render();
  } catch (e) {
    alert("マイクを使えませんでした。\niPhoneの設定 → Safari → マイク の許可を確認してください。");
  } finally { recordingStartPending=false; }
}
function stopRec() { if (REC && REC.state === "recording") REC.stop(); }
const recAt = () => (REC && REC.state === "recording") ? (Date.now() - recT0) / 1000 : null;

function freeMic() {
  // iPhoneはマイクを掴んでいる間、音が受話口から出るので必ず離す
  let had = false;
  const kill = (st) => {
    if (!st || !st.getTracks) return;
    st.getTracks().forEach((t) => { if (t.readyState !== "ended") { had = true; } t.stop(); });
  };
  try { if (REC && REC.state === "recording") REC.stop(); } catch (e) {}
  try { if (REC) kill(REC.stream); } catch (e) {}
  try { if (PT.rec) kill(PT.rec.stream); } catch (e) {}
  try { kill(micStream); micStream = null; } catch (e) {}
  // マイクを離した直後は、音の通り道を作り直さないと受話口のままになる
  if (had) resetAudio();
}

// 音の通り道を作り直す（スピーカーから鳴るように戻す）
function resetAudio() {
  try {
    if (AC && AC.close) { const old = AC; AC = null; old.close(); }
  } catch (e) { /* 作り直せなくても動く */ }
  unlockAudio();
}

async function openPlayer(seek) {
  const so = song(); if (!so) return;
  freeMic();
  const key = recKeyOf(so);
  if (!S.recs[key]) { alert("この曲の録音がありません。"); return; }
  try {
    if (auKey !== key) {
      const b = await getClip(key);
      if (!b) { alert("録音が見つかりません。"); return; }
      if (AU) { AU.pause(); URL.revokeObjectURL(AU.src); }
      AU = new Audio(URL.createObjectURL(b));
      auKey = key;
      AU.onended = () => render();
      clearInterval(auTick);
      auTick = setInterval(() => {
        const el = document.getElementById("autime");
        const bar = document.getElementById("aubar");
        if (el && AU) el.textContent = mmss(AU.currentTime) + " / " + mmss(AU.duration || S.recs[key].dur);
        if (bar && AU && AU.duration) bar.value = String(Math.round((AU.currentTime / AU.duration) * 1000));
      }, 250);
    }
    if (seek != null) AU.currentTime = Math.max(0, seek - (S.preroll || 5));
    AU.play();
    render();
  } catch (e) { alert("再生できませんでした。"); }
}
function pauseAudio() { if (AU) AU.pause(); render(); }
function seekAudio(v) {
  if (!AU || !AU.duration) return;
  AU.currentTime = (Number(v) / 1000) * AU.duration;
}
async function delRec(key) {
  delClip(key); delete S.recs[key];
  if (auKey === key) { if (AU) AU.pause(); AU = null; auKey = ""; clearInterval(auTick); }
  save(); render();
}

/* ---------------- render ---------------- */
const app = document.getElementById("app");
let overlay = null;

// ライブ中の緊急メッセージ。メンバーが「確認」を押すまで画面いっぱいに出す。
const alertPending = () => {
  const a = S.pubAlert;
  return VIEW() && a && a.id && S.alertSeen !== a.id ? a : null;
};
function viewAlert(a) {
  return `
  <div class="scroll" style="display:flex;flex-direction:column;justify-content:center;align-items:center;
    background:var(--bad);color:#0A0A0A;padding:28px 22px;text-align:center;gap:22px">
    <div style="font-size:13px;font-weight:700;letter-spacing:.1em;opacity:.75">お知らせ</div>
    <div style="font-size:26px;font-weight:800;line-height:1.5;white-space:pre-wrap;word-break:break-word">${h(a.text)}</div>
    <div style="font-size:12px;opacity:.7">${new Date(a.at || Date.now()).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })}</div>
    <button data-act="alertok" style="background:#0A0A0A;color:#fff;border-radius:14px;padding:16px 40px;font-size:17px;font-weight:700">確認しました</button>
  </div>`;
}

// 入力中に画面を作り直すと、打っていた文字と入力位置が飛ぶ。
// 誰かが文字を打っている間は組み直さず、離れた時にまとめてやり直す。
let pendingRender = false;
let deferredRenderTimer = null, pendingBackground = true, scrollingUntil = 0;
const renderPointers = new Set();
function resumeRender() {
  clearTimeout(deferredRenderTimer);
  if (!pendingRender) return;
  deferredRenderTimer = setTimeout(() => {
    if (typingNow() || renderPointers.size || Date.now() < scrollingUntil) return;
    if (pendingBackground && (U.sheet || U.menu || U.picker)) return;
    render(pendingBackground);
  }, 160);
}
document.addEventListener("pointerdown", e => {
  if (e.isPrimary === true) renderPointers.clear();
  renderPointers.add(e.pointerId);
}, true);
for (const event of ["pointerup", "pointercancel"]) document.addEventListener(event, e => {
  renderPointers.delete(e.pointerId); resumeRender();
}, true);
window.addEventListener("blur", () => { renderPointers.clear(); resumeRender(); });
document.addEventListener("scroll", e => {
  if (!e.target.matches?.("#app > .scroll, .mask .sheet, .note-details-content")) return;
  scrollingUntil = Date.now() + 120;
  resumeRender();
  if (e.target.matches("#app > .scroll")) { queueInkPaint();if (typeof queueRecordingAssignmentIndicator === "function") queueRecordingAssignmentIndicator(); }
}, {capture:true, passive:true});
window.addEventListener("resize", () => { if (U.view === "live") queueInkPaint(); });
function typingNow() {
  const ae = document.activeElement;
  if (!ae) return false;
  const t = ae.tagName;
  if (t !== "TEXTAREA" && t !== "INPUT") return false;
  if (ae.type === "file") return false;
  return true;
}
function render(background = false) {
  if (typeof OperationProgress !== "undefined") OperationProgress.sync(U.busy);
  if (U.view !== "absent" || VIEW() || preview || absenceEditBatch && !absenceEditScopeMatches(absenceEditBatch)) resetAbsenceEditBatch();
  if (!recordingInboxCanWrite() && !(typeof memberReaderActive === 'function' && memberReaderActive())) return;
  const linkedScreen = memberLinkScreen();
  if (linkedScreen) {
    document.activeElement?.blur();
    U.menu = null; U.sheet = null; U.picker = false;
    app.dataset.screen = "member-loading"; app.innerHTML = linkedScreen; renderSheet(); return;
  }
  const requestedShowId = booted && ownerLinkedShowId();
  if (requestedShowId && !REC && !recordingStartPending && !recordingFinalizePending && !U.sheet && !U.menu && !U.busy && !U.importing && !U.showRecovery && !typingNow()) {
    if (!(typeof PrivatePreparationUI !== "undefined" && PrivatePreparationUI.isReceiving()) && openOwnerLiveShow(requestedShowId)) clearOwnerShowLink();
    else {
      if (!app.querySelector("[data-owner-show-waiting]")) {
        app.innerHTML = linkedOwnerShowWaitingHTML();
        renderSheet();
      }
      return;
    }
  }
  if (typeof reconcileNewAbsenceSongs === "function" && reconcileNewAbsenceSongs()) save();
  // Cached member data may have the same version as the server (or be offline),
  // so applySetlist need not run. Member screens always use LIVE navigation.
  if (VIEW()) S.recMode = false;
  if (VIEW() && (U.view === "summary" || U.view === "absent") && normalizeMemberPerformanceSelection()) save();
  if (VIEW() && U.view === "absent" && !memberCanReviewAssignments()) U.view = "summary";
  // メンバーへのお知らせだけは、打っていても割り込ませる
  if ((typingNow() || renderPointers.size || Date.now() < scrollingUntil
    || (background && (U.sheet || U.menu || U.picker))) && !alertPending()) {
    pendingRender = true; pendingBackground = pendingBackground && background; resumeRender(); return;
  }
  clearTimeout(deferredRenderTimer);
  pendingRender = false;
  pendingBackground = true;
  if (S.recMode && recSong()) {
    S.rsongId = recSong().id;
    U.songIdx = S.rsongs.findIndex((x) => x.id === S.rsongId);
  }
  const sectionScrollKey = S.recMode ? JSON.stringify([U.view, recSong()?.id || "", !!U.overview]) : "";
  const keepSectionTabs = !!sectionScrollKey && app.dataset.sectionScrollKey === sectionScrollKey;
  const sectionPositions = new Map(keepSectionTabs ? [...app.querySelectorAll("[data-section-strip]")].map(el => [el.dataset.sectionStrip,el.scrollLeft]) : []);
  app.dataset.sectionScrollKey = sectionScrollKey;
  const keep = app.querySelector(".scroll");
  const st = keep ? keep.scrollTop : 0;
  const sig = JSON.stringify([U.view, S.showId, song()?.id, takeCtx(), U.mode, U.allShows, U.overview, U.memberName]);
  const sameView = app.dataset.view === sig;
  app.dataset.view = sig;
  app.dataset.rec = S.recMode ? "1" : "0";

  const pend = alertPending();
  if (pend) app.innerHTML = viewAlert(pend);
  else if (S.recMode && U.view === "recplan") app.innerHTML = viewPlan();
  else if (S.recMode && U.view === "recprint") app.innerHTML = viewPDF(true);
  else if (U.view === "absent") app.innerHTML = viewAbsent();
  else if (U.view === "print") app.innerHTML = viewPDF(false);
  else if (U.view === "live") app.innerHTML = viewLive();
  else if (U.view === "summary") app.innerHTML = viewSummary();
  else app.innerHTML = viewSetup();

  if (typeof polishUI === "function") polishUI();

  // 保存できていないことは、どの画面にいても分かるようにする（紙面には出さない）
  if (saveErr && U.view !== "print" && U.view !== "recprint") {
    app.insertAdjacentHTML("afterbegin",
      `<button class="banner noprint" data-act="gostorage" style="width:100%;text-align:left">保存できていません。ここを押して空きを作ってください。</button>`);
  }
  const sc = app.querySelector(".scroll");
  if (sc && sameView) sc.scrollTop = st;
  if (typeof trackOwnerReading === "function") trackOwnerReading(pend ? null : sc);
  if (keepSectionTabs) app.querySelectorAll("[data-section-strip]").forEach(el => {
    if (sectionPositions.has(el.dataset.sectionStrip)) el.scrollLeft = sectionPositions.get(el.dataset.sectionStrip);
  });
  if (typeof updateRecordingAssignmentIndicator === "function") updateRecordingAssignmentIndicator();
  if (VIEW()) applyMemberNavigation(); else applyAbsenceNavigation();
  renderSheet();
  if (U.view === "live" && !U.overview) queueInkPaint();
  if (U.view === "print" || U.view === "recprint") setTimeout(fitPrintDOM, 0);
  if (S.recMode && U.view === "live" && !U.overview) void ensureRecordingAssignmentGroups(recSong());
  if (S.recMode) setTimeout(() => { tickPlan(); if (!keepSectionTabs) scrollTab(); void repairCurrentRecordingSection(); }, 0);
  if (U.view === "setup") setTimeout(() => {
    const cv = document.getElementById("ptcv");
    if (cv && !cv.dataset.ready) { cv.dataset.ready = "1"; pitchTouch(cv); }
    drawPitch();
  }, 0);
  if (VIEW() && (U.view === "live" || U.view === "print")) {
    const cur = song();
    clearTimeout(readTimer);
    if (cur && isUnread(cur)) readTimer = setTimeout(() => {
      if (song() && song().id === cur.id) { markRead(cur); render(); }
    }, 700);
  }
  // PDFの名前を決める。1曲だけならその曲名、複数なら公演名。最後に「歌チェック 日付」。
  try {
    document.title = U.view === "recprint" ? ((recSong() || {}).title || "歌詞") + " 歌チェック " + ymd()
      : U.view === "print" ? printTitle() : "歌チェック";
  } catch (e) { /* 名前を変えられない場合は既定のまま */ }
  if (U.view === "setup") setTimeout(() => showPianoAtC4(app), 0);
  if (typeof warmAbsentExcelExports === "function") warmAbsentExcelExports();
  if (typeof ArrangementVerificationUI !== "undefined") ArrangementVerificationUI.notify();
}

// 今日の日付（ファイル名用）
function ymd(d) {
  const t = d ? new Date(d) : new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}`;
}
// PDFの名前。1曲だけならその曲名、まとめてなら公演名。
function printTitle() {
  const all = SONGS();
  const picked = U.printPick ? all.filter((x) => U.printPick.includes(x.id)) : all;
  const base = picked.length === 1 ? songName(picked[0]) : (showName() || "歌割");
  // ファイル名に使えない文字だけ置き換える（8/6 → 8-6）
  return `${base} 歌チェック ${ymd()}`.replace(/[\\/:]/g, "-").replace(/[*?"<>|]/g, "");
}

/* ---- live ---- */
// Only visibility changes: never splice source rows, lyrics or annotation anchors.
function lyricSizeTarget(menu) {
  if (menu?.kind !== "lyric-size" || VIEW() || preview || !recordingInboxCanWrite() || !!S.recMode !== menu.rec) return null;
  const matches = (menu.rec ? S.rsongs : S.songs).filter(so => so.id === menu.id);
  const so = matches.length === 1 ? matches[0] : null;
  return so && JSON.stringify(so.lines) === menu.originalLines ? so : null;
}
function openLyricSize(menu) {
  if (!menu || menu !== U.menu || menu.ids?.length || VIEW() || preview || !recordingInboxCanWrite()) return false;
  const rec = menu.kind === "rec-song-actions";
  if (rec !== !!S.recMode || (!rec && menu.kind !== "song")) return false;
  const matches = (rec ? S.rsongs : S.songs).filter(so => so.id === menu.id);
  if (matches.length !== 1 || !matches[0].lines?.length) return false;
  commitFields(); flushSheet(); clearTimeout(sheetTimer); document.activeElement?.blur(); U.sheet = null;
  const so = matches[0];
  U.menu = {kind:"lyric-size", id:so.id, rec, originalLines:JSON.stringify(so.lines), cuts:so.lines.map(l => !!l.cut), first:null, last:null};
  renderSheet(); return true;
}
function lyricSizeSheetHTML(menu) {
  const so = lyricSizeTarget(menu); if (!so) return "";
  return `<button class="sp" data-act="closemenu" aria-label="閉じる"></button><div class="sheet lyric-size-sheet" role="dialog" aria-modal="true" aria-label="歌詞の表示範囲">
    <div class="row"><b class="grow">歌詞の表示範囲</b><button class="chip" data-act="closemenu">閉じる</button></div>
    <p class="note">範囲の最初と最後の行をタップしてください。1行だけでも選べます。</p>
    <div class="lyric-size-list">${so.lines.map((l,i) => `<button type="button" class="lyric-size-line" data-act="lyric-size-line" data-i="${i}" aria-pressed="false"><span class="lyric-size-number">${i+1}</span><span class="grow">${h(l.t || "（空行）")}</span><span class="lyric-size-state"></span></button>`).join("")}</div>
    <form id="lyric-size-form" data-save-on-submit>
      <p id="lyric-size-selection" class="note" aria-live="polite"></p>
      <div class="row"><button class="chip grow" type="button" data-act="lyric-size-hide">選択範囲を非表示</button><button class="chip grow" type="button" data-act="lyric-size-show">表示に戻す</button></div>
      <button class="ghost" type="button" data-act="lyric-size-reset">元の表示に戻す</button>
      <p class="note">元の歌詞・Excelは残ります。非表示の行もここで戻せます。</p>
      <p id="lyric-size-error" class="organize-error" role="alert" hidden></p><button class="primary" type="submit">保存</button>
    </form></div>`;
}
function updateLyricSizeDraft() {
  const m = U.menu; if (!lyricSizeTarget(m) || !overlay) return;
  const a = m.first, b = m.last ?? a, selected = Number.isInteger(a);
  overlay.querySelectorAll('[data-act="lyric-size-line"]').forEach(el => {
    const i = Number(el.dataset.i), on = selected && i >= Math.min(a,b) && i <= Math.max(a,b);
    el.setAttribute("aria-pressed",String(on)); el.classList.toggle("is-hidden", m.cuts[i]);
    el.querySelector(".lyric-size-state").textContent = m.cuts[i] ? "非表示" : "";
  });
  overlay.querySelector("#lyric-size-selection").textContent = selected ? `${Math.min(a,b)+1}〜${Math.max(a,b)+1}行目を選択中` : "範囲を選んでください";
  overlay.querySelectorAll('[data-act="lyric-size-hide"],[data-act="lyric-size-show"]').forEach(el => { el.disabled = !selected; });
}
function changeLyricSizeDraft(action, index) {
  const m = U.menu, so = lyricSizeTarget(m); if (!so || m.saving) return false;
  if (action === "lyric-size-line") {
    if (!Number.isInteger(index) || !so.lines[index]) return false;
    if (m.first == null || m.last != null) { m.first = index; m.last = null; }
    else m.last = index;
  } else if (action === "lyric-size-reset") {
    m.cuts = so.lines.map(l => !!(l.sourceCut ?? l.cut)); m.first = m.last = null;
  } else if (["lyric-size-hide","lyric-size-show"].includes(action) && Number.isInteger(m.first)) {
    const b = m.last ?? m.first;
    for (let i = Math.min(m.first,b); i <= Math.max(m.first,b); i++) m.cuts[i] = action === "lyric-size-hide";
    m.first = m.last = null;
  } else return false;
  updateLyricSizeDraft(); return true;
}
async function submitLyricSizeForm(form) {
  const m = U.menu, so = lyricSizeTarget(m);
  if (!so || m.saving || !form.isConnected) return false;
  const report = text => { const el = form.querySelector("#lyric-size-error"); el.textContent = text; el.hidden = !text; };
  const changed = so.lines.some((l,i) => !!l.cut !== m.cuts[i]);
  if (!changed && !m.needsSave) { U.menu = null; renderSheet(); return true; }
  if (Object.entries(S.draws || {}).some(([key, strokes]) => key.split("|")[1] === so.id && strokes?.length)) {
    report("手書きの位置がずれるため、手書きのある曲では表示範囲を変更できません。"); return false;
  }
  const draft = JSON.stringify(m.cuts);
  m.saving = true; form.setAttribute("aria-busy","true");
  overlay.querySelectorAll("button").forEach(el => { el.disabled = true; });
  const finish = typeof OperationProgress !== "undefined" ? OperationProgress.begin("表示範囲を保存中…") : () => {};
  try {
    if (changed && !await automaticBackupBeforeEdit("lyric-size")) { report("編集前の保存を確認できませんでした。選択内容は残っています。"); return false; }
    if (U.menu !== m || !form.isConnected || !lyricSizeTarget(m) || JSON.stringify(m.cuts) !== draft) return false;
    if (changed) {
      pushUndo(m.rec ? undefined : so.id);
      so.lines.forEach((l,i) => { if (!!l.cut !== m.cuts[i]) { l.sourceCut ??= !!l.cut; l.cut = m.cuts[i] ? 1 : 0; } });
      m.originalLines = JSON.stringify(so.lines); m.needsSave = true;
    }
    save(); await saveNow();
    const stored = unpackState(JSON.parse(await loadRaw() || "null"));
    const storedSong = (m.rec ? stored?.rsongs : stored?.songs)?.find(x => x.id === so.id);
    if (saveErr || !lyricSizeTarget(m) || !storedSong || JSON.stringify(storedSong.lines) !== m.originalLines) {
      report("保存を確認できませんでした。選択内容を保ったまま、もう一度保存できます。"); return false;
    }
    m.needsSave = false; U.menu = null;
    if (!m.rec) schedulePush(); renderSheet(); render(); return true;
  } catch (error) { report("保存を確認できませんでした。もう一度保存してください。"); return false; }
  finally {
    m.saving = false; form.removeAttribute("aria-busy");
    if (U.menu === m && overlay) { overlay.querySelectorAll("button").forEach(el => { el.disabled = false; }); updateLyricSizeDraft(); }
    finish();
  }
}
document.addEventListener("submit", e => {
  if (e.target.id !== "lyric-size-form") return;
  e.preventDefault(); void submitLyricSizeForm(e.target);
});

// Display breaks leave original text and character/line note anchors intact.
function lyricBreakOffsets(line) {
  const length = Array.from(String(line?.t || "")).length;
  return [...new Set((Array.isArray(line?.lyricBreaks) ? line.lyricBreaks : [])
    .filter(n => Number.isSafeInteger(n) && n > 0 && n < length))].sort((a, b) => a - b);
}
function lyricBreakDraft(line) {
  const breaks = new Set(lyricBreakOffsets(line));
  return Array.from(String(line?.t || "")).map((ch, i) => (breaks.has(i) ? "\n" : "") + (/^[\r\n]$/.test(ch) ? "" : ch)).join("");
}
function lyricBreaksFromDraft(line, value) {
  const chars = Array.from(String(line?.t || "")), draft = String(value).replace(/\r\n?/g, "\n");
  const positions = chars.flatMap((ch, i) => /^[\r\n]$/.test(ch) ? [] : [i]);
  if (draft.replace(/\n/g, "") !== positions.map(i => chars[i]).join("")) return null;
  let cursor = 0; const offsets = [];
  for (const ch of Array.from(draft)) {
    if (ch === "\n") { if (cursor > 0 && cursor < positions.length) offsets.push(positions[cursor]); }
    else cursor++;
  }
  return lyricBreakOffsets({t:line.t, lyricBreaks:offsets});
}
function lyricTextHTML(line, added = false) {
  const breaks = new Set(lyricBreakOffsets(line));
  const text = Array.from(String(line?.t || "")).map((ch, i) => (breaks.has(i) ? "<br>" : "") + h(ch)).join("");
  return added ? "（" + text + "）" : text;
}
function recordingLegacyLyricInk(so) {
  return !!so && Object.entries(S.draws || {}).some(([key, strokes]) => key.split("|")[1] === so.id
    && Array.isArray(strokes) && strokes.some(stroke => stroke.recNumberedLyrics !== 1));
}
function lyricBreakTarget(menu) {
  if (menu?.kind !== "lyric-breaks" || VIEW() || preview || !recordingInboxCanWrite() || !!S.recMode !== menu.rec) return null;
  const so = song(), line = so?.lines[menu.i];
  if (!so || so.id !== menu.id || !line || JSON.stringify(line) !== menu.originalLine) return null;
  return {so, line};
}
function openLyricBreaks(i) {
  const so = song(), line = so?.lines[i];
  if (VIEW() || preview || !recordingInboxCanWrite() || !Number.isInteger(i) || !line?.t || line.gap
    || REC || recordingStartPending || recordingFinalizePending || pitchStartPending || PT.on || micStream) return false;
  commitFields(); flushSheet(); clearTimeout(sheetTimer); document.activeElement?.blur(); U.sheet = null;
  U.menu = {kind:"lyric-breaks", id:so.id, i, rec:!!S.recMode, originalLine:JSON.stringify(line)};
  renderSheet(); return true;
}
function lyricBreakSheetHTML(menu) {
  const target = lyricBreakTarget(menu); if (!target) return "";
  return `<button class="sp" data-act="closemenu" aria-label="閉じる"></button><div class="sheet organize-sheet" role="dialog" aria-modal="true" aria-label="歌詞の改行">
    <div class="row"><b class="grow">歌詞の改行</b><button class="chip" data-act="closemenu">閉じる</button></div>
    <form id="lyric-break-form" data-save-on-submit>
      <label class="organize-field" for="lyric-break-text">改行したい位置をタップしてください<textarea class="field" id="lyric-break-text" rows="5" autocorrect="off" autocapitalize="off" spellcheck="false" style="resize:vertical;line-height:1.7">${h(lyricBreakDraft(target.line))}</textarea></label>
      <div class="row"><button class="chip" type="button" data-act="lyric-break-insert">改行を入れる</button><button class="chip" type="button" data-act="lyric-break-clear">改行を解除</button></div>
      <p class="note">キーボードの改行も使えます。歌詞の文字はそのまま残ります。</p>
      <p id="lyric-break-error" class="organize-error" role="alert" hidden></p><button class="primary" type="submit">保存</button>
    </form></div>`;
}

// 何行にまたがる歌割かを求める。1行目に名前、続きは括弧で束ねる。
function groupPos(lines) {
  const pos = lines.map(() => "single");
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].gap || lines[i].cont) continue;
    let j = i + 1;
    while (j < lines.length && lines[j].cont && !lines[j].gap) j++;
    const visible = Array.from({length:j-i},(_,k) => i+k).filter(k => !lines[k].cut);
    const n = visible.length;
    if (n > 1) {
      pos[visible[0]] = "first";
      for (const k of visible.slice(1,-1)) pos[k] = "mid";
      pos[visible[n-1]] = "last";
    }
    i = j - 1;
  }
  return pos;
}

// その行が属している区切り（区切り名は上から引き継がれる）。
// 表記の枠（ガヤなど）は、その表記が付いている行だけを見る。
function secOfLine(so, i, segmentIndex = 0) {
  const ls = so.lines || [];
  for (let k = i; k >= 0; k--) {
    const segments = recordingLineSegments(ls[k]);
    for (let j = k === i ? segmentIndex : segments.length - 1; j >= 0; j--)
      if (segments[j]?.sec) return segments[j].sec;
  }
  return "";
}
function linesInSec(so, nm) {
  const ls = so.lines || [];
  const out = [];
  if (!nm) return out;
  if (nm === "曲全体" && !sectionOrder().length) return ls.flatMap((line,i) => line.gap || line.cut ? [] : [i]);
  // Gaya1 のような枝番も、表記の枠として扱う
  const isTag = tagSecNames().includes(nm) || tagSecNames().includes(tagBase(nm));
  ls.forEach((l, i) => {
    if (l.gap) return;
    /* Gaya を選べば Gaya1 も Gaya2 も出す。Gaya2 を選べばその分だけ。 */
    if (isTag ? (tagNum(nm) ? l.tag === nm : tagBase(l.tag) === nm)
              : recordingLineSegments(l).some(segment => secOfLine(so, i, segment.index) === nm)) out.push(i);
  });
  return out;
}
// いま出している区切り。選んでいなければ全部出す。
function focusSec() {
  if (!S.recMode) return "";
  const ord = sectionOrder();
  if (!U.secView) return "";
  // Gaya1 のような枝番は、並びには Gaya としてしか入っていない。
  // 基底名が並びにあれば、その枝番も出せるようにする。
  if (!ord.length && U.secView === "曲全体") return U.secView;
  if (ord.includes(U.secView) || ord.includes(tagBase(U.secView))) return U.secView;
  return "";
}
function markStyle(n) {
  const c = noteColor(n);
  return `border-bottom-color:${c};background:color-mix(in srgb,${c} 22%,transparent)`;
}

function viewLive() {
  const s = song();
  if (U.overview && s) return viewOverview(s);

  let body = "";
  const selectedSection = s ? focusSec() : "";
  const fsec = selectedSection === "曲全体" && !sectionOrder().length ? "" : selectedSection;
  const fset = fsec ? new Set(linesInSec(s, fsec)) : null;
  const singerFilter = S.recMode ? recordingSingerFilter(s) : "";
  if (!s) {
    body = `<div style="padding:64px 26px;text-align:center;color:var(--dim);font-size:14px">曲がありません
      ${canCopyLive() && S.shows.some(sw=>sw.id===S.showId) ? '<button class="ghost copy-browse" data-act="copy-browse">＋ 他の公演から曲を追加</button>' : ""}</div>`;
  } else {
    const allNotes = NOTES().map(n => Array.isArray(n.tags) ? n : {...n, tags:[]});
    const hiddenRecLines = S.recMode ? recordingHiddenLineIndexes(s) : new Set();
    const numberedRows = S.recMode ? recordingBarRows(s) : [];
    const preserveInkLayout = S.recMode && recordingLegacyLyricInk(s);
    const ns0 = allNotes.filter((n) => n.songId === s.id && n.showId === S.showId && inTake(n));
    const pastByLine = new Map();
    lastFeedback(s,allNotes).forEach(n => {
      if (!pastByLine.has(n.lineIdx)) pastByLine.set(n.lineIdx, []);
      pastByLine.get(n.lineIdx).push(n);
    });
    const gp = groupPos(s.lines);
    const vm = S.recMode ? vtMarks(s) : { head: [], info: [] };
    // 表記の枠（ガヤなど）から飛べるよう、最初に出てくる行に目印を置く
    const tanc = {};
    if (S.recMode) {
      const tg = tagSecNames();
      s.lines.forEach((l, k) => { if (l.tag && tg.includes(l.tag) && tanc[l.tag] == null) tanc[l.tag] = k; });
    }
    body = s.lines.map((l, i) => {
      if (l.cut || hiddenRecLines.has(i)) return "";
      if (fset && !fset.has(i)) return "";
      if (singerFilter && recordingSingerKind(s,i) !== singerFilter) return "";
      if (l.gap) {
        const gns = ns0.filter((n) => covers(n, i));
        if (VIEW() && !gns.length) return `<div class="gap"></div>`;
        const gm = gns.map((n) => {
          const c = noteColor(n);
          const txt = n.tags.length ? n.tags.map(tagName).join("/") : (n.hand ? "手書き" : n.memo ? "メモ" : "・");
          return `<b class="mk" style="background:${c}">${h(txt)}${n.pitch ? " ♪" + h(pitchLabel(n.pitch)) : ""}</b>`;
        }).join("");
        const gp2 = gns.filter((n) => n.memo).map((n) =>
          `<button class="tagpill" data-act="note" data-i="${i}" style="color:var(--dim)">${h(n.memo)}</button>`).join("");
        const gt = gns.length ? noteColor(gns[0]) : "";
        return `<div class="ln lngap" data-lyric-line="${i}" style="${gt ? `background:color-mix(in srgb,${gt} 9%,transparent)` : ""}">
          <button class="lbl" data-act="noteblock" data-i="${i}"></button>
          <div class="brk"></div>
          <div class="grow" style="min-width:0"><button data-act="noteblock" data-i="${i}"
            style="display:block;width:100%;text-align:left;min-height:14px">${gm}</button>${gp2}${gns.filter(n => n.lineIdx === i).map(n => handHTML(n)).join("")}</div></div>`;
      }
      const visibleSegments = S.recMode ? numberedRows[i].filter(segment => !fsec || tagSecNames().includes(fsec) || tagSecNames().includes(tagBase(fsec)) || secOfLine(s, i, segment.index) === fsec) : [];
      const firstSegment = visibleSegments[0];
      const visibleChar = ci => !S.recMode || visibleSegments.some(segment => ci >= segment.from && ci < segment.to);
      const ns = ns0.filter((n) => covers(n, i) && (n.from == null || !S.recMode || visibleSegments.some(segment => n.to >= segment.from && n.from < segment.to)));
      const chars = Array.from(S.recMode && l.add ? "（" + l.t + "）" : l.t);
      const badge = (n) => {
        const c = noteColor(n);
        const txt = n.tags.length ? n.tags.map(tagName).join("/") : (n.hand ? "手書き" : n.memo ? "メモ" : "・");
        const body = `${h(txt)}${n.pitch ? " ♪" + h(pitchLabel(n.pitch)) : ""}`;
        const main = n.pitch
          ? `<button class="mk" data-act="playnote" data-id="${n.id}" style="background:${c}">${body}</button>`
          : `<b class="mk" style="background:${c}">${body}</b>`;
        return n.ro ? main : `<span class="mark-edit">${main}<button class="mark-del" data-act="delnote" data-id="${n.id}" aria-label="${h(txt)}を削除">×</button></span>`;
      };
      const lineBreaks = new Set(lyricBreakOffsets(l).map(n => n + (S.recMode && l.add ? 1 : 0)));
      const numberedBreaks = new Map((numberedRows[i] || []).slice(1).map(segment => [segment.from + (l.add ? 1 : 0), segment]));
      let cells = chars.map((ch, ci) => {
        if (!visibleChar(S.recMode && l.add ? Math.max(0, Math.min(chars.length - 3, ci - 1)) : ci)) return "";
        const mk = ns.find((n) => n.from != null && ci >= n.from && ci <= n.to);
        const st = mk ? markStyle(mk) : "border-bottom-color:transparent";
        const tail = ns.filter((n) => n.from != null && n.to === ci).map(badge).join("");
        const segment = numberedBreaks.get(ci);
        const separator = segment && segment !== firstSegment && !preserveInkLayout
          ? `${segment.sec ? `<div class="secdiv" id="sec-${h(segment.sec)}"><span>${h(segment.sec)}</span></div>` : ""}<button class="rec-lyric-number" data-act="rbar" data-i="${i}" data-segment="${segment.index}" aria-label="${segment.number == null ? "この行の小節" : "小節 " + segment.number}">${segment.sec ? h(segment.sec) + " " : ""}${S.recBars && segment.number != null ? segment.number : ""}</button>`
          : lineBreaks.has(ci) && (!S.recMode || segment !== firstSegment) ? "<br>" : "";
        return `${separator}<span data-c="${ci}" style="${st}">${ch === " " ? "&nbsp;" : h(ch)}</span>${tail}`;
      }).join("");
      cells += ns.filter((n) => n.from == null && n.lineIdx === i).map(badge).join("");
      const past = pastByLine.get(i);
      if (past && past.length) {
        const t = [...new Set(past.flatMap((n) => n.tags))].map(tagName).slice(0, 2).join("/");
        cells += `<b class="mk pastmk">前回 ${h([past[0].previousDate,t,...new Set(past.map(n=>n.memo).filter(Boolean))].filter(Boolean).join("　"))}</b>`;
      }
      const pills = ns.filter((n) => n.lineIdx === i && (n.hand || n.memo || (n.at != null && hasRec(s)))).map((n) => `
        <span class="note-pill-wrap">
          ${n.at != null && hasRec(s) ? `<button class="tagpill" data-act="playfrom" data-id="${n.id}" style="color:var(--good)">🔊 ${mmss(n.at)}</button>` : ""}
          ${n.memo ? `<button class="tagpill" data-act="note" data-i="${i}" style="color:var(--dim)">${n.from != null ? `「${h(chars.slice(n.from, n.to + 1).join(""))}」 ` : ""}${h(n.memo)}</button>` : ""}${handHTML(n)}
          ${n.ro ? "" : `<button class="pill-del" data-act="delnote" data-id="${n.id}" aria-label="この指摘を削除">×</button>`}
        </span>`).join("");
      const st2 = lineStatus(s, i);
      const newSec = S.recMode && firstSegment?.sec;
      const foc = S.recMode ? recLineFocus(s, i) === "rec-focus-own" : U.focus && partsOf(s, i).includes(U.focus);
      const tint = st2 === "need" ? "var(--bad)" : st2 === "changed" ? (VIEW() ? "#ff9183" : "#F0B23C")
        : foc ? "#4C9BFF" : (ns.length ? noteColor(ns[0]) : "");
      const strength = (st2 || foc) ? 18 : 9;
      const vtc = S.recMode ? vtColor(vtOf(l)) : "";
      const vh = vm.info[i];
      const cue = S.recMode ? recordingAssignmentCue(s,i) : null;
      return `${newSec ? `<div class="secdiv" id="sec-${h(firstSegment.sec)}"><span>${h(firstSegment.sec)}</span></div>` : ""}
      ${vh ? `<div class="vtdiv" style="color:${vh.c}"><span>${h(vh.vt)}</span></div>` : ""}
      <div data-lyric-line="${i}"${cue ? ` data-recording-kind="${cue.kind}" data-recording-text="${h(cue.text)}"` : ""} class="ln ${S.recMode ? recLineFocus(s, i) : ""}${S.recMode && l.add ? " lnadd" : ""}${S.recMode && l.skip ? " lnskip" : ""}${l.cut ? " lncut" : ""}${isAgeri(l) ? " lnage" : ""}${S.recMode && recordingAssignmentBoundary(s,i) ? " rec-assignment-start" : ""}"${
        l.tag && tanc[l.tag] === i ? ` id="sec-${h(l.tag)}"` : ""} style="${tint ? `background:color-mix(in srgb,${tint} ${strength}%,transparent);` : ""}${vtc ? `box-shadow:inset 3px 0 0 ${vtc}` : ""}">
        <button class="lbl" data-act="${S.recMode ? "rbar" : "noteblock"}" data-i="${i}"${S.recMode ? ` data-segment="${firstSegment?.index || 0}"` : ""}${S.recMode || VIEW() ? "" : ` data-hold="assignline"`}
          style="${st2 ? `color:${st2 === "need" ? "var(--bad)" : "#F0B23C"}` : ""}">${S.recMode && l.tag ? `<b class="tagmk">${h(l.tag)}</b>` : ""}${l.cut ? `<b class="cutmk">カット</b>` : ""}${VIEW() && st2 === "changed" ? '<b class="member-change-badge">歌割変更</b>' : ""}${S.recMode && firstSegment?.index ? h((firstSegment.sec ? firstSegment.sec + " " : "") + (S.recBars && firstSegment.number != null ? firstSegment.number : "")) + recordingAssignmentBadge(s,i,true) : labelHTML(s, i)}</button>
        <div class="brk ${gp[i]}"></div>
        <div class="grow" style="min-width:0">
          ${typeof lyricCues!=="undefined" ? lyricCues.html(s,i) : ""}<div class="txt" data-l="${i}" style="font-size:${S.size + 6}px;line-height:${S.lyricLineHeight === 1.8 ? 1.8 : S.lyricLineHeight === 1.5 ? 1.5 : 1.6}">${cells}</div>${pills}
        </div></div>`;
    }).join("");
    if (S.recMode && recordingSingerFilter(s) && !body.trim()) body = '<p class="note rec-singer-empty">このセクションに'+(recordingSingerFilter(s) === "solo" ? "ソロ" : "ユニゾン")+'はありません。</p>';
  }

  if (fset && !body.trim()) {
    body = `<div style="padding:56px 26px;text-align:center;color:var(--dim);font-size:14px">
      「${h(fsec)}」の歌詞がありません</div>`;
  }
  const noSong = VIEW() && !SONGS().length;
  const publicationGroup = s && !S.recMode && !VIEW() ? songDeliveryGroupId(s) : "";
  const publicationStatus = publicationStatusText(publicationGroup || undefined);
  const privateSong = s && !S.recMode && !VIEW()
    ? !publicationGroup || privateDeliveryGroup(S.groups.find(g => g.id === publicationGroup)) : showNoPub();
  return `
  ${preview ? `<div class="noprint" style="padding:10px 12px;background:#1F2E24;color:#8FD9A8;font-size:12px">
      メンバーの見え方を確認中（手元のデータは変わりません／既読も残りません）
      <button data-act="endpv" style="float:right;color:#8FD9A8;font-weight:700">終わる</button></div>` : ""}
  ${otherAt ? `<div class="noprint" style="padding:10px 12px;background:#2A2118;color:#F0C089;font-size:12px;line-height:1.7">
      別の端末で更新されています（${new Date(otherAt).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}）。この端末にも変更があります。
      <div class="row" style="margin-top:8px">
        <button class="chip sm" data-act="takeother" style="background:var(--accent);color:#0A0A0A">別の端末の内容にする</button>
        <button class="chip sm" data-act="keepmine">この端末の内容を送る</button>
      </div>
    </div>` : ""}
  ${bootErr ? `<div style="padding:10px 12px;background:#3A2420;color:#FFB4A2;font-size:12px;white-space:pre-wrap">${h(bootErr)}<button data-act="bootok" style="float:right;color:#FFB4A2">✕</button></div>` : ""}
  ${!noSong && /合言葉/.test(syncErr) ? `<div class="noprint" style="padding:10px 12px;background:#2A2118;color:#F0C089;font-size:12px">
      ${h(syncErr)}表示中の内容は古いままです。
      <button class="chip sm" data-act="askkey" style="margin-left:8px">合言葉を入れる</button>
    </div>` : ""}
  ${noSong ? `<div style="padding:12px;background:#2A2118;color:#F0C089;font-size:12px;line-height:1.7">
      ${h(syncErr || (S.src ? "まだ受け取れていません。" : "接続リンクから開いてください。"))}
      ${syncAt ? `<div style="color:var(--dim);font-size:11px;margin-top:4px">最後に受け取れたのは ${new Date(syncAt).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</div>` : ""}
      <div class="row" style="margin-top:8px">
        ${S.src ? `<button class="chip sm" data-act="synow" style="background:var(--accent);color:#0A0A0A">今すぐ受け取る</button>` : ""}
        <button class="chip sm" data-act="pastelink" style="${S.src ? "" : "background:var(--accent);color:#0A0A0A"}">リンクを貼って つなぐ</button>
        ${/合言葉/.test(syncErr) ? `<button class="chip sm" data-act="askkey">合言葉を入れる</button>` : ""}
      </div>
    </div>` : ""}
  <div class="hd song-header">
    ${viewerBackButton()}${ownerAbsenceBackButton()}
    <button class="song-heading" data-act="songpicker" aria-label="曲を選ぶ">
      <div class="t2">${s && s.mark ? `<b style="color:var(--accent)">★</b> ` : ""}${s && !S.recMode && takeLabel(s) ? `<b class="tkmk">${h(takeLabel(s))}</b>` : ""}${h(s ? s.title : "曲がありません")}</div>
      <div class="t1">${S.recMode
        ? `録音${s ? " ・ " + h(recordingClassification(s).artist) : ""}`
        : `${s ? h((S.groups.find((x) => x.id === (VIEW() ? s.groupId : songDeliveryGroupId(s))) || {}).name || "") + " ・ " : ""}${h(showName() || "公演名未設定")}${SONGS().length ? ` ・ ${U.songIdx + 1}/${SONGS().length}` : ""}${privateSong ? ` ・ <span style="color:var(--dim)">配信しない</span>` : `<span data-push-state data-publication-group="${h(publicationGroup || "")}" style="color:${/未送信|保留|一部送信|確認待ち|確認事項|結果不明/.test(publicationStatus) ? "var(--bad)" : "var(--dim)"}">${publicationStatus ? " ・ " + h(publicationStatus) : ""}</span>`}`}${recWho()}${S.recMode ? `<span id="pcd2" style="margin-left:8px;font-variant-numeric:tabular-nums"></span>` : ""}</div>
      ${typeof ArrangementVerificationUI !== "undefined" ? ArrangementVerificationUI.html(s) : ""}
      ${VIEW() && S.pubAt ? `<div class="song-freshness">${freshLine()}</div>` : ""}
    </button>
    ${s ? `<button class="ic" data-act="overview" style="font-size:12px">全体</button>` : ""}
    ${VIEW() && s ? `<button class="ic" data-act="gopdf" data-id="${h(s.id)}" aria-label="この曲をPDFにする">PDF</button>` : ""}
      ${!VIEW() && s ? `<button class="ic" data-act="${S.recMode ? "rec-song-actions" : "songmenu"}" data-id="${h(s.id)}" data-i="${U.songIdx}" aria-label="曲のメニュー">⋯</button>` : ""}
    <button class="ic" data-act="go-setup" style="font-size:12px">設定</button>
  </div>
  ${memberReviewNav()}
  ${s ? blockBar(s) : ""}
  ${typeof lyricCues !== "undefined" ? lyricCues.summary(s) : ""}
  <div class="scroll" style="position:relative">
    ${S.recMode ? '<div class="rec-current-cue"><span data-recording-current hidden></span></div>' : ""}
    <canvas id="ink" class="ink" style="pointer-events:${U.draw && !VIEW() ? "auto" : "none"};touch-action:${U.draw ? "none" : "auto"}"></canvas>
    ${body}
    ${s && !S.recMode && (!VIEW() || songMemo(s.id).trim()) ? `<div class="card" style="margin:18px 12px 0">
      <h4 style="font-size:11px;color:var(--dim);margin-bottom:8px">総括</h4>
      ${VIEW()
        ? `<div style="font-size:13px;white-space:pre-wrap">${h(songMemo(s.id)) || "—"}</div>`
        : `<textarea class="field" id="songmemo" rows="4" style="resize:none">${h(songMemoDraft(s))}</textarea>`}
    </div>` : ""}
    ${staffMemoCard(s)}
    <div style="height:24px"></div></div>
  ${S.recMode ? recBar() : (s && !VIEW() && !U.draw && (REC || hasRec(s)) ? `<div class="aubar">
    ${REC
      ? `<button data-act="recstop" class="aub" style="background:var(--bad);color:#0A0A0A">■</button>
         <span class="grow" id="rectime" style="color:var(--bad);font-weight:600">● 0:00</span>
         <span style="font-size:11px;color:var(--dim)">録音中</span>`
      : hasRec(s)
        ? `<button data-act="${AU && !AU.paused ? "pauseau" : "playtop"}" class="aub">${AU && !AU.paused ? "❚❚" : "▶"}</button>
           <input id="aubar" type="range" min="0" max="1000" value="0" class="grow">
           ${recKeysOf(s).length > 1 ? `<button class="chip sm" data-act="recprev">◀</button>
             <span style="font-size:11px;color:var(--dim)">${recKeysOf(s).indexOf(recKeyOf(s)) + 1}/${recKeysOf(s).length}</span>
             <button class="chip sm" data-act="recnext">▶</button>` : ""}
           <span id="autime" style="font-size:11px;color:var(--dim);min-width:74px;text-align:right">0:00 / ${mmss((S.recs[recKeyOf(s)] || {}).dur)}</span>
           <button data-act="delrec" class="aub" style="font-size:13px;color:var(--dim)">✕</button>`
        : ""}
  </div>` : "")}
  ${S.recMode ? "" : `<div class="bottom">
    <button data-act="prev" class="${U.songIdx <= 0 ? "off" : ""}">‹</button>
         <button data-act="next" class="${U.songIdx >= SONGS().length - 1 ? "off" : ""}">›</button>
    ${VIEW() ? "" : `<button data-act="draw" class="${U.draw ? "on" : ""}">✎</button>`}
    ${U.draw && !VIEW() ? `
      <button data-act="eraser" class="${U.erase ? "on" : ""}">
        <svg viewBox="0 0 24 24" width="16" height="16" style="pointer-events:none">
          <path d="M4 16.5 12.5 8l5 5L11 19.5H6.5z" fill="currentColor" opacity=".95"/>
          <path d="M12.5 8 16 4.5a2 2 0 0 1 2.8 0l2.7 2.7a2 2 0 0 1 0 2.8L17.5 13z" fill="currentColor" opacity=".55"/>
          <path d="M4 20.5h16" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/>
        </svg></button>
      ` : ""}
    ${VIEW() && unreadSongs().length ? `<button data-act="nextunread" style="color:var(--accent);font-weight:700">未読${unreadSongs().length}</button>` : ""}

    <span class="grow"></span>
    ${VIEW() ? "" : (U.draw && (S.draws[drawKey()] || []).length) || undoStack.length
      ? `<button data-act="undoall" class="wide" style="color:var(--accent)">取消</button>`
      : `<button data-act="undoall" class="wide" style="opacity:.3">取消</button>`}
  </div>`}`;
}

/* ---- 全体表示（1曲まるごと見渡す）---- */
function viewOverview(s) {
  const priorLines=new Set(lastFeedback(s).map(n=>n.lineIdx));
  const ns0 = NOTES().filter((n) => n.songId === s.id && n.showId === S.showId && inTake(n));
  const gp = groupPos(s.lines);
  const rows = s.lines.map((l, i) => {
    if (l.cut) return "";
    if (l.gap) {
      const gns = ns0.filter((n) => covers(n, i));
      if (!gns.length) return `<div style="height:7px"></div>`;
      return `<button class="ovl" data-act="jumpline" data-i="${i}">
        <span class="ovn"></span><span class="ovb"></span><span class="ovt">${
        gns.map((n) => `<b class="mk ovm" style="background:${noteColor(n)}">${h(n.tags.length ? n.tags.map(tagName).join("/") : "メモ")}</b>`).join("")}</span></button>`;
    }
    const ns = ns0.filter((n) => covers(n, i));
    const chars = Array.from(l.t);
    const lineBreaks = new Set(lyricBreakOffsets(l));
    const cells = chars.map((ch, ci) => {
      const mk = ns.find((n) => n.from != null && ci >= n.from && ci <= n.to);
      return (lineBreaks.has(ci) ? "<br>" : "") + (mk ? `<span style="${markStyle(mk)}">${ch === " " ? "&nbsp;" : h(ch)}</span>` : (ch === " " ? "&nbsp;" : h(ch)));
    }).join("");
    const tail = ns.map((n) => {
      const c = noteColor(n);
      const txt = n.tags.length ? n.tags.map(tagName).join("/") : (n.hand ? "手書き" : n.memo ? "メモ" : "・");
      const body2 = `${h(txt)}${n.pitch ? " ♪" + h(pitchLabel(n.pitch)) : ""}`;
      return n.pitch
        ? `<button class="mk ovm" data-act="playnote" data-id="${n.id}" style="background:${c}">${body2}</button>`
        : `<b class="mk ovm" style="background:${c}">${body2}</b>`;
    }).join("");
    const past = {count:priorLines.has(i)};
    const pb = past.count ? `<b class="mk ovm pastmk">前回</b>` : "";
    const ost = lineStatus(s, i);
    const oc = ost === "need" ? "var(--bad)" : ost === "changed" ? "#F0B23C" : "";
    return `<button class="ovl" data-act="jumpline" data-i="${i}"
      style="${oc ? `background:color-mix(in srgb,${oc} 16%,transparent);border-radius:4px` : ""}">
      <span class="ovn${isAgeri(l) ? " ovage" : ""}" style="${oc ? `color:${oc}` : ""}">${labelHTML(s, i)}</span><span class="ovb ${gp[i]}"></span><span class="ovt">${cells}${tail}${pb}</span></button>`;
  });

  // 元のExcelの並びを再現できるなら、そちらで出す
  const ref = (x) => { const m = /^([A-Z]+)(\d+)$/.exec(x || ""); return m ? { c: m[1], r: Number(m[2]) } : null; };
  const withT = s.lines.filter((l) => l.t);
  const withBoth = withT.filter((l) => ref(l.cell) && ref(l.lcell));
  const useGrid = withT.length > 0 && withBoth.length >= withT.length * 0.8;
  let bodyHTML;
  if (S.recMode) {
    const numberedRows = recordingBarRows(s);
    const vm2 = vtMarks(s);
    const hiddenRecLines = recordingHiddenLineIndexes(s);
    const nc = Math.max(1, Math.min(4, Number(s.cols || 1)));
    const one = (l, i) => {
      if (l.cut || hiddenRecLines.has(i)) return "";
      if (l.gap) return `<div style="height:1em"></div>`;
      const vh2 = vm2.info[i];
      return `${vh2 ? `<div class="vtdiv vtdivov" style="color:${vh2.c}"><span>${h(vh2.vt)}</span></div>` : ""}
        ${numberedRows[i].map(segment => `${segment.sec ? `<div class="secdiv" id="sec-${h(segment.sec)}"><span>${h(segment.sec)}</span></div>` : ""}<button class="ovw ${recLineFocus(s, i)}${l.add ? " lnadd" : ""}${S.recMode && l.skip ? " lnskip" : ""}${l.cut ? " lncut" : ""}" data-act="jumpline" data-i="${i}" data-segment="${segment.index}"
          style="${vtColor(vtOf(l)) ? `box-shadow:inset 3px 0 0 ${vtColor(vtOf(l))}` : ""}">
          <span class="ovwn">${l.tag && !segment.index ? `<b class="tagmk">${h(l.tag)}</b>` : ""}${S.recBars && segment.number != null ? segment.number : ""}</span>
          <span>${!segment.index&&typeof lyricCues!=="undefined"?lyricCues.html(s,i):""}${l.add && !segment.index ? "（" : ""}${h(segment.text)}${l.add && segment.index === numberedRows[i].length - 1 ? "）" : ""}</span></button>`).join("")}`;
    };
    const brks = (s.colBreaks || []).filter((x) => x > 0 && x < s.lines.length);
    if (nc > 1 && brks.length) {
      // Wordが段を変える位置で分ける
      const parts = [];
      let from = 0;
      brks.concat([s.lines.length]).forEach((to) => {
        if (to > from) parts.push(s.lines.slice(from, to).map((l, k) => one(l, from + k)).join(""));
        from = to;
      });
      bodyHTML = `<div class="ovpage" style="font-size:${S.recOvSize}px">${
        parts.map((p2) => `<div class="ovcol">${p2}</div>`).join("")}</div>`;
    } else {
      bodyHTML = `<div class="ovword" style="font-size:${S.recOvSize}px">${s.lines.map(one).join("")}</div>`;
    }
  } else if (useGrid) {
    const colNum = (t) => { let n = 0; for (let i = 0; i < t.length; i++) n = n * 26 + (t.charCodeAt(i) - 64); return n; };
    const spec = [];
    const put = (c, kind) => { if (c && !spec.some((x) => x.c === c)) spec.push({ c, kind }); };
    s.lines.forEach((l) => {
      const a = ref(l.cell), b = ref(l.lcell), e = ref(l.extraCell);
      if (a) put(a.c, "name"); if (b) put(b.c, "lyric"); if (e) put(e.c, "extra");
    });
    (s.blockRows || []).forEach((br) => {
      const a = ref(br.ncell), b = ref(br.lcell);
      if (a) put(a.c, "name"); if (b) put(b.c, "lyric");
    });
    spec.sort((x, y) => colNum(x.c) - colNum(y.c));
    let minR = Infinity, maxR = 0;
    const byName = {}, byLyric = {}, byExtra = {}, bat = {};
    s.lines.forEach((l, i) => {
      if(l.cut)return;
      const a = ref(l.cell), b = ref(l.lcell), x = ref(l.extraCell);
      const any = a || b; if (!any) return;
      if (any.r < minR) minR = any.r;
      if (any.r > maxR) maxR = any.r;
      if (a) byName[a.c + ":" + a.r] = { l, i };
      if (b) byLyric[b.c + ":" + b.r] = { l, i };
      if (x) byExtra[x.c + ":" + x.r] = { l, i };
    });
    (s.blockRows || []).forEach((br) => {
      const a = ref(br.ncell), b = ref(br.lcell);
      const any = a || b; if (!any) return;
      if (a) bat[a.c + ":" + a.r] = { br, kind: "name" };
      if (b) bat[b.c + ":" + b.r] = { br, kind: "lyric" };
      if (any.r < minR) minR = any.r;
      if (any.r > maxR) maxR = any.r;
    });
    const trs = [];
    for (let rn = minR; rn <= maxR; rn++) {
      let has = false;
      const tds = spec.map((sp) => {
        const key = sp.c + ":" + rn;
        const bb = bat[key];
        if (bb) {
          has = true;
          const st3 = blockStatus(s, bb.br.b);
          const col3 = st3 === "need" ? "var(--bad)" : st3 === "changed" ? "#F0B23C" : "";
          return bb.kind === "name"
            ? `<td class="ogn"><b>${h(bb.br.b)}</b></td>`
            : `<td class="ogx"${col3 ? ` style="color:${col3}"` : ""}>${h((assignmentIsAll(s,"blocks",bb.br.b) ? "全" : names(blockParts(s, bb.br.b))) || "—")}</td>`;
        }
        const en = byName[key], el = byLyric[key], ex = byExtra[key];
        if (el && el.l.t) {
          has = true;
          const st4 = lineStatus(s, el.i);
          const c4 = st4 === "need" ? "var(--bad)" : st4 === "changed" ? "#F0B23C" : "";
          return `<td class="ogx"><button data-act="jumpline" data-i="${el.i}"
            style="text-align:left;${c4 ? `background:color-mix(in srgb,${c4} 16%,transparent);border-radius:4px` : ""}">${rows[el.i].replace(/^[\s\S]*?<span class="ovt">/, "").replace(/<\/span><\/button>$/, "")}</button></td>`;
        }
        if (en && en.l.t) {
          has = true;
          const st5 = lineStatus(s, en.i);
          const c5 = st5 === "need" ? "var(--bad)" : st5 === "changed" ? "#F0B23C" : "";
          return `<td class="ogn${isAgeri(s.lines[en.i]) ? " ovage" : ""}"${c5 ? ` style="color:${c5}"` : ""}>${labelHTML(s, en.i)}</td>`;
        }
        if (ex && ex.l.extraRaw) { has = true; return `<td class="ogn"><b class="hamomk">${h(ex.l.extraRaw)}</b></td>`; }
        return `<td class="${sp.kind === "lyric" ? "ogx" : "ogn"}"></td>`;
      }).join("");
      trs.push(`<tr${has ? "" : ' class="ogz"'}>${tds}</tr>`);
    }
    bodyHTML = `<table class="ogrid" style="font-size:${U.ovSize}px">${trs.join("")}</table>`;
  } else {
    bodyHTML = `<div class="ovcols" style="font-size:${U.ovSize}px">${rows.join("")}</div>`;
  }

  return `
  <div class="hd song-header">
    ${viewerBackButton()}${ownerAbsenceBackButton()}
    <div class="song-heading">
      <div class="t2">${h(songName(s))}</div>
      <div class="t1">${S.recMode ? "REC" : h(showName())} ・ 全体表示</div>
    </div>
    <button class="ic" data-act="ovsize">${S.recMode ? S.recOvSize : U.ovSize}px</button>
  </div>
  ${blockBar(s)}
  <div class="scroll" style="padding:8px 10px">${bodyHTML}
    ${songMemo(s.id) && !S.recMode ? `<div class="card" style="margin-top:12px">
      <h4 style="font-size:11px;color:var(--dim);margin-bottom:6px">総括</h4>
      <div style="font-size:13px;white-space:pre-wrap">${h(songMemo(s.id))}</div></div>` : ""}
    ${staffMemoCard(s)}
    <div style="height:30px"></div></div>
  <div class="bottom">
    <button data-act="prev" class="${U.songIdx <= 0 ? "off" : ""}">‹</button>
    <button data-act="next" class="${U.songIdx >= SONGS().length - 1 ? "off" : ""}">›</button>
    <button data-act="overview" class="wide on">一覧に戻る</button>

  </div>`;
}

/* ---- sheet ---- */
// Old unowned empty folders remain shared. New empty folders remember the
// selected group so a name used elsewhere never becomes a global reservation.
function performanceEmptyFolderNames(scope) {
  const owned = Object.entries(S.performanceFolderOrders || {}).filter(([,v]) => Array.isArray(v?.folders));
  const declared = new Set(owned.flatMap(([,v]) => v.folders));
  const names = (S.folderOrder || []).filter(name => name && !declared.has(name) && !(S.shows || []).some(sw => folderOf(sw) === name));
  for (const [key,value] of owned) if (!scope || key === JSON.stringify([scope])) names.push(...value.folders.filter(name => typeof name === "string" && name));
  return [...new Set(names)];
}
function rememberPerformanceEmptyFolder(name, scope) {
  if (!scope) return;
  S.performanceFolderOrders ||= {};
  const key = JSON.stringify([scope]), saved = S.performanceFolderOrders[key] || {};
  S.performanceFolderOrders[key] = {...saved, folders:[...new Set([...(Array.isArray(saved.folders) ? saved.folders : []),name])]};
}
function performanceFolderStillUsed(name) {
  return S.shows.some(sw => folderOf(sw) === name) || Object.values(S.performanceFolderOrders || {}).some(value => Array.isArray(value?.folders) && value.folders.includes(name));
}
function folderNames(rec = false) {
  const list = rec ? S.rsongs : S.shows, order = rec ? S.rfolderOrder : S.folderOrder;
  return [...new Set([...(order || []), ...list.map(folderOf)].filter(Boolean))];
}
function rememberFolder(name, rec = false) {
  if (!name) return;
  const key = rec ? "rfolderOrder" : "folderOrder", state = rec ? "rfolders" : "folders";
  if (!S[key].includes(name)) S[key].push(name);
  S[state][name] = true;
}
function performanceFolderContext(name) {
  const scope = U.showFilter || "";
  if (!name || scope === "__archive__") return null;
  const showIds = showsFor().filter(sw => !sw.hidden && !recoveryMaterialShow(sw) && folderOf(sw) === name).map(sw => sw.id);
  if (showIds.some(id => !id || S.shows.filter(sw => sw.id === id).length !== 1)) return null;
  const exists = showIds.length || performanceEmptyFolderNames(scope).includes(name);
  return exists ? {kind:"organize",mode:"folder-actions",id:name,scope,showIds} : null;
}
function updatePerformanceFolderReference(oldName, newName, scope, allScopes = false) {
  const orders = S.performanceFolderOrders;
  if (!orders || typeof orders !== "object") return;
  for (const [key, value] of Object.entries(orders)) {
    if (!allScopes && key !== JSON.stringify([scope || ""])) continue;
    for (const field of ["names", "folders"]) if (Array.isArray(value?.[field]))
      value[field] = [...new Set(value[field].flatMap(name => name === oldName ? (newName ? [newName] : []) : [name]))];
    if (Array.isArray(value?.folders) && !value.folders.length) delete value.folders;
    if (!Object.keys(value || {}).length) delete orders[key];
  }
}
async function changePerformanceFolderOrder(action, name, targetName) {
  if (VIEW() || preview || !recordingInboxCanWrite() || U.showFilter === "__archive__") return false;
  const scope = U.showFilter || "", key = JSON.stringify([scope]), menu = U.menu;
  const names = performanceFolderGroups(showsFor(), true, scope).map(([folder]) => folder).filter(Boolean);
  if (action !== "date") {
    const from = names.indexOf(name), to = names.indexOf(targetName);
    if (action !== "move" || from < 0 || to < 0 || from === to) return false;
    names.splice(to, 0, names.splice(from, 1)[0]);
  } else if (S.performanceFolderOrders?.[key]?.mode !== "manual") return false;
  const before = JSON.stringify(S);
  if (!await automaticBackupBeforeEdit("folder-order")) return false;
  if (JSON.stringify(S) !== before || (U.showFilter || "") !== scope || U.menu !== menu || VIEW() || preview || !recordingInboxCanWrite()) {
    alert("保存内容が変わったため、並べ替えを止めました。一覧から操作し直してください。"); return false;
  }
  pushUndo();
  S.performanceFolderOrders ||= {};
  S.performanceFolderOrders[key] = {...S.performanceFolderOrders[key],mode:action === "date" ? "date" : "manual", names};
  U.menu = null; save(); render(); return true;
}
function performanceFolderChangeKeepsDelivery(showIds, folder = "") {
  const ids = new Set(showIds), original = S;
  const destinations = () => JSON.stringify([
    S.shows.filter(sw => ids.has(sw.id)).map(sw => [sw.id, showDeliveryGroupId(sw)]),
    S.songs.filter(so => ids.has(so.showId)).map(so => [so.id, songDeliveryGroupId(so)])
  ]);
  const before = destinations();
  try {
    S = {...original, shows:original.shows.map(sw => ids.has(sw.id) ? {...sw,folder} : sw)};
    return destinations() === before;
  } finally { S = original; }
}
async function removePerformanceFolder(menu) {
  if (VIEW() || preview || !recordingInboxCanWrite() || !menu || menu.mode !== "folder-actions") return false;
  const current = performanceFolderContext(menu.id);
  if (!current || current.scope !== menu.scope || JSON.stringify(current.showIds) !== JSON.stringify(menu.showIds)) {
    alert("フォルダの内容が変わりました。一覧から操作し直してください。"); return false;
  }
  if (!performanceFolderChangeKeepsDelivery(menu.showIds)) {
    alert("フォルダ名から配信先を判定している公演があります。先に各公演の「公演名・グループ・フォルダを編集」で現在のグループを保存してください。公演や記録は変更していません。"); return false;
  }
  const scopeName = menu.scope ? groupDisplayName(S.groups.find(g => g.id === menu.scope)) || "表示中の公演" : "全グループの表示中の公演";
  const selected = S.shows.filter(sw => menu.showIds.includes(sw.id));
  const shared = !!menu.scope && selected.some(sw => showGroupIds(sw).some(id => id !== menu.scope));
  const elsewhere = S.shows.some(sw => folderOf(sw) === menu.id && !menu.showIds.includes(sw.id));
  const message = menu.showIds.length
    ? `「${menu.id}」を${scopeName}から外しますか？\n対象の${menu.showIds.length}公演を「フォルダなし」へ移します。曲・記録・録音は残ります。${shared ? "\n他グループにも表示される共有公演は、そちらでもフォルダなしになります。" : ""}${elsewhere ? "\n対象外の公演と、そのフォルダは残します。" : ""}`
    : `空のフォルダ「${menu.id}」を削除しますか？\n${S.performanceFolderOrders?.[JSON.stringify([menu.scope])]?.folders?.includes(menu.id) ? "表示中のグループが対象です。" : "空のフォルダは全グループ共通です。"}公演・曲・記録・録音は変更しません。`;
  if (!confirm(message)) return false;
  const before = JSON.stringify(S);
  if (!await automaticBackupBeforeEdit("folder-delete")) return false;
  if (JSON.stringify(S) !== before || (U.showFilter || "") !== menu.scope || U.menu !== menu || VIEW() || preview || !recordingInboxCanWrite()) {
    alert("保存内容が変わったため、削除を止めました。一覧から操作し直してください。"); return false;
  }
  pushUndo();
  S.shows.filter(sw => menu.showIds.includes(sw.id)).forEach(sw => { sw.folder = ""; });
  updatePerformanceFolderReference(menu.id, "", menu.scope, !menu.scope);
  const remains = performanceFolderStillUsed(menu.id);
  if (!remains) { S.folderOrder = (S.folderOrder || []).filter(name => name !== menu.id); delete S.folders[menu.id]; updatePerformanceFolderReference(menu.id, "", menu.scope, true); }
  U.menu = null; save();
  // Scrolling the folder's actions into view may still have a short cooldown.
  // A confirmed delete must dismiss the sheet and repaint the list together.
  // Leave the typing and active pointer guards in render() intact.
  if (U.view === "setup" && typeof scrollingUntil === "number") scrollingUntil = 0;
  render(); return true;
}
function organizeSheetHTML(m) {
  const rec = !!m.rec, item = (rec ? S.rsongs : S.shows).find(x => x.id === m.id);
  const title = m.mode === "show" ? (item ? "公演を編集" : "公演を追加") : m.mode === "move" ? "フォルダを選択" : m.mode === "folder-actions" ? m.id : m.mode === "actions" ? (item?.name || "公演") : m.id ? "フォルダ名を変更" : "フォルダを作成";
  const btn = (act,label,extra="") => `<button class="organize-action" data-act="${act}" data-id="${h(m.id || "")}" ${extra}>${label}</button>`;
  let body = "";
  if (m.mode === "folder-actions") {
    body = btn("frename", "名前を変更")
      + btn("fdelete", "フォルダを削除", 'style="color:var(--bad)"')
      + `<p class="note">${m.scope ? "表示中のグループが対象です。" : "全グループの表示中の公演が対象です。"}フォルダを削除しても公演・曲・記録・録音は残ります。</p>`;
  } else if (m.mode === "actions" && item) {
    body = btn("editshow","公演名・グループ・フォルダを編集") + btn("show-delivery","配信先を変更")
      + btn("showpub", item.nopub && !showHasPublishedSongOverride(item) ? "配信を有効にする" : "配信を止める")
      + btn("copyshow","公演を複製") + btn("delshow","公演を削除",'style="color:var(--bad)"');
  } else {
    const folder = m.folder ?? folderOf(item), name = m.mode === "folder" ? (m.id || "") : (item?.name || "");
    const nameField = `<label class="organize-field">${m.mode === "folder" ? "フォルダ名" : "公演名"}<input class="field" id="org-name" value="${h(name)}" placeholder="${m.mode === "folder" ? "例：秋ツアー" : "例：9/26 東京 昼公演"}" autocomplete="off" required></label>`;
    body = `<form id="organize-form" data-save-on-submit>${m.mode !== "move" ? nameField : `<p class="note">${h(item?.name || item?.title || "")}</p>`}`;
    if (m.mode !== "folder") {
      const choices = m.recordingFolders
        ? recordingDateBuckets(recordingSelectionSongs()).filter(bucket=>!bucket.folderless).map(bucket=>({value:bucket.key,label:recordingDateHeading(bucket)}))
        : folderNames(rec).map(name=>({value:name,label:name}));
      const selectedFolder = m.recordingFolders && item ? recordingFolderKey(item) : folder;
      body += `<label class="organize-field">保存先フォルダ<select class="field" id="org-folder"><option value="">フォルダなし</option>${choices.map(choice => `<option value="${h(choice.value)}" ${selectedFolder === choice.value ? "selected" : ""}>${h(choice.label)}</option>`).join("")}<option value="__new_folder__">＋ 新しいフォルダ</option></select></label>
        <label class="organize-field" id="org-new-folder-row" hidden>新しいフォルダ名<input class="field" id="org-new-folder" autocomplete="off" placeholder="例：秋ツアー"></label>`;
    }
    if (m.mode === "show") {
      let selected = item ? showDeliveryGroupId(item) || autoShowGroupId(item) : S.groups.some(g => g.id === U.showFilter) ? U.showFilter : autoShowGroupId({name:"",folder}) || S.groupId;
      if (!item && groupDisplayName(S.groups.find(g => g.id === selected)) === "ハロコン")
        selected = S.groups.find(g => !g.recordingOnly && g.name === "ハロコン")?.id || selected;
      body += `<label class="organize-field">公演のグループ<select class="field" id="org-group"><option value="">未設定</option>${liveGroups({choices:true, selected}).map(g => `<option value="${h(g.id)}" ${selected === g.id ? "selected" : ""}>${h(groupDisplayName(g))}</option>`).join("")}</select></label>
        <label class="organize-field">配信方法<select class="field" id="org-delivery"><option value="show">公演のグループに配信</option><option value="song" ${item?.deliveryMode === "song" ? "selected" : ""}>曲ごとに配信先を分ける（ハロコンなど）</option></select></label>`;
    }
    body += `<p id="org-error" role="alert" class="organize-error" hidden></p><button class="primary" type="submit">${m.mode === "move" ? "ここに移動" : m.mode === "show" && !item ? "公演を作成" : m.mode === "folder" && !m.id ? "フォルダを作成" : "保存"}</button></form>`;
  }
  return `<button class="sp" data-act="org-close" aria-label="閉じる"></button><div class="sheet organize-sheet" role="dialog" aria-modal="true" aria-label="${h(title)}"><div class="row"><b class="grow">${h(title)}</b><button class="chip" data-act="org-close">閉じる</button></div>${body}</div>`;
}
function saveOrganization(m, values) {
  const rec = !!m.rec, list = rec ? S.rsongs : S.shows;
  const item = list.find(x => x.id === m.id);
  const name = (values.name || "").trim().normalize("NFC");
  const folder = (values.folder || "").trim().normalize("NFC");
  if (m.mode !== "move" && !name) return "名前を入力してください。";
  if (m.mode === "folder") {
    const scope = m.scope ?? U.showFilter ?? "";
    if (!rec && !m.id && scope !== (U.showFilter || "")) return "表示中のグループが変わりました。一覧から操作し直してください。";
    const names = rec ? folderNames(true) : !scope ? folderNames(false) : [...S.shows.filter(sw => !sw.hidden && !recoveryMaterialShow(sw) && showGroupIds(sw).includes(scope)).map(folderOf), ...performanceEmptyFolderNames(scope)];
    if (name !== m.id && names.some(folder => typeof folder === "string" && folder.normalize("NFC") === name)) return "同じ名前のフォルダがあります。";
    // Capture the visible shows when the rename dialog opens. A later filter
    // change must not turn a group-scoped rename into an all-group edit.
    const showIds = !rec && Array.isArray(m.showIds) ? new Set(m.showIds) : null;
    if (m.id && !rec && m.showIds === undefined && U.showFilter)
      return "フォルダ一覧から名前の変更を開き直してください。";
    if (m.id && showIds && (showIds.size ? !list.some(x => showIds.has(x.id) && folderOf(x) === m.id) : !performanceEmptyFolderNames(scope).includes(m.id)))
      return "変更する公演が見つかりません。フォルダ一覧を開き直してください。";
    if (m.id && !rec && !performanceFolderChangeKeepsDelivery(list.filter(x => folderOf(x) === m.id && (!showIds || showIds.has(x.id))).map(x => x.id), name))
      return "改名すると配信先が変わる公演があります。先に各公演のグループを保存してください。";
    pushUndo();
    if (m.id) {
      list.forEach(x => { if (folderOf(x) === m.id && (!showIds || showIds.has(x.id))) x.folder = name; });
      const key = rec ? "rfolderOrder" : "folderOrder", state = rec ? "rfolders" : "folders";
      if (!rec) updatePerformanceFolderReference(m.id, name, scope, !scope);
      if (rec ? !list.some(x => folderOf(x) === m.id) : !performanceFolderStillUsed(m.id)) {
        S[key] = S[key].map(n => n === m.id ? name : n).filter((n,i,names) => names.indexOf(n) === i); delete S[state][m.id];
        if (!rec) updatePerformanceFolderReference(m.id, name, scope, true);
      }
    } else if (!rec) rememberPerformanceEmptyFolder(name, scope);
    rememberFolder(name, rec);
  } else if (m.mode === "move") {
    if (!item) return "移動する項目が見つかりません。";
    pushUndo(); item.folder = folder; rememberFolder(folder, rec);
  } else {
    pushUndo(); rememberFolder(folder);
    if (item) {
      item.name = name; item.folder = folder;
      if (Object.prototype.hasOwnProperty.call(values, "groupId")) {
        item.groupId = S.groups.some(g => g.id === values.groupId) ? values.groupId : "";
        delete item.deliveryGroupId;
      }
      if (values.deliveryMode === "song") item.deliveryMode = "song";
      else if (values.deliveryMode === "show") {
        if (item.deliveryMode === "song") {
          for (const so of S.songs) if (so.showId === item.id) delete so.memberDeliveryOverride;
        }
        delete item.deliveryMode;
      }
      if (item.id === S.showId) syncShowGroup();
    }
    else {
      const sw = {id:uid(),name,folder,ts:Date.now()};
      sw.groupId = S.groups.some(g => g.id === values.groupId) ? values.groupId : S.groups.some(g => g.id === U.showFilter) ? U.showFilter : autoShowGroupId(sw) || S.groupId;
      if (values.deliveryMode === "song" || values.groupId === "__songs__") sw.deliveryMode = "song";
      S.shows.push(sw); U.showFilter = ""; selectShow(sw.id);
    }
  }
  save(); if (m.mode === "show") schedulePush(); return "";
}

// Keep focus inside the opening tap. Deferring it through a backup, timer or
// animation frame can prevent iOS from showing its software keyboard.
function focusSheetTextInput(root, selector) {
  const field = root?.querySelector(selector);
  if (!field || !field.isConnected || field.disabled || field.readOnly) return;
  field.focus({preventScroll:true});
  field.setSelectionRange?.(0, field.value.length);
}

function renderSheet() {
  if (typeof OperationProgress !== "undefined") OperationProgress.sync(U.busy);
  if (typeof NoteVoice !== "undefined") NoteVoice.stop();
  resumeRender();
  if (U.menu?.kind==="copy-live" && overlay?.copyMenu===U.menu && canCopyLive()) return;
  // A select or Save button can blur the text input while its draft is still
  // open. Keep that form (including IME state) until its menu closes or changes.
  if (U.menu && overlay?.draftMenu === U.menu && overlay.querySelector("[data-save-on-submit]")) { pendingRender = true; return; }
  // 記録シートの中で打っている最中も、組み直すと文字が飛ぶ
  if (typingNow() && overlay && overlay.contains(document.activeElement)) { pendingRender = true; return; }
  if (overlay) { overlay.remove(); overlay = null; }

  if (U.menu?.kind==="copy-live" || U.menu?.kind==="copy-done") {
    if (!canCopyLive()) { U.menu=null;return; }
    const m=U.menu;
    if (m.kind==="copy-live") {renderSongCopy(m);overlay.copyMenu=m;return;}
    overlay=document.createElement("div");overlay.className="mask organize-mask";
    overlay.innerHTML=`<button class="sp" data-act="closemenu" aria-label="閉じる"></button>
      <div class="sheet organize-sheet" role="dialog" aria-label="コピー完了">
        <b class="settings-song-title">${h(m.dest.name)} に${m.count}曲を追加しました</b>
        <p class="note">${m.noteCount?"指摘"+m.noteCount+"件もコピーしました。":""}${m.skip?"同名の"+m.skip+"曲はスキップしました。":""}${m.routed?"対象曲にハロコンの配信先を設定しました。":"配信しない設定で保存しました。"}</p>
        <button class="primary" data-act="copy-open">追加した曲を開く</button>
        <button class="ghost" data-act="closemenu">閉じる</button>
      </div>`;
    document.body.appendChild(overlay);return;
  }
  if (U.menu?.kind === "lyric-size" && !VIEW()) {
    const html = lyricSizeSheetHTML(U.menu);
    if (!html) { U.menu = null; return; }
    overlay = document.createElement("div"); overlay.className = "mask organize-mask";
    overlay.draftMenu = U.menu; overlay.innerHTML = html; document.body.appendChild(overlay);
    updateLyricSizeDraft(); return;
  }

  if (U.menu?.kind === "lyric-breaks" && !VIEW()) {
    const html = lyricBreakSheetHTML(U.menu);
    if (!html) { U.menu = null; return; }
    overlay = document.createElement("div"); overlay.className = "mask organize-mask";
    overlay.draftMenu = U.menu; overlay.innerHTML = html; document.body.appendChild(overlay);
    focusSheetTextInput(overlay, "#lyric-break-text");
    const field = overlay.querySelector("#lyric-break-text"); field?.setSelectionRange(field.value.length, field.value.length);
    return;
  }

  if (["rec-date-actions", "rec-date-rename", "rec-folder-create", "rec-folder-move"].includes(U.menu?.kind) && !VIEW()) {
    const html=U.menu.kind === "rec-date-actions" ? recDateActionsHTML(U.menu) : U.menu.kind === "rec-date-rename" ? recDateRenameHTML(U.menu)
      : organizeSheetHTML({mode:U.menu.kind === "rec-folder-move" ? "move" : "folder",rec:true,id:U.menu.id || "",recordingFolders:U.menu.kind === "rec-folder-move"});
    if (!html) { U.menu=null;return; }
    overlay=document.createElement("div");overlay.className="mask organize-mask";
    if (U.menu.kind !== "rec-date-actions") overlay.draftMenu=U.menu;
    overlay.innerHTML=html;document.body.appendChild(overlay);
    if (U.menu.kind !== "rec-date-actions") focusSheetTextInput(overlay, "#org-name");
    return;
  }

  if (U.menu?.kind === "rec-classification" && !VIEW()) {
    const html = recordingClassificationSheetHTML(U.menu);
    if (!html) { U.menu = null; return; }
    overlay = document.createElement("div"); overlay.className = "mask organize-mask";
    overlay.draftMenu = U.menu; overlay.innerHTML = html;
    document.body.appendChild(overlay); focusSheetTextInput(overlay, "#rec-classification-date"); return;
  }

  if (U.menu?.kind === "song-rename" && !VIEW()) {
    const html = songRenameSheetHTML(U.menu);
    if (!html) { U.menu = null; return; }
    overlay = document.createElement("div"); overlay.className = "mask organize-mask";
    overlay.draftMenu = U.menu; overlay.innerHTML = html;
    document.body.appendChild(overlay); focusSheetTextInput(overlay, "#song-name"); return;
  }

  if (U.menu?.kind === "rec-song-actions" && !VIEW()) {
    const html = recSongActionsHTML(U.menu.id);
    if (!html) { U.menu = null; return; }
    overlay = document.createElement("div"); overlay.className = "mask";
    overlay.innerHTML = html; document.body.appendChild(overlay); return;
  }

  if (U.menu?.kind === "show-recovery" && U.showRecovery && !VIEW()) {
    overlay = document.createElement("div"); overlay.className = "mask";
    overlay.innerHTML = ShowRecovery.html(); document.body.appendChild(overlay); return;
  }

  if (U.menu?.kind === "file-result" && U.fileReport && !VIEW()) {
    const r = U.fileReport;
    overlay = document.createElement("div"); overlay.className = "mask";
    overlay.innerHTML = `<button class="sp" data-act="closemenu" aria-label="閉じる"></button><div class="sheet organize-sheet" role="dialog" aria-modal="true" aria-label="ファイル処理結果">
      <div class="row"><b class="grow">${h(r.title)}</b><button class="chip" data-act="closemenu">閉じる</button></div>
      <p>成功 ${r.succeeded.length}件　失敗 ${r.failed.length}件${r.warnings.length ? `　要確認 ${r.warnings.length}件` : ""}</p>
      ${r.failed.map(x=>`<p role="alert" class="note" style="white-space:pre-wrap;overflow-wrap:anywhere;color:var(--bad)">${h(x)}</p>`).join("")}
      ${r.warnings.map(x=>`<p class="note" style="white-space:pre-wrap;overflow-wrap:anywhere">${h(x)}</p>`).join("")}
      ${originalExcelRepairHTML(r.missingExcelIds)}
      ${r.succeeded.length ? `<details><summary>処理できたファイル</summary>${r.succeeded.map(x=>`<p class="note" style="overflow-wrap:anywhere">${h(x)}</p>`).join("")}</details>` : ""}
    </div>`;
    document.body.appendChild(overlay); return;
  }

  if(U.menu?.kind==="pdf-export"&&U.pdfExport){
    const item=U.pdfExport;
    overlay=document.createElement("div");overlay.className="mask";
    overlay.innerHTML=`<button class="sp" data-act="pdf-export-close" aria-label="閉じる"></button><div class="sheet organize-sheet" role="dialog" aria-modal="true" aria-label="PDFの保存">
      <div class="row"><b class="grow">${item.pages}ページのPDFを作成しました</b><button class="chip" data-act="pdf-export-close">閉じる</button></div>
      <p class="note" style="overflow-wrap:anywhere">${h(item.name)}</p>
      <button class="primary" data-act="pdf-export-share">ファイルに保存・共有</button>
      <a class="organize-action" href="${h(item.url)}" download="${h(item.name)}" target="_blank" rel="noopener">PDFを開く・ダウンロード</a>
    </div>`;document.body.appendChild(overlay);return;
  }

  if (U.menu?.kind === "excel-export" && U.excelExport && !VIEW()) {
    const item = U.excelExport;
    overlay = document.createElement("div"); overlay.className = "mask";
    overlay.innerHTML = `<button class="sp" data-act="excel-export-close" aria-label="閉じる"></button><div class="sheet organize-sheet" role="dialog" aria-modal="true" aria-label="Excelの保存">
      <div class="row"><b class="grow">Excelを保存・共有</b><button class="chip" data-act="excel-export-close">閉じる</button></div>
      <p class="note" style="overflow-wrap:anywhere">${h(item.name)}</p>
      <button class="primary" data-act="excel-export-share">保存・共有</button>
      <a class="organize-action" href="${h(item.url)}" download="${h(item.name)}">ダウンロードして保存</a>
      ${item.name.endsWith(".zip") ? '<p class="note">曲ごとのExcelをZIPにまとめています。iPhoneでは「ファイルに保存」後、ZIPをタップすると開けます。</p>' : ""}
      ${item.failures.length ? `<p role="alert" class="note" style="color:var(--bad)">作成できなかった曲（${item.failures.length}曲）</p>${item.failures.map(x=>`<p class="note" style="white-space:pre-wrap;overflow-wrap:anywhere">${h(x)}</p>`).join("")}` : ""}
      ${originalExcelRepairHTML(item.missingExcelIds)}
    </div>`;
    document.body.appendChild(overlay); return;
  }

  if (U.menu && U.menu.kind === "organize" && !VIEW()) {
    overlay = document.createElement("div"); overlay.className = "mask organize-mask";
    overlay.draftMenu = U.menu;
    overlay.innerHTML = organizeSheetHTML(U.menu);
    document.body.appendChild(overlay);
    focusSheetTextInput(overlay, "#org-name"); return;
  }

  if (U.menu && U.menu.kind === "show-delivery" && !VIEW()) {
    const sw = S.shows.find(sw => sw.id === U.menu.id);
    if (!sw) { U.menu = null; return; }
    const auto = S.groups.find(g => g.id === autoShowGroupId(sw));
    const option = (id, label) => `<button class="show-delivery-option" data-act="set-show-delivery" data-id="${h(sw.id)}" data-group="${h(id)}" aria-pressed="${(sw.deliveryMode === "song" ? "__songs__" : sw.deliveryGroupId || "") === id}">${h(label)}${(sw.deliveryMode === "song" ? "__songs__" : sw.deliveryGroupId || "") === id ? ' <span aria-hidden="true">✓</span>' : ""}</button>`;
    overlay = document.createElement("div"); overlay.className = "mask";
    overlay.innerHTML = `<button class="sp" data-act="closemenu" aria-label="閉じる"></button><div class="sheet" role="dialog" aria-modal="true" aria-label="公演の配信先">
      <div class="row"><b class="grow">配信先</b><button class="chip" data-act="closemenu">閉じる</button></div>
      <p class="note">${h(sw.name)}</p>
      ${option("", "自動（" + (auto ? groupDisplayName(auto) : "曲ごとのグループ") + "）")}
      ${option("__songs__", "曲ごとに配信先を分ける（ハロコンなど）")}
      ${liveGroups({choices:true}).map(g => option(g.id, g.name)).join("")}
    </div>`;
    document.body.appendChild(overlay); return;
  }

  if (U.menu && U.menu.kind === "sched") {
    overlay = document.createElement("div");
    overlay.className = "mask";
    overlay.innerHTML = `<button class="sp" data-act="closemenu"></button><div class="sheet">
      <div class="row" style="margin-bottom:8px"><span class="grow" style="font-size:13px;font-weight:700">予定表を貼る</span>
        <button class="chip sm" data-act="closemenu">閉じる</button></div>
      <textarea class="field" id="schedtx" rows="10" style="resize:none;line-height:1.6"
        placeholder="8/19＠高輪スタジオ&#10;11:00~12:30 斉藤&#10;12:45~14:15 筒井&#10;（休憩）&#10;14:45~16:15 米村"></textarea>
      <button class="primary" data-act="schedgo" style="margin-top:10px">この内容で組む</button>
    </div>`;
    document.body.appendChild(overlay);
    setTimeout(() => { const e2 = document.getElementById("schedtx"); if (e2) e2.focus(); }, 30);
    return;
  }

  if (U.menu && U.menu.kind === "pedit") {
    const s2 = S.plan.slots.find((x) => x.id === U.menu.id) || {};
    overlay = document.createElement("div");
    overlay.className = "mask";
    overlay.innerHTML = `<button class="sp" data-act="closemenu"></button><div class="sheet">
      <div class="row" style="margin-bottom:12px"><span class="grow trunc" style="font-size:13px">${h(s2.name || "")}</span>
      <button data-act="closemenu" style="width:36px;height:36px;border-radius:10px;background:var(--panel2);font-size:17px">✕</button></div>
      <div style="text-align:center;font-size:40px;font-weight:700;line-height:1;margin-bottom:14px">${s2.min}<span style="font-size:13px;font-weight:400;color:var(--dim)">分</span></div>
      <div class="row" style="margin-bottom:10px">
        ${[-15, -5, -1, 1, 5, 15].map((v) => `<button class="chip grow" data-act="pset" data-id="${v}">${v > 0 ? "＋" + v : v}</button>`).join("")}
      </div>
      <div class="row" style="margin-bottom:10px">
        <input class="field grow" id="pnamev" value="${h(s2.name || "")}">
        <input class="field" id="pminv" type="number" inputmode="numeric" value="${s2.min}" style="width:74px">
        <button class="chip sm" data-act="psetv">決定</button>
      </div>
      <div class="row" style="margin-bottom:10px">
        <span style="font-size:12px;color:var(--dim)">開始</span>
        <input class="field grow" id="patv" type="time" value="${s2.at != null ? min2hm(s2.at) : ""}">
        <button class="chip sm" data-act="psetat">この時刻にする</button>
      </div>
      <div class="note" style="font-size:11px;color:var(--dim);line-height:1.6;margin-bottom:10px">
        この枠だけを動かします。前後の枠は動きません。
      </div>
      <button class="ghost" data-act="pdel" style="color:var(--bad)">この枠を消す</button>
    </div>`;
    document.body.appendChild(overlay);
    return;
  }

  if (U.menu && U.menu.kind === "gmenu") {
    const g = group(U.menu.id) || {};
    const B2 = (a, t2, st) => `<button class="ghost" data-act="${a}" data-id="${g.id}" style="text-align:left;margin-bottom:8px;${st || ""}">${t2}</button>`;
    overlay = document.createElement("div");
    overlay.className = "mask";
    overlay.innerHTML = `<button class="sp" data-act="closemenu"></button><div class="sheet">
      <div class="row" style="margin-bottom:12px"><span class="grow trunc" style="font-size:13px">${h(g.name || "")}</span>
      <button data-act="closemenu" style="width:36px;height:36px;border-radius:10px;background:var(--panel2);font-size:17px">✕</button></div>
      ${B2("renamegroup", "名前を変える")}
      ${g.nopub ? `<div style="font-size:12px;color:var(--dim);padding:6px 2px">このグループは配信されません</div>`
        : g.gistId ? `
        ${B2("connectlink", "接続リンクを作る", "background:var(--accent);color:#0A0A0A;font-weight:700")}
        ${B2("pvnow", "メンバーの見え方を確認")}
        ${B2("publication-inspect", "配信状況を確認（送信なし）")}
        <div class="row" style="margin:10px 0 6px">
          <span style="font-size:11px;color:var(--dim);width:52px">合言葉</span>
          <input class="field grow" id="key-${g.id}" placeholder="未設定（誰でも開けます）" value="${h(g.key || "")}">
          <button class="chip sm" data-act="setkey" data-id="${g.id}">保存</button>
        </div>
        <div style="font-size:11px;color:${g.key ? "var(--good)" : "var(--bad)"};margin-bottom:8px">${g.key ? "合言葉を入れないと開けません" : "リンクを知っていれば誰でも開けます"}</div>`
        : (S.ghToken ? B2("ghstart", "自動公開を始める", "background:var(--accent);color:#0A0A0A;font-weight:700")
                     : `<div style="font-size:12px;color:var(--dim);padding:6px 2px">先にGitHubのトークンを入れてください。</div>`)}
      ${B2("nopubtoggle", g.nopub ? "配信するようにする" : "配信しないようにする", "color:var(--dim)")}
      ${S.groups.length > 1 ? B2("gdel", "このグループを消す", "color:var(--bad)") : ""}
    </div>`;
    document.body.appendChild(overlay);
    return;
  }

  if (U.menu && U.menu.kind === "trash") {
    const kindName = { song: "曲", show: "公演", rec: "レコーディングの曲" };
    overlay = document.createElement("div");
    overlay.className = "mask";
    overlay.innerHTML = `<button class="sp" data-act="closemenu"></button><div class="sheet">
      <div class="row" style="margin-bottom:12px"><span class="grow" style="font-size:13px">ゴミ箱</span>
      <button data-act="closemenu" style="width:36px;height:36px;border-radius:10px;background:var(--panel2);font-size:17px">✕</button></div>
      <div class="sec">
        ${(S.trash || []).map((t) => {
          const days = Math.max(0, TRASH_DAYS - Math.floor((Date.now() - t.at) / 86400000));
          return `<div class="row card" style="margin-bottom:8px;padding:10px 12px">
            <div class="grow" style="min-width:0">
              <div class="trunc">${h(t.label || "（名前なし）")}</div>
              <div style="font-size:11px;color:var(--dim)">${kindName[t.kind] || ""}　${new Date(t.at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}　原本保持</div>
            </div>
            <button class="chip sm" data-act="trashback" data-id="${t.id}" style="background:var(--accent);color:#0A0A0A">戻す</button>
            <button data-act="trashdrop" data-id="${t.id}" style="padding:4px 6px;color:var(--bad)">✕</button>
          </div>`;
        }).join("") || `<p class="note">ゴミ箱は空です</p>`}
      </div></div>`;
    document.body.appendChild(overlay);
    return;
  }

  if (U.menu && U.menu.kind === "rlist") {
    overlay = document.createElement("div");
    overlay.className = "mask";
    overlay.innerHTML = `<button class="sp" data-act="closemenu"></button><div class="sheet">
      <div class="row" style="margin-bottom:12px"><span class="grow" style="font-size:13px">曲</span>
      <button data-act="closemenu" style="width:36px;height:36px;border-radius:10px;background:var(--panel2);font-size:17px">✕</button></div>
      <div class="sec">
        ${S.rsongs.map((x) => `<div class="row card" style="margin-bottom:8px;padding:10px 12px;${x.id === S.rsongId ? "outline:1px solid var(--accent)" : ""}">
          <button class="grow trunc" style="text-align:left" data-act="ruse" data-id="${x.id}">${h(x.title)}</button>
          <button data-act="rdel" data-id="${x.id}" style="padding:4px 6px;color:var(--bad)">✕</button>
        </div>`).join("") || `<p class="note">曲がありません</p>`}
        <button class="primary" data-act="rpick">歌割り・歌詞ファイルを読み込む（Word/PDF/Excel）</button>
      </div></div>`;
    document.body.appendChild(overlay);
    return;
  }

  if (U.menu && U.menu.kind === "rbar") {
    const so = recSong();
    const l = so ? so.lines[U.menu.i] : null;
    const segments = so ? recordingBarRows(so)[U.menu.i] || [] : [];
    const selected = segments[U.menu.segment ?? 0];
    const cur = selected?.number ?? "";
    const vt = (l || {}).vt || "";
    const hdr = (t) => `<div style="font-size:10px;color:var(--dim);margin:14px 0 6px">${t}</div>`;
    const secs = paletteSec();
    const tags = paletteTag();
    const edSec = U.wordEdit === "sec", edTag = U.wordEdit === "tag";
    const hdr2 = (t, kind, hidden) => `<div class="row" style="margin:14px 0 6px">
      <span class="grow" style="font-size:10px;color:var(--dim)">${t}</span>
      ${hidden.length && U.wordEdit === kind ? `<button data-act="rwordback" data-id="${kind}"
        style="font-size:11px;color:var(--dim);padding:2px 6px">消したのを戻す</button>` : ""}
      <button data-act="rwordedit" data-id="${kind}"
        style="font-size:11px;padding:2px 6px;color:${U.wordEdit === kind ? "var(--accent)" : "var(--dim)"}">${
        U.wordEdit === kind ? "おわり" : "整理"}</button>
    </div>`;
    overlay = document.createElement("div");
    overlay.className = "mask";
    overlay.innerHTML = `<button class="sp" data-act="closemenu"></button><div class="sheet">
      <div class="row" style="margin-bottom:4px">
        <span class="grow trunc" style="font-size:13px">${h(selected?.text ?? l?.t ?? "")}</span>
        <button data-act="closemenu" style="width:36px;height:36px;border-radius:10px;background:var(--panel2);font-size:17px">✕</button>
      </div>

      ${l?.t ? `<button class="chip" data-act="lyric-breaks" data-i="${U.menu.i}">歌詞の改行</button>` : ""}
      ${hdr2("区切り", "sec", S.secHide || [])}
      <div class="chips">
        ${secs.map((x) => `<button class="chip sm" data-act="${edSec ? "rworddel" : "rsecq"}" data-id="${edSec ? "sec|" : ""}${h(x)}"
          style="${edSec ? "color:var(--bad);border:1px solid var(--bad)"
            : selected?.sec === x ? "background:var(--accent);color:#0A0A0A;font-weight:700" : ""}">${h(x)}${edSec ? " ✕" : ""}</button>`).join("")}
        ${edSec ? "" : `<button class="chip sm" data-act="rsecfree" style="color:var(--dim)">その他…</button>`}
        ${!edSec && selected?.sec ? `<button class="chip sm" data-act="rsecq" data-id="" style="color:var(--dim)">外す</button>` : ""}
      </div>
      ${edSec ? `<div style="font-size:10px;color:var(--dim);margin-top:6px">押すと選べる一覧から消えます。行に付いている区切りは消えません</div>` : ""}

      ${hdr(`想定　<b style="color:var(--text)">${U.vtN === "sec" ? "この区切り全部" : "ここから " + Number(U.vtN || 1) + "行"}</b> に付ける`)}
      <div class="row" style="margin-bottom:8px">
        ${[{ v: 1, t: "1行" }, { v: 2, t: "2行" }, { v: 3, t: "3行" }, { v: 4, t: "4行" }, { v: "sec", t: "区切り" }]
          .map((x) => `<button class="chip sm grow" data-act="rvtn" data-id="${x.v}"
            style="${String(U.vtN || 1) === String(x.v) ? "background:var(--panel2);color:var(--text);font-weight:700;border:1px solid var(--accent)" : "color:var(--dim)"}">${x.t}</button>`).join("")}
      </div>
      <div class="chips">
        ${VTDEF.map((x) => `<button class="chip sm" data-act="rvt" data-id="${h(x.id)}"
          style="${vt === x.id ? `background:${x.c};color:#0A0A0A;font-weight:700` : `color:${x.c};border:1px solid ${x.c}`}">${h(x.id)}</button>`).join("")}
        ${vt ? `<button class="chip sm" data-act="rvt" data-id="" style="color:var(--dim)">外す</button>` : ""}
      </div>

      ${hdr("小節")}
      ${segments.length > 1 ? `<div class="chips" style="margin-bottom:8px">${segments.map(segment => `<button class="chip sm" data-act="rbar" data-i="${U.menu.i}" data-segment="${segment.index}" aria-pressed="${segment === selected}" style="${segment === selected ? "background:var(--accent);color:#0A0A0A" : ""}">${segment.index + 1}行目 · ${segment.number ?? "—"}</button>`).join("")}</div>` : ""}
      <div class="row" style="margin-bottom:8px">
        <button class="chip" data-act="rbarset" data-id="-4">−4</button>
        <button class="chip" data-act="rbarset" data-id="-1">−1</button>
        <button class="grow" data-act="rbarnum"
          style="text-align:center;font-size:${cur === "" ? 17 : 30}px;font-weight:800;line-height:1.1;padding:8px 0;border-radius:10px;background:var(--panel2)">${cur === "" ? "番号を付ける" : cur}</button>
        <button class="chip" data-act="rbarset" data-id="1">＋1</button>
        <button class="chip" data-act="rbarset" data-id="4">＋4</button>
      </div>
      <div class="row">
        <span style="font-size:11px;color:var(--dim);width:64px">1行の長さ</span>
        ${[1, 2, 4, 8].map((b) => `<button class="chip sm grow" data-act="rlen" data-id="${b}"
          style="${selected?.bars === b ? "background:var(--accent);color:#0A0A0A" : ""}">${b}</button>`).join("")}
      </div>
      <div style="font-size:10px;color:var(--dim);margin-top:6px">${l?.add ? "長さはこの追加行だけに適用" : "この行から下にも適用"}</div>

      <button class="chip" data-act="rskip" style="width:100%;margin-top:14px;${
        (l || {}).skip ? "background:var(--dim);color:#0A0A0A;font-weight:700" : ""}">${
        (l || {}).skip ? "コピー扱い（録りません）" : "コピーで済ませる"}</button>

      ${hdr2("表記（歌メロに足すもの）", "tag", S.tagHide || [])}
      <div class="chips">
        ${tags.map((x) => `<button class="chip sm" data-act="${edTag ? "rworddel" : "rtagq"}" data-id="${edTag ? "tag|" : ""}${h(x)}"
          style="${edTag ? "color:var(--bad);border:1px solid var(--bad)"
            : tagBase((l || {}).tag) === x ? "background:var(--accent);color:#0A0A0A;font-weight:700" : ""}">${h(x)}${edTag ? " ✕" : ""}</button>`).join("")}
        ${edTag ? "" : `<button class="chip sm" data-act="rtagfree" style="color:var(--dim)">その他…</button>`}
      </div>

      <button class="ghost" data-act="rmore" style="margin-top:12px;color:var(--dim);font-size:12px">${U.rmore ? "▲ とじる" : "▼ そのほか"}</button>
      ${U.rmore ? `
        ${hdr("下に行を足す")}
        <div class="chips">
          ${["フェイク", "ガヤ", "コーラス", "掛け声"].map((x) => `<button class="chip sm" data-act="raddline" data-id="${x}">${x}</button>`).join("")}
          <button class="chip sm" data-act="raddfree" style="color:var(--dim)">自由に…</button>
        </div>

        ${hdr("イントロ（歌い出しまでの長さ）")}
        <div class="row">
          <button class="chip sm" data-act="rintro" data-id="-4">−4</button>
          <button class="chip sm" data-act="rintro" data-id="-1">−1</button>
          <span class="grow" style="text-align:center;font-size:13px;font-weight:600">${Number((so || {}).intro || 0)}小節</span>
          <button class="chip sm" data-act="rintro" data-id="1">＋1</button>
          <button class="chip sm" data-act="rintro" data-id="4">＋4</button>
        </div>

        ${selected?.at != null ? `<div class="row" style="margin-top:16px">
          <button class="chip sm grow" data-act="rbarclear" style="color:var(--dim)">小節の手直しを取り消す</button>
        </div>` : ""}
        <button class="ghost" data-act="rdelline" style="margin-top:10px;color:var(--bad)">この行を消す</button>
      ` : ""}
    </div>`;
    document.body.appendChild(overlay);
    return;
  }

  if (U.menu && U.menu.kind === "block") {
    const so = S.songs.find((x) => x.id === U.menu.id);
    const b = U.menu.b;
    const cur7 = so ? blockParts(so, b) : [];
    const ab3 = absentIds();
    overlay = document.createElement("div");
    overlay.className = "mask";
    overlay.innerHTML = `<button class="sp" data-act="closemenu"></button><div class="sheet">
      <div class="row" style="margin-bottom:10px"><span class="grow trunc" style="font-size:13px">${h(songName(so))}</span>
      <button data-act="closemenu" style="width:36px;height:36px;border-radius:10px;background:var(--panel2);font-size:17px">✕</button></div>
      <div class="sec"><h4>ブロック ${h(b)} は誰ですか</h4>
        <div class="chips"><button class="chip sm" data-act="setblock-all" aria-pressed="${assignmentIsAll(so,'blocks',b)}" style="${assignmentIsAll(so,'blocks',b) ? 'background:var(--accent);color:#0A0A0A' : ''}">全</button>${assignmentMembers(so).map((m) => `<button class="chip sm" data-act="setblock" data-id="${m.id}" aria-pressed="${m.assignmentIds.some(id=>cur7.includes(id))}"
          style="${m.assignmentIds.some(id=>cur7.includes(id)) ? "background:var(--accent);color:#0A0A0A" : m.assignmentIds.some(id=>ab3.includes(id)) ? "color:var(--bad);opacity:.5" : ""}">${h(compactMemberLabel(m.name))}</button>`).join("")}</div>
      </div></div>`;
    document.body.appendChild(overlay);
    return;
  }

  if (U.menu && U.menu.kind === "assign") {
    const so = S.songs.find((x) => x.id === U.menu.id);
    const l = so ? so.lines[U.menu.i] : null;
    const cur5 = so ? partsOf(so, U.menu.i) : [];
    const ab2 = absentIds();
    overlay = document.createElement("div");
    overlay.className = "mask";
    overlay.innerHTML = `<button class="sp" data-act="closemenu"></button><div class="sheet">
      <div class="row" style="margin-bottom:10px"><span class="grow trunc" style="font-size:13px">${h((U.menu.idx || [U.menu.i]).map((x) => (so.lines[x] || {}).t).join(" / "))}</span>
      <button data-act="closemenu" style="width:36px;height:36px;border-radius:10px;background:var(--panel2);font-size:17px">✕</button></div>
      <div class="sec"><h4>${h((l && l.label) || "続き")}${(U.menu.idx || []).length > 1 ? `（${U.menu.idx.length}行まとめて）` : ""}</h4>
        <div class="chips"><button class="chip sm" data-act="setassign-all" aria-pressed="${assignmentIsAll(so,'lines',U.menu.i)}" style="${assignmentIsAll(so,'lines',U.menu.i) ? 'background:var(--accent);color:#0A0A0A' : ''}">全</button>${assignmentMembers(so).map((m) => `<button class="chip sm" data-act="setassign" data-id="${m.id}" aria-pressed="${m.assignmentIds.some(id=>cur5.includes(id))}"
          style="${m.assignmentIds.some(id=>cur5.includes(id)) ? "background:var(--accent);color:#0A0A0A" : m.assignmentIds.some(id=>ab2.includes(id)) ? "color:var(--bad);opacity:.5" : ""}">${h(compactMemberLabel(m.name))}</button>`).join("")}</div>
      </div>
      ${subOf(so.id, U.menu.i) ? `<button class="ghost" data-act="unassign" style="color:var(--dim)">元の歌割に戻す</button>` : ""}
      </div>`;
    document.body.appendChild(overlay);
    return;
  }

  if (U.menu) {
    const many = U.menu.ids && U.menu.ids.length;
    const x = S.songs.find((y) => y.id === (many ? U.menu.ids[0] : U.menu.id));
    const B = (act, label, col) => `<button class="organize-action" data-act="${act}" ${col ? `style="color:${col}"` : ""}>${label}</button>`;
    const inner = U.menu.kind === "group"
      ? `<div class="sec"><h4>どのグループにしますか</h4>
          ${liveGroups({choices:true}).map((g) => `<button class="ghost" data-act="m-setgroup" data-id="${g.id}"
            style="text-align:left;margin-bottom:8px;${!many && x && songDeliveryGroupId(x) === g.id ? "background:var(--accent);color:#0A0A0A" : ""}">${h(groupDisplayName(g))}</button>`).join("")}
          <button class="ghost" data-act="m-setgroup" data-id="" style="text-align:left;color:var(--dim);${!many && x && !songDeliveryGroupId(x) ? "background:var(--accent);color:#0A0A0A" : ""}">なし（配信しない）</button></div>`
      : `<div class="sec">
          ${many || !x || S.recMode || preview || VIEW() ? "" : B("m-take", "＋ テイクを追加")}
          ${canCopyLive() && copyLiveSongAllowed(x) ? B("copy-send","別の公演にコピー") : ""}
          ${B("m-mark", (many ? "印を付ける／外す" : ((S.songs.find((y) => y.id === U.menu.id) || {}).mark ? "★ 印を外す" : "★ 印を付ける")))}
          ${many ? "" : B("song-rename", "曲名を変更")}
          ${many ? "" : B("lyric-size", "歌詞の表示範囲を変更")}
          ${B("m-pdf", "PDFにする")}
          ${many ? "" : B("m-swap", "歌割を差し替える（記録はそのまま）")}
          ${(() => { const n = S.notes.filter((y) => y.songId === U.menu.id && y.showId === S.showId).length;
            return n ? B("m-chk", `チェックをExcelに書き込む（${n}件）`) : ""; })()}
          ${(() => { const n = S.notes.filter((y) => y.songId === U.menu.id && y.showId === S.showId).length;
            return n ? B("m-clear", `この曲の記録を消す（${n}件）`, "var(--bad)") : ""; })()}
          ${B("m-group", "グループを変える")}
          ${B("m-del", many ? "選択した曲を削除" : "曲を削除", "var(--bad)")}
        </div>`;
    overlay = document.createElement("div");
    overlay.className = "mask";
    overlay.innerHTML = `<button class="sp" data-act="closemenu" aria-label="閉じる"></button><div class="sheet organize-sheet" role="dialog" aria-modal="true" aria-label="曲の操作">
      <div class="row"><b class="grow settings-song-title">${many ? `${U.menu.ids.length}曲` : h(x ? songName(x) : "")}</b>
      <button class="chip" data-act="closemenu">閉じる</button></div>
      ${inner}</div>`;
    document.body.appendChild(overlay);
    return;
  }

  if (U.picker && S.recMode) {
    overlay = document.createElement("div");
    overlay.className = "mask";
    overlay.innerHTML = `<button class="sp" data-act="close"></button><div class="sheet">
      <div class="row" style="margin-bottom:12px"><span class="grow" style="font-size:13px;color:var(--dim)">曲を選ぶ</span>
      <button data-act="close" style="width:36px;height:36px;border-radius:10px;background:var(--panel2);font-size:17px">✕</button></div>

      <div class="sec"><h4>曲</h4>
        ${recordingGroupSelector()}
        ${recordingBrowseControlsHTML()}
        ${recordingBrowseHTML(recordingSelectionSongs(), (x, dates) => `<button class="ghost rec-browse-choice" data-rec-song="${h(x.id)}" data-act="ruse" data-id="${h(x.id)}" style="${x.id === S.rsongId ? "outline:1px solid var(--accent)" : ""}"><span class="settings-song-title">${h(x.title)}</span>${recordingBrowseSongMeta(x, dates)}</button>`) || `<p class="note">曲がありません</p>`}
      </div>
      <div class="sec">${recordingPlanEntryHTML()}</div>
      ${VIEW() && unreadSongs().length ? `<div class="sec">
        <button class="ghost" data-act="readall" style="text-align:left;color:var(--accent)">未読 ${unreadSongs().length}曲 をすべて既読にする</button>
      </div>` : ""}
      ${S.members.length && !S.recMode ? `<div class="sec"><h4>注目するメンバー</h4><div class="chips">
        <button class="chip sm" data-act="focus" data-id="" style="${!U.focus ? "background:var(--accent);color:#0A0A0A" : ""}">なし</button>
        ${focusList().map((m) => `<button class="chip sm" data-act="focus" data-id="${m.id}"
            style="${U.focus === m.id ? "background:#4C9BFF;color:#0A0A0A" : ""}">${h(compactMemberLabel(m.name))}</button>`).join("")}
      </div></div>` : ""}
    </div>`;
    document.body.appendChild(overlay);
    return;
  }

  if (U.picker === "songs") {
    overlay = document.createElement("div");
    overlay.className = "mask";
    const choices = SONGS().map((so,i) => `<button class="ghost" data-act="jump" data-i="${i}" aria-current="${i === U.songIdx}" style="text-align:left;margin-bottom:6px">${i+1}. ${h(songName(so))}</button>`).join("");
    overlay.innerHTML = `<button class="sp" data-act="close" aria-label="閉じる"></button><div class="sheet"><div class="row"><b class="grow">曲を選ぶ</b><button class="chip sm" data-act="cancel">閉じる</button></div><div class="sec">${choices || "曲がありません"}</div><button class="chip sm" data-act="picker">公演・その他の設定</button></div>`;
    document.body.appendChild(overlay);
    return;
  }
  if (U.picker) {
    const pickerNotes=NOTES(),pickerUnread=new Set(unreadSongs(pickerNotes).map(so=>so.id));
    const gfil = !VIEW() && (liveGroups().length > 1 || !!U.showFilter || liveGroups().some(privateDeliveryGroup)) ? `<div class="chips" style="margin-bottom:8px">
        <button class="chip sm" data-act="showfilter" data-id="" style="${!U.showFilter ? "background:var(--accent);color:#0A0A0A" : ""}">全公演を表示</button>
        ${liveArtistFilterButtons()}
      </div>` : "";
    const shows = groupedPerformanceHTML(showsFor(), (sw) => `<button class="ghost performance-show-choice" data-act="jumpshow" data-id="${sw.id}"
        style="${sw.id === S.showId ? "background:var(--accent);color:#0A0A0A" : ""}">${h(sw.name)}</button>`);
    const list = SONGS().map((x, i) => {
      const gn = (S.groups.find((g) => g.id === x.groupId) || {}).name || "";
      const cnt = pickerNotes.filter((n) => n.songId === x.id && n.showId === S.showId).length;
      return `<button class="ghost" data-act="jump" data-i="${i}"
        style="text-align:left;margin-bottom:6px;${i === U.songIdx ? "background:var(--accent);color:#0A0A0A" : ""}">
        <span style="opacity:.6">${i + 1}.</span> ${pickerUnread.has(x.id) ? `<b class="newmk">新</b>` : ""}${h(songName(x))}
        <span style="font-size:11px;opacity:.7">　${h(gn)}${cnt ? " ・ " + cnt + "件" : ""}</span></button>`;
    }).join("") || `<p class="note">曲がありません</p>`;
    overlay = document.createElement("div");
    overlay.className = "mask";
    overlay.innerHTML = `<button class="sp" data-act="close"></button><div class="sheet">
      <div class="row" style="margin-bottom:12px"><span class="grow" style="font-size:11px;color:var(--dim)">公演と曲を選ぶ</span>
      <button data-act="cancel" style="width:36px;height:36px;border-radius:10px;background:var(--panel2);font-size:17px">✕</button></div>
      ${(changedCount() || needCount()) ? `<div class="sec">
        <button class="ghost" data-act="goabsent" style="text-align:left">
          歌割の変更 ${changedCount()}件${needCount() ? `　<span style="color:var(--bad)">未決 ${needCount()}</span>` : ""}</button>
      </div>` : ""}
      <div class="sec"><h4>公演</h4>${gfil}<div class="performance-folders">
${shows}</div>
        ${VIEW() ? "" : `<button class="ghost" data-act="dupshow" style="margin-top:8px">今のセットリストを複製して新しい公演にする</button>`}

      </div>
      <div class="sec"><h4>曲</h4>
        ${canCopyLive() ? '<button class="ghost copy-browse" data-act="copy-browse">＋ 他の公演から曲を追加</button>' : ""}${list}
        ${song() && !VIEW() ? `<button class="ghost" data-act="dupsong" data-id="${song().id}" style="margin-top:8px">
          ＋ テイクを追加（テイク${nextTake(song())}）</button>
  ` : ""}
      </div>
      ${VIEW() && pickerUnread.size ? `<div class="sec">
        <button class="ghost" data-act="readall" style="text-align:left;color:var(--accent)">未読 ${pickerUnread.size}曲 をすべて既読にする</button>
      </div>` : ""}
      ${S.members.length && !S.recMode ? `<div class="sec"><h4>注目するメンバー</h4><div class="chips">
        <button class="chip sm" data-act="focus" data-id="" style="${!U.focus ? "background:var(--accent);color:#0A0A0A" : ""}">なし</button>
        ${focusList().map((m) => `<button class="chip sm" data-act="focus" data-id="${m.id}"
            style="${U.focus === m.id ? "background:#4C9BFF;color:#0A0A0A" : ""}">${h(compactMemberLabel(m.name))}</button>`).join("")}
      </div></div>` : ""}
      </div>`;
    document.body.appendChild(overlay);
    return;
  }

  if (!U.sheet) return;
  const s = song(); if (!s) return;
  const l = s.lines[U.sheet.lineIdx];
  const chars = Array.from(l.t);
  const sh = U.sheet;

  // まとめて選んだ時は、その範囲の行を全部出す
  const rl0 = sh.lineIdx, rl1 = sh.lineEnd != null ? sh.lineEnd : sh.lineIdx;
  const rangeLine = sh.rangeLine != null ? sh.rangeLine : rl0;
  const contextText = sh.range
    ? Array.from((s.lines[rangeLine] || {}).t || "").slice(sh.range[0], sh.range[1] + 1).join("")
    : s.lines.slice(rl0, rl1 + 1).map(x => x.t || "").join(" / ");
  if (sh.voice && typeof NoteVoice !== "undefined") { NoteVoice.render(sh, contextText); return; }
  if (!sh.detail) { renderQuickMenu(sh, contextText || gapWhere(s, sh.lineIdx) || "歌詞のない箇所"); return; }
  const lineHtml = (li) => {
    const cs = Array.from(s.lines[li] ? s.lines[li].t : "");
    return cs.map((ch, ci) => {
      const on = sh.range && li === rangeLine && ci >= sh.range[0] && ci <= sh.range[1];
      return `<span data-r="${ci}" data-rl="${li}" style="${on ? "background:color-mix(in srgb,var(--accent) 30%,transparent);border-bottom-color:var(--bad)" : ""}">${ch === " " ? "&nbsp;" : h(ch)}</span>`;
    }).join("");
  };
  const rangeHtml = l.gap
    ? `<span class="rgtx" style="color:var(--dim)">${h(gapWhere(s, sh.lineIdx)) || "歌詞のない箇所"}</span>`
    : rl1 > rl0
    ? Array.from({ length: rl1 - rl0 + 1 }, (_, k) => rl0 + k)
        .filter((li) => s.lines[li] && !s.lines[li].gap)
        .map((li) => `<div class="rgline"><span class="rgn">${rowNo(s, li)}</span><span class="rgtx" data-rl="${li}">${lineHtml(li)}</span></div>`).join("")
    : `<span class="rgtx" data-rl="${rl0}">${lineHtml(rl0)}</span>`;
  const ex = NOTES().filter((n) => n.songId === s.id && n.showId === S.showId && covers(n, sh.lineIdx));

  const inner = `
    <header class="note-sheet-head">
      <div class="note-sheet-title">
        <div>${sh.detail ? '<button class="note-back" data-act="note-detail-back">‹ 指摘に戻る</button>' : '<h2 id="note-sheet-title">指摘</h2>'}<p>${h(labelOf(s, sh.lineIdx) || "続き")} · ${sh.lineEnd ? `${rowNo(s, sh.lineIdx)}〜${rowNo(s, sh.lineEnd)}行目` : `${rowNo(s, sh.lineIdx)}行目`}</p></div>
      </div>
      ${!sh.detail ? `<button class="note-context-preview" data-act="note-detail" data-id="range" aria-label="歌詞の範囲を選ぶ"><span>${h(contextText || gapWhere(s, sh.lineIdx) || "歌詞のない箇所")}</span><i>›</i></button>` : ""}
    </header>
    ${sh.detail ? `<div class="note-details-content">
      <section class="note-range"><h3>歌詞の範囲</h3><div class="note-context"><div class="range">${rangeHtml}</div>
        ${sh.range ? '<button class="note-range-reset" data-act="rangeoff">行全体に戻す</button>' : ""}
      </div></section>
    <div class="note-memo">
      <label for="memo">メモ <span>任意</span></label>
      <input class="field" id="memo" enterkeyhint="done" placeholder="語尾が落ちる / 出が半拍遅い など" value="${h(sh.memo)}">
    </div>
    <details class="note-pitch"${sh.pitchOpen || sh.rec || sh.seq.length ? " open" : ""}>
      <summary>正しい音を残す</summary>
      <div class="note-pitch-body">
      <p class="note-pitch-help">録音を押してから鍵盤を弾くと、音を指摘に残せます。</p>
      <div class="row" style="margin-bottom:8px">
        <button class="chip sm" id="recbtn" data-act="rec"
          style="${sh.rec ? "background:var(--bad);color:#0A0A0A;border-color:var(--bad)" : ""}">${sh.rec ? "● 録音中" : "● 録音"}</button>
        <span class="grow" id="seqtxt" style="font-size:15px;font-weight:600;color:var(--accent)">${h(pitchLabel(sh.seq))}</span>
        <button class="chip sm" id="seqplay" data-act="playseq" aria-label="正しい音を再生" style="${sh.seq.length ? "" : "display:none"}">▶</button>
        <button class="chip sm" id="seqclr" data-act="clearseq" style="color:var(--dim);${sh.seq.length ? "" : "display:none"}">消す</button>
      </div>
      ${pianoHTML(sh.rec ? sh.seq[sh.seq.length - 1] : null)}
      </div>
    </details>
    ${ex.length ? `<div class="sec"><h4>この行の記録</h4>${ex.map((n) => `
      <div class="row" style="background:var(--panel2);border-radius:10px;padding:8px 10px;margin-bottom:6px;font-size:13px">
        <span class="grow trunc">${n.from != null ? `<span style="color:var(--dim)">「${h(chars.slice(n.from, n.to + 1).join(""))}」</span> ` : ""}${h(names(n.memberIds) || "—")} ${h(n.tags.map(tagName).join("/"))}${n.pitch ? " " + h(pitchLabel(n.pitch)) : ""}${n.memo ? " " + h(n.memo) : ""}</span>
        ${n.pitch ? `<button data-act="playnote" data-id="${n.id}" style="color:var(--accent);padding:0 6px">▶</button>` : ""}
        ${n.at != null && !n.ro ? `<button data-act="playfrom" data-id="${n.id}" style="color:var(--good);padding:0 6px">🔊 ${mmss(n.at)}</button>` : ""}
        ${n.hand ? handHTML(n) : ""}
        ${n.ro ? `<span style="color:var(--dim);font-size:11px">配信</span>`
               : `<button data-act="delnote" data-id="${n.id}" style="color:var(--bad);padding:0 4px">✕</button>`}
      </div>`).join("")}</div>` : ""}
    </div>` : ""}
    <footer class="note-sheet-foot">
      <button class="note-voice-open" data-act="note-voice">音声</button>
      ${!sh.detail ? `<button class="note-tools" data-act="note-detail" data-id="memo"><span>メモ・音・記録${sh.memo || sh.seq.length ? " · 入力あり" : ""}</span><i aria-hidden="true">›</i></button>` : ""}
      <button class="note-close" data-act="cancel" aria-label="指摘画面を閉じる"><span aria-hidden="true">×</span>閉じる</button>
    </footer>`;

  overlay = document.createElement("div");
  overlay.className = "mask";
  overlay.innerHTML = `<button class="sp" data-act="close" aria-label="指摘画面を閉じる"></button><div class="sheet note-sheet${sh.detail ? " note-detail-view" : ""}" role="dialog" aria-modal="true" aria-label="${sh.detail ? "歌詞・メモ・音" : "指摘"}">${inner}</div>`;
  document.body.appendChild(overlay);
  const pitchPanel = overlay.querySelector(".note-pitch");
  if (pitchPanel) pitchPanel.addEventListener("toggle", () => { if (U.sheet === sh) sh.pitchOpen = pitchPanel.open; });
  showPianoAtC4(overlay);
}

/* ---- summary ---- */
const lyricOf = (n) => {
  const so = S.songs.find((x) => x.id === n.songId);
  if (!so) return "";
  const end = n.from == null && Number.isInteger(n.lineEnd) ? Math.max(n.lineIdx, n.lineEnd) : n.lineIdx;
  return (so.lines.slice(n.lineIdx, end + 1).find(line => !line.cut) || {}).t || "";
};
const partOf = (n) => (n.from != null ? Array.from(lyricOf(n)).slice(n.from, n.to + 1).join("") : "");
const songTitle = (n) => { const so = S.songs.find((x) => x.id === n.songId); return so ? songName(so) : "?"; };


// A member chooses a performance, not each stored working copy of it. Keep
// every source record, but resolve equal folder/name copies to the sender's
// current version, otherwise the newest copy. Never combine different folders.
function memberPerformanceGroups(list) {
  const groups = new Map();
  for (const sw of list) {
    const name = String(sw.name || "").normalize("NFKC").trim();
    const key = name ? JSON.stringify(["performance", sw.folder || "", name]) : JSON.stringify(["id", sw.id]);
    let row = groups.get(key);
    if (!row) { row = {show:sw, ids:[]}; groups.set(key, row); }
    row.ids.push(sw.id);
    if (sw.id === S.memberSourceFocusShow || row.show.id !== S.memberSourceFocusShow && Number(sw.ts || 0) > Number(row.show.ts || 0)) row.show = sw;
  }
  return [...groups.values()];
}
// Only this recipient's published notes count. Personal notes, recorder offsets,
// the editor's selection and the time of a fetch are not feedback chronology.
function memberFeedbackOrder(shows) {
  if (shows.length < 2) return shows;
  const visible = new Set(shows.map(sw => sw.id));
  const songs = new Map();
  for (const so of S.songs) {
    if (visible.has(so.showId) && (!S.groupId || !so.groupId || so.groupId === S.groupId)) songs.set(so.id,so);
  }
  const last = new Map();
  // Legacy packets already append new marks. Resolve song IDs after receipt;
  // indices in the publication no longer identify songs in earlier snapshots.
  const notes = S.pubNotes || [];
  for (let i = notes.length - 1; i >= 0; --i) {
    const n = notes[i], so = songs.get(n.songId);
    if (!so || last.has(so.showId) || n.showId !== so.showId) continue;
    if (!Number.isInteger(n.lineIdx) || !so.lines?.[n.lineIdx]) continue;
    const end = n.from == null && Number.isInteger(n.lineEnd) ? Math.max(n.lineIdx,n.lineEnd) : n.lineIdx;
    if (so.lines.slice(n.lineIdx,end+1).some(l => !l.cut)) last.set(so.showId,i);
  }
  const now = Date.now();
  return shows.map(sw => ({sw,rank:last.get(sw.id) ?? -1,day:memberAssignmentEndDay(sw,now) ?? -Infinity}))
    .sort((a,b) => b.rank - a.rank || b.day - a.day).map(row => row.sw);
}
function memberAvailableShows() {
  return showsNewestFirst().filter(sw => !sw.hidden && S.songs.some(so => so.showId === sw.id
    && (!S.groupId || !so.groupId || so.groupId === S.groupId)));
}
function memberPerformanceVersion(id = S.showId) {
  return memberPerformanceGroups(memberAvailableShows()).find(row => row.ids.includes(id))?.show || null;
}
function normalizeMemberPerformanceSelection() {
  if (!VIEW()) return false;
  const current = memberPerformanceVersion() || (!U.allShows && latestPerformance(S.groupId));
  if (!current || current.id === S.showId) return false;
  S.showId = current.id; U.songIdx = 0;
  return true;
}
function summaryShows() {
  if (VIEW()) return memberFeedbackOrder(memberPerformanceGroups(memberAvailableShows()).map(row => row.show));
  return showsNewestFirst().filter(sw => !sw.hidden && (
    S.songs.some(so => so.showId === sw.id && (!S.groupId || !so.groupId || songDeliveryGroupId(so) === S.groupId))
    || sw.recoverySource !== "original-workbooks" && !S.songs.some(so => so.showId === sw.id) && (!S.groupId || showGroupIds(sw).includes(S.groupId) || sw.deliveryMode === "song" && sw.groupId === S.groupId)));
}
function summaryShowPicker() {
  if (S.recMode) return "";
  const list = summaryShows();
  const viewer = typeof VIEW === "function" && VIEW();
  const all = `<option value="" ${U.allShows ? "selected" : ""}>全公演をまとめる</option>`;
  return `<label class="summary-show-picker"><span>公演・日付</span><select id="summary-show" aria-label="公演・日付">
    ${viewer ? "" : all}
    ${performanceFolderGroups(list, false, typeof VIEW === "function" && !VIEW() ? S.groupId || "" : null).map(([name, shows]) => `<optgroup label="${h(name || "フォルダなし")}">${shows.map(sw => `<option value="${h(sw.id)}" ${!U.allShows && sw.id === S.showId ? "selected" : ""}>${h(sw.name)}</option>`).join("")}</optgroup>`).join("")}
    ${viewer ? all : ""}
  </select></label>`;
}
function selectSummaryShow(id) {
  if (S.recMode || (id && !summaryShows().some(sw => sw.id === id))) return;
  U.allShows = !id;
  if (VIEW()) U.memberShowChosen = true;
  if (id) { S.showId = id; if (!VIEW()) syncShowGroup(); rememberViewSelection(); }
  U.songIdx = 0;
  save(); render();
}

// Member preferences stay on this device, separately from published/replaced data.
function viewerMemberName(value) {
  return compactMemberLabel(value).normalize('NFKC').replace(/﨑/g,'崎').replace(/\s/g,'');
}
function viewerMembers(current=typeof song==='function'?song():null) {
  const songs=(S.songs||[]).filter(so=>so.showId===(current?.showId||S.showId));
  const sourceGroup=(S.groups||[]).find(g=>g.id===current?.groupId);
  const contexts=[sourceGroup?.name,(group()||{}).name,S.srcGroup].filter(Boolean);
  // Imported assignment labels are not a roster. Older publications include
  // arbitrary labels in both sourceMemberNames AND registered rosters. For known
  // artists, only their formal members may become selectable people.
  const known=contexts.map(name=>{
    const key=String(name).normalize('NFKC').replace(/\s/g,'');
    if(/^OCHANORMA(?:$|旧資料|10[/／])/.test(key))return ['斉藤','広本','米村','窪田','中山','西﨑','北原','筒井'];
    if(/^ロージークロニクル(?:$|旧資料|REC)/.test(key))return ['橋田','吉田','小野田','村越','植村','松原','島川','上村','相馬'];
    return null;
  }).find(Boolean);
  const roster=known||contexts.map(name=>(S.rosters||{})[name]).find(list=>Array.isArray(list)&&list.length)
    ||(VIEW()&&S.sourceMemberNames?.length?S.sourceMemberNames:null);
  const used=new Set(songs.flatMap(so=>[...(so.roster||[]),...Object.values(so.blocks||{}).flat(),...(so.lines||[]).flatMap(l=>l.parts||[])]));
  const role=name=>/^(?:[A-D]|全(?:員)?|ALL|間奏|前奏|後奏|イントロ|アウトロ|煽り|[*＊※・]*(?:回[替代変]わ?り|日替わ?り))$/i.test(viewerMemberName(name));
  const candidates=S.members.filter(m=>m&&!role(m.name));
  const preferred=items=>items.find(m=>used.has(m.id))||items[0];
  const seen=new Set(),out=[];
  if(roster){
    const rosterNames=roster.filter(name=>!role(name));
    const formal=[...new Map(rosterNames.filter(name=>{
      const key=viewerMemberName(name);
      return !(key.length===1&&rosterNames.some(other=>viewerMemberName(other).length>1&&viewerMemberName(other).startsWith(key)));
    }).map(name=>[viewerMemberName(name),name])).entries()];
    for(const [key,name]of formal){
      const exact=candidates.filter(m=>{
        const label=viewerMemberName(m.name);
        return (known && contexts.some(x=>/^ロージークロニクル/.test(x))
          ? label.replace(/\(ロージ[ー-]クロニクル\)$/,'') : label)===key;
      });
      const aliases=exact.length?[]:candidates.filter(m=>{
        const short=viewerMemberName(m.name);return short&&key.startsWith(short)&&formal.filter(([full])=>full.startsWith(short)).length===1;
      });
      const found=preferred(exact.length?exact:aliases);
      if(found&&!seen.has(key)){seen.add(key);out.push({...found,name});}
    }
  }else{
    // Older member copies may lack the formal roster. Stay within this
    // performance, remove explicit labels, and collapse duplicate spellings.
    const scoped=candidates.filter(m=>!used.size||used.has(m.id));
    for(const m of scoped){
      const key=viewerMemberName(m.name);
      if(!key||seen.has(key)||key.length===1&&scoped.some(other=>viewerMemberName(other.name).length>1&&viewerMemberName(other.name).startsWith(key)))continue;
      seen.add(key);out.push(m);
    }
  }
  return out;
}
// The owner edits real people too: keep source IDs/rosters intact, and use the
// same formal order and unambiguous aliases as the received member screen.
function assignmentMembers(so) {
  const raw=(so?songRoster(so):showRoster()).map(member).filter(Boolean);
  const formal=viewerMembers(so),keys=formal.map(m=>viewerMemberName(m.name));
  const showId=so?.showId||S.showId,scoped=new Set(absentIds(showId));
  for(const item of S.songs.filter(s=>(s.showId||S.showId)===showId)){
    const key=showId+'|'+item.id;
    for(const ids of [songRoster(item),...Object.values(item.blocks||{}),...(item.lines||[]).map(l=>l.parts||[]),...Object.values(S.subs?.[key]||{}),...Object.values(S.gsubs?.[key]||{})])
      for(const id of ids)scoped.add(id);
  }
  const matches=(m,key)=>{
    const name=viewerMemberName(m.name);
    return name===key||name&&key.startsWith(name)&&keys.filter(full=>full.startsWith(name)).length===1;
  };
  return formal.filter((m,i)=>raw.some(item=>matches(item,keys[i])))
    .map(m=>{
      const aliases=S.members.filter(item=>scoped.has(item.id)&&matches(item,viewerMemberName(m.name)));
      const preferred=aliases.find(item=>item.id===m.id)||aliases.find(item=>viewerMemberName(item.name)===viewerMemberName(m.name))||aliases[0];
      return {...m,id:preferred.id,assignmentIds:aliases.map(item=>item.id)};
    });
}
function allAssignmentParts(so) {
  const absent=new Set(absentIds(so?.showId));
  return assignmentMembers(so).filter(m=>!m.assignmentIds.some(id=>absent.has(id))).map(m=>m.id);
}
function assignmentIsAll(so,kind,index) {
  if (!so || typeof AbsenceChanges === 'undefined') return false;
  const key=(so.showId || S.showId)+'|'+so.id;
  const before=kind==='blocks' ? so.blocks?.[index] || [] : so.lines[index]?.parts || [];
  const after=kind==='blocks' ? S.gsubs?.[key]?.[index] : S.subs?.[key]?.[index];
  return Array.isArray(after) && AbsenceChanges.all(S.assignmentEdits?.[key]?.[kind]?.[index],before,after,kind==='lines'?so.lines[index]?.t:undefined);
}
function setAllAssignment() {
  if (VIEW() || preview || S.recMode || !recordingInboxCanWrite()) return false;
  const menu=U.menu, so=S.songs.find(s=>s.id===menu?.id);
  if (!so || !['assign','block'].includes(menu.kind)) return false;
  const parts=allAssignmentParts(so);
  const indices=menu.kind==='block' ? [menu.b] : menu.idx || [menu.i];
  if (!parts.length || indices.some(i=>menu.kind==='block' ? !so.blocks?.[i] : !so.lines[i] || AbsenceChanges.heading(so.lines[i]))) return false;
  pushUndo();const key=(so.showId || S.showId)+'|'+so.id;
  for (const index of indices) {
    const kind=menu.kind==='block'?'blocks':'lines',store=kind==='blocks'?'gsubs':'subs';
    S[store][key] ||= {};S[store][key][index]=parts.slice();
    if (kind==='lines') { S.subsMan[key] ||= {};S.subsMan[key][index]=1;rememberSub(so,index,parts,true); }
    recordAssignmentChange(so,kind,index,parts,true);
  }
  save();schedulePush();renderSheet();render();return true;
}
function nextAssignment(so,current,id) {
  const choices=assignmentMembers(so),choice=choices.find(m=>m.id===id);
  if(!choice)return current.slice();
  const chosen=new Set(choice.assignmentIds),absent=new Set(absentIds(so?.showId));
  for(const m of choices)if(m.assignmentIds.some(mid=>absent.has(mid)))m.assignmentIds.forEach(mid=>absent.add(mid));
  const next=current.some(mid=>chosen.has(mid))?current.filter(mid=>!chosen.has(mid)):current.concat(choice.id);
  return next.filter(mid=>!absent.has(mid));
}
function viewerMemberIds(id) {
  const formal=viewerMembers(),selected=formal.find(m=>m.id===id);
  if(!selected)return [id];
  const key=viewerMemberName(selected.name),names=formal.map(m=>viewerMemberName(m.name));
  return S.members.filter(m=>{
    const name=viewerMemberName(m.name);
    return name===key||name&&key.startsWith(name)&&names.filter(full=>full.startsWith(name)).length===1;
  }).map(m=>m.id);
}
// Resolve display identities without rewriting source names, Excel labels or IDs.
function viewerAssignmentIds(ids, so, original=false, formal=viewerMembers()) {
  const keys=formal.map(m=>viewerMemberName(m.name));
  const canonical=id=>{
    const raw=(S.members||[]).find(m=>m.id===id),label=viewerMemberName(raw?.name||'');
    const key=/^ロージークロニクル/.test(S.srcGroup||'')?label.replace(/\(ロージ[ー-]クロニクル\)$/,''):label;
    const exact=formal.find((m,i)=>keys[i]===key);
    const prefix=key?formal.filter((m,i)=>keys[i].startsWith(key)):[];
    return (exact||(prefix.length===1?prefix[0]:null))?.id||id;
  };
  const blocks=so?.blocks||{},staged=original?{}:(S.gsubs||{})[(so?.showId||S.showId)+'|'+so?.id]||{};
  const labels=Object.keys(blocks),out=[];
  const expand=(id,visiting)=>{
    const name=viewerMemberName((S.members||[]).find(m=>m.id===id)?.name||'').toUpperCase();
    const label=labels.find(key=>viewerMemberName(key).toUpperCase()===name);
    if(label!=null){
      const direct=Array.isArray(staged[label])?staged[label]:blocks[label];
      if(direct?.length===1&&direct[0]===id){const resolved=canonical(id);if(!out.includes(resolved))out.push(resolved);return;}
      if(visiting.has(label))return;
      const next=new Set(visiting);next.add(label);
      const members=Array.isArray(staged[label])?staged[label]:blocks[label];
      for(const mid of members||[])expand(mid,next);
    }else{const resolved=canonical(id);if(!out.includes(resolved))out.push(resolved);}
  };
  for(const id of ids||[])expand(id,new Set());
  return out;
}
function viewerAssignmentNames(ids, so, original=false, formal=viewerMembers()) {
  return viewerAssignmentIds(ids,so,original,formal).map(id=>formal.find(m=>m.id===id)?.name||(S.members||[]).find(m=>m.id===id)?.name)
    .filter(Boolean).map(compactMemberLabel).join('・');
}
function viewerMemberKey() { return "utacheck.member:" + (S.linkSrc || S.src || S.groupId || "default"); }
function restoreViewerMember() {
  const key = viewerMemberKey();
  if (U.memberScope !== key) {
    U.memberScope = key;
    U.memberName = "";
    if (!preview) { try { U.memberName = localStorage.getItem(key) || ""; } catch (_) {} }
  }
  const formal=viewerMembers(),nameKey=viewerMemberName(U.memberName);
  const exact=formal.find(m=>viewerMemberName(m.name)===nameKey);
  const aliases=nameKey?formal.filter(m=>viewerMemberName(m.name).startsWith(nameKey)):[];
  const m=exact||(aliases.length===1?aliases[0]:null);
  if(m)U.memberName=m.name;
  U.sumOpen = m ? m.id : "";
  return m || null;
}
function selectViewerMember(id) {
  if (!VIEW()) return;
  restoreViewerMember();
  const m = viewerMembers().find(m => m.id === id);
  U.memberName = m ? m.name : "";
  U.sumOpen = m ? m.id : "";
  if (!preview) { try {
    if (typeof memberReaderActive === 'function' && memberReaderActive()) localStorage.setItem(viewerMemberKey(), U.memberName);
    else recordingInboxStorageSet(viewerMemberKey(), U.memberName);
  } catch (_) {} }
  render();
}
function summarySongs() {
  const order = new Map(summaryShows().map((sw,i) => [sw.id,i]));
  const list = S.songs.filter(so => (U.allShows ? order.has(so.showId) : so.showId === S.showId)
    && (!S.groupId || !so.groupId || so.groupId === S.groupId));
  return U.allShows && VIEW() ? list.sort((a,b) => order.get(a.showId)-order.get(b.showId)) : list;
}
function summaryMemo(so) { return String(songMemo(so.id, so.showId)).trim(); }
function memberNoteLocation(n) {
  const lines = S.songs.find(so => so.id === n.songId)?.lines || [];
  const start = n.lineIdx;
  if (!Number.isInteger(start) || start < 0 || start >= lines.length) return null;
  const end = n.from == null && Number.isInteger(n.lineEnd) ? Math.max(start, Math.min(n.lineEnd, lines.length - 1)) : start;
  const text = i => String(lines[i]?.t || "").trim();
  const isLyric = i => !lines[i].cut && !lines[i].gap && !!text(i) && !(lines[i].sec && text(i) === String(lines[i].sec).trim());
  // Only the nearest two lyric rows matter. Older WebKit lacks Array.at.
  let previous, next;
  for (let i = start - 1; i >= 0; i--) {
    if (lines[i] && isLyric(i)) { previous = i; break; }
  }
  for (let i = end + 1; i < lines.length; i++) {
    if (lines[i] && isLyric(i)) { next = i; break; }
  }
  let section = "";
  for (let i = start; i >= 0; i--) {
    if (typeof lines[i].sec === "string" && lines[i].sec.trim()) { section = lines[i].sec.trim(); break; }
  }
  const normalized = section.normalize("NFKC");
  const named = /^(\d+)\s*(?:番\s*)?([A-D](?:メロ)?|サビ)$/i.exec(normalized);
  if (named) {
    const part = named[2].replace(/^[a-d]/, c => c.toUpperCase());
    section = `${Number(named[1])}番・${/^[AB]$/.test(part) ? part + "メロ" : part}`;
  }
  return { label: section,
    previous: previous == null ? "" : text(previous), next: next == null ? "" : text(next) };
}
function memberLyricHTML(n) {
  const so = S.songs.find(so => so.id === n.songId);
  const lines = so?.lines || [];
  const first = String(lines[n.lineIdx]?.cut ? "" : lines[n.lineIdx]?.t ?? lyricOf(n));
  const chars = Array.from(first);
  const highlight = text => `<mark class="member-target">${h(text)}</mark>`;
  if (n.from != null) {
    // Offsets are Unicode character positions, as in the lyric selection screen.
    if (!Number.isInteger(n.from) || !Number.isInteger(n.to) || n.from < 0 || n.to < n.from || n.from >= chars.length) return h(first);
    const end = Math.min(n.to + 1, chars.length);
    return h(chars.slice(0, n.from).join("")) + highlight(chars.slice(n.from, end).join("")) + h(chars.slice(end).join(""));
  }
  const end = Number.isInteger(n.lineEnd) ? Math.min(n.lineEnd, lines.length - 1) : n.lineIdx;
  const text = [ ...(lines[n.lineIdx]?.cut ? [] : [first]), ...lines.slice(n.lineIdx + 1, Math.max(n.lineIdx, end) + 1).filter(line => !line.cut).map(line => line.t || "")].join("\n");
  return text.trim() ? highlight(text) : '<span class="member-caption">歌詞のない箇所</span>';
}
function memberNoteBody(n, showMembers = true, formal) {
  const tags = (n.tags || []).map(tag => `<span class="member-note-tag">${h(tagName(tag))}</span>`).join("");
  const at = memberNoteLocation(n);
  return `${at?.label || tags || n.pitch ? `<div class="member-note-top">${at?.label ? `<div class="member-note-location">${h(at.label)}</div>` : ""}
    ${tags || n.pitch ? `<div class="member-note-tags" style="color:${noteColor(n)}">${tags}${n.pitch ? `<span class="member-note-pitch">正しい音 ${h(pitchLabel(n.pitch))}</span>` : ""}</div>` : ""}</div>` : ""}
    ${at?.previous ? `<div class="member-lyric-context"><span>前</span>${h(at.previous)}</div>` : ""}
    <div class="member-lyric">${memberLyricHTML(n)}</div>
    ${at?.next ? `<div class="member-lyric-context"><span>次</span>${h(at.next)}</div>` : ""}
    ${showMembers ? `<div class="member-note-members"><span>対象メンバー</span><span>${h((VIEW() ? viewerAssignmentNames(n.memberIds,S.songs.find(so=>so.id===n.songId),false,formal) : names(n.memberIds)) || "全員")}</span></div>` : ""}
    ${n.memo ? `<div class="member-note-memo">${h(n.memo)}</div>` : ""}${handHTML(n)}`;
}
function viewerSummaryBody(projectedNotes) {
  const selected = restoreViewerMember();
  const byMember = !!selected;
  // Share the current display roster for this render only. Resolve each
  // note's blocks and staged substitutions against its own song as before.
  const formal = viewerMembers();
  const all = projectedNotes || shownNotes().filter(noteInArrangement);
  const selectedIds=new Set(selected?viewerMemberIds(selected.id):[]);
  const ns = byMember && selected ? all.filter(n => !(n.memberIds || []).length || viewerAssignmentIds(n.memberIds,S.songs.find(so=>so.id===n.songId),false,formal).some(id=>selectedIds.has(id))) : all;
  const picker = `<label class="summary-show-picker member-picker"><span>メンバー</span>
    <select id="summary-member" aria-label="メンバー"><option value="">全員</option>
    ${formal.map(m => `<option value="${h(m.id)}" ${selected && selected.id === m.id ? "selected" : ""}>${h(compactMemberLabel(m.name))}</option>`).join("")}</select></label>
    <p class="member-hint">${selected ? h(compactMemberLabel(selected.name)) + "さんへの指摘と、全員共通の総括を表示しています。" : "名前を選ぶと、自分への指摘を表示します。"}</p>`;
  const cards = summarySongs().map(so => {
    const notes = ns.filter(n => n.songId === so.id && n.showId === so.showId).sort((a,b) => a.lineIdx - b.lineIdx);
    const memo = summaryMemo(so);
    if (!notes.length && !memo) return "";
    return `<section class="card member-song">
      <div class="member-song-head"><div class="grow">${U.allShows ? `<div class="member-caption">${h(showName(so.showId))}</div>` : ""}<h3>${h(songName(so))}</h3></div></div>
      ${memo ? `<div class="song-summary"><h4>総括 <span>全員共通</span></h4><div>${h(memo)}</div></div>` : ""}
      ${notes.length ? `<h4 class="member-notes-title">${byMember && selected ? h(compactMemberLabel(selected.name)) + "さんへの指摘" : "指摘"}</h4>
        ${notes.map(n => `<button class="member-note member-note-link" data-act="summary-note" data-id="${h(so.id)}" data-i="${n.lineIdx}" data-note="${h(n.id || "")}"><span class="member-note-arrow" aria-hidden="true">›</span>${memberNoteBody(n, !byMember || !selected || !(n.memberIds || []).length, formal)}<span class="sr-only">歌詞で見る</span></button>`).join("")}`
        : `<p class="member-hint">${byMember && selected ? h(compactMemberLabel(selected.name)) + "さんへの個別の指摘はありません。" : "個別の指摘はありません。"}</p>`}
    </section>`;
  }).join("");
  return picker + (cards || `<p class="member-empty">${byMember && selected ? h(compactMemberLabel(selected.name)) + "さんへの指摘・曲の総括は" : "指摘・曲の総括は"}${U.allShows ? "まだ" : "この公演には"}ありません。</p>`);
}
function viewerBackButton() {
  const label=U.summaryReturn?.view === "absent" ? "歌割変更に戻る" : "指摘に戻る";
  return VIEW() ? '<button class="member-back" data-act="summary-back" aria-label="'+label+'"><span aria-hidden="true">‹</span> 戻る</button>' : "";
}
function ownerAbsenceBackButton() {
  return !VIEW()&&!S.recMode&&U.absenceReturn?.showId===S.showId
    ? '<button class="member-back absence-back" data-act="absence-return" aria-label="欠席対応に戻る">‹ 欠席対応に戻る</button>' : '';
}
function openAbsenceLyric(id,indices) {
  if(VIEW()||S.recMode||preview||U.sheet||U.menu||U.view!=='absent')return false;
  const so=SONGS().find(s=>s.id===id);
  if(!so||!Array.isArray(indices)||!indices.length||indices.some(i=>!Number.isInteger(i)||i<0||i>=so.lines.length||so.lines[i].cut||so.lines[i].gap))return false;
  U.absenceReturn={showId:S.showId,songId:song()?.id,scrollTop:app.querySelector('.scroll')?.scrollTop||0,focus:U.focus,overview:U.overview,draw:U.draw};
  U.songIdx=SONGS().findIndex(s=>s.id===so.id);
  U.absenceLyricTarget={songId:so.id,indices:[...new Set(indices)],pending:true};
  U.focus='';U.draw=false;U.overview=false;U.picker=false;U.menu=null;U.sheet=null;U.view='live';render();return true;
}
function backToAbsence() {
  if(VIEW()||S.recMode||!U.absenceReturn||U.absenceReturn.showId!==S.showId)return false;
  const back=U.absenceReturn,index=SONGS().findIndex(s=>s.id===back.songId);
  if(index>=0)U.songIdx=index;
  U.focus=back.focus;U.draw=back.draw;U.overview=back.overview;U.absenceScroll=back.scrollTop;
  U.absenceReturn=null;U.absenceLyricTarget=null;U.picker=false;U.menu=null;U.view='absent';render();return true;
}
function applyAbsenceNavigation() {
  if(VIEW()||S.recMode)return;
  if(U.view==='absent'&&U.absenceScroll!=null){
    const sc=app.querySelector('.scroll');if(sc){sc.scrollTop=U.absenceScroll;U.absenceScroll=null;}
  }
  const target=U.absenceLyricTarget;
  if(U.view!=='live'||U.overview||!target||song()?.id!==target.songId||U.absenceReturn?.showId!==S.showId)return;
  const rows=target.indices.map(i=>app.querySelector(`[data-lyric-line="${i}"]`)).filter(Boolean);
  rows.forEach(row=>row.classList.add('absence-lyric-target'));
  if(target.pending&&rows.length){rows[0].scrollIntoView({block:'center',behavior:'instant'});target.pending=false;}
}
function openSummarySong(id, lineIdx = null, noteId = "") {
  if (!VIEW()) return;
  const allowed = new Set(memberAvailableShows().map(sw => sw.id));
  const so = id ? S.songs.find(so => so.id === id && allowed.has(so.showId)
    && (!S.groupId || !so.groupId || so.groupId === S.groupId)) : SONGS()[U.songIdx] || summarySongs()[0];
  if (!so) return;
  U.memberShowChosen = true;
  if (U.view === "summary" || U.view === "absent") U.summaryReturn = {
    view: U.view, showId: S.showId, allShows: U.allShows, mode: U.mode,
    scrollTop: app.querySelector(".scroll")?.scrollTop || 0,
  };
  S.showId = so.showId;
  U.songIdx = Math.max(0, SONGS().findIndex(x => x.id === so.id));
  U.overview = false; U.picker = false;
  U.lyricTarget = Number.isInteger(lineIdx) && lineIdx >= 0 && lineIdx < (so.lines || []).length
    ? { songId: so.id, lineIdx, pending: true } : null;
  const note = noteId && NOTES().find(n => n.id === noteId && n.songId === so.id && n.showId === so.showId && n.lineIdx === lineIdx);
  if (U.lyricTarget && note) {
    Object.assign(U.lyricTarget, { noteId: note.id, from: note.from, to: note.to,
      lineEnd: note.from == null && Number.isInteger(note.lineEnd) ? Math.max(lineIdx, Math.min(note.lineEnd, so.lines.length - 1)) : lineIdx });
  }
  U.view = "live"; save(); render();
}
function backToSummary() {
  if (!VIEW()) return;
  const back = U.summaryReturn;
  if (back) {
    if (summaryShows().some(sw => sw.id === back.showId)) S.showId = back.showId;
    U.allShows = back.allShows; U.mode = back.mode;
    U.summaryScroll = back.scrollTop;
  }
  U.summaryReturn = null; U.lyricTarget = null;
  U.overview = false; U.picker = false; U.view = back?.view === "absent" ? "absent" : "summary";
  save(); render();
}
// Run after an actual render, so deferred touch/scroll renders cannot lose a jump.
function applyMemberNavigation() {
  if (!VIEW()) return;
  if ((U.view === "summary" || U.view === "absent") && U.summaryScroll != null) {
    const sc = app.querySelector(".scroll");
    if (sc) { sc.scrollTop = U.summaryScroll; U.summaryScroll = null; }
  }
  const target = U.lyricTarget;
  if (U.view !== "live" || U.overview || !target || song()?.id !== target.songId) return;
  const row = app.querySelector(`[data-lyric-line="${target.lineIdx}"]`);
  if (!row) return;
  const last = target.lineEnd ?? target.lineIdx;
  for (let i = target.lineIdx; i <= last; i++) {
    const line = app.querySelector(`[data-lyric-line="${i}"]`);
    if (!line) continue;
    line.classList.add("member-lyric-target");
    if (!target.noteId) continue;
    const chars = line.querySelectorAll(".txt [data-c]");
    const validRange = Number.isInteger(target.from) && Number.isInteger(target.to)
      && target.from >= 0 && target.to >= target.from && target.from < chars.length;
    chars.forEach(ch => {
      const pos = Number(ch.dataset.c);
      if (target.from == null || (validRange && pos >= target.from && pos <= target.to)) ch.classList.add("member-char-target");
    });
  }
  if (target.pending) {
    row.scrollIntoView({ block: "center", behavior: "instant" });
    target.pending = false;
  }
}

function summaryHeader() {
  const lyricSongs = VIEW() && !U.allShows ? summarySongs() : [];
  const tab = (id, label) => `<button class="chip sm" data-act="mode" data-id="${id}"
    style="${U.mode === id ? "background:var(--accent);color:#0A0A0A" : ""}">${label}</button>`;

  return `
  <div class="hd">${VIEW() ? "" : '<button class="ic" data-act="go-live" aria-label="歌詞を開く">‹</button>'}<b>${VIEW() ? "指摘" : "集計"}</b>
    ${VIEW() ? '<button class="ic" data-act="go-setup">設定</button>' : ""}
    ${preview ? '<button class="chip sm" data-act="endpv">確認を終わる</button>' : ""}
    <span class="grow"></span>
    <span style="font-size:11px;color:var(--dim)" class="trunc">${h(U.allShows ? "全公演" : showName())}</span></div>
  ${memberReviewNav()}
  <div class="tabs summary-tabs">${VIEW() ? tab(U.mode === "diff" ? "member" : "diff", U.mode === "diff" ? "指摘に戻る" : "前回との差") + '<button class="chip sm" data-act="summary-lyrics">歌詞</button>' : tab("member", "メンバー別") + tab("song", "曲別") + tab("show", "公演別") + tab("diff", "前回との差")}</div>
  ${summaryShowPicker()}
  ${lyricSongs.length ? `<label class="summary-show-picker"><span>セットリスト</span><select id="summary-song" aria-label="歌詞を開く曲">
    <option value="">曲を選ぶ</option>${lyricSongs.map(so => `<option value="${h(so.id)}">${h(songName(so))}</option>`).join("")}
  </select></label>` : ""}
`;
}

function viewSummary() {
  if (VIEW() && U.mode === "show") U.mode = "member";
  const ns0 = shownNotes();
  const selectedMember = U.mode === "member" ? member(U.sumOpen) : null;
  const noMemberNotes = selectedMember && !ns0.some(n => n.memberIds.includes(selectedMember.id));
  const detail = (n, withShow) => `<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--line);font-size:13px">
      <div style="font-size:11px;color:var(--dim)">${h(songTitle(n))}${withShow ? " ・ " + h(showName(n.showId)) : ""}${
        (() => { const p = pastHits(n.songId, n.lineIdx); return p.count ? `<span style="color:var(--bad)">　前回も</span>` : ""; })()}</div>
      <div>${h(lyricOf(n))}${partOf(n) ? `<span style="color:var(--dim)">　→ ${h(partOf(n))}</span>` : ""}</div>
      <div style="font-size:11px;color:${noteColor(n)};margin-top:2px">${h(n.tags.map(tagName).join("・"))}${n.pitch ? "（正しい音 " + h(pitchLabel(n.pitch)) + "）" : ""}${n.memo ? " — " + h(n.memo) : ""}</div>${handHTML(n)}
    </div>`;

  let body = "";
  if (VIEW() && (U.mode === "member" || U.mode === "song")) body = viewerSummaryBody(ns0);
  else if (!ns0.length) body = `<p style="padding:40px;text-align:center;color:var(--dim);font-size:14px">この公演の記録はまだありません。</p>`;
  else if (U.mode === "member") {
    // 登録した名簿の順（＝年齢順）に並べ、グループごとに見出しを付ける
    const named = liveGroups().map((g) => g.name).filter(Boolean);
    const registered = new Set(S.groups.map(g => g.name));
    const gorder = named.length > 1 ? named : ((S.groupOrder || []).length ? S.groupOrder : named);
    const gnames = Object.keys(S.rosters || {}).filter((k) => (S.rosters[k] || []).length
      && (!registered.has(k) || named.includes(k))
      && (!VIEW() || k === ((group() || {}).name || S.srcGroup)))
      .sort((a, b) => {
        const ia = gorder.indexOf(a), ib = gorder.indexOf(b);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
    const seen = new Set();
    const ordered = [];
    gnames.forEach((gn) => {
      const list = (S.rosters[gn] || []).map((nm) => S.members.find((m) => m.name === nm)).filter(Boolean);
      if (list.length) ordered.push({ gn, list });
      list.forEach((m) => seen.add(m.id));
    });
    const rest = S.members.filter((m) => !seen.has(m.id));
    if (rest.length) ordered.push({ gn: gnames.length ? "その他" : "", list: rest });

    const card = (m) => {
      const takeOf = (n) => {
        const so2 = S.songs.find((x) => x.id === n.songId);
        return so2 ? Number(so2.take || 1) : 1;
      };
      const ns = ns0.filter((n) => n.memberIds.includes(m.id))
        .sort((a, b) => (takeOf(b) - takeOf(a)) || (a.lineIdx - b.lineIdx));
      if (!ns.length) return "";
      const open = U.sumOpen === m.id;
      const counts = TAGS.map((t) => ({ l: t.l, id: t.id, n: ns.filter((x) => x.tags.includes(t.id)).length })).filter((c) => c.n);
      return `<div class="card" style="padding:${open ? "12px" : "2px 12px"};margin-bottom:6px">
        <button class="row" style="width:100%;padding:10px 0" data-act="sumopen" data-id="${m.id}">
          <b class="grow" style="text-align:left;${open ? "color:var(--accent)" : ""}">${h(compactMemberLabel(m.name))}</b>
          <span style="color:var(--dim);font-size:13px">${ns.length}件</span>
          <span style="color:var(--dim);font-size:12px;margin-left:10px">${open ? "▾" : "▸"}</span>
        </button>
        ${open ? `<div style="margin-bottom:6px">${counts.map((c) => `<span class="tagpill" style="color:${c.id === "good" ? "var(--good)" : "var(--text)"}">${c.l} ${c.n}</span>`).join("")}</div>
        ${ns.map((n) => detail(n, U.allShows)).join("")}` : ""}</div>`;
    };
    body = ordered.map((sec) => {
      const inner = sec.list.map(card).join("");
      if (!inner) return "";
      return `${sec.gn ? `<div style="font-size:11px;color:var(--dim);margin:14px 2px 6px">${h(sec.gn)}</div>` : ""}${inner}`;
    }).join("");
  } else if (U.mode === "song") {
    body = (U.allShows ? S.songs : SONGS()).map((so) => {
      const ns = ns0.filter((n) => n.songId === so.id).sort((a, b) => a.lineIdx - b.lineIdx);
      if (!ns.length) return "";
      const mm = summaryMemo(so);
      return `<div class="card"><b>${h(songName(so))}</b> <span style="color:var(--dim);font-size:13px">${ns.length}件</span>
        ${mm ? `<div style="margin-top:8px;padding:8px 10px;border-radius:8px;background:var(--panel2);font-size:13px;white-space:pre-wrap">${h(mm)}</div>` : ""}
        ${ns.map((n) => `<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--line);font-size:13px">
          <div>${h(lyricOf(n))}${partOf(n) ? `<span style="color:var(--dim)">　→ ${h(partOf(n))}</span>` : ""}</div>
          <div style="font-size:11px;color:${noteColor(n)};margin-top:2px">${h(names(n.memberIds) || "—")} / ${h(n.tags.map(tagName).join("・"))}${n.memo ? " — " + h(n.memo) : ""}</div>${handHTML(n)}
        </div>`).join("")}</div>`;
    }).join("");
  } else {
    body = performanceSelectionOrder(showsNewestFirst()).map((sw) => {
      const ns = ns0.filter((n) => n.showId === sw.id);
      if (!ns.length) return "";
      const counts = S.members.map((m) => ({ name: m.name, n: ns.filter((x) => x.memberIds.includes(m.id)).length })).filter((c) => c.n);
      return `<div class="card">
        <div class="row" style="margin-bottom:8px"><b class="grow">${h(sw.name)}</b>
          <span style="color:var(--dim);font-size:13px">${ns.length}件</span></div>
        <div>${counts.map((c) => `<span class="tagpill">${h(c.name)} ${c.n}</span>`).join("")}</div>
        ${ns.map((n) => detail(n, false)).join("")}</div>`;
    }).join("");
  }

  if (noMemberNotes && !VIEW()) {
    const empty = `<p class="note" style="padding:12px">${h(selectedMember.name)}さんの指摘は${U.allShows ? "まだ" : "この公演には"}ありません。</p>`;
    body = empty + (ns0.length ? body : "");
  }
  if (U.mode === "diff") return viewDiff();
  return summaryHeader() + `<div class="scroll pad">${body}<div style="height:40px"></div></div>`;
}


/* ---- 前回との差 ---- */
function prevShowId() {
  const cur = S.shows.find((x) => x.id === S.showId);
  if (!cur) return "";
  if (cur.from && S.shows.some((x) => x.id === cur.from)) return cur.from;
  const older = S.shows.filter((x) => (x.ts || 0) < (cur.ts || 0)).sort((a, b) => (b.ts || 0) - (a.ts || 0));
  return older.length ? older[0].id : "";
}

function viewDiff() {
  const pid = prevShowId();
  const head = summaryHeader();

  const key = (n) => n.lineIdx + "|" + (n.lineEnd || "");
  const cards = SONGS().map((so) => {
    const prevSong = prevSongOf(so);
    if (!prevSong) return "";
    const now = NOTES().filter((n) => n.songId === so.id && n.showId === S.showId && !n.tags.includes("good") && noteInArrangement(n));
    const bef = NOTES().filter((n) => n.songId === prevSong.id && !n.tags.includes("good") && noteInArrangement(n));
    const nowK = new Set(now.map(key)), befK = new Set(bef.map(key));
    const fixed = bef.filter((n) => !nowK.has(key(n)));
    const kept = now.filter((n) => befK.has(key(n)));
    const fresh = now.filter((n) => !befK.has(key(n)));
    if (!fixed.length && !kept.length && !fresh.length) return "";
    const row = (n, src, col) => {
      const sg2 = src === "now" ? so : prevSong;
      const t = (sg2.lines[n.lineIdx] || {}).t || "";
      return `<${VIEW() ? `button class="member-note-link" data-act="summary-note" data-id="${h(sg2.id)}" data-i="${n.lineIdx}" data-note="${h(n.id || "")}" aria-label="${h(songName(sg2))}：${h(t)}の指摘箇所を歌詞で見る"` : "div"} style="margin-top:6px;padding-top:6px;border-top:1px solid var(--line);font-size:13px">
        ${VIEW() ? '<span class="member-note-arrow" aria-hidden="true">›</span>' : ""}
        ${VIEW() ? memberNoteBody(n) : `<div>${h(t)}</div><div style="font-size:11px;color:${col};margin-top:2px">${h(names(n.memberIds) || "—")} / ${h(n.tags.map(tagName).join("・"))}${n.memo ? " — " + h(n.memo) : ""}</div>${handHTML(n)}`}
      </${VIEW() ? "button" : "div"}>`;
    };
    const sec = (title, arr, col, src) => arr.length
      ? `<div style="margin-top:10px"><b style="font-size:12px;color:${col}">${title}${VIEW() ? "" : " " + arr.length}</b>${arr.map((n) => row(n, src, col)).join("")}</div>`
      : "";
    return `<div class="card"><b>${h(songName(so))}</b>
      <span style="font-size:11px;color:var(--dim)">　← ${h(songName(prevSong))}${prevSong.showId !== so.showId ? "（" + h(showName(prevSong.showId)) + "）" : ""}</span>
      ${sec("直った", fixed, "var(--good)", "prev")}
      ${sec("続いている", kept, "var(--bad)", "now")}
      ${sec("新しく出た", fresh, "var(--accent)", "now")}
    </div>`;
  }).join("");

  return head + `<div class="scroll pad">
    ${cards || `<p style="padding:30px;text-align:center;color:var(--dim);font-size:14px">比べられる前の回がありません。<br>曲を複製するか、前の公演があれば比較できます。</p>`}
    <div style="height:40px"></div></div>`;
}

// 古い曲から新しい曲へ、記録・総括・振り替えを写す。古い曲はそのまま残す。
function copyRecords(oldSo, newSo) {
  // 歌詞で行を突き合わせる
  const map = new Map();
  const used = new Set();
  oldSo.lines.forEach((l, i) => {
    if (l.gap || !l.t) return;
    let j = newSo.lines.findIndex((x, k) => !x.gap && x.t === l.t && !used.has(k));
    if (j < 0) return;
    used.add(j);
    map.set(i, j);
  });

  let moved = 0, lost = 0;
  S.notes.filter((n) => n.songId === oldSo.id).forEach((n) => {
    if (!map.has(n.lineIdx)) { lost++; return; }
    const c = Object.assign({}, n, { id: uid(), songId: newSo.id, lineIdx: map.get(n.lineIdx) });
    if (n.hand) c.hand = JSON.parse(JSON.stringify(n.hand));
    if (n.lineEnd != null) c.lineEnd = map.has(n.lineEnd) ? map.get(n.lineEnd) : map.get(n.lineIdx);
    S.notes.push(c);
    moved++;
  });

  Object.keys(S.memos || {}).forEach((k) => {
    const [sid, gid] = k.split("|");
    if (gid === oldSo.id) S.memos[sid + "|" + newSo.id] = S.memos[k];
  });

  Object.keys(S.gsubs || {}).forEach((k) => {
    const [sid, gid] = k.split("|");
    if (gid !== oldSo.id) return;
    const src = S.gsubs[k], dst = {};
    Object.keys(src).forEach((b) => { if ((newSo.blocks || {})[b]) dst[b] = src[b].slice(); });
    if (Object.keys(dst).length) S.gsubs[sid + "|" + newSo.id] = dst;
  });

  Object.keys(S.subs || {}).forEach((k) => {
    const [sid, gid] = k.split("|");
    if (gid !== oldSo.id) return;
    const src = S.subs[k], dst = {};
    Object.keys(src).forEach((i) => { if (map.has(Number(i))) dst[map.get(Number(i))] = src[i].slice(); });
    if (Object.keys(dst).length) S.subs[sid + "|" + newSo.id] = dst;
  });
  return { moved, lost };
}

/* ---- チェック結果を元のExcelに書き込む ---- */
// 元の体裁をそのまま保ったまま、指摘のあった歌詞セルを色づけし、右の空き列に内容を書く。
const CHKCOL = { "音程": "FFFFD5CC", "タイミング": "FFFDEBC7", "出音": "FFD3F2F0",
  "表情": "FFE7DEFF", "ミス": "FFFFD3DE", "バランス": "FFD6E8FF", "良い": "FFD6F2E2" };

async function exportCheckXlsx(songId) {
  let so = S.songs.find((x) => x.id === songId);
  if (!so) return;
  let original;
  const sourceContext = originalExcelExportContext();
  U.busy = "元Excelを確認しています…"; render();
  try { original = await originalExcelExportSource(so,sourceContext); }
  catch (error) { showFileReport("Excel出力結果", [], [fileFailureReason(error)], [], [so.id]); return; }
  finally { U.busy = ""; render(); }
  const blob = original.blob; so = original.song;
  const ns0 = NOTES().filter((n) => n.songId === so.id && n.showId === S.showId);
  if (!ns0.length) { alert("この曲に記録がありません。"); return; }

  try {
    U.busy = "Excelを作成中…"; render();
    const buf = new Uint8Array(await blob.arrayBuffer());

    // 空いている列を探して、そこに指摘を書く
    const wb = XLSX.read(buf, { type: "array" });
    const sh = wb.Sheets[so.sheetName];
    if (!sh) throw new Error("元Excelの対象シートが見つかりません。");
    const ref = XLSX.utils.decode_range(sh["!ref"] || "A1");
    const colName = (n) => { let t = ""; n++; while (n > 0) { const m = (n - 1) % 26; t = String.fromCharCode(65 + m) + t; n = (n - m - 1) / 26; } return t; };
    const memoCol = colName(ref.e.c + 1);

    const edits = {};
    so.lines.forEach((l, i) => {
      const ns = ns0.filter((n) => covers(n, i));
      if (!ns.length || !l.lcell) return;
      const chars = Array.from(l.t);
      const txt = ns.map((n) => {
        const where = n.from != null ? `「${chars.slice(n.from, n.to + 1).join("")}」` : "";
        const tag = n.tags.map(tagName).join("・");
        return where + tag + (n.pitch ? " " + pitchLabel(n.pitch) : "") + (n.memo ? " " + n.memo : "") + (n.hand ? " 手書き：" + (n.hand.text || "原文を画面で確認") + (n.hand.state === "draft" ? "（自動認識・未確認）" : "") : "");
      }).join(" / ");
      edits[l.lcell] = { v: l.t, fill: CHKCOL[catOf((ns[0].tags || [])[0])] || "FFFFF3B0" };
      const row = (l.lcell.match(/\d+$/) || [""])[0];
      if (row) edits[memoCol + row] = { v: txt, fill: "FFFFFFFF" };
    });
    const mm = songMemo(so.id);
    if (mm) {
      const last = ref.e.r + 2;
      edits[memoCol + last] = { v: "総括：" + mm, fill: "FFFFFFFF" };
    }

    const tab = "チェック " + (showName() || "").slice(0, 18);
    const res = await addVersionTab(buf, tab, edits, so.sheetName);
    sourceContext.assertUnchanged();
    downloadBlob(`${so.title}_チェック.xlsx`,
      new Blob([res.data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    U.busy = ""; render();
  } catch (e) {
    U.busy = ""; render();
    alert("作れませんでした。\n" + e.message);
  }
}


/* ---- 欠席verのExcelを書き出す ---- */
// 変更のある行だけを、セル番地→新しい名前の形にする
function absentEdits(so) {
  const edits = {};
  // ブロックは定義の行だけを書き換える（Aの行そのものは触らない）
  blocksOf(so).forEach((b) => {
    const cell = (so.blockCells || {})[b];
    if (!cell) return;
    const original=(so.blocks||{})[b]||[],absent=absentIds(so.showId);
    const rest=original.filter(id=>!absent.includes(id));
    const g = gsubOf(so.id, b) || (rest.length&&rest.length<original.length?rest:null);
    if (!g) return;
    const before = ((so.blocks || {})[b] || []).map((x) => (member(x) || {}).name).filter(Boolean).join("・");
    const after = assignmentIsAll(so,'blocks',b) ? '全' : g.map((x) => (member(x) || {}).name).filter(Boolean).join("・");
    if (before !== after) edits[cell] = after;
  });
  so.lines.forEach((l, i) => {
    if (typeof AbsenceChanges !== 'undefined' && AbsenceChanges.heading(l)) return;
    if (blockOf(so, i)) return;   // ブロックの行は書き換えない
    if (!l.cell) return;
    // 続きの行（結合セルの2行目以降）に書くと、まとまりが割れて2行に分かれる。
    // 名前は先頭の行にだけ書く。
    if (l.cont) return;
    if (assignmentIsAll(so,'lines',i)) { edits[l.cell]='全';if(l.extraCell && l.extra?.length)edits[l.extraCell]='';return; }
    // 「全」はそのまま。欠席がいても書き換えない。
    if (/^(?:全|zenn\b)/i.test(l.labelRaw || l.label || "")) return;
    // 歌割が書かれていない行（ワンハーフでカットした所など）は、誰の名前も入れない
    if (!(l.main || l.parts || []).length && !(l.labelRaw || l.label)) return;
    const sub = subOf(so.id, i);
    if (!sub) return;
    const nm = (a) => a.map((x) => (member(x) || {}).name).filter(Boolean).join("・");
    if (l.extraCell && (l.extra || []).length) {
      // ハモは別のセルなので分けて書き戻す
      const sp = splitAssign(so, i);
      if (nm(sp.main) !== nm(l.main || [])) edits[l.cell] = nm(sp.main);
      if (nm(sp.extra) !== nm(l.extra || [])) edits[l.extraCell] = sp.extra.length ? "ハモ " + nm(sp.extra) : "";
    } else {
      const before = nm(l.main || l.parts || []);
      const after = nm(sub);
      if (before !== after) edits[l.cell] = after;
    }
  });
  return edits;
}
function absentVersionNames(ids = absentIds()) {
  const choices=typeof absenceSelectableMembers==='function'?absenceSelectableMembers():[];
  const names=[...new Set(ids.map(id=>choices.find(m=>(m.assignmentIds||[m.id]).includes(id))?.name||(member(id)||{}).name).filter(Boolean))];
  // Collapse only unambiguous abbreviations among the selected absentees.
  return [...new Set(names.map(name=>{
    const full=names.filter(other=>other.length>name.length&&other.startsWith(name));
    return full.length===1?full[0]:name;
  }))];
}
const absentTab = () => absentVersionNames().join("・") + "欠席ver";
function downloadBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 60000);
}

function closePdfExport() {
  if(U.pdfExport?.url)URL.revokeObjectURL(U.pdfExport.url);
  U.pdfExport=null;if(U.menu?.kind==="pdf-export")U.menu=null;
}
async function sharePdfExport() {
  const item=U.pdfExport;if(!item||U.sharingPdf)return;
  try{
    const file=new File([item.blob],item.name,{type:"application/pdf"});
    if(!navigator.canShare?.({files:[file]})){downloadBlob(item.name,item.blob);return;}
    U.sharingPdf=true;await navigator.share({files:[file]});
  }catch(e){if(e.name!=="AbortError")alert("共有を開けませんでした。「PDFを開く・ダウンロード」をお使いください。");}
  finally{U.sharingPdf=false;}
}
async function savePrintPDF() {
  if(U.pdfBuilding||!["print","recprint"].includes(U.view))return;
  U.pdfBuilding=true;
  const finishProgress=typeof OperationProgress!=="undefined" ? OperationProgress.begin("PDFを準備中…") : ()=>{};
  const view=U.view,before=JSON.stringify(S),buttons=Array.from(document.querySelectorAll('[data-act="doprint"]'));
  buttons.forEach(b=>{b.disabled=true;b.textContent="PDF作成中…";});
  const previousOption = document.getElementById("pdf-include-previous");
  if (previousOption) previousOption.disabled = true;
  document.querySelectorAll('[data-act="pdf-layout"]').forEach(b=>{b.disabled=true;});
  try{
    await PrintPDF.prepareExport();
    if(U.lookWait && document.getElementById("prpage")?.dataset?.layout !== "phone")await U.lookWait;
    if(document.fonts?.ready)await document.fonts.ready;
    if(U.view!==view||JSON.stringify(S)!==before)throw new Error("内容が変わりました。PDF画面を開き直してください。");
    fitPrintDOM();
    const page=document.getElementById("prpage");
    if (view === "print" && page?.dataset?.includePrevious !== undefined &&
        page.dataset.includePrevious !== String(U.printIncludePrevious !== false)) {
      throw new Error("プレビューの更新後に、もう一度PDFで保存を押してください。");
    }
    const title=S.recMode?(recSong()?.title||"REC歌割表"):(U.printPick?.length===1?songName(SONGS().find(s=>s.id===U.printPick[0])||{}):showName())||"歌チェック";
    const result=await PrintPDF.create({root:page,filename:title+".pdf"});
    if(U.view!==view||document.getElementById("prpage")!==page||JSON.stringify(S)!==before)throw new Error("作成中に内容が変わりました。もう一度PDFを作成してください。");
    closePdfExport();U.pdfExport={blob:result.blob,name:result.filename,pages:result.pages,url:URL.createObjectURL(result.blob)};
    U.menu={kind:"pdf-export"};renderSheet();
  }catch(e){alert("PDFを作成できませんでした。\n"+(e.message||"時間をおいてもう一度お試しください。"));}
  finally {
    finishProgress();
    U.pdfBuilding=false;
    buttons.forEach(b=>{b.disabled=false;b.textContent="PDFで保存";});
    const option = document.getElementById("pdf-include-previous");
    if (option) option.disabled = false;
    document.querySelectorAll('[data-act="pdf-layout"]').forEach(b=>{b.disabled=false;});
  }
}

function closeExcelExport() {
  if (U.excelExport?.url) URL.revokeObjectURL(U.excelExport.url);
  U.excelExport = null;
  if (U.menu?.kind === "excel-export") U.menu = null;
}
function presentExcelExport(name, blob, count, failures, missingExcelIds = [], open = true) {
  closeExcelExport();
  U.excelExport = {name, blob, count, failures, missingExcelIds, url:URL.createObjectURL(blob)};
  if (open) { U.menu = {kind:"excel-export"}; renderSheet(); }
}
async function shareExcelExport({automatic = false} = {}) {
  const item = U.excelExport;
  if (!item || U.sharingExcel) return;
  try {
    const file = new File([item.blob], item.name, {type:item.blob.type});
    if (!navigator.canShare?.({files:[file]})) {
      if (automatic) { U.menu = {kind:"excel-export"}; renderSheet(); }
      else downloadBlob(item.name, item.blob);
      return;
    }
    U.sharingExcel = true;
    await navigator.share({files:[file]});
    if (automatic && !item.failures.length) { closeExcelExport(); renderSheet(); }
    else if (automatic) { U.menu = {kind:"excel-export"}; renderSheet(); }
  } catch (e) {
    if (automatic) {
      // A long first download can outlast Safari's tap permission. Keep a
      // direct share button for that case, without a success/result screen.
      if (e.name === "AbortError" && !item.failures.length) closeExcelExport();
      else U.menu = {kind:"excel-export"};
      renderSheet();
    } else if (e.name !== "AbortError") alert("共有を開けませんでした。「ダウンロードして保存」をお使いください。");
  } finally { U.sharingExcel = false; }
}
function hasAbsentExportChanges(so) {
  return Array.isArray(so.lines) && so.lines.some((l, i) => {
    const before = (l.parts || []).slice().sort().join("|");
    return partsOf(so, i).slice().sort().join("|") !== before;
  });
}
async function buildAbsentWorkbook(so, tab, edits, originalSource) {
  const source = originalSource?.blob && originalSource?.song ? originalSource : await originalExcelExportSource(so);
  const blob = source.blob; so = source.song;
  let data = new Uint8Array(await importTimeout(blob.arrayBuffer(), 10000, "元のExcelを読み込めませんでした。"));
  // XLS / XLSB / CSV also need an XML workbook before adding a version tab.
  if (!(data[0] === 0x50 && data[1] === 0x4b) || !XLSX.CFB.read(data, {type:"array"}).FullPaths.some(p => p.endsWith('/xl/workbook.xml'))) {
    const wb = XLSX.read(data, {type:"array", cellStyles:true});
    data = new Uint8Array(XLSX.write(wb, {type:"array", bookType:"xlsx"}));
    // Legacy column metadata contains an internal "level" alongside outlineLevel.
    // Remove only that non-OOXML attribute so strict Excel readers accept the file.
    const converted = await unzip(data);
    for (const path of converted.order) {
      if (!/^xl\/worksheets\/[^/]+\.xml$/.test(path)) continue;
      converted.files[path] = enc(dec(converted.files[path]).replace(/<(?:col|row)\b[^>]*>/g, tag => tag.replace(/\slevel="[^"]*"/g, "")));
    }
    data = await zip(converted.files, converted.order);

  }
  data = (await addVersionTab(data, tab, edits, so.sheetName)).data;
  if (so.micSheet) {
    const me = micEdits(so, edits);
    if (Object.keys(me).length) data = (await addVersionTab(data, tab + " マイク", me, so.micSheet)).data;
  }
  return data;
}
function absentExportFilename(title, tab) {
  return `${title}_${tab}`.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").slice(0,180) + ".xlsx";
}
async function runAbsentExport(songs, bundle, {prepareOnly = false} = {}) {
  if (U.exportingExcel) return;
  if (!absentIds().length) { if (!prepareOnly) alert("欠席者が設定されていません。"); return; }
  const cacheKey = (bundle ? "bundle:" : "single:") + songs.map(so=>so.id).join("|");
  const cached = !prepareOnly && runAbsentExport.prepared?.get(cacheKey);
  if (cached) {
    try {
      cached.context.assertUnchanged();
      if (cached.targets !== JSON.stringify(songs)) throw new Error("changed");
    } catch (_) { runAbsentExport.prepared.delete(cacheKey); }
    if (runAbsentExport.prepared.has(cacheKey)) {
      U.exportingExcel = true;
      try {
        if(confirmAbsentAssignments(songs)){
          save();schedulePush();
          const context=originalExcelExportContext();
          for(const item of runAbsentExport.prepared.values())item.context=context;
        }
        presentExcelExport(cached.name,cached.blob,cached.count,cached.failures,cached.missingExcelIds,false);
        await shareExcelExport({automatic:true});
      } finally { U.exportingExcel = false; render(); }
      return;
    }
  }
  const tab = absentTab(), title = showName() || "公演";
  const targets = songs.slice(), sourceContext = originalExcelExportContext();
  if (!prepareOnly) { U.exportingExcel = true; closeExcelExport(); }
  const files = Object.create(null), failures = [], missingExcelIds = [];
  const prepared = new Map(), completed = [];
  try {
    for (let i = 0; i < targets.length; i++) {
      const so = targets[i];
      if (prepareOnly && U.exportingExcel) return;
      if (!prepareOnly) { U.busy = `Excel作成 ${i + 1}/${targets.length} ${so.title}`; render(); }
      await new Promise(resolve => setTimeout(resolve, prepareOnly ? 0 : 20));
      try {
        if (!Object.keys(absentEdits(so)).length && !hasAbsentExportChanges(so)) continue;
        // Idle preparation uses already linked local originals only. A tap
        // performs any missing authenticated download with visible progress.
        const local = prepareOnly && await getOriginalExcel(so,false,sourceContext.isActive);
        if (prepareOnly && !local) return;
        const original = local ? {blob:local,song:so} : await originalExcelExportSource(so,sourceContext);
        const edits = absentEdits(original.song);
        const data = await buildAbsentWorkbook(original.song, tab, edits,original);
        sourceContext.assertUnchanged();
        const base = absentExportFilename(so.title, tab);
        let name = base, suffix = 2;
        while (files[name]) name = base.replace(/\.xlsx$/, ` (${suffix++}).xlsx`);
        files[name] = data;
        completed.push(so);
        prepared.set("single:"+so.id,{name:base,blob:new Blob([data],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),count:1,failures:[],missingExcelIds:[],context:sourceContext,targets:JSON.stringify([so])});
      } catch (e) { failures.push(`${so.title}（Excel出力）\n${fileFailureReason(e)}`); if (e.originalExcelMissing) missingExcelIds.push(so.id); }
    }
    const names = Object.keys(files);
    if (prepareOnly && failures.length) return;
    if (!names.length) {
      if (prepareOnly) return;
      if (failures.length) showFileReport("Excel出力結果", [], failures, [], missingExcelIds);
      else alert("変更された行がありません。");
      return;
    }
    const data = bundle ? await zip(files, null, false) : files[names[0]];
    const name = bundle ? absentExportFilename(title,tab).replace(/\.xlsx$/, ".zip") : names[0];
    sourceContext.assertUnchanged();
    const item = {name,blob:new Blob([data], {type:bundle ? "application/zip" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),count:names.length,failures,missingExcelIds,context:sourceContext,targets:JSON.stringify(songs)};
    if (!failures.length) prepared.set(cacheKey,item);
    runAbsentExport.prepared = prepared;
    if (prepareOnly) return;
    if(confirmAbsentAssignments(completed)){
      save();schedulePush();
      const context=originalExcelExportContext();
      for(const entry of prepared.values())entry.context=context;
      item.context=context;
    }
    U.busy = ""; render();
    presentExcelExport(item.name,item.blob,item.count,failures,missingExcelIds,false);
    await shareExcelExport({automatic:true});
  } catch (e) { if (!prepareOnly) alert("Excelを作れませんでした。\n" + e.message); }
  finally { if (!prepareOnly) { U.busy = ""; U.exportingExcel = false; render(); } }
}
function warmAbsentExcelExports() {
  if (U.view !== "absent" || U.busy || U.absencePending || U.exportingExcel || U.menu || U.sheet || VIEW() || preview || typingNow() || !absentIds().length) { clearTimeout(warmAbsentExcelExports.timer); warmAbsentExcelExports.signature = null; return; }
  const songs = SONGS().slice(), signature = JSON.stringify([stateRevision,S.showId,S.groupId,songs.map(so=>so.id)]);
  if (warmAbsentExcelExports.state === S && warmAbsentExcelExports.signature === signature) return;
  clearTimeout(warmAbsentExcelExports.timer);
  warmAbsentExcelExports.state = S; warmAbsentExcelExports.signature = signature;
  warmAbsentExcelExports.timer = setTimeout(()=>{ if (warmAbsentExcelExports.state === S && warmAbsentExcelExports.signature === signature && !U.busy && !U.exportingExcel && U.view === "absent") void runAbsentExport(songs,true,{prepareOnly:true}); },600);
}
async function exportAllAbsentXlsx() {
  return runAbsentExport(SONGS().slice(), true);
}
async function exportAbsentXlsx(songId) {
  const so = S.songs.find(x => x.id === songId);
  if (so) return runAbsentExport([so], false);
}

// 歌割の直しを、マイク番号のシート用に置き換える。
// 「橋田」→「3」のように、覚えておいた対応で名前を番号にする。
function micEdits(so, edits) {
  const map = so.micMap || {};
  const out = {};
  Object.keys(edits).forEach((ref) => {
    const e = edits[ref];
    const v = (e && typeof e === "object") ? e.v : e;
    const names = splitNames(String(v == null ? "" : v));
    if (!names.length) return;
    // 全員ぶんの番号が分かる時だけ直す（分からないまま書くと誤りになる）
    const nums = names.map((n) => map[n]).filter(Boolean);
    if (nums.length !== names.length) return;
    out[ref] = { v: nums.join("・"), fill: (e && e.fill) || "FFFFF3B0" };
  });
  return out;
}

// Keep one verified restore point for consecutive selections in this editor.
let absenceEditBatch = null, absenceEditEpoch = 0;
function resetAbsenceEditBatch() { absenceEditBatch = null; absenceEditEpoch++; }
function absenceEditScopeMatches(batch) {
  return !!batch && batch.epoch === absenceEditEpoch && batch.state === S && batch.showId === S.showId && batch.groupId === S.groupId
    && U.view === "absent" && !S.recMode && !VIEW() && !preview
    && recordingInboxCanWrite() && booted && !bootErr && !syncing && !manualSync && !backupInFlight && !publishInFlight;
}
function absenceEditSnapshot() {
  // packState is read-only; no extra full-state clone is needed for comparison.
  const state = packState(S);
  delete state.ghToken; delete state.bkPendingParts;
  return JSON.stringify(state);
}
async function toggleAbsenceMember(id, button) {
  if (VIEW() || preview || !absenceSelectableMembers().some(m=>m.id===id)) return false;
  if (U.view !== "absent" || S.recMode || U.absencePending) return false;
  const scope = {state:S,showId:S.showId,groupId:S.groupId,epoch:absenceEditEpoch};
  const label = button?.textContent;
  U.absencePending = true;
  document.querySelectorAll('[data-act="toggleabsent"]').forEach(el=>{el.disabled=true;});
  if (button) { button.textContent = label + " 確認中…"; button.setAttribute("aria-busy","true"); }
  try {
    const reuse = absenceEditScopeMatches(absenceEditBatch) && absenceEditBatch.revision === stateRevision
      && absenceEditBatch.snapshot === absenceEditSnapshot();
    absenceEditBatch = null;
    if (!reuse && !await automaticBackupBeforeEdit("toggleabsent")) return false;
    if (!absenceEditScopeMatches(scope) || button && !button.isConnected) return false;
    if (typingNow()) { commitFields(); document.activeElement.blur(); }
    const sw = S.shows.find(x=>x.id===S.showId);
    if (!sw) return false;
    const previousAssignments=new Map(SONGS().map(so=>[so.id,{
      lines:so.lines.map((_,i)=>partsOf(so,i).slice()),
      blocks:Object.fromEntries(blocksOf(so).map(b=>[b,blockParts(so,b).slice()]))
    }]));
    const choice=absenceSelectableMembers().find(m=>m.id===id),ids=choice.assignmentIds||[id];
    sw.absent = ids.some(mid=>(sw.absent||[]).includes(mid)) ? sw.absent.filter(mid=>!ids.includes(mid)) : [...new Set([...(sw.absent||[]),...ids])];
    rebuildSubs();
    confirmAbsentAssignments(SONGS(),previousAssignments);
    save(); schedulePush(); render();
    const expected = {...scope,revision:stateRevision,snapshot:absenceEditSnapshot()};
    await saveNow();
    if (!saveErr && absenceEditScopeMatches(expected) && stateRevision === expected.revision) absenceEditBatch = expected;
    if (saveErr) render();
    return !saveErr;
  } finally {
    U.absencePending = false;
    document.querySelectorAll('[data-act="toggleabsent"]').forEach(el=>{el.disabled=false;});
    if (button?.isConnected) { button.textContent=label; button.removeAttribute("aria-busy"); }
    if (typeof warmAbsentExcelExports === "function") warmAbsentExcelExports();
  if (typeof ArrangementVerificationUI !== "undefined") ArrangementVerificationUI.notify();
  }
}

// Read-only view of absence substitutions; use each song's own performance.
function memberDayKey(now = Date.now()) {
  return new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0,10);
}
function memberPerformanceDates(sw) {
  const first = performanceDateOrder(sw);
  if (!first) return [];
  const text = String(sw.date || sw.day || sw.name || "").normalize("NFKC");
  const match = /(?:^|[^0-9])(?:20[0-9]{2}[年/.-][0-9]{1,2}[月/.-][0-9]{1,2}|^\d{4}[月/]\d{1,2}|^\d{6}|[0-9]{1,2}[月/.-][0-9]{1,2})(?:日)?(?![0-9])/.exec(text);
  const tail = match ? text.slice(match.index + match[0].length) : "";
  const joined = /^(?:[.・、,]\s*[0-9]{1,2}(?:日)?(?![0-9/／月部]))+/.exec(tail)?.[0] || "";
  const days = [first.day, ...(joined.match(/[0-9]{1,2}/g) || []).map(Number)];
  const lastDay = new Date(Date.UTC(first.year || 2000,first.month,0)).getUTCDate();
  return [...new Set(days)].filter(day => day >= 1 && day <= lastDay).map(day => ({...first,day}));
}
function memberPerformanceDateOrder(sw) {
  const dates = memberPerformanceDates(sw);
  return dates.length ? dates.reduce((latest,date) => date.day > latest.day ? date : latest) : null;
}
function memberPerformanceIsToday(id = S.showId, now = Date.now()) {
  const sw = S.shows.find(sw => sw.id === id);
  if (!sw) return false;
  const today = memberDayKey(now).split("-").map(Number);
  return memberPerformanceDates(sw).some(date => (!date.year || date.year === today[0]) && date.month === today[1] && date.day === today[2]);
}
let memberVisibleDay = memberDayKey();
function refreshMemberPresentation(resume = false) {
  if (!booted || !VIEW() || preview || document.hidden) return;
  const today = memberDayKey(), changed = today !== memberVisibleDay;
  if (!resume && !changed) return;
  memberVisibleDay = today;
  // Keep a lyric selected by the reader when resuming from another app.
  if (resume && typeof memberLinkedViewer === 'function' && memberLinkedViewer()
      && U.view === "live" && U.memberShowChosen && song()) {
    if (changed) render();
    return;
  }
  if (resume) {
    U.memberShowChosen = false;
    restoreViewSelection(S.showId, true);
    U.summaryReturn = null; U.lyricTarget = null;
  }
  if (U.view === "absent" && !memberCanReviewAssignments()) { U.view = "summary"; U.allShows = false; }
  render();
}
setInterval(() => refreshMemberPresentation(), 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshMemberPresentation(true); });
window.addEventListener("pageshow", () => refreshMemberPresentation(true));
function memberAbsenceNames(id = S.showId) {
  const ids = S.shows.find(sw => sw.id === id)?.absent || [];
  if (!ids.length) return [];
  const formal = viewerMembers().map(m => m.name);
  return [...new Set(absentVersionNames(ids).map(name => {
    const key = viewerMemberName(name), exact = formal.find(full => viewerMemberName(full) === key);
    const matches = formal.filter(full => viewerMemberName(full).startsWith(key));
    return exact || (key && matches.length === 1 ? matches[0] : name);
  }))];
}
function memberAssignmentEndDay(sw, now) {
  const label = sw.endDate || sw.date || sw.day || sw.name || "";
  const dayMs = 86400000;
  const tokyoDay = time => Math.floor((time + 9 * 3600000) / dayMs);
  // Legacy month/day labels have no year. Use the saved show's timestamp to
  // disambiguate New Year when available, without substituting it for a show date.
  const timestamp = Number(sw.ts);
  const anchor = tokyoDay(Number.isFinite(timestamp) && timestamp >= Date.UTC(2000,0,1) && timestamp < Date.UTC(2100,0,1) ? timestamp : now);
  const cache = memberAssignmentEndDay.cache ||= new WeakMap();
  const saved = cache.get(sw);
  if (saved && saved.label === label && saved.anchor === anchor) return saved.end;
  const text = String(label).normalize("NFKC").replace(/[(][月火水木金土日](?:曜(?:日)?)?[)]/g, "");
  const dayNumber = (year,month,day) => {
    const date = new Date(Date.UTC(year,month-1,day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month-1 && date.getUTCDate() === day ? date.getTime()/dayMs : null;
  };
  // Parse the contiguous date expression, leaving titles, show numbers and times alone.
  const first = /(?:^|[^0-9])((?:20\d{2}[年/.-]\d{1,2}[月/.-]\d{1,2}|^\d{6}|^\d{4}[月/]\d{1,2}|\d{1,2}[月/]\d{1,2})日?)(?!\d)/.exec(text);
  const date = first && performanceDateOrder({date:first[1]});
  let end = null;
  if (date) {
    let {year,month,day} = date;
    if (!year) {
      const anchorYear = new Date(anchor*dayMs).getUTCFullYear();
      const nearby = [anchorYear,anchorYear-1,anchorYear+1].map(y=>({year:y,end:dayNumber(y,month,day)}))
        .filter(candidate=>candidate.end!==null).sort((a,b)=>Math.abs(a.end-anchor)-Math.abs(b.end-anchor));
      year = nearby[0]?.year;
    }
    if (year) end = dayNumber(year,month,day);
    let tail = text.slice(first.index + first[0].length);
    while (end !== null) {
      const next = /^\s*[.・、,〜~–—-]\s*(?:(20\d{2})[年/.-](\d{1,2})[月/.-]|(\d{1,2})[月/])?(\d{1,2})日?(?![\d部月/])/u.exec(tail);
      if (!next) break;
      const explicitMonth = next[2] || next[3];
      const nextMonth = explicitMonth ? Number(explicitMonth) : month;
      const nextYear = next[1] ? Number(next[1]) : year + Number(!!explicitMonth && nextMonth < month);
      const value = dayNumber(nextYear,nextMonth,Number(next[4]));
      if (value === null || value < end) break;
      end = value; year = nextYear; month = nextMonth;
      tail = tail.slice(next[0].length);
    }
  }
  cache.set(sw,{label,anchor,end});
  return end;
}
function memberCanReviewAssignments(id = S.showId, now = Date.now()) {
  const sw = S.shows.find(show=>show.id===id);
  if (!sw || sw.hidden) return false;
  const end = memberAssignmentEndDay(sw,now);
  if (end !== null) return Math.floor((now + 9 * 3600000)/86400000) <= end;
  // A legacy undated absence still needs its named replacement arrangement.
  return Array.isArray(sw.absent) && sw.absent.some(mid=>!!member(mid)?.name);
}
function memberReviewNav() {
  if (!VIEW() || U.allShows || !memberCanReviewAssignments()) return "";
  const current = S.shows.find(sw => sw.id === S.showId);
  const absent = memberAbsenceNames(current.id);
  if (!absent.length && !SONGS().some(so => memberAbsenceChanges(so).length)) return "";
  return '<div class="member-review-nav"><button class="member-change-alert" data-act="goabsent" data-id="'+h(current.id)+'">'
    + (absent.length ? '欠席歌割<span class="member-absent-names">'+h(absent.join("・"))+'が欠席</span>' : '歌割変更') + '</button></div>';
}

function recordAssignmentChange(so,kind,index,after,all) {
  if(!so)return;
  const before=kind === "blocks" ? (so.blocks || {})[index] || [] : (so.lines[index] || {}).parts || [];
  const key=(so.showId || S.showId)+"|"+so.id;
  S.assignmentEdits ||= {};
  const edits=S.assignmentEdits[key] ||= {lines:{},blocks:{}};
  edits[kind] ||= {};
  const text=kind==='lines'?String(so.lines[index]?.t || ''):undefined;
  const isAll=all===true || all===undefined && typeof AbsenceChanges!=='undefined' && AbsenceChanges.all(edits[kind][index],before,after,text);
  if(!isAll && new Set(before).size === new Set(after).size && before.every(id=>after.includes(id)))delete edits[kind][index];
  else edits[kind][index]={before:before.slice(),after:after.slice(),...(kind === "lines" ? {text} : {}),...(isAll?{all:true}:{})};
}
// Explicit absence edits and successful Excel creation both confirm the
// resulting assignments. Passive import/rebuild and idle preparation do not.
function confirmAbsentAssignments(songs,previous) {
  if(VIEW() || preview || !recordingInboxCanWrite() || typeof AbsenceChanges === "undefined")return false;
  const before=JSON.stringify(S.assignmentEdits || {});
  const same=(a,b)=>a.length===b.length&&a.every(id=>b.includes(id));
  for(const so of songs){
    if(!S.songs.includes(so))continue;
    if(previous){
      const old=previous.get(so.id);if(!old)continue;
      for(const b of blocksOf(so)){
        const now=blockParts(so,b);
        if(old.blocks[b]&&!same(old.blocks[b],now))recordAssignmentChange(so,"blocks",b,now);
      }
      so.lines.forEach((line,i)=>{
        if(blockOf(so,i)&&!Array.isArray(S.subs?.[(so.showId || S.showId)+"|"+so.id]?.[i]))return;
        const now=partsOf(so,i);
        if(old.lines[i]&&!same(old.lines[i],now))recordAssignmentChange(so,"lines",i,now);
      });
    }else{
      const key=(so.showId || S.showId)+"|"+so.id;
      const entries=AbsenceChanges.entries(so,{absent:absentIds(so.showId),subs:S.subs?.[key] || {},gsubs:S.gsubs?.[key] || {},includeGroupReductions:true});
      for(const entry of entries){
        if(entry.status!=="changed")continue;
        if(entry.kind==="block")recordAssignmentChange(so,"blocks",entry.label,entry.after);
        else for(const i of entry.lineIndices)recordAssignmentChange(so,"lines",i,entry.after);
      }
    }
  }
  return before!==JSON.stringify(S.assignmentEdits || {});
}
function memberAbsenceContext(so) {
  const sid=so.showId || S.showId, key=sid+"|"+so.id;
  return {absent:absentIds(sid),subs:(S.subs || {})[key] || {},gsubs:(S.gsubs || {})[key] || {},requireConfirmed:true,acceptActiveAbsence:true,edits:(S.assignmentEdits || {})[key] || {}};
}
function memberAbsenceChanges(so, memberId="", byMember=false) {
  if (typeof AbsenceChanges === "undefined") return [];
  const selectedIds=memberId?viewerMemberIds(memberId):[],formal=viewerMembers();
  return AbsenceChanges.entries(so,{...memberAbsenceContext(so),includeGroupReductions:true})
    .filter(entry=>entry.status === "changed")
    .map(entry=>{
      const before=viewerAssignmentIds(entry.before,so,true,formal),after=viewerAssignmentIds(entry.after,so,false,formal);
      return {...entry,before,after,involved:[...new Set(before.concat(after))],added:after.filter(id=>!before.includes(id)),removed:before.filter(id=>!after.includes(id)),
        beforeMain:viewerAssignmentIds(entry.beforeMain,so,true,formal),beforeExtra:viewerAssignmentIds(entry.beforeExtra,so,true,formal),
        afterMain:viewerAssignmentIds(entry.afterMain,so,false,formal),afterExtra:viewerAssignmentIds(entry.afterExtra,so,false,formal)};
    })
    .filter(entry=>entry.afterLabel || entry.added.length||entry.removed.length)
    .filter(entry=>memberId ? selectedIds.some(id=>AbsenceChanges.forMember(entry,id))
      : !byMember || entry.involved.some(id=>AbsenceChanges.forMember(entry,id)));
}
function absenceSelectableMembers() {
  const allowed=new Map();
  SONGS().forEach(so=>{
    const candidates=assignmentMembers(so);
    const eligible=typeof AbsenceChanges === "undefined" ? candidates
      : AbsenceChanges.eligibleMembers(candidates,{blockLabels:Object.keys(so.blocks || {})});
    eligible.forEach(m=>allowed.set(m.id,m));
  });
  const order=viewerMembers().map(m=>m.id);
  return [...allowed.values()].sort((a,b)=>(order.includes(a.id)?order.indexOf(a.id):order.length)-(order.includes(b.id)?order.indexOf(b.id):order.length));
}
function memberAbsenceRows(so, entries, memberId="") {
  const assignment=(main,extra,original=false)=>{
    const display=ids=>VIEW()?viewerAssignmentNames(ids,so,original):names(ids);
    return (display(main)||"—")+(extra.length?"　ハモ "+display(extra):"");
  };
  const selectedIds=new Set(memberId?viewerMemberIds(memberId):[]);
  return entries.map(entry=>{
    const status=entry.status==="need" ? "調整中" : !memberId ? "変更"
      : entry.added.some(id=>selectedIds.has(id)) ? "新しく担当" : entry.removed.some(id=>selectedIds.has(id)) ? "担当から外れます" : "一緒に歌うメンバーが変更";
    const content='<span class="member-note-top"><span class="member-note-location">'+h(entry.kind==="block" ? "ブロック "+entry.label : rowNo(so,entry.lineIdx)+"行目"+(entry.lineIndices.length>1 ? "から "+entry.lineIndices.length+"行" : ""))+'</span><span class="member-note-tag">'+status+'</span></span>'
      +'<span class="member-note-members"><span>変更前</span><span>'+h(assignment(entry.beforeMain,entry.beforeExtra,true))+'</span></span>'
      +'<span class="member-note-members"><span>変更後</span><span>'+h(entry.afterLabel || assignment(entry.afterMain,entry.afterExtra))+'</span></span>'
      +(entry.text ? '<span class="member-lyric" style="display:block;white-space:pre-wrap;overflow-wrap:anywhere">'+h(entry.text)+'</span>' : '');
    const attrs=' class="member-note member-note-link member-absence-change" data-absence-status="'+entry.status+'"';
    return Number.isInteger(entry.lineIdx)
      ? '<button'+attrs+' data-act="summary-note" data-id="'+h(so.id)+'" data-i="'+entry.lineIdx+'">'+content+'<span class="sr-only">歌詞で見る</span></button>'
      : '<div'+attrs+'>'+content+'</div>';
  }).join("");
}
function viewMemberAbsence() {
  if (!memberCanReviewAssignments(S.showId)) return viewSummary();
  const showPicker = summaryShowPicker();
  const selected=restoreViewerMember(), byMember=!!selected;
  const memberId=byMember && selected ? selected.id : "";
  const picker='<label class="summary-show-picker member-picker"><span>メンバー</span><select id="summary-member" aria-label="メンバー"><option value="">全員</option>'+viewerMembers().map(m=>'<option value="'+h(m.id)+'" '+(selected?.id===m.id ? 'selected' : '')+'>'+h(compactMemberLabel(m.name))+'</option>').join("")+'</select></label>';
  const cards=SONGS().map(so=>{
    const changes=memberAbsenceChanges(so,memberId,byMember);
    return changes.length ? '<section class="card member-song"><div class="member-song-head"><h3>'+h(songName(so))+'</h3></div>'+memberAbsenceRows(so,changes,memberId)+'</section>' : '';
  }).join("");
  return '<div class="hd"><button class="ic" data-act="go-live" aria-label="歌詞に戻る">‹</button><b>歌割変更</b><span class="grow"></span><span class="trunc">'+h(showName())+'</span></div>'
    +'<div class="scroll pad"><p class="member-hint">変更後の担当を確認してください。</p>'+showPicker+picker
    +(byMember ? '<p class="member-hint">3人以上のユニゾンは「全員」で確認できます。</p>' : '')
    +(memberAbsenceNames().length ? '<div class="card member-absence-roster">'+h(memberAbsenceNames().join("・"))+'が欠席</div>' : "")
    +(cards || '<p class="member-empty">'+(memberId ? h(compactMemberLabel(selected.name))+"さんに関わる" : "")+'歌割の変更はありません。</p>')+'</div>';
}

/* ---- 欠席対応 ---- */
function viewAbsent() {
  if (VIEW()) return viewMemberAbsence();
  const ab = absentIds();
  const chips = absenceSelectableMembers()
    .map((m) => `<button class="chip sm" data-act="toggleabsent" data-id="${m.id}" ${U.absencePending ? "disabled" : ""}
      style="${(m.assignmentIds||[m.id]).some(id=>ab.includes(id)) ? "background:var(--bad);color:#0A0A0A" : ""}">${h(compactMemberLabel(m.name))}</button>`).join("");

  const body = !ab.length ? `<p style="padding:40px;text-align:center;color:var(--dim);font-size:14px">${VIEW() ? "歌割の変更はありません" : "上から欠席者を選んでください"}</p>`
    : SONGS().map((so) => {
      // 同じ歌割が続く行はひとまとめにして、一度で直せるようにする
      // ブロックの変更を先に出す
      const brows = blocksOf(so).map((b) => {
        const st3 = blockStatus(so, b);
        if (st3 !== "need" && st3 !== "changed") return "";
        const col = st3 === "need" ? "var(--bad)" : "#F0B23C";
        const indices=so.lines.flatMap((line,i)=>!line.cut&&!line.gap&&blockOf(so,i)===b?[i]:[]);
        const content=`${h(names((so.blocks || {})[b] || []))} → <b>${h((assignmentIsAll(so,"blocks",b) ? "全" : names(blockParts(so, b))) || "—")}</b>`;
        return `<div class="row owner-absence-row"
          style="width:100%;text-align:left;padding:8px 10px;margin-bottom:6px;border-radius:10px;
                 background:color-mix(in srgb,${col} 16%,transparent);box-shadow:inset 2px 0 0 ${col}">
          <button class="absence-assignment" data-act="assignblock" data-id="${so.id}" data-b="${h(b)}" style="color:${col}">ブロック ${h(b)}</button>
          ${indices.length?`<button class="grow trunc absence-lyric-link" data-act="absence-lyrics" data-id="${so.id}" data-idx="${indices.join(',')}" data-block="${h(b)}" aria-label="ブロック${h(b)}の歌詞を開く">${content}</button>`:`<span class="grow">${content}</span>`}
        </div>`;
      }).join("");

      const runs = [];
      const seen2 = new Set();
      so.lines.forEach((l, i) => {
        const st2 = lineStatus(so, i);
        if ((st2 !== "need" && st2 !== "changed") || seen2.has(i)) return;
        const idx = runAt(so, i);
        idx.forEach((j) => seen2.add(j));
        runs.push({ st: st2, idx });
      });
      const rows = runs.map((r) => {
        const col = r.st === "need" ? "var(--bad)" : "#F0B23C";
        const i0 = r.idx[0];
        const now = assignmentIsAll(so,"lines",i0) ? "全" : names(partsOf(so, i0)) || "—";
        const txt = r.idx.map((i) => so.lines[i].t).join(" / ");
        return `<div class="row owner-absence-row"
          style="width:100%;text-align:left;padding:8px 10px;margin-bottom:6px;border-radius:10px;
                 background:color-mix(in srgb,${col} 16%,transparent);box-shadow:inset 2px 0 0 ${col}">
          <button class="absence-assignment" data-act="assign" data-id="${so.id}" data-i="${i0}" data-idx="${r.idx.join(",")}" style="color:${col}">${h(so.lines[i0].label || "続き")}${r.idx.length > 1 ? `<br>${r.idx.length}行` : ""} → ${h(now)}</button>
          <button class="grow trunc absence-lyric-link" data-act="absence-lyrics" data-id="${so.id}" data-i="${i0}" data-idx="${r.idx.join(",")}" aria-label="${h(txt)}の歌詞を開く">${h(txt)}</button>
        </div>`;
      }).join("");
      if (!rows && !brows) return "";
      const need = so.lines.filter((l, i) => lineStatus(so, i) === "need").length
        + blocksOf(so).filter((b) => blockStatus(so, b) === "need").length;
      return `<div class="card"><div class="row" style="margin-bottom:8px">
          <b class="grow trunc">${h(songName(so))}</b>
          ${need ? `<span style="font-size:11px;color:var(--bad)">未決 ${need}</span>`
                 : `<span style="font-size:11px;color:var(--good)">完了</span>`}
          <button class="chip sm" data-act="xlsout" data-id="${so.id}" aria-label="${h(songName(so))}をExcelにする">Excel</button>
        </div>${brows}${rows}</div>`;
    }).join("");

  return `
  <div class="hd"><button class="ic" data-act="go-live">‹</button><b>${VIEW() ? "歌割の変更" : "欠席対応"}</b>
    <span class="grow"></span>
    <span style="font-size:11px;color:var(--dim)" class="trunc">${h(showName())}</span></div>
  <div class="scroll pad">
    ${VIEW() ? `<div class="card"><div style="font-size:12px;color:var(--dim)">${ab.length ? h(absentVersionNames(ab).join("・")) + " が欠席" : "欠席なし"}</div></div>`
      : `<div class="card"><h4 style="font-size:11px;color:var(--dim);margin-bottom:8px">欠席するメンバー</h4>
      <div class="chips">${chips || ``}</div>
      ${ab.length ? `<div class="row" style="margin-top:10px;font-size:12px">
        <span class="grow"><b style="color:var(--bad)">未決 ${needCount()}</b>　<b style="color:#F0B23C">変更済 ${changedCount()}</b>${libFrom ? `　<span style="color:var(--good)">前回：${h(libFrom)}</span>` : ""}</span>
        <button class="chip sm" data-act="xlsall">まとめてExcel</button>
        <button class="chip sm" data-act="resetsubs" style="color:var(--dim)">やり直す</button></div>` : ""}
    </div>`}
    ${body}
    <div style="height:40px"></div>
  </div>`;
}

/* ---- レコーディングの設定 ---- */
// Shared settings renderers only describe existing state; they never migrate or delete data.
function storageSettingsHTML() {
  if (!saveErr && !arguments[0] && typeof document!=='undefined' && document.addEventListener) {
    return '<details class="practice-tools card" data-settings-panel="storage" data-storage-lazy><summary>保存容量・以前の保存データ</summary></details>';
  }
  return `
    <details class="practice-tools card" data-settings-panel="storage" ${saveErr ? "open" : ""}><summary>${saveErr ? "保存できていません・保存領域を確認" : "保存容量・以前の保存データ"}</summary>
      ${(() => {
        // Safariは保存領域を「この場所ぜんぶ」で数える。今のデータだけ見ても実態は分からない。
        const enc = new TextEncoder();
        let total = 0;
        const stray = [];
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            const v = localStorage.getItem(k) || "";
            const b = enc.encode(k).length + enc.encode(v).length;
            total += b;
            if (k.indexOf(KEY + ":broken:") === 0) {
              const at = Number(k.split(":broken:")[1] || 0);
              let n = null;
              try { const o = JSON.parse(v); n = { sh: (o.shows || []).length, sg: (o.songs || []).length, nt: (o.notes || []).length }; }
              catch (e) { /* 読めなくても大きさは分かる */ }
              stray.push({ k, at, b, n });
            }
          }
        } catch (e) { /* 数えられない端末もある */ }
        stray.sort((a, b2) => b2.at - a.at);
        const mb = (x) => (x / 1048576).toFixed(2);
        const cur = enc.encode(JSON.stringify(packState(S))).length;
        const over = saveErr;
        return `<div class="row" style="margin-bottom:6px">
          <span class="grow" style="font-size:13px">いまのデータ</span>
          <span style="font-size:13px;color:${over ? "var(--bad)" : "var(--dim)"};font-weight:700">${mb(cur)} MB</span>
        </div>
        <div style="font-size:11px;color:var(--dim);line-height:1.7;margin-bottom:${stray.length || total ? 10 : 0}px">
          公演${S.shows.length}件・LIVE曲${S.songs.length}件・REC曲${(S.rsongs || []).length}件・記録${S.notes.length}件<br>
          ${idbOK ? "保存先は端末のデータベースです。大切な内容はファイルにも保存してください。"
                  : "<b style=\"color:var(--bad)\">この端末ではデータベースが使えず、上限5MBの場所に保存しています。</b>"}
          ${over ? "<br><b style=\"color:var(--bad)\">いま保存できていません。</b>" : ""}
        </div>
        ${total ? `<div style="font-size:11px;color:var(--dim);margin-bottom:8px">従来の保存領域に ${mb(total)} MB 残っています。復元用の原本は保持しています。</div>` : ""}
        ${over ? `<button class="primary" data-act="shrinknow" style="margin-bottom:10px">いま空きを作る（古い公演を消す）</button>` : ""}
        ${stray.length ? `<div style="font-size:11px;color:var(--accent);margin-bottom:6px">
          取り残しのデータが ${stray.length}件 あります（合計 ${mb(stray.reduce((a, x) => a + x.b, 0))} MB）。<br>
          読み込みでつまずいた時に、消さずに横へ避けたものです。中身が残っていれば戻せます。</div>
        ${stray.map((x) => `<div class="row card" style="padding:8px 10px;margin-bottom:6px">
          <div class="grow" style="min-width:0">
            <div style="font-size:12px">${x.at ? new Date(x.at).toLocaleString("ja-JP") : "日時不明"}　${mb(x.b)} MB</div>
            <div style="font-size:11px;color:var(--dim)">${x.n ? `公演${x.n.sh}件・曲${x.n.sg}件・記録${x.n.nt}件` : "中身を読み取れません"}</div>
          </div>
          ${x.n && (x.n.sg || x.n.nt) ? `<button class="chip sm" data-act="strayuse" data-id="${h(x.k)}">戻す</button>` : ""}
          <button class="chip sm" data-act="straydel" data-id="${h(x.k)}" style="color:var(--bad)">消す</button>
        </div>`).join("")}` : ""}`;
      })()}
    </details>`;
}

document.addEventListener('toggle',event=>{
  const el=event.target;
  if(!el?.open||!el.matches?.('details[data-storage-lazy]')||!el.isConnected)return;
  const content=document.createElement('template');
  content.innerHTML=storageSettingsHTML(true).trim();
  el.removeAttribute('data-storage-lazy');
  el.replaceChildren(...content.content.firstElementChild.childNodes);
},true);
function practiceToolsSettingsHTML() {
  return `<h4 class="head">練習ツール</h4>
    <details class="practice-tools card" data-settings-panel="practice"><summary>鍵盤・メトロノーム</summary>
      <h4 class="head">音を確かめる</h4>
      <div class="card">${pianoHTML(null)}</div>
      <h4 class="head">メトロノーム</h4>
      ${metroHTML()}
    </details>`;
}

function backupSettingsHTML() {
  const status = typeof ownerLightMode==='function' && ownerLightMode() ? '軽量モードのため自動バックアップは休止中です。'
    : startupRecoveryNetworkHold ? "クラウド保存・他端末同期は停止中。ファイルに保存できます。" + (S.bkError ? " 前回の保存：" + S.bkError : "")
    : backupInFlight ? "バックアップ中…" : S.bkError ? "クラウド保存に失敗しました：" + S.bkError
    : !S.ghToken ? "クラウド未接続。ファイルで保存できます。"
    : S.bkAt ? "クラウド保存：" + new Date(S.bkAt).toLocaleString("ja-JP") + (bkSignature() !== S.bkHash ? "（未保存の変更あり）" : "")
    : "クラウドにはまだ保存されていません";
  const fileOnly = startupRecoveryNetworkHold || !S.ghToken;
  return `<h4 class="head">データの保存</h4><div data-settings-panel="data-save"><div class="card">
    <p class="note" role="status" ${S.bkError ? 'style="color:var(--bad)"' : ""}>${h(status)}</p>
    <button class="ghost" data-act="bkfile" ${backupInFlight ? "disabled" : ""}>ファイルに保存</button>
    ${!fileOnly && S.bkGistId ? '<button class="primary" data-act="bknow" '+(backupInFlight?'disabled':'')+'>今すぐバックアップ</button>'+(!otherAt?'<button class="ghost" data-act="backup-check">クラウドの保存内容を確認</button>':'') : ''}
    ${!startupRecoveryNetworkHold && (!S.ghToken || !S.bkGistId) ? '<p class="note">既存クラウド保存先への接続をこの端末で確認できていません。</p>' : ''}
    ${otherAt ? `<div role="status" class="card"><b>クラウドとこの端末に違いがあります</b><p class="note">クラウドへの送信は止めています。両方のファイルを保管し、残す内容を確認してください。</p>
      ${syncComparison ? `<p class="note">この端末の公演：${syncComparison.localShows.map(h).join('、')}<br>クラウドの公演：${syncComparison.cloudShows.map(h).join('、')}</p>` : ''}
      <button class="ghost" data-act="backup-check">クラウドをもう一度確認</button></div>` : ''}
  </div>
  ${storageSettingsHTML()}
  ${startupRecoveryNetworkHold ? `<details class="card" data-settings-panel="connection-recovery"><summary>接続・復旧の詳細</summary>${recoveryOriginalBackupHTML()}${typeof RecoveryDelivery !== 'undefined' ? RecoveryDelivery.settingsHTML() : ''}</details>` : ''}
  </div>`;
}

function lyricDisplaySettings() {
  return `<h4 class="head">歌詞の表示</h4><div class="card lyric-settings">
    <div class="row"><span class="grow">文字サイズ</span>
      <button data-act="lyric-smaller" aria-label="歌詞を小さく">−</button><b>${S.size + 6}</b>
      <button data-act="lyric-larger" aria-label="歌詞を大きく">＋</button></div>
    <div class="row"><span class="grow">行間</span>
      ${[[1.6,"標準"],[1.8,"広め"]].map(([v,label]) => `<button data-act="lyric-spacing" data-id="${v}" aria-pressed="${(S.lyricLineHeight || 1.6) === v}">${label}</button>`).join("")}</div>
  </div>`;
}
function memberPreviewSettings() {
  const groups = liveGroups().filter(g => !g.nopub && g.src);
  return `<h4 class="head">メンバー画面</h4><div class="card">
    ${groups.length ? groups.map(g => `<button class="ghost member-preview-link" data-act="pvnow" data-id="${h(g.id)}">${h(groupDisplayName(g))}のメンバー画面を見る</button>`).join("")
      : '<p class="note">グループの自動公開を始めると、配信したメンバー画面を確認できます。</p>'}
  </div>`;
}

function songRenameTarget(menu) {
  if (!menu || menu.kind !== "song-rename" || VIEW() || preview || !recordingInboxCanWrite() || !!S.recMode !== menu.rec) return null;
  const matches = (menu.rec ? S.rsongs : S.songs).filter(so => so.id === menu.id);
  return matches.length === 1 && String(matches[0].title || "") === menu.originalTitle ? matches[0] : null;
}
function openSongRename(menu) {
  if (!menu || U.menu !== menu || VIEW() || preview || !recordingInboxCanWrite() || menu.ids?.length) return false;
  const rec = menu.kind === "rec-song-actions";
  if ((!rec && menu.kind !== "song") || !!S.recMode !== rec) return false;
  const matches = (rec ? S.rsongs : S.songs).filter(so => so.id === menu.id);
  if (matches.length !== 1) return false;
  U.menu = {kind:"song-rename", id:menu.id, rec, originalTitle:String(matches[0].title || "")};
  renderSheet(); return true;
}
function songRenameSheetHTML(menu) {
  const so = songRenameTarget(menu);
  if (!so) return "";
  return `<button class="sp" data-act="closemenu" aria-label="閉じる"></button><div class="sheet organize-sheet" role="dialog" aria-modal="true" aria-label="曲名を変更">
    <div class="row"><b class="grow">曲名を変更</b><button class="chip" data-act="closemenu">閉じる</button></div>
    <form id="song-rename-form" data-save-on-submit><label class="organize-field" for="song-name">曲名<input class="field" id="song-name" value="${h(so.title || "")}" autocomplete="off" required></label>
      <p id="song-name-error" role="alert" class="organize-error" hidden></p><button class="primary" type="submit">保存</button></form>
  </div>`;
}

function recSongActionsHTML(id) {
  const so = S.rsongs.find(x => x.id === id);
  if (!so || VIEW()) return "";
  const action = (act, label, danger = false) => `<button class="organize-action" data-act="${act}" data-id="${h(so.id)}"${danger ? ' style="color:var(--bad)"' : ""}>${label}</button>`;
  return `<button class="sp" data-act="closemenu" aria-label="閉じる"></button><div class="sheet organize-sheet" role="dialog" aria-modal="true" aria-label="曲の操作">
    <div class="row"><b class="grow settings-song-title">${h(so.title)}</b><button class="chip" data-act="closemenu">閉じる</button></div>
    ${(S.plan?.slots || []).some(slot => slot.songId === (typeof recordingPlanSourceId === "function" ? recordingPlanSourceId(so.id) : so.id)) ? action("rec-song-plan", "進行表をひらく") : ""}${action("song-rename", "曲名を変更")}${action("lyric-size", "歌詞の表示範囲を変更")}${action("rpdf", "PDFにする")}${action("rec-classify", "日付・アーティストを変更")}${action("rdel", "曲を削除", true)}
  </div>`;
}

function viewSetupRec() {
  const cur = recordingSelectionSongs();
  const songRow = (x, dates) => `<div class="row card settings-song-row" data-rec-song="${h(x.id)}" style="margin-bottom:8px;padding:10px 12px;${x.id === S.rsongId ? "outline:1px solid var(--accent)" : ""}">
      <button class="grow settings-song-select" data-act="ruse" data-id="${x.id}">
        <div class="settings-song-title" style="${x.id === S.rsongId ? "color:var(--accent)" : ""}">${h(x.title)}</div>
        ${recordingBrowseSongMeta(x, dates)}
        <div class="trunc" style="font-size:11px;color:var(--dim)">${x.lines.filter((l) => !l.gap).length}行${x.cols > 1 ? ` ・ ${x.cols}段` : ""}</div>
      </button>
      <button class="organize-more" data-act="rec-song-actions" data-id="${x.id}" aria-label="${h(x.title)}の操作">⋯</button>
    </div>`;
  const list = recordingBrowseHTML(cur, songRow);

  return `
  <div class="hd"><button class="ic" data-act="go-live">‹</button><b>設定</b>
    <span class="grow"></span>
    ${U.busy ? `<span style="font-size:12px;color:var(--accent)">${h(U.busy)}</span>`
             : `<button data-act="recon" class="chip sm" style="color:var(--accent)">LIVEへ切替</button>`}</div>
  <div class="scroll pad">
    <section data-settings-panel="rec-materials">
    ${recordingGroupSelector()}
    <h4 class="head">曲</h4>
    ${recordingBrowseControlsHTML()}
    <div data-rec-day-shelf></div>
    ${list || `<p class="note">曲がありません</p>`}
    <div class="card"><button class="primary" data-act="rpick">歌割り・歌詞ファイルを読み込む（Word/PDF/Excel）</button><button class="ghost" data-act="excel-reattach-all">元Excelをまとめてリンク</button>${typeof PrivatePreparationUI !== "undefined" ? PrivatePreparationUI.settingsHTML() : ""}</div>

    </section>
    ${recMemberSelector()}
    ${lyricDisplaySettings()}
    <h4 class="head">進行</h4>
    ${recordingPlanEntryHTML()}

    ${practiceToolsSettingsHTML()}

    ${backupSettingsHTML()}

    ${(S.trash || []).length ? `<h4 class="head">ゴミ箱</h4>
    <div class="card"><button class="primary" data-act="gotrash">ゴミ箱（${S.trash.length}件）</button></div>` : ""}


    ${footerHTML()}
    <div style="height:40px"></div>
  </div>`;
}

// REC list layout is a local viewing preference; switching never edits songs.
function recordingBrowseMode() {
  if (["song", "date"].includes(U.recBrowseMode)) return U.recBrowseMode;
  let mode = "song";
  try { if (localStorage.getItem("utacheck.recBrowseMode") === "date") mode = "date"; } catch (_) {}
  U.recBrowseMode = mode; return mode;
}
function selectRecordingBrowseMode(mode) {
  if (!S.recMode || !["song", "date"].includes(mode)) return false;
  U.recBrowseMode = mode;
  try { recordingInboxStorageSet("utacheck.recBrowseMode", mode); } catch (_) {}
  render(); if (U.picker) renderSheet(); return true;
}
function recordingBrowseControlsHTML() {
  const mode = recordingBrowseMode();
  return `<div class="rec-browse-tools"><div class="chips" role="group" aria-label="RECの表示">${[["song", "曲ごと"], ["date", "REC日"]].map(([id, label]) => `<button class="chip" data-act="rec-browse-mode" data-id="${id}" aria-pressed="${mode === id}">${label}</button>`).join("")}</div><p class="note">新しいREC日から表示</p></div>`;
}
function recordingBrowseSongMeta(song, dates) {
  const artist = recordingClassification(song).artist;
  return `<span class="rec-browse-meta">${h(artist)}${dates?.length ? " · " + dates.map(date => h(date.label)).join("・") : ""}</span>`;
}
function recordingBrowseHTML(list, row) {
  if (!list.length) return "";
  if (recordingBrowseMode() === "song") return `<div data-rec-browse="song">${recordingBrowseEntries(list).map(entry => row(entry.song, entry.dates)).join("")}</div>`;
  return `<div data-rec-browse="date">${recordingBrowseDateGroups(list).map(group => `<section class="rec-browse-date" data-rec-date="${h(group.key)}"><div class="rec-browse-date-heading"><h4>${h(group.label)}</h4><span>${group.songs.length}曲</span></div>${group.songs.map(song => row(song, [])).join("")}</section>`).join("")}</div>`;
}

// REC browsing is personal and independent of LIVE delivery destinations.
// Existing IDs, folders and group membership are retained; dates are never
// inferred from file creation times, nearby sessions, or title suffixes.
function recordingClassification(so) {
  const folder = String(so.folder || "").trim();
  const g = S.groups.find(x => x.id === so.groupId);
  const groupName = String(g?.name || "").trim();
  const datedFolder = folder.match(/^(.*?)\s+((?:20\d{2}[年\/.-])?\d{1,2}[月\/]\d{1,2}.*)$/);
  const recGroup = groupName.match(/^(.*?)\s*[（(]([^）)]*REC[^）)]*)[）)]$/i);
  const artist = String(so.recArtist || so.artist || datedFolder?.[1] || recGroup?.[1] || "").trim() || "アーティスト未設定";
  const explicit = so.recSession && typeof so.recSession === 'object' ? so.recSession : null;
  const label = String(explicit?.label || datedFolder?.[2] || recGroup?.[2] || "").trim() || "日付未設定";
  // Only a shared explicit session or an existing shared folder proves grouping.
  const session = explicit?.id ? "session:" + explicit.id : datedFolder ? "folder:" + so.groupId + ":" + folder : recGroup ? "group:" + so.groupId : "song:" + so.id;
  return {artist, session, label};
}
function recordingSelectionSongs() {
  const selected = U.recArtistFilter || "";
  return S.rsongs.filter(x => (!selected || recordingClassification(x).artist === selected)
    && (typeof recordingScheduleBackingHidden !== 'function' || !recordingScheduleBackingHidden(x)));
}
function recordingDateInfo(label) {
  const text=String(label || '').normalize('NFKC').trim();
  const first=performanceDateOrder({name:text});
  const unknown=()=>({label:text || '日付未設定',dateLabel:'日付未設定',date:null});
  if (!first) return unknown();
  const full=(first.year ? /(^|[^0-9])((20\d{2})[年/.-](\d{1,2})[月/.-](\d{1,2})日?)/ : /(^|[^0-9])((\d{1,2})[月/](\d{1,2})日?)/).exec(text);
  const compact=!full && /^(\d{2})(\d{2})(\d{2})(?!\d)/.exec(text);
  if (!full && !compact) return unknown();
  const start=full ? full.index+full[1].length : 0, end=full ? start+full[2].length : compact[0].length;
  const after=text.slice(end), range=/^(\s*[・〜~～–-]\s*)(\d{1,2})(?:日)?(\s+[^0-9]*)?$/.exec(after);
  const last=range ? Number(range[2]) : first.day;
  if (last < first.day || last > new Date(Date.UTC(first.year || 2000,first.month,0)).getUTCDate()) return unknown();
  if (!range && /^\s*[・〜~～–-]/.test(after)) return unknown();
  const day=n=>(first.year ? String(first.year)+'/' : '')+String(first.month).padStart(2,'0')+'/'+String(n).padStart(2,'0');
  const dateLabel=day(first.day)+(range ? range[1].trim()+day(last) : '')+(first.year ? '' : '（年未設定）');
  return {label:text.slice(0,start)+dateLabel+(range ? range[3] || '' : after),dateLabel,date:{...first,day:last}};
}
function recordingBrowseDate(year, month, day) {
  const y = year == null ? null : Number(year), m = Number(month), d = Number(day);
  if ((y != null && (!Number.isInteger(y) || y < 2000 || y > 2099)) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  const stamp = new Date(Date.UTC(y || 2000, m - 1, d));
  if (stamp.getUTCFullYear() !== (y || 2000) || stamp.getUTCMonth() !== m - 1 || stamp.getUTCDate() !== d) return null;
  const md = String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  return {key: y == null ? '--' + md : y + '-' + md, label: (y == null ? '' : y + '/') + md.replace('-', '/') + (y == null ? '（年未設定）' : ''), date: {year:y, month:m, day:d}};
}
function recordingBrowseDateCompare(a, b) {
  if (!a?.date || !b?.date) return Number(!!b?.date) - Number(!!a?.date);
  return Number(!!b.date.year) - Number(!!a.date.year) || Number(b.date.year || 0) - Number(a.date.year || 0)
    || b.date.month - a.date.month || b.date.day - a.date.day;
}
// Parse only explicit dates. A middle dot lists days; a range includes its
// intervening days. Invalid or incomplete expressions never yield partial dates.
function recordingBrowseLabelDates(label) {
  const text = String(label || '').normalize('NFKC').replace(/[（(][月火水木金土日](?:曜(?:日)?)?[)）]/g, '').trim();
  const start = /(?:^|[^0-9])((?:\d{4}[年/.-]\d{1,2}[月/.-]\d{1,2}|\d{1,2}[月/]\d{1,2}|^\d{6})(?:日)?)(?!\d)/.exec(text);
  if (!start) return [];
  let rest = text.slice(start.index + start[0].length - start[1].length), previous = null;
  const dates = [];
  function take() {
    let match, date;
    if ((match = /^(\d{4})[年/.-](\d{1,2})[月/.-](\d{1,2})日?(?!\d)/.exec(rest))) date = recordingBrowseDate(match[1], match[2], match[3]);
    else if (!previous && (match = /^(\d{2})(\d{2})(\d{2})(?!\d)/.exec(rest))) date = recordingBrowseDate(2000 + Number(match[1]), match[2], match[3]);
    else if ((match = /^(\d{1,2})[月/](\d{1,2})日?(?!\d)/.exec(rest))) date = recordingBrowseDate(previous?.date.year, match[1], match[2]);
    else if (previous && (match = /^(\d{1,2})日?(?!\d)/.exec(rest))) date = recordingBrowseDate(previous.date.year, previous.date.month, match[1]);
    if (!match || !date) return null;
    rest = rest.slice(match[0].length);
    return date;
  }
  previous = take();
  if (!previous) return [];
  dates.push(previous);
  while (rest.trim()) {
    if (!/[0-9]/.test(rest)) {
      if (/[・、,.\/〜~～–—-]/.test(rest)) return [];
      break;
    }
    const separator = /^\s*([・、,.〜~～–—-])\s*/.exec(rest);
    if (!separator) return [];
    rest = rest.slice(separator[0].length);
    const next = take();
    if (!next) return [];
    if (/[〜~～–—-]/.test(separator[1])) {
      if (!!previous.date.year !== !!next.date.year) return [];
      const first = Date.UTC(previous.date.year || 2000, previous.date.month - 1, previous.date.day);
      const last = Date.UTC(next.date.year || 2000, next.date.month - 1, next.date.day);
      const days = (last - first) / 86400000;
      if (days < 0 || days > 366) return [];
      for (let day = 1; day <= days; day++) {
        const date = new Date(first + day * 86400000);
        dates.push(recordingBrowseDate(previous.date.year == null ? null : date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()));
      }
    } else dates.push(next);
    previous = next;
  }
  return [...new Map(dates.map(date => [date.key, date])).values()].sort(recordingBrowseDateCompare);
}
function recordingBrowseDates(song) {
  const labeled = recordingBrowseLabelDates(recordingClassification(song).label);
  const dated = labeled.filter(item => item.date.year != null);
  if (dated.length) return dated;
  const planned = [];
  const scheduleId = typeof recordingPlanSourceId === "function" ? recordingPlanSourceId(song.id) : song.id;
  for (const slot of S.plan?.slots || []) {
    if (!song.id || slot.songId !== scheduleId) continue;
    let match, date;
    if (slot.date) {
      match = /^(20\d{2})-(\d{2})-(\d{2})$/.exec(String(slot.date));
      if (match) date = recordingBrowseDate(match[1], match[2], match[3]);
    } else if ((match = /^(\d{1,2})\/(\d{1,2})$/.exec(String(slot.day || ''))) && Number.isInteger(Number(S.plan.year)) && Number(S.plan.year) >= 2000 && Number(S.plan.year) <= 2099) {
      date = recordingBrowseDate(Number(S.plan.year), match[1], match[2]);
    }
    if (date) planned.push(date);
  }
  if (planned.length) return [...new Map(planned.map(date => [date.key, date])).values()].sort(recordingBrowseDateCompare);
  return labeled.length ? labeled : [{key:'undated', label:'日付未設定', date:null}];
}
function recordingBrowseEntries(list) {
  const newest = song => Math.max(0, ...[song.at, song.impAt].map(value => Number.isFinite(Number(value)) ? Number(value) : 0));
  return list.map((song, index) => ({song, dates:recordingBrowseDates(song), index})).sort((a, b) =>
    recordingBrowseDateCompare(a.dates[0], b.dates[0]) || newest(b.song) - newest(a.song) || b.index - a.index
  ).map(({song, dates}) => ({song, dates}));
}
function recordingBrowseDateGroups(list) {
  const groups = new Map();
  for (const entry of recordingBrowseEntries(list)) for (const date of entry.dates) {
    if (!groups.has(date.key)) groups.set(date.key, {...date, songs:[]});
    const songs = groups.get(date.key).songs;
    if (!songs.some(song => song.id === entry.song.id)) songs.push(entry.song);
  }
  return [...groups.values()].sort(recordingBrowseDateCompare);
}
function canonicalRecordingFolderKey(key) {
  try {
    const parts=JSON.parse(key);
    if (!Array.isArray(parts) || ![1,2].includes(parts.length) || parts.some(part=>typeof part!=='string')) return '';
    if (parts.length===1 || parts[1]) return JSON.stringify([String(parts.length===1?parts[0]:parts[1]).trim().normalize('NFC')]);
    return JSON.stringify([parts[0],'']);
  } catch { return ''; }
}
function recordingFolderKey(song) {
  const name=typeof song.recSession?.displayLabel==='string' ? song.recSession.displayLabel.trim().normalize('NFC') : '';
  if (name) return JSON.stringify([name]);
  if (song.recSession?.folderless) return JSON.stringify(['']);
  return JSON.stringify([song.recSession?.folderDate || recordingClassification(song).label,'']);
}
function recordingDateBuckets(list, includeEmpty=true) {
  const dates=new Map();
  list.forEach(so=>{
    const info=recordingClassification(so), key=recordingFolderKey(so), parts=JSON.parse(key);
    const displayLabel=parts.length===1?parts[0]:'', folderless=parts.length===1&&!displayLabel;
    const date=recordingDateInfo(parts.length===2?parts[0]:info.label);
    if (!dates.has(key)) dates.set(key,{key,label:folderless?'フォルダなし':date.label,dateLabel:date.dateLabel,date:folderless?null:date.date,displayLabel,folderless,artists:new Map(),songs:[]});
    const bucket=dates.get(key);bucket.songs.push(so);
    if (displayLabel) bucket.date=performanceSelectionOrder([bucket,{date:date.date}],item=>item.date)[0].date;
    if (!bucket.artists.has(info.artist)) bucket.artists.set(info.artist,[]);
    bucket.artists.get(info.artist).push(so);
  });
  for (const raw of includeEmpty ? S.recordingFolders || [] : []) {
    if(typeof raw!=='string')continue;
    const name=raw.trim().normalize('NFC'),key=JSON.stringify([name]);
    if(name && !dates.has(key) && !(S.rsongs || []).some(song=>recordingFolderKey(song)===key))
      dates.set(key,{key,label:name,dateLabel:'',date:null,displayLabel:name,folderless:false,artists:new Map(),songs:[]});
  }
  const sorted=performanceSelectionOrder([...dates.values()],bucket=>bucket.date).sort((a,b)=>Number(a.folderless)-Number(b.folderless));
  const saved=S.recordingDateFolderOrders?.[JSON.stringify([U.recArtistFilter || ""])];
  if (!Array.isArray(saved)) return sorted;
  const keys=[...new Set(saved.map(canonicalRecordingFolderKey).filter(Boolean))],order=new Map(keys.map((key,index)=>[key,index]));
  return sorted.sort((a,b)=>Number(a.folderless)-Number(b.folderless) || (order.get(a.key) ?? Infinity)-(order.get(b.key) ?? Infinity));
}
function recordingDateHeading(bucket) {
  return bucket.displayLabel || bucket.label;
}
function recordingLibraryHTML(list, row, options={}) {
  const editable=!!options.editable && !VIEW() && !preview && S.recMode && recordingInboxCanWrite();
  const scope=U.recArtistFilter || '', remembered=U.recordingFolderOpen;
  return recordingDateBuckets(list,editable).map(date=>{
    const key=JSON.stringify([scope,date.key]), title=recordingDateHeading(date);
    const open=remembered?.songId===S.rsongId && Object.prototype.hasOwnProperty.call(remembered.folders,key)
      ? remembered.folders[key] : date.songs.some(so=>so.id===S.rsongId);
    const controls=editable && !date.folderless;
    return `<details class="card rec-date" data-recording-folder="${h(date.key)}" data-recording-scope="${h(scope)}" ${editable ? `data-drop="rd:${h(date.key)}"` : ''} ${open ? 'open' : ''}>
      <summary>${controls ? `<span class="grip" data-drag="rec-date:${h(date.key)}" title="ドラッグして並べ替え" aria-label="${h(title)}を並べ替え">⣿</span>` : ''}<span class="performance-folder-name">${h(title)}</span><span class="performance-folder-count">${date.songs.length ? date.songs.length+'曲' : '空'}</span>${controls ? `<button class="organize-more" data-act="rec-date-actions" data-id="${h(date.key)}" aria-label="${h(title)}の操作">⋯</button>` : ''}</summary>
      ${[...date.artists].map(([artist,songs])=>'<section class="rec-artist"><h4 class="head">'+h(artist)+'</h4>'+songs.map(row).join('')+'</section>').join('') || '<div class="performance-folder-body"><p class="note">曲はありません</p></div>'}</details>`;
  }).join('');
}
async function moveRecordingDateFolder(fromKey, toKey) {
  if (VIEW() || preview || !S.recMode || !recordingInboxCanWrite()) return false;
  const scope=U.recArtistFilter || '', menu=U.menu, keys=recordingDateBuckets(recordingSelectionSongs()).filter(bucket=>!bucket.folderless).map(bucket=>bucket.key);
  const from=keys.indexOf(canonicalRecordingFolderKey(fromKey)), to=keys.indexOf(canonicalRecordingFolderKey(toKey));
  if (from<0 || to<0 || from===to || fromKey===JSON.stringify(['']) || toKey===JSON.stringify([''])) return false;
  const before=JSON.stringify(S);
  if (!await automaticBackupBeforeEdit('recording-folder-order')) return false;
  if (JSON.stringify(S)!==before || (U.recArtistFilter || '')!==scope || U.menu!==menu || VIEW() || preview || !S.recMode || !recordingInboxCanWrite()) return false;
  keys.splice(to,0,keys.splice(from,1)[0]);pushUndo();
  S.recordingDateFolderOrders ||= {};
  S.recordingDateFolderOrders[JSON.stringify([scope])]=keys;
  save();render();return true;
}
async function moveRecordingSong(id, toId) {
  if (VIEW() || preview || !S.recMode || !recordingInboxCanWrite() || id===toId) return false;
  const scope=U.recArtistFilter || '', menu=U.menu;
  const bucket=recordingDateBuckets(recordingSelectionSongs()).find(date=>date.songs.some(song=>song.id===id));
  const source=bucket?.songs.find(song=>song.id===id);
  if (!source) return false;
  const songs=bucket.artists.get(recordingClassification(source).artist), from=songs.findIndex(song=>song.id===id), to=songs.findIndex(song=>song.id===toId);
  if (from<0 || to<0 || songs.some(song=>S.rsongs.filter(item=>item.id===song.id).length!==1)) return false;
  const before=JSON.stringify(S);
  if (!await automaticBackupBeforeEdit('recording-song-order')) return false;
  if (JSON.stringify(S)!==before || (U.recArtistFilter || '')!==scope || U.menu!==menu || VIEW() || preview || !S.recMode || !recordingInboxCanWrite()) return false;
  const current=songs.map(song=>S.rsongs.find(item=>item.id===song.id));
  const slots=current.map(song=>S.rsongs.indexOf(song)), order=current.slice();
  order.splice(to,0,order.splice(from,1)[0]);pushUndo();
  slots.forEach((slot,index)=>{S.rsongs[slot]=order[index];});
  const selected=S.rsongs.findIndex(song=>song.id===S.rsongId);if(selected>=0)U.songIdx=selected;
  save();render();return true;
}
function recordingDateContext(key) {
  if (VIEW() || preview || !S.recMode || !recordingInboxCanWrite()) return null;
  const bucket=recordingDateBuckets(recordingSelectionSongs()).find(item=>item.key===canonicalRecordingFolderKey(key));
  if (!bucket || bucket.folderless) return null;
  const songIds=bucket.songs.map(song=>song.id);
  if (new Set(songIds).size!==songIds.length || songIds.some(id=>!id || S.rsongs.filter(song=>song.id===id).length!==1)) return null;
  if (bucket.songs.some(song=>song.recSession!=null && (typeof song.recSession!=='object' || Array.isArray(song.recSession)))) return null;
  return {kind:'rec-date-actions',id:bucket.key,artistFilter:U.recArtistFilter || '',songIds,title:recordingDateHeading(bucket),displayLabel:bucket.displayLabel};
}
function recDateActionsHTML(menu) {
  const current=recordingDateContext(menu.id);
  if (!current || current.artistFilter!==menu.artistFilter || JSON.stringify(current.songIds)!==JSON.stringify(menu.songIds)) return '';
  return '<button class="sp" data-act="org-close" aria-label="閉じる"></button><div class="sheet organize-sheet" role="dialog" aria-modal="true" aria-label="'+h(menu.title)+'"><div class="row"><b class="grow settings-song-title">'+h(menu.title)+'</b><button class="chip" data-act="org-close">閉じる</button></div><button class="organize-action" data-act="rec-date-rename">名前を変更</button><button class="organize-action" data-act="rec-date-delete" style="color:var(--bad)">フォルダを削除</button><p class="note">表示中の'+menu.songIds.length+'曲'+(menu.artistFilter?'（'+h(menu.artistFilter)+'）':'')+'が対象です。フォルダを削除しても曲・記録・録音は残ります。</p></div>';
}
function recDateRenameHTML(menu) {
  const current=recordingDateContext(menu.id);
  if (!current || current.artistFilter!==menu.artistFilter || JSON.stringify(current.songIds)!==JSON.stringify(menu.songIds)) return '';
  return organizeSheetHTML({mode:"folder",rec:true,id:current.title});
}
function openRecordingDateRename(menu) {
  const current=menu && recordingDateContext(menu.id);
  if (!current || U.menu!==menu || current.artistFilter!==menu.artistFilter || JSON.stringify(current.songIds)!==JSON.stringify(menu.songIds)) return false;
  U.menu={...current,kind:'rec-date-rename'};renderSheet();return true;
}
function recordingFolderError(message, form=null) {
  const error=form?.querySelector('#org-error');
  if(error){error.textContent=message;error.hidden=!message;}
  else if(message)alert(message);
  return false;
}
function recordingFolderDraftSnapshot(form) {
  return form ? JSON.stringify(Array.from(form.elements || []).map(input=>[input.id,input.type==='checkbox'?input.checked:input.value])) : '';
}
function recordingFolderEditAllowed(menu, form=null, expectedMenu=menu) {
  return !!menu && U.menu===expectedMenu && !VIEW() && !preview && S.recMode && recordingInboxCanWrite()
    && (menu.artistFilter || '')===(U.recArtistFilter || '')
    && (!form || (form.isConnected && !draftFormIsComposing(form)));
}
function recordingFolderNameConflict(name, excludeKey='') {
  return recordingDateBuckets(S.rsongs).some(bucket=>bucket.key!==excludeKey && !bucket.folderless
    && recordingDateHeading(bucket).trim().normalize('NFC')===name);
}
function setRecordingSongFolder(song, key) {
  const parts=JSON.parse(canonicalRecordingFolderKey(key)),session={...(song.recSession || {})};
  if(!Object.prototype.hasOwnProperty.call(session,'label'))session.label=recordingClassification(song).label;
  delete session.displayLabel;delete session.folderDate;delete session.folderless;
  if(parts.length===2)session.folderDate=parts[0];
  else if(parts[0])session.displayLabel=parts[0];
  else session.folderless=true;
  song.recSession=session;
}
function rememberRecordingFolder(name) {
  if(!name)return;
  S.recordingFolders ||= [];
  if(!S.recordingFolders.some(item=>typeof item==='string' && item.trim().normalize('NFC')===name))S.recordingFolders.push(name);
}
function updateRecordingFolderReferences(oldKey, songIds, emptyReplacement='') {
  const selected=new Set(songIds),source=canonicalRecordingFolderKey(oldKey);
  for(const [scopeKey,rawOrder] of Object.entries(S.recordingDateFolderOrders || {})) {
    if(!Array.isArray(rawOrder))continue;
    const order=[...new Set(rawOrder.map(canonicalRecordingFolderKey).filter(Boolean))];
    if(!order.includes(source))continue;
    let scope;try{scope=JSON.parse(scopeKey)[0];}catch{continue;}
    const relevant=S.rsongs.filter(song=>!scope || recordingClassification(song).artist===scope);
    const affected=relevant.filter(song=>selected.has(song.id));
    if(songIds.length && !affected.length)continue;
    const remains=recordingDateBuckets(relevant).some(bucket=>bucket.key===source);
    const targets=songIds.length?affected.map(recordingFolderKey):[emptyReplacement];
    const replacements=[...new Set((remains?[source]:[]).concat(targets).filter(key=>key && key!==JSON.stringify([''])))];
    S.recordingDateFolderOrders[scopeKey]=[...new Set(order.flatMap(key=>key===source?replacements:[key]))];
  }
}
function forgetEmptyRecordingFolder(key) {
  const parts=JSON.parse(canonicalRecordingFolderKey(key));
  if(parts.length!==1 || !parts[0] || S.rsongs.some(song=>recordingFolderKey(song)===key))return;
  if(Array.isArray(S.recordingFolders))S.recordingFolders=S.recordingFolders.filter(name=>typeof name!=='string' || name.trim().normalize('NFC')!==parts[0]);
}
function finishRecordingFolderEdit() {
  document.activeElement?.blur();U.menu=null;save();renderSheet();render();return true;
}
async function renameRecordingDateBucket(menu, answer, form=null) {
  const current=menu && recordingDateContext(menu.id);
  if (!recordingFolderEditAllowed(menu,form) || !current || current.artistFilter!==menu.artistFilter || JSON.stringify(current.songIds)!==JSON.stringify(menu.songIds)) return false;
  if(typeof answer!=='string')return false;
  const name=answer.trim().normalize('NFC');
  if(!name)return recordingFolderError('フォルダ名を入力してください。',form);
  if(name===current.title.trim().normalize('NFC')){document.activeElement?.blur();U.menu=null;renderSheet();return true;}
  if(recordingFolderNameConflict(name,current.id))return recordingFolderError('同じ名前のフォルダがあります。',form);
  const before=JSON.stringify(S),draft=recordingFolderDraftSnapshot(form),nextKey=JSON.stringify([name]);
  if(!await automaticBackupBeforeEdit('recording-date-folder-name'))return recordingFolderError('編集前の保存を確認できませんでした。入力内容は残っています。もう一度保存してください。',form);
  const checked=recordingDateContext(menu.id);
  if(JSON.stringify(S)!==before || !recordingFolderEditAllowed(menu,form) || recordingFolderDraftSnapshot(form)!==draft || !checked || JSON.stringify(checked.songIds)!==JSON.stringify(menu.songIds))
    return recordingFolderError('保存内容が変わったため、名前の変更を止めました。一覧から操作し直してください。',form);
  pushUndo();
  const ids=new Set(menu.songIds);
  S.rsongs.filter(song=>ids.has(song.id)).forEach(song=>setRecordingSongFolder(song,nextKey));
  rememberRecordingFolder(name);forgetEmptyRecordingFolder(current.id);
  updateRecordingFolderReferences(current.id,menu.songIds,nextKey);
  return finishRecordingFolderEdit();
}
async function createRecordingFolder(menu, answer, form=null) {
  if(!recordingFolderEditAllowed(menu,form) || typeof answer!=='string')return false;
  const name=answer.trim().normalize('NFC');
  if(!name)return recordingFolderError('フォルダ名を入力してください。',form);
  if(recordingFolderNameConflict(name))return recordingFolderError('同じ名前のフォルダがあります。',form);
  const before=JSON.stringify(S),draft=recordingFolderDraftSnapshot(form);
  if(!await automaticBackupBeforeEdit('recording-folder-create'))return recordingFolderError('編集前の保存を確認できませんでした。入力内容は残っています。もう一度保存してください。',form);
  if(JSON.stringify(S)!==before || !recordingFolderEditAllowed(menu,form) || recordingFolderDraftSnapshot(form)!==draft)return recordingFolderError('保存内容が変わったため、フォルダの作成を止めました。一覧から操作し直してください。',form);
  pushUndo();rememberRecordingFolder(name);return finishRecordingFolderEdit();
}
async function moveRecordingSongToFolder(menu, targetKey, newName='', form=null, expectedMenu=menu) {
  if(!recordingFolderEditAllowed(menu,form,expectedMenu))return false;
  const song=recordingSelectionSongs().find(item=>item.id===menu.id);
  if(!song || S.rsongs.filter(item=>item.id===song.id).length!==1 || (song.recSession!=null && (typeof song.recSession!=='object' || Array.isArray(song.recSession))))return false;
  const name=String(newName || '').trim().normalize('NFC'), creating=targetKey==='__new_folder__';
  let key=targetKey?canonicalRecordingFolderKey(targetKey):JSON.stringify(['']);
  if(creating){
    if(!name)return recordingFolderError('新しいフォルダ名を入力してください。',form);
    if(recordingFolderNameConflict(name))return recordingFolderError('同じ名前のフォルダがあります。',form);
    key=JSON.stringify([name]);
  }else if(!key || (key!==JSON.stringify(['']) && !recordingDateBuckets(recordingSelectionSongs()).some(bucket=>bucket.key===key)))return recordingFolderError('移動先のフォルダが見つかりません。一覧から操作し直してください。',form);
  const sourceKey=recordingFolderKey(song);
  if(key===sourceKey){document.activeElement?.blur();U.menu=null;renderSheet();return true;}
  const before=JSON.stringify(S),draft=recordingFolderDraftSnapshot(form);
  if(!await automaticBackupBeforeEdit('recording-song-folder'))return recordingFolderError('編集前の保存を確認できませんでした。入力内容は残っています。もう一度保存してください。',form);
  if(JSON.stringify(S)!==before || !recordingFolderEditAllowed(menu,form,expectedMenu) || recordingFolderDraftSnapshot(form)!==draft)return recordingFolderError('保存内容が変わったため、移動を止めました。一覧から操作し直してください。',form);
  pushUndo();
  const source=JSON.parse(sourceKey),destination=JSON.parse(key);
  if(source.length===1 && source[0])rememberRecordingFolder(source[0]);
  if(destination.length===1 && destination[0])rememberRecordingFolder(destination[0]);
  setRecordingSongFolder(S.rsongs.find(item=>item.id===menu.id),key);
  return finishRecordingFolderEdit();
}
async function dropRecordingSongToFolder(id, targetKey) {
  if(U.menu)return false;
  return moveRecordingSongToFolder({id,artistFilter:U.recArtistFilter || ''},targetKey,'',null,null);
}
async function removeRecordingDateFolder(menu) {
  const current=menu && recordingDateContext(menu.id);
  if(!recordingFolderEditAllowed(menu) || !current || current.artistFilter!==menu.artistFilter || JSON.stringify(current.songIds)!==JSON.stringify(menu.songIds))return false;
  const before=JSON.stringify(S);
  if(!confirm(current.title+' を削除しますか？\n中の曲は削除せず「フォルダなし」に移します。'))return false;
  if(!await automaticBackupBeforeEdit('recording-folder-delete'))return false;
  const checked=recordingDateContext(menu.id);
  if(JSON.stringify(S)!==before || !recordingFolderEditAllowed(menu) || !checked || JSON.stringify(checked.songIds)!==JSON.stringify(menu.songIds))return recordingFolderError('保存内容が変わったため、削除を止めました。一覧から操作し直してください。');
  pushUndo();
  const ids=new Set(menu.songIds);
  S.rsongs.filter(song=>ids.has(song.id)).forEach(song=>setRecordingSongFolder(song,JSON.stringify([''])));
  forgetEmptyRecordingFolder(current.id);updateRecordingFolderReferences(current.id,menu.songIds);
  return finishRecordingFolderEdit();
}
async function resetRecordingDateFolderOrder() {
  if(VIEW() || preview || !S.recMode || !recordingInboxCanWrite())return false;
  const scope=U.recArtistFilter || '',key=JSON.stringify([scope]),menu=U.menu;
  if(!Array.isArray(S.recordingDateFolderOrders?.[key]))return false;
  const before=JSON.stringify(S);
  if(!await automaticBackupBeforeEdit('recording-folder-order-reset'))return false;
  if(JSON.stringify(S)!==before || (U.recArtistFilter || '')!==scope || U.menu!==menu || VIEW() || preview || !S.recMode || !recordingInboxCanWrite())return false;
  pushUndo();delete S.recordingDateFolderOrders[key];save();render();return true;
}
function recordingPlanExpired(now=Date.now()) {
  const slots=S.plan?.slots || [];
  if(!slots.length)return false;
  const year=Number(S.plan.year);
  const dates=slots.map(sl=>{
    let date=String(sl.date || '');
    if(!date && Number.isInteger(year) && year>=2000 && year<=2099){const m=/^(\d{1,2})\/(\d{1,2})$/.exec(sl.day||'');if(m)date=year+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0');}
    const m=/^(20\d{2})-(\d{2})-(\d{2})$/.exec(date);
    if(!m || !performanceDateOrder({date:m[1]+'/'+Number(m[2])+'/'+Number(m[3])}))return null;
    return date;
  });
  if(dates.some(x=>!x))return false;
  const last=dates.sort().at(-1), end=Date.parse(last+'T00:00:00+09:00')+86400000;
  return Number.isFinite(end)&&now>=end;
}
function recordingPlanEntryHTML() {
  const song = S.rsongs.find(so => so.id === S.rsongId);
  const target = song && (typeof recordingPlanSourceId === "function" ? recordingPlanSourceId(song.id) : song.id);
  const linked = song && (S.plan?.slots || []).some(slot => slot.songId === target);
  const receiving = typeof PrivatePreparationUI !== 'undefined' && PrivatePreparationUI.getStatus?.().kind === 'checking';
  return '<div class="card"><button class="primary" data-act="goplan">この曲の進行表をひらく</button>' + (linked ? '' : '<p class="note">'+(song ? receiving ? '進行表の資料の受信を待っています。' : 'この曲に連携した進行表はありません。' : 'RECの曲を選択してください。')+'</p>') + '</div>';
}
function recordingGroupSelector() {
  const artists = [...new Set(S.rsongs.map(x => recordingClassification(x).artist))];
  const selected = U.recArtistFilter || "";
  return '<div class="chips"><button class="chip sm" data-act="rec-artist-filter" data-id="" aria-pressed="'+!selected+'">すべてのアーティスト</button>'+artists.map(artist => '<button class="chip sm" data-act="rec-artist-filter" data-id="'+h(artist)+'" aria-pressed="'+(selected===artist)+'">'+h(artist)+'</button>').join('')+'</div>';
}
function selectRecordingGroup(id) {
  if (VIEW()) return;
  U.recArtistFilter = S.rsongs.some(song => recordingClassification(song).artist === id) ? id : "";
  const list = recordingSelectionSongs();
  if (!list.some(x => x.id === S.rsongId) && list.length) {
    S.rsongId = list[0].id; U.songIdx = SONGS().findIndex(x => x.id === S.rsongId); U.secView = "";
    U.planSongId = ""; chooseRecordingSongPlanDay(S.rsongId);
  }
  rememberRecordingSelection();
  render(); if (U.picker) renderSheet();
}
function recordingClassificationTarget(menu) {
  if (!menu || menu.kind !== "rec-classification" || VIEW() || preview || !S.recMode || !recordingInboxCanWrite()) return null;
  const matches = S.rsongs.filter(so => so.id === menu.id);
  return matches.length === 1 && JSON.stringify(matches[0]) === menu.originalSong ? matches[0] : null;
}
function editRecordingClassification(id) {
  if (VIEW() || preview || !S.recMode || !recordingInboxCanWrite()) return false;
  const matches = S.rsongs.filter(so => so.id === id);
  if (matches.length !== 1) return false;
  U.menu = {kind:"rec-classification", id, originalSong:JSON.stringify(matches[0])};
  renderSheet(); return true;
}
function recordingClassificationSheetHTML(menu) {
  const so = recordingClassificationTarget(menu);
  if (!so) return "";
  const info = recordingClassification(so);
  return `<button class="sp" data-act="closemenu" aria-label="閉じる"></button><div class="sheet organize-sheet" role="dialog" aria-modal="true" aria-label="日付・アーティストを変更">
    <div class="row"><b class="grow">日付・アーティストを変更</b><button class="chip" data-act="closemenu">閉じる</button></div>
    <form id="rec-classification-form" data-save-on-submit>
      <label class="organize-field" for="rec-classification-date">日付・期間<input class="field" id="rec-classification-date" value="${h(info.label === "日付未設定" ? "" : info.label)}" autocomplete="off" placeholder="例：2026/10/8・9"></label>
      <label class="organize-field" for="rec-classification-artist">アーティスト名<input class="field" id="rec-classification-artist" value="${h(info.artist === "アーティスト未設定" ? "" : info.artist)}" autocomplete="off" required></label>
      <p class="note">同じセッションの曲は、日付・期間を同じ表記にしてください。未確定なら空欄にできます。</p>
      <p id="rec-classification-error" role="alert" class="organize-error" hidden></p><button class="primary" type="submit">保存</button>
    </form></div>`;
}

// いま録っている人（進行で開いた人があればその人）。曲名と同じ大きさで出す。
function recWho() {
  if (!S.recMode) return "";
  const r = focusRow();
  if (!r || r.s.kind === "break" || r.s.kind === "unscheduled" && !r.s.memberId) return "";
  return `<span style="color:var(--accent);font-weight:700">　${h(compactMemberLabel(r.s.name))}</span>`;
}

// 歌詞画面の下に、今の枠と残り時間を出す
// 録りのテイク番号。区切りごとに数え、区切りが変わると1に戻る。
function takeNo(slot) {
  if (!slot || !slot.secCur) return 1;
  const v = (slot.takes || {})[slot.secCur];
    // RH（リハ）はテイク0。Pro Tools のプレイリスト無印に当たる。
    if (v == null) return slot.secCur === PREP ? 0 : 1;
    return Math.max(0, Number(v));
}

/* いま扱っている枠。進行で人を押していればその人、なければ進行中の人。 */
function unscheduledRecordingRow(so) {
  if (!so?.lines?.some(line => !line.gap && !line.cut && !line.skip && String(line.t || "").trim())) return null;
  const selected = U.recFocusId ?? so.freeRecMemberId ?? "";
  const member = selected && focusList().find(m => m.id === selected);
  const memberId = member?.id || "";
  const saved = so.freeRecSlots?.find(slot => slot.memberId === memberId);
  const slot = saved || {kind:"unscheduled",id:JSON.stringify([so.id,memberId]),songId:so.id,
    memberId,name:member?.name || "進行表なし",prep:0};
  return {s:slot, live:slot.a0 != null && slot.a1 == null, done:slot.a1 != null};
}
function startUnscheduledRecording(button) {
  if (!S.recMode || U.view !== "live" || VIEW() || preview || !recordingInboxCanWrite()) return;
  const row = focusRow(), so = recSong(), slot = row?.s;
  if (!so || slot?.kind !== "unscheduled" || row.live || button.dataset.song !== so.id || button.dataset.id !== slot.id) return;
  const sections = sectionsOf(slot).filter(s => !s.skip);
  const section = sections.find(s => s.name === focusSec()) || sections.find(s => !s.done);
  if (!section) return;
  pushUndo();
  pauseRecSchedule();
  so.freeRecSlots ||= [];
  if (!so.freeRecSlots.includes(slot)) so.freeRecSlots.push(slot);
  so.freeRecMemberId = slot.memberId;
  slot.a0 = nowMin(); delete slot.a1;
  slot.startAt = slot.secStart = Date.now();
  slot.secCur = U.secView = section.name;
  save(); render();
}
function focusRow() {
  const free = S.recMode && U.view === "live";
  if (recordingPlanExpired() && U.view !== "recplan") return free ? unscheduledRecordingRow(recSong()) : null;
  const rows = planRows();
  const foc = S.planFocus ? rows.find((r) => r.s.id === S.planFocus) : null;
  const scheduled = !U.recSchedulePaused && U.recScheduleId ? rows.find(r => r.s.id === U.recScheduleId) : null;
  // An explicitly running take always keeps its existing context.
  const row = scheduled && !rows.some(r => r.live) ? {...scheduled, scheduled:true} : foc || rows.find(r => r.live);
  if (!free || row && (!row.s.songId || row.s.songId === recSong()?.id || row.s.songId === recordingPlanSourceId(recSong()?.id))) return row;
  return unscheduledRecordingRow(recSong());
}

// 録音枠の人を歌割のメンバーへ結び付ける。曖昧な姓は選ばない。
function recFocusMember() {
  if (!S.recMode) return null;
  const candidates = focusList();
  if (U.recFocusId) return candidates.find(m => m.id === U.recFocusId) || null;
  const row = focusRow();
  if (!row || row.s.kind === "break") return null;
  const normalize = value => String(value || "").normalize("NFKC").replace(/﨑/g, "崎").replace(/[\s　]/g, "");
  const name = normalize(row.s.name);
  if (!name) return null;
  const exact = candidates.filter(m => normalize(m.name) === name);
  if (exact.length === 1) return exact[0];
  const surname = candidates.filter(m => normalize(m.name).startsWith(name));
  return surname.length === 1 ? surname[0] : null;
}
function recSectionLabel(so, i) {
  const l = (so.lines || [])[i];
  if (!l || l.gap || partsOf(so, i).length) return false;
  const text = String(l.t || "").normalize("NFKC").trim();
  // Only explicit section labels, never arbitrary unassigned lyrics.
  return !!text && ((l.sec && text === String(l.sec).normalize("NFKC").trim()) || /^[1-9][0-9]*\s*[ABC]$/i.test(text));
}
function recSectionFocus(so, name) {
  const selected = recFocusMember();
  if (!so || !selected) return "";
  const lines = linesInSec(so, name).filter(i => !so.lines[i].cut && !recSectionLabel(so, i) && String(so.lines[i].t || "").trim());
  if (!lines.length || lines.some(i => !partsOf(so, i).length || partsOf(so, i).includes(selected.id))) return "";
  return "rec-section-other";
}
function recLineFocus(so, i) {
  if (recSectionLabel(so, i)) return "rec-section-label";
  const selected = recFocusMember();
  if (!selected || !(so.lines || []).some(l => (l.parts || []).length)) return "";
  if (!partsOf(so, i).length) return ""; // 未確定の担当を「他の人」と扱わない。
  return partsOf(so, i).includes(selected.id) ? "rec-focus-own" : "rec-focus-other";
}
function recMemberSelector() {
  const selected = recFocusMember();
  const candidates = focusList();
  const assigned = recSong() && recSong().lines.some(l => (l.parts || []).length);
  const predicted = recSong() && recSong().lines.some(l => recordingAssignmentHintText(l.recAssignmentHint));
  const missing = recSong() ? recSong().lines.filter(l => !l.gap && !l.cut && !(l.parts || []).length && !recordingAssignmentHintText(l.recAssignmentHint)).length : 0;
  return `<div class="rec-member-focus"><span>歌割を確認する人</span><div class="chips">
    <button class="chip sm" data-act="recfocus" data-id="" aria-pressed="${!U.recFocusId}">進行表の人</button>
    ${candidates.map(m => `<button class="chip sm" data-act="recfocus" data-id="${h(m.id)}" aria-pressed="${selected && selected.id === m.id}">${h(compactMemberLabel(m.name))}</button>`).join("")}
    </div><p class="note">${!assigned && predicted ? "暫定のソロ・ユニゾンを表示しています。担当メンバーは未確定です。" : (!assigned ? "この曲の歌割が未登録です。資料の担当を確認してから登録してください。" : (selected ? h(compactMemberLabel(selected.name)) + "の担当を強調しています。" : "進行表の人を選ぶか、メンバーを選んでください。")) + (missing ? " 担当未登録が" + missing + "行あります。" : "")}</p></div>`;
}

function recBar() {
  const live = focusRow();
  if (live && live.s.kind === "break") return `<div class="rec-break-bar">
    <strong>${live.live ? "休憩中" : live.done ? "休憩終了" : "休憩"}</strong>
    ${live.live || live.scheduled ? '<span id="pcd">—</span>' : `<span>${live.s.min}分</span>`}
    <button data-act="goplan">進行表</button>
    <button data-act="recschedule" aria-pressed="${!U.recSchedulePaused}">${U.recSchedulePaused ? "予定に合わせる" : "自動開始中"}</button>
    ${live.live ? `<button class="rec-primary" data-act="pnext" data-id="${live.s.id}">休憩終了</button>`
      : !live.done ? `<button class="rec-primary" data-act="pstart" data-id="${live.s.id}">休憩開始</button>` : ""}
  </div>`;
  const secs = live ? sectionsOf(live.s) : [];
  const cur = secs.find((x) => x.live);

  const tabList = secs.length ? secs : sectionOrder().map((nm) => ({ name: nm }));
  const tabs = tabList.map((e) => {
    const progress = recordingSectionSummary(recordingSectionContext(recSong(),e.name));
    const cls = (U.secView ? e.name === U.secView || tagBase(U.secView) === e.name : e.live) ? "on" : "";
    return `<button aria-label="${h(e.name)}：${progress.done ? "録り終わり" : progress.partial ? "一部済" : "未完了"}" class="sectab ${cls}${progress.done ? " rec-section-done" : progress.partial ? " rec-section-partial" : ""} ${recSectionFocus(recSong(), e.name)}" id="tab-${h(e.name)}" data-act="jumpsec" data-id="${h(e.name)}"><span class="rec-section-mark" aria-hidden="true">${progress.done ? "✓" : progress.partial ? "•" : ""}</span>${h(e.name)}</button>`;
  }).join("");

  /* Gaya のような表記を選んでいる時は、Gaya1 Gaya2 … を小さく並べる。
     ひとつずつ順に録れるようにするため。 */
  const openTag = tagBase(U.secView || (cur ? cur.name : ""));
  let subTabs = "";
  if (openTag && isTagSec(openTag)) {
    const so2 = recSong();
    const nums = [];
    (so2 && so2.lines || []).forEach((l) => {
      if (l && l.tag && tagBase(l.tag) === openTag && !nums.includes(l.tag)) nums.push(l.tag);
    });
    nums.sort((a, b) => (tagNum(a) || 0) - (tagNum(b) || 0));
    if (nums.length > 1) {
      subTabs = `<div class="sectabs" data-section-strip="tag-${h(openTag)}" style="padding-top:0">` + nums.map((nm) =>
        `<button class="sectab ${U.secView === nm ? "on" : ""} ${recSectionFocus(recSong(), nm)}" data-act="jumpsec" data-id="${h(nm)}"
          >${h(nm)}</button>`).join("") + `</div>`;
    }
  }

  return `${tabs ? `<div class="sectabs" data-section-strip="main">${tabs}</div>` : ""}${subTabs}${recordingSingerFilterHTML(recSong())}
  <div class="aubar rec-tools">
    <div class="rec-tools-meta">
      ${recordingPlanExpired() ? '' : '<button class="chip sm" data-act="goplan">進行表</button>'+(live?.s.kind === 'unscheduled' ? '' : '<button class="chip sm" data-act="recschedule" aria-pressed="'+!U.recSchedulePaused+'">'+(U.recSchedulePaused ? '予定に合わせる' : '自動開始中')+'</button>')}
      ${live ? `<span class="rec-person">${h(live.s.kind === "unscheduled" && !live.s.memberId ? "自由録音" : live.s.name)}${live.done ? (live.s.kind === "unscheduled" ? " · 前回完了" : " · 終了") : ""}</span>` : '<span class="grow"></span>'}
      ${live && live.s.kind !== "unscheduled" && (live.live || live.scheduled) ? '<span id="pcd">—</span>' : ""}
      <button class="chip sm" data-act="draw" aria-label="手書き" aria-pressed="${!!U.draw}">✎</button>
      ${U.draw ? `<button class="chip sm" data-act="eraser" aria-label="消しゴム" aria-pressed="${!!U.erase}">消</button>` : ""}
    </div>
    <div class="rec-tools-actions">
      <button class="chip sm" data-act="undoall" aria-label="取り消す">取消</button>
      ${live && live.live ? `<button class="chip sm rec-primary" data-act="pnextsec" data-song="${h(recSong()?.id || "")}" data-slot="${h(live.s.id)}" data-section="${h(live.s.secCur || "")}">OK</button>`
        : live?.s.kind === "unscheduled" ? ((!live.done || focusSec()) && secs.some(s => !s.skip) ? `<button class="chip sm rec-primary" data-act="free-rec-start" data-id="${h(live.s.id)}" data-song="${h(live.s.songId)}">開始</button>` : "")
        : live && !live.done ? `<button class="chip sm rec-primary" data-act="pstart" data-id="${live.s.id}">開始</button>` : ""}
    </div>
  </div>`;
}

// 秒でカウントダウンする
// 進行中の区切りのタブを、見える位置まで横に送る
function scrollTab() {
  const live = planRows().find((r) => r.live);
  if (!live || !live.s.secCur) return;
  const el = document.getElementById("tab-" + live.s.secCur);
  const box = el && el.parentNode;
  if (!el || !box) return;
  const x = (el.offsetLeft || 0) - Math.max(0, ((box.clientWidth || 0) - (el.offsetWidth || 0)) / 2);
  try { box.scrollTo({ left: Math.max(0, x), behavior: "smooth" }); } catch (e) { box.scrollLeft = Math.max(0, x); }
}

function fmtLeft(sec) {
  const neg = sec < 0, v = Math.abs(Math.round(sec));
  return (neg ? "−" : "") + Math.floor(v / 60) + ":" + String(v % 60).padStart(2, "0");
}
// その枠が今日のものか。日付が書かれていなければ、いつでも良いものとして扱う。
function isToday(sw) {
  if (!sw || !sw.day) return true;
  const m = /^(\d{1,2})\s*\/\s*(\d{1,2})$/.exec(String(sw.day).trim());
  if (!m) return true;
  const d = new Date();
  return Number(m[1]) === d.getMonth() + 1 && Number(m[2]) === d.getDate();
}

function recScheduleClock(at = Date.now()) {
  const parts = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Tokyo", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", second:"2-digit", hourCycle:"h23"}).formatToParts(new Date(at));
  const p = Object.fromEntries(parts.map(x => [x.type,x.value]));
  return {day:p.year+"-"+p.month+"-"+p.day, year:Number(p.year), month:Number(p.month), date:Number(p.day), seconds:Number(p.hour)*3600+Number(p.minute)*60+Number(p.second)};
}
// Manual and delivered REC material have separate IDs. Workbook identity or an
// authenticated Word-import projection can identify a unique upcoming schedule.
// Do not replace the manual song, its added cues, numbering or annotation IDs.
function recordingPlanSourceId(id) {
  const slots = S.plan?.slots || [], song = S.rsongs.find(so => so.id === id);
  if (!song || slots.some(slot => slot.songId === id) || song.recSession?.id || song.folder) return id;
  const importedAt = Number(song.at);
  const importedDay = new Date((Number.isFinite(importedAt) && importedAt > 0 && importedAt < 8e15 ? importedAt : Date.now()) + 9*3600000).toISOString().slice(0,10);
  if (!/^sha256-[a-f0-9]{64}$/.test(song.xlsSourceId || "")) {
    const sourceLines = (song.lines || []).filter(l => !l.add && !l.gap && typeof l.t === 'string' && l.t.trim()).map(l => l.t);
    const projection = JSON.stringify([song.cols,song.perLine,song.rowsPerCol,sourceLines]);
    const deadline = new Date(Date.parse(importedDay+'T00:00:00Z')+31*86400000).toISOString().slice(0,10);
    const matches = S.rsongs.filter(other => {
      if (other.id === id || !other.recSession?.id || song.recArtist && other.recArtist && song.recArtist !== other.recArtist) return false;
      const head = S.recordingUpdateHeads?.[other.recSession.id], receipt = head && S.privatePreparations?.[head.operationId];
      const saved = Array.isArray(head?.snapshot?.songs) ? head.snapshot.songs.find(s => s?.id === other.id) : null;
      const proof = saved?.recSession?.sourceImport;
      if (!head || head.groupId !== other.groupId || !/^[a-f0-9]{64}$/.test(head.sha256 || '') || receipt?.type !== 'recording-update' || receipt.sha256 !== head.sha256
        || !(S.groups || []).some(g => g.id === head.groupId && [true,1].includes(g.nopub))
        || proof?.app !== 'utacheck-word-import' || proof.version !== 1 || proof.parser !== 'utacheck-word-v1'
        || !/^[a-f0-9]{64}$/.test(proof.sha256 || '') || typeof proof.title !== 'string'
        || !Array.isArray(proof.lines) || !proof.lines.length || proof.lines.length > 5000 || proof.lines.some(t => typeof t !== 'string' || !t.trim())
        || ![proof.cols,proof.perLine,proof.rowsPerCol].every(n => Number.isSafeInteger(n) && n > 0)) return false;
      if (song.recordingSource) {
        if (song.recordingSource.parser !== proof.parser || song.recordingSource.sha256 !== proof.sha256) return false;
      } else if (song.title !== proof.title || sourceLines.length < 16 || sourceLines.join('').length < 128) return false;
      return projection === JSON.stringify([proof.cols,proof.perLine,proof.rowsPerCol,proof.lines])
        && slots.some(slot => slot.songId === other.id && /^\d{4}-\d{2}-\d{2}$/.test(slot.date || '') && slot.date >= importedDay && slot.date <= deadline
          && Number.isFinite(Date.parse(slot.date+'T00:00:00Z')) && new Date(slot.date+'T00:00:00Z').toISOString().slice(0,10) === slot.date);
    });
    return matches.length === 1 ? matches[0].id : id;
  }
  const text = JSON.stringify((song.lines || []).map(line => [!!line.gap,line.t || ""]));
  const matches = S.rsongs.filter(other => other.id !== id && other.xlsSourceId === song.xlsSourceId
    && (!song.recArtist || !other.recArtist || song.recArtist === other.recArtist)
    && JSON.stringify((other.lines || []).map(line => [!!line.gap,line.t || ""])) === text
    && slots.some(slot => slot.songId === other.id && /^\d{4}-\d{2}-\d{2}$/.test(slot.date || "") && slot.date >= importedDay
      && Number.isFinite(Date.parse(slot.date + "T00:00:00Z")) && new Date(slot.date + "T00:00:00Z").toISOString().slice(0,10) === slot.date));
  return matches.length === 1 ? matches[0].id : id;
}
// Keep an untouched received Word companion in storage, without adding a second
// normal settings row once the owner's manual document has been verified.
function recordingScheduleBackingHidden(so) {
  if (!so || so.id === S.rsongId || !so.recSession?.sourceImport || so.folder || so.cols || so.xlsSourceId) return false;
  const head=S.recordingUpdateHeads?.[so.recSession.id], saved=Array.isArray(head?.snapshot?.songs)?head.snapshot.songs.find(s=>s.id===so.id):null;
  if (!saved || ['title','credit','recArtist','recSession','lines','roster','blocks','intro','sections','order'].some(k=>JSON.stringify(so[k])!==JSON.stringify(saved[k]))) return false;
  if ([...(S.notes||[]),...(S.pubNotes||[])].some(n=>n.songId===so.id)) return false;
  if (Object.entries(S.recs||{}).some(([key,value])=>key.split('|').includes(so.id)||value?.songId===so.id)) return false;
  for (const field of [S.draws,S.memos,S.staffMemos,S.subs,S.subsMan,S.gsubs,S.assignmentEdits]) {
    if (Object.entries(field||{}).some(([key,value])=>key.split('|').includes(so.id)&&value&&(typeof value==='string'?value.length:Object.keys(value).length))) return false;
  }
  return S.rsongs.some(other=>other.id!==so.id&&recordingPlanSourceId(other.id)===so.id);
}
// A song's imported schedule is linked by its exact ID, independently of the
// older session that may still be selected in the global progression table.
function chooseRecordingSongPlanDay(id, at = Date.now(), scoped = false) {
  if (typeof recordingPlanSourceId === "function") id = recordingPlanSourceId(id);
  const slots = S.plan?.slots || [];
  if (!scoped && slots.some(slot => slot.a0 != null && slot.a1 == null)) return false;
  const linked = slots.filter(slot => {
    if (slot.songId !== id || !slot.day || !/^\d{4}-\d{2}-\d{2}$/.test(slot.date || "")) return false;
    const date = new Date(slot.date + "T00:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === slot.date;
  });
  const currentDay = scoped ? U.planSongDay : U.planDay;
  // A dated private session can share a member slot across multiple songs.
  // Choose only the day, without binding that slot to an individual song.
  if (!linked.length && !scoped) {
    const item = S.rsongs?.find(x => x.id === id);
    const label = item?.recSession?.label;
    const date = typeof label === 'string' && /^20[0-9]{2}\/[0-9]{2}\/[0-9]{2}$/.test(label) ? label.replaceAll('/', '-') : '';
    if (date && item.recSession.id && S.groups?.some(g=>g.id===item.groupId && g.nopub)) {
      const days = new Set(slots.filter(x => !x.songId && x.kind === 'member' && x.date === date && x.day && item.roster?.includes(x.memberId)).map(x => x.day));
      if (days.size === 1 && !days.has(currentDay)) { U.planDay = [...days][0]; return true; }
    }
  }
  if (!linked.length || linked.some(slot => slot.day === currentDay)) return false;
  const today = recScheduleClock(at).day;
  const ordered = linked.slice().sort((a, b) => a.date.localeCompare(b.date) || Number(a.at || 0) - Number(b.at || 0));
  const next = ordered.find(slot => slot.date >= today) || ordered.at(-1);
  if (scoped) U.planSongDay = next.day;
  else U.planDay = next.day;
  return true;
}
function recordingPlanSongCanSelect(id) {
  if (S.rsongId === id || typeof recordingPlanSourceId === "function" && recordingPlanSourceId(S.rsongId) === id) return true;
  return !(S.plan?.slots || []).some(slot => slot.a0 != null && slot.a1 == null)
    && !REC && !recordingStartPending && !recordingFinalizePending && !pitchStartPending && !PT.on && !micStream;
}
function recordingPlanEditableSongId() {
  const id = U.planSongId || S.rsongId;
  if (!S.recMode || U.view !== "recplan" || !U.planSongEditing || id !== (typeof recordingPlanSourceId === "function" ? recordingPlanSourceId(S.rsongId) : S.rsongId)
    || S.rsongs.filter(so => so.id === id).length !== 1 || VIEW() || preview
    || REC || recordingStartPending || recordingFinalizePending || pitchStartPending || PT.on || micStream
    || (S.plan?.slots || []).some(slot => slot.a0 != null && slot.a1 == null && slot.songId !== id)) return "";
  return id;
}
function planEditSlot(id, breakOnly = false) {
  const matches = (S.plan?.slots || []).filter(slot => slot.id === id);
  if (matches.length !== 1) return null;
  const slot = matches[0];
  if (S.recMode && U.view === "recplan") {
    const songId = recordingPlanEditableSongId();
    if (!songId || slot.songId !== songId || breakOnly && (slot.kind !== "break" || slot.a0 != null || slot.a1 != null)) return null;
  }
  return slot;
}
function openRecordingSongPlan(id, edit = false) {
  const requestedId = id;
  if (typeof recordingPlanSourceId === "function") id = recordingPlanSourceId(id);
  if (VIEW() || preview || !S.recMode || S.rsongs.filter(so => so.id === id).length !== 1) return false;
  if (U.planSongId !== id) U.planSongDay = U.planDay;
  const canSelect = recordingPlanSongCanSelect(id), sameSong = S.rsongId === requestedId || (typeof recordingPlanSourceId === "function" ? recordingPlanSourceId(S.rsongId) : S.rsongId) === id;
  if (canSelect && !sameSong) {
    S.rsongId = requestedId; U.songIdx = SONGS().findIndex(so => so.id === requestedId);
    chooseRecordingSongPlanDay(id);
  }
  chooseRecordingSongPlanDay(id, Date.now(), true);
  U.planSongId = id; U.planSongEditing = edit; U.planSec = ""; U.secOrd = false; U.menu = null; U.view = "recplan";
  if (canSelect && !sameSong) save();
  renderSheet(); render();
  return true;
}
function recScheduledRow(at = Date.now()) {
  if (recordingPlanExpired(at)) return null;
  const clock = recScheduleClock(at);
  const rows = planRows().filter(r => {
    const text = String(r.s.date || r.s.day || "").trim();
    const full = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
    const short = /^(\d{1,2})\s*\/\s*(\d{1,2})$/.exec(text);
    const today = full ? Number(full[1])===clock.year && Number(full[2])===clock.month && Number(full[3])===clock.date
      : short && (!S.plan.year || Number(S.plan.year)===clock.year) && Number(short[1])===clock.month && Number(short[2])===clock.date;
    return today && !r.s.scheduleTimeUnconfirmed && !r.done && Number.isFinite(r.pS) && Number.isFinite(r.pE) && r.pS>=0 && r.pE<=1440 && r.pE>r.pS && clock.seconds>=r.pS*60 && clock.seconds<r.pE*60;
  });
  return rows.length===1 ? {...rows[0],scheduled:true,left:rows[0].pE*60-clock.seconds} : null;
}
function recScheduleEditing() {
  const e=document.activeElement;
  return !!((typeof RecordingScheduleUI!=="undefined"&&RecordingScheduleUI.isApplying()) || U.recSchedulePointer || (U.recScheduleInputUntil || 0)>Date.now() || U.sheet || U.menu || U.picker || U.draw || U.wordEdit || U.busy || U.view==="recplan" && (U.planSec || U.secOrd) || (U.pick || []).length || e && (e.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)));
}
function pauseRecSchedule() {
  U.recSchedulePaused=true; U.recScheduleId="";
}
document.addEventListener("pointerdown",()=>{if(S.recMode)U.recSchedulePointer=true;},true);
window.addEventListener("blur",()=>{U.recSchedulePointer=false;});
for (const event of ["pointerup","pointercancel"]) document.addEventListener(event,()=>{U.recSchedulePointer=false;U.recScheduleInputUntil=Date.now()+700;},true);
function autoPlan() {
  if (!S.recMode || VIEW() || preview || document.hidden || !recordingInboxCanWrite() || !["live","recplan"].includes(U.view) || U.recSchedulePaused || recScheduleEditing()) return;
  if (REC || recordingStartPending || recordingFinalizePending || pitchStartPending || PT.on || micStream) return;
  if (U.view === "live" && recSong()?.freeRecSlots?.some(slot => slot.a0 != null && slot.a1 == null)) return;
  const active = (S.plan.slots || []).filter(s => s.a0 != null && s.a1 == null);
  // Manual starts keep control, including after a reload that clears UI flags.
  if (active.length > 1 || active.some(s => !s.autoSchedule || s.autoSchedule.startAt !== s.startAt)) { U.recScheduleId = ""; return; }
  const now = Date.now();
  let changed = false;
  if (active.length) {
    const slot = active[0], timing = slot.autoSchedule;
    if (now < timing.endAt) {
      U.recScheduleId = slot.id;
      if (S.planFocus !== slot.id) { S.planFocus = slot.id;U.recFocusId = "";save();render(true); }
      return;
    }
    if (!Number.isFinite(timing.endAt) || !Number.isFinite(timing.endMinute)) return;
    finishSlot(slot, {at:timing.endMinute, ms:timing.endAt});changed = true;
    U.recScheduleId = "";
  }
  const row = recScheduledRow(now);
  const plannedStart = row ? Date.parse(recScheduleClock(now).day + "T00:00:00+09:00") + row.pS * 60000 : null;
  if (row && row.s.autoStartSuppressedAt !== plannedStart && row.s.a0 == null && (S.plan.slots || []).filter(s => s.id === row.s.id).length === 1) {
    const matches = row.s.songId ? S.rsongs.filter(so => so.id === row.s.songId) : [];
    if (!row.s.songId || matches.length === 1) {
      if (matches.length) {
        if ((typeof recordingPlanSourceId === "function" ? recordingPlanSourceId(S.rsongId) : S.rsongId) !== matches[0].id) { S.rsongId = matches[0].id;U.songIdx = SONGS().findIndex(so => so.id === S.rsongId); }
        if (U.view === "recplan") { U.planSongId = matches[0].id;U.planSongDay = row.s.day || "";U.planSongEditing = false; }
      }
      const midnight = Date.parse(recScheduleClock(now).day + "T00:00:00+09:00");
      startSlot(row.s, true, {at:row.pS, ms:midnight + row.pS * 60000, endAt:midnight + row.pE * 60000, endMinute:row.pE});
      U.recScheduleId = row.s.id;changed = true;
    }
  }
  if (!row && !(S.plan.slots || []).some(s => s.a0 != null && s.a1 == null)) U.recScheduleId = "";
  if (changed) { save();render(true); }
}

function startSlot(s2, auto, timing) {
  if (!auto) pauseRecSchedule();
  delete s2.autoStartSuppressedAt;
  // 開始する枠だけを更新する。対象曲の選択は呼び出し元で行う。
  for (const sl of S.plan.slots || []) {
    if (sl !== s2 && sl.a0 != null && sl.a1 == null) finishSlot(sl);
  }
  S.planFocus = s2.id;
  U.recFocusId = "";
  s2.a0 = timing ? timing.at : nowMin(); delete s2.a1;
  s2.startAt = timing ? timing.ms : Date.now(); s2.secStart = s2.startAt;
  if (auto && timing) s2.autoSchedule = {startAt:timing.ms, endAt:timing.endAt, endMinute:timing.endMinute};
  else delete s2.autoSchedule;
  if (auto) { s2.secLog ||= {};s2.takes ||= {}; }
  else { s2.secLog = {};s2.takes = {}; }
  const ss1 = sectionsOf(s2);
  s2.secCur = (ss1.find((x) => x.prep) || ss1.find((x) => !x.skip) || ss1[0] || {}).name || "";
  U.secView = s2.secCur;
  if (auto) autoMsg = `${s2.name} を始めました（${min2hm(s2.a0)}）`;
}
function finishSlot(sl, timing) {
  if (!sl || sl.a0 == null || sl.a1 != null) return;
  if (sl.secCur && sl.secStart) {
    sl.secLog = sl.secLog || {};
    sl.secLog[sl.secCur] = Math.max(1, Math.round(((timing ? timing.ms : Date.now()) - sl.secStart) / 60000));
  }
  sl.a1 = timing ? timing.at : nowMin();
  delete sl.secCur;
  delete sl.secStart;
  U.secView = "";
}
let autoMsg = "";

function tickPlan() {
  if (!recordingInboxCanWrite()) return;
  autoPlan();
  const el = document.getElementById("pcd");
  const el2 = document.getElementById("pcd2");
  const live = focusRow();
  if (live && live.scheduled) {
    const current=recScheduledRow();
    const text=current && current.s.id===live.s.id ? fmtLeft(current.left) : "—";
    for (const target of [el,el2]) if(target){target.textContent=text;target.style.color="var(--dim)";}
    return;
  }
  if (!live || !live.live) { if (el) el.textContent = "—"; if (el2) el2.textContent = ""; return; }
  if (live.s.kind === "unscheduled") {
    if (el2) { el2.textContent = fmtLeft(Math.max(0,(Date.now()-live.s.startAt)/1000)); el2.style.color = "var(--dim)"; }
    return;
  }
  if (el2 && !live.s.startAt) { el2.textContent = ""; }
  else if (el2) {
    const all = Number(live.s.min || 0) * 60 - (live.s.startAt ? (Date.now() - live.s.startAt) / 1000 : 0);
    const g = slotGap(live.s);
    el2.textContent = fmtLeft(all) + (g != null && g !== 0 ? (g > 0 ? "  +" + g + "分" : "  −" + (-g) + "分") : "");
    el2.style.color = g != null && g !== 0 ? (g > 0 ? "var(--bad)" : "var(--good)") : (all < 0 ? "var(--bad)" : "var(--dim)");
  }
  for (const target of app.querySelectorAll('[data-plan-time]')) if (target.dataset.planTime === live.s.id) {
    const left = live.s.startAt ? Math.ceil((live.s.startAt + Number(live.s.min || 0) * 60000 - Date.now()) / 60000) : 0;
    target.textContent = left >= 0 ? "残り " + left + "分" : "超過 " + (-left) + "分";
  }
  if (!el) return;
  const secs = sectionsOf(live.s);
  const cur = secs.find((x) => x.live);
  const base = cur ? (live.s.secStart || 0) : (live.s.startAt || 0);
  const total = (cur ? cur.min : Number(live.s.min || 0)) * 60;
  const left = base ? Math.round(total - (Date.now() - base) / 1000) : total;
  el.textContent = fmtLeft(left);
  el.style.color = left < 0 ? "var(--bad)" : "var(--text)";
}
setInterval(() => { if (S.recMode && !document.hidden) tickPlan(); }, 1000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden && S.recMode){U.recSchedulePointer=false;tickPlan();}});
window.addEventListener("pageshow",()=>{if(!document.hidden && S.recMode){U.recSchedulePointer=false;tickPlan();}});

// 曲の区切り（1A・1B…）と、その持ち時間
// 歌詞に出てくる順
function sectionNames() {
  const so = recSong();
  if (!so) return [];
  const out = [];
  let current = "";
  so.lines.forEach(l => { if (!l.gap) recordingLineSegments(l).forEach(segment => {
    if (segment.sec) current = segment.sec;
    if (!l.cut && current && !out.includes(current)) out.push(current);
  }); });
  return out;
}
// 区切りになっていない表記（ガヤ・フェイクなど）も、録る時間が要るので枠として立てる。
// 歌詞の行にちょこちょこ付けているだけでも、まとめて録る分の時間を見込む。
function tagSecNames() {
  const so = recSong();
  if (!so) return [];
  const secs = sectionNames();
  const out = [];
  (so.lines || []).forEach((l) => {
    if (l.gap || l.cut || !l.tag) return;
    const b = tagBase(l.tag);          /* Gaya1 も Gaya2 も「Gaya」ひとつにまとめる */
    if (secs.includes(b) || out.includes(b)) return;
    out.push(b);
  });
  return out;
}
const isTagSec = (nm) => tagSecNames().includes(nm);
// 録る順（1A → 2A → 1B → 2B … 最後に ガヤ・フェイク）
function sectionOrder() {
  const ns = sectionNames().concat(tagSecNames());
  // 手で並べ替えた順があればそれを使う。曲に無い区切りは飛ばし、後から増えた分は末尾に足す。
  const cust = ((recSong() || {}).secOrder || []).filter((x) => ns.includes(x));
  if (cust.length) return cust.concat(ns.filter((x) => !cust.includes(x)));
  const key = (x) => {
    const m = /^(\d+)\s*([A-Za-zＡ-Ｚａ-ｚ])/.exec(x);
    return m ? { g: m[2].toUpperCase(), n: Number(m[1]) } : null;
  };
  const withKey = ns.map((x, i) => ({ x, i, k: key(x) }));
  const named = withKey.filter((v) => v.k).sort((a, b) => (a.k.g < b.k.g ? -1 : a.k.g > b.k.g ? 1 : a.k.n - b.k.n));
  const rest = withKey.filter((v) => !v.k);
  return named.concat(rest).map((v) => v.x);
}
// 区切りごとの持ち時間。既定は均等割り、直した分だけ覚える。
const PREP = "RH";
const SECDEF = ["1A", "1B", "1C", "2A", "2B", "2C", "D", "落ち", "大サビ", "間奏"];
// 歌メロに足すもの。区切りとは別に、行へ付ける表記。
// 歌メロに足すもの。Pro Tools のマーカー名と揃えるため英語で持つ。
// 実際に行へ付くときは Gaya1 Gaya2 … と連番になる。
const TAGDEF = ["Gaya", "Fake", "Hamo", "Cho", "Kakegoe", "Adlib"];
// 旧版の日本語表記を英語に読み替える
const TAGMAP = { "ガヤ": "Gaya", "フェイク": "Fake", "ハモ": "Hamo", "コーラス": "Cho", "掛け声": "Kakegoe", "アドリブ": "Adlib" };
// "Gaya3" → "Gaya"、"Gaya" → "Gaya"
const tagBase = (t) => String(t || "").replace(/\d+$/, "");
const tagNum = (t) => { const m = /(\d+)$/.exec(String(t || "")); return m ? Number(m[1]) : 0; };
// その曲で、その種類の次の番号
function nextTagNo(so, base) {
  let mx = 0;
  (so && so.lines || []).forEach((l) => {
    if (l && l.tag && tagBase(l.tag) === base) mx = Math.max(mx, tagNum(l.tag) || 1);
  });
  return mx + 1;
}
// 録りの想定。行ごとに「どう歌うか」を決めておくと、当日その場で迷わない。
// 色は行の左端の帯と、名前欄の札に出る。同じ想定が続けば一本の帯になって、まとまりが見える。
// 選べるのはこの2つ。以前の版で付けた他の想定も、色だけは残して表示できるようにする。
const VTDEF = [
  { id: "ソロ", c: "#F0B23C" },
  { id: "ユニゾン", c: "#5BC98A" },
];
const VTOLD = [
  { id: "掛け合い", c: "#C58BFF" },
  { id: "全員", c: "#FF8A5C" },
  { id: "ハモ", c: "#7FB3FF" },
  { id: "ダブル", c: "#E86FA8" },
];
const vtColor = (v) => (v ? (VTDEF.concat(VTOLD).find((x) => x.id === v) || {}).c || "#8A8F99" : "");
const vtOf = (l) => (l && l.vt) || "";
// 「この行が入っている区切り」の範囲。区切り名は上から引き継がれる。
function secRange(so, i) {
  const ls = so.lines || [];
  let a = i;
  while (a > 0 && !ls[a].sec) a--;
  let b = i + 1;
  while (b < ls.length && !ls[b].sec) b++;
  return [a, b - 1];
}
// 想定を書き込む行を決める。空行と、あとから足した行（フェイク等）は数に入れない。
function vtTargets(so, i) {
  const ls = so.lines || [];
  const out = [];
  if (U.vtN === "sec") {
    const [a, b] = secRange(so, i);
    for (let k = a; k <= b; k++) if (!ls[k].gap && !ls[k].add && !recordingEmptyTextLine(ls[k])) out.push(k);
    return out.length ? out : [i];
  }
  const want = Math.max(1, Number(U.vtN || 1));
  for (let k = i; k < ls.length && out.length < want; k++) {
    if (ls[k].gap || ls[k].add || recordingEmptyTextLine(ls[k])) continue;
    out.push(k);
  }
  return out.length ? out : [i];
}
// 想定のまとまり。想定を付けた回ごとに一つのまとまりにする。
// 同じ「ソロ」を続けて選んでも、選んだ回が違えばつながらない（頭に印を残す）。
const vtHead = (so, i) => {
  const ls = so.lines || [];
  const l = ls[i];
  if (!l || l.gap || !vtOf(l)) return false;
  if (l.vh) return true;
  const p = ls[i - 1];
  return !p || p.gap || vtOf(p) !== vtOf(l);
};
// まとまりの頭の行に、見出し（想定と小節数）を持たせる
function vtMarks(so) {
  const ls = so.lines || [];
  const info = [];
  for (let i = 0; i < ls.length; i++) {
    if (!vtHead(so, i)) continue;
    info[i] = { vt: vtOf(ls[i]), c: vtColor(vtOf(ls[i])) };
  }
  return { info };
}

function rememberTag(nm) {
  const v = String(nm || "").trim();
  if (v) S.tagHide = (S.tagHide || []).filter((x) => x !== v);
  if (!v || TAGDEF.indexOf(v) >= 0) return;
  S.tagWords = (S.tagWords || []).filter((x) => x !== v);
  S.tagWords.unshift(v);
  if (S.tagWords.length > 12) S.tagWords.length = 12;
}
// 使った区切り名を覚えておき、次からボタンに出す
// palette に出す言葉。消したものは出さない。
const paletteSec = () => SECDEF.concat((S.secWords || []).filter((x) => SECDEF.indexOf(x) < 0))
  .filter((x) => (S.secHide || []).indexOf(x) < 0);
const paletteTag = () => TAGDEF.concat((S.tagWords || []).filter((x) => TAGDEF.indexOf(x) < 0))
  .filter((x) => (S.tagHide || []).indexOf(x) < 0);
function rememberSec(nm) {
  const v = String(nm || "").trim();
  if (v) S.secHide = (S.secHide || []).filter((x) => x !== v);   // 消したものを使い直したら戻す
  if (!v || SECDEF.indexOf(v) >= 0) return;
  S.secWords = (S.secWords || []).filter((x) => x !== v);
  S.secWords.push(v);
  if (S.secWords.length > 20) S.secWords.shift();
}
// 区切り（と表記）ごとの、録る小節数
function secBars() {
  const so2 = recSong();
  const out = {};
  if (!so2) return out;
  const tg = tagSecNames();
  let cur = "";
  (so2.lines || []).forEach((l) => {
    if (l.cut) { recordingLineSegments(l).forEach(segment => { if (segment.sec) cur = segment.sec; }); return; }
    if (l.gap || l.cut || recordingEmptyTextLine(l)) return; // カットと余白は小節に数えない
    const b = recordingLineSegments(l).reduce((sum, segment) => sum + segment.bars, 0);
    // 表記が付いている行は、その表記の枠にも小節を足す（本編の分はそのまま）
    if (l.tag && tg.includes(l.tag)) {
      if (out[l.tag] == null) out[l.tag] = { all: 0, live: 0 };
      out[l.tag].all += b || 4;
      if (!l.skip) out[l.tag].live += b || 4;
    }
    for (const segment of recordingLineSegments(l)) {
      if (segment.sec) cur = segment.sec;
      if (!cur) continue;
      if (out[cur] == null) out[cur] = { all: 0, live: 0 };
      out[cur].all += segment.bars;
      if (!l.skip) out[cur].live += segment.bars;
    }
  });
  return out;
}
// 何も指定していない区切りの、既定の持ち時間
const SEC_MIN = 5;
function sectionsOf(slot) {
  if (!slot || slot.kind === "break") return [];
  const names2 = sectionOrder();
  if (!names2.length && slot.kind === "unscheduled") names2.push("曲全体");
  const log = slot.secLog || {};
  const adj = slot.sec || {};
  const prep = adj[PREP] != null ? Number(adj[PREP]) : (slot.prep != null ? Number(slot.prep) : Number(S.planPrep || 0));
  // コピーで済ませるところは録らないので、時間を割り当てない。
  // 区切りごとの指定に加えて、歌詞の行ごとの「録らない」も見る。
  const skip = Object.assign({}, slot.skip || {});
  const barsBy = secBars();
  // その区切りの行が全部「録らない」なら、区切りごと外す
  names2.forEach((n) => { const v = barsBy[n]; if (v && v.all > 0 && v.live === 0) skip[n] = 1; });
  const mk = (nm, mi, isPrep) => ({
    name: nm, min: mi, prep: !!isPrep,
    skip: !!skip[nm],
    live: slot.secCur === nm,
    done: typeof recordingSectionDone === "function" ? recordingSectionDone(slot,nm) : log[nm] != null,
    used: log[nm] != null ? Number(log[nm]) : 0,
  });
  // 既定は 準備10分＋区切りごと5分。余りは埋めずにそのまま残す（押した時の余裕になる）。
  const out = prep > 0 ? [mk(PREP, prep, true)] : [];
  names2.forEach((nm) => out.push(mk(nm, skip[nm] ? 0
    : (adj[nm] != null ? Number(adj[nm]) : SEC_MIN))));
  return out;
}
// 持ち時間いっぱいを、録る小節数の多さで割り振る。端数は大きい順に1分ずつ。
function secSplitByBars(slot) {
  const names2 = sectionOrder();
  const skip = Object.assign({}, slot.skip || {});
  const barsBy = secBars();
  names2.forEach((n) => { const v = barsBy[n]; if (v && v.all > 0 && v.live === 0) skip[n] = 1; });
  const prep = (slot.sec || {})[PREP] != null ? Number(slot.sec[PREP])
    : (slot.prep != null ? Number(slot.prep) : Number(S.planPrep || 0));
  const pool = Math.max(0, Number(slot.min || 0) - prep);
  const free = names2.filter((n) => !skip[n]);
  const out = {};
  if (!free.length) return out;
  let wsum = 0;
  const raw = free.map((n) => { const w = (barsBy[n] && barsBy[n].live) || 0; wsum += w; return { n, w }; });
  if (wsum <= 0) { raw.forEach((r) => { r.w = 1; }); wsum = raw.length; }
  let acc = 0;
  raw.forEach((r) => { r.v = pool * r.w / wsum; r.f = Math.max(1, Math.floor(r.v)); acc += r.f; });
  let rest = pool - acc;
  const byFrac = raw.slice().sort((a, b) => (b.v - Math.floor(b.v)) - (a.v - Math.floor(a.v)));
  while (rest > 0) { let moved = 0; byFrac.forEach((r) => { if (rest > 0) { r.f++; rest--; moved++; } }); if (!moved) break; }
  raw.forEach((r) => { out[r.n] = r.f; });
  return out;
}
// 配分を直す相手。開いている枠、無ければ今やっている枠。
function planSlot() {
  const rows = planRows();
  if (U.planSec) { const slot = planEditSlot(U.planSec); if (slot || S.recMode && U.view === "recplan") return slot; }
  const lv = rows.find((x) => x.live);
  return lv ? planEditSlot(lv.s.id) : null;
}
// 「全員」にしている時は、同じ直しを他の人の枠にも入れる。休憩は触らない。
function secApply(t, fn) {
  if (!t || !planEditSlot(t.id)) return;
  fn(t);
  if (!S.secAll) return;
  (S.plan.slots || []).forEach((sl) => { if (sl !== t && sl.kind !== "break" && (sl.songId || "") === (t.songId || "")) fn(sl); });
}
// 区切りの合計と、その人の持ち時間（準備を含む）
function secSum(slot) {
  return sectionsOf(slot).reduce((a, x) => a + Number(x.min || 0), 0);
}
// 録り終わった区切りの、予定と実際の差（−なら巻き）
function slotGap(slot) {
  const ss = sectionsOf(slot);
  const done = ss.filter((x) => x.done);
  if (!done.length) return null;
  return done.reduce((a, x) => a + x.used - x.min, 0);
}

/* ---- 進行表 ---- */
function hm2min(t) {
  const x = String(t == null ? "" : t).trim().replace(/[：．。\.]/g, ":").replace(/[^\d:]/g, "");
  let m = /^(\d{1,2}):(\d{1,2})$/.exec(x);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = /^(\d{3,4})$/.exec(x);                 // 1000 / 930
  if (m) { const v = m[1]; return Number(v.slice(0, v.length - 2)) * 60 + Number(v.slice(-2)); }
  m = /^(\d{1,2})$/.exec(x);                 // 10 → 10:00
  if (m) return Number(m[1]) * 60;
  return 600;
}
const min2hm = (v) => { const x = ((Math.round(v) % 1440) + 1440) % 1440; return String(Math.floor(x / 60)).padStart(2, "0") + ":" + String(x % 60).padStart(2, "0"); };
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const dmin = (v) => (v > 0 ? "+" + v : String(v)) + "分";

// 予定と、実際の進み具合から見込みを出す
// Shift only explicitly selected, unstarted slots; never alter actual takes/timing.
function shiftedPlanSlots(slots, targetId, delta) {
  if (!Array.isArray(slots) || !Number.isInteger(delta) || ![-5,5].includes(delta)) throw Error("時刻変更が不正です。");
  const hits = slots.filter(x => x.id === targetId), ids = new Set(slots.map(x => x.id));
  if (hits.length !== 1 || ids.size !== slots.length) throw Error("対象の枠を一意に確認できません。");
  const target = hits[0], day = target.date || target.day;
  if (!day || !Number.isInteger(target.at) || target.a0 != null || target.a1 != null || target.scheduleTimeUnconfirmed) throw Error("確定した未開始の枠を選んでください。");
  const selected = new Set(slots.filter(x => (x.date || x.day) === day && x.at >= target.at && x.a0 == null && x.a1 == null).map(x => x.id));
  const next = slots.map(x => {
    if (!selected.has(x.id)) return x;
    if (x.scheduleTimeUnconfirmed || !Number.isInteger(x.at) || !Number.isInteger(x.min) || x.min <= 0 || x.at+delta < 0 || x.at+delta+x.min > 2880) throw Error("未確定または日付をまたぐ時刻は変更できません。");
    return {...x, at:x.at+delta};
  });
  for (const a of next.filter(x => selected.has(x.id))) for (const b of next) {
    if (a.id === b.id || (b.date || b.day) !== day) continue;
    const start = b.a0 != null ? b.a0 : b.at, end = b.a1 != null ? b.a1 : start + b.min;
    if (!Number.isFinite(start) || !Number.isFinite(end)) throw Error("同日の枠の時刻を確認してください。");
    if (Math.max(a.at,start) < Math.min(a.at+a.min,end)) throw Error("別の枠と時間が重なるため変更していません。");
  }
  return next;
}
function planRows() {
  const p = S.plan || { slots: [] };
  const slots = p.slots || [];
  const start = hm2min(p.start);
  const now = nowMin();
  let plan = start, cursor = start;
  let lastDay = null;
  return slots.map((s) => {
    // 予定表から取り込んだ枠は自分の開始時刻を持っている。
    // 日が変わった時や、前の枠と繋がっていない時は、その時刻から数え直す。
    if (s.at != null) {
      const dayChanged = s.day && s.day !== lastDay;
      if (dayChanged || plan !== s.at) { plan = s.at; cursor = s.at; }
    }
    if (s.day) lastDay = s.day;

    const pS = plan, pE = plan + Number(s.min || 0);
    plan = pE;
    const r = { s, pS, pE };
    // 巻いても押しても、後ろの枠の時刻は動かさない。
    // 予定は予定として残し、実績はその枠の中だけに出す。
    if (s.a0 != null && s.a1 != null) { r.aS = s.a0; r.aE = s.a1; cursor = pE; r.done = true; }
    else if (s.a0 != null) {
      r.aS = s.a0;
      // 早く始めても終わりは予定どおり。押して始めた時だけ後ろにずらす。
      r.aE = Math.max(pE, s.a0 + Number(s.min || 0));
      cursor = pE;                            // 後ろの枠は予定どおりのまま
      r.live = true;
    }
    else { r.aS = cursor; r.aE = cursor + Number(s.min || 0); cursor = r.aE; }
    return r;
  });
}

// 送られてきた予定表の文をそのまま読み取る。
//   8/19＠高輪スタジオ
//   11:00~12:30 斉藤
//   (休憩)
// のような形。日付ごとにまとめ、時刻の空きは休憩として入れる。
function parseSchedule(text) {
  const zen = (t) => String(t).replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[：]/g, ":").replace(/[〜～－ー–—]/g, "~").replace(/[＠]/g, "@");
  // 貼り付けで改行が消えることがあるので、日付と時刻の前で切り直す
  let body = zen(text)
    .replace(/(\d{1,2}\s*[\/月]\s*\d{1,2}日?\s*(?:\(.\)|（.）)?\s*@)/g, "\n$1")
    .replace(/(\d{1,2}:\d{2}\s*~\s*\d{1,2}:\d{2})/g, "\n$1")
    .replace(/([（(]\s*(?:休憩|休み|昼|昼食|夕食|ブレイク)\s*[）)])/g, "\n$1\n");
  const lines = body.split(/\r?\n/).map((x) => x.trim());
  const days = [];
  let day = null;
  let title = "";
  lines.forEach((raw) => {
    if (!raw) return;
    const d = /^(\d{1,2})\s*[\/月]\s*(\d{1,2})日?\s*(?:\(.\)|（.）)?\s*@?\s*(.*)$/.exec(raw);
    const tm = /^(\d{1,2}):(\d{2})\s*~\s*(\d{1,2}):(\d{2})\s*(.*)$/.exec(raw);
    if (tm) {
      if (!day) { day = { label: "", place: "", items: [] }; days.push(day); }
      const a = Number(tm[1]) * 60 + Number(tm[2]);
      let b = Number(tm[3]) * 60 + Number(tm[4]);
      if (b <= a) b += 1440;                       // 日をまたぐ
      let nm = tm[5].replace(/[（(].*?[）)]/g, "").trim();
      nm = nm.split(/[\s　]+/)[0] || nm;        // 「斉藤 ○○」なら先頭だけ
      nm = nm.replace(/^[@＠].*$/, "").trim();
      day.items.push({ a, b, name: nm });
      return;
    }
    if (d) {                                       // 日付の行
      day = { label: `${Number(d[1])}/${Number(d[2])}`, place: (d[3] || "").trim(), items: [] };
      days.push(day);
      return;
    }
    if (/^[（(]?\s*(休憩|休み|昼|昼食|夕食|ブレイク)\s*[）)]?$/.test(raw)) {
      if (day) day.items.push({ brk: true });
      return;
    }
    if (!day && !title) title = raw;               // いちばん上は見出しとみなす
  });
  const out = [];
  days.forEach((dd) => {
    const items = dd.items.filter((x) => !x.brk || true);
    let prev = null;
    items.forEach((x) => {
      if (x.brk) return;                           // 空きから自動で作るので、印だけの行は使わない
      if (prev != null && x.a > prev) {
        out.push({ kind: "break", name: "休憩", min: x.a - prev, day: dd.label, place: dd.place });
      }
      out.push({ kind: "member", name: x.name || "（名前なし）", min: x.b - x.a,
        at: x.a, day: dd.label, place: dd.place });
      prev = x.b;
    });
  });
  return { title, days, slots: out };
}

function applySchedule(text) {
  const r = parseSchedule(text);
  if (!r.slots.length) { alert("予定を読み取れませんでした。\n「11:00~12:30 斉藤」のような行が要ります。"); return null; }
  const nPerson = r.slots.filter((x) => x.kind === "member").length;
  const brk = r.slots.length - nPerson;
  const dayList = r.days.filter((d) => d.items.length).map((d) => d.label || "（日付なし）").join("、");
  const first = r.slots.find((x) => x.kind === "member");
  const msg = `${r.title ? r.title + "\n\n" : ""}${dayList}\n`
    + `${nPerson}人ぶん・休憩${brk}回\n\n`
    + r.slots.map((x) => `${x.day ? x.day + " " : ""}${x.at != null ? min2hm(x.at) + " " : ""}${x.name}（${x.min}分）`).join("\n")
    + `\n\nこの通りに組みますか？\n（いまの進行表は置き換わります）`;
  if (!confirm(msg)) return null;
  pushUndo();
  S.plan = S.plan || { slots: [] };
  S.plan.start = first && first.at != null ? min2hm(first.at) : (S.plan.start || "10:00");
  S.plan.slots = r.slots.map((x) => ({
    id: uid(), name: x.name, min: x.min, kind: x.kind,
    at: x.at != null ? x.at : null,          // 予定の開始時刻（自動で始める時に使う）
    day: x.day || "", place: x.place || "",
  }));
  save(); render();
  alert(`組みました。\n${dayList}　${nPerson}人ぶん`);
  return r;
}

function viewPlan() {
  const songScoped = S.recMode || !!U.planSongId;
  const songId = U.planSongId || S.rsongId;
  const matches = S.rsongs.filter(so => so.id === songId);
  const scopedSong = matches.length === 1 ? matches[0] : null;
  const readOnlyScope = songScoped && (!scopedSong || (typeof recordingPlanSourceId === "function" ? recordingPlanSourceId(S.rsongId) : S.rsongId) !== scopedSong.id || !recordingPlanSongCanSelect(scopedSong.id)
    || (S.plan?.slots || []).some(slot => slot.a0 != null && slot.a1 == null && slot.songId !== scopedSong.id));
  const canEdit = !songScoped || !!recordingPlanEditableSongId();
  const allRows = planRows().filter(row => !songScoped || scopedSong && row.s.songId === scopedSong.id);
  const dayKey=s=>{const m=/^(\d{1,2})\/(\d{1,2})$/.exec(s.day||"");return m?Number(m[1])*100+Number(m[2]):null;};
  if(allRows.every(r=>/^\d{4}-\d{2}-\d{2}$/.test(r.s.date||'')&&Number.isFinite(r.s.at)))allRows.sort((a,b)=>a.s.date.localeCompare(b.s.date)||a.pS-b.pS);
  else if(allRows.every(r=>dayKey(r.s)!==null&&Number.isFinite(r.s.at)))allRows.sort((a,b)=>dayKey(a.s)-dayKey(b.s)||a.pS-b.pS);
  const dayList = [...new Set(allRows.map((r) => r.s.day).filter(Boolean))];
  // 日付が複数ある時は、その日だけを見られるようにする
  const selectedDay = songScoped ? U.planSongDay : U.planDay;
  const pickDay = dayList.length > 1 && selectedDay && dayList.includes(selectedDay) ? selectedDay : "";
  /* 終わった枠は隠す。ただし今日の分は、終わっても残しておく。 */
  const td = new Date();
  const todayStr = `${td.getMonth() + 1}/${td.getDate()}`;
  const shown = allRows;
  const rows = pickDay ? shown.filter((r) => r.s.day === pickDay) : shown;
  const now = S.recMode ? recScheduleClock().seconds / 60 : nowMin();
  // 配分を開く枠。何も開いていなければ、今やっている枠を開いておく。
  const liveSlotId = (rows.find((r) => r.live) || { s: {} }).s.id || "";
  const openSlot = canEdit && U.planSec && rows.some((r) => r.s.id === U.planSec) ? U.planSec : "";
  const liveIdx = rows.findIndex((r) => r.live);
  const nextIdx = rows.findIndex((r) => !r.done && !r.live);
  const last = rows[rows.length - 1];
  const gap = last && (!last.s.recActualSchedule?.date || last.s.recActualSchedule.date === last.s.date) ? last.aE - last.pE : 0;

  const current = rows.find(row => row.live);
  const autoBar = S.recMode ? `<div class="row" style="gap:10px;margin-bottom:12px;flex-wrap:wrap">
    <button class="chip sm" data-act="recschedule" aria-pressed="${!U.recSchedulePaused}">${U.recSchedulePaused ? "予定に合わせる" : "自動開始中"}</button>
    ${current?.live ? `<span>${h(current.s.name)} · 開始中</span><span id="pcd2" role="timer" style="font-variant-numeric:tabular-nums"></span>` : ""}</div>` : "";
  const dayBar = dayList.length > 1 ? `<div class="plan-days"><button data-act="planday" data-id="">全日程</button>${dayList.map(d => `<button data-act="planday" data-id="${h(d)}" aria-pressed="${pickDay === d}">${h(d)}</button>`).join("")}</div>` : "";

  const list = rows.map((r, i) => {
    const s = r.s;
    const dayHead = s.day && (i === 0 || rows[i - 1].s.day !== s.day) ? `<h3 class="plan-day">${h(s.day)}${s.place ? " · " + h(s.place) : ""}</h3>` : "";
    const isBreak = s.kind === "break";
    const col = r.live ? "var(--accent)" : r.done ? "var(--dim)" : isBreak ? "#7FB3FF" : "var(--text)";
    const diff = r.done ? (r.aE - r.aS) - Number(s.min || 0) : 0;
    const rest = r.live ? r.aE - now : 0;
    return `${dayHead}<div class="row card plan-row${r.live ? " is-live" : ""}${isBreak ? " is-break" : ""}" data-drop="p:${s.id}" style="margin-bottom:8px;padding:11px 12px;flex-wrap:wrap;max-width:100%;${r.live ? "outline:1px solid var(--accent)" : ""}">
      ${songScoped ? "" : `<span class="grip" data-drag="plan:${s.id}">⣿</span>`}
      <button class="grow" style="text-align:left;min-width:0" data-act="psecgo" data-id="${s.id}"${readOnlyScope ? " disabled" : ""}>
        <div class="row" style="gap:8px;min-width:0">
          <span style="font-size:12px;color:var(--dim);font-variant-numeric:tabular-nums;flex:0 0 auto">${min2hm(r.done && s.recActualSchedule ? r.pS : r.aS)}–${min2hm(r.done && s.recActualSchedule ? r.pE : r.aE)}</span>
          <span class="trunc" style="color:${col};font-weight:${r.live ? 700 : 400}">${h(compactMemberLabel(s.name || (isBreak ? "休憩" : "—")))}</span>
        </div>
        <div style="font-size:11px;color:var(--dim);margin-top:2px">
          ${s.min}分${s.scheduleTimeUnconfirmed ? "　時刻未確認・自動切替対象外" : ""}
          ${r.done ? `　実際 ${s.recActualSchedule ? h(s.recActualSchedule.date || s.recActualSchedule.day || "") + " " + min2hm(r.aS) + "–" + min2hm(r.aE) + " · " : ""}${r.aE - r.aS}分 <span style="color:${diff > 0 ? "var(--bad)" : diff < 0 ? "var(--good)" : "var(--dim)"}">${diff ? dmin(diff) : "ぴったり"}</span>` : ""}
          ${r.live ? `　<b data-plan-time="${h(s.id)}" style="color:${rest < 0 ? "var(--bad)" : "var(--accent)"}">${rest >= 0 ? "残り " + rest + "分" : "超過 " + (-rest) + "分"}</b>` : ""}
          ${!r.done && !r.live && i === nextIdx ? `　<span style="color:var(--accent)">次</span>` : ""}
        </div>
      </button>
      ${isBreak || !canEdit ? "" : `<button class="chip sm" data-act="psecopen" data-id="${s.id}"
        style="${openSlot === s.id ? "background:var(--panel2);color:var(--accent);border:1px solid var(--accent)" : "color:var(--dim)"}">配分</button>`}
      ${isBreak && canEdit && (!songScoped || s.a0 == null && s.a1 == null) ? `<button class="chip sm" data-act="peditbreak" data-id="${s.id}">時間</button>` : ""}
      ${readOnlyScope ? "" : r.live ? `<button class="chip sm rec-primary" data-act="pnext" data-id="${s.id}">${isBreak ? "休憩終了" : "終了"}</button>`
        : !r.done ? `<button class="chip sm rec-primary" data-act="pstart" data-id="${s.id}">${isBreak ? "休憩開始" : "今から開始"}</button>`
        : `<button class="chip sm" data-act="pundo" data-id="${s.id}">戻す</button>`}
      ${!songScoped && !r.done && !r.live && Number.isInteger(s.at) && (s.date || s.day) ? `<details class="plan-more"><summary>時刻を調整</summary><span class="note">この枠以降・同日の未開始枠</span><button data-act="pshift" data-id="${s.id}|-5">5分早める</button><button data-act="pshift" data-id="${s.id}|5">5分遅らせる</button></details>` : ""}
      ${!readOnlyScope && r.live ? `<details class="plan-more"><summary>その他</summary><button data-act="pretry" data-id="${s.id}">やり直す</button><button data-act="pcancel" data-id="${s.id}">開始状態だけ解除</button></details>` : ""}
    </div>
    ${openSlot === s.id && sectionsOf(s).length ? (() => {
      const sum = secSum(s);
      const cap = Number(s.min || 0);
      const over = sum - cap;
      return `<div class="card" style="margin:-4px 0 8px 14px;padding:10px 12px">
      <div class="row" style="margin-bottom:8px">
        <span class="grow trunc" style="font-size:10px;color:var(--dim);min-width:0">${h(recSong() ? recSong().title : "")} の配分</span>
        <button class="chip sm" data-act="psecord"
          style="${U.secOrd ? "color:var(--accent);border:1px solid var(--accent)" : "color:var(--dim)"}">${U.secOrd ? "おわり" : "録る順"}</button>
        ${U.secOrd ? "" : `<button class="chip sm" data-act="psecall" data-id="${s.id}"
          style="${S.secAll ? "background:var(--accent);color:#0A0A0A;font-weight:700" : "color:var(--dim)"}">${S.secAll ? "この曲の全員に反映中" : "この人だけ"}</button>`}
      </div>
      ${U.secOrd ? `<div style="font-size:10px;color:var(--dim);margin:-4px 0 8px">上から順に録ります。⣿ をつまんで入れ替え。曲ごとに覚えます</div>`
        : `<div style="font-size:11px;margin:-4px 0 8px;color:${over > 0 ? "var(--bad)" : over < 0 ? "var(--dim)" : "var(--good)"}">
        使う ${sum}分 ／ 持ち時間 ${cap}分${over > 0 ? `　${over}分 はみ出しています` : over < 0 ? `　余裕 ${-over}分` : "　余裕なし"}</div>`}
      ${U.secOrd ? (() => {
        const ord = sectionOrder();
        const tg = tagSecNames();
        return ord.map((nm, k) => `<div class="row" data-drop="sc:${h(nm)}"
          style="margin-bottom:6px;padding:7px 8px;border-radius:8px;background:var(--panel2)">
          <span class="grip" data-drag="sec:${h(nm)}">⣿</span>
          <span style="width:20px;font-size:11px;color:var(--dim);text-align:right">${k + 1}</span>
          <span class="grow trunc" style="font-size:13px;font-weight:600">${h(nm)}</span>
          ${tg.includes(nm) ? `<span style="font-size:10px;color:var(--dim)">表記</span>` : ""}
        </div>`).join("") + ((recSong() || {}).secOrder ? `<button class="chip sm" data-act="psecord0"
          style="margin-top:4px;width:100%;color:var(--dim)">曲の並び順に戻す</button>` : "");
      })() : sectionsOf(s).map((x) => x.skip ? `<div class="row" style="margin-bottom:6px;opacity:.4">
        <span style="width:56px;font-size:12px;text-decoration:line-through">${h(x.name)}</span>
        <span style="font-size:12px;color:var(--dim)">コピー（録らない）</span>
        <span class="grow"></span>
        <button class="chip sm" data-act="pskip" data-id="${h(x.name)}" style="color:var(--dim)">戻す</button>
      </div>` : `<div class="row" style="margin-bottom:6px">
        <span style="width:56px;font-size:12px;color:${x.live ? "var(--accent)" : x.done ? "var(--dim)" : "var(--text)"}">${h(x.name)}</span>
        <button class="chip sm" data-act="psec" data-id="${h(x.name)}|-5">−5</button>
        <button class="chip sm" data-act="psec" data-id="${h(x.name)}|-1">−1</button>
        <button data-act="psecnum" data-id="${h(x.name)}" style="min-width:52px;text-align:center;font-size:13px;font-weight:700;padding:3px 0;border-radius:6px;background:var(--panel2)">${x.min}分</button>
        <button class="chip sm" data-act="psec" data-id="${h(x.name)}|1">＋1</button>
        <button class="chip sm" data-act="psec" data-id="${h(x.name)}|5">＋5</button>
        <span class="grow"></span>
        ${x.live ? `<span style="font-size:11px;color:var(--accent)">ここ</span>`
          : x.prep ? "" : `<button class="chip sm" data-act="pskip" data-id="${h(x.name)}" style="color:var(--dim)">録らない</button>`}
      </div>`).join("")}
      ${U.secOrd ? "" : `<div class="row" style="margin-top:6px">
        <button class="chip sm grow" data-act="pseceven">${SEC_MIN}分ずつに戻す</button>
        <button class="chip sm grow" data-act="psecbars">持ち時間いっぱいに割る</button>
        ${r.live ? `<button class="chip sm grow" data-act="pnextsec">次へ</button>` : ""}
      </div>
      ${S.secAll ? `<div style="font-size:10px;color:var(--accent);margin-top:6px">直した分は、この曲の休憩をのぞく全員の枠に同じように入ります</div>`
        : `<button class="chip sm" data-act="pseccopy" style="margin-top:6px;color:var(--dim);width:100%">いまの配分をこの曲のほかの全員にも配る</button>`}`}
    </div>`; })() : ""}`;
  }).join("");

  // 誰を足すかを、読み込んだ曲のグループから拾う
  // 登録したメンバーだけを出す。自動では拾わない。
  const rosters = {};
  Object.keys(S.rosters || {}).forEach((k) => { if ((S.rosters[k] || []).length) rosters[k] = S.rosters[k]; });
  const used = new Set(S.plan.slots.map((x) => x.name));
  const gorder2 = S.groups.map((g) => g.name).filter(Boolean);
  const memberPick = Object.keys(rosters)
    .sort((x, y) => {
      const ix = gorder2.indexOf(x), iy = gorder2.indexOf(y);
      return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy);
    })
    .map((gn) => `
    <div class="row" style="margin:10px 0 4px">
      <span class="grow" style="font-size:10px;color:var(--dim)">${h(gn)}　${rosters[gn].length}人</span>
      <button data-act="proster" data-id="${h(gn)}" style="font-size:11px;color:var(--dim);padding:2px 6px">直す</button>
    </div>
    <div class="chips">${rosters[gn].map((nm) => `<button class="chip sm" data-act="paddm" data-id="${h(nm)}"
      style="${used.has(nm) ? "opacity:.4" : ""}">${h(nm)}</button>`).join("")}</div>`).join("");

  const total = rows.reduce((a, r) => a + Number(r.s.min || 0), 0);
  const doneMin = rows.filter((r) => r.done).reduce((a, r) => a + (r.aE - r.aS), 0);
  const leftSlots = rows.filter((r) => !r.done);
  const leftMin = leftSlots.reduce((a, r) => a + Number(r.s.min || 0), 0);
  const endPlan = last ? last.pE : hm2min(S.plan.start);
  const endNow = last ? last.aE : endPlan;

  return `
  <div class="hd"><button class="ic" data-act="recback">‹</button><b>進行</b>
    <span class="grow"></span>
    <span style="font-size:12px;color:${gap > 0 ? "var(--bad)" : gap < 0 ? "var(--good)" : "var(--dim)"}">
      ${last ? (gap ? dmin(gap) : "予定どおり") : ""}</span></div>
  <div class="scroll pad">
    <div class="plan-song">${h((songScoped ? scopedSong : recSong())?.title || "曲を選択してください")}</div>
    ${readOnlyScope && scopedSong ? '<p class="note">録音画面は切り替えず、この曲の予定を表示しています。</p>' : ""}
    ${!songScoped && U.planShiftUndo ? '<button class="ghost" data-act="pshiftundo">直前の時刻調整を戻す</button>' : ""}
    ${autoBar}${dayBar}${list || `<p class="note">${songScoped ? scopedSong ? 'この曲に連携した進行表はありません。' : 'RECの曲を選択してください。' : '予定はまだありません'}</p>`}
    ${songScoped ? "" : `<details class="plan-settings"><summary>進行表を編集</summary>
    <div class="card">
      <div class="row" style="gap:10px;margin-bottom:10px">
        <span style="font-size:11px;color:var(--dim);width:40px">開始</span>
        <input class="field" id="pstarttime" value="${h(S.plan.start)}" placeholder="10 / 1000 / 10:00" style="width:110px">
        <button class="chip sm" data-act="psetstart">決定</button>
        <span class="grow"></span>
        <span style="font-size:11px;color:var(--dim)">1人</span>
        <button class="chip sm" data-act="psetdef" data-id="-15">−15</button>
        <b style="min-width:38px;text-align:center">${S.planMin}分</b>
        <button class="chip sm" data-act="psetdef" data-id="15">＋15</button>
        <span style="font-size:11px;color:var(--dim)">RH</span>
        <button class="chip sm" data-act="psetprep" data-id="-5">−5</button>
        <b style="min-width:34px;text-align:center">${S.planPrep}分</b>
        <button class="chip sm" data-act="psetprep" data-id="5">＋5</button>
      </div>
      <div class="row" style="gap:14px;flex-wrap:wrap">
        <div><div style="font-size:10px;color:var(--dim)">終わり</div>
          <b style="font-size:19px;color:${gap > 0 ? "var(--bad)" : "var(--text)"}">${min2hm(endNow)}</b>
          ${gap ? `<span style="font-size:11px;color:${gap > 0 ? "var(--bad)" : "var(--good)"}">　${dmin(gap)}</span>` : ""}</div>
        <div><div style="font-size:10px;color:var(--dim)">残り</div>
          <b style="font-size:19px">${Math.max(0, endNow - now)}分</b></div>
        <div><div style="font-size:10px;color:var(--dim)">未消化</div>
          <b style="font-size:19px">${leftMin}分</b>
          <span style="font-size:11px;color:var(--dim)">　${leftSlots.length}人</span></div>
        <div><div style="font-size:10px;color:var(--dim)">全体</div>
          <b style="font-size:19px">${Math.floor(total / 60)}時間${total % 60 ? (total % 60) + "分" : ""}</b></div>
      </div>
    </div>
    ${rows.some((r) => !r.done) ? `<button class="ghost" data-act="prebal">残り時間で振り直す</button>` : ""}
    <div class="card">
      ${memberPick || ""}
      <button class="ghost" data-act="prosternew" style="margin-top:10px">メンバーを登録する</button>
      <div class="row" style="gap:8px;margin-top:10px">
        <input class="field grow" id="pname" placeholder="名前を打って足す">
        <input class="field" id="pmin" type="number" inputmode="numeric" placeholder="${S.planMin}" style="width:74px">
        <button class="chip sm" data-act="padd">追加</button>
      </div>
      <button class="ghost" data-act="pbreak" style="margin-top:8px">休憩を入れる</button>
      <button class="ghost" data-act="pastesched" style="margin-top:8px;color:var(--accent)">予定表を貼って組む</button>
    </div>
    </details>`}
    <div style="height:40px"></div>
  </div>`;
}

/* ---- レコーディングの歌詞をPDFにする ---- */
// The layout belongs to this preview session, never to a show or a publication.
function viewPDF(rec) {
  const phone = U.pdfLayout ? U.pdfLayout === "phone" : matchMedia("(max-width: 600px), (pointer: coarse) and (max-height: 500px)").matches;
  const tabs = '<div class="pdf-layout noprint" role="group" aria-label="PDFの形式">' +
    [["phone", "スマホ縦"], ["a4", "A4 印刷用"]].map(([id,label]) =>
      '<button data-act="pdf-layout" data-id="' + id + '" aria-pressed="' + (phone === (id === "phone")) +
      '"' + (U.pdfBuilding ? ' disabled' : '') + '>' + label + '</button>').join("") + '</div>';
  return rec ? viewRecPrint(phone, tabs) : viewPrint(phone, tabs);
}

function phoneSheet(title, detail, body) {
  const split = String(title).match(/^((?:M|EN)\s*\d+(?:[（(][^）)]{1,8}[）)])?)\s+(.+)$/i);
  return '<section class="prs phone-sheet"><header><div class="phone-title">' +
    (split ? '<span>' + h(split[1]) + '</span> ' + h(split[2]) : h(title)) + '</div>' +
    (detail ? '<div class="phone-detail">' + h(detail) + '</div>' : '') +
    '</header>' + body + '</section>';
}

function phoneRow(name, text, notes, start, status = "") {
  return '<div class="phone-line' + (start ? ' phone-start' : '') + '">' +
    '<div class="phone-who' + (status ? ' phone-change' : '') + '">' + h(name) + '</div>' +
    '<div class="phone-part"><div class="phone-lyric">' + text + '</div>' + notes + '</div></div>';
}

// Preserve character offsets in the source, even with inline singer names and manual breaks.
function phonePhrase(line, notes, skip) {
  const breaks = new Set(lyricBreakOffsets(line));
  const chars = Array.from(line.t || "");
  let mark = "", out = "";
  for (let i = skip; i < chars.length; i++) {
    const hit = notes.find(n => n.from == null || (n.from <= i && i <= n.to));
    const active = hit ? noteColor({...hit,tags:hit.tags || []}) : "";
    if (mark !== active) {
      if (mark) out += '</u>';
      if (active) out += '<u style="border-bottom-color:' + active + '">';
      mark = active;
    }
    if (i !== skip && breaks.has(i)) out += '<br>';
    out += h(chars[i]);
  }
  return out + (mark ? '</u>' : '');
}

function phoneFeedback(note, previous) {
  const body = [(note.tags || []).map(tagName).join("・"), note.pitch && pitchLabel(note.pitch), note.memo]
    .filter(Boolean).join("　");
  return '<div class="phone-note" style="background:' + noteColor({...note,tags:note.tags || []}) + '">' + h(body || '指摘') +
    (previous ? ' <span class="phone-previous">前回' + (note.previousDate ? " " + h(note.previousDate) : "") + '</span>' : '') + '</div>';
}

function phoneLiveSheet(so, notes, earlier, memo) {
  const blocks = sectionBlocks(so).map(b =>
    h(b) + '　' + h((assignmentIsAll(so,"blocks",b) ? "全" : names(blockParts(so,b))) || "—"));
  let body = blocks.length ? '<div class="phone-blocks">' + blocks.join("<br>") + '</div>' : "";
  let last = "", gap = true;
  so.lines.forEach((line,i) => {
    if (line.cut) return;
    if (line.gap) { gap = true; return; }
    const inline = !line.label && !line.labelRaw && !line.raw && !line.parts?.length &&
      String(line.t || "").match(/^〔([^〔〕\n]{1,40})〕(?=\S|\s+\S)/);
    let who = inline ? inline[1] : (labelOf(so,i) || line.labelRaw || line.raw || "");
    if (line.extraRaw && !who.includes(line.extraRaw)) who += (who ? "　" : "") + line.extraRaw;
    const status = lineStatus(so,i);
    const start = gap || !!who && who !== last || !!status;
    const current = notes.filter(n => covers(n,i));
    const past = earlier.filter(n => n.lineIdx === i);
    const feedback = current.filter(n => n.lineIdx === i).map(n => phoneFeedback(n,false)).join("") +
      past.map(n => phoneFeedback(n,true)).join("");
    const phrase = phonePhrase(line,current.concat(past),inline ? Array.from(inline[0]).length : 0);
    body += phoneRow(start ? who : "", phrase, feedback, start, status);
    last = who || (gap ? "" : last);
    gap = false;
  });
  if (memo) body += '<div class="phone-summary"><b>総括</b>　' + h(memo) + '</div>';
  const group = S.groups.find(g => g.id === so.groupId);
  return phoneSheet(songName(so), [group && groupDisplayName(group), showName(so.showId)].filter(Boolean).join("　"), body);
}

function phoneRecSheet(so, numberedRows, marks, hidden) {
  let body = "", gap = true;
  so.lines.forEach((line,i) => {
    if (line.cut || hidden.has(i)) return;
    if (line.gap) { gap = true; return; }
    const mark = marks.info[i];
    if (mark) body += '<div class="phone-blocks">' + h(mark.vt) + '</div>';
    for (const segment of numberedRows[i]) {
      const first = segment.index === 0;
      const cue = first && recordingAssignmentCue(so,i);
      const who = [first && line.tag ? "［" + line.tag + "］" : "", segment.sec,
        S.recBars && segment.number != null ? String(segment.number) : "",
        first && (cue?.start ? cue.text : line.labelRaw || line.label)].filter(Boolean).join(" ");
      const text = line.add ? "（" + segment.text + "）" : segment.text;
      body += phoneRow(who,h(text),"",gap || !!segment.sec || !!mark && first || !!cue?.start);
      gap = false;
    }
  });
  return phoneSheet(so.title,so.credit,body);
}


function viewRecPrint(phone = false, tabs = "") {
  const so = recSong();
  if (!so) return `<div class="hd"><button class="ic" data-act="recback">‹</button><b>PDF</b></div>`;
  const numberedRows = recordingBarRows(so);
  const vm3 = vtMarks(so);
  const hiddenRecLines = recordingHiddenLineIndexes(so);
  const trs = phone ? [] : so.lines.map((l, i) => {
    if (l.cut || hiddenRecLines.has(i)) return "";
    if (l.gap) return `<tr class="prz"><td class="prn"></td><td class="prx"></td></tr>`;
    const vh3 = vm3.info[i];
    const hd = vh3 ? `<tr class="prv"><td class="prn"></td><td class="prx"><b>${h(vh3.vt)}</b></td></tr>` : "";
    return hd + numberedRows[i].map(segment => `<tr data-line="${i}" data-segment="${segment.index}"><td class="prn">${l.tag && !segment.index ? "［" + h(l.tag) + "］" : ""}${segment.sec ? h(segment.sec) + " " : ""}${S.recBars && segment.number != null ? segment.number : ""}${recordingAssignmentBadge(so,i,segment.index > 0) ? "<br>" + recordingAssignmentBadge(so,i,segment.index > 0) : ""}</td><td class="prx">${l.add && !segment.index ? "（" : ""}${h(segment.text)}${l.add && segment.index === numberedRows[i].length - 1 ? "）" : ""}</td></tr>`).join("");
  });
  return `
  <div class="hd noprint"><button class="ic" data-act="recback">‹</button><b>PDF・印刷</b>
    <span class="grow"></span>
    <button class="chip sm" data-act="rbars" style="${S.recBars ? "background:var(--accent);color:#0A0A0A" : ""}">番号</button>
    <button class="chip sm" data-act="doprint" style="background:var(--accent);color:#0A0A0A">PDFで保存</button></div>
  ${tabs}
  <div class="scroll">
    ${phone ? `<div id="prpage" data-layout="phone">${phoneRecSheet(so,numberedRows,vm3,hiddenRecLines)}</div>` : `<div class="pr" id="prpage"><section class="prs"><div class="prbox"><div class="prin">
      <h3>${h(so.title)}<span class="prc">　${h(so.credit)}</span></h3>
      ${(() => {
        const nc2 = Math.max(1, Math.min(4, Number(so.cols || 1)));
        const bk = (so.colBreaks || []).filter((x) => x > 0 && x < so.lines.length);
        if (nc2 < 2 || !bk.length) return `<table class="prg" style="table-layout:auto">${trs.join("")}</table>`;
        const parts = []; let from = 0;
        bk.concat([so.lines.length]).forEach((to) => { if (to > from) parts.push(trs.slice(from, to).join("")); from = to; });
        return `<div style="display:flex;gap:6mm;align-items:flex-start">${
          parts.map((pp) => `<div style="flex:1;min-width:0"><table class="prg" style="table-layout:auto">${pp}</table></div>`).join("")}</div>`;
      })()}
    </div></div></section></div>`}
    <div class="noprint" style="height:40px"></div>
  </div>`;
}

/* ---- 紙／PDF ---- */
// 1曲を「A4より一回り小さい箱」に入れ、中身をその箱に収まる倍率まで縮める。
// 紙のサイズはmmで指定するので、端末や印刷時の拡大縮小に左右されない。
// 箱からはみ出た分は切り取られるため、2ページ目が発生しない。


// 紙の組み方。"xl"＝元のExcelの見た目（既定）、"plain"＝見やすい並び。端末ごとに覚える。
function prLook() { try { return localStorage.getItem("uc_prLook") || "xl"; } catch (e) { return "xl"; } }
function setPrLook(v) { try { recordingInboxStorageSet("uc_prLook", v); } catch (e) { /* 覚えられなくても動く */ } }

const PR_BASE = 15;   // 画面の基準の文字の大きさ
// 1曲は必ず1枚に収める。紙の幅の中で折り返し、高さに収まるまで文字を小さくする。
function fitPrintDOM() {
  const pr = document.getElementById("prpage");
  if (!pr || pr.dataset.layout === "phone") return;
  pr.style.transform = "none";
  pr.querySelectorAll(".prs").forEach((sec) => {
    const box = sec.querySelector(".prbox");
    const inner = sec.querySelector(".prin");
    const body = sec.querySelector(".prbody");
    if (!box || !inner) return;
    box.style.height = "";                 // いったん元の高さ（上限）に戻す
    const bw = box.clientWidth, bh = box.clientHeight;
    if (!bw || !bh) return;
    const xl = sec.querySelector(".prxl");
    if (xl) {
      // Excelの見た目は文字を組み直さず、表ごと縮めて紙に収める
      inner.style.transform = "none";
      inner.style.fontSize = PR_BASE + "px";
      inner.style.width = bw + "px";
      xl.style.transform = "none";
      xl.style.marginBottom = "";
      const table = xl.querySelector('.xlt');
      const rows = Array.from(table?.rows || []);
      const rowY = index => rows.find(row => Number(row.dataset.xlRow) >= index)?.offsetTop ?? table?.offsetHeight ?? 0;
      // Callouts are anchored to Excel rows too. Follow expanded rows and let
      // their text grow before measuring, instead of clipping or covering lyrics.
      xl.querySelectorAll('.xlshape[data-xl-from]').forEach(shape => {
        const top = rowY(Number(shape.dataset.xlFrom)) + Number(shape.dataset.xlFromOffset);
        shape.style.top = top + 'px';
        const height = shape.dataset.xlTo === '' ? Number(shape.dataset.xlHeight)
          : Math.max(14, rowY(Number(shape.dataset.xlTo)) + Number(shape.dataset.xlToOffset) - top);
        shape.style.height = height + 'px';
        shape.style.height = Math.max(height, shape.scrollHeight + 2) + 'px';
      });
      // Annotation wrapping can grow rows beyond the original sheet height;
      // nowrap source headings can spill beyond its final column. Measure the
      // rendered contents before fitting, not only the old fixed Excel box.
      const tw = Math.max(xl.offsetWidth, xl.scrollWidth);
      const th = Math.max(xl.offsetHeight, xl.scrollHeight);
      xl.style.height = th + "px";
      const rest = Math.max(0, inner.scrollHeight - th);
      const k = Math.max(0.001, Math.min(1, bw / Math.max(1, tw), (bh - 8 - rest) / Math.max(1, th)));
      xl.style.transformOrigin = "top left";
      xl.style.transform = "scale(" + k + ")";
      xl.style.marginBottom = (-(1 - k) * th) + "px";
      box.style.height = Math.min(bh, rest + k * th + 6) + "px";
      return;
    }
    // 幅は紙の幅に固定し、文字の大きさだけで高さを合わせる。
    // 以前は横に引き伸ばしてから縮小していたため、幅の測り方が狂うと
    // 右段（2番）が紙からはみ出して切り落とされていた。
    // この方法なら横にはみ出しようがなく、行が消えることもない。
    inner.style.transform = "none";
    inner.style.transformOrigin = "top left";
    inner.style.width = "";
    if (body) { body.style.columnCount = 1; body.style.columnGap = ""; }
    let f = PR_BASE;
    inner.style.fontSize = f + "px";
    const tooTall = () => inner.scrollHeight > bh - 8;
    const tooWide = () => inner.scrollWidth > bw + 1;
    for (let n = 0; n < 60 && (tooTall() || tooWide()); n++) {
      f *= 0.94;
      if (f < 1.2) break;
      inner.style.fontSize = f.toFixed(2) + "px";
    }
    box.style.height = Math.min(bh, inner.scrollHeight + 6) + "px";
  });
  // 画面では紙全体が見えるように縮める。印刷時は等倍に戻る。
  const sc = app.querySelector(".scroll");
  const w = (sc ? sc.clientWidth : 700) - 10;
  const k2 = Math.min(1, w / Math.max(1, pr.offsetWidth));
  pr.style.transformOrigin = "top left";
  pr.style.transform = "scale(" + k2 + ")";
  pr.style.marginBottom = (-(1 - k2) * pr.offsetHeight) + "px";
}

// Keep the print preview open until the user explicitly generates a PDF.
function autoPrint() {
  // Keep the preview available; the explicit PDF button generates a real file.
}

function viewPrint(phone = false, tabs = "") {
  // この公演の曲すべてが対象。グループでは絞らない。
  const all = SONGS();
  const picked = U.printPick ? all.filter((x) => U.printPick.includes(x.id)) : all;

  let needWide = false;
  let landVotes = 0, portVotes = 0;
  // 元のExcelの見た目を、まだ読んでいなければ読む（読めたら組み直す）
  const originalLayoutSongs = phone ? [] : picked.filter(so => !so.lines.some(l => l.sourceCut != null && !!l.cut !== !!l.sourceCut));
  if (prLook() !== "plain" && originalLayoutSongs.some((so) => (so.xls || so.xlsSourceId || so.sheetName) && XLOOK[so.id] === undefined)) {
    U.lookWait = ensureLooks(originalLayoutSongs).then(() => { U.lookWait = null; if (U.view === "print") render(); });
  }
  const includePrevious = U.printIncludePrevious !== false;
  const allNotes = NOTES();
  const body = picked.map((so) => {
    const ns0 = allNotes.filter((n) => n.songId === so.id && n.showId === S.showId);
    const history = includePrevious ? lastFeedback(so,allNotes) : [];
    if (phone) return phoneLiveSheet(so, ns0, history, songMemo(so.id));
    const previousLines = new Set(history.map(n=>n.lineIdx));
    const mm = songMemo(so.id);

    // 1行ぶんの歌詞を、指摘の印つきで組み立てる
    // cs: 文字ごとの書式（Excelの見た目のとき）。rawHTML: 印が無ければそのまま使う元の書式付き文字。
    const cellHTML = (l, i, cs, rawHTML) => {
      const ns = ns0.filter((n) => covers(n, i));
      if (l.cut && !cs) return `<s style="color:#888">${lyricTextHTML(l)}</s>` + cellMarks(l, i, ns);
      if (rawHTML && !ns.length && !previousLines.has(i) && !lyricBreakOffsets(l).length) return rawHTML;
      const chars = Array.from(l.t);
      const wrapCS = (x, ci) => (cs && cs[ci] ? `<span style="${cs[ci]}">${x}</span>` : x);
      const mark = (n) => {
        const t = n.tags.length ? n.tags.map(tagName).join("・") : (n.memo ? "メモ" : "");
        return `[${t}${n.pitch ? " " + pitchLabel(n.pitch) : ""}${n.memo ? " " + n.memo : ""}]`;
      };
      // 文字を選ばずに行ごと指摘したものは、その行の歌詞ぜんぶに下線を引く。
      // タグだけだとどの行か紙の上で追いにくいため。
      const wholeLine = ns.some((n) => n.from == null);
      const lineBreaks = new Set(lyricBreakOffsets(l));
      let cells = chars.map((ch, ci) => {
        const mk = wholeLine || ns.find((n) => n.from != null && ci >= n.from && ci <= n.to);
        const tail = ns.filter((n) => n.from != null && n.to === ci).map((n) => `<b class="prt">${h(mark(n))}</b>`).join("");
        return (lineBreaks.has(ci) ? "<br>" : "") + wrapCS(mk ? `<u>${ch === " " ? "&nbsp;" : h(ch)}</u>` : (ch === " " ? "&nbsp;" : h(ch)), ci) + tail;
      }).join("");
      return cells + cellMarks(l, i, ns);
    };
    // 行ごとの印（行全体への指摘、前の公演での回数）
    function cellMarks(l, i, ns) {
      const mark = (n) => {
        const t = n.tags.length ? n.tags.map(tagName).join("・") : (n.memo ? "メモ" : "");
        return `[${t}${n.pitch ? " " + pitchLabel(n.pitch) : ""}${n.memo ? " " + n.memo : ""}]`;
      };
      let cells = ns.filter((n) => n.from == null && n.lineIdx === i).map((n) => `<b class="prt">${h(mark(n))}</b>`).join("");
      if (previousLines.has(i)) cells += `<span class="prp">（前回）</span>`;
      return cells;
    }
    const nameHTML = (l, i) => {
      const st = lineStatus(so, i);
      const sub = subOf(so.id, i);
      const txt = sub ? labelOf(so, i) : (l.labelRaw || l.raw || l.label || "");
      const m = /^([\s\S]*?)[\s　]*((?:ハモ|コーラス|Cho)[\s\S]*)$/.exec(txt);
      // 名前の途中で改行されないよう、「・」の後だけ折り返せるようにする
      const nb = (t) => h(t).replace(/・/g, "・<wbr>");
      const inner2 = m ? `${nb(m[1])}${m[1] ? "<br>" : ""}<b class="hamomk">${nb(m[2])}</b>` : nb(txt);
      return `<span${st ? ' style="font-weight:700;text-decoration:underline"' : ""}>${inner2}</span>`;
    };

    // 元のExcelの列の並びを再現する
    const ref = (x) => { const m = /^([A-Z]+)(\d+)$/.exec(x || ""); return m ? { c: m[1], r: Number(m[2]) } : null; };
    // 歌詞の番地まで揃っている曲だけ、元のExcelの並びを再現する。
    // 古い取り込みでは番地が無いので、その場合は縦に並べる。
    const withT = so.lines.filter((l) => l.t);
    const withBoth = withT.filter((l) => ref(l.cell) && ref(l.lcell));
    const hasGrid = withT.length > 0 && withBoth.length >= withT.length * 0.8;
    let inner;
    // A size-edited lyric sheet follows the chosen display range. The archived
    // workbook and its original-format Excel export remain untouched.
    const displayEdited = so.lines.some(l => l.sourceCut != null && !!l.cut !== !!l.sourceCut);
    const look = !displayEdited && prLook() !== "plain" ? XLOOK[so.id] : null;

    if (look) {
      // 元のExcelそのまま。歌詞・名前のセルに今の印を重ねる。
      const at = {};
      so.lines.forEach((l, i) => {
        if (l.lcell) at[l.lcell] = { kind: "lyric", l, i };
        if (l.cell) at[l.cell] = { kind: "name", l, i };
      });
      (so.blockRows || []).forEach((br) => {
        if (br.ncell) at[br.ncell] = { kind: "block", br, side: "name" };
        if (br.lcell) at[br.lcell] = { kind: "block", br, side: "lyric" };
      });
      const fx = {
        at: (a) => at[a] || null,
        cell: (l, i, cs, raw) => cellHTML(l, i, cs, raw),
        name: (l, i) => (lineStatus(so, i) || subOf(so.id, i)) ? nameHTML(l, i) : "",
        block: (br, side) => {
          if (side === "name") return "";
          const st = blockStatus(so, br.b);
          return st ? `<span style="font-weight:700;text-decoration:underline">${h((assignmentIsAll(so,"blocks",br.b) ? "全" : names(blockParts(so, br.b))) || "—")}</span>` : "";
        },
      };
      const out = xlLookHTML(so, look, fx);
      // 表に載らない行（吹き出しの煽りなど）への指摘は、表の下に出す
      const orphan = so.lines.map((l, i) => ({ l, i })).filter((x) => !x.l.gap && !(x.l.lcell && at[x.l.lcell]) && ns0.some((n) => covers(n, x.i)));
      inner = out.html + (orphan.length ? `<div class="prbody" style="margin-top:6px">${orphan.map(({ l, i }) =>
        `<div class="prl"><span class="prn">${nameHTML(l, i)}</span><span class="prx">${cellHTML(l, i)}</span></div>`).join("")}</div>` : "");
      // 紙の向きは、大きく出せる方にする
      const MM = 96 / 25.4, H2 = out.h + 70;
      const port = Math.min(170 * MM / out.w, 196 * MM / H2), land = Math.min(257 * MM / out.w, 144 * MM / H2);
      if (land > port * 1.15) landVotes++; else portVotes++;
    } else if (hasGrid && !displayEdited) {
      const colNum = (t) => { let n = 0; for (let i = 0; i < t.length; i++) n = n * 26 + (t.charCodeAt(i) - 64); return n; };
      // 元のExcelにあった列を、そのままの並びで使う
      const spec = [];
      const put = (c, kind) => { if (c && !spec.some((x) => x.c === c)) spec.push({ c, kind }); };
      so.lines.forEach((l) => {
        const a = ref(l.cell), b = ref(l.lcell), e = ref(l.extraCell);
        if (a) put(a.c, "name");
        if (b) put(b.c, "lyric");
        if (e) put(e.c, "extra");
      });
      (so.blockRows || []).forEach((br) => {
        const a = ref(br.ncell), b = ref(br.lcell);
        if (a) put(a.c, "name");
        if (b) put(b.c, "lyric");
      });
      spec.sort((x, y) => colNum(x.c) - colNum(y.c));

      let minR = Infinity, maxR = 0;
      const byName = {}, byLyric = {}, byExtra = {}, bat = {};
      so.lines.forEach((l, i) => {
        const a = ref(l.cell), b = ref(l.lcell), x = ref(l.extraCell);
        const any = a || b;
        if (!any) return;
        if (any.r < minR) minR = any.r;
        if (any.r > maxR) maxR = any.r;
        if (a) byName[a.c + ":" + a.r] = { l, i };
        if (b) byLyric[b.c + ":" + b.r] = { l, i };
        if (x) byExtra[x.c + ":" + x.r] = { l, i };
      });
      (so.blockRows || []).forEach((br) => {
        const a = ref(br.ncell), b = ref(br.lcell);
        const any = a || b;
        if (!any) return;
        if (a) bat[a.c + ":" + a.r] = { br, kind: "name" };
        if (b) bat[b.c + ":" + b.r] = { br, kind: "lyric" };
        if (any.r < minR) minR = any.r;
        if (any.r > maxR) maxR = any.r;
      });

      const rowsSet = [];
      for (let r = minR; r <= maxR; r++) rowsSet.push(r);
      let has = false;
      const gridCell = (sp, rn) => {
          const key = sp.c + ":" + rn;
          const cls = sp.kind === "lyric" ? "prx" : "prn";
          const bb = bat[key];
          if (bb) {
            has = true;
            const st = blockStatus(so, bb.br.b);
            return bb.kind === "name"
              ? `<td class="prn"><b>${h(bb.br.b)}</b></td>`
              : `<td class="prx"${st ? ' style="font-weight:700;text-decoration:underline"' : ""}>${h((assignmentIsAll(so,"blocks",bb.br.b) ? "全" : names(blockParts(so, bb.br.b))) || "—")}</td>`;
          }
          const en = byName[key], el = byLyric[key], ex = byExtra[key];
          if (el && el.l.t) { has = true; return `<td class="prx">${cellHTML(el.l, el.i)}</td>`; }
          if (en && en.l.t) { has = true; return `<td class="prn">${nameHTML(en.l, en.i)}</td>`; }
          if (ex && ex.l.extraRaw) { has = true; return `<td class="prn"><b class="hamomk">${h(ex.l.extraRaw)}</b></td>`; }
          return `<td class="${cls}"></td>`;
      };
      const trs = rowsSet.map((rn) => {
        has = false;
        const tds = spec.map((sp) => gridCell(sp, rn)).join("");
        return `<tr${has ? "" : ' class="prz"'}>${tds}</tr>`;
      }).join("");
      // 名前＋歌詞の組が2つ以上ある（Excelが横に2段）なら、縦に積む。
      // 横に並べたままだと幅で縮んで、文字が小さく紙が余る。
      const pairs = [];
      spec.forEach((sp, k) => {
        if (sp.kind === "name") pairs.push([k]);
        else if (pairs.length) pairs[pairs.length - 1].push(k);
      });
      if (pairs.length >= 2) needWide = true;   // 名前＋歌詞の組が2つ以上なら、紙を横向きにする
      inner = `<table class="prg">${trs}</table>`;
    } else {
      inner = `<div class="prbody">${so.lines.map((l, i) => {
        if(l.cut)return "";
        if (l.gap) return `<div style="height:0.5em"></div>`;
        return `<div class="prl"><span class="prn">${nameHTML(l, i)}</span><span class="prx">${cellHTML(l, i)}</span></div>`;
      }).join("")}</div>`;
    }

    return `<section class="prs"><div class="prbox"><div class="prin">
      <h3>${h(songName(so))}<span class="prc">　${h((S.groups.find((x) => x.id === (VIEW() ? so.groupId : showDeliveryGroupId(S.shows.find(sw=>sw.id===so.showId)) || songDeliveryGroupId(so))) || {}).name || "")}　${h(showName())}　${ns0.length}件</span></h3>
      ${sectionBlocks(so).length && !(hasGrid && (so.blockRows || []).length) ? `<div class="prb">${sectionBlocks(so).map((b) => `<span><b>${h(b)}</b> ${h((assignmentIsAll(so,"blocks",b) ? "全" : names(blockParts(so, b))) || "—")}</span>`).join("　")}</div>` : ""}
      ${inner}
      ${mm ? `<div class="prm"><b>総括</b>　${h(mm)}</div>` : ""}
    </div></div></section>`;
  }).join("");

  if (landVotes > portVotes) needWide = true;
  const anyLook = prLook() !== "plain" && picked.some((so) => XLOOK[so.id]);
  const noGrid = phone || anyLook ? [] : picked.filter((x) => {
    const withT = x.lines.filter((l) => l.t);
    const ok = withT.filter((l) => /^[A-Z]+\d+$/.test(l.cell || "") && /^[A-Z]+\d+$/.test(l.lcell || ""));
    return withT.length && ok.length < withT.length * 0.8;
  });

  return `
  <div class="hd noprint"><button class="ic" data-act="go-live">‹</button><b>PDF・印刷</b>
    <span class="grow"></span>
    <button class="chip sm" data-act="doprint" style="background:var(--accent);color:#0A0A0A">PDFで保存</button></div>
  ${tabs}
  ${picked.length ? `<div class="noprint row" style="padding:0 14px 8px;flex-wrap:wrap">
    <label class="row grow" style="min-height:44px;font-size:14px;white-space:nowrap">
      <input id="pdf-include-previous" type="checkbox" style="width:20px;height:20px;accent-color:var(--accent)" ${includePrevious ? "checked" : ""} ${U.pdfBuilding ? "disabled" : ""}>
      前回の指摘を含める
    </label>
    ${!phone && picked.some((so) => so.xls || so.xlsSourceId || so.sheetName) ? `<button class="chip sm" data-act="prlook">${prLook() === "plain" ? "Excelの見た目" : "見やすい並び"}</button>` : ""}
  </div>` : ""}
  ${!phone && U.lookWait ? `<div class="noprint" style="padding:8px 14px;font-size:11px;color:var(--dim)">元のExcelの見た目を読んでいます…</div>` : ""}
  ${noGrid.length ? `<div class="noprint" style="padding:8px 14px;font-size:11px;color:var(--bad)">
    ${h(noGrid.map((x) => songName(x)).join("、"))} は元の並びを再現できません。Excelから読み込み直すと同じ並びになります。</div>` : ""}
  <div class="scroll">
    ${needWide ? `<style>@page{size:A4 landscape;margin:0}</style>
    <div class="noprint" style="padding:8px 12px;background:#2A2118;color:#F0C089;font-size:12px;line-height:1.6">
      ${anyLook ? "この歌割表は横長なので" : "この曲は歌割表が横に2段あるので"}、紙は<b>横向き</b>で組んでいます。
      PDFも横向きで保存します。
    </div>` : ""}
    <div class="${phone ? "phone-pages" : needWide ? "pr land" : "pr"}" id="prpage" data-layout="${phone ? "phone" : "a4"}" data-include-previous="${includePrevious}">${body}</div>
    ${body ? "" : `<p class="noprint" style="padding:30px;text-align:center;color:var(--dim);font-size:13px">この公演には曲がありません</p>`}
    <div class="noprint" style="height:40px"></div>
  </div>`;
}

/* ---- setup ---- */
function viewSetup() {
  if (VIEW()) {
    // Saved folder names group navigation without changing the received shows.
    const allShows = showsFor();
    const unreadIn = (sid) => S.songs.filter((x) => x.showId === sid && isUnread(x)).length;
    const showRow = (sw) => {
      const un = unreadIn(sw.id);
      return `<div class="row card" style="margin-bottom:8px;padding:12px;${sw.id === S.showId ? "outline:1px solid var(--accent)" : ""}">
      <button class="grow" style="text-align:left;min-width:0" data-act="useshow" data-id="${sw.id}">
        <div class="clamp2" style="${sw.id === S.showId ? "color:var(--accent)" : ""}">${h(sw.name)}</div>
        <div style="font-size:11px;color:var(--dim)">${S.songs.filter((x) => x.showId === sw.id).length}曲 ・ ${NOTES().filter((n) => n.showId === sw.id).length}件</div>
      </button>
      ${un ? `<span style="font-size:11px;color:var(--accent);font-weight:700">未読${un}</span>` : ""}</div>`;
    };
    const list = groupedPerformanceHTML(allShows, showRow);
    return `
    <div class="hd"><button class="ic" data-act="go-live">‹</button><b>設定</b>
      <span class="grow"></span>
      <span style="font-size:11px;color:var(--accent)">${h(showName())}</span></div>
    <div class="scroll pad">
    ${preview ? '<button class="primary" data-act="endpv">メンバー画面の確認を終わる</button>' : ""}
    ${!preview ? '<button class="ghost" data-act="publication-inspect">受信状況を確認（更新なし）</button>' : ''}
    ${lyricDisplaySettings()}
    <h4 class="head">指摘</h4><div class="card"><button class="primary" data-act="go-summary">指摘を見る</button></div>
    <h4 class="head">公演</h4>
    ${list || `<p class="note">公演がありません</p>`}

    ${practiceToolsSettingsHTML()}
    ${footerHTML()}
    <div style="height:40px"></div></div>`;
  }

  if (S.recMode) return viewSetupRec();

  const allShows = performanceSelectionOrder(showsFor());
  const showRow = (sw) => `<div class="row card" data-drop="s:${sw.id}" style="margin-bottom:8px;padding:10px 12px;${sw.id === S.showId ? "outline:1px solid var(--accent)" : ""}">
      <span class="grip" data-drag="show:${sw.id}">⣿</span>
      <button class="grow" style="text-align:left;min-width:0" data-act="useshow" data-id="${sw.id}">
        <div class="clamp2" style="${sw.id === S.showId ? "color:var(--accent)" : ""}">${h(sw.name)}</div>
        <div style="font-size:11px;color:var(--dim)">${S.songs.filter((x) => x.showId === sw.id).length}曲 ・ ${NOTES().filter((n) => n.showId === sw.id).length}件${sw.id === S.showId ? " ・ 記録中" : ""} ・ 配信先：${h(showDeliveryLabel(sw))}</div>
      </button>
      <button class="organize-more" data-act="show-actions" data-id="${sw.id}" aria-label="${h(sw.name)}の操作">⋯</button>
    </div>`;
  const shows = groupedPerformanceHTML(allShows, showRow, {editable:true});

  const activeShow = allShows.find(sw => sw.id === S.showId);
  const all2 = activeShow ? SONGS() : [];
  const cur = U.markOnly ? all2.filter((x) => x.mark) : all2;
  const songs = cur.map((x0, i0) => {
    const x = x0, i = all2.indexOf(x0);
    const on = U.pick.includes(x.id);
    return `<div class="row card settings-song-row" data-drop="g:${x.id}" style="margin-bottom:8px;${on ? "outline:1px solid var(--accent)" : ""}">
      <span class="grip" data-drag="song:${x.id}">⣿</span>
      <button data-act="picksong" data-id="${x.id}" style="width:26px;flex:0 0 26px;font-size:15px;color:${on ? "var(--accent)" : "var(--dim)"}">${on ? "☑" : "☐"}</button>
      <button class="grow settings-song-select" data-act="opensong" data-i="${i}">
        <div class="settings-song-title">${x.mark ? `<b style="color:var(--accent)">★</b> ` : ""}${h(songName(x))}</div>
        <div class="trunc" style="font-size:11px;color:var(--dim)">${songDeliveryGroupId(x) ? h((S.groups.find((g) => g.id === songDeliveryGroupId(x)) || {}).name || "—") : "配信しない"}${
        impOf(x) ? ` ・ 取り込み ${impLabel(impOf(x))}` : ""}${
        staleBy(x) ? `<span style="color:#F0B23C"> ・ 古い（別の公演に ${impLabel(staleBy(x))} 版）</span>` : ""}</div>
      </button>
      <button class="organize-more" data-act="songmenu" data-id="${h(x.id)}" data-i="${i}" aria-label="${h(songName(x))}の操作">⋯</button>
    </div>`;
  }).join("");
  const bar = `<div class="chips" style="margin-bottom:10px">
      <button class="chip sm" data-act="pickall">${U.pick.length === cur.length && cur.length ? "選択を解除" : "すべて選ぶ"}</button>
      <button class="chip sm" data-act="sorttitle">曲名順</button>
      ${S.songs.some((x) => x.mark) ? `<button class="chip sm" data-act="markonly" style="${U.markOnly ? "background:var(--accent);color:#0A0A0A" : "color:var(--accent)"}">★だけ</button>` : ""}
      ${U.pick.length ? `<button class="chip sm" data-act="pdfpicked" style="background:var(--accent);color:#0A0A0A">${U.pick.length}曲をPDF</button>
      <button class="chip sm" data-act="copy-picked">別の公演にコピー</button>
      <button class="chip sm" data-act="clearpicked">記録を消す</button>
      <button class="chip sm" data-act="pickgroup">グループ</button>
      <button class="chip sm" data-act="delpicked" style="background:var(--bad);color:#0A0A0A">削除</button>` : ""}
    </div>`;

  return `
  <div class="hd"><button class="ic" data-act="go-live">‹</button><b>設定</b>
    <span class="grow"></span>
    ${U.busy ? `<span style="font-size:12px;color:var(--accent)">${h(U.busy)}</span>`
             : `<button data-act="recon" class="chip sm" style="color:var(--accent)">RECへ切替</button>`}</div>
  <div class="scroll pad">
    <section data-settings-panel="live-materials">
    <p class="note">本人の保存内容です。メンバー画面には配信済みの内容が表示されます。</p>
    ${S.shows.some(sw => !sw.hidden && sw.deliveryMode !== "song" && !showDeliveryGroupId(sw)) ? `<button class="ghost" data-act="showfilter" data-id="__unassigned__" style="color:var(--bad);margin-bottom:12px">グループ未設定の公演を確認</button>` : ""}
    ${liveGroups().length > 1 || !!U.showFilter || (!VIEW() && liveGroups().some(privateDeliveryGroup)) ? `<div class="chips" style="margin-bottom:10px">
      <button class="chip sm" data-act="showfilter" data-id="" style="${!U.showFilter ? "background:var(--accent);color:#0A0A0A" : ""}">全公演を表示</button>
      ${liveArtistFilterButtons()}
    </div>` : ""}
    <section data-performance-selector>
    <h4 class="head">公演    ${VIEW() ? "" : '<button class="chip sm" data-act="owner-live-file">ファイルから追加</button>'}</h4>
    <div data-owner-recent-live>${ownerRecentLiveHTML()}</div>
    ${ownerReceiveHTML()}
    <p class="note">フォルダを開いて公演を選択 · ⣿をドラッグして並べ替え · フォルダ内は新しい日付順</p>
    <div class="organize-create"><button class="primary" data-act="newshow">＋ 公演を追加</button><button class="chip" data-act="newfolder">＋ フォルダ</button></div>
    ${U.showFilter !== "__archive__" ? `<div class="performance-folder-order"><span class="note">フォルダ：${S.performanceFolderOrders?.[JSON.stringify([U.showFilter || ""])]?.mode === "manual" ? "手動順" : "新しい日付順"}</span>${S.performanceFolderOrders?.[JSON.stringify([U.showFilter || ""])]?.mode === "manual" ? '<button class="chip sm" data-act="folder-sort">新しい日付順に戻す</button>' : ""}</div>` : ""}
    ${shows}
    ${U.showFilter === "__archive__" ? '<button class="ghost" data-act="showfilter" data-id="">通常の公演に戻る</button>' : ''}

    </section>
    <h4 class="head">${h(activeShow?.name || "公演を選択")}</h4>
    <h4 class="head">セットリスト</h4>
    ${activeShow && canCopyLive() && !recoveryMaterialShow(activeShow) ? '<button class="ghost copy-browse" data-act="copy-browse">＋ 他の公演から曲を追加</button>' : ""}
    ${cur.length ? bar : ""}
    ${songs}
    ${!activeShow ? `<p class="note">このグループの公演を選択するか、新しい公演を追加してください。</p>` : `<div class="card">
      <button class="primary" data-act="pickfile" style="margin-bottom:8px">歌割り・歌詞ファイルを読み込む（Word/PDF/Excel）</button>
      <button class="ghost" data-act="excel-reattach-all">元Excelをまとめてリンク</button>
      <div style="font-size:11px;color:var(--dim);margin-top:6px">取り込み先：${h(activeShow.name)} ・ ${h(group().name || "")}</div>
    </div>`}


    </section>
    ${memberPreviewSettings()}
    ${lyricDisplaySettings()}
    ${(() => { const gg = group(); return !startupRecoveryNetworkHold && gg && gg.gistId && !gg.nopub && !showNoPub(); })() ? `
    <h4 class="head">ライブ中のお知らせ</h4>
    <div class="card" style="margin-bottom:22px">
      ${S.alertMsg ? `<div style="background:var(--bad);color:#0A0A0A;border-radius:10px;padding:10px 12px;margin-bottom:8px">
          <div style="font-size:11px;font-weight:700;opacity:.7;margin-bottom:4px">出しています ・ ${new Date(S.alertMsg.at).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })} ・ ${
            h((S.alertMsg.to || []).map((gid) => (group(gid) || {}).name).filter(Boolean).join("、") || "全グループ")}</div>
          <div style="font-size:15px;font-weight:700;white-space:pre-wrap;word-break:break-word">${h(S.alertMsg.text)}</div>
        </div>
        <button class="ghost" data-act="alertclear" style="color:var(--bad);margin-bottom:8px">取り下げる</button>` : ""}
      <textarea class="field" id="alerttx" rows="2" style="resize:none;margin-bottom:8px" placeholder="メンバーに出すお知らせ"></textarea>
      <button class="primary" data-act="alertsend">お知らせ</button>
    </div>` : ""}

    <h4 class="head">欠席対応</h4>
    <div class="card">
      <button class="primary" data-act="goabsent">${absentIds().length
        ? `${h(absentVersionNames().join("・"))} が欠席${needCount() ? `　未決 ${needCount()}` : "　完了"}`
        : "欠席者を設定する"}</button>
    </div>

    ${practiceToolsSettingsHTML()}

    <h4 class="head">録音データ</h4>
    <div class="card" style="margin-bottom:10px">
      <div class="row" style="margin-bottom:8px">
        <span class="grow" style="font-size:13px">頭出しの巻き戻し</span>
        ${[3, 5, 10].map((k) => `<button class="chip sm" data-act="preroll" data-id="${k}"
          style="${S.preroll === k ? "background:var(--accent);color:#0A0A0A" : ""}">${k}秒</button>`).join("")}
      </div>
    </div>
    <div class="card">
      <div style="font-size:11px;color:var(--dim);margin-bottom:8px">録音は自動削除しません。</div>
      ${(() => {
        const ks = Object.keys(S.recs || {});
        if (!ks.length) return `<p class="note">録音なし</p>`;
        const total = ks.reduce((a, k) => a + (S.recs[k].size || 0), 0);
        const rows = ks.map((k) => {
          const [sid, gid] = k.split("|");
          const so = S.songs.find((x) => x.id === gid);
          return `<div class="row" style="font-size:13px;padding:6px 0;border-top:1px solid var(--line)">
            <span class="grow trunc">${h(so ? so.title : "削除された曲")}<span style="color:var(--dim)">　${h(showName(sid))}</span></span>
            <span style="color:var(--dim);font-size:11px">${mmss(S.recs[k].dur)}・${(S.recs[k].size / 1048576).toFixed(1)}MB</span>
            <button data-act="delreckey" data-id="${k}" style="color:var(--bad);padding:0 6px">✕</button>
          </div>`;
        }).join("");
        return `<div style="font-size:13px;margin-bottom:6px">${ks.length}件　合計 ${(total / 1048576).toFixed(1)}MB</div>${rows}`;
      })()}
    </div>


    ${backupSettingsHTML()}

    ${(S.trash || []).length ? `<h4 class="head">ゴミ箱</h4>
    <div class="card"><button class="primary" data-act="gotrash">ゴミ箱（${S.trash.length}件）</button>
      <div style="font-size:11px;color:var(--dim);margin-top:8px">自動削除はしません</div>
    </div>` : ""}


    ${footerHTML()}
    <div style="height:40px"></div>
  </div>`;
}

/* ---------------- events ---------------- */
// Persisted text edits require a restore point. The note memo is only a UI draft;
// making it readonly during its trusted focus gesture suppresses the iOS keyboard
// and needlessly serializes every song before any note has been committed.
document.addEventListener('focusin', async event => {
  const field=event.target;
  if (VIEW() || preview || !field || !/^(INPUT|TEXTAREA)$/.test(field.tagName) || field.type==='file' || field.matches?.('[data-private-preparation-token]') || field.closest?.('[data-save-on-submit]') || (field.id === 'memo' && U.sheet && overlay?.contains(field)) || field.readOnly || field.disabled || ['checkbox','radio','button','submit'].includes(field.type)) return;
  if (field.id === "songmemo" || field.closest?.(".copy-live-sheet")) return;
  field.readOnly=true;
  if (await automaticBackupBeforeEdit('text-edit') && field.isConnected) field.readOnly=false;
});

// Native checkboxes and select changes bypass data-act buttons. Preserve their
// original state before replaying the existing application change handlers.
const verifiedBackupWidgetReplay = new WeakSet();
document.addEventListener('click', async event => {
  const field=event.target;
  if (!field || field.tagName!=='INPUT' || !['checkbox','radio'].includes(field.type) || VIEW() || preview || verifiedBackupWidgetReplay.has(field)) return;
  if (field.id === "pdf-include-previous" || field.matches?.(".copy-live-sheet .copy-notes input")) return; // Draft options only. The copy action has its own backup guard.
  if (field.matches?.("dialog[data-private-preparation-connection] [data-owner-receipts]")) return; // Unsaved consent only. Connection commit verifies its own storage.
  event.preventDefault();event.stopImmediatePropagation();
  if (!await automaticBackupBeforeEdit('option-edit') || !field.isConnected) return;
  verifiedBackupWidgetReplay.add(field);try { field.click(); } finally { verifiedBackupWidgetReplay.delete(field); }
},true);
const verifiedBackupSelectPending = new WeakMap();
function preserveNativeSelection(event) {
  const field=event.target;
  // Choosing a song in a read-only file never edits the owner archive.
  // Do not block its native change event on the storage that just failed.
  if (field?.closest?.('dialog[data-live-file-preview]')) return;
  if (!field || field.tagName!=='SELECT' || VIEW() || preview || field.closest?.('[data-save-on-submit]') || verifiedBackupWidgetReplay.has(field)) return;
  event.stopImmediatePropagation();
  const existing=verifiedBackupSelectPending.get(field);
  if(existing){existing.types.add(event.type);return;}
  const pending={types:new Set([event.type]),disabled:field.disabled};verifiedBackupSelectPending.set(field,pending);field.disabled=true;
  void (async()=>{
    try {
      if(!await automaticBackupBeforeEdit('selection-edit') || !field.isConnected) return;
      field.disabled=pending.disabled;verifiedBackupWidgetReplay.add(field);
      try { for(const type of ['input','change'])if(pending.types.has(type))field.dispatchEvent(new Event(type,{bubbles:true})); }
      finally { verifiedBackupWidgetReplay.delete(field); }
    } finally { field.disabled=pending.disabled;verifiedBackupSelectPending.delete(field); }
  })();
}
document.addEventListener('input',preserveNativeSelection,true);
document.addEventListener('change',preserveNativeSelection,true);

const songMemoEdits = new WeakMap();
function songMemoDraftKey(key) { return "utacheck:memo-draft:"+JSON.stringify([S.deviceId,key]); }
function songMemoDraft(so) {
  const key=memoKey(so.id), saved=songMemo(so.id);
  const editing=songMemoEdits.get(S)?.get(key);
  if (editing) return editing.value;
  try {
    const raw=sessionStorage.getItem(songMemoDraftKey(key));
    if (raw) {
      const draft=JSON.parse(raw);
      if (draft.original===saved && typeof draft.value==="string") return draft.value;
      sessionStorage.removeItem(songMemoDraftKey(key));
    }
  } catch (_) {}
  return saved;
}
function saveSongMemoField(field, so) {
  if (!so || VIEW() || preview || !recordingInboxCanWrite()) return;
  const state=S, key=memoKey(so.id), original=state.memos[key] || "";
  let edits=songMemoEdits.get(state), edit=edits?.get(key);
  if (!edit) {
    if (original===field.value) return;
    if (!edits) { edits=new Map(); songMemoEdits.set(state,edits); }
    edit={original,value:field.value,ready:false,waiting:false,field};
    edits.set(key,edit);
  }
  edit.field=field; edit.value=field.value;
  if (!edit.ready) try { sessionStorage.setItem(songMemoDraftKey(key),JSON.stringify({original:edit.original,value:field.value})); } catch (_) {}
  const commit=()=>{
    if (S!==state || VIEW() || preview || !recordingInboxCanWrite() || edits.get(key)!==edit) return;
    const value=edit.field.value;
    if ((state.memos[key] || "")!==edit.original) return;
    if (value!==edit.original) {
      state.memos[key]=value; edit.original=value; edit.value=value;
      save(); schedulePush();
    }
    if (document.activeElement!==edit.field) edits.delete(key);
  };
  if (edit.ready) { commit(); return; }
  if (edit.waiting) return;
  edit.waiting=true;
  automaticBackupBeforeEdit("song-memo").then(ok=>{
    edit.waiting=false;
    if (ok) { edit.ready=true; commit(); }
  });
}
function commitFields() {
  const memo = document.getElementById("memo");
  if (memo && U.sheet) U.sheet.memo = memo.value;
  const sm = document.getElementById("songmemo");
  const so = song();
  if (sm && so) saveSongMemoField(sm,so);
  const staff = document.getElementById("staffmemo");
  if (staff && so && !VIEW()) {
    const k = memoKey(so.id);
    S.staffMemos ||= {};
    if ((S.staffMemos[k] || "") !== staff.value) {
      if (staff.value) S.staffMemos[k] = staff.value;
      else delete S.staffMemos[k];
      save();
    }
  }
}

document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  // 範囲指定（シート内の文字タップ）
  if (e.target.closest("[data-r]") && U.sheet) return;   // 文字の選択はなぞりで扱う
  if (!b) return;
  const a = b.dataset.act, i = +b.dataset.i, id = b.dataset.id;
  const operationLabels = {pvnow:"メンバー画面を読み込み中…",toggleabsent:"欠席対応を保存中…",ghpush:"送信中…",bknow:"バックアップを確認中…",bkfile:"保存用ファイルを準備中…",syncnow:"読み込み中…",synow:"読み込み中…",bkrestore:"データを読み込み中…",bkfind:"保存データを検索中…",bkfromid:"データを読み込み中…",bkfrompub:"配信データを読み込み中…","backup-restore":"保存データを確認中…"};
  const finishProgress = operationLabels[a] && typeof OperationProgress !== "undefined" ? OperationProgress.begin(operationLabels[a]) : ()=>{};
  try {
  if (a === "toggleabsent") { await toggleAbsenceMember(id,b); return; }
  resetAbsenceEditBatch();
  // Diagnostics must not commit or blur unsaved input through the generic button path.
  if (a === 'publication-inspect') { void inspectPublication(id); return; }
  if (a === "owner-receive-now") {
    if (!VIEW() && !preview && !previewLoading && recordingInboxCanWrite() && typeof PrivatePreparationUI !== "undefined") {
      b.disabled = true;
      try {
        const result = await PrivatePreparationUI.receive(true);
        if (result?.status === "throttled") {
          const note = b.parentElement?.querySelector("[data-private-preparation-status]");
          if (note) note.textContent = "今は受信を制限されています。自動で再確認します。";
        }
        refreshOwnerRecentLive();
      }
      finally { b.disabled = false; }
    }
    return;
  }
  if (a === 'app-update-check') { void checkAppUpdate(); return; }
  if (a === 'app-update-reload') { void reloadForAppUpdate(); return; }
  if (a === "rec-browse-mode") { e.preventDefault(); selectRecordingBrowseMode(id); return; }
  if (a === "lyric-breaks") { e.preventDefault(); openLyricBreaks(i); return; }
  if (a === "lyric-size") { e.preventDefault(); openLyricSize(U.menu); return; }
  if (a.startsWith("lyric-size-")) { e.preventDefault(); changeLyricSizeDraft(a,i); return; }
  if (a === "lyric-break-insert" || a === "lyric-break-clear") {
    e.preventDefault();
    const field = document.getElementById("lyric-break-text"), target = lyricBreakTarget(U.menu);
    if (!field || !target) return;
    if (a === "lyric-break-clear") field.value = lyricBreakDraft({t:target.line.t});
    else field.setRangeText("\n", field.selectionStart, field.selectionStart, "end");
    field.focus({preventScroll:true}); return;
  }
  if (a === "rec-date-actions") {
    e.preventDefault();e.stopPropagation();
    U.menu=recordingDateContext(id);if(U.menu)renderSheet();return;
  }
  if (a === "rec-date-rename") {
    e.preventDefault();openRecordingDateRename(U.menu);return;
  }
  if (a === "rec-date-delete") { await removeRecordingDateFolder(U.menu); return; }
  if (a === "rec-folder-sort") { await resetRecordingDateFolderOrder(); return; }
  if (a === "folder-actions") {
    e.preventDefault(); e.stopPropagation();
    if (!VIEW() && !preview) { U.menu = performanceFolderContext(id); if (U.menu) renderSheet(); }
    return;
  }
  if (a === "fdelete") { await removePerformanceFolder(U.menu); return; }
  if (a === "folder-sort") {
    await changePerformanceFolderOrder("date"); return;
  }
  if (new Set(['draw','word','resetsubs','setblock','unassign','setassign','absent-clear','dupshow','set-show-delivery','usegroup','m-setgroup','delpicked','deletesong','deleteshow','word-save']).has(a) && !VIEW() && !preview) {
    const groupMenu = a === "m-setgroup" ? U.menu : null;
    const showAtClick = S.showId;
    if (!await automaticBackupBeforeEdit(a)) return;
    if (a === "m-setgroup") {
      // Saving may repaint the same sheet. A later menu or different show owns a different choice.
      if (groupMenu?.kind !== "group" || U.menu !== groupMenu || S.showId !== showAtClick || VIEW() || preview || S.recMode) return;
    } else if (!b.isConnected) return;
  }
  // iPhoneではボタンを押しても入力欄からフォーカスが移らないことがある。
  // 明示的なボタン操作は、内容を確保して入力を終え、描画待ちで止まらないようにする。
  if (b.tagName === "BUTTON" && typingNow()) {
    commitFields(); document.activeElement.blur();
  }
  const s = song();

  // The compact REC menu delegates to the same existing actions. Close only
  // its own overlay before a PDF, prompt, move dialog or delete confirmation.
  if (U.menu?.kind === "rec-song-actions" && ["rec-song-plan", "rpdf", "rec-classify", "rfset", "rdel"].includes(a)) {
    if (U.menu.id !== id) return;
    U.menu = null; renderSheet();
  }

  switch (a) {
    case "note-voice":
      if (!U.sheet || VIEW() || typeof NoteVoice === "undefined") break;
      commitFields(); U.sheet.voice = true; renderSheet(); NoteVoice.start(); break;
    case "note-voice-back":
      if (!U.sheet) break;
      U.sheet.voice = false; renderSheet(); break;
    case "note-detail":
    case "note-detail-back":
      if (!U.sheet || VIEW()) break;
      commitFields();
      if (typingNow() && document.activeElement) document.activeElement.blur();
      U.sheet.detail = a === "note-detail";
      renderSheet();
      if (U.sheet.detail && id === "memo") {
        const memo = overlay.querySelector("#memo");
        memo?.scrollIntoView({block:"nearest"});
        // iPhoneの日本語フリックを、このタップから直接開く。
        memo?.focus({preventScroll:true});
      }
      break;
    case "tag-choice":
      if (!U.sheet || VIEW() || !TAGS.some(t => t.id === id)) break;
      U.sheet.tags = [id]; scheduleCommit(); break;
    case "lyric-smaller": S.size = Math.max(11, S.size - 2); save(); render(); break;
    case "lyric-larger": S.size = Math.min(34, S.size + 2); save(); render(); break;
    case "lyric-spacing": if ([1.6, 1.8].includes(Number(id))) { S.lyricLineHeight = Number(id); save(); render(); } break;
    case "size": S.size = S.size >= 26 ? 15 : S.size + 2; save(); render(); break;
    case "prev": if (U.songIdx > 0) { commitFields(); markRead(song()); U.songIdx--; if (S.recMode) { S.rsongId = SONGS()[U.songIdx].id; U.secView = ""; save(); } render(); } break;
    case "next": if (U.songIdx < SONGS().length - 1) { commitFields(); markRead(song()); U.songIdx++; if (S.recMode) { S.rsongId = SONGS()[U.songIdx].id; U.secView = ""; save(); } render(); } break;
    case "summary-lyrics": openSummarySong(); break;
    case "summary-note": openSummarySong(id, i, b.dataset.note); break;
    case "summary-back": backToSummary(); break;
    case "absence-lyrics": openAbsenceLyric(id,String(b.dataset.idx||'').split(',').map(Number)); break;
    case "absence-return": backToAbsence(); break;
    case "go-summary": commitFields(); U.view = "summary"; render(); break;
    case "pt-settings": if (window.PTLink) window.PTLink.open(); break;
    case "go-setup":
      commitFields();
      U.view = "setup"; render();
      if (typeof VerifiedEditBackup !== 'undefined' && !S.groups.some(g => String(g.name || '').normalize('NFKC').replace(/\s/g,'') === '配信しない') && await automaticBackupBeforeEdit('private-group-initialization')) { ensurePersonalPrivateGroup(); render(); }
      break;
    case "go-live": commitFields(); U.view = "live"; render(); break;
    case "note": openSheet(i, null, null, e.detail ? {x:e.clientX, y:e.clientY} : null); break;
    case "assignline": openAssignmentForLine(i);break;
    case "noteblock": {
      // その行が属する歌割りのかたまり（名前が付いた行＋続きの行）をまとめて選ぶ
      const so = song(); if (!so) break;
      let st = i;
      while (st > 0 && so.lines[st].cont && !so.lines[st].gap) st--;
      let en = st;
      while (en + 1 < so.lines.length && so.lines[en + 1].cont && !so.lines[en + 1].gap) en++;
      openSheet(st, null, en, e.detail ? {x:e.clientX, y:e.clientY} : null);
      break;
    }
    // ✕ と背景タップで閉じる。メモや音を入れてあれば、押し忘れても消えないよう記録して閉じる。
    case "closemenu": U.menu = null; renderSheet(); break;
    case "cancel":
    case "close":
      clearTimeout(sheetTimer);
      if (U.sheet && sheetHasInput()) { U.picker = false; commitNote(); break; }
      U.picker = false; U.sheet = null; renderSheet();
      break;
    case "songpicker": U.picker = "songs"; renderSheet(); break;
    case "picker": if (U.showFilter === "__archive__") U.showFilter = ""; U.picker = true; renderSheet(); break;
    case "draw": U.draw = !U.draw; U.erase = false; render(); break;
    case "pen": U.erase = false; render(); break;
    case "eraser": U.erase = true; render(); break;
    case "inkundo": {
      const k = drawKey();
      const arr = S.draws[k] || [];
      if (arr.length) { arr.pop(); if (!arr.length) delete S.draws[k]; save(); paintInk(); render(); }
      break;
    }
    case "clearink":
      if (confirm("この曲の手書きをすべて消しますか？")) { delete S.draws[drawKey()]; save(); render(); }
      break;
    case "overview": U.overview = !U.overview; render(); break;
    case "ovsize":
      if (S.recMode) { S.recOvSize = S.recOvSize >= 22 ? 11 : S.recOvSize + 2; save(); }
      else U.ovSize = U.ovSize >= 14 ? 8 : U.ovSize + 2;
      render(); break;
    case "jumpline": {
      U.overview = false; render();
      const segment = Math.max(0, Number(b.dataset.segment) || 0);
      const el = (segment && app.querySelector(`[data-act="rbar"][data-i="${i}"][data-segment="${segment}"]`)) || app.querySelector(`.txt[data-l="${i}"]`);
      if (el) el.scrollIntoView({ block: "center" });
      break;
    }
    case "undoall": {
      // 手書き中で線があれば線を1本消す。それ以外は操作を1つ戻す。
      if (U.draw && (S.draws[drawKey()] || []).length) {
        const arr = S.draws[drawKey()];
        arr.pop(); if (!arr.length) delete S.draws[drawKey()];
        save(); paintInk(); render();
        break;
      }
      // 続けて undo と同じ動きをする
    }
    case "undo":
      if (undoStack.length) {
        const prev = JSON.parse(undoStack.pop());
        if (Array.isArray(prev)) S.notes = prev;
        else {
          S.notes = prev.notes;
          if (prev.rsongs) {
            S.rsongs = prev.rsongs;
            if (S.recMode) U.songIdx = Math.max(0, S.rsongs.findIndex(song => song.id === S.rsongId));
          }
          if (prev.plan) S.plan = prev.plan;
          if (prev.shows) S.shows = prev.shows;
          if (prev.folders) S.folders = prev.folders;
          if (prev.folderOrder) S.folderOrder = prev.folderOrder;
          if (prev.performanceFolderOrders) S.performanceFolderOrders = prev.performanceFolderOrders;
          if (prev.recordingDateFolderOrders) S.recordingDateFolderOrders = prev.recordingDateFolderOrders;
          if (prev.recordingFolders) S.recordingFolders = prev.recordingFolders;
          if (prev.subs) S.subs = prev.subs;
          if (prev.subsMan) S.subsMan = prev.subsMan;
          if (prev.assignmentEdits) S.assignmentEdits = prev.assignmentEdits;
          if (prev.song) {                                  // 差し替えを元に戻す
            const k = S.songs.findIndex((x) => x.id === prev.song.id);
            if (k >= 0) S.songs[k] = prev.song;
          }
          if (prev.songOrder) {
            const selectedId = SONGS()[U.songIdx]?.id;
            const order = new Map(prev.songOrder.map((id, index) => [id, index]));
            S.songs.sort((a, b) => (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size));
            if (selectedId) U.songIdx = Math.max(0, SONGS().findIndex(song => song.id === selectedId));
          }
        }
        save(); schedulePush();
        render();
      }
      break;
    case "jump": markRead(song()); U.picker = false; U.songIdx = i; if (S.recMode && SONGS()[i]) { S.rsongId = SONGS()[i].id; U.secView = ""; save(); } render(); break;
    case "copy-send": if(U.menu?.kind==="song")openSongCopy([U.menu.id]);break;
    case "copy-picked": openSongCopy(U.pick);break;
    case "copy-browse": openSongCopy();break;
    case "copy-apply": await applySongCopy(U.menu);break;
    case "copy-open": {
      const m=U.menu;
      if(m?.kind!=="copy-done"||!canCopyLive()) break;
      U.menu=null;
      if(openOwnerLiveShow(m.dest.id)) {
        U.songIdx=Math.max(0,SONGS().findIndex(so=>so.id===m.id));
        U.focus="";render();
      } else {renderSheet();alert("公演は保存済みです。録音や編集を終えてから開いてください。");}
      break;
    }
    case "dupsong": dupSong(id); break;
    case "picksong": U.pick = U.pick.includes(id) ? U.pick.filter((x) => x !== id) : U.pick.concat(id); render(); break;
    case "pickall": {
      const cur2 = SONGS().map((x) => x.id);
      U.pick = U.pick.length === cur2.length ? [] : cur2;
      render(); break;
    }
    case "picktake": {
      const ids = U.pick.slice();
      if (!ids.length) break;
      if (confirm(`${ids.length}曲 のテイクを増やしますか？`)) {
        ids.forEach((sid) => dupSong(sid));
        U.pick = []; render();
      }
      break;
    }
    case "clearpicked": {
      const ids = U.pick.slice();
      const n = S.notes.filter((y) => ids.includes(y.songId) && y.showId === S.showId).length;
      if (n && confirm(`選んだ ${ids.length}曲 の記録 ${n}件 を消しますか？`)) {
        pushUndo();
        S.notes = S.notes.filter((y) => !(ids.includes(y.songId) && y.showId === S.showId));
        U.pick = []; save(); schedulePush(); render();
      } else if (!n) alert("選んだ曲に記録がありません。");
      break;
    }
    case "pickgroup":
      if (U.pick.length) { U.menu = { kind: "group", ids: U.pick.slice() }; renderSheet(); }
      break;
    case "delpicked": {
      const n = U.pick.length;
      if (n && confirm(`${n}曲 をこの公演から削除しますか？\n記録も一緒に消えます。`)) {
        const dels = S.songs.filter((x) => U.pick.includes(x.id));
        toTrash("song", dels.map((x) => songName(x)).join("、").slice(0, 40) + (dels.length > 1 ? ` ほか${dels.length}曲` : ""), dels);
        S.songs = S.songs.filter((x) => !U.pick.includes(x.id));
        U.pick = []; U.songIdx = 0; sweep(); save(); schedulePush(); render();
      }
      break;
    }
    case "sorttitle": sortSongsByTitle(); schedulePush(); render(); break;
    case "songmenu": {
      const target = id ? SONGS().find(so => so.id === id) : SONGS()[i];
      if (!target || S.recMode || VIEW() || preview) break;
      U.menu = { kind: "song", id: target.id }; renderSheet(); break;
    }
    case "m-mark": {
      const ids = U.menu.ids || [U.menu.id];
      const anyOff = ids.some((sid) => !(S.songs.find((y) => y.id === sid) || {}).mark);
      ids.forEach((sid) => {
        const x = S.songs.find((y) => y.id === sid); if (!x) return;
        if (anyOff) x.mark = 1; else delete x.mark;
      });
      U.menu = null; save(); schedulePush(); renderSheet(); render();
      break;
    }
    case "markonly": U.markOnly = !U.markOnly; render(); break;
    case "m-rename":
    case "song-rename": openSongRename(U.menu); break;
    case "m-take": {
      if (U.menu?.kind !== "song" || U.menu.ids?.length) break;
      const sourceId = U.menu.id;
      U.menu = null; renderSheet();
      dupSong(sourceId);
      break;
    }
    case "m-group": U.menu = { ...U.menu, kind: "group" }; renderSheet(); break;
    case "m-chk": { const q = U.menu.id; U.menu = null; exportCheckXlsx(q); render(); break; }
    case "m-pdf": {
      const q = U.menu.id; U.menu = null;
      commitFields();
      U.printPick = [q];
      U.view = "print";
      render();
      autoPrint();
      break;
    }
    case "m-setgroup": {
      const ids = U.menu.ids || [U.menu.id];
      setSongDelivery(ids, id);
      if (U.menu.ids) U.pick = [];
      U.menu = null; render(); break;
    }
    case "m-clear": {
      const q = U.menu.id; U.menu = null;
      const n = S.notes.filter((y) => y.songId === q && y.showId === S.showId).length;
      if (n && confirm(`この曲の記録 ${n}件 を消しますか？`)) {
        pushUndo();
        S.notes = S.notes.filter((y) => !(y.songId === q && y.showId === S.showId));
        save(); schedulePush();
      }
      render(); break;
    }
    case "m-del": {
      const x = S.songs.find((y) => y.id === U.menu.id);
      U.menu = null;
      if (x && confirm(`「${songName(x)}」を削除しますか？\nゴミ箱から戻せます。`)) {
        toTrash("song", songName(x), [x]);
        S.songs = S.songs.filter((y) => y.id !== x.id);
        sweep(); save(); schedulePush();
      }
      render(); break;
    }
    case "dupshow": { U.picker = false; dupShow(S.showId); break; }
    case "metstart": metStart(); break;
    case "metstop": metStop(); break;
    case "mettap": metTap(); break;
    case "bpm": metSet(metBpm() + Number(id)); break;
    case "metsub": S.sub = Number(id); save(); render(); break;
    case "focus": U.focus = id; U.picker = false; render(); break;
    case "recschedule": U.recSchedulePaused=!U.recSchedulePaused; U.recScheduleId=""; if(!U.recSchedulePaused)autoPlan(); render(); break;
    case "recfocus": {
      pauseRecSchedule(); U.recFocusId = id;
      const so = recSong();
      if (so?.freeRecSlots?.length) { so.freeRecMemberId = id; save(); }
      render(); break;
    }
    case "rec-section-progress": changeRecordingSectionProgress(id,b); break;
    case "rec-singer-filter":
      { const ctx=recordingSectionContext(); if (ctx && recordingSectionRecord(ctx)?.split && ["","solo","unison"].includes(id)) { U.recSingerSongId = ctx.so.id;U.recSingerSlotId=ctx.slot.id;U.recSingerSection=ctx.section;U.recSingerFilter = id;render(); } }
      break;
    case "jumpshow": selectShow(id); renderSheet(); render(); break;

    case "key": {
      tone(id);
      clearTimeout(sheetTimer);
      if (!U.sheet || !U.sheet.rec) break;
      U.sheet.seq.push(id);
      // 画面を作り直すとスクロール位置が飛ぶので、必要な所だけ書き換える
      const st = document.getElementById("seqtxt");
      if (st) st.textContent = pitchLabel(U.sheet.seq);
      ["seqplay", "seqclr"].forEach((x) => { const el = document.getElementById(x); if (el) el.style.display = ""; });
      if (overlay) {
        overlay.querySelectorAll(".wk.on,.bk.on").forEach((el) => el.classList.remove("on"));
        const k = overlay.querySelector(`[data-act="key"][data-id="${id}"]`);
        if (k) k.classList.add("on");
      }
      break;
    }
    case "rec": {
      clearTimeout(sheetTimer);
      if (!U.sheet.rec) {
        U.sheet.seq = [];
        const st3 = document.getElementById("seqtxt"); if (st3) st3.textContent = "";
        ["seqplay", "seqclr"].forEach((x) => { const el = document.getElementById(x); if (el) el.style.display = "none"; });
      }
      U.sheet.rec = !U.sheet.rec;
      const rb = document.getElementById("recbtn");
      if (rb) {
        rb.textContent = U.sheet.rec ? "● 録音中" : "● 録音";
        rb.style.background = U.sheet.rec ? "var(--bad)" : "";
        rb.style.color = U.sheet.rec ? "#0A0A0A" : "";
        rb.style.borderColor = U.sheet.rec ? "var(--bad)" : "";
      }
      break;
    }
    case "playnote": {
      const nn = NOTES().find((x) => x.id === id);
      if (nn && nn.pitch) playSeq(String(nn.pitch).split("-"));
      clearTimeout(sheetTimer);
      break;
    }
    case "recstart": startRec(); break;
    case "recprev": {
      const ks = recKeysOf(song());
      const cur = ks.indexOf(recKeyOf(song()));
      U.recPick = Math.max(0, cur - 1);
      if (AU) { AU.pause(); AU = null; auKey = ""; }
      render(); break;
    }
    case "recnext": {
      const ks = recKeysOf(song());
      const cur = ks.indexOf(recKeyOf(song()));
      U.recPick = Math.min(ks.length - 1, cur + 1);
      if (AU) { AU.pause(); AU = null; auKey = ""; }
      render(); break;
    }
    case "recstop": stopRec(); break;
    case "playfrom": {
      const n = NOTES().find((x) => x.id === id);
      if (n && n.recKey) {
        if (REC) { alert("録音を停止してから聴いてください。"); break; }
        const k = recKeysOf(song()).indexOf(n.recKey);
        if (k < 0) { alert("この指摘に対応する録音が、この端末にありません。"); break; }
        U.recPick = k;
      }
      if (n) openPlayer(n.at || 0);
      break;
    }
    case "playtop": openPlayer(0); break;
    case "pauseau": pauseAudio(); break;
    case "preroll": S.preroll = Number(id); save(); render(); break;
    case "delreckey": if (confirm("この録音を削除しますか？")) delRec(id); break;
    case "delrec": { const so = song(); if (so && confirm("この曲の録音を削除しますか？")) delRec(recKeyOf(so)); break; }
    case "playseq": clearTimeout(sheetTimer); playSeq(U.sheet ? U.sheet.seq : []); break;
    case "clearseq":
      U.sheet.seq = []; U.sheet.rec = false; clearTimeout(sheetTimer);
      { const st2 = document.getElementById("seqtxt"); if (st2) st2.textContent = ""; }
      ["seqplay", "seqclr"].forEach((x) => { const el = document.getElementById(x); if (el) el.style.display = "none"; });
      { const rb = document.getElementById("recbtn"); if (rb) { rb.textContent = "● 録音"; rb.style.background = ""; rb.style.color = ""; rb.style.borderColor = ""; } }
      if (overlay) overlay.querySelectorAll(".wk.on,.bk.on").forEach((el) => el.classList.remove("on"));
      break;
    case "rangeoff": U.sheet.rangeLine = null; U.sheet.range = null; U.sheet.anchor = null; commitFields(); renderSheet(); break;
    case "delnote": {
      if (VIEW()) break;
      const target = S.notes.find((n) => n.id === id);
      if (!target || target.ro) break;
      pushUndo(null, true); delClip(id);
      S.notes = S.notes.filter((n) => n.id !== id);
      save(); schedulePush();
      if (U.sheet) U.sheet = null;
      render(); break;
    }
    case "mode": U.mode = id; render(); break;
    case "allshows": U.allShows = !U.allShows; render(); break;

    case "opensong": commitFields(); U.songIdx = i; if (S.recMode && SONGS()[i]) { S.rsongId = SONGS()[i].id; U.secView = ""; save(); } U.view = "live"; render(); break;
    case "pickfile": if (!U.importing) songFileInput().click(); break;
    case "m-swap": {
      if (U.importing) break;
      U.swapId = U.menu && U.menu.id;
      U.menu = null; renderSheet(); render();
      const el2 = songFileInput(true);
      if (el2) el2.click();
      break;
    }
    case "pdfpicked": {
      if (!U.pick.length) break;
      commitFields();
      U.printPick = U.pick.slice();
      U.view = "print";
      render();
      autoPrint();
      break;
    }
    case "absence-scope": if (VIEW()) { U.absenceMode = id === "member" ? "member" : "all"; render(); } break;
    case "goabsent":
      if(VIEW() && !memberCanReviewAssignments(id || S.showId))break;
      commitFields();
      if(VIEW() && S.shows.some(sw=>sw.id===id)){
        S.showId=id;U.songIdx=0;U.allShows=false;U.memberShowChosen=true;rememberViewSelection();
      }
      U.absenceReturn=null;U.absenceLyricTarget=null;
      U.picker = false; U.menu = null; U.view = "absent"; renderSheet(); render(); break;
    case "resetsubs":
      if (confirm("この公演の振り替えをすべてやり直しますか？")) {
        SONGS().forEach((so) => {
          delete S.subs[subKey(so.id)];
          delete S.subsMan[subKey(so.id)];
          if(S.assignmentEdits)delete S.assignmentEdits[subKey(so.id)];
          delete S.subLib[libKey(so)];
        });
        libFrom = ""; autoSubs(); save(); render();
      }
      break;
    case "assignblock": {
      const el3 = e.target.closest("[data-b]");
      U.menu = { kind: "block", id, b: el3 ? el3.dataset.b : "" };
      renderSheet(); break;
    }
    case "setassign-all": case "setblock-all": setAllAssignment();break;
    case "setblock": {
      const so5 = S.songs.find((x) => x.id === U.menu.id);
      const b = U.menu.b, k = subKey(U.menu.id);
      const cur8 = blockParts(so5, b);
      S.gsubs[k] = S.gsubs[k] || {};
      S.gsubs[k][b] = nextAssignment(so5,cur8,id);
      recordAssignmentChange(so5,"blocks",b,S.gsubs[k][b],false);
      save(); schedulePush(); renderSheet(); render();
      break;
    }
    case "assign": {
      const el2 = e.target.closest("[data-idx]");
      const list = el2 && el2.dataset.idx ? el2.dataset.idx.split(",").map(Number) : [i];
      U.menu = { kind: "assign", id, i, idx: list };
      renderSheet(); break;
    }
    case "unassign": {
      const sid = U.menu.id, list = U.menu.idx || [U.menu.i];
      const k = subKey(sid);
      if (S.subs[k]) list.forEach((li) => { delete S.subs[k][li]; });
      if (S.subsMan[k]) list.forEach((li) => { delete S.subsMan[k][li]; });
      if(S.assignmentEdits?.[k]?.lines)list.forEach(li=>delete S.assignmentEdits[k].lines[li]);
      U.menu = null; save(); schedulePush(); renderSheet(); render();
      break;
    }
    case "setassign": {
      const sid = U.menu.id, list = U.menu.idx || [U.menu.i];
      const k = subKey(sid);
      S.subs[k] = S.subs[k] || {};
      const so3 = S.songs.find((x) => x.id === sid);
      const cur6 = so3 ? partsOf(so3,list[0]) : (S.subs[k][list[0]] || []);
      const next = nextAssignment(so3,cur6,id);
      S.subsMan[k] = S.subsMan[k] || {};
      list.forEach((li) => {
        S.subs[k][li] = next.slice();
        S.subsMan[k][li] = 1;
        recordAssignmentChange(so3,"lines",li,next,false);
        if (so3) rememberSub(so3, li, next);   // 次に同じ人が休んだ時のために覚える
      });
      save(); schedulePush(); renderSheet(); render();
      break;
    }
    case "pdf-export-close": closePdfExport();renderSheet();break;
    case "pdf-export-share": void sharePdfExport();break;
    case "excel-export-close": closeExcelExport(); renderSheet(); break;
    case "excel-export-share": shareExcelExport(); break;
    case "excel-reattach": originalExcelFileInput(id); break;
    case "excel-reattach-batch": originalExcelFileInput(id,true); break;
    case "excel-reattach-all": originalExcelFileInput("__all__",true); break;
    case "xlsout": exportAbsentXlsx(id); break;
    case "xlsall": exportAllAbsentXlsx(); break;
    case "bootok": bootErr = ""; render(); break;
    case "endpv": endPreview(); break;
    case "takeother": takeOther(); break;
    case "keepmine": { otherAt = 0; S.bkSeen = Date.now(); doBackup(true); render(); break; }
    case "editlink": editLink(); break;
    case "pvnow": {
      const g = group(id) || group(S.groupId);
      if (!g || !g.src) { alert("先にこのグループの自動公開を始めてください。"); break; }
      await startPreview(g.src, g.key || "");
      break;
    }
    case "synow": await syncSetlist(true); break;
    case "member-link-retry": await importFromLink(); break;
    case "pastelink": {
      // ホーム画面に追加すると、Safariで開いた時の接続情報が引き継がれない。
      // その場でリンクを貼って つなぎ直せるようにする。
      const t = prompt("配ってもらった接続リンクを貼ってください。", "");
      if (t == null) break;
      const m2 = /#g=([A-Za-z0-9\-_]+)/.exec(String(t));
      if (!m2) { alert("リンクの形が違います。\n「#g=」から始まる部分を含めて、全部貼ってください。"); break; }
      try {
        const nextHash = "#g=" + m2[1];
        if (location.hash === nextHash) await importFromLink();
        else location.hash = nextHash;
      } catch (e) { alert("読み取れませんでした。"); }
      break;
    }
    case "askkey": {
      const pw = prompt("合言葉を入れてください。", S.key || "");
      if (pw != null) { S.key = pw.trim(); askedKey = false; save(); keepLinkInURL(); syncSetlist(true); }
      break;
    }
    case "gmenu": U.menu = { kind: "gmenu", id }; renderSheet(); break;
    case "gdel": {
      if (S.groups.length < 2) break;
      const g = group(id); if (!g) break;
      const songs = S.songs.filter((x) => x.groupId === id);
      const ids = songs.map((x) => x.id);
      const notes = S.notes.filter((n) => ids.includes(n.songId)).length;
      if (!confirm(`「${g.name}」を消します。\n\nこのグループの 曲${songs.length}件・記録${notes}件 も一緒に消えます。\n手書き・録音・総括も消えます。\n\n元に戻せません。よろしいですか？`)) break;
      if (songs.length && !confirm(`本当に消しますか？\n\n曲${songs.length}件が消えます。`)) break;
      S.songs = S.songs.filter((x) => x.groupId !== id);
      S.notes = S.notes.filter((n) => !ids.includes(n.songId));
      // その曲にぶら下がっていたものも片付ける（残すと保存領域を食う）
      ids.forEach((sid) => {
        Object.keys(S.memos || {}).forEach((k) => { if (k.split("|")[1] === sid) delete S.memos[k]; });
        Object.keys(S.staffMemos || {}).forEach((k) => { if (k.split("|")[1] === sid) delete S.staffMemos[k]; });
        Object.keys(S.draws || {}).forEach((k) => { if (k.split("|")[1] === sid) delete S.draws[k]; });
        Object.keys(S.recs || {}).forEach((k) => { if (k.split("|")[1] === sid) { delClip("rec:" + k); delete S.recs[k]; } });
        Object.keys(S.subs || {}).forEach((k) => { if (k.split("|")[1] === sid) delete S.subs[k]; });
        Object.keys(S.subsMan || {}).forEach((k) => { if (k.split("|")[1] === sid) delete S.subsMan[k]; });
        Object.keys(S.gsubs || {}).forEach((k) => { if (k.split("|")[1] === sid) delete S.gsubs[k]; });
        delClip("xls:" + sid);
      });
      S.groups = S.groups.filter((x) => x.id !== id);
      if (S.groupId === id) S.groupId = S.groups[0].id;
      if (U.showFilter === id) U.showFilter = "";
      syncShowGroup(); rememberViewSelection();
      U.menu = null;
      save(); schedulePush(); renderSheet(); render();
      break;
    }
    case "showpub": {
      if(S.recoveryDelivery?.targets?.some(t=>t.heldLocalShowIds?.includes(id))){alert("この公演は現配信版を保持しています。端末版との差分を確認するまで、この公演だけの配信設定変更は保留です。");break;}
      const sw = S.shows.find((x) => x.id === id); if (!sw) break;
      if (!sw.nopub || showHasPublishedSongOverride(sw)) {
        const n = S.songs.filter((x) => x.showId === id).length;
        if (!confirm(`「${sw.name}」を配信しないようにします。\n\nこの公演の 曲${n}件 と記録は、メンバーに見えなくなります。\n手元のデータは消えません。`)) break;
        sw.nopub = 1;
        for (const so of S.songs) if (so.showId === sw.id) delete so.memberDeliveryOverride;
      } else delete sw.nopub;
      save(); schedulePush(); render();
      break;
    }
    case "nopubtoggle": {
      const g = group(id);
      if (!g) break;
      g.nopub = !g.nopub;
      if (g.nopub) { g.gistId = ""; g.lastKey = ""; }
      save(); U.menu = null; renderSheet(); render();
      break;
    }
    case "rtakeup": { const so = recSong(); if (so) { pushUndo(); so.take = Number(so.take || 1) + 1; save(); render(); } break; }
    case "rtakedn": { const so = recSong(); if (so) { pushUndo(); so.take = Math.max(1, Number(so.take || 1) - 1); save(); render(); } break; }
    case "nextunread": {
      const list = SONGS();
      for (let n2 = 1; n2 <= list.length; n2++) {
        const k2 = (U.songIdx + n2) % list.length;
        if (isUnread(list[k2])) { U.songIdx = k2; render(); return; }
      }
      break;
    }
    case "ptstart": startPitch(); break;
    case "ptstop": stopPitch(); break;
    case "ptreset": {
      PT.notes = []; PT.buf = null; PT.chunks = []; PT.hist = []; PT.sel = -1;
      if (PT.src) { try { PT.src.stop(); } catch (e) {} PT.src = null; }
      pitchFit(); render(); break;
    }
    case "ptzoom": {
      const k = Number(id) > 0 ? 1 / 1.6 : 1.6;
      const c = PV.x0 + PV.sec / 2, cm = (PV.lo + PV.hi) / 2;
      PV.sec = Math.max(0.3, Math.min(30, PV.sec * k));
      const span = Math.max(3, Math.min(48, (PV.hi - PV.lo) * k));
      PV.x0 = c - PV.sec / 2; PV.lo = cm - span / 2; PV.hi = cm + span / 2;
      drawPitch(); break;
    }
    case "ptfit": pitchFit(); drawPitch(); break;
    case "ptsplit": {
      const n2 = PT.notes[PT.sel];
      if (n2 && splitNote(PT.sel, (n2.t0 + n2.t1) / 2)) { drawPitch(); render(); }
      else alert("これ以上は切れません。");
      break;
    }
    case "ptjoin": { if (joinNote(PT.sel)) { drawPitch(); render(); } break; }
    case "ptflat": { const n2 = PT.notes[PT.sel]; if (n2) { ptPush(); n2.flat = !n2.flat; drawPitch(); render(); } break; }
    case "ptstep": { const n2 = PT.notes[PT.sel]; if (n2) { ptPush(); n2.shift += Number(id); drawPitch(); render(); } break; }
    case "ptundo": { ptPop(); drawPitch(); render(); break; }
    case "ptclear": { const n2 = PT.notes[PT.sel]; if (n2) { ptPush(); n2.shift = 0; n2.flat = false; drawPitch(); render(); } break; }
    case "ptplay": {
      if (PT.playing) { try { PT.src.stop(); } catch (e) {} PT.playing = false; render(); }
      else playPitch(null);
      break;
    }
    case "readall": {
      SONGS().forEach((x) => { S.seen = S.seen || {}; S.seen[seenKey(x)] = noteSig(x); });
      save(); U.picker = false; renderSheet(); render(); break;
    }
    case "sumopen": U.sumOpen = (U.sumOpen === id ? "" : id); render(); break;
    case "gotrash": U.menu = { kind: "trash" }; renderSheet(); break;
    case "trashback": { fromTrash(id); renderSheet(); render(); break; }
    case "trashdrop": {
      if (confirm("完全に消しますか？\nもう戻せません。")) { dropTrash(id); renderSheet(); render(); }
      break;
    }
    case "recon": {
      U.songIdx = 0;
      if (!S.recMode) {
        S.liveShow = S.showId;
        S.showId = REC_SHOW;
        if (!S.shows.some((x) => x.id === REC_SHOW)) S.shows.push({ id: REC_SHOW, name: "レコーディング", ts: 0, hidden: 1 });
        S.recMode = true;
        restoreRecordingSelection();
      } else {
        S.recMode = false;
        S.showId = S.liveShow || (showsNewestFirst().find((x) => x.id !== REC_SHOW) || {}).id || "";
        // REC selection must not become the live performance's import group.
        // Resolve the saved live destination without rewriting any ownership.
        restoreViewSelection(); syncShowGroup();
      }
      U.view = "setup"; save(); render();
      break;
    }
    case "recback":
      U.planSongEditing = false;
      if (U.planSongId) { U.planSongId = ""; U.planSongDay = ""; }
      U.view = U.pdfBack || "live"; U.pdfBack = ""; render(); break;
    case "rbars": S.recBars = !S.recBars; save(); render(); break;
    case "rintro": {
      const so = recSong(); if (!so) break;
      pushUndo();
      so.intro = Math.max(0, Number(so.intro || 0) + Number(id));
      save(); renderSheet(); render(); break;
    }
    case "rbar": U.menu = { kind: "rbar", i, segment: Math.max(0, Number(b.dataset.segment) || 0) }; renderSheet(); break;
    case "rbarset": {
      const target = recordingBarMenuTarget(); if (!target) break;
      const value = Math.max(1, target.start + Number(id));
      if (!Number.isSafeInteger(value)) break;
      pushUndo();
      setRecordingSegmentBar(target.line, target.segment.index, "at", value);
      save(); renderSheet(); render(); break;
    }
    case "rbarclear": {
      const target = recordingBarMenuTarget(); if (!target || target.segment.at == null) break;
      pushUndo();
      setRecordingSegmentBar(target.line, target.segment.index, "at", null);
      save(); renderSheet(); render(); break;
    }
    case "rbarnum": {
      const target = recordingBarMenuTarget(); if (!target) break;
      const v0 = prompt("この行の小節番号", String(target.start));
      if (v0 == null) break;
      const v = Math.round(Number(String(v0).replace(/[^\d]/g, "")) || 0);
      if (Number.isSafeInteger(v) && v > 0) { pushUndo(); setRecordingSegmentBar(target.line, target.segment.index, "at", v); save(); renderSheet(); render(); }
      break;
    }
    case "rmore": U.rmore = !U.rmore; renderSheet(); break;
    case "rsecfree": {
      const so = recSong(); if (!so) break;
      const target = recordingBarMenuTarget(); if (!target) break;
      const v = prompt("区切りの名前", target.segment.sec || "");
      if (v == null) break;
      pushUndo();
      const t = String(v).trim();
      setRecordingSegmentSection(target.line, target.segment.index, t);
      if (t) rememberSec(t);
      save(); U.menu = null; renderSheet(); render(); break;
    }
    case "rtagfree": {
      const so = recSong(); if (!so) break;
      const v = prompt("表記（ガヤ / フェイク など）", (so.lines[U.menu.i] || {}).tag || "");
      if (v == null) break;
      pushUndo();
      const t = String(v).trim();
      if (t) { so.lines[U.menu.i].tag = t; rememberTag(t); } else delete so.lines[U.menu.i].tag;
      save(); U.menu = null; renderSheet(); render(); break;
    }
    case "rwordedit": {
      U.wordEdit = U.wordEdit === id ? "" : id;
      renderSheet(); break;
    }
    case "rworddel": {
      const ps = String(id).split("|");
      const kind = ps.shift();
      const nm = ps.join("|");
      if (kind === "tag") {
        S.tagHide = (S.tagHide || []).concat(TAGDEF.indexOf(nm) >= 0 ? [nm] : []);
        S.tagWords = (S.tagWords || []).filter((x) => x !== nm);
      } else {
        S.secHide = (S.secHide || []).concat(SECDEF.indexOf(nm) >= 0 ? [nm] : []);
        S.secWords = (S.secWords || []).filter((x) => x !== nm);
      }
      save(); renderSheet(); break;
    }
    case "rwordback": {
      if (id === "tag") S.tagHide = []; else S.secHide = [];
      save(); renderSheet(); break;
    }
    case "raddline": {
      const so = recSong(); if (!so) break;
      pushUndo();
      so.lines.splice(U.menu.i + 1, 0, { t: id, add: 1, bars: 0, sec: id });
      rememberSec(id);
      save(); U.menu = null; renderSheet(); render(); break;
    }
    case "raddfree": {
      const so = recSong(); if (!so) break;
      const v = prompt("足す文字", "");
      if (v && v.trim()) { pushUndo(); so.lines.splice(U.menu.i + 1, 0, { t: v.trim(), add: 1, bars: 0, sec: v.trim() }); rememberSec(v.trim()); save(); U.menu = null; renderSheet(); render(); }
      break;
    }
    case "rdelline": {
      const so = recSong(); if (!so) break;
      pushUndo();
      so.lines.splice(U.menu.i, 1);
      save(); U.menu = null; renderSheet(); render(); break;
    }
    case "rskip": {
      const so = recSong(); if (!so) break;
      pushUndo();
      const l2 = so.lines[U.menu.i];
      if (l2.skip) delete l2.skip; else l2.skip = 1;
      save(); U.menu = null; renderSheet(); render(); break;
    }
    case "rvtn": {
      U.vtN = id === "sec" ? "sec" : Number(id) || 1;
      renderSheet(); break;
    }
    case "rvt": {
      const so = recSong(); if (!so) break;
      pushUndo();
      const ks = vtTargets(so, U.menu.i);
      // 同じ想定が並んでいるところをもう一度押したら外す。押し間違いを一手で戻せる。
      const off = !id || ks.every((k) => so.lines[k].vt === id
        && (k === ks[0] ? !!so.lines[k].vh : !so.lines[k].vh));
      ks.forEach((k, j) => {
        const l2 = so.lines[k];
        delete l2.solo; delete l2.vcut;
        if (off) { delete l2.vt; delete l2.vh; return; }
        l2.vt = id;
        if (j === 0) l2.vh = 1; else delete l2.vh;   // 選んだ回ごとに一つのまとまり
      });
      // すぐ下が同じ想定なら、そこも頭にしてつながらないようにする
      const nx = ks[ks.length - 1] + 1;
      if (!off && so.lines[nx] && !so.lines[nx].gap && vtOf(so.lines[nx]) === id) so.lines[nx].vh = 1;
      save(); U.menu = null; renderSheet(); render(); break;
    }
    case "rtagq": {
      const so = recSong(); if (!so) break;
      pushUndo();
      const l3 = so.lines[U.menu.i];
      if (l3.tag && tagBase(l3.tag) === tagBase(id)) delete l3.tag;
      else { l3.tag = tagBase(id) + nextTagNo(so, tagBase(id)); rememberTag(tagBase(id)); }
      save(); U.menu = null; renderSheet(); render(); break;
    }
    case "rsecq": {
      const target = recordingBarMenuTarget(); if (!target) break;
      pushUndo();
      const value = !id || target.segment.sec === id ? "" : id;
      setRecordingSegmentSection(target.line, target.segment.index, value);
      if (value) rememberSec(value);
      save(); U.menu = null; renderSheet(); render(); break;
    }
    case "rlen": {
      const target = recordingBarMenuTarget(), v = Number(id);
      if (!target || !Number.isSafeInteger(v) || v < 1) break;
      pushUndo();
      setRecordingBarLengths(target.so, target.lineIndex, target.segment.index, v);
      save(); U.menu = null; renderSheet(); render(); break;
    }
    case "rpdf": {
      if (id) {
        S.rsongId = id;
        const kp = SONGS().findIndex((x) => x.id === id);
        if (kp >= 0) U.songIdx = kp;
        save();
      }
      const so = recSong(); if (!so) break;
      U.pdfBack = U.view;
      U.view = "recprint"; render();
      break;
    }
    case "goplan": {
      const linkedId = typeof recordingPlanSourceId === "function" ? recordingPlanSourceId(S.rsongId) : S.rsongId;
      if (linkedId !== S.rsongId) { openRecordingSongPlan(S.rsongId,true);break; }
      U.planSongId = S.rsongId || ""; U.planSongDay = U.planDay;
      U.planSongEditing = true;
      chooseRecordingSongPlanDay(U.planSongId, Date.now(), true);
      U.planSec = ""; U.secOrd = false;
      U.view = "recplan"; render(); break;
    }
    case "rec-song-plan": openRecordingSongPlan(id); break;
    case "plan-all":
      U.planSongDay = ""; U.planSec = ""; U.secOrd = false; render(); break;
    case "psec": {
      const ps = String(id).split("|");
      const dv = Number(ps.pop());
      const nm = ps.join("|");                 // 区切り名に | が入っていても壊さない
      const t = planSlot(); if (!t) break;
      pushUndo();
      const cur = sectionsOf(t).find((x) => x.name === nm);
      const v = Math.max(1, (cur ? cur.min : 5) + dv);
      secApply(t, (sl) => { sl.sec = sl.sec || {}; sl.sec[nm] = v; });
      save(); render(); break;
    }
    case "psecnum": {
      const t = planSlot(); if (!t) break;
      const nm = String(id);
      const cur = sectionsOf(t).find((x) => x.name === nm);
      const v0 = prompt(`「${nm}」に何分あてますか`, String(cur ? cur.min : 5));
      if (v0 == null) break;
      const v = Math.max(1, Math.round(Number(String(v0).replace(/[^\d.]/g, "")) || 0));
      if (!v) break;
      pushUndo();
      secApply(t, (sl) => { sl.sec = sl.sec || {}; sl.sec[nm] = v; });
      save(); render(); break;
    }
    case "psecord": U.secOrd = !U.secOrd; render(); break;
    case "psecord0": {
      const so = recSong(); if (!so) break;
      pushUndo();
      delete so.secOrder;
      save(); render(); break;
    }
    case "psecall": {
      if (!planEditSlot(id)) break;
      U.planSec = id || "";
      S.secAll = !S.secAll;
      save(); render(); break;
    }
    case "psecgo": {
      // 人名を押したら、その人の歌詞画面へ行く。テイクは自分で選ぶ。
      const sl = (S.plan.slots || []).find((x) => x.id === id);
      if (S.recMode && U.view === "recplan" && (!sl?.songId || sl.songId !== (U.planSongId || S.rsongId))) break;
      if (sl?.songId && S.rsongs.filter(so => so.id === sl.songId).length === 1) {
        if (!recordingPlanSongCanSelect(sl.songId)) break;
        const sameSong = (typeof recordingPlanSourceId === "function" ? recordingPlanSourceId(S.rsongId) : S.rsongId) === sl.songId;
        if (!sameSong) { S.rsongId = sl.songId; U.songIdx = SONGS().findIndex(so => so.id === sl.songId); U.secView = ""; }
      }
      if (sl) { pauseRecSchedule(); S.planFocus = sl.id; U.recFocusId = ""; U.view = "live"; save(); render(); }
      break;
    }
    case "psecopen": {
      if (!planEditSlot(id)) break;
      U.planSec = U.planSec === id ? "" : id;
      render(); break;
    }
    case "pseccopy": {
      const t = planSlot(); if (!t) break;
      const others = (S.plan.slots || []).filter((sl) => sl !== t && sl.kind !== "break" && (sl.songId || "") === (t.songId || ""));
      if (!others.length) { alert("ほかに配れる枠がありません。"); break; }
      if (!confirm(`この配分を この曲のほかの${others.length}人にも同じにします。\nそれぞれの手直しは上書きされます。`)) break;
      pushUndo();
      const sec = JSON.parse(JSON.stringify(t.sec || {}));
      const skip = JSON.parse(JSON.stringify(t.skip || {}));
      others.forEach((sl) => { sl.sec = JSON.parse(JSON.stringify(sec)); sl.skip = JSON.parse(JSON.stringify(skip)); });
      save(); render(); break;
    }
    case "takeup": {
      const live = focusRow();
      if (!live || !live.s.secCur) break;
      live.s.takes = live.s.takes || {};
      live.s.takes[live.s.secCur] = takeNo(live.s) + 1;
      save(); render(); break;
    }
    case "takedown": {
      const live = focusRow();
      if (!live || !live.s.secCur) break;
      const n = takeNo(live.s);
      if (n <= 1) break;
      live.s.takes = live.s.takes || {};
      live.s.takes[live.s.secCur] = n - 1;
      save(); render(); break;
    }
    case "pskip": {
      const t = planSlot(); if (!t) break;
      const nm = String(id);
      const off = !!(t.skip || {})[nm];
      pushUndo();
      secApply(t, (sl) => {
        sl.skip = sl.skip || {};
        if (off) delete sl.skip[nm];
        else {
          sl.skip[nm] = 1;
          if (sl.sec) delete sl.sec[nm];            // 手で決めた分数は捨てる
          // 録らない区切りを開いていたら、次の録る区切りへ移る
          if (sl.secCur === nm) {
            const ns2 = sectionsOf(sl).filter((x) => !x.prep && !x.skip && !x.done);
            sl.secCur = ns2.length ? ns2[0].name : "";
          }
        }
      });
      save(); render(); break;
    }
    case "prebal": {
      const rows = planRows();
      if (!rows.length) break;
      const end = rows[rows.length - 1].pE;          // もともとの終わり
      const now = nowMin();
      const left = rows.filter((r) => !r.done);
      if (!left.length) break;
      const avail = end - now;
      if (avail < left.length) { alert("残り時間が足りません。終わりの時刻を延ばしてください。"); break; }
      const share = Math.floor(avail / left.length);
      if (!confirm(`残り ${avail}分 を ${left.length}人で割り直します。\n1人あたり およそ ${share}分 になります。`)) break;
      pushUndo();
      left.forEach((r, i) => {
        if (r.live) r.s.min = Math.max(1, (now - r.aS) + share);   // 今の人は「ここから share 分」
        else r.s.min = share;
        delete r.s.sec;                                            // 区切りの配分は割り直す
      });
      save(); render(); break;
    }
    case "psecbars": {
      const t = planSlot(); if (!t) break;
      pushUndo();
      secApply(t, (sl) => {
        const v = secSplitByBars(sl);
        sl.sec = sl.sec || {};
        Object.keys(v).forEach((k) => { sl.sec[k] = v[k]; });
      });
      save(); render(); break;
    }
    case "pseceven": {
      const t = planSlot(); if (!t) break;
      pushUndo();
      secApply(t, (sl) => { delete sl.sec; });   // 手で決めた分数だけ捨てる（録らない指定はそのまま）
      save(); render(); break;
    }
    case "pnextsec": completeRecordingSection(typeof b === "undefined" ? null : b); break;
    case "psetstart": {
      const el = document.getElementById("pstarttime");
      if (el && el.value.trim()) { S.plan.start = min2hm(hm2min(el.value)); save(); render(); }
      break;
    }
    case "pastesched": U.menu = { kind: "sched" }; renderSheet(); break;
    case "planday":
      if (S.recMode || U.planSongId) U.planSongDay = id || "";
      else U.planDay = id || "";
      render(); break;
    case "autotoggle": {
      S.planAuto = false;
      autoMsg = "";
      save(); render(); break;
    }
    case "pcancel": {
      // Only an explicitly mistaken start may be cleared; retain work records.
      if (VIEW() || preview || !recordingInboxCanWrite() || REC || recordingStartPending || recordingFinalizePending || pitchStartPending || PT.on || micStream) {
        alert("録音・マイクの処理中は開始状態を解除できません。"); break;
      }
      const s2 = S.plan.slots.find((x) => x.id === id);
      if (!s2 || s2.a0 == null || s2.a1 != null) break;
      if (s2.cancelledStarts != null && !Array.isArray(s2.cancelledStarts)) { alert("既存の開始履歴を確認できないため、変更を止めました。"); break; }
      const before = JSON.stringify(s2);
      if (!confirm(`「${s2.name}」は実際には開始していませんか？\n\n開始状態だけを解除し、変更後の予定を受け取れるようにします。録音・指摘・手書き・テイク・区切り記録は残ります。`)) break;
      if (JSON.stringify(s2) !== before || S.plan.slots.find(x=>x.id===id) !== s2 || REC || recordingStartPending || recordingFinalizePending || pitchStartPending || PT.on || micStream || !recordingInboxCanWrite()) {
        alert("状態が変わったため、もう一度確認してください。"); break;
      }
      pushUndo();
      const cancelled = {at:Date.now(),reason:"not-actually-started"};
      for (const key of ["a0","a1","startAt","secStart"]) if (Object.prototype.hasOwnProperty.call(s2,key)) cancelled[key]=s2[key];
      s2.cancelledStarts = [...(Array.isArray(s2.cancelledStarts)?s2.cancelledStarts:[]),cancelled];
      if (s2.autoSchedule) { pauseRecSchedule();s2.autoStartSuppressedAt = s2.autoSchedule.startAt;delete s2.autoSchedule; }
      delete s2.a0; delete s2.a1; delete s2.startAt; delete s2.secStart;
      autoMsg = "";
      save(); render(); break;
    }
    case "pretry": {
      // いまの枠を、いまからやり直す
      const s2 = S.plan.slots.find((x) => x.id === id);
      if (!s2) break;
      if (!confirm(`「${s2.name}」をいまからやり直します。\n\n経過した時間と区切りの記録は消えます。\n指摘や手書きは残ります。`)) break;
      pushUndo();
      startSlot(s2);
      autoMsg = "";
      save(); render(); break;
    }
    case "schedgo": {
      const el6 = document.getElementById("schedtx");
      const t = el6 ? String(el6.value || "") : "";
      if (!t.trim()) { alert("予定表を貼ってください。"); break; }
      U.menu = null; renderSheet();
      applySchedule(t);
      break;
    }
    case "padd": {
      const n = document.getElementById("pname"), m = document.getElementById("pmin");
      const nm = n && n.value.trim();
      const mi = m && Number(m.value);
      if (!nm) break;
      S.plan.slots.push({ id: uid(), name: nm, min: mi > 0 ? Math.round(mi) : (S.planMin || 90), kind: "member" });
      if (n) n.value = "";
      save(); render(); break;
    }
    case "prosternew": {
      const gn = prompt("グループ名", "");
      if (!gn || !gn.trim()) break;
      const v0 = prompt(gn.trim() + " のメンバー（、で区切る）", "");
      if (v0 == null) break;
      const arr0 = v0.split(/[、,・\s]+/).map((x) => x.trim()).filter(Boolean);
      if (arr0.length) { S.rosters[gn.trim()] = arr0; save(); render(); }
      break;
    }
    case "proster": {
      const cur = (S.rosters[id] || []).join("、");
      const v = prompt(id + " のメンバー（、で区切る／空にすると消えます）", cur);
      if (v != null) {
        const arr = v.split(/[、,・\s]+/).map((x) => x.trim()).filter(Boolean);
        if (arr.length) S.rosters[id] = arr; else delete S.rosters[id];
        save(); render();
      }
      break;
    }
    case "paddm": {
      S.plan.slots.push({ id: uid(), name: id, min: S.planMin || 90, kind: "member" });
      save(); render(); break;
    }
    case "psetprep": {
      S.planPrep = Math.max(0, Number(S.planPrep || 0) + Number(id));
      save(); render(); break;
    }
    case "psetdef": {
      const v = Number(id);
      S.planMin = Math.max(5, (S.planMin || 90) + v);
      save(); render(); break;
    }
    case "pbreak":
      S.plan.slots.push({ id: uid(), name: "休憩", min: 30, kind: "break" });
      save(); render(); break;
    case "pshiftundo": {
      if (VIEW() || preview || !recordingInboxCanWrite() || REC || recordingStartPending || recordingFinalizePending) break;
      const prior=U.planShiftUndo;
      if (!prior || JSON.stringify(S.plan.slots)!==prior.after) { alert("調整後に記録が変わったため、一括では戻していません。"); break; }
      pushUndo(); S.plan.slots=JSON.parse(prior.before); U.planShiftUndo=null; pauseRecSchedule(); save(); render(); break;
    }
    case "pshift": {
      if (VIEW() || preview || !recordingInboxCanWrite() || REC || recordingStartPending || recordingFinalizePending) break;
      const cut = id.lastIndexOf("|"), targetId = id.slice(0,cut), delta = Number(id.slice(cut+1));
      try {
        const before = JSON.stringify(S.plan.slots), next = shiftedPlanSlots(S.plan.slots,targetId,delta);
        const changed = next.filter((x,i)=>x.at!==S.plan.slots[i].at);
        const previewText = changed.map(x=>`${x.day || x.date} ${compactMemberLabel(x.name || "休憩")} ${min2hm(x.at)}〜${min2hm(x.at+x.min)}`).join("\n");
        if (!confirm(previewText+"\n\n同日のこの枠以降を"+(delta<0?"5分早めます。":"5分遅らせます。"))) break;
        if (JSON.stringify(S.plan.slots)!==before) { alert("予定が変わったため、もう一度確認してください。"); break; }
        pushUndo(); S.plan.slots=next; U.planShiftUndo={before,after:JSON.stringify(next)}; pauseRecSchedule(); save(); render();
      }
      catch (error) { alert(error.message); }
      break;
    }
    case "free-rec-start": startUnscheduledRecording(b); break;
    case "pstart": {
      const s2 = S.plan.slots.find((x) => x.id === id);
      if (s2) { pushUndo(); startSlot(s2); S.planFocus = s2.id; save(); render(); }
      break;
    }
    case "jumpsec": {
      U.secView = U.secView === id ? "" : id;
      const live = focusRow();
      if (live && live.live && live.s.kind !== "break") {
        pushUndo();
        live.s.secCur = id;
        live.s.secStart = Date.now();
        save();
      }
      render();
      setTimeout(() => {
        const el = document.getElementById("sec-" + id);
        if (el && el.scrollIntoView) el.scrollIntoView({ block: "start" });
      }, 0);
      break;
    }
    case "pnext": {
      const sl = S.plan.slots.find(x => x.id === id);
      if (sl && sl.a0 != null && sl.a1 == null) {
        pushUndo(); finishSlot(sl); S.planFocus = sl.id;
        save(); render();
      }
      break;
    }
    case "pundo": {
      const sl = S.plan.slots.find(x => x.id === id);
      if (!sl || sl.a1 == null) break;
      if (S.plan.slots.some(x => x !== sl && x.a0 != null && x.a1 == null)) {
        alert("進行中の枠を終了してから戻してください。"); break;
      }
      pushUndo();
      if (sl.autoSchedule) { pauseRecSchedule();delete sl.autoSchedule; }
      delete sl.a1; S.planFocus = sl.id;
      U.secView = "";
      save(); render(); break;
    }
    case "pedit": {
      const _sl = (S.plan.slots || []).find((x) => x.id === id);
      if (_sl) { pauseRecSchedule(); S.planFocus = _sl.id; U.view = "live"; save(); render(); break; }
    }
    case "peditbreak":
      if (!planEditSlot(id, true)) break;
      U.menu = { kind: "pedit", id }; renderSheet(); break;
    case "pset": {
      const s2 = planEditSlot(U.menu?.id, true);
      if (s2) { s2.min = Math.max(1, Number(s2.min || 0) + Number(id)); save(); renderSheet(); render(); }
      break;
    }
    case "psetat": {
      /* この枠だけを指定の時刻へ動かす。前後の枠はそのまま。 */
      const s3 = planEditSlot(U.menu?.id, true);
      const el3 = document.getElementById("patv");
      if (s3 && el3 && el3.value) {
        pushUndo();
        s3.at = hm2min(el3.value);
        save(); renderSheet(); render();
      }
      break;
    }
    case "psetv": {
      const s2 = planEditSlot(U.menu?.id, true);
      const el = document.getElementById("pminv"), en = document.getElementById("pnamev");
      if (s2) {
        if (el && Number(el.value) > 0) s2.min = Math.round(Number(el.value));
        if (en && en.value.trim()) s2.name = en.value.trim();
        save(); U.menu = null; renderSheet(); render();
      }
      break;
    }
    case "pdel": {
      if (!planEditSlot(U.menu?.id, true)) break;
      S.plan.slots = S.plan.slots.filter((x) => x.id !== U.menu.id);
      U.menu = null; save(); renderSheet(); render(); break;
    }
    case "rlist": U.menu = { kind: "rlist" }; renderSheet(); break;
    case "rec-song-actions":
      if (!VIEW() && S.recMode && S.rsongs.some(x => x.id === id)) { U.menu = {kind:"rec-song-actions",id}; renderSheet(); }
      break;
    case "rec-artist-filter": selectRecordingGroup(id); break;
    case "rec-classify": void editRecordingClassification(id); break;
    case "ruse": {
      U.secView = "";
      S.rsongId = id;
      U.planSongId = ""; chooseRecordingSongPlanDay(id);
      const k = SONGS().findIndex((x) => x.id === id);
      if (k >= 0) U.songIdx = k;
      rememberRecordingSelection();
      U.menu = null; save(); U.view = "live"; render();
      break;
    }
    case "rfolder": S.rfolders[id] = !(S.rfolders[id] === true); save(); render(); break;
    case "rfset":
      if (!VIEW() && !preview && S.recMode && recordingInboxCanWrite() && recordingSelectionSongs().some(song=>song.id===id)) {
        U.menu = {kind:"rec-folder-move",id,artistFilter:U.recArtistFilter || ""}; renderSheet();
      }
      break;
    case "rfrename": U.menu = {kind:"organize",mode:"folder",rec:true,id}; renderSheet(); break;
    case "rdel": {
      const rs = S.rsongs.find((x) => x.id === id);
      if (rs && confirm(`「${rs.title}」を削除しますか？\nゴミ箱から戻せます。`)) {
        toTrash("rec", rs.title, [rs]);
        S.rsongs = S.rsongs.filter((x) => x.id !== id);
        if (S.rsongId === id) S.rsongId = (S.rsongs[0] || {}).id || "";
        save(); renderSheet(); render();
      }
      break;
    }
    case "rpick": {
      if (!U.importing) recFileInput().click();
      break;
    }
    case "gopdf": {
      const target = id ? SONGS().find(x => x.id === id) : null;
      if (id && !target) break;
      commitFields(); U.picker = false; U.printPick = target ? [target.id] : null; U.view = "print"; render(); autoPrint(); break;
    }
    case "pdf-layout":
      if (!U.pdfBuilding && ["phone","a4"].includes(id) && ["print","recprint"].includes(U.view)) {
        U.pdfLayout = id; render(true);
        const preview = document.getElementById("prpage");
        if (preview?.parentElement) preview.parentElement.scrollTop = 0;
      }
      break;
    case "doprint": void savePrintPDF(); break;
    case "prlook": setPrLook(prLook() === "plain" ? "xl" : "plain"); render(); break;
    case "ghstart": gistStart(id); break;
    case "ghpush": await doPush("force"); break;
    case "ghverify": verifyToken(); break;
    case "backup-restore": if (S.bkGistId) await restoreBackup(); else await findBackup(); break;
    case "bknow": await backupWithCloudCheck(); break;
    case "backup-check": inspectCloudBackup(); break;
    case "backup-inspect": inspectCloudBackup(); break;
    case "bkfile": await backupToFile(); break;
    case "backup-file-restore": chooseBackupFile(); break;
    case "recording-addition": chooseRecordingAddition(); break;
    case "bkrestore": await restoreBackup(); break;
    case "bkfind": await findBackup(); break;
    case "bkpick": pickTarget(); break;
    case "syncnow": await syncNow(); break;
    case "bkfromid": await restoreFromId(); break;
    case "bkfrompub": await recoverFromDelivery(); break;
    case "alertok": {
      const a = S.pubAlert;
      if (a && a.id) { S.alertSeen = a.id; save(); }
      render(); break;
    }
    case "alertsend": {
      const el4 = document.getElementById("alerttx");
      const tx = el4 ? String(el4.value || "").trim() : "";
      if (!tx) { alert("メッセージを入れてください。"); break; }
      const gg = group();
      if (!gg || !gg.gistId || gg.nopub) { alert("いま選んでいるグループは配信していません。"); break; }
      if (!confirm(`${gg.name} のメンバーの画面に、この内容を全画面で出します。\n\n${tx}\n\n送りますか？`)) break;
      S.alertMsg = { id: uid(), text: tx, at: Date.now(), to: [gg.id] };
      if (el4) el4.value = "";
      save(); render();
      // 送れたかどうかをその場で伝える（黙って失敗すると気づけない）
      pushOne(gg.id).then(result => {
        alert(result.sent
          ? `${gg.name} に出しました。\n${result.state}\n\nアプリを開いているメンバーの画面に、数秒〜10秒ほどで出ます。`
          : `配信の完了を確認できません。\n${result.state}\n\n設定の「今すぐ送信」を試してください。`);
        render();
      });
      break;
    }
    case "alertclear": {
      if (!S.alertMsg) break;
      if (!confirm("お知らせを取り下げます。\nまだ見ていない人には出なくなります。")) break;
      const gone2 = (S.alertMsg.to || [])[0];
      S.alertMsg = null;
      save(); render();
      pushOne(gone2).then(result => {
        alert(result.sent ? "取り下げました。" : `取り下げの完了を確認できません。\n${result.state}`);
        render();
      });
      break;
    }
    case "gostorage": commitFields(); U.view = "setup"; U.focus = "storage"; render(); break;
    case "shrinknow": {
      // 古い公演から順に消して、保存が通るまで小さくする。
      // いま開いている公演と、いちばん新しい公演は残す。
      const keep = [S.showId];
      const order = showsNewestFirst().filter((x) => !x.hidden);
      if (order[0]) keep.push(order[0].id);
      const drop = order.slice().reverse().filter((x) => !keep.includes(x.id));
      if (!drop.length) { alert("消せる古い公演がありません。\nグループを消すか、録音を消してください。"); break; }
      const names = drop.map((x) => x.name).join("、");
      if (!confirm(`古い公演から順に消して、保存できるようにします。\n\n対象（古い順）：\n${names}\n\n必要な分だけ消します。消した公演の曲・記録は戻せません。\n（配信データには残るので、あとから取り戻せます）\n\n進めますか？`)) break;
      let gone = 0;
      for (const sw of drop) {
        const ids = S.songs.filter((x) => x.showId === sw.id).map((x) => x.id);
        S.songs = S.songs.filter((x) => x.showId !== sw.id);
        S.notes = S.notes.filter((n) => n.showId !== sw.id && !ids.includes(n.songId));
        [S.memos, S.staffMemos, S.draws, S.recs, S.subs, S.subsMan, S.gsubs].forEach((m) => {
          Object.keys(m || {}).forEach((k) => { if (k.split("|")[0] === sw.id) delete m[k]; });
        });
        ids.forEach((sid) => { delClip("xls:" + sid); });
        S.shows = S.shows.filter((x) => x.id !== sw.id);
        gone++;
        save();
        if (!saveErr) break;
      }
      save();
      alert(saveErr
        ? `公演を${gone}件消しましたが、まだ保存できません。\nグループや録音も消してください。`
        : `公演を${gone}件消して、保存できるようになりました。`);
      render();
      break;
    }
    case "strayuse": {
      let o = null;
      try { o = unpackState(JSON.parse(localStorage.getItem(id) || "")); } catch (e) { alert("読み取れませんでした。"); break; }
      if (!o) { alert("読み取れませんでした。"); break; }
      if (!confirm(`この取り残しに戻します。\n公演${(o.shows || []).length}件・曲${(o.songs || []).length}件・記録${(o.notes || []).length}件\n\n今の内容は置き換わります。よろしいですか？`)) break;
      if (!await automaticBackupBeforeEdit('cloud-restore')) return false;
    const tk = S.ghToken, bk = S.bkGistId, bkk = S.bkKey;
      Object.keys(S).forEach((k) => { delete S[k]; });
      Object.assign(S, o);
      S.ghToken = tk || S.ghToken; if (bk) S.bkGistId = bk; if (bkk) S.bkKey = bkk;
      S.bkSeen = Date.now(); S.bkAt = S.bkSeen; S.bkHash = bkSignature();
      otherAt = 0;
      save();
      alert("戻しました。");
      location.reload();
      break;
    }
    case "straydel": {
      if (!confirm("この取り残しを消します。元に戻せません。よろしいですか？")) break;
      try { recordingInboxStorageRemove(id); } catch (e) { /* 消せなくても続ける */ }
      save(); render();
      break;
    }
    case "ghclear":
      if (confirm("トークンを消して入れ直します。\n配信先の設定は残ります。")) { S.ghToken = ""; save(); render(); }
      break;
    case "ghtoken": {
      const el = document.getElementById("ghtoken");
      const v = el ? el.value.trim() : "";
      if (!v) break;
      if (/^github_pat_/.test(v)) {
        alert("これは fine-grained トークンです。Gistには使えません。\n\nGitHub → Settings → Developer settings → Personal access tokens → Tokens (classic) で作った、ghp_ で始まる方を貼ってください。");
        break;
      }
      S.ghToken = v; save(); render();
      verifyToken();
      break;
    }
    case "autopub": S.autoPub = !S.autoPub; save(); render(); break;
    case "connectlink": connectLink(id); break;
    case "setkey": {
      const g = group(id);
      const el = document.getElementById("key-" + id);
      if (!el || !g) break;
      const v = el.value.trim();
      if (v === (g.key || "")) break;
      g.key = v;
      g.publishKeyPending = true;
      save();
      pushOne(g.id).then(result => {
        alert(result.sent
          ? (v ? "合言葉の変更を配信しました。\nメンバーには、リンクとは別に新しい合言葉を伝えてください。"
               : "合言葉を外した配信を送信しました。リンクを知っていれば誰でも開けます。")
          : `合言葉は端末に保存しました。配信の変更完了は確認できていません。\n${result.state}\n設定で原因を確認し、「今すぐ送信」を試してください。`);
        render();
      });
      render();
      break;
    }
    case "frename": {
      const context = U.menu?.mode === "folder-actions" && U.menu.id === id ? U.menu : performanceFolderContext(id);
      if (!context) break;
      U.menu = {...context,mode:"folder",showIds:[...context.showIds]}; renderSheet(); break;
    }
    case "folder": S.folders[id] = S.folders[id] === false; save(); render(); break;
    case "showfilter": setShowFilter(id); break;
    case "addgroup": {
      const el = document.getElementById("newgroup");
      const nm = el && el.value.trim();
      if (nm) {
        const ngid = uid();
        S.groups.push({ id: ngid, name: nm, gistId: "", src: "", key: "", keyInLink: true });
        save(); render();
      }
      break;
    }
    case "addnopub": {
      if (S.groups.some((g) => String(g.name || '').normalize('NFKC').replace(/\s/g,'') === '配信しない')) break;
      const ngid = uid();
      S.groups.push({ id: ngid, name: "配信しない", gistId: "", src: "", key: "", keyInLink: true, nopub: true });
      save(); render();
      break;
    }
    case "usegroup": setCurrentShowGroup(id); break;
    case "show-delivery": if (!VIEW()) { U.menu = {kind:"show-delivery", id}; renderSheet(); } break;
    case "set-show-delivery": setShowDelivery(id, b.dataset.group || ""); break;
    case "renamegroup": {
      const g = group(id);
      const nm = prompt("グループ名", g.name);
      if (nm != null && nm.trim()) { g.name = nm.trim(); save(); render(); }
      break;
    }
    case "newshow": {
      U.menu = {kind:"organize",mode:"show",folder:b.dataset.folder ?? folderOf(S.shows.find(x => x.id === S.showId))}; renderSheet(); break;
    }
    case "newfolder":
      if (!VIEW() && !preview && recordingInboxCanWrite()) {
        U.menu = S.recMode ? {kind:"rec-folder-create",artistFilter:U.recArtistFilter || ""} : {kind:"organize",mode:"folder",scope:U.showFilter || ""}; renderSheet();
      }
      break;
    case "show-actions": U.menu = {kind:"organize",mode:"actions",id}; renderSheet(); break;
    case "editshow": U.menu = {kind:"organize",mode:"show",id}; renderSheet(); break;
    case "org-close": document.activeElement?.blur(); U.menu = null; renderSheet(); break;
    case "owner-recent-open":
      if (!S.recMode && ownerPrivateLiveRows().some(row => row.show.id === id) && openOwnerLiveShow(id)) render();
      break;
    case "owner-show-cancel": clearOwnerShowLink(); render(); break;

    case "useshow": selectShow(id); U.view = "live"; render(); break;
    case "copyshow": { U.menu = null; dupShow(id); renderSheet(); break; }
    // つまんで重ねる以外にも、ボタンでフォルダに入れられるようにする
    case "sfset": U.menu = {kind:"organize",mode:"move",id}; renderSheet(); break;
    case "renameshow": {
      const sw = S.shows.find((x) => x.id === id);
      const nm = prompt("公演名", sw ? sw.name : "");
      if (sw && nm != null && nm.trim()) { sw.name = nm.trim(); save(); render(); }
      break;
    }
    case "delshow": {
      U.menu = null; renderSheet();
      if (S.shows.length <= 1) { alert("公演は1つ以上必要です。"); break; }
      const sw = S.shows.find((x) => x.id === id);
      const cnt = S.notes.filter((n) => n.showId === id).length;
      const scnt = S.songs.filter((x) => x.showId === id).length;
      if (confirm(`「${sw.name}」を削除しますか？\nこの公演の ${scnt}曲 と 記録 ${cnt}件 が消えます。\nゴミ箱から戻せます。`)) {
        const sw2 = S.shows.find((x) => x.id === id);
        toTrash("show", (sw2 || {}).name || "公演", S.songs.filter((x) => x.showId === id), sw2 ? [sw2] : []);
        S.songs = S.songs.filter((x) => x.showId !== id);
        S.shows = S.shows.filter((x) => x.id !== id);
        sweep();
        if (S.showId === id) S.showId = S.shows[0].id;
        syncShowGroup(); rememberViewSelection();
        save(); render();
      }
      break;
    }


  }
  } finally { finishProgress(); }
});

// Folder expansion is a local navigation preference, never saved into content
// or publication metadata. Selecting another show opens its folder by default.
function rememberFolderExpansion(folder, open) {
  if (!folder?.isConnected) return;
  if (folder.matches?.('details[data-settings-panel="app-info"]')) { U.appInfoOpen = open; return; }
  if (folder.matches?.('details.rec-date')) {
    if (!U.recordingFolderOpen || U.recordingFolderOpen.songId !== S.rsongId) U.recordingFolderOpen={songId:S.rsongId,folders:{}};
    const key=JSON.stringify([folder.dataset.recordingScope || '',folder.dataset.recordingFolder || '']);
    U.recordingFolderOpen.folders[key]=open;return;
  }
  if (!folder.matches?.("details.performance-folder")) return;
  if (!U.performanceFolderOpen || U.performanceFolderOpen.showId !== S.showId)
    U.performanceFolderOpen = {showId:S.showId, folders:{}};
  const key = JSON.stringify([folder.dataset.performanceScope || "", folder.dataset.performanceFolder || ""]);
  U.performanceFolderOpen.folders[key] = open;
}
document.addEventListener("click", e => {
  if (e.defaultPrevented || e.button > 0) return;
  const summary = e.target.closest?.('details.performance-folder > summary, details.rec-date > summary, details[data-settings-panel="app-info"] > summary');
  if (!summary?.isConnected || e.target.closest?.('[data-act], [data-drag], button, a, input, select, textarea, label')) return;
  // Native toggle is queued and may arrive after a redraw removes the details.
  // Capture the next state in the activating click, including keyboard clicks.
  rememberFolderExpansion(summary.parentElement, !summary.parentElement.open);
}, true);

document.addEventListener("toggle", e => {
  rememberFolderExpansion(e.target, e.target.open);
}, true);

document.addEventListener("focusin", (e) => { if (e.target.id === "memo") clearTimeout(sheetTimer); });
document.addEventListener("keydown", (e) => {
  if (e.target.id !== "memo" || e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
  e.preventDefault(); commitNote();
});

document.addEventListener("input", (e) => { if (e.target.id === "aubar") seekAudio(e.target.value); });
// 入力欄から離れたら、待たせていた画面の組み直しをやる
document.addEventListener("focusout", () => {
  setTimeout(() => { if (pendingRender && !typingNow()) render(); }, 0);
});

// These forms contain local drafts only. Their verified restore point is taken
// on submit, so focus remains editable and native keyboard gestures stay intact.
const draftFormComposition = new WeakMap(), organizationSubmissions = new WeakSet();
function draftFormIsComposing(form) {
  const state = draftFormComposition.get(form);
  return !!state && (state.composing || Date.now() < state.until);
}
for (const type of ["compositionstart", "compositionend", "keydown"]) {
  document.addEventListener(type, e => {
    const form = e.target.closest?.("[data-save-on-submit]");
    if (!form) return;
    if (type === "compositionstart") draftFormComposition.set(form, {composing:true, until:0});
    else if (type === "compositionend") draftFormComposition.set(form, {composing:false, until:Date.now() + 100});
    else if (e.key === "Enter" && (e.isComposing || e.keyCode === 229)) {
      const state = draftFormComposition.get(form) || {composing:false};
      state.until = Date.now() + 100; draftFormComposition.set(form, state);
    }
  }, true);
}
function organizationFormValues(form) {
  const value = id => form.querySelector("#" + id)?.value || "";
  const selected = value("org-folder"), fresh = selected === "__new_folder__";
  return {name:value("org-name"), folder:fresh ? value("org-new-folder") : selected,
    groupId:value("org-group"), deliveryMode:value("org-delivery") || "show"};
}
async function submitOrganizationForm(form) {
  const m = U.menu;
  if (!m || m.kind !== "organize" || VIEW() || preview || !recordingInboxCanWrite() || !form.isConnected || draftFormIsComposing(form) || organizationSubmissions.has(form)) return;
  const values = organizationFormValues(form), out = form.querySelector("#org-error");
  const report = error => { out.textContent = error; out.hidden = !error; };
  if (m.mode !== "move" && !values.name.trim()) { report("名前を入力してください。"); return; }
  if (form.querySelector("#org-folder")?.value === "__new_folder__" && !values.folder.trim()) {
    report("新しいフォルダ名を入力してください。"); return;
  }
  const submit = form.querySelector('[type="submit"]');
  const before = JSON.stringify(S);
  organizationSubmissions.add(form); submit.disabled = true; form.setAttribute("aria-busy", "true");
  try {
    if (!await automaticBackupBeforeEdit("organization-save")) {
      if (form.isConnected) report("編集前の保存を確認できませんでした。入力内容は残っています。もう一度保存してください。");
      return;
    }
    if (U.menu !== m || !form.isConnected || VIEW() || preview || !recordingInboxCanWrite()) return;
    if (JSON.stringify(S) !== before) {
      report("保存内容が変わりました。画面を開き直して確認してください。"); return;
    }
    if (draftFormIsComposing(form) || JSON.stringify(organizationFormValues(form)) !== JSON.stringify(values)) {
      report("入力内容が変わりました。もう一度保存してください。"); return;
    }
    const error = saveOrganization(m, values); report(error);
    if (error) return;
    document.activeElement?.blur(); U.menu = null; render();
  } finally {
    organizationSubmissions.delete(form); submit.disabled = false; form.removeAttribute("aria-busy");
  }
}
document.addEventListener("submit", e => {
  if (e.target.id !== "organize-form") return;
  e.preventDefault();
  if (["rec-date-rename","rec-folder-create","rec-folder-move"].includes(U.menu?.kind)) void submitRecordingDateRename(e.target);
  else void submitOrganizationForm(e.target);
});
const songRenameSubmissions = new WeakSet();
const lyricBreakSubmissions = new WeakSet();
async function submitLyricBreakForm(form) {
  const menu = U.menu;
  if (menu?.kind !== "lyric-breaks" || !form.isConnected || draftFormIsComposing(form) || lyricBreakSubmissions.has(form)) return false;
  const input = form.querySelector("#lyric-break-text"), out = form.querySelector("#lyric-break-error"), submit = form.querySelector('[type="submit"]');
  if (!input || !out || !submit) return false;
  const report = text => { out.textContent = text; out.hidden = !text; };
  const target = lyricBreakTarget(menu);
  if (!target) { report("歌詞が変わりました。画面を開き直してください。"); return false; }
  if (REC || recordingStartPending || recordingFinalizePending || pitchStartPending || PT.on || micStream) {
    report("録音・マイクの使用が終わってから保存してください。"); return false;
  }
  const value = input.value, offsets = lyricBreaksFromDraft(target.line, value);
  if (!offsets) { report("歌詞の文字を変えずに、改行だけを入れてください。"); return false; }
  if (JSON.stringify(offsets) === JSON.stringify(lyricBreakOffsets(target.line))) {
    document.activeElement?.blur(); U.menu = null; renderSheet(); return true;
  }
  if (Object.entries(S.draws || {}).some(([key, strokes]) => key.split("|")[1] === target.so.id && Array.isArray(strokes) && strokes.length)) {
    report("手書きの位置がずれるため、手書きのある曲では改行を変更できません。"); return false;
  }
  const before = JSON.stringify(S);
  lyricBreakSubmissions.add(form); submit.disabled = true; form.setAttribute("aria-busy", "true");
  try {
    if (!await automaticBackupBeforeEdit("lyric-breaks")) {
      if (form.isConnected) report("編集前の保存を確認できませんでした。入力内容は残っています。もう一度保存してください。");
      return false;
    }
    if (U.menu !== menu || !form.isConnected) return false;
    if (JSON.stringify(S) !== before || !lyricBreakTarget(menu) || REC || recordingStartPending || recordingFinalizePending || pitchStartPending || PT.on || micStream) {
      report("保存内容や録音状態が変わりました。入力内容を確認して、もう一度保存してください。"); return false;
    }
    if (draftFormIsComposing(form) || input.value !== value) { report("入力内容が変わりました。もう一度保存してください。"); return false; }
    pushUndo(menu.rec ? undefined : target.so.id);
    if (offsets.length) target.line.lyricBreaks = offsets; else delete target.line.lyricBreaks;
    pruneRecordingBarOverrides(target.line);
    document.activeElement?.blur(); U.menu = null; save();
    if (!menu.rec) schedulePush(); renderSheet(); render(); return true;
  } finally { lyricBreakSubmissions.delete(form); submit.disabled = false; form.removeAttribute("aria-busy"); }
}
document.addEventListener("submit", e => {
  if (e.target.id !== "lyric-break-form") return;
  e.preventDefault(); void submitLyricBreakForm(e.target);
});

async function submitSongRenameForm(form) {
  const menu = U.menu;
  if (menu?.kind !== "song-rename" || !form.isConnected || draftFormIsComposing(form) || songRenameSubmissions.has(form)) return false;
  const input = form.querySelector("#song-name"), out = form.querySelector("#song-name-error"), submit = form.querySelector('[type="submit"]');
  if (!input || !out || !submit) return false;
  const report = error => { out.textContent = error; out.hidden = !error; };
  const so = songRenameTarget(menu);
  if (!so) { report("保存内容が変わりました。画面を開き直して確認してください。"); return false; }
  const answer = input.value, name = answer.trim().normalize("NFC");
  if (!name) { report("曲名を入力してください。"); return false; }
  if (name === String(so.title || "")) { document.activeElement?.blur(); U.menu = null; renderSheet(); return true; }
  const before = JSON.stringify(S);
  songRenameSubmissions.add(form); submit.disabled = true; form.setAttribute("aria-busy", "true");
  try {
    if (!await automaticBackupBeforeEdit("song-name")) {
      if (form.isConnected) report("編集前の保存を確認できませんでした。入力内容は残っています。もう一度保存してください。");
      return false;
    }
    if (U.menu !== menu || !form.isConnected) return false;
    if (JSON.stringify(S) !== before || songRenameTarget(menu) !== so) {
      report("保存内容が変わりました。画面を開き直して確認してください。"); return false;
    }
    if (draftFormIsComposing(form) || input.value !== answer) {
      report("入力内容が変わりました。もう一度保存してください。"); return false;
    }
    pushUndo(menu.rec ? undefined : so.id); so.title = name;
    document.activeElement?.blur(); U.menu = null;
    save(); if (!menu.rec) schedulePush(); renderSheet(); render(); return true;
  } finally {
    songRenameSubmissions.delete(form); submit.disabled = false; form.removeAttribute("aria-busy");
  }
}
document.addEventListener("submit", e => {
  if (e.target.id !== "song-rename-form") return;
  e.preventDefault(); void submitSongRenameForm(e.target);
});

const recordingClassificationSubmissions = new WeakSet();
async function submitRecordingClassificationForm(form) {
  const menu = U.menu;
  if (menu?.kind !== "rec-classification" || !form.isConnected || draftFormIsComposing(form) || recordingClassificationSubmissions.has(form)) return false;
  const artistInput = form.querySelector("#rec-classification-artist"), dateInput = form.querySelector("#rec-classification-date");
  const out = form.querySelector("#rec-classification-error"), submit = form.querySelector('[type="submit"]');
  if (!artistInput || !dateInput || !out || !submit) return false;
  const report = error => { out.textContent = error; out.hidden = !error; };
  const so = recordingClassificationTarget(menu);
  if (!so) { report("保存内容が変わりました。画面を開き直して確認してください。"); return false; }
  const originalArtist = artistInput.value, originalDate = dateInput.value;
  const artist = originalArtist.trim().normalize("NFC"), label = originalDate.trim().normalize("NFC");
  if (!artist) { report("アーティスト名を入力してください。"); return false; }
  const info = recordingClassification(so);
  if (artist === info.artist && (label || "日付未設定") === info.label) { document.activeElement?.blur(); U.menu = null; renderSheet(); return true; }
  const before = JSON.stringify(S);
  recordingClassificationSubmissions.add(form); submit.disabled = true; form.setAttribute("aria-busy", "true");
  try {
    if (!await automaticBackupBeforeEdit("recording-classification")) {
      if (form.isConnected) report("編集前の保存を確認できませんでした。入力内容は残っています。もう一度保存してください。");
      return false;
    }
    if (U.menu !== menu || !form.isConnected) return false;
    if (JSON.stringify(S) !== before || recordingClassificationTarget(menu) !== so) {
      report("保存内容が変わりました。画面を開き直して確認してください。"); return false;
    }
    if (draftFormIsComposing(form) || artistInput.value !== originalArtist || dateInput.value !== originalDate) {
      report("入力内容が変わりました。もう一度保存してください。"); return false;
    }
    pushUndo(); so.recArtist = artist;
    so.recSession = {...(so.recSession || {}), id:so.recSession?.id || (label ? artist + ":" + label : "undated:" + so.id), label:label || "日付未設定"};
    document.activeElement?.blur(); U.menu = null;
    U.recArtistFilter = U.recArtistFilter ? artist : "";
    rememberRecordingSelection();
    save(); renderSheet(); render(); return true;
  } finally {
    recordingClassificationSubmissions.delete(form); submit.disabled = false; form.removeAttribute("aria-busy");
  }
}
document.addEventListener("submit", e => {
  if (e.target.id !== "rec-classification-form") return;
  e.preventDefault(); void submitRecordingClassificationForm(e.target);
});

const recordingDateSubmissions=new WeakSet();
async function submitRecordingDateRename(form) {
  const menu=U.menu;
  if (!['rec-date-rename','rec-folder-create','rec-folder-move'].includes(menu?.kind) || !form.isConnected || draftFormIsComposing(form) || recordingDateSubmissions.has(form)) return false;
  const input=form.querySelector('#org-name'), submit=form.querySelector('[type="submit"]');
  if ((!input && menu.kind!=='rec-folder-move') || !submit) return false;
  recordingDateSubmissions.add(form);submit.disabled=true;form.setAttribute('aria-busy','true');
  try {
    if (menu.kind==='rec-folder-create') return await createRecordingFolder(menu,input.value,form);
    if (menu.kind==='rec-folder-move') {
      const selected=form.querySelector('#org-folder')?.value || '';
      return await moveRecordingSongToFolder(menu,selected,form.querySelector('#org-new-folder')?.value || '',form);
    }
    return await renameRecordingDateBucket(menu,input.value,form);
  }
  finally { recordingDateSubmissions.delete(form);submit.disabled=false;form.removeAttribute('aria-busy'); }
}

document.addEventListener("change", (e) => {
  if (e.target.id === "pdf-include-previous" && U.view === "print") {
    U.printIncludePrevious = e.target.checked;
    e.target.blur();
    render();
    return;
  }
  if (e.target.id === "org-folder") {
    const fresh = e.target.value === "__new_folder__";
    document.getElementById("org-new-folder-row").hidden = !fresh;
    if (fresh) focusSheetTextInput(e.target.form, "#org-new-folder");
    return;
  }
  if (e.target.id === "summary-member") { selectViewerMember(e.target.value); return; }
  if (e.target.id === "summary-show") { selectSummaryShow(e.target.value); return; }
  if (e.target.id === "summary-song" && e.target.value) { openSummarySong(e.target.value); return; }
  if (["file", "recfile", "swapfile", "exceloriginalfile"].includes(e.target.id)) {
    importSelection(e.target);
    return;
  }
  if (["songmemo", "staffmemo"].includes(e.target.id)) commitFields();
});

// 総括は打ちながら確定する。入力欄から離れるまで送られないと、
// メンバー側に出るまでが遅くなるため。
let memoTimer = null;
document.addEventListener("input", (e) => {
  if (!["songmemo", "staffmemo"].includes(e.target.id)) return;
  clearTimeout(memoTimer);
  memoTimer = setTimeout(() => commitFields(), 600);
});

// 指摘の画面に、メモか正しい音が入っているか（入っていれば閉じるときに記録する）
function sheetHasInput() {
  const sh = U.sheet; if (!sh) return false;
  const memo = document.getElementById("memo")?.value ?? sh.memo ?? "";
  return !!(memo.trim() || (sh.seq && sh.seq.length));
}
// タグを押したらその場で確定して戻る
let sheetTimer = null;
function scheduleCommit() { clearTimeout(sheetTimer); commitNote(); }
function commitNote() {
  clearTimeout(sheetTimer);
  const s = song(), sh = U.sheet;
  U.sheet = null;
  if (!s || !sh) { renderSheet(); return; }
  const parsed = parseNoteInput(document.getElementById("memo")?.value ?? sh.memo ?? "");
  const memo = parsed.memo;
  // 入力された具体的な指摘を優先し、同じ系統の大分類だけを置き換える。
  const generic = new Set(["pitch", "rhythm", "nuance"]);
  const tags = [...new Set(sh.tags.filter(id => !generic.has(id)
    || !parsed.tags.some(tag => catOf(tag) === catOf(id))).concat(parsed.tags))];
  if (sh.sel.length || tags.length || memo.trim() || (sh.seq && sh.seq.length)) {
    pushUndo(null, true);
    const note = {
      id: uid(), songId: s.id,
      lineIdx: sh.range && sh.rangeLine != null ? sh.rangeLine : sh.lineIdx,
      memberIds: sh.assignment && sh.sel.length === sh.assignment.length && sh.sel.every(id=>sh.assignment.includes(id))
        ? partsOf(s, sh.lineIdx).slice() : sh.sel, tags,
      memo: memo.trim(), pitch: sh.seq && sh.seq.length ? sh.seq.join("-") : null,
      lineEnd: sh.range ? null : (sh.lineEnd || null),   // 文字を選んだ時はその行だけ
      from: sh.range ? sh.range[0] : null, to: sh.range ? sh.range[1] : null,
      at: recAt(),
      tk: takeCtx() || undefined,
      showId: S.showId, ts: Date.now(),
    };
    S.notes.push(note);
    save();
    schedulePush();
  }
  render();
}

// 今のセットリストをそのまま新しい公演に引き継ぐ
function dupShow(fromId) {
  if (VIEW()) return;
  const sw = S.shows.find((x) => x.id === fromId);
  const base = sw ? sw.name : "公演";
  const m = base.match(/^(.*?)(\d+)回目$/);
  const suggest = m ? `${m[1]}${Number(m[2]) + 1}回目` : `${base} 2回目`;
  const nm = prompt("新しい公演名", suggest);
  if (nm == null || !nm.trim()) return;
  const nid = uid();
  S.shows.push({ id: nid, name: nm.trim(), ts: Date.now(), from: fromId, folder: folderOf(sw),
    groupId: autoShowGroupId(sw), deliveryGroupId: sw && sw.deliveryGroupId || undefined, deliveryMode: sw && sw.deliveryMode || undefined,
    nopub: sw && sw.nopub ? 1 : undefined });
  const dest=S.shows.find(row=>row.id===nid);
  if(sw?.nopub===true&&S.groups.some(g=>g.id===dest.groupId&&g.name==='ハロコン'))dest.nopub=true;
  // テイクは引き継がない。リハでテイクが増えていても、本番は曲ごとに1本から始める。
  // 同じ曲に複数テイクがあれば、いちばん新しいテイク（歌割の直しが入っている方）を元にする。
  const src = S.songs.filter((x) => x.showId === fromId);
  const picked = src.filter((x) => !src.some((y) => y !== x && y.title === x.title && y.groupId === x.groupId
    && (Number(y.take || 1) > Number(x.take || 1) || (Number(y.take || 1) === Number(x.take || 1) && src.indexOf(y) > src.indexOf(x)))));
  picked.forEach((x) => {
    // 名簿・ブロック（A/B）・取り込み日まで引き継ぐ。
    // ここが抜けていると、複製した公演でブロックの行の担当が空になり、
    // 欠席の代役も組めず、いつ取り込んだ歌割かも分からなくなる。
    const blocks = {};
    Object.keys(x.blocks || {}).forEach((b) => { blocks[b] = (x.blocks[b] || []).slice(); });
    const added={
      id: uid(), showId: nid, groupId: x.groupId, deliveryGroupId: x.deliveryGroupId, title: x.title, credit: x.credit,
      lines: x.lines.map((l) => Object.assign({}, l, { parts: (l.parts || []).slice() })),
      roster: (x.roster || []).slice(), blocks,
      blockCells: x.blockCells, blockRows: x.blockRows, sheetName: x.sheetName,
      micSheet: x.micSheet, micMap: x.micMap,
      xls: x.xls, xlsAt: x.xlsAt, xlsSourceId: x.xlsSourceId || x.id,
      take: 1, sig: x.sig, cols: x.cols,
      impAt: impOf(x),
    };
    if(typeof newConcertSong==='function'&&x.deliveryGroupId!==''&&editableLiveDeliverySong(x,sw)&&
      (!x.deliveryGroupId||x.memberDeliveryOverride===true&&typeof PrivatePreparation!=='undefined'&&
        PrivatePreparation.concertDestination?.(S,x.credit)===x.deliveryGroupId)) newConcertSong(added,dest);
    S.songs.push(added);
  });
  selectShow(nid); U.picker = false;
  autoSubs();
  save(); schedulePush(); render();
}

// なぞっただけで残す印。中身は空で、色と場所だけ。
// 同じところをもう一度なぞれば消える（中身のある指摘は消さない）。
function quickMark(lineIdx, range) {
  const s = song(); if (!s) return;
  const a = range ? range[0] : null, b = range ? range[1] : null;
  const plain = (n) => !n.tags.length && !String(n.memo || "").trim() && !n.pitch && !n.hand;
  const same = NOTES().filter((n) => n.songId === s.id && n.showId === S.showId
    && n.lineIdx === lineIdx && inTake(n) && plain(n)
    && (a == null ? n.from == null : (n.from != null && n.from <= b && n.to >= a)));
  pushUndo(null, true);
  if (same.length) {
    const ids = same.map((n) => n.id);
    S.notes = S.notes.filter((n) => !ids.includes(n.id));
  } else {
    S.notes.push({
      id: uid(), songId: s.id, lineIdx,
      memberIds: partsOf(s, lineIdx).slice(), tags: [], memo: "", pitch: null,
      lineEnd: null, from: a, to: b,
      at: recAt(), tk: takeCtx() || undefined,
      showId: S.showId, ts: Date.now(),
    });
  }
  save(); schedulePush(); render();
}

function openSheet(lineIdx, range, lineEnd, point) {
  if (VIEW()) return;
  // Lyrics opened from 欠席対応 are an assignment-editing context. Reuse the
  // same line/block editor as the performer-name control, without creating a note.
  if (!S.recMode && U.view === "live" && U.absenceReturn && U.absenceReturn.showId === S.showId) {
    openAssignmentForLine(lineIdx); return;
  }
  const s = song(); if (!s) return;
  const l = s.lines[lineIdx];
  // 誰が歌う行かは歌割から自明なので、その行の担当をそのまま記録に入れる
  U.sheet = { lineIdx, lineEnd: (lineEnd != null && lineEnd > lineIdx) ? lineEnd : null,
    range: range || null, anchor: null, point:point || null, quick:true, tags: [], memo: "", seq: [], rec: false,
    sel: partsOf(s, lineIdx).slice(), assignment: partsOf(s, lineIdx).slice() };
  renderSheet();
}

// 最初の操作で音の準備をしておく（iOSは操作なしでは音を出せない）

/* ---- 公演をつまんでフォルダにまとめる ---- */
let sdrag = null;
const clearDrop = () => app.querySelectorAll("[data-drop],[data-folder-drop]").forEach((x) => { x.style.boxShadow = ""; });
function dragTarget(element, from) {
  const selector = from.startsWith("performance-folder:") ? '[data-folder-drop^="pf:"]'
    : from.startsWith("rec-date:") ? '[data-drop^="rd:"]' : '[data-drop]';
  return element?.closest?.(selector) || null;
}
function cancelListDrag() {
  const d = sdrag; sdrag = null;
  clearDrop();
  if (d?.el) d.el.style.opacity = "";
  if (d?.handle.hasPointerCapture?.(d.pointerId)) d.handle.releasePointerCapture(d.pointerId);
  return d;
}

// A drag handle is not the folder's disclosure control, including a simple tap.
document.addEventListener("click", e => {
  if (e.target.closest?.("[data-drag]")) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);

document.addEventListener("pointerdown", (e) => {
  const g = e.target.closest && e.target.closest("[data-drag]");
  if (!g || e.button !== 0 || e.isPrimary === false || VIEW() || preview || !recordingInboxCanWrite()) return;
  e.preventDefault();
  cancelListDrag();
  sdrag = { id: g.dataset.drag, y: e.clientY, moved: false, el: dragTarget(g, g.dataset.drag), handle:g, pointerId:e.pointerId,
    scope:U.showFilter || "", artist:U.recArtistFilter || "", rec:!!S.recMode, showId:S.showId };
  g.setPointerCapture?.(e.pointerId);
  if (sdrag.el) sdrag.el.style.opacity = "0.5";
}, { passive: false });

document.addEventListener("pointermove", (e) => {
  if (!sdrag || e.pointerId !== sdrag.pointerId) return;
  e.preventDefault();
  if (Math.abs(e.clientY - sdrag.y) > 5) sdrag.moved = true;
  clearDrop();
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const tgt = dragTarget(el, sdrag.id);
  if (tgt && tgt !== sdrag.el) tgt.style.boxShadow = "inset 0 0 0 2px var(--accent)";
}, { passive: false });

document.addEventListener("pointerup", (e) => {
  if (!sdrag || e.pointerId !== sdrag.pointerId) return;
  const d = cancelListDrag();
  if (!d) return;
  if (!d.moved || !d.handle.isConnected || d.scope !== (U.showFilter || "") || d.artist !== (U.recArtistFilter || "")
    || d.rec !== !!S.recMode || d.showId !== S.showId || VIEW() || preview || !recordingInboxCanWrite()) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const tgt = dragTarget(el, d.id);
  if (!tgt || tgt === d.el) return;
  onDrop(d.id, d.id.startsWith("performance-folder:") ? tgt.dataset.folderDrop : tgt.dataset.drop);
});
document.addEventListener("pointercancel", e => { if (sdrag?.pointerId === e.pointerId) cancelListDrag(); });
document.addEventListener("lostpointercapture", e => { if (sdrag?.pointerId === e.pointerId) cancelListDrag(); });
window.addEventListener("blur", cancelListDrag);

function onDrop(from, target) {
  if (!from || !target) return;
  if (from.startsWith("performance-folder:") && target.startsWith("pf:"))
    return changePerformanceFolderOrder("move", from.slice(19), target.slice(3));
  if (from.startsWith("rec-date:") && target.startsWith("rd:"))
    return moveRecordingDateFolder(from.slice(9), target.slice(3));
  if (from.startsWith("rec:") && target.startsWith("rd:"))
    return dropRecordingSongToFolder(from.slice(4), target.slice(3));
  if (from.slice(0, 4) === "rec:" && target.slice(0, 2) === "r:") {
    const id=from.slice(4), toId=target.slice(2), visible=recordingSelectionSongs();
    const source=visible.find(song=>song.id===id), destination=visible.find(song=>song.id===toId);
    if (!source || !destination || S.rsongs.filter(song=>song.id===toId).length!==1) return false;
    const folder=recordingFolderKey(destination);
    if (recordingFolderKey(source)!==folder) return dropRecordingSongToFolder(id,folder);
    return moveRecordingSong(id,toId);
  }
  if (from.slice(0, 4) === "sec:" && target.slice(0, 3) === "sc:") {
    const so = recSong(); if (!so) return;
    const ord = sectionOrder().slice();
    const a = ord.indexOf(from.slice(4)), b = ord.indexOf(target.slice(3));
    if (a < 0 || b < 0 || a === b) return;
    pushUndo();
    ord.splice(b, 0, ord.splice(a, 1)[0]);
    so.secOrder = ord;
    save(); render();
    return;
  }
  if (from.slice(0, 5) === "plan:" && target.slice(0, 2) === "p:") {
    const a = S.plan.slots.findIndex((x) => x.id === from.slice(5));
    const b = S.plan.slots.findIndex((x) => x.id === target.slice(2));
    if (a < 0 || b < 0 || a === b) return;
    pushUndo();
    /* 時刻はその場所に残す。人だけが入れ替わる。
       入れ替えた先の時刻でその人が録ることになる。 */
    const ats = S.plan.slots.map((x) => ({ at: x.at, day: x.day }));
    S.plan.slots.splice(b, 0, S.plan.slots.splice(a, 1)[0]);
    S.plan.slots.forEach((x, i) => {
      if (ats[i]) { x.at = ats[i].at; x.day = ats[i].day; }
    });
    save(); render();
    return;
  }
  if (from.slice(0, 4) === "rec:" && target.slice(0, 3) === "rf:") {
    // レコーディングの曲をフォルダに入れる
    const so = S.rsongs.find((x) => x.id === from.slice(4));
    if (so) { pushUndo(); so.folder = target.slice(3); save(); render(); }
    return;
  }
  if (from.slice(0, 5) === "song:" && target.slice(0, 2) === "g:") return moveSong(from.slice(5), target.slice(2));
  if (from.slice(0, 5) === "show:") return dropShow(from.slice(5), target);
}
// 曲を別の曲の位置へ移す
async function moveSong(id, toId) {
  if (id === toId || VIEW() || preview || S.recMode || !recordingInboxCanWrite()) return false;
  const cur = SONGS();
  const a = cur.findIndex((x) => x.id === id), b = cur.findIndex((x) => x.id === toId);
  if (a < 0 || b < 0 || cur.some(song => S.songs.filter(item => item.id === song.id).length !== 1)) return false;
  const before = JSON.stringify(S), showId = S.showId, scope = U.showFilter || "";
  if (!await automaticBackupBeforeEdit("song-order")) return false;
  if (before !== JSON.stringify(S) || showId !== S.showId || scope !== (U.showFilter || "")
    || VIEW() || preview || S.recMode || !recordingInboxCanWrite()) return false;
  const current = SONGS(), order = current.slice(), selectedId = current[U.songIdx]?.id;
  const slots = current.map((x) => S.songs.indexOf(x)).sort((p, q) => p - q);
  order.splice(b, 0, order.splice(a, 1)[0]);
  pushUndo(null, true, true);
  slots.forEach((pos, i) => { S.songs[pos] = order[i]; });
  if (selectedId) U.songIdx = order.findIndex(x => x.id === selectedId);
  save(); schedulePush(); render(); return true;
}

function dropShow(id, target) {
  const sw = S.shows.find((x) => x.id === id);
  if (!sw || !target) return;
  if (target.slice(0, 2) === "f:") {
    sw.folder = target.slice(2);
  } else if (target.slice(0, 2) === "s:") {
    const other = S.shows.find((x) => x.id === target.slice(2));
    if (!other || other.id === sw.id) return;
    if (other.folder) sw.folder = other.folder;
    else {
      // フォルダの無い公演に重ねたら、その場で新しいフォルダを作って両方を入れる
      const base = other.name.replace(/\s*(昼|夜|\d+回目|\d+日目).*$/, "").trim();
      const nm = prompt("新しいフォルダの名前", base || "新しいフォルダ");
      if (nm == null || !nm.trim()) return;
      other.folder = nm.trim();
      sw.folder = nm.trim();
    }
  }
  save(); render();
}

/* ---- 一番下まで来たら、引き上げてテイクを増やす ---- */
let pull = null;
const PULLMAX = 90;
function setPull(v) {
  const f = document.getElementById("pullfill");
  const tx = document.getElementById("pulltx");
  if (!f) return;
  const r = Math.max(0, Math.min(1, v / PULLMAX));
  f.style.width = (r * 100) + "%";
  if (tx) {
    tx.style.color = r >= 1 ? "var(--accent)" : "var(--dim)";
    tx.textContent = r >= 1 ? `離すと テイク${nextTake(song())} を作ります` : `引き上げて テイク${nextTake(song())} を作る`;
  }
}
document.addEventListener("pointerdown", (e) => {
  if (U.draw || VIEW() || U.sheet || U.picker || U.overview) { pull = null; return; }
  const t = e.target.closest && e.target.closest("#pull");
  pull = t ? { y: e.clientY, d: 0 } : null;
});
document.addEventListener("pointermove", (e) => {
  if (!pull) return;
  pull.d = Math.max(0, pull.y - e.clientY);
  if (pull.d > 4) e.preventDefault();
  setPull(pull.d);
}, { passive: false });
document.addEventListener("pointerup", () => {
  const q = pull; pull = null;
  if (!q) return;
  setPull(0);
  if (q.d >= PULLMAX) { const so = song(); if (so) dupSong(so.id); }
});

/* ---- 手書き ---- */

const drawKey = () => {
  const so = song(); if (!so) return "";
  const t = takeCtx();
  return S.showId + "|" + so.id + (t ? "|" + t : "");
};
let inkPath = null;

function paintInk() {
  const cv = document.getElementById("ink");
  const sc = app.querySelector(".scroll");
  if (!cv || !sc) return;
  const strokes = S.draws[drawKey()] || [];
  if (!U.draw && !strokes.length) {
    cv.hidden = true;
    if (cv.width || cv.height) { cv.width = 0; cv.height = 0; }
    cv.style.width = "0px"; cv.style.height = "0px"; cv.style.top = "0px";
    return;
  }
  cv.hidden = false;
  const w = sc.clientWidth, hgt = sc.clientHeight, top = sc.scrollTop;
  cv.style.top = top + "px";
  if (cv.width !== w || cv.height !== hgt) { cv.width = w; cv.height = hgt; }
  cv.style.width = w + "px"; cv.style.height = hgt + "px";
  const g = cv.getContext("2d");
  if (!g) return;
  g.clearRect(0, 0, w, hgt);
  g.lineCap = "round"; g.lineJoin = "round";
  g.save(); g.translate(0, -top);
  strokes.forEach((st) => {
    if (!st?.p) return;
    g.strokeStyle = st.c; g.lineWidth = st.w;
    g.beginPath();
    for (let i = 0; i < st.p.length; i += 2) {
      const x = st.p[i] * w, y = st.p[i + 1];
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  });
  if (inkPath && inkPath !== "erasing" && inkPath.p.length >= 4) {
    g.strokeStyle = inkPath.c; g.lineWidth = inkPath.w;
    g.beginPath();
    for (let i = 0; i < inkPath.p.length; i += 2) {
      const x = inkPath.p[i] * w, y = inkPath.p[i + 1];
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  g.restore();
}

let inkFrame = 0;
function queueInkPaint() {
  if (inkFrame) return;
  inkFrame = requestAnimationFrame(() => { inkFrame = 0; paintInk(); });
}

function inkPos(e) {
  const sc = app.querySelector(".scroll");
  const r = sc.getBoundingClientRect();
  return [(e.clientX - r.left) / sc.clientWidth, e.clientY - r.top + sc.scrollTop];
}
function eraseAt(e) {
  const [nx, y] = inkPos(e);
  const sc = app.querySelector(".scroll");
  const x = nx * sc.clientWidth;
  const arr = S.draws[drawKey()] || [];
  const keep = arr.filter((st) => {
    for (let i = 0; i < st.p.length; i += 2) {
      const px = st.p[i] * sc.clientWidth, py = st.p[i + 1];
      if (Math.abs(px - x) < 16 && Math.abs(py - y) < 16) return false;
    }
    return true;
  });
  if (keep.length !== arr.length) { S.draws[drawKey()] = keep; save(); paintInk(); }
}

// 指の数を数える。2本になったら書くのをやめて、画面を動かす。
const inkPts = new Map();
document.addEventListener("pointerdown", (e) => {
  if (!U.draw || VIEW()) return;
  const cv = e.target.closest && e.target.closest("#ink");
  if (!cv) return;
  e.preventDefault();
  inkPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (inkPts.size >= 2) { inkPath = null; paintInk(); return; }   // 2本目が触れたら、書きかけの線は捨てる
  if (U.erase) { eraseAt(e); inkPath = "erasing"; return; }
  inkPath = { c: "#FF5C42", w: 3, p: inkPos(e) };
  if (S.recMode && !recordingLegacyLyricInk(song())) inkPath.recNumberedLyrics = 1;
}, { passive: false });

document.addEventListener("pointermove", (e) => {
  if (!U.draw) return;
  // 2本指のときは自分で画面を動かす
  if (inkPts.size >= 2 && inkPts.has(e.pointerId)) {
    e.preventDefault();
    const prev = inkPts.get(e.pointerId);
    const dy = e.clientY - prev.y;
    inkPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const sc = app.querySelector(".scroll");
    if (sc) sc.scrollTop -= dy / inkPts.size;
    return;
  }
  if (!inkPath) return;
  e.preventDefault();
  if (inkPath === "erasing") { eraseAt(e); return; }
  const q = inkPos(e);
  const n = inkPath.p.length;
  if (n < 2 || Math.abs(q[1] - inkPath.p[n - 1]) > 1.2 || Math.abs(q[0] - inkPath.p[n - 2]) > 0.002) {
    inkPath.p.push(Math.round(q[0] * 10000) / 10000, Math.round(q[1]));
    queueInkPaint();
  }
}, { passive: false });

document.addEventListener("pointerup", (e) => {
  inkPts.delete(e.pointerId);
  if (!U.draw || !inkPath) return;
  if (inkPath !== "erasing" && inkPath.p.length >= 4) {
    const k = drawKey();
    (S.draws[k] = S.draws[k] || []).push(inkPath);
    save();
  }
  inkPath = null;
  paintInk();
});
document.addEventListener("pointercancel", (e) => { inkPts.delete(e.pointerId); inkPath = null; });

/* ---- シートの歌詞をなぞって選ぶ ---- */
let rgDrag = null;

// 指の位置から、その行の何文字目かを求める（普段の歌詞画面と同じ考え方）
function charAtR(row, x, y) {
  const sp = row.querySelectorAll("[data-r]");
  if (!sp.length) return null;
  let best = null, bestD = Infinity;
  for (const el of sp) {
    const r = el.getBoundingClientRect();
    const dy = y < r.top ? r.top - y : (y > r.bottom ? y - r.bottom : 0);
    const dx = x < r.left ? r.left - x : (x > r.right ? x - r.right : 0);
    const d = dy * 1000 + dx;
    if (d < bestD) { bestD = d; best = Number(el.dataset.r); }
  }
  return best;
}
function paintRange() {
  if (!overlay || !U.sheet) return;
  const sh = U.sheet;
  overlay.querySelectorAll("[data-r]").forEach((el) => {
    const li = Number(el.parentNode && el.parentNode.dataset ? el.parentNode.dataset.rl : sh.lineIdx);
    const ci = Number(el.dataset.r);
    const on = sh.range && li === sh.rangeLine && ci >= sh.range[0] && ci <= sh.range[1];
    el.style.background = on ? "color-mix(in srgb,var(--accent) 30%,transparent)" : "";
    el.style.borderBottomColor = on ? "var(--bad)" : "";
  });
}
document.addEventListener("pointerdown", (e) => {
  if (!U.sheet) return;
  const row = e.target.closest && e.target.closest(".rgtx");
  if (!row) return;
  const li = Number(row.dataset.rl);
  const c = charAtR(row, e.clientX, e.clientY);
  if (c == null) return;
  rgDrag = { row, li, c0: c };
  U.sheet.rangeLine = li;
  U.sheet.range = [c, c];
  U.sheet.anchor = null;
  paintRange();
  e.preventDefault();
}, { passive: false });
document.addEventListener("pointermove", (e) => {
  if (!rgDrag) return;
  const c = charAtR(rgDrag.row, e.clientX, e.clientY);
  if (c == null) return;
  U.sheet.range = [Math.min(rgDrag.c0, c), Math.max(rgDrag.c0, c)];
  paintRange();
  e.preventDefault();
}, { passive: false });
document.addEventListener("pointerup", () => {
  if (!rgDrag) return;
  rgDrag = null;
  commitFields();
  renderSheet();
});
document.addEventListener("pointercancel", () => { rgDrag = null; });

/* ---- なぞって範囲指定 ---- */
let org = null, dragOn = false;
let noteClickUntil = 0;
// Ignore only the synthetic click from the gesture that opened the menu.
// A fresh touch or mouse press can immediately select one of the four buttons.
document.addEventListener("pointerdown", () => { noteClickUntil = 0; }, true);
document.addEventListener("click", e => {
  if (e.isTrusted && e.detail !== 0 && Date.now() < noteClickUntil) {
    noteClickUntil = 0; e.preventDefault(); e.stopImmediatePropagation();
  }
}, true);

// 指の位置から、その行の何文字目かを求める。
// 文字の上を外れても（バッジの上、行の外、折り返しの先でも）必ず一番近い文字を返す。
function charAtX(row, x, y) {
  const sp = row.querySelectorAll("[data-c]");
  if (!sp.length) return null;
  let best = null, bestD = Infinity;
  for (const el of sp) {
    const r = el.getBoundingClientRect();
    const dy = y < r.top ? r.top - y : (y > r.bottom ? y - r.bottom : 0);
    const dx = x < r.left ? r.left - x : (x > r.right ? x - r.right : 0);
    const d = dy * 1000 + dx; // まず同じ段、その中で横に一番近い文字
    if (d < bestD) { bestD = d; best = Number(el.dataset.c); }
  }
  return best;
}

document.addEventListener("pointerdown", (e) => {
  if (U.draw || VIEW() || e.isPrimary === false || e.button !== 0) { org = null; return; }
  const t = e.target.closest && e.target.closest(".txt");
  if (!t || U.sheet || U.menu || U.picker || U.overview) { org = null; return; }
  if (e.target.closest("[data-act]")) { org = null; return; }
  const row = t;
  org = { pointerId:e.pointerId, songId:song()?.id, l: Number(row.dataset.l), row, x: e.clientX, y: e.clientY, c: null, end: null };
  org.c = charAtX(row, e.clientX, e.clientY);
  dragOn = false;
});

function openAssignmentForLine(i, expected) {
  const so = song();
  if (VIEW() || preview || S.recMode || !recordingInboxCanWrite() || !so || !Number.isSafeInteger(i)
    || expected && (expected.songId !== so.id || expected.showId !== S.showId)) return false;
  const line = so.lines[i];
  if (!line || typeof AbsenceChanges!=='undefined' && AbsenceChanges.heading(line) || !(line.parts || []).length && !(line.labelRaw || line.label)) return false;
  const block = blockOf(so,i);
  U.sheet = null;
  U.menu = block ? {kind:"block",id:so.id,b:block} : {kind:"assign",id:so.id,i,idx:runAt(so,i)};
  renderSheet();return true;
}

/* Short taps add feedback; a stable long press edits the displayed assignment. */
(function () {
  let press = null, suppress = false;
  const target = node => node?.closest?.('[data-hold="assignline"]');
  const clear = () => { if (press) clearTimeout(press.timer);press = null; };
  document.addEventListener("pointerdown", event => {
    clear();suppress = false;
    const el = target(event.target);
    if (!el || event.button !== 0 || event.isPrimary === false || VIEW() || preview || S.recMode) return;
    const current = {el,id:event.pointerId,x:event.clientX,y:event.clientY,songId:song()?.id,showId:S.showId};
    press = current;
    current.timer = setTimeout(() => {
      if (press !== current || !el.isConnected || U.menu || U.sheet) return;
      if (openAssignmentForLine(Number(el.dataset.i),current)) suppress = true;
    },500);
  },true);
  document.addEventListener("pointermove", event => {
    if (press && event.pointerId === press.id && Math.hypot(event.clientX - press.x,event.clientY - press.y) > 10) clear();
  },true);
  document.addEventListener("pointerup", event => {
    if (!press || event.pointerId !== press.id) return;
    clear();
    if (suppress) { event.preventDefault();event.stopImmediatePropagation(); }
  },true);
  document.addEventListener("pointercancel", () => { clear();suppress = false; },true);
  document.addEventListener("contextmenu", event => { if (target(event.target)) event.preventDefault(); },true);
  document.addEventListener("click", event => {
    if (!suppress || !event.isTrusted) return;
    suppress = false;event.preventDefault();event.stopImmediatePropagation();
  },true);
})();

let holdTimer = null;
const clearHold = () => { clearTimeout(holdTimer); holdTimer = null; };
// なぞったまま指を止めたら、これまでどおりの指摘画面を出す
function armHold() {
  if (!S.recMode) return;
  clearHold();
  holdTimer = setTimeout(() => {
    const o = org;
    if (!o || !dragOn) return;
    const a = o.c == null ? 0 : o.c;
    const b = o.end == null ? a : o.end;
    org = null; dragOn = false;
    clearHl();
    openSheet(o.l, [Math.min(a, b), Math.max(a, b)], null, o.point || {x:o.x, y:o.y});
  }, 500);
}

document.addEventListener("pointermove", (e) => {
  if (!org || e.pointerId !== org.pointerId) return;
  if (!org.row.isConnected || U.sheet || U.menu) { org = null; dragOn = false; clearHold(); clearHl(); return; }
  const dx = e.clientX - org.x, dy = e.clientY - org.y;
  if (!dragOn) {
    if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { org = null; clearHl(); clearHold(); return; }
    if (Math.abs(dx) < 8) return;
    dragOn = true;
    if (org.c == null) org.c = 0;
  }
  e.preventDefault();
  org.point = {x:e.clientX, y:e.clientY};
  const c = charAtX(org.row, e.clientX, e.clientY);
  if (c != null && c !== org.end) { org.end = c; highlight(org.l, org.c, c); armHold(); }
}, { passive: false });

document.addEventListener("pointerup", (e) => {
  if (org && e.pointerId !== org.pointerId) return;
  const o = org; org = null;
  clearHold();
  if (!o || !o.row.isConnected || o.songId !== song()?.id || U.sheet || U.menu) { dragOn = false; clearHl(); return; }
  if (dragOn) {
    const a = o.c == null ? 0 : o.c;
    const b = o.end == null ? a : o.end;
    // レコーディング中は、なぞったら印だけ。指を止めれば指摘画面が出る（上の armHold）。
    if (S.recMode) quickMark(o.l, [Math.min(a, b), Math.max(a, b)]);
    else openSheet(o.l, [Math.min(a, b), Math.max(a, b)], null, {x:e.clientX, y:e.clientY});
  } else {
    openSheet(o.l, null, null, {x:e.clientX, y:e.clientY});
  }
  // メニューが指先に現れても、今離した指のクリックでは選ばない。
  if (U.sheet || U.menu) noteClickUntil = Date.now() + 500;
  dragOn = false; clearHl();
});

let highlightedChars = [];
function highlight(l, a, b) {
  clearHl();
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const row = app.querySelector(`.txt[data-l="${l}"]`);
  if (!row) return;
  row.querySelectorAll("[data-c]").forEach((sp) => {
    const i = Number(sp.dataset.c);
    if (i < lo || i > hi) return;
    highlightedChars.push([sp, sp.style.background]);
    sp.style.background = "color-mix(in srgb,var(--accent) 34%,transparent)";
  });
}
function clearHl() {
  highlightedChars.forEach(([sp, background]) => { sp.style.background = background; });
  highlightedChars = [];
}
function cancelLyricTouch() { org = null; dragOn = false; clearHold(); clearHl(); }
document.addEventListener("pointercancel", cancelLyricTouch, true);
window.addEventListener("blur", cancelLyricTouch);

/* ---------------- files ---------------- */
// 歌割だけを新しいファイルに入れ替える。曲のidは変えないので、
// 指摘・総括・手書き・録音・代役・既読の紐付けがそのまま残る。
// 行の対応は歌詞の文字で取る（歌割が変わっても歌詞は同じことがほとんど）。
const normT = (t) => String(t || "").replace(/[\s　、。！？!?,.・：:／/「」『』”"]/g, "");
const aliveLine = (l) => !!(l && !l.gap && l.t);
// 片方がもう片方を丸ごと含んでいるか（煽りから担当名が外れた時など）。
// どのくらい重なっているかを 0〜1 で返す。
function overlapRate(a, b) {
  if (!a || !b) return 0;
  const [sh, lo] = a.length <= b.length ? [a, b] : [b, a];
  if (sh.length < 4 || lo.indexOf(sh) < 0) return 0;
  return sh.length / lo.length;
}
function lineMap(oldLines, newLines) {
  const map = new Map();
  const used = new Set();
  // 1. 完全一致
  oldLines.forEach((l, i) => {
    if (!aliveLine(l)) return;
    const j = newLines.findIndex((x, k) => aliveLine(x) && x.t === l.t && !used.has(k));
    if (j >= 0) { used.add(j); map.set(i, j); }
  });
  // 2. 記号や空白の違いを無視して合わせる
  oldLines.forEach((l, i) => {
    if (!aliveLine(l) || map.has(i)) return;
    const a = normT(l.t); if (!a) return;
    const j = newLines.findIndex((x, k) => aliveLine(x) && !used.has(k) && normT(x.t) === a);
    if (j >= 0) { used.add(j); map.set(i, j); }
  });
  // 3. 片方がもう片方を含む（頭の担当名が外れた等）。いちばん重なるものを選ぶ。
  oldLines.forEach((l, i) => {
    if (!aliveLine(l) || map.has(i)) return;
    const a = normT(l.t); if (!a) return;
    let best = -1, bv = 0.6;
    newLines.forEach((x, k) => {
      if (!aliveLine(x) || used.has(k)) return;
      const v = overlapRate(a, normT(x.t));
      if (v > bv) { bv = v; best = k; }
    });
    if (best >= 0) { used.add(best); map.set(i, best); }
  });
  return map;
}

async function swapSong(songId, file) {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  const so = S.songs.find((x) => x.id === songId);
  if (!so || VIEW()) return;
  if (!await automaticBackupBeforeEdit('lyric-replacement')) return false;
  const swapState = S, swapRaw = JSON.stringify(S);
  const swapDraft = () => JSON.stringify([U.view,U.songIdx,U.showFilter,U.sheet || null,U.wordEdit || null]);
  const swapDraftRaw = swapDraft();
  const swapUnchanged = () => S === swapState && JSON.stringify(S) === swapRaw && swapDraft() === swapDraftRaw && !typingNow() && S.songs.includes(so) && !VIEW() && !preview && recordingInboxCanWrite();
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  let buf = null, parsed = null;
  U.busy = `${file.name} を読んでいます…`; render();
  try {
    if (ext === "pdf") parsed = await parsePDF(file);
    else if (["doc","docx","docm"].includes(ext)) parsed = await parseWordSong(file);
    else { buf = await file.arrayBuffer(); parsed = await parseXLSX(file, buf); }
  } catch (err) {
    U.busy = ""; render();
    alert("読み込めませんでした。\n" + ((err && err.message) || ""));
    return;
  }
  if (!swapUnchanged()) { U.busy = ""; render(); alert("読み込み中に記録が変わりました。差し替えは行っていません。"); return false; }
  const pendingMembers = [];
  const ns = buildSong(parsed,{addMember:name => {
    let found = S.members.find(m => m.name === name) || pendingMembers.find(m => m.name === name);
    if (!found) { found = {id:uid(),name}; pendingMembers.push(found); }
    return found;
  }});
  U.busy = ""; render();

  const map = lineMap(so.lines, ns.lines);
  const mine = S.notes.filter((n) => n.songId === so.id);
  const lost = mine.filter((n) => !map.has(n.lineIdx)).length;
  const kept = mine.length - lost;
  const msg = `「${songName(so)}」の歌割を\n「${cleanName(file.name)}」に差し替えます。\n\n`
    + (mine.length
        ? `指摘 ${mine.length}件のうち ${kept}件 はそのまま移ります。`
          + (lost ? `\n残り ${lost}件 は歌詞が変わっていて行が合いません。近くの行に移します。` : "")
        : "この曲にはまだ指摘がありません。")
    + `\n\n総括・手書き・録音・代役・既読はそのまま残ります。`;
  if (!confirm(msg)) return;

  let excelSourceId = "";
  if (buf) {
    try { excelSourceId = await storeOriginalExcel(new Blob([buf])); }
    catch (error) { alert("元Excelを保存できなかったため、歌詞は差し替えていません。\n" + fileFailureReason(error)); return false; }
  }
  if (!swapUnchanged()) { alert("元Excelの保存中に記録が変わりました。原本を保管し、差し替えは止めました。"); return false; }
  pushUndo(so.id);
  S.members.push(...pendingMembers);
  // 指摘の行番号を付け替える
  const survivors = [...map.values()].sort((a, b) => a - b);
  const nearest = (j) => {
    if (!survivors.length) return 0;
    return survivors.reduce((a, b) => (Math.abs(b - j) < Math.abs(a - j) ? b : a));
  };
  mine.forEach((n) => {
    if (map.has(n.lineIdx)) {
      const to = map.get(n.lineIdx);
      if (n.lineEnd != null) n.lineEnd = map.has(n.lineEnd) ? map.get(n.lineEnd) : to;
      n.lineIdx = to;
      return;
    }
    n.lineIdx = nearest(n.lineIdx);
    n.lineEnd = null;
    n.from = null; n.to = null;                    // 文字の位置はもう合わない
  });
  // 代役も行番号で持っているので付け替える
  [["subs"], ["subsMan"]].forEach(([name]) => {
    const k = subKey(so.id);
    const src = (S[name] || {})[k];
    if (!src) return;
    const dst = {};
    Object.keys(src).forEach((i) => { const j = map.get(Number(i)); if (j != null) dst[j] = src[i]; });
    S[name][k] = dst;
  });

  // 中身だけ入れ替える。id・公演・グループ・テイクは変えない。
  so.lines = ns.lines;
  so.blocks = ns.blocks;
  so.roster = ns.roster;
  so.credit = ns.credit;
  so.blockCells = ns.blockCells;
  so.blockRows = ns.blockRows;
  so.sheetName = ns.sheetName;
  so.micSheet = ns.micSheet; so.micMap = ns.micMap;
  so.cols = ns.cols;
  so.title = ns.title;
  so.sig = songSig(so);
  so.impAt = Date.now();
  if (excelSourceId) { so.xlsSourceId = excelSourceId; so.xls = 1; so.xlsAt = so.impAt; }
  else { delete so.xlsSourceId; delete so.xls; delete so.xlsAt; }
  delete XLOOK[so.id];
  autoSubs();
  save(); schedulePush(); render();
  alert(lost
    ? `差し替えました。\n${kept}件はそのまま、${lost}件は近くの行に移しました。\n取り消すには「取消」を押してください。`
    : `差し替えました。\n指摘 ${kept}件はそのまま残っています。`);
  } finally { recordingInboxRelease(); }
}

async function parseWordSong(file) {
  const so = await parseDocx(file);
  return {title:so.title,credit:so.credit,lines:so.lines.map(l => ["", l.gap ? "" : l.t])};
}

// 選択欄を画面の再描画で消さず、読み取りが終わるまで選択を保持する。
function songFileInput(swap = false) {
  const id = swap ? "swapfile" : "file";
  let el = document.getElementById(id);
  if (el) return el;
  el = document.createElement("input");
  el.type = "file"; el.id = id; el.multiple = !swap; el.hidden = true;
  el.accept = ".doc,.docx,.docm,.pdf,.xlsx,.xlsm,.xlsb,.xls,.csv" + (swap ? "" : ",.json")
    + ",application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.ms-excel.sheet.macroEnabled.12";
  document.body.appendChild(el);
  return el;
}

async function importSelection(input) {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  if (U.importing) return;
  const picked = Array.from(input.files || []);
  if (!picked.length) return;
  U.importing = true;
  const sid = U.swapId;
  try {
    if (input.id === "exceloriginalfile") { const target = U.excelAttachId, batch = U.excelAttachBatch; U.excelAttachId = ""; U.excelAttachBatch = false; if (target) { if (batch) await reattachOriginalExcelBatch(target,picked); else await reattachOriginalExcel(target,picked[0]); } }
    else if (input.id === "swapfile") { U.swapId = ""; if (sid) await swapSong(sid, picked[0]); }
    else if (input.id === "recfile") await loadRecDocs(picked);
    else await handleFiles(picked);
  } catch (e) {
    alert("読み込みを完了できませんでした。\n" + (e.message || e));
  } finally {
    input.value = ""; U.importing = false; U.busy = ""; render();
  }
  } finally { recordingInboxRelease(); }
}

function fileFailureReason(error) {
  const raw = String(error?.message || error || "原因を取得できませんでした");
  let reason = "";
  if (/password|encrypt|パスワード|暗号化/i.test(raw)) reason = "パスワード保護・暗号化されたファイルです。保護を解除したコピーを選んでください。";
  else if (error?.name === "QuotaExceededError") reason = "端末の保存容量が不足しています。空き容量を確保して再実行してください。";
  else if (/out of bounds|outside.*bounds|DataView|invalid.*(?:zip|signature)|unsupported.*(?:zip|file)|CFB|Bad compressed/i.test(raw)) reason = "ファイルの内部構造を読み取れませんでした。Excelで開いて .xlsx で保存し直してください。破損か形式の違いかは、このエラーだけでは特定できません。";
  else if (/failed to fetch|network|NotReadableError|download failed/i.test(raw) || error?.name === "NotReadableError") reason = "ファイルを取得できませんでした。通信・保存先へのアクセスを確認し、端末にダウンロードしてから再選択してください。";
  else if (/Cannot read|undefined|null|TypeError|ReferenceError/i.test(raw)) reason = "アプリがこのファイルのデータを処理できませんでした。原因の特定には元ファイルの確認が必要です。";
  return reason ? reason + "（詳細：" + raw + "）" : raw;
}
function showFileReport(title, succeeded, failed, warnings = [], missingExcelIds = []) {
  U.fileReport = {title, succeeded, failed, warnings, missingExcelIds};
  U.menu = {kind:"file-result"}; render();
}

function importTimeout(promise, ms, message) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  })]).finally(() => clearTimeout(timer));
}

// Keep the picker alive, but only buffer the current and next file. A settled
// promise retains its entire ArrayBuffer until the consumer drops it.
function captureImportFiles(files) {
  const sorted = Array.from(files).sort((a,b) => compareSongTitles(a.name, b.name));
  const read = async file => {
    try {
      const buffer = await file.arrayBuffer();
      if (!file.size || buffer.byteLength === file.size) return buffer;
    } catch (error) {
      // A transient read from a file provider can fail even though the
      // selected Blob is still accessible. Never retry denied access.
      if (error?.name !== "NotReadableError" || typeof FileReader === "undefined") throw error;
    }
    const partial = new Error("ファイルを最後まで取得できませんでした。ダウンロード完了後に再選択してください。");
    if (typeof FileReader === "undefined") throw partial;
    return new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onerror = reader.onabort = () => reject(reader.error || partial);
      reader.onload = () => !file.size || reader.result?.byteLength === file.size ? resolve(reader.result) : reject(partial);
      reader.readAsArrayBuffer(file);
    });
  };
  const start = file => {
    if (/\.(xlsx|xlsm|xlsb|xls|csv)$/i.test(file.name) && file.size > 16 * 1024 * 1024)
      return Promise.resolve({error:new Error("Excelが16MBを超えています。歌割シートだけを別のExcelに保存して選んでください。")});
    return importTimeout(read(file), 60000,
      "ファイルの取得が完了しませんでした。ファイルアプリでダウンロードしてから再選択してください。")
      .then(buffer => ({buffer}), error => ({error}));
  };
  const pending = sorted.slice(0,2).map(start);
  return sorted.map((file,index) => ({
    name:file.name,
    take() {
      if (index > 0 && index+1 < sorted.length) pending.push(start(sorted[index+1]));
      return pending.shift();
    }
  }));
}

// レコーディングの歌詞（Word / PDF）を読み込む
// どの画面からでも使えるよう、本体に1つだけ置いておく。
// 画面の中に書くと、その画面が出ていない時（レコーディング中など）に使えない。
function recordingLinesFromParsed(parsed) {
  let hint = null;
  return parsed.lines.map(r => {
    if (!r[1]) { hint = null;return {gap:true,t:""}; }
    if (r[0] !== "→") {
      hint = null;
      if (r[9] === "predicted") {
        const label = String(r[0]).normalize("NFKC").trim();
        if (/^[1-9]\d?(?:人)?$/.test(label)) hint = {type:"count",count:parseInt(label,10)};
        else if (/^[AB]$/.test(label)) hint = {type:"group",label};
        else if (label === "全") hint = {type:"all"};
      }
    }
    return {t:r[1],bars:4,...(r[0] === "→" ? {cont:true} : {}),...(r[8] === "cut" ? {cut:1} : {}),
      ...(hint ? {recAssignmentHint:{...hint},cell:r[2] || "",lcell:r[3] || ""} : {})};
  });
}
function recFileInput() {
  let el = document.getElementById("recfile");
  if (el && el.tagName === "INPUT") return el;
  el = document.createElement("input");
  el.type = "file";
  el.id = "recfile";
  el.multiple = true;
  el.accept = ".doc,.docx,.docm,.pdf,.xlsx,.xlsm,.xlsb,.xls,.csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf";
  el.style.display = "none";
  document.body.appendChild(el);
  return el;
}

async function loadRecDocs(picked) {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  let last = null;
  const list = captureImportFiles(picked), failed = [], succeeded = [], warnings = [];
  if (!await automaticBackupBeforeEdit('recording-lyric-import')) return false;
  ensurePersonalPrivateGroup();
  const targetGroupId = S.groups.find(g => String(g.name || '').normalize('NFKC').replace(/\s/g,'') === '配信しない')?.id;
  if (!targetGroupId) return false;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    U.busy = `${i + 1}/${list.length} ${item.name}`; render();
    await new Promise(resolve => setTimeout(resolve, 0));
    try {
      const result = await item.take();
      if (result.error) throw result.error;
      if (!result.buffer.byteLength) throw new Error("ファイルが空です。");
      const f = {name:item.name,arrayBuffer:async () => result.buffer};
      const ext = f.name.split(".").pop().toLowerCase();
      const parsed = ext === "pdf" ? await parsePDF(f) : ["xlsx","xlsm","xlsb","xls","csv"].includes(ext) ? await parseXLSX(f,result.buffer,{recording:true}) : null;
      const so = parsed ? {id:uid(),title:parsed.title,credit:parsed.credit,intro:8,
        lines:recordingLinesFromParsed(parsed),cols:1,colBreaks:[],at:Date.now()}
        : await parseDocx(f);
      if (!parsed && globalThis.crypto?.subtle) so.recordingSource = {parser:'utacheck-word-v1',sha256:await startupExcelDigest(new Uint8Array(result.buffer))};
      so.groupId = targetGroupId;
      if (U.recArtistFilter) so.recArtist = U.recArtistFilter;
      S.rsongs.push(so); S.rsongId = so.id; last = so; save(); succeeded.push(item.name);
      if (parsed?.sheetName) {
        try {
          so.xlsSourceId = await importTimeout(storeOriginalExcel(new Blob([result.buffer])),10000,"元Excelを保存できませんでした");
          so.xls = 1;so.sheetName = parsed.sheetName;so.xlsAt = Date.now();
        } catch (error) { warnings.push(item.name + "（元Excelの保存）\n歌詞と予想人数は読み込み済みです。" + fileFailureReason(error)); }
      }
    } catch (e) { failed.push(item.name + "（取り込み）\n" + fileFailureReason(e)); }
  }
  U.busy = "";
  if (last) {
    const k = SONGS().findIndex(x => x.id === last.id);
    if (k >= 0) U.songIdx = k;
    U.view = "live"; U.picker = false; U.overview = false;
  }
  save(); U.menu = null; render();
  if (list.length > 1 || failed.length || warnings.length) showFileReport("取り込み結果", succeeded, failed,warnings);
  } finally { recordingInboxRelease(); }
}

// Existing parsers are reused without buildSong/addMember or state mutation.
async function preparePrivateMaterialFile(file,binding,sourceRevision,expectedSourceSha) {
  if (typeof PrivateMaterialInput === 'undefined' || typeof PrivatePreparation === 'undefined') throw new Error('本人用入力の対応コードを読み込めません。');
  const parse=async input=>{
    const ext=input.name.split('.').pop().toLowerCase();
    if(ext==='pdf')return parsePDF(input);
    if(['doc','docx','docm'].includes(ext))return parseWordSong(input);
    if(['xlsx','xlsm','xlsb','xls','csv'].includes(ext))return parseXLSX(input,await input.arrayBuffer());
    throw new Error('Word / PDF / Excel の入力を選んでください。');
  };
  const result=await PrivateMaterialInput.prepare({current:S,file,binding,parse,digest:PrivatePreparation.digest,sourceRevision,expectedSourceSha});
  // Validate against the current canonical IDs before returning a candidate.
  PrivatePreparation.mergeMaterialUpdate(S,result.operation.packet);
  return result;
}

async function handleFiles(files) {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  if (U.showFilter && !showsFor().some(sw => sw.id === S.showId)) {
    alert("取り込み先の公演を選択してからファイルを選んでください。"); return;
  }
  const list = captureImportFiles(files), failed = [], archiveFailed = [], archives = [], copies = [], succeeded = [];
  if (!await automaticBackupBeforeEdit('lyric-import')) return false;
  const showId = S.showId;
  const groupId = showDeliveryGroupId(S.shows.find(sw => sw.id === showId)) || S.groupId;
  let imported = null, count = 0, routed = false;
  try {
    for (let k = 0; k < list.length; k++) {
      const item = list[k];
      U.busy = `${k + 1}/${list.length} ${item.name}`;
      // The progress layer lives outside the song list. Do not rebuild the
      // entire growing library between files.
      if (typeof OperationProgress !== "undefined") OperationProgress.sync(U.busy);
      else render();
      // 複数のExcelを連続解析しても、進捗を描画する時間を確保する。
      await new Promise(resolve => setTimeout(resolve, 0));
      try {
        const result = await item.take();
        if (result.error) throw result.error;
        const buf = result.buffer;
        if (!buf.byteLength) throw new Error("ファイルが空です。ダウンロードが完了しているか確認してください。");
        const f = {name:item.name,arrayBuffer:async () => buf};
        const ext = f.name.split(".").pop().toLowerCase();
        const add = parsed => {
          const so = Object.assign(buildSong(parsed), {groupId,showId,impAt:Date.now()});
          if(typeof newConcertSong==='function'&&newConcertSong(so,S.shows.find(sw=>sw.id===showId)))routed=true;
          S.songs.push(so); imported = so; count++;
          return so;
        };
        if (ext === "json") {
          const d = JSON.parse(new TextDecoder().decode(buf));
          (d.members || []).forEach(m => addMember(m.name));
          (d.songs || []).forEach(add);
        } else if (["pdf","doc","docx","docm"].includes(ext)) {
          add(await (ext === "pdf" ? parsePDF(f) : parseWordSong(f)));
        } else if (["xlsx","xlsm","xlsb","xls","csv"].includes(ext)) {
          const parsed = await parseXLSX(f, buf);
          const so = add(parsed);
          const prev = S.songs.find(x => x.id !== so.id && x.showId === showId
            && (x.title === so.title || sigOf(x) === sigOf(so)));
          if (prev && S.notes.some(n => n.songId === prev.id)) copies.push({prev,so});
          // 歌詞は先に保存。元Excelの保管待ちで、残りのファイルを止めない。
          if (archives.length >= 2) await archives.shift();
          archives.push(importTimeout(storeOriginalExcel(new Blob([buf])), 10000,
            "元Excelの保存を確認できませんでした")
            .then(sourceId => { so.xlsSourceId = sourceId; so.xls = 1; so.xlsAt = Date.now(); })
            .catch(error => archiveFailed.push(f.name + "（元Excelの保存）\n歌詞は読み込み済みです。元Excelの再添付で、この曲のまま出力を再開できます。\n" + fileFailureReason(error))));
        } else throw new Error("対応していないファイル形式です。");
        save(); succeeded.push(item.name);
      } catch (err) {
        failed.push(item.name + "（取り込み）\n" + fileFailureReason(err));
      }
    }
    await Promise.all(archives);
    // 再取り込みの確認は全ファイルの読み取り後にまとめる。
    if (copies.length && confirm(`${copies.length}曲に前の記録があります。新しい曲にも写しますか？\n\n` + copies.map(x => songName(x.prev)).join("\n") + "\n\n古い曲はそのまま残ります。")) {
      let lost = 0;
      copies.forEach(({prev,so}) => { lost += copyRecords(prev,so).lost || 0; });
      if (lost) alert(`${lost}件は歌詞が変わっていて写せませんでした。古い曲に残っています。`);
    }
    autoSubs();
    if (imported) {
      S.showId = showId; S.recMode = false;
      rememberViewSelection();
      sortSongsByTitle();
      U.songIdx = Math.max(0, SONGS().findIndex(s => s.id === imported.id));
      U.view = "live"; U.picker = false; U.overview = false;
    }
    save();
    if (imported && typeof saveNow === "function") {
      try {
        await importTimeout(saveNow(), 15000, "保存の確認に時間がかかっています。");
        if (saveErr) throw new Error("端末の空き容量を確認してください。");
        if(routed)schedulePush();
      } catch (error) {
        archiveFailed.push("歌割の保存を確認できません。再読み込みせず、この画面を開いたままにしてください。"+fileFailureReason(error));
      }
    }
  } finally {
    U.busy = ""; render();
  }
  if (list.length > 1 || failed.length || archiveFailed.length) {
    showFileReport(`${count}曲の取り込み結果`, succeeded, failed, archiveFailed);
  }
  } finally { recordingInboxRelease(); }
}



/* ---- 暗号化：合言葉を知っている人だけが読める ---- */
async function deriveKey(pass, salt) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 200000, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function sealJSON(obj, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt);
  const ct = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
  return { enc: 1, salt: b64e(salt), iv: b64e(iv), data: b64e(ct) };
}
async function openJSON(o, pass) {
  const key = await deriveKey(pass, b64d(o.salt));
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(o.iv) }, key, b64d(o.data));
  return JSON.parse(new TextDecoder().decode(new Uint8Array(pt)));
}
async function wrap(obj, g) {
  const k = g ? g.key : S.key;
  if (!k) return obj;
  if (!crypto || !crypto.subtle) throw new Error("暗号化はhttpsのページでしか使えません。");
  return sealJSON(obj, k);
}

/* ---- GitHub Gist：グループごとに配信する ---- */
function publicationData(gid, previous, isolatedLibraries = false, routedSongIds, allowedRecoverySong) {
  const g = group(gid);
  if (privateDeliveryGroup(g)) {
    const e = new Error('配信しないグループは送信できません。'); e.code = 'PRIVATE_PUBLICATION_BLOCKED'; throw e;
  }
  // On a reconnected destination, the live merge keeps remote-only shows from its fresh read.
  const unresolved = allowedRecoverySong ? [] : unresolvedPublicationShows(gid);
  if (unresolved.length && previous === undefined) {
    try { previous = JSON.parse(g.lastKey || "null"); } catch (_) { previous = null; }
  }
  if (unresolved.length && !previous && g.gistId) {
    const e = new Error("配信済みの公演を確認しています。"); e.code = "NEED_PREVIOUS_PUBLICATION"; throw e;
  }
  const shows = showsNewestFirst().filter(sw => !sw.hidden && !sw.archive && !sw.archived && sw.recoverySource !== "original-workbooks" && (!sw.nopub || sw.deliveryMode === "song"));
  const visibleIds = new Set(shows.map(sw => sw.id));
  const songs = S.songs.filter(so => visibleIds.has(so.showId) && songDeliveryGroupId(so) === g.id && (!allowedRecoverySong || allowedRecoverySong(so)));
  const withSongs = new Set(songs.map(so => so.showId));
  // 同じ歌詞を公演の数だけ送ると際限なく膨らむので、歌詞は1曲ぶんだけ持ち、
  // 各公演はそれを指す形にする。これで全公演をずっと残せる。
  const build = (showIds) => {
    if (routedSongIds) for (const song of songs) routedSongIds.push(song.id);
    const idx = new Map(songs.map((x, i) => [x.id, i]));
    const lib = [], libKey = new Map();
    const used = [];
    songs.forEach((x) => x.lines.forEach((l) => (l.parts || []).forEach((pid) => {
      const nm = (member(pid) || {}).name;
      if (nm && !used.includes(nm)) used.push(nm);
    })));
    // その曲に出てくる人だけを、その曲の名簿として送る
    const orderOf = (x) => {
      const o = [];
      const put = (id) => { const nm = (member(id) || {}).name; if (nm && !o.includes(nm)) o.push(nm); };
      Object.keys(x.blocks || {}).forEach((b) => (x.blocks[b] || []).forEach(put));
      (x.roster || []).forEach(put);
      return o;
    };
    const entry = (x) => {
      const lines = x.lines.map((l) => (l.gap ? ["", "", l.cell || "", l.lcell || "", "", "", "", ""]
        : [l.cont ? "→" : (l.raw != null ? l.raw : l.label), l.t, l.cell || "", l.lcell || "",
           (l.extra || []).length ? "ハモ " + (l.extra || []).map((m) => (member(m) || {}).name).filter(Boolean).join("・") : "",
           l.extraCell || "", l.labelRaw || l.raw || "", l.extraRaw || "", ...(l.cut ? ["cut"] : [])]));
      const sections = x.lines.flatMap((l, lineIdx) => typeof l.sec === "string" && l.sec.trim() ? [{lineIdx, name:l.sec.trim()}] : []);
      const lyricBreaks = x.lines.flatMap((l, lineIdx) => {
        const offsets = !l.gap && Array.isArray(l.lyricBreaks) ? lyricBreakOffsets(l) : [];
        return offsets.length ? [{lineIdx, offsets}] : [];
      });
      const displayCuts = x.lines.flatMap((l, lineIdx) => typeof l.sourceCut === "boolean" ? [{lineIdx, hidden:!!l.cut, sourceCut:l.sourceCut}] : []);
      const excel = {
        // Preserve an explicitly selected arrangement when this show is later shared.
        ...(x.useWorkbookArrangement === true || /^[a-f0-9]{64}$/.test(x.preparedOriginalSha256 || '') ? {useWorkbookArrangement:true} : {}),
        ...(x.sheetName ? {sheetName:x.sheetName} : {}),
        ...(x.micSheet ? {micSheet:x.micSheet} : {}),
        ...(x.micMap && Object.keys(x.micMap).length ? {micMap:x.micMap} : {}),
        ...(x.blockCells && Object.keys(x.blockCells).length ? {groupCells:x.blockCells} : {})
      };
      const key = (isolatedLibraries ? x.id + "\u0001" : "") + x.title + "\u0001" + JSON.stringify(lines) + "\u0001" + JSON.stringify(sections)
        + (Object.keys(excel).length ? "\u0001" + JSON.stringify(excel) : "")
        + (lyricBreaks.length ? "\u0001" + JSON.stringify(lyricBreaks) : "")
        + (displayCuts.length ? "\u0001" + JSON.stringify(displayCuts) : "");
      if (libKey.has(key)) return libKey.get(key);
      const gs = {};
      Object.keys(x.blocks || {}).forEach((b) => {
        gs[b] = (x.blocks[b] || []).map((mid) => (member(mid) || {}).name).filter(Boolean);
      });
      lib.push({ title: x.title, credit: x.credit, groups: gs, order: orderOf(x), lines, ...excel,
        ...(sections.length ? {sections} : {}),
        ...(lyricBreaks.length ? {lyricBreaks} : {}),
        ...(displayCuts.length ? {displayCuts} : {}),
        groupRows: (x.blockRows || []).map((br) => ({ b: br.b, ncell: br.ncell || "", lcell: br.lcell || "" })) });
      libKey.set(key, lib.length - 1);
      return lib.length - 1;
    };
    return {
      version: Date.now(), authorId: S.deviceId, src: g.src || "", groupName: g.name || "",
      members: used.map((n) => ({ name: n })),
      rosters: (S.rosters || {})[g.name] ? { [g.name]: S.rosters[g.name] } : {}, // 配信先の名簿だけ
      alert: (S.alertMsg && (!(S.alertMsg.to || []).length || S.alertMsg.to.includes(g.id)))
        ? S.alertMsg : null,                                      // ライブ中のお知らせ（相手を絞れる）
      groupOrder: g.name ? [g.name] : [],                        // 配信先だけ
      folderOrder: (S.folderOrder || []).filter(name => S.shows.some(sw => showIds.includes(sw.id) && sw.folder === name)),                 // 公演の箱の並び
      lib,
      songs: songs.map((x) => ({
        showId: x.showId, libIdx: entry(x), take: x.take || 1,
        fromIdx: x.from != null && idx.has(x.from) ? idx.get(x.from) : null,
      })),
      shows: S.shows.filter((x) => showIds.includes(x.id)).map((x) => Object.assign({}, x, {
        groupId: undefined, deliveryGroupId: undefined, deliveryMode: undefined, ...(x.nopub ? {nopub:undefined} : {}),
        absent: (x.absent || []).map((mid) => (member(mid) || {}).name).filter(Boolean),
      })),
      gsubs: (() => {
        const arr = [];
        showIds.forEach((sid) => {
          songs.forEach((x) => {
            if (x.showId !== sid) return;
            const m = S.gsubs[sid + "|" + x.id];
            if (!m) return;
            Object.keys(m).forEach((b) => {
              arr.push({ showId: sid, songIdx: idx.get(x.id), block: b,
                names: (m[b] || []).map((mid) => (member(mid) || {}).name).filter(Boolean),
                ...(assignmentIsAll(x,'blocks',b)?{all:true,confirmed:true}:{}),
                ...(typeof AbsenceChanges !== "undefined" && (AbsenceChanges.confirmed(S.assignmentEdits?.[sid+"|"+x.id]?.blocks?.[b],x.blocks?.[b],m[b]) || AbsenceChanges.activeAbsenceChange(x.blocks?.[b],m[b],absentIds(sid))) ? {confirmed:true} : {}) });
            });
          });
        });
        return arr;
      })(),
      subs: (() => {
        const arr = [];
        showIds.forEach((sid) => {
          songs.forEach((x) => {
            if (x.showId !== sid) return;
            const m = S.subs[sid + "|" + x.id];
            if (!m) return;
            Object.keys(m).forEach((li) => {
              if (typeof AbsenceChanges!=='undefined' && AbsenceChanges.heading(x.lines[li])) return;
              arr.push({ showId: sid, songIdx: idx.get(x.id), lineIdx: Number(li),
                names: (m[li] || []).map((mid) => (member(mid) || {}).name).filter(Boolean),
                ...(assignmentIsAll(x,'lines',li)?{all:true,confirmed:true}:{}),
                ...(typeof AbsenceChanges !== "undefined" && (AbsenceChanges.confirmed(S.assignmentEdits?.[sid+"|"+x.id]?.lines?.[li],x.lines[li]?.parts,m[li],x.lines[li]?.t) || AbsenceChanges.activeAbsenceChange(x.lines[li]?.parts,m[li],absentIds(sid))) ? {confirmed:true} : {}) });
            });
          });
        });
        return arr;
      })(),
      // Sort the recipient's copy only. No timestamps or private fields on the wire.
      notes: S.notes.filter((n) => idx.has(n.songId) && songs[idx.get(n.songId)].showId === n.showId)
        .sort((a,b) => (Number(a.ts)||0) - (Number(b.ts)||0)).map((n) => ({
        songIdx: idx.get(n.songId), lineIdx: n.lineIdx,
        memberNames: n.memberIds.map((mid) => (member(mid) || {}).name).filter(Boolean),
        tags: n.tags, memo: n.memo, ...(n.hand ? {hand:JSON.parse(JSON.stringify(n.hand))} : {}), pitch: n.pitch || null, lineEnd: n.lineEnd || null,
        from: n.from, to: n.to, showId: n.showId, at: n.at != null ? n.at : null,
      })),
      memos: Object.entries(S.memos || {}).map(([k, v]) => {
        const [sid, sgid] = k.split("|");
        return idx.has(sgid) && songs[idx.get(sgid)].showId === sid ? { showId: sid, songIdx: idx.get(sgid), text: v } : null;
      }).filter((x) => x && x.text),
    };
  };

  // この配信先へ許可された公演を全て保持する。サイズを理由に古い記録を捨てない。
  const ids = shows.filter(sw => withSongs.has(sw.id)).map(sw => sw.id);
  let d = build(ids);
  // メンバーが開いた時に最初に出す公演。
  // 公演の ts は「作った日時」なので、単に新しい順の先頭にすると
  // 古い公演を複製して作り直した時などに意図と違うものが出る。
  // こちらで今開いている公演をそのまま指定する。
  d.focusShow = ids.includes(S.showId) ? S.showId : (ids[0] || "");
  return unresolved.length && previous ? retainUnresolvedPublication(d, previous, unresolved, g) : d;
}

function unresolvedPublicationShows(gid) {
  return S.shows.filter(sw => !sw.hidden && !sw.nopub && sw.deliveryMode !== "song" && !showDeliveryGroupId(sw)
    && S.songs.some(so => so.showId === sw.id && (so.groupId === gid || so.deliveryGroupId === gid)));
}

// Keep only the previously published version of ambiguous shows, on the same destination.
// Remap every index so new shows can be published without erasing or rerouting old records.
function retainUnresolvedPublication(current, previous, unresolved, g) {
  if (!previous || previous.groupName !== g.name || !Array.isArray(previous.lib)
      || !Array.isArray(previous.shows) || !Array.isArray(previous.songs)) {
    throw new Error("配信済みデータのグループまたは形式を確認できません。既存データを保持して送信を止めました。");
  }
  if (unresolved.some(sw => S.songs.some(so => so.showId === sw.id && privateDeliveryGroup(S.groups.find(g => g.id === songDeliveryGroupId(so)))))) {
    throw new Error('非公開の曲を含む未設定公演の再配信は停止しました。');
  }
  const ids = new Set(unresolved.map(sw => sw.id));
  const kept = previous.shows.filter(sw => ids.has(sw.id));
  const keptIds = new Set(kept.map(sw => sw.id));
  const map = new Map(), oldSongs = [];
  previous.songs.forEach((so, i) => { if (keptIds.has(so.showId)) { map.set(i, current.songs.length + oldSongs.length); oldSongs.push([so, i]); } });
  for (const [so] of oldSongs) {
    const lyric = previous.lib[so.libIdx];
    if (!lyric || !Array.isArray(lyric.lines)) throw new Error("配信済みの歌詞が読み取れないため、既存データを保持して送信を止めました。");
    const libIdx = current.lib.length; current.lib.push(lyric);
    current.songs.push({...so, libIdx, fromIdx:map.has(so.fromIdx) ? map.get(so.fromIdx) : null});
  }
  current.shows.push(...kept);
  const visibleFolders=new Set(current.shows.map(sw=>sw.folder).filter(Boolean));
  current.folderOrder=[...new Set([...(current.folderOrder||[]),...(previous.folderOrder||[])])].filter(name=>visibleFolders.has(name));
  for (const field of ["notes", "memos", "subs", "gsubs"]) {
    current[field].push(...(previous[field] || []).filter(x => map.has(x.songIdx) && (!x.showId || x.showId === previous.songs[x.songIdx]?.showId))
      .map(x => ({...x, songIdx:map.get(x.songIdx)})));
  }
  const names = new Set(current.members.map(m => m.name));
  if (kept.length) for (const m of previous.members || []) if (!names.has(m.name)) { current.members.push(m); names.add(m.name); }
  if (!current.focusShow && kept.length) current.focusShow = keptIds.has(previous.focusShow) ? previous.focusShow : kept[0].id;
  return current;
}

async function gh(path, opts) {
  if(typeof startupCanCommunicate==='function'&&!startupCanCommunicate())throw new Error('recovery-network-held');
  if (!recordingInboxCanWrite()) {
    const error = new Error('データの確認が完了していないため、通信を停止しています。');
    error.code = 'EDITOR_READ_ONLY'; throw error;
  }
  const recordingInboxDone = /^(GET|HEAD)$/i.test((opts && opts.method) || "GET") ? () => {} : recordingInboxAdmitWriter();
  try {
  return await boundedPublicationRequest("https://api.github.com" + path, Object.assign({
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + S.ghToken,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
    },
  }, opts || {}), async r => {
  if (!r.ok) {
    const body = (await r.text()).slice(0, 200);
    let msg = "GitHub " + r.status + "：" + body;
    if (r.status === 401) msg = "トークンが違います（401）。classic トークンを作り直して貼り直してください。";
    if (r.status === 403 || r.status === 429) {
      msg = /rate limit/i.test(body)
        ? "GitHubへの送信回数の上限に達しました。しばらく待つと自動で送り直します。"
        : "gist の権限がありません（403）。classic トークンで gist にチェックが要ります。\n" + body;
      if (/rate limit/i.test(body)) {
        const e2 = new Error(msg); e2.status = 429;
        // 短時間に送りすぎた時（二次的な制限）は Retry-After に秒数が入る。たいてい60秒ほど。
        // 1時間ぶんの上限を使い切った時だけ x-ratelimit-reset を見る。
        const ra = Number(r.headers.get("retry-after")) || 0;
        const remain = Number(r.headers.get("x-ratelimit-remaining"));
        e2.after = ra;
        e2.reset = (!ra && remain === 0) ? (Number(r.headers.get("x-ratelimit-reset")) || 0) : 0;
        throw e2;
      }
    }
    if (r.status === 404) msg = "配信先のGistが見つかりません（404）。削除された可能性があります。";
    const e = new Error(msg);
    e.status = r.status;
    throw e;
  }
  return r.json();
  });
  } finally { recordingInboxDone(); }
}

// Limit the complete request, including body reads, and preserve caller cancellation.
async function boundedPublicationRequest(url, opts, read) {
  if(typeof startupCanCommunicate==='function'&&!startupCanCommunicate())throw new Error('recovery-network-held');
  const controller = new AbortController();
  const signal = opts && opts.signal;
  let timer, cancel;
  const stopped = new Promise((_, reject) => {
    cancel = () => { controller.abort(); reject(signal.reason || new Error("通信を中止しました。")); };
    if (signal) {
      if (signal.aborted) cancel();
      else signal.addEventListener("abort", cancel, {once:true});
    }
    timer = setTimeout(() => {
      controller.abort();
      const error = new Error("通信が60秒以内に完了しませんでした。時間をおいて再試行してください。");
      error.name = "TimeoutError";
      error.code = "REQUEST_TIMEOUT";
      reject(error);
    }, 60000);
  });
  try {
    if (signal && signal.aborted) return await stopped;
    return await Promise.race([stopped, (async () => {
      const {onDispatch, ...requestOptions} = opts || {};
      const request = fetch(url, Object.assign(requestOptions, {signal:controller.signal}));
      if (onDispatch) onDispatch();
      return await read(await request);
    })()]);
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", cancel);
  }
}

// raw_url は .../raw/<コミットID>/utacheck.json 形式。IDを外すと常に最新を指す。
function gistRawSource(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || u.hostname !== "gist.githubusercontent.com" || u.port || u.username || u.password) return null;
    const match = u.pathname.match(/^\/([A-Za-z0-9_-]+)\/([0-9a-f]{5,40})\/raw\/(?:([0-9a-f]{6,40})\/)?(utacheck\.json)$/i);
    if (!match) return null;
    u.pathname = `/${match[1]}/${match[2]}/raw/${match[4]}`;
    u.hash = "";
    return {id:match[2].toLowerCase(), url:u.href};
  } catch (_) { return null; }
}
const latestRaw = (u) => (gistRawSource(u) || {}).url || u || "";

// 入れたトークンが本当にGistを扱えるか、その場で確かめる
async function verifyToken() {
  if(startupRecoveryNetworkHold){alert("復旧中は「既存の配信先に再接続」で確認してください。トークンの有効性はまだ確認していません。");return;}
  U.busy = "トークンを確認中…"; render();
  try {
    await gh("/gists?per_page=1");
    U.busy = ""; render();
    alert("このトークンでGistを扱えます。\nグループの「自動公開を始める」を押してください。");
  } catch (e) {
    U.busy = ""; render();
    alert("このトークンでは配信できません。\n\n" + e.message);
  }
}

async function gistStart(gid) {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  const g = group(gid);
  if (privateDeliveryGroup(g)) return false;
  if (!S.ghToken) { alert("先にアクセストークンを入れてください。"); return; }
  U.busy = `${g.name} のGistを作成中…`; render();
  try {
    const body = { description: `歌チェック 配信データ / ${g.name}`, public: false,
      files: { "utacheck.json": { content: JSON.stringify(await wrap(publicationData(g.id), g)) } } };
    const res = await gh("/gists", { method: "POST", body: JSON.stringify(body) });
    g.gistId = res.id;
    g.src = latestRaw(res.files["utacheck.json"].raw_url);
    S.autoPub = true;
    await gistPush(g.id);
    U.busy = ""; pushState = "公開しました"; save(); render();
    alert(`${g.name} の自動公開を始めました。\n「接続リンクを作る」でこのグループのメンバーにリンクを送ってください。`);
  } catch (e) {
    U.busy = ""; render();
    alert("失敗しました。\n" + e.message);
  }
  } finally { recordingInboxRelease(); }
}

// Read-only diagnostics: never apply a payload, save state, prompt for keys or send.
let publicationDiagnosticBusy = false;
function publicationDiagnosticError(code) { const e = new Error('配信状況を確認できません。'); e.code = code; return e; }
function publicationDiagnosticFailure(error) {
  if (['unlinked','source-invalid','source-mismatch','invalid-data','key-required','bad-key','state-changed'].includes(error?.code)) return error.code;
  if (error?.status === 401 || error?.status === 403) return 'auth-unavailable';
  if (error?.status === 404) return 'not-found';
  return 'connection-unavailable';
}
function publicationDiagnosticContentKey(data) {
  const sorted = value => Array.isArray(value) ? value.map(sorted)
    : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, sorted(value[k])])) : value;
  const copy = {...data};
  for (const k of ['version','authorId','src']) delete copy[k];
  return JSON.stringify(sorted(copy));
}
function publicationDiagnosticCounts(data, showId) {
  const songs = data.songs || [], notes = data.notes || [];
  if (showId != null) return {shows:(data.shows || []).some(x => x.id === showId) ? 1 : 0,
    songs:songs.filter(x => x.showId === showId).length,
    notes:notes.filter(x => x.showId === showId || (x.showId == null && songs[x.songIdx]?.showId === showId)).length};
  return {shows:Array.isArray(data.shows) ? data.shows.length : new Set(songs.map(x => x.showId).filter(Boolean)).size,
    songs:songs.length, notes:notes.length};
}
function publicationDiagnosticExclusions(gid) {
  const counts = {hidden:0, privateShows:0, optedOut:0, privateSongs:0, otherDestination:0, unresolved:0};
  for (const sw of S.shows) {
    const songs = S.songs.filter(so => so.showId === sw.id);
    if (showDeliveryGroupId(sw) !== gid && !songs.some(so => so.groupId === gid || so.deliveryGroupId === gid || songDeliveryGroupId(so) === gid)) continue;
    if (sw.hidden) { counts.hidden++; continue; }
    if (sw.nopub && !songs.some(so => songDeliveryGroupId(so) === gid)) { counts.privateShows++; continue; }
    for (const so of songs) {
      const destination = songDeliveryGroupId(so);
      if (so.deliveryGroupId === '') counts.optedOut++;
      else if (S.groups.some(g => g.id === destination && g.nopub)) counts.privateSongs++;
      else if (!destination) counts.unresolved++;
      else if (destination !== gid) counts.otherDestination++;
    }
  }
  return counts;
}
async function publicationDiagnosticReadGist(id, token) {
  if (!token || !/^[a-f0-9]{5,40}$/i.test(id || '')) throw publicationDiagnosticError('unlinked');
  const data = await boundedPublicationRequest('https://api.github.com/gists/' + id, {
    method:'GET', cache:'no-store', redirect:'error', credentials:'omit', referrerPolicy:'no-referrer',
    headers:{Accept:'application/vnd.github+json', Authorization:'Bearer ' + token, 'X-GitHub-Api-Version':'2022-11-28'},
  }, async response => {
    if (!response.ok) { const e = publicationDiagnosticError('http'); e.status = response.status; throw e; }
    return response.json();
  });
  if (String(data?.id).toLowerCase() !== id.toLowerCase() || !data.files) throw publicationDiagnosticError('invalid-data');
  return data;
}
async function publicationDiagnosticReadFile(file, id) {
  if (!file) throw publicationDiagnosticError('invalid-data');
  if (!file.truncated && typeof file.content === 'string') return file.content;
  let url;
  try { url = new URL(file.raw_url); } catch (_) { throw publicationDiagnosticError('source-invalid'); }
  const match = url.pathname.match(/^\/[A-Za-z0-9_-]+\/([a-f0-9]{5,40})\/raw\/(?:[a-f0-9]{6,40}\/)?[A-Za-z0-9._-]+$/i);
  if (url.protocol !== 'https:' || url.hostname !== 'gist.githubusercontent.com' || url.port || url.username || url.password || !match || match[1].toLowerCase() !== id.toLowerCase()) throw publicationDiagnosticError('source-invalid');
  url.hash = ''; url.search = '';
  url.searchParams.set('t', String(Date.now()));
  return boundedPublicationRequest(url.href, {method:'GET',cache:'no-store',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer'}, async response => {
    if (!response.ok) { const e = publicationDiagnosticError('http'); e.status = response.status; throw e; }
    return response.text();
  });
}
async function publicationDiagnosticDecode(text, key) {
  let data;
  try { data = JSON.parse(text); } catch (_) { throw publicationDiagnosticError('invalid-data'); }
  if (data?.enc) {
    if (!key) throw publicationDiagnosticError('key-required');
    try { data = await openJSON(data, key); } catch (_) { throw publicationDiagnosticError('bad-key'); }
  }
  if (!data || !Array.isArray(data.songs) || ['shows','notes'].some(k => data[k] != null && !Array.isArray(data[k]))
      || ['songs','shows','notes'].some(k => (data[k] || []).some(x => !x || typeof x !== 'object' || Array.isArray(x)))) throw publicationDiagnosticError('invalid-data');
  return data;
}
async function publicationDiagnosticReadSource(source, key) {
  const parsed = gistRawSource(source);
  if (!parsed) throw publicationDiagnosticError(source ? 'source-invalid' : 'unlinked');
  return publicationDiagnosticDecode(await publicationDiagnosticReadFile({truncated:true,raw_url:parsed.url}, parsed.id), key);
}
function publicationDiagnosticBackupKey(state) {
  const copy = {...state};
  for (const k of ['bkAt','bkHash','bkSeen','bkGistId','bkError','bkFileAt','editPass']) delete copy[k];
  return publicationDiagnosticContentKey({state:copy});
}
function publicationDiagnosticAuthority(local, remote, baseline, localSignature) {
  if (publicationDiagnosticBackupKey(local) === publicationDiagnosticBackupKey(remote)) return 'same';
  if (!baseline) return 'unverified';
  const remoteSignature = backupSignature(remote);
  if (remoteSignature === baseline && localSignature !== baseline) return 'local-unsaved';
  if (localSignature === baseline && remoteSignature !== baseline) return 'local-behind-possible';
  return 'both-changed';
}
async function publicationDiagnosticReadAuthority(snapshot, local, signature) {
  if (!snapshot.bkGistId || !snapshot.ghToken) return 'unlinked';
  try {
    const gist = await publicationDiagnosticReadGist(snapshot.bkGistId, snapshot.ghToken);
    const raw = JSON.parse(await readCloudBackupContent(gist.files, file => publicationDiagnosticReadFile(file, snapshot.bkGistId)));
    let obj;
    try { obj = await unpackBackup(raw, snapshot.bkKey); }
    catch (error) { throw publicationDiagnosticError(error?.badKey ? 'bad-key' : 'invalid-data'); }
    if (obj?.app !== 'utacheck' || !Number.isFinite(Number(obj.at)) || !obj.state || !Array.isArray(obj.state.shows) || !Array.isArray(obj.state.songs)) throw publicationDiagnosticError('invalid-data');
    return publicationDiagnosticAuthority(local, obj.state, snapshot.bkHash, signature);
  } catch (error) { return error instanceof SyntaxError ? 'invalid-data' : publicationDiagnosticFailure(error); }
}
function publicationDiagnosticDelivery(planned, published, lastKey, authority) {
  if (publicationDiagnosticContentKey(planned) === publicationDiagnosticContentKey(published)) return 'same';
  if (authority === 'local-behind-possible') return 'local-behind-possible';
  if (authority === 'both-changed') return 'both-changed';
  try { if (lastKey && publicationDiagnosticContentKey(JSON.parse(lastKey)) === publicationDiagnosticContentKey(published)) return 'unsent'; } catch (_) {}
  return 'different-unverified';
}
function publicationDiagnosticText(report) {
  const status = {unlinked:'未接続', 'source-invalid':'接続先の形式を確認できません', 'source-mismatch':'接続先が一致しません',
    'invalid-data':'内容の形式を確認できません', 'key-required':'既存の合言葉が未設定です', 'bad-key':'既存の合言葉で内容を確認できません',
    'auth-unavailable':'既存認証で取得できません', 'not-found':'接続先が見つかりません', 'connection-unavailable':'通信できません',
    'state-changed':'確認中に端末の内容が変わりました。再確認してください', busy:'ほかの確認が進行中です',
    preview:'プレビュー中は実端末の受信確認ができません', readonly:'編集用の画面を再読み込みしてください',
    editing:'入力を終えてから確認してください。入力内容は変更していません',
    same:'内容一致', unverified:'正本を確認できていません', 'local-unsaved':'この端末にクラウド未保存の変更があります',
    'local-behind-possible':'クラウドに別の更新があります。この端末が古い可能性があります', 'both-changed':'双方に別の変更があります',
    unsent:'この端末に未送信の変更があります', 'different-unverified':'内容が異なります。正本の確認が必要です',
    'version-same':'受信版番号が一致しています', 'version-different':'配信版と端末の受信版が異なります', 'version-unknown':'旧形式のため受信版番号を照合できません'};
  const text = value => status[value] || '未確認';
  const counts = value => `公演${value.shows}件・曲${value.songs}件・記録${value.notes}件`;
  if (report.status !== 'checked') return '配信確認：' + text(report.status) + '。\n送信・更新・復元はしていません。';
  if (report.role === 'member') return '受信確認（更新なし）\n接続先：' + text(report.source) + '\n受信版：' + text(report.version)
    + '\n配信内容：' + counts(report.published) + '\n端末の受信内容：' + counts(report.received) + '\n版番号・件数の確認です。内容の完全一致は未確認です。';
  const e = report.excluded;
  return '配信確認（送信・復元なし）\nこの端末の送信対象：' + counts(report.planned)
    + '\n既存の配信内容：' + counts(report.published) + '\n送信状態：' + text(report.delivery)
    + '\n現在の公演：送信対象 ' + counts(report.currentPlanned) + '／配信内容 ' + counts(report.currentPublished)
    + '\n除外：非表示公演' + e.hidden + '件・非公開公演' + e.privateShows + '件・配信しない曲' + e.optedOut
    + '曲・非公開グループの曲' + e.privateSongs + '曲・別の配信先' + e.otherDestination + '曲・配信先未確定' + e.unresolved + '曲'
    + '\nクラウドとの比較：' + text(report.authority) + '\n設定されたメンバー参照先：' + text(report.source)
    + '\n参照先の内容：' + text(report.memberContent)
    + '\n他端末の未送信入力・実メンバー端末への到達は未確認です。メンバー端末の受信確認も必要です。';
}
async function inspectPublication(gid) {
  if (publicationDiagnosticBusy) return {status:'busy'};
  if (typingNow() || U.sheet) { const report = {status:'editing'}; alert(publicationDiagnosticText(report)); return report; }
  if (preview) { const report = {status:'preview'}; alert(publicationDiagnosticText(report)); return report; }
  const release = typeof memberReaderActive === 'function' && memberReaderActive() && VIEW() ? () => {} : enterRecordingInboxEditor();
  if (!release) return {status:'readonly'};
  publicationDiagnosticBusy = true;
  const before = JSON.stringify(S), snapshot = JSON.parse(before), isMember = VIEW();
  const unchanged = () => { if (JSON.stringify(S) !== before) throw publicationDiagnosticError('state-changed'); };
  let report;
  try {
    if (isMember) {
      const selected = gistRawSource(snapshot.src), linked = gistRawSource(snapshot.linkSrc || snapshot.src);
      if (!selected || !linked) throw publicationDiagnosticError(snapshot.src ? 'source-invalid' : 'unlinked');
      if (selected.id !== linked.id) throw publicationDiagnosticError('source-mismatch');
      const published = await publicationDiagnosticReadSource(snapshot.src, snapshot.key);
      unchanged();
      const version = published.version && snapshot.setlistVer ? (published.version === snapshot.setlistVer ? 'version-same' : 'version-different') : 'version-unknown';
      report = {status:'checked',role:'member',source:'same',version,published:publicationDiagnosticCounts(published),
        received:publicationDiagnosticCounts({shows:snapshot.shows,songs:snapshot.songs,notes:snapshot.pubNotes || []})};
    } else {
      const g = snapshot.groups.find(x => x.id === (gid || snapshot.groupId));
      if (!g || g.nopub || !g.gistId || !snapshot.ghToken) throw publicationDiagnosticError('unlinked');
      const local = backupState(), signature = bkSignature();
      const gist = await publicationDiagnosticReadGist(g.gistId, snapshot.ghToken);
      const published = await publicationDiagnosticDecode(await publicationDiagnosticReadFile(gist.files['utacheck.json'], g.gistId), g.key || snapshot.key);
      unchanged();
      const planned = publicationData(g.id, published), excluded = publicationDiagnosticExclusions(g.id);
      const source = gistRawSource(g.src), metadata = gistRawSource(gist.files['utacheck.json']?.raw_url);
      let sourceStatus = !g.src ? 'unlinked' : !source || !metadata ? 'source-invalid'
        : source.id !== String(g.gistId).toLowerCase() || metadata.id !== source.id ? 'source-mismatch' : 'same';
      let memberContent = sourceStatus;
      if (sourceStatus === 'same') {
        try { const member = await publicationDiagnosticReadSource(g.src, g.key || snapshot.key);
          memberContent = publicationDiagnosticContentKey(member) === publicationDiagnosticContentKey(published) && member.version === published.version ? 'same' : 'different-unverified';
        } catch (error) { memberContent = publicationDiagnosticFailure(error); }
      }
      unchanged();
      const authority = await publicationDiagnosticReadAuthority(snapshot, local, signature);
      unchanged();
      report = {status:'checked',role:'editor',planned:publicationDiagnosticCounts(planned),published:publicationDiagnosticCounts(published),
        currentPlanned:publicationDiagnosticCounts(planned,snapshot.showId),currentPublished:publicationDiagnosticCounts(published,snapshot.showId),excluded,
        delivery:publicationDiagnosticDelivery(planned,published,g.lastKey,authority),authority,source:sourceStatus,memberContent};
    }
  } catch (error) { report = {status:publicationDiagnosticFailure(error)}; }
  finally { publicationDiagnosticBusy = false; release(); }
  alert(publicationDiagnosticText(report));
  return report;
}

// version は毎回変わるので、それ以外が同じなら送る必要はない
async function verifyPublicationSnapshot(g, candidate, checkTarget) {
  const remote = await gh('/gists/' + g.gistId);
  checkTarget();
  const file = remote?.files?.['utacheck.json'];
  if (!file) throw new Error('現在の配信内容を確認できないため送信を止めました。既存の公演・指摘は変更していません。');
  let content = file.content;
  if (file.truncated || typeof content !== 'string') {
    const parsed = gistRawSource(file.raw_url);
    if (!parsed || parsed.id !== String(g.gistId).toLowerCase()) throw new Error('既存配信の取得先を照合できないため送信を止めました。');
    content = await boundedPublicationRequest(file.raw_url, {}, async response => {
      if (!response.ok) throw new Error('既存配信の確認に失敗しました。送信はしていません。');
      return response.text();
    });
  }
  let previous = JSON.parse(content);
  if (previous?.enc) previous = await openJSON(previous, g.key || S.key);
  checkTarget();
  if (!previous || !Array.isArray(previous.songs)) throw new Error('既存配信の形式を確認できないため送信を止めました。');
  const known = new Set((S.shows || []).map(sw => sw.id));
  const incoming = new Set([...(previous.shows || []).map(sw => sw.id), ...previous.songs.map(so => so.showId)].filter(Boolean));
  const missing = [...incoming].filter(id => !known.has(id));
  if (missing.length) {
    const error = new Error('この端末にない配信済み公演が'+missing.length+'件あります。古い保存内容で置き換えないため送信を止めました。正本端末・保存履歴との照合が必要です。');
    error.code = 'PUBLICATION_SOURCE_INCOMPLETE';
    throw error;
  }
  const receipt = g.publicationAttempt && publicationAttemptFor(g);
  const observed = receipt ? await backupDigest(content) : null;
  checkTarget();
  if (receipt && observed === receipt.sent) {
    // These exact bytes were issued by this editor to this destination.
    g.lastKey = payloadKey(previous);
    delete g.publicationAttempt;
    save();
  } else if (receipt && observed !== receipt.before ||
      typeof g.lastKey === 'string' && g.lastKey && !samePublicationKey(payloadKey(previous), g.lastKey)) {
    if (!receipt && legacyPublicationMatches(g, previous, candidate, content)) {
      g.lastKey = payloadKey(previous);
      save();
      return content;
    }
    const error = new Error('配信先がこの端末の最終送信後に更新されています。ほかの端末の内容を上書きしないため送信を止めました。');
    error.code = 'PUBLICATION_SOURCE_CHANGED'; throw error;
  }
  return content;
}
function payloadKey(d) {
  const c = Object.assign({}, d); delete c.version; delete c.focusShow; return JSON.stringify(c);
}
function samePublicationKey(a, b) {
  if (a === b) return true;
  // Existing signatures contain focusShow. Normalize them without issuing a
  // migration publication; navigation cannot become a content change.
  try { return payloadKey(JSON.parse(a)) === payloadKey(JSON.parse(b)); }
  catch (_) { return false; }
}

function matchesWithAppendedNotes(original, newer) {
  if (!Array.isArray(original.notes) || !Array.isArray(newer.notes) || newer.notes.length < original.notes.length) return false;
  return payloadKey(original) === payloadKey({...newer, notes:newer.notes.slice(0, original.notes.length)});
}

// Older editors did not retain a dispatch receipt. Only adopt a matching publication
// from this owner's existing source when every remote field is accounted for.
function legacyPublicationMatches(g, remote, desired, content) {
  if (!S.deviceId || remote.authorId !== S.deviceId || desired.authorId !== S.deviceId ||
      S.deliveryOwnerDeviceId && S.deliveryOwnerDeviceId !== S.deviceId ||
      !g.src || remote.src !== g.src || desired.src !== g.src || !!JSON.parse(content)?.enc !== !!g.key) return false;
  let prior;
  try { prior = JSON.parse(g.lastKey); } catch (_) { return false; }
  if (!prior || prior.authorId !== S.deviceId || prior.src !== g.src) return false;
  if (samePublicationKey(payloadKey(remote), payloadKey(desired))) return true;
  return matchesWithAppendedNotes(prior, remote) && matchesWithAppendedNotes(remote, desired);
}

function publicationAttemptFor(g) {
  const attempt = g.publicationAttempt;
  return attempt && attempt.gistId === g.gistId && attempt.src === (g.src || "")
    && /^[a-f0-9]{64}$/.test(attempt.sent) && /^[a-f0-9]{64}$/.test(attempt.before) ? attempt : null;
}

async function gistPush(gid, force) {
  if(typeof startupRecoveryNetworkHold!=='undefined'&&startupRecoveryNetworkHold&&typeof RecoveryDelivery!=='undefined')return RecoveryDelivery.push(gid,force);
  if(typeof startupCanCommunicate==='function'&&!startupCanCommunicate())return false;
  if (!recordingInboxCanWrite()) return false;
  const g = S.groups.find(x => x.id === gid);
  if (!g || !g.gistId || privateDeliveryGroup(g) || !S.ghToken) return "skip";
  const destination = g.gistId, token = S.ghToken, encryptionKey = g.key;
  const source = gistRawSource(g.src);
  let githubRawHost = false;
  try { githubRawHost = new URL(g.src).hostname.toLowerCase() === "gist.githubusercontent.com"; } catch (_) {}
  if (githubRawHost && !source) {
    throw new Error("メンバー接続リンクの形式を確認できないため送信を止めました。配信先の設定と接続リンクを確認してください。");
  }
  if (source && source.id !== String(destination).toLowerCase()) {
    throw new Error("配信先とメンバー接続リンクが一致しないため送信を止めました。配信先の設定と接続リンクを確認してください。");
  }
  if (source) g.src = source.url;
  const selectedSource = g.src;
  const targetUnchanged = () => S.groups.find(x => x.id === gid) === g && !privateDeliveryGroup(g)
    && g.gistId === destination && S.ghToken === token && g.key === encryptionKey && g.src === selectedSource;
  const checkTarget = () => {
    if (!targetUnchanged()) throw new Error("配信先または接続設定が変わったため送信を止めました。設定を確認して再送信してください。");
  };
  const automaticallyEnabled = !!S.autoPub;
  let d, previousForUnresolved;
  try { d = publicationData(g.id); }
  catch (e) {
    if (e.code !== "NEED_PREVIOUS_PUBLICATION") throw e;
    const previousGist = await gh("/gists/" + destination);
    checkTarget();
    const file = previousGist.files && previousGist.files["utacheck.json"];
    if (!file) throw new Error("配信済みデータを取得できません。既存データは変更していません。");
    let content = file.content;
    if (file.truncated) {
      const url = new URL(file.raw_url);
      if (url.protocol !== "https:" || url.hostname !== "gist.githubusercontent.com") throw new Error("配信済みデータの取得先を確認できません。");
      content = await boundedPublicationRequest(url.href, {}, async response => {
        if (!response.ok) throw new Error("配信済みデータを取得できません（" + response.status + "）。既存データは変更していません。");
        return response.text();
      });
    }
    let previous = JSON.parse(content);
    if (previous.enc) previous = await openJSON(previous, g.key || S.key);
    checkTarget();
    previousForUnresolved = previous;
    d = publicationData(g.id, previous);
  }
  const held = unresolvedPublicationShows(g.id);
  g.publishWarning = held.length ? held.map(sw => `「${sw.name}」`).join("、") + "：グループ未設定のため、この公演の更新のみ保留。設定で公演のグループを選択してください。" : "";
  let key = payloadKey(d);
  let checkedRevision = typeof stateRevision === "number" ? stateRevision : null;
  const earlier = publicationAttemptFor(g);
  if (!earlier && !force && !g.publishKeyPending && samePublicationKey(g.lastKey, key)) return "same";
  // A stale second device must never prune performances authored elsewhere.
  // Explicit sends and encryption-key changes must pass the same preservation check.
  const before = await verifyPublicationSnapshot(g, d, checkTarget);
  if (earlier && !g.publicationAttempt) {
    d = publicationData(g.id, previousForUnresolved);
    key = payloadKey(d);
    checkedRevision = typeof stateRevision === "number" ? stateRevision : null;
  }
  if (!g.publicationAttempt && !force && !g.publishKeyPending && samePublicationKey(g.lastKey, key)) return "same";
  const content = JSON.stringify(await wrap(d, g));
  const body = JSON.stringify({files:{"utacheck.json":{content}}});
  const [sentDigest, beforeDigest] = await Promise.all([backupDigest(content), backupDigest(before)]);
  checkTarget();
  if (automaticallyEnabled && !S.autoPub) return "queued";
  if (checkedRevision === null || checkedRevision !== stateRevision) {
    const current = publicationData(g.id, previousForUnresolved);
    // A newly appended note gets the next turn. Withdrawing a note or changing
    // the song's audience invalidates the draft that is about to be dispatched.
    if (key !== payloadKey(current) && !matchesWithAppendedNotes(JSON.parse(key), current)) return "queued";
  }
  const attempt = {gistId:destination, src:selectedSource || "", sent:sentDigest, before:beforeDigest};
  let recording;
  try {
    await gh("/gists/" + destination, {method:"PATCH", body, onDispatch() {
      g.publicationAttempt = attempt;
      save();
      recording = saveNow().catch(() => {});
    }});
  } catch (e) {
    // After a transport failure the server may already have accepted the PATCH.
    if (!e.status || e.status >= 500) {
      const unknown = new Error("配信結果を確認できません。反映済みの可能性があります。設定から再送信して確認してください。");
      unknown.publicationUnknown = true;
      throw unknown;
    }
    // A definite rejection did not apply this body. Preserve any older unknown attempt.
    if (targetUnchanged() && g.publicationAttempt === attempt) {
      if (earlier && earlier !== attempt && earlier.sent !== beforeDigest) g.publicationAttempt = earlier;
      else delete g.publicationAttempt;
      save();
    }
    throw e;
  } finally { if (recording) await recording; }
  // A destination changed during the PATCH must not inherit its confirmed cache.
  if (targetUnchanged()) {
    g.lastKey = key;
    g.publishKeyPending = false;
    if (g.publicationAttempt === attempt) delete g.publicationAttempt;
  }
  save();
  return "sent";
}

// 送りすぎるとGitHubの上限に当たるので、最初の変更で予約した時刻にまとめて送る。
let lastPushAt = 0, limitedAt = "";
function schedulePush() {
  if ((typeof ownerLightMode==='function' && ownerLightMode()) || !recordingInboxCanWrite()) return;
  if (!S.ghToken || !S.autoPub || !S.groups.some((g) => g.gistId)) return;
  // Keep the earliest send and any server-requested retry deadline.
  if (pushTimer !== null) return;
  pushState = "未送信";
  const wait = Math.max(8000 - (Date.now() - lastPushAt), 3000);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    if (S.autoPub && !document.hidden && !preview && !VIEW()) doPush(true);
  }, wait);
}

// 1つのグループにだけ送る。お知らせのように相手が決まっている時に使う。
// 全グループへ送ると、GitHubの送信回数をむだに使って「混み合っています」になりやすい。
// 配信状態の変化だけで歌詞や指摘画面を作り直さない。
function recoveryPublicationHolds() {
  if (typeof startupRecoveryNetworkHold === "undefined" || !startupRecoveryNetworkHold || typeof S === "undefined") return [];
  return (S.recoveryDelivery?.targets || []).filter(t => S.recoveryDelivery.version !== 2 || t.status !== "ready").map(t => {
    const name = S.groups.find(g => g.id === t.groupId)?.name || t.groupName || "配信先";
    const sending = typeof RecoveryDelivery !== "undefined" && !!RecoveryDelivery.isSending?.(t);
    const unknown = !sending && ["sending", "uncertain"].includes(t.status);
    const reason = sending ? "送信中" : unknown ? "配信結果の確認待ち" : t.status === "prepared" ? "接続設定の保存確認待ち" : "配信保留（復旧状況を確認してください）";
    return {groupId:t.groupId, unknown, sending, message:name + "：" + reason};
  });
}
// Keep transient transport results scoped to the actual group object and endpoint.
const groupSendAttempts = new WeakMap();
const groupContentChecks = new WeakMap();
function groupHasUnsentContent(g, binding, guarded) {
  if (g.publishKeyPending || !guarded && (!g.lastKey || g.publicationAttempt && publicationAttemptFor(g))) return true;
  const revision = typeof stateRevision === "number" ? stateRevision : null;
  const receipt = binding?.expectedRemoteSha256;
  const cached = groupContentChecks.get(g);
  if (revision !== null && cached && cached.revision === revision && cached.guarded === guarded
      && cached.receipt === receipt && cached.lastKey === g.lastKey && cached.gistId === g.gistId && cached.src === g.src) return cached.pending;
  const pending = guarded ? RecoveryDelivery.pending(g.id)
    : !samePublicationKey(payloadKey(publicationData(g.id)), g.lastKey);
  groupContentChecks.set(g,{revision,guarded,receipt,lastKey:g.lastKey,gistId:g.gistId,src:g.src,pending});
  return pending;
}
async function pushGroupWithStatus(g, force) {
  const binding = S.recoveryDelivery?.targets?.find(target => target.groupId === g.id);
  const attempt = {gistId:g.gistId, src:g.src, label:"送信中"};
  groupSendAttempts.set(g,attempt);
  if (U.view === "live" && app.querySelector("[data-push-state]")?.dataset?.publicationGroup === g.id) renderPublishStatus();
  try {
    const result = await gistPush(g.id,force);
    if (result === "sent" || result === "same") groupSendAttempts.delete(g);
    else attempt.label = result === "queued" && S.autoPub ? "未送信（自動再試行）" : "未送信";
    return result;
  } catch (error) {
    attempt.label = error.status === 429 ? "順番待ち"
      : error.publicationUnknown ? "配信結果不明（設定で確認・再送信）" : "未送信（設定で原因を確認）";
    throw error;
  } finally {
    // A later reconciliation can confirm a PATCH whose response never reached this device.
    attempt.receipt = binding?.expectedRemoteSha256;
    attempt.bindingStatus = binding?.status;
  }
}
function publicationStatusText(groupId) {
  const allHolds = recoveryPublicationHolds();
  const held = groupId ? allHolds.filter(t => t.groupId === groupId) : allHolds;
  if (groupId && !held.length) {
    const g = S.groups.find(g => g.id === groupId);
    if (!g?.gistId || !S.ghToken) return "配信先未接続";
    const guarded = typeof startupRecoveryNetworkHold !== "undefined" && startupRecoveryNetworkHold;
    const binding = guarded && S.recoveryDelivery?.targets?.find(t => t.groupId === groupId);
    const attempt = groupSendAttempts.get(g);
    if (attempt && attempt.gistId === g.gistId && attempt.src === g.src &&
        (attempt.label === "送信中" || !guarded || (attempt.receipt === binding?.expectedRemoteSha256 && attempt.bindingStatus === binding?.status))) return attempt.label;
    const issues = typeof publishIssues !== "undefined" ? publishIssues : [];
    if (g.publishWarning || binding?.heldLocalShowIds?.length
        || S.groups.filter(other => other.name === g.name).length === 1 && issues.some(issue => issue.startsWith(g.name + "："))) return "配信に確認事項あり";
    if (guarded && (typeof RecoveryDelivery === "undefined" || !RecoveryDelivery.canPublish?.(groupId)
        || typeof RecoveryDelivery.pending !== "function")) return "未送信（設定で原因を確認）";
    try { return groupHasUnsentContent(g,binding,guarded) ? "未送信" : "配信内容を確認済み"; }
    catch (_) { return "未送信（設定で原因を確認）"; }
  }
  if (!held.length) {
    // A hold label can have been cached in pushState by an earlier send.
    // Reconciliation clears the ledger; do not keep showing that old warning.
    const staleHold = /^(?:配信結果の確認待ち|(?:送信中・)?配信保留)（\d+件）$/.test(pushState);
    if (staleHold && typeof startupRecoveryNetworkHold !== "undefined" && startupRecoveryNetworkHold
        && S.recoveryDelivery?.version === 2 && S.recoveryDelivery.targets?.length
        && typeof RecoveryDelivery !== "undefined" && typeof RecoveryDelivery.pending === "function"
        && typeof RecoveryDelivery.hasResumed === "function" && RecoveryDelivery.hasResumed()) {
      const pending = S.recoveryDelivery.targets.some(t => RecoveryDelivery.pending(t.groupId));
      const warning = S.recoveryDelivery.targets.some(t => t.heldLocalShowIds?.length
        || S.groups.find(g => g.id === t.groupId)?.publishWarning)
        || (typeof publishIssues !== "undefined" && publishIssues.length > 0);
      if (warning) return pending ? "未送信・確認事項あり" : "配信に確認事項あり";
      return pending ? "未送信" : "配信結果を確認済み";
    }
    return pushState;
  }
  if (held.every(t => t.sending)) return "送信中";
  if (held.some(t => t.unknown)) {
    const hint = groupId && typeof RecoveryDelivery !== "undefined" && RecoveryDelivery.receiptHint?.(groupId);
    return "配信結果の確認待ち（" + held.length + "件）" + (hint ? "・" + hint : "");
  }
  return (pushState === "送信中" ? "送信中・" : "") + "配信保留（" + held.length + "件）";
}
function renderPublishStatus() {
  if (U.view === "setup") { render(true); return; }
  const status = app.querySelector("[data-push-state]");
  if (status) {
    const text = publicationStatusText(status.dataset?.publicationGroup || undefined);
    status.textContent = text ? " ・ " + text : "";
    status.style.color = /未送信|保留|一部送信|確認待ち|確認事項|結果不明/.test(text) ? "var(--bad)" : "var(--dim)";
  }
}

async function pushOne(gid) {
  return queuePublication(() => publishOne(gid));
}
async function publishOne(gid) {
  if (!recordingInboxCanWrite()) return false;
  const g = S.groups.find(x => x.id === gid);
  if (!S.ghToken || !g || !g.gistId || g.nopub) { pushState = "未送信"; return {sent:false, state:pushState}; }
  publishIssues = [];
  pushState = "送信中"; renderPublishStatus();
  lastPushAt = Date.now();
  let sent = false;
  try {
    const result = await pushGroupWithStatus(g, true);
    if (result === "queued") {
      pushState = S.autoPub ? "未送信（自動再試行）" : "未送信";
      renderPublishStatus(); return {sent:false, state:pushState};
    }
    sent = result === "sent";
    if (!sent && result !== "same") throw new Error("送信は完了していません。配信の復旧状況を確認してください。");
    publishIssues = g.publishWarning ? [g.name + "：" + g.publishWarning] : [];
    const d = new Date();
    pushState = `公開済 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    if (publishIssues.length) pushState = "送信済・一部公演は保留";
  } catch (e) {
    if (e.status === 429) {
      const wait = e.after ? Math.min(Math.max(e.after * 1000 + 2000, 5000), 300000) : 45000;
      const rt = new Date(Date.now() + wait);
      limitedAt = `${String(rt.getHours()).padStart(2, "0")}:${String(rt.getMinutes()).padStart(2, "0")}`;
      pushState = "順番待ち" + (limitedAt ? " " + limitedAt + "頃" : "");
      clearTimeout(pushTimer);
      pushTimer = setTimeout(() => { pushTimer = null; pushOne(gid); }, wait);
    } else { pushState = e.publicationUnknown ? "配信結果不明（設定で確認・再送信）" : "未送信（設定で原因を確認）"; publishIssues = [g.name + "：" + e.message]; }
  }
  publishIssues = [...new Set(publishIssues.concat(recoveryPublicationHolds().map(t => t.message)))];
  pushState = publicationStatusText();
  renderPublishStatus();
  return {sent, state:pushState};
}

let publishInFlight = false;
let publicationQueue = Promise.resolve();
let queuedPublications = 0;
function queuePublication(work) {
  if (!recordingInboxCanWrite()) return Promise.resolve(false);
  queuedPublications++;
  publishInFlight = true;
  const result = publicationQueue.then(() => recordingInboxCanWrite() ? work() : false).finally(() => {
    queuedPublications--;
    publishInFlight = queuedPublications > 0;
  });
  publicationQueue = result.catch(() => {});
  return result;
}
async function doPush(silent) {
  if(silent===true && typeof PrivatePreparationUI!=='undefined'&&PrivatePreparationUI.isApplying?.()){schedulePush();return false;}
  if(silent===true && typeof ownerLightMode==='function' && ownerLightMode())return false;
  if(typeof startupCanCommunicate==='function'&&!startupCanCommunicate()
    &&!(typeof RecoveryDelivery!=='undefined'&&RecoveryDelivery.hasResumed()))return false;
  // Timer requests coalesce; explicit sends wait their turn and build fresh data.
  if (silent === true && (publishInFlight || (typeof previewLoading!=='undefined' && previewLoading && S.autoPub))) return;
  return queuePublication(() => publishGroups(silent));
}
async function publishGroups(silent) {
  if (!recordingInboxCanWrite()) return false;
  const live = S.groups.filter((g) => g.gistId && !privateDeliveryGroup(g)
    &&(typeof startupRecoveryNetworkHold==='undefined'||!startupRecoveryNetworkHold||typeof RecoveryDelivery!=='undefined'&&RecoveryDelivery.canPublish(g.id)));
  if (!S.ghToken || !live.length) {
    const held = recoveryPublicationHolds();
    if (held.length) { publishIssues = held.map(t => t.message); pushState = publicationStatusText(); renderPublishStatus(); }
    return;
  }
  pushState = "送信中"; renderPublishStatus();
  lastPushAt = Date.now();
  const failed = [];
  publishIssues = [];
  const gone = [];
  let sent = 0, limited = 0, unknown = 0, queued = 0;
  for (const g of live) {
    try {
      const result = await pushGroupWithStatus(g, silent === "force");
      if (result === "sent") sent++;
      else if (result === "queued") queued++;
      else if (result !== "same") failed.push(g.name + "：送信は完了していません。配信の復旧状況を確認してください。");
    }
    catch (e) {
      if (e.status === 404) { gone.push(g); }
      else if (e.status === 429) {
        limited++;
        const wait = e.after ? Math.min(Math.max(e.after * 1000 + 2000, 5000), 300000)
          : (e.reset ? Math.min(Math.max(e.reset * 1000 - Date.now() + 3000, 20000), 3900000) : 45000);
        const rt = new Date(Date.now() + wait);
        limitedAt = `${String(rt.getHours()).padStart(2, "0")}:${String(rt.getMinutes()).padStart(2, "0")}`;
        clearTimeout(pushTimer);
        pushTimer = setTimeout(() => {
          pushTimer = null;
          if ((silent !== true || S.autoPub) && !document.hidden && !preview && !VIEW()) doPush(true);
        }, wait);
      }
      else { if (e.publicationUnknown) unknown++; failed.push(g.name + "：" + e.message); }
    }
  }
  if (limited) {
    publishIssues = failed.concat(recoveryPublicationHolds().map(t => t.message));
    pushState = unknown ? "配信結果不明・一部順番待ち（設定で確認）" : "順番待ち" + (limitedAt ? " " + limitedAt + "頃" : "");
    pushState = publicationStatusText();
    if (silent !== true) alert("GitHubへの送信が混み合っています。\n記録は端末に残っていて、少し待つと自動で送り直します。");
    renderPublishStatus();
    return;
  }
  // 404でも既存のリンクを保持し、明示的に選んだ場合だけ作り直す
  for (const g of gone) {
    // A 404 can also mean missing access. Keep the existing member link.
    if (silent !== true && confirm(`${g.name} の配信先が見つかりません。削除された可能性があります。\n作り直しますか？\n（作り直すと接続リンクが変わるので、メンバーに配り直しが必要です）`)) {
      await gistStart(g.id);
    } else {
      failed.push(g.name + "：配信先が消えています。設定から「自動公開を始める」をやり直してください。");
    }
  }
  publishIssues = failed.concat(live.filter(g => g.publishWarning).map(g => g.name + "：" + g.publishWarning));
  if (failed.length) {
    pushState = unknown ? "配信結果不明（設定で確認・再送信）" : (sent ? "一部送信済（設定で原因を確認）" : "未送信（設定で原因を確認）");
    if (silent !== true) alert((unknown ? "配信結果を確認できませんでした。" : "送信できませんでした。") + "\n\n" + failed.join("\n"));
  } else if (queued) {
    pushState = S.autoPub ? "未送信（自動再試行）" : "未送信";
  } else {
    const d = new Date();
    pushState = `公開済 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    if (publishIssues.length) pushState = "送信済・一部公演は保留";
    else if (silent === "force" && !sent) pushState += "（変更なし）";
  }
  publishIssues = [...new Set(publishIssues.concat(recoveryPublicationHolds().map(t => t.message)))];
  pushState = publicationStatusText();
  renderPublishStatus();
}

window.addEventListener("online", () => {
  if ((typeof ownerLightMode==='function' && ownerLightMode()) || document.hidden || preview || !recordingInboxCanWrite() || VIEW() || !S.autoPub || !S.ghToken
      || !S.groups.some(g => g.gistId) || pushTimer || publishInFlight) return;
  if (Date.now() - lastPushAt >= 8000 && hasPending()) doPush(true);
});

// 変わっていない相手には送らない
let pendingCheck = null;
function hasPending() {
  // A receipt can change before the editor saves another revision.
  const bindings = S.recoveryDelivery?.version === 2 ? S.recoveryDelivery.targets || [] : [];
  const keys = S.groups.map(g => [g.id, g.gistId, g.nopub, g.lastKey, g.publishKeyPending, g.src, g.publicationAttempt?.sent].join(":")).join("|");
  const receipts = bindings.map(t => [t.groupId, t.status, t.expectedRemoteSha256].join(":")).join("|");
  if (pendingCheck && pendingCheck.revision === stateRevision && pendingCheck.keys === keys && pendingCheck.receipts === receipts) return pendingCheck.result;
  const result = S.groups.some((g) => {
    if(typeof startupRecoveryNetworkHold!=='undefined'&&startupRecoveryNetworkHold&&typeof RecoveryDelivery!=='undefined')return RecoveryDelivery.pending(g.id);
    if (!g.gistId || g.nopub) return false;
    try { return !!(g.publicationAttempt && publicationAttemptFor(g)) || g.publishKeyPending || !samePublicationKey(payloadKey(publicationData(g.id)), g.lastKey); } catch (e) { return true; }
  });
  pendingCheck = { revision:stateRevision, keys, receipts, result };
  return result;
}

// アプリを開いている間、自動でやりとりする
setInterval(() => {
  if (typeof PrivatePreparationUI!=='undefined' && PrivatePreparationUI.isApplying?.()) return;
  if (typeof ownerLightMode==='function' && ownerLightMode()) return;
  if (document.hidden || preview || (typeof previewLoading!=='undefined' && previewLoading)) return;
  if (!recordingInboxCanWrite() && !(typeof memberReaderActive === 'function' && memberReaderActive())) return;
  const memberPicker = U.picker && S.src && typeof VIEW === "function" && VIEW();
  const interacting = !!(renderPointers.size || Date.now() < scrollingUntil || typingNow() || U.sheet || U.menu || (U.picker && !memberPicker));
  if (S.ghToken && S.groups.some((g) => g.gistId)) {
    if(!VIEW() && S.deviceId && !S.deliveryOwnerDeviceId){
      S.deliveryOwnerDeviceId=S.deviceId;
      if(S.recoveryDelivery?.version===2)for(const target of S.recoveryDelivery.targets || []){
        const g=S.groups.find(g=>g.id===target.groupId);
        if(g&&target.status!=="prepared"&&g.gistId===target.gistId&&g.src===target.src)g.publishKeyPending=true;
      }
      save();
    }
    if (typeof RecoveryDelivery !== "undefined" && RecoveryDelivery.reconcilePending) {
      void RecoveryDelivery.reconcilePending({receiptsOnly:interacting}).then(confirmed=>{
        if (confirmed && recordingInboxCanWrite() && S.autoPub && !publishInFlight && !pushTimer && hasPending()) schedulePush();
      });
    }
    if (S.autoPub && !publishInFlight && !pushTimer && Date.now() - lastPushAt >= 8000 && hasPending()) doPush(true);
  } else if (S.src && !interacting) {
    if (syncBackoff && Date.now() < syncBackoff) return;
    syncSetlist(false);
  }
}, 6000);

setInterval(() => {
  if (!recordingInboxCanWrite() || document.hidden || preview) return;
  if (VIEW() && S.pubAt && U.view === "live") render(true);     // 「◯分前」の表示を進める
}, 60000);

// A signature used to decide whether to wake the backup job is not permission
// to replace data. Full comparison still runs on manual sync and remote changes.
let idleSignature = new WeakMap();
function idleBackupTick() {
  if ((typeof ownerLightMode==='function' && ownerLightMode()) || !startupCanCommunicate() || document.hidden || preview || previewLoading || VIEW()
    || !S.ghToken || backupInFlight || syncing || Date.now() < backupRetryAt
    || U.sheet || U.menu || U.picker || U.busy || U.importing || saving || saveDirty
    || REC || recordingStartPending || recordingFinalizePending || publishInFlight
    || (typeof PrivatePreparationUI !== 'undefined' && PrivatePreparationUI.isReceiving())
    || typingNow() || renderPointers.size || Date.now() < scrollingUntil) return;
  if (!S.bkGistId) {
    if (S.privatePreparations && privatePreparationBackupRequired()) void doBackup(true);
    return;
  }
  if (Date.now() - (S.bkAt || 0) > 20000) {
    let cached=idleSignature.get(S);
    if (cached?.revision !== stateRevision) {
      cached={revision:stateRevision,value:bkSignature()};
      idleSignature.set(S,cached);
    }
    if (cached.value !== S.bkHash) { void doBackup(true); return; }
  }
  void checkOther(false, true);
}
setInterval(idleBackupTick, 30000);

/* ---- バックアップ ---- */
const hash32 = (str) => { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0; return h; };

async function squeeze(u8) {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const cs = new CompressionStream("deflate-raw");
    const read = new Response(cs.readable).arrayBuffer();
    const w = cs.writable.getWriter();
    const write = (async () => { await w.write(u8); await w.close(); })();
    return new Uint8Array((await Promise.all([read, write]))[0]);
  } catch (e) { return null; }
}
async function unsqueeze(u8) {
  const ds = new DecompressionStream("deflate-raw");
  const w = ds.writable.getWriter(); w.write(u8); w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}

// トークンは入れない。それ以外の全部（公演・曲・記録・総括・手書き・設定）を1つにまとめる。
function backupState() {
  // 同じ歌詞を曲の数だけ持つと、送る量が何倍にも膨らむ。
  // 保存の時と同じように、歌詞は1か所にまとめてから送る。
  const c = JSON.parse(JSON.stringify(packState(S)));
  delete c.ghToken; delete c.bkPendingParts;
  return c;
}
// 受け取った側で元に戻す
const fromBackup = (st) => unpackState(st || {});
// 署名に自分の値（前回時刻・前回署名）が混ざると毎回変わるので外す
const backupSignature = (state) => {
  const c = {...state};
  for (const key of ["bkAt","bkHash","bkSeen","bkGistId","bkError","bkFileAt","editPass"]) delete c[key];
  return hash32(JSON.stringify(c));
};
// packState is non-mutating. Do not deep-copy every lyric just to hash it.
const bkSignature = () => {
  const packed = {...packState(S)};
  delete packed.ghToken; delete packed.bkPendingParts;
  return backupSignature(packed);
};

async function packBackup(state = backupState(), at = Date.now()) {
  const raw = new TextEncoder().encode(JSON.stringify({ app: "utacheck", ver: APP_VER, at, state }));
  const z = await squeeze(raw);
  const body = { bk: 1, z: !!z, data: b64e(z || raw) };
  return S.bkKey ? await sealJSON(body, S.bkKey) : body;
}
async function unpackBackup(o, pass = S.bkKey) {
  let b = o;
  if (o && o.enc) {
    // 合言葉が違うのか、そのあとの展開で失敗したのかを区別する。
    // 一緒くたにすると「合言葉が違います」と出続けて原因が分からなくなる。
    try { b = await openJSON(o, pass); }
    catch (e) { const err = new Error("合言葉が合いません。"); err.badKey = 1; throw err; }
  }
  if (!b || !b.bk) throw new Error("バックアップの形式ではありません。");
  let u8 = b64d(b.data);
  if (b.z) {
    if (typeof DecompressionStream === "undefined") throw new Error("この端末では展開できません（DecompressionStream非対応）。");
    try { u8 = await unsqueeze(u8); }
    catch (e) { throw new Error("中身を展開できませんでした。" + ((e && e.message) ? "（" + e.message + "）" : "")); }
  }
  try { return JSON.parse(new TextDecoder().decode(u8)); }
  catch (e) { throw new Error("中身を読み取れませんでした。"); }
}

// バックアップの置き場所（Gistのid）を見失った時に、GitHubから探し直す。
// 端末のデータが飛んでも、GitHub側のバックアップは残っている。
// 過去の版（Gistの更新履歴）まで遡って探す。
// Gistを直接指定して戻す。探索で見つけられない時の確実な手段。
// 見た目が同じでも内部の文字コードが違うことがある（濁点・長音・前後の空白など）。
// 入れてもらった合言葉から、ありうる形を作って順に試す。
function keyVariants(pw) {
  const base = String(pw == null ? "" : pw);
  const out = [];
  const add = (v) => { if (typeof v === "string" && !out.includes(v)) out.push(v); };
  [base, base.trim(), base.replace(/[\s　]/g, "")].forEach((b) => {
    add(b);
    try { add(b.normalize("NFC")); add(b.normalize("NFD")); } catch (e) {}
  });
  return out;
}
// この端末が知っている合言葉も候補にする（配信用と取り違えていることがある）
function knownKeys() {
  const out = [];
  const add = (v) => { if (v && !out.includes(v)) out.push(v); };
  add(S.bkKey); add(S.key);
  (S.groups || []).forEach((g) => add(g.key));
  return out;
}
async function unpackWithPass(raw, pw, alsoKnown) {
  const cands = keyVariants(pw).concat(alsoKnown ? knownKeys() : []);
  let last = null;
  const keep = S.bkKey;
  for (const k of cands) {
    S.bkKey = k;
    try { return await unpackBackup(raw); }
    catch (e) { last = e; if (!e.badKey) { S.bkKey = keep; throw e; } }
  }
  S.bkKey = keep;
  throw last || new Error("合言葉が合いません。");
}

// 端末のデータが消えた時に、配信データ（メンバーに見えている方）から自分のデータとして取り戻す。
// 手書きと録音は配信に含まれないので戻らない。それ以外（公演・曲・歌割・指摘・総括）は戻る。
async function recoverFromDelivery() {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  try { await recoverInner(); }
  catch (e) { alert("取り込めませんでした。\n" + ((e && e.message) || e)); }
  } finally { recordingInboxRelease(); }
}
async function recoverInner() {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  if (!S.ghToken) { alert("先に自動公開のトークンを入れてください。"); return; }
  alert("配信データを探します。\n少し時間がかかります。");
  const list = await gh("/gists?per_page=100");
  if (!Array.isArray(list)) { alert("GitHubからの返事が想定と違います。"); return; }
  const cands = list.filter((g) => Object.keys(g.files || {}).some((n) => /^utacheck\.json$/i.test(n)));
  if (!cands.length) { alert("配信データが見つかりませんでした。"); return; }
  cands.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));

  let took = 0;
  for (const g0 of cands) {
    const label = (g0.description || "").replace(/^歌チェック\s*配信データ\s*\/?\s*/, "") || "（名前なし）";
    if (!confirm(`「${label}」\n更新 ${new Date(g0.updated_at).toLocaleString("ja-JP")}\n\nこれを取り込みますか？`)) continue;
    let d = null;
    for (let tryN = 0; tryN < 4 && !d; tryN++) {
      let raw;
      try { raw = JSON.parse((await gh("/gists/" + g0.id)).files["utacheck.json"].content); }
      catch (e) { alert("中身を読めませんでした。"); break; }
      if (!raw || !raw.enc) { d = raw; break; }
      const pw = prompt(`「${label}」の合言葉を入れてください。`
        + (tryN ? "\n（合いませんでした）" : ""), "");
      if (pw == null) break;
      for (const k of keyVariants(pw)) {
        try { d = await openJSON(raw, k); break; } catch (e) { /* 次の形を試す */ }
      }
    }
    if (!d) continue;
    mergeDelivery(d, g0, label);
    took++;
  }
  if (!took) { alert("何も取り込みませんでした。"); return; }
  S.viewer = false;
  S.pubNotes = [];
  sweep();
  // 戻した直後に「別の端末で更新されています」と誤解されないようにする
  S.bkSeen = Date.now(); S.bkAt = S.bkSeen; S.bkHash = bkSignature();
  otherAt = 0;
  save();
  alert(`取り込みました。\n公演${S.shows.length}件・曲${S.songs.length}件・記録${S.notes.length}件\n\n※手書きと録音は配信に含まれないため戻りません。`);
  location.reload();
  } finally { recordingInboxRelease(); }
}

// 配信データ1つぶんを、自分のデータとして足す（すでにある分は消さない）
function mergeDelivery(d, gist, label) {
  const source = gistRawSource(gist.files?.["utacheck.json"]?.raw_url);
  if (!source || source.id !== String(gist.id).toLowerCase()) throw new Error("配信元の接続リンクを確認できないため、取り込みを止めました。");
  (d.members || []).forEach((x) => addMember(x.name));
  if (d.rosters && Object.keys(d.rosters).length) S.rosters = d.rosters;
  if (Array.isArray(d.folderOrder) && d.folderOrder.length) S.folderOrder = d.folderOrder.slice();

  // グループを用意する（配信先の設定もそのまま引き継ぐ）
  let g = S.groups.find((x) => x.name === (d.groupName || label));
  if (!g) { g = { id: uid(), name: d.groupName || label, key: "" }; S.groups.push(g); }
  g.gistId = gist.id;
  g.src = source.url;

  // 公演（同じidがあれば残す）
  (d.shows || []).forEach((x) => {
    if (S.shows.some((y) => y.id === x.id)) return;
    S.shows.push(Object.assign({}, x, {
      absent: (x.absent || []).map((nm) => addMember(nm).id),
    }));
  });

  const lib = Array.isArray(d.lib) ? d.lib : null;
  const added = [];
  (d.songs || []).forEach((sg) => {
    const src = lib ? (lib[sg.libIdx] || { lines: [] }) : sg;
    const o = Object.assign(buildSong(src), {
      groupId: g.id, showId: sg.showId || S.showId, take: sg.take || 1,
    });
    S.songs.push(o); added.push(o);
  });
  (d.songs || []).forEach((sg, i) => { if (sg.fromIdx != null && added[sg.fromIdx]) added[i].from = added[sg.fromIdx].id; });

  // 指摘は「自分の記録」として入れる（読むだけの印は付けない）
  (d.notes || []).forEach((n) => {
    const so = added[n.songIdx];
    if (!so) return;
    S.notes.push({
      id: uid(), showId: n.showId || so.showId, songId: so.id, lineIdx: n.lineIdx,
      lineEnd: n.lineEnd || null, from: n.from, to: n.to,
      memberIds: (n.memberNames || []).map((nm) => addMember(nm).id),
      tags: n.tags || [], memo: n.memo || "", ...(n.hand ? {hand:JSON.parse(JSON.stringify(n.hand))} : {}), pitch: n.pitch || null,
      at: n.at != null ? n.at : null, ts: Date.now(),
    });
  });
  (d.memos || []).forEach((m) => {
    const so = added[m.songIdx];
    if (so && m.text) S.memos[(m.showId || so.showId) + "|" + so.id] = m.text;
  });
  (d.gsubs || []).forEach((x) => {
    const so = added[x.songIdx]; if (!so) return;
    const k = (x.showId || so.showId) + "|" + so.id;
    S.gsubs[k] = S.gsubs[k] || {};
    S.gsubs[k][x.block] = (x.names || []).map((nm) => addMember(nm).id);
  });
  (d.subs || []).forEach((x) => {
    const so = added[x.songIdx]; if (!so) return;
    const k = (x.showId || so.showId) + "|" + so.id;
    S.subs[k] = S.subs[k] || {};
    S.subs[k][x.lineIdx] = (x.names || []).map((nm) => addMember(nm).id);
  });
  if (d.focusShow && S.shows.some((x) => x.id === d.focusShow)) S.showId = d.focusShow;
}

async function restoreFromId() {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  const inp = prompt("戻したいバックアップのGistを指定します。\nURL か ID を貼ってください。\n例 https://gist.github.com/xxxx/abc123...", "");
  if (inp == null) return;
  const id = (String(inp).trim().split(/[/?#]/).filter(Boolean).pop() || "").trim();
  if (!id) { alert("IDが読み取れませんでした。"); return; }
  try {
    const full = await gh("/gists/" + id);
    const vers = [{ sha: "", at: full.updated_at }]
      .concat((full.history || []).map((h) => ({ sha: h.version, at: h.committed_at })));
    for (const v of vers) {
      let files = full.files;
      if (v.sha) { try { files = (await gh("/gists/" + id + "/" + v.sha)).files; } catch (e) { continue; } }
      if (!backupIndexFile(files)) continue;
      let raw; try { raw = await readCloudBackup(files); } catch (e) { continue; }
      let obj = null;
      for (let tryN = 0; tryN < 3 && !obj; tryN++) {
        if (raw && raw.enc) {
          const pw = prompt(`${new Date(v.at).toLocaleString("ja-JP")} の合言葉を入れてください。`
            + (tryN ? "\n（合いませんでした）" : ""), S.bkKey || "");
          if (pw == null) return;
          S.bkKey = pw.trim();
        }
        try { obj = await unpackWithPass(raw, S.bkKey, tryN > 0); }
        catch (e) {
          if (!e.badKey) { alert(`開けませんでした。\n\n${e.message}`); break; }
        }
      }
      if (!obj) continue;
      const st = fromBackup(obj.state);
      const when = new Date(obj.at || v.at).toLocaleString("ja-JP");
      const n = `公演${(st.shows || []).length}件・曲${(st.songs || []).length}件・記録${(st.notes || []).length}件`;
      if (!confirm(`${when}\n${n}\n\nこれで戻しますか？\n（「いいえ」でもっと古い版を見ます）`)) continue;
      const tk = S.ghToken, bkk = S.bkKey;
      Object.keys(S).forEach((k) => { delete S[k]; });
      Object.assign(S, st);
      S.ghToken = tk; S.bkGistId = id; if (bkk) S.bkKey = bkk;
      save(); await saveNow();
      if (saveErr) throw new Error("端末への保存が完了していません。空き容量を確認してください。");
      alert("戻しました。");
      location.reload();
      return;
    }
    alert("このGistから使える版が見つかりませんでした。");
  } catch (e) { alert("開けませんでした。\n" + ((e && e.message) || e)); }
  } finally { recordingInboxRelease(); }
}

// つなぎ先を選び直す。中身を入れ替えるか、こちらの内容を送るかを選べる。
async function pickTarget() {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  if (!S.ghToken) { alert("先にGitHubのトークンを入れてください。"); return; }
  let list;
  U.busy = "つなぎ先を探しています…"; render();
  try { list = await gh("/gists?per_page=100"); }
  catch (e) { U.busy = ""; render(); alert("GitHubに接続できませんでした。\n" + e.message); return; }
  U.busy = ""; render();
  const cands = (list || []).filter((g) => Object.keys(g.files || {}).some((n) => /backup/i.test(n)));
  if (!cands.length) { alert("つなぎ先が見つかりませんでした。\n「今すぐバックアップ」を押すと新しく作られます。"); return; }
  cands.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));

  for (const g of cands) {
    let n = "中身を読み取れません";
    let locked = false;
    try {
      const full = await gh("/gists/" + g.id);
      const obj = await unpackWithPass(await readCloudBackup(full.files), S.bkKey, true);
      const st = fromBackup(obj && obj.state);
      n = `公演${(st.shows || []).length}件・曲${(st.songs || []).length}件・記録${(st.notes || []).length}件`;
    } catch (e) {
      if (e && e.badKey) { locked = true; n = "合言葉がかかっています（選ぶと聞きます）"; }
    }
    const cur = g.id === S.bkGistId ? "（いまのつなぎ先）" : "";
    void locked;
    if (!confirm(`${g.id.slice(0, 7)}…${cur}\n${new Date(g.updated_at).toLocaleString("ja-JP")}\n${n}\n\nこれをつなぎ先にしますか？\n（「いいえ」で次の候補）`)) continue;

    const mine = `この端末は 公演${S.shows.length}件・曲${S.songs.length}件・記録${S.notes.length}件`;
    const useThere = confirm(`${mine}\n\nどちらの内容にしますか？\n\n「OK」＝ つなぎ先の内容にする（この端末の内容は置き換わります）\n「キャンセル」＝ この端末の内容を送る（つなぎ先が置き換わります）`);
    S.bkGistId = g.id;
    save();
    if (useThere) {
      S.bkSeen = 0;
      await restoreBackup(true);
    } else {
      S.bkHash = 0;                 // 送るべきものとして扱う
      if (!await doBackup(false)) return;
      alert("この端末の内容を送りました.\nもう一方の端末で「今すぐ揃える」を押してください。");
    }
    render();
    return;
  }
  alert("ほかに候補はありませんでした。");
  } finally { recordingInboxRelease(); }
}

async function findBackup() {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  try { await findBackupInner(); }
  catch (e) { alert("探せませんでした。\n" + ((e && e.message) || e)); }
  } finally { recordingInboxRelease(); }
}
async function findBackupInner() {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  alert("GitHubのバックアップを探します。\n少し時間がかかります。");
  if (!S.ghToken) { alert("先に自動公開のトークンを入れてください。"); return; }
  let list;
  try { list = await gh("/gists?per_page=100"); }
  catch (e) { alert("GitHubに接続できませんでした。\n" + e.message); return; }
  if (!Array.isArray(list)) { alert("GitHubからの返事が想定と違います。\nトークンに gist の権限が付いているか確認してください。"); return; }
  const isBk = (g) => Object.keys((g && g.files) || {}).some((n) => /backup/i.test(n))
    || /歌チェック|utacheck/i.test(g.description || "");
  const cands = (list || []).filter(isBk);
  if (!cands.length) {
    alert(`Gistは ${(list || []).length}件 見つかりましたが、\nバックアップらしいものはありませんでした。`);
    return;
  }
  cands.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  const fails = [];
  let seen = 0;
  for (const g of cands) {
    let full;
    try { full = await gh("/gists/" + g.id); }
    catch (e) { fails.push(`${g.id.slice(0, 7)}：開けません（${e.message}）`); continue; }
    // 最新の版と、過去の版を新しい順に
    const vers = [{ sha: "", at: full.updated_at }]
      .concat((full.history || []).map((h) => ({ sha: h.version, at: h.committed_at })));
    for (const v of vers) {
      let files = full.files;
      if (v.sha) {
        try { files = (await gh("/gists/" + g.id + "/" + v.sha)).files; }
        catch (e) { continue; }
      }
      if (!backupIndexFile(files)) continue;
      let obj = null;
      let raw = null;
      try { raw = await readCloudBackup(files); } catch (e) { continue; }
      // 合言葉が違うことがあるので、失敗したらその場で聞き直す（黙って飛ばさない）
      for (let tryN = 0; tryN < 3 && !obj; tryN++) {
        if (raw && raw.enc && (!S.bkKey || tryN > 0)) {
          const pw = prompt(`${new Date(v.at).toLocaleString("ja-JP")} のバックアップの合言葉を入れてください。`
            + (tryN ? "\n（合いませんでした）" : ""), S.bkKey || "");
          if (pw == null) break;
          S.bkKey = pw.trim();
        }
        try { obj = await unpackWithPass(raw, S.bkKey, tryN > 0); }
        catch (e) {
          if (!e.badKey) {                      // 合言葉の問題ではないので聞き直さない
            alert(`${new Date(v.at).toLocaleString("ja-JP")} の版は開けませんでした。\n\n${e.message}`);
            fails.push(`${g.id.slice(0, 7)}：${e.message}`);
            break;
          }
        }
      }
      if (!obj) continue;
      const st = fromBackup(obj && obj.state);
      const cnt = (st.shows || []).length + (st.songs || []).length + (st.notes || []).length;
      if (!cnt) continue;                       // 空の版は飛ばす
      seen++;
      const when = new Date(obj.at || v.at).toLocaleString("ja-JP");
      const n = `公演${(st.shows || []).length}件・曲${(st.songs || []).length}件・記録${(st.notes || []).length}件`;
      if (confirm(`${seen}件目\n\n${when}\n${n}\n\nこれを使いますか？\n（「いいえ」でもっと古い版を見ます）`)) {
        S.bkGistId = g.id;
        save();
        if (v.sha) {                            // 過去の版はその場で戻す
          const tk = S.ghToken, bk = S.bkGistId, bkk = S.bkKey;
          Object.keys(S).forEach((k) => { delete S[k]; });
          Object.assign(S, st);
          S.ghToken = tk; S.bkGistId = bk; if (bkk) S.bkKey = bkk;
          save(); await saveNow();
          if (saveErr) throw new Error("端末への保存が完了していません。空き容量を確認してください。");
          alert("戻しました。");
          location.reload();
        } else {
          await restoreBackup();
        }
        return;
      }
    }
  }
  alert(`中身のある版は ${seen}件 見つかりました。\n`
    + (fails.length ? `\n開けなかったもの:\n${fails.slice(0, 6).join("\n")}` : "")
    + `\n\nGist ${cands.length}件を調べました。`);
  } finally { recordingInboxRelease(); }
}

// 大容量でも1リクエストを小さく保つ。索引は全断片の保存後に切り替える。
const BACKUP_FILE = "utacheck-backup.json";
const BACKUP_PART_SIZE = 900000;
const BACKUP_MAX_PARTS = 128;
const backupPartName = name => /^utacheck-backup-part-[a-f0-9]{32}-\d{4}\.txt$/.test(name);
async function backupDigest(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,"0")).join("");
}
function cloudReadStageError(stage, error) {
  const kind = error?.name === 'TimeoutError' || error?.name === 'AbortError' ? '通信が時間切れになりました'
    : error instanceof TypeError || /Load failed|Failed to fetch|NetworkError/i.test(String(error?.message || '')) ? '通信を完了できませんでした（Load failed / network）'
    : Number.isInteger(error?.status) ? 'HTTP ' + error.status : '応答を取得・確認できませんでした';
  const e = new Error(stage + '：' + kind + '。');
  if (error?.status) e.status = error.status;
  return e;
}
async function backupFileText(file, stage = 'バックアップファイル') {
  if (!file) throw new Error("バックアップの一部が見つかりません。");
  if (!file.truncated && typeof file.content === "string") return file.content;
  const url = new URL(file.raw_url || "");
  if (url.protocol !== "https:" || url.hostname !== "gist.githubusercontent.com") throw new Error("バックアップの取得先が不正です。");
  // GitHubが返した、その版のraw_urlを使う。トークンは送らない。
  try {
    if(typeof startupCanCommunicate==='function'&&!startupCanCommunicate())throw new Error('recovery-network-held');
    const response = await fetch(url.href, {credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store",signal:AbortSignal.timeout(60000)});
    if (!response.ok) { const e = new Error('HTTP'); e.status = response.status; throw e; }
    return await response.text();
  } catch (e) { throw cloudReadStageError(stage + 'のraw取得', e); }
}
function backupIndexFile(files) {
  return files && (files[BACKUP_FILE] || files[Object.keys(files).find(name => /backup.*\.json$/i.test(name))]);
}
function validBackupParts(index) {
  return index && index.bk === 2 && index.format === "utacheck-parts"
    && Array.isArray(index.parts) && index.parts.length > 0 && index.parts.length <= BACKUP_MAX_PARTS
    && index.parts.every(p => p && backupPartName(p.name))
    && new Set(index.parts.map(p => p.name)).size === index.parts.length
    && Number.isSafeInteger(index.length) && index.length > 0 && index.length <= BACKUP_PART_SIZE * BACKUP_MAX_PARTS
    && /^[a-f0-9]{64}$/.test(index.sha256 || "");
}
async function readCloudBackupContent(files, readFile = backupFileText) {
  const content = await readFile(backupIndexFile(files), "バックアップ索引");
  const index = JSON.parse(content);
  if (index.bk !== 2) return content; // 旧版の1ファイル・暗号化形式もそのまま読める
  if (!validBackupParts(index)) throw new Error("バックアップの構成情報が壊れています。");
  const parts = [];
  // 全部同時に取得せず、スマホのメモリと通信負荷を抑える。
  for (const part of index.parts) {
    const text = await readFile(files[part.name] || {raw_url:part.raw_url}, "分割ファイル " + (parts.length + 1) + "/" + index.parts.length);
    if (text.length > BACKUP_PART_SIZE) throw new Error("バックアップの一部が不正です。");
    parts.push(text);
  }
  const joined = parts.join("");
  if (joined.length !== index.length || await backupDigest(joined) !== index.sha256) throw new Error("バックアップが欠けているか、壊れています。別の版から復元してください。");
  return joined;
}
const readCloudBackup = async files => JSON.parse(await readCloudBackupContent(files));
// Prepared material remains personal. Existing encrypted personal backups may
// continue, but no preparation may silently create an unencrypted/new target.
const PRIVATE_PREPARATION_BACKUP_MESSAGE = '本人用の準備を保護するため、既存の暗号化バックアップ先を確認できるまで送信を停止しています。端末の内容は保持しています。';
function privatePreparationBackupRequired() {
  const receipts = S.privatePreparations;
  return !!receipts && (typeof receipts !== 'object' || Array.isArray(receipts) || Object.keys(receipts).length > 0);
}
function privatePreparationBackupReady() {
  return typeof S.bkGistId === 'string' && !!S.bkGistId.trim()
    && typeof S.bkKey === 'string' && !!S.bkKey.trim();
}
function privatePreparationReceiptsMatch(incoming) {
  if (!privatePreparationBackupRequired()) return true;
  const local = S.privatePreparations, remote = incoming?.privatePreparations;
  if (!local || typeof local !== 'object' || Array.isArray(local) || !remote || typeof remote !== 'object' || Array.isArray(remote)) return false;
  return Object.keys(local).every(id => {
    const receipt = local[id];
    return receipt && typeof receipt === 'object' && !Array.isArray(receipt)
      && /^[a-f0-9]{64}$/.test(receipt.sha256 || '')
      && ['recording-schedule', 'recording-addition', 'recording-update', 'live-addition', 'recording-song', 'material-update', 'live-update', 'original-excel'].includes(receipt.type)
      && Object.prototype.hasOwnProperty.call(remote, id)
      && remote[id]?.sha256 === receipt.sha256 && remote[id]?.type === receipt.type;
  });
}
async function uploadCloudBackup(content) {
  const personal = privatePreparationBackupRequired(), target = S.bkGistId, key = S.bkKey, token = S.ghToken;
  const guard = () => {
    if (target && (S.bkGistId !== target || S.bkKey !== key || S.ghToken !== token)) throw new Error('バックアップ先が変わったため保存を止めました。');
    if (personal && (!privatePreparationBackupReady() || typeof token !== 'string' || !token.trim()
        || S.bkGistId !== target || S.bkKey !== key || S.ghToken !== token))
      throw new Error(PRIVATE_PREPARATION_BACKUP_MESSAGE);
  };
  guard();
  if (personal) {
    try {
      const envelope = JSON.parse(content);
      if (!envelope || envelope.enc !== 1 || Object.keys(envelope).sort().join(',') !== 'data,enc,iv,salt'
          || typeof envelope.salt !== 'string' || typeof envelope.iv !== 'string' || typeof envelope.data !== 'string'
          || b64d(envelope.salt).length !== 16 || b64d(envelope.iv).length !== 12 || b64d(envelope.data).length < 16) throw new Error('invalid');
      // A cosmetic enc flag is insufficient: verify this is genuine ciphertext
      // under this device's already-existing backup key before any network read.
      const packed = await openJSON(envelope, key);
      if (!packed || packed.bk !== 1 || typeof packed.z !== 'boolean' || typeof packed.data !== 'string') throw new Error('invalid');
    } catch (_) { throw new Error(PRIVATE_PREPARATION_BACKUP_MESSAGE); }
    guard();
  }
  let previous = {};
  if (S.bkGistId) {
    try {
      const prior = await gh("/gists/" + S.bkGistId, {signal:AbortSignal.timeout(60000)});
      guard();
      if (prior.public !== false || prior.id !== target) throw new Error('既存の非公開バックアップ先を確認できません。');
      previous = prior.files || {};
    }
    catch (e) { if (personal) throw new Error(PRIVATE_PREPARATION_BACKUP_MESSAGE); throw e; }
  }
  const oldIndexFile = backupIndexFile(previous);
  const oldIndex = oldIndexFile ? JSON.parse(await backupFileText(oldIndexFile)) : null;
  if (oldIndex?.bk === 2 && !validBackupParts(oldIndex)) throw new Error("現在のバックアップを確認できません。ファイルに保存してから再試行してください。");
  const oldParts = oldIndex?.bk === 2 ? oldIndex.parts.map(p => p.name) : [];
  const pending = S.bkPendingParts?.gistId === S.bkGistId ? S.bkPendingParts.names || [] : [];
  const write = async files => {
    guard();
    const opts = {signal:AbortSignal.timeout(60000),method:S.bkGistId ? "PATCH" : "POST",
      body:JSON.stringify(S.bkGistId ? {files} : {description:"歌チェック バックアップ",public:false,files})};
    const result = await gh(S.bkGistId ? "/gists/" + S.bkGistId : "/gists", opts);
    guard();
    if (personal && result.id !== target) throw new Error(PRIVATE_PREPARATION_BACKUP_MESSAGE);
    if (!result.id) throw new Error("保存先を確認できませんでした。");
    if (!S.bkGistId) { S.bkGistId = result.id; save(); }
    return result;
  };
  // 削除対象は前回成功分と、この端末の中断分だけ。他端末の送信中断片には触れない。
  const discard = {};
  let saved;
  if (content.length <= BACKUP_PART_SIZE) {
    saved = await write({...discard, [BACKUP_FILE]:{content}});
  } else {
    const count = Math.ceil(content.length / BACKUP_PART_SIZE);
    if (count > BACKUP_MAX_PARTS) throw new Error("バックアップが非常に大きいため、今回は「ファイルに保存」を使用してください。");
    const generation = crypto.randomUUID().replace(/-/g, "");
    const parts = Array.from({length:count}, (_,i) => ({name:`utacheck-backup-part-${generation}-${String(i+1).padStart(4,"0")}.txt`}));
    const index = {bk:2,format:"utacheck-parts",length:content.length,sha256:await backupDigest(content),parts};
    // 前回の中断ファイルだけ先に片付け、失敗を繰り返しても不要な断片が増えないようにする。
    // Previous and interrupted generations remain available for recovery.
    S.bkPendingParts = {gistId:S.bkGistId,names:parts.map(p=>p.name)}; save();
    for (let i=0;i<count;i++) {
      const part = parts[i];
      const uploaded = await write({[part.name]:{content:content.slice(i*BACKUP_PART_SIZE,(i+1)*BACKUP_PART_SIZE)}});
      S.bkPendingParts.gistId = S.bkGistId; save();
      // 300ファイルで一覧が省略されても、保存した版のURLから復元できる。
      part.raw_url = uploaded.files?.[part.name]?.raw_url;
    }
    saved = await write({...discard, [BACKUP_FILE]:{content:JSON.stringify(index)}});
  }
  const verifyTarget = target || saved.id;
  const verified = await gh("/gists/" + verifyTarget, {signal:AbortSignal.timeout(60000)});
  guard();
  if (verified.id !== verifyTarget || verified.public !== false) throw new Error("既存の非公開バックアップ先を確認できません。");
  if (await readCloudBackupContent(verified.files) !== content) throw new Error("保存内容の照合に失敗しました。もう一度バックアップしてください。");
  guard();
  delete S.bkPendingParts;
}

let backupInFlight = false, backupRetryAt = 0;
function renderBackupStatus() {
  if (U.view === "setup" || U.view === "recsetup") render(true);
}
async function inspectCloudBackup() {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  if (backupInFlight || syncing || manualSync || preview || VIEW() || U.showRecovery) return;
  if (!S.ghToken || !S.bkGistId) { alert('クラウドのつなぎ先がありません。設定は変更していません。'); return; }
  syncing = true;
  try {
    // 読取専用の確認ではダウンロードを始めない。iPhoneで画面遷移と
    // 扱われると、直後のAPI通信が中断される可能性がある。
    // ファイル保存は独立した操作とし、この操作では端末内容も置き換えない。
    // 手動送信・checkOther・復元・鍵入力を呼ばない読取専用経路。
    const obj = await readSyncBackup(S.bkGistId);
    const local = (S.shows || []).filter(x => !x.hidden).map(x => x.name || '').join('、');
    const cloud = (obj.state.shows || []).filter(x => !x.hidden).map(x => x.name || '').join('、');
    syncReadReport = 'クラウド確認（送信・復元なし）\nこの端末の公演：' + local + '\nクラウドの公演：' + cloud;
    render(); alert(syncReadReport);
  } catch (e) {
    syncReadReport = 'クラウドを確認できませんでした（送信・復元はしていません）。\n' + e.message;
    render(); alert(syncReadReport);
  } finally { syncing = false; }
  } finally { recordingInboxRelease(); }
}
async function backupWithCloudCheck() {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  if (backupInFlight || syncing || manualSync || preview || VIEW() || U.showRecovery) return;
  // 読取や競合解決の前に、この端末を独立したファイルで保全する。
  if (!await backupToFile()) return;
  if (!S.ghToken) return;
  if (!S.bkGistId) { await doBackup(false); return; }
  await syncNow();
  } finally { recordingInboxRelease(); }
}
async function doBackup(silent) {
  if(typeof startupCanCommunicate==='function'&&!startupCanCommunicate())return false;
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  if (backupInFlight || syncing || preview || VIEW() || U.showRecovery) return false;
  if (S.privatePreparations && privatePreparationBackupRequired() && !privatePreparationBackupReady()) {
    S.bkError = PRIVATE_PREPARATION_BACKUP_MESSAGE;
    renderBackupStatus();
    if (!silent) alert(PRIVATE_PREPARATION_BACKUP_MESSAGE);
    return false;
  }
  if (!S.ghToken) { if (!silent) return backupToFile(); return false; }
  if (silent && !S.bkGistId) return false;
  backupInFlight = true;
  S.bkError = ""; renderBackupStatus();
  try {
    commitFields();
    const target = S.bkGistId || "", token = S.ghToken;
    if (target) {
      const cloud = await readSyncBackup(target);
      if (S.bkGistId !== target || S.ghToken !== token) throw new Error("つなぎ先が変わりました。保存せずに中止しました。");
      if (!(Number(S.bkSeen) > 0) || Number(cloud.at) > Number(S.bkSeen)) {
        otherAt = Number(cloud.at);
        throw new Error("クラウドの内容を先に確認してください。手元からは送信していません。");
      }
      if (!hasBackupWork(backupState()) && hasBackupWork(cloud.state)) throw new Error("手元のデータが空に近いため、クラウドへの上書きを止めました。");
    } else if (!hasBackupWork(backupState())) {
      throw new Error("保存するデータがありません。既存のバックアップを先に確認してください。");
    }
    const snapshot = backupState(), at = Date.now(), signature = backupSignature(snapshot);
    const content = JSON.stringify(await packBackup(snapshot, at));
    if ((S.bkGistId || "") !== target || S.ghToken !== token) throw new Error("つなぎ先が変わりました。保存せずに中止しました。");
    await uploadCloudBackup(content);
    S.bkAt = at; S.bkSeen = at; S.bkHash = signature; S.bkError = "";
    backupRetryAt = 0;
    save();
    if (!silent) alert("クラウドにバックアップしました。");
    return true;
  } catch (e) {
    S.bkError = e.name === "TimeoutError" ? "通信が時間切れになりました。再試行してください。" : (e.message || "保存できませんでした。");
    backupRetryAt = Date.now() + 60000;
    save();
    if (!silent) alert("バックアップできませんでした。\n" + S.bkError);
    return false;
  } finally {
    backupInFlight = false; renderBackupStatus();
  }
  } finally { recordingInboxRelease(); }
}

async function restoreBackup(silent) {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  if (!S.ghToken || !S.bkGistId) { alert("バックアップがありません。"); return; }
  try {
    const g = await gh("/gists/" + S.bkGistId);
    const raw = await readCloudBackup(g.files);
    let obj = null;
    for (let tryN = 0; tryN < 4 && !obj; tryN++) {
      try { obj = await unpackWithPass(raw, S.bkKey, true); }
      catch (e) {
        if (!e.badKey) throw e;                 // 合言葉以外の理由はそのまま知らせる
        if (!raw || !raw.enc) throw e;
        const pw = prompt("このバックアップの合言葉を入れてください。"
          + (tryN ? "\n（合いませんでした）" : ""), S.bkKey || "");
        if (pw == null) return;                 // やめた
        S.bkKey = pw.trim();
      }
    }
    if (!obj) { alert("合言葉が合わないため、戻せませんでした。"); return; }
    const st = fromBackup(obj.state);
    const when = new Date(obj.at || 0).toLocaleString("ja-JP");
    if (!silent && !confirm(`${when} のバックアップから戻します。\n公演${(st.shows || []).length}件・曲${(st.songs || []).length}件・記録${(st.notes || []).length}件\n\n今この端末にある内容は置き換わります。よろしいですか？`)) return;
    const tk = S.ghToken, bk = S.bkGistId, bkk = S.bkKey;
    Object.keys(S).forEach((k) => { delete S[k]; });
    Object.assign(S, st);
    S.ghToken = tk; S.bkGistId = bk; if (bkk) S.bkKey = bkk;
    save(); await saveNow();
    if (saveErr) throw new Error("端末への保存が完了していません。空き容量を確認してください。");
    alert(silent
      ? `${when} の内容を取り込みました。\nこの端末でも編集できます。\n\n※ 同時に2台で書き換えると、あとから送った方で上書きされます。`
      : "戻しました。");
    location.reload();
  } catch (e) {
    alert("戻せませんでした。\n" + e.message);
  }
  } finally { recordingInboxRelease(); }
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type: (type || "text/plain") + ";charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 60000);
}
async function backupToFile() {
  try {
    commitFields();
    const d = new Date();
    const nm = `歌チェック_${d.getFullYear()}${String(d.getMonth()+1).padStart(2,"0")}${String(d.getDate()).padStart(2,"0")}_${String(d.getHours()).padStart(2,"0")}${String(d.getMinutes()).padStart(2,"0")}.json`;
    download(nm, JSON.stringify(await packBackup()), "application/json");
    S.bkFileAt = Date.now(); save(); renderBackupStatus();
    return true;
  } catch (e) { alert("ファイルを作成できませんでした。\n" + e.message); return false; }
}
/* ---- 追加専用ファイル：現在の内容を保持して録音資料だけを追記 ---- */
function recordingAdditionScopedMembers(s, p, matches) {
  const norm = x => String(x || '').replace(/﨑/g, '崎').replace(/\s/g, '');
  const groupName = norm(p.group.name);
  const groupIds = new Set((s.groups || []).filter(g => norm(g.name) === groupName).map(g => g.id));
  if (!groupIds.size) return [];
  const rosterKeys = Object.keys(s.rosters || {}).filter(name => norm(name) === groupName);
  if (rosterKeys.length !== 1 || !Array.isArray(s.rosters[rosterKeys[0]])) return [];
  const names = new Set(s.rosters[rosterKeys[0]].map(norm));
  const referenced = new Set();
  const add = ids => { if (Array.isArray(ids)) for (const id of ids) referenced.add(id); };
  // 配信先の変更では所属を推測しない。既存の所属・名簿・曲内IDを併せて確認する。
  for (const song of [...(s.songs || []), ...(s.rsongs || [])]) {
    if (!groupIds.has(song.groupId)) continue;
    add(song.roster);
    for (const ids of Object.values(song.blocks || {})) add(ids);
    for (const line of song.lines || []) for (const field of ['parts', 'main', 'extra']) add(line[field]);
  }
  return matches.filter(m => names.has(norm(m.name)) && referenced.has(m.id));
}
function mergeRecordingAddition(current, packet, options = {}) {
  const fail = text => { throw new Error(text); };
  if (!packet || packet.app !== 'utacheck-recording-addition' || packet.version !== 1) fail('追加専用ファイルではありません。バックアップは選択しないでください。');
  const clone = x => JSON.parse(JSON.stringify(x));
  const norm = x => String(x || '').replace(/﨑/g, '崎').replace(/\s/g, '');
  const p = clone(packet), s = clone(current);
  if (!p.group?.id || !Array.isArray(p.members) || !Array.isArray(p.songs) || !Array.isArray(p.plan?.slots) || !Array.isArray(p.roster)) fail('追加資料の形式が不正です。');
  if (p.group.gistId || p.group.src || p.group.key || !p.group.nopub) fail('配信先を含む資料は追加できません。');
  if (!p.songs.length || !p.plan.slots.length) fail('曲または予定が空です。');
  for (const k of ['groups', 'members', 'rsongs']) s[k] = s[k] || [];
  s.rosters = s.rosters || {}; s.plan = s.plan || {slots: []}; s.plan.slots = s.plan.slots || [];
  if (s.groups.some(x => x.id === p.group.id)) fail('この追加資料のグループは既にあります。重複追加していません。');
  if (options.strictMemberIdentity === true && s.groups.some(x => norm(x.name) === norm(p.group.name))) fail('既存グループと同じ表示名のため、非公開資料の追加を停止しました。');
  const mapping = {}, newMembers = [];
  for (const m of p.members) {
    if (!m.id || !norm(m.name) || mapping[m.id]) fail('メンバー資料が不正です。');
    const boundId = p.memberBindings?.[m.id];
    if (boundId != null) {
      // 管理者の現在データで確認したID対応だけを使用。プレビューIDへ読み替えない。
      const matches = s.members.filter(x => x.id === boundId);
      if (typeof boundId !== 'string' || matches.length !== 1 || norm(matches[0].name) !== norm(m.name)) fail('確認済みメンバーIDと現在の表示名が一致しません。追加していません。');
      if (Object.values(mapping).includes(boundId)) fail('同じメンバーIDへ複数の対応があります。追加していません。');
      mapping[m.id] = boundId;
    } else {
      if (p.memberBindings) fail('確認済みメンバーIDの対応が不足しています。追加していません。');
      if (options.strictMemberIdentity === true) {
        const exact = s.members.filter(x => x.id === m.id);
        if (exact.length > 1 || (exact.length === 1 && norm(exact[0].name) !== norm(m.name))) fail('メンバーIDと氏名が一致しません。追加していません。');
        mapping[m.id] = m.id;
        if (!exact.length) newMembers.push(m);
        continue;
      }
      let matches = s.members.filter(x => norm(x.name) === norm(m.name) || norm(x.name).startsWith(norm(m.name)));
      if (matches.length > 1) {
        matches = recordingAdditionScopedMembers(s, p, matches);
        if (matches.length !== 1) fail('メンバー名が曖昧です。追加していません。');
      }
      if (matches.length) {
        const targetId = matches[0].id;
        if (typeof targetId !== 'string' || !targetId || s.members.filter(x => x.id === targetId).length !== 1) fail('メンバーIDが競合しています。追加していません。');
        mapping[m.id] = targetId;
      }
      else { if (s.members.some(x => x.id === m.id)) fail('メンバーIDが競合しています。'); mapping[m.id] = m.id; newMembers.push(m); }
    }
    if (Object.keys(mapping).some(id => id !== m.id && mapping[id] === mapping[m.id])) fail('同じメンバーIDへ複数の対応があります。追加していません。');
  }
  const remap = ids => { if (!Array.isArray(ids) || ids.some(id => !mapping[id])) fail('担当メンバーが不明です。'); return ids.map(id => mapping[id]); };
  const ids = new Set(), titles = new Set();
  for (const so of p.songs) {
    if (!so.id || !so.title || !Array.isArray(so.lines) || so.groupId !== p.group.id) fail('曲資料が不正です。');
    if (ids.has(so.id) || titles.has(so.title) || s.rsongs.some(x => x.id === so.id || options.strictMemberIdentity !== true && x.title === so.title)) fail('同名曲または曲IDが既にあります。重複追加していません。');
    ids.add(so.id); titles.add(so.title); so.roster = remap(so.roster);
    for (const k of Object.keys(so.blocks || {})) so.blocks[k] = remap(so.blocks[k]);
    for (const l of so.lines) for (const k of ['parts','main','extra']) l[k] = remap(l[k]);
  }
  const slotIds = new Set();
  for (const y of p.plan.slots) {
    if (!y.id || slotIds.has(y.id) || !/^\d{4}-\d{2}-\d{2}$/.test(y.date || '') || !y.day || !Number.isFinite(y.at) || !(y.min > 0)) fail('予定の日付・時刻・IDが不正です。');
    slotIds.add(y.id);
    for (const x of s.plan.slots) {
      if (x.id === y.id) fail('予定IDが既にあります。');
      if (!x.date && !x.day) fail('既存予定の日付が不明です。既存実績は変更せず、追加を停止しました。');
      if (!Number.isFinite(x.at) || !Number.isFinite(x.min)) fail('既存予定の開始時刻が不明です。追加を停止しました。');
      const same = x.date ? x.date === y.date : x.day === y.day;
      if (same && Math.max(x.at,y.at) < Math.min(x.at+x.min,y.at+y.min)) fail('既存予定と重なります。追加していません。');
    }
    for (const z of p.plan.slots) if (z !== y && z.date === y.date && Math.max(z.at,y.at) < Math.min(z.at+z.min,y.at+y.min)) fail('追加資料内の予定が重なります。');
  }
  if (s.plan.slots.length && ['year','timezone'].some(k => s.plan[k] != null && s.plan[k] !== p.plan[k])) fail('既存予定の年またはタイムゾーンが異なります。');
  s.groups.push({...p.group, recordingOnly:true}); s.members.push(...newMembers); s.rsongs.push(...p.songs);
  if (!(p.group.name in s.rosters)) s.rosters[p.group.name] = p.roster;
  const hadSlots = s.plan.slots.length; s.plan.slots.push(...p.plan.slots);
  if (!hadSlots) for (const k of ['start','year','timezone','source']) s.plan[k] = p.plan[k];
  s.plan.songIds = [...new Set([...(s.plan.songIds || []), ...p.songs.map(x => x.id)])];
  return {state:s, songs:p.songs.length, slots:p.plan.slots.length};
}
function chooseRecordingAddition() {
  const input = document.createElement('input'); input.type = 'file'; input.accept = '.json,application/json';
  input.onchange = withRecordingInboxEditor(async () => {
    if (!input.files[0]) return;
    try {
      commitFields();
      const packet = JSON.parse(await input.files[0].text());
      const checked = mergeRecordingAddition(S, packet);
      if (!confirm(`${checked.songs}曲・${checked.slots}枠を追加します。\n既存の歌詞・指摘・手書き・配信先・録音実績は保持します。\n追加しますか？`)) return;
      // 確認後にも最新版を検証。全体バックアップの復元は行わない。
      const result = mergeRecordingAddition(S, packet), before = JSON.parse(JSON.stringify(S));
      for (const k of ['groups','members','rsongs','rosters','plan']) S[k] = result.state[k];
      save(); await saveNow();
      if (saveErr) { for (const k of ['groups','members','rsongs','rosters','plan']) S[k] = before[k]; save(); render(); throw new Error('端末への保存に失敗しました。追加前の状態へ戻しました。'); }
      render(); alert(`追加しました。${result.songs}曲・${result.slots}枠。\n既存の内容は保持しています。`);
    } catch (e) { alert('追加できませんでした。\n' + e.message); }
  });
  input.click();
}

function chooseBackupFile() {
  const input = document.createElement("input");
  input.type = "file"; input.accept = ".json,application/json";
  input.onchange = () => { if (input.files[0]) restoreBackupFile(input.files[0]); };
  input.click();
}
async function restoreBackupFile(file) {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  let ownsRecoveryFileRead=false;
  try {
  try {
    const held=startupRecoveryNetworkHold;let fileBaseline;
    if(held){
      if(recoveryShowFileReading||recoveryShowAdditionBusy||!recoveryOriginalBackupCanRead())throw new Error('復旧資料を取り込める状態ではありません。現在の作業を保持しています。');
      if(REC||(U.sheet&&sheetHasInput()))throw new Error('録音または書きかけの指摘を終えてから取り込んでください。');
      recoveryShowFileReading=true;ownsRecoveryFileRead=true;
      await saveNow();if(saveErr)throw new Error('現在の作業の保存を確認できません。取り込んでいません。');
      fileBaseline=await recoveryOriginalBackupSnapshot();
    }
    if(held&&(!Number.isSafeInteger(file?.size)||file.size<=0||file.size>20*1024*1024))
      throw new Error('救出ファイルの大きさを確認できません。取り込んでいません。');
    let sourceText;
    try{sourceText=await file.text();}catch(error){if(held)throw new Error('救出ファイルを読み取れません。現在の作業を保持しています。');throw error;}
    let raw;
    try{raw=JSON.parse(sourceText);}catch(error){if(held)throw new Error('救出ファイルの形式を確認できません。取り込んでいません。');throw error;}
    if(held){
      if(!recoveryOriginalBackupCanRead()||await recoveryOriginalBackupSnapshot()!==fileBaseline)
        throw new Error('ファイル確認中に編集または保存内容が変わったため中止しました。現在の作業を保持しています。');
      if(raw?.app!=='utacheck-recovered-shows-addition')throw new Error('現在の資料を保持するため、公演・指摘の救出用追加ファイルを選んでください。');
      await recoveryImportShowAddition(sourceText,raw);return;
    }
    let obj;
    try { obj = await unpackWithPass(raw, S.bkKey, true); }
    catch (e) {
      if (!e.badKey) throw e;
      const pw = prompt("バックアップの合言葉を入れてください。", "");
      if (pw == null) return;
      obj = await unpackWithPass(raw, pw, false);
    }
    if (obj?.app !== "utacheck" || !obj.state) throw new Error("歌チェックのバックアップではありません。");
    const st = fromBackup(obj.state);
    if (!Array.isArray(st.songs) || !Array.isArray(st.notes)) throw new Error("バックアップの中身が不正です。");
    if (!confirm(`このファイルから復元します。公演${(st.shows || []).length}件・曲${st.songs.length}件・指摘${st.notes.length}件。\n現在の内容を置き換えますか？`)) return;
    if (!await automaticBackupBeforeEdit('file-restore')) return false;
    const token = S.ghToken, target = S.bkGistId, pass = S.bkKey;
    Object.keys(S).forEach(k => delete S[k]); Object.assign(S, st);
    S.ghToken = token; S.bkGistId = target; S.bkKey = pass;
    S.bkHash = null; S.bkError = "";
    U.view = "setup"; U.songIdx = 0; U.sheet = null; U.menu = null;
    save(); await saveNow();
    if (saveErr) throw new Error("端末に保存できません。空き容量を確認してください。");
    render(); alert("ファイルから復元しました。");
  } catch (e) { alert("復元できませんでした。\n" + e.message); }
  finally{if(ownsRecoveryFileRead)recoveryShowFileReading=false;}
  } finally { recordingInboxRelease(); }
}

/* ---- 受け取り：配信されたものを取り込む ---- */
const srcUrl = () => latestRaw(S.src) || "./setlist.json";

let syncErr = "", syncAt = 0, syncBackoff = 0, justUpdated = 0, askedKey = false;
let memberReadSequence = 0, acceptedMemberRead = 0;
let activeMemberRead = null;
// Legacy viewers may have an existing IndexedDB save. Keep its normal
// write gate and storage; only share the receive/display safeguards.
function memberLinkedViewer() {
  return !!S.linkSrc && !!S.src && VIEW() && !S.ghToken && !S.bkGistId && !preview
    && latestRaw(S.linkSrc) === latestRaw(S.src);
}
async function fetchSetlist(request = ++memberReadSequence) {
  if(typeof memberReaderActive==='function' && memberReaderActive()){
    if (!VIEW() || !S.src || S.src !== S.linkSrc) return null;
  } else if(typeof startupCanCommunicate==='function'&&!startupCanCommunicate())return null;
  const u = srcUrl();
  const state = S, key = S.key;
  const current = () => request >= acceptedMemberRead && S === state && srcUrl() === u && S.key === key;
  if (!u) { syncErr = "つなぎ先がありません。接続リンクを開き直してください。"; return null; }
  const url = u + (u.includes("?") ? "&" : "?") + "t=" + Date.now();
  // Bound a stalled download, including a response whose body never ends.
  // Keep the last received copy usable while the new one is unavailable.
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller && setTimeout(() => controller.abort(), 45000);
  try {
    const r = await fetch(url, { cache: "no-store", credentials:"omit", referrerPolicy:"no-referrer",
      ...(controller ? {signal:controller.signal} : {}) });
    if (!current()) return null;
    if (!r.ok) {
      if (r.status === 403 || r.status === 429) syncBackoff = Date.now() + 120000;
      syncErr = r.status === 404
        ? "配信元が見つかりません（404）。リンクが古いかもしれません。"
        : r.status === 403 ? "取得を断られました（403）。少し待つと直ることがあります。"
        : "取得できませんでした（" + r.status + "）。";
      return null;
    }
    let d = await r.json();
    if (!current()) return null;
    if (d && d.enc) {
      if (!S.key) { syncErr = "合言葉が必要です。"; return "nokey"; }
      if (!crypto || !crypto.subtle) { syncErr = "この端末では合言葉を解けません。"; return "badkey"; }
      try { d = await openJSON(d, key); } catch (e) { if (!current()) return null; syncErr = "合言葉が違います。"; return "badkey"; }
    }
    if (!current()) return null;
    if (!(d && Array.isArray(d.songs))) { syncErr = "配信の中身が空です。配信元で「今すぐ送信」を押してもらってください。"; return null; }
    if (memberLinkedViewer()) {
      // Reject an incomplete reply before replacing the last received screen.
      const shows = Array.isArray(d.shows) ? new Set(d.shows.map(sw => sw?.id)) : null;
      if ((d.lib != null && !Array.isArray(d.lib)) || d.songs.some(row => {
        const entry = d.lib ? d.lib[row?.libIdx] : row;
        return !row || !Array.isArray(entry?.lines) || (shows && row.showId && !shows.has(row.showId));
      })) {
        syncErr = "配信データを読み取れませんでした。もう一度読み込んでください。";
        return null;
      }
    }
    if (d.songs.length) acceptedMemberRead = request;
    syncErr = ""; syncAt = Date.now(); S.syncAt = syncAt; syncBackoff = 0;
    return d;
  } catch (e) {
    if (!current()) return null;
    syncErr = controller?.signal.aborted ? "読み込みに時間がかかっています。もう一度お試しください。"
      : "通信できませんでした。電波とネットワークの制限を確認してください。";
    return null;
  } finally { if (controller) clearTimeout(timer); }
}

// 受け取り専用の端末で、つなぎ先が変わった時に前のグループを消す
function resetForNewSource() {
  if (S.groups.some((g) => g.gistId)) return; // 配信元の端末では絶対に消さない
  // A member link replaces received LIVE copies, never personal REC/media.
  S.songs = []; S.notes = []; S.pubNotes = []; S.memos = {};
  const nid = uid();
  S.shows = [{ id: nid, name: todayLabel(), ts: Date.now() }];
  S.showId = nid; S.setlistVer = 0; U.songIdx = 0;
  U.summaryReturn = null; U.lyricTarget = null; U.summaryScroll = null;
  U.memberShowChosen = false;
}

function applySetlist(d) {
  if (!VIEW()) return;
  // Member publications are LIVE data. A previously opened personal REC view
  // must not hide the show picker or point lyric navigation at personal songs.
  // Keep all REC songs, notes, recordings and plan state intact.
  S.recMode = false;
  const initialSource = !S.songs.length || !!(d.groupName && S.srcGroup && d.groupName !== S.srcGroup);
  const currentSelection = S.showId;
  const reading = !initialSource && typeof memberLinkedViewer === "function" && memberLinkedViewer()
    && U.memberShowChosen && U.view === "live" && !U.picker ? song() : null;
  const matchesReading = row => row.showId === reading.showId && row.title === reading.title &&
    (row.take || 1) === (reading.take || 1);
  const uniqueReading = reading && S.songs.filter(matchesReading).length === 1;
  const catalog = !initialSource && (U.view === "setup" || U.view === "live" && U.picker)
    ? {view:U.view, picker:U.picker, song:U.picker ? song() : null, index:U.songIdx} : null;
  const summaryContext = VIEW() && ["summary","absent"].includes(U.view) && S.songs.length
    && (!d.groupName || !S.srcGroup || d.groupName === S.srcGroup)
    ? {view:U.view, showId:S.showId, memberName:(member(U.sumOpen) || {}).name} : null;
  if (!S.groups.some((g) => g.gistId)) { S.songs = []; S.memos = {}; S.pubNotes = []; }
  S.songs = [];
  S.sourceMemberNames = (d.members || []).map(x => x.name).filter(Boolean);
  (d.members || []).forEach((x) => addMember(x.name));
  if (d.version) {
    if (S.pubAt && d.version !== S.pubAt) justUpdated = Date.now();   // 中身が変わった合図
    S.pubAt = d.version;
  }
  if (d.rosters && Object.keys(d.rosters).length) S.rosters = d.rosters;
  if (d.groupOrder && d.groupOrder.length) S.groupOrder = d.groupOrder;
  if (Array.isArray(d.folderOrder)) S.folderOrder = d.folderOrder.slice();
  S.pubAlert = d.alert || null;
  // 受け取った名簿に、その曲に出てこない人が混ざっていたら削る（古い配信への備え）
  const trimRoster = (o) => {
    const used = [];
    Object.keys(o.blocks || {}).forEach((b) => (o.blocks[b] || []).forEach((x) => { if (!used.includes(x)) used.push(x); }));
    o.lines.forEach((l) => {
      if (/^(?:全|zenn\b)/i.test(l.label || "")) return;
      (l.parts || []).forEach((x) => { if (!used.includes(x)) used.push(x); });
    });
    if (!used.length || used.length >= (o.roster || []).length) return;
    o.roster = used;
    o.lines.forEach((l) => { if (/^(?:全|zenn\b)/i.test(l.label || "")) l.parts = used.slice(); });
    o.sig = songSig(o);
  };

  const added = [];
  const lib = Array.isArray(d.lib) ? d.lib : null;
  (d.songs || []).forEach((sg) => {
    const src = lib ? (lib[sg.libIdx] || { lines: [] }) : sg;
    const o = Object.assign(buildSong(src), { groupId: S.groupId, showId: sg.showId || S.showId, take: sg.take || 1 });
    trimRoster(o);
    S.songs.push(o); added.push(o);
  });
  // Keep the scroll identity only. Lyrics, assignments and notes always
  // come from the new publication, even when song order changes.
  if (uniqueReading) {
    const matches = added.filter(matchesReading);
    if (matches.length === 1) matches[0].id = reading.id;
  }
  (d.songs || []).forEach((sg, i) => { if (sg.fromIdx != null && added[sg.fromIdx]) added[i].from = added[sg.fromIdx].id; });
  S.setlistVer = d.version || Date.now();
  // The connection chosen on this device is authoritative. Published metadata
  // must never redirect a member to another Gist (including a stale backup URL).
  if (S.src) S.src = latestRaw(S.src);
  if (d.groupName) { const g = group(); if (g && g.id) g.name = d.groupName; S.srcGroup = d.groupName; }

  // VIEW() limits this receive operation to a member or an explicit preview.
  // 受け取り側は、届いた内容だけにする。公演も届いたものに置き換える。
  reconcileReceivedNotes(d.notes);

  S.memos = {};
  (d.memos || []).forEach((m) => {
    const so = S.songs[m.songIdx];
    if (so) S.memos[(m.showId || so.showId) + "|" + so.id] = m.text;
  });

  if (Array.isArray(d.shows)) {
    S.shows = d.shows.map((x) => Object.assign({}, x, {
      absent: (x.absent || []).map((nm) => addMember(nm).id),
    }));
  }
  S.assignmentEdits = {};
  S.gsubs = {};
  (d.gsubs || []).forEach((x) => {
    const so = S.songs[x.songIdx];
    if (!so) return;
    const k = x.showId + "|" + so.id;
    S.gsubs[k] = S.gsubs[k] || {};
    S.gsubs[k][x.block] = (x.names || []).map((nm) => addMember(nm).id);
    if(x.confirmed === true)recordAssignmentChange(so,"blocks",x.block,S.gsubs[k][x.block],x.all === true);
  });
  S.subs = {};
  (d.subs || []).forEach((x) => {
    const so = S.songs[x.songIdx];
    if (!so) return;
    const k = x.showId + "|" + so.id;
    S.subs[k] = S.subs[k] || {};
    S.subs[k][x.lineIdx] = (x.names || []).map((nm) => addMember(nm).id);
    if(x.confirmed === true)recordAssignmentChange(so,"lines",x.lineIdx,S.subs[k][x.lineIdx],x.all === true);
  });
  // 曲も記録も無い公演は、そのグループに関係が無いので残さない
  S.shows = S.shows.filter((sw) =>
    S.songs.some((x) => x.showId === sw.id) || NOTES().some((n) => n.showId === sw.id));
  if (!S.shows.length) {
    const nid = uid();
    S.shows = [{ id: nid, name: todayLabel(), ts: Date.now() }];
  }
  S.memberSourceFocusShow = S.shows.some(sw => sw.id === d.focusShow) ? d.focusShow : "";
  const newest = latestPerformance(S.groupId);
  const focus = newest ? newest.id : d.focusShow && S.shows.some((x) => x.id === d.focusShow)
    ? d.focusShow
    : ((showsNewestFirst().filter((x) => !x.hidden)[0] || {}).id || "");
  const keepShow = !initialSource && (U.memberShowChosen || catalog) && S.shows.some(sw => sw.id === currentSelection);
  if (keepShow) S.showId = summaryContext ? summaryContext.showId : currentSelection;
  else if (focus) S.showId = focus;
  normalizeMemberPerformanceSelection();
  // メンバー別の確認中は、公演と開いている人を更新後も保持する。
  const readerStart = initialSource && typeof memberReaderActive === 'function' && memberReaderActive();
  U.view = readerStart ? "summary" : catalog ? catalog.view : summaryContext ? summaryContext.view === "absent" && memberCanReviewAssignments(S.showId) ? "absent" : "summary" : "live";
  if (readerStart) U.mode = "member";
  if (summaryContext) U.sumOpen = (S.members.find(m => m.name === summaryContext.memberName) || {}).id || "";
  else U.sumOpen = "";
  U.menu = null;
  U.sheet = null;
  U.overview = false;
  U.picker = catalog ? catalog.picker : false;
  U.songIdx = 0;
  if (reading) {
    const index = SONGS().findIndex(row => row.id === reading.id);
    U.lyricTarget = null;
    if (index >= 0 && S.shows.some(sw => sw.id === S.showId && !sw.hidden)) U.songIdx = index;
    else {
      U.view = "summary"; U.mode = "member"; U.summaryReturn = null;
      U.memberShowChosen = false;
    }
  } else if (catalog?.song && catalog.song.showId === S.showId) {
    const rows = SONGS();
    const sameSong = row => row && row.title === catalog.song.title && row.take === catalog.song.take;
    U.songIdx = sameSong(rows[catalog.index]) ? catalog.index : Math.max(0, rows.findIndex(sameSong));
  } else if (!catalog && !U.summaryReturn) {
    restoreViewSelection(S.showId, initialSource || VIEW() && !U.memberShowChosen);
  }
  save(); render();
}

// A saved version can outlive part of its local catalog. Compare the fields
// that identify and route a published concert without rebuilding its lyrics.
function receivedCatalogMatches(d) {
  if (d.songs.length !== S.songs.length) return false;
  const showIds = new Set();
  for (let i = 0; i < d.songs.length; i++) {
    const row = d.songs[i], saved = S.songs[i];
    const entry = Array.isArray(d.lib) ? d.lib[row.libIdx] : row;
    if (!saved || saved.groupId !== S.groupId || row.showId && saved.showId !== row.showId ||
        saved.title !== (entry?.title || "無題") || (saved.take || 1) !== (row.take || 1)) return false;
    if (row.showId) showIds.add(row.showId);
  }
  if (!Array.isArray(d.shows) || !showIds.size) return true;
  const byId = new Map(S.shows.map(show => [show.id, show]));
  const same = d.shows.every(show => {
    if (!showIds.has(show.id)) return true;
    const saved = byId.get(show.id);
    return saved && ["name","folder","date","day","ts"].every(key => (saved[key] ?? "") === (show[key] ?? "")) &&
      !!saved.hidden === !!show.hidden;
  });
  return same && (S.memberSourceFocusShow || "") === (showIds.has(d.focusShow) ? d.focusShow : "");
}

// Reuse matching received records so a note-only update keeps the current song and screen.
function reconcileReceivedNotes(published) {
  const saved = S.pubNotes || [];
  let changed = false;
  const next = [];
  const ids = new Map();
  for (const row of published || []) {
    const song = S.songs[row.songIdx];
    if (!song) continue;
    const memberIds = (row.memberNames || []).map(name => {
      if (!ids.has(name)) ids.set(name, addMember(name).id);
      return ids.get(name);
    });
    const prior = saved[next.length];
    const note = {...row, id:prior?.id, songId:song.id, memberIds, ro:true};
    if (prior?.id && JSON.stringify(prior) === JSON.stringify(note)) {
      next.push(prior);
    } else {
      note.id = "p" + uid();
      next.push(note);
      changed = true;
    }
  }
  if (!changed && next.length === saved.length) return false;
  S.pubNotes = next;
  return true;
}

async function syncSetlist(manual) {
  const reader = typeof memberReaderActive === 'function' && memberReaderActive();
  if(!reader && typeof startupCanCommunicate==='function'&&!startupCanCommunicate())return false;
  const recordingInboxRelease = reader && VIEW() ? () => {} : enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  if (!VIEW()) return;
  const state = S, source = srcUrl(), key = S.key;
  // Initial load, pageshow, visibilitychange and the poll can overlap on a
  // slow phone. Only one download should decode a given member feed at once.
  const automatic = !manual && (reader || (typeof memberReaderActive === 'function' && S.viewer));
  if (automatic && activeMemberRead?.state === state && activeMemberRead.source === source && activeMemberRead.key === key) return false;
  const request = ++memberReadSequence;
  const flight = automatic ? {state,source,key} : null;
  if (flight) activeMemberRead = flight;
  let d;
  try { d = await fetchSetlist(request); }
  finally { if (flight && activeMemberRead === flight) activeMemberRead = null; }
  if (request < acceptedMemberRead || S !== state || srcUrl() !== source || S.key !== key) return false;
  const transition = memberLinkTransition && memberLinkTransition.src === source;
  const linkedViewer = memberLinkedViewer();
  // Only a complete, versioned withdrawal retires the offline copy.
  if (linkedViewer && !S.notes?.length && d?.songs?.length === 0 && Array.isArray(d.lib) && !d.lib.length
      && Array.isArray(d.shows) && !d.shows.length && Number.isFinite(d.version)
      && d.version > 0 && d.version >= (S.setlistVer || 0)) {
    acceptedMemberRead = request;
    if (reader) {
      isolatedMemberSession.withdraw(d.version);
      memberCacheDirty = false;
    }
    resetForNewSource();
    S.setlistVer = d.version;
    if (!reader) save();
    U.view = "summary"; U.mode = "member"; U.picker = false;
    memberLinkTransition = {src:source,error:"現在、配信中の曲はありません。"};
    render(true);
    return;
  }
  if (linkedViewer && (!transition || reader) && d?.songs?.length && Number.isFinite(d.version) && d.version < S.setlistVer) {
    if (transition) { memberLinkTransition.error = "最新の配信を確認中です。"; render(true); }
    return;
  }
  if (transition && (!d || typeof d === "string" || !d.songs?.length)) {
    memberLinkTransition.error = syncErr || "まだ受信できていません。もう一度読み込んでください。";
  }
  if (d === "nokey" || d === "badkey") {
    if (d === "badkey") S.key = "";
    // 裏で回っている同期は15秒ごとなので、毎回聞くと使い物にならない。
    // 自動の時は最初の1回だけ。あとは画面の「合言葉を入れる」から入れてもらう。
    if (!manual && askedKey) return;
    askedKey = true;
    const pw = prompt(d === "nokey"
      ? "合言葉を入れてください。"
      : "合言葉が違います。もう一度入れてください。", "");
    if (pw && pw.trim()) { S.key = pw.trim(); save(); askedKey = false; return syncSetlist(manual); }
    if (manual || !S.songs.length) render(true);
    return;
  }
  if (!d || !d.songs.length) {
    if (d && !d.songs.length) syncErr = "配信に曲が入っていません。配信元で「今すぐ送信」を押してもらってください。";
    if (manual && !transition) alert(syncErr || "配信されているセットリストが見つかりませんでした。");
    if (manual || !S.songs.length || transition) render(true);
    return;
  }
  // A malformed line or roster can throw during conversion. Keep the
  // original arrays until the new publication has been converted.
  const prior = linkedViewer ? {...S, members:S.members.slice(), groups:S.groups.map(g => ({...g}))} : null;
  const navigation = linkedViewer ? {...U} : null;
  try {
  if (transition) {
    resetForNewSource();
    memberLinkTransition = null;
  }
  const selectedGroup = group();
  const receivedGroup = selectedGroup.src && latestRaw(selectedGroup.src) === source ? selectedGroup :
    S.groups.find(g => g.src && latestRaw(g.src) === source) || selectedGroup;
  if (receivedGroup.id && !receivedGroup.gistId) {
    S.groupId = receivedGroup.id;
    receivedGroup.src = source;
  }
  if (!S.songs.length) {
    applySetlist(d);
    return;
  }
  // 別グループの配信につながっていたら、混ざらないよう丸ごと入れ替える
  if (d.groupName && S.srcGroup && d.groupName !== S.srcGroup) {
    resetForNewSource(); applySetlist(d); return;
  }
  // 受け取り側では確認を出さず、そのまま最新に入れ替える
  if (manual || (d.version && d.version !== S.setlistVer) || !receivedCatalogMatches(d)) applySetlist(d);
  else if (reconcileReceivedNotes(d.notes)) {
    if (VIEW() && U.view === "summary" && !U.memberShowChosen && !U.allShows) {
      const latest = latestPerformance(S.groupId);
      if (latest && latest.id !== S.showId) { S.showId = latest.id; U.songIdx = 0; }
    }
    save(); render(true);
  }
  } catch (error) {
    if (!linkedViewer) throw error;
    Object.assign(S,prior);
    Object.assign(U,navigation);
    syncErr = "配信データを読み取れませんでした。もう一度読み込んでください。";
    if (transition) memberLinkTransition = {src:source,error:syncErr};
    render(true);
  }
  } finally { recordingInboxRelease(); }
}

/* ---- 共有リンク：セットリストをURLに入れて渡す ---- */
const b64e = (u8) => {
  let str = "";
  u8.forEach((b) => { str += String.fromCharCode(b); });
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const b64d = (t) => {
  const str = atob(t.replace(/-/g, "+").replace(/_/g, "/"));
  const u8 = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) u8[i] = str.charCodeAt(i);
  return u8;
};


function connectLink(gid) {
  const g = group(gid);
  if (!g.src) { alert("先にこのグループの自動公開を始めてください。"); return; }
  const payload = JSON.stringify({ src: g.src, key: "" });
  const url = location.origin + location.pathname + "#g=" + b64e(new TextEncoder().encode(payload));
  const msg = g.key
    ? `${g.name} の接続リンクをコピーしました。\n\n開くには合言葉が要ります。リンクとは別に伝えてください：\n${g.key}\n\n※ メンバーには「リンクを長押し→コピー→Safariに貼って開く」と伝えてください。`
    : `${g.name} の接続リンクをコピーしました。\n\n合言葉が未設定です。リンクを知っていれば誰でも開けます。\n\n※ メンバーには「リンクを長押し→コピー→Safariに貼って開く」と伝えてください。`;
  copyText(url, msg);
}

// URLに接続情報を持たせ続ける。
// こうしておくと、共有・ブックマーク・ホーム画面・別のブラウザ、どれで開いても繋がる。
function keepLinkInURL() {
  try {
    if (!S.linkSrc) return;
    if (S.groups.some((g) => g.gistId)) return;          // 配信元の端末では付けない
    // 合言葉はURLに入れない。
    // 入れてしまうと、メンバーがそのURLを共有・ブックマーク・スクショした時点で
    // 「リンクと合言葉を別々に渡す」という前提が崩れ、暗号化の意味が無くなる。
    const want = "#g=" + b64e(new TextEncoder().encode(JSON.stringify({ src: S.linkSrc })));
    if (location.hash !== want) history.replaceState(null, "", location.pathname + want);
  } catch (e) { /* 付けられなくても動く */ }
}

// メンバーの見え方を確かめる。手元のデータには一切触らない。
async function startPreview(src, key) {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  if (preview || previewLoading) return;
  if(REC || PT.on || micStream || recordingStartPending || recordingFinalizePending || pitchStartPending){alert("録音が終わってからメンバー画面を開いてください。");return;}
  // Preview temporarily replaces the editor state. Finish this already enabled
  // destination's pending automatic delivery BEFORE swapping that state, so
  // navigating here immediately after a note cannot strand its send timer.
  const target = !VIEW() && S.autoPub && S.ghToken
    ? S.groups.find(g => g.gistId && latestRaw(g.src || "") === latestRaw(src)) : null;
  const mayFlush = target && !VIEW() && S.autoPub && S.ghToken && !target.nopub
    && !privateDeliveryGroup(target) && (!startupRecoveryNetworkHold || RecoveryDelivery.canPublish(target.id));
  if (mayFlush) {
    const pending = () => startupRecoveryNetworkHold ? RecoveryDelivery.pending(target.id)
      : !!(target.publicationAttempt && publicationAttemptFor(target)) || target.publishKeyPending || !samePublicationKey(payloadKey(publicationData(target.id)), target.lastKey);
    const owner = S, view = U.view;
    const finish = typeof OperationProgress !== "undefined" ? OperationProgress.begin("指摘の配信を確認中…") : () => {};
    previewLoading = true;
    let timeout;
    try {
      await Promise.race([(async () => {
        if (publishInFlight) await publicationQueue;
        if (S !== owner || !S.groups.includes(target)) throw new Error("配信先が変わりました。");
        if (pending()) await pushOne(target.id);
        if (pending()) throw new Error("指摘の配信が完了していません。通信が戻ると自動で再確認します。");
      })(), new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error("指摘の配信確認が時間切れになりました。送信状態を確認してください。")), 65000); })]);
      if (S !== owner || U.view !== view || document.hidden) return;
    } catch (error) {
      alert(error.message + " 手元の指摘は保持しています。");
      return;
    } finally { clearTimeout(timeout); previewLoading = false; finish(); }
  }
  let recoveredPreview=null;
  if(startupRecoveryNetworkHold){
    previewLoading=true;
    try{
      // Let an already admitted publication finish; never start another send here.
      // The normal silent-publish path pauses only while this preview is opening.
      const viewAtRequest=JSON.stringify(U);
      if(publishInFlight){
        let timeout;
        try{
          await Promise.race([publicationQueue,new Promise((_,reject)=>{timeout=setTimeout(()=>{
            const error=new Error('publication-busy');error.reconnectCode='publication-busy';reject(error);
          },35000);})]);
        }finally{clearTimeout(timeout);}
      }
      if(document.hidden||JSON.stringify(U)!==viewAtRequest)return;
      if(publishInFlight){const error=new Error('publication-busy');error.reconnectCode='publication-busy';throw error;}
      recoveredPreview=await RecoveryDelivery.readPreview(src);
    }
    catch(e){
      const messages={
        'local-changed':'確認中に端末の内容が変わりました。入力が終わってからメンバー画面を開いてください。',
        'target':'このグループの配信先と接続記録を照合できないため、メンバー画面を開けません。手元の歌詞・指摘は保持しています。',
        'encrypted':'配信内容が暗号化されているため、このプレビューでは開けません。手元の歌詞・指摘は保持しています。',
        'publication-busy':'配信処理の完了を待っています。送信をやり直さず、少し待ってからメンバー画面を開いてください。',
        'not-ready':'録音・入力・保存が終わってからメンバー画面を開いてください。'
      };
      alert(messages[e?.reconnectCode]||'配信内容の読み取りに失敗しました。手元の歌詞・指摘は保持しています。通信が戻ってからメンバー画面を開き直してください。再送は不要です。');
      return;
    }finally{previewLoading=false;}
  }
  preview = JSON.stringify(S);
  const keep = { src: S.src, key: S.key };
  S.src = src; S.key = key || "";
  const d = recoveredPreview || await fetchSetlist();
  if (!d || typeof d === "string" || !d.songs || !d.songs.length) {
    S.src = keep.src; S.key = keep.key;
    preview = null;
    alert(syncErr || "配信の中身を受け取れませんでした。");
    render();
    return;
  }
  S.groups = [{ id: uid(), name: d.groupName || "", gistId: "", src, key: key || "" }];
  S.groupId = S.groups[0].id;
  // プレビュー用の端末IDを、保存済みの本人用IDから分ける。
  S.deviceId = "preview-" + uid();
  S.songs = []; S.notes = []; S.pubNotes = []; S.memos = {}; S.shows = []; S.members = [];
  S.subs = {}; S.subsMan = {}; S.gsubs = {}; S.draws = {}; S.recs = {};
  S.viewer = true; S.recMode = false;
  applySetlist(d);
  U.memberScope = null;
  U.view = "summary"; U.mode = "member"; U.allShows = false; U.sumOpen = ""; U.songIdx = 0;
  render();
  } finally { recordingInboxRelease(); }
}
function endPreview() {
  if (!preview) return;
  const back = JSON.parse(preview);
  preview = null;
  Object.keys(S).forEach((k) => { delete S[k]; });
  Object.assign(S, back);
  U.memberScope = null;
  U.view = "setup"; U.songIdx = 0;
  render();
}

// 別の端末で更新されていないか見に行く。
// 手元に変更が無ければそのまま取り込み、両方変わっていれば選んでもらう。
let otherAt = 0, syncing = false, manualSync = false, syncComparison = null, syncReadReport = "";
function hasBackupWork(state) {
  const st = fromBackup({...state});
  return ["songs", "notes", "rsongs", "trash"].some(k => Array.isArray(st[k]) && st[k].length)
    || (Array.isArray(st.shows) && st.shows.length > 1)
    || (st.shows || []).some(sw => sw.name && !/^\d{1,2}\/\d{1,2} 公演$/.test(sw.name));
}
function recordingPreservedInTrash(state, song) {
  return (Array.isArray(state.trash) ? state.trash : []).some(t =>
    t.kind === "rec" && Number(t.at) >= Date.now() - TRASH_DAYS * 86400000
      && Array.isArray(t.songs) && t.songs.some(x => x.id === song.id && JSON.stringify(x) === JSON.stringify(song)));
}
const idleRemoteCheck = new WeakMap();
async function readSyncBackup(target) {
  const keyBefore = S.bkKey, tokenBefore = S.ghToken;
  let g;
  try { g = await gh("/gists/" + target); }
  catch (e) { throw cloudReadStageError('GitHub APIのバックアップ一覧取得', e); }
  if (!backupIndexFile(g.files)) throw new Error("クラウドのバックアップを確認できません。送信せずに中止しました。");
  // Reuse only a previously validated, already-seen revision. Never take
  // this path for a restore, comparison, manual sync or pre-write check.
  const version = g.history?.[0]?.version;
  const idle = arguments[2] === true && !arguments[1] && typeof stateRevision !== 'undefined'
    && typeof version === 'string' && /^[a-f0-9]{40}$/.test(version);
  const previous = idle && idleRemoteCheck.get(S);
  if (idle && previous && previous.target === target && previous.version === version
    && previous.revision === stateRevision && previous.at <= S.bkSeen
    && S.ghToken === tokenBefore && S.bkGistId === target) return null;
  const raw = await readCloudBackup(g.files);
  let obj;
  try { obj = await unpackBackup(raw); }
  catch (e) {
    if (!arguments[1] || !e.badKey) throw e;
    const pass = prompt('クラウドのバックアップを確認する合言葉を入れてください。\nこの端末の内容は置き換えず、クラウドへ送信もしません。', '');
    if (pass == null) throw new Error('クラウド確認を中止しました。この端末の内容はファイルに保全されています。');
    const keep = S.bkKey;
    try { obj = await unpackWithPass(raw, pass, false); }
    catch (error) { S.bkKey = keep; throw error; }
    if (S.bkGistId !== target) { S.bkKey = keep; throw new Error('つなぎ先が変わりました。確認を中止しました。'); }
  }
  if (!obj || obj.app !== "utacheck" || !obj.state || !Number.isFinite(Number(obj.at)) || Number(obj.at) <= 0
      || !Array.isArray(obj.state.shows) || !Array.isArray(obj.state.songs)
      || ["notes", "rsongs"].some(k => obj.state[k] != null && !Array.isArray(obj.state[k]))) {
    S.bkKey = keyBefore;
    throw new Error("クラウドのバックアップが不正です。送信せずに中止しました。");
  }
  if (S.bkGistId !== target || S.ghToken !== tokenBefore) { S.bkKey = keyBefore; throw new Error('つなぎ先が変わりました。確認を中止しました。'); }
  if (S.bkKey !== keyBefore) save();
  if (arguments[1]) {
    syncComparison = { target, at:Number(obj.at), localShows:(S.shows || []).filter(x => !x.hidden).map(x => x.name || ''), cloudShows:(obj.state.shows || []).filter(x => !x.hidden).map(x => x.name || '') };
    if (typeof download === 'function') download('歌チェック_クラウド確認_' + Date.now() + '.json', JSON.stringify(raw), 'application/json');
  }
  if (idle && Number(obj.at) <= S.bkSeen && (!S.privatePreparations || privatePreparationReceiptsMatch(obj.state)))
    idleRemoteCheck.set(S,{target,version,revision:stateRevision,at:Number(obj.at)});
  return obj;
}
// その場で両方向に揃える
async function syncNow() {
  if(typeof startupCanCommunicate==='function'&&!startupCanCommunicate()){alert('復旧保護中のため、クラウドへ送信していません。現在の内容をファイルに保存してください。');return false;}
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  if (manualSync || syncing || backupInFlight || preview || VIEW() || U.showRecovery) return;
  if (!S.ghToken) { alert("GitHubのトークンを入れてください。"); return; }
  if (!S.bkGistId) { alert("つなぎ先がありません。\n「つなぎ先を探す」を押すか、Macで「自分用リンクを作る」を使ってください。"); return; }
  manualSync = true;
  U.busy = "揃えています…"; render();
  try {
    commitFields();
    const result = await checkOther(true);
    if (result === false || result === "busy" || result === "unlinked") throw new Error("接続状態を確認できません。送信せずに中止しました。");
    if (result === "conflict") {
      alert("クラウドと手元の内容が違います。どちらを採るか確認してください。手元からは送信していません。");
      return;
    }
    if (bkSignature() !== S.bkHash && !await doBackup(true)) throw new Error(S.bkError || "バックアップを完了できませんでした。");
    U.busy = ""; render();
    alert(otherAt
      ? "両方の端末に変更があります。\n上に出る案内から、どちらを採るか選んでください。"
      : `揃いました。\n公演${S.shows.length}件・曲${S.songs.length}件・記録${S.notes.length}件`);
  } catch (e) {
    U.busy = ""; render();
    alert("揃えられませんでした。\n" + ((e && e.message) || e));
  } finally {
    manualSync = false; U.busy = ""; render();
  }
  } finally { recordingInboxRelease(); }
}

async function checkOther(strict = false) {
  if(typeof startupCanCommunicate==='function'&&!startupCanCommunicate())return false;
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  if (syncing || backupInFlight || preview || U.showRecovery) return "busy";
  if (!S.ghToken || !S.bkGistId) return "unlinked";
  const target = S.bkGistId, token = S.ghToken;
  syncing = true;
  try {
    const idle = !strict && arguments[1] === true;
    const obj = await readSyncBackup(target, strict, idle);
    if (idle && obj === null) { otherAt = 0; return "current"; }
    if (U.showRecovery || S.bkGistId !== target || S.ghToken !== token) throw new Error("つなぎ先が変わりました。取り込み・送信せずに中止しました。");
    if (S.privatePreparations && !privatePreparationReceiptsMatch(obj.state)) {
      otherAt = Number(obj.at || 0);
      syncReadReport = '本人用の準備の受信記録が一致しないため、クラウドの内容で置き換えていません。端末の内容は保持しています。';
      render();
      return "conflict";
    }
    const at = Number(obj.at || 0);
    if (at <= (S.bkSeen || 0)) { otherAt = 0; return "current"; }
    const dirty = bkSignature() !== S.bkHash;
    const removesSavedWork = ["shows", "songs", "notes", "rsongs"].some(key => {
      const incoming = new Set((obj.state[key] || []).map(x => x.id));
      return (S[key] || []).some(x => !x.hidden && !incoming.has(x.id)
        && !(key === "rsongs" && recordingPreservedInTrash(obj.state, x)));
    });
    if (!dirty && !removesSavedWork) {
      const tk = S.ghToken, bk = S.bkGistId, bkk = S.bkKey, ep = S.editPass, currentShowId = S.showId;
      const navigation = {showId:currentShowId, recMode:S.recMode, liveShow:S.liveShow, rsongId:S.rsongId};
      const currentSongId = !S.recMode && S.songs.filter(row => row.showId === currentShowId)[U.songIdx]?.id;
      Object.keys(S).forEach((k) => { delete S[k]; });
      Object.assign(S, fromBackup(obj.state), navigation);
      S.ghToken = tk; S.bkGistId = bk; S.bkKey = bkk; S.editPass = ep;
      restoreViewSelection(currentShowId);
      if (currentSongId && S.showId === currentShowId) {
        const index = S.songs.filter(row => row.showId === currentShowId).findIndex(row => row.id === currentSongId);
        if (index >= 0) U.songIdx = index;
      }
      S.bkSeen = at; S.bkAt = at; S.bkHash = bkSignature();
      save(); otherAt = 0;
      render();
      return "received";
    }
    otherAt = at;
    render();
    return "conflict";
  } catch (e) { if (strict) throw e; return "failed"; }
  finally { syncing = false; }
  } finally { recordingInboxRelease(); }
}
async function takeOther() {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  S.bkHash = bkSignature();
  S.bkSeen = 0;
  otherAt = 0;
  await checkOther();
  } finally { recordingInboxRelease(); }
}

/* ---- 自分用リンク：合言葉を入れれば、どの端末でも編集できる ---- */
async function editLink() {
  if (!S.ghToken) { alert("先にGitHubのトークンを入れてください。"); return; }
  if (!S.bkGistId) { await doBackup(true); }
  if (!S.bkGistId) { alert("先に「今すぐバックアップ」を押してください。"); return; }
  const pass = prompt("この端末用の合言葉を決めてください。\nリンクを開いた時にこれを聞かれます。", S.editPass || "");
  if (!pass || !pass.trim()) return;
  S.editPass = pass.trim(); save();
  const sealed = await sealJSON({ t: S.ghToken, b: S.bkGistId, k: S.bkKey || "" }, pass.trim());
  const url = location.origin + location.pathname + "#e=" +
    b64e(new TextEncoder().encode(JSON.stringify(sealed)));
  copyText(url, "自分用のリンクをコピーしました。\n\nMacやiPadで開いて、合言葉を入れれば編集できます。\n合言葉：" + pass.trim() + "\n\n※ 人には渡さないでください。");
}

async function openEditLink(raw) {
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  let sealed;
  try { sealed = JSON.parse(new TextDecoder().decode(b64d(raw))); } catch (e) { alert("リンクを読めませんでした。"); return; }
  for (let i = 0; i < 3; i++) {
    const pass = prompt(i ? "合言葉が違います。もう一度入れてください。" : "合言葉を入れてください。", "");
    if (!pass) return;
    try {
      const o = await openJSON(sealed, pass.trim());
      if (!o.t || !o.b) throw new Error("形式");
      S.ghToken = o.t; S.bkGistId = o.b; S.bkKey = o.k || ""; S.editPass = pass.trim();
      save();
      await restoreBackup(true);
      return;
    } catch (e) { /* もう一度 */ }
  }
  } finally { recordingInboxRelease(); }
}


async function importFromLink() {
  if (typeof memberReaderActive === 'function' && memberReaderActive()) return receiveMemberEntry();
  if(typeof startupCanCommunicate==='function'&&!startupCanCommunicate())return false;
  const recordingInboxRelease = enterRecordingInboxEditor();
  if (!recordingInboxRelease) return false;
  try {
  const e = location.hash.match(/^#e=(.+)$/);
  if (e) { await openEditLink(e[1]); return; }
  const g = location.hash.match(/^#g=(.+)$/);
  if (!g) return;
  // URLから消さない。消すと「Safariで開く」に接続情報が渡らない。
  try {
    const before = S.src;
    let src = "", key = "";
    const txt = new TextDecoder().decode(b64d(g[1]));
    if (txt.charAt(0) === "{") { const o = JSON.parse(txt); src = o.src || ""; key = o.key || ""; }
    else src = txt; // 旧いリンク
    if (S.linkSrc === src && S.songs.length) {
      // 同じリンクで開き直しただけ。記録を消さないよう、取り込み直さない。
      // Older received metadata could have redirected S.src away from this link.
      if (VIEW() && !preview && S.src !== latestRaw(src)) { S.src = latestRaw(src); save(); }
      if (key && !S.key) { S.key = key; save(); }
      keepLinkInURL();
      const view = U.view, transitioning = !!memberLinkTransition;
      if (memberLinkTransition) { memberLinkTransition.error = ""; render(true); }
      await syncSetlist(!!memberLinkTransition);
      if (latestRaw(S.src) !== latestRaw(src)) return;
      if (VIEW() && (U.view === view || transitioning && !memberLinkTransition)) { U.view = "summary"; U.mode = "member"; render(); }
      return;
    }
    if (S.groups.some((x) => x.gistId)) {
      // この端末は配信元。手元を壊さないよう、確認モードで開く。
      if (confirm("この端末は配信元です。\nメンバーの見え方を確かめますか？\n\n手元のデータは変わりません。")) {
        await startPreview(src, key);
      }
      return;
    }
    const changed = S.linkSrc && S.linkSrc !== src;
    if (!S.groups.some(x => x.gistId) && (changed || !S.songs.length || memberLinkTransition)) {
      const cachedGroup = group();
      if (S.songs.length && cachedGroup && !cachedGroup.src) cachedGroup.src = S.linkSrc || S.src || "";
      memberLinkTransition = {src:latestRaw(src), error:""};
    }
    S.linkSrc = src; S.src = src;
    // 古い形式のリンクは合言葉を持っている。持っていないリンクで上書きして消さない。
    if (key) S.key = key;
    else if (changed) S.key = "";   // 別のグループにつなぎ直した時だけ捨てる
    if (!S.groups.some((x) => x.gistId)) {
      S.viewer = true;
      // Keep the previous received copy until the new source succeeds. The
      // transition screen prevents it from being painted under another link.
    }
    U.memberShowChosen = false; S.setlistVer = 0; save();
    keepLinkInURL();
    render(true);
    await syncSetlist(true);
    if (latestRaw(S.src) !== latestRaw(src)) return;
    if (VIEW()) { U.view = "summary"; U.mode = "member"; U.allShows = false; render(); }
  } catch (e) { alert("接続リンクを読み取れませんでした。"); }
  } finally { recordingInboxRelease(); }
}

function copyText(t, msg) {
  const done = () => alert(msg || "コピーしました");
  if (navigator.clipboard) { navigator.clipboard.writeText(t).then(done).catch(done); return; }
  const ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta);
  ta.select(); document.execCommand("copy"); ta.remove(); done();
}

// Only this tab's unfinished owner session is relevant. Never store a lyric,
// credential, URL, or a delivery preference in the restart marker.
let lightOwner=false;
function ownerLightMode() { return lightOwner && !memberReaderActive(); }
function watchOwnerPage(){
  if (initialMemberEntry || /^#[ge]=/.test(location.hash)) return;
  const key='utacheck:owner-live-tab:v1';
  try {
    const url = new URL(location.href);
    const age=Date.now()-Number(sessionStorage.getItem(key));
    const reload=performance.getEntriesByType?.('navigation')?.[0]?.type==='reload';
    lightOwner=url.searchParams.get('safe')==='1'||(reload && age>=0 && age<90000);
  }catch(_){
    lightOwner=/(?:^|[?&])safe=1(?:&|$)/.test(location.search||'');
  }
  const mark=()=>{
    try{
      if(document.hidden||memberReaderActive()||startupPhase==='blocked'||recordingInboxStale||
        (startupPhase==='ready'&&S.viewer)) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key,String(Date.now()));
    }catch(_){}
  };
  mark();
  setInterval(mark,30000);
  document.addEventListener('visibilitychange',mark);
  window.addEventListener('pageshow',mark);
  window.addEventListener('pagehide',()=>{try{sessionStorage.removeItem(key);}catch(_){}});
}
function offerNormalReopen(){
  if(!ownerLightMode()||S.viewer||!recordingInboxCanWrite())return;
  const bar=document.createElement('div'),btn=document.createElement('button');
  bar.id='safe-mode-banner';
  bar.setAttribute('role','status');
  bar.textContent='軽量モード・自動送受信を休止中';
  btn.type='button';btn.textContent='通常に戻す';
  btn.onclick=async()=>{
    if (!recordingInboxCanWrite()||preview||U.sheet||U.menu||U.busy||U.importing||REC
      ||recordingStartPending||recordingFinalizePending||PT.on||micStream||typingNow()){
      alert('入力や録音を終えてから通常に戻してください。');return;
    }
    btn.disabled=true;
    try{
      await saveNow();
      if(saveErr||saving||saveDirty||!recordingInboxCanWrite())throw Error('pending');
      const url=new URL(location.href);
      url.searchParams.delete('safe');
      history.replaceState(history.state,'',url);
      lightOwner=false;bar.remove();document.documentElement.classList.remove('owner-light');
      // No reload or state replacement. Normal background timers resume, and
      // the existing owner hold, delivery settings and edit guards still apply.
      render(true);
    }catch(_){btn.disabled=false;alert('通常に戻せませんでした。保存状況を確認してください。');}
  };
  bar.appendChild(btn);document.body.appendChild(bar);
  document.documentElement.classList.add('owner-light');
}
/* ---------------- boot ---------------- */
(async () => {
  if(typeof watchOwnerPage==='function')watchOwnerPage();
  if (!await recordingInboxBeforeBoot()) return;
  if (await load() === false) return;
  // reading.js and ui.js are loaded by DOMContentLoaded. Draw once, after restoring navigation.
  if (document.readyState === 'loading') await new Promise(resolve=>document.addEventListener('DOMContentLoaded',resolve,{once:true}));
  if (typeof memberReaderActive === 'function' && memberReaderActive()) {
    booted = true;
    normalStartupInitialized = true;
    void receiveMemberEntry();
    return;
  }
  if (typeof window.PTLink?.cfg === 'function') window.PTLink.cfg();
  booted = true;
  if (S.viewer && typeof ownerLightMode==='function') lightOwner=false;
  if (typeof VerifiedEditBackup !== 'undefined' && !VIEW() && !preview && !S.groups.some(g => String(g.name || '').normalize('NFKC').replace(/\s/g,'') === '配信しない')) {
    if (await automaticBackupBeforeEdit('private-group-initialization')) ensurePersonalPrivateGroup();
  }
  if(startupRecoveryRestoredView){U.view='setup';U.showFilter='';U.songIdx=0;rememberViewSelection();}
  else{restoreViewSelection(S.showId, true);if (!readViewSelection()) rememberViewSelection();}
  restoreRecordingSelection();
  if (VIEW() || /^#g=/.test(location.hash)) { U.view = "summary"; U.mode = "member"; }
  if (VIEW()) restoreViewerMember();
  // Keep the original localStorage copy for recovery after a successful import.
  render(); normalStartupInitialized = true;
  if(typeof offerNormalReopen==='function')offerNormalReopen();
  const light = typeof ownerLightMode==='function' && ownerLightMode();
  if(!light&&startupRecoveryNetworkHold&&startupRecoverySourceKind==='local-excel')void recoveryInspectOriginalBackup();
  if(startupRecoveryNetworkHold){const notice=document.createElement('div');notice.id='recovery-network-notice';notice.textContent=S.recoveryDelivery?.version===2&&S.recoveryDelivery?.targets?.length?'確認した既存先のみ配信を再開できます。原本保持・バックアップと他端末同期は停止中です。':startupRecoverySourceKind==='cloud-backup'?'元のGitHubバックアップから公演・曲・指摘を再開しました。現在の作業と原ファイルを保全し、自動送受信は停止中です。':startupRecoverySourceKind==='local-excel'?'元Excel救出'+(startupRecoveryExcelSummary?' '+startupRecoveryExcelSummary.read+' / '+startupRecoveryExcelSummary.total+'資料':'')+'。元公演との対応・過去の指摘や管理メモ等は未回復です。原本保持・同期停止中です。':['local-publication','cloud-publication'].includes(startupRecoverySourceKind)?'配信コピーから公演・曲・指摘などを部分復旧しました。配信外の管理メモ・録音管理などは未回復です。元ファイルを保持し、自動送受信は停止中です。':'端末内の復元内容で再開しました。自動送受信は停止中です。';notice.hidden=true;notice.setAttribute('role','status');notice.style.cssText='position:fixed;bottom:0;left:0;right:0;z-index:99999;background:#283A52;color:white;padding:10px;text-align:center;font-size:12px;pointer-events:none';document.body.appendChild(notice);}
  if(!light&&!startupRecoveryNetworkHold){
    if (/^#[ge]=/.test(location.hash)) void importFromLink();
    else void syncSetlist(false);
  }
})();
// 指摘の画面を開いたままアプリを閉じても、書きかけのメモが消えないように記録してから保存する
const flushSheet = () => { if (U.sheet && sheetHasInput()) { clearTimeout(sheetTimer); commitNote(); } };
window.addEventListener("pagehide", () => { if (!recordingInboxCanWrite()) {
  if (typeof memberReaderActive === 'function' && memberReaderActive()) saveMemberCache();
  return;
}
  if (memberLinkedViewer() && !U.sheet && !typingNow()) { saveNow(); return; }
  saveOwnerReading(); flushSheet(); commitFields(); save(); saveNow();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden || !recordingInboxCanWrite()) return;
  if (memberLinkedViewer() && !U.sheet && !typingNow()) { saveNow(); return; }
  saveOwnerReading(); flushSheet(); commitFields(); save(); saveNow();
});
window.addEventListener("hashchange", () => {
  // A browser can follow a shared link in the tab already showing diagnostics.
  if (typeof startupPhase !== "undefined" && startupPhase === "blocked" && /^#g=/.test(location.hash)) {
    location.reload();
    return;
  }
  if (typeof memberReaderActive === 'function' && memberReaderActive()) {
    const entry = MemberLinkSession.parse(location.hash);
    if (!entry) { location.reload(); return; }
    beginMemberSession(entry);
    void receiveMemberEntry(); return;
  }
  if (/^#g=/.test(location.hash)) { render(true); void importFromLink(); }
});
if ("serviceWorker" in navigator) {
  // 更新の到着だけでリハ中の画面や録音を中断しない。次の起動・再読み込みで反映する。
  navigator.serviceWorker.register("sw.js?v=" + APP_VER).then((r) => r.update()).catch(() => {});
}

/* App integration helpers. Optional module failure leaves existing app behavior intact. */
let recordingInboxIntegration = null;
function enterRecordingInboxEditor() {
  if (!recordingInboxCanWrite()) return null;
  return recordingInboxIntegration ? recordingInboxIntegration.gate.acquireEditor() : () => {};
}
function withRecordingInboxEditor(work) {
  return async function (...args) {
    const release = enterRecordingInboxEditor();
    if (!release) return false;
    try { return await work.apply(this, args); } finally { release(); }
  };
}
function recordingInboxSettingsHTML() {
  return recordingInboxIntegration ? recordingInboxIntegration.settingsHTML() : '';
}
function setupRecordingInboxIntegration() {
  if (typeof initialMemberEntry !== 'undefined' && initialMemberEntry || typeof RecordingInbox === 'undefined') return null;
/* APPEND TO app.js only after review; load recording-inbox.js BEFORE app.js. */
let recordingInboxStatus = {status:'not-enrolled'};
const recordingInboxGate = RecordingInbox.createGate(() =>
  recordingInboxCanWrite() && booted && !bootErr && !VIEW() && !preview && !document.hidden && !saving
  && !syncing && !manualSync && !backupInFlight && !publishInFlight
  && !REC && !U.busy && !U.importing && !U.sheet && !U.menu && !U.showRecovery
  && !typingNow() && !renderPointers.size && Date.now() >= scrollingUntil);
const recordingInboxLocal = RecordingInbox.createLocalAdapter({
  acquire:() => startupCanCommunicate() ? recordingInboxGate.acquire() : null,
  getState:() => S,
  commitFields:() => { flushSheet(); commitFields(); },
  merge:mergeRecordingAddition,
  save, saveNow,
  hasSaveError:() => saveErr,
  verifySaved:async operation => {
    const stored = JSON.parse(await loadRaw() || 'null');
    return stored?.cloudAdditions?.[operation.operationId]?.hash === operation.hash;
  },
  render:() => { if (!typingNow()) render(true); },
});
const recordingInbox = RecordingInbox.create({
  storage:localStorage,
  local:recordingInboxLocal,
  canPoll:() => !(typeof ownerLightMode==='function' && ownerLightMode()) && startupCanCommunicate() && booted && !bootErr && !VIEW() && !preview && !document.hidden && !recordingInboxGate.activeEditors,
  onStatus:value => {
    recordingInboxStatus = value;
    const el = document.querySelector('[data-recording-inbox-status]');
    if (el) el.textContent = recordingInboxStatusText();
  },
});
// Synchronous full-state reset and recovery UI cannot begin in a save window.
document.addEventListener('click', event => {
  if (!recordingInboxGate.applying) return;
  const action = event.target.closest('[data-act]')?.dataset.act;
  if (['strayuse','show-recovery','recovery-use','pvnow','endpv'].includes(action)) {
    event.preventDefault(); event.stopImmediatePropagation();
  }
}, true);
function recordingInboxStatusText() {
  const status = recordingInboxStatus.status;
  if (!recordingInbox.enrolled) return '録音資料の自動受信は未接続です。';
  if (['applied-local','already-applied-local'].includes(status)) return 'この端末へ追加・保存済み。クラウド保存・メンバー配信は未確認です。';
  if (status === 'local-saved-ack-pending') return 'この端末へ保存済み。受信確認を再試行します。';
  if (status === 'local-save-unconfirmed') return '端末への保存を確認できません。空き容量を確認してください。';
  if (status === 'addition-conflict') return '既存資料との重複・担当者・予定を確認できないため、追加を止めています。';
  if (status === 'device-auth-required') return '受信の接続情報を確認してください。';
  if (['invalid-operation','invalid-receipts','operation-id-reused'].includes(status)) return '追加資料を確認できないため、取り込んでいません。';
  if (status === 'inbox-unavailable') return '受信サービスに接続できません。後でもう一度試します。';
  return '接続済み。このアプリを開いている間、録音資料を受信します。';
}
function settingsHTML() {
  return `<p class="note" data-recording-inbox-status role="status">${h(recordingInboxStatusText())}</p>
    <button class="ghost" data-act="recording-inbox-enroll">録音資料の自動受信を設定</button>
    ${recordingInbox.enrolled ? '<button class="ghost" data-act="recording-inbox-receive">追加資料を今確認</button><button class="ghost" data-act="recording-inbox-disconnect">自動受信を解除</button>' : ''}`;
}
function enrollRecordingInbox() {
  if (VIEW() || preview || recordingInboxGate.applying) return;
  const dialog = document.createElement('dialog');
  dialog.innerHTML = `<form><h3>録音資料の自動受信</h3>
    <p>この端末の現在のデータへ、承認された録音資料を追加します。クラウド保存とメンバー配信は別に確認します。</p>
    <label>受信サービスのURL<input name="endpoint" type="url" required autocomplete="off"></label>
    <label>この端末専用の受信トークン<input name="token" type="password" required autocomplete="off"></label>
    <label><input name="authoritative" type="checkbox" required>この端末が最新の編集端末です。同じデータを別のタブで編集していません。</label>
    <p data-error role="alert"></p><button type="submit">接続する</button><button type="button" data-cancel>やめる</button></form>`;
  dialog.querySelector('[name="endpoint"]').value = recordingInbox.endpoint;
  dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
  dialog.addEventListener('close', () => { dialog.querySelector('[name="token"]').value = ''; dialog.remove(); });
  dialog.querySelector('form').onsubmit = async event => {
    event.preventDefault();
    let release;
    try {
      const next = RecordingInbox.configuration({endpoint:dialog.querySelector('[name="endpoint"]').value.trim(),token:dialog.querySelector('[name="token"]').value.trim()});
      if (!navigator.locks || typeof navigator.locks.request !== 'function') throw new Error('Ownership unsupported');
      document.activeElement?.blur();
      release = recordingInboxGate.acquire();
      if (!release) throw new Error('Editor busy');
      flushSheet(); commitFields(); save(); await saveNow();
      const expected = JSON.stringify(packState(S));
      if (saveErr || await loadRaw() !== expected || JSON.stringify(packState(S)) !== expected) throw new Error('Local save unconfirmed');
      // Preserve current unsent edits before requiring ownership on a fresh boot.
      localStorage.setItem(recordingInboxWriterKey, '1');
      recordingInboxProfileRequired = true;
      recordingInboxStale = true;
      recordingInboxInvalidated(); recordingInboxOwnerUI();
      recordingInbox.enroll(next);
      dialog.querySelector('[name="token"]').value = '';
      await recordingInboxDenyAndDrain();
      location.reload();
    } catch (_) {
      dialog.querySelector('[data-error]').textContent = '接続情報・対応ブラウザ・端末への保存を確認してください。ほかの処理が終わってから再試行してください。';
      if (recordingInboxStale) await recordingInboxDenyAndDrain();
    }
    finally { if (release) release(); }
  };
  document.body.appendChild(dialog); dialog.showModal();
}
document.addEventListener('click', event => {
  const action = event.target.closest('[data-act]')?.dataset.act;
  if (action === 'recording-inbox-enroll') enrollRecordingInbox();
  if (action === 'recording-inbox-receive') void recordingInbox.receive();
  if (action === 'recording-inbox-disconnect') void (async () => {
    const release = recordingInboxGate.acquire();
    if (!release) return;
    try {
      flushSheet(); commitFields(); save(); await saveNow();
      const expected = JSON.stringify(packState(S));
      if (saveErr || await loadRaw() !== expected || JSON.stringify(packState(S)) !== expected) return;
      await recordingInboxDenyAndDrain();
      recordingInbox.disconnect();
      // The writer marker remains: removing inbox access never unlocks stale tabs.
      location.reload();
    } finally { release(); }
  })();
});
recordingInboxInvalidated = () => recordingInbox.stop();
recordingInbox.start();

return {gate:recordingInboxGate, settingsHTML};
}
try { recordingInboxIntegration = setupRecordingInboxIntegration(); } catch (_) { /* optional inbox stays unavailable */ }

async function initializeRecordingInboxOwner(transition = null) {
  if (typeof initialMemberEntry !== 'undefined' && initialMemberEntry || !recordingInboxProfileRequired) { recordingInboxResolveBoot(true); return; }
  try {
    if (recordingInboxStale || typeof RecordingInbox === 'undefined' || typeof RecordingInboxOwnership === 'undefined' || !recordingInboxIntegration) throw new Error('Unavailable');
    const configured = localStorage.getItem(recordingInboxEnrollmentKey);
    if (configured !== null) RecordingInbox.configuration(JSON.parse(configured));
    recordingInboxOwner = RecordingInboxOwnership.create({
      locks:navigator.locks,
      reloadLatest:async ({isCurrent}) => {
        const raw = transition ? await loadRaw() : await loadRaw(true);
        if (!raw || !isCurrent() || saving || recordingInboxWriters) return false;
        const latest = transition ? JSON.parse(raw) : raw;
        if (!latest || !Array.isArray(latest.groups) || !Array.isArray(latest.songs)) return false;
        // A running editor has already normalized this exact saved generation.
        // Replacing it with the unnormalized disk copy would drop generated
        // song signatures, current selections and legacy migration defaults.
        if (transition) {
          const matches = raw === transition.raw && !saveDirty && !savePend &&
            stateRevision === transition.revision && JSON.stringify(S) === transition.state;
          transition = null;
          return matches && isCurrent();
        }
        // Ownership is granted only on this fresh boot; stale work cannot resume.
        clearTimeout(saveTimer); saveTimer = null; savePend = null; saveDirty = false;
        // The editor remains inert (startupPhase === 'loading'). load() reads
        // both generations under this same lock before allowing any write.
        if (startupPhase !== 'loading') return false;
        touched = false;
        return isCurrent();
      },
      onChange:() => recordingInboxOwnerUI(),
    });
    const owned = await recordingInboxOwner.acquire();
    recordingInboxOwnerUI();
    recordingInboxResolveBoot(owned);
  } catch (_) { recordingInboxStale = true; recordingInboxOwnerUI(); recordingInboxResolveBoot(false); }
}
void initializeRecordingInboxOwner();



// Private session annotations never enter the song, sharing or recording ledger.
const lyricCues=(()=>{
 const pin='ac2cb9c6fe9f35e6211e39d35e6aeafa7f780149d326eb740d5f2c3afb3eaa56';
 const key=()=> 'local-rec-marks:'+S.deviceId+':'+pin;
 let memory,loading;
 function scoped(s){
  return !!(s?.recSession?.label==='2026/12/17'&&s.recSession.id?.endsWith('20261217')&&S.recMode&&!VIEW()&&!preview&&recordingInboxCanWrite()&&S.groups?.some(g=>g.id===s.groupId&&g.nopub));
 }
 function signature(t){
  let n=2166136261;
  for(const c of String(t||'').normalize('NFC').replace(/\s/g,''))n=Math.imul(n^c.codePointAt(0),16777619);
  return n>>>0;
 }
 async function accept(data,manifest,cacheKey=key()){
  try{
   if(!Array.isArray(data)||data.length!==6)return;
   const bytes=new TextEncoder().encode(JSON.stringify(data));
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
   if(hash!==pin||cacheKey!==key()||!recordingInboxCanWrite()||VIEW()||preview)return;
   if(manifest&&!data.every(m=>manifest.operations.some(o=>o.packet?.songs?.some(s=>s.id===m.id&&s.lines.length===m.rows.length))))return;
   const refresh=memory?.key!==cacheKey;
   memory={key:cacheKey,songs:new Map(data.map(m=>[m.id,m.rows]))};
   if(refresh&&U.view==='live'&&scoped(recSong()))render();
   if(manifest)await idbPut(cacheKey,data);
  }catch{}
 }
 function rows(s){
  if(!scoped(s))return;
  const k=key();
  if(memory?.key===k)return memory.songs.get(s.id);
  if(loading!==k){
   loading=k;Promise.resolve().then(()=>idbGet(k)).then(d=>accept(d,null,k)).catch(()=>{});
  }
 }
 function format(row,line,show){
  if(!row||row[0]!==signature(line.t))return '';
  const bar=show&&line.at==null&&row[1]?'PT '+row[1]+(row[3]?' 区間':''):'';
  if(!bar&&!row[2])return '';
  return '<span data-rec-mark style="display:block;font-size:13px;line-height:1.45;color:var(--dim)">'+h(bar)+(row[2]?' <b style="color:var(--good)">'+h(row[2])+'</b>':'')+'</span>';
 }
 function html(s,i){
  const r=rows(s);
  if(!r||r.length!==s.lines.length)return '';
  return format(r[i],s.lines[i],S.recBars);
 }
 function summary(s){
  if(!scoped(s))return '';
  const r=rows(s);
  return '<div data-rec-map style="flex:none;font-size:12px;color:var(--dim);padding:3px 10px">'+(r&&r.length===s.lines.length?'PT候補版 · 区間は複数行共通 · 空欄は未照合':'PT位置未照合')+'</div>';
 }
 return {accept,html,summary,scoped,format};
})();
