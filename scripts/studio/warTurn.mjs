/** node --import tsx scripts/studio/warTurn.mjs
 * A crew's winning order must stay hidden and never earn the recipient a
 * win. Inspect each local handoff before the War Table composer opens. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { answerPath, playInvite } from '../../src/game/warTurn.ts';
import { openTurn, playTurn, turnFromReplay } from '../../src/sim/turning.ts';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline } from './landfall.mjs';

const shots = process.env.STUDIO_TURN_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const site = await serveSite();
const drill = openTurn('intercept');
const crew = { op: 'test-op', entry: 'test-branch', author: 'Cygni · 翼, 17' };
const mark = 'xyz.turning.drills.1';
function inspectDraft() {
  const initial = location.href;
  window.addEventListener('structs:navigate', e => {
    if (e.detail.startsWith('/war')) {
      window.handoff = e.detail;
      e.stopImmediatePropagation();
      history.replaceState(null, '', initial);
    }
  }, true);
}

async function run(view, t) {
  const { code } = t;
  const outcomes = t.choices.map(c => playTurn(t, c.msg));
  const choice = outcomes.findIndex(x => x.success), mine = outcomes.findIndex(x => !x.success);
  const invite = playInvite({ ...crew, code, choice });
  const b = await openBrowser(view, { siteBase: site.base, init: '(' + offline + ')();(' + inspectDraft + ')();',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate('(() => {const $=s=>document.querySelector(s),api=window.__structs,t=api?.screens().turn;return (' + expr + ');})()');
  const wait = async expr => {
    for (const end = Date.now() + 26000; Date.now() < end; await sleep(55)) {
      const value = await read(expr);
      if (value) return value;
    }
    throw Error(expr + '\n' + await read('document.body.innerText.slice(-670)') + '\n' + b.problems.slice(0, 5).join('\n'));
  };
  const tap = async selector => {
    const el = '$(' + JSON.stringify(selector) + ')';
    const pt = await wait('(() => {const e=' + el + ';if(!e||e.disabled)return;const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return e.contains(document.elementFromPoint(x,y)) && {x,y}})()');
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
      await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else for (const type of ['mousePressed', 'mouseReleased'])
      await b.send('Input.dispatchMouseEvent', { type, ...pt, button: 'left', clickCount: 1 });
  };
  const frame = async label => {
    await sleep(350);
    if (shots) writeFileSync(shots + '/crew-' + label + '-' + view.w + '.jpg', await b.shot('jpeg', 91));
    assert.deepEqual(await read(`Array.from(document.querySelectorAll('.tp-layout,.tp-crew,.tp-dock,.tp-layout button'))
      .filter(el => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1 ||
        el.matches('button') && (el.offsetHeight < 40 || el.offsetWidth < 40)).map(el=>el.className)`), [], label + ' ' + view.w);
  };
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*', 'ws://*'] });
    await b.send('Page.navigate', { url: site.base + invite });
    await wait("!$('#boot') && t?.stage?.ready && !t.busy && !!$('.tp-seal')");
    assert.equal(await read("$('.tp-crew bdi').textContent"), crew.author);
    assert.equal(await read("!t.peer && !$('.tp-peer,.tp-reply') && $('.tp-commit').disabled"), true);
    await frame('sealed');
    await tap('.tp-share');
    await tap('.tp-table');
    assert.equal(await wait('window.handoff'), answerPath({ code }));
    await tap('.tp-back');
    if (view.mobile) {
      await tap('[data-order="' + mine + '"]');
      await tap('.tp-commit');
    } else for (const key of [String(mine + 1), 'Enter']) {
      if (key === 'Enter') await wait("document.activeElement === $('.tp-commit') && !$('.tp-commit').disabled");
      for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', {
        type, key, code: key === 'Enter' ? key : 'Digit' + key, windowsVirtualKeyCode: key === 'Enter' ? 13 : key.charCodeAt(0),
        text: type === 'keyDown' ? key === 'Enter' ? '\r' : key : '',
      });
    }
    await wait('t.playing === "ours" && !t.busy && !t.peer');
    await tap('.tp-skip');
    await wait("!!$('.tp-peer')");
    await frame('paired');
    await tap('.tp-peer');
    await wait('t.playing === "peer" && !t.busy');
    await tap('.tp-skip');
    await wait("$('.tp-peer')?.getAttribute('aria-pressed') === 'true'");
    assert.equal(await read("$('.tp-ours b').textContent"), outcomes[mine].summary);
    assert.equal(await read("$('.tp-peer b').textContent"), outcomes[choice].summary);
    assert.equal(await read('localStorage.getItem("' + mark + '")'), null);
    await frame('replay');
    await tap('.tp-reply');
    assert.equal(await wait("window.handoff !== " + JSON.stringify(answerPath({ code })) + " && window.handoff"),
      answerPath({ ...crew, code, choice: mine }), 'reply carries our own order after watching the other one');
    await tap('.tp-retry');
    await wait("!t.busy && !t.peer && !t.attempt && !!$('.tp-commit') && !$('.tp-reply')");
    await tap('.tp-exit');
    assert.equal(await wait("window.handoff.startsWith('/war/') && window.handoff"), '/war/' + crew.op + '/' + crew.entry);
    assert.deepEqual(await read('[api.txq.jobs.length, api.wallet.accounts.length, api.empire.players.size]'), [0, 0, 0]);
    assert.deepEqual(b.problems, []);
    console.log(view.w, '· paired drill, replay, private marks and local handoffs passed');
  } finally { await b.close(); }
}

try {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(site.base).hostname));
  await run({ w: 1440, h: 900 }, drill);
  await run({ w: 320, h: 568, mobile: true }, turnFromReplay(drill.replay));
  await run({ w: 844, h: 390, mobile: true }, drill);
} finally { await site.close(); }
