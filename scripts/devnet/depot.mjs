/* One Tank is initial inventory in a fresh genesis. Pass --exchange to
 * retire the delivered guard and buy a replacement from a second pilot. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { privateWorld, joinPilot } from './privateWorld.mjs';
import { sleep } from '../studio/cdp.mjs';

const handover=process.argv[2]==='--handover';
const exchange=handover || process.argv[2]==='--exchange';
assert.equal(process.argv.length,exchange?3:2,'Expected no arguments, --exchange or --handover');

await privateWorld(async world=>{
  const {api,query,address,seed,browser}=world;
  const guild='0-1', depot='12-1', coin='uguild.'+guild, bid=32000n, ask=40000n, revised=39000n;
  const yard=async()=>(await query('fleet-depot/'+depot)).view;
  const row=async()=> (await yard()).depot.listings.find(l=>l.typeId==='9');
  const vault=async id=>(await query('vault/'+id)).address;
  async function balance(id) {
    const {balances}=await api('/cosmos/bank/v1beta1/balances/'+await vault(id));
    return BigInt(balances.find(c=>c.denom===coin)?.amount || 0);
  }
  const mint=(...cmd)=>seed('alice','structs',...cmd);
  const leader=(await query('address/'+address('alice'))).playerId;
  const supply=(await query('player/'+leader)).Player.substationId;
  const fleet=async id=>(await query('fleet/'+id)).Fleet;
  const readHull=async id=>query('struct/'+id);
  await seed('bob','bank','send',address('bob'),await vault(guild),'2000000ualpha');
  await mint('guild-bank-mint','1000000','500000');
  await mint('vault-send',guild,depot,bid+coin);
  await mint('substation-fleet-depot-connect',depot,supply);
  await mint('fleet-depot-update-listing',depot,'9',String(bid),String(ask),'1');
  assert.equal(await balance(depot),bid);
  assert.equal(BigInt((await row()).stock),1n);
  console.log('Powered a funded Fleet Depot with one pre-stocked Tank.');

  const seller=await joinPilot(world,'Reef');
  const {pilot,press,until,read,click,committed}=seller;
  const snap=async name=>{
    const folder=process.env.STUDIO_DEPOT_SHOTS;
    if (exchange || !folder) return;
    await sleep(600);
    writeFileSync(folder+'/'+name+'.jpg',await browser.shot('jpeg',91));
  };
  await mint('vault-send',guild,pilot,ask+coin);
  assert.equal(await balance(pilot),ask);
  const home=await read('p.fleetId');
  const open=async({press,until,read}=seller)=>{
    await press('Bridge menu');
    await until("!!$('[data-k=save-recovery]') && !$('.toasts .toast')");
    await press('Fleet Depot');
    await until("!!$('.trade-station .fd-yard')");
    if (await read("!!$('.fd-detail')")) await press('depot:back');
    await press('depot:group:land');
    await press('depot:ship:9');
  };
  await open();
  await press('depot:mode:Buy');
  await press('depot:review');
  const terms=await until("$('.confirm-back')?.innerText");
  assert.match(terms,/0\.04 guild tokens/);
  assert.match(terms,/online .* land berth/);
  assert.doesNotMatch(terms,/\d+-\d+|structs1\w+|uguild|Slot \d/i);
  await click('.confirm-back .btn.ghost');
  assert.equal(await balance(pilot),ask);
  assert.equal(BigInt((await row()).stock),1n);
  // Change just the asking price while the player is reviewing the first
  // quote. A better offer is still a different agreement.
  await press('depot:review');
  assert.match(await until("$('.confirm-back')?.innerText"),/0\.04 guild tokens/);
  await mint('fleet-depot-update-listing',depot,'9',String(bid),String(revised),'1');
  await click('.confirm-back .btn.solid');
  await until("$('.fd-actions [role=status]')?.textContent.includes('quote changed')",8000);
  await until("$('.fd-offer')?.textContent.includes('0.039 guild tokens')",8000);
  assert.equal(await read("a.txq.jobs.some(j=>j.msgs.some(m=>m.typeUrl.includes('FleetDepot')))"),false);
  assert.equal(await balance(pilot),ask);
  assert.equal(BigInt((await row()).stock),1n);
  // Return through the vulnerable flagship, then actually take delivery
  // using the same berth the pilot saw when comparing plans.
  await press('Close');
  await press('tab-fleet');
  const flagship=(await fleet(home)).commandStruct;
  await press('pin-'+flagship);
  await press('order-cover');
  await press('cover-yard');
  await press('depot:escort:12-1:9');
  await until("$('.fd-actions')?.textContent.includes('Assign a guard after delivery')");
  await snap('shipyard-from-formation');
  await press('depot:review');
  assert.match(await until("$('.confirm-back')?.innerText"),/0\.039 guild tokens/);
  await click('.confirm-back .btn.solid');
  await committed('MsgFleetDepotBuy');
  await until("!$('.hl-drawer') && !!$('.voyage[data-field=guard]')",6000);
  assert.doesNotMatch(await read('document.body.innerText'),/Formation changed/i);
  const replacement=(await fleet(home)).land[0];
  assert.match(replacement,/^5-\d+$/);
  const {Struct:unit,structAttributes:state}=await readHull(replacement);
  assert.equal(unit.owner,pilot);
  assert.equal(unit.type,'9');
  assert.equal(unit.locationId,home);
  assert.equal(state.isOnline,true);
  assert.equal(await balance(pilot),ask-revised);
  assert.equal(await balance(depot),bid+revised);
  assert.equal(BigInt((await row()).stock),0n);
  await until("!!p.structs.get("+JSON.stringify(replacement)+")?.online");
  const inspection="a.screens().live.field?.inspectedId==="+JSON.stringify(replacement);
  const check=async key=>{
    const card=await until("$('[data-k=\""+key+"\"]')?.innerText",12000);
    assert.match(card,/Inspect Breakaway\s+Land · 75 W/i);
    assert.match(card,/Guards Spearpoint/i);
    assert.doesNotMatch(card,/\d+-\d+|structs1\w+|uguild|Slot \d/i);
    assert.doesNotMatch(await read('document.body.innerText'),/quote changed/i);
    await snap(key==='depot:delivery'?'last-delivery':'new-ship');
    await press(key);
    await until(inspection);
    assert.equal(await read('location.pathname'),'/live');
  };
  // The receipt should find the ship over the original flagship.
  // Looking at the delivery never volunteers the ship for guard duty.
  await until("$('.voyage[data-field=guard] [data-k=pin-"+replacement+"]')?.textContent.includes('Arrived')",10000);
  assert.match(await read("$('.hf-info').innerText"),/Breakaway arrived.*guard Spearpoint/is);
  assert.equal(await read("!!$('[data-k=commit-defend]')"),false);
  assert.doesNotMatch(await read("$('.toasts')?.textContent || ''"),/Order pending/);
  await snap('arrival-over-flagship');
  await press('pin-'+replacement);
  await until("!!$('[data-k=commit-defend]:enabled')");
  assert.match(await read("$('.hf-info').innerText"),/Breakaway.*intercept in Land/is);
  await snap('protect-flagship');
  await press('commit-defend');
  await committed('MsgStructDefenseSet');
  assert.ok((await readHull(flagship)).structDefenders.includes(replacement));
  await until("p.structs.get("+JSON.stringify(replacement)+")?.protectedStructIndex>0");
  await press('tab-now');
  await check('inspect-delivery');
  await snap('inspect-new-ship');
  await browser.send('Page.reload',{ignoreCache:true});
  await sleep(900);
  await until("p?.playerId==="+JSON.stringify(pilot)+" && !!$('.voyage[data-mode=command]') && !!p.fleet");
  await press('play-orders');
  await until("!!$('.hl-drawer .ho-job[data-state=success]')");
  const orders=await read("$('.hl-drawer').innerText");
  assert.match(orders,/Buy .*\s*Complete/i);
  assert.doesNotMatch(orders,/\d+-\d+|structs1\w+|uguild|Slot \d/i);
  await press('Close');
  await press('Bridge menu');
  await press('Fleet Depot');
  await check('depot:delivery');
  console.log('Old 0.04 offer refused. Paid 0.039 guild tokens and kept 0.001. Breakaway guards Spearpoint after reload.');
  assert.deepEqual(browser.problems,[]);
  if (exchange) {
    const {exchangeGuard}=await import('./exchange.mjs');
    await exchangeGuard(world,seller,{home,flagship,replacement,open,balance,fleet,readHull,yard,mint,
      guild,depot,coin,ask,bid,revised,handover});
  }
}, {prestock:true});
