/* Local debrief lookup. No history, pilot, clock, storage or network required. */
import assert from 'node:assert/strict';
import type { Brief } from '../src/game/watch/brief';
import type { Sighting } from '../src/game/watch/scout';

let reads = 0;
globalThis.fetch = async () => { reads++; throw Error('Unexpected network read'); };
const { proposal } = await import('../src/game/watch/proposal');
const { watchTrialFor } = await import('../src/sim/trials');
const { refits } = await import('../src/sim/refit');

const trip = { via: 'flight', planet: '2-42', owner: '1-5', hull: 8, layer: 'land' } as const;
const source: Sighting = { at: 100, height: 710, target: {
  name: 'Pilot', guildId: '0-2', playerId: trip.owner, planetId: trip.planet,
  ore: 4, shield: 25, firstBlock: 18, idle: 10, queued: false, visitors: 0, visitor: '', capacity: 1,
  defence: 'armed', command: '5-5', layer: 'land', hidden: false, health: 6, guards: 0, cannons: 0,
} };
const edit = (s: Sighting, patch: Partial<Sighting['target']>): Sighting =>
  ({ ...s, target: { ...s.target, ...patch } });
const current = { ...edit(source, { ore: 7 }), at: 200, height: 720 };
const saved: Extract<Brief, { role: 'maker' }> = { role: 'maker', at: 110, sight: source, hull: 9, layer: 'land' };
const book = { sightings: [source, current], reports: [saved] };
const resolve = (sightings: Sighting[], reports: Brief[] = [saved]) => proposal(trip, { sightings, reports });

// Simulate returning with the same stored rows, in a different array order.
const original = structuredClone(book);
const pick = proposal(trip, book);
assert.ok(pick?.key);
assert.deepEqual({ ...pick, key: '' }, { hull: 9, planet: '2-42', block: 720, planBlock: 710, matched: false, key: '' });
assert.deepEqual(book, original);
assert.deepEqual(resolve([current, source]), pick);
assert.deepEqual(proposal(trip, structuredClone(book)), pick);
assert.ok(resolve([source]), 'plan saved on the current reading');
assert.ok(resolve([{ ...current, height: source.height }]), 'two observations may share a tip');
assert.equal(resolve([current], [{ ...saved, hull: trip.hull }])?.matched, true);
const formation = watchTrialFor(trip.hull, trip.layer).units;
assert.deepEqual(refits(formation).filter(s => s.to === pick.hull).map(s => s.slot).sort(), [0, 1]);

assert.equal(proposal(undefined, book), undefined);
for (const change of [{ via: 'depot' }, { planet: undefined }, { owner: undefined }, { planet: '2-9' },
  { owner: '1-7' }, { hull: 1 }, { layer: 'air' }] as const)
  assert.equal(proposal({ ...trip, ...change }, book), undefined);
assert.equal(resolve([]), undefined);
assert.equal(resolve([current], []), undefined);
const other = edit(current, { playerId: '1-6' });
assert.equal(resolve([source, other]), undefined, 'a new owner invalidates the old pin');
assert.equal(resolve([current, { ...other, at: 150 }]), undefined, 'the owner changed after the source scan');
assert.equal(resolve([current, edit(current, { ore: 0 })]), undefined, 'conflicting readings at the same instant');
assert.equal(resolve([current, edit(source, { guards: 1 })]), undefined, 'source differs from the pinned copy');
assert.equal(resolve([current, { ...source, height: 730 }]), undefined, 'later scan regressed in block');
for (const bad of [
  { ...current, height: 0 }, { ...current, at: 0 }, { ...current, height: 709 }, { ...current, at: 99 },
  edit(current, { defence: 'unknown' }), edit(current, { layer: 'air' }), edit(current, { command: '' }),
  edit(current, { health: 0 }), edit(current, { planetId: '2-9' }), edit(current, { defence: 'missing' }),
  edit(current, { defence: 'away', command: '', layer: '', health: 0 }),
]) assert.equal(resolve([bad]), undefined);
const offline = edit(current, { defence: 'offline' });
assert.ok(resolve([offline]), 'an offline flagship still supplies a practice layer');
assert.ok(resolve([current], [{ ...saved, sight: edit(source, { defence: 'offline' }) }]));
assert.ok(resolve([offline], [{ ...saved, sight: offline, at: 210 }]));
assert.equal(resolve([edit(offline, { layer: '' })]), undefined);
assert.notEqual(resolve([offline])?.key, pick.key);

// Never resurrect an older compatible row when the most recent design is
// ambiguous or its source is ahead of the latest pin.
const recent = { ...saved, at: 300 };
for (const bad of [
  { ...saved, hull: 8 }, { ...recent, hull: 1 }, { ...recent, layer: 'air' as const, hull: 10 },
  { ...recent, sight: edit(source, { layer: 'air' }) }, { ...recent, sight: edit(source, { defence: 'unknown' }) },
  { ...recent, sight: { ...source, height: 0 } }, { ...recent, sight: { ...source, height: 721 } },
  { ...recent, sight: { ...current, at: 210 } }, { ...recent, sight: edit(current, { ore: 0 }) },
]) assert.equal(resolve([current], [saved, bad]), undefined);
assert.equal(resolve([current], [{ ...saved, at: 99 }]), undefined);
assert.deepEqual(resolve([current], [{ ...recent, sight: other }, { ...recent, sight: undefined },
  { ...recent, sight: edit(source, { planetId: '2-9' }) }, { role: 'scout', at: 220, sight: current }, saved]), pick);
for (const replacement of [
  resolve([current], [saved, recent]), // Re-saved hull, even with an identical source.
  resolve([current], [{ ...saved, sight: edit(source, { ore: 6 }) }]),
  resolve([edit(current, { guards: 1 })]), // Same time and block, different contents.
  resolve([{ ...current, at: 201 }]),
]) {
  assert.ok(replacement);
  assert.equal(replacement.hull, pick.hull);
  assert.notEqual(replacement.key, pick.key);
}

// SAMs fire from Land and cannot cover a concealed command ship in Air.
const air = edit(source, { layer: 'air' });
const concealed = edit(current, { layer: 'air', hidden: true });
const fly = (hull: number, plan: number, pin: Sighting, sight = air) => {
  const flight = { ...trip, layer: 'air' as const, hull };
  return proposal(flight, { sightings: [pin], reports: [{ ...saved, hull: plan, layer: 'air', sight }] });
};
assert.ok(fly(5, 10, air));
assert.equal(fly(5, 7, air)?.hull, 7);
assert.equal(fly(7, 7, air)?.matched, true);
assert.equal(fly(10, 7, air)?.hull, 7, 'let the yard explain an incompatible firing bay');
assert.equal(fly(5, 10, concealed), undefined);
assert.equal(fly(10, 5, concealed), undefined);
assert.equal(fly(5, 10, edit(current, { layer: 'air' }), edit(air, { hidden: true })), undefined);
assert.ok(fly(5, 5, concealed)?.matched);
const now = Date.now;
try {
  Date.now = () => { throw Error('Clock belongs to the validated trip accessor'); };
  assert.deepEqual(proposal(trip, book), pick);
} finally { Date.now = now; }
assert.equal(reads, 0);
console.log('watch proposal: two bays, trip, current pin, owner, conflicts, concealment and same-hull replacement passed');
