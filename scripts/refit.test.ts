/* Offline one-slot rematches. Run with node --import tsx scripts/refit.test.ts. */
import assert from 'node:assert/strict';
import { AMBITS, COMMAND_SHIP_ID, WEAPON_SYSTEMS, typeOf, type Ambit } from '../src/data/catalogue';
import { hullsFor } from '../src/game/watch/brief';
import { Chain } from '../src/sim/chain';
import { chainSetup, decodeBattle, encodeBattle, fits, FLEET_TYPES, layout, validate, YOU, type Unit } from '../src/sim/fleets';
import { flagshipCoverage } from '../src/sim/formations';
import { applyRefit, refits } from '../src/sim/refit';
import { trialFor, trialHull, watchTrial, watchTrialFor } from '../src/sim/trials';

// Check the charge comparison against the real local simulator. Probe both
// weapons against an unguarded command from a fresh block at each charge.
const costs = new Map<string, number | null>();
function charge(type: number, target: Ambit) {
  const key = type + '-' + target;
  if (!costs.has(key)) {
    const { units } = trialFor(type);
    units[3].ambit = target;
    let minimum: number | null = null;
    const t = typeOf(type);
    for (let n = 1; minimum === null && n <= Math.max(t.primaryWeaponCharge, t.secondaryWeaponCharge); n++) {
      for (const weaponSystem of WEAPON_SYSTEMS) {
        const { setup, idMap } = chainSetup(units, key, { player: n - 1, computer: 0 });
        const sim = new Chain(setup);
        sim.submit(YOU.id, { '@type': '/structs.structs.MsgStructAttack', weaponSystem,
          operatingStructId: idMap[units[1].id], targetStructId: [idMap[units[3].id]] });
        if (sim.produceBlock().txs[0].ok) minimum = n;
      }
    }
    costs.set(key, minimum);
  }
  return costs.get(key);
}

let swaps = 0;
function check(units: Unit[], title = 'Refit') {
  const before = structuredClone(units);
  for (const u of units) Object.freeze(u);
  Object.freeze(units);
  const base = flagshipCoverage(units);
  const target = units.find(u => u.side === 'computer' && u.type === COMMAND_SHIP_ID)!.ambit;
  const list = refits(units);
  assert.deepEqual(list, refits(units), 'stable options on reopening');
  const expected = units.flatMap((u, i) => u.side !== 'player' || u.type === COMMAND_SHIP_ID ||
    (u.health !== undefined && u.health < typeOf(u.type).maxHealth) ? [] : FLEET_TYPES
    .filter(t => t.id !== COMMAND_SHIP_ID && t.id !== u.type && fits(t.id, u.ambit) && (!u.protects || t.canDefend))
    .map(t => [i, t.id]));
  assert.deepEqual(list.map(r => [r.index, r.to]).sort(), expected.sort());
  for (const [i, r] of list.entries()) {
    const old = units[r.index];
    assert.equal(r.from, old.type);
    assert.equal(r.layer, old.ambit);
    assert.equal(r.slot, old.slot);
    assert.equal(r.reachBefore, base.attackers);
    if (i) assert.ok(list[i - 1].reachAfter >= r.reachAfter);
    assert.equal(r.shotBefore, charge(r.from, target));
    assert.equal(r.shotAfter, charge(r.to, target));
    assert.equal(r.watts * 1000, typeOf(r.to).buildDraw - typeOf(r.from).buildDraw);
    const changed = applyRefit(units, Object.freeze(r));
    assert.ok(changed);
    assert.deepEqual(changed, applyRefit(units, { index: r.index, to: r.to }));
    assert.equal(validate(changed), null);
    assert.deepEqual(flagshipCoverage(changed), { attackers: r.reachAfter, guards: base.guards });
    for (const [j, u] of changed.entries()) {
      assert.notEqual(u, units[j], 'a rematch must not share mutable units with the original');
      assert.deepEqual(u, j === r.index ? { ...old, type: r.to } : units[j]);
    }
    const code = encodeBattle({ units: changed, title, blockMs: 6000, difficulty: 'hard' });
    const restored = decodeBattle(code);
    assert.ok(restored);
    assert.equal(encodeBattle(restored), code);
    // Even keeping an original title cannot unlock its exact-layout credit.
    assert.equal(watchTrial(title, restored.units), undefined);
    assert.equal(trialHull(title, restored.units), undefined);
    swaps++;
  }
  assert.deepEqual(units, before);
  return list;
}

for (const mode of ['easy', 'difficult', 'hard', 'random'] as const) {
  for (let i = 0; i < 32; i++) check(layout(mode, 'local' + i));
}
let flights = 0, cheaper = 0;
for (const layer of AMBITS) for (const id of hullsFor(layer)) {
  const flight = watchTrialFor(id, layer);
  const list = check(flight.units, flight.title);
  if (list.some(r => r.watts < 0 && r.reachAfter >= r.reachBefore)) cheaper++;
  flights++;
}
assert.deepEqual([flights, cheaper, swaps], [23, 6, 2284]);
for (let id = 2; id <= 13; id++) {
  const flight = trialFor(id);
  check(flight.units, flight.title);
}
assert.equal(costs.size, 48);

// A faster strike can win over a larger power saving. Some pairings
// can only trade away reach, which must stay visible in the comparison.
const fleet = watchTrialFor(2, 'space').units;
const best = refits(fleet)[0];
assert.deepEqual([best.to, best.shotBefore, best.shotAfter, best.watts], [3, 5, 3, -35]);
assert.ok(refits(fleet).some(r => r.to === 4 && r.shotAfter === 5 && r.watts === -60));
assert.ok(refits(watchTrialFor(10, 'air').units).every(r => r.reachAfter < r.reachBefore && r.shotAfter === null));
assert.deepEqual(refits(fleet.filter(u => u.type === COMMAND_SHIP_ID)), []);
// Edited fleets can begin with an escort. Only its array position identifies
// it, since the Command Ship and this escort both have slot number zero.
const reordered = [fleet[1], fleet[0], ...fleet.slice(2)];
assert.equal(applyRefit(reordered, { index: 0, to: 3 })?.[0].type, 3);
assert.equal(applyRefit(reordered, best), undefined);
const replaced = structuredClone(fleet);
replaced[1].type = 4;
assert.equal(applyRefit(replaced, best), undefined, 'reject stale preview even when the destination still fits');
assert.ok(applyRefit(replaced, { index: 1, to: 3 }));

// Guard both directions. An explicit full hull may be replaced. Damage on
// every other slot, including the opponent, must travel with the rematch.
const hurt = structuredClone(fleet);
for (const u of hurt) u.health = 1;
hurt[1].health = typeOf(hurt[1].type).maxHealth;
hurt[1].protects = hurt[0].id;
hurt[2].protects = hurt[1].id;
assert.deepEqual(check(hurt).map(r => r.index), [1, 1]);
const gone = structuredClone(hurt);
gone[1].health = typeOf(gone[1].type).maxHealth - 1;
assert.deepEqual(refits(gone), []);
assert.equal(applyRefit(gone, best), undefined);
assert.equal(applyRefit(fleet, { ...best, slot: 3 }), undefined);
assert.equal(applyRefit(fleet, { ...best, reachAfter: 99 }), undefined);
assert.equal(applyRefit(fleet, { ...best, from: 4 }), undefined);

// Reject malformed data even when the bad slot is on the other side.
for (const change of [
  { type: 14 }, { type: '2' }, { side: 'other' }, { id: 'player-cmd' }, { slot: 0.5 }, { slot: -1 },
  { ambit: 'air' }, { protects: 'player-cmd' }, { protects: fleet[4].id }, { protects: '' },
  { health: NaN }, { health: null }, { health: 0 }, { health: 1.1 }, { health: 99 },
]) {
  const bad = structuredClone(fleet);
  Object.assign(bad[4], change);
  assert.deepEqual(refits(bad), []);
  assert.equal(applyRefit(bad, best), undefined);
}
for (const bad of [null, [], [null], new Array(3), [...fleet, fleet[1]], fleet.slice(1)]) {
  assert.deepEqual(refits(bad as Unit[]), []);
  assert.equal(applyRefit(bad as Unit[], best), undefined);
}
for (const choice of [null, undefined, {}, { index: 1 }, { to: 3 },
  ...[-1, 0, 1.5, 3, 4, 5, NaN, Infinity, '1'].map(index => ({ index, to: 3 })),
  ...[0, 1, 2, 5, 14, 99, NaN, 3.5, '3'].map(to => ({ index: 1, to }))]) {
  assert.equal(applyRefit(fleet, choice as typeof best), undefined);
}
console.log('Refit passed', swaps, 'one-slot rematches,', costs.size, 'shot comparisons, guard, damage and stale-card checks');
