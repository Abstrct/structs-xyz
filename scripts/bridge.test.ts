/** Offline live-bridge decisions. The mock account has no key and cannot sign. */
import assert from 'node:assert/strict';
import { lcd, type OwnerDiversity, type PlayerFull, type ProductionView } from '../src/chain/lcd';
import { live } from '../src/chain/live';
import type { FeedItem } from '../src/chain/store';
import { typeOf } from '../src/data/catalogue';
import { BridgeLog, controls, currentReading, leadStory, orderLabel, orderStatus, readyStep, type Priority } from '../src/game/bridge';
import { empire, type OwnedStruct, type PlayerState } from '../src/game/empire';
import { gridHealth } from '../src/game/economy';
import { powered, readPower } from '../src/game/gridPower';
import { rigCaption } from '../src/game/helionLife';
import { rigRun } from '../src/game/landfall';
import { powerChoice } from '../src/game/replicantPlan';
import { taskLabel, workLabel } from '../src/game/taskLabel';
import type { PowTask } from '../src/pow/pow';
import type { VoyageBeat } from '../src/game/voyage';
import type { VoyageNetwork, VoyageSignal } from '../src/game/voyageNetwork';
import { txq, type TxJob } from '../src/wallet/queue';
import { matchesReview } from '../src/wallet/orderReview';
import { wallet } from '../src/wallet/wallet';

globalThis.fetch=async()=>{ throw Error('Unexpected network access'); };
const beat=(id:string,priority:number)=>({id,priority} as VoyageBeat);
const guild={id:'crew',urgent:false} as VoyageSignal;
const contact={id:'nearby',urgent:true} as VoyageSignal;
const net:VoyageNetwork={guild:'Guild',memberCount:2,crew:[guild],nearby:[contact]};
const work=beat('mine',68), fleet=beat('fleet',26);
for (const specialist of ['power','replicants'] as const) {
  const station=beat(specialist,1);
  assert.equal(leadStory([work,fleet,station],net,specialist),station);
}
for (const critical of [beat('orbit',90),beat('power',99),beat('landing',70),beat('sync',40),beat('orders',88)]) {
  for (const goal of ['auto','colony','guild','fleet','replicants','power'] as Priority[]) {
    assert.equal(leadStory([critical,fleet],net,goal),critical,critical.id+' takes precedence over '+goal);
  }
}
const quiet=beat('arrival',58);
assert.equal(leadStory([work,fleet],net,'auto'),work);
assert.equal(leadStory([work,fleet],net,'fleet'),fleet);
assert.equal(leadStory([work,fleet],net,'guild'),guild);
const shot={id:'shot:test',urgent:true} as VoyageSignal;
const haul={id:'theft:test',settled:true,urgent:false} as VoyageSignal;
assert.equal(leadStory([work],{...net,nearby:[haul]},'auto'),haul);
assert.equal(leadStory([work],{...net,nearby:[haul,shot]},'auto'),shot);
assert.equal(leadStory([work],{...net,nearby:[{...haul,settled:false}]},'auto'),work);
assert.equal(leadStory([work,fleet],{...net,nearby:[shot]},'guild'),shot);
assert.equal(leadStory([beat('fleet',77),work],net,'colony'),work);
assert.equal(leadStory([quiet,fleet],net,'auto'),contact,'nearby danger interrupts a quiet shift');
contact.urgent=false;
assert.equal(leadStory([quiet,fleet],net,'auto'),quiet,'a routine contact is not a crisis');
assert.equal(leadStory([work],{...net,crew:[]},'guild'),work);

const now=Date.now(), playerId='1-6', planetId='2-21', id='5-14', away='2-40';
const account={index:0,playerId,address:'test'};
const rig={id,typeId:14,type:typeOf(14),locationId:planetId,built:true,online:false,destroyed:false,materialized:true} as OwnedStruct;
const step={structId:id,kind:1,playerId,planetId,required:3,progress:2,attempt:'1',nextStep:3,hasOre:true,
  underRaid:false,activationBlocker:'',submissionBlocker:'inactive',online:false,solvedToday:false,job:null} as ProductionView;
const p={
  playerId,planetId,account:0,address:account.address,online:true,capacity:1_000_000n,connectionCapacity:0n,
  load:0n,structsLoad:50_000n,lastAction:96,readHeight:100,readAt:now,ore:6,
  fleet:{locationId:away},planet:{Planet:{id:planetId,owner:playerId,status:'active',locationListCount:'0',locationListStart:''},
    gridAttributes:{ore:'3'}},
  structs:new Map([[id,rig]]),steps:new Map([[id,step]]),
  day:{day:'48',deadline:String(Math.floor(now/1000)+1000),rules:{mineSteps:3,refineSteps:6}},
} as unknown as PlayerState;

const mem=new Map<string,string>();
let unavailable=false;
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(key:string)=>{if(unavailable)throw Error('storage unavailable'); return mem.get(key) || null;},
  setItem:(key:string,data:string)=>{if(unavailable)throw Error('quota'); mem.set(key,data);},
}});
const log=new BridgeLog(playerId);
log.note(p,[]);
assert.equal(mem.size,0);
log.save('guild');
for (let i=0;i<35;i++) log.note(p,['Reading '+i,'Changed']);
const saved=new BridgeLog(playerId);
assert.equal(saved.priority,'guild');
assert.equal(saved.entries(p,[],[]).length,32);
assert.equal(saved.entries(p,[],[])[0].text,'Reading 34 · Changed');
assert.equal(new BridgeLog('1-7').entries(p,[],[]).length,0);
const key=[...mem.keys()][0];
mem.set(key,JSON.stringify({priority:'constructor',notes:[null,{at:'now'},{at:2,height:20,text:'Stored',source:'Network event',path:'/fake'}]}));
const restored=new BridgeLog(playerId);
assert.equal(restored.priority,'auto');
assert.deepEqual(restored.entries(p,[],[]),[{at:2,height:20,text:'Stored',source:'Observation'}]);
mem.set(key,'{');
assert.equal(new BridgeLog(playerId).entries(p,[],[]).length,0);
unavailable=true;
const isolated=new BridgeLog(playerId);
isolated.note(p,['One']);
assert.equal(isolated.entries(p,[],[])[0].text,'One');

const hash='ab'.repeat(32);
const event=(at:number,patch:Partial<FeedItem>={}):FeedItem=>({kind:'fleet',text:'Event '+at,tone:'neutral',height:at,at,...patch});
const order=(patch:Partial<TxJob>={})=>({account:0,playerId,status:'pending',updatedAt:50,label:'Activate',hash,
  msgs:[{typeUrl:'/structs.structs.MsgStructActivate',value:{structId:id}}],...patch} as TxJob);
const book=new BridgeLog(playerId);
const feed=[event(1,{playerId}),event(2,{planetId}),event(3,{toPlanetId:away,replay:true}),
  event(4,{kind:'attack',planetId:away,hash}),event(5,{kind:'attack',planetId,hash:'bad'}),
  event(6,{planetId:'2-999',playerId:'1-123'}),event(7)];
const jobs=[order({signer:'another-key'}),order({account:1}),order({playerId:'1-7'}),order({unknown:true})];
const entries=book.entries(p,feed,jobs);
assert.deepEqual(entries.map(e=>e.at),[50,5,4,3,2,1]);
assert.deepEqual(book.entries(p,[event(8,{kind:'theft',planetId}),event(9,{kind:'theft',playerId})],[]),[],
  'A public theft headline cannot supply an encounter location or duplicate the pilots’ record');
assert.match(entries[0].source,/Outcome unknown/);
assert.equal(entries[0].text,'Power up '+rig.type!.defaultCosmeticName,'no protocol IDs or hashes in the ship log');
assert.equal(entries[0].path,'/ops/queue');
assert.equal(entries[1].path,'/planet/'+planetId);
assert.equal(entries[2].path,'/combat/'+hash);
assert.equal(entries[3].source,'Recent history');
assert.equal(entries[3].path,'/planet/'+away);
assert.equal(entries[4].source,'Live report');
assert.equal(entries[5].path,'/intel/activity');
assert.deepEqual(book.entries({...p,account:-1},[],jobs),[],'no private orders in a spectator log');
const long=book.entries(p,Array.from({length:90},(_,i)=>event(i,{playerId})),[]);
assert.deepEqual([long.length,long[0].at,long.at(-1)?.at],[64,89,26]);
const build=order({status:'success',label:'Build Ore Bunker',msgs:[{
  typeUrl:'/structs.structs.MsgStructBuildInitiate',value:{structTypeId:18,operatingAmbit:'land',slot:1}}]});
assert.equal(orderLabel(p,build),'Build Hardshell · Land');
assert.equal(orderStatus(build),'Started','starting work does not complete it');
const finish=order({status:'success',label:'Mine 3/3 5-14 · proof',msgs:[{
  typeUrl:'/structs.structs.MsgStructOreMinerComplete',value:{structId:id}}]});
assert.equal(orderLabel(p,finish),'Finish mining step');
assert.equal(orderStatus(finish),'Complete');
{
  const owner={...p,name:'Nova (1-6)'}, key={...account,label:'Commander',createdAt:0};
  const helper={...key,playerId:'1-7',index:1,address:'field-key',label:'Field key'};
  empire.players.set(playerId,owner);
  empire.players.set(helper.playerId,{...p,...helper,account:helper.index,name:'Reef'});
  const task={kind:'mine',objectId:id,playerId,account:0,step:3,steps:3,label:'Mine 3/3 5-14'} as PowTask;
  const rigLabel=rig.type!.defaultCosmeticName+' · Mining 3/3';
  assert.equal(taskLabel(owner,task),rigLabel);
  assert.equal(workLabel(task,[key,helper]),'For Nova · '+rigLabel);
  assert.equal(workLabel({...task,account:helper.index},[key,helper]),'For Nova · via Reef · '+rigLabel);
  const delegated={...finish,account:helper.index,signer:helper.address};
  assert.equal(workLabel(delegated,[helper]),'For Nova · via Reef · Finish mining step');
  assert.equal(workLabel(delegated,[{...helper,playerId:undefined}]),'For Nova · via Field key · Finish mining step');
  assert.equal(workLabel(delegated,[{...helper,address:'replaced'}]),'For Nova · via Unknown key · Finish mining step');
  empire.players.delete(helper.playerId);
  empire.players.delete(playerId);
  assert.equal(workLabel(delegated,[key,helper]),'For Commander · via Field key · Finish mining step');
  assert.equal(workLabel(delegated,[helper]),'For Unknown pilot · via Field key · Finish mining step');
}
assert.equal(orderStatus(order({status:'waiting',waitReason:'charging 2/5'})),'Charging 2/5');
assert.equal(orderStatus(order({status:'waiting',waitReason:'previous action landing'})),'Waiting for the previous order');
assert.equal(orderStatus(order({status:'waiting',waitReason:'next block'})),'Sending shortly');
assert.equal(orderStatus(order({status:'failed',code:-4})),'Couldn’t save · Check device storage');
const message=(kind:string,value:Record<string,unknown>)=>order({label:'Raw 5-14 · slot 1 · proof',
  msgs:[{typeUrl:'/structs.structs.Msg'+kind,value}]});
assert.equal(orderLabel(p,message('StructMove',{structId:id,ambit:'water',slot:0})),'Move '+rig.type!.defaultCosmeticName+' · Water');
{
  const a={...rig,id:'5-80',typeId:9,type:typeOf(9),blockStartBuild:80}, b={...a,id:'5-81',blockStartBuild:90};
  const squad={...p,structs:new Map([[b.id,b],[a.id,a]])};
  assert.equal(orderLabel(squad,message('StructDefenseSet',{defenderStructId:a.id,protectedStructId:b.id})),
    'Breakaway A protects Breakaway B');
  const collect={...message('PlayerSend',{}),label:'Collect structs1ab… → vault'};
  assert.doesNotMatch(orderLabel(squad,collect),/structs1/);
}
assert.equal(orderLabel(p,message('SubstationAllocationConnect',{allocationId:'8-35'})),'Connect power');
assert.equal(orderLabel(p,message('PlanetExplore',{})),'Explore a new world');
assert.equal(orderLabel(p,message('GuildMembershipRequestApprove',{playerId:'1-123'})),'Approve new recruit');
assert.match(orderLabel(p,message('VaultSend',{recipientOwnerId:'1-123',amount:[{denom:'ualpha',amount:'1234567'}]})),/Send 1\.234567 g to /);
for(const sample of [message('Custom',{}),message('FleetMove',{destinationLocationId:away}),
  order({label:'8-32 → 12-45',msgs:[]}),order({label:'structs1'+'a'.repeat(41),msgs:[]})]) {
  assert.doesNotMatch(orderLabel(p,sample),/\d+-\d+|slot|proof|structs1/i);
}
assert.doesNotMatch(orderStatus(order({status:'failed',error:'Proof already tried this block'})),/proof|block/i);

Object.defineProperty(wallet,'active',{value:account,configurable:true});
empire.players.set(playerId,p);
live.state='live';
live.height=p.readHeight;
live.lastBlockAt=now;
const ready=()=>readyStep(p,'mine',id);
assert.equal(controls(p),true);
assert.equal(controls({...p}),false,'only the active empire reading is actionable');
assert.deepEqual(ready(),{player:playerId,account:0,address:p.address,home:planetId,id,kind:'mine',day:'48',
  deadline:p.day!.deadline,attempt:'1',progress:2,required:3,charge:rig.type!.activateCharge,draw:rig.type!.passiveDraw});
assert.equal(readyStep(p,'refine',id),undefined);
assert.equal(readyStep(p,'mine','5-66'),undefined);
assert.equal(currentReading({...p,readAt:now-60_000}),false);
assert.equal(currentReading({...p,readAt:now+60_000}),false);
live.lastBlockAt=now-45_000;
assert.equal(ready(),undefined);
live.lastBlockAt=now;
live.state='connecting';
assert.equal(ready(),undefined);
live.state='live';
function blocked<T extends object>(obj:T, patch:Partial<T>) {
  const before={...obj};
  Object.assign(obj,patch);
  assert.equal(ready(),undefined,'withhold a shortcut after a change in '+Object.keys(patch));
  Object.assign(obj,before);
}
blocked(account,{index:1});
blocked(account,{address:'other'});
blocked(p,{account:-1});
blocked(p,{capacity:0n});
blocked(p.day!,{deadline:String(Math.floor(now/1000)-1)});
blocked(p.day!,{day:''});
blocked(p.planet!.Planet,{owner:'1-8'});
blocked(p.planet!.Planet,{locationListStart:'9-3'});
blocked(p.planet!.Planet,{locationListCount:'1'});
for (const patch of [{hasOre:false},{submissionBlocker:'under_raid'},{nextStep:2},{kind:2},{progress:3},{progress:-1},{progress:0.5},{playerId:'1-8'},{planetId:away},{online:true},
  {attempt:''},{activationBlocker:undefined},{activationBlocker:'no_ore'},{solvedToday:true},{underRaid:true},
  {job:{day:'47',startHeight:'96',step:3,work:'0',challenge:''}}]) blocked(step,patch);
blocked(rig,{built:false});
blocked(rig,{destroyed:true});
txq.jobs=[order()];
assert.equal(ready(),undefined);
txq.jobs=[order({msgs:[{typeUrl:'/structs.structs.MsgPlanetExplore',value:{}}]})];
assert.equal(ready(),undefined);
txq.jobs=[];
assert.ok(ready());
const job=order({signer:account.address,review:{...ready()!,height:'100'}});
assert.equal(orderLabel(p,job),'Start mining');
assert.equal(orderStatus({...job,status:'success'}),'Started');
job.msgs[0].value.creator=account.address;
lcd.production=async()=>({window:{...p.day!,height:'101'},production:step});
const player={Player:{id:playerId,planetId,substationId:'4-23'},
  gridAttributes:{capacity:'200000',load:'0',structsLoad:'300000'}} as PlayerFull;
lcd.player=async()=>player;
let share='650000';
lcd.entity=async<T>()=>({Substation:{id:'4-23'},gridAttributes:{connectionCapacity:share}} as T);
const proof={stored:{ownerId:playerId},storedCapacity:'200000',usablePrimaryCapacity:'150000',
  initialized:false,livePortfolioComplete:false,infusionInventoryComplete:true} as OwnerDiversity;
let report=proof;
lcd.diversity=async()=>report;
async function refresh() {
  const grid=await readPower(player);
  Object.assign(p,grid,{online:powered(grid)});
}
await refresh();
assert.ok(await matchesReview(JSON.parse(JSON.stringify(job))));
{
  const home=p.planet!.Planet;
  const before={...home};
  const visitor='9-37';
  p.fleetId=player.Player.fleetId='9-6';
  Object.assign(home,{locationListCount:'1',locationListStart:visitor,locationListLast:visitor});
  lcd.planet=async()=>p.planet!;
  const held=()=>readyStep(p,'mine',id,visitor);
  assert.ok(!held(),'the production reading must agree with the queue');
  step.underRaid=true;
  assert.ok(!ready(),'the ordinary shortcut cannot accept a blockade');
  assert.ok(!await matchesReview(job),'the ordinary order cannot silently become a blocked order');
  assert.equal(held()?.visitor,visitor);
  const chosen=order({...job,source:'you',review:held()});
  assert.ok(await matchesReview(JSON.parse(JSON.stringify(chosen))));
  for (const source of ['autopilot','armada','replicant'])
    assert.ok(!await matchesReview({...chosen,source}),'no automated start under blockade');
  assert.ok(!await matchesReview({...chosen,review:{...held()!,operator:'elsewhere'}}));
  for (const patch of [{locationListCount:'0'},{locationListStart:'9-78'},{locationListStart:''},
    {status:'complete'},{owner:'1-1'},{locationListStart:'9-6'}]) {
    const was={...home};
    Object.assign(home,patch);
    assert.ok(!held());
    assert.ok(!await matchesReview(chosen));
    Object.assign(home,was);
  }
  share='620000';
  assert.ok(!await matchesReview(chosen),'a new connection leaves too little for work');
  share='650000';
  step.underRaid=false;
  assert.ok(!await matchesReview(chosen));
  Object.assign(home,before);
  assert.ok(!await matchesReview(chosen),'clearing orbit retires the old choice too');
}
assert.ok(ready(),'exactly enough power after the usable primary correction');
assert.equal(powerChoice(p,rig,now)?.kind,'power');
share='630000';
assert.equal(await matchesReview(job),false,'a late station change invalidates a queued activation even before the world updates');
await refresh();
assert.deepEqual([p.storedCapacity,p.capacity,p.connectionCapacity],[200000n,150000n,630000n]);
assert.equal(gridHealth(p).headroom-BigInt(rig.type!.passiveDraw),-20000n);
assert.equal(rigRun(p,'mine',[],now).phase,'power');
assert.equal(ready(),undefined);
assert.equal(powerChoice(p,rig,now),undefined);
share='900000';
for (const change of [{stored:{ownerId:'1-55'}},{storedCapacity:'200001'},{infusionInventoryComplete:false},
  {usablePrimaryCapacity:'bogus'},{usablePrimaryCapacity:'200001'},{usablePrimaryCapacity:'-1'}]) {
  report={...proof,...change} as OwnerDiversity;
  await refresh();
  assert.equal(p.gridPending,true);
  assert.equal(rigCaption(p,rig,now,false),'Checking station power');
  assert.equal(rigRun(p,'mine',[],now).phase,'sync');
  assert.equal(ready(),undefined);
  assert.equal(await matchesReview(job),false);
}
report=proof;
await refresh();
assert.ok(ready());
for (const amount of ['-1','3.5','18446744073709551615','18446744073709551616']) {
  player.gridAttributes!.structsLoad=amount;
  assert.equal((await readPower(player)).gridPending,true,'failed or malformed load projection');
  assert.equal(await matchesReview(job),false);
}
player.gridAttributes!.structsLoad='300000';
p.retainedSteps=new Set([id]);
assert.equal(ready(),undefined,'a retained shift is for inspection only');
p.retainedSteps.clear();
lcd.production=async()=>({window:{...p.day!,height:'99'},production:step});
assert.equal(await matchesReview(job),false,'older window cannot authorize activation');
lcd.production=async()=>({window:{...p.day!,height:'110',day:'49'},production:step});
assert.equal(await matchesReview(job),false,'new day needs new order');
const recall=order({signer:account.address,review:{kind:'return',player:playerId,id:'9-1',from:away,home:planetId,
  flagship:'5-6',guild:'0-2',visitor:''},msgs:[{typeUrl:'/structs.structs.MsgFleetMove',
  value:{creator:account.address,fleetId:'9-1',destinationLocationId:planetId}}]});
const visitingFleet={id:'9-1',status:'away',locationId:away,owner:playerId,commandStruct:'5-6'};
Object.assign(lcd,{player:async()=>({Player:{id:playerId,planetId,guildId:'0-2',fleetId:'9-1'}}),fleet:async()=>visitingFleet,planet:async()=>p.planet});
assert.ok(await matchesReview(recall));
visitingFleet.locationId='2-999';
assert.equal(await matchesReview(recall),false,'return cannot abandon another visit');
console.log('Bridge priority, bounded history, event sources, spectator privacy and live activation checks passed.');
