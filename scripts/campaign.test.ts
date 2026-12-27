/* Local War Tables. No commander, network, DOM, signing or writes. */
import assert from 'node:assert/strict';
import type { Entry, Operation } from '../src/game/campaign';
import type { Sighting } from '../src/game/watch/scout';
import { openCalls, answers, thread } from '../src/game/calls';

let fetches = 0;
globalThis.fetch = async () => { fetches++; throw Error('Unexpected network read'); };
const {
  uid, encodeOp, decodeOp, mergeOps, saveOp, readLibrary, removeOp, libraryKey,
  MAX_CODE, MAX_ENTRIES, MAX_LIBRARY, MAX_TITLE, MAX_GOAL, MAX_NOTE, MAX_AUTHOR,
} = await import('../src/game/campaign');
const { pack, hullsFor } = await import('../src/game/watch/brief');
const { MAX_TURN_CODE } = await import('../src/game/turnLinks');
const at = Date.now() - 60_000, world = '2-42';
const op: Operation = { id: 'north', title: 'Lumière', goal: 'Reopen the supply line', emblem: 0, at, world, entries: [] };
const entry: Entry = { id: 'a', author: '🧑‍🚀 星', at, role: 'scout', world, note: 'Vigil on station' };
const record = (...entries: Entry[]): Operation => ({ ...op, entries });
const ids = Array.from({ length: 1000 }, uid);
assert.ok(ids.every(id => /^[\w-]{1,36}$/.test(id)));
assert.equal(new Set(ids).size, ids.length);
assert.deepEqual(decodeOp(encodeOp(op)), op);

const sight: Sighting = { at, height: 380, target: {
  name: 'Private nickname', guildId: '0-2', playerId: '1-5', planetId: world,
  ore: 4, shield: 25, firstBlock: 18, idle: 10, queued: false, visitors: 0, visitor: '', capacity: 1,
  defence: 'away', command: '', layer: '', hidden: false, health: 0, guards: 0, cannons: 0,
} };
const first = { ...entry, brief: pack({ at, sight, role: 'scout' }) };
const hull = hullsFor('air')[0];
const maker: Entry = { ...entry, id: 'b', at: at + 1, role: 'maker', hull, layer: 'air', note: '', parent: 'a',
  brief: pack({ at, role: 'maker', layer: 'air', hull }) };
const captain: Entry = { ...entry, id: 'c', at: at + 2, role: 'captain', call: 'hold', parent: 'a',
  brief: pack({ at, role: 'captain', call: 'hold', sight }), attack: '/combat/' + '7A'.repeat(32) + '/call/0' };
const pilot: Entry = { ...entry, id: 'd', at: at + 2, role: 'pilot', world: '2-18446744073709551615', turn: 'riptide', choice: 0 };
const full = record(first, maker, captain, pilot);
const call: Entry = { ...first, request: 'maker' };
const design: Entry = { ...maker, effect: 'confirmed', request: 'captain', note: 'Review the escort.' };
const hold: Entry = { ...captain, parent: design.id, effect: 'changed' };
const otherDesign: Entry = { ...maker, id: 'e', effect: 'tested', at: at + 10 };
const linked = record(call, design, hold, otherDesign);
assert.deepEqual(decodeOp(encodeOp(linked)), linked);
assert.deepEqual(openCalls(record(call, captain)), [call]);
assert.deepEqual(openCalls(record(call, { ...maker, world:'2-5' })), [call]);
assert.deepEqual(openCalls(record(call, design)), [design]);
assert.deepEqual(openCalls({ ...record(call), closed:true }), []);
assert.deepEqual(openCalls(linked), []);
assert.deepEqual(answers(linked, call), [design, otherDesign]);
assert.deepEqual(thread(linked, hold), [call, design, hold]);
assert.deepEqual(thread(linked, design), [call, design, hold]);
assert.deepEqual(thread(linked, call), [call, otherDesign]);
assert.deepEqual(mergeOps(record(call, design, hold), record(call, otherDesign)), linked);
assert.equal(mergeOps(linked, record({ ...call, request:'scout' })), null);
assert.equal(mergeOps(linked, record(call, { ...design, effect: 'tested' })), null);
assert.throws(() => encodeOp(record({ ...call, note: '' })));
assert.throws(() => encodeOp(record({ ...call, effect: 'changed' })));
assert.throws(() => encodeOp(record(call, { ...design, effect: 'invalid' } as unknown as Entry)));
assert.throws(() => encodeOp(record({ ...call, request: 'invalid' } as unknown as Entry)));

// A crew can try the exact hull and target layer selected by its maker.
const { escortTurn } = await import('../src/sim/escortTurn');
const { openTurn, playTurn } = await import('../src/sim/turning');
let pairings = 0;
for (const layer of ['space','air','land','water'] as const) for (const hull of hullsFor(layer)) {
  const trial = escortTurn(hull, layer);
  const brief = record({ ...call, request:'pilot', turn:trial.code });
  const sent = openTurn(decodeOp(encodeOp(brief))!.entries[0].turn!)!;
  assert.equal(sent.replay.units[1].type, hull);
  assert.equal(sent.replay.units[3].ambit, layer);
  const results = sent.choices.map(c => playTurn(sent, c.msg).success);
  assert.ok(results.includes(true) && results.includes(false));
  pairings++;
}
assert.equal(pairings, 23);
assert.throws(() => escortTurn(3, 'land'));
const code = encodeOp(full);
assert.deepEqual(decodeOp(code), full);
assert.equal(encodeOp(record(pilot, captain, first, maker)), code);
assert.equal(encodeOp({ ...full, title: ' Lumie\u0300re  ', goal: ' Reopen \nthe  supply\tline' }), code);
assert.ok(decodeOp(encodeOp({ ...op, title: '🌏'.repeat(MAX_TITLE), goal: '界'.repeat(MAX_GOAL) })));
assert.ok(decodeOp(encodeOp(record({ ...entry, author: '🌏'.repeat(MAX_AUTHOR), note: '🌏'.repeat(MAX_NOTE) }))));
const sim: Operation = { ...op, world: 'sim-1', entries: [{ ...entry, world: 'sim-2', role: 'maker', hull: 2, layer: 'air' }] };
assert.deepEqual(decodeOp(encodeOp(sim)), sim);
for (const turn of ['intercept', 'crossfire', 'riptide', 'T1.RAAA', 'T120.R_-9']) {
  assert.equal(decodeOp(encodeOp(record({ ...pilot, turn })))?.entries[0].turn, turn);
}

for (const invalid of [
  { id: 'bad?' }, { id: 'a'.repeat(37) }, { title: '<b>abc' }, { title: '\u202eRed' }, { title: '\ud800' },
  { title: 'x'.repeat(MAX_TITLE + 1) }, { goal: 'x'.repeat(MAX_GOAL + 1) }, { goal: ' \n' },
  { at: 0 }, { at: Infinity }, { at: Date.now() + 600_000 }, { emblem: 1.5 }, { emblem: 32 }, { closed: 1 },
  { world: '2-18446744073709551616' }, { world: '2-0' }, { world: 'sim-0' }, { world: '2-01' },
  { entries: [entry, entry] }, { entries: sim.entries }, { entries: [{ ...entry, parent: 'a' }] },
  { entries: [{ ...entry, parent: 'b' }, maker] }, { entries: [maker] },
]) assert.throws(() => encodeOp({ ...op, ...invalid } as Operation));

for (const invalid of [
  { role: 'user' }, { author: '' }, { author: '\u200b' }, { author: 'x'.repeat(MAX_AUTHOR + 1) },
  { note: 'x'.repeat(MAX_NOTE + 1) }, { note: '' }, { note: 'abc\u0000' }, { parent: 'missing' },
  { brief: '#brief=a' }, { ...first, world: '2-1' }, { ...first, role: 'maker' },
  { role: 'maker', brief: pack({ at, role: 'maker', layer: 'air', hull, depot: '12-1' }) },
  { ...maker, parent: undefined, layer: 'land' }, { ...captain, parent: undefined, call: 'review' },
  { role: 'maker', hull }, { role: 'maker', hull: 14, layer: 'air' }, { call: 'hold' },
  { turn: 'T121.Rx' }, { turn: 'T1.Rx?send' }, { turn: 'T1.R' + 'x'.repeat(MAX_TURN_CODE) },
  { choice: 0 }, { ...pilot, choice: 3 }, { attack: 'https://other.invalid' + captain.attack },
  { attack: captain.attack + '#foo' }, { attack: '/turn/intercept' }, { attack: '/combat/aaa/call/0' },
]) assert.throws(() => encodeOp(record({ ...entry, ...invalid } as Entry)));
assert.throws(() => encodeOp({ ...sim, entries: [{ ...sim.entries[0], attack: captain.attack }] }));

const json = (hash: string) => Buffer.from(hash.slice(4), 'base64url').toString();
const link = (data: unknown) => '#op=' + Buffer.from(JSON.stringify(data)).toString('base64url');
const payload = JSON.parse(json(code));
assert.doesNotMatch(json(code), /Private nickname/);
assert.doesNotMatch(json(first.brief.replace('#brief=', '#op=')), /Private nickname/);
for (const bad of [
  '', '#op=', code + '=', code + '!', code.slice(1), '#op=' + 'a'.repeat(MAX_CODE), '#op=_w',
  link(null), link([2, ...payload.slice(1)]), link([...payload, 'extra']), link(JSON.parse(json(code)).slice(0, 9)),
  link([...payload.slice(0, 8), [...payload[8], 'hidden'], payload[9]]),
  link([...payload.slice(0, 9), [[...payload[9][0].slice(0, 7), '0']]]),
  link([...payload.slice(0, 9), [[...payload[9][0].slice(0, 7), 999]]]),
]) assert.equal(decodeOp(bad), null);

// Multiple replies to a large challenge should cost one replay, not one per pilot.
const long = 'T9.R' + 'A'.repeat(MAX_TURN_CODE - 4);
const crew = Array.from({ length: MAX_ENTRIES }, (_, n) => ({ ...pilot, turn: long, id: 'crew-' + n, at: at + n }));
const crewCode = encodeOp(record(...crew));
assert.equal(json(crewCode).split(long).length, 2);
assert.deepEqual(decodeOp(crewCode), record(...crew));
assert.throws(() => encodeOp(record(...crew, pilot)));
const other = (c: string) => ({ ...pilot, turn: long.slice(0, -1) + c, id: c });
assert.throws(() => encodeOp(record(...crew.slice(0, 2), other('a'), other('b'))), /too large/);

const branchA = record(first, maker), branchB = record(first, captain, pilot);
assert.deepEqual(mergeOps(branchA, { ...branchB, closed: true }), full);
assert.deepEqual(mergeOps({ ...branchA, closed: true }, branchB), { ...full, closed: true });
assert.deepEqual(mergeOps(branchB, branchA), full);
assert.deepEqual(mergeOps(full, full), full);
for (const change of [{ title: 'revised' }, { goal: 'moved' }, { world: '2-1' }, { at: at - 5 }, { id: 'south' }, { emblem: 1 }])
  assert.equal(mergeOps(branchA, { ...branchB, ...change }), null);
assert.equal(mergeOps(branchA, record({ ...first, author: 'Someone else' })), null);
assert.equal(mergeOps(branchA, record(entry)), null, 'same ID with missing attachment');
assert.equal(mergeOps(record(...crew), branchA), null);
assert.equal(mergeOps(record(crew[0]), record(other('a'), other('b'))), null);

const disk = new Map<string, string>();
let blocked = false, quota = false;
const storage = {
  getItem(key: string) { return disk.get(key) ?? null; },
  setItem(key: string, value: string) { if (quota) throw Error('quota'); disk.set(key, value); },
  removeItem(key: string) { if (quota) throw Error('quota'); disk.delete(key); },
};
Object.defineProperty(globalThis, 'localStorage', { get() {
  if (blocked) throw Error('storage blocked');
  return storage;
}, configurable: true });
const guest = 'dev:guest', me = 'dev:1-17';
assert.equal(saveOp(guest, branchA), 'saved');
assert.deepEqual(readLibrary(guest), [branchA]);
assert.deepEqual(readLibrary('main:guest'), []);
assert.deepEqual(readLibrary(me), []);
blocked = true;
assert.equal(saveOp(guest, branchB), 'memory');
const unsaved = readLibrary(guest);
assert.deepEqual(unsaved, [branchB]);
unsaved[0].entries[0].note = 'stale edit';
assert.deepEqual(readLibrary(guest), [branchB]);
blocked = false;
assert.deepEqual(readLibrary(guest), [full]);
assert.equal(saveOp(guest, { ...branchA, closed: true }), 'saved');
assert.deepEqual(readLibrary(guest), [{ ...full, closed: true }]);
assert.throws(() => saveOp(guest, { ...full, title: 'oops' }));
assert.throws(() => saveOp(guest, record(entry)));
assert.equal(saveOp(guest, full), 'saved');
quota = true;
const later = { ...op, id: 'later', at: at + 6000 };
assert.equal(saveOp(guest, later), 'memory');
assert.deepEqual(readLibrary(guest), [later, full]);
removeOp(guest, full.id);
assert.deepEqual(readLibrary(guest), [later]);
quota = false;
assert.equal(saveOp(guest, later), 'saved');
assert.deepEqual(readLibrary(guest), [later]);
removeOp(guest, later.id);
assert.equal(disk.has(libraryKey(guest)), false);
for (let i = 0; i < MAX_LIBRARY; i++) assert.equal(saveOp(me, { ...op, id: String(i), at: at + i }), 'saved');
assert.equal(saveOp(me, op), 'full');
assert.equal(saveOp(me, { ...record({ ...entry, at: at + 7000 }), id: '0' }), 'saved');
assert.equal(readLibrary(me)[0].id, '0');
assert.equal(readLibrary(me).length, MAX_LIBRARY);
removeOp(me, '0');
assert.equal(saveOp(me, op), 'saved');
disk.set(libraryKey(guest), JSON.stringify([null, payload, {}, payload]));
assert.deepEqual(readLibrary(guest), [full]);
disk.set(libraryKey(guest), '{corrupt');
assert.deepEqual(readLibrary(guest), []);
assert.equal(fetches, 0);
console.log('War Table snapshots, attachments, merges, scoped storage and offline recovery passed.');
