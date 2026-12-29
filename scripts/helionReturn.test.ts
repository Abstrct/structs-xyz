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
const event=(height:number,amount:string,thiefPlayerId=rival,victimPlayerId=pilot)=>({height:String(height),code:0,timestamp:new Date(now-1000).toISOString(),
  txhash:height.toString(16).padStart(64,'A'),events:[{type:'structs.structs.EventOreTheft',
    attributes:[{key:'eventOreTheftDetail',value:JSON.stringify({victimPlayerId,thiefPlayerId,amount})}]}]});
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

// The only change is an unguarded cannon disappearing. A quiet scrap
// and an attack produce the same vacancy until a receipt identifies fire.
function colony(height:number,occupied=true) {
  const p=view(height);
  Object.assign(p.planet!.Planet,{space:[''],air:[],land:[occupied?'5-19':'',''],water:[''],
    spaceSlots:'1',airSlots:'0',landSlots:'2',waterSlots:'1'});
  if (occupied) p.structs.set('5-19',{...ship(19,3),locationId:world,locationType:'planet',ambit:'land',slot:0});
  return p;
}
for (const attack of [false,true]) {
  saved.clear();
  const startReads:number=reads;
  new ReturnWatch().observe(colony(170),grant,change);
  const prior=state(),back=new ReturnWatch();
  const unknown=colony(180),incomplete=colony(181),short=colony(182,false),mismatch=colony(183);
  unknown.structs.delete('5-19');
  Object.assign(incomplete.planet!.Planet,{water:undefined});
  short.planet!.Planet.land.pop();
  mismatch.planet!.Planet.land[0]='';
  for (const p of [unknown,incomplete,short,mismatch,view(184)]) back.observe(p,grant,change);
  assert.equal(state(),prior,'incomplete pads cannot consume the last verified surface');
  assert.equal(reads,startReads);
  const hit={...event(186,'0'),events:[{type:'structs.structs.EventAttack',attributes:[{
    key:'eventAttackDetail',value:JSON.stringify({attackerPlayerId:rival,eventAttackShotDetail:[
      {targetPlayerId:pilot,targetStructId:'5-19',targetStructTypeId:'19',targetDestroyed:true}]})}]}]};
  globalThis.fetch=async()=>{reads++;return Response.json({tx_responses:attack?[hit]:[]});};
  back.observe(colony(190,false),grant,change);
  await settle();
  assert.deepEqual(back.report?.lines,['Lookout · No longer on this world']);
  assert.equal(back.report?.inspect,undefined);
  assert.equal(back.report?.rebuild,undefined);
  assert.deepEqual(back.report?.receipts.map(r=>[r.line,r.urgent]),attack?[['Vela destroyed Lookout.',false]]:[]);
  assert.equal(reads,startReads+1);
}
saved.clear();
new ReturnWatch().observe(colony(170),grant,change);
const changedLayout=colony(190,false),rearranged=new ReturnWatch(),priorReads=reads;
Object.assign(changedLayout.planet!.Planet,{land:[''],landSlots:'1'});
rearranged.observe(changedLayout,grant,change);
assert.equal(rearranged.report,undefined,'do not infer a loss from a resized planet');
assert.equal(reads,priorReads);

// A gain in storage may be a local production credit, even on the block
// a fleet gets home. Attribute only the confirmed part of a mixed gain.
for (const [deployed,returned,seized] of [[false,false,false],[true,false,false],[true,true,false],[true,true,true]]) {
  saved.clear();
  const before=view(200),after=view(210);
  const baselineReads:number=reads;
  if (deployed) Object.assign(before.fleet!,{status:'away',locationId:'2-66'});
  if (deployed && !returned) Object.assign(after.fleet!,{status:'away',locationId:'2-66'});
  after.ore+=3;
  globalThis.fetch=async url=>{
    reads++;
    assert.match(decodeURIComponent(String(url)),/tx.height>200 AND tx.height<=210.*limit=64/);
    return Response.json({tx_responses:[event(207,'5',rival,'1-77'),...(seized?[event(206,'2',pilot,rival)]:[])]});
  };
  new ReturnWatch().observe(before,grant,change);
  const watch=new ReturnWatch();
  watch.observe(after,grant,change);
  await settle();
  assert.equal(reads-baselineReads,returned?1:0);
  assert.deepEqual(watch.report?.lines,['Stored ore · 3 → 6']);
  assert.deepEqual(watch.report?.receipts.map(s=>[s.playerId,s.line,s.urgent]),seized?[[rival,'Nova took 2 ore from Vela.',false]]:[]);
  assert.equal(remembered(pilot).length,seized?1:0);
}
// A cached reading can be patched before the next complete read. Even an
// unchanged refresh that skipped its disk write is a new watch in memory.
for (const mode of ['patch','unchanged','reload']) {
  const quietRefresh=mode!=='patch';
  saved.clear();
  const search:string[]=[];
  globalThis.fetch=async url=>{
    search.push(decodeURIComponent(String(url)));
    return Response.json({tx_responses:[event(112,'3')]});
  };
  let watch=new ReturnWatch();
  watch.observe(view(100),grant,change);
  const initial=state();
  const checkpoint=quietRefresh?105:100;
  const cached=view(checkpoint);
  watch.observe(cached,grant,change);
  assert.equal(state(),initial,'unchanged short refresh skips the disk write');
  watch.away();
  if (mode==='reload') watch=new ReturnWatch();
  if (quietRefresh) watch.observe(cached,grant,change);
  cached.ore=0;
  cached.structs.get('5-2')!.health=1;
  watch.observe(cached,grant,change);
  assert.equal(search.length,0,'a patched cache cannot confirm a return');
  assert.ok(!Boolean(watch.report));
  watch.observe({...cached,readHeight:120,readAt:view(120).readAt,gridPending:quietRefresh,connectionCapacity:0n},grant,change);
  await settle();
  assert.equal(search.length,1);
  assert.ok(search[0].includes('tx.height>'+checkpoint+' AND tx.height<=120'));
  const report=watch.report;
  assert.ok(report);
  assert.match(report.lines[0],/3 → 1 HP/);
  assert.equal(report.lines[1],'Stored ore · 3 → 0');
  assert.deepEqual(report.lines.slice(2),quietRefresh?[]:['Grid share · 900 W → 0 W'],
    'only a verified zero share belongs in the report');
  assert.equal(report.receipts[0].line,'Vela took 3 ore from Nova.');
}

// A page hide or disconnect while the search is pending gets one retry.
// A late first response must not replace the second, or consume its marker.
for (const scenario of ['resume','reload','offset','interrupted twice']) {
  saved.clear();
  const outbound=view(300),arrival=view(320);
  Object.assign(outbound.fleet!,{status:'away',locationId:'2-66'});
  arrival.ore=5;
  const pending:{signal:AbortSignal;finish:(amount:string)=>void}[]=[];
  globalThis.fetch=async (url,opts)=>new Promise<Response>(resolve=>{
    const to=scenario==='offset' && pending.length?330:320;
    assert.ok(decodeURIComponent(String(url)).includes('tx.height>300 AND tx.height<='+to));
    pending.push({signal:opts!.signal!,finish:amount=>resolve(Response.json({tx_responses:[event(312,amount,pilot,rival)]}))});
  });
  const start=new ReturnWatch();
  start.observe(outbound,grant,change);
  start.away();
  start.observe(arrival,grant,change);
  start.observe(arrival,grant,change);
  assert.equal(pending.length,1);
  start.away();
  assert.ok(pending[0].signal.aborted);
  const back=scenario==='resume'?start:new ReturnWatch();
  back.observe(view(310),grant,change);
  assert.equal(pending.length,1,'Wait for the original return height');
  const resumed=scenario==='offset'?view(330):arrival;
  back.observe(resumed,grant,change);
  assert.equal(pending.length,2);
  pending[0].finish('99');
  await settle();
  assert.deepEqual(back.report?.receipts || [],[]);
  if (scenario==='offset') assert.equal(back.report,undefined,'No net change until a receipt is verified');
  if (scenario==='interrupted twice') back.away();
  pending[1].finish('2');
  await settle();
  assert.deepEqual(remembered(pilot).map(c=>c.line),scenario==='interrupted twice'?[]:['Nova took 2 ore from Vela.']);
  if (scenario==='offset') assert.deepEqual(back.report?.lines,['Stored ore · 3']);
  new ReturnWatch().observe({...view(340),ore:resumed.ore},grant,change);
  assert.equal(pending.length,2,'A second interruption must not cause an endless reload loop');
}

// Change scope before the new colony has even loaded. No previous watch
// can be presented or completed for that account, world or fleet.
for (const changeOf of [{address:'other'},{account:1},{planetId:'2-77'},{fleetId:'9-77'}]) {
  saved.clear();
  const watch=new ReturnWatch();
  let signal:AbortSignal|undefined;
  globalThis.fetch=async (_url,opts)=>{
    signal=opts!.signal!;
    return Response.json({tx_responses:[event(312,'1')]});
  };
  watch.observe(view(300),grant,change);
  watch.away();
  watch.observe({...view(320),ore:2},grant,change);
  assert.ok(watch.unread);
  watch.observe({...view(330),structs:new Map(),...changeOf},grant,change);
  assert.ok(signal?.aborted);
  assert.equal(watch.report,undefined);
  assert.equal(watch.unread,false);
  await settle();
  assert.deepEqual(remembered(pilot),[]);
}
console.log('Return watch · formation, installations, damage, cargo, share, interrupted history and partial scope changes passed.');
