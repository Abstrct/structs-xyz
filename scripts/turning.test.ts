/** Run with node --import tsx scripts/turning.test.ts. No network or vault. */
import assert from 'node:assert/strict';
import { Chain, type Msg } from '../src/sim/chain';
import { CPU, YOU, chainSetup, decodeReplay, encodeReplay, layout, validate, type ReplayCode } from '../src/sim/fleets';
import { TURNING_CASES, openTurn, playTurn, turnFromReplay, type Turn } from '../src/sim/turning';
import { Ai } from '../src/sim/ai';
import { BattleSession } from '../src/screens/battle/session';

function check(turn: Turn) {
  assert.equal(validate(turn.replay.units), null);
  assert.equal(turn.before.height, turn.height - 1);
  assert.ok(turn.before.structs[turn.focus].health > 0);
  const snapshot = JSON.stringify(turn);
  assert.ok(turn.choices.length >= 2 && turn.choices.length <= 3);
  const results = turn.choices.map(c => {
    const result = playTurn(turn, c.msg);
    assert.equal(result.block.height, turn.height);
    assert.ok(result.reason && result.summary && c.detail && c.label);
    const own = result.block.txs.filter(t => t.signer === YOU.id);
    assert.equal(own.length, Number(!!c.msg));
    if (c.msg) assert.ok(own[0].ok, own[0].error || c.label);
    const others = result.block.txs.filter(t => t.signer === CPU.id).map(t => t.msg);
    assert.deepEqual(others, turn.original.block.txs.filter(t => t.signer === CPU.id).map(t => t.msg));
    const hp = Object.values(turn.before.structs).filter(s => s.health !== (result.chain.get(s.id)?.health ?? 0));
    assert.deepEqual(result.changes, hp.map(s => ({ id: s.id, before: s.health, after: result.chain.get(s.id)?.health ?? 0 })));
    assert.deepEqual(playTurn(turn, c.msg), result);
    return result;
  });
  assert.ok(results.some(r => r.success) && results.some(r => !r.success), 'one decision can change the outcome');
  assert.deepEqual(playTurn(turn, turn.originalMsg), turn.original, 'the exact original slot stays playable');
  assert.equal(JSON.stringify(turn), snapshot, 'retries leave the frozen frame and original untouched');
  assert.deepEqual(openTurn(turn.code), turn, 'the same local lesson opens from the public link');
  return results;
}

// These are executable positions, including the incoming order that fails
// precisely because the chosen move changed its target or destroyed its ship.
const lessons = TURNING_CASES.map(({ id }) => {
  const turn = openTurn(id)!;
  const results = check(turn);
  assert.equal(results.filter(r => r.success).length, 1);
  assert.ok(!turn.original.success);
  return { turn, results };
});
const [intercept, riptide, crossfire] = lessons;
const guard = intercept.results[1];
assert.deepEqual(guard.changes, [{ id: '5-102', before: 3, after: 1 }, { id: '5-104', before: 3, after: 0 }]);
assert.equal(guard.chain.get('5-101')!.health, 2);
assert.match(guard.reason, /Counterfire/);
assert.equal(riptide.results[0].chain.get('5-101')!.ambit, 'water');
assert.equal(riptide.results[0].block.txs[1].code, 'combat_targeting');
assert.equal(crossfire.turn.before.get('5-103')!.ambit, 'air');
assert.equal(crossfire.turn.original.chain.get('5-103')!.ambit, 'space');
assert.equal(crossfire.results[2].chain.get('5-103')!.health, 0);

// An actual simulator replay with title and result metadata supplied by a
// player. Only the inputs belong in a challenge, including on re-sharing.
const code: ReplayCode = { ...intercept.turn.replay, title: 'Admiral Private', winner: 'cpu' };
const shared = turnFromReplay(code)!;
assert.match(shared.code, /^T1\.R/);
assert.equal(shared.focus, '5-101');
assert.deepEqual(shared.original.chain, intercept.turn.original.chain);
const cleaned = decodeReplay(shared.code.split('.')[1])!;
assert.equal(cleaned.title, undefined);
assert.equal(cleaned.end, undefined);
assert.equal(cleaned.winner, undefined);
check(shared);

// The lead-in includes an unsuccessful order, an empty block, and a shot
// in the original execution order. The provisional first order is never
// substituted for an earlier one. An empty slot acts before the enemy.
const wrongShip: Msg = { '@type': '/structs.structs.MsgStructDefenseSet', defenderStructId: '5-104', protectedStructId: '5-103' };
const delayed = { ...code, end: 1003, txs: [
  { height: 1001, signer: YOU.id, msg: wrongShip },
  { ...code.txs[1], height: 1003 },
] };
const inserted = turnFromReplay(delayed)!;
assert.equal(inserted.replace, false);
assert.equal(inserted.originalMsg, null);
assert.equal(inserted.before.txSeq, 1);
assert.equal(inserted.height, 1003);
assert.equal(inserted.before.chargeOf(YOU.id), 11);
const insertedResults = check(inserted);
assert.ok(insertedResults.some(r => r.success && r.block.txs[0].signer === YOU.id && r.block.txs[1].signer === CPU.id));
assert.equal(turnFromReplay(delayed, 1002), null);
assert.equal(turnFromReplay(delayed, 1004), null);
const cpuFirst = { ...code, txs: [
  { ...code.txs[1], msg: { '@type': '/structs.structs.MsgStructDefenseSet', defenderStructId: '5-104', protectedStructId: '5-103' } as Msg },
  code.txs[0],
] };
const afterGuard = turnFromReplay(cpuFirst)!;
assert.ok(afterGuard.replace);
assert.ok(check(afterGuard).every(r => r.block.txs[0].signer === CPU.id), 'a counterfactual cannot steal initiative');
assert.equal(turnFromReplay({ ...code, txs: code.txs.slice().reverse() }), null, 'enemy kills our flagship before our slot');
const quiet = turnFromReplay({ ...cpuFirst, stalemate: 'quiet', end: 1051 })!;
assert.equal(openTurn(quiet.code)?.replay.end, 1051, 'preserve the silent tail for full replay');
assert.deepEqual(quiet.original, afterGuard.original, 'an end annotation cannot affect the order');
assert.equal(turnFromReplay({ ...code, txs: [{ ...code.txs[0], msg: {} as Msg }] }), null);

// Foreign, truncated, coercible, excessively long and ambiguous links.
for (const s of ['', 'unknown', 'T1.', 'T0.RAA', shared.code + '#', shared.code.slice(0, -15),
  shared.code.replace('T1.', 'T01.'), shared.code.replace('T1.', 'T121.'), 'T1.R' + 'a'.repeat(20000),
  'T1.' + encodeReplay(code), 'T1.' + encodeReplay({ ...code, units: code.units.slice(1) }),
  'T1.' + encodeReplay({ ...cleaned, seed: '' }), 'T1.' + encodeReplay({ ...cleaned, start: 999 }),
  'T1.' + encodeReplay({ ...cleaned, txs: [{ ...cleaned.txs[0], signer: YOU.id }, cleaned.txs[0]] }),
  'T1.' + encodeReplay({ ...cleaned, txs: [{ ...cleaned.txs[0], height: 1121 }] }),
  'T1.' + encodeReplay({ ...cleaned, txs: [{ ...cleaned.txs[0], msg: { ...wrongShip, defenderStructId: '<img>' } }] }),
]) assert.equal(openTurn(s), null, s.slice(0, 30));

// Full bouts exercise varied order sequences, charge, fleet destruction,
// guards and seeded rolls. Compare against independent playback to the
// selected block, rather than merely checking two forks against each other.
const samples = process.env.STUDIO_TURN_STRESS ? 15 : 1;
const analysisMs: number[] = [];
for (const preset of ['easy', 'difficult', 'hard', 'random'] as const) for (let i = 0; i < samples; i++) {
  const seed = preset + '.' + i;
  const units = layout(preset, seed);
  const { setup } = chainSetup(units, seed, { player: 9, computer: 9 });
  const sim = new BattleSession(new Chain(setup), 'difficult', seed, 2000);
  sim.autopilot = new Ai(YOU.id, 'hard', seed);
  sim.start();
  for (let t = 0; t < 120 && !sim.finished; t++) sim.update(2000);
  assert.ok(sim.finished);
  const replay = { units, seed, start: 1000, txs: sim.executed, end: sim.finished.height, stalemate: sim.finished.stalemate };
  const begin = performance.now();
  const turn = turnFromReplay(replay);
  analysisMs.push(performance.now() - begin);
  assert.ok(turn, seed + ' should provide a playable alternative');
  check(turn);
  const chain = new Chain(setup);
  for (let h = 1001; h <= turn.height; h++) {
    if (h === turn.height) assert.deepEqual(chain, turn.before);
    for (const t of sim.executed) if (t.height === h) chain.submit(t.signer, t.msg);
    chain.produceBlock();
  }
  assert.deepEqual(chain, turn.original.chain);
}
analysisMs.sort((a,b) => a - b);
console.log('Turning Point passed · guest drills, decision links, initiative, malformed inputs and ' + analysisMs.length +
  ' complete battles. Analysis p95 ' + analysisMs[Math.ceil(analysisMs.length * .95) - 1].toFixed(1) + ' ms.');
