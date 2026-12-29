/** No keys, signatures, network or transactions. Queue writes hit a recording stub. */
import assert from 'node:assert/strict';
import { lcd } from '../src/chain/lcd';
import { live } from '../src/chain/live';
import { leader } from '../src/core/leader';
import { typeOf } from '../src/data/catalogue';
import { empire, type OwnedStruct, type PlayerState } from '../src/game/empire';
import { preview, nextDecision } from '../src/game/replicantPlan';
import { helperReport } from '../src/game/replicantWait';
import { Replicants, replicants, freshHelperIndex } from '../src/game/replicants';
import { review } from '../src/ui/replicantReview';
import { matchesReview,reviewActor } from '../src/wallet/orderReview';
import type { Msg } from '../src/wallet/encode';
import { txq, type TxJob, type EnqueueOpts } from '../src/wallet/queue';
import type { VaultAccount } from '../src/wallet/vault';
import { wallet } from '../src/wallet/wallet';

globalThis.fetch = async () => assert.fail('Unexpected network access');
const db = new Map<string, string>();
let quota = false;
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (k: string) => db.get(k) ?? null, removeItem: (k: string) => db.delete(k),
  setItem: (k: string, s: string) => { if (quota) throw Error('Storage full'); db.set(k, s); },
}});
const account = (index: number, role: VaultAccount['role']): VaultAccount => ({
  index, address: 'address-' + index, label: 'actor-' + index, role, playerId: '1-' + (index + 1), createdAt: 1,
});
const owner = account(0, 'primary'), miner = account(1, 'productive'), bait = account(2, 'bait'), raider = account(3, 'raider'), key = account(4, 'key');
const vault = (primary = owner) => db.set('structs.vault.v1', JSON.stringify({ v: 1, ct: 'fake', accounts: [primary, miner, bait, raider, key] }));
vault();
let unlocked = true;
Object.defineProperty(wallet, 'unlocked', { get: () => unlocked });
leader.isLeader = true;
live.state = 'live';
live.height = 500;
live.lastBlockAt = Date.now();
const writes: EnqueueOpts[] = [];
const messages:Msg[]=[];
let refuse = -1;
txq.enqueue = (msgs, options = {}) => {
  if (options.account === refuse) throw Error('Rejected helper');
  messages.push(...(Array.isArray(msgs)?msgs:[msgs]));
  writes.push(options);
  return {} as TxJob;
};
function colony(a: VaultAccount) {
  const planetId = '2-' + (a.index + 1), playerId = a.playerId!, fleetId = '9-' + (a.index + 1);
  const p = {
    account: a.index, playerId, address: a.address, planetId, fleetId, guildId: '0-8',
    readAt: Date.now(), readHeight: 500, online: true, alpha: 3_000_001n, ore: 0,
    planet: { Planet: { id: planetId, owner: playerId, status: 'active' }, gridAttributes: { ore: '2' } },
    fleet: { id: fleetId, owner: playerId, status: 'onStation', locationId: planetId },
    structs: new Map(), steps: new Map(), capacity: 2_000_000n, load: 0n, structsLoad: 0n, connectionCapacity: 0n,
  } as PlayerState;
  empire.players.set(playerId, p);
  return p;
}
const p = colony(miner);
colony(owner); colony(bait); colony(raider); colony(key);

// Exercise the signing tab gate after the enqueue stub has handed off.
const queued={account:miner.index,signer:miner.address,playerId:miner.playerId,source:'replicant',
  review:{kind:'mine',operator:owner.address,player:miner.playerId}} as TxJob;
assert.equal(reviewActor(queued,miner,owner,owner),true);
assert.equal(reviewActor({...queued,source:'armada'},miner,owner,owner),true);
assert.equal(reviewActor({...queued,source:'armada'},miner,bait,owner),false);
assert.equal(reviewActor({...queued,source:'you'},miner,owner,owner),false);
assert.equal(reviewActor(queued,miner,owner,{...owner,address:'replacement'}),false);
assert.equal(reviewActor(queued,{...miner,role:'key'},owner,owner),false);
assert.equal(reviewActor(queued,owner,owner,owner),false);
const trade={...queued,source:'you',review:{kind:'delivery',player:miner.playerId,address:miner.address,operator:owner.address}} as TxJob;
assert.equal(reviewActor(trade,miner,owner,owner),true);
assert.equal(reviewActor(trade,miner,bait,owner),false);
assert.equal(reviewActor(trade,bait,owner,owner),false);
const defaults = { enabled: false, commanderAutopilot: false, delegate: false, sweepAbove: 2, rally: '' };
assert.deepEqual(replicants.doctrine, defaults);
assert.deepEqual(replicants.roster, [miner, bait, raider]);
const predict = (a = miner) => preview(replicants, a);
assert.equal(predict().gate, 'Orders off');
assert.equal(predict().exception,false,'A deliberate stop is not an incident');
assert.equal(predict().decision.text, 'Send 1.000001 alpha to 1-1');
assert.notEqual(predict(bait).decision.kind, 'sweep');
assert.equal(preview(replicants, bait, 'productive').decision.kind, 'sweep');
assert.equal(wallet.account(2)?.role, 'bait');
await replicants.tick();
assert.equal(writes.length, 0);
assert.ok(!db.has('structs.doctrine'));

const previous = { ...defaults, enabled: true, delegate: true, rally: '2-9' };
db.set('structs.doctrine', JSON.stringify(previous));
const engine = new Replicants();
assert.deepEqual(engine.doctrine, previous, 'legacy preferences preserved');
assert.equal(predict(raider).decision.text, 'Rally at 2-9');
assert.equal(writes.length, 0);
assert.equal(nextDecision({ ...p, alpha: 2_100_000n }, 'productive', previous, '1-1', [], Date.now()).kind, 'blocked');
const command = { id: '5-1', typeId: 1, type: typeOf(1), built: true, online: true } as OwnedStruct;
p.fleet!.commandStruct = command.id;
p.planet!.Planet.landSlots = '1';
p.structs.set(command.id, command);
assert.equal(predict().decision.kind, 'build');
p.capacity = 0n;
assert.equal(predict().decision.kind, 'blocked');
assert.equal(predict().state,'power');
assert.equal(predict().exception,true);
p.capacity = 100_000n;
p.connectionCapacity = 200_000n;
assert.match(predict().decision.text,/needs 200 W more · 500 W to build/);
p.connectionCapacity = 399_999n;
assert.match(predict().decision.text,/needs 0\.001 W more/);
p.connectionCapacity = 400_000n;
assert.equal(predict().decision.kind,'build');
p.connectionCapacity = 0n;
// The helper has its complete loadout. A weak grid can still be online,
// with too little spare supply to start the last step on the extractor.
{
  const rig={id:'5-14',typeId:14,type:typeOf(14),locationId:p.planetId,locationType:'planet',
    built:true,online:false,materialized:true,health:3,slot:0,ambit:'land'} as OwnedStruct;
  const step={structId:rig.id,playerId:p.playerId,planetId:p.planetId,kind:1,attempt:'8',progress:2,required:3,
    nextStep:3,online:false,solvedToday:false,job:null,hasOre:true,underRaid:false,
    activationBlocker:'',submissionBlocker:'inactive',firstLegalHeight:'0'};
  const day={day:'8',height:'500',deadline:String(Math.floor(Date.now()/1000)+600),
    rules:{mineSteps:3,refineSteps:6}} as NonNullable<typeof p.day>;
  const blocked:PlayerState={...p,day,capacity:300_000n,connectionCapacity:100_000n,structsLoad:50_000n,
    planet:{...p.planet!,Planet:{...p.planet!.Planet,land:[rig.id],locationListCount:'0'}},
    structs:new Map(p.structs).set(rig.id,rig),steps:new Map([[rig.id,step]])};
  empire.players.set(p.playerId,blocked);
  const report=()=>helperReport(replicants,miner,'bait');
  const plan=preview(replicants,miner,'bait');
  assert.equal(plan.state,'placement');
  assert.deepEqual(report().decision,plan.decision);
  assert.equal(report().state,'power');
  assert.match(report().wait!,/Lasersword · 2\/3 · 150 W short to start · Reset in (9|10) min/);
  for (const change of [{activationBlocker:'no_ore'},{hasOre:false},{solvedToday:true},{underRaid:true},
      {progress:3},{attempt:''},{planetId:'2-99'},{required:4}]) {
    blocked.steps.set(rig.id,{...step,...change});
    assert.equal(report().wait,undefined);
  }
  blocked.steps.set(rig.id,step);
  blocked.readAt-=90000;
  assert.equal(report().wait,undefined);
  blocked.readAt=Date.now();
  blocked.retainedSteps=new Set([rig.id]);
  assert.equal(report().wait,undefined);
  blocked.retainedSteps.clear();
  const reset=day.deadline;
  day.deadline='1';
  assert.equal(report().wait,undefined);
  day.deadline=reset;
  blocked.connectionCapacity=249_999n;
  assert.match(report().wait!,/0\.001 W short/);
  assert.equal(engine.setPaused(owner,[miner],true)[0].ok,true);
  assert.equal(report().state,'paused');
  assert.match(report().wait!,/0\.001 W short/);
  blocked.connectionCapacity++;
  assert.equal(report().wait,undefined);
  assert.equal(report().decision.kind,'power');
  assert.equal(report().gate,'Paused');
  assert.equal(report().exception,false,'A paused pilot can wait to start without needing intervention');
  // Starting the shift books its 500 W. Another connection now takes
  // 20 W of the share while the job and challenge remain online.
  const active={...step,online:true,activationBlocker:'active',submissionBlocker:'',
    job:{day:day.day,step:3,startHeight:'490',challenge:'fixture',work:'1'}};
  blocked.steps.set(rig.id,active);
  rig.online=true;
  blocked.structsLoad+=500000n;
  blocked.connectionCapacity-=20000n;
  blocked.online=false;
  blocked.gridPending=true;
  assert.equal(report().wait,undefined);
  assert.equal(report().decision.text,'Checking station power.');
  assert.deepEqual(report().work,['Lasersword · 2/3 · Shift started · power unverified']);
  blocked.gridPending=false;
  // A new decision stays paused. The accepted shift is now at risk and
  // must also be visible in Attention, ahead of routine paused helpers.
  assert.equal(report().state,'power');
  assert.equal(report().paused,true);
  assert.equal(report().gate,'Paused');
  assert.equal(report().exception,true);
  assert.deepEqual(report().work,[report().wait]);
  assert.match(report().wait!,/20 W short to finish/);
  const submitted={...queued,status:'pending',msgs:[{typeUrl:'/structs.structs.MsgStructOreMinerComplete',value:{structId:rig.id}}]} as TxJob;
  txq.jobs=[submitted];
  assert.deepEqual(report().jobs,[submitted]);
  assert.equal(report().exception,true,'A queued completion does not cover the current shortage');
  assert.match(report().work[0],/20 W short to finish/);
  assert.equal(report().decision.kind,'blocked');
  txq.jobs=[];
  for (const change of [{playerId:'1-99'},{planetId:'2-99'},{structId:'5-99'},{online:false},
    {job:{...active.job,day:'7'}},{activationBlocker:'bound_elsewhere'}]) {
    blocked.steps.set(rig.id,{...active,...change});
    assert.deepEqual(report().work,[],'Never borrow progress from a different pilot, world, shift or assignment');
  }
  blocked.steps.set(rig.id,active);
  blocked.retainedSteps.add(rig.id);
  assert.deepEqual(report().work,[]);
  blocked.retainedSteps.clear();
  blocked.readAt-=90000;
  assert.deepEqual(report().work,[]);
  blocked.readAt=Date.now();
  assert.equal(engine.setPaused(owner,[miner],false)[0].ok,true);
  assert.equal(report().state,'power');
  assert.equal(report().decision.kind,'blocked');
  assert.equal(report().rig?.short,20000n,'Never count an active rig twice');
  blocked.connectionCapacity+=20000n;
  blocked.online=true;
  assert.equal(report().state,'routine');
  assert.equal(report().decision.kind,'hold');
  assert.equal(report().wait,undefined);
  assert.deepEqual(report().work,['Lasersword · 2/3 · Working · awaiting credit']);
  const rebound=helperReport(replicants,{...miner,address:'other-signer'});
  assert.equal(rebound.p,undefined,'A replaced signing account cannot inherit the previous colony');
  assert.deepEqual(rebound.work,[]);
  blocked.steps.set(rig.id,{...active,underRaid:true,submissionBlocker:'under_raid'});
  assert.match(report().work[0],/Raid holds the step/);
  rig.online=false;
  const credit={...step,progress:0,solvedToday:true,activationBlocker:'solved_today'};
  blocked.steps.set(rig.id,credit);
  assert.deepEqual(report().work,['Mining · Step credited today'],'Zero progress can establish a credited step, never a payout or the responsible machine');
  day.deadline='1';
  assert.deepEqual(report().work,[]);
  day.deadline=reset;
  assert.equal(writes.length,0);
  empire.players.set(p.playerId,p);
}
p.structs.clear(); p.capacity = 2_000_000n;
unlocked = false;
assert.equal(predict().gate, 'Vault locked');
await engine.tick();
assert.equal(writes.length, 0);
assert.equal(engine.setPaused(owner, [miner], true)[0].ok, true);
assert.equal(engine.setPaused(owner, [miner], false)[0].ok, false);
assert.equal(new Replicants().paused(miner), true, 'survives a reload');
assert.equal(engine.paused({ ...miner, address: 'new-address' }), false);
unlocked = true;
const altered = { ...owner, address: 'a different vault' };
vault(altered);
assert.deepEqual(engine.doctrine, defaults);
assert.equal(engine.paused(miner), false);
assert.equal(engine.setPaused(owner, [miner], false)[0].ok, false);
vault();
assert.equal(engine.paused(miner), true);
assert.deepEqual(engine.setPaused(owner, [key, bait, { ...raider, playerId: '1-22' }], true).map(r => r.ok), [false, true, false]);
quota = true;
assert.equal(engine.setPaused(owner, [miner], false)[0].ok, false);
quota = false;
assert.equal(engine.paused(miner), true);
await assert.rejects(review(owner, '', '', '', async () => { vault(altered); return true; }), /changed/);
vault();
assert.equal(await review(owner, '', '', '', async () => false), false);
assert.equal(writes.length, 0);

const inFlight = { status: 'pending', source: 'replicant', label: 'Ship under way', account: raider.index,
  playerId: raider.playerId, signer: raider.address } as TxJob;
txq.jobs = [inFlight];
assert.equal(predict(raider).jobs.length, 1);
assert.equal(predict(raider).exception, false);
assert.equal(predict(raider).state, 'working');
engine.setPaused(owner, [raider], true);
assert.equal(predict(raider).paused,true);
assert.equal(predict(raider).jobs[0],inFlight);
await engine.tick();
assert.equal(txq.jobs[0].status, 'pending');
assert.equal(writes.length, 0);
const uncertain={...inFlight,status:'failed',unknown:true} as TxJob;
const foreign={...uncertain,playerId:owner.playerId}, replaced={...uncertain,signer:key.address};
txq.jobs=[uncertain,foreign,replaced];
assert.deepEqual(predict(raider).history,[uncertain]);
assert.equal(predict(raider).exception,true,'An unknown outcome needs checking even while paused');
assert.equal(predict(raider).state,'unknown');
const done={...inFlight,source:'pow',status:'success',updatedAt:20} as TxJob;
const old={...uncertain,updatedAt:10};
txq.jobs=[done,old];
assert.deepEqual(predict(raider).history,[done,old],'A completion enters the front of the queue and must lead the recent orders');
assert.equal(predict(raider).state,'unknown','A newer completion must not clear the decision that needs checking');
engine.setPaused(owner,[raider],false);
await engine.tick();
assert.equal(writes.length,0,'Never repeat an unconfirmed order');
txq.jobs=[{...foreign,status:'pending'},replaced];
assert.equal(predict(raider).decision.kind,'blocked','Another player still occupies this account');
assert.equal(predict(raider).history.length,0);
assert.equal(predict(raider).jobs.length,0);
txq.jobs=[{...uncertain,unknown:false}];
assert.equal(predict(raider).state,'failed');
txq.jobs = [];
const station=empire.players.get(raider.playerId!)!;
{
  const ship={id:'5-900',typeId:3,type:typeOf(3),locationId:station.fleetId,locationType:'fleet',
    built:false,online:false,materialized:true,health:3} as OwnedStruct;
  station.structs.set(ship.id,ship);
  station.builds=new Map([[ship.id,{startHeight:'490'} as NonNullable<ReturnType<typeof station.builds.get>>]]);
  engine.setPaused(owner,[raider],true);
  const report=()=>helperReport(engine,raider);
  assert.deepEqual(report().work,['Gambit · Under construction']);
  station.online=false;
  assert.equal(report().state,'power');
  assert.equal(report().paused,true);
  assert.match(report().work[0],/Power short/);
  station.online=true;
  ship.built=true;
  station.builds.clear();
  const completion={...done,height:station.readHeight,
    msgs:[{typeUrl:'/structs.structs.MsgStructBuildComplete',value:{structId:ship.id}}]} as TxJob;
  for (const patch of [{unknown:true},{signer:key.address},{playerId:miner.playerId},{height:station.readHeight+1},
      {updatedAt:station.readAt+1},{status:'failed' as const}]) {
    txq.jobs=[{...completion,...patch}];
    assert.deepEqual(report().work,[],'Never attribute a completion from a different actor or unverified receipt');
  }
  txq.jobs=[completion];
  ship.online=true;
  assert.deepEqual(report().work,['Gambit · Built · Online']);
  ship.online=false;
  assert.deepEqual(report().work,['Gambit · Built · Offline'],'Show current power if the ship later goes offline');
  ship.destroyed=true;
  assert.deepEqual(report().work,[]);
  station.structs.clear();
  txq.jobs=[];
  engine.setPaused(owner,[raider],false);
}
const fleet=station.fleet;
station.fleet=null;
assert.equal(predict(raider).state,'report','No fleet reading should not claim a fleet is away');
assert.equal(predict(raider).exception,false);
station.fleet=fleet;
station.steps.set('5-801',{structId:'5-801',playerId:raider.playerId!,planetId:station.planetId,underRaid:true} as NonNullable<ReturnType<typeof station.steps.get>>);
assert.equal(predict(raider).state,'raid','Report a raid even when the next move is to rally');
station.retainedSteps=new Set(['5-801']);
assert.equal(predict(raider).state,'routine','A retained reading is not evidence of a current raid');
assert.equal(nextDecision(station,'bait',previous,'1-1',[],Date.now()).text,'Waiting for production readings');
station.steps.clear();
engine.setPaused(owner, [miner, raider], false);
refuse = miner.index;
await engine.tick();
assert.match(engine.intents.get(miner.playerId!)!, /Rejected helper/);
assert.equal(preview(engine,miner).state,'interrupted');
assert.equal(preview(engine,{...miner,role:'bait'}).interrupted,undefined,'A stale role cannot inherit an exception');
vault(altered);
assert.equal(preview(engine,miner).interrupted,undefined,'A second commander must not inherit the first exception');
vault();
assert.deepEqual(writes.map(o => o.account), [raider.index], 'one refusal cannot stop another actor');
refuse = -1;
engine.setPaused(owner, [raider], true);
await engine.tick();
assert.equal(writes.at(-1)?.label, 'Send 1.000001 alpha to 1-1');
assert.equal(preview(engine,miner).interrupted,undefined);
{
  const sent=messages.at(-1)!;
  const msg={...sent,value:{...sent.value,creator:miner.address}};
  const sweep={...queued,review:writes.at(-1)!.review,msgs:[msg]};
  writes.length=0;
  assert.equal(sweep.review?.kind,'sweep');
  assert.equal(reviewActor(sweep,miner,owner,owner),true);
  assert.equal(reviewActor(sweep,miner,owner,{...owner,playerId:'1-30'}),false);
  assert.equal(reviewActor(sweep,{...miner,role:'bait'},owner,owner),false);
  assert.equal(reviewActor({...sweep,source:'you'},miner,owner,owner),false);
  const rocks={amount:String(p.alpha),denom:'ualpha'};
  Object.assign(lcd,{player:async()=>({Player:{id:p.playerId},playerInventory:{rocks}})});
  assert.ok(await matchesReview(sweep));
  rocks.amount='2000000';
  assert.equal(await matchesReview(sweep),false,'A manual withdrawal left enough to send but not to keep the reserve');
  rocks.amount=String(p.alpha);
  for(const change of [{recipientOwnerId:'1-50'},{ownerId:'1-50'},{amount:[{denom:'ualpha',amount:'1'}]},
    {amount:[{denom:'other',amount:'1000001'}]}])
    assert.equal(await matchesReview({...sweep,msgs:[{...msg,value:{...msg.value,...change}}]}),false);
  const manual={...sweep,review:undefined,source:'you',status:'success',updatedAt:p.readAt+1,height:p.readHeight} as TxJob;
  for(const prior of [manual,{...manual,updatedAt:p.readAt-1,height:p.readHeight+1},
    {...manual,status:'failed' as const,updatedAt:p.readAt-1,unknown:true}]) {
    txq.jobs=[prior];
    assert.equal(predict().decision.kind,'blocked');
    await engine.tick();
    assert.equal(writes.length,0,'Do not repeat a manual send before the balance is confirmed');
  }
  txq.jobs=[{...manual,playerId:owner.playerId}];
  assert.equal(predict().decision.kind,'sweep','Other pilots have independent balances');
  txq.jobs=[];
}
p.planet!.gridAttributes = { ore: '0' };
const base=p.fleet!;
const away={...base,status:'away',locationId:'2-9'};
for (const fleet of [null,away,{...base,owner:'1-50'},{...base,locationId:'2-99'},{...base,id:'9-99'}])
  assert.equal(nextDecision({...p,fleet},'productive',previous,'1-1',[],Date.now()).kind,'blocked');
assert.equal(nextDecision({...p,fleet:away},'raider',{...previous,rally:''},'1-1',[],Date.now()).kind,'sail');
assert.equal(nextDecision({...p,online:false},'productive',previous,'1-1',[],Date.now()).kind,'blocked');
assert.equal(predict().decision.kind, 'explore');
const grid={ore:'0',capacity:'0',load:'0',structsLoad:'0'};
Object.assign(lcd,{player:async()=>({Player:{id:p.playerId,planetId:p.planetId,fleetId:p.fleetId},gridAttributes:grid})});
lcd.planet=async()=>p.planet!;
lcd.fleet=async()=>away;
await engine.tick();
assert.equal(writes.length,0,'Fleet moved during the read');
lcd.fleet=async()=>base;
grid.load='1';
await engine.tick();
assert.equal(writes.length,0,'Insufficient usable watts during the read');
grid.load='0';
await engine.tick();
assert.equal(writes.pop()?.label,'Explore a new planet');
lcd.planet = async () => { engine.setPaused(owner, [miner], true); return p.planet!; };
await engine.tick();
assert.equal(writes.length, 0, 'pause during a read wins');
engine.setPaused(owner, [miner], false);
lcd.planet = async () => { unlocked = false; return p.planet!; };
await engine.tick();
unlocked = true;
assert.equal(writes.length, 0, 'lock during a read wins');
p.readAt -= 70_000;
assert.equal(predict().decision.kind, 'blocked');
assert.equal(predict().state,'report');
assert.equal(predict().exception,false);
await engine.tick();
assert.equal(writes.length, 0);
engine.resetDoctrine();
assert.deepEqual(engine.doctrine, defaults);
// The lowest missing local index can still be someone's existing colony.
wallet.key=i=>({address:'address-'+i} as ReturnType<typeof wallet.key>);
const first=wallet.nextIndex();
lcd.address=async address=>({address,playerId:address==='address-'+first?'1-987':'',permissions:'0',proofNonce:'0'});
assert.equal(await freshHelperIndex(owner),first+1);
await assert.rejects(engine.replicate('productive',owner,true,first),/changed/);
assert.ok(!wallet.account(first));
assert.equal(writes.length,0,'reused key can never receive an explore or grant');
lcd.address=async ()=>{throw Error('offline')};
await assert.rejects(freshHelperIndex(owner),/offline/);
wallet.key=i=>({address:'old-vault-'+i} as ReturnType<typeof wallet.key>);
await assert.rejects(freshHelperIndex(owner),/commander changed/);
assert.throws(()=>wallet.addAccount(first,'Other vault','key'),/vault changed/);
assert.equal(wallet.account(first),null);
wallet.key=i=>({address:'address-'+i} as ReturnType<typeof wallet.key>);
lcd.address=async address=>{
  wallet.key=i=>({address:'changed-'+i} as ReturnType<typeof wallet.key>);
  return {address,playerId:'',permissions:'0',proofNonce:'0'};
};
await assert.rejects(freshHelperIndex(owner),/No fresh helper/);
assert.equal(wallet.account(first),null);
assert.equal(writes.length,0,'a different unlocked phrase must not attach a helper to this vault');
console.log('Replicants · previews, authority, isolation, reload, in-flight work and partial results passed');
