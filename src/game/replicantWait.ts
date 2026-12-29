/** A read-only explanation for the helper roster. Never give the dispatcher
 * a different plan or treat the helper as the active commander. */
import { live } from '../chain/live';
import { lcd, type Grid, type RawSubstation } from '../chain/lcd';
import { inactiveStep } from '../wallet/productionReview';
import { currentReading } from './bridge';
import { validId } from './depotId';
import { feedNeeded, formatDecimal, gridHealth, stationFlow } from './economy';
import { gridAmount } from './gridPower';
import { crewStatus,rigReading,shiftMode } from './helionLife';
import { preview } from './replicantPlan';
import { deadline } from './voyage';

// Orders can be paused during construction or an active shift. Read that
// work independently of the pilot's next decision.
function currentWork({p,decision,state,history}:ReturnType<typeof preview>) {
  if (!p || !currentReading(p)) return;
  const home=p.planet?.Planet, day=p.day, now=live.now();
  if (home?.status!=='active' || home.id!==p.planetId || home.owner!==p.playerId) return;
  const build=history.find(j=>j.status==='success' && !j.unknown && j.msgs?.length===1 &&
    j.msgs[0].typeUrl.endsWith('.MsgStructBuildComplete') && j.updatedAt<=p.readAt && (j.height || 0)<=p.readHeight);
  const waiting=decision.kind==='blocked' && (decision.reason==='placement' || decision.reason==='power') &&
    (state==='placement' || state==='power' || state==='paused');
  const {headroom}=gridHealth(p);
  const work:string[]=[];
  let gap,underway=false;
  for (const rig of p.structs.values()) {
    if (rig.destroyed || !rig.materialized || !rig.type || rig.type.id!==rig.typeId ||
        !(rig.health>0) || (rig.locationId!==home.id && rig.locationId!==p.fleetId)) continue;
    const name=rig.type.defaultCosmeticName;
    if (!rig.built) {
      if (p.builds?.has(rig.id)) {
        underway=true;
        work.push(name+' · Under construction'+(p.gridPending?' · Checking power':p.online?'':' · Power short'));
      }
      continue;
    }
    // Completion itself powers non-producers. It takes no second order.
    if (build?.msgs[0].value.structId===rig.id) work.push(name+' · Built · '+(rig.online?'Online':'Offline'));
    if (!day?.day || !day.rules || !Number.isSafeInteger(Number(day.deadline)*1000)) continue;
    const step=rigReading(p,rig,now);
    if (!step?.attempt || step.online!==rig.online || rig.locked ||
        step.required!==(step.kind===1?day.rules.mineSteps:day.rules.refineSteps)) continue;
    const mode=shiftMode(step,!!home.locationListStart || Number(home.locationListCount)>0);
    // A replacement machine can inherit a pilot's credit. Attribute the
    // shift to the pilot, never infer a payout or a particular rig.
    if (mode==='credited') {
      work.push((step.kind===1?'Mining':'Refining')+' · '+crewStatus(step));
      continue;
    }
    const line=name+' · '+step.progress+'/'+step.required+' · ';
    if (mode==='held') {work.push(line+'Raid holds the step');continue;}
    const running=mode==='running';
    if (running) underway=true;
    else if (!waiting || !p.online || !inactiveStep(step)) continue;
    // An active job already counts toward the colony's projected load.
    const short=(running?0n:BigInt(rig.type.passiveDraw))-headroom;
    const supplied=step.kind===1?Number(p.planet?.gridAttributes?.ore)>0:p.ore>0;
    if (short>0n && (!gap || running) && supplied && !p.gridPending && !home.locationListStart && Number(home.locationListCount)===0) {
      gap={name,id:rig.id,attempt:step.attempt,short,running,wait:line+formatDecimal(short,3)+' W short to '+(running?'finish':'start')+
        ' · Reset in '+deadline(Number(day.deadline)*1000-now)};
      if (running) work.push(gap.wait);
    } else if (running) work.push(line+crewStatus(step,p.gridPending?undefined:p.online));
  }
  return {work,underway,rig:gap};
}

export function helperReport(...args:Parameters<typeof preview>) {
  const r=preview(...args),{work=[],underway=false,rig}=currentWork(r) || {};
  const power=rig && r.state==='placement' || underway && !r.p?.gridPending && r.p?.online===false && !r.exception;
  return {...r,work,underway,rig,wait:rig?.wait,exception:power || r.exception,state:power?'power' as const:r.state};
}

// On request only. Read the station independently of the helpers' cached
// shares. A missing station reading can look like zero on a colony.
export async function readStation(id:string) {
  if (!validId(id,'4-')) return;
  const at=Date.now();
  const {Substation:s,gridAttributes:g}=await lcd.entity<{Substation:RawSubstation;gridAttributes:Grid}>('substation',id);
  if (s.id!==id || !s.owner || s.deletion_pending) return;
  const fields=[g.capacity,g.load,g.connectionCount,g.connectionCapacityMaximum,g.connectionCapacity];
  if (fields.some(v=>!gridAmount(v) || v==='18446744073709551615')) return;
  const [raw,load,connections,max,share]=fields.map(v=>BigInt(v!));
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
  if (!station || station.id!==id || Date.now()<station.at || Date.now()-station.at>=45000 || station.connections<rows.length ||
      rows.some(x=>x.p!.connectionCapacity!==station.share)) return {id};
  const needed=feedNeeded(station,r.rig.short);
  if (needed===null) return {id,capped:true};
  const flow=stationFlow(station,needed)!;
  return {id,plan:{needed,station,flow,rows:rows.map(x=>({
    a:x.a,gate:x.gate,rig:x.rig!.name,short:x.rig!.short-flow.change,after:x.rig!.short+station.share-flow.next,
  }))}};
}
