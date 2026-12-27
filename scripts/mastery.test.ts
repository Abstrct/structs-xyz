import assert from 'node:assert/strict';
import { advance, CHARGE, dailyKey, decode, encode, HZ, input, MAX_CODE, playback, start, type Run } from '../src/game/mastery/engine';

const day = '2027-02-14';
assert.equal(dailyKey(new Date('2027-02-13T23:59:59-03:00')), day);
assert.deepEqual(start('daily', day), start('daily', day));
assert.notDeepEqual(start('daily', day).segments, start('daily', '2027-02-15').segments);
assert.equal(start('practice').segments.length, 3);

function perfect(r: Run, target = Infinity) {
  while (!r.done && r.blasts < target) {
    advance(r, r.tick + 1);
    if (r.shot === 'aim' && r.segments[r.cursor]?.clear) input(r, 'lock');
  }
  return r;
}

const daily = perfect(start('daily', day));
assert.equal(daily.tick, 60 * HZ);
assert.equal(daily.score, 5400); // v1 golden course
assert.equal(daily.locks, daily.cleanLocks);
assert.equal(daily.segments.length, 8);
assert.equal(daily.bestStreak, 15);
assert.equal(daily.mult, 4);
assert.deepEqual(daily.splits.slice(0, 5), [106, 404, 625, 874, 1228]);
assert.equal(input(daily, 'lock'), false);
const code = encode(daily);
assert.match(code, /^[A-Za-z0-9_-]+$/);
assert.deepEqual(decode(code), daily);
const edge = daily.inputs[0].tick;
assert.equal(playback(daily, edge).cursor, 0);
assert.equal(playback(daily, edge + 1).cursor, 1);

// Scrubbing to a timestamp or playing the same recording at 17Hz, 60Hz or
// 120Hz all place the same locked gaps at the same instant.
for (const fps of [17, 60, 120]) {
  const ghost = start('daily', day);
  for (let frame = 0; frame <= 60 * fps; frame++) {
    const tick = frame * HZ / fps;
    advance(ghost, tick, daily);
    if (frame % (5 * fps) === 0) assert.deepEqual(ghost, playback(daily, tick));
  }
  assert.deepEqual(ghost, daily);
}
const classic = perfect(start('classic', 'fixture'), 1);
assert.equal(classic.left + classic.tick, 95 * HZ);
perfect(classic);
assert(classic.tick >= 360 * HZ && classic.tick <= 360 * HZ + 40);
assert(encode(classic).length <= MAX_CODE);
assert.deepEqual(decode(encode(classic)), classic);

// A reset rewinds the rock without rewinding the clock or killing a streak.
const r = perfect(start('practice'), 1);
advance(r, r.tick + 66);
assert.equal(r.shot, 'aim');
assert.equal(input(r, 'reset'), false);
const initial = structuredClone(r.segments);
assert(input(r, 'lock'));
assert(!input(r, 'lock'));
assert(r.bad && r.hit === 0);
const left = r.left;
advance(r, r.tick + 10);
assert(input(r, 'reset'));
assert.deepEqual(r.segments, initial);
assert.equal(r.left, left - 10);
assert.equal(r.mult, 2);
assert.equal(r.score, 100);
assert.equal(r.resets, 1);
for (let i = 0; i < 3; i++) {
  advance(r, r.tick + 8);
  assert(input(r, 'lock'));
}
assert.equal(r.shot, 'charge');
assert.equal(input(r, 'reset'), false);
advance(r, r.tick + CHARGE);
assert.equal(r.shot, 'fire');
advance(r, r.tick + 3);
assert.equal(r.shot, 'hit');
assert.equal(r.score, 50);
assert.equal(r.hits, 1);
assert.equal(r.mult, 1);
advance(r, Infinity);
assert.deepEqual(decode(encode(r)), r);

// A committed final shot resolves even when the buzzer sounds mid-charge.
const late = start('daily', day);
for (const t of [0, 12, 24, 3599]) { advance(late, t); assert(input(late, 'lock')); }
advance(late, 3600);
assert(!late.done && !late.left);
advance(late, Infinity);
assert(late.done && late.tick > 3600 && late.score === 0 && late.hits === 1);
assert.deepEqual(decode(encode(late)), late);
const blind = start('daily', day);
advance(blind, Infinity);
assert.deepEqual(decode(encode(blind)), blind);

// Malformed and overlong records, bad calendar dates and impossible inputs.
const forged = (bytes: number[]) => Buffer.from([16, 10, 0, bytes.length, ...Buffer.from(day), ...bytes]).toString('base64url');
const malformed = start('daily', '2027-02-30');
advance(malformed, Infinity);
for (const invalid of ['', 'A'.repeat(MAX_CODE + 1), '/', '!!', code + '=', code + 'AA', code.slice(0, -2),
  encode(malformed), forged([1]), forged([0, 2]), forged([128, 0]), forged([0, 20, 20, 20, 20])]) {
  assert.equal(decode(invalid), null, invalid.slice(0, 35));
}
console.log('Mine Blaster · fixed 60 Hz, three modes, timer, reset, final shot, ghost seeking and bounded replay checks passed');
