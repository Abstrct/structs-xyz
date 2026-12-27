import { canTargetAmbit, hasWeapon, typeOf, WEAPON_SYSTEMS, type Ambit } from '../data/catalogue';
import { chainSetup, YOU } from './fleets';
import { watchTrialFor } from './trials';
import { turnFromReplay } from './turning';

/** A short gunnery trial for a requested blueprint. The selected escort
 * fires on the specified layer, with a picket close by as a second target.
 * Keep the seed and full starting state so every pilot gets the same turn. */
export function escortTurn(hull: number, layer: Ambit) {
  const { units } = watchTrialFor(hull, layer);
  const [, escort, , target] = units;
  const type = typeOf(hull);
  const weaponSystem = WEAPON_SYSTEMS.find(w => hasWeapon(type, w) && canTargetAmbit(type, w, escort.ambit, layer));
  if (!weaponSystem) throw Error('Select a weapon that can reach the target.');
  const seed = 'range-' + hull + '-' + layer;
  const { idMap } = chainSetup(units, seed, { player: 9, computer: 9 });
  const turn = turnFromReplay({ units, seed, start: 1000, txs: [{ signer: YOU.id, height: 1001, msg: {
    '@type': '/structs.structs.MsgStructAttack', operatingStructId: idMap[escort.id], targetStructId: [idMap[target.id]], weaponSystem,
  } }] });
  if (!turn) throw Error('No decisive order for this design. Choose another flight recorder.');
  return turn;
}
