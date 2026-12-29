/** Live story decisions use current player reads, never Helion's scripted actors or outcomes. */
import assert from 'node:assert/strict';
import type { ProductionView, WorkView } from '../src/chain/lcd';
import { typeOf } from '../src/data/catalogue';
import type { OwnedStruct, PlayerState } from '../src/game/empire';
import { landingSource, observeVoyage, stepMatches, voyage, type VoyageChange } from '../src/game/voyage';
import type { TxJob } from '../src/wallet/queue';

const now = 6_640_000, deadline = 10_000_000, home = '2-80', target = '2-81';
function unit(p:PlayerState, typeId:number, patch:Partial<OwnedStruct>={}) {
  const u = {id:'5-'+typeId, typeId, type:typeOf(typeId), locationId:typeId<14?p.fleetId:p.planetId,
    health:typeId===1 ? 2 : 1, materialized:true, built:true, online:typeId===1, destroyed:false, ...patch} as OwnedStruct;
  p.structs.set(u.id,u);
  return u;
}
function read(n=1) {
  const playerId = '1-'+n, fleetId = '9-'+n;
  const p = {
    playerId, fleetId, planetId:home, account:0, online:true, ore:6, alpha:1_000_000n,
    load:0n, structsLoad:50_000n, capacity:1_000_000n, connectionCapacity:0n, readHeight:100, readAt:now,
    planet:{Planet:{id:home, owner:playerId, status:'active', locationListCount:'0', locationListStart:'', land:['','']},
      gridAttributes:{ore:'5'}},
    fleet:{id:fleetId, owner:playerId, commandStruct:'5-1', locationType:'planet', locationId:home, status:'onStation'},
    structs:new Map(), steps:new Map(), builds:new Map(), day:{day:'4', deadline:'10000', rules:{mineSteps:3, refineSteps:6}},
  } as unknown as PlayerState;
  unit(p,1);
  return p;
}
function refine(p:PlayerState, extra:Partial<ProductionView>={}) {
  const rig = unit(p,15);
  const step = {playerId:p.playerId, planetId:p.planetId, structId:rig.id, kind:2, required:6, progress:5,
    online:false, underRaid:false, solvedToday:false, job:null, ...extra} as ProductionView;
  p.steps.set(rig.id,step);
  return step;
}
function order(name:string, patch={}) {
  return {playerId:'1-1', status:'pending', msgs:[{typeUrl:'/structs.structs.Msg'+name, value:{}}], ...patch} as unknown as TxJob;
}
const paths = (p:PlayerState, jobs:TxJob[]=[]) => voyage(p,jobs,now).flatMap(b=>b.choices.map(c=>c.path));
const find = (p:PlayerState, id:string, time=now) => voyage(p,[],time).find(b=>b.id===id)!;
const visitor = (p:PlayerState) => { p.planet!.Planet.locationListStart='9-77'; };
const sail = (p:PlayerState) => { Object.assign(p.fleet!,{status:'away',locationId:target}); };

{
  const p=read();
  p.ore=0;
  assert.equal(voyage(p,[],now)[0].id,'mine');
  assert.equal(find(p,'mine').choices[0].path,'/command/mine');
  assert.equal(find(p,'mine').choices[1].path,'/command/home','a quiet first colony opens its pads');
  p.planet!.Planet.land[0]='5-999';
  assert.equal(find(p,'mine').title,'Checking the sites','an unread occupant could be the missing rig');
  p.planet!.Planet.owner='1-77';
  assert.deepEqual(voyage(p,[],now).map(b=>b.id),['sync']);
  p.planet=null;
  assert.equal(voyage(p,[],now)[0].id,'sync','an unread home is not a new player');
  p.planetId='';
  assert.equal(voyage(p,[],now)[0].id,'landing');
  assert.equal(voyage(p,[order('PlanetExplore')],now)[0].choices[0].path,'/ops/queue');
  const guest=voyage({...p,name:p.playerId,account:-1},[],now)[0];
  assert.equal(guest.choices[0].path,'/pilots');
  assert.doesNotMatch(JSON.stringify(guest.facts),/\b\d+-\d+\b/);
}
{
  const p=read();
  p.ore=0;
  p.fleet!.commandStruct='';
  p.structs.clear();
  visitor(p);
  const front=voyage(p,[],now)[0];
  assert.equal(front.id,'orbit','a present fleet precedes the missing flagship even with no ore at stake');
  assert.doesNotMatch(front.title+' '+front.line,/attack|hostile|destroy|stole/i);
  assert.deepEqual(front.choices.map(c=>c.path),['/planet/'+home,'/command/'+p.playerId]);
  p.planet!.Planet.locationListStart='';
  const quiet=voyage(p,[],now)[0];
  assert.equal(quiet.id,'fleet');
  assert.equal(quiet.choices[1].path,'/command/home');
}
{
  const p=read(), step=refine(p,{underRaid:true});
  const before=structuredClone(p);
  const scenes=voyage(p,[],now,['Alpha +1 g']);
  assert.deepEqual(p,before);
  assert.equal(scenes[0].id,'orbit','a report from the rig alone can hold a submission');
  assert.match(scenes[0].line,/guards 6 ore.*5\/6.*56 min/);
  assert.match(find(p,'rig').line,/Ready for step.*Clear orbit to finish/);
  assert.ok(paths(p).includes('/command/1-1/5-1'));
  assert.ok(paths(p).includes('/command/refine'));
  step.online=true;
  assert.match(find(p,'rig').line,/active/);
  assert.equal(find(p,'rig',deadline).title,'Reading the next step');
  assert.ok(!find(p,'orbit',deadline),'no stale blockade');
  step.solvedToday=true;
  step.progress=0;
  assert.match(find(p,'rig').line,/credit/);
  assert.ok(paths(p).includes('/mastery/machine-chemical-romance/5-15'),'the credited rig can run the training drill');
  assert.doesNotMatch(find(p,'rig').line,/payout|gram/);
  step.planetId=target;
  assert.equal(find(p,'rig').title,'Reading the next step');
  assert.ok(!find(p,'orbit'));
  step.planetId=home;
  step.kind=1;
  assert.equal(find(p,'rig').title,'Reading the next step');
  step.kind=2;
  step.job={day:'3'} as ProductionView['job'];
  assert.equal(find(p,'rig').title,'Reading the next step');
  assert.equal(stepMatches(p,step.structId,15,step),false);
  step.job=null;
  assert.equal(stepMatches(p,step.structId,15,step),true);
  step.progress=2.5;
  assert.equal(stepMatches(p,step.structId,15,step),false);
}
{
  const p=read(), ship=p.structs.get('5-1')!;
  visitor(p);
  p.online=false;
  p.structsLoad=1_050_000n;
  assert.equal(voyage(p,[],now)[0].id,'power');
  assert.match(find(p,'power').title,/can’t fire back/);
  assert.match(find(p,'power').line,/50 W.*ask the crew.*6 ore/);
  assert.deepEqual(find(p,'power').facts.at(-1),['Home','Holding orbit']);
  assert.match(find(p,'orbit').line,/6 ore behind the flagship/);
  ship.online=false;
  assert.equal(voyage(p,[],now)[0].id,'orbit');
  assert.match(find(p,'orbit').line,/without fleet cover/);
  ship.destroyed=true;
  assert.match(find(p,'fleet').line,/No flagship is guarding/);
  p.structs.delete(ship.id);
  assert.match(find(p,'orbit').line,/unconfirmed/);
  assert.doesNotMatch(find(p,'fleet').line,/lost|no surviving/);
  p.fleet!.commandStruct='';
  assert.match(find(p,'fleet').line,/No flagship is guarding/);
}
{
  const p=read();
  refine(p);
  p.capacity=375_000n;
  assert.match(find(p,'rig').line,/Free 175 W.*500 W/,'distinguish the shortfall from the full machine draw');
  p.capacity=550_000n;
  assert.match(find(p,'rig').line,/1 g of Alpha/,'exactly enough power to run');
  assert.deepEqual(find(p,'rig',deadline-4_100).facts.at(-1),['Reset','5 sec']);
}
{
  const p=read();
  sail(p);
  p.target={Planet:{...p.planet!.Planet,id:target,owner:'1-2',locationListStart:p.fleetId},
    planetAttributes:{blockStartRaid:'90'}};
  p.raid={category:'raid',objectId:p.fleetId,planetId:target,status:'waiting',startHeight:'90',firstLegalHeight:'134'} as WorkView;
  assert.match(find(p,'fleet').line,/raid clock.*without fleet cover/);
  assert.ok(paths(p).includes('/planet/'+target));
  assert.ok(paths(p).includes('/ops/proofs'));
  assert.deepEqual(find(p,'fleet').facts.at(-1),['Min. hold','~54s']);
  assert.ok(paths(p,[order('FleetMove',{playerId:'1-11'})]).includes('/command/raid'));
  assert.ok(!paths(p,[order('FleetMove')]).includes('/command/raid'));
  p.target.Planet.locationListStart=p.fleet!.locationListForward='9-4';
  p.raid.status='queued';
  assert.ok(!paths(p).includes('/ops/proofs'));
  assert.match(find(p,'fleet').line,/place in the queue/);
  p.raid.status='eligible';
  assert.ok(!paths(p).includes('/ops/proofs'),'only the fleet in front can use a running breach');
  p.target.Planet.locationListStart=p.fleetId;
  assert.ok(!paths(p).includes('/ops/proofs'),'the fleet must also confirm promotion');
  p.fleet!.locationListForward='';
  assert.deepEqual(find(p,'fleet').facts.at(-1),['Raid','Open']);
  assert.match(find({...p,online:false},'fleet').line,/Restore power/);
  assert.match(find({...p,online:false,gridPending:true},'fleet').line,/Checking station power/);
  for (const start of ['0','99']) {
    p.target.planetAttributes!.blockStartRaid=start;
    assert.deepEqual(find(p,'fleet').facts.at(-1),['Raid','Unconfirmed']);
    assert.ok(!paths(p).includes('/ops/proofs'),'a closed or restarted clock withdraws the completion hint');
  }
  p.target.planetAttributes!.blockStartRaid='90';
  p.raid.planetId='2-9';
  assert.deepEqual(find(p,'fleet').facts.at(-1),['Raid','Unconfirmed']);
  visitor(p);
  refine(p);
  p.account=-1;
  const viewing=paths(p,[order('FleetMove')]);
  assert.ok(viewing.includes('/command/1-1/5-15'));
  assert.ok(viewing.every(path=>/^\/(planet\/2-\d+|command\/1-1(\/5-\d+)?|grid|ops\/health)$/.test(path)));
}
{
  const p=read();
  p.planet!.gridAttributes={};
  assert.ok(!find(p,'departure'));
  p.planet!.gridAttributes.ore='0';
  assert.match(find(p,'departure').line,/stored ore.*ends every build/);
  assert.ok(!find(p,'mine'));
  assert.ok(find(p,'departure').choices.some(c=>c.path==='/command/refine'));
  refine(p,{progress:5});
  const wait=find(p,'departure').choices[0];
  assert.match(wait.label,/Stay with Greybox/);
  assert.equal(wait.path,'/command/refine');
  sail(p);
  assert.match(find(p,'departure').line,/return/);
}

const saved = new Map<string,string>();
let writes=0, blocked=false;
const view={hidden:false};
Object.defineProperty(globalThis,'document',{configurable:true,value:view});
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(key:string)=>{ if (blocked) throw Error('unavailable'); return saved.get(key) || null; },
  setItem:(key:string,value:string)=>{ if (blocked) throw Error('unavailable'); writes++; saved.set(key,value); },
}});
{
  const p=read(2), s=refine(p), newHull=unit(p,6,{built:false});
  assert.deepEqual(observeVoyage(p),[]);
  p.readHeight++;
  p.readAt++;
  assert.deepEqual(observeVoyage(p),[]);
  assert.equal(writes,1,'new blocks alone do not write a snapshot');
  p.ore=4;
  p.alpha+=1n;
  p.structs.get('5-1')!.health=1;
  s.progress=0;
  newHull.built=true;
  visitor(p);
  view.hidden=true;
  assert.deepEqual(observeVoyage(p),[]);
  view.hidden=false;
  assert.deepEqual(observeVoyage({...p,readHeight:100}),[]);
  assert.deepEqual(observeVoyage({...p,planet:null}),[]);
  assert.deepEqual(observeVoyage(read(3)),[],'one commander cannot inherit another’s changes');
  const changes=observeVoyage(p);
  assert.deepEqual(changes.slice(0,5),['A fleet entered orbit','Flagship HP 2 → 1','Stored ore 6 → 4','Alpha +0.000001 g','Refining steps 5 → 0']);
  assert.match(changes[5],/ complete$/);
  assert.deepEqual(observeVoyage(p),[],'a repeated report does not replay a change');
  const waiting={...p,gridPending:true,online:false};
  assert.equal(find(waiting,'power').title,'Checking station power');
  assert.deepEqual(observeVoyage(waiting),[],'a station timeout cannot announce a grid failure');
  assert.deepEqual(observeVoyage(p),[],'recovery cannot invent a power restoration');
  p.planet!.Planet.locationListStart='9-78';
  assert.deepEqual(observeVoyage(p),['New fleet at the front']);
  p.structs.get('5-1')!.online=false;
  assert.deepEqual(observeVoyage(p),['Home cover · Offline']);
  p.structs.get('5-1')!.online=true;
  assert.deepEqual(observeVoyage(p),['Home cover · Guarded']);
  sail(p);
  assert.deepEqual(observeVoyage(p),['Fleet in orbit over an uncharted world']);
  p.fleet!.status='onStation';
  p.fleet!.locationId=p.planetId=p.planet!.Planet.id='2-90';
  p.planet!.Planet.locationListStart='';
  let land:VoyageChange|undefined;
  const news=observeVoyage(p,t=>land=t);
  assert.deepEqual(news,['Settled a new world · 4 ore in the hold']);
  for (const ore of [0,2]) {
    p.ore=ore;
    observeVoyage(p);
    const choices=voyage(p,[],now,news,land,landingSource(p));
    assert.equal(choices.filter(s=>s.id==='arrival').length,1);
    assert.equal(choices[0].choices[0].path,ore?'/command/refine':'/command/mine');
    assert.equal(choices[0].choices[2].path,'/command/home');
  }
  p.planet!.Planet.land[0]='5-312';
  observeVoyage(p);
  assert.equal(landingSource(p),undefined,'the first occupied pad ends the landing');
  p.planet!.Planet.land[0]='';
  observeVoyage(p);
  assert.equal(landingSource(p),undefined,'clearing a pad cannot bring back a previous landing');
}
{
  blocked=true;
  const p=read(4);
  assert.deepEqual(observeVoyage(p),[]);
  p.alpha=0n;
  assert.deepEqual(observeVoyage(p),['Alpha -1 g'],'private browsing still has session changes');
}
{
  const p=read(60);
  const rig=refine(p,{online:true,underRaid:true});
  visitor(p);
  observeVoyage(p);
  p.planet!.Planet.locationListStart='';
  let turn:VoyageChange|undefined;
  const changes=observeVoyage(p,t=>{turn=t;});
  assert.equal(voyage(p,[],now,changes,turn)[0].id,'orbit','rig still reports raid');
  rig.underRaid=false;
  const clear=voyage(p,[],now,changes,turn)[0];
  assert.equal(clear.title,'Orbit clear');
  assert.equal(clear.choices[0].path,'/ops/proofs');
  assert.notEqual(voyage(p,[],deadline,changes,turn)[0].title,'Orbit clear');
  p.ore++;
  const next=observeVoyage(p,t=>{turn=t;});
  assert.equal(voyage(p,[],now,next,turn).find(b=>b.id==='arrival')?.title,'More ore in the hold');
}
{
  const p=read(99);
  const r=refine(p,{underRaid:true});
  p.capacity=BigInt(typeOf(15)!.passiveDraw)+p.structsLoad-200000n;
  visitor(p);
  assert.match(find(p,'orbit').line,/5\/6.*200 W short.*Clear orbit/);
  assert.equal(find(p,'orbit').supportId,r.structId);
  assert.ok(find(p,'orbit').choices.some(x=>x.path==='/economy/power'));
}
console.log('Voyage passed landing, orbit, steps, grid, fleet, departure, spectator and local observation checks.');
