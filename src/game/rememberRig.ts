import { LCD_URL } from '../chain/lcd';
import type { PlayerState, OwnedStruct } from './empire';
import { rigReading } from './helionLife';

// A separately chosen return survives a browser exit. It never restores
// a camera, a selected action, an old progress reading or a work request.
const rigKey=(p:PlayerState)=>['structs.keptRig',LCD_URL,p.playerId,p.account,p.address].join(':');
function atHome(p:PlayerState,s?:OwnedStruct):s is OwnedStruct {
  return p.account>=0 && !!p.address && p.planet?.Planet.owner===p.playerId && p.planet.Planet.id===p.planetId &&
    !!s && p.structs.get(s.id)===s && s.built && !s.destroyed && s.locationType==='planet' && s.locationId===p.planetId &&
    (s.typeId===14 || s.typeId===15) && s.type?.id===s.typeId;
}
export function rememberedRig(p:PlayerState,now:number) {
  if (p.account<0) return;
  try {
    const saved=JSON.parse(localStorage.getItem(rigKey(p)) || 'null');
    if (!saved || saved.planet!==p.planetId || !Number.isSafeInteger(saved.height) || saved.height<1 ||
        !(p.readHeight>=saved.height) || typeof saved.attempt!=='string' || !Number.isInteger(saved.progress)) return;
    const s=p.structs.get(saved.machine);
    if (!atHome(p,s) || s.typeId!==saved.type || s.id!==saved.machine) return;
    const step=rigReading(p,s,now);
    let hint='Shift unconfirmed';
    if (step?.attempt && p.day?.day && step.activationBlocker!=='bound_elsewhere') {
      const status=step.solvedToday?'Credited today':!step.progress && saved.progress?'Run reset':
        step.attempt!==saved.attempt?'New attempt':!step.progress?'New run':'Next shift';
      hint=step.solvedToday && !step.progress?status:status+' · '+step.progress+'/'+step.required;
    }
    return {id:s.id,name:s.type!.defaultCosmeticName,hint};
  } catch {return;}
}
export function rememberRig(p:PlayerState,s:OwnedStruct,now:number,remove=false) {
  if (!atHome(p,s)) return false;
  try {
    if (remove) {
      if (rememberedRig(p,now)?.id!==s.id) return false;
      localStorage.removeItem(rigKey(p));
    } else {
      const step=rigReading(p,s,now);
      if (!step?.solvedToday || step.activationBlocker==='bound_elsewhere' || !step.attempt || !p.day?.day || !p.readHeight) return false;
      localStorage.setItem(rigKey(p),JSON.stringify({machine:s.id,type:s.typeId,planet:p.planetId,
        height:p.readHeight,attempt:step.attempt,progress:step.progress}));
    }
    return true;
  } catch {return false;}
}
