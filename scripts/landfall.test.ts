/* Boundaries between daily production, available slots and the signed order queue. */
import assert from 'node:assert/strict';
import type { PlayerState, OwnedStruct } from '../src/game/empire';
import type { ProductionView, ProductionWindow } from '../src/chain/lcd';
import type { TxJob } from '../src/wallet/queue';
import { AMBITS, canTargetAmbit, typeOf } from '../src/data/catalogue';
import { canHit } from '../src/game/practice';
import { hullsFor } from '../src/game/watch/brief';
import { decodeBattle, encodeBattle, validate } from '../src/sim/fleets';
import { passTrial, recordWatchFlight, testStars, trialFor, trialHull, watchFlightLog, watchTrial, watchTrialFor } from '../src/sim/trials';
import { reservedSlots } from '../src/game/actions';
import { ordersFor, sites, buildReason, rigRun, focusTrack, powerReason } from '../src/game/landfall';

const home = '2-80', pid = '1-90', cmd = '5-90';
const p = {
  playerId: pid, planetId: home, fleetId: '9-90', ore: 0, online: true,
  load: 0n, capacity: 500000n, structsLoad: 0n, connectionCapacity: 0n, readAt: 400, readHeight: 91,
  planet: { Planet: { id: home, owner: pid, status: 'active', land: ['5-8', ''], waterSlots: '2', space: [''] } },
  fleet: { id: '9-90', owner: pid, status: 'onStation', locationId: home, commandStruct: cmd, space: ['','5-8'] },
  structs: new Map([[cmd, { id: cmd, typeId: 1, built: true, online: true }]]), steps: new Map(),
} as unknown as PlayerState;
const t = typeOf(14);
const available = sites(p, t, new Set(['planet:water:0']));
assert.deepEqual(available.map(s => s.id), ['2-80:land:1', '2-80:water:1']);
assert.deepEqual(sites(p, typeOf(4), new Set()).map(s => s.id), ['9-90:space:0']);
assert.equal(buildReason(p, t, [], available), null);
p.load = 1n;
assert.match(buildReason(p, t, [], available)!, /power/);
p.load = 0n;
const job = (status: string, patch = {}) => ({
  status, playerId: pid, height: 90, updatedAt: 390, msgs: [{ typeUrl: '/structs.structs.MsgStructBuildInitiate', value: { structTypeId: 14 } }], ...patch,
}) as unknown as TxJob;
const active = ordersFor(p, [job('pending'), job('failed'), job('cancelled'), job('success'), job('waiting', { playerId: '1-91' }),
  job('success', { height: 92 }), job('success', { updatedAt: 420 })]);
assert.deepEqual(active.map(j => j.status), ['pending', 'success', 'success']);
const settled = job('success', { height: 92, msgs: [
  { typeUrl: '/structs.structs.MsgStructBuildInitiate', value: { structTypeId: 14, operatingAmbit: 'land', slot: 1 } },
  { typeUrl: '/structs.structs.MsgFleetDepotBuy', value: { operatingAmbit: 'space', slot: '0' } },
] });
assert.deepEqual([...reservedSlots(pid, ordersFor(p, [settled]))], ['planet:land:1', 'fleet:space:0']);
assert.match(buildReason(p,t,active,available)!, /limit/);
const run = (now = 9000) => rigRun(p, 'mine', [], now);
assert.equal(run().phase, 'missing');
assert.equal(rigRun(p, 'mine', active, 1000).phase, 'ordered');
const s = { id: '5-3', typeId: 14, type: t, locationId: home, built: false, online: false } as OwnedStruct;
p.structs.set(s.id,s);
assert.equal(run().phase, 'building');
s.built = true;
assert.equal(run().phase, 'sync');
p.day = { day:'8', deadline: '10', rules: { mineSteps: 3, refineSteps: 6 } } as ProductionWindow;
const step = { playerId: pid, planetId: home, structId: s.id, kind: 1, required: 3, progress: 2, nextStep: 3 } as ProductionView;
p.steps.set(s.id, step);
assert.equal(run().phase, 'ready');
assert.equal(run(10000).phase, 'sync', 'the old day expires at its deadline');
const mine = run(), refine = rigRun(p,'refine',[],9000);
assert.equal(refine.required, 6);
assert.equal(focusTrack(p,mine,refine),'mine');
p.ore = 1;
assert.equal(focusTrack(p,mine,refine),'refine');
p.fleet!.status = 'away';
assert.equal(focusTrack(p,mine,refine),'raid');
assert.match(buildReason(p,typeOf(4),[],available)!,/away/);
p.fleet!.status = 'onStation';
p.load = 1n;
assert.ok(powerReason(p,s));
assert.equal(run().phase,'power');
p.load = 0n;
step.underRaid = true;
assert.equal(run().phase,'ready','a visitor blocks submission, not activation');
step.underRaid = false;
step.activationBlocker = 'no_ore';
assert.equal(run().phase,'empty');
step.activationBlocker = 'bound_elsewhere';
assert.equal(run().phase,'blocked');
assert.match(run().detail,/Another rig/);
step.activationBlocker = 'invalid_location';
assert.match(run().detail,/current world/);
step.activationBlocker = 'unknown_5-42';
assert.equal(run().detail,'Check this shift again.');
step.online = true;
step.activationBlocker = 'active';
step.submissionBlocker = 'invalid_challenge';
assert.equal(run().detail,'Check this shift again.');
step.submissionBlocker = '';
assert.equal(run().phase,'sync','online alone is not evidence of a job');
Object.assign(step,{attempt:'1',hasOre:true,job:{day:'8',step:3}});
assert.equal(run().phase,'sync','the housing is still idle');
s.online = true;
step.job!.day='7';
assert.equal(run().phase,'sync','expired job');
step.job!.day='8';
step.hasOre=false;
assert.equal(run().phase,'sync','missing ore');
step.hasOre=true;
p.online=false;
assert.equal(run().phase,'power');
p.online=true;
assert.equal(run().phase,'running');
step.underRaid = true;
assert.equal(run().phase,'held');
step.solvedToday = true;
assert.equal(run().phase,'done');
p.retainedSteps = new Set([s.id]);
assert.equal(run().phase,'sync','a prior day cannot receive another credit');
assert.equal(run().step,undefined);
p.retainedSteps.clear();
step.playerId = '1-91';
assert.equal(run().phase,'sync', 'the active commander must own this step');
console.log('Landfall slots, production windows, priority and order guards passed.');

const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v),
} });
for (let id = 2; id <= 13; id++) {
  const code = trialFor(id);
  assert.equal(validate(code.units), null);
  const match = decodeBattle(encodeBattle(code))!;
  assert.equal(trialHull(match.title!, match.units), id);
  assert.equal(watchTrial(match.title!, match.units), undefined);
  assert.equal(recordWatchFlight(match.title!, match.units), false);
  const [, prototype,, enemy] = match.units;
  assert.ok(canTargetAmbit(typeOf(id), 'primaryWeapon', prototype.ambit, enemy.ambit));
  match.units.pop();
  assert.equal(trialHull(match.title!, match.units), undefined, 'removing the picket forfeits the star');
  passTrial(id);
  passTrial(id);
}
assert.equal(testStars().size, 12);
assert.equal(watchFlightLog().length, 0);
assert.throws(() => trialFor(1));
assert.throws(() => trialFor(14));
console.log('All 12 Kestrel designs have legal, shareable tests and a shot at the flagship.');

for (const layer of AMBITS) {
  const offers = hullsFor(layer);
  for (let id = 1; id <= 14; id++) {
    if (!offers.includes(id)) {
      assert.throws(() => watchTrialFor(id, layer));
      continue;
    }
    const code = watchTrialFor(id, layer);
    assert.equal(validate(code.units), null);
    const { title, units } = decodeBattle(encodeBattle(code))!;
    const [, first, second, target] = units;
    assert.deepEqual([target.side, target.type, target.ambit], ['computer', 1, layer]);
    for (const escort of [first, second]) {
      assert.equal(escort.type, id);
      assert.ok(canHit(typeOf(id), escort.ambit, layer));
    }
    assert.deepEqual(watchTrial(title!, units), { id, layer });
    assert.equal(trialHull(title!, units), undefined, 'Watch is separate from Kestrel stars');
    assert.equal(watchTrial(title + ' edited', units), undefined);
    assert.equal(watchTrial(title!, units.slice(0, -1)), undefined);
    assert.equal(watchTrial(title!, [...units, first]), undefined);
    assert.equal(watchTrial(title!, [units[0], second, first, target, units[4]]), undefined);
    for (const edit of [
      { health: 1 }, { type: 1 }, { slot: 2 }, { protects: units[0].id },
      { id: 'player-space-3' }, { side: 'computer' as const },
    ]) {
      const edited = units.slice();
      edited[2] = { ...second, ...edit };
      assert.equal(watchTrial(title!, edited), undefined);
    }
    target.health = 1;
    assert.equal(watchTrial(title!, units), undefined, 'weakening the flagship forfeits credit');
  }
}
const sam = watchTrialFor(10, 'air');
assert.equal(sam.units[3].ambit, 'air');
sam.units[3].ambit = 'space';
assert.equal(watchTrial(sam.title!, sam.units), undefined, 'a different reachable layer needs its own flight');
assert.equal(watchTrial(sam.title!, []), undefined);
console.log('Guild Watch flies each legal counter against the selected layer and rejects edited fleets.');

const flightKey = 'structs.watch.flights.v1';
storage.set(flightKey, '{');
assert.deepEqual(watchFlightLog(), []);
storage.set(flightKey, JSON.stringify([null, { id: 9, layer: 'air', at: 42 }, { id: 10, layer: 'air', at: -1 },
  { id: 10, layer: 'air', at: 42, junk: true }, { id: 10, layer: 'air', at: 41 }]));
assert.deepEqual(watchFlightLog(), [{ id: 10, layer: 'air', at: 42 }]);
storage.delete(flightKey);
assert.equal(recordWatchFlight(sam.title!, sam.units), false);
assert.equal(watchFlightLog().length, 0);
for (const layer of AMBITS) for (const id of hullsFor(layer)) {
  const flight = watchTrialFor(id, layer);
  assert.ok(recordWatchFlight(flight.title!, flight.units));
  assert.ok(recordWatchFlight(flight.title!, flight.units));
  const [row] = watchFlightLog();
  assert.deepEqual([row.id, row.layer], [id, layer]);
}
assert.equal(watchFlightLog().length, 23);
assert.equal(watchFlightLog().filter(p => p.id === 10).length, 2);
const range = watchTrialFor(10, 'air');
for (const [turns, best] of [[22, 22], [11, 11], [15, 11], [0, 11], [11, 11], [2.5, 11], [2, 2]]) {
  assert.ok(recordWatchFlight(range.title!, range.units, turns));
  assert.equal(watchFlightLog()[0].best, best);
}
assert.equal(watchFlightLog().find(p => p.id === 10 && p.layer === 'space')?.best, undefined);
assert.equal(watchFlightLog().length, 23, 'faster wins should replace the existing entry');
storage.set(flightKey, JSON.stringify([{ id: 10, layer: 'air', at: 42, best: '9' }]));
assert.deepEqual(watchFlightLog(), [{ id: 10, layer: 'air', at: 42 }], 'invalid times leave a legacy entry');
assert.equal(storage.size, 2, 'Kestrel stars and the flight log have separate stores');
Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw Error('Storage blocked'); } });
const air = watchTrialFor(10, 'air');
assert.ok(recordWatchFlight(air.title!, air.units, 16));
assert.ok(recordWatchFlight(air.title!, air.units, 21));
assert.equal(watchFlightLog().length, 1);
assert.equal(watchFlightLog()[0].best, 16);
console.log('Watch log keeps each hull-layer pair once and tolerates damaged or blocked storage.');
