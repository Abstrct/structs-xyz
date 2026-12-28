/** Visual evidence for the home harbor. Nothing here predicts the result of
 * an order, a credit, or the intent of a visiting player. */
import type { ProductionView } from '../chain/lcd';
import type { OwnedStruct, PlayerState } from './empire';
import { stepMatches } from './voyage';

export type RigMode='off'|'idle'|'running'|'held'|'credited';

export function rigReading(p:PlayerState,s:OwnedStruct,now:number) {
  const step=p.steps.get(s.id);
  return s.built && !s.destroyed && s.locationId===p.planetId && !p.retainedSteps?.has(s.id) &&
    stepMatches(p,s.id,s.typeId,step) && Number(p.day?.deadline)*1000>now ? step : undefined;
}

export function rigMode(s:OwnedStruct,step:ProductionView|undefined,powered:boolean,blocked:boolean):RigMode {
  if (!powered || !s.built || s.destroyed || !step) return 'off';
  if (step.solvedToday) return 'credited';
  if (!step.hasOre || s.online!==step.online) return 'off';
  if (!step.online) return step.activationBlocker || step.job ? 'off' : 'idle';
  if (!step.job || step.job.step!==step.nextStep || (step.submissionBlocker &&
      !['activation_block','under_raid'].includes(step.submissionBlocker))) return 'off';
  return blocked || step.underRaid || step.submissionBlocker==='under_raid' ? 'held' : 'running';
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
