/* A sighting is a record of public reads, never permission to send a fleet.
 * The block is a nearby tip, not a guarantee that every read came from it. */
import { chartNames, displayName } from '../helionNames';
import { lcd, LcdError, num } from '../../chain/lcd';
import { live } from '../../chain/live';
import { AMBITS, type Ambit } from '../../data/catalogue';
import { ageFor, OPENING_BITS, raidRange } from '../../pow/work';
import { queueFull, scout, type Scout } from '../targets';

export interface Sighting { target: Scout; at: number; height: number }

const recentTip = () => Date.now() - live.lastBlockAt < 15_000 ? live.height : 0;
const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const id = (v: unknown, kind: number): v is string => typeof v === 'string' && v.startsWith(kind + '-') &&
  /^\d-[1-9]\d{0,19}$/.test(v) && BigInt(v.slice(2)) <= 0xffffffffffffffffn;
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' &&
  (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);

/** Copy only the public fields. A shared report can be edited, even when all its
 * fields parse. Check related values together so a forged badge cannot imply
 * that an occupied planet is open, or that a defended one has no flagship. */
export function parseSighting(x: unknown): Sighting | null {
  if (!record(x) || !record(x.target)) return null;
  const { at, height } = x;
  if (!count(at) || !at || at > Date.now() + 300_000 || !count(height)) return null;
  const { playerId, name, guildId, planetId, ore, shield, idle, defence, queued, command, layer,
    health, cannons, visitor, visitors, capacity, firstBlock, guards, hidden } = x.target;
  if (!id(planetId, 2) || !id(playerId, 1) || (guildId !== '' && !id(guildId, 0)) ||
      (command !== '' && !id(command, 5)) || (visitor !== '' && !id(visitor, 9))) return null;
  if (typeof name !== 'string' || !name.trim() || name.length > 96 ||
      /[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(name)) return null;
  if (!count(ore) || !count(shield) || !count(idle) || !count(health) || !count(cannons) || !count(guards) ||
      !count(visitors) || !count(capacity) || !capacity || visitors > capacity || !count(firstBlock)) return null;
  if (typeof queued !== 'boolean' || queued !== (visitors > 0) || queued !== !!visitor || typeof hidden !== 'boolean') return null;
  if (defence !== 'away' && defence !== 'missing' && defence !== 'offline' && defence !== 'armed' && defence !== 'unknown') return null;
  if (typeof layer !== 'string' || (layer !== '' && !AMBITS.includes(layer as Ambit))) return null;
  if (!command && (health || layer || guards || hidden || defence === 'armed' || defence === 'offline')) return null;
  if ((defence === 'away' && command) || (defence === 'armed' && (!layer || !health))) return null;
  const range = raidRange(shield);
  if (firstBlock !== (range ? ageFor(range, OPENING_BITS) : 0)) return null;
  return { at, height, target: { playerId, name, guildId, planetId, ore, shield, idle, defence, queued, command, layer,
    health, cannons, visitor, visitors, capacity, firstBlock, guards, hidden } };
}

export async function observe(planetId: string, signal?: AbortSignal): Promise<Sighting> {
  if (!id(planetId, 2)) throw new Error('Choose a planet to scout.');
  try {
    const target = await scout(planetId, signal);
    // Scout follows planet → owner → fleet → flagship. Check the planet again
    // in case it changed hands, closed, or gained a visitor during those reads.
    const [{ Planet: world, planetAttributes: a }, tip] = await Promise.all([
      lcd.planet(planetId, signal), recentTip() || lcd.latestHeight(signal).then(h => h.height),
    ]);
    if (world?.id !== planetId || !['active', '0'].includes(world.status))
      throw new Error('This planet is no longer active. Check the commander’s current planet.');
    if (world.owner !== target.playerId) throw new Error('The planet changed hands during the read. Scout again.');
    if ((world.locationListStart || '') !== target.visitor ||
        Math.max(world.locationListStart ? 1 : 0, num(world.locationListCount)) !== target.visitors ||
        1 + num(world.locationListExtra) !== target.capacity || num(a?.planetaryShield) !== target.shield ||
        num(a?.defensiveCannonQuantity) !== target.cannons)
      throw new Error('Visitors or defences changed during the read. Scout again.');
    const sighting = parseSighting({ target, at: Date.now(), height: Math.max(tip, recentTip()) });
    if (!sighting?.height || target.defence === 'unknown') throw new Error('Incomplete fleet report. Wait a moment and scout again.');
    // Only remember a world name from this verified read, never from a
    // shared report. Names are deliberately absent from packed sightings.
    const name = displayName(world.name, '');
    if (name) {
      chartNames.set(planetId, name);
      if (chartNames.size > 128) chartNames.delete(chartNames.keys().next().value!);
    }
    return sighting;
  } catch (e) {
    if (e instanceof LcdError && e.status === 404) throw new Error('Planet or fleet missing. Check the current world and scout again.');
    if (e instanceof Error && !(e instanceof LcdError) && !(e instanceof TypeError)) throw e;
    throw new Error('Signal lost. Check your connection and scout again.');
  }
}

const flagship = { armed: 'Online', away: 'Away', missing: 'Missing', offline: 'Offline', unknown: 'Unknown' };
export function sightingStatus({ target: t }: Sighting): string {
  if (queueFull(t)) return 'Orbit full';
  if (t.queued) return 'Fleet ahead';
  if (t.defence === 'missing') return 'No flagship';
  if (t.defence === 'unknown') return 'Defence unknown';
  return 'Flagship ' + flagship[t.defence].toLowerCase();
}

export type Change = { label: string; before: string; after: string; danger: boolean };

/** Compare decisions in the order a pilot makes them. Age, block height and the
 * idle counter tick naturally, so advancing the clock never creates an alert. */
export function changes(before: Sighting, after: Sighting): Change[] {
  const a = before.target, b = after.target, rows: Change[] = [];
  const add = (label: string, from: string | number, to: string | number, danger: boolean) => {
    if (from !== to) rows.push({ label, before: String(from), after: String(to), danger });
  };
  add('Planet', a.planetId, b.planetId, true);
  if (a.planetId !== b.planetId) return rows;
  const slots = (t: Scout) => t.visitors + ' of ' + t.capacity + (queueFull(t) ? ' · Full' : '');
  const layer = (t: Scout) => t.layer ? t.layer[0].toUpperCase() + t.layer.slice(1) : '—';
  add('Owner', a.playerId, b.playerId, true);
  add('Visitor slots', slots(a), slots(b), queueFull(b) || b.capacity - b.visitors < a.capacity - a.visitors);
  add('Flagship', flagship[a.defence], flagship[b.defence], b.defence === 'armed' || b.defence === 'unknown');
  add('Stored ore', a.ore, b.ore, b.ore < a.ore);
  add('Layer', layer(a), layer(b), b.defence === 'armed');
  add('Shield', a.shield, b.shield, !b.firstBlock || b.firstBlock > a.firstBlock);
  add('Defence cannons', a.cannons, b.cannons, b.cannons > a.cannons);
  add('Guard links', a.guards, b.guards, b.guards > a.guards);
  add('Flagship HP', a.command ? a.health : '—', b.command ? b.health : '—', b.health > a.health);
  if (a.hidden || b.hidden) add('Stealth', a.hidden ? 'On' : 'Off', b.hidden ? 'On' : 'Off', b.hidden);
  add('Front visitor', a.visitor || 'None', b.visitor || 'None', !!b.visitor);
  if (a.command && b.command) add('Flagship identity', a.command, b.command, true);
  add('Guild', a.guildId || 'None', b.guildId || 'None', true);
  if (a.name !== a.playerId && b.name !== b.playerId) add('Commander', a.name, b.name, false);
  return rows;
}

/** Keep danger ahead of simple changes. A fresh scan can come from another
 * tab, so group by planet instead of assuming adjoining history entries. */
export function pinnedWorlds(rows: Sighting[]) {
  const latest = new Map<string, Sighting[]>();
  for (const row of rows) {
    const id = row.target.planetId;
    if (!latest.has(id)) latest.set(id, []);
    latest.get(id)!.push(row);
  }
  return [...latest.values()].map(pair => {
    const [current, prior] = pair.sort((a, b) => b.at - a.at);
    const diff = prior ? changes(prior, current) : [];
    const danger = diff.find(c => c.danger);
    const priority = danger ? 2 : diff.length ? 1 : 0;
    const hint = danger?.label ?? diff[0]?.label;
    return { current, prior, priority, hint: hint ? hint + ' changed' : sightingStatus(current) };
  }).sort((a, b) => b.priority - a.priority || b.current.at - a.current.at);
}

export const REVIEW_WINDOW = 120_000;
export function reviewCurrent(s: Sighting, now = Date.now()) {
  return s.height > 0 && now >= s.at && now - s.at < REVIEW_WINDOW;
}

/** Read the active queue only. A different commander can be moving at once. */
export function pendingMove(active: { playerId?: string; msgs: { typeUrl: string }[] }[], playerId?: string) {
  return !!playerId && active.some(j => j.playerId === playerId && j.msgs.some(m => m.typeUrl.endsWith('.MsgFleetMove')));
}
