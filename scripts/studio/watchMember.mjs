/* Crew log spotlight on a temporary phone profile. Run from the repository
 * root with Node 22+ and Chrome via node scripts/studio/watchMember.mjs.
 * STUDIO_DIST can name an existing local build. All public reads are fixtures. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { tsImport } from 'tsx/esm/api';
import { openBrowser, PAD_STUB, padPress, serveSite, sleep } from './cdp.mjs';
import { scoutFixture } from './watchScout.mjs';

Object.assign(process.env, { VITE_GRASS_URL: 'off', VITE_LCD_URL: 'https://fixture.invalid',
  VITE_RPC_URL: 'https://fixture.invalid', VITE_RPC_WS_URL: 'wss://fixture.invalid/websocket' });
const { visitId } = await tsImport('../../src/game/watch/visits.ts', import.meta.url);

function offline() {
  window.WebSocket = class extends EventTarget { close() {} };
  const local = window.fetch.bind(window);
  window.fetch = async (r, opts) => {
    const url = new URL(r.url || r, location.href);
    if (url.origin === location.origin) return local(r, opts);
    if (url.pathname.endsWith('/structs/guild')) return Response.json({ Guild: [{ id: '0-5' }, { id: '0-3' }] });
    if (url.pathname === '/structs/fleet-depot') return Response.json({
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

// Deliver typed transactions and feed observations to the same local
// subscribers as the main Watch suite. No DOM rows or counts are injected.
function receipts() {
  const { store, live } = window.__structs;
  const now = Date.now();
  const roster = (id, name = 'Juno', guildId = '0-5') => {
    store.players.set(id, { id, name, guildId });
    for (const change of store.changeL) change({ kind: 'player', id });
  };
  const feed = (playerId, kind, height, minutes, replay = false) => {
    const item = { playerId, kind, height, at: now - minutes * 60000, replay,
      text: 'untrusted event description', tone: 'hint', planetId: '2-42' };
    for (const receive of store.feedL) receive(item);
  };
  const tx = (height, minutes, type, data) => {
    const receipt = { height, time: now - minutes * 60000, hash: '', events: [{ type, data }] };
    for (const fn of live.txL) fn(receipt);
  };
  const trade = (playerId, height, minutes, typeId, side = 'Out') => {
    tx(height, minutes, 'EventFleetDepotShip' + side, {
      ['eventFleetDepotShip' + side + 'Detail']: { playerId, structId: '5-' + height, typeId, depotId: '12-5' },
    });
  };
  window.crew = { roster, feed, trade };
  roster('1-9');
  roster('1-19');
  roster('1-8', 'No receipts');
  feed('1-42', 'mine', 4995, 10); // belongs to 0-3
  tx(4977, 90, 'EventFleetDepotImport', { source: { guildId: '0-5', depotId: '12-5' } });
}

async function checkMember(b, base) {
  const read = expr => b.evaluate(`(() => {
    const $ = s => document.querySelector(s), all = s => Array.from(document.querySelectorAll(s));
    const member = $('select[data-k=gw-member]'), card = $('.gw-member-card'), active = document.activeElement;
    const receipt = n => !!card?.querySelector('time[data-height="' + n + '"]');
    const headlines = () => all('.gw-member-card .gw-signal').map(e => [e.querySelector('b').textContent, Number(e.querySelector('time').dataset.height)]);
    const rows = all('.gw-feed .gw-event'), ids = rows.map(e => e.dataset.event);
    return (${expr});
  })()`);
  const wait = async (expr, ms = 7000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(65)) if (await read(expr)) return;
    throw Error('Member timeout ' + expr + '\n' + await read(`JSON.stringify({
      focus: active?.outerHTML.slice(0,100), filter: member?.value, card: card?.textContent,
      ids, actions: all('.gw-member-card a').map(a => a.dataset.k),
      body: document.body.innerText.slice(0,460)
    })`));
  };
  const tap = async selector => {
    const sel = JSON.stringify(selector);
    await wait(`!!$(${sel})`);
    await read(`$(${sel}).scrollIntoView({block:'center',behavior:'instant'})`);
    await read('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
    const pt = await read(`(() => {
      const el = $(${sel}), r = el.getBoundingClientRect(), x = r.x + r.width/2, y = r.y + r.height/2;
      return el.contains(document.elementFromPoint(x,y)) && {x,y};
    })()`);
    assert.ok(pt, 'Touch blocked on ' + selector);
    await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
    await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const tab = async () => {
    for (const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent',
      { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  };
  const choose = async id => {
    // The phone picker is native. Commit the real select option through
    // its change handler and exercise the surrounding links by touch.
    await wait(`member && Array.from(member.options).some(o => o.value === '${id}')`);
    await read(`(() => {
      member.focus();
      member.value = '${id}';
      for (const name of ['input','change']) member.dispatchEvent(new Event(name, { bubbles: true }));
    })()`);
    await wait(`member.value === '${id}' && active === member`);
    assert.equal(await read(`all('.gw-member-card').length`), id ? 1 : 0);
  };
  const seen = () => read(`localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith(':seen:0-5')))`);
  const size = async (width, height, scene = '') => {
    await b.send('Emulation.setDeviceMetricsOverride', { width, height, mobile: width < 900, deviceScaleFactor: 1 });
    await wait(`innerWidth === ${width} && innerHeight === ${height}`);
    await read(scene ? `$('.gw').scrollTo({top:0,behavior:'instant'})` : `card.scrollIntoView({block:'center',behavior:'instant'})`);
    await sleep(160);
    // Highlights form a horizontal rail on mobile. The screen and the
    // selected member card must still fit without horizontal scrolling.
    assert.ok(await read(`[$('.gw'), card].every(e => !e || e.scrollWidth <= e.clientWidth + 1)`), 'Member overflow ' + width);
    assert.ok(await read(`all('.gw-members a, .gw-members button').every(e => e.getBoundingClientRect().height >= 44)`), 'Member touch target ' + width);
    if (process.env.STUDIO_WATCH_SHOTS) writeFileSync(process.env.STUDIO_WATCH_SHOTS + '/member-' + scene + width + '.jpg', await b.shot('jpeg', 90));
  };
  const capture = async scene => {
    if (!process.env.STUDIO_WATCH_SHOTS) return;
    await size(1440,900,scene);
    await size(390,844,scene);
  };
  await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
  await b.send('Page.navigate', { url: base + '/watch/log' });
  await wait(`!$('#boot') && !!$('.gw-feed') && !!__structs.store.coreLoaded`, 30000);
  assert.equal(await read(`!!(rows.length || member?.offsetWidth || card)`), false);
  await b.evaluate('(' + receipts + ')()');
  await wait(`ids.includes('0-5:import:4977')`);
  assert.equal(await read(`!!(member?.offsetWidth || card)`), false, 'A guild-only receipt invented an actor');
  assert.equal(await read(`ids.length`), 1);
  await read(`(() => {
    crew.feed('1-19','attack',4999,36*60);
    crew.feed('1-9','attack',5001,65);
    crew.feed('1-9','explore',5002,30);
    crew.trade('1-9',5010,8,'10');
    crew.trade('1-19',5020,5,'9','In');
    crew.trade('1-9',5010,8,'10');
  })()`);
  await wait(`ids.length === 6 && member?.offsetWidth && member.options.length === 3`);
  const names = await read('Object.fromEntries(Array.from(member.options, o => [o.value,o.textContent]))');
  assert.deepEqual(Object.keys(names).sort(), ['', '1-19', '1-9']);
  for (const id of ['1-9','1-19']) assert.ok(names[id].includes('Juno') && !names[id].includes(id), names[id]);
  assert.notEqual(names['1-9'], names['1-19']);
  assert.equal(await read('member.value'), '');
  assert.equal(await read('!!card'), false);
  assert.equal(await read(`all('.gw-faces button').length`), 2);
  await capture('overview-');
  await tap('[data-k=gw-member-1-9]');
  await wait(`member.value === '1-9' && active === member && !!card`);
  await wait(`ids.length === 3 && ids.every(id => id.startsWith('1-9:'))`);
  assert.match(await read('card.textContent'), /Juno/);
  assert.doesNotMatch(await read('card.textContent'), /\b[01259]-\d+\b|#\d+/);
  assert.match(await read('card.textContent'), /\d\d:\d\d:\d\d UTC/);
  assert.ok(await read(`!!card.querySelector('a[href$="/player/1-9"]')`));
  assert.ok(await read(`card.querySelector('a[href*="/watch/maker/"]')?.textContent.includes('SAM Launcher')`));
  assert.deepEqual(await read('headlines()'),
    [['Ship sold',5010], ['Planet discovered',5002], ['Attack recorded',5001]]);
  await capture('normal-');
  // An actor's latest receipt and suggested hull remain available when the
  // category changes. Mark only the focused, visible combat entry as seen.
  await tap('[data-k=gw-filter-captain]');
  await wait(`ids.length === 1 && ids[0] === '1-9:attack:5001'`);
  assert.ok(await read(`member.value === '1-9' && receipt(5010)`));
  await read(`rows[0].focus()`);
  await read(`rows[0].scrollIntoView({block:'center',behavior:'instant'})`);
  await wait(`$('[data-k=gw-seen]').getAttribute('aria-disabled') === 'false'`);
  assert.equal(await seen(), null);
  const holdMark = async () => {
    await read(`Object.defineProperty(navigator, 'locks', { configurable: true, value: {
      request: (k, cb) => new Promise(done => { window.releaseSeen = () => done(cb()); })
    }}) && true`);
    await tap('[data-k=gw-seen]');
    await wait(`!!window.releaseSeen`);
  };
  const release = () => read(`(window.releaseSeen(), delete window.releaseSeen, delete navigator.locks)`);
  // Hold the Web Lock while the reader moves to the other Juno. Neither
  // actor's visible events may be acknowledged by that stale intent.
  await holdMark();
  await choose('1-19');
  await wait(`ids[0] === '1-19:attack:4999'`);
  await release();
  await choose('1-9');
  await read(`rows[0].scrollIntoView({block:'center',behavior:'instant'})`);
  await wait(`$('[data-k=gw-seen]').getAttribute('aria-disabled') === 'false'`);
  assert.equal(await seen(), null);
  await tap('[data-k=gw-seen]');
  await wait(`!rows[0].textContent.includes('Unseen')`);
  const marker = visitId('1-9:attack:5001');
  assert.equal(await seen(), marker);
  await tap('[data-k=gw-filter-all]');
  await wait(`rows.length === 3 && rows.filter(e => e.textContent.includes('Unseen')).length === 2`);
  await choose('1-19');
  await wait(`ids.length === 2 && ids.every(id => id.startsWith('1-19:'))`);
  assert.ok(await read(`rows.every(e => e.textContent.includes('Unseen')) && card.textContent.includes('Ship purchased')`));
  assert.ok(await read(`receipt(5020) && !!card.querySelector('a[href$="/watch/maker/land-9"]')`));
  await tap('[data-k=gw-oldest]');
  await wait(`active.dataset.event === '1-19:attack:4999' && rows.length === 1`);
  assert.equal(await read('member.value'), '1-19');
  await tap('[data-k=gw-latest]');
  await wait(`!member.value && !card && rows.length === 6`);
  assert.equal(await seen(), marker);
  console.log('Duplicate names, coalesced trade, industry and combat receipts, oldest shift and one scoped marker passed.');

  await choose('1-19');
  for (let i = 0; i < 16 && !await read('card.contains(active)'); i++) await tab();
  assert.ok(await read(`card.contains(active) && active.matches('a')`), 'Keyboard could not reach member links');
  await read(`rows[0].focus()`);
  await read(`crew.feed('1-19','attack',5030,1)`);
  await wait(`ids[0] === '1-19:attack:5030' && active.dataset.event === '1-19:buy:5020'`);
  await wait(`headlines()[0]?.join(':') === 'Attack recorded:5030'`);
  assert.ok(await read(`!!card.querySelector('a[href$="/watch/maker/land-9"]')`));
  // An undated replay, a later receipt from the other Juno and late
  // history for this one cannot displace the newest known event.
  await read(`(() => {
    crew.feed('1-19','mine',5099,0,true);
    crew.feed('1-9','refine',5040,0);
    crew.feed('1-19','explore',4971,72*60);
  })()`);
  await wait(`ids.length === 5 && ids.every(id => id.startsWith('1-19:'))`);
  assert.deepEqual(await read('headlines()'),
    [['Attack recorded',5030], ['Ship purchased',5020], ['Planet discovered',4971]]);
  assert.equal(await read(`$('.gw-feed').textContent.includes('untrusted event description')`), false);
  await read(`card.querySelector('[data-k=gw-signal-captain]').focus()`);
  const renamed = 'Ori' + 'o'.repeat(36) + 'n';
  await read(`crew.roster('1-19','${renamed}')`);
  await wait(`card.textContent.includes('${renamed}') && member.selectedOptions[0].textContent.includes('${renamed}')`);
  assert.equal(await read('active.dataset.k'), 'gw-signal-captain');
  assert.ok(await read(`!!card.querySelector('a[href$="/player/1-19"]') && member.value === '1-19'`));
  for (const [w,h] of [[320,400],[568,320],[1440,900],[390,844]]) await size(w,h);
  await read(`crew.roster('1-19','${renamed}','0-3')`);
  await wait(`member?.value === '' && !card && ids.length === 5 && !ids.some(id => id.startsWith('1-19:'))`);
  assert.ok(await read('active === member'));
  assert.equal(await read(`!!member.querySelector('option[value="1-19"]')`), false);
  await choose('1-9');
  await wait(`receipt(5040) && card.textContent.includes('Alpha refined')`);
  assert.equal(await seen(), marker);
  const hull = '.gw-member-card a[href*="/watch/maker/"]';
  const path = await read(`$('${hull}').pathname`);
  assert.match(path, /\/watch\/maker\/(space|air)-10$/);
  await tap('[data-k=gw-filter-scout]');
  await wait(`ids.length === 1 && ids[0] === '1-9:explore:5002'`);
  await tap('[data-k=gw-oldest]');
  await wait(`active.dataset.event === '1-9:explore:5002'`);
  const selector = 'select[aria-label="Time range"]';
  const period = await read(`$('${selector}').value`);
  assert.match(period, /^\d+$/);
  await tap(hull);
  await wait(`location.pathname === '${path}' && $('.gw-design h2')?.textContent === 'SAM Launcher'`);
  assert.equal(await seen(), marker);
  await read('history.back()');
  await wait(`member?.value === '1-9' && card && active.dataset.k === 'gw-test-10'`);
  assert.equal(await read(`$('${selector}').value`), period);
  assert.equal(await read(`$('[data-k=gw-filter-scout]').getAttribute('aria-pressed')`), 'true');
  assert.deepEqual(await read('ids'), ['1-9:explore:5002']);
  assert.ok(await read(`location.pathname.endsWith('/watch/log') && !location.search &&
    !!history.state.crew && !JSON.stringify(history.state).includes('1-9')`));
  assert.equal(await seen(), marker);
  console.log('Member switch under a pending Web Lock and Back to the exact player, shift, filter and trial passed.');
  await tap('[data-k=gw-market-10]');
  await wait(`location.pathname.endsWith('/economy/depot/12-5-hull-10') && $('.fd-plan h3')?.textContent === 'SAM Launcher'`);
  assert.equal(await read(`$('.fd-yard').value`), '12-5');
  await tap('[data-k="depot:mode:Buy"]');
  await wait(`$('.fd-offer')?.textContent.includes('40000 uguild.0-5')`);
  await read('history.back()');
  await wait(`member?.value === '1-9' && active.dataset.k === 'gw-market-10'`);
  assert.equal(await read(`$('${selector}').value`), period);
  assert.equal(await seen(), marker);
  await read(`(() => {
    window.hiddenCrew = hidden => {
      Object.defineProperty(document,'hidden',{configurable:true, value:hidden});
      document.dispatchEvent(new Event('visibilitychange'));
    };
    hiddenCrew(true);
    __structs.store.feed.push({kind:'attack',height:5500,at:Date.now(),playerId:'1-8',planetId:'2-42',tone:'hint',text:'fixture'});
    hiddenCrew(false);
  })()`);
  await wait(`member?.value === '1-9' && member.options.length === 3 && ids.length === 1 && receipt(5010)`);
  assert.equal(await read(`$('${selector}').value`), period);
  assert.deepEqual(await read('ids'), ['1-9:explore:5002']);
  assert.equal(await seen(), marker);
  console.log('New member during a hidden tab kept the selected crew and shift.');
  await b.evaluate(PAD_STUB + ';window.dispatchEvent(new Event("gamepadconnected"))');
  for (let i = 0; i < 24 && !await read('active === member'); i++) await padPress(b, 'R');
  await wait('active === member');
  await padPress(b, 'RIGHT');
  await wait("active === member && member.value === '1-8' && !!card");
  assert.equal(await read('rows.length'), 0, 'Scout shift should have no matches');
  await padPress(b, 'LEFT');
  await wait("active === member && member.value === '1-9' && ids[0] === '1-9:explore:5002'");
  await padPress(b, 'R');
  await wait("active.dataset.k === 'gw-signal-maker'");
  assert.equal(await seen(), marker);
  console.log('Virtual gamepad reached the crew picker, switched both ways and reached the industry receipt.');
  for (let i = 0; i < 6 && !await read("active.dataset.k === 'gw-test-10'"); i++) await padPress(b, 'R');
  await wait("active.dataset.k === 'gw-test-10'");
  await padPress(b, 'A');
  await wait(`location.pathname === '${path}' && $('.gw-design h2')?.textContent === 'SAM Launcher'`);
  await read('history.back()');
  await wait(`member?.value === '1-9' && card && active.dataset.k === 'gw-test-10'`);
  assert.equal(await read(`$('${selector}').value`), period);
  assert.equal(await seen(), marker);
  console.log('Gamepad activation and browser Back restored focus to the launcher test.');
  // Keep all 512 slots busy. Include the guild-only event's hour so a
  // newer receipt can replace it even with the hour-preserving trim.
  await tap('[data-k=gw-latest]');
  await choose('1-9');
  await read(`(() => {
    crew.roster('1-8','Elsewhere','0-3');
    for (let i = 0; i < 520; i++) crew.feed('1-9','explore',6000+i,0);
    crew.feed('1-9','explore',6600,90);
  })()`);
  await wait(`member?.value === '1-9' && rows.length === 30 && ids[29] === '1-9:explore:6490'`);
  await tap('[data-event="1-9:explore:6490"]');
  await wait(`location.pathname.endsWith('/planet/2-42') && !member && !!$('.planet-left .t-display')`, 15000);
  assert.equal(await read(`$('.planet-left .t-display').textContent`), 'Helion');
  assert.match(await read(`$('.planet-left .panel-head').textContent`), /Helion/);
  assert.match(await read(`$('.planet-left').textContent`), /Vega/);
  assert.match(await read(`$('.planet-crumbs .dcb-crumb').textContent`), /Helion/);
  const map = await read(`all('.screen.planet, .screen.planet [title], .screen.planet [aria-label]')
    .flatMap(e => [e === $('.screen.planet') ? e.textContent : '', e.title, e.getAttribute('aria-label')]).join(' ')`);
  assert.doesNotMatch(map, /\b(?:0-3|1-42|2-42|2-50|9-42)\b|from the chain|zero bits|block #|slot \d/i);
  await read(`(() => {
    __structs.store.feed.push({kind:'explore',height:7000,at:Date.now(),playerId:'1-9',planetId:'2-42',tone:'hint',text:'fixture'});
    history.back();
  })()`);
  // The source feed also replays the sale with its arrival time. Keep
  // that older typed receipt's real time and hull through the flood.
  await wait(`member?.value === '1-9' && active.dataset.event === '1-9:explore:6490' && rows.length === 30 && rows.includes(active)`);
  assert.equal(await read(`parseInt($('[data-k=gw-range]').textContent,10) + rows.indexOf(active)`), 31);
  assert.ok(await read(`!ids.includes('1-9:sell:5010') && receipt(5010) && !!card.querySelector('[data-k=gw-test-10]')`));
  const restored = await read('ids');
  const remaining = await read(`parseInt($('[data-k=gw-range]').textContent,10) - 1`);
  assert.ok(remaining > 0 && remaining < 30);
  await wait(`$('[data-k=gw-seen]').getAttribute('aria-disabled') === 'false'`);
  await holdMark();
  await tap('[data-k=gw-newer]');
  await wait(`active === rows.at(-1) && rows.length === ${remaining} && $('[data-k=gw-newer]').hidden`);
  assert.ok((await read('ids')).every(id => !restored.includes(id)), 'First page repeats receipts from the next');
  await release();
  await tap('[data-k=gw-more]');
  await wait('active === rows[0] && rows.length === 30');
  assert.deepEqual(await read('ids'), restored);
  assert.equal(await seen(), marker);
  console.log('Short first page returned to the exact window. Pending mark cancelled when the page changed.');
  await read(`crew.roster('1-9','Juno','0-3')`);
  await wait(`rows.length === 0 && !member.offsetWidth`);
  await read(`(crew.roster('1-9'),crew.feed('1-9','explore',7100,0))`);
  await wait(`member.offsetWidth && ids[0] === '1-9:explore:7100'`);
  assert.ok(await read(`member.value === '' && !card`), 'Rejoining a guild silently restored the old selection');
  console.log('Back found the receipt beyond page one after a live prepend. Last departure cleared the selection through rejoin.');
  for (const [depot, message] of [['12-6', 'Listing unavailable'], ['12-7', 'Depot unavailable']]) {
    await read(`void __structs.navigate('/economy/depot/${depot}-hull-10')`);
    await wait(`document.body.textContent.includes('${message}') && !$('.fd-plan')`);
  }
  console.log('A receipt opened the exact depot and hull. Missing listing and depot had no alternate order.');
  assert.equal(await read(`scoutWorld.writes + __structs.txq.jobs.length`), 0);
  assert.deepEqual(b.problems, []);
  console.log('Live, late and undated receipts, keyboard focus, rename, departure, 320–1440 px and touch to', path, 'passed.');
}

const site = await serveSite();
let browser;
try {
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(site.base).hostname), 'Use a local preview');
  browser = await openBrowser({ w: 390, h: 844, mobile: true }, {
    siteBase: site.base, init: '(' + offline + ')();(' + scoutFixture + ')();',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
  });
  await checkMember(browser, site.base);
} finally {
  await browser?.close();
  await site.close();
}
