import { roomForSale, type Depot, type Listing } from './depotData';

// Remember what the builder saw, never a promise to buy or an order.
// Each guild pays in its own currency. Compare a bid only to itself.
export function openBid(d: Depot, r: Listing) {
  return d.powered && !d.closing && r.take > 0n && r.bid > 0n && roomForSale(d, r);
}

export function yardPlan(d: Depot, r: Listing) {
  return { depot:d.id, typeId:r.typeId, denom:d.denom, bid:r.bid, height:d.height };
}
export type YardPlan = ReturnType<typeof yardPlan>;

export function checkBid(plan: YardPlan, depots: Depot[]) {
  const yard = depots.find(d => d.id === plan.depot && d.denom === plan.denom && d.height >= plan.height);
  const row = yard?.rows.find(r => r.typeId === plan.typeId);
  const status = !yard ? 'unknown' : !row || !openBid(yard,row) ? 'closed' :
    row.bid === plan.bid ? 'same' : row.bid < plan.bid ? 'lower' : 'higher';
  return { yard, row, status };
}

export function otherBids(depots: Depot[], depot: string, typeId: number) {
  return depots.flatMap(yard => {
    const row = yard.rows.find(r => r.typeId === typeId);
    return yard.id !== depot && row && openBid(yard,row) ? [{ yard, row }] : [];
  });
}
