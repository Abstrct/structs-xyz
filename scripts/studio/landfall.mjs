/* A compressed first week on the production UI. No keys, external traffic, proof
 * workers or real queue. Only the read models and captured outgoing messages change. */
import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { openBrowser, serveSite, sleep } from './cdp.mjs';

export const types = JSON.parse(readFileSync(new URL('../../src/data/structTypes.json', import.meta.url))).types;

export function offline() {
  window.WebSocket = class extends EventTarget { close() {} };
  const local = window.fetch.bind(window);
  window.fetch = async (request, init = {}) => {
    const url = new URL(request.url || request, location.href);
    if ((init.method || request.method || 'GET') !== 'GET') throw Error('Unexpected network write');
    if (url.origin === location.origin) return local(request, init);
    const p = window.fixture?.p;
    if (p && url.pathname==='/structs/owner/'+p.playerId+'/reactor-diversity')
      return Response.json({stored:{ownerId:p.playerId},storedCapacity:String(p.capacity),
        usablePrimaryCapacity:String(p.capacity),infusionInventoryComplete:true});
    if (/^\/structs\/(player|fleet|guild)$/.test(url.pathname)) return Response.json({ Player: [], Fleet: [], Guild: [] });
    throw Error('Offline test');
  };
}

export function setup(catalogue, spectator=false) {
  const { wallet, empire, txq, screens, pow } = window.__structs;
  const pid = '1-340', acct = { playerId: pid, label: 'Nova', index: 0, address: 'fixture' };
  if (!spectator) Object.defineProperties(wallet, {
    state: { value: 'unlocked', configurable: true }, unlocked: { value: true, configurable: true }, accounts: { value: [acct] },
    backedUp: { value: false, configurable: true }, active: { value: acct },
  });
  txq.paused = true;
  pow.settings.enabled = false;
  empire.refresh = async () => {};
  const orders = [];
  txq.enqueue = (m, opts) => {
    if (spectator) throw Error('Read-only preview');
    const job = { ...opts, id: String(orders.length), status: 'waiting', updatedAt: Date.now(), msgs: [m] };
    orders.push(job);
    txq.jobs.push(job);
    return job;
  };
  const grid = { space: ['', '', '', ''], land: ['', '', '', ''], water: ['', '', '', ''], air: ['', '', '', ''], owner: pid };
  const p = { playerId: pid, account: 0, address: acct.address, name: 'Nova', guildId: '0-5', planetId: '2-80', fleetId: '9-123',
    ore: 0, alpha: 0n, capacity: 1000000n, connectionCapacity: 7000000n, load: 0n, structsLoad: 50000n,
    online: true, lastAction: 980, readHeight: 1000, readAt: Date.now(), steps: new Map(), structs: new Map(), builds: new Map(),
    planet: { Planet: { ...structuredClone(grid), id: '2-80', name: 'Helion', status: 'active' }, gridAttributes: { ore: '5' } },
    fleet: { ...grid, id: '9-123', commandStruct: '5-1', status: 'onStation', locationType: 'planet', locationId: '2-80' },
  };
  const unit = (i, opts = {}) => {
    const type = catalogue[i - 1];
    const s = { id: '5-' + i, type, typeId: i, locationType: type.category, locationId: i < 14 ? p.fleetId : p.planetId,
      ambit: 'space', slot: 0, health: type.maxHealth, built: true, online: false, defenders: [], ...opts };
    p.structs.set(s.id, s);
    if (i !== 1) (i < 14 ? p.fleet : p.planet.Planet)[s.ambit][s.slot] = s.id;
  };
  const day = (id, progress, more = {}) => {
    p.day = { deadline: String(Math.floor(Date.now() / 1000) + 36000), rules: { mineSteps: 3, refineSteps: 6 } };
    p.steps.set('5-' + id, { kind: id === 14 ? 1 : 2, required: id === 14 ? 3 : 6, playerId: pid,
      planetId: p.planetId, structId: '5-' + id, progress, nextStep: progress + 1, ...more });
  };
  unit(1, { online: true });
  empire.players.set(pid, p);
  window.fixture = { p, day, unit, orders, paint: () => screens().command.paint(), clear: () => { txq.jobs = []; } };
  if (spectator) { p.account=-1; return; }
  wallet.emit();
  window.fixture.paint();
}

async function run(site, shots, w, h, mobile) {
  const b = await openBrowser({ w, h, mobile, dpr: 1 }, { siteBase: site.base, init: '(' + offline + ')();',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = s => b.evaluate(`(() => { const $ = sel => document.querySelector(sel); return (${s}) })()`);
  const wait = async s => {
    for (let i = 0; i < 100; i++) {
      const x = await read(s);
      if (x) return x;
      await sleep(80);
    }
    throw Error('Waiting for ' + s + '\n' + await read('document.body.innerText.slice(0,450)'));
  };
  const patch = s => b.evaluate(`(() => {const {p, day, unit, paint, clear} = window.fixture; ${s}; paint(); })()`);
  const tap = async key => {
    const sel = `[data-k="${key}"]`;
    await wait(`$('${sel}') && !$('${sel}').disabled`);
    await read(`$('${sel}').scrollIntoView({block:'nearest'})`);
    const point = await wait(`(() => {
      const el = $('${sel}'), r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      return el.contains(document.elementFromPoint(x,y)) && { x, y };
    })()`);
    if (mobile) {
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { ...point, type, button: 'left', clickCount: 1 });
    await sleep(130);
  };
  const check = async id => {
    await sleep(200);
    const data = await read(`(() => {const el = $('.lf'); return {
      title: $('.lf h1')?.textContent, overflow: el.scrollWidth - el.clientWidth,
      small: [...el.querySelectorAll('button')].filter(b => b.getClientRects().length && (b.offsetWidth < 40 || b.offsetHeight < 40)).map(b => b.innerText),
      scroll: el.scrollHeight - el.clientHeight
    }})()`);
    console.log(w, id, data);
    if (shots) writeFileSync(shots + '/lf-' + id + '-' + w + '.jpg', await b.shot('jpeg', 91));
    assert.equal(data.overflow, 0);
    assert.deepEqual(data.small, []);
  };
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    await b.send('Page.navigate', { url: site.base + '/command' });
    await wait(`!$('#boot') && $('.lf-guest')`);
    await check('guest');
    await b.evaluate(`(${setup})(${JSON.stringify(types)})`);
    await wait(`!$('.lf-guest') && $('.hw-world')?.offsetWidth > 0`);
    await check('landing');
    await tap('preview-14');
    await tap('slot-2-80:water:1');
    await check('build');
    assert.equal(await read('fixture.orders.length'), 0);
    await tap('build-2-80:water:1-14');
    assert.deepEqual(await read('fixture.orders[0].msgs[0].value'), { playerId: '1-340', structTypeId: 14, operatingAmbit: 'water', slot: 1 });
    assert.equal(await read("$('.lf h1').textContent"), 'Order in flight');
    await patch("clear(); unit(14,{ambit:'water',slot:1,built:false})");
    assert.equal(await read("$('.lf h1').textContent"), 'Under construction');
    await patch("unit(14,{ambit:'water',slot:1}); day(14,1)");
    await tap('on-5-14');
    await patch("clear(); day(14,1,{online:true,underRaid:true})");
    assert.match(await read("$('.lf h1').textContent"), /Reading the signal/);
    await patch(`p.day.day='7'; p.structs.get('5-14').online=true;
      Object.assign(p.steps.get('5-14'),{hasOre:true,attempt:'1',job:{day:'7',step:2,startHeight:'991',work:'1',challenge:'practice'},
        activationBlocker:'active',submissionBlocker:'under_raid'})`);
    assert.match(await read("$('.lf h1').textContent"), /Raid at home/);
    await patch("p.structs.get('5-14').online=false;day(14,2,{solvedToday:true})");
    await check('mined');
    await tap('next-refine');
    await tap('preview-15');
    await tap('build-2-80:land:0-15');
    await patch("clear(); p.ore = 1; unit(15,{ambit:'land'}); day(15,5)");
    await check('forge');
    await tap('on-5-15');
    await patch('clear(); day(15,0,{solvedToday:true}); p.ore = 0; p.alpha = 1000000n');
    await tap('track:raid');
    await check('raid');
    await tap('preview-3');
    await tap('hull-4');
    await check('escort');
    await tap('build-9-123:space:0-4');
    await patch('clear(); unit(4)');
    await tap('on-5-4');
    await patch('clear(); unit(4,{online:true})');
    assert.deepEqual(await read("fixture.orders.map(j=>j.msgs[0].value.structTypeId || j.msgs[0].value.structId)"), [14,'5-14',15,'5-15',4,'5-4']);
    await tap('track:depot');
    await check('depot');
    await tap('track:raid');
    await tap('scout');
    await wait("document.querySelector('[class*=tg-]')");
    assert.equal(await read('fixture.orders.length'), 6);
  } finally { await b.close(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const shots = process.env.STUDIO_LANDFALL_SHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  const site = await serveSite();
  try {
    assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(site.base).hostname), 'Local preview only');
    for (const [w,h,mobile] of [[1440,900,false],[390,844,true],[640,480,false],[844,390,true],[320,568,true]]) await run(site, shots, w, h, mobile);
    console.log('Landfall passed.');
  } finally { await site.close(); }
}
