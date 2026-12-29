import assert from 'node:assert/strict';
import type { PlayerState, OwnedStruct } from '../src/game/empire';
import type { RawFleet, RawPlayer } from '../src/chain/lcd';
import { txEvents } from '../src/chain/live';
import { store } from '../src/chain/store';
import { harborBeats, intervention } from '../src/game/harborBattle';
import type { Craft } from '../src/gfx/voyage';
import { ReturnWatch, missedEncounters, vacantPad } from '../src/game/helionReturn';
import type { TxJob } from '../src/wallet/queue';
import { releasedShift } from '../src/game/raidHome';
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
assert.equal(visit.report?.station,'4-1');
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
const berth=formation.report?.vacancies?.[0];
assert.ok(berth);
const homeFleet=(p:PlayerState)=>{
  Object.assign(p.planet!.Planet,{status:'active'});
  Object.assign(p.fleet!,{locationType:'planet'});
  return p;
};
homeFleet(absent);
assert.equal(vacantPad(absent,berth,[])?.id,fleet+':space:1');
assert.equal(vacantPad({...absent,account:-1},berth,[]),undefined);
assert.equal(vacantPad({...absent,playerId:rival},berth,[]),undefined);
assert.equal(vacantPad(homeFleet(escorts(140,[])),berth,[]),undefined,'the former escort has returned');
for (const state of ['reserved','pending purchase','new ship','wreck','unresolved','resized','away','lost command']) {
  const p=structuredClone(absent),jobs:TxJob[]=[];
  if (state==='reserved' || state==='pending purchase') jobs.push({status:'pending',account:0,playerId:pilot,msgs:[{
    typeUrl:'/structs.structs.'+(state==='reserved'?'MsgStructBuildInitiate':'MsgFleetDepotBuy'),
    value:{structTypeId:'3',operatingAmbit:'space',slot:1,playerId:pilot},
  }]} as unknown as TxJob);
  if (['new ship','wreck','unresolved'].includes(state)) {
    p.fleet!.space[1]='5-55';
    if (state!=='unresolved') p.structs.set('5-55',{...ship(3,3),id:'5-55',destroyed:state==='wreck'});
  }
  if (state==='resized') p.fleet!.space.push('');
  if (state==='away') Object.assign(p.fleet!,{status:'away',locationId:'2-91'});
  if (state==='lost command') p.structs.get('5-1')!.destroyed=true;
  assert.equal(vacantPad(p,berth,jobs),undefined,state);
}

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

// Production usually reads the command ship after the regular berths.
// Both damage and an empty berth must survive a crowded four-line summary.
for (const lost of [false,true]) {
  const reports=[];
  for (const reverse of [false,true]) {
    saved.clear();
    const watch=new ReturnWatch();
    watch.observe(escorts(100,['5-2']),grant,change);
    watch.away();
    const next=escorts(130,[]);
    next.ore=0;
    for (const s of next.structs.values()) s.health=s.id==='5-3'?1:2;
    if (lost) {
      next.fleet!.commandStruct='';
      next.structs.delete('5-1');
    }
    if (reverse) next.structs=new Map([...next.structs].reverse());
    watch.observe(next,grant,change);
    await settle();
    const report=watch.report!;
    assert.equal(report.inspect,lost?'5-3':'5-1');
    assert.equal(!!report.rebuild,lost);
    assert.equal(report.lines[0],lost?'Flagship berth empty':'Spearpoint · 6 → 2 HP');
    assert.ok(report.lines.slice(0,4).includes('Stored ore · 3 → 0'));
    assert.equal(report.lines.length,lost?5:6);
    reports.push(report);
  }
  assert.deepEqual(reports[0],reports[1]);
}

// The only change is an unguarded cannon disappearing. A quiet scrap
// and an attack produce the same vacancy until a receipt identifies fire.
function colony(height:number,occupied=true) {
  const p=view(height);
  Object.assign(p.planet!.Planet,{space:[''],air:[],land:[occupied?'5-19':'',''],water:[''],
    spaceSlots:'1',airSlots:'0',landSlots:'2',waterSlots:'1'});
  if (occupied) p.structs.set('5-19',{...ship(19,3),locationId:world,locationType:'planet',ambit:'land',slot:0});
  return p;
}

// Follow the refinery across the interruption, even with an idle extractor
// closer to the camera. A stale machine may not inherit the old shift.
function withRigs(height:number,held=false) {
  const p=colony(height,false);
  p.steps=new Map();
  p.day={day:'10',deadline:String(Math.floor(now/1000)+3600)} as PlayerState['day'];
  p.online=true;
  const planet=p.planet!.Planet;
  Object.assign(planet,{water:['5-15'],land:['5-14',''],locationListCount:held?'1':'0',
    locationListStart:held?'9-999':'',locationListLast:held?'9-999':''});
  for (const [i,ambit] of [[14,'land'],[15,'water']] as const) {
    const s={...ship(i,3),locationId:world,locationType:'planet',slot:0,ambit,online:false};
    p.structs.set(s.id,s);
    p.steps.set(s.id,{structId:s.id,playerId:pilot,planetId:world,kind:i-13,required:i===14?3:6,
      progress:i===14?0:5,attempt:'2',underRaid:held,hasOre:true,nextStep:i===14?1:6,online:false,solvedToday:false,
      job:null,activationBlocker:'',submissionBlocker:'inactive',firstLegalHeight:'0'});
  }
  return p;
}
for (const scenario of ['idle','credited','held','visitor','ambiguous','expired','new day','lost','other attempt','stale','reassigned']) {
  saved.clear();
  const old=withRigs(100,true), next=withRigs(130);
  const s=next.steps.get('5-15')!;
  if (scenario==='held') s.underRaid=true;
  if (scenario==='visitor') next.planet!.Planet.locationListStart='9-881';
  if (scenario==='ambiguous') next.planet!.Planet.locationListCount='';
  if (scenario==='credited') Object.assign(s,{solvedToday:true,progress:0});
  if (scenario==='expired') next.day!.deadline='1';
  if (scenario==='new day') next.day!.day='11';
  if (scenario==='lost') next.structs.get(s.structId)!.destroyed=true;
  if (scenario==='other attempt') s.attempt='3';
  if (scenario==='stale') next.retainedSteps=new Set([s.structId]);
  if (scenario==='reassigned') s.activationBlocker='bound_elsewhere';
  new ReturnWatch().observe(old,grant,change);
  const watch=new ReturnWatch();
  watch.observe(next,grant,change);
  if (!['idle','credited'].includes(scenario)) {
    assert.equal(watch.report?.shift,undefined,scenario);
    continue;
  }
  const {shift,lines}=watch.report!;
  assert.equal(shift?.id,'5-15');
  assert.deepEqual(lines,[scenario==='idle'?'Orbit clear · Greybox at 5/6':'Greybox · Step credited']);
  assert.equal(releasedShift(next,shift,now)?.step,s);
  next.planet!.Planet.locationListStart='9-24';
  assert.equal(releasedShift(next,shift,now),undefined,'a new arrival cancels the shortcut');
}
for (const gap of ['late','retained','cold','lost','other attempt','new visitor','reload','different world']) {
  saved.clear();
  const prior=withRigs(100,true), back=withRigs(130), next=withRigs(131);
  new ReturnWatch().observe(prior,grant,change);
  let watch=new ReturnWatch();
  if (gap==='retained') back.retainedSteps=new Set(['5-15']);
  else if (gap==='cold') {back.day=null;back.steps.clear();}
  else back.steps.get('5-15')!.underRaid=true;
  const requests:number=reads;
  watch.observe(back,grant,change);
  assert.equal(watch.report?.shift,undefined,gap);
  if (gap==='reload') {watch.away();watch=new ReturnWatch();}
  if (gap==='lost') next.structs.get('5-15')!.destroyed=true;
  if (gap==='other attempt') next.steps.get('5-15')!.attempt='3';
  if (gap==='new visitor') next.planet!.Planet.locationListStart='9-88';
  if (gap==='different world') next.planetId='2-92';
  watch.observe(next,grant,change);
  watch.observe(withRigs(132),grant,change);
  if (['late','retained','cold','reload'].includes(gap)) {
    assert.equal(watch.report?.shift?.id,'5-15',gap);
    assert.deepEqual(watch.report?.lines,['Orbit clear · Greybox at 5/6']);
    assert.equal(reads,requests,'waiting for a shift does not retry history');
  } else assert.equal(watch.report?.shift,undefined,gap);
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
  const landing=homeFleet(colony(190,false)), pad=back.report!.vacancies![0];
  assert.equal(vacantPad(landing,pad,[])?.id,world+':land:0');
  landing.planet!.Planet.landSlots='3';
  assert.equal(vacantPad(landing,pad,[]),undefined,'a changed capacity closes the route even with an old row');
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

for (const condition of ['legacy watch','wrong layer','wrong slot','occupied','more than one loss']) {
  saved.clear();
  const then=colony(170), next=colony(190,false);
  if (condition==='more than one loss') {
    then.planet!.Planet.land[1]='5-20';
    then.structs.set('5-20',{...ship(20,3),locationId:world,locationType:'planet',ambit:'land',slot:1});
  }
  new ReturnWatch().observe(then,grant,change);
  const key=[...saved.keys()][0], watch=JSON.parse(saved.get(key)!);
  const old=watch.hulls.find((h:{id:string})=>h.id==='5-19');
  if (condition==='legacy watch') {delete old.slot;delete old.ambit;}
  if (condition==='wrong layer') old.ambit='space';
  if (condition==='wrong slot') old.slot='0';
  if (condition==='occupied') {
    next.planet!.Planet.land[0]='5-20';
    next.structs.set('5-20',{...ship(20,3),locationId:world,locationType:'planet',ambit:'land',slot:0});
  }
  saved.set(key,JSON.stringify(watch));
  const back=new ReturnWatch();
  back.observe(next,grant,change);
  await settle();
  assert.ok(back.report?.lines[0].includes('No longer on this world'),condition);
  assert.equal(back.report?.vacancies,undefined,condition);
}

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
  assert.equal(report.lines[0],'Stored ore · 3 → 0');
  assert.match(report.lines[1],/3 → 1 HP/);
  assert.deepEqual(report.lines.slice(2),quietRefresh?[]:['Grid share · 900 W → 0 W'],
    'only a verified zero share belongs in the report');
  assert.equal(report.receipts[0].line,'Vela took 3 ore from Nova.');
}

// An unavailable record is different from a search without a match.
// A manual retry cannot turn a later live raid into last night's culprit.
for (const scenario of ['missing','searched','partial'] as const) {
  saved.clear();
  const watch=new ReturnWatch(),queries:string[]=[];
  const item=event(112,'1');
  let retry=false;
  globalThis.fetch=async url=>{
    const q=decodeURIComponent(String(url));
    queries.push(q);
    if (retry) return Response.json({tx_responses:[event(165,'9'),{...item,events:[null]},item]});
    if (scenario==='missing' || q.includes('message.action')) return new Response('',{status:503});
    if (scenario==='partial') return Response.json({tx_responses:[item],total:'4'});
    return Response.json({tx_responses:[]});
  };
  const after={...view(130),ore:2};
  watch.observe(view(100),grant,change);
  watch.away();
  watch.observe(after,grant,change);
  const report=watch.report!;
  assert.equal(report.history,'checking');
  assert.deepEqual(report.lines,['Stored ore · 3 → 2']);
  assert.ok(!watch.check(after,report,grant,change),'No second request while checking');
  await settle();
  assert.equal(report.history,scenario);
  assert.equal(report.receipts.length,scenario==='partial'?1:0);
  const recent={...view(170),ore:1};
  watch.observe(recent,grant,change);
  for (const difference of [{account:1},{address:'elsewhere'},{playerId:rival},{planetId:'2-77'},{fleetId:'9-89'},{readHeight:101}])
    assert.ok(!watch.check({...recent,...difference},report,grant,change));
  assert.ok(!watch.check(recent,{...report},grant,change));
  assert.ok(!watch.check(recent,report,()=>false,change));
  assert.equal(queries.length,scenario==='partial'?3:1);
  retry=true;
  assert.ok(watch.check(recent,report,grant,change));
  assert.ok(!watch.check(recent,report,grant,change));
  await settle();
  assert.equal(report.history,'partial','Unreadable entries do not bury a good one');
  assert.deepEqual(report.receipts.map(s=>s.line),['Vela took 1 ore from Nova.']);
  assert.deepEqual(report.lines,['Stored ore · 3 → 2']);
  assert.ok(queries.every(q=>q.includes('tx.height>100 AND tx.height<=130')));
  globalThis.fetch=async()=>Response.json({tx_responses:[item]});
  assert.ok(watch.check(recent,report,grant,change));
  await settle();
  assert.equal(report.history,'found');
  assert.equal(report.receipts.length,1);
  assert.equal(remembered(pilot).length,1);
  assert.ok(!watch.check(recent,report,grant,change));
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
// A second visitor destroyed the raider. The earlier shot in the same
// transaction must never be replayed, or credited to the planet's owner.
const front='9-66',flag='5-66',helper='1-77';
const visitor={id:front,owner:rival,commandStruct:flag,status:'away',locationId:world,locationType:'planet'} as RawFleet;
store.fleets.set(front,visitor);
const lyra={id:helper,name:'Lyra',fleetId:'9-77'} as RawPlayer;
store.players.set(helper,lyra);
const old={planet:world,front,flag,raider:rival};
const home=view(420),out=view(400);
out.planet!.Planet.locationListStart=front;
const fatal={targetPlayerId:rival,targetStructId:flag,targetStructTypeId:'1',targetStructLocationId:front,
  targetStructLocationType:'fleet',targetStructOperatingAmbit:'space',targetDestroyed:true,
  targetHealthBefore:'2',targetHealthAfter:'0',damage:'2'};
const attack={attackerPlayerId:helper,attackerStructId:'5-77',attackerStructTypeId:'1',
  attackerStructLocationId:lyra.fleetId,attackerStructLocationType:'fleet',attackerStructOperatingAmbit:'space',
  attackerHealthBefore:'6',weaponSystem:'primaryWeapon',weaponControl:'guided',eventAttackShotDetail:[fatal]};
const defeated={planetId:world,fleetId:front,status:'attackerDefeated'};
const typed=(kind:string,data:object)=>({type:'structs.structs.Event'+kind,
  attributes:[{key:'event'+kind+'Detail',value:JSON.stringify(data)}]});
const priorHit=typed('Attack',{...attack,eventAttackShotDetail:[
  {...fatal,targetDestroyed:false,targetHealthBefore:'4',targetHealthAfter:'2'}]});
const raid=typed('Raid',defeated),hit=typed('Attack',attack);
const end={...event(410,'0'),events:[priorHit,raid,hit]};
const tx={hash:end.txhash,height:410,time:now,...txEvents(end)};
assert.deepEqual(harborBeats(home,tx),[]);
assert.equal(intervention(out,tx,old),undefined,'the same visitor is still first');
for (const bad of [{flag:''},{flag:'5-88'},{front:'9-88'},{raider:'1-88'},{planet:'2-88'}])
  assert.equal(intervention(home,tx,{...old,...bad}),undefined);
for (const events of [
  [hit],[raid],[raid,raid,hit],[raid,hit,hit],
  ...[{status:'attackerRetreated'},{fleetId:'9-99'},{planetId:'2-99'}].map(r=>[typed('Raid',{...defeated,...r}),hit]),
  ...[{attackerPlayerId:pilot},{attackerPlayerId:rival},{attackerPlayerId:''},{attackerStructLocationId:fleet},
    {attackerStructLocationId:front},{attackerHealthBefore:'0'},{eventAttackShotDetail:[fatal,fatal]}]
    .map(a=>[raid,typed('Attack',{...attack,...a})]),
  ...[{targetStructTypeId:'2'},{targetStructLocationId:'9-33'},{targetPlayerId:''},{targetDestroyed:false},
    {targetHealthBefore:''},{targetHealthAfter:'1'},{damage:'1'},{evaded:true},{blocked:true}]
    .map(s=>[raid,typed('Attack',{...attack,eventAttackShotDetail:[{...fatal,...s}]})]),
]) assert.equal(intervention(home,{...tx,...txEvents({events})},old),undefined);

async function returnHome(rows:unknown[],next=home) {
  saved.clear();
  globalThis.fetch=async()=>{reads++;return Response.json({tx_responses:rows});};
  new ReturnWatch().observe(out,grant,change);
  const watch=new ReturnWatch();
  watch.observe(next,grant,change);
  await settle();
  return watch;
}
const active=view(420);
Object.assign(active.planet!.Planet,{status:'active',locationListStart:lyra.fleetId,locationListCount:'1'});
// A commander who stays at the harbor gets the same decisive hit. The
// old flagship and the new queue can reach the screen several reads apart.
{
  saved.clear();
  const checks=reads,watch=new ReturnWatch();
  watch.observe({...view(390),connectionCapacity:500000n},grant,change);
  watch.away();
  watch.observe(out,grant,change);
  const night=watch.report;
  assert.deepEqual(night?.lines,['Grid share · 500 W → 900 W']);
  watch.witness(tx);
  store.fleets.delete(front);
  watch.observe({...out,readHeight:411},grant,change);
  watch.observe(active,grant,change);
  await settle();
  assert.equal(Boolean(watch.sighting),false,'the promoted visitor has not yet been verified');
  store.fleets.set(lyra.fleetId,{...visitor,id:lyra.fleetId,owner:helper,commandStruct:'5-77'});
  watch.observe({...active,planet:{Planet:{...active.planet!.Planet,locationListCount:'0'}}},grant,change);
  await settle();
  assert.equal(Boolean(watch.sighting),false,'the visitor list and count still disagree');
  watch.observe(active,grant,change);
  await settle();
  assert.equal(watch.sighting?.unread,true);
  assert.deepEqual(watch.sighting?.lines,['Lyra destroyed Vela’s flagship.']);
  assert.deepEqual(watch.sighting?.intervention,intervention(active,tx,old));
  assert.deepEqual(watch.sighting?.receipts,[]);
  assert.equal(watch.report,night,'the new sighting leaves the prior return intact');
  assert.deepEqual(remembered(pilot),[]);
  const seen=watch.sighting!;
  seen.unread=false;
  watch.witness(tx);
  watch.observe({...active,readHeight:421},grant,change);
  await settle();
  assert.equal(watch.sighting,seen);
  assert.equal(watch.sighting.unread,false);
  watch.observe({...active,address:'other'},grant,change);
  assert.equal(watch.sighting,undefined,'a new account cannot inherit a local sighting');
  store.fleets.set(front,visitor);
  for (const changes of [
    [{...tx,height:399}], [{...tx,time:now-70000}], [{...tx,...txEvents({events:[hit]})},{...tx,...txEvents({events:[raid]})}],
    [{...tx,...txEvents({events:[raid,priorHit]})}], [{...tx,...txEvents({code:2,events:[raid,hit]})}],
  ]) {
    saved.clear();
    const live=new ReturnWatch();
    live.observe(out,grant,change);
    for (const event of changes) live.witness(event);
    live.observe(active,grant,change);
    await settle();
    assert.equal(live.sighting,undefined,'only a matching defeat and fatal shot in one fresh receipt qualify');
  }
  saved.clear();
  const leaving=new ReturnWatch();
  leaving.observe(out,grant,change);
  leaving.witness(tx);
  leaving.observe(active,grant,change);
  leaving.away();
  await settle();
  assert.equal(leaving.sighting,undefined,'leaving during verification retires the pending hit');
  assert.equal(reads,checks,'live observation never launches a history search');
  store.fleets.delete(lyra.fleetId);
}
// No cargo changed hands and nobody fired. Only a recorded withdrawal
// identifies who left. Another pilot can already be first in orbit.
const move=(where:object)=>({...end,events:[typed('Raid',{status:'attackerRetreated',planetId:world,fleetId:front,...where})]});
for (const record of [move({}),end]) {
  saved.clear();
  globalThis.fetch=async()=>new Response('',{status:503});
  new ReturnWatch().observe(out,grant,change);
  const watch=new ReturnWatch();
  watch.observe(active,grant,change);
  await settle();
  const report=watch.report!;
  assert.deepEqual(report.lines,['The first fleet in orbit changed.']);
  globalThis.fetch=async()=>Response.json({tx_responses:[record]});
  assert.ok(watch.check(active,report,grant,change));
  await settle();
  assert.deepEqual(report.lines,[record===end?'Lyra destroyed Vela’s flagship.':'Vela withdrew from orbit.']);
}
for (const status of ['attackerRetreated','5',5]) {
  const withdrawn=await returnHome([move({status})],active);
  assert.deepEqual(withdrawn.report?.lines,['Vela withdrew from orbit.']);
  assert.equal(withdrawn.report?.history,'found');
  assert.equal(withdrawn.report?.intervention,undefined);
  assert.deepEqual(withdrawn.report?.receipts,[]);
  assert.deepEqual(remembered(pilot),[]);
}
for (const bad of [{fleetId:'9-88'},{planetId:'2-87'},{status:'attackerDefeated'},{status:'raidSuccessful'}])
  assert.equal((await returnHome([move(bad)])).report,undefined);
for (const mode of ['empty','withdrawal','wrong orbit','same ore'] as const) {
  saved.clear();
  const prior=view(400);
  Object.assign(prior.fleet!,{locationId:'2-66',status:'away'});
  const watch=new ReturnWatch();
  watch.observe(prior,grant,change);
  watch.away();
  const record=mode==='empty'?event(410,'0',pilot,rival):
    move({fleetId:fleet,planetId:mode==='withdrawal'?'2-66':'2-77'});
  globalThis.fetch=async()=>Response.json({tx_responses:mode==='same ore'?[]:[record]});
  watch.observe(view(420),grant,change);
  await settle();
  if (mode==='empty') {
    assert.deepEqual(watch.report?.receipts.map(c=>c.line),['Nova left without ore.']);
    assert.deepEqual(watch.report?.receipts[0].cargo,{loss:false,amount:'0'});
  } else if (mode==='withdrawal') assert.deepEqual(watch.report?.lines,['Your fleet withdrew.']);
  else assert.equal(watch.report,undefined);
}
const rescued=await returnHome([end],active);
assert.ok(rescued.unread);
assert.deepEqual(rescued.report?.lines,['Lyra destroyed Vela’s flagship.']);
assert.deepEqual(rescued.report?.receipts,[]);
assert.deepEqual(remembered(pilot),[]);
const clip=rescued.report!.intervention!;
assert.equal(clip.beats.length,1);
assert.equal(clip.beats[0].id,end.txhash.toUpperCase()+':1:0');
assert.equal(clip.height,410);
Object.defineProperty(globalThis,'window',{value:{addEventListener(){}},configurable:true});
const {HarborBattle}=await import('../src/gfx/harborBattle');
const {Scene,Group,Mesh}=await import('three');
const stage=new HarborBattle(new Scene(),()=>{throw Error('unexpected fit');},()=>{});
const models=new Map([clip.beats[0].from,clip.beats[0].to].map(a=>[a.location,{
  root:new Group(),body:new Mesh(),height:1,fx:{uFlash:{value:0},uShade:{value:1}},typeId:1,flag:a.id,air:true,health:3,
} as Craft]));
stage.replay(clip);
assert.equal(stage.title,'Lyra fires');
assert.equal(stage.caption,'Lyra’s Spearpoint → Vela’s Spearpoint');
assert.match(stage.label,/Replay/);
stage.draw(models,.9,false);
assert.equal(stage.title,'Vela’s flagship lost');
assert.match(stage.caption,/Lyra’s Spearpoint → Vela’s Spearpoint · 2\s→\s0\sHP/);
assert.equal(models.get(front)?.health,0);
store.players.set(helper,{...lyra,name:helper});
assert.equal(stage.title,'Spearpoint destroyed','An ID-only shooter keeps the anonymous headline');
store.players.set(helper,lyra);
stage.stop();
stage.replay({height:clip.height,beats:clip.beats});
stage.landed=true;
assert.equal(stage.title,'Spearpoint destroyed','Ordinary replays keep the original outcome');
stage.stop();
assert.deepEqual([...models.values()].map(m=>m.health),[3,3],'restore the live poses and HP');
assert.equal(stage.fallen.size,0);
assert.equal(stage.recent,undefined);
assert.equal(stage.reports(active),active);
assert.equal(active.planet!.Planet.locationListStart,lyra.fleetId);
stage.dispose();
Reflect.deleteProperty(globalThis,'window');
const mixed=await returnHome([end,event(408,'1')],{...home,ore:2});
assert.deepEqual(mixed.report?.lines,['Stored ore · 3 → 2','Lyra destroyed Vela’s flagship.']);
assert.deepEqual(mixed.report?.receipts.map(s=>s.line),['Vela took 1 ore from Nova.']);
assert.deepEqual(remembered(pilot).map(s=>s.playerId),[rival]);
{
  // A busy port can push the whole battle off the global first page.
  // Keep messages together when one receipt appears on both searches.
  const attack={type:'structs.structs.EventAttack',attributes:[{key:'eventAttackDetail',value:JSON.stringify({
    attackerPlayerId:rival,eventAttackShotDetail:[{targetPlayerId:pilot,targetStructId:'5-1',targetStructTypeId:'1'}]})}]};
  const burst=Array.from({length:12},(_,i)=>({...event(450+i,'0'),events:[attack]}));
  const unrelated=Array.from({length:64},(_,i)=>event(600-i,'7','1-86','1-87'));
  const queries:string[]=[];
  globalThis.fetch=async input=>{
    const url=new URL(String(input)),q=url.searchParams.get('query')!;
    queries.push(q);
    assert.match(q,/^tx.height>400 AND tx.height<=600/);
    assert.doesNotMatch(q,/\d+-\d+/);
    if (queries.length===1) return Response.json({tx_responses:unrelated});
    assert.equal(url.searchParams.get('limit'),'32');
    if (q.includes('MsgStructAttack')) return Response.json({tx_responses:[...burst,end]});
    assert.match(q,/MsgPlanetRaidComplete/);
    return Response.json({tx_responses:[{...end,txhash:end.txhash.toLowerCase()},event(408,'1')]});
  };
  const ctl=new AbortController();
  const found=await missedEncounters(home,400,600,ctl.signal);
  assert.ok(found && !found.partial);
  const {items:rows,shots}=found;
  assert.equal(queries.length,3);
  assert.equal(rows.length,8);
  assert.equal(rows[2].line,'Vela took 1 ore from Nova.','the three visible rows include the theft');
  assert.ok(rows.every(r=>!r.urgent));
  assert.equal(shots.filter(t=>t.height===410).length,1,'overlapping results cannot create a second visitor kill');
  assert.ok(intervention(home,shots.find(t=>t.height===410)!,old));
  const calls:string[]=[];
  globalThis.fetch=async input=>{
    const q=decodeURIComponent(String(input));calls.push(q);
    if (q.includes('MsgStructAttack')) throw Error('No index');
    if (q.includes('MsgPlanetRaidComplete')) return new Response('',{status:503});
    return Response.json({tx_responses:[event(408,'1')],total:'30'});
  };
  const incomplete=await missedEncounters(home,400,600,ctl.signal);
  assert.ok(incomplete?.partial);
  assert.deepEqual(incomplete.items.map(r=>r.line),['Vela took 1 ore from Nova.']);
  assert.equal(calls.length,3,'a short server page with more history still gets bounded follow-ups');
  saved.clear();
  const watch=new ReturnWatch(), next={...view(600),ore:2};
  new ReturnWatch().observe(view(400),grant,change);
  watch.observe(next,grant,change);
  await settle();
  const report=watch.report!;
  assert.equal(report.history,'partial');
  globalThis.fetch=async()=>Response.json({tx_responses:burst});
  assert.ok(watch.check(next,report,grant,change));
  await settle();
  assert.equal(report.receipts.length,8);
  assert.equal(report.receipts[2].line,'Vela took 1 ore from Nova.');
  globalThis.fetch=async input=>{
    if (String(input).includes('message.action')) ctl.abort();
    return Response.json({tx_responses:[event(408,'1')],total:'7'});
  };
  assert.equal(await missedEncounters(home,400,600,ctl.signal),undefined,'switching pilots discards both sets of results');
}
for (const rows of [[],[end,{...event(411,'1'),events:end.events}],
  [{...end,code:4}],[{...end,events:[raid]},{...event(411,'0'),events:[hit]}]])
  assert.equal((await returnHome(rows)).report,undefined,'ambiguous, failed, split or absent receipts');
store.players.set(helper,{...lyra,fleetId:'9-99'});
assert.equal((await returnHome([end])).report,undefined,'stale shooter identity');
store.players.delete(helper);
assert.deepEqual((await returnHome([end])).report?.lines,['A visitor destroyed Vela’s flagship.']);
const count=reads;
for (const stale of [{commandStruct:''},{locationId:'2-99'},{locationListForward:'9-88'}]) {
  store.fleets.set(front,{...visitor,...stale});
  assert.equal((await returnHome([end])).report,undefined);
}
assert.equal(reads,count,'an unidentified ship or stale visitor alone never starts a history search');
console.log('Return watch · formation, installations, damage, cargo, share, interrupted history, scope changes and visiting fleet replay passed.');
