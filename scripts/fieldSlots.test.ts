import assert from 'node:assert/strict';
import { AMBITS, type Ambit, typeOf } from '../src/data/catalogue';
import { moveSites, yardBlock, yardSites } from '../src/game/bridgeYard';
import type { OwnedStruct, PlayerState } from '../src/game/empire';
import { defaultLayer, flagshipPad, layerPads } from '../src/game/fieldSlots';
import type { TxJob } from '../src/wallet/queue';

const owner='1-340',home='2-80',fleet='9-123';
function add(p:PlayerState,typeId:number,ambit:Ambit,slot=0) {
  const type=typeOf(typeId), id='5-'+typeId;
  const b=type.category==='fleet'?p.fleet!:p.planet!.Planet;
  const unit:OwnedStruct={id,typeId,type,locationType:type.category,locationId:b.id,ambit,slot,
    health:type.maxHealth,status:7,built:true,online:true,hidden:false,destroyed:false,locked:false,
    materialized:true,defenders:[],protectedStructIndex:0,ore:0,blockStartBuild:0};
  if (typeId===1) p.fleet!.commandStruct=id;
  else b[ambit][slot]=id;
  p.structs.set(id,unit);
  return unit;
}
function reading() {
  const slots=()=>({space:['',''],air:['',''],land:['',''],water:['','']});
  const p={playerId:owner,account:0,planetId:home,fleetId:fleet,readHeight:550,readAt:1000,structs:new Map(),
    online:true,capacity:2_000_000n,load:0n,structsLoad:50_000n,connectionCapacity:0n,
    planet:{Planet:{...slots(),id:home,owner,status:'active',landSlots:'2',waterSlots:'2'}},
    fleet:{...slots(),id:fleet,owner,status:'onStation',locationType:'planet',locationId:home,commandStruct:''},
  } as unknown as PlayerState;
  add(p,1,'space');
  return p;
}
const job=(verb:string,value:Record<string,unknown>)=>({playerId:owner,status:'queued',
  msgs:[{typeUrl:'/structs.structs.Msg'+verb,value}]} as TxJob);
const build=(structTypeId:number,operatingAmbit:Ambit,slot:number)=>job('StructBuildInitiate',{structTypeId,operatingAmbit,slot});

{
  const p=reading(), guard=add(p,4,'space');
  const snapshot=structuredClone(p);
  assert.equal(defaultLayer(p,'planet',[]),'land');
  assert.equal(defaultLayer(p,'fleet',[]),'space');
  assert.equal(layerPads(p,'planet','land',[])[0].types[0],14);
  assert.deepEqual(layerPads(p,'planet','space',[])[0].types,[16,17]);
  assert.ok(layerPads(p,'planet','air',[]).every(x=>x.blocked && !x.types.length));
  const [first,second]=layerPads(p,'fleet','space',[]);
  assert.equal(first.unit,guard);
  assert.equal(first.id,guard.id);
  assert.deepEqual(first.types,[]);
  assert.equal(second.id,'9-123:space:1');
  assert.deepEqual(second.types,[2,3,4]);
  const cmd=flagshipPad(p,'water',[])!;
  assert.equal(cmd.id,'5-1');
  assert.equal(cmd.ambit,'space');
  assert.ok(cmd.command && !first.command);
  for (const yard of ['fleet','planet'] as const) for (const a of AMBITS)
    for (const pad of layerPads(p,yard,a,[])) for (const id of pad.types)
      assert.ok(yardSites(p,id,[]).some(s=>s.id===pad.id && s.slot===pad.slot && s.ambit===pad.ambit));
  assert.deepEqual(p,snapshot);
  p.capacity=0n;
  assert.ok(layerPads(p,'planet','land',[])[0].types.includes(14),'a power shortage does not hide a compatible blueprint');
  assert.match(yardBlock(p,{kind:'build',typeId:14,ambit:'land',slot:0},[]),/power/);
}
{
  const p=reading(), held=build(14,'land',1);
  const [open,reserved]=layerPads(p,'planet','land',[held]);
  assert.ok(!open.types.includes(14) && open.types.includes(15));
  assert.match(reserved.blocked!,/reserved/);
  assert.deepEqual(reserved.types,[]);
  const bunker=build(18,'land',1);
  bunker.account=p.account;
  bunker.msgs[0].value.playerId=owner;
  const pad=()=>layerPads(p,'planet','land',[bunker])[1];
  assert.equal(pad().starting,18,'the Hardshell plan stays on Land 2 until the site reports in');
  assert.equal(pad().unit,undefined);
  assert.equal(layerPads(p,'fleet','land',[bunker])[1].starting,undefined);
  assert.equal(layerPads({...p,account:-1},'planet','land',[bunker])[1].starting,undefined);
  bunker.status='failed';
  assert.equal(pad().starting,undefined);
  assert.ok(pad().types.includes(18));
  assert.ok(!layerPads(p,'planet','water',[held])[0].types.includes(14),'a pending rig consumes the limit across layers');
  assert.ok(layerPads({...p,account:-1},'planet','land',[held])[1].types.includes(14),'spectators cannot see private orders');
  assert.ok(layerPads(p,'planet','land',[{...held,playerId:'1-2'}])[1].types.includes(14));
  assert.match(layerPads(p,'planet','land',[{...held,status:'success',height:551}])[1].blocked!,/reserved/);
  assert.ok(layerPads(p,'planet','land',[{...held,status:'success',height:550,updatedAt:990}])[1].types.includes(14));
  const mining=add(p,14,'land',1);
  mining.built=false;
  assert.equal(layerPads(p,'planet','land',[])[1].unit,mining);
  assert.ok(!layerPads(p,'planet','water',[])[0].types.includes(14),'unfinished rigs count toward the cap');
  add(p,18,'land');
  assert.equal(defaultLayer(p,'planet',[]),'water','a refinery can be placed on water when land is full');
  assert.equal(defaultLayer({...p,account:-1},'planet',[]),'land','visitors see the mining rig instead of an empty layer');
  p.fleet!.space=['5-123','5-124'];
  assert.equal(defaultLayer(p,'fleet',[]),'air');
}
{
  const p=reading();
  add(p,16,'space');
  add(p,15,'water');
  add(p,5,'air');
  const guest={...p,account:-1};
  assert.equal(defaultLayer(guest,'planet',[]),'water','the refinery takes priority over other occupied layers');
  assert.equal(defaultLayer(guest,'fleet',[]),'air','the bridge opens on the escort wing');
}
{
  const p=reading();
  const move=job('StructMove',{structId:'5-1',locationType:'fleet',ambit:'water',slot:0});
  assert.ok(moveSites(p,'5-1',[]).some(x=>x.id==='9-123:water:command'));
  assert.ok(layerPads(p,'fleet','water',[move])[0].types.length,'command movement leaves slot zero free');
  const buy=job('FleetDepotBuy',{operatingAmbit:'water',slot:'0'});
  assert.match(layerPads(p,'fleet','water',[buy])[0].blocked!,/reserved/);
  p.fleet!.commandStruct='';
  assert.ok(flagshipPad(p,'land',[])!.blocked,'stale command record');
  p.structs.delete('5-1');
  const next=flagshipPad(p,'water',[buy])!;
  assert.equal(next.id,'9-123:water:command');
  assert.deepEqual(next.types,[1]);
  assert.equal(yardBlock(p,{kind:'build',typeId:1,ambit:next.ambit,slot:next.slot},[buy]),'');
  const order=build(1,'land',0);
  for (const a of AMBITS) assert.match(flagshipPad(p,a,[order])!.blocked!,/reserved/);
  assert.ok(layerPads(p,'fleet','land',[order])[0].types.length);
  p.fleet!.commandStruct='5-992';
  assert.ok(flagshipPad(p,'land',[])!.blocked);
}
{
  const p=reading(), b=p.planet!.Planet;
  const pads=()=>layerPads(p,'planet','land',[]);
  b.landSlots='4';
  assert.equal(pads().length,4);
  assert.ok(pads().slice(2).every(x=>x.blocked && !x.types.length),'declared slots without array entries stay blocked');
  b.landSlots='1';
  assert.ok(pads()[1].blocked,'array entries above the declared capacity stay blocked');
  b.landSlots='999999999999';
  assert.equal(pads().length,2);
  assert.ok(pads().every(x=>x.blocked));
  b.landSlots='2';
  b.land[0]='5-999';
  assert.ok(pads()[0].blocked && !pads()[0].types.length && !pads()[0].unit);
  const bunker=add(p,18,'land');
  bunker.slot=1;
  assert.ok(pads().every(x=>x.blocked),'an inconsistent location cannot create a vacancy');
  bunker.destroyed=true;
  assert.equal(pads()[0].loss,undefined,'do not place a wreck at an inconsistent location');
  bunker.slot=0;
  const wreck=pads()[0];
  assert.ok(wreck.blocked && !wreck.unit && !wreck.types.length,'the wreck has not yet been removed');
  assert.equal(wreck.loss,bunker.type!.defaultCosmeticName);
  b.land[0]='';
  assert.ok(pads()[0].types.length && !pads()[0].loss,'the cleared position is buildable again');
  b.owner='1-2';
  assert.ok(pads().every(x=>x.blocked));
  assert.deepEqual(layerPads({...p,planet:null},'planet','land',[]),[]);
  assert.equal(flagshipPad({...p,fleet:null},'water',[]),undefined);
}
console.log('Field pads passed site compatibility, occupancy, command position, queue reservations and spectator checks.');
