/* Local, GET-only v0.24 fixtures. Queue intercepted before any order can leave. */
import assert from 'node:assert/strict';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
Object.assign(process.env, { VITE_GRASS_URL: 'off', VITE_LCD_URL: 'https://fixture.invalid',
  VITE_RPC_URL: 'https://fixture.invalid', VITE_RPC_WS_URL: 'wss://fixture.invalid/websocket' });

function init() {
  const original = window.fetch.bind(window);
  const p = { id: '1-1', name: 'Pilot', planetId: '2-1', substationId: '4-1', primaryAddress: 'structs1fixture' };
  const src = { id: '4-2', owner: '1-2', name: 'Source' }, dest = { id: '4-1', owner: '1-7', name: 'Home' };
  const provider = { id: '10-1', substationId: src.id, rate: { amount: '2', denom: 'ualpha' }, accessPolicy: 'openMarket',
    capacityMinimum: '250000', capacityMaximum: '5000000', durationMinimum: '10', durationMaximum: '500000',
    rateCapacity: '250000', consumerCancellationPenalty: '0.1', providerCancellationPenalty: '0', owner: '1-2' };
  const a = { id: '6-1', type: 'providerAgreement', sourceObjectId: src.id, controller: p.id, destinationId: '' };
  const f = window.delivery = { writes: 0, jobs: [], rights: '2064', price: '2' };
  window.WebSocket = class { send() {} close() {} };
  window.fetch = async (url, opts) => {
    const u = new URL(url instanceof Request ? url.url : url, location.href);
    if ((opts?.method || url.method || 'GET') !== 'GET') { f.writes++; throw Error('GET only'); }
    if (u.origin === location.origin) return original(url, opts);
    const path = u.pathname, json = Response.json.bind(Response);
    if (path === '/structs/player') return json({ Player: [p] });
    if (path === '/structs/player/1-1') return json({ Player: p, gridAttributes: { capacity: '925000', structsLoad: '625000', load: '0' } });
    if (path === '/structs/owner/1-1/reactor-diversity') return json({ infusionInventoryComplete: true,
      stored: { ownerId: p.id }, storedCapacity: '925000', usablePrimaryCapacity: '925000' });
    if (path === '/structs/planet/2-1') return json({ Planet: { id: p.planetId, owner: p.id, status: 'active', land: ['5-15', '5-19'] } });
    if (path.startsWith('/structs/struct/5-')) {
      const id = path.split('/').pop(), type = id.slice(2);
      return json({ Struct: { id, type, index: type, owner: p.id, locationType: 'planet', locationId: p.planetId,
        slot: type === '15' ? '0' : '1', operatingAmbit: 'land' }, structAttributes: { status: type === '15' ? '3' : '7', health: '3' } });
    }
    if (path === '/structs/substation') return json({ Substation: [src, dest] });
    if (path.startsWith('/structs/substation/')) {
      const home = path.endsWith('1');
      return json({ Substation: home ? dest : src, gridAttributes: { capacity: home ? '0' : '10000000', load: '0',
        connectionCapacity: home ? '0' : '9000000', connectionCount: home ? '4' : '1', connectionCapacityMaximum: '0' } });
    }
    if (path === '/structs/provider') return json({ Provider: [provider] });
    if (path === '/structs/provider/10-1') return json({ Provider: { ...provider, rate: { ...provider.rate, amount: f.price } }, gridAttributes: { load: '1000000' } });
    if (path === '/structs/agreement') return json({ Agreement: [{ id: '11-1', owner: p.id, allocationId: a.id,
      capacity: '1000000', providerId: provider.id, startBlock: '4900000', endBlock: '5001000' }] });
    if (path === '/structs/allocation') return json({ Allocation: [a] });
    if (path === '/structs/allocation/6-1') return json({ Allocation: a, gridAttributes: { power: '1000000' } });
    if (path === '/structs/vault/1-1') return json({ ownerId: p.id, address: 'structs1vault', provisioned: true });
    if (path === '/structs/address/structs1fixture') return json({ address: p.primaryAddress, playerId: p.id, permissions: f.rights });
    if (path.includes('/spendable_balances/')) return json({ balances: [{ denom: 'ualpha', amount: '8400000' }] });
    if (path.endsWith('/blocks/latest')) return json({ block: { header: { height: '5000000', time: new Date().toISOString() } } });
    return json({});
  };
}

const site = await serveSite();
const browser = await openBrowser({ w: 390, h: 844, mobile: true }, { siteBase: site.base, init: '(' + init.toString() + ')()',
  flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
const read = expr => browser.evaluate(`(() => { const $ = s => document.querySelector(s); return (${expr}); })()`);
async function until(expr, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(80)) {
    assert.deepEqual(browser.problems, []);
    const result = await read(expr);
    if (result) return result;
  }
  throw Error(expr + '\n' + await read('document.body.innerText.slice(-1100)'));
}
const click = async selector => {
  await until(`$(${JSON.stringify(selector)}) && !$(${JSON.stringify(selector)}).disabled`);
  await read(`$(${JSON.stringify(selector)}).click()`);
};
try {
  await browser.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
  await browser.send('Page.navigate', { url: site.base + '/economy/power/5-15' });
  await until("!$('#boot') && !!window.__structs", 30000);
  await read(`(() => {
    const { wallet, txq } = window.__structs;
    Object.defineProperties(wallet, { accounts: { value: [{ label:'Pilot', index:0, address:'structs1fixture', playerId:'1-1' }] },
      unlocked: { value:true }, state: { value:'unlocked' } });
    txq.paused = true;
    txq.enqueue = (msgs, opts) => window.delivery.jobs.push({ msgs, opts });
    wallet.emit();
  })()`);
  await until("$('.eco-alerthost')?.textContent.includes('200 W short')");
  assert.match(await read("$('.eco-alerthost').textContent"), /Lookout.*13 shield/);
  await click('[data-k="tab:market"]');
  await until("location.pathname.endsWith('/market/5-15') && $('.tab-market')?.textContent.includes('Billing')");
  assert.match(await read("$('.tab-market').textContent"), /0.0072 alpha back · 0.0008 alpha fee/);
  await click('[data-k="form:cn:6-1"]');
  await until("$('.eco-preview')?.textContent.includes('25 W spare with Greybox')");
  assert.equal(await read("!!$('select[aria-label=Feed] option[value=\"4-2\"]')"), false);
  await read("window.delivery.rights='16'");
  await click('.eco-disclose.on .eco-form button');
  await click('.confirm-back .btn.solid');
  await until("document.body.textContent.includes('key that can connect')");
  assert.equal(await read('delivery.jobs.length'), 0);
  await read("window.delivery.rights='2064'");
  await click('.eco-disclose.on .eco-form button');
  await click('.confirm-back .btn.solid');
  await until('delivery.jobs.length === 1');
  assert.deepEqual(await read('delivery.jobs[0].msgs[0].value'), { allocationId: '6-1', destinationId: '4-1' });
  await click('[data-k="form:rent:10-1"]');
  await read(`(() => { const time = $('.offer input[aria-label=Time]'); time.value = '1'; time.dispatchEvent(new Event('input')); })()`);
  await until("$('.offer .eco-preview')?.textContent.includes('25 W spare')");
  await click('.offer .eco-form button');
  await read("delivery.price='3'");
  await click('.confirm-back .btn.solid');
  await until("document.body.textContent.includes('Offer changed')");
  assert.equal(await read('delivery.jobs.length'), 1);
  assert.equal(await read('delivery.writes'), 0);
  assert.deepEqual(browser.problems, []);
  console.log('Delivery · 200 W deficit, Lookout, orphan rental, share, exit fee, lost rights and changed price · no writes');
} finally { await browser.close(); await site.close(); }
