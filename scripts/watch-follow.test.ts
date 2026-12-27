/* A follow-up compares two readings already on the device. No LCD or account. */
import assert from 'node:assert/strict';
import type { Brief, HoldReason } from '../src/game/watch/brief';
import type { Sighting } from '../src/game/watch/scout';

let reads = 0;
globalThis.fetch = async () => { reads++; throw Error('Unexpected network call'); };
const { followHold } = await import('../src/game/watch/follow');
const { pack, unpack } = await import('../src/game/watch/brief');

type Captain = Extract<Brief, { role: 'captain' }>;
type Fields = Partial<Sighting['target']>;
const at = Date.now() - 60_000;
const base: Sighting = { at, height: 380, target: {
  name: 'Private nickname', guildId: '0-2', playerId: '1-5', planetId: '2-42',
  ore: 4, shield: 25, firstBlock: 18, idle: 10, queued: false, visitors: 0, visitor: '', capacity: 1,
  defence: 'away', command: '', layer: '', hidden: false, health: 0, guards: 0, cannons: 0,
} };
const sight = (fields: Fields = {}): Sighting => ({ ...base, target: { ...base.target, ...fields } });
const hold = (reason?: HoldReason, prior?: Fields): Captain =>
  ({ role: 'captain', call: 'hold', reason, at: at + 1000, sight: sight(prior) });
const scan = (fields?: Fields): Sighting => ({ ...sight(fields), at: at + 2000, height: 381 });
const full = { queued: true, visitor: '9-7', visitors: 1 };
const armed: Fields = { command: '5-5', defence: 'armed', health: 6, layer: 'air' };
const check = (reason?: HoldReason, now?: Fields, prior?: Fields) => {
  const call = hold(reason, prior), current = scan(now);
  const original = structuredClone([call, current]);
  const answer = followHold(call, current);
  assert.ok(answer);
  assert.deepEqual([call, current], original);
  const text = answer.title + ' ' + answer.detail;
  assert.doesNotMatch(text, /Private nickname|safe to|ready to|cleared|success|orders sent/i);
  assert.match(text, /fleet/i);
  return answer;
};

// The source may be a link. Require a valid decision and a separate reading
// after the decision, even if the commander waited a minute to press Log.
const call = hold('slot', full), current = scan();
for (const invalid of [
  { ...call, call: 'review', reason: undefined }, { ...call, reason: 'move' }, { ...call, role: 'scout' },
  { ...call, at: at - 1 }, { ...call, at: current.at }, { ...call, at: current.at + 1 },
  { ...call, sight: { ...base, height: 0 } }, { ...call, sight: sight({ defence: 'unknown' }) },
  { ...call, sight: sight({ capacity: 0 }) },
]) assert.equal(followHold(invalid as Captain, current), undefined);
for (const invalid of [
  call.sight, { ...current, at }, { ...current, at: at - 1 }, { ...current, height: 379 },
  { ...current, height: 0 }, { ...current, height: NaN }, { ...current, at: Date.now() + 600_000 },
  scan({ playerId: '1-6' }), scan({ planetId: '2-5' }), scan({ defence: 'unknown' }),
  scan({ queued: true }), scan({ visitors: 2 }), scan({ firstBlock: 0 }), scan({ ...armed, layer: '' }),
]) assert.equal(followHold(call, invalid), undefined);
assert.ok(followHold(call, { ...current, height: 380 }), 'two distinct reads can share a tip');

const opened = check('slot', {}, full);
assert.equal(opened.role, 'captain');
assert.match(opened.title, /slot reopened/);
assert.match(opened.detail, /4 ore at target/);
const partial = check('slot', { ...full, capacity: 2 }, full);
assert.match(partial.title, /slot reopened/);
assert.ok(partial.detail.includes('Visitors 1/2'));
assert.match(check('slot', {}, {}).title, /still open/);
assert.match(check('slot', full).title, /slots filled/);
const changed = check('slot', { ...full, visitor: '9-9' }, full);
assert.equal(changed.role, 'scout');
assert.match(changed.title, /still full/);
assert.match(changed.detail, /New front visitor 9-9/);
assert.doesNotMatch(check('slot', full, full).detail, /New front visitor/);
const dry = check('slot', { ore: 0 }, full);
assert.equal(dry.role, 'scout');
assert.match(dry.title, /No ore at target/);
assert.match(dry.detail, /slot reopened/);
const closed = check('slot', { shield: 0, firstBlock: 0 }, full);
assert.equal(closed.role, 'scout');
assert.match(closed.title, /Shield blocks raids/);
assert.match(closed.detail, /slot reopened/);

// A target cannot settle the sender's home exposure or prove a design sailed.
const home = check('home', { ore: 0 }, full);
assert.equal(home.role, 'captain');
assert.match(home.title, /Home still unverified/);
assert.match(home.detail, /slot reopened.*No ore at target.*home visitors, ore/);
const escort = check('escort', { ...armed, hidden: true, guards: 2 });
assert.equal(escort.role, 'maker');
assert.match(escort.title, /Escort still unverified/);
assert.match(escort.detail, /Flagship returned.*Concealed, match air/);
assert.match(escort.detail, /Guard links 0 → 2 .*readiness unknown/);
assert.match(escort.detail, /Test a design.*Verify online escorts/);
const left = check('escort', {}, { ...armed, guards: 2 });
assert.equal(left.role, 'captain');
assert.match(left.detail, /Flagship away.*Guard links 2 → 0/);
assert.doesNotMatch(left.detail, /returned|readiness unknown/);
assert.match(check('intel', armed, { defence: 'missing' }).detail, /Flagship returned/);
assert.doesNotMatch(check('intel', armed, { ...armed, defence: 'offline' }).detail, /returned/);
const replacement = check('intel', { ...armed, command: '5-9' }, { ...armed, hidden: true, health: 1 });
assert.match(replacement.detail, /New flagship/);
assert.doesNotMatch(replacement.detail, /No longer concealed|HP/);
assert.match(check('intel', armed, { ...armed, hidden: true }).detail, /No longer concealed/);
assert.match(check('intel', { ...armed, health: 3 }, armed).detail, /HP 6 → 3/);
assert.match(check('intel', { idle: 88, name: 'Renamed' }).title, /Requested scan · no change/);
assert.match(check('intel', { ore: 7, guildId: '0-3', cannons: 2 }).detail, /4 → 7 ore.*Guild changed.*Cannons 0 → 2/);
assert.match(check().title, /Since the hold · no change/);
assert.equal(check(undefined, { ore: 0 }).role, 'scout');
const shared = unpack(pack(call));
assert.ok(shared?.role === 'captain');
assert.deepEqual(followHold(shared, current), opened);
assert.equal(reads, 0);
console.log('watch follow-up: four hold reasons, unlabelled calls, owner, chronology, risks and shared reports passed without reads');
