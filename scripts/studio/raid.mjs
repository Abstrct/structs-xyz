/* node scripts/studio/raid.mjs
 * An isolated Vite page runs the real palette, planner and game verbs. The page
 * has no keys. Local fixtures replace chain reads and the queue stops at enqueue. */
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { openBrowser, sleep } from './cdp.mjs';

const page = `<!doctype html><html lang="en"><head>
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">
</head><body><script type="module">
import '/src/styles/main.css';
import '/src/styles/screens.css';
import '/src/styles/dc.css';
import '/src/styles/dc-nav.css';
import '/src/styles/dc-polish.css';
import '/src/styles/mobile.css';
import { togglePalette } from '/src/ui/palette.ts';
import { store } from '/src/chain/store.ts';
import { galaxy } from '/src/chain/galaxy.ts';
import { lcd } from '/src/chain/lcd.ts';
import { empire } from '/src/game/empire.ts';
import { wallet } from '/src/wallet/wallet.ts';
import { txq } from '/src/wallet/queue.ts';
import { typeOf } from '/src/data/catalogue.ts';

const players = ['Ranger', 'Poseidon', 'Nova'].map((name, i) => ({
  id: '1-' + (i+1), guildId: '0-' + (i+1), planetId: '2-' + (i+1), fleetId: '9-' + (i+1), name,
}));
const fleets = players.map((p, i) => ({
  id: p.fleetId, owner: p.id, status: i === 1 ? 'away' : 'onStation',
  locationId: i === 1 ? '2-20' : p.planetId, commandStruct: '5-' + (i+1),
}));
const worlds = players.map((p, i) => ({ id: p.planetId, owner: p.id, status: 'active', name: ['Ridge', 'Sundown', 'Vesper'][i] }));
const ore = [8, 21, 24], shield = [25, 25, 125];
const account = { playerId: '1-1', address: 'fixture', index: 0 };
const commander = {
  ...players[0], ...account, account: 0, online: true, ore: ore[0], fleet: fleets[0],
  structs: new Map([1, 9].map((type, i) => ['5-' + (1 + i * 10), {
    id: '5-' + (1 + i * 10), built: true, online: true, ambit: 'land', locationId: '9-1', type: typeOf(type),
  }])),
};
const orders = [];
txq.enqueue = (msg, opts) => orders.push({ msg, opts });
Object.defineProperties(wallet, {
  accounts: { value: [account], configurable: true },
  state: { value: 'unlocked', configurable: true },
  unlocked: { value: true, configurable: true },
});
empire.players.set(account.playerId, commander);
empire.refresh = async () => {};
store.loadCore = async () => {};
Object.defineProperty(galaxy, 'enabled', { value: false });
await store.hydrate({ players, fleets, guilds: [] });
lcd.player = async id => {
  const i = players.findIndex(p => p.id === id);
  return { Player: players[i], gridAttributes: { ore: String(ore[i]), capacity: '10' } };
};
lcd.diversity=async ownerId=>({stored:{ownerId},storedCapacity:'10',usablePrimaryCapacity:'10',infusionInventoryComplete:true});
lcd.planet = async id => {
  const i = worlds.findIndex(w => w.id === id);
  return { Planet: worlds[i], planetAttributes: { planetaryShield: String(shield[i]), defensiveCannonQuantity: '1' } };
};
lcd.fleet = async id => fleets.find(f => f.id === id);
lcd.struct = async id => {
  const f = fleets.find(f => f.commandStruct === id);
  return { Struct: { id, owner: f.owner, locationId: f.id, operatingAmbit: 'land' },
    structAttributes: { isOnline: true, isBuilt: true, health: '6', status: '7' } };
};
const local = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = new URL(input.url || input, location.href);
  if ((init?.method || input.method || 'GET') !== 'GET') throw Error('Unexpected network write');
  const prefix = atob(url.searchParams.get('pagination.key') || '');
  const values = { '0-1-': ore, '0-2-': shield, '11-1-': [] }[prefix];
  if (values) {
    const records = values.map((v, i) => ({ attributeId: prefix + (i+1), value: String(v) }));
    return Response.json({ gridRecords: records, planetAttributeRecords: records });
  }
  if (url.origin === location.origin) return local(input, init);
  throw Error('Unexpected remote read ' + url.pathname);
};
window.fixture = {
  orders, ore, worlds, players, fleets,
  palette: () => togglePalette(path => window.fixture.path = path),
  guest: () => Object.defineProperties(wallet, {
    accounts: { value: [] }, state: { value: 'empty' }, unlocked: { value: false },
  }),
};
window.fixture.palette();
</script></body></html>`;

const server = await createServer({
  base: '/', logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{ name: 'raid-fixture', configureServer(s) {
    s.middlewares.use('/raid.html', (_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end(page); });
  } }],
});
let b;
try {
  await server.listen();
  const base = server.resolvedUrls.local[0];
  b = await openBrowser({ w: 1280, h: 860 }, { siteBase: base });
  await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*', 'ws://*'] });
  const read = expr => b.evaluate(`(() => {
    const $ = sel => document.querySelector(sel), f = window.fixture;
    return (${expr});
  })()`);
  const until = async expr => {
    for (let end = Date.now() + 15000; Date.now() < end; await sleep(60)) {
      const result = await read(expr);
      if (result) return result;
    }
    throw Error('Timed out waiting for ' + expr + '\n' + b.problems.join('\n') + '\n' + await read('document.body.innerText.slice(0, 500)'));
  };
  const command = async text => {
    await until(`!!$('.pal-input:focus')`);
    await b.send('Input.insertText', { text });
    for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter' });
    await until(`!!$('.tg-row')`);
  };
  const tap = async sel => {
    const pt = await until(`(() => {
      const el = $(${JSON.stringify(sel)});
      if (!el || el.disabled) return null;
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      return el.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
    })()`);
    await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
    await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const layout = async (width, height) => {
    await b.send('Emulation.setDeviceMetricsOverride', { width, height, mobile: true, deviceScaleFactor: 2 });
    await until(`innerWidth === ${width} && innerHeight === ${height}`);
    const overflow = await read(`Array.from(document.querySelectorAll('.tg,.tg-body,.tg-search,.tg-detail,.tg-foot,.tg-list,.modal,.tg-report'))
      .filter(n => n.clientWidth && n.scrollWidth > n.clientWidth + 1).map(n => n.className)`);
    assert.deepEqual(overflow, [], width + 'px overflow');
  };
  await b.send('Page.navigate', { url: base + 'raid.html' });
  await until("!!$('.pal-input:focus')");
  const suggestion = text => read(`(() => {
    const el=$('.pal-input');
    el.value=${JSON.stringify(text)};
    el.dispatchEvent(new Event('input'));
    return $('.pal-row')?.textContent;
  })()`);
  for (const phrase of ['build Longshot land', 'build SAM land']) {
    const row=await suggestion(phrase);
    assert.match(row,/build Longshot land.*SAM Launcher.*75 W/);
    assert.doesNotMatch(row,/proof|slot/i);
  }
  assert.match(await suggestion('build ore bunker'),/build Hardshell/);
  assert.doesNotMatch(await suggestion('Nova'),/\b\d+-\d+\b/);
  assert.match(await suggestion('sail Nova'),/Nova’s world/);
  await suggestion('');
  await command('sail 2-3');
  await until(`$('.tg-world h2')?.textContent === 'Nova'`);
  const references = /\b(?:0|1|2|5|9)-\d+\b|\bslot \d+\b/i;
  assert.match(await read(`$('.tg-world small').textContent`), /Vesper/);
  assert.match(await read(`$('.tg-reason').textContent`), /Ranger’s fleet is ready/);
  assert.doesNotMatch(await read(`$('.tg').innerText`), references);
  assert.match(await read(`$('.tg-detail').innerText`), /2 in range/);
  assert.equal(await read('f.orders.length'), 0, 'palette bypassed review');
  await b.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await layout(390, 844);
  await tap('.tg-return');
  await until(`!!$('.tg-list').offsetWidth`);
  assert.equal(await read(`$('.tg-row').dataset.id`), '2-2', 'opening should beat a larger defended prize');
  const search = text => read(`(() => {
    const q = $('.tg-tools input');
    q.value = ${JSON.stringify(text)};
    q.dispatchEvent(new Event('input'));
    return Array.from(document.querySelectorAll('.tg-row'), row => row.dataset.id);
  })()`);
  for (const text of ['nova', 'vEsPeR', '1-3', '2-3']) assert.deepEqual(await search(text), ['2-3']);
  await search('2-999');
  assert.doesNotMatch(await read(`$('.tg-lookup').textContent`), references);
  await tap('.tg-lookup');
  await until(`$('.tg-detail .tg-message')?.textContent.includes('Scout again')`);
  assert.doesNotMatch(await read(`$('.tg-detail').textContent`), /2-999|undefined|TypeError/);
  await tap('.tg-return');
  assert.deepEqual(await search('poseidon'), ['2-2']);
  await tap('.tg-row');
  await until(`$('.tg-world h2')?.textContent === 'Poseidon'`);
  assert.match(await read(`$('.tg-row small').textContent`), /Sundown/);
  await tap('.tg-review');
  await until(`!!$('.confirm-back .ghost:focus')`);
  const risk = await read(`$('.confirm-back').innerText`);
  assert.match(risk, /Ranger’s fleet to Sundown/i);
  assert.match(risk, /Poseidon/i);
  assert.doesNotMatch(risk, references);
  assert.match(risk, /8 .*stored ore/);
  assert.match(risk, /21 stored ore/);
  await tap('.confirm-back .ghost');
  await until(`!$('.confirm-back')`);
  assert.equal(await read('f.orders.length'), 0, 'cancel queued an order');
  // The same display label can describe two destinations. A changed
  // point of departure must invalidate the review even in that case.
  await read("Object.assign(f.fleets[0], { status: 'away', locationId: '2-20' })");
  await tap('.tg-review');
  await until(`$('.confirm-back')?.innerText.includes('ends your current visit')`);
  assert.doesNotMatch(await read(`$('.confirm-back').innerText`), references);
  await read("f.fleets[0].locationId = '2-21'");
  await tap('.confirm-back .danger');
  await until(`$('.tg-reason')?.innerText.includes('position changed')`);
  assert.equal(await read('f.orders.length'), 0, 'moved fleet reused a review');
  await read("Object.assign(f.fleets[0], { status: 'onStation', locationId: '2-1' })");
  await layout(844, 390);
  await layout(320, 568);
  await tap('.tg-review');
  await until(`!!$('.confirm-back')`);
  await read('f.ore[1]++');
  await tap('.confirm-back .danger');
  await until(`$('.tg-reason')?.innerText.includes('Conditions changed')`);
  assert.equal(await read('f.orders.length'), 0, 'stale confirmation queued an order');
  await tap('.tg-review');
  await until(`$('.confirm-back')?.innerText.includes('22 stored ore')`);
  await read(`Object.assign(f.worlds[1], { locationListStart: '9-8', locationListCount: '1', locationListExtra: '0' })`);
  await tap('.confirm-back .danger');
  await until(`$('.tg-world .tg-status')?.textContent === 'Full' && $('.tg-review')?.textContent === 'Check again'`);
  assert.equal(await read('f.orders.length'), 0, 'arrival into a full queue');
  await read(`f.worlds[1].locationListExtra = '1'`);
  await tap('.tg-review');
  await until(`$('.tg-world .tg-status')?.textContent === 'Queue' && $('.tg-review')?.textContent === 'Review raid'`);
  await tap('.tg-review');
  await until(`$('.confirm-back')?.innerText.includes('1 visiting fleet')`);
  await tap('.confirm-back .danger');
  await until(`f.path === '/command'`);
  const orders = await read('f.orders');
  assert.equal(orders.length, 1);
  assert.equal(orders[0].opts.playerId, '1-1');
  assert.deepEqual(orders[0].msg, { typeUrl: '/structs.structs.MsgFleetMove', value: { fleetId: '9-1', destinationLocationId: '2-2' } });
  await read("f.players[1].name = '1-2', f.worlds[1].name = '2-2', f.guest(), f.palette()");
  await command('raid');
  await tap('.tg-row[data-id="2-2"]');
  await until(`$('.tg-review')?.textContent === 'Enlist'`);
  assert.equal(await read(`$('.tg-world h2').textContent`), 'Unknown pilot');
  assert.doesNotMatch(await read(`$('.tg').innerText`), references);
  await tap('.tg-review');
  await until(`f.path === '/lobby'`);
  assert.equal(await read('f.orders.length'), 1);
  assert.deepEqual(b.problems, []);
  console.log('Raid planner passed · palette, touch, rotation, cancellation, changed prize, visitor capacity, single fleet order and guest enlistment');
} finally {
  await b?.close();
  await server.close();
}
