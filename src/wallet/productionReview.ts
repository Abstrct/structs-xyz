/** The bridge, helpers and signing queue use the same inactive-step check. */
import { lcd, type ProductionView } from '../chain/lcd';
import { live } from '../chain/live';
import { typeOf } from '../data/catalogue';
import { powered, readPower } from '../game/gridPower';
import type { StepReview } from './orderReview';

export function inactiveStep(r:ProductionView) {
  return r.online===false && r.solvedToday===false && r.underRaid===false && r.hasOre===true && r.job===null &&
    r.nextStep===r.progress+1 && r.activationBlocker==='' && r.submissionBlocker==='inactive';
}

export async function stepStillReady(plan:StepReview) {
  // The production query describes the step, not whether the player
  // can power it. A new station connection can change that while queued.
  const [{window:day,production:r},pf]=await Promise.all([lcd.production(plan.id),lcd.player(plan.player)]);
  if (pf.Player.id!==plan.player || pf.Player.planetId!==plan.home || r.kind!==(plan.kind==='mine'?1:2)) return false;
  const grid=await readPower(pf);
  return powered(grid,typeOf(13+r.kind).passiveDraw) &&
    (!plan.height || Number(day.height)>=Number(plan.height)) && day.day===plan.day && day.deadline===plan.deadline && Number(day.deadline)*1000>live.now() &&
    r.structId===plan.id && r.playerId===plan.player && r.planetId===plan.home &&
    r.progress===plan.progress && r.required===plan.required && r.attempt===plan.attempt &&
    inactiveStep(r);
}
