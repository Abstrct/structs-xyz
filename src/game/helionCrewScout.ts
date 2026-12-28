import { lcd, type RawPlanet } from '../chain/lcd';
import { validId } from './depotId';
import type { Call, OrbitScan } from './helionCrew';

// The queue head stays local, so a different visitor with the same count
// invalidates the preview without ever disclosing a fleet's identity.
export type Reading=OrbitScan & {head:string};

export async function readOrbit(c:Call,owner:string,guild:string,now:()=>number):Promise<Reading|undefined> {
  if (c.need!=='Scout orbit' || c.closed || c.until<=now() || !validId(c.world,'2-') ||
      !validId(owner,'1-') || !validId(guild,'0-') || c.rig && !validId(c.rig,'5-')) return;
  const list=(w:RawPlanet)=>{
    const head=w.locationListStart,count=Number(w.locationListCount);
    const extra=Number(w.locationListExtra ?? '0');
    if (w.id!==c.world || w.owner!==owner || !['active','0'].includes(w.status) ||
        !Number.isSafeInteger(extra) || extra<0 || !Number.isSafeInteger(count) || count<0 ||
        String(count)!==w.locationListCount || count>999 || count>1+extra ||
        (count?!validId(head,'9-'):head!=='' || !!w.locationListLast)) return;
    return {count,head};
  };
  const first=list((await lcd.planet(c.world)).Planet);
  if (!first) return;
  const [{Player:p},rig]=await Promise.all([lcd.player(owner),c.rig?lcd.production(c.rig):undefined]);
  if (p.id!==owner || p.planetId!==c.world || p.guildId!==guild) return;
  if (c.rig) {
    const s=rig?.production,w=rig?.window;
    if (!s || !w || s.structId!==c.rig || s.playerId!==owner || s.planetId!==c.world ||
        w.day!==c.day || !(Number(w.height)>0) || !(c.until<=Number(w.deadline)*1000) ||
        ['destroyed','invalid_location','building','unbound','bound_elsewhere'].includes(s.activationBlocker)) return;
  }
  const last=list((await lcd.planet(c.world)).Planet);
  if (last && first.head===last.head && first.count===last.count && c.until>now())
    return {...last,at:Math.floor(Date.now()/1000)*1000};
}
