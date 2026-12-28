/** Share the same power forecast that a joining pilot sees. A refusal
 * closes a request without moving anyone, even if the station is closing. */
import {lcd} from '../chain/lcd';
import {validId} from './depotId';
import {power} from './guildMove';
import type {Application} from './helionCrew';

export async function admission(a:Application,entry:string,approve:boolean) {
  const {Player:p,gridAttributes:grid}=await lcd.player(a.playerId);
  if (p.id!==a.playerId || !validId(p.id,'1-') || (p.planetId && !validId(p.planetId,'2-')))
    throw Error('Pilot changed');
  const facts:unknown[]=[p.id,p.name,p.planetId,p.guildId,p.guildRank,p.substationId];
  let forecast;
  if (approve) {
    const station=a.substationId || entry;
    if (station && !validId(station,'4-')) throw Error('Unknown station');
    const s=await power(station);
    const n=[grid?.capacity,grid?.load,grid?.structsLoad];
    if (!n.every(v=>typeof v==='string' && /^\d+$/.test(v))) throw Error('Power unknown');
    const share=p.substationId===station?s.share:s.next;
    forecast={station:s.name,before:s.share,share,margin:BigInt(n[0]!)-BigInt(n[1]!)-BigInt(n[2]!)+share};
    facts.push(s.signature,n);
  }
  return {player:p,forecast,facts:JSON.stringify(facts)};
}
