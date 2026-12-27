import assert from 'node:assert/strict';
import { chapter, contacts, intercept, outcome, resumeSunrise, saveSunrise, yard } from '../src/game/sunrise';
import { decodeOp, encodeOp } from '../src/game/campaign';
import { openTurn, playTurn } from '../src/sim/turning';

const endings = new Map<string, number>();
for (const [route, target] of contacts.entries()) for (const [design, hull] of yard.entries()) {
  const { turn } = intercept(route, design);
  assert.equal(turn.choices.length, 3);
  assert.equal(turn.original.success, false);
  assert.equal(turn.replay.units[1].type, hull.id);
  assert.equal(turn.replay.units[3].type, target.threat);
  const winners = turn.choices.map(v => playTurn(turn, v.msg).success);
  assert.equal(winners.filter(Boolean).length, 1);
  for (const [choice, survived] of winners.entries()) for (const decision of [0, 1]) {
    const path = [route, design, choice, decision];
    const run = outcome(path);
    const launch = survived && (route === 0 ? design === 2 : design === 1);
    assert.equal(run.success, launch === (decision === 0));
    assert.equal(run.slots, target.slots - Number(design === 0));
    assert.equal(run.result.success, survived);
    endings.set(run.title, (endings.get(run.title) ?? 0) + 1);
    const op = decodeOp(encodeOp(chapter(path, 'Rook')))!;
    assert.equal(op.entries.length, 5);
    assert.ok(op.entries.every((e, i) => e.world.startsWith('sim-') && e.parent === op.entries[i - 1]?.id));
    assert.equal(op.entries[1].hull, hull.id);
    assert.equal(op.entries[3].call, decision === 1 ? 'hold' : 'review');
    const request = op.entries[4];
    assert.equal(request.request, 'pilot');
    assert.equal(request.world, target.id);
    assert.equal(request.choice, choice);
    const replay = openTurn(request.turn!)!;
    assert.equal(playTurn(replay, replay.choices[choice].msg).summary, run.result.summary);
  }
}
assert.equal(endings.size, 4);
assert.equal(endings.get('Approach clear'), 2);
assert.throws(() => encodeOp(chapter([0, 2, 1, 0], '')));

let value = '';
const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem(key: string) { return value || storage.get(key); },
  setItem(key: string, data: string) { storage.set(key, data); },
} });
const path = [1, 1, 2, 0];
const campaign = 'ABCDEFGHIJKLMNOP';
assert.ok(saveSunrise('guest', { path, campaign }));
assert.deepEqual(resumeSunrise('guest'), { path, campaign });
assert.deepEqual(resumeSunrise('commander'), { path: [] });
for (const invalid of ['{', 'null', '[]', ...[[2], [0, 3], [1, 2, 4], [1, 2, -1], [0.5], ['0'], [...path, 0]].map(path => JSON.stringify({ path }))]) {
  value = invalid;
  assert.deepEqual(resumeSunrise('guest'), { path: [] });
}
value = JSON.stringify({ path, campaign: '../bad' });
assert.deepEqual(resumeSunrise('guest'), { path });
Object.defineProperty(globalThis, 'localStorage', { get() { throw Error('Storage blocked'); } });
assert.equal(saveSunrise('guest', { path }), false);
assert.deepEqual(resumeSunrise('guest'), { path });
assert.deepEqual(resumeSunrise('commander'), { path: [] });
console.log('Black Sunrise · 36 paths, six playable flight recorders, four endings and scoped progress');
