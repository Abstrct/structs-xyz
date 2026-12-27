/** First Shipment is a local log per commander, independent of Trade UI. A tracked
 * hull is a plan. Only a successful chain transaction can close the log. */
import { LCD_URL } from '../chain/lcd';
import { empire, type PlayerState } from './empire';
import { txq, type TxJob } from '../wallet/queue';

export interface Shipment {
  stage: 'select' | 'build' | 'online' | 'ship' | 'complete';
  depotId?: string;
  typeId?: number;
  height?: number;
}

interface Log { depotId: string; typeId?: number; height?: number; trackedType?: number }
interface Sale { playerId: string; typeId: string; depotId: string; structId: string }
const memory = new Map<string, Log>();
const key = (pid: string) => `structs.shipment.v1:${LCD_URL}:${pid}`;
const validType = (type?: number): type is number => type !== undefined && Number.isInteger(type) && type >= 2 && type <= 13;
function read(pid: string): Log | undefined {
  try {
    const v: Log = JSON.parse(localStorage.getItem(key(pid)) || 'null');
    if (v && /^12-\d+$/.test(v.depotId) && (validType(v.typeId) || v.height)
      && (v.height == null || (Number.isSafeInteger(v.height) && v.height > 0))) return v;
  } catch { /* storage disabled */ }
  return memory.get(pid);
}
function write(pid: string, entry: Log) {
  memory.set(pid, entry);
  try { localStorage.setItem(key(pid), JSON.stringify(entry)); } catch { /* this visit only */ }
}

export function trackShipment(pid: string, depotId: string, typeId: number) {
  if (!/^1-\d+$/.test(pid) || !/^12-\d+$/.test(depotId) || !validType(typeId)) return;
  const log = read(pid);
  write(pid, log?.height ? { ...log, trackedType: typeId } : { depotId, typeId });
}

/** Sea trials are independent of settlement. A commander who imported stock
 * first can still select a design and commission a ship of their own. */
export function hasCommissioned(playerId: string): boolean {
  const log = read(playerId);
  const typeId = log?.trackedType ?? log?.typeId;
  const p = empire.players.get(playerId);
  return !!p && validType(typeId) && [...p.structs.values()].some(s =>
    s.typeId === typeId && s.locationId === p.fleetId && s.built && s.online && !s.destroyed);
}

function receipt(pid: string, job: TxJob): Log | undefined {
  if (job.status !== 'success' || job.playerId !== pid || !job.height || job.height < 1) return;
  for (const m of job.msgs) {
    if (!/^\/structs\.structs\.MsgFleetDepot(Buy|Sell)$/.test(m.typeUrl)) continue;
    const depotId = String(m.value.depotId);
    if (!/^12-\d+$/.test(depotId)) continue;
    let typeId = Number(m.value.typeId);
    // A sell message identifies an individual hull. The traded type is on the
    // receipt, which may be flat or nested. Match the exact leg in a batch.
    if (m.typeUrl.endsWith('MsgFleetDepotSell')) {
      for (const e of job.events || []) {
        if (!e.type.endsWith('EventFleetDepotShipOut')) continue;
        const data = e.data as Sale & { eventFleetDepotShipOutDetail?: Sale };
        const sale = data?.eventFleetDepotShipOutDetail ?? data;
        if (sale?.playerId !== pid || sale.depotId !== depotId || sale.structId !== m.value.structId) continue;
        typeId = Number(sale.typeId);
        break;
      }
    }
    return { depotId, typeId: validType(typeId) ? typeId : undefined, height: job.height };
  }
}

export function shipmentStage(log: Log | undefined, player?: PlayerState): Shipment {
  if (!log) return { stage: 'select' };
  if (log.height) return { depotId: log.depotId, typeId: log.typeId, height: log.height, stage: 'complete' };
  const hulls = [...(player?.structs.values() ?? [])].filter(s =>
    s.typeId === log.typeId && s.locationId === player?.fleetId && s.built && !s.destroyed);
  return { ...log, stage: hulls.some(s => s.online) ? 'ship' : hulls.length ? 'online' : 'build' };
}

export function firstShipment(playerId: string): Shipment {
  if (!/^1-\d+$/.test(playerId)) return { stage: 'select' };
  let log = read(playerId);
  if (!log?.height) {
    const tracked = log?.typeId;
    for (const job of txq.jobs) {
      const landed = receipt(playerId, job);
      if (landed?.height && (!log?.height || log.height > landed.height)) log = { ...landed, trackedType: tracked };
    }
    if (log?.height) write(playerId, log);
  }
  return shipmentStage(log, empire.players.get(playerId));
}

// Keep the first receipt even if the commander leaves the Depot and clears history later.
txq.onSettled(job => {
  if (job.playerId && receipt(job.playerId, job)) firstShipment(job.playerId);
});
