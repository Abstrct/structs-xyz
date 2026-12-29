/* One pilot buys, routes and ends power on a disposable v0.24.0 node.
 * Compare both kinds of early settlement with quotes, committed heights,
 * actual vault balances, the receiving grid, and in-game order history. */
import assert from 'node:assert/strict';
import { privateWorld, joinPilot } from './privateWorld.mjs';

function share(g) {
  const count=BigInt(g.connectionCount);
  assert.ok(count>0n);
  const cap=BigInt(g.connectionCapacityMaximum);
  const split=(BigInt(g.capacity)*9n/10n-BigInt(g.load))/count;
  const expected=cap>0n && split>cap ? cap : split;
  assert.equal(BigInt(g.connectionCapacity),expected);
  return expected;
}

// Parse the price seen by the player independently of the quote code.
function micro(amount) {
  const [whole,fraction='']=amount.split('.');
  return BigInt(whole+fraction.padEnd(6,'0'));
}

await privateWorld(async ({browser,base,api,query,address,seed,receipt})=>{
  const station=async id=>(await query('substation/'+id)).gridAttributes;
  const balance=async address=>BigInt((await api('/cosmos/bank/v1beta1/balances/'+address)).balances.find(c=>c.denom==='ualpha')?.amount || 0);
  const providers=async()=> (await query('provider')).Provider;
  const agreements=async()=> (await query('agreement')).Agreement || [];
  const allocations=async()=> (await query('allocation')).Allocation || [];
  const yard=async()=> (await query('fleet-depot/12-1')).view;

  async function supplier() {
    const seller=(await query('address/'+address('tp0'))).playerId;
    await seed('tp0','structs','allocation-create',seller,'1400000','--allocation-type','dynamic');
    const supply=(await allocations()).find(a=>a.sourceObjectId===seller && !a.destinationId);
    assert.ok(supply,'Separate source feed');
    await seed('tp0','structs','substation-create',seller,supply.id);
    const source=(await query('allocation/'+supply.id)).Allocation.destinationId;
    // Allow the local officer to power the same stored hull from the
    // seller's station first. The sale draws on it before any routing.
    const officer=(await query('address/'+address('alice'))).playerId;
    await seed('tp0','structs','permission-grant-on-object',source,officer,'1024');
    await seed('alice','structs','substation-fleet-depot-connect','12-1',source);
    assert.equal(share(await station(source)),1260000n);
    assert.equal((await yard()).shortage,'0');
    await seed('tp0','structs','provider-create',source,'2ualpha','open-market','0.1','0.1',
      '250000','1000000','10','500000','--rate-capacity','250000');
    const offer=(await providers()).find(p=>p.owner===seller && p.substationId===source);
    assert.equal(offer.rateCapacity,'250000');
    return offer;
  }

  const offer=await supplier();
  const {read,until,click,press,committed,pilot}=await joinPilot({browser,base,receipt});
  const openPower=async tab=>{
    await press('Bridge menu');
    await until("!!$('.hl-drawer [data-k=power]')",8000);
    await press('power');await press(tab);
    await until("!!$('.trade-station .trade-tabs')");
  };
  const account=(await query('vault/'+pilot)).address;
  const destination=(await query('player/'+pilot)).Player.substationId;
  assert.ok(destination && destination!==offer.substationId);
  await seed('bob','bank','send',address('bob'),account,'8000000ualpha');
  const before=await balance(account), original=await station(destination);
  const load=async()=>BigInt((await query('provider/'+offer.id)).gridAttributes.load);
  assert.equal(await load(),0n);
  async function buy(suppliesYard=false) {
    const before=await balance(account);
    await openPower('power-trade');
    await press('form:rent:'+offer.id);
    await until("!!$('.offer input[aria-label=Power]')");
    await read("['Power','Time'].forEach(k=>{const x=$('.offer input[aria-label='+k+']');x.value='1';x.dispatchEvent(new Event('input'));})");
    await click('.offer .eco-form button');
    const consent=await until("$('.confirm-back')?.innerText");
    assert.match(consent,/Billing starts before you connect/);
    assert.match(consent,/Ending early costs 10%/);
    if (suppliesYard) assert.match(consent,/Supplier · One depot would be 40 W short.*sabotaged/is);
    else assert.doesNotMatch(consent,/sabotage|unverified/i);
    const price=consent.match(/Pay (\d+(?:\.\d{1,6})?) Alpha now/);
    assert.ok(price,consent);
    await click('.confirm-back .btn.solid');
    const start=await committed('MsgAgreementOpen');
    const rental=(await agreements()).find(a=>a.owner===pilot && a.providerId===offer.id);
    assert.equal(rental.capacity,'1000000');
    assert.equal(BigInt(rental.startBlock),start);
    const end=BigInt(rental.endBlock), cost=8n*(end-start);
    assert.equal(micro(price[1]),cost);
    assert.equal(await balance(account),before-cost);
    return {rental,cost,start,end,consent};
  }
  const {rental,cost,start,end,consent}=await buy(true);
  assert.equal(await load(),1000000n);
  const feed=async()=> (await query('allocation/'+rental.allocationId)).Allocation;
  assert.equal((await feed()).destinationId,'');
  assert.equal(share(await station(destination)),share(original));
  assert.equal(share(await station(offer.substationId)),260000n);
  const sellerYard=await yard();
  assert.equal(sellerYard.shortage,'40000');
  assert.equal(sellerYard.depot.listings.find(x=>x.typeId==='9').stock,'1');
  await seed('alice','structs','substation-fleet-depot-disconnect','12-1',offer.substationId);
  console.log('Supplier · the stored Breakaway lost cover by 40 W when the rental began, before delivery');
  console.log('Purchase · '+cost+' µAlpha debited, service started, no delivery yet');

  await openPower('power-grid');
  await press('form:cn:'+rental.allocationId);
  await click('.eco-form button');
  const routing=await until("$('.confirm-back')?.innerText");
  await click('.confirm-back .btn.solid');
  await committed('MsgSubstationAllocationConnect');
  assert.equal((await feed()).destinationId,destination);
  const connected=await station(destination);
  assert.equal(BigInt(connected.capacity),BigInt(original.capacity)+1000000n);
  assert.ok(share(connected)>share(original));

  // Leave the bridge after delivery. A new member joins while this pilot
  // is away. The return report should lead back to the new share.
  await read('a.empire.refresh(p.playerId)');
  await until("a.screens().live.returning?.last?.grid==='"+share(connected)+"'");
  await read("a.navigate('/helion')");
  await until("!$('.voyage') && !!$('.helion')");
  const validator=(await api('/cosmos/staking/v1beta1/validators')).validators[0].operator_address;
  const guild=(await query('guild/0-1')).Guild;
  await seed('tp2','staking','delegate',validator,'500000ualpha');
  await seed('tp2','structs','guild-membership-join',guild.id,guild.primaryReactorId+'-'+address('tp2'));
  const shared=await station(destination);
  assert.equal(Number(shared.connectionCount),Number(connected.connectionCount)+1);
  assert.ok(share(shared)<share(connected));
  const kw=g=>Number(share(g))/1e6+' kW';
  for (const projection of [consent,routing]) {
    assert.ok(projection.includes(kw(connected)+' each'),projection);
    assert.ok(projection.includes('If one more pilot joins · '+kw(shared)+' each'),projection);
  }
  console.log('Station · '+[original,connected,shared].map(share).join(' → ')+' mW per connection');

  await read('a.empire.refresh(p.playerId)');
  await read("a.navigate('/live')");
  await until("!!$('.voyage[data-mode=command]') && !!a.screens().live.returning?.report?.station",15000);
  await press('Log');
  await until("!!$('[data-k=return-power]')");
  assert.ok((await read("$('.hl-drawer').innerText")).includes('Grid share · '+kw(connected)+' → '+kw(shared)));
  await press('return-power');
  await until("$('.supply-view')?.innerText.includes('"+kw(shared)+" grid')");
  assert.equal(await read('a.txq.active.length'),0);
  await press('power-grid');
  await until("!!$('.trade-station .trade-tabs')");
  const button='end-rental:'+rental.id;
  await press(button);
  const preliminary=await until("$('.confirm-back')?.innerText");
  assert.match(preliminary,/Alpha fee/);
  assert.doesNotMatch(preliminary,/sabotage|unverified/i);
  await click('.confirm-back .btn.ghost');
  assert.equal(await balance(account),before-cost);
  assert.equal((await feed()).destinationId,destination);
  await press('Close');

  // A sixth connection is a yard. The officer can commit the station's
  // spare power before this pilot stops paying for the only feed keeping
  // the stored ship safe. The rental itself still belongs to this pilot.
  await seed('alice','structs','substation-fleet-depot-connect','12-1',destination);
  const free=BigInt(shared.capacity)*9n/10n-BigInt(shared.load);
  await seed('alice','structs','allocation-create',destination,String(free-1800000n),'--allocation-type','dynamic');
  const outgoing=(await allocations()).find(a=>a.sourceObjectId===destination && !a.destinationId);
  assert.ok(outgoing);
  assert.equal(share(await station(destination)),300000n);
  assert.equal((await yard()).shortage,'0');
  await openPower('power-grid');
  await press(button);
  const loss=await until("$('.confirm-back')?.innerText");
  assert.match(loss,/6 connected · 300 W → 150 W each.*depot would be 150 W short.*sabotaged/is);
  const amounts=loss.match(/≈ ([\d.]+) Alpha back · ([\d.]+) Alpha fee/);
  assert.ok(amounts,loss);
  const quoted=micro(amounts[1]), charge=micro(amounts[2]);
  assert.equal(charge,(quoted+charge+9n)/10n);
  await click('.confirm-back .btn.danger');
  const closed=await committed('MsgAgreementClose');
  assert.ok(closed>start && closed<end);
  const unused=(end-closed)*8n, fee=(unused+9n)/10n, refund=unused-fee;
  assert.ok(quoted>=refund && quoted+charge<=cost);
  assert.equal(await balance(account),before-cost+refund);
  assert.equal(await load(),0n);
  assert.ok(!(await agreements()).some(a=>a.id===rental.id));
  assert.ok(!(await allocations()).some(a=>a.id===rental.allocationId));
  const exposed=await yard();
  assert.equal(exposed.shortage,'150000');
  assert.equal(exposed.depot.listings.find(x=>x.typeId==='9').stock,'1');
  await seed('alice','structs','allocation-delete',outgoing.id);
  assert.equal((await yard()).shortage,'0');
  await seed('alice','structs','substation-fleet-depot-disconnect','12-1',destination);
  const final=await station(destination);
  assert.equal(BigInt(final.capacity),BigInt(shared.capacity)-1000000n);
  assert.ok(share(final)<share(shared));
  assert.ok(preliminary.includes(shared.connectionCount+' connected · '+kw(shared)+' → '+kw(final)+' each'),preliminary);
  console.log('Depot · sixth connection lost 150 W as forecast. Restoring the station cleared the shortage.');
  const checkOutcome=async count=>{
    await press('play-orders');
    await until("!!$('.hl-drawer .ho-job[data-state=success]')");
    const history=await read("Array.from(document.querySelectorAll('.hl-drawer .ho-job[data-state=success]'),el=>el.innerText)");
    assert.equal(history.filter(x=>/End rental\s*Complete/i.test(x)).length,count,history.join(', '));
    assert.equal(history.filter(x=>/Rent from .*\s*Complete/i.test(x)).length,count);
    assert.equal(history.filter(x=>/Connect power\s*Complete/i.test(x)).length,1);
    assert.doesNotMatch(history.join(' '),/\b\d+-\d+\b|structs1\w+|MsgAgreement/);
    await press('Close');
    await openPower('power-grid');
    const grid=await read("$('.trade-station').innerText");
    assert.match(grid,/No spare feeds/);
    assert.doesNotMatch(grid,/End rental|Still billed|Supply ending/i);
    assert.ok(grid.includes(final.connectionCount+' connected · '+kw(final)+' each'),grid);
    await press('Close');
  };
  await checkOutcome(1);
  console.log('Return · '+refund+' µAlpha back, '+fee+' fee, '+(closed-start)+' blocks paid, '+kw(final)+' each, no live rental or feed');

  // The same crew with a heavy outgoing load can cover five pilots but
  // not six. Pricing the extra headroom must not buy anything.
  const divert=BigInt(final.capacity)*9n/10n-BigInt(final.load)-420000n;
  const saved=await balance(account);
  await seed('alice','structs','allocation-create',destination,String(divert),'--allocation-type','dynamic');
  const reserve=(await allocations()).find(a=>a.sourceObjectId===destination && !a.destinationId);
  assert.ok(reserve);
  assert.equal(share(await station(destination)),84000n);
  await openPower('power-trade');
  const warning=await read("$('.trade-balance').innerText");
  assert.match(warning,/If one more pilot joins · 70 W each · 5 W short/i);
  await press('form:rent:'+offer.id);
  await press('size-'+offer.id+'-250000');
  const preview=await read("$('.offer .eco-preview').innerText");
  assert.match(preview,/If one more pilot joins · 107\.5 W each · 32\.5 W spare/i);
  assert.equal(await read("!!$('.confirm-back')"),false);
  assert.equal(await balance(account),saved);
  assert.equal((await agreements()).length,0);
  await press('Close');
  await seed('alice','structs','allocation-delete',reserve.id);
  assert.equal(share(await station(destination)),share(final));
  console.log('Next pilot · five connected, 5 W short with six. Previewed 250 W extra for 32.5 W to spare. No spending.');

  // Keep this pilot's second rental alive during a provider's batched
  // shutdown. The older agreement is removed by the first batch. The new
  // one must get the provider's compensation even if the pilot ends it.
  const other=(await query('address/'+address('tp1'))).playerId;
  const otherVault=(await query('vault/'+other)).address;
  await seed('bob','bank','send',address('bob'),otherVault,'1000000ualpha');
  await seed('tp1','structs','agreement-open',offer.id,'10000','250000');
  const closing=await buy();
  const paid=await balance(account);
  assert.equal(await load(),1250000n);
  await seed('tp0','structs','provider-delete',offer.id,'--batch-size','1');
  const row=(await providers()).find(p=>p.id===offer.id);
  assert.equal(row.closing,true);
  assert.equal(await load(),1000000n);
  assert.deepEqual((await agreements()).map(a=>a.id),[closing.rental.id]);
  await openPower('power-grid');
  await press('end-rental:'+closing.rental.id);
  const ending=await until("$('.confirm-back')?.innerText");
  assert.match(ending,/Supplier closing/);
  assert.match(ending,/No exit fee/);
  assert.match(ending,/No power delivered/);
  const payout=ending.match(/≈ ([\d.]+) Alpha back \(([\d.]+) Alpha unused \+ ([\d.]+) Alpha compensation/);
  assert.ok(payout,ending);
  const quote=micro(payout[1]), unspent=micro(payout[2]), bonus=micro(payout[3]);
  assert.equal(quote,unspent+bonus);
  assert.equal(bonus,(closing.cost-unspent)/10n);
  await click('.confirm-back .btn.danger');
  const last=await committed('MsgAgreementClose');
  assert.ok(last>closing.start && last<closing.end);
  const remaining=(closing.end-last)*8n, compensation=(last-closing.start)*8n/10n;
  assert.ok(compensation>0n && remaining+compensation<=quote);
  assert.equal(await balance(account),paid+remaining+compensation);
  assert.equal(await load(),0n);
  assert.equal((await agreements()).length,0);
  assert.ok(!(await allocations()).some(a=>a.id===closing.rental.allocationId));
  assert.equal(share(await station(destination)),share(final));
  await checkOutcome(2);
  await seed('tp0','structs','provider-delete',offer.id);
  assert.ok(!(await providers()).some(p=>p.id===offer.id));
  assert.deepEqual(browser.problems,[]);
  console.log('Supplier closing · '+remaining+' µAlpha unused + '+compensation+' compensation, no fee, supply retired');
},{prestock:true});
