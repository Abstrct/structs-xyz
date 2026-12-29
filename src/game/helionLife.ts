/** Visual evidence for the home harbor. Nothing here predicts the result of
 * an order, a credit, or the intent of a visiting player. */
import type { ProductionView } from '../chain/lcd';
import type { OwnedStruct, PlayerState } from './empire';
import { deadline, stepMatches } from './voyage';
import { shiftMode } from './landfall';
export { shiftMode } from './landfall';
// Only the pilot doing the work knows when the crew awaits a manual finish.
export type RigMode=ReturnType<typeof shiftMode> | 'ready';

/** Use the smoke threshold on the pier, at the berth and when choosing a guard. */
export const critical=(s:OwnedStruct)=>s.built && !s.destroyed && s.health>0 && s.health*2<=(s.type?.maxHealth || 0);

export function rigReading(p:PlayerState,s:OwnedStruct,now:number) {
  const step=p.steps.get(s.id);
  return s.built && !s.destroyed && s.locationId===p.planetId && !p.retainedSteps?.has(s.id) &&
    stepMatches(p,s.id,s.typeId,step) && Number(p.day?.deadline)*1000>now ? step : undefined;
}

/** The number on a rig is progress towards the next payout. A solved
 * day with no streak is a closed shift, never a fresh zero waiting for a tap. */
export function rigMarker(step:ProductionView) {
  if (step.solvedToday && !step.progress) return 'Done';
  return step.progress+'/'+step.required+(step.solvedToday?' ✓':' done');
}

/** Credit lasts until the next day. Zero progress after a credit can also
 * mean the working rig was lost, so never infer an ore or Alpha payout. */
export function rigCaption(p:PlayerState,s:OwnedStruct,now:number,ready:boolean) {
  const v=rigReading(p,s,now);
  if (!v) return 'Checking shift';
  const left=deadline(Number(p.day!.deadline)*1000-now);
  const count='/'+v.required;
  const visiting=p.account<0;
  if (v.solvedToday) return (v.progress?v.progress+count+' done · '+(visiting?'Next shift':'Resume'):'Done today · Next shift')+' in '+left;
  if (v.activationBlocker==='bound_elsewhere') return 'Another rig has this shift';
  if (v.activationBlocker==='no_ore' || v.submissionBlocker==='no_ore') return v.kind===1?'Vein empty':'Needs ore';
  if (harborAlert(p,now)) {
    if (!p.gridPending && v.submissionBlocker==='under_raid' && rigMode(s,v,p.online,true)==='held')
      return (v.kind===1?'Mining ':'Refining ')+v.nextStep+count+' · Clear orbit for credit · '+left+' left';
    return v.progress+count+' done · Orbit blocked';
  }
  if (s.online!==v.online) return 'Checking shift';
  if (p.gridPending) return 'Checking station power';
  const mode=rigMode(s,v,p.online,false);
  if (visiting && mode==='idle') return v.progress+count+' done · Idle';
  if (ready || mode==='running') {
    const action=ready?'Step':v.kind===1?'Mining':'Refining';
    return action+' '+(v.progress+1)+count+' · '+left+' left';
  }
  return !p.online?(visiting?'Grid offline':'Check grid'):v.progress+count+' done · On hold';
}

export function rigMode(s:OwnedStruct,step:ProductionView|undefined,powered:boolean,blocked:boolean):RigMode {
  if (!powered || !s.built || s.destroyed || !step || s.online!==step.online) return 'off';
  return shiftMode(step,blocked);
}

// A powered machine can still be waiting for work. Use the same evidence
// when a pilot at home and a guildmate inspect its shift.
export function crewStatus(step:ProductionView,powered?:boolean) {
  if (step.solvedToday) return 'Step credited today';
  if (step.underRaid || step.submissionBlocker==='under_raid') return 'Raid holds the step';
  if (!step.online) return 'No credit yet';
  if (powered===false) return 'Power short · shift on hold';
  if (shiftMode(step,false)!=='running') return 'Switched on · checking shift';
  return powered?'Working · awaiting credit':'Shift started · power unverified';
}

export function harborAlert(p:PlayerState,now:number) {
  const home=p.planet?.Planet;
  if (!home || home.id!==p.planetId || home.owner!==p.playerId) return false;
  if (Number(home.locationListCount)>0 || home.locationListStart) return true;
  // The daily report can arrive before the visitor list. Sound the warning
  // without drawing or naming a contact until the queue itself is known.
  for (const [id,step] of p.steps) {
    const s=p.structs.get(id);
    if (s && (step.underRaid || step.submissionBlocker==='under_raid') && rigReading(p,s,now)) return true;
  }
  return false;
}

export function airborne(s:{typeId:number;ambit?:string}) {
  return s.typeId>0 && s.typeId<=7 && (s.ambit==='space' || s.ambit==='air');
}

export function onPatrol(p:PlayerState,s:OwnedStruct) {
  const f=p.fleet;
  return !!f && f.status==='onStation' && f.id===p.fleetId && f.owner===p.playerId &&
    f.locationId===p.planetId && p.online && s.locationId===f.id && s.locationType==='fleet' &&
    airborne(s) && s.built && s.online && !s.destroyed && !s.hidden && s.health>0;
}
