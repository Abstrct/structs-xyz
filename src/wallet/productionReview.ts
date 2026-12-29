/** The bridge, helpers and signing queue use the same inactive-step check. */
import { lcd, type ProductionView, type RawPlanet } from '../chain/lcd';
import { live } from '../chain/live';
import { typeOf } from '../data/catalogue';
import { powered, readPower } from '../game/gridPower';
import { validId } from '../game/depotId';
import type { StepReview } from './orderReview';

export function inactiveStep(r:ProductionView,underRaid=false) {
  return r.online===false && r.solvedToday===false && r.underRaid===underRaid && r.hasOre===true && r.job===null &&
    r.nextStep===r.progress+1 && r.activationBlocker==='' && r.submissionBlocker==='inactive';
}

// v0.24 lets a rig draw power and work under raid, but it cannot
// collect credit until the last fleet leaves. Never widen a quiet order.
export function sameBlockade(world:RawPlanet,visitor:string,ownFleet:string) {
  return validId(visitor,'9-') && validId(ownFleet,'9-') && visitor!==ownFleet && world.locationListStart===visitor &&
    Number(world.locationListCount)>0 && ['active','0'].includes(world.status);
}

export async function stepStillReady(plan:StepReview) {
  // The production query describes the step, not whether the player
  // can power it. A new station connection can change that while queued.
  const [{window:day,production:r},pf,world]=await Promise.all([
    lcd.production(plan.id),lcd.player(plan.player),plan.visitor?lcd.planet(plan.home):undefined]);
  if (pf.Player.id!==plan.player || pf.Player.planetId!==plan.home || r.kind!==(plan.kind==='mine'?1:2)) return false;
  if (plan.visitor!==undefined && (plan.operator || !world || world.Planet.owner!==plan.player || world.Planet.id!==plan.home ||
    !sameBlockade(world.Planet,plan.visitor,pf.Player.fleetId))) return false;
  const grid=await readPower(pf);
  return powered(grid,typeOf(13+r.kind).passiveDraw) &&
    (!plan.height || Number(day.height)>=Number(plan.height)) && day.day===plan.day && day.deadline===plan.deadline && Number(day.deadline)*1000>live.now() &&
    r.structId===plan.id && r.playerId===plan.player && r.planetId===plan.home &&
    r.progress===plan.progress && r.required===plan.required && r.attempt===plan.attempt &&
    inactiveStep(r,!!plan.visitor);
}
