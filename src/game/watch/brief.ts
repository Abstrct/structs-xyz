/** Portable, inert handoffs. They only encode display data and can never carry
 * a URL, recipient, transaction, account name or free-form player input. */
import { AMBITS, type Ambit, ambitsOf, typeOf } from '../../data/catalogue';
import { canHit } from '../practice';
import { validDepot } from '../depotId';
import { parseSighting, type Sighting } from './scout';

export const roles = ['scout', 'maker', 'captain'] as const;
export type Role = typeof roles[number];
export const station = {
  scout: { name: 'Scout', glyph: 'eye', goal: 'Track planets', medal: 'Far sight' },
  maker: { name: 'Manufacturer', glyph: 'build', goal: 'Test escorts', medal: 'Shipwright' },
  captain: { name: 'Fleet Commander', glyph: 'ship', goal: 'Plan raids', medal: 'Steady hand' },
};

export const holdReasons = {
  slot: 'Wait for a visitor slot',
  escort: 'Need an escort',
  home: 'Defend home',
  intel: 'Request a fresh scan',
};
export type HoldReason = keyof typeof holdReasons;
export type Brief = { at: number } & (
  { role: 'scout'; sight: Sighting; prior?: Sighting } |
  { role: 'maker'; sight?: Sighting; layer: Ambit; hull: number; depot?: string } |
  { role: 'captain'; sight: Sighting; call: 'hold' | 'review'; reason?: HoldReason }
);

/** A comparison carries at most two observations of one commander. Never
 * quote the preceding message, attach a decision or import an older chain. */
export function comparable(a: Sighting | undefined, b: Sighting): a is Sighting {
  return !!a && a.height > 0 && a.height <= b.height && a.at < b.at &&
    a.target.planetId === b.target.planetId && a.target.playerId === b.target.playerId &&
    a.target.defence !== 'unknown' && b.target.defence !== 'unknown';
}

export function callReason(b: Brief) {
  return b.role === 'captain' && b.call === 'hold' && b.reason ? holdReasons[b.reason] : '';
}

export function hullsFor(layer: Ambit, hidden = false): number[] {
  return Array.from({ length: 12 }, (_, i) => i + 2).filter(id => {
    const t = typeOf(id);
    return ambitsOf(t.possibleAmbit).some(from => (!hidden || from === layer) && canHit(t, from, layer));
  });
}

export function parseBrief(data: unknown): Brief | null {
  if (!data || typeof data !== 'object') return null;
  const { at, role, layer, hull, call, reason, sight: raw, prior, depot } = data as Record<string, unknown>;
  // A request for an escort cannot also disclose a planet.
  if (depot !== undefined && (role !== 'maker' || raw !== undefined || !validDepot(depot))) return null;
  if (typeof at !== 'number' || !Number.isSafeInteger(at) || at <= 0 || at > Date.now() + 300_000) return null;
  const sight = parseSighting(raw);
  if (raw !== undefined && (!sight || sight.at > at)) return null;
  if (prior !== undefined) {
    const earlier = parseSighting(prior);
    if (role !== 'scout' || !sight || !earlier || !comparable(earlier, sight)) return null;
    earlier.target.name = earlier.target.playerId;
    return { role, at, sight, prior: earlier };
  }
  if (role === 'scout' && sight) return { role, at, sight };
  if (role === 'captain' && sight && (call === 'hold' || call === 'review')) {
    if (reason === undefined) return { role, at, sight, call };
    if (call !== 'hold' || typeof reason !== 'string' || !Object.hasOwn(holdReasons, reason)) return null;
    return { role, at, sight, call, reason: reason as HoldReason };
  }
  if (role !== 'maker' || typeof hull !== 'number' || !AMBITS.includes(layer as Ambit)) return null;
  if (!hullsFor(layer as Ambit, sight?.target.layer === layer && sight?.target.hidden).includes(hull)) return null;
  if (depot !== undefined) return { role, at, layer: layer as Ambit, hull, depot };
  return { role, at, sight: sight ?? undefined, layer: layer as Ambit, hull };
}

export function pack(b: Brief): string {
  const safe = parseBrief(b);
  if (!safe) throw new Error('Check the report before sharing.');
  if (safe.sight) safe.sight.target.name = safe.sight.target.playerId;
  return '#brief=' + btoa(JSON.stringify([1, safe])).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function unpack(hash: string): Brief | null {
  if (!/^#brief=[\w-]{1,4096}$/.test(hash)) return null;
  try {
    const value: unknown = JSON.parse(atob(hash.slice(7).replaceAll('-', '+').replaceAll('_', '/')));
    if (!Array.isArray(value) || value.length !== 2 || value[0] !== 1) return null;
    const parsed = parseBrief(value[1]);
    if (parsed?.sight) parsed.sight.target.name = parsed.sight.target.playerId;
    return parsed;
  } catch { return null; }
}
