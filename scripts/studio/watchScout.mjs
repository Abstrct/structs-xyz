/* Append ';(' + scoutFixture + ')();' to the suite's offline browser init.
 * checkScout(b) starts after boot on a fresh guest page and opens the scout desk
 * open with one saved sighting. Change scoutWorld and re-scout to test handoffs. */
import assert from 'node:assert/strict';
import { sleep } from './cdp.mjs';

/** Isolated public LCD responses. Other requests stay with the suite's offline
 * handler. There are no keys, queue overrides or writes to a running service. */
export function scoutFixture() {
  const fallback = window.fetch.bind(window);
  const w = window.scoutWorld = {
    planetId: '2-42', owner: '1-42', name: 'Vega', guildId: '0-3', height: 380,
    ore: 4, shield: 25, away: true, visitors: 0, capacity: 1, layer: 'air',
    cannons: 1, missing: false, offline: false, reads: 0, writes: 0,
  };
  window.fetch = async (request, init) => {
    const url = new URL(request.url || request, location.href);
    if ((init?.method || request.method || 'GET') !== 'GET') {
      w.writes++;
      throw Error('Unexpected network write in scout fixture');
    }
    const path = url.pathname;
    const reply = value => Response.json(value);
    if (path.endsWith('/blocks/latest')) return reply({ block: { header: { height: String(w.height), time: new Date().toISOString() } } });
    if (!path.startsWith('/structs/')) return fallback(request, init);
    const player = { id: w.owner, name: w.name, guildId: w.guildId, planetId: w.planetId, fleetId: '9-42' };
    const planet = {
      id: w.planetId, name: 'Helion', owner: w.owner, status: 'active', maxOre: '25',
      space: ['', ''], air: ['', ''], land: ['', ''], water: ['', ''],
      locationListStart: w.visitors ? '9-8' : '', locationListLast: w.visitors ? '9-' + (7 + w.visitors) : '',
      locationListCount: String(w.visitors), locationListExtra: String(w.capacity - 1),
    };
    const fleet = {
      id: '9-42', owner: w.owner, commandStruct: '5-42', status: w.away ? 'away' : 'onStation',
      locationId: w.away ? '2-50' : w.planetId, locationType: 'planet',
      space: [''], air: [''], land: [''], water: [''],
    };
    if (path === '/structs/player') return reply({ Player: [player] });
    if (path === '/structs/fleet') return reply({ Fleet: [fleet] });
    if (path === '/structs/planet') return reply({ Planet: [planet] });
    if (path === '/structs/grid') {
      const prefix = atob(url.searchParams.get('pagination.key') || '');
      const gridRecords = [
        { attributeId: '0-' + w.owner, value: String(w.ore) },
        { attributeId: '11-' + w.owner, value: '300' },
      ].filter(r => r.attributeId.startsWith(prefix));
      return reply({ gridRecords });
    }
    if (path === '/structs/planet_attribute') return reply({
      planetAttributeRecords: [{ attributeId: '0-' + w.planetId, value: String(w.shield) }],
    });
    if (path === '/structs/planet/' + w.planetId) {
      w.reads++;
      if (w.offline) throw new TypeError('Offline');
      if (w.missing) return Response.json({ message: 'Planet missing' }, { status: 404 });
      const feed = window.__structs?.live;
      if (feed) { feed.height = w.height; feed.lastBlockAt = Date.now(); }
      return reply({ Planet: planet, gridAttributes: { ore: '17' },
        planetAttributes: { planetaryShield: String(w.shield), defensiveCannonQuantity: String(w.cannons) } });
    }
    if (path === '/structs/player/' + w.owner) return reply({ Player: player, gridAttributes: { ore: String(w.ore), lastAction: '300' } });
    if (path === '/structs/fleet/9-42') return reply({ Fleet: fleet });
    if (path === '/structs/struct/5-42') return reply({
      Struct: { id: '5-42', type: '1', owner: w.owner, locationType: 'fleet', locationId: fleet.id, operatingAmbit: w.layer },
      structAttributes: { health: '6', isOnline: true, isBuilt: true, status: '7', isHidden: !!w.hidden },
      structDefenders: w.guarded ? ['5-76'] : [],
    });
    return fallback(request, init);
  };
}

export async function checkScout(b) {
  const read = expr => b.evaluate('(() => { const $ = s => document.querySelector(s); return (' + expr + '); })()');
  const until = async expr => {
    for (const end = Date.now() + 20000; Date.now() < end; await sleep(80)) {
      const value = await read(expr);
      if (value) return value;
    }
    throw Error('Waiting for ' + expr + '\n' + await read('document.body.innerText.slice(-600)'));
  };
  const key = async (key, code, modifiers = 0) => {
    for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type, key, code, modifiers });
  };
  const tap = async sel => {
    const point = await until('(() => {' +
      'const el = $(' + JSON.stringify(sel) + '); if (!el || el.disabled) return null;' +
      'const r = el.getBoundingClientRect(), x = r.left + r.width/2, y = r.top + r.height/2;' +
      'return el.contains(document.elementFromPoint(x,y)) && {x,y}; })()');
    if (await read("matchMedia('(pointer: coarse)').matches")) {
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { ...point, type, button: 'left', clickCount: 1 });
    }
  };
  await until("!$('#boot') && !!window.__structs");
  assert.equal(await read('__structs.wallet.state'), 'empty', 'scouting should work without a vault');
  assert.equal(await read('window.scoutWorld?.planetId'), '2-42', 'install scoutFixture after the offline handler');
  const fromScout = await read("location.pathname.endsWith('/watch/scout')");
  await key('k', 'KeyK', 2);
  await until("!!$('.pal-input:focus')");
  await b.send('Input.insertText', { text: 'raid' });
  await key('Enter', 'Enter');
  await tap('.tg-row[data-id="2-42"]');
  await until("$('.tg-world h2')?.textContent === 'Vega' && !!$('.tg-watch')");
  assert.match(await read("$('.tg-world small').textContent"), /Helion/);
  assert.doesNotMatch(await read("$('.tg').innerText"), /\b[01259]-\d+\b/);
  assert.equal(await read("$('.tg-review').textContent"), 'Enlist');
  assert.equal(await read("$('.tg-watch').textContent"), 'Save to Watch');
  assert.equal(await read("$('.tg-foot').scrollWidth <= $('.tg-foot').clientWidth + 1"), true, 'planner actions overflowed');
  const seen = await read('Date.now()');
  await sleep(100);
  await tap('.tg-watch');
  await until("$('.tg-watch')?.textContent === 'Open Watch'");
  const [s] = await read("JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('xyz.watch.v1:') && k.endsWith(':guest'))))?.sightings || []");
  assert.ok(s && s.at <= seen, 'report was dated at save time');
  assert.equal(s.target.planetId, '2-42');
  assert.equal(s.height, 380);
  assert.equal(s.target.ore, 4, 'stored ore differs from underground deposits');
  assert.equal(s.target.defence, 'away');
  assert.deepEqual([s.target.visitors, s.target.capacity], [0, 1]);
  await tap('.tg-watch');
  const route = fromScout ? '/watch/scout/2-42' : '/watch/scout';
  await until("location.pathname.endsWith('" + route + "') && !$('.targets-back') && $('.gw-summary')?.innerText.includes('Vega')");
  assert.doesNotMatch(await read("$('.gw-body').innerText"), /\b[01259]-\d+\b/);
  assert.ok(await read("!$('.gw-lookup input').value && !$('.gw-lookup details').open"));
  await read("$('.gw-verify summary').scrollIntoView({block:'center',behavior:'instant'})");
  await tap('.gw-verify summary');
  await until("$('.gw-verify').innerText.includes('2-42') && $('.gw-verify').innerText.includes('1-42')");
  await tap('.gw-verify summary');
  await until("!$('.gw-verify').textContent.includes('2-42')");
  assert.equal(await read('scoutWorld.writes'), 0);
  assert.equal(await read('__structs.txq.jobs.length'), 0, 'scouting queued a signed action');
  console.log('Guild Watch · guest saved an unoccupied planet at block', s.height);
}
