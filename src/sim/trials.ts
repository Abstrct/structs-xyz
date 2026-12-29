/** Both test ranges use ordinary shareable simulator battles. The picket
 * stays close enough to threaten the player's Command Ship. */
import { AMBIT_NAME, AMBITS, ambitsOf, canTargetAmbit, COMMAND_SHIP_ID, typeOf, type Ambit } from '../data/catalogue';
import { canHit } from '../game/practice';
import type { BattleCode, Side, Unit } from './fleets';
import { unitId } from './battleLink';

const picket = { space: 3, air: 5, land: 9, water: 11 };
function unit(side: Side, type: number, ambit: Ambit, slot = 0): Unit {
  return { id: unitId(side, type, ambit, slot), side, type, ambit, slot, protects: null };
}
function flight(id: number, from: Ambit, target: Ambit, title: string): BattleCode {
  return { title, difficulty: 'easy', blockMs: 2000, units: [
    unit('player', COMMAND_SHIP_ID, from), unit('player', id, from), unit('player', id, from, 1),
    unit('computer', COMMAND_SHIP_ID, target), unit('computer', picket[from], from),
  ] };
}

/** Kestrel prefers a different layer so the prototype gets the shot. */
export function trialFor(id: number): BattleCode {
  const t = typeOf(id);
  if (t?.category !== 'fleet' || id === COMMAND_SHIP_ID) throw new Error('Choose an escort.');
  const from = ambitsOf(t.possibleAmbit)[0];
  const reach = AMBITS.filter(a => canTargetAmbit(t, 'primaryWeapon', from, a));
  const target = reach.find(a => a !== from) ?? from;
  return flight(id, from, target, 'Kestrel · ' + t.type);
}

/** Guild Watch tests the chosen counter against the specified flagship layer.
 * As in the Manufacturer's list, either weapon can make the match legal. */
function watchFlight(id: number, layer: Ambit): BattleCode | undefined {
  const t = typeOf(id);
  if (t?.category !== 'fleet' || id !== t.id || id === COMMAND_SHIP_ID || !AMBITS.includes(layer)) return;
  const firingLayers = ambitsOf(t.possibleAmbit).filter(from => canHit(t, from, layer));
  const from = firingLayers.includes(layer) ? layer : firingLayers[0];
  if (from) return flight(id, from, layer, 'Watch · ' + t.type + ' vs ' + AMBIT_NAME[layer]);
}
export function watchTrialFor(id: number, layer: Ambit): BattleCode {
  const code = watchFlight(id, layer);
  if (!code) throw new Error('Choose an escort that can hit the target layer.');
  return code;
}

/** Credit follows the exact starting fleets. A shared title alone proves
 * nothing. Block pace and CPU skill are still the player's choice. */
function matchesFlight(code: BattleCode, title: string, units: Unit[]): boolean {
  return code.title === title && units.length === code.units.length && code.units.every((u, i) => {
    const v = units[i];
    return v?.id === u.id && v.side === u.side && v.type === u.type && v.ambit === u.ambit &&
      v.slot === u.slot && v.protects === u.protects && v.health === u.health;
  });
}

export function trialHull(title: string | null, units: Unit[]): number | undefined {
  if (!title?.startsWith('Kestrel · ')) return;
  const id = units[1]?.type;
  if (typeOf(id)?.category !== 'fleet' || id === COMMAND_SHIP_ID) return;
  if (matchesFlight(trialFor(id), title, units)) return id;
}

export function watchTrial(title: string | null, units: Unit[]): { id: number; layer: Ambit } | undefined {
  if (!title?.startsWith('Watch · ')) return;
  const id = units[1]?.type, layer = units[3]?.ambit;
  const code = watchFlight(id, layer);
  if (code && matchesFlight(code, title, units)) return { id, layer };
}

/** Last manual pass and fewest turns per hull and target layer on this
 * device, across all simulator settings. Older entries lack times. */
interface Flight { id: number; layer: Ambit; at: number; best?: number }
// The simulator decides on remaining hull by turn 120.
const hasTime = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 120;
const logKey = 'structs.watch.flights.v1';
let tabLog: Flight[] | undefined;
export function watchFlightLog(): readonly Flight[] {
  if (tabLog) return tabLog;
  const rows: Flight[] = [];
  try {
    const saved = JSON.parse(localStorage.getItem(logKey) || '[]');
    if (Array.isArray(saved)) for (const r of saved.slice(0, 48)) {
      if (!Number.isInteger(r?.id) || !Number.isSafeInteger(r.at) || r.at <= 0 ||
        r.at > Date.now() + 300000 || !watchFlight(r.id, r.layer)) continue;
      if (!rows.some(p => p.id === r.id && p.layer === r.layer)) rows.push({
        id: r.id, layer: r.layer, at: r.at, ...(hasTime(r.best) ? { best: r.best } : {}),
      });
    }
  } catch { /* missing or disabled storage */ }
  return rows;
}

export function recordWatchFlight(title: string | null, units: Unit[], turns?: number): boolean {
  const win = watchTrial(title, units);
  if (!win) return false;
  const previous = watchFlightLog();
  const same = (p: Flight) => p.id === win.id && p.layer === win.layer;
  const old = previous.find(same)?.best;
  const best = hasTime(turns) ? Math.min(turns, old ?? turns) : old;
  const log = [{ ...win, at: Date.now(), best }, ...previous.filter(p => !same(p))];
  try { localStorage.setItem(logKey, JSON.stringify(log)); tabLog = undefined; } catch { tabLog = log; }
  return true;
}

const key = 'structs.kestrel.v1';
const stars = new Set<number>();
export function testStars(): ReadonlySet<number> {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(saved)) for (const id of saved) {
      if (Number.isInteger(id) && typeOf(id)?.category === 'fleet' && id !== COMMAND_SHIP_ID) stars.add(id);
    }
  } catch { /* session only */ }
  return stars;
}
export function passTrial(id: number) {
  if (testStars().has(id)) return;
  stars.add(id);
  try { localStorage.setItem(key, JSON.stringify([...stars])); } catch { /* session only */ }
}
