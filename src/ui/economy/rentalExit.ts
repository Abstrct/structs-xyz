/** v0.24.0 AgreementCache. Reuse the same breakdown in both directions. */
import { agreementCost, cancellation, DEC, stationFlow, termsOf } from '../../game/economy';
import type { AgreementRow, AllocRow, ProviderRow, SubRow } from './data';

/** AgreementCache.PayoutProviderCancellationPenaltyAndReturnCollateral.
 * The provider's forfeited holdback rounds down individually, unlike the
 * consumer's early-exit fee on unused service, which rounds up. */
export function settlementAt(p:ProviderRow,a:AgreementRow,height:bigint) {
  if (p.shut==='on hold' || p.penaltyUnknown || !p.rate?.denom || !/^\d+$/.test(p.rate.amount) ||
      !/^\d+$/.test(p.rateCapacity) || p.providerPenalty<0n || p.providerPenalty>DEC ||
      a.providerId!==p.id || a.startBlock>height || height>=a.endBlock || a.startBlock<=0n) return;
  const {rate,unit}=termsOf(p);
  if (a.capacity<=0n || a.capacity%unit) return;
  const unused=agreementCost(a.capacity,a.endBlock-height,rate,unit);
  const served=agreementCost(a.capacity,height-a.startBlock,rate,unit);
  return {unused,penalty:served*p.providerPenalty/DEC};
}

/** PrematureCloseByConsumer switches to provider settlement once that
 * supplier is closing. Closing the market to new customers is different. */
export function earlyReturn(p:ProviderRow,a:AgreementRow,height:bigint) {
  const cost=settlementAt(p,a,height);
  if (!cost || p.consumerPenalty<0n || p.consumerPenalty>DEC) return;
  const closing=p.shut==='closing';
  const fee=closing ? 0n : cancellation(cost.unused,p.consumerPenalty).fee;
  const compensation=closing ? cost.penalty : 0n;
  return {closing,unused:cost.unused,fee,compensation,refund:cost.unused-fee+compensation};
}

/** A close destroys the whole feed. Avoid offering a predictable share
 * when load shedding would decide which other routes survive. */
export function exitRoute(player:string,a:AgreementRow,p:ProviderRow,f:AllocRow,source:SubRow,receiving?:SubRow) {
  if (a.owner!==player || a.providerId!==p.id || a.allocationId!==f.id || f.type!=='providerAgreement' ||
      f.sourceObjectId!==source.id || p.substationId!==source.id || f.power!==a.capacity ||
      source.closing || source.incomplete || source.load<f.power || p.loadUnknown || p.load<f.power ||
      f.destinationId!==(receiving?.id || '') || (receiving && (receiving.closing || receiving.id===source.id ||
        !stationFlow(receiving,-f.power)))) return;
  // Store the price, route and dates the player actually saw. Keep them
  // serializable for the signing tab. Elapsed service is priced separately.
  return [a.id,a.owner,a.providerId,f.id,f.controller,f.sourceObjectId,f.destinationId,a.capacity,a.startBlock,a.endBlock,
    p.owner,p.shut,p.rate.denom,p.rate.amount,p.rateCapacity,p.consumerPenalty,p.providerPenalty].join('/');
}
