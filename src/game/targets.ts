/* The raid planner. The index is a shortlist only. Scout the selected planet from the
 * LCD and recheck both fleets before an order can leave the browser. */
import { get as readLcd, lcd, num, type RawFleet, type RawPlayer, type StructFull } from '../chain/lcd';
import { powered, readPower } from './gridPower';
import { galaxy } from '../chain/galaxy';
import { store } from '../chain/store';
import { live } from '../chain/live';
import { empire, type OwnedStruct, type PlayerState } from './empire';
import { gridsOfType, planetAttributeAll, shared } from '../chain/reader';
import { wallet } from '../wallet/wallet';
import { AMBITS, canTargetAmbit, hasWeapon, WEAPON_SYSTEMS, type Ambit } from '../data/catalogue';
import { ageFor, OPENING_BITS, raidRange } from '../pow/work';

export type Defence = 'away' | 'missing' | 'offline' | 'armed' | 'unknown';
export interface Target {
  playerId: string; name: string; guildId: string; planetId: string;
  ore: number; shield: number; idle: number; defence: Defence; queued: boolean;
}
export interface Scout extends Target {
  worldName?: string;
  command: string; layer: string; health: number; cannons: number;
  visitor: string; visitors: number; capacity: number;
  firstBlock: number; guards: number; hidden: boolean;
}

export const queueFull = (t: Scout) => t.visitors >= t.capacity;

export function defence(fleet?: RawFleet, ship?: StructFull | null): Defence {
  if (!fleet) return 'unknown';
  if (fleet.status === 'away') return 'away';
  if (fleet.status !== 'onStation') return 'unknown';
  if (!fleet.commandStruct) return 'missing';
  return shipState(fleet, ship);
}

function shipState(fleet: RawFleet, ship?: StructFull | null): Defence {
  const a = ship?.structAttributes;
  if (!a || ship?.Struct.id !== fleet.commandStruct) return 'unknown';
  const flags = num(a.status);
  if (a.isDestroyed || flags & 32) return 'missing';
  if (a.isBuilt === false || a.isOnline === false) return 'offline';
  if (a.isOnline || flags & 4) return 'armed';
  return a.status == null ? 'unknown' : 'offline';
}

export const openShield = (t: Target) => ['away', 'missing', 'offline'].includes(t.defence);
export type Sort = 'opening' | 'ore' | 'shield';

/** Prioritise an opening over a long siege. Never advertise an unscouted ship as offline. */
export function rankTargets(list: Target[], sort: Sort): Target[] {
  const risk = (t: Target) => !raidRange(t.shield) ? 4 : t.queued ? 3 : openShield(t) ? 0 : t.defence === 'unknown' ? 1 : 2;
  const value = (t: Target) => t.ore / Math.max(1, t.shield);
  return [...list].sort((a, b) => {
    const first = sort === 'ore' ? b.ore - a.ore : sort === 'shield' ? a.shield - b.shield : risk(a) - risk(b);
    return first || value(b) - value(a) || b.ore - a.ore || a.planetId.localeCompare(b.planetId);
  });
}

type Stores = { ore: Map<string, number>; last: Map<string, number>; shield: Map<string, number> };
const numbers = (m: Map<string, string | undefined>) => new Map([...m].map(([k, v]) => [k, Number(v || 0)]));

async function fromIndex(preview?: AbortSignal): Promise<Stores | null> {
  const [grid, shields] = await Promise.all([
    gridsOfType('player', ['ore', 'lastAction'], undefined, preview),
    planetAttributeAll('planetaryShield', undefined, preview),
  ]);
  if (!grid || !shields) return null;
  return {
    ore: numbers(new Map([...grid].map(([k, g]) => [k, g.ore]))),
    last: numbers(new Map([...grid].map(([k, g]) => [k, g.lastAction]))),
    shield: numbers(shields),
  };
}

/** Keys are sorted by attribute and object type. The public node may cap a page
 * below the requested limit, so continue until the prefix actually ends. */
async function readPrefix(prefix: string, preview?: AbortSignal, planet = false): Promise<Map<string, number>> {
  type Page = Partial<Record<'planetAttributeRecords' | 'gridRecords', {attributeId: string; value: string}[]>> &
    {pagination?: {next_key?: string}};
  const values = new Map<string, number>(), seen = new Set<string>();
  let key = btoa(prefix);
  while (key) {
    if (seen.has(key)) throw new Error('Incomplete scan. Refresh to try again.');
    seen.add(key);
    const path = planet ? 'planet_attribute' : 'grid';
    const body = await readLcd<Page>('/structs/' + path + '?pagination.limit=8000&pagination.key=' + encodeURIComponent(key), undefined, preview);
    for (const rec of body[planet ? 'planetAttributeRecords' : 'gridRecords'] || []) {
      if (!rec.attributeId.startsWith(prefix)) return values;
      values.set(rec.attributeId.slice(prefix.indexOf('-') + 1), Number(rec.value));
    }
    key = body.pagination?.next_key || '';
  }
  return values;
}

async function fromLcd(preview?: AbortSignal): Promise<Stores> {
  const [ore, last, shield] = await Promise.all([readPrefix('0-1-', preview), readPrefix('11-1-', preview), readPrefix('0-2-', preview, true)]);
  return { ore, last, shield };
}

function idle(last?: number) {
  return last && live.height > last ? live.height - last : 0;
}

/** Wallet accounts may be known before their empire reads have finished. */
export function friendlyRoster() {
  const mine = new Set<string>(), allies = new Set<string>();
  for (const a of wallet.accounts) if (a.playerId) {
    mine.add(a.playerId);
    const guild = empire.players.get(a.playerId)?.guildId ?? store.players.get(a.playerId)?.guildId;
    if (guild) allies.add(guild);
  }
  return (playerId: string, guildId: string) => mine.has(playerId) || allies.has(guildId);
}

export async function targets(preview?: AbortSignal): Promise<Target[]> {
  await shared(store.loadCore(), preview);
  const { ore, last, shield } = (await fromIndex(preview)) ?? (await fromLcd(preview));
  preview?.throwIfAborted();
  const friendly = friendlyRoster(), occupied = new Set<string>();
  for (const f of store.fleets.values()) if (f.status === 'away' && f.locationId) occupied.add(f.locationId);
  const snap = galaxy.ready ? galaxy.snap : null;
  const list: Target[] = [];
  for (const [pid, o] of ore) {
    const p = store.players.get(pid);
    if (!(o > 0) || !p?.planetId || friendly(pid, p.guildId) || store.planets.get(p.planetId)?.active === false) continue;
    const f = store.fleets.get(p.fleetId);
    list.push({ playerId: pid, name: p.name || pid, guildId: p.guildId, planetId: p.planetId,
      ore: o, shield: shield.get(p.planetId) ?? 0, idle: idle(last.get(pid)), queued: occupied.has(p.planetId),
      defence: defence(f, f?.commandStruct ? snap?.structFull(f.commandStruct) : null) });
  }
  return list;
}

/** A scout's own report is safe to display. Transport failures are not. */
export class ScoutError extends Error {}

async function fleetOf(p: RawPlayer, signal?: AbortSignal) {
  if (!p.fleetId) return;
  const fleet = await lcd.fleet(p.fleetId, signal);
  if (fleet?.id !== p.fleetId || fleet.owner !== p.id) throw new ScoutError('Fleet ownership changed. Scan again.');
  return fleet;
}

/** A completed world and its owner's new home must never be treated as the same target. */
export async function scout(planetId: string, signal?: AbortSignal): Promise<Scout> {
  if (!/^2-\d+$/.test(planetId)) throw new Error('Enter a planet ID such as 2-42.');
  const { Planet: w, planetAttributes: a } = await lcd.planet(planetId, signal);
  if (w.id !== planetId || !['active', '0'].includes(w.status) || !w.owner) throw new ScoutError('This planet is no longer active.');
  const { Player: p, gridAttributes: g } = await lcd.player(w.owner, signal);
  if (p.id !== w.owner || p.planetId !== planetId) throw new ScoutError('The owner has moved to a new planet.');
  const fleet = await fleetOf(p, signal);
  const command = fleet?.status === 'onStation' ? fleet.commandStruct : '';
  const ship = command ? await lcd.struct(command, signal) : null;
  if (ship && (ship.Struct.owner !== p.id || ship.Struct.locationId !== fleet?.id || ship.Struct.id !== command))
    throw new ScoutError('The defending fleet changed. Scout again.');
  const shield = num(a?.planetaryShield), range = raidRange(shield);
  if (!Number.isSafeInteger(shield) || !Number.isSafeInteger(num(g?.ore))) throw new ScoutError('Incomplete planet report.');
  // The home fleet occupies no visitor slot. A front visitor alone fills a
  // default planet, even on older responses that omit the numeric counters.
  const visitors = Math.max(w.locationListStart ? 1 : 0, num(w.locationListCount));
  const capacity = 1 + num(w.locationListExtra);
  if (!Number.isSafeInteger(visitors) || !Number.isSafeInteger(capacity) || capacity < 1)
    throw new ScoutError('Could not verify visitor capacity. Scout again.');
  return {
    playerId: p.id, planetId, worldName: w.name, name: p.name || p.id, guildId: p.guildId, ore: num(g?.ore), shield,
    idle: idle(num(g?.lastAction)), queued: visitors > 0, visitor: w.locationListStart || '', visitors, capacity,
    defence: fleet ? defence(fleet, ship) : 'missing', command, layer: ship?.Struct.operatingAmbit || '',
    hidden: !!(ship?.structAttributes?.isHidden || (num(ship?.structAttributes?.status) & 16)),
    health: num(ship?.structAttributes?.health), guards: ship?.structDefenders?.length || 0,
    cannons: num(a?.defensiveCannonQuantity), firstBlock: range ? ageFor(range, OPENING_BITS) : 0,
  };
}

/** An example of a weapon with the required reach. This says nothing
 * about arrival, charge, successful shots or an intervening guard. */
export function weaponForLayer(s: OwnedStruct, layer: string, hidden = false) {
  const from = s.ambit as Ambit, to = layer as Ambit, type = s.type;
  if (!type || !AMBITS.includes(from) || !AMBITS.includes(to) || (hidden && from !== to)) return;
  return WEAPON_SYSTEMS.find(ws => hasWeapon(type, ws) && canTargetAmbit(type, ws, from, to));
}

/** Planet cannons stay at home. Only ships in a hidden target's layer can aim at it. */
export function fleetWeapons(p: PlayerState, layer: string, hidden = false) {
  const ships = [...p.structs.values()].filter(s => s.locationId === p.fleetId && s.built && s.online && !s.destroyed);
  const guns = ships.filter(s => weaponForLayer(s, layer, hidden));
  return { ships, guns, escorts: guns.filter(s => s.id !== p.fleet?.commandStruct && s.typeId !== 1) };
}

export function coverage(p: PlayerState, layer: string, hidden = false) {
  const { ships, guns, escorts } = fleetWeapons(p, layer, hidden);
  return { ships: ships.length, guns: guns.length, escorts: escorts.length };
}

function departureBlock(p: PlayerState, target: Scout, moving: boolean): string {
  if (moving) return 'A fleet move is already in your orders.';
  if (p.gridPending) return 'Checking station power.';
  if (!p.online) return 'Restore power at your base before deploying.';
  if (!p.fleet || !p.fleetId) return 'Your fleet has not loaded. Refresh your base.';
  const cmd = p.structs.get(p.fleet.commandStruct);
  if (!cmd || cmd.destroyed) return 'Your fleet needs a Command Ship.';
  if (!cmd.built) return 'Finish building your Command Ship first.';
  if (!cmd.online) return 'Power up your Command Ship at your base.';
  if (p.fleet.locationId === target.planetId) return 'Your fleet is already here.';
  if (p.planetId === target.planetId || target.playerId === p.playerId) return 'This is your own planet.';
  return '';
}

export function raidBlock(p: PlayerState, target: Scout, moving: boolean): string {
  return departureBlock(p, target, moving) || (queueFull(target) ? 'Visitor slots full. Wait for a fleet to leave or pick another target.' : '');
}

/** Watch advice only. Being away permits onward travel, but it costs
 * the current visit. A guard link alone doesn't prove readiness. */
export function raidAssessment(p: PlayerState | null, t: Scout, moving: boolean, friendly: boolean) {
  const fleet = p?.fleet;
  const confirmed = p && fleet && fleet.id === p.fleetId && fleet.owner === p.playerId;
  const at = confirmed && (fleet.status === 'away' || (fleet.status === 'onStation' && fleet.locationId === p.planetId))
    ? fleet.locationId : '';
  const here = at === t.planetId;
  const leaving = fleet?.status === 'away' && at && !here ? at : '';
  const home = p?.planet?.Planet;
  const visitors = !!home?.locationListStart || num(home?.locationListCount) > 0;
  const weapons = confirmed ? fleetWeapons(p, t.layer, t.hidden) : { ships: [], guns: [], escorts: [] };
  const hold: string[] = [];
  const block = p && departureBlock(p, t, moving);
  if (block) hold.push(block);
  if (friendly) hold.push('Friendly planet. Check with your crew.');
  if (queueFull(t) && !here) hold.push('All visitor slots are occupied. Wait for a departure.');
  if (!t.ore) hold.push('No ore to take.');
  if (!t.firstBlock) hold.push('The shield is too strong to take ore.');
  if (visitors) hold.push('Visitors at home. Check your defenses.');
  if (p?.ore) hold.push(p.ore + ' ore exposed at home · ' + t.ore + ' at target. Refine before sailing.');
  if (confirmed && p.online && t.defence === 'armed' && !weapons.escorts.length) hold.push(weapons.guns.length ?
    'Only your flagship has range. Losing it ends the raid.' :
    t.hidden ? 'Concealed flagship. Bring an escort in ' + t.layer + '.' : 'No online ship can reach the flagship.');
  if (p && (!confirmed || !at || !home || home.id !== p.planetId || home.owner !== p.playerId || t.defence === 'unknown'))
    hold.push('Incomplete readings. Verify both planets.');
  return { ...weapons, hold, here, leaving, at, visitors };
}

/** Re-read the moving commander and their flagship directly. Never assume that
 * the UI's last empire update is still accurate when reviewing a live order. */
export async function checkFleet(p: PlayerState) {
  const player = await lcd.player(p.playerId), owner=player.Player;
  if (owner.id !== p.playerId || owner.fleetId !== p.fleetId || owner.planetId !== p.planetId || owner.guildId !== p.guildId)
    throw new Error('Your commander changed. Refresh your base.');
  const fleet = await fleetOf(owner);
  if (!fleet?.commandStruct || fleet.commandStruct !== p.fleet?.commandStruct || fleet.locationId !== p.fleet.locationId || fleet.status !== p.fleet.status)
    throw new Error('Your fleet moved or its Command Ship changed. Refresh your base.');
  const [ship, home, grid] = await Promise.all([lcd.struct(fleet.commandStruct), p.planetId ? lcd.planet(p.planetId) : null, readPower(player)]);
  if (p.planetId && (home?.Planet.id !== p.planetId || home.Planet.owner !== p.playerId || !['active','0'].includes(home.Planet.status)))
    throw new Error('Your home changed. Refresh your base.');
  if ((home?.Planet.locationListStart || '') !== (p.planet?.Planet.locationListStart || ''))
    throw new Error('The visitor queue at home changed. Check your base before sailing.');
  if (ship.Struct.owner !== owner.id || ship.Struct.locationId !== fleet.id || ship.Struct.id !== fleet.commandStruct ||
      shipState(fleet, ship) !== 'armed')
    throw new Error('Your Command Ship must be online to sail.');
  if (grid.gridPending) throw Error('Could not verify the power supply.');
  if (!powered(grid)) throw new Error('Your base needs more power.');
  const ore = num(player.gridAttributes?.ore);
  if (!Number.isSafeInteger(ore)) throw new Error('Could not verify your stored ore.');
  return ore;
}

/** Compare only the parts of a report that change a raid decision. The owner's
 * last move is shown in blocks and naturally ages as the user reads the card. */
export function sameRaid(a: Scout, b: Scout) {
  return (['playerId', 'planetId', 'guildId', 'ore', 'visitor', 'visitors', 'capacity', 'shield', 'defence', 'command', 'layer',
    'health', 'guards', 'hidden', 'cannons'] as const).every(k => a[k] === b[k]);
}
