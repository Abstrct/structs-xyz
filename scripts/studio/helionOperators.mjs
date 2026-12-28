/** Two specialist round trips from a quiet bridge. Local reads only. No chat,
 * signing keys or registered helpers. Only the pause preference is written. */
import assert from 'node:assert/strict';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
import { offline, setup, types } from './landfall.mjs';
import { installTactics } from './bridgeFixture.mjs';

function install() {
  const { wallet, empire, txq, navigate } = window.__structs;
  const f = window.fixture, { p } = f;
  if (!txq.paused || p.address !== 'fixture') throw Error('Fixture commander required');
  f.home(false);
  const guild = { id: p.guildId, owner: p.playerId, entryRank: '10', entrySubstationId: '4-5',
    joinInfusionMinimumBypassByRequest: 'permissioned' };
  const request = { playerId: '1-620', guildId: p.guildId, joinType: 'request', registrationStatus: 'proposed', proposer: '1-620' };
  f.permissions = '512';
  const read = window.fetch;
  window.fetch = async (r, options = {}) => {
    if ((options.method || r.method || 'GET') !== 'GET') throw Error('Unexpected write');
    switch (new URL(r.url || r, location.href).pathname) {
      case '/structs/guild/0-5': return Response.json({ Guild: guild });
      case '/structs/address/fixture': return Response.json({ address: p.address, playerId: p.playerId, permissions: f.permissions });
      case '/structs/guild_membership_application': return Response.json({ GuildMembershipApplication: [request] });
      default: return read(r, options);
    }
  };

  wallet.active.role = 'primary';
  for (const [index, role] of [[1, 'productive'], [2, 'raider']]) {
    const address = 'fixture-' + index, playerId = '1-34' + index, planetId = '2-9' + index, fleetId = '9-9' + index;
    wallet.accounts.push({ index, role, playerId, address, label: role });
    empire.players.set(playerId, { ...p, playerId, address, account: index, name: role, planetId, fleetId, structs: new Map(),
      planet: { Planet: { id: planetId, owner: playerId, status: 'active' }, gridAttributes: { ore: '2' } },
      fleet: { id: fleetId, owner: playerId, locationId: planetId, status: 'onStation' } });
  }
  navigate('/live');
}

async function run(site, w, h, mobile) {
  const b = await openBrowser({ w, h, mobile, dpr: 1 }, { siteBase: site.base, init: '(' + offline + ')();',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate(`(() => {const $ = s => document.querySelector(s), f = window.fixture, x = window.__structs; return (${expr})})()`);
  async function until(expr) {
    for (const end = Date.now() + 30000; Date.now() < end; await sleep(80)) {
      assert.deepEqual(b.problems, []);
      const result = await read(expr);
      if (result) return result;
    }
    throw Error(expr + '\n' + await read('document.body.innerText.slice(-1200)'));
  }
  async function press(selector) {
    const point = await until(`(async () => {
      const el = $(${JSON.stringify(selector)});
      if (!el || el.disabled) return;
      // Pausing a helper triggers a deferred roster repaint. Let it finish
      // before pressing so the same button receives both down and up.
      if (el.closest('.ops-page') && window.__structs.screens().ops.timer) return;
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      await new Promise(requestAnimationFrame);
      if (!el.isConnected || el.disabled) return;
      const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      return el.contains(document.elementFromPoint(x,y)) && { x, y };
    })()`);
    if (mobile) {
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    }
  }
  const tap = key => press('[data-k="' + key + '"]');
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    await b.send('Page.navigate', { url: site.base + '/command' });
    await until("!$('#boot') && !!$('.lf-guest')");
    await b.evaluate(`(${setup})(${JSON.stringify(types)}); (${installTactics})(); (${install})();`);
    await until("!!$('.voyage[data-mode=command]')");
    await tap('Bridge menu');
    await tap('crew');
    await tap('crew-Members');
    await until("$('.hc-crew')?.textContent.includes('Guild owner')");
    assert.ok(await read("$('.hc-crew').scrollWidth <= $('.hc-crew').clientWidth + 1"), 'Crew overflows at ' + w);
    assert.match(await read("$('.hc-crew').textContent"), /1-620.*Rank 10.*4-5/);
    await read("f.permissions = '1'");
    await tap('crew-refresh');
    await until("$('.hc-crew')?.textContent.includes('View only')");
    assert.equal(await read("!!$('[data-k^=crew-approve]')"), false);
    await tap('Close');

    await tap('Bridge menu');
    await tap('Replicants');
    await until("document.querySelectorAll('.rep-helper').length === 2");
    assert.ok(await read("$('.ops-page').scrollWidth <= $('.ops-page').clientWidth + 1"), 'Helpers overflow at ' + w);
    assert.match(await read("$('.rep-helper').textContent"), /Send 1 alpha to 1-340/);
    assert.match(await read("$('.foundry').textContent"), /No delegation/);
    await tap('rep:fixture-1:pick');
    await tap('rep:group:pause');
    await until("$('.ops-page [role=status]')?.textContent.includes('1-341 · Paused')");
    await tap('rep:filter:paused');
    await until("document.querySelectorAll('.rep-helper').length === 1");
    assert.match(await read("$('.rep-helper').textContent"), /1-341/);
    await tap('rep:group:all');
    await tap('rep:group:resume');
    await until("$('.confirm-back')?.textContent.includes('1-341')");
    assert.match(await read("$('.confirm-back').textContent"), /repeatedly send all alpha above 2 to 1-340/);
    await press('.confirm-back button.ghost');
    await until("!$('.confirm-back')");
    await press('.ops-page a[href="/live"]');
    await until("!!$('.voyage[data-mode=command]')");
    assert.deepEqual(await read('x.replicants.roster.map(a => x.replicants.paused(a))'), [true, false]);
    assert.deepEqual(await read('[f.orders.length, x.txq.paused, x.replicants.doctrine.enabled]'), [0, true, false]);
    assert.deepEqual(b.problems, []);
    console.log(w + ' × ' + h + ' · membership access lost, helper preview, selective pause and cancelled resume passed');
  } finally { await b.close(); }
}

const site = await serveSite();
try {
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(site.base).hostname));
  await run(site, 320, 568, true);
  await run(site, 1360, 820, false);
} finally { await site.close(); }
