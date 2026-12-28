/* Stress the shared notification host on a short phone. Use a real scan
 * for the award and controlled, long-lived notices to test simultaneous
 * delivery without racing the game's short-lived action buttons. */
import assert from 'node:assert/strict';
import { openBrowser, PAD_STUB, padPress, serveSite, sleep } from './cdp.mjs';
import { scoutFixture } from './watchScout.mjs';

Object.assign(process.env, { VITE_GRASS_URL: 'off', VITE_LCD_URL: 'https://fixture.invalid',
  VITE_RPC_URL: 'https://fixture.invalid', VITE_RPC_WS_URL: 'wss://fixture.invalid/websocket' });
function offline() {
  const local = window.fetch.bind(window);
  window.fetch = (r, o) => new URL(r.url || r, location.href).origin === location.origin
    ? local(r, o) : Promise.resolve(Response.json({ Guild: [{ id: '0-5' }], tx_responses: [], total: '0' }));
  window.WebSocket = class extends EventTarget {
    static OPEN = 1;
    readyState = 0;
    close() { this.readyState = 3; }
  };
}
function notices() {
  const box = window.noticeBox = document.querySelector('.toasts') || document.body.appendChild(document.createElement('div'));
  box.className = 'toasts';
  const banner = document.createElement('div');
  banner.className = 'banner reward player';
  banner.innerHTML = '<div class="small">PROMOTED</div><div class="big">ENSIGN</div>';
  document.body.append(banner);
  for (let i = 0; i < 3; i++) {
    const copy = document.createElement('div');
    copy.className = 'toast player';
    copy.textContent = 'Report link copied';
    box.append(copy);
  }
  for (const kind of ['player', 'warn']) {
    const el = document.createElement('div');
    el.className = 'toast has-action ' + kind;
    el.textContent = kind === 'warn' ? 'Power overload · Grid offline. Load exceeds capacity.' : 'Training complete · +30 XP';
    const action = document.createElement('button');
    action.className = 'toast-act';
    action.dataset.notice = kind;
    action.textContent = 'GO';
    action.onclick = () => { window.clicked = kind; };
    el.append(action);
    box.append(el);
  }
}
const site = await serveSite();
try {
  const b = await openBrowser({ w: 320, h: 480, mobile: true }, { siteBase: site.base,
    init: PAD_STUB + ';(' + offline + ')();(' + scoutFixture + ')();',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate('(() => {const $=s=>document.querySelector(s), e=document.activeElement; return (' + expr + ')})()');
  const wait = async (expr, timeout = 12000) => {
    for (const end = Date.now() + timeout; Date.now() < end; await sleep(50)) if (await read(expr)) return;
    throw Error('Waiting for ' + expr + ' on ' + await read('location.pathname'));
  };
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    await b.send('Page.navigate', { url: site.base + '/watch/scout/2-42' });
    await wait("!$('#boot') && !!$('.gw-lookup input')", 30000);
    await read("$('.gw-lookup details').open=true");
    for (let i = 0; i < 16 && !await read("e.matches('.gw-lookup input')"); i++) {
      for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    }
    await wait("e.matches('.gw-lookup input')");
    await b.evaluate('(' + notices + ')()');
    await wait("!!$('.gw-notices .warn') && $('.gw-notices .banner').innerText.includes('ENSIGN')");
    assert.equal(await read("noticeBox.innerText.match(/Report link copied[^\\n]*/g)?.join()"), 'Report link copied ×3');
    await wait("e.matches('.gw-lookup input') && e.getBoundingClientRect().bottom <= $('.gw-notices').getBoundingClientRect().top + 1");
    await read("$('[data-k=gw-scan]').click()");
    await wait("$('.gw-award')?.innerText.includes('+40 XP')");
    assert.ok(await read("$('.gw').getBoundingClientRect().bottom <= $('.gw-notices').getBoundingClientRect().top + 1"));
    assert.ok(await read("$('.gw-notices').scrollWidth <= $('.gw-notices').clientWidth"));
    const point = await read("(() => {const r=$('[data-notice=warn]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
    await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait("window.clicked === 'warn'");
    await read("void __structs.navigate('/watch')");
    await wait("!!$('.gw-post') && $('.gw-notices').contains(noticeBox)");
    await b.evaluate("window.dispatchEvent(new Event('gamepadconnected'))");
    for (let i = 0; i < 20 && !await read("e.matches('[data-notice=player]')"); i++) await padPress(b, 'R');
    await wait("e.matches('[data-notice=player]')");
    await padPress(b, 'A');
    await wait("window.clicked === 'player'");
    await read("void __structs.navigate('/academy')");
    await wait("!!$('.screen.academy') && noticeBox.parentElement === document.body");
    assert.equal(await read('scoutWorld.writes + __structs.txq.jobs.length'), 0);
    assert.deepEqual(b.problems, []);
    console.log('Watch notices · keyboard focus, warning touch, pad action and host cleanup passed');
  } finally { await b.close(); }
} finally { await site.close(); }
