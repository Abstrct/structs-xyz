/* Run with node scripts/studio/shipment.mjs. Private build, fresh profiles,
 * synthetic v0.24 reads, no signing keys. Capture fleet orders locally
 * and cancel or invalidate each depot quote before any trade can be placed. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { openBrowser, serveSite, sleep } from './cdp.mjs';

Object.assign(process.env, { VITE_GRASS_URL: 'off', VITE_LCD_URL: 'https://fixture.invalid',
  VITE_RPC_URL: 'https://fixture.invalid', VITE_RPC_WS_URL: 'wss://fixture.invalid/websocket' });

function fixture() {
  const original = window.fetch.bind(window);
  const player = { id: '1-1', name: 'Pilot', planetId: '2-1', fleetId: '9-1', guildId: '0-5', primaryAddress: 'structs1fixture' };
  const fleet = { id: player.fleetId, owner: player.id, status: 'onStation', locationId: player.planetId, commandStruct: '5-1',
    space: ['', '', '', ''], air: ['', '', '', ''], land: ['5-9', '', '', ''], water: ['', '', '', ''] };
  const depot = i => {
    const hulls = Array.from({ length: 12 }, (_, j) => String(j + 2));
    const shut = window.shipmentFixture.closed || (window.shipmentFixture.homeClosed && i === 5);
    return {
      depot: { id: '12-' + i, substationId: shut ? '' : '4-' + i, listings: hulls.map(typeId => ({ typeId, bid: shut ? '0' : '32000', ask: shut ? '0' : '40000', maximum: '10', stock: shut ? '0' : '2' })) },
      denom: 'uguild.0-' + i, guildId: '0-' + i, height: '5000000', supply: shut ? '0' : '34500000', draw: shut ? '0' : '19000000', vaultAddress: 'structs1depot' + i,
      // The busier rival depot opens both sides on every hull. Our guild's
      // first stocked design and first open bid sit in different tabs.
      fills: shut ? [] : hulls.map(typeId => ({ typeId,
        bidQuantity: i === 6 || ['8', '9'].includes(typeId) ? '4' : '0',
        askQuantity: i === 6 || ['5', '9'].includes(typeId) ? '2' : '0' })),
    };
  };
  window.shipmentFixture = { writes: 0, orders: [], blocked: '', closed: false, online: true };
  window.WebSocket = class {
    constructor() { setTimeout(() => this.onopen?.(), 20); }
    send() {}
    close() { this.onclose?.(); }
  };
  window.fetch = async (url, opts) => {
    const u = new URL(url instanceof Request ? url.url : url, location.href);
    if ((opts?.method || url.method || 'GET') !== 'GET') {
      window.shipmentFixture.writes++;
      throw new Error('Shipment test permits only reads');
    }
    if (u.origin === location.origin) return original(url, opts);
    const path = u.pathname, json = body => Response.json(body);
    if (path === '/structs/fleet-depot') return json({ depots: [5, 6].map(depot) });
    if (path === '/structs/fleet-depot/12-5/quote') {
      const sale = u.searchParams.has('structId'), freight = u.searchParams.has('recipientDepotId');
      const price = sale ? '32000' : '40000';
      return json({ denom: 'uguild.0-5', total: price, unitPrice: price, requiredPower: sale || freight ? '300000' : '75000',
        height: '5000001', blockedReason: window.shipmentFixture.blocked, supply: '34500000', drawAfter: '18700000' });
    }
    if (path === '/structs/fleet-depot/sell-work/5-9') return json({ playerId: player.id, structId: '5-9', typeId: '9',
      referenceHeight: '4999990', height: '5000000', expiresAt: '5003590' });
    if (path === '/structs/player') return json({ Player: [player] });
    if (path === '/structs/player/1-1') return json({ Player: player, gridAttributes: { capacity: '5000000' } });
    if (path === '/structs/planet/2-1') return json({ Planet: { id: player.planetId, owner: player.id, status: 'active', land: [], water: [], space: [], air: [] } });
    if (path === '/structs/fleet') return json({ Fleet: [fleet] });
    if (path === '/structs/fleet/9-1') return json({ Fleet: fleet });
    if (path === '/structs/struct/5-1' || path === '/structs/struct/5-9') {
      const type = path.endsWith('9') ? '9' : '1';
      const online = type === '1' || window.shipmentFixture.online;
      return json({ Struct: { id: '5-' + type, index: type, type, owner: player.id, locationType: 'fleet',
        locationId: fleet.id, slot: '0', operatingAmbit: type === '9' ? 'land' : 'space' },
      structAttributes: { status: online ? '7' : '3', health: '3', isBuilt: true, isOnline: online,
        protectedStructIndex: type === '9' && !window.shipmentFixture.reassigned ? '1' : '0' } });
    }
    if (path === '/structs/vault/1-1') return json({ ownerId: player.id, address: 'structs1vault', provisioned: true });
    if (path === '/structs/address/structs1fixture') return json({ address: player.primaryAddress, playerId: player.id, permissions: window.shipmentFixture.permissions ?? '17' });
    if (path.includes('/spendable_balances/')) return json({ balances: [{ denom: 'uguild.0-5', amount: '84000' }] });
    if (path === '/structs/guild') return json({ Guild: [{ id: '0-5', owner: '1-2' }, { id: '0-6', owner: player.id }] });
    if (path === '/structs/guild/0-6') return json({ Guild: { id: '0-6', owner: player.id } });
    if (path.endsWith('/blocks/latest')) return json({ block: { header: { height: '5000001', time: new Date().toISOString() } } });
    if (path.includes('/txs')) return json({ tx_responses: [], total: '0' });
    return json({});
  };
}

async function check(site, view) {
  const b = await openBrowser(view, { siteBase: site.base, init: '(' + fixture.toString() + ')()',
    flags: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
  const read = expr => b.evaluate(`(() => { const $ = s => document.querySelector(s); return (${expr}); })()`);
  const until = async (expr, ms = 12000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(80)) {
      assert.deepEqual(b.problems, [], 'browser errors while waiting for ' + expr);
      const hit = await read(expr);
      if (hit) return hit;
    }
    throw new Error('Timed out waiting for ' + expr + '\n' + await read('document.body.innerText.slice(-750)'));
  };
  const tap = async selector => {
    const at = await until(`(async () => {
      const el = $(${JSON.stringify(selector)});
      if (!el || el.disabled) return null;
      el.scrollIntoView({ block:'center', inline:'nearest', behavior:'instant' });
      // The depot repaints after a wallet switch. On a slow GPU the layout
      // can still be moving under a scrolled control as the next tap arrives.
      await new Promise(requestAnimationFrame);
      if (!el.isConnected || el.disabled) return null;
      const box = el.getBoundingClientRect(), x = box.x + box.width / 2, y = box.y + box.height / 2;
      return el.contains(document.elementFromPoint(x,y)) ? {x,y} : null;
    })()`);
    if (view.mobile) {
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
      await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
    }
  };
  const press = key => tap('[data-k="depot:' + key + '"]');
  const snap = async name => {
    if (!process.env.STUDIO_LANDFALL_SHOTS) return;
    await until(`!$('.toasts .toast')`);
    await sleep(800);
    writeFileSync(process.env.STUDIO_LANDFALL_SHOTS + '/' + name + '-' + view.w + '.jpg', await b.shot('jpeg', 91));
  };
  const review = async (mode, expected) => {
    await press('mode:' + mode);
    await until(`$('[data-k="depot:mode:${mode}"]')?.getAttribute('aria-pressed') === 'true'`);
    if (mode === 'Sell') {
      await read(`Array.from(document.querySelectorAll('.fd-actions input'),(el,i)=>{
        el.value=['4999990','a'.repeat(64),'1'][i];el.dispatchEvent(new Event('input'));
      })`);
    }
    if (mode === 'Buy') {
      await read('window.shipmentFixture.blocked = "command_required"');
      await press('review');
      await until(`$('.fd-problem')?.textContent.includes('Command Ship')`);
      assert.equal(await read(`!!$('.confirm-back')`), false, 'blocked quote reached confirmation');
      await read('window.shipmentFixture.blocked = ""');
    }
    await press('review');
    const confirm = await until(`$('.confirm-back')?.innerText`);
    assert.match(confirm, expected, 'review terms');
    if (mode === 'Sell') {
      // The bid is still good, but a reassignment changes the cost to the fleet.
      assert.match(confirm, /Spearpoint loses this guard/);
      await read('window.shipmentFixture.reassigned = true');
      await tap('.confirm-back .btn.danger');
      await until("document.body.textContent.includes('guard assignment changed')");
      assert.equal(await read('window.shipmentFixture.orders.length'), sent);
      assert.equal(await read('window.shipmentFixture.writes'), 0);
      await read('window.shipmentFixture.reassigned = false');
    } else await tap('.confirm-back .btn.ghost');
    await until(`!$('.confirm-back')`);
  };
  let sent = 0;
  const command = async (name, watts, build) => {
    const label = build ? 'Build ' : 'Activate ';
    const cost = build ? 1 : 2;
    if (!await read(`$('[data-k="depot:mode:Build"]')?.getAttribute('aria-pressed') === 'true'`)) await press('mode:Build');
    await until(`$('[data-k="depot:review"]')?.textContent === '${label + name}'`);
    assert.equal(await read(`$('.fd-offer').textContent`), `${label}· ${cost} charge · ${watts} W`);
    if (build) {
      assert.equal(await read(`Number($('.fd-actions select').value)`), build.slot);
      assert.match(await read(`$('.fd-actions').textContent`), /No guild tokens spent/);
    } else assert.match(await read(`$('.fd-actions').textContent`), /Land · Slot 1/);
    if (!sent) {
      await read('window.shipmentFixture.permissions = "16"');
      await press('review');
      // A refresh during the key read delivers the same refusal as a toast.
      await until(`[...document.querySelectorAll('.fd-problem,.toast')].some(el=>el.textContent.includes('Play permission'))`);
      assert.equal(await read('window.shipmentFixture.orders.length'), 0);
      assert.equal(await read(`!!$('.confirm-back') || !!$('.fd-actions select:disabled')`), false);
      await read('window.shipmentFixture.permissions = "17"');
    }
    assert.equal(await read('window.shipmentFixture.orders.length'), sent, 'navigation and previews cannot order');
    await press('review');
    assert.equal(await read(`!!$('.confirm-back')`), false, label + 'opened another prompt');
    await until(`window.shipmentFixture.orders.length > ${sent} && !!$('[data-k="depot:blocked"]')`);
    assert.equal(await read('window.shipmentFixture.orders.length'), ++sent, 'one order per tap');
    const job = await read('window.shipmentFixture.orders.at(-1)');
    assert.equal(job.account, 0);
    assert.equal(job.playerId, '1-1');
    assert.equal(job.chargeCost, cost);
    assert.deepEqual(job.msgs, [build
      ? { typeUrl: '/structs.structs.MsgStructBuildInitiate', value: { playerId:'1-1', ...build } }
      : { typeUrl: '/structs.structs.MsgStructActivate', value: { structId:'5-9' } }]);
    // Release the synthetic reservation before testing another design.
    await read('(window.__structs.txq.jobs = [], window.__structs.empire.emit())');
    await until(`!!$('[data-k="depot:review"]:enabled')`);
  };
  try {
    await b.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
    await b.send('Page.navigate', { url: site.base + '/economy/depot/12-5' });
    await until(`!$('#boot') && document.querySelectorAll('.fd-card').length === 3`, 30000);
    assert.equal(await read(`$('.fd-yard').value`), '12-5');
    await press('group:land');
    await snap('yard');
    await press('radio');
    await until(`$('.fd-radio')?.textContent.includes('Silent running')`);
    await press('ship:9');
    await until(`$('.fd-radio')?.textContent.includes('Cold iron')`);
    await snap('dispatch');
    await press('radio');
    await until(`!$('.fd-radio')`);
    await until(`!!$('[data-k="depot:enlist"]')`);
    assert.equal(await read(`!!$('[data-k="depot:review"]')`), false, 'spectator can order');
    await snap('hull');
    await press('trial');
    await until(`!!$('.setup-panel') && window.__structs.screens().sim?.scenario === 'Kestrel · Tank'`, 25000);
    assert.deepEqual(await read(`window.__structs.screens().sim.draft.filter(u=>u.side==='player').map(u=>u.type)`), [1, 9, 9]);
    await snap('trial');
    await read('history.back()');
    await until(`!!$('[data-k="depot:enlist"]')`);
    await read(`(() => {
      const {wallet, txq} = window.__structs;
      Object.defineProperties(wallet, { accounts: {value:[{label:'Pilot',index:0,address:'structs1fixture',playerId:'1-1'}]},
        unlocked: {value:true}, state: {value:'unlocked'} });
      txq.paused = true;
      txq.enqueue = (msg, opts) => {
        if (!txq.paused || !/^\\/structs\\.structs\\.MsgStruct(BuildInitiate|Activate)$/.test(msg.typeUrl)) {
          window.shipmentFixture.writes++;
          throw Error('Unexpected shipment order');
        }
        const orders = window.shipmentFixture.orders;
        const job = { ...opts, id: String(orders.length), status: 'waiting', msgs: [msg], updatedAt: Date.now() };
        orders.push(job);
        txq.jobs.push(job);
        return job;
      };
      wallet.emit();
    })()`);
    // The empire read can finish before Trade paints the signed-in
    // commander's drafts. Selecting Land on the guest sheet loses that pick.
    await until(`!!$('.fd-card') && $('.fd-head')?.textContent.includes('your guild') &&
      !!window.__structs.empire.players.get('1-1')?.structs.get('5-9')`);
    await press('group:land');
    await press('ship:9');
    await until(`!!$('.fd-detail') && !!$('[data-k="depot:review"]')`);
    // Land slot 1 holds the owned Tank. New units must go into a different slot.
    const tank = { structTypeId: 9, operatingAmbit: 'land', slot: 1 };
    await command('Tank', 75, tank);
    await review('Buy', /land slot 2.*at most 40000 uguild\.0-5/i);
    await review('Import', /12-5 to 12-6.*receiving depot.*40000 uguild\.0-5/i);
    await review('Sell', /retire Tank 5-9.*at least 32000 uguild\.0-5/i);
    // Homeworld links open the requested side, independently of the old
    // Tank draft, the selected mode and which guild has the most offers.
    const visit = arg => read(`window.__structs.navigate('/economy/depot/${arg}')`);
    const selected = key => until(`$('[data-k="depot:${key}"]')?.getAttribute('aria-pressed') === 'true'`);
    const tracked = () => read(`Object.entries(localStorage).find(([k]) => k.startsWith('structs.shipment.v1:'))?.[1]`);
    const plan = await tracked();
    assert.equal(JSON.parse(plan).typeId, 9);
    // Simulate a Trade visit on another account. Homeworld's new order
    // must follow the active pilot even when the old account still exists.
    await read(`(() => {
      const {wallet, screens} = window.__structs;
      wallet.accounts.push({label:'Other',index:1,address:'structs1other',playerId:'1-2'});
      screens().economy.actor = 'structs1other';
    })()`);
    await visit('12-5-buy');
    await selected('group:air');
    assert.equal(await read('window.__structs.screens().economy.actor'), 'structs1fixture', 'stale Trade account');
    await read('window.__structs.wallet.accounts.pop()');
    assert.equal(await read(`$('.fd-yard').value`), '12-5');
    assert.match(await read(`$('.fd-head').textContent`), /your guild/);
    assert.match(await read(`$('[data-k="depot:ship:5"]').textContent`), /2 available/);
    assert.match(await read(`$('[data-k="depot:ship:6"]').textContent`), /None for sale/);
    await snap('buy');
    await press('ship:5');
    await selected('mode:Buy');
    await until(`$('[data-k="depot:review"]')?.textContent === 'Quote purchase'`);
    assert.equal(await tracked(), plan, 'browsing purchases changed the build plan');
    await press('mode:Build');
    await selected('mode:Build');
    await visit('12-5-buy');
    await selected('group:air');
    await press('ship:5');
    await selected('mode:Buy');
    await visit('12-5-sell');
    await selected('group:land');
    assert.equal(await read(`$('.fd-yard').value`), '12-5');
    assert.match(await read(`$('[data-k="depot:ship:8"]').textContent`), /4 wanted/);
    assert.match(await read(`$('[data-k="depot:ship:10"]').textContent`), /No open bid/);
    await snap('supply');
    await press('ship:8');
    await selected('mode:Sell');
    assert.equal(await read(`!!$('[data-k="depot:review"]')`), false, 'offered to sell an unowned ship');
    await press('build-design');
    await selected('mode:Build');
    await command('Mobile Artillery', 75, { structTypeId: 8, operatingAmbit: 'land', slot: 1 });
    await visit('12-5-sell-8');
    await selected('mode:Sell');
    assert.equal(await read(`$('.fd-plan h3').textContent`), 'Mobile Artillery');
    await press('back');
    await selected('group:land');
    await press('ship:9');
    await selected('mode:Sell');
    await until(`$('[data-k="depot:review"]')?.textContent === 'Quote sale'`);
    assert.equal(await read(`$('.fd-actions input').value`), '', 'stale sale work');
    await read('window.shipmentFixture.homeClosed = true');
    await tap('.eco-head [aria-label="Refresh"]');
    await until(`$('.fd-offer')?.textContent === 'No open bid'`);
    await visit('12-5-sell');
    await until(`$('.fd-head')?.textContent.includes('No open bids')`);
    assert.equal(await read(`$('.fd-yard').value`), '12-5', 'switched to a rival while home depot offline');
    await press('ship:3');
    await selected('mode:Sell');
    await press('build-design');
    await selected('mode:Build');
    await command('Starfighter', 100, { structTypeId: 3, operatingAmbit: 'space', slot: 0 });
    await visit('12-7-sell');
    await until(`$('.dct-blank')?.textContent.includes('Depot unavailable')`);
    assert.equal(await read(`!!$('.fd-yard')`), false, 'substituted a missing depot');
    await visit('12-5');
    await selected('mode:Sell');
    // Every yard can be offline on a new network. Personal construction,
    // activation and patrol must still be reachable without a purchase.
    await read('window.shipmentFixture.closed = true');
    await tap('.eco-head [aria-label="Refresh"]');
    await until(`!!$('[data-k="depot:patrol"]') && !$('.fd-actions [data-k="depot:review"]')`);
    await press('back');
    await until(`!!$('[data-k="depot:ship:9"] .fd-build')`);
    assert.match(await read(`$('[data-k="depot:ship:9"] .fd-build').innerText`), /75 W/);
    await press('ship:9');
    await command('Tank', 75, tank);
    await read(`(window.shipmentFixture.online=false, window.__structs.empire.refresh('1-1'))`);
    await command('Tank', 75);
    await read(`(window.shipmentFixture.online=true, window.__structs.empire.refresh('1-1'))`);
    await until(`!!$('[data-k="depot:patrol"]')`);
    assert.match(await read(`$('.fd-head').textContent`), /Sea trials passed/);
    assert.equal(await read('window.shipmentFixture.writes'), 0);
    assert.equal(await read(`$('.fd').scrollWidth > $('.fd').clientWidth + 1`), false);
    await press('patrol');
    await until(`location.pathname.endsWith('/command/raid')`);
    // Follow a watch blueprint through the actual fleet depot entry, with
    // all markets closed. No ship is built or order submitted on arrival.
    await read("window.__structs.navigate('/watch/maker/air-10')");
    await until(`!!$('.gw-design a[href$="hull-10"]')`);
    await tap('.gw-design a[href*="hull-10"]');
    await until(`$('.fd-detail')?.textContent.includes('SAM Launcher')`);
    assert.equal(await read("!!$('.confirm-back')"), false);
    assert.equal(await read('window.shipmentFixture.writes'), 0);
    assert.equal(await read('window.shipmentFixture.orders.length'), sent);
    assert.deepEqual(b.problems, []);
    console.log('First Shipment · ' + view.w + '×' + view.h + ' · build, activate, guild quotes, guard reassignment, patrol, no network writes');
  } finally { await b.close(); }
}

const site = await serveSite();
try {
  for (const view of [{ w: 1440, h: 900 }, { w: 390, h: 844, mobile: true }, { w: 640, h: 480 }, { w: 320, h: 740, mobile: true }]) await check(site, view);
} finally { await site.close(); }
