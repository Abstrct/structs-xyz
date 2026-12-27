/** Play a simulator match through the normal touch controls. Follow the debrief
 * to a playable moment, scrub its original replay and hand off that exact turn
 * to a clean desktop profile. Run with node scripts/studio/turnReplay.mjs. */
import assert from 'node:assert/strict';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline } from './landfall.mjs';

const site = await serveSite();
const ready = "!$('#boot') && t?.stage?.ready && !t.busy && !!$('.turning[data-case=custom] .tp-commit')";
const situation = `[t.t.code, t.t.before.height, t.t.goal, t.t.choices.map(c => c.label),
  Object.values(t.t.before.structs).map(u => [u.id, u.ambit, u.health, u.protectedStructId])]`;

async function profile(view, url, run) {
  const b = await openBrowser(view, { siteBase: site.base,
    init: '(' + offline + ')();Object.defineProperty(navigator,"clipboard",{value:{writeText: async text => window.copied=text}});',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate(`(() => {
    const $ = el => document.querySelector(el), api = window.__structs, s = api?.screens().sim,
      t = api?.screens().turn, r = s?.replay;
    return (${expr});
  })()`);
  async function wait(expr, ms = 16000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(65)) {
      const result = await read(expr);
      if (result) return result;
    }
    throw Error('Waiting for ' + expr + '\n' + await read('document.body.innerText.slice(0,640)') + '\n' + b.problems.join('\n'));
  }
  async function press(sel) {
    const q = '$(' + JSON.stringify(sel) + ')';
    await wait(q + '?.offsetWidth && !' + q + '.disabled');
    await read(q + '.scrollIntoView({behavior:"instant", block:"nearest"})');
    const pt = await wait(`(() => {
      const el = ${q};
      if (!el || el.disabled) return false;
      const rect = el.getBoundingClientRect(), x = rect.left + rect.width/2, y = rect.top + rect.height/2;
      return el.contains(document.elementFromPoint(x, y)) && {x, y};
    })()`);
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
      await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      for (const type of ['mousePressed', 'mouseReleased'])
        await b.send('Input.dispatchMouseEvent', { type, ...pt, button: 'left', clickCount: 1 });
    }
  }
  async function scrub(key) {
    await read("$('.bs-scrub input').focus()");
    for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', {
      type, key, code: key, windowsVirtualKeyCode: { End: 35, Home: 36, ArrowRight: 39 }[key],
    });
  }
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*', 'ws://*'] });
    await b.send('Page.navigate', { url });
    const result = await run({ read, wait, press, scrub });
    assert.deepEqual(await read('[api.txq.jobs.length, api.wallet.accounts.length, api.empire.players.size]'), [0, 0, 0]);
    assert.deepEqual(b.problems, []);
    return result;
  } finally { await b.close(); }
}

try {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(site.base).hostname), 'Local preview only');
  const shared = await profile({ w: 390, h: 844, mobile: true }, site.base + '/sim', async ({ read, wait, press, scrub }) => {
    await wait("!$('#boot') && !!$('.dc-start') && s?.phase === 'setup'", 30000);
    await press('.dc-start');
    await wait("s.phase === 'battle' && !!$('.coach.k-arm')", 30000);
    for (const end = Date.now() + 90000; Date.now() < end; await sleep(160)) {
      const action = await read(`s.session.finished ? 'done' : $('.coach.k-guard') ? '.coach.k-guard .coach-ok' :
        s.held || s.session.pending ? null : $('.tooltip.on .tip-fire') ? '.tooltip.on .tip-fire' :
        $('.action-bar .weapon.a-first:not(:disabled)') ? '.action-bar .weapon.a-first:not(:disabled)' : null`);
      if (action === 'done') break;
      if (action) await press(action);
    }
    await wait("s.phase === 'debrief' && !!$('.dc-debrief .bs-turn')");
    const [rows, final, outcome] = await read('[s.session.executed, s.session.finished.height, s.session.finished.winner]');
    assert.equal(outcome, 'you');
    await press('.dc-debrief .bs-turn');
    await wait(ready);
    const original = await read('location.href');
    assert.match(original, /\/turn#play=T\d+\.R[\w-]+$/);
    assert.deepEqual(await read('t.t.replay.txs'), rows, 'The debrief must preserve the original order stream');
    const start = await read('t.t.replay.start');
    const frozen = await read(situation);
    const offset = frozen[1] + 1 - start;
    assert.ok(offset > 0 && start + offset <= final);
    assert.equal(await read('t.t.replay.winner || t.t.replay.title || null'), null);
    await press('[data-order="0"]');
    await press('.tp-commit');
    await wait("!!$('.tp-original') && !!$('.tp-full')");
    console.log('Training victory, generated challenge and one-order comparison passed on turn', offset);

    await press('.tp-full');
    await wait("location.hash.startsWith('#replay=R') && r?.ready && !!$('.bs-mark') && !!$('.bs-jump .bs-turn')");
    assert.deepEqual(await read('r.code.txs'), rows);
    await press('.bs-pause');
    await wait("s.view.paused && $('.bs-pause').title === 'Resume'");
    const paused = await read('r.chain.height');
    await sleep(1050);
    assert.equal(await read('r.chain.height'), paused);
    await press('.bs-pause');
    await wait('!s.view.paused && r.chain.height > ' + paused);
    await scrub('End');
    await wait("r.ready && r.done && $('.bs-pause').title === 'Restart replay'");
    assert.equal(await read('r.chain.height'), final, 'End stopped past the flagship loss');
    assert.equal(await read('r.i'), rows.length);
    await press('.bs-pause');
    await wait('r.ready && !r.done && !s.view.paused && r.chain.height === r.code.start');
    await wait('r.chain.height > r.code.start');
    await scrub('Home');
    await wait('r.ready && s.view.paused && r.chain.height === r.code.start && r.i === 0');
    await scrub('ArrowRight');
    await wait('r.ready && s.view.paused && r.chain.height === r.code.start + 1');
    assert.equal(await read('r.i'), rows.filter(row => row.height === start + 1).length);
    await scrub('Home');
    await wait("r.ready && r.chain.height === r.code.start && $('.bs-scrub input').value === '0'");
    await press('.bs-jump .bs-turn');
    await wait(ready);
    assert.equal(await read('location.href'), original);
    assert.deepEqual(await read(situation), frozen);
    assert.equal(await read("!!t.attempt || !$('.tp-commit').disabled || !!$('.bs-timeline')"), false);
    await press('.tp-share');
    await press('.tp-copy');
    const copied = await wait('window.copied');
    assert.equal(copied, original);
    console.log('Full replay, pause, resume, seek, restart and jump back to the frozen turn passed.');
    return { copied, frozen };
  });

  await profile({ w: 1440, h: 900 }, shared.copied, async ({ read, wait, press }) => {
    await wait(ready, 30000);
    assert.deepEqual(await read(situation), shared.frozen);
    assert.equal(await read("!!t.attempt || !$('.tp-commit').disabled || !!$('.tp-original')"), false);
    await press('[data-order="1"]');
    await press('.tp-commit');
    await wait("!!$('.tp-original') && !!$('.tp-ours')");
    await press('.tp-original');
    await wait("t.playing === 'original'");
    await wait("!!$('.tp-full')");
    assert.equal(await read("localStorage.getItem('structs.training.easy.easy')"), null);
    console.log('A second profile opened the copied turn, made a fresh choice and watched the original.');
  });
} finally { await site.close(); }
