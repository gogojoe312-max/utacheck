/* 自分のコードは毎回ネットワークを見に行き、圏外のときだけキャッシュを使う。
   重い vendor/ だけはキャッシュ優先。これで「更新したのに変わらない」が起きない。 */
const CACHE = "utacheck-16.41.58.121";
const ASSETS = [
  "./arrangement-catalog.js", "./arrangement-verification.js", "./arrangement-verification-ui.js",
  "./", "./index.html", "./app.js", "./member-link-session.js", "./operation-progress.js", "./absence-changes.js", "./verified-edit-backup.js", "./recording-preparation-update.js", "./private-preparation.js", "./private-material-input.js", "./private-preparation-source.js", "./preparation-results.js", "./private-preparation-ui.js", "./recording-schedule-update.js", "./recording-schedule-ui.js", "./recovery-delivery-scope.js", "./recovery-delivery-store.js", "./recovery-delivery.js", "./startup-backup-inspection.js", "./startup-preserved-backup-inspection.js", "./startup-file-inspection.js", "./startup-file-restoration.js", "./startup-local-storage-inventory.js", "./startup-local-publication-recovery.js", "./startup-local-excel-recovery.js", "./startup-saved-publication-reader.js", "./startup-recovered-show-addition.js", "./recording-inbox.js", "./recording-inbox-ownership.js", "./show-recovery.js", "./manifest.webmanifest",
  "./ui.css", "./ui.js", "./voice-notes.js", "./reading.js", "./gestures.js",
  "./recflow.css",
  "./icon-192.png", "./icon-512.png",
  "./print-pdf.js", "./vendor/html2canvas.min.js", "./vendor/jspdf.umd.min.js", "./vendor/pdf.min.js", "./vendor/pdf.worker.min.js", "./vendor/xlsx.full.min.js",
];

// Only the fixed, public application shell belongs in Cache Storage.
// Keep credentials, private responses and links with parameters out of it.
const scope = self.registration?.scope || self.location.origin + '/';
const shell = new Set(ASSETS.map(path => new URL(path, scope).href));
self.addEventListener("install", e => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(Array.from(shell, async url => {
      const response = await fetch(url, {credentials:'omit', cache:'reload', redirect:'error'});
      const policy = response.headers.get('cache-control') || '';
      if (response.status !== 200 || response.redirected || response.url !== url ||
          /\b(private|no-store)\b/i.test(policy) || /\b(cookie|authorization)\b/i.test(response.headers.get('vary') || '')) {
        throw Error('Offline shell unavailable');
      }
      await cache.put(url, response);
    }));
    await self.skipWaiting();
  })());
});

// Retain every existing cache while recovery sources remain under investigation.
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers?.has('authorization') || req.headers?.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const asset = url.origin + url.pathname;
  if (!shell.has(asset)) return;
  if (url.searchParams.has('app-update-check')) {
    e.respondWith(fetch(req, {cache:'no-store'})); return;
  }
  // Links can contain a selected show or member. Only the static document
  // can be reused offline. Never save a response to a personalized request.
  const documentRequest = req.mode === 'navigate' && (asset === scope || asset === new URL('index.html', scope).href);
  if (!documentRequest && url.search && !/^\?v=[0-9.]+$/.test(url.search)) return;
  const cached = () => caches.open(CACHE).then(cache => cache.match(asset)).catch(() => undefined);
  e.respondWith((async () => {
    if (url.pathname.includes('/vendor/')) {
      const hit = await cached();
      if (hit) return hit;
    }
    try {
      const response = await fetch(req, {cache:'no-store'});
      if (response.status < 500) return response;
      return (await cached()) || response;
    } catch (_) {
      return (await cached()) || Response.error();
    }
  })());
});

// A first automatic preparation may establish single-writer ownership only
// when no legacy editor tab remains. Include hidden and uncontrolled windows.
self.addEventListener('message', event => {
  const data=event.data,port=event.ports&&event.ports[0];
  if(!port||data?.type!=='utacheck-private-preparation-client-check-v1'||typeof data.nonce!=='string'||!/^[a-f0-9]{32}$/.test(data.nonce))return;
  event.waitUntil((async()=>{
    try{
      const scope=new URL(self.registration.scope),source=event.source;
      const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
      const editors=windows.filter(client=>{try{const u=new URL(client.url);return u.origin===scope.origin&&u.pathname.startsWith(scope.pathname);}catch(_){return true;}});
      port.postMessage({type:data.type,nonce:data.nonce,single:!!source?.id&&editors.length===1&&editors[0].id===source.id});
    }catch(_){port.postMessage({type:data.type,nonce:data.nonce,single:false});}
    finally{port.close();}
  })());
});


