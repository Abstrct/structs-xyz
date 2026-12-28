/** Read-only scenarios for one selling station. Its usable pool is shared by
 * every offer and every other outgoing feed, including other owners' feeds. */
import { brownout, ceilDiv, connectionShare, stationFlow, substationUsable } from '../../game/economy';
import type { AllocRow, Galaxy, SubRow } from './data';

const totalPower=(list:AllocRow[])=>list.reduce((sum,a)=>sum+a.power,0n);

export function providerStations(book:Pick<Galaxy,'providers'|'agreements'|'allocs'|'subs'>, owner:string) {
  const owned=book.providers.filter(p=>p.owner===owner);
  const byFeed=new Map(book.allocs.map(a=>[a.id,a]));
  const expiry=new Map(book.agreements.map(a=>[a.allocationId,a.endBlock]));
  const byProvider=new Map(owned.map(p=>[p.id,p]));
  return [...new Set(owned.map(p=>p.substationId))].map(id=>{
    const station=book.subs.get(id);
    const offers=owned.filter(p=>p.substationId===id);
    // A supplier can also be a renter. Rehearse their nearest upstream
    // expiry first and keep the same source selected across live repaints.
    const incoming=book.allocs.filter(a=>a.destinationId===id)
      .sort((a,b)=>Number(expiry.get(a.id) ?? Infinity)-Number(expiry.get(b.id) ?? Infinity));
    const outgoing=book.allocs.filter(a=>a.sourceObjectId===id);
    const leases=book.agreements.filter(a=>byProvider.get(a.providerId)?.substationId===id)
      .sort((a,b)=>Number(a.endBlock-b.endBlock))
      .map(a=>({a,offer:byProvider.get(a.providerId)!,feed:byFeed.get(a.allocationId)}));
    const committed=leases.reduce((v,x)=>v+x.a.capacity,0n);
    const ready=!!station && !station.closing && !station.incomplete && station.capacity===substationUsable(station.raw) &&
      (!station.connections || !!stationFlow(station,0n)) && station.load<=station.capacity &&
      offers.every(p=>!p.loadUnknown && leases.filter(x=>x.offer===p).reduce((v,x)=>v+x.a.capacity,0n)===p.load) &&
      leases.every(({feed,a})=>feed?.sourceObjectId===id && feed.type==='providerAgreement' && feed.power===a.capacity && a.capacity>0n) &&
      new Set(leases.map(x=>x.a.allocationId)).size===leases.length &&
      totalPower(outgoing)===station.load && totalPower(incoming)===station.raw &&
      new Set([...incoming,...outgoing].map(f=>f.id)).size===incoming.length+outgoing.length &&
      [...incoming,...outgoing].every(f=>f.power>0n && f.sourceObjectId!==f.destinationId &&
        (f.type!=='providerAgreement' || expiry.has(f.id)));
    const nextLoss=expiry.get(incoming[0]?.id);
    const end=leases[0]?.a.endBlock;
    const urgent=!!(nextLoss && end && nextLoss<end);
    return {id,station,offers,incoming,outgoing,leases,committed,ready,nextLoss,urgent};
  }).sort((a,b)=>Number(a.urgent?a.nextLoss:a.leases[0]?.a.endBlock ?? Infinity)-
                Number(b.urgent?b.nextLoss:b.leases[0]?.a.endBlock ?? Infinity));
}
export type ProviderStation=ReturnType<typeof providerStations>[number];

/** Keep a single reference height throughout. Expired listings awaiting
 * settlement must never be added to the station's observed headroom. */
export function previewStation(s:ProviderStation,height:bigint,loss?:string) {
  const sub=s.station, first=s.leases[0]?.a;
  if (!s.ready || !sub || height<=0n || (s.nextLoss!=null && s.nextLoss<=height) ||
      s.leases.some(({a})=>a.startBlock>height || a.endBlock<=height)) return;
  const input=s.incoming.find(f=>f.id===loss);
  if (loss && !input || !loss && !first) return;
  const remaining=sub.raw-(input?.power ?? 0n);
  const capacity=substationUsable(remaining);
  // The input needed to retain all existing routes, before any cuts.
  const backup=sub.load>capacity ? ceilDiv(sub.load*10n,9n)-remaining : 0n;
  // Expiry frees the full outgoing load. Losing a feed instead reduces raw
  // input before conversion. Shed whole allocations in keeper order.
  const cuts=input ? brownout(capacity,sub.load,s.outgoing).victims :
    s.leases.filter(x=>x.a.endBlock===first.endBlock).map(x=>x.feed!);
  const released=cuts.reduce((sum,f)=>sum+f.power,0n);
  const load=sub.load-released;
  const destinations=new Map<string,bigint>();
  for (const f of cuts) if (f.destinationId) destinations.set(f.destinationId,(destinations.get(f.destinationId)||0n)+f.power);
  return {input,cuts,released,backup,destinations,spare:capacity-load,share:connectionShare(capacity,load,sub.connections,sub.max)};
}

/** Only suggest idle power the active pilot already controls. A rental
 * ending before or alongside the threatened inlet cannot replace it. */
export function backupFeed(g:Pick<Galaxy,'agreements'|'allocs'>,owner:string,station:string,source:string,
  need:bigint,height:bigint,neededAt=height) {
  if (need<=0n) return;
  const leases=new Map(g.agreements.map(a=>[a.allocationId,a]));
  return g.allocs.filter(f=>{
    if (f.controller!==owner || f.destinationId || !f.sourceObjectId || f.sourceObjectId===station ||
        f.sourceObjectId===source || f.power<need) return false;
    const a=leases.get(f.id);
    return a ? a.startBlock<=height && a.endBlock>height && a.endBlock>neededAt && a.capacity===f.power : f.type!=='providerAgreement';
  }).sort((a,b)=>Number(a.power-b.power))[0];
}

/** First hop only. Deeper overloads depend on the rest of the grid settling. */
export function receivingShare(s:SubRow|undefined,removed:bigint) {
  if (!s || s.closing || !s.connections || removed>s.raw) return;
  return stationFlow(s,-removed)?.share;
}

export { settlementAt } from './rentalExit';
