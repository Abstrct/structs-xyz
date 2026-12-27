/* Copied replay → shared setup → manual battle → refit → original.
 * Run from the repository root with Chrome and Node 22+:
 *   node scripts/studio/watchReplay.mjs
 * To exercise an existing local build, prefix with STUDIO_DIST=dist.
 * All three browser profiles are temporary. No wallet or live service is used. */
import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { openBrowser, PAD_STUB, padPress, serveSite, sleep } from './cdp.mjs';

Object.assign(process.env, { VITE_GRASS_URL: 'off', VITE_LCD_URL: 'https://fixture.invalid',
  VITE_RPC_URL: 'https://fixture.invalid', VITE_RPC_WS_URL: 'wss://fixture.invalid/websocket' });

const { chainSetup, decodeBattle, decodeReplay, encodeBattle, encodeReplay, validate, YOU } =
  await tsImport('../../src/sim/fleets.ts', import.meta.url);
const { watchTrialFor } = await tsImport('../../src/sim/trials.ts', import.meta.url);
const { Chain } = await tsImport('../../src/sim/chain.ts', import.meta.url);

// A real simulator shot ends this synthetic replay. Leave a misleading
// Watch title on purpose. Only one escort is intact enough to replace.
const range = watchTrialFor(8, 'land');
const units = structuredClone(range.units);
units[0].health = 5;
units[1].protects = units[0].id;
Object.assign(units[2], { type: 10, health: 2, protects: units[1].id });
units[3].health = 1;
Object.assign(units[4], { id: 'computer-water-0', type: 13, ambit: 'water', health: 2, protects: units[3].id });
assert.equal(validate(units), null);
const { setup, idMap } = chainSetup(units, 'watch-replay', { player: 9, computer: 9 });
const msg = { '@type': '/structs.structs.MsgStructAttack', weaponSystem: 'primaryWeapon',
  operatingStructId: idMap[units[1].id], targetStructId: [idMap[units[3].id]] };
const sim = new Chain(setup);
sim.submit(YOU.id, msg);
assert.ok(sim.produceBlock().txs[0].ok);
assert.deepEqual(sim.fleetsAtBattle(), [YOU.fleetId]);
const replay = encodeReplay({ title: range.title, units, seed: setup.seed, start: setup.height, end: sim.height,
  winner: 'you', txs: [{ height: sim.height, signer: YOU.id, msg }] });
assert.ok(decodeReplay(replay));

function offline() {
  window.writes = 0;
  window.WebSocket = class extends EventTarget { close() {} };
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.copied = t; } } });
  const local = window.fetch.bind(window);
  window.fetch = async (req, init) => {
    if ((init?.method || req.method || 'GET') !== 'GET') {
      window.writes++;
      throw new Error('Write blocked');
    }
    const url = new URL(req.url || req, location.href);
    if (url.origin === location.origin) return local(req, init);
    if (url.pathname.endsWith('/structs/guild')) return Response.json({ Guild: [] });
    throw new TypeError('Offline');
  };
}

const site = await serveSite();
async function profile(view, run) {
  const b = await openBrowser(view, { siteBase: site.base, init: PAD_STUB + ';(' + offline + ')();',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    const read = expr => b.evaluate(`(() => {
      const $ = sel => document.querySelector(sel), s = window.__structs?.screens().sim;
      return (${expr});
    })()`);
    const until = async (expr, ms = 20000) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(80)) {
        const value = await read(expr);
        if (value) return value;
      }
      throw Error('Waiting for ' + expr + '\n' + await read('document.body.innerText.slice(0,650)'));
    };
    const press = async sel => {
      const key = JSON.stringify(sel);
      await until(`!!$(${key}) && !$(${key}).disabled`);
      await read(`$(${key}).scrollIntoView({ block: 'nearest', behavior: 'instant' })`);
      const pt = await until(`(() => {
        const el = $(${key}), r = el.getBoundingClientRect();
        const x = r.left + r.width/2, y = r.top + r.height/2;
        return el.contains(document.elementFromPoint(x,y)) && {x,y};
      })()`);
      if (view.mobile) {
        await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
        await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else for (const type of ['mousePressed', 'mouseReleased']) {
        await b.send('Input.dispatchMouseEvent', { type, ...pt, button: 'left', clickCount: 1 });
      }
    };
    const credits = () => read(`Object.fromEntries(Object.entries(localStorage).filter(([k]) =>
      /^structs\\.(record|watch\\.flights|kestrel|training|ladder|gauntlet|daily)(\\.|$)/.test(k)))`);
    const adopted = async () => {
      await until(`location.pathname === '/sim' && s?.phase === 'setup' && !!$('.setup-panel .scenario') && !$('.dc-start').disabled`);
      assert.equal(await read('s.scenario'), 'Shared replay');
      assert.equal(await read(`$('.setup-panel .scenario').textContent`), 'Shared replay');
      assert.equal(await read('s.preset'), 'random');
      assert.deepEqual(await read('s.draft'), units);
      assert.deepEqual(await read(`s.draft.map(u => {
        const { chain, idMap } = s.preview, x = chain.structs[idMap[u.id]];
        return [x.health, x.protectedStructId];
      })`), units.map(u => [u.health ?? 3, idMap[u.protects] ?? null]));
    };
    const playReplay = async copy => {
      await until(`!$('#boot') && s?.replay?.done && !!$('.replay-bar')`, 45000);
      assert.equal(await read(`$('.replay-bar .t-body').textContent`), range.title);
      assert.equal(await read(`$('.replay-bar .t-body').title`), range.title);
      assert.equal(await read(`s.replay.chain.structs['${idMap[units[3].id]}'].health`), 0);
      assert.deepEqual(await credits(), {}, 'viewing a winning replay granted credit');
      const controls = await read(`Array.from(document.querySelectorAll('.replay-bar button'), e => {
        const { left, top, right, bottom, width, height } = e.getBoundingClientRect();
        return { name: e.textContent, width, height, left, right, top, bottom,
          reachable: e.contains(document.elementFromPoint(left + width/2, top + height/2)) };
      })`);
      assert.equal(controls.length, 5);
      for (const c of controls) {
        assert.ok(c.left >= 0 && c.right <= view.w && c.top >= 0 && c.bottom <= view.h && c.reachable, JSON.stringify(c));
        if (view.mobile) assert.ok(c.width >= 44 && c.height >= 44, JSON.stringify(c));
      }
      assert.equal(await read(`$('.replay-bar .row button[aria-pressed=true]').textContent`), '×1');
      await press('.replay-bar .row button:last-child');
      await until(`s.replay.speed === 4 && $('.replay-bar .row button[aria-pressed=true]')?.textContent === '×4'`);
      assert.equal(await read(`document.querySelectorAll('.replay-bar [aria-pressed=true]').length`), 1);
      if (copy) {
        await press('.replay-bar > button:nth-last-child(2)');
        await until('!!window.copied');
      }
      const start = performance.now();
      await press('.replay-bar > button:last-child');
      await adopted();
      const exit = controls.at(-1);
      console.log(view.w + '×' + view.h, 'Exit replay at', Math.round(exit.left), Math.round(exit.top),
        Math.round(exit.width) + '×' + Math.round(exit.height), '→ shared setup in', Math.round(performance.now() - start), 'ms (including polling)');
      assert.deepEqual(await credits(), {}, 'adopting a replay granted credit');
    };
    const result = await run({ read, until, press, credits, playReplay, adopted, pad: key => padPress(b,key),
      open: path => b.send('Page.navigate', { url: site.base + path }) });
    assert.equal(await read('window.writes + __structs.txq.jobs.length'), 0);
    assert.deepEqual(b.problems, []);
    return result;
  } finally { await b.close(); }
}

try {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(site.base).hostname), 'Local preview only');
  const copied = await profile({ w: 1440, h: 900 }, async ({ open, playReplay, read }) => {
    await open('/sim/' + replay);
    await playReplay(true);
    const link = new URL(await read('window.copied'));
    assert.equal(link.href, site.base + '/sim/' + replay);
    console.log('Desktop copied and adopted a finished replay with four damaged hulls, three guards and no credit.');
    return link.pathname;
  });

  // Exercise both stale flight labels and a stale ladder preset.
  await profile({ w: 320, h: 400, mobile: true }, async ({ open, read, until, playReplay }) => {
    await open('/sim/' + encodeBattle(range));
    await until(`!$('#boot') && s?.scenario === ${JSON.stringify(range.title)} && !!$('.dc-start')`);
    await read(`void __structs.navigate(${JSON.stringify(copied)})`);
    await playReplay(true);
    assert.equal(await read('window.copied'), site.base + copied);
  });

  await profile({ w: 390, h: 844, mobile: true }, async ({ open, read, press, until, playReplay, adopted, credits, pad }) => {
    await open('/sim');
    await until(`!$('#boot') && s?.phase === 'setup' && !!$('.dc-start')`);
    await press('[data-k="size:hard"]');
    await until(`s.preset === 'hard' && s.difficulty === 'hard' && !s.scenario`);
    await read(`void __structs.navigate(${JSON.stringify(copied)})`);
    await playReplay(false);
    console.log('Phone adopted the copied link under Shared replay. It inherited no ladder or flight eligibility.');

    const win = async start => {
      if (start) await press(start);
      else await pad('A');
      await until(`s.phase === 'battle'`, 45000);
      await press('.action-bar .weapon.a-first:not(:disabled)');
      await press('.tooltip.on .tip-fire');
      await until(`s.phase === 'debrief' && !!$('.db-call') && !$('.dc-debrief').closest('.modal').inert`);
      assert.equal(await read('s.session.finished.winner'), 'you');
      assert.equal(await read(`!!$('.dc-debrief .scenario, .dc-debrief .db-pace, .dc-debrief .db-trophy') || !!s.training`), false);
      assert.deepEqual(Object.keys(await credits()).filter(k => !k.startsWith('structs.record')), []);
      assert.equal(await read(`JSON.parse(localStorage.getItem('structs.record.v1')).missions?.includes('watch-field-maker-1') || false`), false);
      return read('s.liveSetup');
    };
    const first = await win('.dc-start');
    assert.deepEqual(first.units, units);
    const earned = await credits();
    await read("window.dispatchEvent(new Event('gamepadconnected'))");
    for (let i = 0; i < 12 && !await read("document.activeElement === $('.rf-open')"); i++) await pad('R');
    await until("document.activeElement === $('.rf-open')");
    await pad('A');
    await until("document.activeElement === $('.rf-body')");
    await pad('B');
    await until("!$('.rf-panel') && document.activeElement === $('.rf-open')");
    await pad('A');
    await until(`!!$('.rf-card')`);
    assert.match(await read(`$('.rf-card').textContent`), /Land · slot 1 · Guard.*Mobile Artillery.*Tank/);
    assert.ok(await read(`$('[data-k=rf-slot]').disabled`), 'damaged escort was offered');
    for (let i = 0; i < 6 && !await read("document.activeElement === $('[data-k=rf-copy]')"); i++) await pad('R');
    await until("document.activeElement === $('[data-k=rf-copy]')");
    await pad('A');
    const link = new URL(await until('window.copied'));
    const changed = structuredClone(units);
    changed[1].type = 9;
    assert.equal(link.origin, new URL(site.base).origin);
    const draft = decodeBattle(link.pathname.split('/').at(-1));
    assert.ok(draft);
    assert.equal(draft.title, 'Refit · Tank');
    assert.deepEqual(JSON.parse(JSON.stringify(draft.units)), changed);
    assert.deepEqual(await credits(), earned, 'copying a refit granted credit');
    await pad('R');
    await until("document.activeElement === $('[data-k=rf-fly]')");
    const second = await win(null);
    assert.deepEqual(second, { ...first, units: changed });
    assert.match(await read(`$('.rf-result').textContent`), /Mobile Artillery.*Tank/);
    const end = await credits();
    await pad('B');
    await adopted();
    assert.deepEqual(await credits(), end, 'restoring the fleet granted credit');
    console.log('Mobile Artillery → Tank. Two manual wins, one slot changed, same seed. Original damage and guards restored.');
  });
} finally { await site.close(); }
