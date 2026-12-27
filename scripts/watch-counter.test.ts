/* Offline battle bookkeeping. Run with node --import tsx scripts/watch-counter.test.ts. */
import assert from 'node:assert/strict';
import { BattleSession } from '../src/screens/battle/session';
import { Chain, type AttackDetail } from '../src/sim/chain';
import { chainSetup, CPU, YOU } from '../src/sim/fleets';
import { watchTrialFor } from '../src/sim/trials';

function fight(guards = 0, hp = 3, artillery = false) {
  const { units } = artillery ? watchTrialFor(8, 'land') : watchTrialFor(3, 'space');
  for (let i = 1; i <= guards; i++) units[i].protects = units[0].id;
  units[4].health = hp;
  const { setup, idMap } = chainSetup(units, 'return', { player: 9, computer: 9 });
  const [flag, escort, wing, enemy, picket] = units.map(u => idMap[u.id]);
  const session = new BattleSession(new Chain(setup), 'easy', 'return', 2000);
  const attacks: AttackDetail[] = [];
  session.onBlock = b => {
    for (const e of b.events) if (e.category === 'struct_attack') attacks.push(e.detail);
  };
  session.start();
  // Drive the first four blocks explicitly, before the Easy pilot reacts.
  const tick = () => session.update(session.blockMs);
  const strafe = () => {
    session.chain.submit(CPU.id, { '@type': '/structs.structs.MsgStructAttack',
      operatingStructId: picket, targetStructId: [flag], weaponSystem: 'secondaryWeapon' });
    tick();
  };
  return { session, attacks, tick, strafe, flag, escort, wing, enemy, picket };
}

for (const guards of [0, 1]) {
  const { session, attacks, strafe, flag, escort, picket } = fight(guards);
  strafe();
  const rows = attacks[0].eventAttackShotDetail;
  assert.equal(rows.length, 3, 'Starfighter attack run');
  assert.deepEqual(session.returned, guards ? { [flag]: 2, [escort]: 1 } : { [flag]: 2 });
  const damage = rows.reduce((total, shot) => total + (shot.damage || 0), 0);
  assert.deepEqual(session.dealt, { [picket]: damage });
  assert.deepEqual(session.stats[CPU.id], { attacks: 1, damage, blocked: guards,
    evaded: 0, countered: 2 + guards, failed: 0 });
  assert.equal(session.stats[YOU.id].damage, 0, 'passive counters stay out of ordered damage');
}

for (const guards of [1, 2]) {
  const { session, attacks, strafe, escort, wing, picket } = fight(guards, guards);
  strafe();
  const row = attacks[0].eventAttackShotDetail[0];
  assert.equal(row.eventAttackDefenderCounterDetail?.at(-1)?.counterDestroyedAttacker, true);
  assert.deepEqual(session.kills.map(k => k.structId), [picket]);
  assert.deepEqual(session.returned, guards === 1 ? { [escort]: 1 } : { [escort]: 1, [wing]: 1 },
    'each guard fires once and the attacker dies before the target can counter');
  assert.deepEqual(session.dealt, { [picket]: 0 });
  assert.equal(session.stats[CPU.id].countered, guards);
}

{
  const { session, tick, escort, wing, enemy } = fight();
  // Fire from both player slots. An intervening order without enough charge fails.
  for (const hull of [escort, wing, null, wing]) {
    if (hull) session.submit({ '@type': '/structs.structs.MsgStructAttack',
      operatingStructId: hull, targetStructId: [enemy], weaponSystem: 'primaryWeapon' });
    tick();
  }
  assert.equal(session.stats[YOU.id].failed, 1);
  assert.equal(session.stats[YOU.id].attacks, 2);
  assert.deepEqual(session.returned, { [enemy]: 4 });
  assert.equal(session.stats[YOU.id].countered, 4);
}

{
  const { session, tick, escort, enemy } = fight(0, 3, true);
  session.submit({ '@type': '/structs.structs.MsgStructAttack',
    operatingStructId: escort, targetStructId: [enemy], weaponSystem: 'primaryWeapon' });
  tick();
  assert.equal(session.stats[YOU.id].attacks, 1);
  assert.deepEqual(session.returned, {}, 'Mobile Artillery avoids counterfire');
  assert.equal(session.stats[YOU.id].countered, 0);
}
console.log('Watch counterfire passed for multi-shot volleys, target and guard, guard kill and repeated fire.');
