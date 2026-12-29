/* Local, GET-only v0.24 fixtures. Queue intercepted before any order can leave. */
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { openBrowser, serveSite, sleep } from './cdp.mjs';
Object.assign(process.env, { VITE_GRASS_URL: 'off', VITE_LCD_URL: 'https://fixture.invalid',
  VITE_RPC_URL: 'https://fixture.invalid', VITE_RPC_WS_URL: 'wss://fixture.invalid/websocket' });

function init() {
  const original = window.fetch.bind(window);
  const p = { id: '1-1', name: 'Pilot', fleetId: '9-1', planetId: '2-1', substationId: '4-1', primaryAddress: 'structs1fixture' };
  const fleet = { id:p.fleetId, owner:p.id, locationId:p.planetId, locationType:'planet', status:'onStation', commandStruct:'5-1', land:[], air:[], water:[], space:[] };
  const src = { id: '4-2', owner: '1-2', name: 'Source' }, dest = { id: '4-1', owner: '1-7', name: 'Home' };
  const provider = { id: '10-1', substationId: src.id, rate: { amount: '2', denom: 'ualpha' }, accessPolicy: 'openMarket',
    capacityMinimum: '250000', capacityMaximum: '5000000', durationMinimum: '10', durationMaximum: '500000',
    rateCapacity: '250000', consumerCancellationPenalty: '0.1', providerCancellationPenalty: '0', owner: '1-2' };
  const a = { id: '6-1', type: 'providerAgreement', sourceObjectId: src.id, controller: p.id, destinationId: '' };
  const f = window.delivery = { writes: 0, jobs: [], rights: '2064', price: '2' };
  // Two of our offers share a single station with an unrelated outgoing
  // route. One customer has connected, the other is still being billed.
  const forge = {id:'4-3',name:'Forge',owner:p.id}, relay = {id:'4-4',name:'Relay',owner:'1-8'};
  const inlet = {id:'4-6',name:'Inlet',owner:'1-9'};
  const upstream={...provider,id:'10-4',substationId:inlet.id,owner:inlet.owner,accessPolicy:'closedMarket'};
  const selling = ['closedMarket','guildMarket'].map((accessPolicy,i)=>({
    ...provider, id:'10-'+(i+2), substationId:forge.id, owner:p.id, providerCancellationPenalty:'0.1', accessPolicy
  }));
  const feeds = [
    {id:'6-10',sourceObjectId:forge.id,destinationId:relay.id,controller:'1-8',type:'providerAgreement'},
    {id:'6-2',sourceObjectId:forge.id,destinationId:'',controller:'1-9',type:'providerAgreement'},
    {id:'6-4',sourceObjectId:forge.id,destinationId:'',controller:'1-7',type:'dynamic'},
    {id:'6-6',sourceObjectId:'1-8',destinationId:forge.id,controller:'1-8',type:'dynamic'},
    {id:'6-5',sourceObjectId:inlet.id,destinationId:forge.id,controller:'1-7',type:'providerAgreement'},
  ];
  const leases=selling.map((offer,i)=>({ id:'11-'+feeds[i].id.slice(2), owner:feeds[i].controller, allocationId:feeds[i].id,
    capacity:'1000000',providerId:offer.id,startBlock:'4900000',endBlock:i?'5001500':'5001000' }));
  leases.push({...leases[0],id:'11-5',owner:'1-7',allocationId:'6-5',providerId:upstream.id,endBlock:'5000350'});
  window.WebSocket = class { send() {} close() {} };
  window.fetch = async (url, opts) => {
    const u = new URL(url instanceof Request ? url.url : url, location.href);
    if ((opts?.method || url.method || 'GET') !== 'GET') { f.writes++; throw Error('GET only'); }
    if (u.origin === location.origin) return original(url, opts);
    const path = u.pathname, json = Response.json.bind(Response);
    if (path.endsWith('/fleet-depot/by-substation/'+src.id) && f.stock) {
      const qty=String(f.stock);
      if (f.wait) await new Promise(resolve=>{f.release=resolve;});
      return json({depots:[{
        guildId:'0-2',denom:'uguild.0-2',vaultAddress:'structs1fixture',supply:'8000000',
        draw:String(Number(qty)*400000),height:'5000000',depot:{id:'12-2',substationId:src.id,
          listings:[{typeId:'3',stock:qty,ask:'10',bid:'1',maximum:qty}]},
        fills:[{typeId:'3',bidQuantity:'0',askQuantity:qty}],
      }]});
    }
    if (path.startsWith('/structs/fleet-depot/by-substation/')) return json({depots:[]});
    if (path === '/structs/fleet') return json({ Fleet: [fleet] });
    if (path === '/structs/fleet/9-1') return json({ Fleet: fleet });
    if (path === '/structs/struct/5-1') return json({ Struct: { id:'5-1', type:'1', index:'1', owner:p.id, locationType:'fleet',
      locationId:p.fleetId, slot:'0', operatingAmbit:'space' }, structAttributes:{ status:'7', health:'3', isBuilt:true, isOnline:true } });
    if (path === '/structs/player') return json({ Player: [p,{id:'1-8',name:'Mira'},{id:'1-9',name:'Vesper'}] });
    if (path === '/structs/player/1-1') return json({ Player: p, gridAttributes: { capacity: '925000', structsLoad: f.connected?'1025000':'625000', load: '0' } });
    if (path === '/structs/owner/1-1/reactor-diversity') return json({ infusionInventoryComplete: true,
      stored: { ownerId: p.id }, storedCapacity: '925000', usablePrimaryCapacity: '925000' });
    if (path === '/structs/planet/2-1') return json({ Planet: { id: p.planetId, owner: p.id, status: 'active', land: ['5-15', '5-19'] } });
    if (path.startsWith('/structs/struct/5-')) {
      const id = path.split('/').pop(), type = id.slice(2);
      return json({ Struct: { id, type, index: type, owner: p.id, locationType: 'planet', locationId: p.planetId,
        slot: type === '15' ? '0' : '1', operatingAmbit: 'land' }, structAttributes: { status: type === '15' ? '3' : '7', health: '3' } });
    }
    if (path === '/structs/production/struct/5-15') return json({
      production: { playerId:p.id, structId:'5-15', planetId:p.planetId, kind:2, required:6, progress:5, solvedToday:false,
        online:false, attempt:'0', job:null, nextStep:6, activationBlocker:'', submissionBlocker:'inactive', underRaid:false, hasOre:true },
      window: { height:'5000000', day:'55', deadline:String(Math.floor(Date.now()/1000)+3600), rules:{mineSteps:6,refineSteps:6} }
    });
    if (path === '/structs/substation') return json({ Substation: [src, dest, forge, relay, inlet] });
    if (path === '/structs/substation/4-6') return json({Substation:inlet,gridAttributes:{capacity:'2000000',load:'1000000',
      connectionCapacity:'800000',connectionCount:'1',connectionCapacityMaximum:'0'}});
    if (path === '/structs/substation/4-3') return json({Substation:forge,gridAttributes:{capacity:'4000000',load:'3000000',
      connectionCapacity:'300000',connectionCount:'2',connectionCapacityMaximum:'0'}});
    if (path === '/structs/substation/4-4') return json({Substation:relay,gridAttributes:{capacity:'1000000',load:'0',
      connectionCapacity:'225000',connectionCount:'4',connectionCapacityMaximum:'0'}});
    if (path.startsWith('/structs/substation/')) {
      const home = path.endsWith('1');
      return json({ Substation: home ? dest : src, gridAttributes: { capacity: home ? f.connected?'1000000':'0' : '10000000', load: home?'0':'1000000',
        connectionCapacity: home ? f.connected?'225000':'0' : '8000000', connectionCount: home ? f.joined?'5':'4' : '1', connectionCapacityMaximum: '0' } });
    }
    const supplier={...provider,closing:!!f.closing,providerCancellationPenalty:'0.1'};
    if (path === '/structs/provider') {
      const listed=f.guild ? {...provider,rate:{...provider.rate,denom:'uguild.0-999'}} : supplier;
      return json({ Provider: [listed,...selling,upstream] });
    }
    const offer=[...selling,upstream].find(o=>path==='/structs/provider/'+o.id);
    if (offer) return json({Provider:offer,gridAttributes:{load:'1000000'}});
    if (path === '/structs/provider/10-1') return json({ Provider: { ...supplier, rate: { ...provider.rate, amount: f.price } }, gridAttributes: { load: '1000000' } });
    const rental={ id: '11-1', owner: p.id, allocationId: a.id,
      capacity: '1000000', providerId: provider.id, startBlock: '4900000', endBlock:f.end || '5001000' };
    if (path === '/structs/agreement') return json({Agreement:[rental,...leases]});
    if (path === '/structs/agreement/11-1') return json({Agreement:rental});
    const routed=f.connected?{...a,destinationId:dest.id}:a;
    if (path === '/structs/allocation') return json({ Allocation: [routed,...feeds] });
    const feed=feeds.find(x=>path==='/structs/allocation/'+x.id);
    if (feed) return json({Allocation:feed,gridAttributes:{power:feed.id==='6-6'?'3000000':'1000000'}});
    if (path === '/structs/allocation/6-1') { f.reads=(f.reads||0)+1; return json({ Allocation: f.rerouted?{...a,destinationId:f.connected?relay.id:dest.id}:routed, gridAttributes: { power: '1000000' } }); }
    if (path === '/structs/vault/1-1') return json({ ownerId: p.id, address: 'structs1vault', provisioned: true });
    if (path === '/structs/address/structs1fixture') return json({ address: p.primaryAddress, playerId: p.id, permissions: f.rights });
    if (path.includes('/spendable_balances/')) return json({ balances: [{ denom: 'ualpha', amount: '8400000' }] });
    if (path.endsWith('/blocks/latest')) return json({ block: { header: { height: '5000000', time: new Date().toISOString() } } });
    return json({});
  };
}

const site = await serveSite();
async function check(view) {
  const browser = await openBrowser(view, { siteBase: site.base, init: 'localStorage.setItem("structs.muted","1");(' + init.toString() + ')()',
    flags: ['--mute-audio','--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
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
  const tap = async selector => {
    const at = await until(`(async () => {
      const el = $(${JSON.stringify(selector)});
      if (!el || el.disabled) return null;
      el.scrollIntoView({ block:'center', inline:'nearest', behavior:'instant' });
      // Verify the hit target after scrolling and after the next layout.
      await new Promise(requestAnimationFrame);
      if (!el.isConnected || el.disabled) return null;
      const box = el.getBoundingClientRect(), x = box.x + box.width / 2, y = box.y + box.height / 2;
      return el.contains(document.elementFromPoint(x,y)) ? {x,y} : null;
    })()`);
    if (view.mobile) {
      await browser.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
      await browser.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      for (const type of ['mousePressed', 'mouseReleased']) await browser.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
    }
    await sleep(160);
  };
  const snap = async name => {
    if (!process.env.STUDIO_TRADE_SHOTS) return;
    await sleep(700);
    writeFileSync(process.env.STUDIO_TRADE_SHOTS + '/' + name + '-' + view.w + '.jpg', await browser.shot('jpeg', 91));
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
    await read("delivery.price='2'");
    await read(`(() => {
      const x=window.__structs;
      Object.assign(x.live,{height:5000000,state:'live',lastBlockAt:Date.now()});
      Object.assign(x.empire.commander,{readAt:Date.now(),readHeight:5000000});
      x.empire.emit();
      x.navigate('/live');
    })()`);
    await until("!!$('.voyage[data-mode=command]')",30000);
    await tap('[data-k=tab-home]');
    await until("!!$('[data-k=pin-5-15]')");
    await sleep(600); // Wait for the camera to finish its move to Land.
    await tap('[data-k=pin-5-15]');
    await tap('[data-k=rig-support]');
    await tap('[data-k=power-grid]');
    await until("$('.trade-station .eco-item')?.innerText.includes('25 W spare with Greybox')");
    await snap('grid');
    assert.doesNotMatch(await read("$('.trade-station').innerText"), /\d+-\d+|structs1fixture/);
    await tap('[data-k="form:cn:6-1"]');
    await tap('.trade-station .eco-form button');
    await until("!!$('.confirm-back')");
    assert.doesNotMatch(await read("$('.confirm-back').innerText"), /\d+-\d+|structs1fixture/);
    await tap('.confirm-back .btn.ghost');
    await tap('.trade-tabs button:nth-child(2)');
    await tap('[data-k="form:rent:10-1"]');
    await until("$('.offer .eco-preview')?.textContent.includes('25 W spare')");
    assert.doesNotMatch(await read("$('.trade-station').innerText"), /\d+-\d+|structs1fixture/);
    assert.match(await read("$('.offer .eco-preview').innerText"),/If one more pilot joins · 180 W each · 20 W short/);
    await tap('[data-k="size-10-1-1250000"]');
    await until("$('.offer .eco-preview')?.textContent.includes('If one more pilot joins · 225 W each · 25 W spare')");
    assert.equal(await read("$('.offer input[aria-label=Power]').value"),'1.25');
    assert.match(await read("$('.offer .eco-preview').innerText"),/pay now 0\.54 alpha/i);
    assert.equal(await read("!!$('.confirm-back')"),false);
    if (process.env.STUDIO_TRADE_SHOTS) await until("!$('.toasts .toast')");
    await snap('reserve');
    await tap('[data-k="size-10-1-1000000"]');
    await until("$('.offer .eco-preview')?.textContent.includes('180 W each · 20 W short')");
    assert.match(await read("$('.offer .eco-preview').innerText"),/pay now 0\.432 alpha/i);
    assert.equal(await read('delivery.jobs.length'),1);
    await snap('rent');
    await read('Object.assign(delivery,{stock:19,wait:true})');
    await tap('.trade-station .eco-form button');
    await until("!!delivery.release");
    await tap('[data-k="size-10-1-1250000"]');
    await read('delivery.wait=false,delivery.release()');
    await sleep(250);
    assert.equal(await read("!!$('.confirm-back')"),false,'Quote was for a different amount');
    await tap('[data-k="size-10-1-1000000"]');
    await tap('.trade-station .eco-form button');
    await until("!!$('.confirm-back')");
    assert.match(await read("$('.confirm-back').innerText"), /Billing starts before you connect/);
    assert.match(await read("$('.confirm-back').innerText"), /Supplier · One depot would be 600 W short/);
    assert.doesNotMatch(await read("$('.confirm-back').innerText"), /\d+-\d+|structs1fixture/);
    assert.match(await read("$('.confirm-back details').textContent"), /structs1fixture.*10-1/);
    await snap('supplier-yard');
    // A live refresh can replace the market rows behind an open offer.
    // Joining a station changes the recipient's share without changing price.
    await read(`(() => {
      delivery.joined=true;
      const {live}=window.__structs;
      const tx={height:live.height,hash:'ab'.repeat(32),time:Date.now(),signer:'structs1fixture',events:[]};
      for (const receive of [...live.txL]) receive(tx);
    })()`);
    await until("$('.trade-balance')?.textContent.includes('5 connected') && $('.offer .eco-preview')?.textContent.includes('20 W short')");
    assert.match(await read("$('.confirm-back .trade-result').innerText"), /25 W spare/);
    await tap('.confirm-back .btn.solid');
    await until("document.body.textContent.includes('This grid changed')");
    assert.equal(await read('delivery.jobs.length'),1);
    await read('delivery.joined=false');
    await tap('.trade-tools button:first-child');
    await until("$('.trade-balance')?.textContent.includes('4 connected') && $('.offer .eco-preview')?.textContent.includes('25 W spare')");
    await tap('.trade-station .eco-form button');
    await until("!!$('.confirm-back')");
    await read('delivery.stock=18');
    await tap('.confirm-back .btn.solid');
    await until("document.body.textContent.includes('Depot power changed')");
    assert.equal(await read('delivery.jobs.length'),1);
    await read('delivery.stock=0');
    await tap('[data-k=trade-supplying]');
    await until("$('.supplier')?.innerText.includes('600 W spare')");
    assert.match(await read("$('.supplier .supply-test').innerText"),/Mira’s 1 kW rental at risk/);
    await tap('[data-k=next-expiry]');
    await until("$('.supplier .supply-test')?.textContent.includes('1 kW returns')");
    const report=await read("$('.supplier').innerText");
    assert.match(report,/2 kW committed by you.*1 kW on other routes/);
    assert.match(report,/Inlet.*1 kW supply ends in ~9m.*first rental ends in ~27m/);
    assert.match(report,/Closed to new rentals/);
    assert.match(report,/Permission required/);
    assert.match(report,/Relay.*225 W → 0 W each/);
    assert.match(report,/Unconnected · Still billed/);
    assert.doesNotMatch(report,/\d+-\d+|structs1fixture/);
    assert.equal(await read("document.querySelectorAll('.supplier .trade-balance').length"),1);
    await snap('supplier');
    await tap('[data-k=test-loss]');
    await until("$('.supplier .supply-test')?.textContent.includes('1 kW rental at risk')");
    assert.match(await read("$('.supplier .supply-test').innerText"), /333\.334 W/);
    assert.match(await read("$('.supplier [data-affected=true]').innerText"), /0\.008 Alpha unused \+ 0\.08 Alpha penalty/);
    assert.equal(await read("document.querySelectorAll('.supplier [data-affected=true]').length"),1);
    await snap('supply-loss');
    await tap('[data-k=review-backup]');
    await until("!!$('.confirm-back')");
    const routing=await read("$('.confirm-back').innerText");
    assert.match(routing,/1 kW to Forge.*300 W → 750 W each/);
    assert.doesNotMatch(routing,/\d+-\d+|structs1fixture/);
    // The detached feed was connected elsewhere while this pilot reviewed
    // the reinforcement. Even this exact previously valid order must fail.
    await read('delivery.rerouted=true');
    await tap('.confirm-back .btn.solid');
    await until("document.body.textContent.includes('Feed changed')");
    assert.equal(await read('delivery.jobs.length'),1);
    await until("!$('[data-k=review-backup]') && $('.trade-station').innerText.includes('feed is unavailable')");
    await snap('interrupted-route');
    await tap('[data-k=trade-power]');
    await until("$('.eco-item')?.textContent.includes('Feed unavailable')");
    assert.equal(await read(`!!$('[data-k="form:cn:6-1"]')`),false);
    // The directory still reports a free feed. A fresh lookup of the
    // individual route must agree before either control comes back.
    const reads=await read('delivery.reads');
    await tap('.trade-tools button:first-child');
    await until(`delivery.reads>${reads} && $('.eco-item')?.textContent.includes('Feed unavailable')`);
    assert.equal(await read(`!!$('[data-k="form:cn:6-1"]')`),false);
    await read('delivery.rerouted=false');
    await tap('.trade-tools button:first-child');
    await until(`!!$('[data-k="form:cn:6-1"]')`);
    assert.equal(await read("!!$('.trade-station .eco-form button')"),false);
    await tap('[data-k=trade-supplying]');
    await until("!!$('[data-k=review-backup]')");
    // A spare rental expiring at the same moment as the inlet offers
    // no protection, even if it can be connected right now.
    await read("delivery.end='5000350'");
    await tap('.trade-tools button:first-child');
    await until("$('.supply-test')?.innerText.includes('ends too soon')");
    assert.equal(await read("!!$('[data-k=review-backup]')"),false);
    await read("(()=>{const el=$('.supplier select');el.selectedIndex=1;el.dispatchEvent(new Event('change'));})()");
    await until("$('.supplier .supply-test')?.textContent.includes('3 outgoing feeds at risk')");
    assert.equal(await read("!!$('[data-k=review-backup]')"),false);
    assert.equal(await read("document.querySelectorAll('.supplier [data-affected=true]').length"),2);
    assert.equal(await read("!!$('.confirm-back')"),false);
    assert.equal(await read("$('.hl-drawer').scrollWidth<=$('.hl-drawer').clientWidth+1"),true);
    await tap('[data-k=next-expiry]');
    await until("$('.supplier .supply-test')?.textContent.includes('1 kW returns')");
    // No bank metadata is available for this issuer. Keep the precise
    // token price readable, with exact identities reserved for review.
    await read('delivery.guild=true');
    await tap('[data-k=trade-market]');
    await tap('.trade-tools button:first-child');
    await until("$('.trade-station .offer .eco-big')?.innerText.includes('Guild tokens')");
    assert.doesNotMatch(await read("$('.trade-station').innerText"), /\d+-\d+|uguild|structs1fixture/);
    // Returning a connected rental can take the colony offline. Cancel
    // once, then change its destination during review. Neither can queue.
    const endRental='[data-k="end-rental:11-1"]';
    await read("Object.assign(delivery,{connected:true,guild:false,end:'5001000',rights:'2068'})");
    await tap('[data-k=trade-power]');
    await tap('.trade-tools button:first-child');
    await until("$('.trade-station .eco-item')?.innerText.includes('Your colony would lose power')");
    await tap(endRental);
    await until("!!$('.confirm-back')");
    const warning=await read("$('.confirm-back').innerText");
    assert.match(warning,/225 W → 0 W each.*Your colony would lose power/);
    assert.match(warning,/0\.0072 Alpha back · 0\.0008 Alpha fee/);
    assert.doesNotMatch(warning,/\d+-\d+|structs1fixture/);
    assert.match(await read("$('.confirm-back details').textContent"),/structs1fixture.*11-1.*6-1/);
    if (process.env.STUDIO_TRADE_SHOTS) await until("!$('.toasts .toast')");
    await snap('end-rental');
    await tap('.confirm-back .btn.ghost');
    assert.equal(await read('delivery.jobs.length'),1);
    await tap(endRental);
    await read('delivery.rerouted=true');
    await tap('.confirm-back .btn.danger');
    await until("$('.trade-station .eco-item')?.innerText.includes('Refresh to check the return')");
    assert.equal(await read(`!!$(${JSON.stringify(endRental)})`),false);
    assert.equal(await read('delivery.jobs.length'),1);
    // A supplier being retired owes the consumer its penalty. The
    // player receives the unused amount too, and pays no exit fee.
    await read('Object.assign(delivery,{rerouted:false,closing:true})');
    await tap('.trade-tools button:first-child');
    await until("$('.trade-station .eco-item')?.innerText.includes('Supplier closing')");
    if (process.env.STUDIO_TRADE_SHOTS) await until("!$('.toasts .toast')");
    await snap('supplier-closing');
    await tap(endRental);
    await until("!!$('.confirm-back')");
    const offer=await read("$('.confirm-back').innerText");
    assert.match(offer,/0\.088 Alpha back .*0\.008 Alpha unused \+ 0\.08 Alpha compensation.*No exit fee/);
    assert.doesNotMatch(offer,/\d+-\d+|structs1fixture/);
    await tap('.confirm-back .btn.danger');
    await until("!$('.trade-station') && !!$('.voyage') && location.pathname.endsWith('/live')");
    assert.equal(await read('delivery.jobs.length'),2);
    assert.deepEqual(await read('delivery.jobs[1].msgs'),[{typeUrl:'/structs.structs.MsgAgreementClose',value:{agreementId:'11-1'}}]);
    assert.equal(await read('delivery.jobs[1].opts.review.exit.feed'),'6-1');
    assert.equal(await read('delivery.writes'), 0);
    assert.deepEqual(browser.problems, []);
    console.log('Delivery · '+view.w+' · rentals, next pilot, routing, provider expiry, lost supply, changed route, early return and supplier closing · no writes');
  } finally { await browser.close(); }
}
try {
  for (const view of [{ w: 1440, h: 900 }, { w: 390, h: 844, mobile: true }]) await check(view);
} finally { await site.close(); }
