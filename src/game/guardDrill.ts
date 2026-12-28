/** A range exercise. Both ships are hypothetical and ready in the same
 * orbit. No player, account, orders, hit rolls or damage predictions. */
import { AMBIT_FLAG, STRUCT_TYPES, WEAPON_SYSTEMS, canTargetAmbit, counterReach, hasWeapon,
  weaponField, weaponLabel, type Ambit, type StructType } from '../data/catalogue';

const ships = (a:Ambit) => STRUCT_TYPES.filter(t=>t.category==='fleet' && t.id!==1 && (t.possibleAmbit & AMBIT_FLAG[a]));

/** Prefer a weapon that can be answered, so the difference between
 * intercept and counterfire is visible. Some attacks allow only a block. */
export function guardDrill(layer:Ambit,from:Ambit) {
  const attackers=ships(from).sort((a,b)=>Number(b.attackCounterable)-Number(a.attackCounterable));
  for (const ship of attackers) {
    const weapon=WEAPON_SYSTEMS.find(w=>hasWeapon(ship,w) && canTargetAmbit(ship,w,from,layer));
    if (!weapon) continue;
    const block=!!weaponField(ship,weapon,'Blockable');
    const answer=!!(ship.attackCounterable && weaponField(ship,weapon,'Counterable'));
    return {ship,weapon,label:weaponLabel(ship,weapon),block,answer,
      designs:ships(layer).filter(t=>t.canDefend),
      counter:(t:StructType)=>answer && counterReach(t,layer,from)};
  }
}
