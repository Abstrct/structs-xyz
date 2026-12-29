/** A read-only explanation for the helper roster. Never give the dispatcher
 * a different plan or treat the helper as the active commander. */
import { live } from '../chain/live';
import { lcd, type Grid, type RawSubstation } from '../chain/lcd';
import { inactiveStep } from '../wallet/productionReview';
import { validId } from './depotId';
import { feedNeeded, formatDecimal, gridHealth, stationFlow } from './economy';
import { rigReading,shiftMode } from './helionLife';
import { preview } from './replicantPlan';
import { deadline } from './voyage';

function waitingRig({p,decision,state}:ReturnType<typeof preview>) {
  if (!p || p.gridPending || decision.kind!=='blocked' || !(decision.reason==='placement' || decision.reason==='power') ||
      !(state==='placement' || state==='power' || state==='paused')) return;
  const home=p.planet?.Planet, day=p.day, now=live.now();
  if (!day?.day || !day.rules || !Number.isSafeInteger(Number(day.deadline)*1000) ||
      home?.status!=='active' || home.id!==p.planetId || home.owner!==p.playerId ||
      home.locationListStart || Number(home.locationListCount)!==0) return;
  const {headroom}=gridHealth(p);
  for (const rig of p.structs.values()) {
    // A dark colony must recover its existing work before adding a draw.
    if (!p.online && !rig.online) continue;
    const step=rigReading(p,rig,now);
    if (!step?.attempt || step.online!==rig.online || (rig.online?shiftMode(step,false)!=='running':!inactiveStep(step)) ||
        rig.locked || !rig.materialized ||
        !rig.type || rig.type.id!==rig.typeId || !(rig.health>0) ||
        step.required!==(step.kind===1?day.rules.mineSteps:day.rules.refineSteps) ||
        !(step.kind===1?Number(p.planet?.gridAttributes?.ore)>0:p.ore>0)) continue;
    // An active job already counts toward the colony's projected load.
    const short=(rig.online?0n:BigInt(rig.type.passiveDraw))-headroom;
    if (short>0n) {
      const name=rig.type.defaultCosmeticName;
      return {name,short,wait:name+' · '+step.progress+'/'+step.required+' · '+
        formatDecimal(short,3)+' W short to '+(rig.online?'finish':'start')+' · Reset in '+deadline(Number(day.deadline)*1000-now)};
    }
  }
}

export function helperReport(...args:Parameters<typeof preview>) {
  const r=preview(...args), rig=waitingRig(r);
  return {...r, rig, wait:rig?.wait, state:rig && r.state==='placement'?'power' as const:r.state};
}

// On request only. Read the station independently of the helpers' cached
// shares. A missing station reading can look like zero on a colony.
export async function readStation(id:string) {
  if (!validId(id,'4-')) return;
  const at=Date.now();
  const {Substation:s,gridAttributes:g}=await lcd.entity<{Substation:RawSubstation;gridAttributes:Grid}>('substation',id);
  if (s.id!==id || !s.owner || s.deletion_pending) return;
  const fields=[g.capacity,g.load,g.connectionCount,g.connectionCapacityMaximum,g.connectionCapacity];
  if (fields.some(v=>typeof v!=='string' || !/^(0|[1-9]\d{0,19})$/.test(v))) return;
  const [raw,load,connections,max,share]=fields.map(v=>BigInt(v!));
  if ([raw,load,connections,max,share].some(n=>n>=18446744073709551615n)) return;
  const station={at,id,raw,load,connections,max,share};
  if (stationFlow(station,0n)) return station;
}

// One hypothetical inlet for the selected rig. Everyone shares the result,
// including other pilots outside this roster. No prediction of actual orders.
type Report=ReturnType<typeof helperReport>;
export function sharedShift(r:Report,others:Report[],station?:Awaited<ReturnType<typeof readStation>>) {
  const p=r.p;
  if (!r.rig || !p || !validId(p.substationId,'4-')) return;
  const id=p.substationId;
  const rows=[r,...others.filter(x=>x.rig && x.p?.substationId===id && x.p.playerId!==p.playerId &&
    x.p.day?.day===p.day?.day && x.p.day?.deadline===p.day?.deadline)];
  if (rows.length<2) return;
  if (!station || station.id!==id || Date.now()-station.at>=45000 || station.connections<rows.length ||
      rows.some(x=>x.p!.connectionCapacity!==station.share)) return {id};
  const needed=feedNeeded(station,r.rig.short);
  if (needed===null) return {id,capped:true};
  const flow=stationFlow(station,needed)!;
  return {id,plan:{needed,station,flow,rows:rows.map(x=>({
    a:x.a,gate:x.gate,rig:x.rig!.name,short:x.rig!.short-flow.change,after:x.rig!.short+station.share-flow.next,
  }))}};
}
