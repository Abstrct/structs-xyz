/* Drafts for ordinary training. No modifiers or special-case combat rules. A formation
 * is just nine legal fleet slots, so it travels in an ordinary battle or replay code. */
import { AMBITS, COMMAND_SHIP_ID, TYPES_BY_ID, canTargetAmbit, hasWeapon, type Ambit } from '../data/catalogue';
import { rngFor } from '../core/util';
import { FLEET_TYPES, fits, layout, unitId, type Preset, type Unit } from './fleets';

export const FORMATIONS = [
  { name: 'Line', icon: 'ship', hint: 'Two ships in every layer' },
  { name: 'Strike', icon: 'target', hint: 'Concentrate fire on their flagship' },
  { name: 'Escort', icon: 'shield', hint: 'Three ships guard your flagship' },
] as const;
export type Formation = typeof FORMATIONS[number]['name'];
export type TrainingSize = Exclude<Preset, 'random'>;

// Keep the original learning fleet in Line. Strike sends bombers and offshore fire
// against ground targets, interceptors and launchers against the high orbit fleet.
const STRIKE: Record<'land' | 'space', number[]> = {
  land: [2, 6, 6, 8, 9, 9, 11, 11],
  space: [2, 3, 4, 7, 7, 10, 10, 13],
};
const ESCORT: typeof STRIKE = {
  land: [2, 4, 6, 7, 9, 9, 10, 11],
  space: [2, 3, 4, 7, 8, 10, 11, 13],
};

export function formation(size: TrainingSize, name: Formation): Unit[] {
  const line = layout(size, '').filter(u => u.side === 'player');
  if (name === 'Line') return line;
  const cmd = line.find(u => u.type === COMMAND_SHIP_ID)!;
  const types = (name === 'Strike' ? STRIKE : ESCORT)[size === 'hard' ? 'space' : 'land'];
  const fleet = [cmd];
  for (const type of types) {
    const ambit = AMBITS.find(layer => fits(type, layer))!;
    const slot = fleet.filter(u => u.type !== COMMAND_SHIP_ID && u.ambit === ambit).length;
    const protects = name === 'Escort' && ambit === cmd.ambit ? cmd.id : null;
    fleet.push({ side: 'player', type, ambit, slot, id: unitId('player', type, ambit, slot), protects });
  }
  return fleet;
}

export function sameFleet(a: Unit[], b: Unit[]): boolean {
  return a.length === b.length && a.every(u => b.some(v => u.id === v.id && u.type === v.type &&
    u.ambit === v.ambit && u.protects === v.protects && u.health === v.health));
}

/** Keep the size, layers and guard assignments of a preset, varying the ships in its slots. */
export function shuffleHulls(size: TrainingSize, seed: string): Unit[] {
  const random = rngFor(seed);
  return layout(size, seed).map(unit => {
    if (unit.type === COMMAND_SHIP_ID) return unit;
    const picks = FLEET_TYPES.filter(t => t.id !== COMMAND_SHIP_ID && fits(t.id, unit.ambit) && (!unit.protects || t.canDefend));
    return { ...unit, type: picks[Math.floor(random() * picks.length)].id };
  });
}

export function threatens(unit: Unit, target: Ambit) {
  const t = TYPES_BY_ID[unit.type];
  return (['primaryWeapon', 'secondaryWeapon'] as const).some(ws =>
    hasWeapon(t, ws) && canTargetAmbit(t, ws, unit.ambit, target));
}

export function flagshipCoverage(draft: Unit[]) {
  const mine = draft.find(u => u.side === 'player' && u.type === COMMAND_SHIP_ID)!;
  const enemy = draft.find(u => u.side === 'computer' && u.type === COMMAND_SHIP_ID)!;
  const fleet = draft.filter(u => u.side === 'player');
  return {
    attackers: fleet.filter(u => threatens(u, enemy.ambit)).length,
    guards: fleet.filter(u => u.protects === mine.id && u.ambit === mine.ambit && TYPES_BY_ID[u.type].canDefend).length,
  };
}
