/** Which hulls could reach the flagship at each destination? Simulate
 * placement only. The scan is never mutated, and reach says nothing about
 * another pilot's intentions, charge or the outcome of a shot. */
import { AMBITS, WEAPON_SYSTEMS, hasWeapon, typeOf, weaponField, type Ambit } from '../data/catalogue';
import { attackBlock, attackTargets, canAct, defenses } from '../screens/planetActions';
import type { Arena } from './bridgeFight';
import type { OwnedStruct, PlayerState } from './empire';

export type Approach = { guns:string[]; cover:number };
export function approaches(p:PlayerState,flag:OwnedStruct,arena:Arena,lost:(id:string)=>boolean) {
  const ship=arena.structs.get(flag.id), fleet=arena.fleets.find(f=>f.id===p.fleetId);
  const home=arena.planet.id===p.planetId;
  if (arena.issue || !arena.readAt || arena.readAt>Date.now()+1000 || Date.now()-arena.readAt>=30_000 ||
      !ship || !canAct(ship) || !fleet || fleet.commandStruct!==flag.id || fleet.owner!==p.playerId ||
      fleet.locationId!==arena.planet.id || fleet.locationId!==p.fleet?.locationId || fleet.status!==p.fleet.status ||
      (fleet.locationListForward || '')!==(p.fleet.locationListForward || '') || (fleet.locationListBackward || '')!==(p.fleet.locationListBackward || '') ||
      home && (arena.planet.locationListStart || '')!==(p.planet?.Planet.locationListStart || '') ||
      ship.Struct.operatingAmbit!==flag.ambit || !!ship.structAttributes?.isHidden!==!!flag.hidden) return;
  const weapons=[];
  for (const [id,unit] of arena.structs) {
    if (lost(id) || !unit.structAttributes || unit.structAttributes.isOnline==null || unit.structAttributes.isBuilt==null) return;
    if (unit.Struct.owner===p.playerId) continue;
    const hull=typeOf(unit.Struct.type);
    if (!hull) return;
    if (canAct(unit)) weapons.push({id,hull});
  }
  const map=new Map<Ambit,Approach>();
  const test={...arena,structs:new Map(arena.structs)};
  for (const layer of AMBITS) {
    test.structs.set(flag.id,{...ship,Struct:{...ship.Struct,operatingAmbit:layer}});
    const ward={...flag,ambit:layer,defenders:ship.structDefenders || []};
    const guns=weapons.filter(({id,hull})=>WEAPON_SYSTEMS.some(w=>hasWeapon(hull,w) && !attackBlock(test,id,flag.id,w) &&
      (weaponField(hull,w,'Targets')<=1 || attackTargets(test,id,w).size>=weaponField(hull,w,'Targets'))));
    map.set(layer,{guns:guns.map(({hull})=>hull.defaultCosmeticName),cover:defenses(test,ward).guards.length});
  }
  return map;
}
