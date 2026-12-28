/* Local WebGL regression check. Use STUDIO_GL=swiftshader to exercise the software path. */
import assert from 'node:assert/strict';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline } from './landfall.mjs';

const site = await serveSite();
let b;
try {
  b = await openBrowser({ w: 1440, h: 900, dpr: 2 }, { siteBase: site.base, init: '(' + offline + ')();' });
  // Nothing here needs a chain connection or a commander.
  await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
  await b.send('Page.navigate', { url: site.base + '/' });
  const until = async (expr) => {
    for (let end = Date.now() + 30000; Date.now() < end; await sleep(100)) {
      if (await b.evaluate(expr).catch(() => false)) return;
    }
    throw new Error('Timed out waiting for ' + expr);
  };
  const frame = async (label, maxPixels) => {
    const result = await b.evaluate(`(async () => {
      const e = window.__structs.engine;
      const png = await e.capture();
      return { ...e.stats, bytes: png?.size, error: e.renderer.getContext().getError() };
    })()`);
    assert.ok(result.bytes > 10000, label + ' produced a blank frame');
    assert.ok(result.width * result.height <= maxPixels, label + ' exceeded its pixel budget');
    assert.equal(result.error, 0, label + ' raised a WebGL error');
    console.log(label, result.width + '×' + result.height, result.calls, 'draws');
  };
  const helion = `location.pathname.endsWith('/helion') && !document.querySelector('#boot') && !!document.querySelector('.helion-mode .screen.helion .hl-galaxy')`;
  const menu = `location.pathname.endsWith('/galaxy') && !!document.querySelector('.dc-title.menu .title-helion')`;
  await until(helion);
  assert.equal(await b.evaluate(`!!document.querySelector('.guide-card, .modal-back') || !!document.querySelector('.topbar').getClientRects().length`), false, 'guest story covered by console UI');
  await frame('Guest arrival on Helion', 2_500_000);
  await b.evaluate("document.querySelector('.hl-foot .hl-galaxy').click()");
  await until(menu);
  await b.evaluate('history.back()');
  await until(helion);
  await b.evaluate('history.forward()');
  await until(menu);
  await b.evaluate("document.querySelector('.title-helion').click()");
  await until(helion);
  // A direct map link must still serve the illustrated title, even for a guest.
  await b.send('Page.navigate', { url: site.base + '/galaxy' });
  await until('window.__structs?.screens().galaxy?.occluded && !document.querySelector("#boot")');
  await frame('Covered title capture', 2_500_000);
  const count = 'window.__structs.engine.renderer.info.render.frame';
  const first = await b.evaluate(count);
  await sleep(350);
  assert.equal(await b.evaluate(count), first, 'covered scene is still drawing');
  await b.evaluate("window.__structs.navigate('/sim')");
  await until("!!document.querySelector('.setup-panel .dc-start')");
  await b.evaluate("document.querySelector('.setup-panel .dc-start').click()");
  await until("window.__structs.screens().sim.phase === 'battle'");
  await frame('Desktop battle', 2_500_000);
  await b.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 3 });
  await until("innerWidth === 390 && matchMedia('(pointer: coarse)').matches");
  await frame('Phone battle', 1_000_000);
  for (const [quality, limit] of [['high', 1_600_000], ['low', 390 * 844], ['auto', 1_000_000]]) {
    await b.evaluate("window.__structs.engine.setQuality('" + quality + "')");
    await frame(quality, limit);
  }
  // The first navigation after a loss exercises disposal of pre-loss battle resources.
  await b.evaluate(`new Promise((resolve, reject) => {
    const { canvas, renderer } = window.__structs.engine;
    const ext = renderer.getContext().getExtension('WEBGL_lose_context');
    if (!ext) return reject(new Error('Context loss simulation unavailable'));
    canvas.addEventListener('webglcontextlost', () => setTimeout(() => ext.restoreContext(), 100), { once: true });
    canvas.addEventListener('webglcontextrestored', () => resolve(true), { once: true });
    ext.loseContext();
  })`);
  await frame('Restored battle', 1_000_000);
  await b.evaluate("window.__structs.navigate('/academy')");
  await until("!!document.querySelector('.screen.academy')");
  await frame('After navigation', 1_000_000);
  await b.evaluate("window.__structs.engine.setLook('dc')");
  await frame('Dreamcast picture', 222 * 480);
  assert.deepEqual(b.problems, []);
} finally {
  await b?.close();
  await site.close();
}
