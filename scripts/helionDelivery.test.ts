/** Test the delayed handoff to the signer, including the funding legs.
 * No browser, wallet or live account. Every HTTP read is an in-memory fixture. */
import assert from 'node:assert/strict';
import { matchesReview } from '../src/wallet/orderReview';
import type { TxJob } from '../src/wallet/queue';
import { eco, stationRow, type Galaxy, type ProviderRow } from '../src/ui/economy/data';
import { checkRent } from '../src/ui/economy/deliveryReview';
import type { EcoCtx } from '../src/ui/economy/kit';
import type { RawSubstation } from '../src/chain/lcd';
import { decOf } from '../src/game/economy';

const address='fixture', playerId='1-11';
const source={id:'4-7',owner:'1-4',name:'Supply'} as RawSubstation;
const home={id:'4-1',owner:playerId,name:'Home'} as RawSubstation;
const grid={capacity:'10000000',load:'0',connectionCapacity:'9000000',connectionCount:'1',connectionCapacityMaximum:'0'};
const player={id:playerId,substationId:home.id};
const provider={id:'10-1',owner:source.owner,substationId:source.id,rate:{amount:'2',denom:'ualpha'},rateCapacity:'250000',
  accessPolicy:'openMarket',capacityMinimum:'250000',capacityMaximum:'5000000',durationMinimum:'10',durationMaximum:'500000',
  consumerCancellationPenalty:'0.1', providerCancellationPenalty:'0'};
const offer={...provider,consumerPenalty:decOf('0.1'),providerPenalty:0n,shut:'',load:0n,creator:'1-4'} as ProviderRow;
const ctx={me:{address,playerId,player}} as EcoCtx;
eco.galaxy={subs:new Map([source,home].map(s=>[s.id,stationRow(s,grid)]))} as Galaxy;
let rights='16';
globalThis.fetch=async(url,opts)=>{
  assert.equal(opts?.method || 'GET','GET');
  const path=new URL(String(url)).pathname;
  if (path.endsWith('/provider/10-1')) return Response.json({Provider:provider});
  if (path.endsWith('/player/'+playerId)) return Response.json({Player:player});
  if (path.endsWith('/address/'+address)) return Response.json({address,playerId,permissions:rights});
  const sub=[source,home].find(s=>path.endsWith('/substation/'+s.id));
  if (sub) return Response.json({Substation:sub,gridAttributes:grid});
  throw Error('Unexpected read '+path);
};
const msgs=[{typeUrl:'/structs.structs.MsgPlayerSend',value:{from_address:'fixture',to_address:'vault',amount:[{denom:'ualpha',amount:'1'}]}},
  {typeUrl:'/structs.structs.MsgAgreementOpen',value:{providerId:provider.id,capacity:'1000000',duration:'100'}}];
const review=await checkRent(ctx,offer,msgs);
const job:TxJob=JSON.parse(JSON.stringify({msgs:msgs.map(m=>({...m,value:{...m.value,creator:address}})),
  signer:address,playerId,source:'you',account:0,review:{...review,operator:address}}));
assert.ok(await matchesReview(job));
const altered=structuredClone(job);
altered.msgs[0].value.to_address='unapproved';
assert.equal(await matchesReview(altered),false);
assert.equal(await matchesReview({...job,signer:'different'}),false);
rights='0';
await assert.rejects(matchesReview(job),/can pay/);
rights='16';
provider.rate.amount='3';
await assert.rejects(matchesReview(job),/Offer changed/);
provider.rate.amount='2';
grid.connectionCount='5';
await assert.rejects(matchesReview(job),/grid changed/);
console.log('Helion market · queued funding, signer, price, permissions and delivery checks passed');
