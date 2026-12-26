/* The proof engine and the daily steps, without a browser: which jobs a player's state makes, when
 * a score is good enough and when it may go out, what survives a re-read, and what a rig's state
 * says to a player. The hashing itself is scripts/pow.test.ts. */
import { live, eventData } from '../src/chain/live';
import type { ProductionView, WorkView } from '../src/chain/lcd';
import { empire, touchedIds, type PlayerState } from '../src/game/empire';
import { stepText } from '../src/game/steps';
import { pow, tasksFor } from '../src/pow/pow';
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
  steps: new Map([['5-14', view({})]]), builds: new Map([['5-1', work({})]]), raid: null, day, ...o } as unknown as PlayerState);
(live as unknown as { stamp: { chain: number; at: number } }).stamp = { chain: (DEADLINE - 3600) * 1000, at: Date.now() };

/* ── Jobs ───────────────────────────────────────────────────────────────── */
const [step, build] = ['mine', 'build'].map((k) => tasksFor(player()).find((t) => t.kind === k)!);
ok(tasksFor(player()).length === 2 && step.challenge.length === 64 && step.work === 600_000_000n && step.deadline === DEADLINE && step.label === 'Mine 2/3 5-14', 'a rig that is on owes today’s step; an unfinished build its puzzle');
ok(build.start === 1000 && build.range === 160 && !build.work && !build.deadline, 'a build is timed: its start and range');
ok(!tasksFor(player({ steps: new Map([['5-14', view({ online: false, job: null, solvedToday: true, activationBlocker: 'solved_today' })]]) })).some((t) => t.kind === 'mine'), 'a rig that has done its day owes nothing');
ok(tasksFor(player({ steps: new Map([['5-14', view({ submissionBlocker: 'under_raid' })]]) }))[0].held === 'under_raid' && tasksFor(player({ steps: new Map([['5-14', view({ submissionBlocker: 'activation_block' })]]) }))[0].held === '', 'a raider holds the proof back; the block it was switched on in is only the first-legal rule');
ok(tasksFor(player({ raid: work({ category: 'raid', objectId: '9-7', planetId: '2-5', challenge: C3, workRange: '25' }) })).some((t) => t.kind === 'raid' && t.objectId === '9-7' && t.range === 25) && !tasksFor(player({ raid: work({ status: 'queued', challenge: '' }) })).some((t) => t.kind === 'raid'), 'a raid is a job once the chain opens it, not while queued');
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
