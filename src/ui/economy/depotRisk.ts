import {getJson} from './data';
import {tradePower} from './crewShare';
import type {View} from './depotData';
import {validId} from '../../game/depotId';

// A connection can feed a depot, even one run by another guild. Check
// the affected station only. Bind any new outages to the decision so a
// change of stock, yard or availability sends the pilot back to review.
export async function depotRisk(station:string,before:bigint,after:bigint) {
  if (!validId(station,'4-') || after>=before) return;
  try {
    const {depots,pagination}=await getJson<{depots:View[],pagination?:{next_key?:string}}>(
      '/structs/fleet-depot/by-substation/'+station+'?pagination.limit=32',4000);
    if (pagination?.next_key || !Array.isArray(depots) || depots.length>32) throw Error();
    if (!depots.length) return;
    const {readView}=await import('./depotData');
    const exposed:string[][]=[];
    for (const v of depots) {
      const d=readView(v);
      if (d.substationId!==station || d.supply!==before) throw Error();
      if (d.powered && d.draw>after) exposed.push([d.id,String(d.draw)]);
    }
    if (!exposed.length) return;
    const stamp=JSON.stringify(exposed.sort());
    const [id,draw]=exposed[0];
    const what=exposed.length===1?'One depot would be '+tradePower(BigInt(draw)-after)+' short':
      exposed.length+' depots would lose power';
    return {stamp,id:exposed.length===1?id:undefined,text:what+'. Trading would stop and stored ships could be sabotaged.'};
  } catch {
    return {stamp:'?',text:'Depot power unverified.'};
  }
}
