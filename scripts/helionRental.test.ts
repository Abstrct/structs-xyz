/** End a rental using a read-only fixture. The message has no minimum
 * refund, so expiry, terms and power loss are checked again at signing. */
import assert from 'node:assert/strict';
import type { RawSubstation } from '../src/chain/lcd';
import { matchesReview } from '../src/wallet/orderReview';
import type { TxJob } from '../src/wallet/queue';
import { agreementRow, providerRow, stationRow, type Mine } from '../src/ui/economy/data';
import { earlyReturn, exitRoute } from '../src/ui/economy/rentalExit';
import { reviewEnd } from '../src/ui/economy/deliveryReview';

const playerId='1-11', address='fixture';
const source={id:'4-2',owner:'1-2',name:'Source'} as RawSubstation;
const home={id:'4-1',owner:'1-9',name:'Home'} as RawSubstation;
const player={id:playerId,substationId:home.id};
const meter={capacity:'925000',load:'0',structsLoad:'625000'};
const receiving={capacity:'1000000',load:'0',connectionCapacity:'225000',connectionCount:'4',connectionCapacityMaximum:'0'};
const supply={...receiving,capacity:'10000000',load:'1000000',connectionCapacity:'2000000'};
const me={playerId,address,player,grid:{capacity:925000n,load:0n,structsLoad:625000n,connectionCapacity:225000n}} as Mine;
const seller={id:'10-2',owner:source.owner,creator:'',substationId:source.id,rate:{amount:'2',denom:'ualpha'},
  accessPolicy:'closedMarket',rateCapacity:'250000',capacityMinimum:'250000',capacityMaximum:'5000000',
  durationMinimum:'100',durationMaximum:'500000',consumerCancellationPenalty:'0.1',providerCancellationPenalty:'0.1',
  closing:false,reserveSetAside:false};
const lease={id:'11-1',owner:playerId,creator:'',providerId:seller.id,capacity:'1000000',startBlock:'4900000',
  endBlock:'5001000',allocationId:'6-1'};
const feed={id:lease.allocationId,sourceObjectId:source.id,destinationId:home.id,controller:playerId,
  creator:'',power:1000000n,type:'providerAgreement'};
const p=providerRow(seller,supply),a=agreementRow(lease);
const start=stationRow(source,supply),dest=stationRow(home,receiving);
const height=5_000_000n;
// A closed market still serves its customers. Only a supplier being
// retired owes compensation, even when the player initiates the exit.
assert.deepEqual(earlyReturn(p,a,height),{closing:false,unused:8000n,fee:800n,compensation:0n,refund:7200n});
assert.equal(earlyReturn(p,a,a.endBlock-2n)?.fee,2n,'round up on unused service');
const retiring=providerRow({...seller,closing:true},supply);
assert.deepEqual(earlyReturn(retiring,a,height),{closing:true,unused:8000n,fee:0n,compensation:80000n,refund:88000n});
assert.equal(earlyReturn(retiring,a,a.startBlock+2n)?.compensation,1n,'round down on earned revenue');
assert.equal(earlyReturn(p,a,a.endBlock),undefined);
assert.equal(earlyReturn(providerRow({...seller,consumerCancellationPenalty:''},supply),a,height),undefined);
assert.equal(earlyReturn(providerRow({...seller,reserveSetAside:true},supply),a,height),undefined);
assert.equal(exitRoute(playerId,a,p,feed,start,{...dest,load:100000n,share:200000n}),undefined,'cascading loss');
assert.equal(exitRoute(playerId,a,p,feed,start),undefined,'missing delivery station');
assert.equal(exitRoute(playerId,a,p,{...feed,power:1n},start,dest),undefined);
assert.equal(exitRoute('1-7',a,p,feed,start,dest),undefined);

let tip=Number(height), permissions='4', usable=meter.capacity,complete=true;
globalThis.fetch=async(url,opts)=>{
  assert.equal(opts?.method || 'GET','GET');
  const path=new URL(String(url)).pathname;
  if (path.endsWith('/fleet-depot/by-substation/'+home.id)) return Response.json(complete?{depots:[]}:{});
  if (path.endsWith('/substation/'+source.id)) return Response.json({Substation:source,gridAttributes:supply});
  if (path.endsWith('/substation/'+home.id)) return Response.json({Substation:home,gridAttributes:receiving});
  if (path.endsWith('/player/'+playerId)) return Response.json({Player:player,gridAttributes:meter});
  if (path.endsWith('/address/'+address)) return Response.json({playerId,address,permissions});
  if (path.endsWith('/provider/'+seller.id)) return Response.json({Provider:seller,gridAttributes:{load:'1000000'}});
  if (path.endsWith('/agreement/'+lease.id)) return Response.json({Agreement:lease});
  if (path.endsWith('/allocation/'+feed.id)) return Response.json({
    Allocation:{...feed,power:undefined},gridAttributes:{power:String(feed.power)}});
  if (path.endsWith('/blocks/latest')) return Response.json({block:{header:{height:String(tip)}}});
  if (path.endsWith('/owner/'+playerId+'/reactor-diversity')) return Response.json({
    infusionInventoryComplete:true,stored:{ownerId:playerId},storedCapacity:meter.capacity,usablePrimaryCapacity:usable});
  throw Error('Unexpected read '+path);
};
const msgs=[{typeUrl:'/structs.structs.MsgAgreementClose',value:{agreementId:a.id}}];
async function prepare() {
  const station=feed.destinationId ? dest : undefined;
  const terms=exitRoute(playerId,a,providerRow(seller,supply),feed,start,station)!;
  const review=await reviewEnd(me,msgs,a,start,station,terms,Number(height),Date.now());
  return JSON.parse(JSON.stringify({signer:address,playerId,review:{...review,operator:address},
    msgs:[{...msgs[0],value:{...msgs[0].value,creator:address}}]})) as TxJob;
}
const job=await prepare();
assert.ok(await matchesReview(job));
complete=false;
await assert.rejects(matchesReview(job),/Depot power changed/);
complete=true;
assert.equal(await matchesReview({...job,signer:'other'}),false);
assert.equal(await matchesReview({...job,msgs:[...job.msgs,...job.msgs]}),false);
const changed=structuredClone(job);
changed.msgs[0].value.agreementId='11-2';
assert.equal(await matchesReview(changed),false);
permissions='2064';
await assert.rejects(matchesReview(job),/permission to end/);
permissions='4';
feed.destinationId='';
await assert.rejects(matchesReview(job),/route changed/);
assert.ok(await matchesReview(await prepare()),'an idle feed can be returned');
feed.destinationId=home.id;
receiving.connectionCount='5';
await assert.rejects(matchesReview(job),/grid changed/);
receiving.connectionCount='4';
meter.structsLoad='700000';
await assert.rejects(matchesReview(job),/power changed/);
meter.structsLoad='625000';
usable='500000';
await assert.rejects(matchesReview(job),/power changed/);
usable=meter.capacity;
seller.closing=true;
await assert.rejects(matchesReview(job),/Rental or route changed/);
assert.ok(await matchesReview(await prepare()));
seller.closing=false;
seller.consumerCancellationPenalty='0.22';
await assert.rejects(matchesReview(job),/Rental or route changed/);
seller.consumerCancellationPenalty='0.1';
lease.endBlock='5002000';
await assert.rejects(matchesReview(job),/Rental or route changed/);
lease.endBlock='5001000';
tip+=1;
assert.ok(await matchesReview(job),'one normal block of service may elapse');
tip+=20;
await assert.rejects(matchesReview(job),/expired/);
console.log('Rental return · consent, payer, compensation, authority, feed, share, draw and stale terms passed.');
