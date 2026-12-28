/* Offline, fresh-profile touch journey. Run with node scripts/studio/sortie.mjs.
 * CDP taps real, hit-tested controls. The simulator is read only, including its clock. */
import assert from 'node:assert/strict';
import { openBrowser, serveSite, sleep } from './cdp.mjs';

const site = await serveSite();
let b;
try {
  const phone = { w: 390, h: 844, mobile: true };
  b = await openBrowser(phone, { siteBase: site.base });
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
    throw new Error('Timed out waiting for ' + expr + '\n' + await read('document.body.innerText.slice(0, 500)'));
  };
  const centre = sel => `(() => {
    const el = $(${JSON.stringify(sel)});
    if (!el || el.disabled) return null;
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    return el.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
  })()`;
  const tap = async sel => {
    const pt = await until(centre(sel), 8000);
    await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
    await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const rotate = async (width, height) => {
    await b.send('Emulation.setDeviceMetricsOverride', { width, height, mobile: true, deviceScaleFactor: 2 });
    await until(`innerWidth === ${width} && innerHeight === ${height}`);
    await read('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  };

  await b.send('Page.navigate', { url: site.base + '/galaxy' });
  const daily = await until(`!$('#boot') && $('.title-events .title-event strong')?.textContent`);
  await tap('.title-events .title-event');
  await until(`location.pathname.endsWith('/sim/daily') && $('.setup-panel .daily.active') && s?.daily`);
  assert.equal(await read('s.daily.name'), daily);
  assert.equal(await read(`!!$('.formations')`), false, 'the daily must keep its fixed fleets');
  await tap('[aria-label="Leave the daily"]');
  await until(`!s.daily && location.pathname.endsWith('/sim') && $('.setup-panel .dc-start') && $('.formations')`);
  console.log('Daily opened and closed', daily);

  // Use the small training engagement so the formation numbers are comparable on every UTC day.
  await tap('[data-k="size:easy"]');
  const formation = async (name, attackers, guards) => {
    await until(`$('.formation.active[aria-pressed=true]')?.dataset.k === 'fleet:${name}' && s.view.units.size === 14`);
    const stats = await read(`Array.from(document.querySelectorAll('.fleet-stat'), el => parseInt(el.innerText, 10))`);
    assert.deepEqual(stats, [attackers, guards], name + ' coverage');
    assert.deepEqual(await read(`Array.from(document.querySelectorAll('.dc-versus b'), el => Number(el.innerText))`), [9, 5]);
    console.log(name, attackers, 'in range,', guards, 'guards');
    return read(`({ seed: s.seed, enemy: s.draft.filter(u => u.side === 'computer') })`);
  };
  const base = await formation('Line', 6, 0);
  for (const [name, attackers, guards] of [['Strike', 9, 0], ['Escort', 6, 3]]) {
    await tap(`[data-k="fleet:${name}"]`);
    assert.deepEqual(await formation(name, attackers, guards), base, 'formation changed the opponent or seed');
  }

  // A roll can repeat all four enemy slots or a named formation by chance. Find a
  // custom roll with a changed opponent, then recover that exact draft after a swap.
  let shuffled;
  for (let roll = 0; roll < 5 && !shuffled; roll++) {
    const seed = await read('s.seed');
    await tap('[aria-label="New fleets"]');
    await until(`s.seed !== ${JSON.stringify(seed)} && $('.formation.active')`);
    const draft = await read('s.draft');
    assert.deepEqual(['player', 'computer'].map(side => draft.filter(u => u.side === side).length), [9, 5]);
    const changed = base.enemy.some(u => draft.find(v => v.id === u.id)?.type !== u.type);
    if (changed && await read(`$('.formation.active').dataset.k === 'fleet:Custom'`)) shuffled = draft;
  }
  assert.ok(shuffled, 'shuffle never changed both fleets');
  await tap('[data-k="fleet:Strike"]');
  await formation('Strike', 9, 0);
  await tap('[data-k="fleet:Custom"]');
  await until(`$('.formation.active')?.dataset.k === 'fleet:Custom'`);
  assert.deepEqual(await read('s.draft'), shuffled, 'custom fleet lost during comparison');
  await tap('[data-k="daily"]');
  await until(`location.pathname.endsWith('/sim/daily') && s.daily`);
  await tap('[aria-label="Leave the daily"]');
  await until(`location.pathname.endsWith('/sim') && !s.daily`);
  assert.deepEqual(await read('s.draft'), shuffled, 'daily replaced the training draft');
  // Restore both original fleets before testing the first battle.
  await tap('[data-k="size:easy"]');
  await tap('[data-k="fleet:Line"]');
  await formation('Line', 6, 0);

  const weapon = '.action-bar .weapon.a-first:not(:disabled)', fire = '.tooltip.on .tip-fire';
  await tap('.dc-start');
  await until(`s.phase === 'battle' && $('.coach.k-arm')`, 60000);
  await tap(weapon);
  const target = await until(`$('.coach.k-aim') && $('.tooltip.on .predict') && s.touchArmed?.target`);
  for (const [w, h] of [[phone.h, phone.w], [phone.w, phone.h]]) {
    await rotate(w, h);
    await until(centre(fire));
    assert.equal(await read('s.touchArmed?.target'), target, 'rotation lost the chosen target');
    assert.ok(await read(centre(weapon)), 'forecast covers the weapon');
  }
  await tap(fire);
  await until(`s.session.stats['1-1'].attacks > 0`);
  console.log('First shot landed after rotation');

  // Tap the recommended weapon and its forecast, waiting for charge or an order to land.
  // A waiting Guard lesson can be dismissed like any other coach prompt.
  for (const end = Date.now() + 90000; Date.now() < end; await sleep(200)) {
    const action = await read(`s.session.finished ? 'done' : $('.coach.k-guard') ? 'guard' :
      s.held || s.session.pending ? null : $('.tooltip.on .tip-fire') ? 'fire' : 'aim'`);
    if (action === 'done') break;
    if (action) await tap(action === 'guard' ? '.coach.k-guard .coach-ok' : action === 'fire' ? fire : weapon);
  }
  await until(`s.phase === 'debrief' && $('.dc-debrief .db-call')`);
  assert.equal(await read('s.session.finished?.winner'), 'you');
  assert.match(await read(`$('.db-call').textContent`), /Victory/i);
  const turns = await read('s.session.finished.height - s.session.startHeight');
  assert.equal(await read(`Number(localStorage.getItem('structs.training.easy.easy'))`), turns);
  assert.ok(await read(`!!$('.db-pace.record')`), 'first victory missing personal best');
  await until(centre('.db-main .db-go'));
  await rotate(phone.h, phone.w);
  await until(centre('.db-main .db-go'));
  assert.ok(await read(`$('.dc-debrief').scrollWidth <= $('.dc-debrief').clientWidth`), 'landscape results overflow');
  assert.deepEqual(b.problems, []);
  console.log('Victory and training record in', turns, 'turns');
} finally {
  await b?.close();
  await site.close();
}
