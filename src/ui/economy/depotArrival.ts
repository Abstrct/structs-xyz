import { formatPower } from '../../core/util';
import { AMBIT_NAME, type Ambit } from '../../data/catalogue';
import type { OwnedStruct, PlayerState } from '../../game/empire';
import { hullName } from '../../game/callsign';
import type { TxJob } from '../../wallet/queue';

interface ShipIn {
  playerId:string; callerAddress:string; fleetId:string; planetId:string;
  typeId:string; depotId:string; structId:string;
}

/** Identify a delivery by the shipment receipt, never by type alone or
 * the berth it occupied then. Use the current ship for all tactical facts. */
export function arrivedHull(p:PlayerState,jobs:readonly TxJob[],ticket?:string) {
  const fleet=p.fleet;
  if (!fleet || fleet.id!==p.fleetId || fleet.owner!==p.playerId || fleet.status!=='onStation' ||
      fleet.locationId!==p.planetId || fleet.locationType!=='planet') return;
  let latest: {job:TxJob;ship:OwnedStruct}|undefined;
  for (const j of jobs) {
    if (ticket && j.id!==ticket) continue;
    if (j.status!=='success' || j.unknown || j.signer!==p.address || j.account!==p.account ||
        j.playerId!==p.playerId || !j.height || j.height>p.readHeight || j.height<=(latest?.job.height ?? 0)) continue;
    const order=j.msgs.find(m=>m.typeUrl.endsWith('.MsgFleetDepotBuy') && m.value.deliveryMode==='fleet');
    if (!order || !Array.isArray(j.events)) continue;
    for (const e of j.events) {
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
