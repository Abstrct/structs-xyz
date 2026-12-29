/** Exercise direct bridge actions, real verb builders and the queue's
 * final review together. Import the queue before installing a DOM so its
 * signing loop never starts. There are no keys or network connections. */
import assert from 'node:assert/strict';
import { live } from '../src/chain/live';
import { store } from '../src/chain/store';
import { typeOf } from '../src/data/catalogue';
import { act } from '../src/game/actions';
import { readArena, type Arena } from '../src/game/bridgeFight';
import type { Operation } from '../src/game/bridgeOrders';
import { empire, type PlayerState } from '../src/game/empire';
import { scout } from '../src/game/targets';
import { matchesReview, type TacticalReview } from '../src/wallet/orderReview';
import { txq, type TxJob } from '../src/wallet/queue';
import { wallet } from '../src/wallet/wallet';

type Fixture = {
  p:PlayerState;
  unit:(id:number, options:Record<string,unknown>)=>void;
  foes:Map<string,{id:string;health:number;defenders?:string[]}>;
  guardSupply?:string;
  away:()=>void;
  home:(visiting?:boolean)=>void;
};
class ElementStub extends EventTarget {
  appendChild() {}
  remove() {}
  setAttribute() {}
  querySelector() {return null;}
}
const buttons:ElementStub[]=[];
const words:string[]=[];
const page = {
  hidden:false, body:new ElementStub(),
  createTextNode:(text:string)=>{words.push(text);return new ElementStub();},
  createElement(tag:string) {
    const el = new ElementStub();
    if (tag==='button') buttons.push(el);
    return el;
  },
};
let network = 0;
const browser = Object.assign(new EventTarget(),{
  fixture:{} as Fixture,
  fetch:async()=>{network++; throw Error('Unexpected external request');},
  // Reuse the studio battlefield but isolate its mock queue and wallet.
  __structs:{live,store,wallet:{emit(){}},txq:{},pow:{settings:{}},empire:{players:empire.players,emit(){}},
    screens:()=>({command:{paint(){}}})},
});
Object.defineProperties(globalThis,{
  window:{value:browser},document:{value:page},Node:{value:ElementStub},location:{value:new URL('http://localhost/')},
  localStorage:{value:{getItem:()=>null,setItem(){}}},
});
globalThis.fetch=browser.fetch;
const studio = (file:string)=>import(new URL('./studio/'+file+'.mjs',import.meta.url).href);
const {setup,types}=await studio('landfall');
const {installTactics}=await studio('bridgeFixture');
setup(types);
installTactics();
globalThis.fetch=browser.fetch;
const {p,foes,unit,home,away}=browser.fixture;
let unlocked=true;
const account={index:p.account,address:p.address,playerId:p.playerId};
Object.defineProperties(wallet,{accounts:{value:[account]},unlocked:{get:()=>unlocked}});
txq.paused=true;
const {issue,operationBlock,verifyQueued,departureCost}=await import('../src/game/bridgeOrders');

function decide(approve:boolean) {
  assert.equal(buttons.length,2,'a confirmation has both choices');
  const choice=buttons[+approve];
  buttons.length=0;
  choice.dispatchEvent(new Event('click'));
}
const request=(order:Operation,arena?:Arena,active=()=>true)=>
  issue(p,{order,arena,label:order.kind},active);
function review(job:TxJob):TacticalReview {
  assert.ok(job.review?.kind==='operation');
  return job.review;
}
async function checked(order:Operation,name:string,value:Record<string,unknown>,arena?:Arena) {
  assert.equal(txq.jobs.length,0);
  assert.equal(operationBlock(p,order,arena),'');
  const result=request(order,arena);
  if (order.kind==='cancel' || order.kind==='explore') decide(true);
  else assert.equal(buttons.length,0,order.kind+' should run without a confirmation');
  const job=await result;
  assert.ok(job);
  assert.equal(txq.jobs.length,1);
  assert.deepEqual(job.msgs,[{typeUrl:'/structs.structs.'+name,value:{...value,creator:p.address}}]);
  assert.deepEqual(review(job).order,order);
  // A handoff to the elected tab goes through JSON. The queued order must
  // ignore itself when checking pending work, including after a reload.
  const copy:TxJob=JSON.parse(JSON.stringify(job));
  assert.equal(await verifyQueued(copy,review(copy)),true,order.kind+' survives revalidation');
  assert.equal(await matchesReview(copy),true,name+' matches the reviewed operation');
  for (const field of Object.keys(value)) {
    const wrong=structuredClone(copy);
    delete wrong.msgs[0].value[field];
    assert.equal(await matchesReview(wrong),false,name+' must still include '+field);
  }
  txq.jobs=[];
  return copy;
}

const build:Operation={kind:'build',typeId:14,ambit:'land',slot:0};
assert.equal(await request(build,undefined,()=>false),undefined);
let active=true;
const closed=request(build,undefined,()=>active);
active=false;
assert.equal(await closed,undefined);
const hidden=request(build);
page.hidden=true;
assert.equal(await hidden,undefined);
page.hidden=false;
assert.equal(txq.jobs.length,0,'navigation and a hidden tab cannot leave a live job');
const detached=request(build);
home(false);
await assert.rejects(detached,/changed/);
assert.equal(txq.jobs.length,0);
home();

const approved=await checked(build,'MsgStructBuildInitiate',{
  playerId:p.playerId,structTypeId:14,operatingAmbit:'land',slot:0,
});
for (const change of [
  (j:TxJob)=>{j.account++;},
  (j:TxJob)=>{j.signer='other';},
  (j:TxJob)=>{j.playerId='1-999';},
  (j:TxJob)=>{j.msgs[0].value.creator='other';},
  (j:TxJob)=>{j.msgs[0].value.slot=1;},
  (j:TxJob)=>{j.msgs[0].value.extra='unexpected';},
  (j:TxJob)=>{j.msgs[0].typeUrl='/other.MsgStructBuildInitiate';},
  (j:TxJob)=>{j.msgs.push(j.msgs[0]);},
  (j:TxJob)=>{review(j).order={...build,slot:1};},
  (j:TxJob)=>{review(j).key='other';},
]) {
  const copy=structuredClone(approved);
  change(copy);
  assert.equal(await matchesReview(copy),false,'mismatched actor, order, payload or evidence');
}
unlocked=false;
assert.equal(await matchesReview(approved),false);
unlocked=true;
txq.jobs=[{...approved,id:'different'}];
assert.equal(await matchesReview(approved),false,'another pending build reserves this slot');
txq.jobs=[];

await checked({kind:'defend',id:'5-4',ward:'5-1'},'MsgStructDefenseSet',{defenderStructId:'5-4',protectedStructId:'5-1'});
const guard=p.structs.get('5-4')!;
guard.protectedStructIndex=1;
await checked({kind:'clear',id:'5-4'},'MsgStructDefenseClear',{defenderStructId:'5-4'});
guard.protectedStructIndex=0;
await checked({kind:'on',id:'5-7'},'MsgStructActivate',{structId:'5-7'});
await checked({kind:'off',id:'5-4'},'MsgStructDeactivate',{structId:'5-4'});
await checked({kind:'move',id:'5-1',ambit:'air',slot:0},'MsgStructMove',
  {structId:'5-1',locationType:'fleet',ambit:'air',slot:0});
unit(6,{ambit:'air',slot:1,online:true,materialized:true,status:7});
await checked({kind:'stealth',id:'5-6'},'MsgStructStealthActivate',{structId:'5-6'});
Object.assign(p.structs.get('5-6')!,{hidden:true,status:23});
await checked({kind:'unstealth',id:'5-6'},'MsgStructStealthDeactivate',{structId:'5-6'});
unit(3,{ambit:'space',slot:1,built:false,materialized:true,status:1,blockStartBuild:990});
const scrap=request({kind:'cancel',id:'5-3'});
decide(false);
assert.equal(await scrap,undefined);
assert.equal(txq.jobs.length,0,'declining to scrap a build sends nothing');
await checked({kind:'cancel',id:'5-3'},'MsgStructBuildCancel',{structId:'5-3'});

const arena=await readArena(p.planetId);
const attack=await checked({kind:'fire',planet:p.planetId,id:'5-4',weapon:'primaryWeapon',targets:['5-90']},
  'MsgStructAttack',{operatingStructId:'5-4',weaponSystem:'primaryWeapon',targetStructId:['5-90']},arena);
foes.get('5-90')!.health--;
assert.equal(await matchesReview(attack),false,'a changed ship requires fresh approval');
await assert.rejects(request(review(attack).order,arena),/Battle changed/);
assert.equal(txq.jobs.length,0,'a changed target cannot be fired on with the previous scan');
{
  away();
  const front=await readArena('2-89');
  const volley:Operation={kind:'fire',planet:front.planet.id,id:'5-4',weapon:'primaryWeapon',targets:['5-88']};
  assert.equal(operationBlock(p,volley,front),'');
  // Block the planet endpoint, not the event loop. The other four
  // addresses are already known when Fire is pressed on the raid front.
  let release!:()=>void,resumePower!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const powerGate=new Promise<void>(resolve=>{resumePower=resolve;});
  const paths:string[]=[];
  const read=globalThis.fetch;
  globalThis.fetch=async(url,options)=>{
    const path=new URL(String(url)).pathname.slice('/structs/'.length);
    paths.push(path);
    if (path==='planet/2-89') await gate;
    if (path==='substation/4-510') await powerGate;
    return read(url,options);
  };
  const pending=request(volley,front);
  const first=paths.slice();
  release();
  // Drain the mock reads while the station is still stalled.
  await new Promise<void>(resolve=>setImmediate(resolve));
  const during=paths.slice();
  resumePower();
  const fired=await pending;
  assert.ok(fired);
  const ids=['planet/2-89','player/1-510','fleet/9-511','fleet/'+p.fleetId,'substation/4-510'];
  assert.deepEqual(first.sort(),ids.sort(),'planet, resident, station, home fleet and first visitor overlap');
  assert.ok(['substation/4-510','struct/5-88','struct/5-4'].every(path=>during.includes(path)),
    'a delayed power check never serializes the hull reads');
  assert.deepEqual(paths.filter(x=>x.startsWith('substation/') || x.startsWith('owner/')),['substation/4-510']);
  for (const path of [...ids,'struct/5-88','struct/5-4'])
    assert.equal(paths.filter(x=>x===path).length,1,path+' must be read fresh exactly once');
  paths.length=0;
  const saved=JSON.parse(JSON.stringify(fired)) as TxJob;
  assert.ok(await verifyQueued(saved,review(saved)));
  for (const path of [...ids,'struct/5-88','struct/5-4'])
    assert.ok(paths.includes(path),'the signer independently reads '+path);
  txq.jobs=[];

  browser.fixture.guardSupply='174999';
  assert.equal(await matchesReview(saved),false,'a lost station share invalidates a salvo even with identical hulls');
  await assert.rejects(request(volley,front),/Battle changed/);
  assert.equal(txq.jobs.length,0);
  browser.fixture.guardSupply='?';
  assert.equal(await matchesReview(saved),false,'a missing defense reading is not the readiness that was reviewed');
  delete browser.fixture.guardSupply;
  assert.equal(await matchesReview(saved),true);

  // The same fleet now reports a replacement in precisely the same berth.
  const guard=foes.get('5-88')!,flag=foes.get('5-89')!,fleet=store.fleets.get('9-511')!;
  foes.set('5-188',{...guard,id:'5-188'});
  flag.defenders=['5-188'];
  fleet.space[0]='5-188';
  paths.length=0;
  await assert.rejects(request(volley,front),/target has left/);
  assert.ok(paths.includes('struct/5-188') && !paths.includes('struct/5-88'),'the new formation alone picks hull reads');
  assert.equal(txq.jobs.length,0);
  assert.equal(await matchesReview(saved),false,'a newly occupied berth also invalidates a queued salvo');
  fleet.space[0]=guard.id;
  flag.defenders=[guard.id];
  foes.delete('5-188');
  globalThis.fetch=read;
}
home(false);
const launch=await checked({kind:'launch',target:await scout('2-89')},'MsgFleetMove',
  {fleetId:p.fleetId,destinationLocationId:'2-89'});
// Hold the pilot's last reading while a visitor arrives in the fixture's
// planet endpoint. The queued order still has to check that endpoint.
const endpoint=p.planet!;
const quietHome=structuredClone(endpoint);
home(true);
p.planet=quietHome;
assert.equal(await matchesReview(launch),false,'a new visitor blocks sailing even before the next home event');
p.planet=endpoint;
home(false);
assert.equal(await matchesReview(launch),true,'a matching home reading permits the reviewed route');
const redirect=structuredClone(launch);
review(redirect).order={kind:'launch',target:await scout('2-82')};
redirect.msgs[0].value.destinationLocationId='2-82';
assert.equal(await matchesReview(redirect),false,'an alternate valid destination requires its own approval');
foes.get('5-89')!.health--;
assert.equal(await matchesReview(launch),false,'a new scout reading changes the launch decision');
away();
assert.equal(await matchesReview(launch),false,'a departure cannot be repeated from the destination');
const next=await scout('2-82');
words.length=0;
const changeCourse=request({kind:'launch',target:{...next,name:next.playerId,worldName:'Rill'}});
const warning=words.find(w=>w.includes('this raid'));
assert.match(warning || '',/attack Rill/);
assert.doesNotMatch(warning || '',/\d+-\d+/);
assert.ok(words.indexOf('Check identities')>words.indexOf(warning!));
assert.ok(words.some(w=>w.includes(next.playerId) && w.includes(next.planetId)));
decide(false);
assert.equal(await changeCourse,undefined);
assert.equal(txq.jobs.length,0);
home(false);
const homeName=p.planet!.Planet.name;
p.planet!.Planet.name=p.planetId;
assert.doesNotMatch(departureCost(p),/\d+-\d+/);
p.planet!.Planet.name='Rill';
assert.match(departureCost(p),/Leave Rill for good.*stored ore/);
p.planet!.Planet.name=homeName;
p.planet!.gridAttributes!.ore='0';
const explore=await checked({kind:'explore'},'MsgPlanetExplore',{playerId:p.playerId});
p.planet!.gridAttributes!.ore='1';
assert.equal(await matchesReview(explore),false,'the vein must still be exhausted');

// A bad dispatch can produce a valid protocol message for the wrong
// action. Derive the expected fields from the review independently.
home();
assert.equal(await matchesReview(approved),true);
const different=act.build(p,typeOf(4),'space',2,'you',review(approved));
assert.equal(await matchesReview(different),false,'a different build cannot borrow an existing approval');
assert.equal(await verifyQueued(different,review(different)),false);
assert.equal(network,0);
console.log('ok   Direct orders, loss warnings, exact protocol payloads, queue handoff and stale reviews');
