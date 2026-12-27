/** A single tab's temporary yard selection. History carries only a marker:
 * sharing a battle or depot URL cannot import the sender's design context. */
import { LCD_URL } from '../../chain/lcd';
import { currentRoute, goTo } from '../../core/nav';
import type { Ambit } from '../../data/catalogue';
import { watchTrialFor } from '../../sim/trials';
import { wallet } from '../../wallet/wallet';
import { validDepot } from '../depotId';
import type { proposal } from './proposal';

export interface PracticeLimit { watts: number; simulated: boolean; open: boolean }
interface Design extends PracticeLimit {
  hull: number; layer: Ambit; planet?: string; owner?: string; depot?: string; via: 'flight' | 'depot';
}
interface Trip extends Design { scope: string; at: number; token: string }
export interface FlightResult {
  winner: 'you' | 'cpu' | 'draw'; turns: number; attacks: number; damage: number;
  failed?: number; blocked?: number; evaded?: number; countered?: number;
  /** One-slot exhibition, retained only in the tab that fought it. */
  refit?: {
    hull: number; slot: number; before: number; after: number;
    winner: FlightResult['winner']; turns: number; lostBefore: boolean; lostAfter: boolean;
    countersBefore: number; countersAfter: number;
  };
}
const key = 'xyz.watch.trip.v1';
let memory: Trip | undefined;
// Only the tab that packed a blueprint can offer it in the debrief.
// The yard supplies a fresh lookup so a plain simulator visit never
// needs to load the Watch journal, scan logic or account UI.
type Lookup = () => ReturnType<typeof proposal>;
let packed: { trip: Trip; read: Lookup } | undefined;
// Short-lived flight feedback comes only from the simulator in this tab.
// A restored draft, URL or copied report can never supply a result.
let lastFlight: { trip: Trip; result: FlightResult } | undefined;

function sameTrip(a: Trip | undefined, b: Trip) {
  return a?.token === b.token && a.scope === b.scope && a.at === b.at && a.via === b.via &&
    a.hull === b.hull && a.layer === b.layer && a.planet === b.planet && a.owner === b.owner && a.depot === b.depot;
}

function scope() {
  const a = wallet.active;
  return JSON.stringify([LCD_URL, a?.address, a?.playerId]);
}
function mark(token: string) {
  try { history.replaceState({ ...history.state, yard: token }, ''); } catch { /* ordinary route */ }
}

export function leaveYard(path: string, draft: Design, read?: Lookup) {
  lastFlight = undefined;
  const trip = { ...draft, at: Date.now(), token: Math.random().toString(36), scope: scope() };
  packed = read && trip.via === 'flight' && trip.planet ? { trip, read } : undefined;
  try { sessionStorage.setItem(key, JSON.stringify(trip)); memory = undefined; }
  catch { memory = trip; }
  if (currentRoute().startsWith('/watch/maker')) mark(trip.token);
  goTo(path);
  mark(trip.token);
}

export function carriedPlan(id: number, layer: Ambit) {
  if (!packed) return;
  const { trip, read } = packed;
  if (trip.hull !== id || trip.layer !== layer || !sameTrip(yardTrip(), trip)) return;
  return read();
}

export function yardTrip(): (Trip & { result?: FlightResult }) | undefined {
  try {
    const token = history.state?.yard;
    if (!token || typeof token !== 'string') return;
    const row: Trip = memory ?? JSON.parse(sessionStorage.getItem(key) || 'null');
    if (row?.token !== token) return;
    const age = Date.now() - row.at;
    if (!Number.isSafeInteger(row.at) || age < 0 || age >= 20 * 60_000 || row.scope !== scope()) {
      memory = undefined;
      sessionStorage.removeItem(key);
      return;
    }
    if (!Number.isInteger(row.watts) || row.watts < 40 || row.watts > 150 || row.watts % 5 ||
      typeof row.simulated !== 'boolean' || typeof row.open !== 'boolean' ||
      (row.via !== 'flight' && row.via !== 'depot')) return;
    if (row.depot !== undefined && (row.via !== 'depot' || !validDepot(row.depot))) return;
    if (row.planet !== undefined || row.owner !== undefined) {
      if (typeof row.planet !== 'string' || !/^2-[1-9]\d{0,19}$/.test(row.planet) ||
          typeof row.owner !== 'string' || !/^1-[1-9]\d{0,19}$/.test(row.owner)) return;
    }
    watchTrialFor(row.hull, row.layer);
    const result = lastFlight && sameTrip(lastFlight.trip, row) ? lastFlight.result : undefined;
    return { ...row, result };
  } catch { return; }
}

/** Only an explicit trip from the recap brings private test notes to a
 * station. A copied planet route has no history marker or in-memory result. */
export function takeFlightNotes(station: 'scout' | 'captain', token: string) {
  const trip = yardTrip();
  if (!trip?.result?.refit || !trip.planet || trip.token !== token) return false;
  goTo('/watch/' + station + '/' + trip.planet);
  mark(token);
  return true;
}

/** Cold flight links still return to the hull in free design. A depot
 * button can outlive the active player, so check again at the click. */
export function returnToYard(hull: number, layer?: Ambit, result?: FlightResult) {
  const trip = yardTrip();
  const same = trip && trip.hull === hull && (layer
    ? trip.via === 'flight' && trip.layer === layer : trip.via === 'depot');
  const target = same ? trip.planet || trip.layer + '-' + hull : layer ? layer + '-' + hull : 'free';
  lastFlight = same && layer && result ? { trip, result } : undefined;
  goTo('/watch/maker/' + target);
  if (same) mark(trip.token);
}
