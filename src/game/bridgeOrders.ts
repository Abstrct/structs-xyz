/** The bridge and the elected signing tab check the same reviewed order.
 * Only the existing game verbs construct protocol messages. */
import { lcd } from '../chain/lcd';
import { confirmBox } from '../core/dom';
import { AMBITS, rigKind, typeOf, weaponField } from '../data/catalogue';
import type { TacticalReview } from '../wallet/orderReview';
import { wallet } from '../wallet/wallet';
import { txq, type TxJob } from '../wallet/queue';
import { act } from './actions';
import { controls, currentReading } from './bridge';
import { fireBlock, fireKey, readArena, type Arena, type Salvo } from './bridgeFight';
import { checkYard, yardBlock, yardKey, type YardOrder } from './bridgeYard';
import { empire, type PlayerState } from './empire';
import { enlisting } from './enlist';
import { homePosition } from './homeworld';
import { ordersFor } from './landfall';
import { checkFleet, friendlyRoster, raidBlock, sameRaid, scout, type Scout } from './targets';

export type Operation = YardOrder | (Salvo & {planet:string}) | {kind:'launch';target:Scout} | {kind:'explore'};
export interface Review { order:Operation; label:string; arena?:Arena }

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

function evidence(p:PlayerState,o:Operation,arena?:Arena) {
  const actor=[p.playerId,p.account,p.address,p.guildId,p.planetId,p.fleetId,p.fleet?.locationId,p.fleet?.commandStruct];
  const data=o.kind==='launch' || o.kind==='explore' ?
    [p.ore,p.online,p.planet?.Planet.locationListStart,p.planet?.Planet.locationListCount,
      ...[...p.structs.values()].filter(s=>!s.destroyed).map(s=>[s.id,s.health,s.online,s.hidden,s.ambit,s.defenders,s.built,s.locationId,s.typeId]).sort(),
      o.kind==='explore'?departureCost(p):null] :
    o.kind==='fire' ? fireKey(p,arena!,o) : yardKey(p,o);
  return JSON.stringify([actor,o,data]);
}

const changed='Conditions changed. Check your orders and try again.';
function validate(r:TacticalReview,arena?:Arena,skip?:string) {
  const p=empire.commander;
  if (!p || !wallet.unlocked || !controls(p) || p.playerId!==r.player) throw Error('Unlock the same commander and try again.');
  const why=operationBlock(p,r.order,arena,skip?txq.jobs.filter(j=>j.id!==skip):txq.jobs);
  if (why) throw Error(why);
  if (evidence(p,r.order,arena)!==r.key) throw Error(changed);
  return p;
}

async function verify(r:TacticalReview,skip?:string) {
  const o=r.order;
  if (o.kind==='fire') {
    const fresh=await readArena(o.planet);
    return validate(r,fresh,skip);
  }
  const p=validate(r,undefined,skip);
  if (o.kind==='launch') {
    const [ore,target]=await Promise.all([checkFleet(p),scout(o.target.planetId)]);
    if (ore!==p.ore || !sameRaid(target,o.target)) throw Error('The target or your home changed. Scan again before launch.');
  } else if (o.kind==='explore') {
    const {Player,gridAttributes:load}=await lcd.player(p.playerId);
    if (Player.id!==p.playerId || (Player.planetId || '')!==(p.planetId || '')) throw Error(changed);
    if (p.planetId) {
      const [{Planet:w,gridAttributes:g},f]=await Promise.all([lcd.planet(p.planetId),lcd.fleet(p.fleetId)]);
      if (w.id!==p.planetId || w.owner!==p.playerId || (w.status!=='complete' && g?.ore!=='0') ||
          Player.fleetId!==p.fleetId || !load || (load.ore || '0')!==String(p.ore) ||
          AMBITS.some(a=>!Array.isArray(w[a]) || JSON.stringify(w[a])!==JSON.stringify(p.planet?.Planet[a])) ||
          (w.locationListStart || '')!==(p.planet?.Planet.locationListStart || '') || f.commandStruct!==p.fleet?.commandStruct ||
          f.owner!==p.playerId || f.id!==p.fleetId || f.status!=='onStation' || f.locationId!==p.planetId) throw Error(changed);
    }
  } else await checkYard(p,o);
  return validate(r,undefined,skip);
}

// Check the actual queued bytes' inputs against the reviewed intent, including
// the order of weapon targets. Queue storage can outlive the originating tab.
function matchesIntent(job:TxJob,p:PlayerState,o:Operation) {
  const msg=job.msgs[0];
  if (job.msgs.length!==1 || msg.value.creator!==job.signer) return false;
  const same=(verb:string,fields:Record<string,unknown>)=>
    msg.typeUrl==='/structs.structs.Msg'+verb && Object.keys(msg.value).length===Object.keys(fields).length+1 &&
    Object.entries(fields).every(([k,v])=>v!==undefined && JSON.stringify(msg.value[k])===JSON.stringify(v));
  switch (o.kind) {
    case 'explore': return same('PlanetExplore',{playerId:p.playerId});
    case 'launch': return same('FleetMove',{fleetId:p.fleetId,destinationLocationId:o.target.planetId});
    case 'build': return same('StructBuildInitiate',{playerId:p.playerId,structTypeId:o.typeId,operatingAmbit:o.ambit,slot:o.slot});
    case 'fire': return same('StructAttack',{operatingStructId:o.id,targetStructId:o.targets,weaponSystem:o.weapon});
    case 'defend': return same('StructDefenseSet',{defenderStructId:o.id,protectedStructId:o.ward});
    case 'clear': return same('StructDefenseClear',{defenderStructId:o.id});
    case 'move': return same('StructMove',{structId:o.id,locationType:p.structs.get(o.id)?.locationId===p.fleetId?'fleet':'planet',ambit:o.ambit,slot:o.slot});
    case 'on': return same('StructActivate',{structId:o.id});
    case 'off': return same('StructDeactivate',{structId:o.id});
    case 'stealth': return same('StructStealthActivate',{structId:o.id});
    case 'unstealth': return same('StructStealthDeactivate',{structId:o.id});
    case 'cancel': return same('StructBuildCancel',{structId:o.id});
    default: return false;
  }
}
export async function verifyQueued(job:TxJob,r:TacticalReview) {
  if (job.playerId!==r.player || job.account!==wallet.active?.index || job.signer!==wallet.active?.address) return false;
  try { return matchesIntent(job,await verify(r,job.id),r.order); }
  catch { return false; }
}

function dispatch(p:PlayerState,r:TacticalReview) {
  const o=r.order;
  if (o.kind==='explore') return act.explore(p,'you',r);
  if (o.kind==='launch') return act.fleetMove(p,o.target.planetId,'you',r);
  if (o.kind==='build') return act.build(p,typeOf(o.typeId),o.ambit,o.slot,'you',r);
  const unit=p.structs.get(o.id)!;
  switch (o.kind) {
    case 'fire': return act.attack(p,unit,o.targets,o.weapon,'you',r);
    case 'defend': return act.defend(p,unit,o.ward,'you',r);
    case 'move': return act.move(p,unit,unit.locationId===p.fleetId?'fleet':'planet',o.ambit,o.slot,r);
    case 'clear': return act.clearDefense(p,unit,r);
    case 'on': return act.activate(p,unit,'you',r);
    case 'off': return act.deactivate(p,unit,r);
    case 'stealth': return act.stealthOn(p,unit,r);
    case 'unstealth': return act.stealthOff(p,unit,r);
    case 'cancel': return act.cancelBuild(p,unit,r);
  }
}

export function departureCost(p:PlayerState) {
  const sites=[...p.structs.values()].filter(s=>!s.destroyed && s.locationId===p.planetId);
  const names=sites.map(s=>{
    const step=p.steps.get(s.id);
    const detail=!s.built?' (unfinished)':step && step.structId===s.id && step.planetId===p.planetId &&
      step.playerId===p.playerId && !p.retainedSteps?.has(s.id) && step.progress?' ('+step.progress+'/'+step.required+')':'';
    return (s.type?.defaultCosmeticName || s.id)+detail;
  }).sort();
  const which=names.length?' '+names.slice(0,6).join(', ')+(names.length>6?' and '+(names.length-6)+' more':'')+'.':'';
  return 'Leave '+(p.planet?.Planet.name || p.planetId)+' for good? '+names.length+' site'+(names.length===1?'':'s')+' lost.'+
    which+' All work here ends. Your fleet, '+p.ore+' stored ore and Alpha travel with you.';
}

// The named action is the player's decision. Ask again only when it
// abandons existing work, a visit or the colony itself.
function loss(p:PlayerState,o:Operation) {
  if (o.kind==='explore' && p.planetId)
    return departureCost(p);
  if (o.kind==='launch' && p.fleet?.status==='away')
    return 'Leave this raid and give up your place to attack '+o.target.name+'?';
  if (o.kind==='cancel') return 'Scrap the unfinished '+p.structs.get(o.id)!.type!.defaultCosmeticName+' and lose all build progress?';
  if (o.kind==='off' && rigKind(p.structs.get(o.id)?.type)) return 'Switching off now loses the work on this step.';
}

export async function issue(p:PlayerState,{order:o,arena,label}:Review,active:()=>boolean) {
  if (!active() || document.hidden || !wallet.unlocked) return;
  const blocked=operationBlock(p,o,arena);
  if (blocked) throw Error(blocked);
  const r:TacticalReview={kind:'operation',player:p.playerId,order:structuredClone(o),key:evidence(p,o,arena)};
  const warning=loss(p,o);
  if (warning && !await confirmBox(label+'?',warning,label)) return;
  if (!active() || document.hidden) return;
  validate(r,arena);
  const latest=await verify(r);
  if (!active() || document.hidden) return;
  if (validate(r,arena)!==latest) throw Error(changed);
  return dispatch(latest,r);
}
