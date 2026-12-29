/* STUDIO_DIST=dist [STUDIO_ALT_DIST=new-dist] node scripts/studio/helionOffline.mjs
 * Two production builds can share the same base and disposable browser.
 * Keep CacheStorage, clear Chrome's HTTP cache and cut off the static host. */
import assert from 'node:assert/strict';
import {existsSync,readFileSync,realpathSync} from 'node:fs';
import {createServer} from 'node:http';
import {extname,join,sep} from 'node:path';
import {openBrowser,sleep} from './cdp.mjs';
import {offline,setup,types as catalogue} from './landfall.mjs';
import {installTactics} from './bridgeFixture.mjs';

function file(dir,path) {
  const name=realpathSync(join(dir,path));
  assert.ok(name.startsWith(dir+sep),'Asset outside build directory');
  return readFileSync(name);
}
const builds=[process.env.STUDIO_DIST || 'dist',process.env.STUDIO_ALT_DIST].filter(Boolean).map(path=>{
  const dir=realpathSync(path);
  const html=file(dir,'index.html').toString();
  const entry=/src="(\/(?:[\w.-]+\/)*)assets\/([\w-]+\.js)"/.exec(html);
  const id=/<html[^>]+data-build="([a-z0-9]+)"/.exec(html)?.[1];
  assert.ok(id && entry && existsSync(join(dir,'sw.js')),'Expected a production build at '+path);
  return {dir,id,scope:entry[1],entry:entry[1]+'assets/'+entry[2]};
});
const {scope}=builds[0];
if (builds[1]) {
  assert.equal(builds[1].scope,scope,'Both builds must use the same base');
  assert.notEqual(builds[1].id,builds[0].id,'Expected a different build for the deploy');
}
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml',
  '.woff2':'font/woff2','.ttf':'font/ttf','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg',
  '.mp3':'audio/mpeg','.webmanifest':'application/manifest+json'};
let site,probes=0,gate,slow,failed=false,mode='drop',first=true,upgrade=false,checks=0;
let dropStyles=false,resumeStyle;
let dropOpening=false,openingSheet;
let dropField=false,fieldSheet,releaseField,restoredField=false;
const missedStyles=new Set();
const downloads=new Set(),duplicates=new Set(),sentinel='structs-shell-/other-project/-keep';
const host=createServer(async(req,res)=>{
  const url=new URL(req.url,origin);
  if (req.method==='GET' && url.origin===origin && url.pathname.startsWith(scope)) {
    let path=url.pathname.slice(scope.length);
    if (mode==='slow' && path==='live') {slow=res;return;}
    if (mode==='503' && path==='helion') {failed=true;return res.writeHead(503).end('Unavailable');}
    if (mode!=='online') return res.destroy();
    if (upgrade && !path) {checks++;await sleep(900);}
    if (path==='held.js' && !gate) {gate=res;return;}
    if (path==='api/img/private.svg') {
      res.writeHead(200,{'cache-control':'no-store','content-type':'text/plain'});
      return res.end(String(++probes));
    }
    const delay=first && path==='helion';
    if (['','live','helion'].includes(path))
      path=path && existsSync(join(site.dir,path+'.html'))?path+'.html':'index.html';
    if (/^(?:(?:live|helion|index)\.html|sw\.js|manifest\.webmanifest|icon(?:-\d+)?\.(?:png|svg)|(?:assets|fonts|img|sound)\/(?:[\w-]+\/)*[\w.-]+\.[\w]+)$/.test(path) &&
        types[extname(path)] && existsSync(join(site.dir,path))) {
      const immutable=path.startsWith('assets/');
      if (dropOpening && immutable && path.endsWith('.css') && file(site.dir,path).includes('.voyage .vy-head{')) {
        openingSheet=path;
        return res.writeHead(503,{'content-type':'text/css','cache-control':'no-store'}).end();
      }
      if (immutable && path.endsWith('.css') && (dropStyles || dropField && file(site.dir,path).includes('.hf-hud'))) {
        if (dropField) {
          fieldSheet=path;
          await new Promise(resolve=>{releaseField=resolve;});
        } else missedStyles.add(path);
        return res.writeHead(503,{'content-type':'text/css','cache-control':'no-store'}).end();
      }
      if (path===fieldSheet) restoredField=true;
      if (missedStyles.has(path) && !resumeStyle) await new Promise(resolve=>{resumeStyle=resolve;});
      if (immutable && downloads.has(path)) duplicates.add(path);
      downloads.add(path);
      res.writeHead(200,{'content-type':types[extname(path)],'cache-control':immutable?'public, max-age=31536000, immutable':
        /\.html$|^sw\.js$/.test(path)?'no-cache':'public, max-age=3600'});
      const body=file(site.dir,path);
      // Model an unrelated slow analytics script without making a third-party request.
      if (delay) {
        first=false;
        return res.end(body.toString().replace('</head>',`<script async src="${scope}held.js"></script></head>`));
      }
      return res.end(body);
    }
  }
  res.writeHead(404).end();
});
await new Promise((resolve,reject)=>host.once('error',reject).listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+host.address().port,base=origin+scope;
const privateURL=base+'comms/room?probe=private';
let b;
async function wait(label,expr) {
  let last;
  for (const end=Date.now()+20000;Date.now()<end;await sleep(100)) {
    last=await b.evaluate(expr,4000).catch(e=>e.message);
    if (last===true) return;
  }
  throw Error(label+' timed out · '+JSON.stringify(last)?.slice(0,320)+' · '+b.problems.slice(-3).join(' · '));
}
async function open(path,build,destination=path) {
  const stamp=await b.evaluate('performance.timeOrigin');
  const nav=await b.send('Page.navigate',{url:base+path},mode==='slow'?7000:20000);
  assert.ok(!nav.error && !nav.result?.errorText,'Open '+path+' · '+(nav.error?.message || nav.result?.errorText));
  const selector=destination==='live'?'.voyage[data-mode=watch] [data-k=tab-home]':'.helion .hl-story-start';
  await wait('Open '+mode+' '+path,`performance.timeOrigin!==${stamp} && !document.querySelector('#boot') &&
    !!document.querySelector('${selector}')?.offsetHeight || document.body?.innerText.slice(0,160)`);
  assert.deepEqual(await b.evaluate(`[document.documentElement.dataset.build, document.querySelector('script[type=module][src]')?.src]`),
    [build.id,origin+build.entry],'Expected this deployment after '+mode+' navigation');
  assert.ok(await b.evaluate("'serviceWorker' in navigator && 'caches' in window"),'Service workers unavailable');
}
async function cold(build) {
  await b.restart(()=>{mode='drop';});
  assert.ok(!(await b.send('Network.clearBrowserCache')).error,'Could not clear HTTP cache');
  await open('helion',build);
  assert.equal(await b.evaluate("document.querySelector('.hl-story-start').textContent"),'Continue');
  await click('.hl-story-start');
}
async function click(selector) {
  await wait('Action '+selector,`!!document.querySelector('${selector}:enabled')?.offsetHeight`);
  await b.evaluate(`document.querySelector('${selector}').click()`);
}
async function stored(build) {
  await wait('Control and visited assets',`(async()=>{
    const sw=navigator.serviceWorker.controller;
    if (sw?.scriptURL!=='${base}sw.js?v=${build.id}' || sw.state!=='activated') return sw?.scriptURL || 'No controller';
    if (!await caches.match('${base}',{cacheName:'structs-shell-${base}|${build.id}'})) return 'Waiting for this build’s shell';
    const names=(await caches.keys()).filter(k=>k.startsWith('structs-shell-') && k!=='${sentinel}');
    const urls=(await Promise.all(names.map(async k=>(await (await caches.open(k)).keys()).map(r=>r.url)))).flat();
    const missing=performance.getEntriesByType('resource').map(r=>r.name)
      .filter(u=>u.startsWith('${base}assets/') && /\\.(js|css)$/.test(u) && !urls.includes(u));
    return missing.length?missing.slice(0,4):urls.some(u=>u.includes('private.svg') || /\\/(helion|live)(\\?|$)/.test(u))?
      'Cached data or navigation URL':urls.length>0;
  })()`);
}

async function guest(startLive=false) {
  const b=await openBrowser({w:390,h:844,mobile:true,dpr:1},{siteBase:base,
    flags:['--mute-audio','--disable-background-networking','--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=127.0.0.1',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
    init:`if (location.origin==='${origin}') {
      (${offline})();localStorage.setItem('structs.muted','1');
      if ('caches' in window && !localStorage.getItem('seeded')) {
        if (${startLive}) localStorage.setItem('structs.settings',JSON.stringify({startIn:'live'}));
        localStorage.setItem('seeded','1');
        window.seeded=Promise.all([
          caches.open('${sentinel}').then(c=>c.put('/other-project/test',new Response('keep'))),
          caches.open('structs-shell-m0n43bl9').then(c=>c.put('${privateURL}',new Response('old',{headers:{'Content-Type':'text/html'}})))
        ]).then(()=>true);
      }
    }`});
  await b.send('Network.setBlockedURLs',{urls:['https://*','ws://*','wss://*']});
  return b;
}

try {
  b=await guest();
  for (const [i,build] of builds.entries()) {
    site=build; mode='online';
    downloads.clear();
    await open('helion',build);
    await stored(build);
    assert.ok(![...downloads].some(p=>p.startsWith('assets/voyage-')),'Unvisited live screen downloaded');
    if (!i) {
      assert.ok(gate && !gate.destroyed && await b.evaluate("document.readyState!=='complete' && window.seeded"),
        'Worker should claim the first visit while a separate script is still loading');
      gate.writeHead(200,{'content-type':'text/javascript'}).end();
      assert.ok(await b.evaluate(`caches.match('${privateURL}').then(r=>!r)`),'Legacy private navigation retained');
      await click('.hl-story-start');
      await click('[data-order=trace]');
      await cold(build);
      assert.ok(await b.evaluate(`window.addEventListener('vite:preloadError',()=>window.missed=true);
        window.story=document.querySelector('.helion[data-stage=contact]');!!window.story`));
      await click('.hl-menu');
      await click('.hl-drawer [aria-label="Watch live"]');
      await wait('Unvisited live bridge preserves campaign',`!!window.missed && location.href==='${base}helion' &&
        window.story?.isConnected && window.story.dataset.stage==='contact' && !document.querySelector('.voyage')`);
      await b.evaluate(`localStorage.setItem('structs.settings',JSON.stringify({startIn:'live'}))`);
      await open('',build,'helion');
      assert.ok(await b.evaluate(`location.href==='${base}helion' && JSON.parse(localStorage.getItem('structs.settings')).startIn==='live'`),
        'Use the saved campaign without overwriting the installed launch preference');
      await b.evaluate("localStorage.removeItem('structs.settings')");
      mode='online';
      await open('helion',build);
      await click('.hl-story-start');
      await wait('Resume after reconnect',"!!document.querySelector('.helion[data-stage=contact]')");
      await click('.hl-menu');
      // The preload helper remembers a failed CSS URL. Leave JavaScript
      // available so even a broken retry can enter the unstyled bridge.
      const stamp=await b.evaluate(`window.story=document.querySelector('.helion[data-stage=contact]');
        window.addEventListener('vite:preloadError',()=>window.missed=true);performance.timeOrigin`);
      dropStyles=true;
      await click('.hl-drawer [aria-label="Watch live"]');
      await wait('Failed styles leave the campaign intact',`!!window.missed && location.href==='${base}helion' &&
        window.story?.isConnected && !document.querySelector('.voyage')`);
      assert.ok(missedStyles.size,'Exercise the missing stylesheet path');
      dropStyles=false;
      await click('.hl-drawer [aria-label="Watch live"]');
      await wait('Retry in flight',`location.href==='${base}live' && !!document.querySelector('.dc-now-loading') ||
        [location.pathname,!!document.querySelector('.voyage'),window.story?.isConnected,
         [...document.querySelectorAll('link[rel=stylesheet]')].map(link=>[new URL(link.href).pathname,!!link.sheet])]`);
      assert.ok(resumeStyle,'Hold a successful stylesheet response');
      await b.evaluate('history.back()');
      await wait('Back during the retry',`location.href==='${base}helion'`);
      resumeStyle();
      await wait('Cancelled load keeps the original story',`!document.querySelector('.dc-now-loading,#fade.on') &&
        !window.__structs.screens().live && window.story?.isConnected && window.story.dataset.stage==='contact'`);
      await click('.hl-drawer [aria-label="Watch live"]');
      await wait('Styled bridge in the same document',`performance.timeOrigin===${stamp} &&
        !!document.querySelector('.voyage .vy-head') && getComputedStyle(document.querySelector('.voyage .vy-head')).position==='absolute' &&
        !window.__structs.txq.jobs.length`);
      for (const path of missedStyles) assert.ok(downloads.has(path),'Missing stylesheet was not retried');
    } else await click('.hl-live');
    await wait('Watch live',"!!document.querySelector('.voyage[data-mode=watch] [data-k=tab-home]')");
    for (let n=0;n<2;n++) await b.evaluate(`fetch('${base}api/img/private.svg?probe=1',{headers:{Authorization:'fixture'}}).then(r=>r.text())`);
    assert.equal(probes,(i+1)*2,'Private data must always go to its host');
    await stored(build);
    assert.deepEqual([...duplicates],[],'Repeated static downloads');
    assert.equal(await b.evaluate(`caches.match('/other-project/test',{cacheName:'${sentinel}'}).then(r=>r?.text())`),'keep','Unrelated cache evicted');
    await cold(build);
    await click(i?'[data-order=manual]':'[data-order=free]');
    await wait('Local story advanced',`!!document.querySelector('.helion[data-stage=${i?'call':'proof'}]')`);
    if (!i) mode='slow';
    await open('live',build);
    assert.ok(await b.evaluate('!window.__structs.txq.jobs.length && !document.querySelector("[data-k^=commit-]")'));
    if (!i) {
      assert.ok(slow,'Expected a stalled bridge navigation');
      slow.destroy();
      mode='503';
      await open('helion',build);
      assert.ok(failed,'Expected the host to return 503');
    }
    assert.deepEqual(b.problems.filter(s=>!s.startsWith('log:')),[]);
    console.log('Offline reopen · '+build.id+' '+build.entry+' · continued story, visited live bridge, isolated cache, no orders');
  }
  // A fresh guest who only watched live can also start the installed app.
  await b.close();
  b=await guest();
  mode='online';
  await open('live',site);
  await stored(site);
  await b.restart(()=>{mode='drop';});
  await b.send('Network.clearBrowserCache');
  await open('',site,'live');
  assert.equal(await b.evaluate('location.href'),base+'live');
  assert.deepEqual(b.problems.filter(s=>!s.startsWith('log:')),[]);
  console.log('Installed launch recovered both ways with one visited view');
  // Lose a sheet on the very first opening, before the worker controls
  // the guest. Retrying Live should complete installation without a reload.
  await b.close();
  b=await guest(true);
  mode='online';dropOpening=true;
  await open('',site,'helion');
  dropOpening=false;
  assert.ok(openingSheet,'Miss the first Live stylesheet');
  await wait('Incomplete installation',`(async()=>{
    const cache=await caches.open('structs-shell-${base}|${site.id}');
    const staged=await cache.match('${base}.shell-pending');
    return !!navigator.serviceWorker.controller && !!staged && (await staged.json()).includes('${base}${openingSheet}') &&
      !await cache.match('${base}');
  })()`);
  const opening=await b.evaluate('performance.timeOrigin');
  await click('.hl-live');
  await wait('First Live retry',`!!document.querySelector('.voyage[data-mode=watch] [data-k=tab-home]')`);
  await stored(site);
  assert.equal(await b.evaluate('performance.timeOrigin'),opening);
  await b.restart(()=>{mode='drop';});
  assert.ok(!(await b.send('Network.clearBrowserCache')).error);
  await open('',site,'live');
  assert.ok(await b.evaluate(`location.href==='${base}live' && !window.__structs.txq.jobs.length &&
    getComputedStyle(document.querySelector('.voyage .vy-head')).position==='absolute'`));
  assert.deepEqual(b.problems.filter(s=>!s.startsWith('log:')),[]);
  console.log('First install · a successful Live retry now survives an offline restart');
  // A cold, previously unseen world can also lose all its JavaScript.
  // Restore the same release and try the same button without navigating
  // to another page between the two presses.
  await b.close();
  b=await guest();
  site=builds[0];mode='online';
  await open('helion',site);
  await stored(site);
  const visit=await b.evaluate("window.addEventListener('vite:preloadError',()=>window.missed=true);performance.timeOrigin");
  mode='drop';
  await click('.hl-live');
  await wait('Lost scripts preserve campaign',`window.missed && location.href==='${base}helion' &&
    !!document.querySelector('.hl-live') && !document.querySelector('.voyage')`);
  mode='online';
  await click('.hl-live');
  await wait('Same release after losing scripts',`!!document.querySelector('.voyage[data-mode=watch] [data-k=tab-home]') ||
    [location.pathname,document.body.innerText.slice(-120)]`);
  assert.ok(await b.evaluate(`performance.timeOrigin===${visit} && !window.__structs.txq.jobs.length`));
  console.log('Reconnect · first visit to live resumed on the same release');
  // A nested import can fail after Live has finished loading. Watch a
  // deployed fleet without a signer. Home and Raid share the field styles.
  await b.evaluate("window.__structs.empire.read=async()=>{}; window.__structs.navigate('/live/1-340')");
  await wait('Watch a pilot',"window.__structs.screens().live.id==='1-340'");
  await b.evaluate(`(${setup})(${JSON.stringify(catalogue)},true); (${installTactics})(); fixture.away()`);
  await wait('Spectator following the deployed fleet',`location.href==='${base}live/1-340' &&
    window.__structs.screens().live.p?.fleet?.status==='away' && !!document.querySelector('.voyage[data-mode=watch]')`);
  await b.evaluate('window.missed=false');
  dropField=true;
  await click('[data-k=tab-home]');
  for (let i=0;i<100 && !releaseField;i++) await sleep(40);
  assert.ok(fieldSheet && releaseField,'Hold the first field stylesheet in flight');
  await click('[data-k=tab-fleet]');
  await sleep(450);
  assert.ok(await b.evaluate("!!document.querySelector('.voyage:not([data-field])') && !window.missed"),
    'Fast switch must wait for the shared sheet before Fleet takes input');
  dropField=false;
  releaseField();
  await wait('The first stylesheet request failed','!!window.missed');
  await wait('Rejoin with field and raid styles',`['.hf-hud','.hr-strip'].every(selector=>{
    const el=document.querySelector('.voyage[data-field=raid] '+selector);
    return el?.offsetHeight && getComputedStyle(el).display==='flex' && getComputedStyle(el).pointerEvents==='auto';
  })`);
  assert.ok(restoredField,'The fleet must retry the missing field stylesheet');
  assert.ok(await b.evaluate(`performance.timeOrigin===${visit} && location.href==='${base}live/1-340' &&
    window.__structs.txq.paused && !fixture.orders.length && !window.__structs.txq.jobs.length &&
    !document.querySelector('[data-k^=commit-]')`));
  assert.deepEqual(b.problems.filter(s=>!s.startsWith('log:')),[]);
  console.log('Live reconnect · a missed Home stylesheet recovered in Fleet without a reload or an order');
  if (builds[1] && builds[1].entry!==builds[0].entry) {
    // A missing old chunk fails before the newer release check returns.
    // Back must cancel recovery. An intentional retry must land on Live.
    await b.close();
    b=await guest();
    site=builds[0];mode='online';
    await open('helion',site);
    await stored(site);
    const stamp=await b.evaluate('performance.timeOrigin');
    site=builds[1];upgrade=true;
    await click('.hl-live');
    for (const end=Date.now()+3500;!checks && Date.now()<end;) await sleep(30);
    assert.ok(checks,'Old chunk must start a release check');
    await b.evaluate('history.back()');
    await sleep(1200);
    assert.ok(await b.evaluate(`performance.timeOrigin===${stamp} && location.href==='${base}helion' &&
      !!document.querySelector('.hl-live')`),'Back during a release check leaves the current campaign alone');
    await click('.hl-live');
    await wait('Release at requested destination',`performance.timeOrigin!==${stamp} &&
      document.documentElement.dataset.build==='${site.id}' && location.href==='${base}live' &&
      !!document.querySelector('.voyage[data-mode=watch] [data-k=tab-home]')`);
    assert.ok(await b.evaluate('!window.__structs.txq.jobs.length'));
    assert.deepEqual(b.problems.filter(s=>!s.startsWith('log:')),[]);
    console.log('Mid-flight release · Back stayed on the opening, retry reached the updated live bridge');
  }
} finally {
  releaseField?.();
  await b?.close();
  host.close();
  host.closeAllConnections();
}
