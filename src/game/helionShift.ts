/** A bookmark is a view, never a pending action. Only this tab and this commander
 * can recall it. A new attempt can still be inspected but can't inherit a click. */
import { LCD_URL } from '../chain/lcd';
import { AMBITS } from '../data/catalogue';
import type { PlayerState, OwnedStruct } from './empire';

export type Bearing = [number,number,number];
export interface Shift {
  pilot:string; account:number; address:string; planet:string; machine:string; type:number;
  day?:string; attempt?:string; deadline?:string; at:number; height:number; view:Bearing;
}
const key='structs.shift:'+LCD_URL;
let memory:Shift|undefined;
/** Session storage can also be restored by the browser after a restart.
 * Only a bookmark created by this page belongs to an in-app round trip. */
export const inAppShift=(data?:Shift)=>!!data && data===memory;
export function rememberShift(p:PlayerState,s:OwnedStruct|undefined,view:Bearing) {
  if (p.account<0 || !p.planetId || !p.address) return;
  const rig=s && !s.destroyed && s.locationId===p.planetId && p.structs.get(s.id)===s?s:undefined;
  const data:Shift={pilot:p.playerId,account:p.account,address:p.address,planet:p.planetId,machine:rig?.id || '',
    type:rig?.typeId || 0,day:p.day?.day,attempt:rig && p.steps.get(rig.id)?.attempt,deadline:p.day?.deadline,
    at:Date.now(),height:p.readHeight,view};
  memory=data;
  try {sessionStorage.setItem(key,JSON.stringify(data));} catch { /* Tab memory remains available. */ }
  return data;
}
export function forgetShift() {
  memory=undefined;
  try {sessionStorage.removeItem(key);} catch { /* Storage is optional. */ }
}
export function savedShift() {
  let data=memory;
  if (!data) try {data=JSON.parse(sessionStorage.getItem(key) || 'null');} catch { return; }
  if (!data || !Number.isSafeInteger(data.at) || data.at>Date.now()+1000 || Date.now()-data.at>86400000 ||
    !Array.isArray(data.view) || data.view.length!==3 || !data.view.every(Number.isFinite)) return;
  return data;
}
/** null waits for the next reading. undefined retires the bookmark. */
export function resumeShift(p:PlayerState,data?:Shift) {
  if (!data || data.at>Date.now()+1000 || Date.now()-data.at>86400000 || p.account<0 || p.playerId!==data.pilot || p.address!==data.address || p.account!==data.account ||
    p.planetId!==data.planet || !data.machine || !Number.isSafeInteger(data.height) || data.height<1) return;
  const home=p.planet?.Planet;
  if (!home || !(p.readHeight>=data.height)) return null;
  if (home.owner!==p.playerId || home.id!==p.planetId) return;
  const s=p.structs.get(data.machine);
  if (!s) {
    // A listed occupant may have timed out independently of its planet.
    for (const layer of AMBITS) {
      const row=home[layer];
      if (!Array.isArray(row) || Number(home[`${layer}Slots`] ?? row.length)!==row.length || row.includes(data.machine)) return null;
    }
    return;
  }
  if (s.destroyed || s.locationId!==data.planet || s.typeId!==data.type || s.id!==data.machine) return;
  return {unit:s,changed:p.day?.day!==data.day || p.day?.deadline!==data.deadline ||
    data.attempt!==p.steps.get(s.id)?.attempt || !!p.retainedSteps?.has(s.id)};
}
