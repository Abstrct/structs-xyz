/** Lightweight preflight for the field and fleet. The order dispatcher
 * rechecks the same rules with fresh evidence before signing. */
import { AMBITS, typeOf, weaponField } from '../data/catalogue';
import { txq } from '../wallet/queue';
import { controls, currentReading } from './bridge';
import { fireBlock, type Arena, type Salvo } from './bridgeFight';
import { yardBlock, type YardOrder } from './bridgeYard';
import { empire, type PlayerState } from './empire';
import { enlisting } from './enlist';
import { homePosition } from './homeworld';
import { ordersFor } from './landfall';
import { friendlyRoster, raidBlock, type Scout } from './targets';

export type Operation = YardOrder | (Salvo & {planet:string}) | {kind:'launch';target:Scout} | {kind:'explore'};
export interface Review { order:Operation; label:string; arena?:Arena; secondary?:boolean }

export function cost(p:PlayerState,o:Operation) {
  if (o.kind==='build') return typeOf(o.typeId).buildCharge;
  if (o.kind==='launch' || o.kind==='explore') return 0;
  const t=p.structs.get(o.id)?.type;
  if (!t) return 0;
  switch (o.kind) {
    case 'fire': return Number(weaponField(t,o.weapon,'Charge'));
    case 'on': return t.activateCharge;
    case 'unstealth': case 'stealth': return t.stealthActivateCharge;
    case 'defend': case 'clear': return t.defendChangeCharge;
    case 'move': return t.moveCharge;
    default:return 0;
  }
}

export function operationBlock(p:PlayerState,o:Operation,arena?:Arena,jobs=txq.jobs):string {
  if (!controls(p)) return 'Watching a public world. Choose your commander to give orders.';
  if (!currentReading(p)) return 'Waiting for a current colony reading.';
  if (p.gridPending && p.planetId && o.kind!=='cancel' && o.kind!=='off') return 'Checking station power.';
  const pending=ordersFor(p,jobs);
  const travelling=pending.some(j=>j.msgs.some(m=>/\.(MsgFleetMove|MsgPlanetExplore|MsgPlanetRaidComplete)$/.test(m.typeUrl)));
  if (o.kind==='explore') {
    if (travelling || enlisting.running && enlisting.current?.index===p.account) return 'A landing or fleet order is already underway.';
    if (!p.planetId) return '';
    if (!homePosition(p) || p.fleet?.status!=='onStation') return 'Bring the fleet home before exploring.';
    if (!p.online) return 'Restore power before exploring.';
    if (pending.length) return 'Wait for the orders on this world to settle.';
    if (AMBITS.some(a=>p.planet?.Planet[a]?.some(id=>id && !p.structs.has(id)))) return 'Waiting for a count of the machines on this planet.';
    if (p.planet?.Planet.status!=='complete' && p.planet?.gridAttributes?.ore!=='0') return 'The current vein is not confirmed empty.';
    return '';
  }
  if (!homePosition(p)) return 'Waiting for the planet and fleet to agree.';
  if (o.kind==='launch') {
    if (friendlyRoster()(o.target.playerId,o.target.guildId) || p.guildId && p.guildId===o.target.guildId) return 'This world belongs to your crew.';
    if (o.target.defence==='unknown') return 'Confirm the flagship status with another scan.';
    if (pending.length) return 'Let the current orders settle before departure.';
    return raidBlock(p,o.target,travelling);
  }
  if (travelling) return 'Wait for the fleet order to settle.';
  const why=o.kind==='fire' ?
    (!arena || arena.planet.id!==o.planet?'Scan this orbit first.':fireBlock(p,arena,o,jobs)) : yardBlock(p,o,jobs);
  if (why) return why;
  const c=cost(p,o);
  if (!Number.isSafeInteger(c) || c<0) return 'This charge cost is unknown.';
  if (c>empire.charge(p)) return 'Charging · '+empire.charge(p)+' / '+c;
  return '';
}
