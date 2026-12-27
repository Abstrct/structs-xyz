/* Only synthetic commanders. Neither an LCD nor a wallet is needed. */
import assert from 'node:assert/strict';
import { lcd, LCD_URL, type RawPlayer, type StructFull } from '../src/chain/lcd';
import type { PlayerState } from '../src/game/empire';
import { observeHome, recallReason, saveHome } from '../src/game/homeworld';
import { HomeDrill } from '../src/game/homeDrill';
import { checkFleet } from '../src/game/targets';
import type { TxJob } from '../src/wallet/queue';

function state(n: number, playerId = '1-6', planetId = '2-80') {
  return {
    playerId, planetId, fleetId: '9-6', account: 0, online: true, ore: 7, alpha: 12345678901234567890123456n,
    readAt: 1000 + n, readHeight: 100 + n, lastAction: 100 + n,
    planet: { Planet: { id: planetId, owner: playerId, status: 'active', locationListStart: '', locationListCount: '0' } },
    fleet: { id: '9-6', owner: playerId, commandStruct: '5-11', locationId: '2-41', status: 'away' },
    structs: new Map([['5-11', { id: '5-11', typeId: 1, built: true, online: true, locationId: '9-6' }]]),
  } as unknown as PlayerState;
}

function order(status: string, name = 'MsgFleetMove', playerId = '1-6') {
  return { playerId, status, height: 100, updatedAt: 999,
    msgs: [{ typeUrl: '/structs.structs.' + name, value: {} }] } as TxJob;
}

const p = state(1);
assert.equal(recallReason(p, []), '', 'recall requires no charge');
p.planet!.Planet.locationListStart = '9-7';
assert.equal(recallReason(p, []), '', 'visitors cannot block their host');
assert.equal(recallReason(p, [order('cancelled'), order('failed'), order('success'),
  order('pending', 'MsgFleetMove', '1-7')]), '');
for (const status of ['signing', 'pending', 'queued', 'waiting'])
  assert.match(recallReason(p, [order(status)]), /pending/);
assert.match(recallReason(p, [order('queued', 'MsgPlanetExplore')]), /pending/);
assert.match(recallReason(p, [{ ...order('success'), height: 102 }]), /pending/);
assert.match(recallReason(p, [{ ...order('success'), updatedAt: 1002 }]), /pending/);
assert.match(recallReason({ ...p, online: false }, []), /power/);
assert.match(recallReason({ ...p, structs: new Map() }, []), /Command Ship/);
for (const change of [{ online: false }, { built: false }, { destroyed: true }, { locationId: '9-7' }, { typeId: 10 }]) {
  const current = state(1);
  Object.assign(current.structs.get('5-11')!, change);
  assert.match(recallReason(current, []), /Command Ship/);
}
assert.ok(recallReason({ ...p, account: -1 }, []));
assert.ok(recallReason({ ...p, planet: null }, []));
assert.ok(recallReason({ ...p, fleet: null }, []));
assert.ok(recallReason({ ...p, fleet: { ...p.fleet!, owner: '1-2' } }, []));
assert.ok(recallReason({ ...p, fleet: { ...p.fleet!, locationId: p.planetId } }, []));
assert.ok(recallReason({ ...p, planet: { Planet: { ...p.planet!.Planet, status: 'complete' } } }, []));

// A fresh read can contradict any part of the original position. No
// transport is available, even if a new call is added to the review.
globalThis.fetch = async () => { throw Error('Unexpected network access'); };
const remote = structuredClone(p);
lcd.player = async () => ({ Player: { id: remote.playerId, planetId: remote.planetId, fleetId: remote.fleetId } as RawPlayer,
  gridAttributes: { ore: String(remote.ore), load: '1', capacity: '2' } });
lcd.fleet = async () => remote.fleet!;
lcd.planet = async () => remote.planet!;
lcd.struct = async id => ({ Struct: { id, owner: remote.playerId, locationId: remote.fleetId },
  structAttributes: { isOnline: true, isBuilt: true } } as StructFull);
assert.equal(await checkFleet(p), 7);
const world = remote.planet!.Planet;
world.status = 'complete';
await assert.rejects(checkFleet(p), /home changed/);
world.status = 'active';
world.owner = '1-7';
await assert.rejects(checkFleet(p), /home changed/);
world.owner = p.playerId;
world.id = '2-81';
await assert.rejects(checkFleet(p), /home changed/);
world.id = p.planetId;
remote.fleet!.locationId = '2-42';
await assert.rejects(checkFleet(p), /fleet moved/);
remote.fleet!.locationId = '2-41';
remote.planetId = '2-81';
await assert.rejects(checkFleet(p), /commander changed/);

const storage = new Map<string, string>();
let writes = 0;
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { writes++; storage.set(key, value); },
} });
assert.deepEqual(observeHome(state(1)), []);
for (let i = 0; i < 50; i++) saveHome(state(1));
assert.equal(writes, 1, 'repainting an unchanged base does not churn storage');
const key = Array.from(storage.keys())[0];
assert.ok(key.includes(LCD_URL));
const previous = storage.get(key)!;
const back = state(2);
Object.assign(back.fleet!, { status: 'onStation', locationId: back.planetId });
back.ore = 4;
back.planet!.Planet.locationListStart = '9-7';
back.alpha++;
assert.deepEqual(observeHome(back), ['Fleet back home', 'Visiting fleets · 0 → 1', 'Ore held · 7 → 4']);
assert.deepEqual(observeHome(back), []);
assert.match(recallReason(back, []), /already home/);
assert.deepEqual(observeHome(state(3, '1-7')), []);
assert.deepEqual(observeHome(state(3, '1-6', '2-81')), []);
assert.deepEqual(observeHome({ ...state(3), planet: null }), []);
assert.deepEqual(observeHome({ ...state(3), account: -1 }), []);
assert.deepEqual(observeHome({ ...state(3), ore: NaN }), []);
assert.deepEqual(observeHome({ ...state(3), fleet: null }), []);
assert.deepEqual(observeHome({ ...state(3), readAt: Date.now() + 60_000 }), []);
saveHome(state(1));
assert.deepEqual(observeHome({ ...back, readAt: 1003, readHeight: 103, alpha: back.alpha - 1n }), ['Alpha -0.000001'],
  'partial, late and foreign reads cannot replace the last reliable observation');
saveHome(state(4));
Object.defineProperty(globalThis, 'document', { value: { hidden: true }, configurable: true });
saveHome({ ...state(5), ore: 0 });
Reflect.deleteProperty(globalThis, 'document');
const gain = state(5);
gain.alpha += 1230000n;
assert.deepEqual(observeHome(gain), ['Alpha +1.23']);
for (const invalid of ['not JSON', '[]', 'null', '{"height":4}', JSON.stringify({ ...JSON.parse(previous), alpha: 'broken' })]) {
  storage.set(key, invalid);
  assert.deepEqual(observeHome(back), []);
}
Object.defineProperty(globalThis, 'localStorage', { get() { throw new Error('Storage blocked'); } });
assert.deepEqual(observeHome(back), []);
saveHome(back);
// All practice paths also work with storage disabled. At most one ore can
// be recovered in this exercise. A recall before the raid wins nothing.
for (const sea of [false, true]) for (const risk of [false, true]) {
  for (const rival of [false, true]) for (const abort of [false, true]) {
    const drill = new HomeDrill();
    if (sea) drill.advance(true);
    assert.equal(drill.sea, sea);
    for (const beat of ['build', 'mine', 'forge']) {
      assert.equal(drill.beat, beat);
      drill.advance();
    }
    assert.equal(drill.ore, 1);
    drill.advance(risk);
    assert.equal(drill.banked, !risk);
    drill.advance(); // fit
    drill.advance(); // preview
    if (rival) drill.advance(true);
    assert.equal(drill.out, false);
    assert.equal(drill.ore, +risk);
    drill.advance();
    assert.equal(drill.out, true);
    drill.advance(abort);
    if (!abort) drill.advance();
    assert.equal(drill.done, true);
    assert.equal(drill.out, false);
    assert.equal(drill.caught, rival && risk && !abort);
    assert.equal(drill.ore, abort ? +risk : rival ? 1 : 1 + +risk);
    drill.advance();
    assert.deepEqual(drill, new HomeDrill(), 'Another flight always starts clean');
  }
}
console.log('Homeworld passed fleet gates, scoped readings, precise Alpha changes and all 16 practice paths.');
