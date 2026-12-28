/* Mobile Manufacturer flight, rematch and planet returns via the Fleet Depot
 * and simulator. Checks that a private draft never replaces a saved briefing.
 * From the repository root with Node 22+, run pnpm install, then
 *   node scripts/studio/watchFlight.mjs
 * Add --plan to pack a pinned counter, reject stale plans and compare both
 * flights before opening the copied formation in a separate fresh profile.
 * Add --recovery for a deliberate defeat, a refit and a fresh test.
 * Add --refit for a one-slot rematch from the original debrief. Include
 * --yard to leave via Guild Watch instead of restoring the original fleet.
 * Chrome or Chromium must be installed. Set CHROME to its executable if needed.
 * Uses a temporary production build and fresh profile. Only the local preview
 * is reachable. No wallet, live service or simulator input hooks are needed. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { scoutFixture } from './watchScout.mjs';

Object.assign(process.env, { VITE_GRASS_URL: 'off', VITE_LCD_URL: 'https://fixture.invalid',
  VITE_RPC_URL: 'https://fixture.invalid', VITE_RPC_WS_URL: 'wss://fixture.invalid/websocket' });

function offline() {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.copied = t; } } });
  window.WebSocket = class extends EventTarget { close() {} };
  const local = window.fetch.bind(window);
  window.fetch = async (req, init) => {
    const url = new URL(req.url || req, location.href);
    if ((init?.method || req.method || 'GET') !== 'GET') throw new Error('Unexpected write');
    if (url.origin === location.origin) return local(req, init);
    if (url.pathname.endsWith('/structs/guild')) return Response.json({ Guild: [] });
    if (url.pathname.endsWith('/structs/fleet-depot')) return Response.json({ depots: [{
      depot: { id: '12-3', substationId: '', listings: [{ typeId: '10', bid: '0', ask: '0', maximum: '8', stock: '0' }] },
      guildId: '0-3', denom: 'uguild.0-3', vaultAddress: 'structs1depot3', supply: '0', draw: '0', height: '451', fills: [],
    }] });
    throw new TypeError('Offline');
  };
}

function flagshipFixture() {
  const fixture = window.fetch;
  window.fetch = async (req, init) => {
    const response = await fixture(req, init);
    if (!scoutWorld.hidden || !new URL(req.url || req, location.href).pathname.endsWith('/structs/struct/5-42')) return response;
    const body = await response.json();
    body.structAttributes.isHidden = true;
    return Response.json(body);
  };
}

const site = await serveSite();
let b;
try {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(site.base).hostname), 'Use a local preview');
  const profile = () => openBrowser({ w: 390, h: 844, mobile: true }, {
    siteBase: site.base, init: [offline, scoutFixture, flagshipFixture].map(fn => '(' + fn + ')();').join(''),
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
  });
  b = await profile();
  await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
  const read = expr => b.evaluate(`(() => {
    const $ = sel => document.querySelector(sel), s = window.__structs?.screens().sim;
    return (${expr});
  })()`);
  const until = async (expr, ms = 30000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
      const result = await read(expr);
      if (result) return result;
    }
    throw new Error('Timed out waiting for ' + expr + '\n' + await read('document.body.innerText.slice(0, 600)'));
  };
  const tap = async (selector, scroll = false) => {
    const key = JSON.stringify(selector);
    if (scroll) {
      await until(`!$('#boot') && !!$(${key})`);
      await read(`$(${key}).scrollIntoView({ block: 'center', behavior: 'instant' })`);
    }
    const pt = await until(`(() => {
      const el = $(${key});
      if (!el || el.disabled) return null;
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      return el.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
    })()`, 12000);
    await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
    await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const credits = () => read(`(JSON.parse(localStorage.getItem('structs.record.v1'))?.missions || [])
    .filter(m => m === 'watch-field-maker-1').length`);
  const shot = async (name, selector) => {
    if (!process.env.STUDIO_WATCH_SHOTS) return;
    await read(`$(${JSON.stringify(selector)}).scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await sleep(280);
    writeFileSync(process.env.STUDIO_WATCH_SHOTS + '/flight-' + name + '.jpg', await b.shot('jpeg', 90));
  };

  const receive = async (url, title, expected) => {
    assert.equal(await read('scoutWorld.writes + __structs.txq.jobs.length'), 0);
    assert.deepEqual(b.problems, []);
    await b.close();
    b = await profile();
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    await b.send('Page.navigate', { url });
    await until(`!$('#boot') && !!$('.setup-panel') && s?.scenario === ${JSON.stringify(title)}`);
    assert.deepEqual(await read('s.draft'), expected);
    assert.equal(await read(`!!s.refit || !!history.state?.yard || !!sessionStorage.getItem('xyz.watch.trip.v1')
      || !!localStorage.getItem('structs.watch.flights.v1') || Object.keys(localStorage).some(k => k.startsWith('xyz.watch.v1:'))
      || !!JSON.parse(localStorage.getItem('structs.record.v1'))?.missions?.some(m => m.startsWith('watch-'))`), false);
    assert.equal(await credits(), 0);
    console.log('New phone profile received the changed lineup without test credit, yard data or the original result.');
  };

  const plan = process.argv.includes('--plan');
  if (!plan) {
    // Kestrel's SAM test targets Space. Deliberately switch away to Air.
    await b.send('Page.navigate', { url: site.base + '/watch/maker/free' });
    await tap('[data-k="gw-layer-space"]', true);
    await until(`$('[data-k="gw-layer-space"]')?.getAttribute('aria-pressed') === 'true'`);
    await tap('[data-k="gw-layer-air"]', true);
    await until(`$('[data-k="gw-layer-air"]')?.getAttribute('aria-pressed') === 'true'`);
    await tap('[data-k="gw-hull-11"]', true);
    await until(`$('.gw-compare')?.textContent.includes('AA-Cannons')`);
    assert.equal(await read(`$('.gw-compare td').textContent`), 'Water');
    await tap('[data-k="gw-compare-next"]', true);
    await until(`$('.gw-compare thead th:last-child')?.textContent === 'Frigate'`);
    await tap('[data-k="gw-compare-use"]', true);
    await until(`$('.gw-design h2')?.textContent === 'Frigate'`);
    await tap('[data-k="gw-hull-10"]', true);
    await until(`$('.gw-design h2')?.textContent === 'SAM Launcher'`);
    assert.match(await read(`$('.gw-compare').textContent`), /Land.*RPTR Missile.*Space · Air.*75 W/);
    assert.ok(await read(`$('.gw').scrollWidth <= $('.gw').clientWidth`));
    await tap('[data-k="gw-save-maker"]', true);
    await until(`!!$('.gw-design [data-k="gw-copy"]')`);
    await tap('.gw-power summary', true);
    await tap('[data-k="gw-lower"]', true);
    await until(`$('.gw-power input').value === '95'`);
    await tap('.gw-design a[href^="/sim/"]', true);
    await until(`!!$('.setup-panel') && s?.scenario === 'Watch · SAM Launcher vs Air'`);
    assert.equal(await read('s.spectate'), false);
    assert.deepEqual(await read('s.draft.map(u => [u.side, u.type, u.ambit])'), [
      ['player', 1, 'land'], ['player', 10, 'land'], ['player', 10, 'land'],
      ['computer', 1, 'air'], ['computer', 9, 'land'],
    ]);
    assert.equal(await credits(), 0, 'Launching a flight granted credit before victory');
  }

  // Fight through normal touch controls, including the forecast and any guard lesson.
  const victory = async (launch, target = 'Air', hull = 'SAM Launcher') => {
    await tap(launch);
    await until(`s.phase === 'battle'`, 60000);
    for (const end = Date.now() + 90000; Date.now() < end; await sleep(200)) {
      const action = await read(`s.session.finished ? 'done' : $('.coach.k-guard') ? 'guard' :
        s.held || s.session.pending ? null : $('.tooltip.on .tip-fire') ? 'fire' : 'aim'`);
      if (action === 'done') break;
      if (action === 'guard') await tap('.coach.k-guard .coach-ok');
      if (action === 'fire') await tap('.tooltip.on .tip-fire');
      if (action === 'aim') await tap('.action-bar .weapon.a-first:not(:disabled)');
    }
    await until(`s.phase === 'debrief' && !!$('.dc-debrief .db-call')`);
    assert.equal(await read('s.session.finished?.winner'), 'you');
    if (hull) assert.match(await read(`$('.dc-debrief .scenario')?.textContent`), new RegExp(hull + ' vs ' + target + '.*Flight passed', 'i'));
    else assert.equal(await read("!!$('.dc-debrief .scenario')"), false, 'Modified layout claimed a range pass');
    assert.equal(await credits(), 1, 'The first victory should give one Manufacturer credit and the rematch none');
    assert.equal(await read(`localStorage.getItem('structs.kestrel.v1')`), null, 'Watch granted a Kestrel star');
    console.log('Watch victory in', await read('s.session.finished.height - s.session.startHeight'), 'turns');
  };
  if (plan) {
    await b.send('Page.navigate', { url: site.base + '/watch/scout/2-42' });
    await until(`!$('#boot') && !!$('[data-k="gw-scan"]')`);
    await read('scoutWorld.away = false');
    await tap('[data-k=gw-scan]', true);
    await tap('.gw-results a[href$="/watch/maker/2-42"]', true);
    await tap('[data-k=gw-hull-7]', true);
    await tap('[data-k=gw-save-maker]', true);
    await until(`!!$('.gw-design [data-k=gw-copy]')`);
    const key = await read(`Object.keys(localStorage).find(k => k.startsWith('xyz.watch.v1:'))`);
    assert.ok(key);
    const journal = () => read(`localStorage.getItem(${JSON.stringify(key)})`);
    const saved = await journal();
    const { reports, sightings } = JSON.parse(saved);
    assert.equal(reports.length, 1);
    assert.deepEqual([reports[0].role, reports[0].hull, reports[0].layer], ['maker', 7, 'air']);
    assert.deepEqual(reports[0].sight, sightings[0]);
    assert.equal(sightings[0].target.planetId, '2-42');
    await tap('[data-k=gw-hull-7]', true);
    await until(`$('.gw-design').textContent.includes('Your saved counter')`);
    assert.match(await read(`$('.gw-design').textContent`), /Blueprint saved · Helion/);
    assert.equal(await read(`!!$('[data-k=gw-pack-plan]:enabled')`), false, 'Offered an identical counter');
    await tap('[data-k=gw-hull-10]', true);
    await until(`$('.gw-design h2')?.textContent === 'SAM Launcher'`);
    assert.match(await read(`$('.gw-design').textContent`), /High Altitude Interceptor.*fires from Air/);
    assert.equal(await read(`!!$('[data-k=gw-pack-plan]:enabled')`), false, 'Offered an Air escort in a Land bay');

    await tap('[data-k=gw-hull-5]', true);
    await until(`$('.gw-design h2')?.textContent === 'Pursuit Fighter'`);
    const pack = '[data-k=gw-pack-plan]';
    await until(`$('${pack}')?.getAttribute('aria-pressed') === 'false'`);
    assert.match(await read(`$('${pack}').textContent`), /High Altitude Interceptor/);
    assert.match(await read(`$('.gw-pack').textContent`), /Saved · Helion/);
    assert.doesNotMatch(await read(`$('.gw-pack').textContent`), /#\d+|\b2-42\b/);
    assert.equal(await read(`$('.gw-compare thead th:last-child').textContent`), 'High Altitude Interceptor');
    await tap('.gw-power summary', true);
    await tap('[data-k=gw-lower]', true);
    await until(`$('.gw-power input').value === '95'`);
    await tap(pack, true);
    await until(`$('${pack}')?.getAttribute('aria-pressed') === 'true'`);
    assert.equal(await read("!!$('[data-k=gw-save-maker]').getClientRects().length"),false);
    await tap(pack,true);
    await until("!!$('[data-k=gw-save-maker]').getClientRects().length");
    await tap(pack,true);
    await until(`$('${pack}')?.getAttribute('aria-pressed') === 'true'`);
    await shot('plan-packed', pack);
    const test = '.gw-design a[href^="/sim/"]';
    const url = await read(`$('${test}').href`);
    await tap(test, true);
    await until(`!!$('.setup-panel') && s?.scenario === 'Watch · Pursuit Fighter vs Air'`);
    const draft = await read('s.draft');
    assert.deepEqual(draft.map(u => u.type), [1, 5, 5, 1, 5]);
    assert.equal(await journal(), saved, 'Testing the challenger replaced the saved design');
    assert.equal(await credits(), 0);
    // Only the shareable opening line-up may appear in either URL. An
    // additional field, even on an individual hull, would fail this check.
    const layout = (link, title, units) => {
      const code = new URL(link).pathname.split('/').at(-1);
      assert.equal(link, site.base + '/sim/' + code);
      assert.deepEqual(JSON.parse(Buffer.from(code, 'base64url').toString()), {
        u: units.map(u => [u.id, u.type, u.ambit, u.slot, u.protects]), d: 'easy', b: 2000, t: title,
      });
    };
    layout(url, 'Watch · Pursuit Fighter vs Air', draft);

    const score = () => read(`({
      turns: s.session.finished.height - s.session.startHeight,
      damage: s.session.dealt[s.liveIdMap[s.liveSetup.units[2].id]] || 0,
      counters: s.session.returned[s.liveIdMap[s.liveSetup.units[2].id]] || 0,
      survival: s.session.kills.some(k => k.structId === s.liveIdMap[s.liveSetup.units[2].id]) ? 'lost' : 'survived',
    })`);
    const progress = () => read(`({
      flights: JSON.parse(localStorage.getItem('structs.watch.flights.v1')),
      marks: JSON.parse(localStorage.getItem('structs.record.v1')).missions.filter(m => m.startsWith('watch-')),
    })`);
    await victory('.dc-start', 'Air', 'Pursuit Fighter');
    const before = await score(), earned = await progress(), opening = await read('s.liveSetup');
    assert.deepEqual(opening.units, draft);
    assert.deepEqual(earned.flights.map(f => [f.id, f.layer]), [[5, 'air']]);
    assert.deepEqual(earned.marks.filter(m => m.startsWith('watch-field-maker-')).sort(),
      ['watch-field-maker-0', 'watch-field-maker-1', 'watch-field-maker-2']);

    // Test a real change: the saved interceptor already ranks first in
    // both bays. Preview the bomber manually before loading the proposal.
    const proposal = '[data-k=rf-plan]';
    const preview = async () => {
      await until(`!!$('.rf-open') && !$('.dc-debrief').closest('.modal').inert`);
      await tap('.rf-open', true);
      await until(`!!$('${proposal}') && !!$('.rf-card')`);
      assert.match(await read(`$('.rf-plan').textContent`), /Saved · Helion/);
      assert.doesNotMatch(await read(`$('.rf-panel').textContent`), /\b2-42\b|#\d+|\bslot\b/i);
      assert.match(await read(`$('.rf-line').textContent`), /Air · Squall A/);
      assert.equal(await read(`$('${proposal}').getAttribute('aria-pressed')`), 'false');
      await tap('[data-k=rf-slot]', true);
      await until(`$('.rf-card').textContent.includes('Air · Squall B')`);
      await tap('[data-k=rf-hull]', true);
      await until(`$('.rf-card .rf-pair').textContent.includes('Stealth Bomber')`);
    };
    const load = async () => {
      await tap(proposal, true);
      await until(`$('.rf-pair').textContent.includes('High Altitude Interceptor')`);
      assert.equal(await read(`$('${proposal}').getAttribute('aria-pressed')`), 'true');
      assert.match(await read(`$('.rf-card').textContent`),
        /Air · Squall B.*Pursuit Fighter.*High Altitude Interceptor.*3 → 3.*65 W more/);
    };
    // Simulate edits in another tab between reading the card and pressing
    // the button. Keep the dialog mounted to test its final click checks.
    const setJournal = value => read(`localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(value)})`);
    for (const [button, edit] of [
      [proposal, j => { j.reports = []; }],
      ['[data-k=rf-copy]', j => { j.sightings = []; }],
      ['[data-k=rf-fly]', j => { j.sightings[0].target.playerId = '1-43'; }],
    ]) {
      await preview();
      if (button !== proposal) await load();
      const stale = JSON.parse(saved);
      edit(stale);
      await setJournal(JSON.stringify(stale));
      await tap(button, true);
      await until(`!$('${proposal}')?.getClientRects().length`, 3000);
      assert.equal(await read('s.phase'), 'debrief');
      assert.ok(await read(`document.activeElement === $('.rf-plan [role=alert]')`));
      assert.match(await read(`$('.rf-pair')?.textContent`), /Stealth Bomber/);
      assert.equal(await read('!!window.copied'), false, 'Copied a stale proposal');
      assert.deepEqual(await read('s.liveSetup'), opening);
      await setJournal(saved);
      await tap('[data-k=rf-cancel]', true);
      await until(`!$('.rf-panel') && document.activeElement === $('.rf-open')`);
    }
    console.log('Missing blueprint, missing pin and changed owner blocked the saved pick, copy and launch.');

    await preview();
    await load();
    await tap(proposal, true);
    await until(`$('.rf-pair').textContent.includes('Stealth Bomber')`);
    await load();
    await shot('plan-slot', '.rf-card');
    await tap('[data-k=rf-copy]', true);
    const copied = await until('window.copied');
    const changed = structuredClone(draft);
    changed[2].type = 7;
    const title = 'Refit · High Altitude Interceptor';
    layout(copied, title, changed);
    assert.deepEqual(await read('s.liveSetup'), opening);
    assert.deepEqual(await progress(), earned);
    await victory('[data-k=rf-fly]', 'Air', null);
    const after = await score();
    assert.deepEqual(await read('s.liveSetup'), { ...opening, units: changed });
    assert.deepEqual(await progress(), earned, 'Refit awarded a second pass or mark');
    const comparison = await read(`$('.rf-result').textContent`);
    assert.match(comparison, /Air · Squall B.*Pursuit Fighter.*Win.*High Altitude Interceptor.*Win/);
    for (const r of [before, after]) assert.ok(comparison.includes(`Win · ${r.turns} turns · ${r.damage} shot damage · ${r.counters} counter damage`));
    await until(`!$('.dc-debrief').closest('.modal').inert`);
    await tap('.rf-yard', true);
    await until(`location.pathname.endsWith('/watch/maker/2-42') && !!$('.gw-return') && !!$('.gw-design h2')`);
    const recap = await read(`$('.gw-return').textContent`);
    for (const text of ['Passed', 'Pursuit Fighter vs Air', `${before.turns} turns`, 'Refit · Practice only',
      'Air escort · 65 W more to build',
      'Inspect High Altitude Interceptor', 'Scout again', 'Assess fleet']) {
      assert.ok(recap.includes(text), `Missing "${text}" in ${recap}`);
    }
    const cards = await read("Array.from(document.querySelectorAll('.gw-rounds section'), n => Array.from(n.children, el => el.textContent))");
    const row = (title, name, score) => [title, '', name, 'Win · ' + score.turns + ' turns',
      score.damage + ' shot damage', score.counters + ' counter damage', score.survival === 'lost' ? 'Lost' : 'Survived'];
    assert.deepEqual(cards,[row('Original','Pursuit Fighter',before),row('Refit','High Altitude Interceptor',after)]);
    assert.deepEqual(await read(`Array.from(document.querySelectorAll('.gw-return a'), a => a.pathname)`),
      ['/watch/scout/2-42', '/watch/captain/2-42']);
    assert.equal(await read(`$('.gw-design h2').textContent`), 'Pursuit Fighter');
    assert.equal(await read(`$('.gw-power[open] input')?.value`), '95');
    assert.equal(await read(`$('.gw').scrollWidth <= $('.gw').clientWidth`), true);
    await shot('plan-return', '.gw-return');
    for (const [width,height] of [[320,400],[568,320],[1440,900],[390,844]]) {
      await b.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<1000});
      await until('innerWidth === '+width+' && innerHeight === '+height);
      const sizes = await read(`(() => {
        const el = $('.gw-rounds'), cards = [...el.querySelectorAll('section')];
        return [el.scrollWidth-el.clientWidth, ...cards.map(c=>c.scrollWidth-c.clientWidth),
          ...[...$('.gw-return').querySelectorAll('button,a')].map(a=>a.getBoundingClientRect().height)];
      })()`);
      assert.ok(sizes.slice(0,3).every(n=>n<=1) && sizes.slice(3).every(n=>n>=44), JSON.stringify([width,sizes]));
      await shot('plan-return-'+width, '.gw-rounds');
    }
    await tap('[data-k=gw-inspect-refit]', true);
    await until(`$('.gw-design h2')?.textContent === 'High Altitude Interceptor'`);
    assert.match(await read(`$('.gw-design').textContent`), /Your saved counter/);
    assert.equal(await journal(), saved);
    assert.deepEqual(await progress(), earned);
    console.log('Helion · Air · Squall B · Pursuit Fighter', before, '→ High Altitude Interceptor', after, '· original preserved, no extra marks.');
    const reads = await read('scoutWorld.reads');
    for (const role of ['scout','captain']) {
      await tap('.gw-return a[href$="/watch/'+role+'/2-42"]',true);
      await until("!!$('.gw-notes') && !!$('.gw-summary')");
      assert.equal(await read("!!$('.gw-rounds,.gw-verdict,[data-k=gw-review],[data-k=gw-save-hold],[data-k=gw-save-review]')"),false);
      assert.equal(await read('scoutWorld.reads'),reads);
      await tap('.gw-notes summary',true);
      await until("$('.gw-notes')?.textContent.includes('Weapon reach against this scan')");
      assert.deepEqual(await read("Array.from(document.querySelectorAll('.gw-rounds section'), n => Array.from(n.children, el => el.textContent))"),cards);
      if (role === 'scout') {
        await read('history.back()');
        await until("!!$('.gw-return')");
      }
    }
    await read("Object.assign(scoutWorld,{height:381,layer:'water'})");
    await tap('[data-k=gw-scan]',true);
    await until("$('.gw-summary')?.textContent.includes('381') && !!$('.gw-notes:not([open])')");
    await tap('.gw-notes summary', true);
    await until("$('.gw-notes').textContent.includes('Neither tested hull')");
    await shot('plan-command','.gw-notes');
    assert.deepEqual(JSON.parse(await journal()).reports,reports, 'Training advice logged a decision without consent');
    await read(`(() => {const w=$('[data-k=gw-why]');w.value='escort';w.dispatchEvent(new Event('change'));})()`);
    await until("$('.gw-draft').textContent.includes('Manufacturer')");
    await tap('[data-k=gw-save-hold]',true);
    await tap('.gw-save [data-k=gw-copy]',true);
    const link = await until("window.copied?.includes('#brief=') && window.copied");
    const [version,call] = JSON.parse(Buffer.from(link.split('#brief=')[1],'base64url'));
    assert.deepEqual([version,call.role,call.call,call.reason,call.sight.height,call.sight.target.layer],[1,'captain','hold','escort',381,'water']);
    assert.deepEqual(Object.keys(call).sort(),['at','call','reason','role','sight']);
    assert.doesNotMatch(JSON.stringify(call), /Vega|refit|trip|survived|fighter|interceptor|counterDamage|turns/i);
    await read("Object.assign(scoutWorld,{height:382,owner:'1-75'})");
    await tap('[data-k=gw-scan]',true);
    await until("$('.gw-summary')?.textContent.includes('382') && $('.gw-diff')?.textContent.includes('Owner') && !$('.gw-notes')");
    assert.equal(await read("!!$('.gw-last').textContent.trim() || !!$('[data-k=gw-why]').value"),false);
    assert.deepEqual(JSON.parse(await journal()).reports.map(r=>r.role),['captain','maker']);
    console.log('Private results reached both stations without auto-scanning. A Water scan prompted a manual escort request without practice details. New owner cleared the notes.');
    await receive(copied, title, changed);
  } else if (process.argv.includes('--refit')) {
    await victory('.dc-start');
    const baseline = await read('s.liveSetup');
    const flight = await read("localStorage.getItem('structs.watch.flights.v1')");
    const current = () => read("$('.rf-card')?.textContent");
    await until("!!$('.rf-open') && !$('.dc-debrief').closest('.modal').inert");
    await shot('refit-entry', '.rf-open');
    await tap('.rf-open', true);
    await until("!!$('.rf-panel') && document.activeElement === $('.rf-body')");
    assert.match(await current(), /Land · Longshot A.*SAM Launcher.*Mobile Artillery.*2 → 1/);
    for (const modifiers of [8, 0]) {
      for (const type of ['keyDown','keyUp']) await b.send('Input.dispatchKeyEvent',
        { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers });
      await until("document.activeElement === $('" + (modifiers ? '[data-k=rf-fly]' : '.rf-body') + "')");
    }
    await tap('[data-k=rf-cancel]');
    await until("!$('.rf-panel') && document.activeElement === $('.rf-open')");
    await tap('.rf-open', true);
    await until("!!$('.rf-panel')");
    await b.send('Input.dispatchKeyEvent', {type:'keyDown', key:'Escape', code:'Escape', windowsVirtualKeyCode:27});
    await b.send('Input.dispatchKeyEvent', {type:'keyUp', key:'Escape', code:'Escape', windowsVirtualKeyCode:27});
    await until("!$('.rf-panel') && document.activeElement === $('.rf-open')");
    await tap('.rf-open', true);
    await until("!!$('.rf-panel')");
    await sleep(340);
    await tap('[data-k=rf-slot]', true);
    await until("$('.rf-card').textContent.includes('Land · Longshot B')");
    await tap('[data-k=rf-hull]', true);
    await until("$('.rf-card').textContent.includes('Tank')");
    const selected = await current();
    for (const [width,height] of [[320,400],[320,568],[568,320],[1440,900],[390,844]]) {
      await b.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<1000});
      await until('innerWidth === '+width+' && innerHeight === '+height);
      await read("$('.rf-body').scrollTop=0");
      await shot('refit-' + width, '.rf-panel');
      const sizes = await read(`(() => {
        const body=$('.rf-body'), dlg=$('.rf-panel'), r=dlg.getBoundingClientRect();
        return [body.scrollWidth-body.clientWidth,dlg.scrollWidth-dlg.clientWidth,r.top,innerHeight-r.bottom,
          Math.min(...Array.from(dlg.querySelectorAll('button'),x=>x.getBoundingClientRect().height))];
      })()`);
      console.log('Refit',width,sizes);
      assert.ok(sizes[0]<=1 && sizes[1]<=1 && Math.min(sizes[2],sizes[3])>=0 && sizes[4]>=44, 'Refit overflow or undersized controls');
      assert.equal(await current(),selected,'rotation reset the selected test');
    }
    await tap('[data-k=rf-copy]');
    await until("!!window.copied");
    const url = new URL(await read('window.copied'));
    assert.equal(url.origin, new URL(site.base).origin);
    const code = JSON.parse(Buffer.from(url.pathname.split('/').at(-1),'base64url').toString());
    assert.equal(code.t,'Refit · Tank');
    assert.equal(code.b,2000);
    assert.equal(code.d,'easy');
    assert.deepEqual(code.u.map(row=>row[1]),[1,10,9,1,9]);
    assert.deepEqual(await read('s.liveSetup'),baseline);
    assert.equal(await credits(),1);
    await victory('[data-k=rf-fly]', 'Air', null);
    const changed = await read('s.liveSetup');
    const expected = structuredClone(baseline);
    expected.units[2].type = 9;
    assert.deepEqual(changed,expected, 'rematch changed another unit, seed or slot');
    assert.equal(await read("localStorage.getItem('structs.watch.flights.v1')"),flight);
    assert.match(await read("$('.rf-result')?.textContent"),/Land · Longshot B.*SAM LauncherWin.*TankWin/);
    await until("!$('.dc-debrief').closest('.modal').inert");
    await shot('refit-review', '.rf-result');
    if (process.argv.includes('--yard')) {
      await tap('.rf-yard', true);
      await until("!!$('.gw-return') && !!$('.gw-design h2')");
      const recap = await read("$('.gw-return').textContent");
      console.log(recap);
      assert.match(recap, /Passed.*SAM Launcher vs Air.*Refit · Practice only.*Land escort · .*OriginalSAM LauncherWin.*\d+ shot damage.*RefitTankWin.*0 shot damage.*Tank cannot reach Air/);
      assert.equal(await read("$('.gw-design h2').textContent"),'SAM Launcher');
      assert.equal(await read("$('.gw-power[open] input')?.value"),'95');
      assert.equal(await read("$('.gw-return a').pathname"),'/watch/maker/land-9');
      await shot('refit-yard','.gw-return');
      await tap('.gw-return a',true);
      await until("$('.gw-design h2')?.textContent === 'Tank'");
      assert.equal(await read("!!$('.gw-return')"), false);
      assert.equal(await read("localStorage.getItem('structs.watch.flights.v1')"),flight);
      assert.equal(await credits(),1);
      await read("__structs.navigate('/sim')");
      await until("s?.phase === 'setup' && !!$('.dc-start')");
      assert.deepEqual(await read('s.draft'),baseline.units);
      console.log('Reopened original result with the 95 W ceiling. Inspected Tank against Land. The original fleet survived the trip.');
    } else {
      await tap('.db-main [data-back]',true);
      await until("s.phase === 'setup' && !!$('.dc-start') && !s.refit");
      assert.deepEqual(await read('s.draft'),baseline.units);
      assert.equal(await read('s.scenario'),'Watch · SAM Launcher vs Air');
      console.log('Original restored. Same seed and opponents, one change, no extra Watch credit.');
    }
    await receive(url.href, 'Refit · Tank', expected.units);
  } else if (process.argv.includes('--recovery')) {
    // A returning pilot holds fire until the opposing picket sinks the flagship.
    await read("['arm','aim','guard','drift'].forEach(k => localStorage.setItem('structs.coach.' + k, '1'))");
    await tap('.setup-more', true);
    await tap('[data-k="skill:hard"]', true);
    await until("s.difficulty === 'hard'");
    await tap('.dc-start', true);
    await until("s.phase === 'battle'");
    await until("s.phase === 'debrief' && !!$('.dc-debrief .db-call')", 195000);
    assert.equal(await read('s.session.finished?.winner'), 'cpu');
    assert.equal(await credits(), 0, 'Defeat granted a flight credit');
    await tap('.dc-debrief .db-main [data-back]');
    await until("!!$('.gw-return')");
    const report = await read("$('.gw-return').textContent");
    console.log(report);
    assert.match(report, /Defeat.*SAM Launcher.*0 attacks.*RPTR Missile from Land against Air/);
    assert.equal(await read("$('.gw-power[open] input')?.value"), '95');
    assert.equal(await read("!!$('.gw-flight-log a')"), false, 'Defeat recorded a pass');
    await shot('refit', '.gw-return');
    await tap('[data-k="gw-refit"]', true);
    await until("$('.gw-design h2')?.textContent === 'Pursuit Fighter' && document.activeElement === $('.gw-design h2')");
    await tap('.gw-design a[href^="/sim/"]', true);
    await until("!!$('.setup-panel') && s?.scenario === 'Watch · Pursuit Fighter vs Air'");
    await victory('.dc-start', 'Air', 'Pursuit Fighter');
    await tap('.dc-debrief .db-main [data-back]');
    await until("$('.gw-return')?.textContent.includes('Passed')");
    assert.equal(await read("$('.gw-power[open] input')?.value"), '95');
    assert.equal(await read("$('.gw-design h2')?.textContent"), 'Pursuit Fighter');
    assert.equal(await read("$('.gw-flight-log a.gw-row').pathname"), '/watch/maker/air-5');
    assert.match(await read("$('.gw-return strong').textContent"), /Personal best · \d+ turns/);
    console.log('The recommended refit won and kept the rehearsal limit after a no-fire defeat.');
  } else {
    await victory('.dc-start');
    await victory('.db-main .db-go');

    await tap('.dc-debrief .db-main [data-back]');
    await until(`location.pathname.endsWith('/watch/maker/air-10') && $('.gw-design h2')?.textContent === 'SAM Launcher'`);
    assert.match(await read("$('.gw-return')?.textContent"), /Passed.*SAM Launcher.*turns.*attacks?.*damage/);
    assert.equal(await read(`$('.gw-power[open] input')?.value`), '95');
    for (const key of ['layer-air', 'hull-10']) {
      assert.equal(await read(`$('[data-k="gw-${key}"]').getAttribute('aria-pressed')`), 'true', key);
    }
    assert.match(await read(`$('.gw-design').textContent`), /✓ Watch · Air.*Blueprint saved/);
    assert.equal(await read(`document.querySelectorAll('.gw-flight-log a.gw-row').length`), 1);
    await tap('.gw-flight-log summary', true);
    await until("$('.gw-flight-log[open] summary')?.textContent.includes('1/23')");
    assert.equal(await read("$('.gw-flight-log a.gw-btn').pathname"), '/watch/maker/space-10');
    assert.deepEqual(await read("Array.from(document.querySelectorAll('.gw-courses progress'), p => p.value)"), [0,1,0,0]);
    assert.match(await read("$('.gw-flight-log a.gw-row b').textContent"), /\d+ turns/);
    await shot('record', '.gw-flight-log');
    assert.ok(await read("$('.gw').scrollWidth <= $('.gw').clientWidth"));
    await tap('[data-k="gw-layer-space"]', true);
    await tap('[data-k="gw-hull-10"]', true);
    await until(`$('.gw-design h2')?.textContent === 'SAM Launcher'`);
    assert.doesNotMatch(await read(`$('.gw-design').textContent`), /✓ Watch/);
    await b.send('Page.navigate', { url: site.base + '/watch/maker/free' });
    await tap('.gw-yard > .gw-buttons a[href$="/air-10"]', true);
    await until(`$('.gw-design h2')?.textContent === 'SAM Launcher' && !!$('.gw-hulls .gw-pass')`);
    assert.equal(await credits(), 1);
    console.log('Guild Watch restored SAM Launcher and Air after two wins with one field credit.');

    // Save a design tied to a specific observation. A concealed flagship on
    // recheck must remove the old cross-layer counter from both columns.
    await b.send('Page.navigate', { url: site.base + '/watch/scout/2-42' });
    await until(`!$('#boot') && !!$('[data-k="gw-scan"]')`);
    await read('scoutWorld.away = false');
    await tap('[data-k="gw-scan"]', true);
    await tap('.gw-results a[href$="/watch/maker/2-42"]', true);
    await tap('[data-k="gw-hull-10"]', true);
    await tap('[data-k="gw-save-maker"]', true);
    await until(`!!$('.gw-design [data-k="gw-copy"]')`);
    // Keep a deliberate departure from the pinned Air plan. Only the device
    // remembers this detour. The original blueprint and its sighting stay put.
    const reports = () => read(`localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('xyz.watch.v1:')))`);
    const original = await reports();
    assert.ok(original);
    await tap('.gw-power summary', true);
    await tap('[data-k="gw-raise"]', true);
    await tap('[data-k="gw-layer-space"]', true);
    await tap('[data-k="gw-hull-10"]', true);
    await until(`$('.gw-power input').value === '105'`);
    await tap('.gw-design a[href$="/economy/depot/hull-10"]', true);
    await until(`$('.fd-plan h3')?.textContent === 'SAM Launcher'`);
    assert.equal(await read('location.hash + location.search'), '');
    await tap('[data-k="depot:watch"]', true);
    const restored = async () => {
      await until(`location.pathname.endsWith('/watch/maker/2-42') && $('.gw-design h2')?.textContent === 'SAM Launcher'`);
      assert.equal(await read(`$('.gw-power[open] input')?.value`), '105');
      assert.equal(await read(`$('[data-k="gw-layer-space"]').getAttribute('aria-pressed')`), 'true');
      assert.equal(await reports(), original);
      assert.equal(await credits(), 1);
    };
    await restored();
    assert.equal(await read("!!$('.gw-return')"), false, 'a depot visit displayed a stale flight result');
    await tap('.gw-design a[href^="/sim/"]', true);
    await until(`!!$('.setup-panel') && s?.scenario === 'Watch · SAM Launcher vs Space'`);
    await victory('.dc-start', 'Space');
    await tap('.dc-debrief .db-main [data-back]');
    await restored();
    assert.ok(await read("$('.gw-return')?.textContent.includes('Passed')"));
    console.log('Depot and flight both returned to planet 2-42 with the unsaved Space counter and 105 W practice limit.');
    await read(`__structs.navigate('/watch/maker/air-10')`);
    await tap('.gw-yard a[href^="/watch/report"]', true);
    await until(`!!$('[data-k="gw-scan"]') && !$('.gw-design')`);
    await read('Object.assign(scoutWorld, { hidden: true, height: 451 })');
    await tap('[data-k="gw-scan"]', true);
    await until(`!!$('.gw-hulls')`);
    assert.equal(await read(`!!$('.gw-design h2')`), false, 'Stale design selected after concealment');
    assert.deepEqual(await read(`Array.from(document.querySelectorAll('.gw-hulls button'), el => el.dataset.k)`),
      ['gw-hull-5', 'gw-hull-7']);
    await tap('[data-k="gw-hull-5"]', true);
    await until(`!!$('.gw-compare')`);
    assert.deepEqual(await read(`Array.from(document.querySelectorAll('.gw-compare tbody tr:first-child td'), el => el.textContent)`), ['Air', 'Air']);
    console.log('Rechecked the saved planet blueprint and excluded cross-layer counters for the concealed flagship.');
  }
  assert.equal(await read('scoutWorld.writes'), 0);
  assert.deepEqual(b.problems, []);
} catch (e) {
  if (process.env.STUDIO_WATCH_SHOTS && b) writeFileSync(process.env.STUDIO_WATCH_SHOTS + '/flight-failure.jpg', await b.shot('jpeg',90));
  throw e;
} finally {
  await b?.close();
  await site.close();
}
