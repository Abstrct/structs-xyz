/** Two simultaneous orbits. A queue at home establishes a visit but
 * neither an attack nor a specific attacker. Keep stale jobs off the signal. */
import type { PlayerState, OwnedStruct } from './empire';
import type { Arena } from './bridgeFight';
import { harborAlert, rigMode, rigReading } from './helionLife';
import { deadline, voyagePosition } from './voyage';
import { firstVisitor } from './voyageNetwork';
import { machineName, pilotName, worldName } from './helionNames';

// Follow the same unfinished shift on both sides of the flight home.
function heldRig(p:PlayerState,now:number,visitors:number,lost?:(id:string)=>boolean,preferred?:string) {
  let rig:OwnedStruct|undefined, left=Infinity;
  for (const s of p.structs.values()) {
    if (preferred && preferred!==s.id) continue;
    const step=rigReading(p,s,now);
    if (!step || lost?.(s.id) || step.solvedToday || !step.hasOre || step.activationBlocker==='bound_elsewhere' ||
        step.activationBlocker==='no_ore' || step.submissionBlocker==='no_ore' ||
        (!visitors && !step.underRaid && step.submissionBlocker!=='under_raid')) continue;
    const needed=step.required-step.progress;
    if (needed>=left) continue;
    rig=s;left=needed;
  }
  return rig;
}

export function defendedShift(p:PlayerState,now:number,lost?:(id:string)=>boolean,preferred?:string) {
  const home=voyagePosition(p);
  if (!home || home.away || p.account<0 || !p.day?.day) return;
  const rig=heldRig(p,now,home.visitors,lost,preferred);
  const step=rig && p.steps.get(rig.id);
  if (step?.attempt) return {id:step.structId,attempt:step.attempt,day:p.day.day};
}

// A destroyed flagship can leave a fleet in the queue. Even after the
// fleet leaves, the production reading can still report a blockade.
export function homeOrbit(p:PlayerState,f:Arena,now:number) {
  const point=voyagePosition(p), w=f.planet, home=point?.planet;
  const age=Date.now()-f.readAt;
  if (f.issue || !(age>=-1000 && age<60_000)) return 'checking';
  if (!point || !home || point.away || w.id!==home.id || w.owner!==home.owner ||
      w.locationListStart!==home.locationListStart || w.locationListLast!==home.locationListLast ||
      w.locationListCount!==home.locationListCount) return 'changed';
  if (point.visitors) return 'occupied';
  if (home.locationListCount!=='0' || home.locationListLast) return 'checking';
  return harborAlert(p,now)?'held':'clear';
}

export function survivingRig(p:PlayerState,f:Arena,shift:ReturnType<typeof defendedShift>,now:number) {
  if (!shift || p.day?.day!==shift.day) return;
  const rig=p.structs.get(shift.id), scan=f.structs.get(shift.id)?.structAttributes;
  const step=rig && rigReading(p,rig,now);
  if (rig && rig.health>0 && !scan?.isDestroyed && Number(scan?.health)>0 &&
      step && step.attempt===shift.attempt && !step.solvedToday &&
      ['running','idle'].includes(rigMode(rig,step,p.online,false))) return {rig,step};
}

export function homeDistress(p:PlayerState,now:number,lost?:(id:string)=>boolean) {
  if (p.account<0 || !harborAlert(p,now)) return;
  const home=voyagePosition(p);
  if (!home?.away || home.planet.locationListStart===p.fleetId) return;
  const rig=heldRig(p,now,home.visitors,lost),step=rig && p.steps.get(rig.id);
  const progress=step?step.progress+'/'+step.required:'';
  const reset=step?deadline(Number(p.day!.deadline)*1000-now)+' to reset':'';
  const place=worldName(p.planetId,p);
  const label=rig?machineName(rig.id,p):'';
  const front=firstVisitor(p);
  const name=front && pilotName(front.owner,'');
  const arrival=home.visitors>1?home.visitors+' fleets over ':name?name+'’s fleet over ':
    home.visitors?'Fleet over ':'Shift held on ';
  const ore=Number.isSafeInteger(p.ore) && p.ore>0?p.ore+' ore at home. ':'';
  return {rig,label,progress,reset,arrival:arrival+place,ore};
}
