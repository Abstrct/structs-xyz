/* Isolated Guild API fixture. No network or wallets required. */
import assert from 'node:assert/strict';
import { readBoard, postScore } from '../src/game/mastery/guild';
import { empire } from '../src/game/empire';
import { session } from '../src/guild/session';
import { wallet } from '../src/wallet/wallet';

const guild = '0-5', player = '1-23', address = 'local', game = 'mine-blaster';
const rig = { typeId: 14, built: true, destroyed: false };
const commander = { address, playerId: player, guildId: guild, account: 0, structs: new Map([['5-1', rig]]) };
Object.defineProperties(wallet, { active: { value: commander }, unlocked: { value: true, writable: true } });
empire.players.set(player, commander as never);
session.status = { state: 'open', playerId: null, guildId: guild, why: '', height: 5 };
const api = session.api()!;
const roster = Array.from({ length: 23 }, (_, i) => ({ id: '1-' + (i + 1), username: 'C' + i, guild_id: guild }));
roster.push(roster[1], { ...roster[0], id: '1-100', guild_id: '0-1' }, { ...roster[1], id: '../x' });
const sent: string[] = [], paths: string[] = [];
let me = player, best = 100, active = 0, peak = 0;
const response = (data: unknown) => ({ status: 200, body: { data, success: true, errors: [] } });
Object.assign(api, { raw: async (path: string, opts: RequestInit) => {
  paths.push(path);
  if (path === 'guild/0-5/roster') return response(roster);
  if (path === 'player-address/local/state') return response({
    indexed: { player_id: me, guild_id: guild, status: 'approved', address },
    chain: { player_id: me, registered_player_id: me, address },
  });
  if (path === 'player/mini-game/progress' && opts.method === 'PUT') {
    sent.push(String(opts.body));
    const row = JSON.parse(String(opts.body));
    best = Math.max(row.score, best);
    return response({ ...row, score: best });
  }
  const who = /^player\/(1-\d+)\/mini-game\/structs-xyz$/.exec(path)?.[1];
  if (!who) throw new Error('Unrecognised path');
  active++; peak = Math.max(peak, active);
  await new Promise(r => setTimeout(r, 1));
  active--;
  if (who === '1-5') throw new Error('Unavailable');
  const score = new Map([[player, best], ['1-1', 200], ['1-2', 200], ['1-3', 1_000_001], ['1-22', 0]]).get(who);
  return response([{ game_name: 'reconnect', score: 20 },
    ...(score === undefined ? [] : [{ game_name: game, score, updated_at: '2026-10-16 12:00:00+00' }])]);
} });

const first = await readBoard(game);
assert.equal(peak, 3);
assert.equal(paths[1], 'player/1-23/mini-game/structs-xyz');
assert.equal(paths.length, 21);
assert.equal(first.total, 23);
assert.equal(first.checked, 18);
assert.deepEqual(first.rows.map(r => [r.rank, r.player]), [[1, '1-1'], [1, '1-2'], [3, player]]);
assert.ok(first.more);
const rest = await first.more();
assert.equal(rest.rows.at(-1)?.score, 0);
assert.equal(rest.checked, 21);
assert.equal(rest.more, undefined);
await assert.rejects(() => readBoard(game, AbortSignal.abort()));
assert.equal(sent.length, 0);

const yes = async () => true;
const valid = () => true;
const post = (n: number) => postScore(game, n, valid, yes);
for (const score of [-1, 1.1, NaN, 1_000_001]) await assert.rejects(post(score));
await assert.rejects(postScore('other', 1, valid, yes));
await assert.rejects(postScore(game, 1, () => false, yes));
await assert.rejects(postScore('reconnect', 1, valid, yes));
await assert.rejects(postScore(game, 1, valid, async () => { rig.destroyed = true; return true; }));
rig.destroyed = false;
assert.equal(await postScore(game, 200, valid, async () => false), null);
await assert.rejects(postScore(game, 200, valid, async () => { commander.guildId = '0-4'; return true; }));
commander.guildId = guild;
me = '1-1';
await assert.rejects(post(200));
me = player;
assert.equal(sent.length, 0);
assert.equal(await postScore(game, 400, valid, async review => {
  assert.deepEqual(review, { guild, player, game, score: 400 });
  return true;
}), 400);
assert.deepEqual(JSON.parse(sent[0]), { interface_name: 'structs-xyz', game_name: game, score: 400 });
assert.equal(await post(50), 400);
assert.equal((await readBoard(game)).rows[0].player, player);
console.log('Mastery guild scores · bounded reads, ties, failures, cancel, identity, eligibility and best score passed.');

// Matrix scores use the active lobby and a fresh local simulation, never an API write.
const { comms } = await import('../src/chat/matrix');
const { dailyBoard, watchDaily } = await import('../src/game/mastery/daily');
const { newRoom } = await import('../src/chat/model');
const { start, input, advance, encode, dailyKey } = await import('../src/game/mastery/engine');
const { stations } = await import('../src/game/mastery/catalogue');
const room = newRoom('!guild:local', 'join');
const origin = 'https://xyz.invalid';
Object.assign(globalThis, { location: { origin } });
Object.assign(comms, {
  state: 'live', session: { guildId: guild, account: address, user_id: '@1-23:local', access_token: 'fixture', expires_at: null },
  guildLobby: () => '#guild:local', roomByAlias: () => room,
});
const day = dailyKey();
const sample = (blasts: number) => {
  const r = start('daily', day);
  while (!r.done && r.blasts < blasts) {
    advance(r, r.tick + 1);
    if (r.shot === 'aim' && r.segments[r.cursor]?.clear) input(r, 'lock');
  }
  advance(r, 5000);
  return encode(r);
};
const one = sample(1), two = sample(2), three = sample(3);
const add = (sender: string, code: string) => {
  room.timeline.push({ sender, id: '$' + room.timeline.length, ts: Date.now(), kind: 'text',
    rev: 0, pills: [], body: 'Guild Watch · Struct Mastery · Mine Blaster · ' + day + '\n' + origin + '/mastery/mine-blaster#run=' + code });
  return room.timeline.at(-1)!;
};
const ranks = (signal = new AbortController().signal) => dailyBoard(stations[0], null, signal);
add('A', two);
add('A', one);
add('B', three);
add('C', one).pending = true;
add('D', two).edited = true;
add('E', two).ts -= 86_400_000;
add('F', two + '#run=' + one);
add('G', one).html = 'bogus';
const stale = start('daily', '2001-02-03');
advance(stale, 5000);
add('H', encode(stale));
assert.deepEqual(await ranks(), [{ sender: 'B', score: 600, code: three }, { sender: 'A', score: 300, code: two }]);
await assert.rejects(ranks(AbortSignal.abort()));
const pending = ranks();
room.timeline[2].kind = 'redacted';
assert.deepEqual((await pending).map(r => r.sender), ['A']);
for (let i = 0; i < 12; i++) add('C' + i, one);
assert.equal((await ranks()).length, 10);
const changing = ranks();
room.encrypted = true;
assert.deepEqual(await changing, []);
room.encrypted = false;
for (let i = 0; i < 100; i++) add('ignored', one).body = 'Hello';
assert.deepEqual(await ranks(), []);

// A drill replay contains only inputs. Exercise the longer format and
// recompute the time survived without creating a canvas or reading a score.
const { Flight, neutral } = await import('../src/game/mastery/tape');
const { create } = await import('../src/game/mastery/containment');
const shield = stations.find(s => s.id === 'containment')!;
const trial = new Flight(shield, create, 'daily', day);
while (!trial.state.done) trial.step(neutral());
const shared = add('D', one);
const header = 'Guild Watch · Struct Mastery · Containment · ' + day + '\n' + origin + '/mastery/containment#run=';
shared.body = header + trial.code;
add('bad', one).body = header + 'x'.repeat(45_001);
assert.deepEqual(await ranks(), []);
assert.deepEqual(await dailyBoard(shield, create, new AbortController().signal), [
  { sender: 'D', score: trial.state.score, code: trial.code },
]);
const controller = new AbortController();
let refreshes = 0;
watchDaily(stations[0], () => { refreshes++; }, controller.signal);
const update = async () => {
  (comms as unknown as { emitChange(d: null): void }).emitChange(null);
  await new Promise(resolve => setTimeout(resolve, 230));
};
add('ignored', one).body = 'Unrelated traffic';
await update();
assert.equal(refreshes, 0);
const linked = add('B', two);
await update();
assert.equal(refreshes, 1);
linked.kind = 'redacted';
await update();
assert.equal(refreshes, 2);
controller.abort();
add('C', three);
await update();
assert.equal(refreshes, 2);
assert.equal(sent.length, 2);
console.log('Mastery lobby · bounded current daily replay ranking, redaction, cancellation and expiry passed.');
