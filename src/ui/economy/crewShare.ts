import { feedNeeded, formatDecimal, stationFlow, type StationFlow } from '../../game/economy';

export const tradePower=(n:bigint)=>n>=1_000_000n ? formatDecimal(n,6)+' kW' : formatDecimal(n,3)+' W';
export const marginText = (mw: bigint) => mw < 0n ? tradePower(-mw) + ' short' : tradePower(mw) + ' spare';

/** Simulate one more connection to this station, holding the existing
 * loads fixed. Never treat a larger gross rental as a private supply. */
export function nextPilot(s:StationFlow,margin:bigint,feed=0n) {
  const flow=stationFlow(s,feed);
  if (!flow || !s.connections) return;
  return {share:flow.next,margin:margin+flow.next-s.share};
}

export function rentalSize(s:StationFlow,margin:bigint,unit:bigint,minimum:bigint,joining=false) {
  if (joining) {
    const future=nextPilot(s,margin);
    if (!future) return null;
    s={...s,connections:s.connections+1n,share:future.share};
    margin=future.margin;
  }
  if (margin>=0n) return null;
  const need=feedNeeded(s,-margin,unit);
  if (!need) return null;
  return need<minimum ? (minimum+unit-1n)/unit*unit : need;
}
