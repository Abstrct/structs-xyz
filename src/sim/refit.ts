/* A local rematch can change one escort in its starting slot. All comparisons
 * are against the opening layout, before ships move, fire or go into stealth. */
import { AMBITS, COMMAND_SHIP_ID, WEAPON_SYSTEMS, canTargetAmbit, hasWeapon, typeOf, type Ambit, type StructType } from '../data/catalogue';
import { FLEET_TYPES, fits, validate, type Unit } from './fleets';
import { flagshipCoverage } from './formations';

export interface Refit {
  index: number;
  from: number;
  to: number;
  layer: Ambit;
  slot: number;
  reachBefore: number;
  reachAfter: number;
  /** Change in build draw, in watts. Negative saves power. */
  watts: number;
  /** Cheapest attack charge against their Command Ship. Null is out of range. */
  shotBefore: number | null;
  shotAfter: number | null;
}

// Validate the whole starting board, including health from replay codes.
function legal(units: Unit[]) {
  if (!Array.isArray(units) || units.length > 34) return false;
  for (const u of units) {
    if (!u || !Number.isInteger(u.type) || !AMBITS.includes(u.ambit) ||
      !Number.isInteger(u.slot) || (u.type === COMMAND_SHIP_ID && u.slot !== 0)) return false;
    const t = typeOf(u.type);
    if (t?.category !== 'fleet' ||
      (u.protects !== null && (!t.canDefend || !u.protects || typeof u.protects !== 'string')) ||
      (u.health !== undefined && (!Number.isInteger(u.health) || u.health < 1 || u.health > t.maxHealth))) return false;
  }
  return !validate(units);
}

function shot(t: StructType, layer: Ambit, target: Ambit) {
  let cost: number | null = null;
  for (const ws of WEAPON_SYSTEMS) {
    if (hasWeapon(t, ws) && canTargetAmbit(t, ws, layer, target)) {
      cost = Math.min(cost ?? Infinity, t[`${ws}Charge`]);
    }
  }
  return cost;
}

// Compare charge within a coverage tier. When gaining a new shot, prefer
// the faster one. When losing one, never count that loss as a charge saving.
const charge = (r: Refit) => r.shotAfter === null ? 0 : r.shotAfter - (r.shotBefore ?? 0);
const counterRisk = (r: Refit) => Number(typeOf(r.to).attackCounterable) - Number(typeOf(r.from).attackCounterable);
const armour = (r: Refit) => typeOf(r.to).attackReduction - typeOf(r.from).attackReduction;

export function refits(units: Unit[]): Refit[] {
  const swaps: Refit[] = [];
  if (!legal(units)) return swaps;
  const target = units.find(u => u.side === 'computer' && u.type === COMMAND_SHIP_ID)!.ambit;
  const reachBefore = flagshipCoverage(units).attackers;
  for (const [index, u] of units.entries()) {
    if (u.side !== 'player' || u.type === COMMAND_SHIP_ID) continue;
    const old = typeOf(u.type);
    if (u.health !== undefined && u.health !== old.maxHealth) continue;
    const shotBefore = shot(old, u.ambit, target);
    for (const t of FLEET_TYPES) {
      if (t.id === u.type || t.id === COMMAND_SHIP_ID || !fits(t.id, u.ambit) || (u.protects && !t.canDefend)) continue;
      const shotAfter = shot(t, u.ambit, target);
      swaps.push({
        index, from: u.type, to: t.id, layer: u.ambit, slot: u.slot, shotBefore, shotAfter,
        reachBefore, reachAfter: reachBefore + Number(shotAfter !== null) - Number(shotBefore !== null),
        watts: (t.buildDraw - old.buildDraw) / 1000,
      });
    }
  }
  return swaps.sort((a, b) => b.reachAfter - a.reachAfter || charge(a) - charge(b) || a.watts - b.watts ||
    counterRisk(a) - counterRisk(b) || armour(b) - armour(a) || a.index - b.index || a.to - b.to);
}

/** Recompute availability at click time. A full card must still match the
 * preview. Copy even the unchanged units so editing a rematch is isolated. */
export function applyRefit(units: Unit[], choice: Pick<Refit, 'index' | 'to'> & Partial<Refit>): Unit[] | undefined {
  if (!choice || !Number.isInteger(choice.index) || !Number.isInteger(choice.to)) return;
  const swap = refits(units).find(r => r.index === choice.index && r.to === choice.to);
  if (!swap) return;
  for (const key of Object.keys(swap) as (keyof Refit)[]) {
    if (key in choice && choice[key] !== swap[key]) return;
  }
  const copy = units.map(u => ({ ...u }));
  const escort = copy[swap.index];
  escort.type = swap.to;
  if (escort.health !== undefined) escort.health = typeOf(swap.to).maxHealth;
  if (legal(copy)) return copy;
}
