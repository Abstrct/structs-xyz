/** Advisory decisions only. No network, keys, chat or orders. */
import assert from 'node:assert/strict';
import { lcd, type PlanetFull, type PlayerFull, type ProductionView, type ProductionWindow, type StructFull } from '../src/chain/lcd';
import { live } from '../src/chain/live';
import { typeOf } from '../src/data/catalogue';
import { empire, type OwnedStruct, type PlayerState } from '../src/game/empire';
import type { Call } from '../src/game/helionCrew';
import { escortTypes, localWard, readEscort } from '../src/game/helionCrewEscort';
import { txq, type TxJob } from '../src/wallet/queue';
import { wallet } from '../src/wallet/wallet';

globalThis.fetch=async()=>assert.fail('Unexpected network read');
txq.enqueue=()=>assert.fail('Advice must never enqueue an order');
const now=Date.now(), owner='1-12', world='2-15', guild='0-8', rig='5-21';
const call:Call={id:'$escort',need:'Escort design',sender:'@'+owner+':test.invalid',world,rig,day:'11',
  until:now+120000,body:'Untrusted',subject:'Lasersword on Mars',closed:false,thanked:false,replies:[]};
const home={id:world,owner,status:'active',land:['',rig],landSlots:'2',water:['',''],waterSlots:'2',
  locationListStart:'',locationListCount:'0'};
const step={structId:rig,kind:2,playerId:owner,planetId:world,required:6,progress:5,attempt:'2',
  underRaid:false,activationBlocker:'',submissionBlocker:'inactive',online:false,solvedToday:false,job:null} as ProductionView;
const day={day:'11',height:'202',deadline:String(Math.floor(now/1000)+600),rules:{mineSteps:3,refineSteps:6}} as ProductionWindow;
const sample=()=>({
  player:{id:owner,guildId:guild,planetId:world},
  planet:structuredClone(home),
  struct:{id:rig,owner,locationType:'planet',locationId:world,type:'15',slot:'1',operatingAmbit:'land'},
  attributes:{status:'3',health:'6',isBuilt:true,isMaterialized:true,isOnline:false},
  guards:[] as string[], production:{...step}, window:{...day}
});
let data=sample(), reads=0;
lcd.player=async id=>{reads++;assert.equal(id,owner);return {Player:data.player} as PlayerFull;};
lcd.planet=async id=>{reads++;assert.equal(id,world);return {Planet:data.planet} as PlanetFull;};
lcd.struct=async id=>{
  reads++;assert.equal(id,rig);
  return {Struct:data.struct,structAttributes:data.attributes,structDefenders:data.guards} as StructFull;
};
lcd.production=async id=>{reads++;assert.equal(id,rig);return data;};
lcd.productionByPlayer=async()=>({window:day,mine:step,refine:{...data.production,structId:'5-88'}});
const read=(patch:Partial<Call>={})=>readEscort({...call,...patch},owner,guild,()=>now);
assert.deepEqual(escortTypes('land').map(t=>t.defaultCosmeticName),['Archer','Breakaway','Longshot']);
assert.deepEqual(escortTypes('water').map(t=>t.defaultCosmeticName),['Hydra','Kraken','Leviathan']);
for (const patch of [{closed:true},{until:now},{sender:'@1-123:test.invalid'},{rig:undefined},{rig:'5-02'},
    {day:undefined},{world:'2-01'},{need:'Power needed' as const}]) assert.equal(await read(patch),undefined);
assert.equal(reads,0);
const first=(await read())!;
assert.deepEqual([first.name,first.layer],['Greybox','land']);
data.window.height='203';
assert.equal((await read())?.facts,first.facts,'A block alone does not invalidate advice');
let clock=now;
assert.equal(await readEscort(call,owner,guild,()=>{const value=clock;clock=call.until;return value;}),undefined);
for (const [key,patches] of [
  ['player',[{id:'1-2'},{guildId:'0-9'},{planetId:'2-8'}]],
  ['planet',[{owner:'1-2'},{status:'complete'},{id:'2-6'},{landSlots:'1'},{land:['','']},{water:[rig,'']}]],
  ['struct',[{owner:'1-2'},{id:'5-88'},{operatingAmbit:'air'},{slot:'01'},{locationType:'fleet'},{locationId:'2-6'},{type:'14'}]],
  ['attributes',[{health:'0'},{health:'7'},{isBuilt:false},{isDestroyed:true},{isShippedOut:true},
    {status:'1'},{status:'35'},{status:'259'},{status:'7'},{isOnline:true}]],
  ['window',[{day:'10'},{deadline:'0'},{height:'0'}]],
  ['production',[{playerId:'1-3'},{structId:'5-88'},{planetId:'2-5'},{activationBlocker:'bound_elsewhere'},
    {attempt:''},{progress:6},{solvedToday:true},{underRaid:true}]],
] as const) for (const patch of patches) {
  data=sample();
  Object.assign(data[key],patch);
  assert.equal(await read(),undefined,key+' '+JSON.stringify(patch));
}
for (const change of [
  ()=>{data.attributes.health='4';},()=>{data.guards.push('5-17');},()=>{data.production.attempt='3';},
  ()=>{data.production.progress=4;},()=>{data.planet.land=[rig,''];data.struct.slot='0';},
]) {
  data=sample();change();
  assert.notEqual((await read())!.facts,first.facts);
}
data=sample();
data.planet.land=['',''];data.planet.water=['',rig];data.struct.operatingAmbit='water';
const moved=(await read())!;
assert.equal(moved.layer,'water');
assert.notEqual(moved.facts,first.facts);

// Advice cannot open cover for a spectator, a stale or replaced rig, the
// wrong layer, a departing fleet or a later colony at the same account.
const ward={id:rig,typeId:15,type:typeOf(15),locationType:'planet',locationId:world,ambit:'land',slot:1,
  status:3,health:6,online:false,materialized:true,built:true} as OwnedStruct;
const account={index:0,address:'caller',playerId:owner};
Object.defineProperty(wallet,'active',{value:account});
live.state='live';live.lastBlockAt=now;live.height=202;
const p={account:0,address:account.address,playerId:owner,guildId:guild,planetId:world,planet:{Planet:home},
  fleetId:'9-13',fleet:{id:'9-13',owner,status:'onStation',locationType:'planet',locationId:world},
  readAt:now,readHeight:202,day,steps:new Map([[rig,step]]),structs:new Map([[rig,ward]])} as unknown as PlayerState;
empire.players.set(owner,p);
const local=()=>localWard(p,call,'land');
assert.equal(local(),ward);
assert.equal(localWard(p,call,'water'),undefined);
assert.equal(localWard({...p},call,'land'),undefined);
assert.equal(localWard(p,{...call,day:'12'},'land'),undefined);
assert.equal(localWard(p,{...call,closed:true},'land'),undefined);
p.retainedSteps=new Set([rig]);
assert.equal(local(),undefined);
p.retainedSteps.clear();
home.land[1]='5-88';
assert.equal(local(),undefined);
home.land[1]=rig;
ward.destroyed=true;
assert.equal(local(),undefined);
ward.destroyed=false;
p.fleet!.status='away';
assert.equal(local(),undefined);
p.fleet!.status='onStation';
p.readAt=now-90000;
assert.equal(local(),undefined);
p.readAt=now;
txq.jobs=[{playerId:owner,status:'pending'} as TxJob];
assert.equal(local(),undefined);
txq.jobs=[];
assert.equal(local(),ward);
console.log('Crew escort · named designs, authoritative pad and shift, changed advice and caller-only preview');
