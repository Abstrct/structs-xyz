import { LCD_URL } from '../chain/lcd';
import { confirmBox, toast } from '../core/dom';
import { txq, type TxJob } from '../wallet/queue';
import { wallet } from '../wallet/wallet';
import { act } from './actions';
import { formatDecimal } from './economy';
import { empire, type PlayerState } from './empire';
import { ordersFor } from './landfall';
import { checkFleet } from './targets';

const planet = /^2-[1-9]\d*$/;
function position(p: PlayerState) {
  const w = p.planet?.Planet, f = p.fleet;
  return p.account >= 0 && /^1-[1-9]\d*$/.test(p.playerId) &&
    w?.id === p.planetId && planet.test(p.planetId) && w.owner === p.playerId &&
    f?.id === p.fleetId && /^9-[1-9]\d*$/.test(p.fleetId) && f.owner === p.playerId &&
    planet.test(f.locationId) && (f.locationId === w.id ? f.status === 'onStation' : f.status === 'away');
}

/** A return is an ordinary uncharged fleet move. The home planet's visitor
 * limit applies to other fleets, never its own. */
export function recallReason(p: PlayerState, jobs: TxJob[]): string {
  if (!position(p) || !['active', '0'].includes(p.planet!.Planet.status)) return 'Check your home and fleet.';
  const f = p.fleet!;
  if (f.status !== 'away') return 'Fleet already home.';
  if (ordersFor(p, jobs).some(j => j.msgs.some(m => /\.(MsgFleetMove|MsgPlanetExplore)$/.test(m.typeUrl))))
    return 'Fleet or home change pending.';
  if (!p.online) return 'Restore power first.';
  const ship = p.structs.get(f.commandStruct);
  if (!ship || ship.id !== f.commandStruct || ship.locationId !== f.id || ship.typeId !== 1 ||
      !ship.online || !ship.built || ship.destroyed) return 'Check your Command Ship.';
  return '';
}

let reviewing: (() => boolean) | undefined;
export async function recallFleet(p: PlayerState, active: () => boolean): Promise<void> {
  if (reviewing?.() || !active()) return;
  const { playerId, account, address, planetId, guildId, fleetId } = p;
  const origin = p.fleet?.locationId, ship = p.fleet?.commandStruct;
  const valid = () => {
    if (reviewing !== active || !active() || document.hidden) return;
    const key = wallet.account(account);
    if (!wallet.unlocked || wallet.activeIndex !== account || !key || key.address !== address || key.playerId !== playerId)
      throw new Error('Unlock the same commander to recall this fleet.');
    const current = empire.commander;
    if (!current || current.playerId !== playerId || current.account !== account || current.address !== address ||
        current.planetId !== planetId || current.guildId !== guildId || current.fleetId !== fleetId ||
        current.fleet?.locationId !== origin || current.fleet?.commandStruct !== ship)
      throw new Error('Fleet or home changed. Refresh and review again.');
    const why = recallReason(current, txq.jobs);
    if (why) throw new Error(why);
    return current;
  };
  reviewing = active;
  try {
    if (!valid()) return;
    const yes = await confirmBox('Recall fleet ' + fleetId + '?',
      p.name + ' (' + playerId + ') will leave ' + origin + ' and return to ' + planetId +
      '. This ends the visit and gives up your place in the raid queue. No charge spent.', 'Recall fleet');
    const reviewed = yes && valid();
    if (!reviewed) return;
    // Read the player, current fleet, home and flagship directly from the LCD.
    // Never follow a new home or a new raid silently after approval.
    await checkFleet(reviewed);
    const latest = valid();
    if (!latest) return;
    act.fleetMove(latest, latest.planetId);
    toast('Fleet return queued', 'player');
  } catch (error) {
    if (reviewing === active && active()) {
      toast((error as Error).message || 'Could not check the fleet. Try again.', 'warn');
      if (wallet.active?.playerId === playerId) void empire.refresh(playerId);
    }
  } finally { if (reviewing === active) reviewing = undefined; }
}

interface Reading {
  height: number;
  at: number;
  fleet: string;
  location: string;
  visitors: number;
  ore: number;
  alpha: string;
}

function valid(r: Reading) {
  return r && [r.height, r.at, r.visitors, r.ore].every(x => Number.isSafeInteger(x) && x >= 0) &&
    r.height > 0 && r.at > 0 && r.at <= Date.now() && /^9-[1-9]\d*$/.test(r.fleet) &&
    typeof r.location === 'string' && planet.test(r.location) &&
    typeof r.alpha === 'string' && /^(0|[1-9]\d{0,77})$/.test(r.alpha);
}

// Two local readings establish a difference. Only a receipt could explain
// what caused it, including who took ore or whether an away fleet won.
function record(p: PlayerState, compare: boolean): string[] {
  // A live refresh in a background tab was never seen by its commander.
  if (globalThis.document?.hidden || !position(p)) return [];
  const w = p.planet!.Planet;
  const next: Reading = {
    height: p.readHeight, at: p.readAt, fleet: p.fleetId, location: p.fleet!.locationId,
    visitors: Math.max(w.locationListStart ? 1 : 0, Number(w.locationListCount || 0)),
    ore: p.ore, alpha: String(p.alpha),
  };
  if (!valid(next)) return [];
  const key = 'xyz.home.v1:' + LCD_URL + ':' + p.playerId + ':' + p.planetId;
  const encoded = JSON.stringify(next);
  let old: Reading | undefined;
  try {
    const raw = localStorage.getItem(key);
    if (raw === encoded) return [];
    if (raw) old = JSON.parse(raw);
  } catch { /* missing or unreadable baseline */ }
  if (old && !valid(old)) old = undefined;
  if (old && (old.at > next.at || old.height > next.height)) return [];
  try { localStorage.setItem(key, encoded); } catch { /* private or full storage */ }
  if (!compare || !old || old.height === next.height) return [];
  const lines: string[] = [];
  if (old.fleet === next.fleet && old.location !== next.location)
    lines.push(next.location === w.id ? 'Fleet back home' : 'Fleet now at ' + next.location);
  if (old.visitors !== next.visitors) lines.push('Visiting fleets · ' + old.visitors + ' → ' + next.visitors);
  if (old.ore !== next.ore) lines.push('Ore held · ' + old.ore + ' → ' + next.ore);
  const delta = BigInt(next.alpha) - BigInt(old.alpha);
  if (delta) lines.push('Alpha ' + (delta > 0n ? '+' : '') + formatDecimal(delta, 6));
  return lines.slice(0, 3);
}

export const observeHome = (p: PlayerState) => record(p, true);
export function saveHome(p: PlayerState) { record(p, false); }
