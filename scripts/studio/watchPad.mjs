/* node scripts/studio/watchPad.mjs
 * A fresh profile per input and layout. No injected clicks, focus, scrolling
 * or route changes. The 200% case uses the reflow of a 640×800 window at
 * double zoom (half the CSS viewport, twice the pixel density). */
import assert from 'node:assert/strict';
import { openBrowser, PAD_STUB, padPress, serveSite, sleep } from './cdp.mjs';
import { scoutFixture } from './watchScout.mjs';

Object.assign(process.env, { VITE_GRASS_URL: 'off', VITE_LCD_URL: 'https://fixture.invalid',
  VITE_RPC_URL: 'https://fixture.invalid', VITE_RPC_WS_URL: 'wss://fixture.invalid/websocket' });

function offline() {
  window.WebSocket = class extends EventTarget {
    static OPEN = 1;
    readyState = 0;
    close() { this.readyState = 3; }
    send() { window.scoutWorld.writes++; throw Error('Unexpected socket write'); }
  };
  const local = window.fetch.bind(window);
  window.fetch = async (request, init) => {
    const url = new URL(request.url || request, location.href);
    if (url.origin === location.origin) return local(request, init);
    if (url.pathname.endsWith('/structs/fleet-depot/12-5')) {
      const types = Array.from({ length: 12 }, (_, i) => String(i + 2));
      return Response.json({ view: {
        depot: { id: '12-5', substationId: '4-5', listings: types.map(typeId =>
          ({ typeId, bid: '1', ask: '2', stock: '3', maximum: '4' })) },
        guildId: '0-5', denom: 'uguild.0-5', vaultAddress: 'structs1pad', height: '820',
        supply: '10', draw: '5', fills: types.map(typeId => ({ typeId, bidQuantity: '1', askQuantity: '3' })),
      } });
    }
    if (url.pathname.endsWith('/structs/guild')) return Response.json({ Guild: [{ id: '0-5' }] });
    if (url.pathname.includes('/txs')) return Response.json({ tx_responses: [], total: '0' });
    return Response.json({});
  };
}

async function check(base, view, pad) {
  const b = await openBrowser(view, { siteBase: base,
    init: (pad ? PAD_STUB : '') + ';(' + offline + ')();(' + scoutFixture + ')();',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate('(() => { const e=document.activeElement, $=s=>document.querySelector(s); return (' + expr + '); })()');
  const wait = async (expr, timeout = 12000) => {
    for (const end = Date.now() + timeout; Date.now() < end; await sleep(60)) if (await read(expr)) return;
    throw Error('Waiting for ' + expr + ' on ' + await read('location.pathname + " · " + e.outerHTML.slice(0,170)'));
  };
  const press = async key => {
    if (pad) return padPress(b, key);
    for (const type of ['keyDown', 'keyUp']) {
      await b.send('Input.dispatchKeyEvent', { type, key, code: key,
        windowsVirtualKeyCode: { Tab: 9, Enter: 13, Escape: 27, ArrowLeft: 37, ArrowRight: 39 }[key],
        text: key === 'Enter' && type === 'keyDown' ? '\r' : undefined });
    }
  };
  const activate = () => press(pad ? 'A' : 'Enter');
  const back = () => press(pad ? 'B' : 'Escape');
  const focused = async selector => {
    await wait('e.matches(' + JSON.stringify(selector) + ')');
    await wait(`(() => {
      const r = e.getBoundingClientRect();
      return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        && parseFloat(getComputedStyle(e).outlineWidth) >= 1;
    })()`);
    assert.equal(await read("$('.gw').scrollWidth <= $('.gw').clientWidth + 1"), true, 'horizontal overflow at ' + selector);
  };
  const stepTo = async selector => {
    const match = 'e.matches(' + JSON.stringify(selector) + ')';
    for (let i = 0; i < 24 && !await read(match); i++) await press(pad ? 'R' : 'Tab');
    await focused(selector);
  };
  const maker = async () => {
    await wait("!!$('.gw-post.maker')");
    if (pad) {
      if (await read('e === document.body')) await press('DOWN');
      await focused('.gw-nav a[aria-current]');
      await press('DOWN');
      await focused('.gw-chart');
      await press('DOWN');
      await focused('.gw-post.scout');
      await press(view.w < 760 ? 'DOWN' : 'RIGHT');
      await focused('.gw-post.maker');
    } else await stepTo('.gw-post.maker');
    await activate();
    await wait("!!$('.gw-body.maker .gw-hulls button')");
  };

  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    await b.send('Page.navigate', { url: base + '/watch' });
    await wait("!$('#boot') && !!$('.gw-post') && $('.gw-hero img').complete", 30000);
    if (pad) await b.evaluate("window.dispatchEvent(new Event('gamepadconnected'))");
    await b.evaluate('document.fonts.ready.then(() => true)');
    await maker();
    await stepTo('[data-k=gw-layer-space]');
    if (pad) {
      await press('L');
      await focused('.gw-banner a[href$="/patrol"]');
      await press('R');
      await focused('[data-k=gw-layer-space]');
    }
    await activate();
    await wait("!!$('[data-k=gw-layer-space][aria-pressed=true]')");
    await stepTo('.gw-power summary');
    await activate();
    await stepTo('.gw-power input');
    await press(pad ? 'RIGHT' : 'ArrowRight');
    await wait("e.matches('.gw-power input') && e.value === '105' && $('.gw-power summary').textContent.includes('105 W')");
    await stepTo('.gw-hulls button');
    await activate();
    const first = await read("$('.gw-design h2')?.textContent");
    await stepTo('[data-k=gw-compare-use]');
    const alternative = await read("e.textContent.slice(4)");
    assert.notEqual(alternative,first);
    await activate();
    await wait("$('.gw-design h2')?.textContent===" + JSON.stringify(alternative));
    assert.equal(await read("$('[data-k=gw-compare-use]')?.textContent"),'Use ' + first);
    await stepTo('.gw-design a[href^="/sim/"]');
    await stepTo('.gw-supply summary');
    await activate();
    await stepTo('[data-k=gw-depot-id]');
    await stepTo('[data-k=gw-supply]');
    await activate();
    await wait("$('.gw-supply-result')?.textContent.includes('#820')");
    await stepTo('[data-k=gw-listing]');
    await stepTo('.gw-supply [data-k^=gw-source-]');
    const spare = await read("e.dataset.k.slice(10)");
    await activate();
    await wait("!!$('[aria-pressed=true][data-k=gw-hull-" + spare + "]')");
    await wait("$('.gw-supply-result')?.textContent.includes('#820')");
    await wait(`(() => {
      const r = e.getBoundingClientRect();
      return e.matches('.gw-design h2') && e.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2));
    })()`);
    console.log('Selected an in-range replacement from supply using only ' + (pad ? 'controller' : 'keyboard'));
    await back();
    await maker();
    if (pad) {
      await press('RIGHT');
      await focused('.gw-banner a[href$="/drill"]');
    } else await stepTo('.gw-banner a[href$="/drill"]');
    await activate();
    await wait("!!$('.wd-choice')");
    if (pad) {
      await press('DOWN');
      await focused('.wd-choice');
    } else await stepTo('.wd-choice');
    // From the mode link, Down may land on any card. Always start with a miss.
    if (pad && await read("e.matches('[data-k=watch-drill-maker-air-cover-1]')")) await press('LEFT');
    await activate();
    await wait("!!$('.wd-footer.retry')");
    if (await read("e.matches('[data-k=watch-drill-maker-air-cover-0]')")) await press(pad ? 'RIGHT' : 'ArrowRight');
    await focused('[data-k=watch-drill-maker-air-cover-1]');
    await activate();
    await focused('[data-k=drill-next]');
    await activate();
    await focused('[data-k=watch-drill-maker-orbital-feint-0]');
    await back();
    await wait("!!$('.gw-body.maker .gw-hulls')");
    await stepTo('.gw-banner a[href$="/patrol"]');
    await activate();
    await wait("!!$('[data-k=patrol-archive]')");
    await stepTo('[data-k=patrol-archive]');
    await activate();
    await wait("$('.wd-archive')?.open && !!$('.wd-archive a')");
    await press(pad ? 'R' : 'Tab');
    await focused('.wd-archive a:first-child');
    const yesterday = await read('e.getAttribute("href")');
    await activate();
    await wait("!!$('.wd-route a[aria-current]') && location.pathname.endsWith('" + yesterday + "')");
    await stepTo('.wd-route a:last-child');
    await activate();
    await wait("!!$('.gw-body.captain .wd-route a[aria-current]') && !!$('[data-k=patrol-captain-0]')");
    assert.equal(await read('localStorage.getItem("xyz.watch.relay.v1")'), null, 'Visiting a case awarded a stamp');
    await back();
    await wait("!!$('.gw-body.captain .gw-lookup')");
    await back();
    await wait("!!$('.gw-post.maker')");
    console.log('Opened yesterday’s assignment and passed between stations without granting a stamp.');
    // The real Watch subscribers receive a log entry per station. A closed
    // briefing cannot strand a controller on a folded action.
    await read(`(() => {
      const { store } = __structs, playerId='1-73';
      store.players.set(playerId, {id:playerId, name:'Sol', guildId:'0-5'});
      ['explore','mine','attack','raid'].forEach((kind,i) => {
        for (const receive of store.feedL) receive({ kind, playerId, height:300+i,
          planetId:'2-73', at:Date.now()-5000+i*500, tone:'hint', text:'' });
      });
      const other = '1-74';
      store.players.set(other, {id:other, name:'Sol', guildId:'0-5'});
      for (const receive of store.feedL) receive({ kind:'explore', playerId:other, height:290,
        planetId:'2-73', at:Date.now()-18000, tone:'hint', text:'' });
    })()`);
    await wait("!!$('.gw-recap:not([hidden]) summary')");
    await stepTo('[data-k=gw-brief]');
    await activate();
    await wait("$('.gw-recap').open && !!$('[data-k=gw-brief-captain]')");
    for (const job of ['scout','maker','captain']) {
      await stepTo('[data-k=gw-brief-' + job + ']');
      await activate();
      await wait("e.getAttribute('aria-pressed')==='true' && !!$('.gw-briefing." + job + " .gw-face')");
    }
    await stepTo('[data-k=gw-brief-earlier]');
    await wait("$('.gw-briefing .gw-face').textContent.includes('#303')");
    await press(pad ? 'LEFT' : 'ArrowLeft');
    await wait("$('.gw-briefing .gw-face').textContent.includes('#302')");
    await focused('[data-k=gw-brief-earlier]');
    await press(pad ? 'RIGHT' : 'ArrowRight');
    await wait("$('.gw-briefing .gw-face').textContent.includes('#303')");
    await focused('[data-k=gw-brief-later]');
    await stepTo('.gw-related button');
    await activate();
    await focused('[data-k=gw-brief-scout]');
    await wait("$('.gw-briefing .gw-face').textContent.includes('#290')");
    await stepTo('.gw-related button');
    await activate();
    await focused('[data-k=gw-brief-captain]');
    await wait("$('.gw-briefing .gw-face').textContent.includes('#303')");
    await stepTo('[data-k=gw-brief-source]');
    await back();
    await wait("!!$('.gw-recap') && !$('.gw-recap').open && !$('.gw-briefing')");
    await focused('[data-k=gw-brief]');
    console.log('Crew briefing · all roles and dismissal returned keyboard or pad focus without leaving the bridge.');
    assert.equal(await read('scoutWorld.writes'), 0);
    assert.equal(await read('__structs.txq.jobs.length'), 0);
    assert.deepEqual(b.problems, []);
    console.log('Watch', pad ? 'gamepad' : 'keyboard', view.w + '×' + view.h, '· station, power slider, compare, swap, retry, next and return passed');
  } finally { await b.close(); }
}

const site = await serveSite();
try {
  for (const view of [{ w: 1440, h: 900 }, { w: 320, h: 400, dpr: 2 }]) {
    for (const pad of [true, false]) await check(site.base, view, pad);
  }
} finally { await site.close(); }
