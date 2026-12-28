/** Two simultaneous orbits. A queue at home establishes a visit but
 * neither an attack nor a specific attacker. Keep stale jobs off the signal. */
import type { PlayerState, OwnedStruct } from './empire';
import { harborAlert, rigReading } from './helionLife';
import { deadline, voyagePosition } from './voyage';
import { firstVisitor } from './voyageNetwork';
import { machineName, pilotName, worldName } from './helionNames';

export function homeDistress(p:PlayerState,now:number) {
  if (p.account<0 || !harborAlert(p,now)) return;
  const home=voyagePosition(p);
  if (!home?.away || home.planet.locationListStart===p.fleetId) return;
  let rig:OwnedStruct|undefined, left=Infinity, progress='', reset='';
  for (const s of p.structs.values()) {
    const step=rigReading(p,s,now);
    if (!step || step.solvedToday || !step.hasOre || step.activationBlocker==='bound_elsewhere' ||
        step.activationBlocker==='no_ore' || step.submissionBlocker==='no_ore' ||
        (!home.visitors && !step.underRaid && step.submissionBlocker!=='under_raid')) continue;
    const needed=step.required-step.progress;
    if (needed>=left) continue;
    rig=s;left=needed;
    progress=step.progress+'/'+step.required;
    reset=deadline(Number(p.day!.deadline)*1000-now)+' to reset';
  }
  const place=worldName(p.planetId,p);
  const label=rig?machineName(rig.id,p):'';
  const front=firstVisitor(p);
  const name=front && pilotName(front.owner,'');
  const arrival=home.visitors>1?home.visitors+' fleets over ':name?name+'’s fleet over ':
    home.visitors?'Fleet over ':'Shift held on ';
  const ore=Number.isSafeInteger(p.ore) && p.ore>0?p.ore+' ore at home. ':'';
  return {rig,label,progress,reset,arrival:arrival+place,ore};
}
