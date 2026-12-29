/** Offline v0.24 fixtures. No key, real account or transaction needed. */
import assert from 'node:assert/strict';
import { firstShipment, hasCommissioned, shipmentStage, trackShipment } from '../src/game/depot';
import { txq, type TxJob } from '../src/wallet/queue';
import { matchesReview } from '../src/wallet/orderReview';
import { validateMsg } from '../src/wallet/encode';
import { empire, type PlayerState } from '../src/game/empire';
import { typeOf } from '../src/data/catalogue';
import { readView, verifySaleHull, prepareOrder, reviewOrder, terms, saleReady, saleReview, saleStillReady, supplyAt, validDepot, QUOTE_MS, type View, type Quote } from '../src/ui/economy/depotData';
import { LCD_URL, type StructFull } from '../src/chain/lcd';
import { checkBid, otherBids, yardPlan } from '../src/ui/economy/yardPlans';
import { callsign } from '../src/game/callsign';
import { arrivedHull, exposedWard, formation } from '../src/ui/economy/depotArrival';

const memory = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: (k: string) => memory.get(k), setItem: (k: string, v: string) => memory.set(k, v) } });
const pid = '1-7', actor = { playerId: pid, address: 'structs1fixture' };
function fixture(index: number): View {
  return {
    depot: { id: '12-' + index, substationId: '4-1', listings: [{ typeId: '9', bid: '90', ask: '100', maximum: '10', stock: '5' }] },
    guildId: '0-' + index, denom: 'uguild.0-' + index, vaultAddress: 'structs1vault' + index, supply: '3000000', draw: '1500000',
    height: '500', fills: [{ typeId: '9', bidQuantity: '2', askQuantity: '4' }],
  };
}
const source = readView(fixture(1)), receiver = readView(fixture(2)), tank = source.rows[0];
// A 3D construction preview can outlive the price a player saw. Compare
// only the original yard's tokens and list viable alternatives separately.
const plan = yardPlan(source,tank);
assert.equal(checkBid(plan,[receiver,source]).status,'same');
assert.equal(checkBid(plan,[{...source,rows:[{...tank,bid:89n}]}]).status,'lower');
assert.equal(checkBid(plan,[{...source,rows:[{...tank,bid:91n}]}]).status,'higher');
assert.equal(checkBid(plan,[receiver]).status,'unknown');
assert.equal(checkBid(plan,[{...source,denom:receiver.denom}]).status,'unknown');
assert.equal(checkBid(plan,[{...source,height:499n}]).status,'unknown');
for (const loss of [{powered:false},{supply:source.draw+299999n},{rows:[{...tank,stock:tank.maximum}]},
  {rows:[{...tank,take:0n}]},{rows:[]}]) {
  const closed={...source,...loss};
  assert.equal(checkBid(plan,[closed]).status,'closed');
  assert.deepEqual(otherBids([closed,receiver],receiver.id,9),[]);
}
assert.deepEqual(otherBids([source,receiver],source.id,9),[{yard:receiver,row:receiver.rows[0]}]);
assert.deepEqual(otherBids([source,receiver],source.id,10),[]);
const quote: Quote = { total: '100', unitPrice: '100', denom: source.denom, requiredPower: '75000', supply: '3000000', drawAfter: '1200000', height: '501' };
const buy = { kind: 'buy', slot: 0 } as const;
const imports = { kind: 'import', receiver, quantity: '2' } as const;
const sale = { kind: 'sell', structId: '5-1', referenceHeight: '490', proof: 'a'.repeat(64), nonce: '10' } as const;
assert.equal(source.powered, true);
assert.equal(readView({ ...fixture(1), supply: '0' }).rows[0].take, 0n);
assert.equal(readView({ ...fixture(1), closing: true }).rows[0].sell, 0n);
assert.equal(readView({ ...fixture(1), supply: '0', fills: [] }).rows[0].sell, 0n);
assert.throws(() => readView({ ...fixture(1), fills: [] }), /listing/);
assert.throws(() => readView({ ...fixture(1), guildId: '0-2' }), /Unverified/);
assert.throws(() => readView({ ...fixture(1), denom: 'ualpha' }), /Unverified/);
assert.throws(() => readView({ ...fixture(1), vaultAddress: '' }), /Unverified/);
assert.throws(() => readView({ ...fixture(1), draw: '-1' }), /whole amount/);
assert.throws(() => terms(source, tank, { ...buy, slot: 4 }), /slot/);
assert.throws(() => terms(source, tank, { ...imports, quantity: '5' }), /stock/);
assert.throws(() => terms(source, tank, { ...imports, quantity: '1.1' }), /whole amount/);
assert.throws(() => terms(source, tank, { ...imports, receiver: source }), /another/);
assert.throws(() => terms(source, tank, { ...imports, receiver: { ...receiver, supply: 2099999n } }), /power/);
assert.throws(() => terms(source, { ...tank, ask: 9223372036854775808n }, imports), /limit/);
assert.throws(() => terms(source, tank, { ...sale, proof: '123' }), /proof/);
assert.throws(() => prepareOrder(source, tank, buy, { ...quote, blockedReason: 'command_required' }), /Command Ship/);
for (const diff of [{ total: '101' }, { unitPrice: '99' }, { denom: 'uguild.0-2' }, { height: '499' }]) {
  assert.throws(() => prepareOrder(source, tank, buy, { ...quote, ...diff }), /quote changed/);
}
const work = { structId: '5-1', playerId: pid, typeId: '9', referenceHeight: '490', height: '500', expiresAt: '4090' };
saleReady(work, sale, pid, 9);
assert.throws(() => saleReady(work, sale, pid, 8), /different ship/);
assert.throws(() => saleReady({ ...work, height: '4090' }, sale, pid, 9), /expired/);
assert.throws(() => terms({ ...source, supply: source.draw + 299999n }, tank, sale), /power/);
assert.throws(() => terms(source, { ...tank, maximum: tank.stock }, sale), /room/);
const escort = { id: '5-9', typeId: 9, type: typeOf(9), locationId: '9-7', locationType: 'fleet',
  slot: 1, ambit: 'land', health: typeOf(9).maxHealth, status: 7, built: true, online: true, destroyed: false,
  materialized: true, locked: false, hidden: false, protectedStructIndex: 12, defenders: ['5-19', '5-4'],
  blockStartBuild: 0, ore: 0 };
const observed = { Struct: { id: '5-9', type: '9', owner: pid, locationId: '9-7', locationType: 'fleet', slot: '1', operatingAmbit: 'land' },
  structAttributes: { status: '7', health: String(escort.health), protectedStructIndex: '12' }, structDefenders: ['5-4', '5-19'] } as StructFull;
verifySaleHull(pid, escort, observed);
for (const diff of [{ protectedStructIndex: 14 }, { defenders: ['5-19'] }, { slot: 2 }, { online: false }, { health: 1 }])
  assert.throws(() => verifySaleHull(pid, { ...escort, ...diff }, observed), /guard/);
assert.throws(() => verifySaleHull('1-99', escort, observed), /guard/);
const purchase = prepareOrder(source, tank, buy, quote);
assert.deepEqual(purchase.msg.value, { depotId: '12-1', typeId: '9', denom: 'uguild.0-1', maximumTotal: '100', deliveryMode: 'fleet', operatingAmbit: 'land', slot: '0', recipientDepotId: '', quantity: '1' });
const freight = prepareOrder(source, tank, imports, { ...quote, total: '200' });
assert.deepEqual(freight.msg.value, { ...purchase.msg.value, maximumTotal: '200', deliveryMode: 'depot', recipientDepotId: '12-2', operatingAmbit: 'none', quantity: '2' });
const sold = prepareOrder(source, tank, sale, { ...quote, total: '90', unitPrice: '90' });
assert.equal(sold.msg.value.minimumTotal, '90');
assert.equal(sold.msg.value.structId, '5-1');
for (const tx of [purchase, sold, freight]) {
  assert.deepEqual(validateMsg({ ...tx.msg, value: { ...tx.msg.value, creator: actor.address } }), []);
}

// One public yard, no account reads or order quotes. Unknown supply cannot be compared as a zero.
{
  const request = new AbortController(), { signal } = request;
  let reads = 0, reply: unknown = fixture(1), status = 200;
  globalThis.fetch = async (url, options) => {
    reads++;
    assert.equal(url, LCD_URL + '/structs/fleet-depot/12-1');
    assert.equal(options?.method ?? 'GET', 'GET');
    assert.equal(options?.cache, 'no-store');
    assert.equal(options?.signal, signal);
    return Response.json(reply, { status });
  };
  for (const id of ['12-1', '12-18446744073709551615']) assert(validDepot(id));
  for (const id of ['12-0', '12-01', '12-18446744073709551616', '12--1', '12-1/quote', '12-1?', '0-1', '12-1\n', '12- 1']) {
    assert(!validDepot(id));
    await assert.rejects(supplyAt(id, signal));
  }
  await assert.rejects(supplyAt('12-1', AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(reads, 0);
  assert.deepEqual(await supplyAt('12-1', signal), source);
  assert.equal(reads, 1);
  const v = fixture(1), fill = v.fills[0], listing = v.depot.listings[0];
  const second = { ...listing, typeId: '10', maximum: '5', ask: '9007199254740993' };
  const full = { typeId: '10', bidQuantity: '0', askQuantity: '2' };
  const both = { ...v, depot: { ...v.depot, listings: [listing, second] }, fills: [full, fill] };
  reply = { view: both };
  const yard = await supplyAt('12-1', signal);
  assert.equal(reads, 2);
  assert.deepEqual(yard.rows[0], tank);
  assert.deepEqual(yard.rows[1], { typeId: 10, bid: 90n, ask: 9007199254740993n, maximum: 5n, stock: 5n, sell: 2n, take: 0n });
  second.maximum = '0';
  assert.equal(readView(both).rows[1].sell, 2n, 'lowering intake leaves existing stock intact');
  assert.equal(readView({ ...v, closing: true, fills: [] }).closing, true);
  assert.equal(readView({ ...v, draw: '3000001', fills: [] }).powered, false);
  assert.equal(readView({ ...v, depot: { ...v.depot, substationId: '' }, fills: [] }).powered, false);
  assert.equal(readView({ ...v, fills: [{ ...fill, bidQuantity: '0', askQuantity: '0' }] }).powered, true);
  const row = (change: Partial<typeof listing>) => ({ ...v, depot: { ...v.depot, listings: [{ ...listing, ...change }] } });
  const conflict = { ...fill, askQuantity: '3' };
  for (reply of [
    { view: fixture(2) }, { ...v, view: null }, { ...v, closing: 0 }, { ...v, height: '0' },
    { ...v, height: '001' }, { ...v, supply: 1 }, { ...v, depot: { ...v.depot, substationId: '4-01' } },
    { ...v, depot: { ...v.depot, listings: [listing, listing] } }, { ...both, fills: [full] },
    { ...v, fills: [fill, full] }, { ...v, fills: [fill, conflict] }, { ...v, fills: [conflict, fill] },
    { ...v, fills: [{ ...fill, typeId: '09' }] }, { ...v, fills: [{ ...fill, typeId: 9 }] },
    { ...v, fills: [{ ...fill, askQuantity: '-1' }] }, { ...v, fills: [{ ...fill, bidQuantity: '02' }] },
    row({ typeId: '09' }), row({ maximum: '6' }), row({ stock: '3' }), row({ ask: '0' }), row({ bid: '0' }),
    row({ ask: '18446744073709551615' }), row({ bid: '18446744073709551615' }),
  ]) await assert.rejects(supplyAt('12-1', signal));
  status = 503;
  reply = v;
  await assert.rejects(supplyAt('12-1', signal), /503/);
  status = 200;
  const pending = supplyAt('12-1', signal);
  request.abort();
  await assert.rejects(pending, { name: 'AbortError' });
}

let permission = '17', funded = '200', authorized = false, rank = 0;
const liveYard = fixture(1);
const liveHull = structuredClone(observed);
liveHull.Struct.id = sale.structId;
const liveWard=structuredClone(observed);
Object.assign(liveWard.Struct,{id:'5-12',type:'1'});
liveWard.structDefenders=[sale.structId,'5-8'];
const wing=structuredClone(observed);
Object.assign(wing.Struct,{id:'5-8',type:'8',slot:'0'});
let missingWard=false;
const saleQuote = { ...quote, unitPrice: '90', total: '90' };
const calls: URL[] = [];
globalThis.fetch = async req => {
  const url = new URL(String(req));
  calls.push(url);
  const path = url.pathname;
  if (path === '/structs/address/structs1fixture') return Response.json({ ...actor, permissions: permission });
  if (path === '/structs/vault/' + pid) return Response.json({ ownerId: pid, address: 'structs1player' });
  if (path === '/structs/player/' + pid) return Response.json({ Player: { id: pid, guildId: '0-2', guildRank: '20' } });
  if (path === '/structs/guild/0-2') return Response.json({ Guild: { id: '0-2', owner: '1-2' } });
  if (path.includes('/guild_rank_permission/')) return Response.json({ [rank === 21 ? 'guild_rank_permission_records' : 'guildRankPermissionRecords']: [{ guildId: '0-2', permissions: '16', rank }] });
  if (path === '/structs/permission/12-2%401-7') return Response.json({ permissionRecord: { permissionId: '12-2@1-7', value: authorized ? '16' : '2' } });
  if (path.includes('/spendable_balances/')) return Response.json({ balances: [{ denom: source.denom, amount: funded }] });
  if (path === '/structs/fleet-depot/sell-work/5-1') return Response.json(work);
  if (path === '/structs/fleet-depot/12-1') return Response.json(liveYard);
  if (path === '/structs/struct/5-1') return Response.json(liveHull);
  if (path === '/structs/struct/5-8') return Response.json(wing);
  if (path === '/structs/struct/5-12') return missingWard ? new Response(null,{status:404}) : Response.json(liveWard);
  if (path === '/structs/fleet-depot/12-1/quote') return Response.json(url.searchParams.has('structId') ? saleQuote
    : url.searchParams.has('recipientDepotId') ? { ...quote, total: '200' } : quote);
  throw Error('Unexpected request ' + url);
};
assert.deepEqual(await reviewOrder(actor, source, tank, buy), purchase);
assert.equal(calls.at(-1)?.searchParams.get('slot'), '0');
assert.equal(calls.at(-1)?.searchParams.get('operatingAmbit'), 'land');
assert.deepEqual(await reviewOrder(actor, source, tank, sale), sold);
// The signer must repeat the review even after a reload, delay or retry.
{
  const chosen = { ...escort, id: sale.structId, defenders: [...escort.defenders] };
  const at = Date.now();
  const ward={...escort,id:'5-12',typeId:1,type:typeOf(1),defenders:[sale.structId,'5-8']};
  const mate={...escort,id:'5-8',typeId:8,type:typeOf(8),slot:0};
  const group=new Map([[chosen.id,chosen],[mate.id,mate]]);
  const team=formation(ward,escort.locationId,group)!;
  assert.deepEqual(team.blocks,[sale.structId,mate.id]);
  const review = saleReview(actor, source, sale, chosen, sold, at, team);
  chosen.defenders.length = 0;
  team.guards.length=team.blocks.length=0;
  const msg = { ...sold.msg, value: { ...sold.msg.value, creator: actor.address } };
  const job: TxJob = JSON.parse(JSON.stringify({ playerId: pid, signer: actor.address, msgs: [msg],
    review: { ...review, operator: 'structs1primary' } }));
  assert.ok(await matchesReview(job));
  // The retiring guard never changes in these cases. Only the flagship
  // knows that its other escort has left, arrived, or been replaced.
  assert.equal(await saleStillReady({...review,post:undefined},msg),false);
  // The IDs and bid never change. Moving the flagship or losing power
  // on the other guard changes the cost of selling this one.
  liveWard.Struct.operatingAmbit='air';
  assert.equal(await matchesReview(job),false);
  liveWard.Struct.operatingAmbit='land';
  wing.structAttributes!.status='3';
  assert.equal(await matchesReview(job),false);
  mate.online=false;
  const last=formation(ward,escort.locationId,group)!;
  assert.deepEqual(last.blocks,[sale.structId]);
  assert.ok(await saleStillReady({...review,post:last},msg));
  wing.structAttributes!.status='7';
  assert.equal(await saleStillReady({...review,post:last},msg),false);
  wing.structAttributes!.protectedStructIndex='0';
  assert.equal(await matchesReview(job),false);
  wing.structAttributes!.protectedStructIndex='12';
  for (const roster of [[sale.structId],['5-8'],[sale.structId,'5-8','5-18'],[sale.structId,'5-18'],
    [sale.structId,sale.structId],[],undefined]) {
    liveWard.structDefenders=roster;
    assert.equal(await matchesReview(job),false);
  }
  liveWard.structDefenders=[sale.structId,'5-8'];
  missingWard=true;
  assert.equal(await matchesReview(job),false);
  missingWard=false;
  liveWard.Struct.owner='1-99';
  assert.equal(await matchesReview(job),false);
  liveWard.Struct.owner=pid;
  liveWard.Struct.id='5-13';
  assert.equal(await matchesReview(job),false);
  liveWard.Struct.id='5-12';
  liveWard.structAttributes!.isDestroyed=true;
  assert.equal(await matchesReview(job),false);
  liveWard.structAttributes!.isDestroyed=false;
  assert.ok(await matchesReview(job));
  // Unassigned ships have no ward to read. A stale roster cannot be
  // reused to turn an approved guard retirement into a different sale.
  liveHull.structAttributes!.protectedStructIndex='0';
  const free={...review,hull:{...review.hull,protectedStructIndex:0}};
  const start=calls.length;
  assert.equal(await saleStillReady(free,msg),false);
  assert.ok(await saleStillReady({...free,post:undefined},msg));
  assert.equal(calls.slice(start).some(url=>url.pathname==='/structs/struct/5-12'),false);
  liveHull.structAttributes!.protectedStructIndex='12';
  for (const diff of [{ creator: 'other' }, { minimumTotal: '1' }, { denom: 'ualpha' }, { depotId: '12-2' },
    { structId: '5-2' }, { referenceHeight: '491' }, { nonce: '11' }, { proof: 'b'.repeat(64) }, { extra: true }])
    assert.equal(await saleStillReady(review, { ...msg, value: { ...msg.value, ...diff } }), false);
  assert.equal(await saleStillReady({ ...review, at: at - QUOTE_MS - 1 }, msg), false);
  assert.equal(await saleStillReady({ ...review, height: '502' }, msg), false);
  permission = '1';
  assert.equal(await matchesReview(job), false);
  permission = '17';
  work.expiresAt = '500';
  assert.equal(await matchesReview(job), false);
  work.expiresAt = '501';
  assert.equal(await matchesReview(job), false, 'proof expires between the work check and the quote');
  work.expiresAt = '4090';
  liveYard.fills[0].bidQuantity = '0';
  assert.equal(await matchesReview(job), false);
  liveYard.fills[0].bidQuantity = '2';
  saleQuote.requiredPower = '75001';
  assert.equal(await matchesReview(job), false);
  saleQuote.requiredPower = quote.requiredPower;
  liveYard.depot.listings[0].bid = saleQuote.total = saleQuote.unitPrice = '89';
  assert.equal(await matchesReview(job), false);
  liveYard.depot.listings[0].bid = saleQuote.total = saleQuote.unitPrice = '90';
  liveHull.Struct.slot = '2';
  assert.equal(await matchesReview(job), false);
  liveHull.Struct.slot = '1';
  liveHull.structDefenders = [];
  assert.equal(await matchesReview(job), false);
  liveHull.structDefenders = observed.structDefenders;
  liveHull.structAttributes!.protectedStructIndex = '13';
  assert.equal(await matchesReview(job), false);
  liveHull.structAttributes!.protectedStructIndex = '12';
  assert.ok(await matchesReview(job));
}
permission = '1';
await assert.rejects(reviewOrder(actor, source, tank, buy), /Transfer permission/);
permission = '16';
await assert.rejects(reviewOrder(actor, source, tank, imports), /receiving depot/);
rank = 20;
assert.deepEqual(await reviewOrder(actor, source, tank, imports), freight);
rank = 21;
assert.deepEqual(await reviewOrder(actor, source, tank, imports), freight);
rank = 19;
await assert.rejects(reviewOrder(actor, source, tank, imports), /receiving depot/);
authorized = true;
funded = '199';
await assert.rejects(reviewOrder(actor, source, tank, imports), /Insufficient/);
funded = '200';
assert.deepEqual(await reviewOrder(actor, source, tank, imports), freight);
assert.equal(calls.at(-2)?.pathname, '/cosmos/bank/v1beta1/spendable_balances/structs1vault2');
assert.equal(calls.at(-1)?.searchParams.get('quantity'), '2');
assert.equal(calls.at(-1)?.searchParams.has('playerId'), false);

assert.equal(firstShipment(pid).stage, 'select');
trackShipment(pid, source.id, tank.typeId);
assert.equal(firstShipment(pid).stage, 'build');
const tracked = { depotId: source.id, typeId: tank.typeId };
const ship = { typeId: 9, locationId: '9-7', built: true, online: false };
const player = { fleetId: '9-7', structs: new Map([['5-1', ship]]) } as unknown as PlayerState;
assert.equal(shipmentStage(tracked, player).stage, 'online');
ship.online = true;
assert.equal(shipmentStage(tracked, player).stage, 'ship');
txq.jobs.push(...['failed', 'pending', 'cancelled'].map(status => ({ playerId: pid, status, height: 501, msgs: [purchase.msg] } as TxJob)));
assert.equal(firstShipment(pid).stage, 'build');
txq.jobs.push({ playerId: '1-8', status: 'success', height: 502, msgs: [purchase.msg] } as TxJob);
assert.equal(firstShipment(pid).stage, 'build');
txq.jobs.push({ playerId: pid, status: 'success', height: 503, msgs: [freight.msg] } as TxJob);
assert.deepEqual(firstShipment(pid), { stage: 'complete', depotId: source.id, typeId: 9, height: 503 });
txq.jobs.length = 0;
assert.equal(hasCommissioned(pid), false, 'a stock import alone never commissions a personal escort');
empire.players.set(pid, player);
assert.equal(hasCommissioned(pid), true);
trackShipment(pid, receiver.id, 2);
assert.equal(hasCommissioned(pid), false, 'new tracked design needs its own escort');
ship.typeId = 2;
assert.equal(hasCommissioned(pid), true, 'a ship commissioned after a trade still passes sea trials');
assert.deepEqual(firstShipment(pid), { stage: 'complete', depotId: source.id, typeId: 9, height: 503 });
empire.players.clear();
for (const [playerId, wrapped] of [['1-9', true], ['1-10', false]] as const) {
  const detail = { playerId, depotId: source.id, structId: sale.structId, typeId: '9' };
  const type = 'EventFleetDepotShipOut';
  txq.jobs.push({ playerId, status: 'success', height: 504, msgs: [sold.msg], events: [
    { type, data: { ...detail, structId: '5-2', typeId: '8' } },
    { type, data: wrapped ? { eventFleetDepotShipOutDetail: detail } : detail },
  ] } as TxJob);
  assert.equal(firstShipment(playerId).typeId, 9);
}
// A patrol route always leads to the delivered ship, even if two identical
// ships have changed berths. A second job in the same block is irrelevant.
{
  const details={playerId:pid,callerAddress:actor.address,planetId:'2-1',fleetId:'9-1',typeId:'9',structId:'5-8',depotId:'12-1'};
  const incoming:TxJob={account:0,signer:actor.address,playerId:pid,status:'success',height:800,
    id:'delivery',label:'Buy Breakaway',lane:'action',source:'you',attempts:1,maxAttempts:1,createdAt:1,updatedAt:2,
    msgs:[{typeUrl:'/structs.structs.MsgFleetDepotBuy',value:{deliveryMode:'fleet',depotId:'12-1',typeId:'9'}}],
    events:[{type:'EventFleetDepotShipIn',data:details}]};
  const hull={id:'5-8',typeId:9,type:typeOf(9),built:true,online:true,health:3,blockStartBuild:761,slot:1,
    locationId:'9-1',locationType:'fleet',ambit:'land',protectedStructIndex:0,defenders:[]};
  const other={...hull,id:'5-6',slot:0,blockStartBuild:740};
  const flagship={...hull,id:'5-2',typeId:1,type:typeOf(1),defenders:['5-8']};
  const pilot={...actor,account:0,planetId:'2-1',fleetId:'9-1',readHeight:802,
    fleet:{id:'9-1',owner:pid,locationType:'planet',locationId:'2-1',status:'onStation',land:['5-6','5-8']},
    structs:new Map([['5-6',other],['5-8',hull],['5-2',flagship]])} as unknown as PlayerState;
  const jobs=[{...incoming,msgs:[]},incoming,{...incoming,status:'failed'} as TxJob];
  const found=arrivedHull(pilot,jobs);
  assert.equal(found?.id,hull.id);
  assert.equal(found?.name,'Breakaway B');
  const second={...incoming,id:'other',events:[{type:'EventFleetDepotShipIn',data:{...details,structId:other.id}}]};
  for (const deliveries of [[second,incoming],[incoming,second],[{...second,height:801},incoming]]) {
    assert.equal(arrivedHull(pilot,deliveries,incoming.id)?.name,'Breakaway B');
    assert.equal(arrivedHull(pilot,deliveries,second.id)?.name,'Breakaway A');
    assert.equal(arrivedHull(pilot,deliveries,'unseen'),undefined);
  }
  assert.equal(arrivedHull(pilot,[incoming,{...second,height:801}])?.id,other.id);
  const twin=pilot.structs.get(hull.id)!;
  const earlier=pilot.structs.get(other.id)!;
  const visible=[{...twin,id:'5-1',locationId:'9-8'},twin,{...twin,id:'5-3',destroyed:true},earlier];
  assert.equal(callsign({...twin},visible),'Breakaway B');
  assert.equal(callsign(earlier,visible.reverse()),'Breakaway A');
  assert.equal(callsign(earlier,[earlier,{...earlier,id:'5-10'}]),'Breakaway A','Stable across numeric digit boundaries');
  assert.equal(callsign(twin,[{...twin,locationId:'9-2'},twin]),'Breakaway');
  assert.equal(found?.hint,'Land · 75 W · Unassigned');
  for (const mismatch of [{account:1},{signer:'another'},{playerId:'1-2'},{unknown:true},{height:803},{events:[]}])
    assert.equal(arrivedHull(pilot,[{...incoming,...mismatch}]),undefined);
  for (const mismatch of [{planetId:'2-2'},{fleetId:'9-3'},{callerAddress:'another'},{depotId:'12-2'},{typeId:'8'}])
    assert.equal(arrivedHull(pilot,[{...incoming,events:[{type:'EventFleetDepotShipIn',data:{...details,...mismatch}}]}]),undefined);
  hull.protectedStructIndex=2;
  assert.equal(arrivedHull(pilot,jobs)?.hint,'Land · 75 W · Guards Spearpoint');
  hull.online=false;
  assert.match(arrivedHull(pilot,jobs)!.hint,/Offline/);
  pilot.fleet!.land[1]='';
  assert.equal(arrivedHull(pilot,jobs),undefined);
  const old={...escort,id:sale.structId,locationId:pilot.fleetId,protectedStructIndex:2};
  const post={ambit:'land',guards:[old.id],blocks:[old.id]};
  const plan={...saleReview(actor,source,sale,old,sold,1,post),operator:actor.address};
  const data={...details,structId:old.id,operatingAmbit:old.ambit,slot:String(old.slot),
    payment:{denom:plan.denom,payerId:plan.depot,payeeId:pid,total:'90'}};
  const event={type:'EventFleetDepotShipOut',data:{eventFleetDepotShipOutDetail:data}};
  const out:TxJob={...incoming,review:plan,msgs:[sold.msg],events:[event]};
  const swept=()=>exposedWard(pilot,[out]);
  assert.equal(swept(),undefined,'no warning while a different guard is assigned');
  flagship.defenders=[];
  pilot.structs.set(old.id,old);
  assert.equal(swept(),undefined,'wait for the retiring hull to leave');
  pilot.structs.delete(old.id);
  assert.equal(swept()?.name,'Spearpoint');
  assert.equal(swept()?.paid,90n);
  assert.equal(swept()?.retired,'Breakaway');
  assert.equal(swept()?.slot,1);
  const named={...out,review:{...plan,callsign:'Breakaway B'}};
  assert.equal(exposedWard(pilot,[named])?.retired,'Breakaway B','retain the sold ship’s callsign after its twin is renamed');
  assert.equal(exposedWard(pilot,[{...named,review:{...plan,callsign:'5-123'}}])?.retired,'Breakaway');
  for (const diff of [{operatingAmbit:'space'},{slot:undefined},{slot:'0'}]) {
    const oldReceipt={...out,events:[{...event,data:{...data,...diff}}]};
    assert.equal(exposedWard(pilot,[oldReceipt])?.slot,undefined,'a mismatched receipt cannot point at a berth');
  }
  const relief={...out,review:undefined,height:801,msgs:[{typeUrl:'/structs.structs.MsgStructDefenseSet',
    value:{protectedStructId:flagship.id,defenderStructId:'5-48'}}]};
  assert.equal(exposedWard(pilot,[out,relief]),undefined,'standing down a later guard cannot revive the sale warning');
  assert.equal(exposedWard(pilot,[out,{...relief,status:'failed'}])?.slot,1);
  const unrelated={...out,height:801,review:{...plan,hull:{...plan.hull,protectedStructIndex:7}}};
  assert.equal(exposedWard(pilot,[out,unrelated],flagship.id)?.id,flagship.id,'another sale cannot erase this ward’s gap');
  assert.equal(exposedWard(pilot,[out],other.id),undefined,'do not transfer a warning to a different hull');
  const site={ambit:'land',slot:1,after:800} as const, delivery={...details,slot:'1',operatingAmbit:'land'};
  const order=incoming.msgs[0];
  const replacement={...incoming,height:801,events:[{type:'EventFleetDepotShipIn',data:delivery}],
    msgs:[{...order,value:{...order.value,slot:'1',operatingAmbit:'land'}}]};
  pilot.fleet!.land[1]=hull.id;
  const reopened=(job:TxJob)=>arrivedHull(pilot,[job],site);
  assert.equal(reopened(replacement)?.id,hull.id);
  assert.equal(arrivedHull(pilot,[replacement],{...site,ambit:'air'}),undefined);
  for (const diff of [{height:800},{msgs:incoming.msgs},{events:incoming.events},
      {events:[{type:'EventFleetDepotShipIn',data:{...delivery,slot:'0'}}]}])
    assert.equal(reopened({...replacement,...diff}),undefined,'only a later delivery in the reviewed opening can be highlighted');
  pilot.fleet!.land[1]='';
  for (const diff of [{height:803},{unknown:true},{account:1},{review:undefined},
    {review:{...plan,post:{...post,guards:[old.id,other.id],blocks:[old.id,other.id]}}},{msgs:[purchase.msg]},{events:[]}])
    assert.equal(exposedWard(pilot,[{...out,...diff}]),undefined);
  for (const diff of [{payment:{...data.payment,payeeId:'1-9'}},{payment:null},
    {structId:other.id},{typeId:'1'},{planetId:'2-3'},{callerAddress:'other'}])
    assert.equal(exposedWard(pilot,[{...out,events:[{...event,data:{...data,...diff}}]}]),undefined);
  flagship.defenders=[other.id];
  assert.equal(swept(),undefined,'a relief guard ends the alert');
  const soldBlocker={...out,review:{...plan,post:{...post,guards:[old.id,other.id]}}};
  const risk=()=>exposedWard(pilot,[soldBlocker]);
  other.protectedStructIndex=2;
  assert.equal(risk(),undefined,'another Land ship can still block');
  other.online=false;
  assert.equal(risk()?.unguarded,false,'only the interceptor was lost, a guard is still assigned');
  other.online=true;
  other.ambit='air';
  assert.equal(risk()?.name,'Spearpoint','the Air escort cannot block for a Land flagship');
  flagship.ambit='air';
  assert.equal(risk(),undefined,'a changed layer ends the old warning');
}
console.log('Fleet Depot v0.24 listings, quote ceilings, vaults, permissions, sale work and delivery handoffs passed');
