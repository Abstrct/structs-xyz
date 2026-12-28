/** The bridge, helpers and signing queue use the same inactive-step check. */
import { lcd, type ProductionView } from '../chain/lcd';
import { live } from '../chain/live';
import type { StepReview } from './orderReview';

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
