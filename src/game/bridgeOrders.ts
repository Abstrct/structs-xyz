/** The bridge and the elected signing tab check the same reviewed order.
 * Only the existing game verbs construct protocol messages. */
import { lcd } from '../chain/lcd';
import { confirmBox } from '../core/dom';
import { AMBITS, rigKind, typeOf } from '../data/catalogue';
import type { TacticalReview } from '../wallet/orderReview';
import { wallet } from '../wallet/wallet';
import { txq, type TxJob } from '../wallet/queue';
import { act } from './actions';
import { controls } from './bridge';
import { fireKey, readArena, type Arena } from './bridgeFight';
import { checkYard, yardKey } from './bridgeYard';
import { empire, type PlayerState } from './empire';
import { displayName, machineName, worldName } from './helionNames';
import { checkFleet, sameRaid, scout } from './targets';
import { operationBlock, type Operation, type Review } from './bridgeReadiness';
export { operationBlock, cost, type Operation, type Review } from './bridgeReadiness';

function evidence(p:PlayerState,o:Operation,arena?:Arena) {
  const actor=[p.playerId,p.account,p.address,p.guildId,p.planetId,p.fleetId,p.fleet?.locationId,p.fleet?.commandStruct];
  const data=o.kind==='launch' || o.kind==='explore' ?
    [p.ore,p.online,p.planet?.Planet.locationListStart,p.planet?.Planet.locationListCount,
      ...[...p.structs.values()].filter(s=>!s.destroyed).map(s=>[s.id,s.health,s.online,s.hidden,s.ambit,s.defenders,s.built,s.locationId,s.typeId]).sort(),
      o.kind==='explore'?departureSummary(p,true):null] :
    o.kind==='fire' ? fireKey(p,arena!,o) : yardKey(p,o);
  return JSON.stringify([actor,o,data]);
}

function changed(o:Operation) {
  switch (o.kind) {
    case 'fire': return 'Battle changed. Choose a target again.';
    case 'build': return 'Site changed. Choose where to build again.';
    case 'move': return 'Position changed. Choose another position.';
    case 'defend': return 'Cover changed. Choose who to guard again.';
    case 'launch': return 'Orbit changed. Scout again before launch.';
    case 'explore': return 'Home changed. Check your fleet before leaving.';
    default: return 'Machine changed. Check its status again.';
  }
}
function validate(r:TacticalReview,arena?:Arena,skip?:string) {
  const p=empire.commander;
  if (!p || !wallet.unlocked || !controls(p) || p.playerId!==r.player) throw Error('Unlock the same commander and try again.');
  const why=operationBlock(p,r.order,arena,skip?txq.jobs.filter(j=>j.id!==skip):txq.jobs);
  if (why) throw Error(why);
  if (evidence(p,r.order,arena)!==r.key) throw Error(changed(r.order));
  return p;
}

async function verify(r:TacticalReview,skip?:string,previous?:Arena) {
  const o=r.order;
  if (o.kind==='fire') {
    // Only the originating view has a validated scan to suggest request
    // addresses. The signer still walks the battlefield independently.
    const fresh=await readArena(o.planet,undefined,previous);
    return validate(r,fresh,skip);
  }
  const p=validate(r,undefined,skip);
  if (o.kind==='launch') {
    const [ore,target]=await Promise.all([checkFleet(p),scout(o.target.planetId)]);
    if (ore!==p.ore || !sameRaid(target,o.target)) throw Error('The target or your home changed. Scan again before launch.');
  } else if (o.kind==='explore') {
    const {Player,gridAttributes:load}=await lcd.player(p.playerId);
    if (Player.id!==p.playerId || (Player.planetId || '')!==(p.planetId || '')) throw Error(changed(o));
    if (p.planetId) {
      const [{Planet:w,gridAttributes:g},f]=await Promise.all([lcd.planet(p.planetId),lcd.fleet(p.fleetId)]);
      if (w.id!==p.planetId || w.owner!==p.playerId || (w.status!=='complete' && g?.ore!=='0') ||
          Player.fleetId!==p.fleetId || !load || (load.ore || '0')!==String(p.ore) ||
          AMBITS.some(a=>!Array.isArray(w[a]) || JSON.stringify(w[a])!==JSON.stringify(p.planet?.Planet[a])) ||
          (w.locationListStart || '')!==(p.planet?.Planet.locationListStart || '') || f.commandStruct!==p.fleet?.commandStruct ||
          f.owner!==p.playerId || f.id!==p.fleetId || f.status!=='onStation' || f.locationId!==p.planetId) throw Error(changed(o));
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

// Old approvals contain the raw labels. Keep their evidence stable and
// independent of any new display names learned by the local scout roster.
function departureSummary(p:PlayerState,evidenceOnly:boolean) {
  const sites=[...p.structs.values()].filter(s=>!s.destroyed && s.locationId===p.planetId);
  const names=sites.map(s=>{
    const step=p.steps.get(s.id);
    const detail=!s.built?' (unfinished)':step && step.structId===s.id && step.planetId===p.planetId &&
      step.playerId===p.playerId && !p.retainedSteps?.has(s.id) && step.progress?' ('+step.progress+'/'+step.required+')':'';
    return (evidenceOnly ? s.type?.defaultCosmeticName || s.id : machineName(s.id,p,'Unidentified site'))+detail;
  }).sort();
  const which=names.length?' '+names.slice(0,6).join(', ')+(names.length>6?' and '+(names.length-6)+' more':'')+'.':'';
  const home=evidenceOnly ? p.planet?.Planet.name || p.planetId : worldName(p.planetId,p);
  return 'Leave '+home+' for good? '+names.length+' site'+(names.length===1?'':'s')+' lost.'+
    which+' All work here ends. Your fleet, '+p.ore+' stored ore and Alpha travel with you.';
}
export const departureCost=(p:PlayerState)=>departureSummary(p,false);

// The named action is the player's decision. Ask again only when it
// abandons existing work, a visit or the colony itself.
function loss(p:PlayerState,o:Operation) {
  if (o.kind==='explore' && p.planetId)
    return departureCost(p);
  if (o.kind==='launch' && p.fleet?.status==='away') {
    const target=displayName(o.target.worldName,displayName(o.target.name,'another world'));
    return 'Give up your place in this raid to attack '+target+'?';
  }
  if (o.kind==='cancel') return 'Scrap the unfinished '+p.structs.get(o.id)!.type!.defaultCosmeticName+' and lose all build progress?';
  if (o.kind==='off' && rigKind(p.structs.get(o.id)?.type)) return 'Switching off now loses the work on this step.';
}

export async function issue(p:PlayerState,{order:o,arena,label}:Review,active:()=>boolean) {
  if (!active() || document.hidden || !wallet.unlocked) return;
  const blocked=operationBlock(p,o,arena);
  if (blocked) throw Error(blocked);
  const r:TacticalReview={kind:'operation',player:p.playerId,order:structuredClone(o),key:evidence(p,o,arena)};
  const warning=loss(p,o);
  if (warning) {
    const ids=o.kind==='launch' ? [p.fleetId,p.fleet?.locationId,o.target.playerId,o.target.planetId] :
      'id' in o ? [o.id] : [p.planetId];
    if (!await confirmBox(label+'?',warning,label,'enemy',[p.playerId,...ids].join(' · '))) return;
  }
  if (!active() || document.hidden) return;
  validate(r,arena);
  const latest=await verify(r,undefined,arena);
  if (!active() || document.hidden) return;
  if (validate(r,arena)!==latest) throw Error(changed(o));
  return dispatch(latest,r);
}
