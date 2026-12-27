/** Isolated live-view rehearsal. The only signed-in commander is the
 * synthetic Homeworld fixture, and no click may enqueue a message. */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline, setup, types } from './landfall.mjs';

Object.assign(process.env, { VITE_GRASS_URL:'off', VITE_LCD_URL:'https://fixture.invalid',
  VITE_RPC_URL:'https://fixture.invalid', VITE_RPC_WS_URL:'wss://fixture.invalid/websocket' });
const shots = process.env.STUDIO_STATION_SHOTS;
if (shots) mkdirSync(shots, { recursive:true });
const source = JSON.parse(readFileSync(new URL('../fixtures/attack-tx.json', import.meta.url), 'utf8'));
const attack = source.events.find(e => e.type === 'structs.structs.EventAttack');
// Keep a real event's shape, with ids for the two fleets in this exercise.
const event = JSON.parse(JSON.stringify(attack).replaceAll('1-61', '1-340').replaceAll('9-61', '9-340')
  .replaceAll('5-306105', '5-6').replaceAll('5-362049', '5-7'));
const receipt = { ...source, txhash:'FA'.repeat(32), height:'1001', events:[event] };

async function prepare(tx) {
  const { store, live } = window.__structs;
  const { unit, p, paint } = window.fixture;
  await store.loadCore();
  live.height = 1000;
  p.ore = 2;
  p.fleet.id = p.fleetId = p.structs.get('5-1').locationId = '9-340';
  unit(3, { online:true });
  unit(6, { ambit:'air', online:true, slot:3, defenders:['5-7'] });
  unit(7, { ambit:'air', online:true });
  unit(9, { ambit:'land', online:true });
  unit(12, { ambit:'water', online:true });
  unit(19, { ambit:'land', online:true });
  const raider = { id:'9-2136', owner:'1-2136', commandStruct:'5-201', status:'away', locationId:p.planetId,
    locationType:'planet', space:['5-203'], air:['5-205'], land:['5-209'], water:['','','5-292354'] };
  p.planet.planetAttributes = { planetaryShield:'25', defensiveCannonQuantity:'1' };
  Object.assign(p.planet.Planet, { maxOre:'10', locationListCount:'1', locationListStart:raider.id });
  store.fleets.set(raider.id, raider);
  const player = { id:p.playerId, name:p.name, planetId:p.planetId, fleetId:p.fleetId, guildId:p.guildId, primaryAddress:p.address };
  store.players.set(p.playerId, player);
  store.players.set(raider.owner, { id:raider.owner, name:'Vesper', fleetId:raider.id, guildId:'0-17' });
  const actors = new Map();
  const add = (id, type, owner, locationId, layer, slot, hp, defenders = []) => {
    actors.set(id, {
      Struct:{ id, owner, type:String(type), locationId, locationType:locationId === p.planetId ? 'planet' : 'fleet',
        operatingAmbit:layer, slot:String(slot) },
      structAttributes:{ status:'7', isBuilt:true, isOnline:true, health:String(hp) }, structDefenders:defenders,
    });
  };
  for (const s of p.structs.values()) add(s.id, s.typeId, p.playerId, s.locationId, s.ambit, s.slot, s.health, s.defenders);
  add(raider.commandStruct, 1, raider.owner, raider.id, 'space', 0, 4);
  add('5-203', 3, raider.owner, raider.id, 'space', 0, 3);
  add('5-205', 5, raider.owner, raider.id, 'air', 0, 3);
  add('5-209', 9, raider.owner, raider.id, 'land', 0, 3);
  add('5-292354', 11, raider.owner, raider.id, 'water', 2, 3);
  const fallback = window.fetch.bind(window);
  window.writes = 0;
  window.fetch = async (req, init) => {
    if ((init?.method || req.method || 'GET') !== 'GET') { window.writes++; throw Error('Unexpected write'); }
    const path = new URL(req.url || req, location.href).pathname;
    if (path.endsWith('/txs/' + tx.txhash)) return Response.json({ tx_response:tx });
    if (path.endsWith('/txs')) return Response.json({ tx_responses:window.observed ? [tx] : [] });
    if (path === '/structs/planet/' + p.planetId) return Response.json(p.planet);
    if (path === '/structs/player/' + p.playerId) return Response.json({ Player:player,
      gridAttributes:{ ore:'2', lastAction:'980', capacity:String(p.capacity), structsLoad:String(p.structsLoad), load:'0' } });
    if (path === '/structs/fleet/' + p.fleetId) return Response.json({ Fleet:p.fleet });
    if (path === '/structs/fleet/' + raider.id) return Response.json({ Fleet:raider });
    if (path.startsWith('/structs/struct/') && actors.has(path.split('/').pop())) return Response.json(actors.get(path.split('/').pop()));
    return fallback(req, init);
  };
  window.volley = () => {
    window.observed = true;
    live.handle(JSON.stringify({ result:{ events:{ 'tx.hash':[tx.txhash] },
      data:{ type:'tendermint/event/Tx', value:{ TxResult:{ height:tx.height, result:tx } } } } }));
    store.fleets.delete(raider.id);
    Object.assign(p.planet.Planet, { locationListCount:'0', locationListStart:'' });
    p.readHeight++;
    p.readAt = Date.now();
  };
  paint();
}

async function run(base, view) {
  const b = await openBrowser(view, { siteBase:base, reducedMotion:!!view.mobile,
    init:'(' + offline + ')();',
    flags:['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate(`(() => { const $ = s => document.querySelector(s), api = window.__structs,
    p = api?.screens().planet, controls = $('.bs-live'); return (${expr}); })()`);
  const wait = async expr => {
    for (const end = Date.now() + 15000; Date.now() < end; await sleep(65)) {
      assert.deepEqual(b.problems, []);
      const value = await read(expr);
      if (value) return value;
    }
    throw Error('Waiting for ' + expr + ' on ' + await read('location.pathname + " · " + document.body.innerText.slice(0,900)'));
  };
  const point = async pt => {
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[pt] });
      await b.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
    } else for (const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent', { type, ...pt, button:'left', clickCount:1 });
  };
  const small = [];
  const tap = async (sel, min = 40) => {
    const rect = await wait(`(() => {
      const el = $(${JSON.stringify(sel)});
      if (!el || el.disabled) return;
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      return el.contains(document.elementFromPoint(x,y)) && { x, y, w:r.width, h:r.height };
    })()`);
    if (rect.w < min || rect.h < min) small.push([sel, rect.w, rect.h]);
    await point({ x:rect.x, y:rect.y });
  };
  const shoot = async label => {
    await read('document.fonts.ready.then(() => true)');
    if (!view.mobile) await b.send('Input.dispatchMouseEvent', { type:'mouseMoved', x:0, y:0 });
    await sleep(180);
    if (shots) writeFileSync(shots + '/stations-' + view.w + '-' + label + '.jpg', await b.shot('jpeg', 92));
    assert.deepEqual(await read(`[...document.querySelectorAll('.bs-live,.station-pick,.bs-brief,.pa-hint')].filter(e => {
      const r = e.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1 ||
        r.bottom > innerHeight + 1 || e.scrollWidth > e.clientWidth + 1;
    }).map(e => e.className)`), [], 'Overflow at ' + label);
  };
  const noOrders = async () => assert.deepEqual(await read('[window.writes,fixture.orders.length,api.txq.jobs.length]'), [0,0,0]);
  try {
    await b.send('Network.setBlockedURLs', { urls:['https://*','wss://*','ws://*'] });
    await b.send('Page.navigate', { url:base + '/command' });
    await wait("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)})`);
    await b.evaluate(`(${prepare})(${JSON.stringify(receipt)})`);
    await wait("$('.hw-world') && !$('.lf-guest') && api.screens().command.home?.sky.image?.naturalWidth");
    await read('document.fonts.ready.then(() => true)');
    await sleep(240);
    await tap('.hw-horizon [data-k="go:/planet/2-80"]');
    await wait("location.pathname.endsWith('/planet/2-80') && controls?.offsetWidth && p.intro >= 1");
    await shoot('ready');
    assert.match(await read('controls.textContent'), /2 hulls in range of your flagship/);
    for (const mode of ['attack', 'defend']) {
      await tap('.bs-live .' + mode, 44);
      await wait("!!$('.pa-hint') && p.arm?.kind === '" + mode + "'");
      await shoot(mode);
      assert.equal(await read('p.arm.struct'), '5-3');
      const actions = await read(`[...document.querySelectorAll('.pa-actions .btn.action')].map(el => {
        const label = el.querySelector('.a-name'), r = el.getBoundingClientRect();
        return { name:label?.offsetHeight && label.textContent, active:el.classList.contains('active'),
          w:r.width, h:r.height, reachable:el.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2)) };
      })`);
      assert.deepEqual(actions.map(a => a.name), ['Plasma Missile', 'Attack Run', 'Guard', 'Switch off']);
      assert.deepEqual(actions.filter(a => a.active).map(a => a.name), [mode === 'attack' ? 'Plasma Missile' : 'Guard']);
      for (const a of actions) {
        assert.ok(a.reachable, 'Covered action ' + a.name);
        if (view.mobile && (a.w < 44 || a.h < 44)) small.push([a.name, a.w, a.h]);
      }
      assert.ok(await read("p.valid.has('" + (mode === 'attack' ? '5-201' : '5-1') + "')"));
      await noOrders();
      await tap('.pa-hint button', view.mobile ? 44 : 24);
      await wait('!p.arm');
      if (!await read('!!controls')) {
        if (view.mobile) await point({ x:view.w / 2, y:view.h * .29 });
        else for (const type of ['keyDown','keyUp'])
          await b.send('Input.dispatchKeyEvent', { type, key:'Escape', code:'Escape', windowsVirtualKeyCode:27 });
      }
      await wait('!!controls && !p.arm');
      await noOrders();
    }
    await read('window.volley()');
    await read('history.back()');
    await wait("location.pathname.endsWith('/command') && !!$('.hw-world')");
    const path = '/combat/' + receipt.txhash + '/call/0';
    await wait(`!!$('[data-k="go:${path}"]')`);
    await shoot('home');
    await tap('[data-k="go:' + path + '"]');
    await wait(`location.pathname.endsWith('${path}') && api.screens().combat?.moment?.phase === 'aim'`);
    await noOrders();
    assert.deepEqual(small, [], 'Controls too small');
    assert.deepEqual(b.problems, []);
    console.log(view.w, '· live Aim, Guard, cancel and Homeworld replay passed without orders');
  } finally { await b.close(); }
}

const site = await serveSite();
try {
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(site.base).hostname));
  await run(site.base, { w:1440, h:900 });
  await run(site.base, { w:390, h:844, mobile:true });
} finally { await site.close(); }
