const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const release=fs.readFileSync(__dirname+'/../app.js','utf8').match(/const APP_VER = "([\d.]+)"/)[1];
test('offline code prefers current cache and preserves older caches; live update checks do not fall back',async()=>{
 const events={},calls=[],old={body:'old code'},current={body:'current code'},c=vm.createContext({URL,Response:{error:()=>({error:true})},self:{location:{origin:'https://example.test'},addEventListener:(name,fn)=>events[name]=fn},fetch:async()=>{throw Error('offline')},caches:{open:async name=>{calls.push(['open',name]);return{match:async()=>current}},match:async()=>{calls.push(['old-match']);return old}}});vm.runInContext(fs.readFileSync(__dirname+'/../sw.js','utf8'),c);
 let response;events.fetch({request:{method:'GET',url:'https://example.test/app.js?v='+release,mode:'cors'},respondWith:p=>response=p});assert.equal(await response,current);assert.equal(calls.some(x=>x[0]==='old-match'),false);
 events.fetch({request:{method:'GET',url:'https://example.test/index.html?app-update-check=123',mode:'cors'},respondWith:p=>response=p});await assert.rejects(response,/offline/);assert.equal(calls.some(x=>x[0]==='old-match'),false);
});

function shellFixture(){
 const scope='https://example.test/utacheck/',events={},requests=[],cached=new Map();
 const cache={match:async key=>cached.get(key),put:async(key,value)=>cached.set(key,value)};
 const net={fetch:async(url,options)=>{
  requests.push([url,options]);
  return {url,status:200,headers:new Headers(),clone:()=>new Response(url.endsWith('app.js')
    ? 'const APP_VER = "'+release+'";' : '<script src="app.js?v='+release+'"></script>')};
 }};
 const self={location:{origin:new URL(scope).origin},registration:{scope},addEventListener:(n,f)=>events[n]=f,skipWaiting:()=>net.activated=true};
 const context={URL,Response,setTimeout,clearTimeout,fetch:(...args)=>net.fetch(...args),self,caches:{open:async()=>cache}};
 vm.runInNewContext(fs.readFileSync(__dirname+'/../sw.js','utf8'),context);
 function install(){let work; events.install({waitUntil:p=>work=p});return work;}
 function read(path,mode='cors',headers={}){
  let work;events.fetch({request:{method:'GET',url:new URL(path,scope).href,mode,headers:new Headers(headers)},respondWith:p=>work=p});return work;
 }
 return {scope,requests,cached,net,install,read,context};
}

test('precache refreshed public assets only and reopen show offline without recording private URL parameters',async()=>{
 const {scope,requests,cached,net,install,read}=shellFixture();
 await install();
 assert(net.activated);
 assert(requests.every(([url,options])=>url.startsWith(scope)&&!url.includes('?')&&options.credentials==='omit'&&options.cache==='reload'&&options.redirect==='error'));
 for(const [,path]of fs.readFileSync(__dirname+'/../index.html','utf8').matchAll(/(?:href|src)="([^"?]+\.(?:js|css))(?:\?[^"]*)?"/g)){
  assert(cached.has(new URL(path,scope).href),path);
 }
 const keys=[...cached.keys()];
 net.fetch=async()=>{throw Error('offline');};
 assert.equal((await read('./?openShow=qa-live','navigate')).url,scope);
 assert.equal((await read('app.js?v='+release)).url,scope+'app.js');
 assert.equal((await read('vendor/xlsx.full.min.js?v=4')).url,scope+'vendor/xlsx.full.min.js');
 assert.deepEqual([...cached.keys()],keys);
});

test('session, setlist and API requests bypass the worker and live checks never use saved HTML',async()=>{
 const {read,net,install,cached}=shellFixture();await install();
 for(const path of ['api/session','api/prepared','api/receipt','setlist.json?t=10','./?private=1','../other/app.js','https://elsewhere.test/data'])assert.equal(read(path),undefined,path);
 assert.equal(read('app.js','cors',{Authorization:'synthetic'}),undefined);
 net.fetch=async()=>new Response('unavailable',{status:503});
 assert.equal((await read('index.html?app-update-check=1')).status,503);
 assert.equal((await read('index.html','navigate')).status,200);
 net.fetch=async()=>new Response('',{status:403});
 assert.equal((await read('index.html','navigate')).status,403);
 net.fetch=async()=>new Response('private',{headers:{'cache-control':'private'}});
 const before=[...cached.entries()];
 await read('./?openShow=qa-live','navigate');
 assert.deepEqual([...cached.entries()],before);
});

test('a restricted or redirected response cannot become the new offline release',async()=>{
 for(const overrides of [{headers:new Headers({'Cache-Control':'private'})},{headers:new Headers({'cache-control':'no-store'})},{redirected:true},{status:401}]){
  const {scope,install,cached,net}=shellFixture();
  const fetch=net.fetch;net.fetch=async url=>({...await fetch(url),...(url===scope?overrides:{})});
  await assert.rejects(install(),/Offline shell unavailable/);
  assert(!cached.has(scope));assert(!net.activated);
 }
});

test('a slow navigation falls back to the installed shell and matching scripts skip the network',async()=>{
 const {install,context,scope,read,net}=shellFixture();await install();
 const urls=[];net.fetch=async req=>{ urls.push(req.url);return new Promise(()=>{}); };
 context.setTimeout=fn=>{fn();return 1;};
 assert.equal((await read('./?openShow=saved','navigate')).url,scope);
 for(const path of ['app.js','ui.css','private-preparation.js']){
  assert.equal((await read(path+'?v='+release)).url,scope+path);
  assert.equal(read(path+'?v=0.0.1'),undefined);
 }
 assert.equal(urls.length,1);
});
test('an incomplete CDN rollout does not activate a mixed script and HTML release',async()=>{
 for(const path of ['app.js','index.html','']){
  const {net,scope,install}=shellFixture(),fetch=net.fetch;
  net.fetch=async url=>({...await fetch(url),...(url===scope+path?{clone:()=>new Response('older release')}:{})});
  await assert.rejects(install(),/version mismatch/);
  assert(!net.activated);
 }
});
