/** Compare two possible starts on this reading. Neither reserves power or
 * commits an order. A machine can release its draw before the day ends. */
import { live } from '../chain/live';
import { AMBIT_FLAG, type Ambit } from '../data/catalogue';
import { txq } from '../wallet/queue';
import { controls, currentReading, readyStep } from './bridge';
import { formatDecimal, gridHealth } from './economy';
import type { PlayerState } from './empire';
import { ordersFor } from './landfall';
import { deadline } from './voyage';

export const shiftWatts=(mw:bigint)=>formatDecimal(mw,3)+' W';

export function rigChoice(p:PlayerState,id?:string) {
  const home=p.planet?.Planet, day=p.day;
  if (!controls(p) || !currentReading(p) || !p.online || !home || home.status!=='active' ||
      !day?.rules || !Number.isSafeInteger(Number(day.deadline)*1000) || Number(home.locationListCount)!==0 ||
      !Number.isSafeInteger(p.ore) || p.ore<1 || !/^[1-9]\d*$/.test(p.planet?.gridAttributes?.ore || '') ||
      [p.capacity,p.connectionCapacity,p.load,p.structsLoad].some(v=>typeof v!=='bigint' || v<0n) ||
      ordersFor(p,txq.jobs).length) return;
  const {headroom}=gridHealth(p);
  const units=[...p.structs.values()].filter(s=>!s.destroyed && s.locationId===home.id);
  const read=(kind:'mine'|'refine')=>{
    const mine=kind==='mine';
    const rigs=units.filter(s=>s.typeId===(mine?14:15));
    const s=rigs[0], layer=s?.ambit as Ambit;
    if (rigs.length!==1 || s.locationType!=='planet' || !s.materialized || !(s.health>0) ||
        s.type?.id!==s.typeId || !(s.type.possibleAmbit & AMBIT_FLAG[layer]) ||
        !Number.isSafeInteger(s.type.passiveDraw) || s.type.passiveDraw<=0 ||
        home[layer]?.[s.slot]!==s.id || p.retainedSteps?.has(s.id)) return;
    const plan=readyStep(p,kind,s.id);
    if (!plan || plan.required!==(mine?day.rules.mineSteps:day.rules.refineSteps)) return;
    const steps=plan.required-plan.progress;
    return {kind,id:s.id,name:s.type.defaultCosmeticName,layer,slot:s.slot,
      count:plan.progress+'/'+plan.required, remaining:steps+' step'+(steps===1?'':'s')+' to '+(mine?'ore':'Alpha'),
      draw:BigInt(plan.draw),left:headroom-BigInt(plan.draw)};
  };
  const mine=read('mine'),refine=read('refine');
  if (!mine || !refine || id && id!==mine.id && id!==refine.id) return;
  const short=mine.draw+refine.draw-headroom,ms=Number(day.deadline)*1000-live.now();
  if (short<=0n || !(ms>0)) return;
  const [first,other]=id===refine.id?[refine,mine]:[mine,refine];
  return {first,other,headroom,short,reset:'Reset in '+deadline(ms)};
}
