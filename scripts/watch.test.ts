/* Handoff codec, bounded journals, storage fallback and career parity. */
import assert from 'node:assert/strict';
import { AMBITS, typeOf, ambitsOf } from '../src/data/catalogue';
import { canHit } from '../src/game/practice';
import { callReason, holdReasons, hullsFor, pack, unpack, parseBrief, roles, type Brief, type HoldReason } from '../src/game/watch/brief';
import { assignments, counterFits, historyFor, replyStation, REFRESH_AFTER } from '../src/game/watch/shift';
import { parseSighting } from '../src/game/watch/scout';
import { drills } from '../src/game/watch/drill';
import { holdRewards } from '../src/core/dom';
import { wallet } from '../src/wallet/wallet';

Object.defineProperty(globalThis, 'window', { value: { addEventListener() {} } });
holdRewards(true);
const { earn, journal, marks, saveScout, saveReport, temporaryJournal, watchKey, writeJournal } = await import('../src/game/watch/store');
const { record } = await import('../src/game/record');
const at = Date.now() - 60000;
const sight = parseSighting({ at, height: 380, target: {
  name: '蓮 • crew', guildId: '0-2', playerId: '1-2', planetId: '2-42', ore: 4, shield: 0, idle: 1,
  queued: false, defence: 'away', command: '', layer: '', health: 0, cannons: 0, guards: 0,
  hidden: false, visitor: '', visitors: 0, capacity: 1, firstBlock: 0,
} });
assert.ok(sight);
const b: Brief = { role: 'scout', sight, at };
const encoded = pack(b);
assert.equal(sight.target.name, '蓮 • crew', 'packing must not alter a local sighting');
assert.match(encoded, /^#brief=[\w-]+$/);
assert.equal(unpack(encoded)?.sight?.target.name, '1-2');
assert.equal(unpack(pack({ role: 'captain', call: 'hold', at, sight }))?.role, 'captain');
for (const s of ['', '#brief=', encoded + '!', encoded.slice(0, -5), '#brief=' + 'x'.repeat(4097),
  '#brief=' + btoa('[2,{}]'), '#brief=' + btoa('{"path":"https://outside.example"}')]) assert.equal(unpack(s), null);
for (const bad of [undefined, 1, '', {}, { ...b, at: at - 1 }, { ...b, at: Date.now() + 600000 },
  { ...b, role: '__proto__' }, { ...b, role: 'captain', call: 'launch' }, { ...b, sight: null },
  { ...b, role: 'maker', layer: 'ground', hull: 5 }, { ...b, role: 'maker', layer: 'air', hull: 1 }])
  assert.equal(parseBrief(bad), null);
assert.deepEqual(parseBrief({ ...b, route: '/forge', message: 'abc', roleId: 14, guild: 'elsewhere' }), b);
for (const layer of AMBITS) for (const hidden of [true, false]) {
  const candidates = hullsFor(layer, hidden);
  assert.ok(candidates.length > 0);
  for (let hull = 2; hull <= 13; hull++) {
    const t = typeOf(hull);
    const usable = ambitsOf(t.possibleAmbit).some(from => (!hidden || layer === from) && canHit(t, from, layer));
    assert.equal(candidates.includes(hull), usable);
    if (hidden) continue;
    const plan = { role: 'maker', hull, layer, at } as const;
    if (usable) assert.equal(unpack(pack(plan))?.role, 'maker');
    else assert.throws(() => pack(plan));
  }
}
const mem = new Map<string, string>();
const buf = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
Object.defineProperty(globalThis, 'localStorage', { value: buf, configurable: true });
let playerId = '1-12';
Object.defineProperty(wallet, 'active', { get: () => ({ playerId }) });
mem.set(watchKey(), 'damaged');
assert.deepEqual(journal().sightings, []);
for (let i = 1; i <= 14; i++) {
  for (let n = 0; n < 3; n++) saveScout({ ...sight, at: at + n, target: { ...sight.target, planetId: '2-' + i } });
}
assert.equal(journal().sightings.length, 24);
assert.deepEqual(journal().sightings.slice(0, 2).map(s => s.at), [at + 2, at + 1]);
saveScout({ ...sight, at: at + 3, height: 10, target: { ...sight.target, planetId: '2-14' } });
assert.equal(journal().sightings[0].at, at + 2);
for (let i = 0; i < 32; i++) saveReport({ ...b, at: at + i });
assert.equal(journal().reports.length, 24);
assert.equal(journal().reports[0].at, at + 31);
playerId = '1-14';
assert.deepEqual(journal(), { sightings: [], reports: [] });
buf.setItem = () => { throw Error('quota'); };
assert.equal(writeJournal({ sightings: [sight], reports: [b] }), false);
assert.deepEqual(journal().reports, [b]);
assert.equal(temporaryJournal(), true);
playerId = '1-12';
assert.equal(temporaryJournal(), false);
assert.equal(journal().reports.length, 24);
for (const role of roles) {
  assert.equal(marks[role].length, 3);
  assert.equal(drills[role].length, 3);
  for (let i = 0; i < 3; i++) { earn(role, i); assert.equal(earn(role, i), false); }
}
assert.equal(record.r.xp, 360);
console.log('watch: portable reports, all hulls and layers, 12 pins, 24 handoffs, 2 accounts, quota fallback and equal field credit passed');

const { pinnedWorlds, reviewCurrent, REVIEW_WINDOW } = await import('../src/game/watch/scout');
const earlier = { ...sight, at: at - 1000 };
const other = { ...sight, target: { ...sight.target, planetId: '2-200' }, at: at - 30 };
const stronger = { ...other, target: { ...other.target, playerId: '1-244' }, at: at - 5 };
const better = { ...sight, target: { ...sight.target, ore: 20 } };
const order = pinnedWorlds([earlier, stronger, better, other]);
assert.deepEqual(order.map(p => [p.priority, p.hint]), [[2, 'Owner changed'], [1, 'Stored ore changed']]);
assert.equal(order[0].current.at, stronger.at);
assert.equal(reviewCurrent(sight, at - 1), false, 'clock reversal must invalidate review');
assert.equal(reviewCurrent(sight, at + REVIEW_WINDOW - 1), true);
assert.equal(reviewCurrent(sight, at + REVIEW_WINDOW), false);
playerId = '1-16';
mem.set(watchKey(), JSON.stringify({ sightings: [earlier, better, better, 1, other, null, {}], reports: [b, 'wrong'] }));
assert.deepEqual(journal().sightings, [better, earlier, other]);
assert.deepEqual(journal().reports, [b]);
console.log('Watch list priority, corrupt history and command expiration passed');

const occupied = { ...sight, at: at - 2, target: { ...sight.target, visitors: 1, visitor: '9-8', queued: true } };
const airborne = { ...sight, target: { ...sight.target, defence: 'armed', command: '5-14', layer: 'air', health: 5, shield: 25, firstBlock: 18 } } as const;
const hold = { role: 'captain', at, sight: airborne, call: 'hold' } as const;
const escort = { role: 'maker', at: at + 1, sight: airborne, hull: hullsFor('air')[0], layer: 'air' } as const;
assert.deepEqual(unpack(pack(hold)), { ...hold, sight: { ...airborne, target: { ...airborne.target, name: '1-2' } } });
for (const reason of Object.keys(holdReasons) as HoldReason[]) {
  const draft = { ...hold, reason };
  assert.equal(callReason(unpack(pack(draft))!), holdReasons[reason]);
  assert.equal(parseBrief({ ...draft, call: 'review' }), null);
}
for (const reason of ['__proto__', 'constructor', 'attack', {}, null]) assert.equal(parseBrief({ ...hold, reason }), null);
const task = (sightings: typeof sight[], reports: Brief[] = [], now = at + 1) => assignments({ sightings, reports }, now)[0];
assert.equal(task([airborne]).role, 'maker');
assert.equal(task([airborne, occupied]).title, 'A visitor slot reopened');
assert.equal(task([airborne], [escort]).role, 'captain');
assert.equal(task([airborne], [escort, { ...hold, reason: 'home' }]).title, 'Defend home');
assert.equal(task([airborne], [{ ...hold, reason: 'escort' }]).role, 'maker');
assert.equal(task([airborne], [{ ...hold, reason: 'escort' }, escort]).role, 'captain');
assert.equal(task([airborne], [escort], at + REFRESH_AFTER).role, 'scout');
const newOwner = { ...airborne, at: at + 2, target: { ...airborne.target, playerId: '1-7' } };
assert.deepEqual(historyFor(newOwner, [escort, hold]), { plan: undefined, decision: undefined, fits: false });
assert.equal(task([newOwner, airborne], [escort, hold], at + 3).title, 'Verify the new owner');
assert.equal(task([airborne], [{ ...escort, sight: { ...airborne, at: at + 2 } }]).plan, undefined);
assert.equal(replyStation({ ...b, sight: airborne }), 'maker');
assert.equal(replyStation({ ...b, sight: airborne }, sight), 'captain');
assert.equal(replyStation(escort, newOwner), 'scout');
assert.equal(replyStation(escort, airborne), 'captain');
assert.equal(replyStation({ ...hold, reason: 'escort' }), 'maker');
assert.equal(replyStation({ ...hold, reason: 'home' }), 'captain');
assert.equal(replyStation({ ...hold, reason: 'slot' }), 'scout');
const lastSlot = { ...hold, at: at - 1, reason: 'slot', sight: occupied } as const;
assert.equal(task([airborne], [lastSlot]).title, 'A visitor slot reopened');
assert.equal(task([airborne], [{ ...lastSlot, at }]).role, 'scout', 'the scan must follow the hold');
assert.equal(task([sight, occupied], [lastSlot]).role, 'scout', 'a free slot is not useful when the shield blocks raids');
assert.equal(task([{ ...airborne, target: { ...airborne.target, ore: 0 } }, occupied], [lastSlot]).role, 'scout');
assert.equal(task([airborne], [lastSlot], at + REFRESH_AFTER).role, 'scout');
assert.equal(replyStation(lastSlot, { ...airborne, height: 379 }), 'scout');
const paired = { role: 'scout', at, sight: airborne, prior: occupied } as const;
const pair = pack(paired);
const unpacked = unpack(pair);
assert.ok(unpacked?.role === 'scout' && unpacked.prior);
assert.ok(pair.length < 2048);
assert.equal(pack(unpacked), pair);
assert.equal(unpacked.prior.target.name, '1-2');
assert.equal(unpacked.sight.target.name, '1-2');
assert.equal(unpacked.prior.target.visitors, 1);
assert.equal(unpacked.sight.target.visitors, 0);
assert.equal(occupied.target.name, '蓮 • crew');
// A supply request identifies one yard and design. The reader checks availability independently.
{
  const request = { role: 'maker', at, layer: 'air', hull: 10, depot: '12-1' } as const;
  const rawHash = (data: unknown) => '#brief=' + Buffer.from(JSON.stringify([1, data])).toString('base64url');
  for (const depot of ['12-1', '12-18446744073709551615']) {
    const clean = { ...request, depot };
    const forged = { ...clean, price: 1, ask: '5', bid: '9', stock: 2, height: 42, quote: { total: '10' },
      fills: [{ askQuantity: '1' }], guildId: '0-4', denom: 'ualpha', path: '/forge', playerId: '1-2', message: 'Trade now' };
    const hash = pack(forged);
    assert.equal(hash, pack(clean));
    assert.deepEqual(JSON.parse(Buffer.from(hash.slice(7), 'base64url').toString()), [1, clean]);
    for (const parsed of [parseBrief(forged), unpack(rawHash(forged)), unpack(hash)]) {
      assert.ok(parsed?.role === 'maker' && !parsed.sight);
      assert.deepEqual(parsed, clean);
      assert.equal(pack(parsed), hash);
    }
  }
  const invalidIds = [0, null, false, {}, [], ['12-1'], '', '0-1', '12-0', '12-01', '12--1', '12-+1', '12-1.0',
    '12-18446744073709551616', '12-1 ', '12-1\n', '12-1/quote', '12-1%2fquote', '12-1?x', '12-1#x', 'https://game.invalid/12-1'];
  for (const bad of [
    ...invalidIds.map(depot => ({ ...request, depot })), { ...request, hull: 1 }, { ...request, sight: unpacked.sight },
    { ...request, sight: null }, { ...request, prior: unpacked.prior }, { ...unpacked, depot: request.depot },
    { ...b, sight: unpacked.sight, depot: request.depot }, { ...hold, sight: unpacked.sight, depot: request.depot },
  ]) {
    assert.equal(parseBrief(bad), null);
    assert.equal(unpack(rawHash(bad)), null);
    assert.throws(() => pack(bad as Brief));
  }
}
assert.equal(replyStation(unpacked), 'captain');
assert.equal(replyStation(unpacked, { ...airborne, target: { ...airborne.target, ore: 0 } }), 'scout');
assert.equal(pack({ ...paired, prior: Object.assign({}, occupied, { call:'hold', reason:'intel', prior:occupied, notes:'private' }) }), pair);
for (const prior of [null, false, sight, airborne, other, { ...occupied, at: at + 1 },
  { ...occupied, height: 381 }, { ...occupied, height: 0 },
  { ...occupied, target: { ...occupied.target, playerId: '1-53' } },
  { ...occupied, target: { ...occupied.target, defence: 'unknown' } }]) {
  assert.equal(parseBrief({ ...paired, prior }), null);
}
assert.equal(parseBrief({ ...escort, prior: occupied }),null);
assert.equal(parseBrief({ ...hold, prior: occupied }),null);
assert.equal(unpack(pack(b))?.role, 'scout');
console.log('Paired sightings have one owner and two ordered public observations. Earlier notes and names are excluded.');
const sam = { ...escort, hull: 10 };
const concealed = { ...airborne, target: { ...airborne.target, hidden: true } };
assert.ok(counterFits(sam, airborne));
assert.ok(!counterFits(sam, newOwner));
assert.ok(!counterFits(sam, concealed));
assert.equal(replyStation(sam, concealed), 'maker');
assert.ok(!counterFits({ ...sam, sight: undefined }, airborne));
assert.ok(!counterFits(sam, { ...airborne, target: { ...airborne.target, planetId: '2-100' } }));
console.log('Watch shift priorities, owner boundaries and portable hold reasons passed');
