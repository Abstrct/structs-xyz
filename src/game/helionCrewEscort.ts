/** Crew advice is about a particular rig on a particular shift. A design
 * names a hull, never a free berth, a purchase or permission to build. */
import { lcd, type RawPlanet } from '../chain/lcd';
import { live } from '../chain/live';
import { AMBITS, AMBIT_FLAG, COMMAND_SHIP_ID, STRUCT_TYPES, typeOf, type StructType } from '../data/catalogue';
import { txq } from '../wallet/queue';
import { controls, currentReading } from './bridge';
import { validId } from './depotId';
import type { OwnedStruct, PlayerState } from './empire';
import type { Call } from './helionCrew';
import { readCrewStep } from './helionCrewReport';
import { rigReading } from './helionLife';
import { ordersFor } from './landfall';

type Layer='land'|'water';
type Reading={layer:Layer; name:string; facts:string};
const surface=(layer:string):layer is Layer=>layer==='land' || layer==='water';
export function escortTypes(layer:Layer):StructType[] {
  return surface(layer)?STRUCT_TYPES.filter(t=>t.category==='fleet' && t.id!==COMMAND_SHIP_ID &&
    t.canDefend && (t.possibleAmbit & AMBIT_FLAG[layer])):[];
}

function active(c:Call,owner:string,guild:string,now:number) {
  return c.need==='Escort design' && !c.closed && Number.isSafeInteger(c.until) && c.until>now &&
    validId(owner,'1-') && validId(guild,'0-') && validId(c.world,'2-') && validId(c.rig,'5-') &&
    !!c.day && /^[1-9]\d{0,19}$/.test(c.day) && c.sender.startsWith('@'+owner+':');
}

function pad(home:RawPlanet,owner:string,c:Call,layer:Layer,slot:number,status:number,health:number,online:boolean,kind:number) {
  const slots=home[layer], count=Number(home[`${layer}Slots`] ?? slots?.length);
  const t=typeOf(13+kind);
  return home.id===c.world && home.owner===owner && ['active','0'].includes(home.status) &&
    Array.isArray(slots) && Number.isSafeInteger(count) && Number.isSafeInteger(slot) && slot>=0 &&
    slot<count && slots[slot]===c.rig && AMBITS.flatMap(a=>home[a]||[]).filter(id=>id===c.rig).length===1 &&
    // Rigs can be materialized + built, with or without the online flag.
    status===(online?7:3) && Number.isSafeInteger(health) && health>0 && health<=t.maxHealth;
}

/** Compare facts locally after consent. A new block alone need not change
 * advice. A changed shift, pad, guard, visitor or damaged rig does. */
export async function readEscort(c:Call,owner:string,guild:string,now:()=>number):Promise<Reading|undefined> {
  if (!active(c,owner,guild,now())) return;
  const [reading,{Planet:w},{Struct:s,structAttributes:a,structDefenders:guards=[]}]=await Promise.all([
    readCrewStep(c,owner,guild,now),lcd.planet(c.world),lcd.struct(c.rig!)
  ]);
  if (!reading || !w || !s || !a || !active(c,owner,guild,now()) || reading.deadline<=now()) return;
  const {step}=reading, layer=s.operatingAmbit, slot=Number(s.slot);
  const t=typeOf(13+step.kind);
  if (!step.attempt || step.underRaid!==!!w.locationListStart || s.owner!==owner || s.id!==c.rig ||
      s.locationType!=='planet' || s.locationId!==c.world ||
      s.type!==String(t.id) || !surface(layer) || String(slot)!==s.slot || a.isBuilt===false ||
      String(Number(a.health))!==a.health || String(Number(a.status))!==a.status ||
      a.isMaterialized===false || a.isLocked || a.isHidden || a.isShippedIn || a.isShippedOut || a.isDestroyed ||
      a.isOnline!==undefined && a.isOnline!==step.online ||
      !pad(w,owner,c,layer,slot,Number(a.status),Number(a.health),step.online,step.kind)) return;
  const facts=JSON.stringify([c.id,c.sender,guild,c.world,c.rig,c.day,c.until,reading.deadline,layer,slot,
    s.type,a.status,a.health,guards,w.locationListStart,w.locationListCount,step.attempt,step.progress,
    step.required,step.solvedToday,step.underRaid,step.activationBlocker,step.job?.startHeight]);
  return {layer,name:t.defaultCosmeticName,facts};
}

/** The requester alone can preview cover. Re-resolve the original pad from
 * the current commander even if the lobby is still showing an old reply. */
export function localWard(p:PlayerState,c:Call,layer:Layer):OwnedStruct|undefined {
  const now=live.now(), home=p.planet?.Planet, fleet=p.fleet;
  if (!controls(p) || !currentReading(p) || !active(c,p.playerId,p.guildId,now) || !surface(layer) ||
      !home || p.planetId!==c.world || !p.day || p.day.day!==c.day || !(Number(p.day.height)>0) ||
      !Number.isSafeInteger(Number(p.day.deadline)*1000) || Number(p.day.deadline)*1000<c.until ||
      !fleet || !validId(p.fleetId,'9-') || fleet.id!==p.fleetId || fleet.owner!==p.playerId || fleet.locationType!=='planet' ||
      fleet.locationId!==p.planetId || fleet.status!=='onStation' || ordersFor(p,txq.jobs).length) return;
  const rig=p.structs.get(c.rig!);
  if (!rig || rig.id!==c.rig || rig.type?.id!==rig.typeId || rig.locationType!=='planet' ||
      !rig.materialized || rig.locked || rig.ambit!==layer) return;
  const step=rigReading(p,rig,now);
  if (step?.attempt && step.activationBlocker!=='bound_elsewhere' && rig.online===step.online &&
      step.underRaid===!!home.locationListStart &&
      pad(home,p.playerId,c,layer,rig.slot,rig.status,rig.health,step.online,step.kind)) return rig;
}
