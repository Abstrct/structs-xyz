import { formatPower } from '../../core/util';
import { AMBIT_NAME, typeOf, type Ambit } from '../../data/catalogue';
import type { OwnedStruct, PlayerState } from '../../game/empire';
import { hullName } from '../../game/callsign';
import type { TxJob } from '../../wallet/queue';

interface ShipIn {
  playerId:string; callerAddress:string; fleetId:string; planetId:string;
  typeId:string; depotId:string; structId:string;
}
interface ShipOut extends ShipIn {
  payment?:{denom:string;total:string;payerId:string;payeeId:string};
}

function home(p:PlayerState) {
  const fleet=p.fleet;
  if (fleet && fleet.id===p.fleetId && fleet.owner===p.playerId && fleet.status==='onStation' &&
      fleet.locationId===p.planetId && fleet.locationType==='planet') return fleet;
}

function settled(p:PlayerState,j:TxJob) {
  return j.status==='success' && !j.unknown && j.signer===p.address && j.account===p.account &&
    j.playerId===p.playerId && j.height && j.height<=p.readHeight && Array.isArray(j.events);
}

// At home an assigned escort can still be offline or on another layer.
// Never count an unverified assignment as either present or absent.
export function formation(ward:OwnedStruct|undefined,fleet:string,units:Map<string,OwnedStruct>) {
  if (!ward?.type || ward.destroyed || !Object.hasOwn(AMBIT_NAME,ward.ambit)) return;
  const guards=ward.defenders.slice().sort(), blocks:string[]=[];
  for (const id of guards) {
    const g=units.get(id);
    if (!g?.type?.canDefend || g.destroyed || g.locationId!==fleet || '5-'+g.protectedStructIndex!==ward.id) return;
    if (g.built && g.online && g.health>0 && g.ambit===ward.ambit) blocks.push(id);
  }
  return {ambit:ward.ambit,guards,blocks};
}

export function lastInterceptor(post:ReturnType<typeof formation>,id:string) {
  return post?.blocks.length===1 && post.blocks[0]===id;
}

/** Only a sale of the last guard or interceptor leaves a decision at the ward. Use the
 * reviewed formation for the loss, the receipt for payment and the live
 * formation for whether the player still needs to do something. */
export function exposedWard(p:PlayerState,jobs:readonly TxJob[]) {
  const fleet=home(p);
  if (!fleet) return;
  let job:TxJob|undefined;
  for (const j of jobs) {
    if (j.review?.kind==='sale' && settled(p,j) && j.height!>(job?.height ?? 0)) job=j;
  }
  const plan=job?.review;
  if (!job || plan?.kind!=='sale' || plan.player!==p.playerId || plan.address!==p.address) return;
  const {hull,post}=plan;
  if (!hull?.protectedStructIndex || hull.locationId!==fleet.id || !post?.guards.includes(hull.id) ||
      p.structs.has(hull.id) || !job.msgs.some(m=>
        m.typeUrl.endsWith('.MsgFleetDepotSell') && m.value.structId===hull.id && m.value.depotId===plan.depot)) return;
  const ward=p.structs.get('5-'+hull.protectedStructIndex);
  if (!ward?.type || ward.destroyed || !ward.built || ward.ambit!==post.ambit ||
      (ward.locationId!==p.planetId && ward.locationId!==fleet.id)) return;
  const unguarded=post.guards.length===1 && !ward.defenders.length;
  if (!unguarded && (!lastInterceptor(post,hull.id) || ward.defenders.some(id=>!post.guards.includes(id)) ||
      formation(ward,fleet.id,p.structs)?.blocks.length!==0)) return;
  for (const e of job.events!) {
    if (e.type!=='EventFleetDepotShipOut' || !e.data) continue;
    const d=((e.data as {eventFleetDepotShipOutDetail?:ShipOut}).eventFleetDepotShipOutDetail ?? e.data) as ShipOut;
    const paid=d.payment;
    if (d.playerId===p.playerId && d.callerAddress===p.address && d.fleetId===fleet.id &&
        d.planetId===p.planetId && d.depotId===plan.depot && d.structId===hull.id &&
        d.typeId===String(hull.typeId) && paid?.denom===plan.denom && paid.payerId===plan.depot &&
        paid.payeeId===p.playerId && /^[1-9]\d{0,19}$/.test(paid.total) && typeOf(hull.typeId))
      return {id:ward.id,name:hullName(p,ward),type:ward.typeId,job,unguarded,
        retired:typeOf(hull.typeId).defaultCosmeticName,paid:BigInt(paid.total)};
  }
}

/** Identify a delivery by the shipment receipt, never by type alone or
 * the berth it occupied then. Use the current ship for all tactical facts. */
export function arrivedHull(p:PlayerState,jobs:readonly TxJob[],ticket?:string) {
  const fleet=home(p);
  if (!fleet) return;
  let latest: {job:TxJob;ship:OwnedStruct}|undefined;
  for (const j of jobs) {
    if (ticket && j.id!==ticket) continue;
    if (!settled(p,j) || j.height!<=(latest?.job.height ?? 0)) continue;
    const order=j.msgs.find(m=>m.typeUrl.endsWith('.MsgFleetDepotBuy') && m.value.deliveryMode==='fleet');
    if (!order) continue;
    for (const e of j.events!) {
      if (e.type!=='EventFleetDepotShipIn' || !e.data) continue;
      const d=((e.data as {eventFleetDepotShipInDetail?:ShipIn}).eventFleetDepotShipInDetail ?? e.data) as ShipIn;
      if (d.playerId!==p.playerId || d.callerAddress!==p.address || d.fleetId!==p.fleetId ||
          d.planetId!==p.planetId || d.depotId!==order.value.depotId || d.typeId!==order.value.typeId) continue;
      const s=p.structs.get(d.structId);
      if (s?.built && !s.destroyed && s.id===d.structId && s.typeId===Number(d.typeId) &&
          s.locationType==='fleet' && s.locationId===p.fleetId && Object.hasOwn(AMBIT_NAME,s.ambit) &&
          fleet[s.ambit as Ambit]?.[s.slot]===s.id) latest={job:j,ship:s};
    }
  }
  if (!latest) return;
  const {ship:s,job}=latest;
  const target=p.structs.get('5-'+s.protectedStructIndex);
  const guard=!s.protectedStructIndex?'Unassigned':target && !target.destroyed && target.defenders.includes(s.id)
    ? 'Guards '+hullName(p,target) : 'Check guard duty';
  const draw=s.online && s.type ? formatPower(s.type.passiveDraw) : 'Offline';
  return {id:s.id,name:hullName(p,s),hint:[AMBIT_NAME[s.ambit as Ambit],draw,guard].join(' · '),type:s.typeId,job};
}
