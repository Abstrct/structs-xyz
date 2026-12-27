/* node scripts/studio/watchPerf.mjs
 * Serial offline Chrome profiles. Gate cleanup and resources owned by Watch,
 * report timings without treating host load as a player hardware benchmark. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { scoutFixture } from './watchScout.mjs';

const { watchArtKB } = JSON.parse(readFileSync(new URL('../../studio/budgets.json', import.meta.url), 'utf8')).bundle;

Object.assign(process.env, { VITE_GRASS_URL: 'off', VITE_LCD_URL: 'https://fixture.invalid',
  VITE_RPC_URL: 'https://fixture.invalid', VITE_RPC_WS_URL: 'wss://fixture.invalid/websocket' });

function instrument() {
  window.WebSocket = class extends EventTarget {
    static OPEN = 1;
    readyState = 0;
    close() { this.readyState = 3; }
    send() { window.scoutWorld.writes++; throw Error('Unexpected socket write'); }
  };
  const local = window.fetch.bind(window);
  window.fetch = async (request, init) => {
    const url = new URL(request.url || request, location.href);
    if (url.origin === location.origin) return local(request, init);
    if (url.pathname.endsWith('/structs/guild')) return Response.json({ Guild: [{ id: '0-5' }] });
    if (url.pathname.includes('/txs')) return Response.json({ tx_responses: [], total: '0' });
    return Response.json({});
  };
  performance.setResourceTimingBufferSize(2000);
  // Count only direct registrations by the production Watch chunk or its
  // source modules. Global engine, wallet and network timers are unrelated.
  const watch = () => /\/(?:watch[-.][^/]*\.js|watch\.ts|watch\/[^/]+\.ts)[:?]/.test(new Error().stack.split('\n')[3]);
  const timers = new Set(), listeners = [];
  const start = window.setInterval, stop = window.clearInterval;
  window.setInterval = (...args) => {
    const id = start(...args);
    if (watch()) timers.add(id);
    return id;
  };
  window.clearInterval = id => { timers.delete(id); stop(id); };
  for (const target of [document, window]) {
    const add = target.addEventListener.bind(target), remove = target.removeEventListener.bind(target);
    for (const [method, native, on] of [['addEventListener', add, true], ['removeEventListener', remove, false]]) {
      target[method] = (event, fn, opts) => {
        if (['storage', 'visibilitychange', 'keydown'].includes(event)) {
          const i = listeners.findIndex(l => l.target === target && l.event === event && l.fn === fn);
          if (on && i < 0 && watch()) listeners.push({ target, event, fn });
          if (!on && i >= 0) listeners.splice(i, 1);
        }
        native(event, fn, opts);
      };
    }
  }
  window.watchLive = () => [timers.size, listeners.length];
  window.watchHidden = value => {
    Object.defineProperty(document, 'hidden', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  };
}

async function profile(base, view, reducedMotion) {
  const b = await openBrowser(view, { siteBase: base, reducedMotion,
    init: '(' + instrument + ')();(' + scoutFixture + ')();',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate('(() => { const $=s=>document.querySelector(s); return (' + expr + ') })()');
  const wait = async (expr, timeout = 20000) => {
    for (const end = Date.now() + timeout; Date.now() < end; await sleep(60)) if (await read(expr)) return;
    throw Error('Waiting for ' + expr + ' on ' + await read('location.pathname'));
  };
  const go = (path, selector) => read(`(async () => {
    const previous = $('.gw'), start = performance.now();
    __structs.navigate(${JSON.stringify(path)});
    while (previous?.isConnected || !$(${JSON.stringify(selector)})) {
      if (performance.now() - start > 15000) throw Error('Route ' + location.pathname);
      await new Promise(requestAnimationFrame);
    }
    await new Promise(requestAnimationFrame);
    return performance.now() - start;
  })()`);
  // A duplicate image lookup can expose only a zero-byte memory-cache timing
  // entry. Read the actual response lengths once per distinct artwork.
  const sizes = new Map();
  b.on(({ method, params }) => {
    if (method !== 'Network.responseReceived') return;
    const { url, headers } = params.response;
    const path = new URL(url).pathname;
    if (!/^\/img\/watch[^/]*\.webp$/.test(path)) return;
    const bytes = Number(headers['Content-Length'] || headers['content-length']);
    if (bytes) sizes.set(path, bytes);
  });
  const transfers = () => read(`performance.getEntriesByType('resource')
    .filter(r => /\\/img\\/watch[^/]*\\.webp/.test(r.name) && r.transferSize > 300).length`);
  const metrics = async () => Object.fromEntries((await b.send('Performance.getMetrics')).result.metrics.map(m => [m.name, m.value]));
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    await b.send('Performance.enable');
    await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reducedMotion ? 'reduce' : 'no-preference' }] });
    await b.send('Page.navigate', { url: base + '/watch' });
    await wait("!$('#boot') && !!$('.gw-post') && $('.gw-hero img').naturalWidth", 30000);
    await wait("new Set(performance.getEntriesByType('resource').filter(r => r.name.includes('/img/watch')).map(r => r.name)).size >= 4");
    // Some Chrome builds expose neither Content-Length nor encodedBodySize
    // for the preloaded hero. Measure that observed resource once directly
    // from the loopback server, outside the browser's transfer counters.
    const entries = await read(`performance.getEntriesByType('resource')
      .filter(r => r.name.includes('/img/watch'))
      .map(r => [new URL(r.name).pathname, r.encodedBodySize])`);
    for (const [path, size] of entries) if (size) sizes.set(path, size);
    for (const path of new Set(entries.map(([path]) => path))) {
      if (sizes.has(path)) continue;
      const url = new URL(path, base);
      assert.equal(url.origin, new URL(base).origin);
      assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
      const response = await fetch(url, { redirect: 'error' });
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type') || '', /image\/webp/);
      sizes.set(path, (await response.arrayBuffer()).byteLength);
    }
    for (const name of ['watch', 'watch-landfall', 'watch-shipyard', 'watch-sortie'])
      assert.ok(sizes.get('/img/' + name + '.webp') > 0, 'Missing artwork ' + name);
    const cold = await transfers();
    const bytes = [...sizes.values()].reduce((a, n) => a + n, 0);
    assert.ok(sizes.size >= 4 && bytes <= watchArtKB * 1024, 'Watch art ' + JSON.stringify([...sizes]));
    const active = await read('watchLive()');
    assert.ok(active.every(n => n > 0), 'Watch ownership probe inactive ' + active);
    const clock = await read("watchHidden(true), $('.gw-clock').textContent");
    const hidden = await read('watchLive()');
    assert.equal(hidden[0], 0, 'hidden bridge still polling');
    await sleep(1150);
    assert.equal(await read("$('.gw-clock').textContent"), clock);
    await read('watchHidden(false)');
    assert.deepEqual(await read('watchLive()'), active);

    await go('/watch/scout/2-42', '[data-k=gw-scan]');
    await read("$('[data-k=gw-scan]').click()");
    await wait("!!$('[data-k=gw-sentry]')");
    const start = await read('scoutWorld.reads');
    await read(`(() => {
      window.watchNow = Date.now;
      $('[data-k=gw-sentry]').click();
      watchHidden(true);
      Date.now = () => watchNow() + 91000;
    })()`);
    await wait("$('.gw-sentry').innerText.includes('Paused')");
    assert.equal((await read('watchLive()'))[0],0,'hidden sentry waking up');
    assert.equal(await read('scoutWorld.reads'), start);
    await read('watchHidden(false)');
    await wait("$('.gw-sentry').innerText.includes('No change')");
    assert.equal(await read('scoutWorld.reads'), start + 2);
    // A suspended phone can miss the entire remaining watch window.
    // Restoring the tab should end the watch, with no catch-up requests.
    await read('watchHidden(true), Date.now = () => watchNow() + 3600000, watchHidden(false)');
    await wait("$('.gw-sentry').innerText.includes('Watch ended')");
    assert.equal(await read("!!$('[data-k=gw-keep-check]')"),false,'expired check offered for pinning');
    assert.equal(await read('scoutWorld.reads'), start + 2, 'expired sentry caught up missed reads');
    await read("Date.now = watchNow, $('[data-k=gw-sentry]').click(), Date.now = () => watchNow() - 60000, dispatchEvent(new Event('online'))");
    await wait("$('.gw-sentry').textContent.includes('clock moved back')");
    assert.equal(await read('scoutWorld.reads'), start + 2, 'a reversed clock extended the watch');
    await read("Date.now = watchNow, $('[data-k=gw-sentry]').click()");
    assert.equal(await read("$('.gw-sentry').classList.contains('watching')"), true);
    await go('/watch', '.gw-post');
    await read('Date.now = () => watchNow() + 182000, true');
    await sleep(1150);
    assert.equal(await read('scoutWorld.reads'), start + 2, 'sentry read after exit');
    await read('Date.now = watchNow, true');

    // A full quiet shift, with a simulated connection loss between two
    // checks. Only advance wall time. Do not speed up the app's own timers.
    await go('/watch/scout/2-42', '[data-k=gw-sentry]');
    const quiet = await read('scoutWorld.reads');
    const stored = () => read("JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith('xyz.watch.v1:') && k.endsWith(':guest'))))");
    const pinned = await stored();
    const career = await read("localStorage.getItem('structs.record.v1')");
    await read("$('[data-k=gw-sentry]').click()");
    for (let i = 1; i <= 6; i++) {
      if (i === 3) {
        await read("Object.defineProperty(navigator,'onLine',{value:false,configurable:true}),dispatchEvent(new Event('offline'))");
        await wait("$('.gw-sentry').textContent.includes('Paused')");
        assert.equal(await read('scoutWorld.reads'),quiet + 4);
        await read('delete navigator.onLine');
      }
      await read("Date.now=()=>watchNow()+" + i * 91000 + ",dispatchEvent(new Event('online'))");
      await wait('scoutWorld.reads === ' + (quiet + i * 2) + " && $('.gw-sentry').textContent.includes('" + i + "/6 · No change')");
    }
    await read("Date.now=()=>watchNow()+600001, dispatchEvent(new Event('online'))");
    await wait("$('.gw-sentry').textContent.includes('Watch ended · 6 checks')");
    assert.equal(await read("document.querySelectorAll('.gw-samples .checked').length"),6);
    await read("$('.gw-sentry').scrollIntoView({block:'center',behavior:'instant'})");
    assert.ok(await read("$('.gw').scrollWidth <= $('.gw').clientWidth+1 && $('[data-k=gw-keep-check]').offsetHeight >= 44"));
    if (process.env.STUDIO_WATCH_SHOTS) writeFileSync(process.env.STUDIO_WATCH_SHOTS + '/quiet-' + view.w + '.jpg', await b.shot('jpeg', 90));
    assert.deepEqual(await stored(),pinned,'quiet checks changed the journal automatically');
    await read("$('[data-k=gw-keep-check]').focus(), $('[data-k=gw-keep-check]').click()");
    await wait("document.activeElement===$('[data-k=gw-save-scout]') && $('.gw-feedback').textContent.includes('Last check pinned')");
    const accepted = await stored();
    const observed = accepted.sightings[0].at;
    assert.ok(observed > pinned.sightings[0].at && await read('Date.now()') - observed >= 50000,'check time was lost or renewed on acceptance');
    assert.deepEqual(accepted.reports, pinned.reports, 'quiet check saved an unsolicited report');
    assert.equal(await read("localStorage.getItem('structs.record.v1')"),career,'sentry earned career credit');
    assert.equal(await read('scoutWorld.reads'),quiet + 12);
    await read('Date.now=watchNow,true');
    await go('/watch', '.gw-post');
    const afterQuiet = await read('scoutWorld.reads');
    const times = [];
    let before;
    for (let i = 0; i < 4; i++) {
      if (i === 1) before = await metrics();
      for (const [path, selector] of [['/maker', '.gw-hulls button'], ['/maker/drill', '.wd-choice'],
        ['/captain', '.gw-results'], ['/scout/patrol', '.wd-choice'], ['/log', '.gw-log'], ['', '.gw-post']]) {
        const elapsed = await go('/watch' + path, selector);
        if (i) times.push(elapsed);
      }
      assert.deepEqual(await read('watchLive()'), active, 'Watch registrations grew across visits');
    }
    const after = await metrics();
    const cost = key => (1000 * (after[key] - before[key]) / times.length).toFixed(1);
    const warm = await transfers() - cold;
    assert.equal(warm, 0, 'repeated Watch art download');
    const animations = await read("$('.gw').getAnimations({subtree:true}).length");
    if (reducedMotion) assert.equal(animations, 0);
    assert.equal(await read('scoutWorld.reads'), afterQuiet);
    await go('/academy', '.screen.academy');
    const exited = await read('watchLive()');
    assert.deepEqual(exited, [0, 0], 'Watch work survived exit');
    if (reducedMotion) {
      const frame = '__structs.engine.renderer.info.render.frame';
      await wait('__structs.screens().academy?.atRest');
      const still = await read(frame);
      await sleep(500);
      assert.equal(await read(frame),still,'static Academy sky continued drawing');
      await read('__structs.engine.resize(), true');
      await wait(frame + ' > ' + still);
      const resized = await read(frame);
      await read('__structs.engine.reduceMotion=false');
      await wait(frame + ' > ' + (resized + 10));
    }
    assert.equal(await read('scoutWorld.writes'), 0);
    assert.equal(await read('__structs.txq.jobs.length'), 0);
    assert.deepEqual(b.problems, []);
    times.sort((a, b) => a - b);
    console.log('Watch', view.w, reducedMotion ? 'reduced' : 'normal', '· 24 switches, warm two-frame median',
      Math.round(times[times.length >> 1]) + 'ms, max', Math.round(times.at(-1)) + 'ms · tab script/layout per switch',
      cost('ScriptDuration') + '/' + cost('LayoutDuration') + 'ms · art', Math.round(bytes / 1024),
      'KiB, warm transfers', warm, '· intervals/listeners active', active.join('/'),
      'hidden', hidden.join('/'), 'after exit', exited.join('/'), '· hidden/late planet reads 0 · animations', animations);
  } finally { await b.close(); }
}

const site = await serveSite();
try {
  await profile(site.base, { w: 1440, h: 900 }, false);
  await profile(site.base, { w: 390, h: 844, mobile: true }, false);
  await profile(site.base, { w: 320, h: 568, mobile: true }, true);
} finally { await site.close(); }
