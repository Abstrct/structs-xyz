/** Compare the practice range to a ready formation in the live field rules. */
import assert from 'node:assert/strict';
import type { RawFleet, RawPlanet, StructFull } from '../src/chain/lcd';
import { AMBITS, COMMAND_SHIP_ID, STRUCT_TYPES, WEAPON_SYSTEMS, ambitsOf, counterReach, guardReplies,
  hasWeapon, typeOf, weaponField, weaponLabel, type Ambit, type StructType } from '../src/data/catalogue';
import { guardDrill } from '../src/game/guardDrill';
import { asOwned, attackBlock, defenses, guardBlock, type Field } from '../src/screens/planetActions';

const catalogue = structuredClone({ AMBITS, STRUCT_TYPES, WEAPON_SYSTEMS });
const names: Record<Ambit, string[]> = {
  space: ['Cataclysm', 'Gambit', 'Skylight'],
  air: ['Squall', 'Rolling Thunder', 'Skimmer'],
  land: ['Archer', 'Breakaway', 'Longshot'],
  water: ['Hydra', 'Kraken', 'Leviathan'],
};
const world: RawPlanet = {
  id: '2-1', owner: '1-1', name: 'Helion', status: 'active', creator: '', maxOre: '0',
  space: [], air: [], land: [], water: [], spaceSlots: '0', airSlots: '0', landSlots: '0', waterSlots: '0',
  locationListStart: '9-2', locationListLast: '9-2', locationListCount: '1', locationListExtra: '',
};
const fleet = (home: boolean): RawFleet => ({
  id: home ? '9-1' : '9-2', owner: home ? world.owner : '1-2', status: home ? 'onStation' : 'away',
  locationType: 'planet', locationId: world.id, locationListForward: '', locationListBackward: '',
  space: [], air: [], land: [], water: [], commandStruct: '',
});
function place(f: Field, fleet: RawFleet, layer: Ambit, type: StructType) {
  const index = String(f.structs.size + 1), id = '5-' + index;
  const s: StructFull = {
    Struct: { id, index, type: String(type.id), owner: fleet.owner, creator: '', locationType: 'fleet',
      locationId: fleet.id, operatingAmbit: layer, slot: String(fleet[layer].length) },
    structAttributes: { status: '7', health: String(type.maxHealth), isBuilt: true, isOnline: true, isMaterialized: true },
  };
  if (type.id === COMMAND_SHIP_ID) fleet.commandStruct = id;
  else fleet[layer].push(id);
  f.structs.set(id, s);
  return s;
}

let checks = 0;
for (const layer of AMBITS) for (const from of AMBITS) {
  const pair = from + ' → ' + layer;
  const drill = guardDrill(layer, from);
  assert.ok(drill, pair);
  const { ship, weapon, designs } = drill;
  assert.ok(names[from].includes(ship.defaultCosmeticName) && hasWeapon(ship, weapon), pair);
  assert.equal(drill.label, weaponLabel(ship, weapon), pair);
  assert.deepEqual(designs.map(t => t.defaultCosmeticName), names[layer], pair);
  const home = fleet(true), visitor = fleet(false);
  const field: Field = { planet: world, fleets: [home, visitor], structs: new Map() };
  const ward = place(field, home, layer, typeOf(COMMAND_SHIP_ID));
  const attacker = place(field, visitor, from, ship);
  assert.equal(attackBlock(field, attacker.Struct.id, ward.Struct.id, weapon), null, pair);
  const guards = designs.map(t => place(field, home, layer, t).Struct.id);
  for (const id of guards) assert.equal(guardBlock(field, id, ward.Struct.id), null, pair);
  ward.structDefenders = guards;
  const live = defenses(field, asOwned(ward), asOwned(attacker), weapon);
  // Land artillery is the only available example that forbids a reply.
  assert.equal(drill.answer, !(from === 'land' && layer === 'water'), pair);
  designs.forEach((design, i) => {
    const context = pair + ' with ' + design.defaultCosmeticName;
    assert.equal(drill.block, live.guards.includes(guards[i]), context);
    assert.equal(drill.counter(design), live.counters.includes(guards[i]), context);
    checks++;
  });
}
assert.equal(checks, 48);

// A guard preview lists a layer if at least one legal shot from there can draw a reply.
const ships = STRUCT_TYPES.filter(t => t.category === 'fleet');
let previews = 0;
for (const layer of AMBITS) for (const escort of ships.filter(t => t.canDefend)) {
  // Use another ward when Spearpoint itself guards. A fleet has only one flagship.
  const target = escort.id === COMMAND_SHIP_ID
    ? ships.find(t => t.id !== COMMAND_SHIP_ID && ambitsOf(t.possibleAmbit).includes(layer))!
    : typeOf(COMMAND_SHIP_ID);
  for (const from of ambitsOf(escort.possibleAmbit)) {
    const pair = `${escort.defaultCosmeticName} in ${from} guarding ${target.defaultCosmeticName} in ${layer}`;
    const replies = new Set<Ambit>();
    for (const ship of ships) for (const origin of ambitsOf(ship.possibleAmbit)) {
      const home = fleet(true), visitor = fleet(false);
      const field: Field = { planet: world, fleets: [home, visitor], structs: new Map() };
      const ward = place(field, home, layer, target);
      const guard = place(field, home, from, escort).Struct.id;
      const attacker = place(field, visitor, origin, ship);
      assert.equal(guardBlock(field, guard, ward.Struct.id), null, pair);
      ward.structDefenders = [guard];
      for (const weapon of WEAPON_SYSTEMS) {
        if (!hasWeapon(ship, weapon) || attackBlock(field, attacker.Struct.id, ward.Struct.id, weapon)) continue;
        const live = defenses(field, asOwned(ward), asOwned(attacker), weapon);
        assert.equal(live.guards.includes(guard), from === layer && weaponField(ship, weapon, 'Blockable'),
          `${pair} against ${ship.defaultCosmeticName} ${weapon}`);
        if (live.counters.includes(guard)) replies.add(origin);
      }
    }
    assert.deepEqual(guardReplies(escort, from, layer), AMBITS.filter(a => replies.has(a)), pair);
    previews++;
  }
}

const bomber = guardDrill('land', 'air')!;
assert.equal(bomber.ship.defaultCosmeticName, 'Rolling Thunder');
assert.equal(bomber.label, 'Plasma Bomb');
assert.deepEqual(bomber.designs.filter(bomber.counter).map(t => t.defaultCosmeticName), ['Longshot']);
const missile = guardDrill('air', 'land')!;
assert.equal(missile.ship.defaultCosmeticName, 'Longshot');
assert.deepEqual(missile.designs.filter(missile.counter).map(t => t.defaultCosmeticName), ['Rolling Thunder']);
assert.equal(guardDrill('land', 'land')!.ship.defaultCosmeticName, 'Breakaway', 'prefer an answerable shot');
const artillery = guardDrill('water', 'land')!;
assert.equal(artillery.ship.defaultCosmeticName, 'Archer');
assert.equal(artillery.label, 'Artillery Strike');
assert.ok(artillery.block && !artillery.answer);
assert.ok(artillery.designs.some(t => counterReach(t, 'water', 'land')), 'a guard has range');
assert.deepEqual(artillery.designs.filter(artillery.counter), [], 'artillery prevents even an in-range counter');
assert.equal(guardDrill('air', 'water')!.label, 'AA-Cannons', 'the secondary reaches Air');
assert.notEqual(guardDrill('land', 'air')!.designs, bomber.designs, 'each visit gets its own choices');
assert.deepEqual({ AMBITS, STRUCT_TYPES, WEAPON_SYSTEMS }, catalogue, 'drills must leave the catalogue and ordering intact');
console.log(`Guard drill · 16 layer pairs, 48 practice escorts and ${previews} guard previews agree with live interception and counterfire.`);
