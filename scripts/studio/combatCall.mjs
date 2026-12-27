/** An offline handoff from the archive to a second browser. The participants
 * of a real, recorded interception are in the local fixture. No writes. */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep, PAD_STUB, padPress } from './cdp.mjs';

if (process.env.STUDIO_CALL_SHOTS) mkdirSync(process.env.STUDIO_CALL_SHOTS, { recursive: true });

const tx = JSON.parse(readFileSync(new URL('../fixtures/attack-tx.json', import.meta.url), 'utf8'));
const event = tx.events.find(e => e.type === 'structs.structs.EventAttack');
tx.txhash = 'C1'.repeat(32);
tx.events = [event, event];
function offline(record) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } });
  window.WebSocket = class extends EventTarget { close() {} };
  const local = window.fetch.bind(window);
  window.writes = 0;
  window.fetch = (req, init) => {
    const url = new URL(req.url || req, location.href);
    if (url.origin === location.origin) return local(req, init);
    if ((init?.method || req.method || 'GET') !== 'GET') window.writes++;
    if (url.pathname.endsWith('/txs/' + record.txhash)) return Promise.resolve(Response.json({ tx_response: record }));
    if (url.pathname.endsWith('/txs')) return Promise.resolve(Response.json({ tx_responses: [record], total: '1' }));
    if (url.pathname.endsWith('/structs/guild')) return Promise.resolve(Response.json({ Guild: [] }));
    return Promise.reject(new TypeError('Fixture only'));
  };
}

const site = await serveSite();
async function check(view, link) {
  const b = await openBrowser(view, { siteBase: site.base, reducedMotion: view.mobile, init: (view.pad ? PAD_STUB : '') + ';(' + offline + ')(' + JSON.stringify(tx) + ');',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  try {
    const read = expr => b.evaluate('(() => { const $=s=>document.querySelector(s), c=window.__structs?.screens().combat;return (' + expr + '); })()');
    const wait = async expr => {
      for (const end = Date.now() + 25000; Date.now() < end; await sleep(70)) if (await read(expr)) return;
      throw Error(expr + ' waiting on ' + await read('document.body.innerText.slice(0,600)') + '\n' + b.problems.join('\n'));
    };
    const tap = async key => {
      const id = "'.cc-" + key + "'";
      await wait('$(' + id + ')?.offsetWidth && !$(' + id + ').disabled');
      const pt = await read('(() => { const e=$(' + id + '),q=e.getBoundingClientRect(),x=q.left+q.width/2,y=q.top+q.height/2;return e.contains(document.elementFromPoint(x,y)) && q.width>=44 && q.height>=44 && {x,y}; })()');
      assert.ok(pt, key + ' is too small or unreachable');
      if (view.mobile) {
        await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
        await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, ...pt, button: 'left', clickCount: 1 });
    };
    const shoot = async label => {
      const overflow = await read("Array.from(document.querySelectorAll('.cc-tray,.cc-head,.cc-actions,.combat-bar')).filter(e=>e.offsetWidth&&(e.scrollWidth>e.clientWidth+1 || e.getBoundingClientRect().right>innerWidth+1 || e.getBoundingClientRect().left<-1)).map(e=>e.className)");
      assert.deepEqual(overflow, [], label + ' horizontal overflow');
      if (process.env.STUDIO_CALL_SHOTS)
        writeFileSync(process.env.STUDIO_CALL_SHOTS + '/' + label + '-' + view.w + '.jpg', await b.shot('jpeg', 90));
    };
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    await b.send('Page.navigate', { url: link || site.base + '/combat' });
    await wait("!$('#boot') && !!c?.boardReady");
    if (!link) {
      await shoot('archive');
      await tap('open');
      await wait("c.moment?.index === 1 && c.boardReady");
      await tap('prev');
      await wait("c.moment?.index === 0 && c.boardReady");
      await tap('next');
    }
    await wait("c.moment?.phase === 'aim' && c.boardReady && location.pathname.endsWith('/call/1')");
    await sleep(550);
    assert.equal(await read('c.view.units.size'), 2);
    assert.equal(await read('c.view.tethers.size'), 0);
    assert.equal(await read("$('.combat-detail').offsetWidth + $('.combat-list').offsetWidth"), 0);
    await shoot('aim');
    if (view.pad) {
      const press = key => padPress(b, key);
      await wait("document.activeElement === $('.cc-Target')");
      await press('RIGHT');
      assert.deepEqual(await read("[document.activeElement.dataset.call, c.moment.rows[c.moment.index].evt]"), ['Guard', 1]);
      await press('A');
      await wait("c.moment.phase === 'play' && c.boardReady");
      await press('START');
      await wait('c.view.paused');
      await press('START');
      await wait("c.moment.phase === 'report'");
      assert.match(await read("$('.cc-tray').innerText"), /Correct · Guard/i);
      await press('B');
      await wait("!c.moment && c.boardReady");
      await b.send('Page.navigate', { url: site.base + '/turn' });
      await wait("!$('#boot') && window.__structs?.screens().turn?.stage?.ready");
      await sleep(600);
      await press('DOWN');
      await press('RIGHT');
      assert.equal(await read("document.activeElement.dataset.order"), '1');
      await press('A');
      await wait("document.activeElement === $('.tp-commit')");
      await press('A');
      await wait("!!$('.tp-pause')");
      await press('B');
      await wait("!!$('.tp-ours')");
      assert.ok(await read('window.__structs.screens().turn.attempt.success'));
      assert.deepEqual(b.problems, []);
      console.log(view.w, '· gamepad prediction, pause, return and playable guard order passed');
      return;
    }
    await tap('Guard');
    await tap('pause');
    await wait('c.view.paused');
    await tap('rate');
    await wait('!c.moment.slow');
    await tap('pause');
    await wait("c.moment?.phase === 'report'");
    assert.match(await read("$('.cc-tray').innerText"), /Correct · Guard/i);
    assert.match(await read("$('.cc-tray').innerText"), /High Altitude Interceptor/);
    await shoot('report');
    await tap('copy');
    await wait('!!window.copied');
    const copied = await read('window.copied');
    assert.equal(copied, site.base + '/combat/' + tx.txhash + '/call/1');
    await tap('replay');
    await wait("c.moment?.phase === 'play'");
    await tap('exit');
    await wait("!c.moment && c.boardReady && location.pathname.endsWith('/event/1')");
    await shoot('archive-return');
    await tap('open');
    await wait("c.moment?.phase === 'aim' && c.boardReady");
    await tap('Neither');
    await wait("c.moment?.phase === 'report'");
    assert.match(await read("$('.cc-tray').innerText"), /You chose Neither · Guard/i);
    await tap('guild');
    await wait("!!$('.cp-dock.open')");
    assert.equal(await read('window.writes + window.__structs.txq.jobs.length'), 0);
    assert.deepEqual(b.problems, []);
    console.log(view.w, '· prediction, pause, speed, reveal, copy, replay, archive and draft passed');
    return copied;
  } finally { await b.close(); }
}
try {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(site.base).hostname));
  const link = await check({ w:1440, h:900 });
  await check({ w:640, h:480, pad:true }, link);
  await check({ w:390, h:844, mobile:true }, link);
  await check({ w:320, h:568, mobile:true }, link);
  await check({ w:844, h:390, mobile:true }, link);
} finally { await site.close(); }
