/* The proof engine and the daily steps, without a browser: which jobs a player's state makes, when
 * a score is good enough and when it may go out, what survives a re-read, and what a rig's state
 * says to a player. The hashing itself is scripts/pow.test.ts. */
import { live, eventData } from '../src/chain/live';
import { leader } from '../src/core/leader';
import { storageError, txq, type TxJob } from '../src/wallet/queue';
import { PROTO_REF } from '../src/wallet/schema.gen';
import { wallet } from '../src/wallet/wallet';
import type { PlanetFull, ProductionView, RawFleet, WorkView } from '../src/chain/lcd';
import { empire, touchedIds, type PlayerState } from '../src/game/empire';
import { stepText } from '../src/game/steps';
import { pow, tasksFor, type HandoverWork } from '../src/pow/pow';
import { hex16, limitFor, proofFor } from '../src/pow/work';
import { typeOf } from '../src/data/catalogue';
import { humanError } from '../src/wallet/tx';

let fails = 0;
const ok = (c: unknown, m: string) => { if (!c) { fails++; console.error('FAIL', m); } else console.log('ok  ', m); };

const C1 = 'Q0XCcDUB9UeTgJ624FX72aQIL9O+Avvz7sZ7EbOdJXA=', C2 = 'WqnV1Hvdu2u82aLTlu341onopqmmcMuSvZvaiCiQTyY=', C3 = btoa('0123456789abcdef0123456789abcdef');
const DEADLINE = 1798329600;
const view = (o: Partial<ProductionView>): ProductionView => ({ playerId: '1-7', structId: '5-14', planetId: '2-9', kind: 1, required: 3, progress: 1, solvedToday: false, online: true, attempt: '1', nextStep: 2,
  job: { day: '20813', startHeight: '1000', step: 2, work: '600000000', challenge: C1 }, activationBlocker: 'active', submissionBlocker: '', underRaid: false, hasOre: true, firstLegalHeight: '1001', ...o });
const work = (o: Partial<WorkView>): WorkView => ({ category: 'build', objectId: '5-1', planetId: '', status: 'waiting', challenge: C2, height: '1000', startHeight: '1000', firstLegalHeight: '1093', workRange: '160', displayedShield: '0', requiredBits: 256, work: '0', limit: '0', ...o });
const day = { height: '1000', day: '20813', deadline: String(DEADLINE), work: '600000000', limit: '30744573456', requiredBits: 29, rules: { work: '600000000', windowSeconds: 86400, mineSteps: 3, refineSteps: 6 } };
const struct = (id: string, typeId: number, built: boolean) => ({ id, typeId, type: typeOf(typeId), built, online: built, materialized: true, destroyed: false });
const player = (o: Partial<PlayerState> = {}): PlayerState => ({ playerId: '1-7', account: 0, name: 'Nova', fleetId: '9-7', planetId: '2-9', structs: new Map([struct('5-14', 14, true), struct('5-1', 1, false)].map((s) => [s.id, s])),
  online:true,steps: new Map([['5-14', view({})]]), builds: new Map([['5-1', work({})]]), raid: null, day, ...o } as unknown as PlayerState);
(live as unknown as { stamp: { chain: number; at: number } }).stamp = { chain: (DEADLINE - 3600) * 1000, at: Date.now() };

/* ── Jobs ───────────────────────────────────────────────────────────────── */
const [step, build] = ['mine', 'build'].map((k) => tasksFor(player()).find((t) => t.kind === k)!);
ok(tasksFor(player()).length === 2 && step.challenge.length === 64 && step.work === 600_000_000n && step.deadline === DEADLINE && step.label === 'Mine 2/3 5-14', 'a rig that is on owes today’s step; an unfinished build its puzzle');
const broken=view({});broken.job!.work='unavailable';
ok(tasksFor(player({steps:new Map([['5-14',broken]])})).map(t=>t.kind).join()==='build',
  'an incomplete daily job cannot interrupt the other crews');
ok(build.start === 1000 && build.range === 160 && !build.work && !build.deadline, 'a build is timed: its start and range');
ok(!tasksFor(player({ steps: new Map([['5-14', view({ online: false, job: null, solvedToday: true, activationBlocker: 'solved_today' })]]) })).some((t) => t.kind === 'mine'), 'a rig that has done its day owes nothing');
ok(tasksFor(player({ steps: new Map([['5-14', view({ submissionBlocker: 'under_raid' })]]) }))[0].held === 'under_raid' && tasksFor(player({ steps: new Map([['5-14', view({ submissionBlocker: 'activation_block' })]]) }))[0].held === '', 'a raider holds the proof back; the block it was switched on in is only the first-legal rule');
const sortie = player({ structs: new Map(),
  fleet: { id:'9-7', owner:'1-7', status:'away', locationType:'planet', locationId:'2-5', locationListForward:'' } as RawFleet,
  target: { Planet:{ id:'2-5', owner:'1-5', status:'active', locationListStart:'9-7' }, planetAttributes:{ blockStartRaid:'1000' } } as PlanetFull,
  raid: work({ category:'raid', objectId:'9-7', planetId:'2-5', challenge:C3, workRange:'25' }) });
ok(tasksFor(sortie).some(t => t.kind==='raid' && t.objectId==='9-7' && t.range===25), 'a waiting breach can be worked on');
for (const change of [{status:'queued'}, {status:'closed'}, {startHeight:'999'}, {objectId:'9-8'}, {planetId:'2-6'}] as const)
  ok(!tasksFor({...sortie, raid:{...sortie.raid!,...change}}).length, 'an unavailable or mismatched raid cannot finish');
ok(!tasksFor(player({ account: -1 })).length && tasksFor(player({ account: -1 }), 3).every((t) => t.account === 3 && t.label.startsWith('Nova: ')), 'someone else’s proofs only when we help them');

/* ── When a score counts ────────────────────────────────────────────────── */
live.height = 1000;
ok(pow.limitAt(step) === limitFor(600_000_000n) && pow.limitAt(step, 1000) === '', 'a step may land from the block after it was switched on');
ok(pow.limitAt(build) === '' && pow.blocksUntil(build) === 92 && pow.goal(build) === limitFor(1n << 31n), 'before its gate a build takes nothing, and the engine works towards the opening bar');
build.best = { score: hex16(BigInt('0x' + limitFor(1n << 31n))), nonce: '1', hash: '' };
ok(pow.solved(build) && !pow.eta(build), 'a score at the opening bar is solved early: nothing left to hash');
live.height = 1092;
ok(pow.limitAt(build) === limitFor(1n << 31n) && pow.blocksUntil(build) === 0, 'at age 93 the gate opens (31 bits)');
build.best = { score: hex16(BigInt('0x' + limitFor(1n << 29n))), nonce: '1', hash: '' };
live.height = 1159;
ok(pow.required(build) === 4, 'and at age = range four bits do');
ok(Math.abs(pow.secondsLeft(step) - 3600) < 2 && pow.secondsLeft(build) === Infinity, 'a step is due by the chain’s clock; a build never');

/* ── What survives a re-read ────────────────────────────────────────────── */
live.height = 1000;
empire.players.clear(); pow.tasks.clear();
empire.players.set('1-7', player()); pow.discover();
const t = pow.tasks.get(step.id)!;
t.best = { score: '0'.repeat(16), nonce: '9', hash: '0'.repeat(64) };
empire.players.set('1-7', player({ steps: new Map([['5-14', view({ submissionBlocker: 'under_raid' })]]) })); pow.discover();
ok(pow.tasks.get(step.id) === t && t.held === 'under_raid' && t.best?.nonce === '9', 'a raider arriving keeps the answer already found');
empire.players.set('1-7', player({ steps: new Map() })); pow.discover();
ok(t.status === 'done', 'a job the chain no longer lists retires');
empire.players.set('1-7', player()); pow.discover();
ok(pow.tasks.get(step.id) === t && t.status === 'idle' && t.held === '' && t.best?.nonce === '9', 'the same challenge back again: the answer is still good');
{
  // A live job can outlast its power. Exercise submission without a worker,
  // signer or network, then return power while the user has orders paused.
  const old={account:wallet.account,enqueue:txq.enqueue,leader:leader.isLeader,settings:pow.settings};
  const orders:string[]=[];
  let staged:TxJob | undefined;
  wallet.account=()=>({address:'fake',playerId:'1-7',index:0,role:'primary',label:'Nova',createdAt:1});
  txq.enqueue=(m,opts)=>{
    orders.push((Array.isArray(m)?m[0]:m).typeUrl);
    staged={id:'local',status:'queued',attempts:0,msgs:Array.isArray(m)?m:[m],...opts} as TxJob;
    return staged;
  };
  pow.settings={...old.settings,engine:'cpu',threads:0,autoSubmit:true};
  leader.isLeader=true;
  const tick=()=>{(pow as unknown as {tick():void}).tick();};
  for (const [state,reason] of [
    [player({planet:{Planet:{locationListStart:'9-8'}} as PlanetFull}),'under_raid'],
    [player({planet:{Planet:{locationListCount:'1'}} as PlanetFull}),'under_raid'],
    [player({steps:new Map([['5-14',view({underRaid:true,submissionBlocker:'activation_block'})]])}),'under_raid'],
    [player({retainedSteps:new Set(['5-14'])}),'checking_shift'],
    [player({day:{...day,day:'20814',deadline:String(DEADLINE+86400)}}),'checking_shift'],
  ] as const) {
    empire.players.set('1-7',state); pow.discover();
    tick(); pow.submit(t);
    ok(t.held===reason && t.deadline===DEADLINE && t.best?.nonce==='9' && !orders.length,
      'a split reading keeps the original step and blocks manual and automatic submission while '+reason);
  }
  for (const [gridPending,reason] of [[true,'checking_power'],[false,'offline']] as const) {
    empire.players.set('1-7',player({online:false,gridPending}));pow.discover();
    tick();pow.submit(t);
    ok(t.held===reason && t.best?.nonce==='9' && !orders.length,'no submission while '+reason);
    const refine=tasksFor(player({online:false,gridPending,steps:new Map([['5-14',view({kind:2,submissionBlocker:'activation_block'})]])}));
    ok(refine[0].kind==='refine' && refine[0].held===reason,'the first legal block does not override '+reason);
  }
  txq.paused=true;
  empire.players.set('1-7',player());pow.discover();tick();
  ok(t.held==='' && t.best?.nonce==='9' && !orders.length,'power returns but a queue pause still holds');
  txq.paused=false;
  const pending:TxJob={id:'prior',account:t.account,label:'Complete',lane:'immediate',source:'pow',
    attempts:1,maxAttempts:2,createdAt:1,updatedAt:1,playerId:t.playerId,status:'pending',
    msgs:[{typeUrl:'/structs.structs.MsgStructOreMinerComplete',value:{structId:t.objectId}}]};
  txq.jobs=[pending];tick();
  ok(!orders.length,'a completion restored from the queue blocks a duplicate on the same rig');
  txq.jobs=[{...pending,playerId:'1-8'}];
  tick();tick();pow.submit(t);
  ok(orders.length===1 && orders[0].endsWith('.MsgStructOreMinerComplete') && t.jobId==='local','resume exactly once with the saved answer');
  txq.jobs=[];
  // A delayed completion must still match after the signing tab reloads.
  // Run the two queue gates without a private key, network or worker.
  const queued:TxJob=JSON.parse(JSON.stringify(staged));
  const gate=txq as unknown as {holdWork(j:TxJob):boolean};
  const inspect=(p:PlayerState)=>{empire.players.set('1-7',p);return txq.checkWork(queued);};
  Object.defineProperty(wallet,'unlocked',{configurable:true,value:true});
  const link={state:live.state,lastBlockAt:live.lastBlockAt,height:live.height};
  try {
    live.state='live';live.lastBlockAt=Date.now();
    ok(queued.work?.challenge===t.challenge && !gate.holdWork(queued),'same assignment is still ready after reload');
    // Both tabs tapped before either saw the other's order. Dispatch is
    // serial. One can go, the second must settle without a signature.
    const first={...queued,id:'first'}, duplicate={...queued,id:'second'};
    txq.jobs=[first,duplicate];
    const solved={...t,status:'idle' as const};
    ok(!pow.canFinish(solved) && !gate.holdWork(first),'a mirrored queue hides Finish but permits its first dispatch');
    first.status='pending';
    ok(gate.holdWork(duplicate) && duplicate.status==='cancelled' && !duplicate.hash && !duplicate.attempts,
      'a pending order in the signing tab prevents a duplicate from the other tab');
    first.status='success';
    ok(txq.checkWork(queued)===false && !pow.canFinish(solved),'success wins even when the latest machine read still shows the old assignment');
    first.status='failed';first.unknown=true;
    ok(txq.checkWork(queued)===false && !pow.canFinish(solved),'an uncertain attempt cannot sign twice');
    txq.clearDone();
    ok(txq.jobs.length===1 && txq.jobs[0]===first && !pow.canFinish(solved),
      'clearing history cannot release an uncertain attempt');
    first.updatedAt=0;
    txq.jobs.push(...Array.from({length:200},(_,i)=>({...first,id:'old'+i,status:'success' as const,
      source:'you',work:undefined,updatedAt:i+1,unknown:false})));
    txq.jobs.push({...queued,id:'trim',source:'you',work:undefined});
    txq.cancel('trim');
    ok(txq.jobs.includes(first) && !pow.canFinish(solved),'automatic history trimming keeps the same guard');
    first.status='success';first.unknown=false;
    txq.clearDone();
    ok(txq.checkWork(queued)===false && !pow.canFinish(solved),
      'clearing a successful receipt cannot let a lagging machine send it twice');
    first.status='failed';
    ok(txq.checkWork(queued)===null && pow.canFinish(solved),'a known refusal allows another attempt');
    txq.jobs=[];
    ok(inspect(player({workPending:true}))==='Checking progress','a pending receipt suspends completion');
    ok(inspect(player({steps:new Map()}))==='Checking progress','unreadable shift waits for confirmation');
    ok(inspect(player({retainedSteps:new Set([t.objectId])}))==='Checking progress','an old shift is insufficient after queuing');
    ok(inspect(player({unreadWork:new Set([t.objectId]),structs:new Map()}))==='Checking progress','an unread slot is not destruction');
    const off=player();
    off.structs.get(t.objectId)!.online=false;
    ok(inspect(off)==='Checking progress','a fresh switch-off invalidates the older production reading');
    const yard=player();
    inspect(yard);
    const assembly:TxJob={...queued,work:{challenge:build.challenge,deadline:0},
      msgs:[{typeUrl:'/structs.structs.MsgStructBuildComplete',value:{structId:build.objectId,proof:t.best!.hash}}]};
    live.height=1159;
    ok(txq.checkWork(assembly)===null,'a matching build remains live');
    yard.structs.get(build.objectId)!.blockStartBuild=1001;
    ok(txq.checkWork(assembly)==='Checking progress','the old build report cannot cover a new start');
    yard.structs.get(build.objectId)!.blockStartBuild=1000;
    yard.unreadWork=new Set([build.objectId]);
    ok(txq.checkWork(assembly)==='Checking progress','a retained build waits for a new reading');
    const raid:TxJob={...queued,work:{challenge:tasksFor(sortie)[0].challenge,deadline:0},
      msgs:[{typeUrl:'/structs.structs.MsgPlanetRaidComplete',value:{fleetId:sortie.fleetId,proof:t.best!.hash}}]};
    inspect({...sortie,fleet:null});
    ok(txq.checkWork(raid)==='Checking progress','a missing fleet is not a withdrawal');
    inspect(sortie);
    ok(txq.checkWork(raid)===null,'a verified returning fleet can complete the same raid');
    inspect({...sortie,fleet:{...sortie.fleet!,status:'onStation'}});
    ok(txq.checkWork(raid)===false,'a confirmed withdrawal ends the attempt');
    empire.players.delete('1-7');
    ok(txq.checkWork(assembly)===false,'ending the last watch withdraws even undated work');
    live.height=link.height;
    live.lastBlockAt=Date.now()-60000;
    ok(inspect(player())==='Checking progress','a clock from before sleep cannot clear an order');
    live.lastBlockAt=Date.now();
    ok(inspect(player({online:false}))==='Restore power','a power cut holds queued work');
    Object.assign(queued,{status:'signing',attempts:1});
    ok(inspect(player({planet:{Planet:{locationListStart:'9-74'}} as PlanetFull}))==='Orbit blocked' &&
      gate.holdWork(queued) && queued.status==='waiting' && queued.attempts===0 && !queued.hash,
      'a raider arriving during signing spends no attempt and leaves no signed marker');
    ok(inspect(player())===null && !gate.holdWork(queued),'clearing orbit releases that same order');
    txq.paused=true;
    ok(gate.holdWork(queued),'a pause while preparing the order prevents signing');
    txq.paused=false;
    ok(inspect(player({account:2}))===false,'a changed assignment cannot use an earlier key');
    const storage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
    const watching=empire.watch,stop=empire.unwatch,changes:string[]=[];
    const values=new Map([['structs.pow.help','[["1-7",0]]']]);
    let full=false;
    const assignments=()=> (pow as unknown as {assignments():void}).assignments();
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
      getItem:(key:string)=>values.get(key),
      setItem:(key:string,value:string)=>{
        if (full || key==='structs.txq.inbox') throw Error('Full');
        values.set(key,value);
      },
    }});
    try {
      empire.watch=id=>{changes.push('+'+id);};
      empire.unwatch=id=>{changes.push('-'+id);};
      assignments();
      ok(inspect(player({account:-1}))===null,'a watched assignment with the chosen signer may finish');
      values.set('structs.pow.help','[["1-7",2]]');
      ok(txq.checkWork(queued)===false,'a signer change in another tab revokes the pending completion before the event arrives');
      values.clear();
      ok(txq.checkWork(queued)===false && changes.join()==='+1-7,-1-7','stopping help releases just one watch');
      values.set('structs.pow','{"signers":{"1-7":2}}');
      ok(inspect(player())===false,'another tab changed the signer of a local pilot');
      values.set('structs.pow','{"autoSubmit":false}');
      const auto:TxJob={...queued,status:'signing',attempts:1};
      ok(!queued.work?.manual && txq.checkWork(queued)===false && gate.holdWork(auto) &&
        auto.status==='cancelled' && !auto.attempts && !auto.hash,'turning off automatic orders in another tab wins even before its event arrives');
      (pow as unknown as {settled(j:TxJob):void}).settled(auto);
      ok(pow.readyAt(player(),t.objectId)===t,'an automatic order retired before signing is ready for immediate manual Finish');
      // A full follower inbox must leave the solution available and
      // explain why nothing was sent. Use the real queue for this tap.
      const enqueue=txq.enqueue;
      leader.isLeader=false;
      txq.enqueue=old.enqueue;
      try {
        pow.submit(t);
        ok(t.status==='idle' && !t.jobId && !txq.jobs.length && t.error===storageError &&
          pow.readyAt(player(),t.objectId)===t && t.best?.nonce==='9',
          'a refused Finish remains ready without a phantom order');
      } finally {leader.isLeader=true;txq.enqueue=enqueue;}
      pow.submit(t);
      ok(orders.length===2 && !t.error && !!staged?.work?.manual && txq.checkWork(staged)===null,
        'the deliberate tap can still use the original answer');
      orders.pop();
      values.set('structs.pow','{"autoSubmit":true,"enabled":false,"signers":{"1-8":4}}');
      assignments();
      values.set('structs.pow','{"autoSubmit":false,"enabled":true,"signers":{"1-8":3}}');
      pow.save({threads:0});
      const saved=()=>JSON.parse(values.get('structs.pow')!);
      ok(!saved().autoSubmit && saved().enabled && saved().signers['1-8']===3,
        'changing CPU count preserves a new signer and manual finishing before the settings event');
      values.set('structs.pow','{"autoSubmit":true,"signers":{"1-9":4}}');
      pow.setSigner('1-8',2);
      ok(saved().autoSubmit && saved().signers['1-8']===2 && saved().signers['1-9']===4,
        'editing one pilot keeps another pilot’s latest signing account');
      values.set('structs.pow.help','[["1-8",3]]');
      pow.help('1-9',2);
      ok(pow.helping.get('1-8')===3 && pow.helping.get('1-9')===2,
        'adding a helper preserves an assignment changed in another tab');
      values.set('structs.pow.help','[["1-8",4]]');
      pow.stopHelping('1-9');
      ok(values.get('structs.pow.help')==='[["1-8",4]]' && changes.filter(x=>x==='-1-9').length===1,
        'a late Stop neither restores an old signer nor releases the same watch twice');
      full=true;
      ok(!pow.help('1-9',2) && !pow.stopHelping('1-8') && !pow.setSigner('1-7',2) && !pow.save({threads:1}) &&
        !pow.helping.has('1-9') && pow.helping.get('1-8')===4 && !pow.settings.signers?.['1-7'] && !pow.settings.threads,
        'failed shared edits leave the displayed signer, crew and worker count unchanged');
      full=false;
      values.set('structs.pow','{"autoSubmit":false}');
      values.set('structs.pow.help','[]');
      ok(inspect(player())===false && !pow.settings.autoSubmit && !pow.helping.size,
        'a failed local edit cannot mask a later stop from the other tab');
      values.set('structs.pow','{"autoSubmit":true}');
      assignments();
    } finally {
      empire.watch=watching;empire.unwatch=stop;
      values.clear();assignments();
      if (storage) Object.defineProperty(globalThis,'localStorage',storage);
      else Reflect.deleteProperty(globalThis,'localStorage');
    }
    const changed=view({});changed.job!.challenge=C2;
    ok(inspect(player({steps:new Map([[t.objectId,changed]])}))===false,'a new attempt retires the old answer');
    inspect(player());
    const expired=structuredClone(queued);
    expired.work!.deadline=DEADLINE-3601;
    live.height=0;
    ok(txq.checkWork(expired)==='Checking progress','wait for chain time before expiring work after a restart');
    live.height=link.height;
    ok(gate.holdWork(expired) && expired.status==='cancelled' && !expired.hash && !expired.attempts,
      'a new day cancels unsent work without broadcasting or retrying');
  } finally { Reflect.deleteProperty(wallet,'unlocked');Object.assign(live,link); }
  // Handovers can borrow a worker, never the miner's right to place an order.
  const handover: HandoverWork={kind:'handover',id:'handover:1',account:0,challenge:t.challenge,
    createdAt:1,work:t.work,start:0,range:0,deadline:0,status:'idle',best:null,hashes:0,rate:0,workers:0};
  const pool=pow as unknown as {assignment(id:string):HandoverWork | undefined;
    found(job:HandoverWork,nonce:string,hash:string):void};
  pow.prepare(handover);
  pow.discover();
  ok(pool.assignment(handover.id)===handover && !pow.tasks.has(handover.id) &&
    !pow.active.some(x=>x.id===handover.id),'a visit survives ordinary rediscovery outside the order list');
  const next={...handover,id:'handover:2'};
  pow.prepare(next);
  pow.stopPreparing(handover);
  ok(!pool.assignment(handover.id) && pool.assignment(next.id)===next,'late messages and cleanup cannot replace the next visit');
  pool.found(next,'9','0'.repeat(64));
  tick();
  ok(pow.solved(next) && orders.length===1 && !txq.jobs.length,'a ready handover never submits even with automatic orders enabled');
  pow.stopPreparing(next);
  tick();
  ok(!pool.assignment(next.id) && orders.length===1,'canceling the handover leaves no order to send later');
  // Hold the player's cancellation separately from queue history and the
  // short backoff for a refusal. A different attempt is still automatic.
  const storage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const values=new Map<string,string>();
  let blocked='structs.txq.v1';
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:(key:string)=>values.get(key),setItem:(key:string,value:string)=>{
      if (blocked===key) throw Error('Storage full');
      values.set(key,value);
    },
  }});
  const engine=pow as unknown as {settled(j:TxJob):void;assignments():void;takeOver():void;manual:Map<string,[string,string]>};
  const off=txq.onSettled(j=>engine.settled(j));
  try {
    txq.jobs=[{...queued,status:'waiting'}];
    ok(txq.cancel(queued.id) && !pow.automatic(t) && !t.holdUntil && !t.jobId && t.best?.nonce==='9',
      'Cancel keeps the answer for a deliberate finish without starting a retry timer');
    ok(!txq.canRetry(txq.jobs[0]),'only the current Finish action can submit a cancelled step');
    engine.manual.clear();
    ok(txq.checkWork(queued)===false && !pow.automatic(t),'a stale queue write cannot revive the cancelled order');
    blocked='';
    txq.clearDone();
    // The other tab missed both the cancel and clearing the list.
    Object.assign(t,{status:'submitting',jobId:queued.id});
    engine.manual.clear();engine.takeOver();
    ok(!t.jobId && t.status==='idle' && !pow.automatic(t),'a missed receipt on takeover never leaves a stuck or automatic submission');
    empire.players.set(t.playerId,player({planet:{Planet:{locationListStart:'9-74'}} as PlanetFull}));
    pow.discover();tick();pow.submit(t);
    empire.players.set(t.playerId,player());pow.discover();
    live.height+=205;tick();
    ok(!txq.jobs.length && !pow.automatic(t) && pow.readyAt(player(),t.objectId)===t && orders.length===1,
      'clearing history, reloading, a withdrawal and the longest retry cannot send a cancelled completion');
    for (const other of [{account:-1},{workPending:true},{account:1},{playerId:'1-9'}])
      ok(!pow.readyAt(player(other),t.objectId),'only the current pilot sees a ready marker');
    {
      const lookup=wallet.account,signers=pow.settings.signers;
      const linked={...t,account:3};
      const receipt={...queued,account:3,signer:'relay'};
      wallet.account=i=>i===3?{address:'relay',index:3,label:'Beacon',role:'key',createdAt:1}:lookup(i);
      pow.tasks.set(t.id,linked);
      ok(!pow.readyAt(player(),t.objectId),'a field key by itself has no assignment');
      pow.settings.signers={[t.playerId]:3};
      ok(pow.readyAt(player(),t.objectId)===linked && pow.ownsOrder(player(),receipt),
        'the owner can finish at the machine and see the receipt for the configured key');
      ok(!pow.ownsOrder(player(),{...receipt,signer:'retired'}) && !pow.ownsOrder(player(),{...receipt,source:'you'}),
        'a former key and unrelated actions stay out of the work drawer');
      pow.settings.signers=signers;
      pow.tasks.set(t.id,t);
      wallet.account=lookup;
      const guest=player({account:-1,playerId:'1-99'});
      empire.players.set(guest.playerId,guest);
      const help={...t,playerId:guest.playerId};
      pow.helping.set(guest.playerId,t.account);
      ok(pow.assigned(player(),help) && !pow.assigned(player({account:2}),help),
        'only the pilot lending help sees the pending work');
      pow.helping.delete(guest.playerId);
      ok(!pow.assigned(player(),help),'a withdrawn assignment loses its Finish action');
      empire.players.delete(guest.playerId);
    }
    ok(pow.automatic({...t,challenge:t.challenge.slice(0,-1)+'z'}) && pow.automatic({...t,objectId:'5-19'}) &&
       pow.automatic({...t,playerId:'1-8'}),'manual finish is specific to the player, machine and full challenge');
    blocked='structs.pow.manual';
    engine.settled({...queued,id:'second',status:'cancelled',error:'Cancelled'});
    engine.assignments();
    ok(txq.checkWork({...queued,id:'second'})===false,'a failed hold write survives a later settings read in the same tab');
    blocked='';
    const link={state:live.state,lastBlockAt:live.lastBlockAt};
    live.state='live'; live.lastBlockAt=Date.now();
    ok(txq.checkWork({...queued,id:'delayed',work:{...queued.work!,manual:queued.id}})===false,
      'a delayed Finish from before the second cancellation cannot override it');
    pow.submit(t);pow.submit(t);
    ok(orders.length===2 && staged?.work?.challenge===t.challenge && txq.checkWork(staged)===null,
      'a new deliberate Finish can submit the original answer exactly once');
    Object.assign(live,link);
    txq.jobs=[{...queued,status:'success'}];
    engine.takeOver();
    txq.jobs=[];
    ok(t.won && pow.automatic(t) && !engine.manual.size,'success retires the saved hold');
    // Simulate a reload when only the queue could persist the decision.
    txq.jobs=[{...queued,status:'cancelled',error:'Cancelled'}];
    values.delete('structs.pow.manual');engine.manual.clear();pow.tasks.delete(t.id);
    engine.takeOver();
    ok(!pow.automatic(t) && values.has('structs.pow.manual'),'a cancelled queue entry restores the manual hold on rediscovery');
    values.delete('structs.pow.manual');engine.manual.clear();engine.takeOver();
    ok(!pow.automatic(t),'an existing task in the incoming signing tab restores that hold too');
    engine.manual.clear();values.delete('structs.pow.manual');
    const legacy:TxJob={...queued,id:'legacy',work:undefined,status:'waiting',proto:PROTO_REF,msgs:[{...queued.msgs[0],
      value:{structId:t.objectId,proof:proofFor(t.challenge,'9'),nonce:'9'}}]};
    txq.jobs=[legacy];
    ok(txq.cancel(legacy.id) && !pow.automatic(t) && !txq.canRetry(legacy),
      'withdrawing a pre-update order requires Finish for the same assignment');
    values.delete('structs.pow.manual');engine.manual.clear();
    engine.takeOver();
    ok(!pow.automatic(t) && pow.automatic({...t,challenge:build.challenge}),
      'an old cancellation survives a reload without holding a new step on the same machine');
    values.delete('structs.pow.manual');engine.manual.clear();
    const restored:TxJob={...legacy,id:'old-auto',status:'queued',error:undefined};
    txq.jobs=[restored];
    ok(gate.holdWork(restored) && restored.status==='cancelled' && !pow.automatic(t),
      'an unsigned order from before the update retires into manual Finish');
    const next={...t,status:'idle' as const};
    txq.jobs=[{...legacy,status:'failed',error:'No receipt',unknown:true}];
    txq.clearDone();
    ok(!pow.canFinish(next) && pow.canFinish({...next,challenge:build.challenge}),
      'an uncertain pre-update order blocks only a repeat of that same answer');
    txq.jobs=[];engine.manual.clear();pow.tasks.set(t.id,t);
    orders.pop();live.height-=205;
  } finally {
    off();
    if (storage) Object.defineProperty(globalThis,'localStorage',storage);
    else Reflect.deleteProperty(globalThis,'localStorage');
  }
  // Lose a single raid read after reaching the breach. Reopen only on a
  // fresh matching report, even if an earlier order failed in the gap.
  const refresh=(patch:Partial<PlayerState>)=>{
    empire.players.set(sortie.playerId,{...sortie,...patch});
    pow.discover();
  };
  live.height=1200;
  Object.assign(sortie.raid!,{status:'eligible',height:String(live.height)});
  refresh({});
  const breach=pow.active.find(task=>task.kind==='raid')!;
  breach.best=t.best;
  refresh({raid:null});tick();pow.submit(breach);
  ok(!pow.active.includes(breach) && orders.length===1,'missing work parks completion without an order');
  breach.status='idle';tick();pow.submit(breach);
  ok(orders.length===1,'a late rejection cannot revive a stale completion');
  refresh({online:false});tick();
  ok(breach.held==='offline' && orders.length===1,'a confirmed breach still requires power');
  refresh({});tick();tick();
  ok(pow.active.includes(breach) && breach.best===t.best && orders.length===2 &&
    orders[1].endsWith('.MsgPlanetRaidComplete'),'the same breach resumes with its saved answer and finishes once');
  live.height=1000;
  empire.players.set('1-7',player());
  wallet.account=old.account;txq.enqueue=old.enqueue;leader.isLeader=old.leader;pow.settings=old.settings;
}
t.status = 'done'; t.won = true; pow.discover();
ok(t.status === 'done', 'a proof that landed never comes back, whatever a lagging read says');
empire.players.set('1-7', player({ steps: new Map([['5-14', view({ job: { ...view({}).job!, challenge: C3 } })]]) })); pow.discover();
ok([...pow.tasks.values()].filter((x) => x.kind === 'mine' && x.status !== 'done').length === 1 && !pow.tasks.get([...pow.tasks.keys()].find((k) => k.startsWith('mine') && k !== step.id)!)!.best, 'a new challenge is a new job, with nothing found yet');

/* ── What a rig says ────────────────────────────────────────────────────── */
const says = (o: Partial<ProductionView>) => stepText(view(o), day);
ok(says({}).short === '1/3 …' && says({ underRaid: true }).tone === 'c-enemy', 'being solved, or held up by a raider');
ok(says({ online: false, job: null, activationBlocker: '' }).canStart && /starts over/.test(says({ online: false, job: null, activationBlocker: '' }).words), 'today’s step still to do: switch it on, or lose the run');
ok(says({ online: false, job: null, solvedToday: true, progress: 2, activationBlocker: 'solved_today' }).short === '2/3 ✓' && !says({ online: false, solvedToday: true, activationBlocker: 'solved_today' }).canStart, 'done for today');
const zero = says({ online: false, job: null, solvedToday: true, progress: 0, activationBlocker: 'solved_today' });
ok(/Today’s step is done/.test(zero.words) && !/made|3\/3/.test(zero.words + zero.short), 'zero progress on a solved day (finished, or the rig was lost) claims no ore');
ok(!says({ online: false, job: null, progress: 0, activationBlocker: 'no_ore' }).canStart, 'nothing to mine: nothing to start');

/* ── Events and refusals ────────────────────────────────────────────────── */
const ew = eventData([{ key: 'action', value: '"opened"' }, { key: 'job', value: '{"objectId":"9-7","planetId":"2-5"}' }, { key: 'msg_index', value: '0' }]);
ok(ew.action === 'opened' && touchedIds('EventWork', ew).join() === '9-7,2-5', 'an event of several fields keeps them all, and names whom it touches');
ok(eventData([{ key: 'gridRecord', value: '{"attributeId":"0-1-7"}' }]).attributeId === '0-1-7' && eventData([]) === null, 'an event of one field is still that field');
ok(touchedIds('EventProduction', { window: {}, production: { playerId: '1-7', structId: '5-14' }, action: 'credited' }).join() === '1-7,5-14', 'a credited step touches its player and rig');
ok(/opens at block 1093/.test(humanError(1800, 'structs', 'work failure for input (ab) when trying to build on struct 5-1: not_open until height 1093')) && /puzzle/i.test(humanError(1800, 'structs', 'work failure for input (ab) when trying to build on struct 5-1: proof_rejected')), 'refusals in plain words, with the height the engine waits for');
ok(/midnight/.test(humanError(1200, 'structs', 'struct 5-14 is solved_today, required next_window for activate')), 'a second go at today’s step says when');

if (fails) { console.error(`work: ${fails} check(s) failed`); process.exit(1); }
console.log('work: all checks passed');
process.exit(0);
