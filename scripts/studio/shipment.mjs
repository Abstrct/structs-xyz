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
  const fleet = { id: player.fleetId, owner: player.id, locationType:'planet', status: 'onStation', locationId: player.planetId, commandStruct: '5-1',
    space: ['', '', '', ''], air: ['', '', '', ''], land: ['5-9', '', '', ''], water: ['', '', '', ''] };
  const depot = i => {
    const hulls = Array.from({ length: 12 }, (_, j) => String(j + 2));
    const shut = window.shipmentFixture.closed || (window.shipmentFixture.homeClosed && i === 5);
    const ask = shut ? '0' : (i === 5 && window.shipmentFixture.homeAsk) || '40000';
    return {
      depot: { id: '12-' + i, substationId: shut ? '' : '4-' + i, listings: hulls.map(typeId => ({ typeId, bid: shut ? '0' : i===5 ? window.shipmentFixture.homeBid || '32000' : '32000', ask, maximum: '10', stock: shut ? '0' : '2' })) },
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
      const price = sale ? '32000' : window.shipmentFixture.homeAsk || '40000';
      if (!sale && !freight) window.shipmentFixture.purchase = Object.fromEntries(u.searchParams);
      return json({ denom: 'uguild.0-5', total: price, unitPrice: price, requiredPower: sale || freight ? '300000' : '75000',
        height: '5000001', blockedReason: window.shipmentFixture.blocked, supply: '34500000', drawAfter: '18700000' });
    }
    if (path === '/structs/fleet-depot/sell-work/5-9') return json({ playerId: player.id, structId: '5-9', typeId: '9',
      referenceHeight: '4999990', height: '5000000', expiresAt: '5003590' });
    if (path === '/structs/player') return json({ Player: [player] });
    const { wardHealth, berthTaken, visitor, dark, unfinished, incoming, incompletePower, wing, relief } = window.shipmentFixture;
    const capacity = '5000000';
    if (path === '/structs/player/1-1') {
      const draw = (dark ? 0 : 50000) + (window.shipmentFixture.online ? 75000 : 0) + (incoming || berthTaken ? 75000 : 0)
        + (wardHealth ? 750000 : 0);
      return json({ Player: player, gridAttributes: { capacity, load: '0', structsLoad: String(draw) } });
    }
    if (path === '/structs/owner/1-1/reactor-diversity') return json({
      stored: { ownerId: player.id }, storedCapacity: capacity, usablePrimaryCapacity: capacity,
      infusionInventoryComplete: !incompletePower,
    });
    if (path === '/structs/planet/2-1') return json({ Planet: { id: player.planetId, owner: player.id, status: 'active',
      locationListStart: visitor || '', land: wardHealth ? ['5-18', '', '', ''] : [], water: [], space: [], air: [] } });
    if (path === '/structs/struct/5-18' && wardHealth) return json({
      Struct: { id: '5-18', index: '18', type: '18', owner: player.id, locationType: 'planet',
        locationId: player.planetId, slot: '0', operatingAmbit: 'land' },
      structDefenders: [], structAttributes: { status: unfinished?'1':'7', health: wardHealth, isBuilt: !unfinished, isOnline: !unfinished } });
    const index=incoming==='replacement'?'91':'90',slot=index==='91'?3:1;
    if (incoming && path === '/structs/struct/5-'+index) return json({
      Struct:{id:'5-'+index,index,type:'9',owner:player.id,locationType:'fleet',locationId:fleet.id,slot:String(slot),operatingAmbit:'land'},
      structDefenders:[],structAttributes:{status:'7',health:incoming==='wounded'?'2':'3',isBuilt:true,isOnline:true,protectedStructIndex:relief?'9':'0'}});
    const air=wing==='air', wingId=air?'5-5':'5-8';
    if (wing && path==='/structs/struct/'+wingId) return json({
      Struct:{id:wingId,index:wingId.slice(2),type:wingId.slice(2),owner:player.id,locationType:'fleet',
        locationId:fleet.id,slot:air?'0':'1',operatingAmbit:air?'air':'land'},
      structDefenders:[],structAttributes:{status:wing==='offline'?'3':'7',health:'3',isBuilt:true,isOnline:wing!=='offline',protectedStructIndex:'1'}});
    const formation = wing ? {...fleet,...(air?{air:[wingId,'','','']}:{land:['5-9',wingId,'','']})} :
      incoming ? { ...fleet, land:fleet.land.with(slot,'5-'+index) } : berthTaken ? { ...fleet, land: ['5-9', '5-10', '', ''] } : fleet;
    if (path === '/structs/fleet') return json({ Fleet: [formation] });
    if (path === '/structs/fleet/9-1') return json({ Fleet: formation });
    if (path === '/structs/struct/5-1' || path === '/structs/struct/5-9' || (berthTaken && path === '/structs/struct/5-10')) {
      const type = path.split('-').at(-1);
      const online = type === '1' ? !dark : window.shipmentFixture.online;
      return json({ Struct: { id: '5-' + type, index: type, type, owner: player.id, locationType: 'fleet',
        locationId: fleet.id, slot: type === '10' ? '1' : '0', operatingAmbit: type === '1' && !wing ? 'space' : 'land' },
      structDefenders: type==='1' && !window.shipmentFixture.reassigned && !window.shipmentFixture.wardChanged ?
        wing?['5-9',wingId]:['5-9'] : type==='9' && relief?['5-91']:[],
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
  const b = await openBrowser(view, { siteBase: site.base, reducedMotion:view.mobile,
    init: 'localStorage.setItem("structs.muted","1");(' + fixture.toString() + ')()',
    flags: ['--mute-audio','--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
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
      // The bid is still good. On phones only the flagship reports a
      // change, so checking the retiring ship alone would accept the sale.
      assert.match(confirm, /Spearpoint loses this guard/);
      const changed=view.mobile?'wardChanged':'reassigned';
      await read('window.shipmentFixture.'+changed+' = true');
      await tap('.confirm-back .btn.danger');
      await until("document.body.textContent.includes('guard assignment changed')");
      assert.equal(await read('window.shipmentFixture.orders.length'), sent);
      assert.equal(await read('window.shipmentFixture.writes'), 0);
      await read('window.shipmentFixture.'+changed+' = false');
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
      wallet.key=()=>{window.shipmentFixture.writes++;throw Error('No signing in shipment rehearsal');};
      txq.paused = true;
      txq.enqueue = (msg, opts) => {
        if (txq.paused && window.shipmentFixture.captureBuy && Array.isArray(msg) && msg.length===1 &&
            msg[0].typeUrl==='/structs.structs.MsgFleetDepotBuy' && msg[0].value.deliveryMode==='fleet') {
          const job={...opts, id:'escort-delivery', signer:'structs1fixture', status:'queued', msgs:msg, updatedAt:Date.now()};
          window.shipmentFixture.captureBuy=false;
          window.shipmentFixture.orders.push(job);
          txq.jobs.push(job);
          return job;
        }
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
    await until(`$('[data-k="depot:review"]')?.textContent === 'Quote sale'`);
    // A home fleet and stored capacity alone cannot authorize construction.
    // Let the empire refresh recover from an incomplete primary reading.
    await read("(shipmentFixture.incompletePower=true, __structs.empire.refresh('1-1'))");
    await until(`!!$('[data-k="depot:blocked"]') && !$('[data-k="depot:review"]') &&
      $('.fd-actions')?.textContent.includes('Checking station power')`);
    await press('mode:Build');
    await until(`$('.fd-actions')?.textContent.includes('Checking station power')`);
    assert.equal(await read(`!!$('[data-k="depot:review"]') || shipmentFixture.orders.length>0`), false);
    await read("(shipmentFixture.incompletePower=false, __structs.empire.refresh('1-1'))");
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
    // A shipbuilder stays above the homeworld, sees who loses a guard,
    // then places this design in the fleet without opening the trade desktop.
    await read("Object.assign(shipmentFixture,{closed:false,homeClosed:false,reassigned:false,online:true})");
    await read(`(() => {
      const x=window.__structs;
      x.pow.save({enabled:false,autoSubmit:false});
      Object.assign(x.live,{height:5000000,state:'live',lastBlockAt:Date.now()});
      Object.assign(x.empire.commander,{readAt:Date.now(),readHeight:5000000});
      x.empire.emit();
      x.navigate('/live');
    })()`);
    await until("!!$('.voyage[data-mode=command]')",30000);
    await tap('[data-k="Bridge menu"]');
    await tap('[data-k="Fleet Depot"]');
    await until("!!$('.trade-station .fd-yard')");
    if (await read("!!$('.fd-detail')")) await press('back');
    await press('group:land');
    await snap('live-yard');
    await press('ship:9');
    await until("$('.fd-detail')?.textContent.includes('Spearpoint loses this guard')");
    assert.doesNotMatch(await read("$('.trade-station').innerText"), /\d+-\d+|structsd|Nonce|uguild|Slot \d/i);
    assert.match(await read("$('.fd-detail').innerText"),/No other guards are assigned/);
    assert.match(await read("$('.fd-detail').innerText"),/Strikes Land/);
    // Paused work is distinct from the paused order queue. Return to a
    // fresh yard without starting a preparation or resuming any orders.
    assert.equal(await read(`$('[data-k="depot:orders"]')?.textContent`),'Open orders');
    assert.equal(await read(`!!$('[data-k="depot:handover"],.fd-actions input,.fd-actions code')`),false);
    await press('orders');
    await until(`$('.ho-orders [data-k=enable]')?.textContent==='Resume work'`);
    assert.ok(await read("__structs.txq.paused && !__structs.pow.active.length && !__structs.pow.settings.autoSubmit"));
    await tap('.ho-orders [data-k=enable]');
    await until(`$('.confirm-back .btn.danger')?.textContent==='Resume work'`);
    await tap('.confirm-back .btn.danger');
    await until(`__structs.pow.settings.enabled && !$('.confirm-back,.ho-orders [data-k=enable]') && !!$('.ho-orders [data-k=resume]')`);
    await tap('.hl-drawer [data-k=Back]');
    await until("!!$('.trade-station .fd-yard') && !!$('.fd-card')");
    await press('group:land');
    await press('ship:9');
    await until(`$('[data-k="depot:handover"]')?.textContent==='Prepare handover'`);
    assert.equal(await read(`!!$('[data-k="depot:orders"],[data-k="depot:review"],.fd-actions input,.fd-actions code')`),false);
    const formation = patch => read(`(() => {
      const {live,empire}=window.__structs;
      Object.assign(live,{height:5000000,state:'live',lastBlockAt:Date.now()});
      Object.assign(window.shipmentFixture,${JSON.stringify(patch)});
      return empire.refresh('1-1');
    })()`);
    await formation({wardChanged:true});
    await until("$('.fd-actions')?.textContent.includes('Check guard duty again')");
    assert.equal(await read(`$('[data-k="depot:blocked"]')?.textContent`),'Check guard duty');
    assert.equal(await read(`!!$('[data-k="depot:handover"],[data-k="depot:prepare"],[data-k="depot:review"]')`),false);
    await formation({wardChanged:false,visitor:'9-99'});
    await until("$('.fd-actions')?.textContent.includes('Clear orbit before handover')");
    assert.equal(await read(`!!$('[data-k="depot:handover"],[data-k="depot:prepare"],[data-k="depot:review"]')`),false);
    // The same selling guard can be the last effective block even though
    // another escort is still assigned to the same flagship.
    for (const wing of ['air','online','offline']) {
      await formation({visitor:'',wing});
      const risk=wing!=='online';
      await until(`!!$('[data-k="depot:handover"]') && $('.fd-actions').textContent.includes('last interceptor')===${risk}`);
      assert.equal(await read(`$('[data-k="depot:ward"]').dataset.risk`),String(risk));
      if (!risk) assert.match(await read(`$('[data-k="depot:ward"]').innerText`),/Archer can still intercept/);
      assert.doesNotMatch(await read("$('.fd-actions').innerText"),/No other guards|slot \d|\d+-\d+/i);
    }
    await formation({wing:'',incoming:'wounded'});
    await until(`$('.fd-actions select[aria-label="Retire hull"]')?.options.length===1`);
    assert.match(await read("$('.fd-actions select option').textContent"),/Breakaway A · Guarding Spearpoint/);
    await formation({incoming:false});
    await until("!$('.fd-actions select')");
    await until(`!!$('[data-k="depot:handover"]') && $('.fd-detail')?.textContent.includes('No other guards are assigned')`);
    assert.ok(await read("location.pathname.endsWith('/live') && __structs.txq.paused && !__structs.txq.jobs.length && !__structs.pow.preparation"));
    assert.equal(await read('shipmentFixture.orders.length'),sent);
    await snap('live-guard');
    await press('mode:Buy');
    await press('review');
    const purchase = await until("$('.confirm-back')?.innerText");
    assert.match(purchase,/0\.04 guild tokens/);
    assert.doesNotMatch(purchase,/\d+-\d+|structs1fixture|uguild|Slot \d/i);
    assert.match(await read("$('.confirm-back details').textContent"), /structs1fixture.*12-5.*uguild\.0-5/);
    await tap('.confirm-back .btn.ghost');
    await press('mode:Build');
    await until("$('.fd-detail')?.textContent.includes('Return with an undamaged ship')");
    await press('place');
    await until("$('.hf-hud')?.textContent.includes('Place Breakaway')");
    await sleep(550); // Let the camera settle on the highlighted berth.
    await tap('[data-k="pin-9-1:land:1"]');
    await until("!!$('[data-k=commit-build]') && !$('.trade-station') && location.pathname.endsWith('/live')");
    await snap('live-plan');
    // Opening a blueprint remembers the offer. It does not place an
    // order or mean this new design has been completed.
    await read("shipmentFixture.homeBid='24000'");
    await tap('[data-k="Bridge menu"]');
    await tap('[data-k="Fleet Depot"]');
    await until("$('.fd-watch')?.innerText.includes('Bid fell')");
    assert.match(await read("$('.fd-watch').innerText"),/0\.032 guild tokens to 0\.024 guild tokens/);
    await until(`$('[data-k="depot:group:land"]')?.getAttribute('aria-pressed')==='true'`);
    await snap('live-bid');
    await read("shipmentFixture.homeClosed=true");
    await tap('.trade-tools button:first-child');
    await until("$('.fd-watch')?.innerText.includes('Bid closed')");
    await press('resume');
    await until("$('.fd-detail')?.textContent.includes('No open bid')");
    assert.equal(await read("$('.fd-yard').value"),'12-5');
    assert.equal(await read(`!!$('[data-k="depot:prepare"]')`),false);
    assert.equal(await read(`!!$('[data-k="depot:patrol"]')`),true);
    assert.doesNotMatch(await read("$('.trade-station').innerText"), /\d+-\d+|structsd|Nonce|uguild|Slot \d/i);
    await snap('live-buyer');
    await press('bid:12-6');
    await until("$('.fd-yard')?.value==='12-6' && $('.fd-detail')?.textContent.includes('Spearpoint loses this guard')");
    assert.match(await read("$('.fd-offer').innerText"),/0\.032 guild tokens/i);
    assert.equal(await read("!!$('.confirm-back')"),false);
    await press('keep');
    await until("!$('.trade-station') && !!$('.voyage') && location.pathname.endsWith('/live')");

    // Start with an exposed bunker. The home yard has Air stock and an
    // artillery bid, but only one Land design the pilot can buy.
    const reassess = async () => {
      await press('reassess');
      await until("!$('.hl-drawer') && !!$('.voyage[data-field=guard]') && !!$('[data-k=cover-build]')");
      assert.match(await read("$('[data-k=pin-5-18]').textContent"), /Exposed/);
      assert.match(await read("$('.hf-info').textContent"), /Hardshell/);
      assert.equal(await read("!!$('[data-k=commit-defend]') || !!$('.confirm-back')"), false);
    };
    const priorPlan = await tracked();
    await formation({ homeClosed: false, wardHealth: '6', purchase: null });
    await until("window.__structs.empire.commander.structs.has('5-18')");
    await tap('[data-k=tab-home]');
    await tap('[data-k=layer-land]');
    await tap('[data-k=pin-5-18]');
    await tap('[data-k=order-cover]');
    await tap('[data-k=cover-yard]');
    await until(`!!$('[data-k="depot:escort:12-5:9"]')`);
    assert.deepEqual(await read(`Array.from(document.querySelectorAll('.trade-station .fd-card'),el=>el.dataset.k).sort()`),
      ['depot:escort:12-5:9','depot:escort:12-6:10','depot:escort:12-6:8','depot:escort:12-6:9']);
    assert.match(await read("$('.trade-station').textContent"), /Reassess Hardshell.*Land escorts for Hardshell/);
    assert.match(await read(`$('[data-k="depot:escort:12-5:9"]').textContent`),
      /Breakaway.*0\.04 guild tokens.*75 W to build.*75 W online/);
    assert.doesNotMatch(await read("$('.trade-station').innerText"), /\d+-\d+|uguild|Slot \d/i);
    assert.equal(await read("!!$('[data-k=trade-detail],.fd-yard,.confirm-back')"), false);
    assert.equal(await read('window.shipmentFixture.purchase'), null, 'comparison requested a quote');
    await snap('live-escorts');
    await press('escort:12-5:9');
    await until(`$('[data-k="depot:review"]')?.textContent === 'Quote purchase'`);
    assert.equal(await read("!!$('.fd-modes,.fd-actions input,.fd-actions select')"), false);
    // A changed ask must be seen before any purchase review can open.
    await read("window.shipmentFixture.homeAsk='45000'");
    await press('review');
    await until("$('.fd-actions')?.textContent.includes('quote changed') && $('.fd-offer')?.textContent.includes('0.045 guild tokens')");
    assert.equal(await read("!!$('.confirm-back')"), false);
    assert.deepEqual(await read("window.shipmentFixture.purchase"), { playerId:'1-1', typeId:'9', operatingAmbit:'land', slot:'1' });
    await press('review');
    const escort = await until("$('.confirm-back')?.innerText");
    assert.match(escort, /Breakaway.*open land berth.*0\.045 guild tokens/i);
    assert.doesNotMatch(escort, /\d+-\d+|uguild|Slot \d/i);
    await tap('.confirm-back .btn.ghost');
    await until("!$('.confirm-back')");
    await reassess();
    await tap('[data-k=pin-5-9]');
    await until("!!$('[data-k=commit-defend]:enabled')");
    assert.match(await read("$('.hf-info p').textContent"), /Can intercept in Land.*Leaves Spearpoint/);
    await snap('live-escort-return');
    await tap('[data-k=field-back]');
    // A hit on the bunker or a new arrival in the proposed berth voids
    // an open review, even though two other berths are still empty.
    await tap('[data-k=cover-yard]');
    await press('escort:12-5:9');
    await press('review');
    await until("!!$('.confirm-back')");
    await formation(view.mobile ? { wardHealth: '5' } : { berthTaken: true });
    await until("!$('.confirm-back') && $('.trade-station')?.textContent.includes('Formation changed')");
    assert.equal(await read(`!!$('.fd-card,.fd-detail,[data-k="depot:review"]')`), false);
    await reassess();
    // Unchanged text on the cover HUD must not retain the old comparison.
    await tap('[data-k=cover-yard]');
    await press('escort:12-5:9');
    await press('review');
    await until("!!$('.confirm-back')");
    assert.equal(await read("window.shipmentFixture.purchase.slot"),view.mobile?'1':'2');
    // Arrivals and blackouts cut off delivery even while terms are open.
    await formation(view.mobile ? { visitor:'9-99' } : { dark:true });
    await until("!$('.confirm-back') && $('.trade-station')?.textContent.includes('Formation changed')");
    await reassess();
    await tap('[data-k=cover-yard]');
    await press('escort:12-5:9');
    await until("$('.fd-actions')?.textContent.includes(" + JSON.stringify(view.mobile?'Clear orbit':'flagship must be online') + ")");
    assert.equal(await read('!!$(\'[data-k="depot:review"]\')'),false);
    await reassess();
    await formation({ visitor:'', dark:false, unfinished:true });
    await until("window.__structs.empire.commander.structs.get('5-18')?.built===false");
    await tap('[data-k=cover-yard]');
    await press('escort:12-5:9');
    await until("$('.fd-actions')?.textContent.includes('Assign a guard after delivery')");
    await reassess();
    assert.equal(await tracked(), priorPlan, 'An uncommitted comparison must not change a build plan');
    // Two Breakaways in the same fleet. The first guards Spearpoint.
    // The new one must stay unmarked until its own receipt arrives.
    await formation({berthTaken:false,unfinished:false,captureBuy:true});
    await until("window.__structs.empire.commander.structs.get('5-18')?.built && !window.__structs.empire.commander.structs.has('5-10')");
    await tap('[data-k=cover-yard]');
    await press('escort:12-5:9');
    await press('review');
    await tap('.confirm-back .btn.solid');
    await until("!$('.hl-drawer') && !window.shipmentFixture.captureBuy");
    assert.equal(await read('window.shipmentFixture.orders.length'),++sent);
    await formation({incoming:true});
    await until("!!$('[data-k=pin-5-90]')");
    const pin = id => read(`$('[data-k=pin-${id}]')?.textContent`);
    assert.doesNotMatch(await pin('5-90'),/Arrived/);
    assert.equal(await read("!!$('[data-k=commit-defend]')"),false);
    await read(`(() => {
      const x=window.__structs, job=window.shipmentFixture.orders.at(-1);
      const data={playerId:'1-1',callerAddress:'structs1fixture',fleetId:'9-1',planetId:'2-1',
        typeId:'9',depotId:'12-5',structId:'5-90'};
      Object.assign(job,{status:'success',height:4999999,events:[{type:'EventFleetDepotShipIn',data}]});
      for (const listener of x.txq.doneL) listener(job);
      x.empire.emit();
    })()`);
    await until("$('[data-k=pin-5-90]')?.textContent.includes('Arrived')");
    assert.match(await pin('5-9'),/Breakaway A/);
    assert.doesNotMatch(await pin('5-9'),/Arrived/);
    assert.doesNotMatch(await read("$('.toasts')?.textContent || ''"),/Order pending/);
    assert.match(await pin('5-90'),/Breakaway B/);
    assert.match(await read("$('.hf-info').textContent"),/Breakaway B arrived.*guard Hardshell/);
    assert.equal(await read("!!$('[data-k=commit-defend]')"),false);
    await snap('live-new-escort');
    await tap('[data-k=pin-5-90]');
    await until("!!$('[data-k=commit-defend]:enabled')");
    assert.match(await read("$('.hf-info').textContent"),/Breakaway B/);
    assert.doesNotMatch(await read("$('.hf-info').textContent"),/Spearpoint/);
    await tap('[data-k=tab-now]');
    await until("$('[data-k=inspect-delivery]')?.textContent.includes('Breakaway B')");
    await tap('[data-k=inspect-delivery]');
    await until("$('.hf-info h2')?.textContent.includes('Breakaway B')");
    assert.match(await pin('5-9'),/Breakaway A/);
    assert.doesNotMatch(await read("$('.toasts')?.textContent || ''"),/Order pending/);
    assert.match(await pin('5-90'),/Breakaway B/);
    await tap('[data-k=order-guard]');
    await until("$('.voyage[data-field=guard] [data-k=pin-5-18]')?.textContent.includes('Cover')");
    await tap('[data-k=pin-5-18]');
    await until("!!$('[data-k=commit-defend]')");
    assert.match(await read("$('.hf-info').textContent"),/Breakaway B.*Protect Hardshell/);
    await formation({incoming:false});
    await until("!$('[data-k=commit-defend]') && !$('[data-k=pin-5-90]')");
    assert.doesNotMatch(await pin('5-9'),/Arrived/);
    const planAfterPurchase=JSON.parse(await tracked());
    assert.equal(planAfterPurchase.typeId,9);
    assert.equal(planAfterPurchase.depotId,'12-5');
    assert.equal(planAfterPurchase.height,4999999,'Record the delivery only after it lands');

    // An escort can lose its own cover. The former guard moved before
    // handover, leaving its berth behind two earlier openings on Land.
    await read(`(()=>{
      const {txq,empire}=window.__structs;
      const job=txq.jobs.at(-1), data={...job.events[0].data,slot:'3',operatingAmbit:'land',
        payment:{denom:'uguild.0-5',payerId:'12-5',payeeId:'1-1',total:'32000'}};
      txq.jobs.push({...job,id:'retired',review:{kind:'sale',callsign:'Breakaway B',
        player:data.playerId,address:data.callerAddress,depot:data.depotId,denom:data.payment.denom,
        hull:{id:data.structId,typeId:9,slot:3,ambit:'land',locationId:data.fleetId,protectedStructIndex:9},
        post:{guards:[data.structId],blocks:[data.structId],ambit:'land'}},
        msgs:[{typeUrl:'/structs.structs.MsgFleetDepotSell',value:{depotId:data.depotId,structId:data.structId}}],
        events:[{type:'EventFleetDepotShipOut',data}]});
      empire.emit();
    })()`);
    const vacancy='[data-k="pin-9-1:land:3"]';
    const inspectPost = async (capture) => {
      await tap('[data-k="Bridge menu"]');
      await tap('[data-k="Fleet Depot"]');
      await until(`$('[data-k="depot:exposed"]')?.textContent.includes('Breakaway B sold')`);
      await press('exposed');
      await until("window.__structs.screens().live.field?.inspectedId==='5-9'");
      await until("$('[data-k=order-cover]')?.textContent.includes('Replace guard')");
      assert.match(await read("$('.hf-info p').textContent"),/Guarding Spearpoint.*Unguarded.*Breakaway B sold/);
      assert.equal(await read("$('[data-k=pin-5-9]').dataset.state"),'risk');
      if (capture) {
        assert.equal(await read(`$('${vacancy}').dataset.state`),'risk');
        assert.equal(await read(`$('[data-k="pin-9-1:land:1"]').dataset.state`),'open');
        await snap('exposed-hull');
        await tap(vacancy);
        await until("$('[data-k=pin-escort-9]')?.textContent.includes('Replace')");
        await tap('[data-k=field-back]');
      } else await tap('[data-k=order-cover]');
    };
    await inspectPost(true);
    await until(`$('${vacancy}')?.dataset.state==='risk'`);
    assert.match(await read(`$('${vacancy}').title`),/Breakaway B · Replace · Land/);
    assert.match(await read("$('.hf-info').innerText"),/Breakaway B sold/i);
    await snap('empty-post');
    await tap(vacancy);
    await until("$('[data-k=pin-escort-9]')?.textContent.includes('Replace')");
    await tap('[data-k=pin-escort-9]');
    await until("!!$('[data-k=commit-build]')");
    await formation({reassigned:true});
    await until("!$('[data-k=commit-build]') && !$('[data-k=pin-escort-9]')");
    await formation({reassigned:false});
    await until(`!!$('${vacancy}')`);
    await tap('[data-k=cover-yard]');
    await until(`$('[data-k="depot:escort:12-5:9"]')?.textContent.includes('0.013 guild tokens above sale price')`);
    assert.equal(await read("$('.trade-station .fd-card').dataset.k"),'depot:escort:12-5:9');
    assert.doesNotMatch(await read(`$('[data-k="depot:escort:12-6:9"]').textContent`),/sale price/);
    await snap('replacement-price');
    await press('escort:12-5:9');
    await press('review');
    await until("!!$('.confirm-back')");
    assert.equal(await read('shipmentFixture.purchase.slot'),'3','the comparison must keep the sold escort’s position');
    await tap('.confirm-back .btn.ghost');
    await press('reassess');
    await until(`!!$('${vacancy}')`);
    await formation({incoming:'replacement'});
    await until("!!$('[data-k=pin-5-91]')");
    assert.doesNotMatch(await pin('5-91'),/Arrived/,'a matching ship alone proves nothing');
    assert.equal(await read(`!!$('${vacancy}')`),false,'the occupied opening must disappear');
    await read(`(()=>{
      const {txq,empire}=window.__structs;
      const job=txq.jobs.find(j=>j.id==='escort-delivery'), msg=job.msgs[0];
      txq.jobs.push({...job,id:'relief',height:5000000,updatedAt:Date.now(),
        msgs:[{...msg,value:{...msg.value,slot:'3'}}],
        events:[{type:'EventFleetDepotShipIn',data:{...job.events[0].data,slot:'3',operatingAmbit:'land',structId:'5-91'}}]});
      empire.emit();
    })()`);
    await tap('[data-k=tab-now]');
    await inspectPost();
    await until("$('[data-k=pin-5-91]')?.textContent.includes('Arrived')");
    assert.equal(await read("!!$('[data-k=commit-defend]')"),false,'the receipt never transfers guard duty');
    await snap('relief');
    await formation({relief:true});
    await until("$('[data-k=pin-5-91]')?.textContent.includes('Assigned')");
    assert.match(await pin('5-9'),/Covered/);
    await tap('[data-k="Bridge menu"]');
    await tap('[data-k="Fleet Depot"]');
    await until(`$('[data-k="depot:delivery"]')?.textContent.includes('Guards Breakaway A')`);
    assert.equal(await read(`!!$('[data-k="depot:exposed"]')`),false,'a confirmed guard clears the sale warning');
    assert.equal(await read("location.pathname.endsWith('/live')"), true);
    assert.equal(await read('window.shipmentFixture.writes'), 0);
    assert.equal(await read('window.shipmentFixture.orders.length'), sent);
    assert.deepEqual(b.problems, []);
    console.log('First Shipment · ' + view.w + '×' + view.h + ' · build, activate, guild quotes, resume work, reciprocal guard checks, escort comparison, patrol, no network writes');
  } finally { await b.close(); }
}

const site = await serveSite();
try {
  for (const view of [{ w: 1440, h: 900 }, { w: 390, h: 844, mobile: true }, { w: 640, h: 480 }, { w: 320, h: 740, mobile: true }]) await check(site, view);
} finally { await site.close(); }
