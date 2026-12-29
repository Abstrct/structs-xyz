/* Vite provides the anonymous app shell. Only same-scope static files
 * the browser used can enter this cache. Never persist a visited URL. */
const base = self.registration.scope;
const group = 'structs-shell-' + base + '|';
const cacheName = group + new URL(self.location.href).searchParams.get('v');
const active = caches.open(cacheName).catch(()=>null);
const generations = async () => (await caches.keys()).filter(k => k.startsWith(group) && k !== cacheName).reverse();

function asset(url) {
  return typeof url === 'string' && url.startsWith(base) &&
    /^(?:assets\/[\w.-]+\.(?:js|css)|(?:fonts|img|sound)\/(?:[\w-]+\/)*[\w.-]+\.(?:svg|webp|jpg|png|woff2|ttf|mp3)|icon(?:-\d+)?\.(?:svg|png)|manifest\.webmanifest)$/.test(url.slice(base.length));
}
function usable(response) {
  return response?.status === 200 && !response.redirected && response.type !== 'opaque' &&
    !/private|no-store/i.test(response.headers.get('cache-control')) &&
    !/text\/html/i.test(response.headers.get('content-type'));
}

// Older caches also held private navigations. Only consider real, same-URL
// responses for Vite's hashed bundles, never a synthetic response or a page.
function bundle(url,response) {
  const mime=url.endsWith('.css') ? /^text\/css\s*(?:;|$)/i : /^(?:application|text)\/javascript\s*(?:;|$)/i;
  return usable(response) && response.type==='basic' && response.url===url &&
    mime.test(response.headers.get('content-type')) &&
    !/cookie|authorization/i.test(response.headers.get('vary'));
}
let legacy;
async function cleanLegacy(keep) {
  const sources=new Map();
  for (const key of await caches.keys()) {
    if (!/^structs-shell-[\da-z]{8,9}$/.test(key)) continue;
    const cache=await caches.open(key);
    for (const req of await cache.keys()) {
      if (!req.url.startsWith(base)) continue;
      if (keep && /^assets\/(?:[\w.-]+-)?[\w-]{8}\.(?:js|css)$/.test(req.url.slice(base.length)) &&
          req.method==='GET' && req.mode!=='navigate' && !req.headers.has('Authorization') && !req.headers.has('Range') &&
          bundle(req.url,await cache.match(req).catch(()=>null))) sources.set(req.url,cache);
      else await cache.delete(req);
    }
    if (!(await cache.keys()).length) await caches.delete(key);
  }
  return sources;
}

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
// Keep one working fallback, including when a phone loses its signal
// halfway through a deployment. Other apps on this host are independent.
async function retainPrevious() {
  let ready=false;
  for (const key of await generations()) {
    if (!ready && await caches.match(base,{cacheName:key})) ready=true;
    else await caches.delete(key);
  }
  legacy=await cleanLegacy(!await caches.match(base,{cacheName}));
}
self.addEventListener('activate', event => event.waitUntil(
  retainPrevious().catch(()=>{}).then(()=>self.clients.claim())));

// Only content-hashed files keep their meaning across deployments.
let prior;
async function previous(url) {
  if (url.startsWith(base+'assets/')) {
    for (const key of await (prior ??= generations())) {
      const hit=await caches.match(url,{cacheName:key});
      if (hit) return hit;
    }
  }
}

// A stylesheet can fail before we claim the first page and succeed on
// an in-game retry. Keep only the required static paths across worker
// restarts. Serialize the first check and later repairs, never downloads.
const pending=base+'.shell-pending';
let missing, updates=Promise.resolve();
function queue(job) {
  updates=updates.then(job).catch(()=>{missing=undefined;});
  return updates;
}
const required=url=>url.startsWith(base+'assets/');
// A page can finish loading before this worker controls it. Reuse the
// HTTP cache only on a page report. Repairs check CacheStorage alone.
async function seed(urls) {
  const current = await active;
  const absent=missing=new Set();
  if (!current || await current.match(base)) return;
  const staged=await current.match(pending);
  if (!urls && !staged) return;
  const files = new Set((urls || []).filter(asset));
  if (staged) {
    const paths=await staged.json();
    if (!Array.isArray(paths) || !paths.length || !paths.every(url=>asset(url) && required(url))) return;
    for (const url of paths) files.add(url);
  }
  // Even if resource timing has already dropped its earliest entries,
  // never promote a release missing its entry point or initial styles.
  for (const [,path] of SHELL.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+\.(?:js|css))"/g)) {
    const url=new URL(path,base).href;
    if (asset(url)) files.add(url);
  }
  // The old worker may have served a shared chunk after the phone evicted
  // its HTTP cache. Adopt only this build's files and discard the rest.
  const old=legacy ??= await cleanLegacy(true);
  await Promise.all([...files].map(async url => {
    const hit=await current.match(url);
    if (hit && (!required(url) || bundle(url,hit))) return;
    if (!urls) {absent.add(url);return;}
    let response=await previous(url) ||
      await fetch(url,{cache:'only-if-cached',mode:'same-origin',redirect:'error'}).catch(()=>null);
    if ((!response || response.status===504) && old.has(url)) {
      const copy=await old.get(url).match(url).catch(()=>null);
      if (bundle(url,copy)) response=copy;
    }
    if (required(url) ? !bundle(url,response) : !usable(response)) {
      if (required(url)) absent.add(url);
      return;
    }
    await current.put(url,response);
  }));
  if (!files.size) return;
  if (absent.size) {
    if (urls) await current.put(pending,new Response(JSON.stringify([...files].filter(required))));
    return;
  }
  await current.put(base,new Response(SHELL,{headers:{'Content-Type':'text/html; charset=utf-8'}}));
  if (staged) await current.delete(pending);
  if (old.size) legacy=await cleanLegacy(false);
}
self.addEventListener('message', event => {
  const urls=event.data?.visited;
  if (event.source?.url?.startsWith(base) && Array.isArray(urls) && urls.length <= 256)
    event.waitUntil(queue(()=>seed(urls)));
});

async function offline(response) {
  for (const name of [cacheName,...await generations()]) {
    const shell=await caches.match(base,{cacheName:name});
    if (shell) return shell;
  }
  return response || Response.error();
}
// On a train the radio can be connected while the host never answers.
// Give a working installed game a way through, but wait for the network
// on a first visit or if the browser has evicted the cache.
async function navigate(req) {
  const online=fetch(req,{cache:'no-cache'}).then(r=>r.status>=500?offline(r):r,()=>offline());
  let timer;
  const slow=new Promise(resolve=>{
    timer=setTimeout(()=>resolve(offline().then(r=>r.type==='error'?online:r,()=>online)),3000);
  });
  try { return await Promise.race([online,slow]); }
  finally { clearTimeout(timer); }
}
self.addEventListener('fetch', event => {
  const req=event.request;
  if (req.method!=='GET' || !req.url.startsWith(base) || req.headers.has('Authorization') || req.headers.has('Range')) return;
  if (req.mode==='navigate') {
    // Network-first keeps new releases and the host's deep-link 404 page.
    event.respondWith(navigate(req));
    return;
  }
  if (!asset(req.url)) return;
  event.respondWith((async()=>{
    const cache=await active;
    const hit=await cache?.match(req.url).catch(()=>null);
    if (hit) return hit;
    const response=await previous(req.url).catch(()=>null) || await fetch(req);
    const needed=required(req.url);
    if (cache && (needed ? bundle(req.url,response) : usable(response))) {
      event.waitUntil(cache.put(req.url,response.clone()).then(()=>{
        if (needed) return queue(()=>{
          if (!missing || missing.delete(req.url) && !missing.size) return seed();
        });
      }).catch(()=>{}));
    }
    return response;
  })());
});
