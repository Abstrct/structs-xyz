import { lcd, type Grid, type PlayerFull } from '../chain/lcd';

/** PlayerCache.getPowerHeadroom uses effective production load, usable
 * primary capacity and the station's per-connection share exactly once.
 * Grid changes on the wire still refer to the stored primary balance. */
export function powered(p:{gridPending?:boolean; capacity:bigint; connectionCapacity:bigint; load:bigint; structsLoad:bigint},draw=0) {
  return !p.gridPending && p.load+p.structsLoad+BigInt(draw)<=p.capacity+p.connectionCapacity;
}

export const gridAmount=(v:unknown):v is string=>typeof v==='string' &&
  /^(0|[1-9]\d{0,19})$/.test(v) && BigInt(v)<=18446744073709551615n;
export const knownLoad=(g:Grid)=>gridAmount(g.load) && gridAmount(g.structsLoad) && g.structsLoad!=='18446744073709551615';

// Check only the local supply. A pilot switching guilds needs to compare
// two station shares against the very same primary reading.
export async function readPrimary(owner:string,stored:bigint,signal?:AbortSignal) {
  if (!stored) return 0n;
  const d=await lcd.diversity(owner,signal).catch(()=>null);
  // An uninitialized diversity bonus does not invalidate the supply
  // proof. A missing endpoint or incomplete infusion inventory does.
  if (d?.infusionInventoryComplete===true && d.stored?.ownerId===owner && d.storedCapacity===String(stored) &&
      gridAmount(d.usablePrimaryCapacity) && BigInt(d.usablePrimaryCapacity)<=stored)
    return BigInt(d.usablePrimaryCapacity);
}

export function readStation(station:string,signal?:AbortSignal) {
  return lcd.entity<{Substation?:{id:string};gridAttributes?:Grid}>('substation',station,signal).catch(()=>null);
}

export async function readPower({Player:p,gridAttributes:g}:PlayerFull,signal?:AbortSignal,
    source={readStation,readPrimary}) {
  // A sparse proto3 grid can omit a zero. A missing response or invalid
  // scalar cannot establish headroom.
  let gridPending=!g || typeof g!=='object' || Array.isArray(g);
  const amount=(value='0')=>{
    if (gridAmount(value)) return BigInt(value);
    gridPending=true;
    return 0n;
  };
  const storedCapacity=amount(g?.capacity),load=amount(g?.load),structsLoad=amount(g?.structsLoad);
  // projectGridKey returns MaxUint64 when it cannot reconcile a shift.
  if (structsLoad===18446744073709551615n) gridPending=true;
  const station=p.substationId;
  const [sub,usable]=await Promise.all([
    station ? source.readStation(station,signal) : null,
    source.readPrimary(p.id,storedCapacity,signal),
  ]);
  if (sub?.Substation && sub.Substation.id!==station) throw Error('Station changed.');
  if (station && !sub?.Substation && !sub?.gridAttributes) gridPending=true;
  const connectionCapacity=amount(sub?.gridAttributes?.connectionCapacity);
  if (usable===undefined) gridPending=true;
  return {storedCapacity,capacity:usable ?? 0n,connectionCapacity,load,structsLoad,gridPending};
}
