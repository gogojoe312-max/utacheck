/* HTMLはネットワーク優先。版が一致する静的ファイルは、検証した同じ版のキャッシュを優先。 */
const CACHE = "utacheck-16.41.58.131";
const release = CACHE.slice('utacheck-'.length);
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
// A partial document can contain the app.js tag but lack its dependencies.
function completeShell(html) {
  return html.includes('id="app"') && /<script\s+src="app\.js\?v=\d+(?:\.\d+)+"/.test(html)
    && /<\/html>\s*$/i.test(html);
}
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
      // Do not activate an old HTML/app pair under a new release during a CDN rollout.
      if (url === scope || url === new URL('index.html',scope).href || url === new URL('app.js',scope).href) {
        const marker = url.endsWith('/app.js') ? 'const APP_VER = "' + release + '";' : 'src="app.js?v=' + release + '"';
        const body = await response.clone().text();
        if (!body.includes(marker) || (!url.endsWith('/app.js') && !completeShell(body))) throw Error('Offline shell version mismatch');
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
  const vendor = url.pathname.includes('/vendor/');
  const versioned = !documentRequest && url.search === '?v=' + release;
  // Another document version must never silently execute this worker's scripts.
  if (!documentRequest && !vendor && url.search && !versioned) return;
  const cached = () => caches.open(CACHE).then(cache => cache.match(asset)).catch(() => undefined);
  e.respondWith((async () => {
    if (vendor || versioned) {
      const hit = await cached();
      if (hit) return hit;
    }
    try {
      if (documentRequest) {
        // fetch resolves at headers. Keep the deadline active through the HTML
        // body and accept newer complete releases without waiting for a new SW.
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const network = fetch(req, {cache:'no-store',signal:controller?.signal}).then(async response => {
          if (response.redirected) return response;
          if (response.status === 200 && completeShell(await response.clone().text())) return response;
          // Preserve authorization failures and all other unrelated statuses.
          if (response.status < 500 && ![200,204,404,408,429].includes(response.status)) return response;
          return (await cached()) || response;
        });
        let timer;
        const result = await Promise.race([network, new Promise(resolve => {
          timer = setTimeout(() => resolve(null), 5000);
        })]).finally(() => clearTimeout(timer));
        if (result) return result;
        const hit = await cached();
        if (!hit) return await network;
        controller?.abort();
        return hit;
      }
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


