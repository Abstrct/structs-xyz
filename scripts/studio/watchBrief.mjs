/* node scripts/studio/watchBrief.mjs with Node 22+ and Chrome. Optionally
 * set STUDIO_DIST=dist, VITE_BASE=/shifts/ and STUDIO_WATCH_SHOTS=studio/reports. Each profile
 * has isolated storage, synthetic roster / depot reads and no signing keys. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { scoutFixture } from './watchScout.mjs';

Object.assign(process.env, { VITE_GRASS_URL: 'off', VITE_LCD_URL: 'https://fixture.invalid',
  VITE_RPC_URL: 'https://fixture.invalid', VITE_RPC_WS_URL: 'wss://fixture.invalid/websocket' });
const { visitId } = await tsImport('../../src/game/watch/visits.ts', import.meta.url);
const hash = 'AB14'.repeat(16);

function offline() {
  window.WebSocket = class extends EventTarget { close() {} };
  const local = window.fetch.bind(window);
  window.fetch = async (req, opts) => {
    const url = new URL(req.url || req, location.href);
    if (url.origin === location.origin) return local(req, opts);
    if (url.pathname.endsWith('/structs/guild')) {
      window.logKey = 'xyz.watch.v1:' + url.href.split('/structs/guild')[0] + ':guest:seen:0-5';
      return Response.json({ Guild: [{ id: '0-5' }, { id: '0-3' }] });
    }
    if (url.pathname.endsWith('/structs/fleet-depot')) return Response.json({
      depots: [6,5].map(n => {
        const types = n === 5 ? ['9','10'] : ['8','9','11'];
        return { depot: { id: '12-' + n, substationId: '4-' + n,
          listings: types.map(typeId => ({ typeId, bid: '32000', ask: '40000', maximum: '10', stock: '2' })) },
          denom: 'uguild.0-' + n, guildId: '0-' + n, height: '5000', supply: '34000000', draw: '19000000',
          vaultAddress: 'structs1depot' + n, fills: types.map(typeId => ({ typeId, bidQuantity: '4', askQuantity: '2' })) };
      }),
    });
    if (url.pathname.includes('/txs')) return Response.json({ tx_responses: [], total: '0' });
    return Response.json({});
  };
}

// Use the same public events as watchMember. Only dispatch to subscribers
// in this browser. Feed rows are retained for navigation and visibility changes.
function crewFixture(hash) {
  const { store, live } = window.__structs;
  const clock = Date.now, start = clock();
  const roster = (id, name, guildId = '0-5') => {
    store.players.set(id, { id, name, guildId });
    for (const change of store.changeL) change({ kind: 'player', id });
  };
  const add = (playerId, kind, height, minutes, planetId, extra = {}) => {
    const item = { kind, playerId, height, at: start - minutes * 60000, planetId, ...extra,
      tone: 'hint', text: kind === 'attack' ? 'Battle over ' + planetId : 'Signal from ' + planetId };
    store.feed.push(item);
    for (const receive of store.feedL) receive(item);
  };
  const hidden = value => {
    Object.defineProperty(document, 'hidden', { configurable:true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const sync = markers => {
    if (markers !== undefined) localStorage.setItem(logKey, markers);
    dispatchEvent(new StorageEvent('storage', { key:logKey, newValue:localStorage.getItem(logKey) }));
  };
  const jump = minutes => { Date.now = () => clock() + minutes * 60000; sync(); };
  roster('1-9', 'Juno');
  roster('1-19', 'Juno');
  roster('1-27', 'Aster');
  // No dated, in-window role observations here. Cover the guild's own
  // calendar boundary, a replay with no timestamp and a different roster.
  add('1-42', 'attack', 4993, 3, '2-82');
  add('1-9', 'explore', 4994, 26 * 60, '2-73');
  add('1-9', 'explore', 4995, 1, '2-74', { replay:true });
  add('1-9', 'explore', 4996, -90, '2-75');
  const send = (height, minutes, type, data) => {
    const tx = { height, time:start - minutes * 60000, hash:'', events:[{ type, data }] };
    for (const receive of live.txL) receive(tx);
  };
  send(4997, 60, 'EventGuild', { guild: { id:'0-5' } });
  const deliver = () => {
    // The first live battle also triggers the independent global toast.
    add('1-27', 'attack', 5002, 25, '2-43', { hash });
    // Competing details for one logical receipt. Both are individually
    // valid, but neither replay nor planet is safe for this row.
    add('1-27', 'attack', 5000, 48, '2-91', { hash:'12AB'.repeat(16) });
    add('1-27', 'attack', 5000, 48, '2-92', { hash:'FD34'.repeat(16) });
    add('1-9', 'explore', 5001, 40, '2-42');
    send(5010, 12, 'EventFleetDepotShipOut', { eventFleetDepotShipOutDetail:
      { playerId:'1-19', structId:'5-44', typeId:'10', depotId:'12-5' } });
    add('1-9', 'explore', 5011, 8, '2-71');
    add('1-19', 'mine', 5012, 2, '2-44');
  };
  window.crew = { add, deliver, roster, hidden, sync, jump, send };
}

async function check(base, view) {
  const b = await openBrowser(view, { siteBase:base,
    init:'(' + offline + ')();(' + scoutFixture + ')();',
    flags:['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
  });
  const read = expr => b.evaluate(`(() => {
    const $ = sel => document.querySelector(sel), all = sel => Array.from(document.querySelectorAll(sel));
    const root = $('.gw-recap'), card = $('.gw-briefing'), active = document.activeElement;
    const get = key => $('[data-k="gw-brief' + (key ? '-' + key : '') + '"]');
    const rows = all('.gw-feed .gw-event'), ids = rows.map(e => e.dataset.event);
    const range = $('[data-k=gw-range]');
    const prefix = ${JSON.stringify(base)};
    const route = target => target?.href?.startsWith(prefix + '/') ? target.href.slice(prefix.length) : undefined;
    const source = route(get('source'));
    return (${expr});
  })()`);
  const wait = async (expr, ms = 10000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(70)) if (await read(expr)) return;
    throw Error('Timeout ' + expr + '\n' + await read(`JSON.stringify({ route:location.pathname,
      summary:root?.innerText, source, focus:active?.outerHTML.slice(0,120), headline:$('.gw-feed')?.textContent })`));
  };
  const point = async key => {
    const ref = key.startsWith('gw-') ? `$('[data-k=${key}]')` : `get('${key}')`;
    await wait(`!!${ref}`);
    await read(`${ref}.scrollIntoView({ block:'center', inline:'nearest', behavior:'instant' })`);
    await read(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))`);
    const pt = await read(`(() => {
      const el=${ref}, r=el.getBoundingClientRect(), x=r.left + r.width/2, y=r.top + r.height/2;
      return el.contains(document.elementFromPoint(x,y)) && {x,y};
    })()`);
    assert.ok(pt, 'Not reachable: brief-' + key);
    return pt;
  };
  const tap = async (key = '') => {
    const pt = await point(key);
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[pt] });
      await b.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
    } else for (const type of ['mousePressed','mouseReleased']) {
      await b.send('Input.dispatchMouseEvent', { type, ...pt, button:'left', clickCount:1 });
    }
  };
  const swipe = async (direction, expected, end) => {
    const face = "card.querySelector('.gw-face')";
    await read(`${face}.scrollIntoView({block:'center', behavior:'instant'})`);
    await sleep(80);
    const center = await read(`(() => {
      const el=${face}, r=el.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
      return [-50,0,50].every(dx => el.contains(document.elementFromPoint(x+dx,y))) && {x,y};
    })()`);
    assert.ok(center, 'Cannot swipe the recap card');
    for (let i=0; i<=8; i++) {
      const x = center.x + (direction === 'left' ? 1 : -1) * (50 - i*12.5);
      await b.send('Input.dispatchTouchEvent', { type:i ? 'touchMove' : 'touchStart', touchPoints:[{ x, y:center.y }] });
      await sleep(16);
    }
    await b.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
    await sleep(110);
    assert.equal(await read('route(location)'), '/watch', 'Swipe activated a link');
    await track('scout', '/planet/' + expected, end);
  };
  const layout = async name => {
    await read(`root.scrollIntoView({block:'center',behavior:'instant'})`);
    await sleep(165);
    const width = await read('innerWidth');
    assert.ok(await read(`[$('.gw'),root,card].every(el => el.scrollWidth <= el.clientWidth+1)`), name + ' overflow on ' + width);
    const small = await read(`all('.gw-recap :is(summary,button,a)').filter(el =>
      el.offsetWidth && (el.offsetWidth<44 || el.offsetHeight<44)).map(el=>[el.dataset.k,el.offsetWidth,el.offsetHeight])`);
    assert.deepEqual(small, [], 'Undersized control on ' + width);
    if (process.env.STUDIO_WATCH_SHOTS) writeFileSync(process.env.STUDIO_WATCH_SHOTS + '/brief-' + name + '-' + width + '.jpg', await b.shot('jpeg', 90));
  };
  const stations = ['scout','maker','captain'];
  const choose = async (role, path) => {
    await wait(`root?.open && get('${role}')?.getAttribute('aria-pressed') === 'true' && source === '${path}'`);
    assert.equal(await read(`all('.gw-briefing').length`), 1);
    assert.equal(await read(`all('.gw-recap [aria-pressed=true]').length`), 1);
    assert.doesNotMatch(await read('card.textContent'), /Battle over|Signal from|\b[01259]-\d+\b/);
    assert.doesNotMatch(await read("all('.gw-briefing [aria-label]').map(e=>e.ariaLabel).join(' ')"), /\b[01259]-\d+\b/);
  };
  const back = async (role,path) => {
    await read(`history.back()`);
    await choose(role, path);
  };
  const track = async (role, path, end) => {
    await choose(role, path);
    assert.ok(await read(`!!card.querySelector('.gw-brief-track')?.offsetWidth`), 'No timeline for ' + role);
    for (const direction of ['earlier','later']) {
      assert.ok(await read(`!!get('${direction}')?.offsetWidth`));
      assert.equal(await read(`get('${direction}').getAttribute('aria-disabled') === 'true'`), direction === end,
        direction + ' boundary for ' + role + ' at ' + path);
    }
  };
  const latest = ['1-9:explore:5011', '1-19:mine:5012'].map(visitId).join(',');
  let markers = latest;
  const verify = async () => {
    assert.equal(await read('localStorage.getItem(logKey)'), markers, 'The recap marked a receipt seen');
    assert.equal(await read('scoutWorld.writes + scoutWorld.reads + __structs.txq.jobs.length'), 0, 'Scan, write or order');
    assert.deepEqual(b.problems, []);
  };
  const opaque = async key => {
    const state = await read('history.state');
    assert.deepEqual(Object.keys(state || {}), [key], 'Unexpected briefing data in history');
    assert.ok(typeof state[key] === 'string' && state[key].length > 0);
    assert.doesNotMatch(state[key], /1-9|1-19|2-71|Juno|explore|:seen:/i);
  };
  const journal = () => read(`Object.keys(localStorage).filter(k => k.startsWith('xyz.watch.'))
    .sort().map(k => [k,localStorage.getItem(k)])`);

  try {
    await b.send('Network.setBlockedURLs', { urls:['https://*','wss://*'] });
    await b.send('Page.navigate', { url:base + '/watch' });
    await wait(`!$('#boot') && !!$('.gw-post') && !!window.logKey && !!__structs.store.coreLoaded`, 30000);
    assert.equal(await read('!!root?.open'), false);
    await b.evaluate('(' + crewFixture + ')(' + JSON.stringify(hash) + ')');
    await sleep(350);
    assert.equal(await read(`!!get('')?.offsetWidth`), false,
      'An outsider, guild-only, future, old or undated receipt created a station');
    await read(`crew.sync('${markers}'), crew.deliver()`);
    await wait(`!!get('')?.offsetWidth && $('.gw-feed').textContent.includes('Ore mined')`);
    assert.equal(await read('root.open'), false);
    await tap();
    await track('scout', '/planet/2-42', 'earlier');
    assert.deepEqual(await read(`all('.gw-recap [aria-pressed]').map(b => b.dataset.k)`), stations.map(r => 'gw-brief-' + r));
    assert.equal(await read(`route(get('scan'))`), '/watch/scout/2-42');
    await layout('scout');
    if (view.mobile) {
      await swipe('right', '2-42', 'earlier');
      await swipe('left', '2-71', 'later');
      await swipe('left', '2-71', 'later');
      await swipe('right', '2-42', 'earlier');
    }
    await verify();
    await tap('scan');
    await wait(`route(location) === '/watch/scout/2-42' && !!$('[data-k=gw-scan]')`);
    await verify();
    await back('scout', '/planet/2-42');

    // The newest planet has already been seen. Open its local task,
    // then return to this specific receipt instead of the highlight.
    await tap('later');
    await track('scout', '/planet/2-71', 'later');
    assert.match(await read('card.innerText'), /\bSeen\b/i);
    assert.equal(await read(`route(get('scan'))`), '/watch/scout/2-71');
    await tap('scan');
    await wait(`route(location) === '/watch/scout/2-71' && !!$('[data-k=gw-scan]')`);
    await back('scout', '/planet/2-71');
    await tap('earlier');
    await track('scout', '/planet/2-42', 'earlier');
    await verify();

    const depot = '/economy/depot/12-5-hull-10';
    await tap('maker');
    await track('maker', depot, 'earlier');
    await tap('later');
    await track('maker', '/planet/2-44', 'later');
    assert.match(await read('card.textContent'), /Ore mined/);
    assert.equal(await read(`!!get('test') || !!get('scan')`), false, 'Mining inherited another receipt’s action');
    await tap('earlier');
    await track('maker', depot, 'earlier');
    assert.equal(await read(`route(get('test'))`), '/watch/maker/space-10');
    assert.ok(await read(`card.textContent.includes('SAM Launcher')`));
    await layout('maker');
    if (view.mobile) for (const [width,height] of [[320,400],[568,320],[390,844]]) {
      await b.send('Emulation.setDeviceMetricsOverride',{ width, height, mobile:true, deviceScaleFactor:1 });
      await wait('innerWidth === ' + width + ' && innerHeight === ' + height);
      await choose('maker', depot);
      await layout('reflow');
      await point('test');
      await point('source');
      if (width === 320) {
        const name = 'OrionNorthEasternCartographyExpeditionaryCommand';
        await read(`crew.roster('1-19','${name}')`);
        await wait(`card?.textContent.includes('${name}')`);
        await tap('later');
        await track('maker', '/planet/2-44', 'later');
        assert.ok(await read(`card.textContent.includes('${name}')`));
        await layout('long');
        await tap('earlier');
        await track('maker', depot, 'earlier');
        await read(`crew.roster('1-19', undefined)`);
        await wait(`!card?.textContent.includes('${name}') && card?.textContent.includes('Unknown pilot')`);
        const face = await read(`card.querySelector('.gw-face').innerText`);
        assert.equal(face.match(/Unknown pilot/g)?.length, 1, 'Missing nickname should resolve to a neutral name: ' + face);
        await layout('id');
        await read(`crew.roster('1-19','Juno')`);
        await wait(`card?.textContent.includes('Juno')`);
      }
    }
    await tap('test');
    await wait(`route(location) === '/watch/maker/space-10' && $('.gw-design h2')?.textContent === 'SAM Launcher'`);
    await back('maker', depot);
    await tap('source');
    await wait(`route(location) === '${depot}' && $('.fd-plan h3')?.textContent === 'SAM Launcher'`);
    assert.equal(await read(`$('.fd-yard').value`), '12-5');
    await back('maker', depot);
    await tap('captain');
    await track('captain', '/combat/' + hash + '/by/1-27', 'later');
    assert.ok(await read(`card.textContent.includes('Attack recorded')`));
    await layout('captain');
    await tap('earlier');
    await track('captain', '/player/1-27', 'earlier');
    assert.match(await read('card.textContent'), /Aster/);
    assert.doesNotMatch(await read('card.textContent'), /2-9[12]|replay/i);
    assert.deepEqual(await read(`Array.from(card.querySelectorAll('a'), route)`), ['/player/1-27']);
    await layout('ambiguous');
    await tap('later');
    await track('captain', '/combat/' + hash + '/by/1-27', 'later');
    await verify();

    // A second tab reads the last unseen discovery. This station must
    // now fall back to its latest dated receipt and remain usable.
    markers = latest + ',' + visitId('1-9:explore:5001');
    await read(`crew.sync('${markers}')`);
    await tap('scout');
    await choose('scout', '/planet/2-71');
    await verify();
    // Correct the local clock in both directions. An observation that
    // leaves the chart must stop being a candidate immediately.
    await read(`crew.jump(120)`);
    await wait(`!!get('update') || source === '/planet/2-75'`);
    if (await read(`!!get('update')?.offsetWidth`)) await tap('update');
    await choose('scout', '/planet/2-75');
    await read(`crew.jump(0)`);
    await choose('scout', '/planet/2-71');

    // Fresh work must not silently retarget the link under the reader.
    await read(`get('source').focus()`);
    await read(`crew.add('1-9','explore',5020,1,'2-67')`);
    await wait(`!!get('update')?.offsetWidth`);
    assert.equal(await read('source'), '/planet/2-71');
    assert.ok(await read(`active === get('source')`), 'Live prepend took focus from the source');
    await layout('new');
    await tap('update');
    await choose('scout', '/planet/2-67');
    await verify();

    await read(`crew.hidden(true), crew.add('1-27','raid',5021,0,'2-68')`);
    await sleep(280);
    assert.equal(await read('source'), '/planet/2-67');
    await read('crew.hidden(false)');
    await wait(`root?.open && !!get('captain')?.offsetWidth`);
    await tap('captain');
    await choose('captain', '/planet/2-68');

    // Two Junos. Open a non-highlighted discovery between 481 newer
    // actions and another page of earlier activity by the same pilot.
    await tap('scout');
    await choose('scout', '/planet/2-67');
    await tap('earlier');
    await choose('scout', '/planet/2-71');
    await read(`Array.from({length:492}, (_,i) => crew.add('1-9','theft',5500+i,i<480 ? 0 : 15,'2-69'))`);
    await wait(`$('.gw-feed').textContent.includes('Ore seized')`);
    assert.equal(await read(`card.querySelector('.gw-face button[data-k=gw-brief-log]')?.textContent.trim()`), 'Log');
    assert.match(await read(`get('log').getAttribute('aria-label')`), /Juno · Contact/);
    const beforeLog = await journal();
    await read(`(() => {
      window.peakRows = 0;
      window.watchRows = new MutationObserver(() => {
        peakRows = Math.max(peakRows, document.querySelectorAll('.gw-feed .gw-event').length);
      });
      watchRows.observe(document.querySelector('.gw').closest('#ui'), {childList:true,subtree:true});
    })()`);
    await tap('log');
    await wait(`route(location) === '/watch/log' && $('select[data-k=gw-member]')?.value === '1-9' &&
      active.dataset.event === '1-9:explore:5011'`);
    await opaque('crew');
    const options = await read(`Array.from($('select[data-k=gw-member]').options, o => [o.value,o.textContent])`);
    for (const id of ['1-9','1-19']) assert.match(new Map(options).get(id), /Juno/);
    const page = async () => {
      const result = await read(`({ ids, label:range.innerText, focused:ids.indexOf(active.dataset.event) })`);
      const [start,end,total] = result.label.match(/\d+/g).map(Number);
      assert.equal(end - start + 1, result.ids.length);
      assert.ok(end <= total && start >= 1 && result.ids.every(id => id.startsWith('1-9:')), 'Wrong actor or page');
      return { ...result, start, end, total };
    };
    const deep = await page();
    assert.equal(deep.ids.length, 30);
    assert.equal(deep.start + deep.focused, 482);
    await wait(`(() => {
      const r=active.getBoundingClientRect();
      return active.dataset.event === '1-9:explore:5011' &&
        active.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    })()`);
    assert.equal(await read('route(active)'), '/planet/2-71');
    assert.notEqual(await read('getComputedStyle(active).boxShadow'), 'none', 'No visual marker on the chosen receipt');
    if (process.env.STUDIO_WATCH_SHOTS) writeFileSync(process.env.STUDIO_WATCH_SHOTS + '/brief-log-' + view.w + '.jpg', await b.shot('jpeg', 90));
    await verify();

    // The live store retains 300 items. The older receipt must be
    // restored from the larger pulse cache, even though Juno is already
    // represented by hundreds of newer items in the first render.
    const resumeReceipt = async () => {
      const before = await read('ids');
      await read(`(() => {
        const feed = __structs.store.feed;
        feed.splice(0, feed.length - 300);
        window.resumeFocus = [];
        window.noteFocus = e => { if (e.target.dataset.event) resumeFocus.push(e.target.dataset.event); };
        document.addEventListener('focusin', noteFocus);
        crew.hidden(true);
        crew.hidden(false);
      })()`);
      await sleep(500);
      await wait(`active.dataset.event === '1-9:explore:5011' && rows.length === ${before.length}`);
      await read(`document.removeEventListener('focusin', noteFocus)`);
      assert.ok(await read(`resumeFocus.every(id => id === '1-9:explore:5011')`), 'A different receipt briefly took focus');
      assert.deepEqual(await read('ids'), before, 'Resuming displaced the active receipt');
    };
    await resumeReceipt();
    if (view.mobile) for (const [width,height] of [[320,568],[390,844]]) {
      await b.send('Emulation.setDeviceMetricsOverride',{ width, height, mobile:true, deviceScaleFactor:1 });
      await wait('innerWidth === ' + width + ' && innerHeight === ' + height);
      await read(`active.scrollIntoView({block:'center',behavior:'instant'})`);
      await wait(`range.offsetWidth && $('.gw-log').offsetHeight <= 60 && $('.gw').scrollWidth <= innerWidth+1`);
    }
    await tap('gw-newer');
    await wait('active === rows.at(-1)');
    const newer = await page();
    assert.equal(newer.end, deep.start - 1);
    await read(`crew.add('1-9','theft',7000,0,'2-69')`);
    await wait(`parseInt(range.textContent,10) === ${newer.start + 1}`);
    assert.equal(await read('active.dataset.event'), newer.ids.at(-1));
    assert.deepEqual(await read('ids'), newer.ids, 'Live prepend displaced the active page');
    await tap('gw-more');
    await wait('active === rows[0]');
    assert.deepEqual(await read('ids'), deep.ids);
    await tap('gw-more');
    await wait(`active === rows[0] && $('[data-k=gw-more]').hidden`);
    const oldest = await page();
    assert.equal(oldest.start, deep.end + 2);
    assert.equal(oldest.end, oldest.total);
    await tap('gw-newer');
    await wait('active === rows.at(-1)');
    assert.deepEqual(await read('ids'), deep.ids);
    await tap('gw-filter-scout');
    await wait(`range.hidden && ids.length && ids.every(id => id.startsWith('1-9:explore:'))`);
    await tap('gw-filter-all');
    await wait(`!range.hidden && $('[data-k=gw-newer]').hidden && ids[0] === '1-9:theft:7000'`);
    assert.equal((await page()).start, 1);
    await tap('gw-everyone');
    await tap('gw-filter-scout');
    await wait(`!$('.gw-member-card') && ids.includes('1-9:explore:5011')`);
    await read(`rows[ids.indexOf('1-9:explore:5011')].focus()`);
    await resumeReceipt();
    assert.equal(await read(`$('select[data-k=gw-member]').value`), '');
    assert.equal(await read('watchRows.disconnect(), peakRows'), 30, 'Receipt jump mounted too many rows');
    await verify();
    await back('scout', '/planet/2-71');
    await wait(`route(location) === '/watch' && active === get('log')`);
    await opaque('recap');
    assert.deepEqual(await journal(), beforeLog, 'Following a receipt changed Watch data');
    await verify();

    await read(`crew.roster('1-19','Juno','0-3')`);
    await wait(`!get('maker')?.offsetWidth`);
    assert.equal(await read(`!!get('test')`), false);
    await verify();
    console.log('Crew recap · ' + view.w + ' · unseen first, three timelines, ambiguous attack, scan/test/listing Back, receipt 482 and Back, 30-row peak, paging, clock, live choice, hidden and roster changes. No scans or marks.');
  } finally { await b.close(); }
}

export { offline, crewFixture };

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const site = await serveSite();
  try {
    assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(site.base).hostname), 'Local preview only');
    await check(site.base, { w:390, h:844, mobile:true });
    await check(site.base, { w:1440, h:900 });
  } finally { await site.close(); }
}
