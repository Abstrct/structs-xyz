/* Read the real campaign library and Matrix timeline without starting the
 * client, unlocking a wallet, joining a room, or requesting game data. */
import assert from 'node:assert/strict';
import type { Entry, Operation } from '../src/game/campaign';
import type { Msg } from '../src/chat/model';

let blocked = false, network = 0;
const disk = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { get() {
  if (blocked) throw Error('blocked');
  return {
    getItem: (k: string) => disk.get(k) ?? null,
    setItem: (k: string, v: string) => disk.set(k, v),
    removeItem: (k: string) => disk.delete(k),
  };
} });
globalThis.fetch = async () => { network++; throw Error('Unexpected network request'); };
const { empire } = await import('../src/game/empire');
const { wallet } = await import('../src/wallet/wallet');
const { comms } = await import('../src/chat/matrix');
const { newRoom } = await import('../src/chat/model');
const { encodeOp, readLibrary, saveOp } = await import('../src/game/campaign');
const tab = Object.assign(new EventTarget(), { hidden: false });
const site = 'https://xyz.invalid';
Object.assign(globalThis, { window: Object.assign(new EventTarget(), { setTimeout }), document: tab, location: { origin: site } });
const { signals, incoming, watchKey, rememberAuthor, authored, seen, markSeen, watchSignals, forgetMarks } =
  await import('../src/ui/war/signals');

const at = Date.now() - 5000, world = 'sim-1';
const call: Entry = { id: 'call', at, world, author: 'Mika', role: 'scout', request: 'maker', note: 'Find an escort.' };
const reply: Entry = { id: 'reply', at: at + 10, world, author: 'Tunde', role: 'maker', parent: call.id,
  hull: 3, layer: 'space', note: 'Try a fighter.' };
const followup: Entry = { id: 'flight', at: at + 20, world, author: 'Sol', role: 'pilot', parent: reply.id,
  turn: 'intercept', choice: 0, note: 'Try mine.' };
const hold: Entry = { id: 'hold', at: at + 30, world, author: 'Ana', role: 'captain', parent: followup.id,
  call: 'hold', note: 'Wait for me.' };
const story = (...entries: Entry[]): Operation => ({ id: 'o', at, world, title: 'Firelight', goal: 'Save the fleet', emblem: 2, entries });
const first = story(call), two = story(call, reply), full = story(call, reply, followup, hold);
const guest = watchKey();
const save = (op: Operation) => assert.equal(saveOp(watchKey(), op), 'saved');
save(first);
assert.equal(signals()[0].kind, 'call');
assert.match(signals()[0].title, /Manufacturer/);
markSeen(guest, first, call);
assert.deepEqual(signals(), []);
assert.equal(seen('other', first, call), false);
assert.equal(seen(guest, first, { ...call, at: at + 1 }), false);
save(two);
assert.deepEqual(signals(), [], 'A matching reply closes a call');
rememberAuthor(guest, first, call);
assert.equal(authored(guest, first, call), true);
assert.equal(authored('other', first, call), false);
save(full);
assert.equal(signals()[0].path, '/war/o/reply', 'Prioritize a direct response over newer follow-ups');
markSeen(guest, full, reply);
assert.equal(signals()[0].path, '/war/o/hold');
assert.match(signals()[0].title, /Ana followed up/);
assert.match(signals()[0].detail, /Hold fleet/);
rememberAuthor(guest, full, hold);
assert.equal(signals()[0].path, '/war/o/flight', 'Do not recognize your own work as a reply');
save({ ...full, closed: true });
assert.deepEqual(signals(), []);
save(full);
forgetMarks(guest, full);
assert.deepEqual(signals(), []);
// Only the parent named by the reply receives credit for a change of plan.
// An intervening pilot's recommendation may have changed it instead.
for (const effect of ['tested', 'confirmed', 'changed'] as const) {
  const credited = { ...reply, effect };
  const chain = { ...story(call, credited, { ...followup, effect: 'changed' }), id: effect };
  save(chain);
  rememberAuthor(guest, chain, call);
  assert.equal(signals()[0].title, effect === 'tested' ? 'Tunde tested your call' : 'Your call ' + effect + ' Tunde’s plan');
  markSeen(guest, chain, credited);
  assert.equal(signals()[0].title, 'Sol followed up on your call');
  forgetMarks(guest, chain);
}
blocked = true;
rememberAuthor(guest, first, call);
markSeen(guest, full, hold);
assert.ok(authored(guest, first, call) && seen(guest, full, hold));
blocked = false;
forgetMarks(guest, full);

const pilot = { playerId: '1-42', guildId: '0-3', address: 'test' };
Object.defineProperty(wallet, 'active', { get: () => pilot });
Object.defineProperty(empire, 'commander', { get: () => pilot });
const alias = '#guild:local', room = newRoom('!guild:local', 'join');
const me = '@1-42:local';
const session = { guildId: pilot.guildId, account: pilot.address, user_id: me, access_token: 'test', expires_at: null as number | null };
Object.assign(comms, { state: 'live', session, guildLobby: () => alias, roomByAlias: () => room });
const scope = watchKey();
assert.notEqual(scope, guest);
assert.deepEqual(signals(), []);
const post = (op: Operation, extra: Partial<Msg> = {}) => {
  room.timeline.push({ id: '$' + room.timeline.length, sender: '@mika:local', kind: 'text', rev: 0, ts: at,
    pills: [], msgtype: 'm.text', body: site + '/war' + encodeOp(op), ...extra });
};
save(first);
post(two);
assert.equal(signals()[0].kind, 'incoming', 'A proposed answer should surface before a duplicate assignment');
assert.equal(readLibrary(scope)[0].entries.length, 1);
room.timeline.length = 0;
rememberAuthor(scope, first, call);
post({ ...full, id: 'other' });
post({ ...full, title: 'Rewritten' });
post(two, { pending: true });
post(two, { html: '<p>' });
post(two, { body: 'https://elsewhere.invalid/war' + encodeOp(two) });
post(two, { sender: me });
assert.deepEqual(signals(), []);
post(two);
const before = [...disk];
const signal = signals()[0];
assert.deepEqual([...disk], before, 'Reading proposals does not acknowledge or merge anything');
assert.equal(signal.kind, 'incoming');
assert.equal(signal.path, '/war/inbox' + encodeOp(two));
assert.match(signal.title, /Tunde replied to your call/);
post(full, { edited: true });
assert.equal(signals()[0].id, signal.id);
assert.equal(signals()[0].path, '/war/inbox' + encodeOp(full));
assert.match(signals()[0].detail, /Edited/);
assert.equal(readLibrary(scope)[0].entries.length, 1);
assert.equal(incoming(), incoming(), 'Unchanged windows reuse verified data');
room.timeline.pop();
room.timeline.at(-1)!.kind = 'redacted';
assert.deepEqual(signals(), []);
post(full);
for (let i = 0; i < 100; i++) post(first, { body: 'ordinary message' });
assert.deepEqual(signals(), [], 'Ignore messages outside the current lobby window');
post(full);
pilot.address = 'other';
assert.deepEqual(signals(), []);
pilot.address = 'test';
room.membership = 'invite';
assert.deepEqual(signals(), []);
room.membership = 'join';
assert.equal(signals()[0].id, signal.id);

let refreshed = 0;
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const stop = watchSignals(() => refreshed++);
comms.emitChange(null);
await sleep(275);
assert.equal(refreshed, 0);
tab.hidden = true;
tab.dispatchEvent(new Event('visibilitychange'));
room.timeline.length = 0;
comms.emitChange(null);
assert.equal(refreshed, 0);
tab.hidden = false;
tab.dispatchEvent(new Event('visibilitychange'));
assert.equal(refreshed, 1);
post(full);
session.expires_at = Date.now() + 75;
tab.dispatchEvent(new Event('visibilitychange'));
assert.equal(refreshed, 2);
await sleep(120);
assert.equal(refreshed, 3);
assert.deepEqual(signals(), []);
stop();
window.dispatchEvent(new Event('storage'));
tab.dispatchEvent(new Event('visibilitychange'));
assert.equal(refreshed, 3);
assert.equal(network, 0);
console.log('Campaign return signals, reply ancestry, lobby changes, profile and storage boundaries passed.');
