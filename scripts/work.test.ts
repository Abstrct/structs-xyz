/* The proof engine and the daily steps, without a browser: which jobs a player's state makes, when
 * a score is good enough and when it may go out, what survives a re-read, and what a rig's state
 * says to a player. The hashing itself is scripts/pow.test.ts. */
import { live, eventData } from '../src/chain/live';
import { leader } from '../src/core/leader';
import { txq, type TxJob } from '../src/wallet/queue';
import { wallet } from '../src/wallet/wallet';
import type { PlanetFull, ProductionView, RawFleet, WorkView } from '../src/chain/lcd';
import { empire, touchedIds, type PlayerState } from '../src/game/empire';
import { stepText } from '../src/game/steps';
import { pow, tasksFor, type HandoverWork } from '../src/pow/pow';
import { hex16, limitFor } from '../src/pow/work';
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
  wallet.account=()=>({address:'fake',playerId:'1-7',index:0,role:'primary',label:'Nova',createdAt:1});
  txq.enqueue=m=>{
    orders.push((Array.isArray(m)?m[0]:m).typeUrl);
    return {id:'local'} as TxJob;
  };
  pow.settings={...old.settings,engine:'cpu',threads:0,autoSubmit:true};
  leader.isLeader=true;
  const tick=()=>{(pow as unknown as {tick():void}).tick();};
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
