/** One selected rig, read on demand. Lobby authors can point at another
 * pilot's world. Only matching public readings can say what happened there. */
import { lcd, type PlayerFull, type ProductionView } from '../chain/lcd';
import { typeOf } from '../data/catalogue';
import { validId } from './depotId';
import type { Call } from './helionCrew';
import { crewStatus } from './helionLife';

export async function readCrewStep(call:Pick<Call,'world'|'rig'|'day'|'until'>,owner:string,guild:string,now:()=>number,player?:Promise<PlayerFull>) {
  const {world,rig,day}=call;
  if (!rig || !day || !validId(rig,'5-') || !validId(owner,'1-') || !validId(world,'2-') || !validId(guild,'0-')) return;
  const [{Player},{production:s,window:w}]=await Promise.all([player ?? lcd.player(owner),lcd.production(rig)]);
  const height=Number(w.height);
  if (Player.id!==owner || Player.planetId!==world || Player.guildId!==guild ||
      s.playerId!==owner || s.planetId!==world || s.structId!==rig || ![1,2].includes(s.kind) ||
      !Number.isSafeInteger(s.progress) || !Number.isSafeInteger(s.required) || s.progress<0 || s.progress>=s.required ||
      typeof s.solvedToday!=='boolean' || typeof s.underRaid!=='boolean' || typeof s.online!=='boolean' ||
      (s.job && s.job.day!==w.day) || w.day!==day || !Number.isSafeInteger(height) || height<1) return;
  const deadline=Number(w.deadline)*1000;
  if (!Number.isSafeInteger(deadline) || deadline<=now() || call.until>deadline) return;
  if (['destroyed','invalid_location','building','unbound','bound_elsewhere'].includes(s.activationBlocker)) return;
  // In v0.24 a replacement rig can inherit the owner's solved flag with zero
  // progress. Only credit the requested rig if it still owns that assignment.
  if (s.solvedToday) {
    if (s.online || s.job) return;
    const current=await lcd.productionByPlayer(owner);
    const slot=s.kind===1?current.mine:current.refine;
    if (current.window?.day!==day || current.window.deadline!==w.deadline || deadline<=now() ||
        !Number.isSafeInteger(Number(current.window.height)) || Number(current.window.height)<height ||
        slot?.structId!==rig || slot.playerId!==owner ||
        slot.planetId!==world || slot.kind!==s.kind || slot.attempt!==s.attempt || slot.required!==s.required ||
        slot.progress!==s.progress || slot.solvedToday!==true || slot.online || slot.job ||
        (slot.activationBlocker && slot.activationBlocker!=='solved_today')) return;
  }
  return {deadline,height,text:crewLine(s),step:s};
}

export function crewLine(s:ProductionView,powered?:boolean) {
  const name=typeOf(s.kind+13)?.defaultCosmeticName || 'Rig';
  const tally=s.solvedToday && !s.progress?'':s.progress+'/'+s.required+' · ';
  return name+' · '+tally+crewStatus(s,powered);
}
