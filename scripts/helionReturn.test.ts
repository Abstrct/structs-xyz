import assert from 'node:assert/strict';
import type { PlayerState, OwnedStruct } from '../src/game/empire';
import type { RawPlayer } from '../src/chain/lcd';
import { store } from '../src/chain/store';
import { ReturnWatch } from '../src/game/helionReturn';
import { remembered } from '../src/game/helionMemory';
import { typeOf } from '../src/data/catalogue';

const saved=new Map<string,string>();
const page={hidden:false};
Object.defineProperty(globalThis,'document',{value:page,configurable:true});
Object.defineProperty(globalThis,'localStorage',{value:{
  getItem:(k:string)=>saved.get(k),setItem:(k:string,v:string)=>saved.set(k,v),
},configurable:true});
const pilot='1-55',rival='1-66',world='2-55',fleet='9-55';
for (const [id,name] of [[pilot,'Nova'],[rival,'Vela']]) store.players.set(id,{id,name} as RawPlayer);
const now=Date.now();
const ship=(n:number,health:number,defenders:string[]=[])=>({
  id:'5-'+n,locationId:fleet,typeId:n,type:typeOf(n),built:true,online:true,destroyed:false,health,defenders,
  locationType:'fleet',ambit:'space',slot:Math.max(0,n-2),
} as OwnedStruct);
function view(height:number) {
  return {
    playerId:pilot,planetId:world,fleetId:fleet,address:'pilot-a',account:0,
    readHeight:height,readAt:now-60000+height*100,ore:3,substationId:'4-1',connectionCapacity:900000n,
    planet:{Planet:{id:world,owner:pilot}},fleet:{id:fleet,commandStruct:'5-1',locationId:world,owner:pilot,status:'onStation',
      space:['5-2','',''],air:[''],land:[''],water:['']},
    structs:new Map([['5-1',ship(1,6,['5-2'])],['5-2',ship(2,3)]]),
  } as unknown as PlayerState;
}

let reads=0,updates=0,allowed=true;
const event=(height:number,amount:string)=>({height:String(height),code:0,timestamp:new Date(now-1000).toISOString(),
  txhash:height.toString(16).padStart(64,'A'),events:[{type:'structs.structs.EventOreTheft',
    attributes:[{key:'eventOreTheftDetail',value:JSON.stringify({victimPlayerId:pilot,thiefPlayerId:rival,amount})}]}]});
const grant=()=>allowed;
const change=()=>updates++;
const settle=()=>new Promise(resolve=>setTimeout(resolve,5));
globalThis.fetch=async url=>{
  reads++;
  assert.match(decodeURIComponent(String(url)),/tx.height>100 AND tx.height<=130.*limit=64/);
  return Response.json({tx_responses:[event(100,'5'),event(131,'7'),{...event(119,'4'),code:5},
    {...event(114,'5'),txhash:'invalid'},event(125,'1'),event(125,'1')]});
};
const first=new ReturnWatch();
first.observe(view(100),grant,change);
assert.equal(Boolean(first.report),false);
const state=()=>JSON.stringify([...saved]);
const before=state();
const later=view(130);
later.ore=2;
later.structs.set('5-1',ship(1,2));
later.connectionCapacity=825000n;
const visit=new ReturnWatch();
visit.observe({...later,account:-1},grant,change);
page.hidden=true;
visit.observe(later,grant,change);
page.hidden=false;
allowed=false;
visit.observe(later,grant,change);
allowed=true;
assert.equal(state(),before,'spectators, hidden tabs and different accounts cannot consume a return');
const partial=view(110);
partial.structs.clear();
visit.observe(partial,grant,change);
assert.equal(state(),before,'a missing lookup is not a lost ship');
visit.observe(later,grant,change);
await settle();
assert.equal(reads,1);
assert.equal(updates,1);
assert.equal(visit.report?.inspect,'5-1');
assert.deepEqual(visit.report?.lines,['Spearpoint · 6 → 2 HP','Spearpoint · 1 → 0 guards','Stored ore · 3 → 2','Grid share · 900 W → 825 W']);
assert.equal(visit.report?.receipts.length,1);
assert.equal(visit.report?.receipts[0].urgent,false);
assert.equal(visit.report?.receipts[0].line,'Vela took 1 ore from Nova.');
assert.equal(remembered(pilot).length,1);
const reload=new ReturnWatch();
reload.observe(later,grant,change);
assert.equal(reload.report,undefined);
reload.observe({...later,address:'other'},grant,change);
assert.equal(reload.report,undefined);
const moved=view(140);
moved.planetId=moved.planet!.Planet.id=moved.fleet!.locationId='2-56';
reload.observe(moved,grant,change);
assert.equal(reload.report,undefined);
assert.equal(reads,1);

saved.clear();
first.away();
const empty=view(130);
empty.fleet!.commandStruct='';
empty.fleet!.space[0]='';
empty.structs.clear();
first.observe(empty,grant,change);
allowed=false;
await settle();
assert.equal(updates,1);
assert.equal(first.report?.rebuild,true);
assert.equal(first.report?.receipts.length,0,'a late reply cannot cross a pilot switch');
assert.equal(remembered(pilot).length,0);
saved.clear();
allowed=true;
const escorts=(height:number,guards:string[])=>{
  const p=view(height);
  p.structs.set('5-1',ship(1,6,guards));
  p.structs.set('5-3',ship(3,3));
  p.structs.set('5-4',ship(4,3));
  p.fleet!.space=['5-2','5-3','5-4'];
  return p;
};
const start=new ReturnWatch(), searches=reads;
start.observe(escorts(100,['5-2','5-3']),grant,change);
const again=new ReturnWatch();
again.observe(escorts(110,['5-3','5-2']),grant,change);
assert.equal(again.report,undefined,'reordering the same assignments changes nothing');
const exchange=new ReturnWatch();
const prior=state();
exchange.observe(escorts(120,['5-3','']),grant,change);
assert.equal(state(),prior,'a partial guard list cannot replace the previous reading');
exchange.observe(escorts(130,['5-4','5-3']),grant,change);
assert.deepEqual(exchange.report?.lines,['Spearpoint · Escort assignment changed']);
assert.equal(exchange.report?.inspect,'5-1','inspect the protected hull, not the former escort');
assert.equal(reads,searches,'a different escort does not establish a battle');

// Removing a ship with no guard assignment changes no other hull or resource.
saved.clear();
const formation=new ReturnWatch();
formation.observe(escorts(100,[]),grant,change);
formation.away();
const baseline=state(), unresolved=escorts(110,[]);
unresolved.structs.delete('5-3');
formation.observe(unresolved,grant,change);
const incomplete=escorts(115,[]);
incomplete.fleet!.air=[];
formation.observe(incomplete,grant,change);
const mismatch=escorts(120,[]);
mismatch.fleet!.space[1]='';
formation.observe(mismatch,grant,change);
assert.equal(state(),baseline,'partial formations cannot replace the last complete roster');
assert.equal(reads,searches);
globalThis.fetch=async()=>{reads++;return Response.json({tx_responses:[]});};
const absent=escorts(130,[]);
absent.fleet!.space[1]='';
absent.structs.delete('5-3');
formation.observe(absent,grant,change);
await settle();
assert.deepEqual(formation.report?.lines,['Gambit · No longer in formation']);
assert.equal(formation.report?.inspect,undefined);
assert.equal(formation.report?.rebuild,undefined);
assert.deepEqual(formation.report?.receipts,[]);
assert.equal(reads,searches+1,'check for direct encounters without inferring an attack');

saved.clear();
new ReturnWatch().observe(escorts(140,[]),grant,change);
const shifted=escorts(150,[]);
shifted.fleet!.space=['5-3','5-2','5-4'];
shifted.structs.get('5-3')!.slot=0;
shifted.structs.get('5-2')!.slot=1;
const swapped=new ReturnWatch();
swapped.observe(shifted,grant,change);
assert.equal(swapped.report,undefined,'moving a ship is not a loss');
const truncated=escorts(160,[]);
truncated.fleet!.space.pop();
truncated.structs.delete('5-4');
const shorter=new ReturnWatch();
shorter.observe(truncated,grant,change);
assert.equal(shorter.report,undefined);
assert.equal(reads,searches+1,'a changed row length is not evidence of a missing ship');
console.log('Return watch · formation changes, damage, cover, cargo, station share, missing reports and late private reads passed.');
