/** Share the same power forecast that a joining pilot sees. A refusal
 * closes a request without moving anyone, even if the station is closing. */
import {lcd} from '../chain/lcd';
import {live} from '../chain/live';
import {typeOf} from '../data/catalogue';
import type {Rescue} from '../ui/economy/crewPower';
import {marginText,nextPilot} from '../ui/economy/crewShare';
import {inactiveStep} from '../wallet/productionReview';
import {validId} from './depotId';
import {depotRisk} from '../ui/economy/depotRisk';
import {applicantPower,power} from './guildMove';
import type {Application} from './helionCrew';
import {shiftMode} from './helionLife';

export async function admission(a:Application,entry:string,approve:boolean) {
  const {Player:p,gridAttributes:grid}=await lcd.player(a.playerId);
  if (p.id!==a.playerId || !validId(p.id,'1-') || (p.planetId && !validId(p.planetId,'2-')))
    throw Error('Pilot changed');
  const facts:unknown[]=[p.id,p.name,p.planetId,p.guildId,p.guildRank,p.substationId];
  let forecast,risk;
  if (approve) {
    const station=a.substationId || entry;
    if (station && !validId(station,'4-')) throw Error('Unknown station');
    const [s,local]=await Promise.all([power(station),applicantPower(p.id,grid)]);
    const share=p.substationId===station?s.share:s.next;
    forecast={station:s.name,before:s.share,share,margin:local.margin(share)};
    facts.push(s.signature,local.signature);
    risk=await depotRisk(station,s.share,share);
    if (risk) facts.push(risk.stamp);
  }
  return {player:p,forecast,risk,facts:JSON.stringify(facts)};
}

// Lobby context is local to the officer's review. Never put a call,
// its participants or their readings into the membership order.
export type PowerCall=Rescue & {current:()=>boolean};
export async function admissionImpact(r:PowerCall,station:string,before:bigint,after:bigint) {
  if (after>=before || !r.current()) return;
  const at=Date.now();
  const {demand}=await import('../ui/economy/crewPower');
  const n=await demand(r), next=nextPilot(n.target,n.margin);
  if (!n.rig || n.target.id!==station || n.target.share!==before || next?.share!==after) return;
  const {step,deadline}=n.rig;
  const fresh=()=>r.current() && at<=Date.now() && Date.now()<Math.min(at+45000,r.call.until) && live.now()<deadline;
  if (!fresh() || !(inactiveStep(step) || shiftMode(step,false)==='running')) return;
  const rig=typeOf(13+step.kind).defaultCosmeticName;
  return {
    fresh,atRisk:n.margin>=0n && next.margin<0n,
    text:' '+n.name+'’s '+rig+(step.online?'':' at startup')+' · '+marginText(n.margin)+' → '+marginText(next.margin)+'.',
    unchanged:async()=>fresh() && (await demand(r)).facts===n.facts && fresh(),
  };
}

// Check at most three distinct calls, one at a time. Prefer a rig that
// would lose power over one that would merely have less to spare.
export async function admissionWarning(calls:Iterable<PowerCall>,station:string,before:bigint,after:bigint) {
  if (after>=before) return;
  const seen=new Set<string>(), reports=[];
  for (const r of calls) {
    const key=r.owner+':'+r.call.rig+':'+r.call.day;
    if (seen.has(key)) continue;
    seen.add(key);
    const report=await admissionImpact(r,station,before,after).catch(()=>undefined);
    if (report?.atRisk) return report;
    if (report) reports.push(report);
    if (seen.size===3) break;
  }
  return reports.find(r=>r.fresh());
}
