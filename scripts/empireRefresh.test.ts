/* Real Empire scheduler and event handlers, with manually completed local LCD reads. */
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { lcd, type Grid, type OwnerDiversity, type PlayerFull, type PlanetFull, type RawFleet, type StructFull } from '../src/chain/lcd';
import { live, type LiveBlock, type LiveTx } from '../src/chain/live';
import { empire, raidReport } from '../src/game/empire';
import { parseGrass } from '../src/grass/grass';
import { txq, type TxJob } from '../src/wallet/queue';
import { wallet } from '../src/wallet/wallet';

const unexpected: string[] = [];
globalThis.fetch = async (url) => { unexpected.push(String(url)); throw Error('Unmocked read'); };
const account = (n: number) => ({ playerId: '1-' + n, index: n - 1, address: 'address' + n, label: 'Pilot ' + n });
const accounts: ReturnType<typeof account>[] = [];
let activeIndex = 4;
Object.defineProperties(wallet, { accounts: { value: accounts }, activeIndex: { get: () => activeIndex } });
live.height = 100;
let receipt!: (tx: LiveTx) => void;
let block!: (b: LiveBlock) => void;
let reconnect!: () => void;
let settled!: (job: TxJob) => void;
txq.onSettled = (listen) => { settled = listen; return () => false; };
live.onTx = (listen) => { receipt = listen; return () => false; };
live.onBlock = (listen) => { block = listen; return () => false; };
live.onReconnect = (listen) => { reconnect = listen; return () => false; };
// Enable Empire's normal subscriptions after all network services were imported headless.
Object.assign(globalThis, { window: {} });
const game = new (empire.constructor as new () => typeof empire)();
Reflect.deleteProperty(globalThis, 'window');
const event = (type: string, data: object) => receipt({ height: live.height, events: [{ type, data }] } as LiveTx);
const patch = (subject: string, category: string, data: object) => game.applyGrass(parseGrass(subject, JSON.stringify({ category, ...data }))!);
const feed = (subject: string, category: string, data: object) => game.onGrass(parseGrass(subject, JSON.stringify({ category, ...data }))!);

const starts: string[] = [];
const wire = { struct: lcd.struct, raidWork: lcd.raidWork };
const pending = new Map<string, { resolve: (p: PlayerFull) => void; reject: (error: Error) => void; signal?: AbortSignal }>();
lcd.player = (id, signal) => new Promise((resolve, reject) => {
  if (pending.has(id) || pending.size >= 4) unexpected.push('Overlapping request ' + id);
  starts.push(id);
  pending.set(id, { resolve, reject, signal });
});
let shield = '20', share = '300', health = '4', mismatch = '';
const slots = () => ({ space: [] as string[], air: [] as string[], land: [] as string[], water: [] as string[] });
lcd.planet = async (id) => ({
  Planet: { ...slots(), id: mismatch === 'target' && id === '2-1' ? '2-99' : id,
    owner: mismatch === 'home' ? '1-99' : id.replace('2-', '1-'), land: id === '2-1' ? ['5-1'] : [] },
  planetAttributes: { planetaryShield: shield },
} as PlanetFull);
lcd.fleet = async (id) => ({ ...slots(), id, owner: mismatch === 'fleet' ? '1-99' : id.replace('9-', '1-'),
  commandStruct: id === '9-8' ? '5-8' : '', status: 'away', locationType: 'planet', locationId: '2-1' } as RawFleet);
lcd.raidWork = async (id) => ({ objectId: id, planetId: '2-1' } as never);
lcd.entity = async <T>() => ({ Substation: mismatch === 'partial' ? undefined : { id: mismatch === 'station' ? '4-99' : '4-1' },
  gridAttributes: { connectionCapacity: share } } as T);
lcd.struct = async (id) => ({
  Struct: { id, type: id === '5-8' ? '1' : '19', owner: mismatch === 'struct' ? '1-99' : id.replace('5-', '1-'),
    locationType: id === '5-8' ? 'fleet' : 'planet', locationId: mismatch === 'site' ? '2-99' : id === '5-8' ? '9-8' : '2-1',
    operatingAmbit: id === '5-8' ? 'space' : 'land', slot: '0' },
  structAttributes: { status: '7', health },
} as StructFull);
async function finish(n: number, ore = 5, grid?:Grid) {
  const id = '1-' + n, read = pending.get(id);
  assert.ok(read, 'Expected a pending read for ' + id);
  pending.delete(id);
  read.resolve({
    Player: { id: mismatch === 'player' ? '1-99' : id, name: 'Pilot ' + n, primaryAddress: 'public' + n, planetId: '2-' + n,
      fleetId: n === 2 || n === 8 ? '9-' + n : '', substationId: n <= 2 || n === 8 ? '4-1' : '' },
    gridAttributes: { ore: String(ore),...grid },
  } as PlayerFull);
  await turn();
}
function waiting(...ns: number[]) {
  assert.deepEqual([...pending.keys()], ns.map((n) => '1-' + n));
}

accounts.push(...[1, 2, 3, 4, 5, 6, 7].map(account));
let complete = false;
const roster = game.refresh().then(() => { complete = true; });
waiting(5, 1, 2, 3);
activeIndex = 6;
game.sync();
let updated = false;
const focus = game.refresh('1-7').then(() => { updated = true; });
await finish(2);
waiting(5, 1, 3, 7);
assert.equal(updated, false, 'A queued refresh waits for its own player');
await finish(7);
await focus;
waiting(5, 1, 3, 4);
assert.equal(complete, false, 'A slow helper cannot hold up the active pilot');
await finish(3);
waiting(5, 1, 4, 6);
for (const n of [5, 1, 4, 6]) await finish(n);
await roster;
assert.equal(starts.length, 7, 'A wallet notification does not duplicate in-progress reads');
assert.equal(game.ownerOf('5-1')?.playerId, '1-1');

// A deep link to a crew member competes with twenty helpers. Moving on
// leaves an independent work watch alive, without lending it priority.
{
  const helpers=Array.from({length:20},(_,i)=>'1-'+(20+i));
  for (const helper of helpers) game.watch(helper);
  waiting(20,21,22,23);
  game.watch('1-39',true);
  game.unwatch('1-39',true);
  game.watch('1-41',true);
  game.unwatch('1-41',true);
  game.watch('1-42',true);
  const commander=game.refresh('1-7');
  await finish(20);
  waiting(21,22,23,7);
  await finish(21);
  waiting(22,23,7,42);
  game.unwatch('1-42',true);
  assert.ok(pending.get('1-42')!.signal?.aborted);
  await finish(42);
  waiting(22,23,7,24);
  await finish(7);await commander;
  for (let n=22;n<40;n++) await finish(n);
  assert.ok(game.players.has('1-39') && !game.players.has('1-41') && !game.players.has('1-42'));
  for (const helper of helpers) game.unwatch(helper);
  waiting();
}

// The clock can change even when the fleet and destination remain the same.
{
  const saved = { planet: lcd.planet, raidWork: lcd.raidWork };
  let start = '90', readable = true;
  lcd.planet = async id => {
    const target = await saved.planet(id);
    if (id === '2-1') {
      Object.assign(target.Planet, { status: 'active', locationListStart: '9-2' });
      target.planetAttributes!.blockStartRaid = start;
    }
    return target;
  };
  lcd.raidWork = async id => {
    if (!readable) throw Error('No raid report');
    return { category: 'raid', planetId: '2-1', objectId: id, status: 'eligible', height: '110', startHeight: start } as never;
  };
  const refresh = async () => {
    const read = game.refresh('1-2');
    await finish(2);
    await read;
    return game.players.get('1-2')!;
  };
  assert.equal(raidReport(await refresh())?.status, 'eligible');
  readable = false;
  assert.equal((await refresh()).raid, null, 'an old report ahead of the socket cannot outlive a failed read');
  start = '0';
  assert.equal((await refresh()).raid, null, 'a restored shield does not inherit the previous breach');
  start = '100';
  readable = true;
  assert.equal(raidReport(await refresh())?.startHeight, start);
  Object.assign(lcd, saved);
}

// A combat receipt and manual refresh during the same read need just one successor.
const pilot = () => game.players.get('1-1')!;
const prior = pilot();
const first = game.refresh('1-1');
const other = game.refresh('1-2');
event('EventAttack', { attackerStructId: '5-1' });
event('EventAttack', { attackerStructId: '5-1' });
let fresh = false;
const follow = Promise.all([game.refresh('1-1'), game.refresh('1-1')]).then(() => { fresh = true; });
assert.ok(patch('structs.grid.player.1-1.1-1', 'ore', { value_p: 8, value_old_p: 5 }));
await finish(1);
assert.equal(pilot(), prior, 'The older read cannot roll back a patch');
assert.equal(pilot().ore, 8);
assert.equal(fresh, false);
await finish(2);
await other;
waiting(1);
await finish(1, 8);
await Promise.all([first, follow]);
waiting();
assert.notEqual(pilot(), prior);

// A shared substation or raid target affects both readers, a damaged struct just its owner.
for (const kind of ['station', 'shield', 'ship']) {
  const reads = Promise.all([1, 2, 3].map((n) => game.refresh('1-' + n)));
  if (kind === 'station') {
    share = '400';
    assert.ok(patch('structs.grid.substation.4-1', 'connectionCapacity', { value_p: share, value_old_p: '300' }));
    assert.equal(game.players.get('1-2')!.connectionCapacity, 400n);
  } else if (kind === 'shield') {
    shield = '10';
    assert.ok(patch('structs.planet.2-1.1-1', 'shield_change', { detail: { planetary_shield: shield } }));
    assert.equal(game.players.get('1-2')!.target!.planetAttributes?.planetaryShield, shield);
  } else {
    health = '3';
    assert.ok(patch('structs.planet.2-1.1-1', 'struct_health', { detail: { struct_id: '5-1', health } }));
    assert.equal(pilot().structs.get('5-1')!.health, 3);
  }
  for (const n of [1, 2, 3]) await finish(n);
  const affected = kind === 'ship' ? [1] : [1, 2];
  waiting(...affected);
  for (const n of affected) await finish(n);
  await reads;
}

// Observer, owner, and observer again. Neither the old response nor its routing may survive.
const guest = '1-8';
game.watch(guest);
game.watch(guest);
game.unwatch(guest);
assert.equal(pending.get(guest)?.signal?.aborted, false);
game.unwatch(guest);
assert.equal(pending.get(guest)?.signal?.aborted, true);
game.watch(guest);
// The old network response can still arrive after the abort.
await finish(8);
assert.equal(game.players.has(guest), false);
await finish(8);
assert.equal(game.players.get(guest)?.account, -1);
const visiting = game.refresh(guest);
accounts.push(account(8));
game.sync();
assert.equal(game.ownerOf('2-8'), null);
await finish(8);
await visiting;
assert.equal(game.players.has(guest), false);
await finish(8);
assert.equal(game.players.get(guest)?.account, 7);
const owned = game.refresh(guest);
accounts.pop();
game.sync();
await finish(8);
await owned;
await finish(8);
assert.equal(game.players.get(guest)?.account, -1);
game.unwatch(guest);
event('EventPlanet', { id: '2-8' });
waiting();
assert.equal(game.isTracked('2-8'), false);

// If the network honors the abort immediately, a new observer never pays an error backoff.
game.watch(guest);
const cancelled = pending.get(guest)!;
cancelled.signal!.addEventListener('abort', () => {
  pending.delete(guest);
  cancelled.reject(Error('cancelled'));
});
game.unwatch(guest);
game.watch(guest);
await turn();
waiting(8);
await finish(8);
game.unwatch(guest);

// A slow world and a slow hull must leave room for the rest of the
// formation. Keep one coherent reading and count the planet in the limit.
{
  const saved={planet:lcd.planet,struct:lcd.struct,production:lcd.production,buildWork:lcd.buildWork};
  const row=Array.from({length:11},(_,i)=>'5-'+(80+i));
  const requests:string[]=[];
  let inFlight=0,peak=0;
  let reportPlanet!:()=>void, reportHull!:()=>void;
  const planet=new Promise<void>(resolve=>{reportPlanet=resolve;});
  const hull=new Promise<void>(resolve=>{reportHull=resolve;});
  const hold=async (id:string,gate?:Promise<void>)=>{
    requests.push(id);
    peak=Math.max(peak,++inFlight);
    await gate;
    inFlight--;
  };
  lcd.planet=async id=>{
    const result=await saved.planet(id);
    if (id==='2-8') result.Planet.land=row;
    else await hold(id,planet);
    return result;
  };
  lcd.struct=async id=>{
    await hold(id,id===row[0]?hull:undefined);
    return {Struct:{id,owner:guest,locationId:id==='5-8'?'9-8':'2-8',
      type:id==='5-8'?'1':id==='5-80'?'14':id==='5-81'?'15':'19'},
      structAttributes:{status:'3',health:'2'}} as StructFull;
  };
  lcd.production=async id=>{
    const today=id==='5-81';
    return {window:{day:today?'41':'40',height:today?'302':'301',deadline:today?'411':'410'},
      production:{structId:id,solvedToday:!today,job:null}} as Awaited<ReturnType<typeof lcd.production>>;
  };
  game.watch(guest);
  await finish(8);
  assert.deepEqual(requests,['2-1',...row,'5-8']);
  assert.equal(peak,8,'no ninth request even with a slow planet');
  assert.ok(!game.players.has(guest));
  reportPlanet();
  await turn();
  assert.ok(!game.players.has(guest),'no partial formation');
  reportHull();
  await turn();
  const p=game.players.get(guest)!;
  assert.deepEqual([...p.structs.keys()],[...row,'5-8']);
  assert.equal(p.day?.day,'41');
  assert.deepEqual([...p.retainedSteps!],['5-80'],'yesterday’s solved step cannot claim today’s credit');
  const struct=lcd.struct;
  let interrupted=false;
  lcd.struct=async id=>{
    if (interrupted && id==='5-83') throw Error('No reading');
    const result=await struct(id);
    if (id==='5-82') result.structAttributes!.status='1';
    return result;
  };
  lcd.buildWork=async id=>{
    if (interrupted) throw Error('No clock');
    return {objectId:id,startHeight:'305'} as Awaited<ReturnType<typeof lcd.buildWork>>;
  };
  const again=async()=>{
    const done=game.refresh(guest);
    await finish(8);await done;
    return game.players.get(guest)!;
  };
  const good=await again();
  assert.equal(good.builds.get('5-82')?.startHeight,'305');
  interrupted=true;
  const gap=await again();
  assert.equal(gap.builds.get('5-82'),good.builds.get('5-82'),'retain the worker while waiting');
  assert.deepEqual([...gap.unreadWork!].sort(),['5-82','5-83'],'neither retained work nor an unread slot can settle');
  interrupted=false;
  assert.equal((await again()).unreadWork?.size,0,'a current reading releases the hold');
  game.unwatch(guest);
  Object.assign(lcd,saved);
}

// Keep the real LCD transport but hold its responses locally. A spectator
// leaving mid-batch frees one of the four slots and never starts batch two.
{
  const saved = { planet: lcd.planet, struct: lcd.struct, raidWork: lcd.raidWork };
  const fallback = globalThis.fetch;
  const held: { path: string; signal?: AbortSignal | null }[] = [];
  globalThis.fetch = (input, init) => new Promise<Response>((_, reject) => {
    const signal = init?.signal;
    held.push({ path: new URL(String(input)).pathname, signal });
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  const slots = Array.from({ length: 9 }, (_, i) => '5-' + (80 + i));
  lcd.planet = async (id) => {
    const p = await saved.planet(id);
    if (id === '2-8') p.Planet.land = slots;
    return p;
  };
  const attempted: string[] = [];
  lcd.struct = (id, signal) => { attempted.push(id); return wire.struct(id, signal); };
  lcd.raidWork = wire.raidWork;
  game.watch(guest);
  await finish(8);
  assert.deepEqual(held.map(r => r.path), slots.slice(0, 8).map(id => '/structs/struct/' + id));
  const waitingPilots = Promise.all([3, 4, 5, 6].map(n => game.refresh('1-' + n)));
  waiting(3, 4, 5);
  game.unwatch(guest);
  await turn();
  assert.ok(held.every(r => r.signal?.aborted));
  assert.deepEqual(attempted, slots.slice(0, 8));
  assert.ok(!game.players.has(guest));
  waiting(3, 4, 5, 6);
  for (const n of [3, 4, 5, 6]) await finish(n);
  await waitingPilots;

  // Interrupt a later read during all three types of work. A receipt must
  // start its replacement without publishing an incomplete job list.
  slots.length = 2;
  held.length = 0;
  lcd.struct = async (id) => id === '5-8' ? saved.struct(id) : ({
    Struct: { id, type: '14', owner: guest, locationType: 'planet', locationId: '2-8' },
    structAttributes: { status: id === '5-80' ? '1' : '7' },
  } as StructFull);
  game.watch(guest);
  await finish(8);
  assert.deepEqual(held.map(r => r.path).sort(), [
    '/structs/production/struct/5-81', '/structs/work/build/5-80', '/structs/work/raid/9-8',
  ]);
  event('EventAttack', { attackerPlayerId: guest });
  await turn();
  assert.ok(held.every(r => r.signal?.aborted));
  assert.ok(!game.players.has(guest));
  waiting(8);
  Object.assign(lcd, saved);
  globalThis.fetch = fallback;
  await finish(8);
  assert.equal(game.players.get(guest)?.raid?.planetId, '2-1');
  game.unwatch(guest);
}

// A burst about a visiting ship concerns its pilot, not the actor or everyone at that planet.
mock.timers.enable({ apis: ['setTimeout'] });
game.watch(guest);
await finish(8);
const ship = () => feed('structs.planet.2-1.1-3', 'struct_health', { stub: true, detail: { struct_id: '5-8' } });
for (let i = 0; i < 20; i++) ship();
mock.timers.tick(2499);
waiting();
mock.timers.tick(1);
waiting(8);
await finish(8);
assert.equal(game.isMine('5-8'), false);
assert.equal(game.players.get(guest)?.account, -1);
assert.equal(game.commander?.playerId, '1-7');

// The home player, raiders and substation users can all need the same fallback.
const station = () => feed('structs.grid.substation.4-1.1-3', 'connectionCapacity', { value_p: 500, value_old_p: 1 });
const world = () => feed('structs.planet.2-1.1-3', 'shield_change', { stub: true });
for (const updates of [[station], [world], [station, world, ship]]) {
  updates.forEach((update) => update());
  mock.timers.tick(2500);
  assert.deepEqual([...pending.keys()].sort(), ['1-1', '1-2', '1-8']);
  for (const n of [1, 2, 8]) await finish(n);
  waiting();
}
for (const [type, attributeId] of [['EventGrid', '8-4-1'], ['EventPlanetAttribute', '21-2-1']]) {
  event(type, { attributeId });
  assert.deepEqual([...pending.keys()].sort(), ['1-1', '1-2', '1-8']);
  for (const n of [1, 2, 8]) await finish(n);
}
feed('structs.player.0-1.1-1', 'player_consensus', { planet_id: '2-1' });
mock.timers.tick(2500);
waiting(1);
await finish(1);

// A receipt can satisfy a pending fallback. An event during that read gets one successor.
ship();
event('EventStruct', { id: '5-8' });
event('EventStruct', { id: '5-8' });
event('EventStruct', { id: '5-8' });
assert.equal(pending.get(guest)?.signal?.aborted, false, 'A burst of receipts in one block cannot restart each other');
await finish(8);
waiting(8);
await finish(8);
mock.timers.tick(2500);
waiting();
ship();
game.unwatch(guest);
game.watch(guest);
await finish(8);
mock.timers.tick(2500);
waiting();
game.unwatch(guest);
station();
mock.timers.tick(2500);
assert.deepEqual([...pending.keys()].sort(), ['1-1', '1-2']);
await finish(1);
await finish(2);

// The wallet changed in another tab after this read began. Don't publish its old account.
const old = game.refresh('1-3');
accounts[2].address = 'replacement';
await finish(3);
await old;
assert.equal(game.players.has('1-3'), false);
waiting(3);
await finish(3);
assert.equal(game.players.get('1-3')?.address, 'replacement');

// Even a busy unrelated world should cost only index lookups.
const noScan = () => { throw Error('Unexpected full roster scan'); };
Object.assign(game.players, { values: noScan, [Symbol.iterator]: noScan });
for (let n = 100; n < 200; n++) {
  feed('structs.grid.substation.4-' + n, 'connectionCapacity', { value_p: 50 });
  feed('structs.planet.2-' + n, 'shield_change', { detail: { planetary_shield: '0' } });
  feed('structs.planet.2-' + n, 'struct_health', { detail: { struct_id: '5-' + n, health: '1' } });
}
mock.timers.tick(2500);
waiting();
Reflect.deleteProperty(game.players, 'values');
Reflect.deleteProperty(game.players, Symbol.iterator);

// A failure frees a slot for someone else. Only an explicit new request retries, after backoff.
const warn = mock.method(console, 'warn', () => {});
const previous = game.commander;
const batch = game.refresh();
const retry = Promise.all([game.refresh('1-7'), game.refresh('1-7')]);
waiting(7, 1, 2, 3);
for (const id of ['1-7', '1-1']) {
  pending.get(id)!.reject(Error('offline'));
  pending.delete(id);
  await turn();
}
waiting(2, 3, 4, 5);
for (const n of [2, 3, 4, 5, 6]) await finish(n);
await batch;
assert.equal(game.commander, previous);
assert.equal(warn.mock.callCount(), 2);
mock.timers.tick(1999);
waiting();
mock.timers.tick(1);
waiting(7);
await finish(7);
await retry;
mock.timers.tick(5000);
waiting();

// The first failure has no published player to look up. It re-enters at the normal
// backstop. A shorter gap also catches helpers using a shared supply.
game.watch(guest);
pending.get(guest)!.reject(Error('no initial report'));
pending.delete(guest);
await turn();
mock.timers.tick(5000);
waiting();
const advance = (height: number, gap = false) => {
  live.height = height;
  if (gap) reconnect();
  block({ height, time: new Date().toISOString(), receivedAt: Date.now(), txCount: 0 });
};
const helpers = [...game.players.values()].filter((p) => p !== game.commander).map((p) => p.account + 1);
const connected = helpers.filter(n => n <= 2);
const gridOnly = { capacity:'0', load:'300' };
const helper = () => game.players.get('1-2')!;
advance(120);
waiting(7, ...helpers.slice(0, 3));
for (const n of [7, ...helpers, 8]) await finish(n, 5, n === 2 ? gridOnly : undefined);
waiting();
assert.equal(game.players.get(guest)?.account, -1);
assert.equal(helper().storedCapacity, 0n);
assert.equal(helper().online, true);
share = '200'; // Another pilot joined the station in a missed block.
advance(122, true);
waiting(7, 8, ...connected);
assert.equal(helper().gridPending, true, 'Never make a helper decision on its old share');
assert.equal(helper().online, false);
for (const n of [7, 8, ...connected]) await finish(n, 5, n === 2 ? gridOnly : undefined);
assert.equal(helper().gridPending, false);
assert.equal(helper().connectionCapacity, 200n);
assert.equal(helper().online, false);
advance(123);
waiting();
share = '400';
advance(140, true);
waiting(7, 8, ...connected);
for (const n of new Set([7, 8, ...connected, ...helpers])) await finish(n);
waiting();
game.unwatch(guest);

// A theft that lands during a read invalidates its results, even if the old
// response arrives successfully. A later unrelated block cannot date the ore.
const held = pilot();
let observed = false;
const stolen = game.refresh('1-1').then(() => { observed = true; });
advance(141);
event('EventOreTheft', { victimPlayerId: '1-1', thiefPlayerId: '1-70', amount: '1' });
assert.ok(held.workPending,'the previous report cannot clear a queued order while a receipt is unresolved');
assert.ok(pending.get('1-1')!.signal!.aborted);
await finish(1, 9);
assert.equal(pilot(), held);
assert.equal(observed, false);
waiting(1);
advance(142);
await finish(1, 4);
await stolen;
assert.equal(pilot().readHeight, 141);
assert.ok(!pilot().workPending);
assert.equal(pilot().ore, 4);
waiting();

// A reconnect invalidates an interrupted helper read as well as the active pilot.
const interrupted = game.refresh('1-1');
advance(143, true);
assert.ok(pending.get('1-1')!.signal!.aborted);
waiting(1, 7, 2);
await finish(1, 9);
assert.equal(pilot().ore, 4);
await finish(7);
await finish(2);
await finish(1, 4);
await interrupted;
waiting();

// A settled order can beat the matching websocket block and supply the new height.
const order = game.refresh('1-1');
settled({ status: 'success', playerId: '1-1', height: 144 } as TxJob);
assert.ok(pending.get('1-1')!.signal!.aborted);
await finish(1, 9);
assert.equal(pilot().ore, 4);
await finish(1, 4);
await order;
assert.equal(pilot().readHeight, 144);
advance(144);
waiting();

// A steady stream of live changes cannot postpone the requested snapshot forever.
const hot = game.refresh('1-1');
assert.ok(patch('structs.grid.player.1-1.1-1', 'ore', { value_p: 5, value_old_p: 4 }));
assert.ok(pending.get('1-1')!.signal!.aborted);
await finish(1, 4);
for (let ore = 6; ore <= 50; ore++) {
  assert.ok(patch('structs.grid.player.1-1.1-1', 'ore', { value_p: ore, value_old_p: ore - 1 }));
}
assert.ok(patch('structs.planet.2-1.1-1', 'struct_health', { detail: { struct_id: '5-1', health: '2' } }));
assert.ok(patch('structs.planet.2-1.1-1', 'shield_change', { detail: { planetary_shield: '2' } }));
assert.ok(patch('structs.grid.substation.4-1', 'connectionCapacity', { value_p: '500', value_old_p: share }));
assert.ok(patch('structs.grid.player.1-1.1-1', 'load', { value_p: '501' }));
assert.equal(pending.get('1-1')!.signal!.aborted, false);
await finish(1);
waiting();
await hot;
assert.equal(pilot().ore, 50);
assert.equal(pilot().structs.get('5-1')!.health, 2);
assert.equal(pilot().planet?.planetAttributes?.planetaryShield, '2');
assert.equal(pilot().connectionCapacity, 500n);
assert.equal(pilot().online, false);

// Misrouted or mixed rows leave the last valid report and ownership index intact.
for (const field of ['player', 'home', 'fleet', 'station', 'target', 'struct', 'site']) {
  mismatch = field;
  const n = field === 'fleet' || field === 'target' ? 2 : 1;
  const before = game.players.get('1-' + n);
  const reading = game.refresh('1-' + n);
  await finish(n);
  await reading;
  assert.equal(game.players.get('1-' + n), before, field);
  assert.equal(game.ownerOf('5-1'), pilot());
  mock.timers.tick(2000);
  waiting();
}
mismatch = 'partial';
const partial = game.refresh('1-1');
await finish(1, 7);
await partial;
assert.equal(pilot().ore, 7);
assert.equal(pilot().connectionCapacity, BigInt(share), 'A grid-only station response remains valid');
assert.ok(!pilot().gridPending);
lcd.entity = async () => { throw Error('Station timed out'); };
const delayed = game.refresh('1-1');
await finish(1, 3);
await delayed;
assert.equal(pilot().ore, 3, 'A delayed power check cannot hide a hold change');
assert.equal(pilot().gridPending, true);
assert.equal(pilot().connectionCapacity, 0n, 'Unconfirmed power is never spendable');
lcd.entity = async <T>() => ({ Substation: { id: '4-1' } } as T);
const empty = game.refresh('1-1');
await finish(1, 3);
await empty;
assert.equal(pilot().connectionCapacity, 0n);
assert.ok(!pilot().gridPending, 'A successful station read can confirm a zero share');
// A GRASS capacity value is a stored amount, not a usable amount. The
// initial fixture's empty grid required no diversity requests.
activeIndex=0;
share='630000';
const grid={capacity:'200000',load:'0',structsLoad:'300000'};
let usable='150000', legacy=false;
lcd.entity=async<T>()=>({Substation:{id:'4-1'},gridAttributes:{connectionCapacity:share}} as T);
lcd.diversity=async(ownerId,signal)=>{
  assert.ok(signal);
  if (legacy) throw Error('No diversity endpoint');
  return {stored:{ownerId},storedCapacity:grid.capacity,usablePrimaryCapacity:usable,infusionInventoryComplete:true} as OwnerDiversity;
};
const reload=async()=>{
  const read=game.refresh('1-1');
  await finish(1,5,grid);
  await read;
};
await reload();
assert.equal(pilot().storedCapacity,200000n);
assert.equal(pilot().capacity,150000n);
assert.equal(pilot().online,true);
const capacity=(before:string,after:string)=>patch('structs.grid.player.1-1.1-1','capacity',{value_old_p:before,value_p:after});
assert.ok(capacity('130000','200000'));
assert.equal(pilot().capacity,150000n,'an identical stored amount cannot restore discounted stake');
waiting();
assert.ok(capacity('200000','210000'));
assert.equal(pilot().gridPending,true);
assert.equal(pilot().online,false);
waiting(1);
grid.capacity='210000';
usable='140000';
await finish(1,5,grid);
assert.equal(pilot().capacity,140000n);
assert.equal(pilot().gridPending,false);
event('EventGrid',{gridRecord:{attributeId:'2-1-1',value:'220000'}});
assert.equal(pilot().gridPending,true,'wait for the new supply even before the LCD responds');
grid.capacity='220000';
usable='100000';
await finish(1,5,grid);
assert.equal(pilot().capacity,100000n);
assert.equal(pilot().online,true);
advance(145,true);
assert.equal(pilot().gridPending,true);
legacy=true;
await finish(2);
await finish(1,6,grid);
assert.equal(pilot().ore,6);
assert.equal(pilot().capacity,0n);
assert.equal(pilot().gridPending,true);
assert.ok(patch('structs.grid.player.1-1.1-1','load',{value_p:'1',value_old_p:'0'}));
assert.equal(pilot().online,false,'a later load patch cannot vouch for a missing primary reading');
legacy=false;
await reload();
assert.ok(pilot().online);
assert.equal(pilot().capacity,100000n);
legacy=true;
grid.capacity='0';
await reload();
assert.equal(pilot().capacity,0n);
assert.equal(pilot().gridPending,false,'zero stored capacity requires no diversity endpoint');
assert.ok(pilot().online);
waiting();
mock.reset();
assert.deepEqual(unexpected, []);
console.log('Empire refresh scheduling, live updates, watch handoffs and retry checks passed.');
