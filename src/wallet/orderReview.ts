/** These fields stay in the local queue and never enter the protocol message.
 * A reviewed activation is for one day and attempt. A return is from one
 * particular orbit. Check them again after any delay, reload or retry. */
import { lcd, type ProductionView } from '../chain/lcd';
import { live } from '../chain/live';
import type { TxJob } from './queue';

export interface StepReview {
  kind:'mine'|'refine'; player:string; home:string; id:string;
  day:string; deadline:string; height?:string; attempt:string; progress:number; required:number;
}
export interface ReturnReview {
  kind:'return'; player:string; home:string; id:string;
  from:string; flagship:string; guild:string; visitor:string;
}
export interface TacticalReview {
  kind:'operation'; player:string; order:import('../game/bridgeOrders').Operation;
  key:string;
}
export type OrderReview = StepReview | ReturnReview | TacticalReview;

export function inactiveStep(r:ProductionView) {
  return r.online===false && r.solvedToday===false && r.underRaid===false && r.hasOre===true && r.job===null &&
    r.nextStep===r.progress+1 && r.activationBlocker==='' && r.submissionBlocker==='inactive';
}

export async function stepStillReady(plan:StepReview) {
  const {window:day,production:r}=await lcd.production(plan.id);
  return (!plan.height || Number(day.height)>=Number(plan.height)) && day.day===plan.day && day.deadline===plan.deadline && Number(day.deadline)*1000>live.now() &&
    r.structId===plan.id && r.playerId===plan.player && r.planetId===plan.home &&
    r.progress===plan.progress && r.required===plan.required && r.attempt===plan.attempt &&
    r.kind===(plan.kind==='mine'?1:2) && inactiveStep(r);
}

export async function matchesReview(job:TxJob) {
  const r=job.review, msg=job.msgs[0];
  if (!r || job.msgs.length!==1 || job.playerId!==r.player || !job.signer || msg.value.creator!==job.signer) return false;
  if (r.kind==='operation') {
    return (await import('../game/bridgeOrders')).verifyQueued(job,r);
  }
  if (r.kind==='mine' || r.kind==='refine')
    return msg.typeUrl.endsWith('.MsgStructActivate') && msg.value.structId===r.id && stepStillReady(r);
  if (r.kind!=='return' || !msg.typeUrl.endsWith('.MsgFleetMove') || msg.value.fleetId!==r.id ||
      msg.value.destinationLocationId!==r.home) return false;
  const [{Player:p},f,{Planet:w}]=await Promise.all([lcd.player(r.player),lcd.fleet(r.id),lcd.planet(r.home)]);
  return p.id===r.player && p.planetId===r.home && p.fleetId===r.id && p.guildId===r.guild &&
    f.owner===p.id && f.id===r.id && f.status==='away' && f.locationId===r.from && f.commandStruct===r.flagship &&
    w.id===r.home && w.owner===p.id && ['active','0'].includes(w.status) && (w.locationListStart || '')===r.visitor;
}
