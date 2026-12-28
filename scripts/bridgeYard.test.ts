/** Local fixtures only. Every verification uses mocked public reads. */
import assert from 'node:assert/strict';
import { lcd, type OwnerDiversity, type PlayerFull, type ProductionView, type StructFull } from '../src/chain/lcd';
import { typeOf, type Ambit } from '../src/data/catalogue';
import { checkYard, guardDuty, moveSites, wards, yardBlock, yardKey, yardSites, type YardOrder } from '../src/game/bridgeYard';
import type { OwnedStruct, PlayerState } from '../src/game/empire';
import type { TxJob } from '../src/wallet/queue';

globalThis.fetch=async()=>{throw Error('Unexpected network request');};
const owner='1-8', home='2-11', fleet='9-8', ship='5-1';
const slots=()=>({space:['',''],air:['',''],land:['',''],water:['','']});
function add(p:PlayerState,n:number,ambit:Ambit,slot=0,flags:Partial<OwnedStruct>={}) {
  const t=typeOf(n), id='5-'+n, b=t.category==='fleet'?p.fleet!:p.planet!.Planet;
  const s:OwnedStruct={id,type:t,typeId:n,locationType:t.category,locationId:b.id,ambit,slot,health:t.maxHealth,
    status:7,materialized:true,built:true,online:true,hidden:false,destroyed:false,locked:false,
    protectedStructIndex:0,blockStartBuild:0,defenders:[],ore:0,...flags};
  if (n===1) p.fleet!.commandStruct=id;
  else b[ambit][slot]=id;
  p.structs.set(id,s);
  return s;
}
function state() {
  const p={playerId:owner,account:0,address:'owner',planetId:home,fleetId:fleet,substationId:'',
    online:true,capacity:1_000_000n,connectionCapacity:0n,load:0n,structsLoad:50_000n,
    readHeight:100,readAt:1000,steps:new Map(),structs:new Map(),
    planet:{Planet:{...slots(),id:home,owner,status:'active',landSlots:'2',locationListStart:''}},
    fleet:{...slots(),id:fleet,owner,status:'onStation',locationId:home,locationType:'planet',commandStruct:''},
  } as unknown as PlayerState;
  add(p,1,'land');
  return p;
}
const job=(name:string,value:Record<string,unknown>={},patch:Partial<TxJob>={})=>({
  playerId:owner,status:'queued',msgs:[{typeUrl:'/structs.structs.Msg'+name,value}],...patch} as TxJob);
const build=(typeId:number,ambit:Ambit,slot=0):YardOrder=>({kind:'build',typeId,ambit,slot});
const guard:YardOrder={kind:'defend',id:'5-6',ward:ship};
const move:YardOrder={kind:'move',id:ship,ambit:'air',slot:0};

{
  const p=state(), mine=build(14,'land');
  const reserved=job('StructBuildInitiate',{structTypeId:14,operatingAmbit:'land',slot:0});
  assert.equal(yardBlock(p,mine,[]),'');
  assert.deepEqual(yardSites(p,14,[reserved]).map(x=>x.id),[home+':land:1',home+':water:0',home+':water:1']);
  assert.equal(yardSites({...p,account:-1},14,[reserved]).length,4,'a spectator sees public slots only');
  assert.match(yardBlock(p,build(14,'water'),[reserved]),/limit/);
  assert.match(yardBlock(p,build(15,'land'),[reserved]),/reserved/);
  assert.equal(yardBlock(p,mine,[{...reserved,playerId:'1-9'},{...reserved,status:'failed'}]),'');
  assert.match(yardBlock(p,mine,[{...reserved,status:'success',height:101}]),/limit/);
  assert.equal(yardBlock(p,mine,[{...reserved,status:'success',height:100,updatedAt:999}]),'');
  assert.ok(yardBlock({...p,account:-1},mine,[]));
  assert.ok(yardBlock(p,build(14,'air'),[]));
  assert.ok(yardBlock(p,build(14,'land',2),[]));
  assert.ok(yardBlock(p,build(14,'land',-1),[]));
  assert.ok(yardBlock(p,build(99,'land'),[]));
  p.planet!.Planet.landSlots='1';
  assert.ok(yardBlock(p,build(14,'land',1),[]));
  p.planet!.Planet.landSlots='9';
  assert.equal(yardSites(p,14,[]).length,4,'a count never manufactures entries outside the array');
  p.planet!.Planet.land[0]='5-999';
  assert.ok(yardBlock(p,mine,[]));
  assert.match(yardBlock(p,build(14,'water'),[]),/occupied/);
  p.planet!.Planet.land[0]='';
  p.capacity=550_000n;
  assert.equal(yardBlock(p,mine,[]),'');
  p.capacity--;
  assert.match(yardBlock(p,mine,[]),/power/);
  p.connectionCapacity=1n;
  assert.equal(yardBlock(p,mine,[]),'');
  p.fleet!.status='away';
  p.fleet!.locationId='2-10';
  assert.match(yardBlock(p,mine,[]),/Return/);
  p.fleet!.owner='1-9';
  assert.equal(yardSites(p,14,[]).length,0);
}
{
  const p=state(), f=p.fleet!;
  const buy=job('FleetDepotBuy',{operatingAmbit:'air',slot:0});
  assert.match(yardBlock(p,build(6,'air'),[buy]),/reserved/);
  const course=job('StructMove',{structId:ship,locationType:'fleet',ambit:'air',slot:0});
  assert.equal(yardSites(p,6,[course]).length,2,'a layer change cannot reserve a regular site');
  assert.match(yardBlock(p,build(6,'air'),[course]),/Command Ship/);
  f.air=['5-98','5-99'];
  assert.equal(yardSites(p,6,[]).length,0);
  assert.deepEqual(moveSites(p,ship,[]).map(s=>s.ambit),['space','air','water']);
  assert.equal(yardBlock(p,move,[]),'','command position is independent of the normal slots');
  assert.ok(yardBlock(p,{...move,ambit:'land'},[]));
  assert.ok(yardBlock(p,{...move,slot:1},[]));
  assert.ok(yardBlock(p,build(1,'air'),[]));
  p.structs.get(ship)!.destroyed=true;
  assert.ok(yardBlock(p,build(1,'air'),[]),'a wreck still occupies the command position');
  f.commandStruct='';
  assert.equal(yardSites(p,1,[]).length,4);
  assert.equal(yardBlock(p,build(1,'air'),[]),'');
  assert.ok(yardBlock(p,build(14,'water'),[]),'only the flagship can be built without a flagship');
  assert.ok(yardBlock(p,build(1,'air'),[job('StructBuildInitiate',{structTypeId:1})]));
}
{
  const p=state(), bomber=add(p,6,'air'), bunker=add(p,18,'land',0,{online:false});
  const buildInProgress=add(p,14,'water',0,{built:false,online:false,status:1,blockStartBuild:88});
  assert.deepEqual(wards(p,bomber.id).map(s=>s.id),[ship,bunker.id,buildInProgress.id]);
  assert.equal(wards(p,bunker.id).length,0);
  assert.equal(yardBlock(p,guard,[]),'');
  assert.match(yardBlock(p,{...guard,ward:bomber.id},[]),/range/);
  assert.match(yardBlock(p,guard,[job('StructDefenseSet',{defenderStructId:bomber.id})]),/pending/);
  assert.match(yardBlock(p,guard,[job('StructDeactivate',{structId:ship})]),/pending/);
  assert.match(yardBlock(p,guard,[job('PlanetRaidComplete',{fleetId:fleet})]),/pending/);
  assert.ok(yardBlock(p,{kind:'clear',id:bomber.id},[]));
  bomber.protectedStructIndex=1;
  assert.ok(yardBlock(p,guard,[]));
  assert.equal(yardBlock(p,{kind:'clear',id:bomber.id},[]),'');
  const frigate=add(p,4,'space',0,{defenders:Array(64).fill('5-100')});
  assert.ok(yardBlock(p,{...guard,ward:frigate.id},[]));
  Object.assign(p.fleet!,{status:'away',locationId:'2-8'});
  bomber.protectedStructIndex=0;
  assert.deepEqual(wards(p,bomber.id).map(s=>s.id),[ship]);
  assert.equal(yardBlock(p,move,[]),'');
  assert.equal(yardBlock(p,{kind:'stealth',id:bomber.id},[]),'');
  bomber.hidden=true;
  assert.ok(yardBlock(p,{kind:'stealth',id:bomber.id},[]));
  assert.equal(yardBlock(p,{kind:'unstealth',id:bomber.id},[]),'');
  assert.ok(yardBlock(p,{kind:'stealth',id:ship},[]));
  assert.ok(yardBlock(p,{...move,id:bomber.id},[]));
  assert.equal(yardBlock(p,{kind:'on',id:bunker.id},[]),'');
  buildInProgress.built=true;
  assert.match(yardBlock(p,{kind:'on',id:buildInProgress.id},[]),/daily step/);
  buildInProgress.built=false;
  p.online=false;
  assert.equal(yardBlock(p,{kind:'off',id:ship},[]),'');
  assert.equal(yardBlock(p,{kind:'cancel',id:buildInProgress.id},[]),'');
  assert.ok(yardBlock(p,{kind:'cancel',id:ship},[]));
  assert.ok(yardBlock(p,{kind:'cancel',id:buildInProgress.id},[job('StructBuildComplete',{structId:buildInProgress.id})]));
  assert.ok(yardBlock(p,guard,[]));
}

// Unchanged local reads cannot vouch for an LCD report after review.
const p=state();
add(p,6,'air');
add(p,14,'water',0,{online:false,built:false,status:1,blockStartBuild:79});
let remote=structuredClone(p), usable=remote.capacity, complete=true;
const raw=(s:OwnedStruct):StructFull=>({
  Struct:{id:s.id,owner:remote.playerId,type:String(s.typeId),locationId:s.locationId,locationType:s.locationType,
    operatingAmbit:s.ambit,slot:String(s.slot)} as StructFull['Struct'],
  structAttributes:{status:String(s.status),health:String(s.health),blockStartBuild:String(s.blockStartBuild),
    protectedStructIndex:String(s.protectedStructIndex)},structDefenders:s.defenders,
});
lcd.player=async()=>({Player:{id:owner,fleetId:fleet,planetId:home,substationId:remote.substationId},
  gridAttributes:{capacity:String(remote.capacity),load:String(remote.load),structsLoad:String(remote.structsLoad)}} as PlayerFull);
lcd.planet=async()=>remote.planet!;
lcd.fleet=async()=>remote.fleet!;
lcd.struct=async id=>raw(remote.structs.get(id)!);
lcd.diversity=async()=>({stored:{ownerId:owner},storedCapacity:String(remote.capacity),
  usablePrimaryCapacity:String(usable),infusionInventoryComplete:complete} as OwnerDiversity);
lcd.entity=async<T>()=>({gridAttributes:{connectionCapacity:String(remote.connectionCapacity)}} as T);
lcd.production=async id=>({production:remote.steps.get(id)!,window:remote.day!});
const cancel:YardOrder={kind:'cancel',id:'5-14'};
// Reassignment and stand-down both expose the previous ward. A second
// guard going dark changes the decision, even when the assignment count
// stays constant. The queue's independent read must catch this too.
{
  const colony=state(), ward=colony.structs.get(ship)!;
  const a=add(colony,9,'land',0,{protectedStructIndex:1});
  const b=add(colony,8,'land',1,{protectedStructIndex:1});
  const mine=add(colony,14,'land');
  ward.defenders=[b.id,a.id];
  const transfer:YardOrder={kind:'defend',id:a.id,ward:mine.id};
  const cancel:YardOrder={kind:'clear',id:a.id};
  assert.deepEqual(guardDuty(colony,a),{ward,escorts:[b]});
  remote=structuredClone(colony);
  remote.structs.get(ship)!.defenders.reverse();
  for (const order of [transfer,cancel]) await checkYard(colony,order);
  Object.assign(remote.structs.get(b.id)!,{status:3,online:false});
  for (const order of [transfer,cancel]) await assert.rejects(checkYard(colony,order),/changed/);
  b.protectedStructIndex=0;
  assert.equal(guardDuty(colony,a),undefined);
  colony.structs.delete(b.id);
  assert.equal(guardDuty(colony,a),undefined);
  remote=structuredClone(p);
}
const original=structuredClone(p);
for (const o of [move,guard,cancel,build(15,'land'),{kind:'off',id:ship}] as YardOrder[]) await checkYard(p,o);
assert.deepEqual(p,original);
assert.equal(yardKey(p,guard),yardKey({...p,readHeight:104},guard));
remote.structs.get('5-6')!.protectedStructIndex=14;
assert.notEqual(yardKey(p,guard),yardKey(remote,guard));
await assert.rejects(checkYard(p,guard),/changed/);
remote=structuredClone(p);
remote.structs.get(ship)!.health--;
await assert.rejects(checkYard(p,guard),/changed/);
remote=structuredClone(p);
remote.structs.get('5-14')!.blockStartBuild++;
await assert.rejects(checkYard(p,cancel),/changed/);
remote=structuredClone(p);
remote.planet!.Planet.land[0]='5-100';
await assert.rejects(checkYard(p,build(15,'land')),/changed/);
remote=structuredClone(p);
remote.fleet!.commandStruct='';
await assert.rejects(checkYard(p,move),/changed/);
remote=structuredClone(p);
remote.playerId='1-3';
await assert.rejects(checkYard(p,move),/ownership/);
remote=structuredClone(p);
complete=false;
await assert.rejects(checkYard(p,move),/supply/);
await checkYard(p,cancel);
complete=true;
usable=50_000n;
await assert.rejects(checkYard(p,build(15,'land')),/power/);
remote.substationId='3-10';
remote.connectionCapacity=550_000n;
await checkYard(p,build(15,'land'));
const extractor=p.structs.get('5-14')!;
Object.assign(extractor,{built:true,online:true,status:7});
p.steps.set(extractor.id,{structId:extractor.id,kind:1,playerId:owner,planetId:home,attempt:'5',online:true,
  job:{day:'4',startHeight:'77',challenge:'current'}} as ProductionView);
p.day={day:'4'} as PlayerState['day'];
remote=structuredClone(p);
const shutdown:YardOrder={kind:'off',id:extractor.id};
await checkYard(p,shutdown);
remote.steps.get(extractor.id)!.attempt='6';
await assert.rejects(checkYard(p,shutdown),/changed/);
console.log('Bridge yard passed slots, flagship replacement, defense range, power, construction and fresh order review.');
