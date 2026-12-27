/** Run with node --import tsx scripts/warTurn.test.ts. No network or vault. */
import assert from 'node:assert/strict';
import { answerPath, playInvite, readInvite, type TurnInvite } from '../src/game/warTurn';
import { TURNING_CASES, openTurn, playTurn, turnFromReplay } from '../src/sim/turning';

const fragment = (path: string) => new URL(path, 'https://xyz.invalid').hash;
const crew = { op: 'Nadir_11', entry: 's-93', author: '翼 👩‍🚀, #1 | <Pilot> &' };
const turns = TURNING_CASES.map(c => openTurn(c.id)!);
turns.push(turnFromReplay(turns[0].replay)!);

for (const t of turns) {
  const { code } = t;
  assert.deepEqual(readInvite(fragment(answerPath({ code }))), { code }, 'exercise alone');
  assert.deepEqual(readInvite(fragment(playInvite({ code, op: crew.op }))), { code, op: crew.op });
  for (const [choice, option] of t.choices.entries()) {
    const invitation = { code, ...crew, choice };
    const url = playInvite(invitation);
    assert.ok(url.startsWith('/turn#crew='));
    const opened = readInvite(fragment(url))!;
    assert.deepEqual(opened, invitation);
    const paired = openTurn(opened.code)!;
    const mine = (choice + 1) % t.choices.length;
    const result = playTurn(paired, paired.choices[mine].msg);
    const peer = playTurn(paired, paired.choices[opened.choice!].msg);
    assert.deepEqual(peer, playTurn(t, option.msg), 'crew replay uses the same starting state');
    const response = answerPath({ ...opened, choice: mine });
    assert.ok(response.startsWith('/war#reply='));
    const reply = readInvite(fragment(response))!;
    assert.deepEqual(reply, { code, op: crew.op, entry: crew.entry, choice: mine }, 'reply carries my choice only');
    assert.deepEqual(playTurn(t, t.choices[reply.choice!].msg), result);
  }
}

const longest = { code: 'crossfire', op: '-'.repeat(36), entry: '_'.repeat(36), author: '🌙'.repeat(48), choice: 0 };
assert.deepEqual(readInvite(fragment(playInvite(longest))), longest);
for (const patch of [
  { code: '' }, { code: 'combat/' + 'a'.repeat(64) + '/call/1' }, { code: 'T0.Rabcd' }, { code: 'T121.Rabc' },
  { code: 'T1.R' + 'x'.repeat(15990) }, { code: '/war' }, { code: 'crossfire#' }, { code: 'crossfire\n' },
  { op: 'bad/id' }, { op: 'x'.repeat(37) }, { op: undefined }, { entry: 'x'.repeat(37) }, { entry: '..' },
  { author: '\u202e' }, { author: '\ud800' }, { author: '  ' }, { author: 'x'.repeat(49) }, { author: 'A\nB' },
  { choice: NaN }, { choice: -1 }, { choice: .5 }, { choice: 3 },
] satisfies Partial<TurnInvite>[]) assert.equal(playInvite({ ...longest, ...patch }), '');
for (const hash of [
  '', '#crew=', '#reply=intercept', '#play=intercept,,,,', '#reply=crossfire,,,name,1',
  '#crew=intercept,,,%,', '#crew=intercept,,,%61,', '#crew=intercept,,,%0D,',
  '#crew=intercept,,,,0,1', '#crew=intercept,,,,00', '#reply=intercept,,,,%30',
  '#crew=intercept,,,,1&choice=2', '#crew=intercept,,,,' + 'x'.repeat(20000),
]) assert.equal(readInvite(hash), null);
console.log('War Table drills, paired orders and invalid handoffs passed.');
