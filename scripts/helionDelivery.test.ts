/** Test the delayed handoff to the signer, including the funding legs.
 * No browser, wallet or live account. Every HTTP read is an in-memory fixture. */
import assert from 'node:assert/strict';
import { matchesReview, reviewActor } from '../src/wallet/orderReview';
import { txq, type TxJob } from '../src/wallet/queue';
import { eco, stationRow, type Galaxy, type ProviderRow } from '../src/ui/economy/data';
import { checkRent, depotLoss, recheckRoutes, reviewRoute, routeHeld } from '../src/ui/economy/deliveryReview';
import { reviewedActors } from '../src/ui/economy/actors';
import type { EcoCtx } from '../src/ui/economy/kit';
import type { RawSubstation } from '../src/chain/lcd';
import { decOf, stationFlow } from '../src/game/economy';
import { nextPilot, rentalSize } from '../src/ui/economy/crewShare';

// A wallet change during group review invalidates every move. The player
// can deliberately select an alternate account without making it primary.
{
  const first={account:0,address:'home',playerId:'1-1'};
  const other={account:3,address:'spare',playerId:'1-4'};
  const keys=[{...first,index:0},{...other,index:3}];
  const group=reviewedActors([{as:first},{as:other}]);
  assert.ok(group.matches(keys));
  assert.ok(reviewedActors([{as:other}]).matches(keys));
  for (const change of [{address:'new'},{index:4},{playerId:'1-5'}])
    assert.equal(group.matches([keys[0],{...keys[1],...change}]),false);
  other.address='new';
  assert.equal(group.jobs[1].as.address,'spare');
  assert.equal(group.matches(keys.slice(0,1)),false);
}

// A station loses 10% before sharing. A fifth pilot changes a comfortable
// margin into a shortfall, even though the original feed is still live.
{
  const base={raw:0n,connections:4n,max:0n,load:0n,share:0n};
  const quote=(joining:boolean)=>rentalSize(base,-200_000n,250_000n,250_000n,joining);
  assert.equal(quote(false),1_000_000n);
  assert.equal(quote(true),1_250_000n);
  assert.deepEqual(nextPilot(base,-200_000n,quote(false)!),{share:180_000n,margin:-20_000n});
  assert.deepEqual(nextPilot(base,-200_000n,quote(true)!),{share:225_000n,margin:25_000n});
  const shared={...base,raw:1_000_000n,share:225_000n};
  assert.equal(rentalSize(shared,25_000n,250_000n,250_000n,true),250_000n);
  assert.equal(rentalSize(shared,25_000n,250_000n,250_000n),null);
  assert.equal(rentalSize({...base,max:199_999n},-200_000n,1n,1n,true),null);
  assert.equal(nextPilot({...shared,incomplete:true},25_000n),undefined);
  assert.equal(nextPilot({...shared,share:224_999n},25_000n),undefined);
}

const address='fixture', playerId='1-11';
const source={id:'4-7',owner:'1-4',name:'Supply'} as RawSubstation;
const home={id:'4-1',owner:playerId,name:'Home'} as RawSubstation;
const grid={capacity:'10000000',load:'0',connectionCapacity:'9000000',connectionCount:'1',connectionCapacityMaximum:'0'};
const player={id:playerId,substationId:home.id};
const meter={capacity:'0',load:'0',structsLoad:'625000'};
const provider={id:'10-1',owner:source.owner,substationId:source.id,rate:{amount:'2',denom:'ualpha'},rateCapacity:'250000',
  accessPolicy:'openMarket',capacityMinimum:'250000',capacityMaximum:'5000000',durationMinimum:'10',durationMaximum:'500000',
  consumerCancellationPenalty:'0.1', providerCancellationPenalty:'0'};
const offer={...provider,consumerPenalty:decOf('0.1'),providerPenalty:0n,shut:'',load:0n,creator:'1-4'} as ProviderRow;
const ctx={me:{address,playerId,player}} as EcoCtx;
eco.galaxy={subs:new Map([source,home].map(s=>[s.id,stationRow(s,grid)]))} as Galaxy;
let rights='16';
const feed={id:'6-1',controller:playerId,sourceObjectId:source.id,destinationId:'',power:1000000n,type:'providerAgreement',creator:playerId};
let to=home.id, power=String(feed.power);
let stock=0, depotReads=0, next='';
globalThis.fetch=async(url,opts)=>{
  assert.equal(opts?.method || 'GET','GET');
  const path=new URL(String(url)).pathname;
  if (path.endsWith('/fleet-depot/by-substation/'+source.id)) {
    depotReads++;
    assert.equal(new URL(String(url)).searchParams.get('pagination.limit'),'32');
    const qty=String(stock);
    return Response.json({pagination:{next_key:next},depots:!stock?[]:[{
      guildId:'0-2',denom:'uguild.0-2',vaultAddress:'structs1fixture',supply:grid.connectionCapacity,
      draw:String(stock*400000),height:'120',depot:{id:'12-2',substationId:source.id,
        listings:[{typeId:'3',stock:qty,ask:'10',bid:'1',maximum:qty}]},
      fills:[{typeId:'3',bidQuantity:'0',askQuantity:qty}],
    }]});
  }
  if (path.endsWith('/provider/10-1')) return Response.json({Provider:provider});
  if (path.endsWith('/player/'+playerId)) return Response.json({Player:player,gridAttributes:meter});
  if (path.endsWith('/address/'+address)) return Response.json({address,playerId,permissions:rights});
  if (path.endsWith('/allocation/'+feed.id)) return Response.json({Allocation:{...feed,power,destinationId:to},gridAttributes:{power}});
  const sub=[source,home].find(s=>path.endsWith('/substation/'+s.id));
  if (sub) return Response.json({Substation:sub,gridAttributes:grid});
  throw Error('Unexpected read '+path);
};
const msgs=[{typeUrl:'/structs.structs.MsgPlayerSend',value:{from_address:'fixture',to_address:'vault',amount:[{denom:'ualpha',amount:'1'}]}},
  {typeUrl:'/structs.structs.MsgAgreementOpen',value:{providerId:provider.id,capacity:'1000000',duration:'100'}}];
const quoted=eco.galaxy.subs;
const rent=(yards?:string,me=ctx.me!)=>checkRent(me,offer,msgs,quoted.get(source.id),quoted.get(home.id),yards);
const review=await rent();
const job:TxJob=JSON.parse(JSON.stringify({msgs:msgs.map(m=>({...m,value:{...m.value,creator:address}})),
  signer:address,playerId,source:'you',account:0,review:{...review,operator:address}}));
assert.ok(await matchesReview(job));
// A third party joins while the quote is open. Both the directory
// and individual station now agree on the new, smaller share.
{
  const original=eco.galaxy;
  grid.connectionCount='3';grid.connectionCapacity='3000000';
  eco.galaxy={...original,subs:new Map([source,home].map(s=>[s.id,stationRow(s,grid)]))};
  await assert.rejects(rent(),/grid changed/);
  grid.connectionCount='1';grid.connectionCapacity='9000000';
  eco.galaxy=original;
}
// Billing and supplier draw start before the renter routes the feed.
// Stock can change while the quote or a queued order is open.
{
  const station=stationRow(source,grid);
  stock=22;
  await assert.rejects(rent(),/Depot power changed/);
  await assert.rejects(matchesReview(job),/Depot power changed/);
  const loss=await depotLoss(station,0n,1000000n);
  assert.match(loss!.text,/800 W short/);
  const warning=await rent(loss!.stamp);
  const warned={...job,review:{...warning,operator:address}};
  assert.ok(await matchesReview(warned));
  stock=21;
  await assert.rejects(matchesReview(warned),/Depot power changed/);
  stock=20;
  assert.ok(await matchesReview(job),'still enough power for the stored ships');
  next='more';
  await assert.rejects(matchesReview(job),/Depot power changed/);
  const reads=depotReads;
  assert.equal(await depotLoss({...station,connections:0n},0n,1000000n),undefined);
  assert.equal(await depotLoss({...station,connections:0n},-1000000n),undefined);
  assert.equal(depotReads,reads,'skip the depot query at an empty station');
  next='';stock=0;
}
const powered=Object.assign({},ctx,{me:{...ctx.me!,powerVerified:true,
  grid:{capacity:0n,connectionCapacity:9000000n,structsLoad:625000n,load:0n}}});
const priced=await rent(undefined,powered.me!);
assert.ok(priced.grid);
meter.structsLoad='675000';
await assert.rejects(matchesReview({...job,review:{...priced,operator:address}}),/power changed/);
meter.structsLoad='625000';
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
// A directory that still lists a free feed must not revive a rejected
// connection. A verified route AND the right key are required.
grid.connectionCount='1';
const connect=[{typeUrl:'/structs.structs.MsgSubstationAllocationConnect',value:{allocationId:feed.id,destinationId:home.id}}];
const draft='open:cn:'+feed.id;
let repaints=0;
Object.assign(ctx,{bridge:{},drafts:new Map([[draft,'1']]),repaint:()=>{repaints++;}});
const me=ctx.me!;
assert.equal(routeHeld(me,feed),false);
await assert.rejects(reviewRoute(ctx,feed,connect,stationRow(home,grid)),/Feed changed/);
assert.equal(ctx.drafts.has(draft),false);
assert.equal(repaints,1);
assert.ok(routeHeld(me,feed));
assert.equal(routeHeld({...me,playerId:'1-9'},feed),false);
await recheckRoutes(me,[feed]);
assert.ok(routeHeld(me,feed));
to='';
await recheckRoutes(me,[feed]);
assert.ok(routeHeld(me,feed));
rights='2064';
power='999999';
await recheckRoutes(me,[feed]);
assert.ok(routeHeld(me,feed));
power=String(feed.power);
// Reject a second review while the first recheck is still reading
// authority. The older successful read cannot clear a newer refusal.
const realRead=globalThis.fetch;
let proceed!:()=>void;
const gate=new Promise<void>(r=>{proceed=r;});
let started!:()=>void;
const waiting=new Promise<void>(r=>{started=r;});
globalThis.fetch=async(url,opts)=>{
  if (new URL(String(url)).pathname.endsWith('/address/'+address)) {
    started(); await gate;
  }
  return realRead(url,opts);
};
const earlier=recheckRoutes(me,[feed]);
await waiting;
to=source.id;
await assert.rejects(reviewRoute(ctx,feed,connect,stationRow(home,grid)),/Feed changed/);
proceed();
await earlier;
assert.ok(routeHeld(me,feed));
globalThis.fetch=realRead;
to='';
await recheckRoutes(me,[feed]);
assert.equal(routeHeld(me,feed),false);
const connection=await reviewRoute(ctx,feed,connect,stationRow(home,grid));
txq.paused=true;
txq.jobs=[{...job,review:{...connection,operator:address},msgs:connect,status:'pending'}];
assert.ok(routeHeld(me,feed));
txq.jobs=[];
console.log('Helion market · queued funding, signer, price, permissions and delivery checks passed');

// A power request can name another guildmate's world in chat. Neither the
// destination nor the load ever comes from the chat message. Simulate an
// actual remote station, a paused signer and the caller's changing rig.
{
  const {supplyCheck,chooseFeed}=await import('../src/ui/economy/crewPower');
  const now=Date.now(),guild='0-30',owner='1-9',world='2-6',rig='5-22';
  const call={id:'$crew',sender:'@1-9:crew.invalid',body:'Power needed',world,rig,day:'22',
    need:'Power needed' as const,until:now+120000,closed:false,thanked:false,replies:[]};
  const scope={call,owner,guild,playerId,address,home:home.id,account:0};
  const station={id:'4-8',owner:'1-5',name:'Harbor',deletion_pending:false};
  const destination={capacity:'2000000',load:'0',connectionCount:'4',connectionCapacity:'450000',connectionCapacityMaximum:'0'};
  const colony={id:owner,name:'Nova',planetId:world,guildId:guild,substationId:station.id};
  const planet={id:world,owner,status:'active',land:[rig],water:[],locationListStart:'',locationListCount:'0'};
  const day={height:'111',day:'22',deadline:String(Math.floor(now/1000)+1800)};
  const step={playerId:owner,structId:rig,planetId:world,kind:1,progress:0,required:3,attempt:'1',nextStep:1,job:null as {day:string;step:number;startHeight:string}|null,
    solvedToday:false,underRaid:false,online:false,activationBlocker:'',hasOre:true};
  const rigGrid={capacity:'200000',load:'0',structsLoad:'300000'};
  const portfolio={infusionInventoryComplete:true,stored:{ownerId:owner},storedCapacity:'200000',usablePrimaryCapacity:'150000'};
  const powerKey={address,playerId,permissions:'2048'};
  const existing={id:'11-8',providerId:provider.id,owner,capacity:'1000000',startBlock:'100',endBlock:'10000',
    allocationId:feed.id};
  const service={...provider,closing:false};
  const idle={...feed,power:undefined};
  const feedMeter={power:'1000000'};
  const sourceMeter={...grid,connectionCapacity:'8000000',load:'1000000'};
  const pilot={...player,guildId:guild,name:'Vela'};
  const readings:Record<string,unknown>={
    ['player/'+owner]:{Player:colony,gridAttributes:rigGrid},
    ['player/'+playerId]:{Player:pilot},
    ['planet/'+world]:{Planet:planet},
    ['production/struct/'+rig]:{window:day,production:step},
    ['production/player/'+owner]:{window:day,mine:step},
    ['owner/'+owner+'/reactor-diversity']:portfolio,
    ['address/'+address]:powerKey,
    ['substation/'+station.id]:{Substation:station,gridAttributes:destination},
    ['substation/'+source.id]:{Substation:source,gridAttributes:sourceMeter},
    allocation:{Allocation:[idle,{...idle,id:'6-3',controller:owner},{...idle,id:'6-9',destinationId:source.id}]},
    ['allocation/'+idle.id]:{Allocation:idle,gridAttributes:feedMeter},
    agreement:{Agreement:[existing]},['agreement/'+existing.id]:{Agreement:existing},
    ['provider/'+service.id]:{Provider:service,gridAttributes:{load:'1000000'}},
  };
  let open=true;
  globalThis.fetch=async(url,opts)=>{
    assert.equal(opts?.method || 'GET','GET');
    const path=new URL(String(url)).pathname;
    if (path.endsWith('/blocks/latest')) return Response.json({block:{header:{height:'111',time:new Date().toISOString()}}});
    const body=readings[path.slice('/structs/'.length)];
    if (!body) throw Error('Unknown fixture '+path);
    return Response.json(body);
  };
  const read=()=>supplyCheck(scope);
  portfolio.usablePrimaryCapacity='200001';
  await assert.rejects(read,/Supply unavailable/,'A crew offer cannot promise more than the full stored supply');
  portfolio.usablePrimaryCapacity='150000';
  rigGrid.structsLoad='18446744073709551615';
  await assert.rejects(read,/Missing power reading/,'A failed load projection cannot price a rescue');
  rigGrid.structsLoad='300000';
  const initial=await read();
  assert.equal(initial.n.margin,-200000n,'Use primary capacity after diversity, plus one share less current load and off rig');
  assert.equal(initial.n.needed,888889n);
  assert.equal(initial.routes?.choices.length,0,'A rental belongs to its consumer');
  existing.owner=playerId;
  service.closing=true;
  assert.equal((await read()).routes?.choices.length,0,'Supplier retiring');
  service.closing=false;
  powerKey.permissions='16';
  assert.equal((await read()).routes?.choices.length,0,'Spend permission cannot route');
  powerKey.permissions='2048';
  destination.connectionCapacityMaximum='450000';
  const capped=await read();
  assert.equal(capped.n.needed,null);
  assert.equal(capped.routes?.choices.length,0,'Cap prevents any improvement');
  destination.connectionCapacityMaximum='0';
  step.hasOre=false;
  assert.equal((await read()).routes?.choices.length,0,'Power alone cannot restore an empty rig');
  step.hasOre=true;
  const checked=await read();
  const opt=checked.routes!.choices[0];
  assert.equal(checked.routes!.choices.length,1);
  assert.deepEqual(opt.forecast,{share:675000n,margin:25000n});
  const decision=()=>chooseFeed(scope,checked,opt,()=>open);
  await assert.rejects(chooseFeed(scope,{...checked,at:now-50000},opt,()=>true));
  const prepared=await decision();
  const ticket:TxJob=JSON.parse(JSON.stringify({...job,...prepared,msgs:prepared.msgs.map(m=>({...m,value:{...m.value,creator:address}}))}));
  assert.equal(ticket.msgs.length,1);
  assert.deepEqual(ticket.msgs[0].value,{creator:address,allocationId:idle.id,destinationId:station.id});
  assert.doesNotMatch(JSON.stringify(ticket),/crew.invalid|\$crew/);
  const allowed=()=>matchesReview(ticket).catch(()=>false);
  assert.equal(await allowed(),true);
  open=false;
  assert.equal(await allowed(),false,'Room, session or selected call changed');
  open=true;
  for (const [object,key,value] of [
    [colony,'planetId','2-88'],[colony,'guildId','0-9'],[colony,'substationId',home.id],[call,'closed',true],
    [day,'day','23'],[step,'online',true],[step,'playerId','1-8'],[rigGrid,'structsLoad','301000'],
    [planet,'land',[]],[planet,'locationListStart','9-6'],[step,'submissionBlocker','no_ore'],
    [portfolio,'infusionInventoryComplete',false],[portfolio,'usablePrimaryCapacity','199000'],
    [powerKey,'permissions','16'],[station,'deletion_pending',true],[destination,'connectionCount','5'],
    [idle,'destinationId',home.id],[idle,'controller','1-9'],[existing,'endBlock','112'],
    [service.rate,'amount','7'],[service,'closing',true],
  ] as [object,string,unknown][]) {
    const previous=Reflect.get(object,key);
    Reflect.set(object,key,value);
    assert.equal(await allowed(),false,key+' changed while waiting for the signer');
    Reflect.set(object,key,previous);
  }
  assert.equal(await allowed(),true);
  // A supply pilot selected in the helper report can be distinct from
  // both the active commander and the operator of the waiting machine.
  {
    const primary={playerId:'1-1',address:'captain',label:'Sky',index:0,createdAt:now};
    const supplier={address,playerId,label:pilot.name,index:2,createdAt:now};
    const shift={world,rig,day:day.day,until:Number(day.deadline)*1000,attempt:step.attempt,station:station.id};
    const route={operator:primary.address,pilot:pilot.name,auto:false,shift,owner,guild,playerId,address,home:home.id,account:supplier.index};
    let selected=true;
    const quote=await supplyCheck(route);
    assert.deepEqual(quote.routes?.choices.map(c=>c.forecast),[opt.forecast]);
    const order=await chooseFeed(route,quote,quote.routes!.choices[0],()=>selected);
    assert.deepEqual(order.msgs,[{typeUrl:'/structs.structs.MsgSubstationAllocationConnect',
      value:{allocationId:idle.id,destinationId:station.id}}]);
    const delivery:TxJob={...ticket,account:supplier.index,review:order.review};
    assert.equal(reviewActor(delivery,supplier,primary,primary),true);
    assert.equal(reviewActor(delivery,supplier,supplier,primary),false,'Commander changed');
    assert.equal(reviewActor(delivery,primary,primary,primary),false,'Commander cannot sign on behalf of a supplier');
    assert.equal(reviewActor({...delivery,source:'replicant'},supplier,primary,primary),false,'Always a manual decision');
    const approved=()=>matchesReview(delivery).catch(()=>false);
    assert.equal(await approved(),true);
    for (const [object,key,value] of [
      [order.review,'operator',supplier.address],[pilot,'name','Another pilot'],[pilot,'guildId','0-1'],
      [step,'attempt','2'],[day,'deadline',String(Number(day.deadline)+1)],[day,'day','23'],
      [rigGrid,'structsLoad','301000'],[powerKey,'permissions','0'],[colony,'substationId',source.id],
    ] as [object,string,unknown][]) {
      const before=Reflect.get(object,key);
      Reflect.set(object,key,value);
      assert.equal(await approved(),false,key+' changed before the helper could sign');
      Reflect.set(object,key,before);
    }
    assert.equal(await approved(),true);
    selected=false;
    assert.equal(await approved(),false,'Changing the selected pilot cancels the review');
    await assert.rejects(supplyCheck({...route,shift:{...shift,attempt:'7'}}),/Shift changed/);
    await assert.rejects(supplyCheck({...route,owner:playerId}),/Check incoming/);
  }
  idle.destinationId=station.id;
  destination.capacity='3000000';
  destination.connectionCapacity='675000';
  const arrived=await read();
  assert.equal(arrived.routes?.connected.length,1);
  assert.equal(arrived.routes?.choices.length,0);
  assert.equal(arrived.n.margin,25000n);
  assert.match(arrived.n.rig!.text,/No credit yet/);

  // Nova checks the exact same delivery without access to Vela's wallet,
  // a lobby-name lookup, a private message or a sweep of all allocations.
  const {receivedPower}=await import('../src/ui/economy/crewReceipt');
  const incoming={...scope,call:{...call,openedAt:now-5000},playerId:owner,home:station.id,address:'caller'};
  const message={'@type':'/structs.structs.MsgSubstationAllocationConnect',creator:address,allocationId:idle.id,destinationId:station.id};
  const tx={body:{messages:[message]}};
  const receipt={code:0,height:'111',txhash:'A'.repeat(64),timestamp:new Date(now).toISOString(),tx};
  const history={tx_responses:[receipt]};
  const mock=globalThis.fetch,requests:string[]=[];
  let duringRead:(()=>void)|undefined,onRecheck:(()=>void)|undefined,unavailable=false;
  const readsOf=(path:string)=>requests.filter(x=>x==='/structs/'+path).length;
  globalThis.fetch=async(input,opts)=>{
    const url=new URL(String(input));
    requests.push(url.pathname);
    if (url.pathname==='/cosmos/tx/v1beta1/txs') {
      assert.equal(opts?.method || 'GET','GET');
      assert.equal(url.searchParams.get('query'),"message.action='/structs.structs.MsgSubstationAllocationConnect'");
      assert.equal(url.searchParams.get('order_by'),'ORDER_BY_DESC');
      assert.equal(url.searchParams.get('limit'),'16');
      if (unavailable) return new Response('',{status:503});
      return Response.json(history);
    }
    if (url.pathname.endsWith('/address/'+address)) duringRead?.();
    if (onRecheck && url.pathname.endsWith('/substation/'+station.id) && readsOf('substation/'+station.id)===2) onRecheck();
    return mock(input,opts);
  };
  const receive=()=>receivedPower(incoming,()=>open);
  await assert.rejects(supplyCheck(incoming));
  await assert.rejects(chooseFeed(incoming,checked,opt,()=>true));
  await assert.rejects(receivedPower(scope,()=>true));
  assert.equal(requests.length,0);
  const sent=await receive();
  assert.equal(sent.partial,false);
  assert.equal(readsOf('allocation/'+idle.id),2,'Check the allocation once more after checking the station');
  assert.deepEqual(sent.deliveries,[{name:'Vela',power:1000000n,id:idle.id,controller:playerId}]);
  assert.equal(sent.routes,null);
  assert.equal(sent.n.margin,arrived.n.margin);
  assert.equal(sent.n.margin+stationFlow(sent.n.target,-sent.deliveries[0].power)!.change,-200000n);
  assert.match(sent.n.rig!.text,/No credit yet/);
  destination.connectionCount='5';destination.connectionCapacity='540000';
  const shared=await receive();
  assert.deepEqual(shared.deliveries,sent.deliveries);
  assert.equal(shared.n.margin,-110000n,'Another pilot diluted the share while the feed stayed connected');
  destination.connectionCount='4';destination.connectionCapacity='675000';
  pilot.name=pilot.id;
  assert.equal((await receive()).deliveries[0].name,'A guildmate');
  pilot.name='Vela';
  for (const [object,key,value] of [
    [receipt,'code',5],[receipt,'txhash','bad'],[receipt,'height','0'],[receipt,'timestamp',new Date(now-10000).toISOString()],
    [tx.body,'messages',[message,message]],[message,'@type','other'],[message,'destinationId',home.id],
    [message,'creator','wrong'],[message,'allocationId','6-22'],[powerKey,'playerId',owner],
    [pilot,'guildId','0-44'],[idle,'controller',owner],[idle,'destinationId',source.id],
    [idle,'sourceObjectId',station.id],[incoming.call,'openedAt',undefined],
  ] as [object,string,unknown][]) {
    const previous=Reflect.get(object,key);
    Reflect.set(object,key,value);
    assert.deepEqual((await receive()).deliveries,[],key+' cannot identify a supplier');
    Reflect.set(object,key,previous);
  }
  unavailable=true;
  const anonymous=await receive();
  assert.deepEqual(anonymous.deliveries,[]);
  assert.equal(anonymous.n.margin,25000n,'The station can be read independently of history');
  unavailable=false;
  history.tx_responses=Array(17).fill({...receipt,code:1});
  history.tx_responses[16]=receipt;
  const truncated=await receive();
  assert.deepEqual(truncated.deliveries,[],'Never read beyond the first page');
  assert.ok(truncated.partial);
  const diverted=(n:string)=>{
    const id='6-'+n;
    readings['allocation/'+id]={Allocation:{...idle,id,destinationId:source.id},gridAttributes:feedMeter};
    return {...receipt,txhash:n.repeat(64),tx:{body:{messages:[{...message,allocationId:id}]}}};
  };
  history.tx_responses=[diverted('7'),diverted('8'),receipt];
  const start=requests.length;
  const partial=await receive();
  assert.ok(partial.partial,'Two stale connections can obscure an older active one');
  assert.deepEqual(partial.deliveries,[]);
  assert.deepEqual(requests.slice(start).filter(x=>x.includes('/allocation/')).sort(),
    ['/structs/allocation/6-7','/structs/allocation/6-8'],'Check only two candidates, never recheck uncredited feeds');
  history.tx_responses=[receipt,receipt];
  assert.deepEqual((await receive()).deliveries,sent.deliveries,'Repeating a route cannot duplicate its effect');
  duringRead=()=>{open=false;};
  await assert.rejects(receive(),/changed/);
  open=true;
  duringRead=()=>{destination.connectionCount='5';destination.connectionCapacity='540000';};
  await assert.rejects(receive(),/changed/);
  destination.connectionCount='4';destination.connectionCapacity='675000';
  assert.ok(!requests.some(path=>/\/(agreement|allocation|player)$/.test(path)));
  await assert.rejects(read(),/changed/,'A helper cannot combine a live feed with an older station reading');
  destination.connectionCount='4';destination.connectionCapacity='675000';
  duringRead=undefined;

  // A second source replaces Vela's power while the station is being
  // checked. Every aggregate stays identical for both pilots.
  for (const check of [receive,()=>supplyCheck(scope,()=>open)]) {
    for (const [object,key,value] of [
      [idle,'destinationId',source.id],[idle,'sourceObjectId',home.id],[idle,'type','dynamic'],
      [idle,'controller',owner],[feedMeter,'power','900000'],
    ] as [object,string,string][]) {
      requests.length=0;
      const previous=Reflect.get(object,key);
      onRecheck=()=>{Reflect.set(object,key,value);};
      await assert.rejects(check(),/Feed changed/,key+' changed without a different station share');
      assert.equal(readsOf('allocation/'+idle.id),2);
      Reflect.set(object,key,previous);
    }
    requests.length=0;
    onRecheck=()=>{open=false;};
    await assert.rejects(check(),/Call changed/);
    assert.equal(readsOf('allocation/'+idle.id),1,'Skip further feed checks after leaving the call');
    open=true;
  }
  globalThis.fetch=mock;

  step.online=true;rigGrid.structsLoad='800000';
  const online=await read();
  assert.equal(online.n.margin,25000n,'Do not book the running rig a second time');
  assert.match(online.n.rig!.text,/Switched on · checking shift/);
  step.job={day:day.day,step:2,startHeight:'109'};
  step.activationBlocker='active';
  assert.doesNotMatch((await read()).n.rig!.text,/Working/,'Wrong job for this step');
  step.job.step=1;
  const {readCrewStep}=await import('../src/game/helionCrewReport');
  const standalone=await readCrewStep(call,owner,guild,()=>now);
  assert.match(standalone!.text,/Shift started · power unverified/,'A rig check alone cannot confirm the grid');
  const working=await read();
  assert.match(working.n.rig!.text,/Working · awaiting credit/);
  // The stored balance and feed did not change. A new reactor mix alone
  // can end the shift, even while a guildmate is looking at the call.
  const {crewPower}=await import('../src/screens/helionCrewPower');
  const panel=crewPower(scope,()=>open?call:undefined,()=>{},{start:async()=>assert.fail('Unexpected order'),go:()=>assert.fail('Unexpected route')});
  const diversify=(ownerId:string)=>panel.changed({height:112,time:now,hash:'',events:[{type:'EventOwnerReactorDiversity',data:{ownerId}}]});
  await panel.refresh();
  assert.match(panel.rig()!.text,/Working/);
  diversify('1-99');
  assert.match(panel.rig()!.text,/Working/);
  portfolio.usablePrimaryCapacity='100000';
  diversify(owner);
  assert.equal(panel.rig(),undefined);
  await panel.refresh();
  assert.match(panel.rig()!.text,/Power short/);
  portfolio.usablePrimaryCapacity='150000';
  destination.connectionCount='5';destination.connectionCapacity='540000';
  const short=await read();
  assert.match(short.n.rig!.text,/Power short · shift on hold/);
  assert.doesNotMatch((await readCrewStep(call,owner,guild,()=>now))!.text,/Working/);
  assert.equal(short.routes?.connected[0]?.id,idle.id,'The original feed is still here');
  destination.connectionCount='4';destination.connectionCapacity='675000';
  step.activationBlocker='solved_today';step.job=null;
  step.solvedToday=true;step.online=false;step.progress=1;rigGrid.structsLoad='300000';
  assert.match((await read()).n.rig!.text,/1\/3 · Step credited/);
  console.log('Helion power call · remote demand, stale signer, verified handoff, diluted share, rig and credit passed');
}
