/* No Matrix client or DOM. Exercise the real message reducer with memory-only
 * timeline events and a send stub. An attempted connection fails this test. */
import assert from 'node:assert/strict';
import type { Outgoing } from '../src/chat/format';
import type { Crew } from '../src/ui/watch/chat';

let connections = 0;
const blocked = () => { connections++; throw new Error('Unexpected network call'); };
Object.defineProperty(globalThis, 'fetch', { value: blocked });
Object.defineProperty(globalThis, 'WebSocket', { value: class { constructor() { blocked(); } } });
const { editContent, messageContent } = await import('../src/chat/format');
const { addEcho, addLocal, failEcho, ingest, newRoom, settleEcho } = await import('../src/chat/model');
const { hullsFor, pack } = await import('../src/game/watch/brief');
const { channel, postBrief, practiceLinks, reportReader, sharedReports } = await import('../src/ui/watch/chat');

const at = Date.now() - 60_000;
const brief = { role: 'maker', at, layer: 'land', hull: hullsFor('land')[0] } as const;
const base = 'https://game.invalid/docs/watch/report', url = base + pack(brief);
const title = 'Manufacturer · Ship design', body = 'Guild Watch · ' + title + '\n' + url;
const alias = '#guild:chat.invalid', roomId = '!lobby:chat.invalid', me = '@1-42:chat.invalid';
const sent: { id: string; message: Outgoing }[] = [];

function fixture() {
  const room = Object.assign(newRoom(roomId, 'join'), { alias });
  const wallet = { active: { playerId: '1-42', address: 'wallet1' }, unlocked: true };
  const empire = { commander: { playerId: '1-42', guildId: '0-5' } };
  const comms: Crew['comms'] = {
    session: { homeserver: 'https://chat.invalid', account: 'wallet1', user_id: me, guildId: '0-5',
      expires_at: null, device_id: 'fake', access_token: 'fake', refresh_token: null, client_id: null, token_endpoint: null },
    state: 'live', me, myPlayerId: '1-42', myGuildId: () => '0-5', guildLobby: () => room.alias,
    roomByAlias: name => name === room.alias ? room : null,
    send: async (id, message) => { sent.push({ id, message }); },
  };
  return { wallet, empire, comms, room, connected: true };
}

type Fixture = ReturnType<typeof fixture>;
const guest = fixture();
guest.comms.session = null;
Object.defineProperty(guest.wallet, 'active', { get: () => assert.fail('signed-out inbox read wallet') });
Object.defineProperty(guest.empire, 'commander', { get: () => assert.fail('signed-out inbox read commander') });
assert.equal(channel(guest), null);
const attempt = (f: Fixture, ok: () => Promise<boolean>) => postBrief(f, title, url, () => f.connected, ok);
const invalid: Record<string, (f: Fixture) => void> = {
  'no active session': f => { f.comms.session = null; },
  'no access token': f => { f.comms.session!.access_token = ''; },
  'expired session': f => { f.comms.state = 'expired'; },
  'expired access': f => { f.comms.session!.expires_at = Date.now() - 1; },
  'connection lost': f => { f.comms.state = 'stalled'; },
  'wrong guild in gameplay': f => { f.empire.commander.guildId = '0-4'; },
  'wrong guild in chat': f => { f.comms.myGuildId = () => '0-4'; },
  'wrong guild at sign-in': f => { f.comms.session!.guildId = '0-4'; },
  'unbound credential': f => { f.comms.session!.guildId = null; },
  'different active player': f => { f.wallet.active.playerId = '1-11'; },
  'different wallet for same player': f => { f.wallet.active.address = 'wallet2'; },
  'different Matrix user': f => { f.comms.session!.user_id = '@1-11:chat.invalid'; },
  'no guild alias': f => { f.comms.guildLobby = () => null; },
  'no lobby': f => { f.comms.roomByAlias = () => null; },
  'invited only': f => { f.room.membership = 'invite'; },
  'direct': f => { f.room.isDirect = true; },
  'encrypted': f => { f.room.encrypted = true; },
  'retired lobby': f => { f.room.tombstone = { body: '', replacement: '!old:chat.invalid' }; },
  'space': f => { f.room.createType = 'm.space'; },
};
const cannotPost = {
  ...invalid,
  'wallet locked': (f: Fixture) => { f.wallet.unlocked = false; },
  'read-only lobby': (f: Fixture) => { f.room.power = { events: { 'm.room.message': 50 } }; },
  'left page': (f: Fixture) => { f.connected = false; },
};
for (const [reason, change] of Object.entries(cannotPost)) {
  const f = fixture();
  change(f);
  if (reason in invalid) assert.equal(channel(f), null, 'no inbox for ' + reason);
  assert.equal(await attempt(f, () => assert.fail(reason + ' reached confirmation')), 'unavailable', reason);
}
const changes: Record<string, (f: Fixture) => void> = {
  ...cannotPost,
  'new login of same user': f => { f.comms.session = { ...f.comms.session! }; },
  'new matching account': f => { f.wallet.active.address = f.comms.session!.account = 'wallet2'; },
  'new matching player': f => {
    f.empire.commander.playerId = f.wallet.active.playerId = '1-11';
    f.comms.session!.user_id = '@1-11:chat.invalid';
    Object.assign(f.comms, { myPlayerId: '1-11', me: f.comms.session!.user_id });
  },
  'new matching guild': f => {
    f.empire.commander.guildId = f.comms.session!.guildId = '0-4';
    f.comms.myGuildId = () => '0-4';
  },
  'room ID mutated in place': f => { f.room.id = '!other:chat.invalid'; },
  'lobby renamed': f => { f.room.alias = '#elsewhere:chat.invalid'; },
  'same ID after rejoin': f => { f.comms.roomByAlias = () => ({ ...f.room }); },
};
for (const [reason, change] of Object.entries(changes)) {
  const f = fixture();
  const pending = attempt(f, async () => true);
  change(f); // Between opening and resolving the dialog.
  assert.equal(await pending, 'changed', reason);
}
assert.equal(await attempt(fixture(), async () => false), 'cancelled');
assert.equal(sent.length, 0, 'no cancelled, stale or unauthorized sends');

const f = fixture();
let confirmations = 0;
const result = await postBrief(f, title, url, () => true, async dest => {
  assert.equal(sent.length, 0);
  assert.equal(dest.alias, alias);
  assert.equal(dest.guild, '0-5');
  assert.equal(dest.player, '1-42');
  confirmations++;
  f.room.rev++; // Active chat is not a change of destination.
  return true;
});
assert.equal(confirmations, 1);
assert.deepEqual(result, { alias });
assert.deepEqual(sent, [{ id: roomId, message: { msgtype: 'm.text', body } }]);

const room = f.room, sender = '@1-8:chat.invalid';
const read = reportReader(base);
const rows = () => read(room);
const add = (id: string, text: string, who = sender) => ingest(room, { type: 'm.room.message', event_id: id,
  sender: who, origin_server_ts: at, content: messageContent({ msgtype: 'm.text', body: text }) }, 'append');
const edit = (id: string, text: string, when: number, who = sender) => ingest(room, { type: 'm.room.message',
  event_id: '$edit' + when, sender: who, origin_server_ts: when,
  content: editContent(id, { msgtype: 'm.text', body: text }) }, 'append');

// No HTML or incoming route becomes a link. Inert extra keys also make a
// payload noncanonical, even if the standalone decoder could strip them.
const forged = '#brief=' + Buffer.from(JSON.stringify([1, { ...brief, route: '/wallet' }])).toString('base64url');
for (const bad of [url, body.replace('game.invalid', 'game.invalid.example'), body.replace('/docs/', '/'),
  body.replace('https:', 'javascript:'), body.replace('report#', 'report/extra#'), body + '?next=/wallet',
  body.replace('\n', '\nmore\n'), body + '\n', body + '#', body + '!'.repeat(5000),
  body.replace(pack(brief), forged), body.replace(pack(brief), '#brief=malformed')]) {
  add('$bad' + room.timeline.length, bad);
}
add('$pending', body)!.pending = true;
add('$failed', body)!.failed = 'offline';
add('$redacted', body)!.kind = 'redacted';
assert.deepEqual(rows(), []);

add('$one', sent[0].message.body);
add('$one', body);
assert.deepEqual(rows().map(r => [r.hash, r.sender, r.edited]), [[pack(brief), sender, false]]);
const stable = rows();
assert.deepEqual(stable, sharedReports(room, base));
for (let i = 0; i < 100; i++) {
  room.rev++;
  room.typing = i % 2 ? [sender] : [];
  room.receipts.set(sender, { eventId: '$one', ts: at + i });
  assert.equal(rows(), stable, 'ephemeral changes keep the same verified handoff');
}
add('$normal', 'Ordinary chat');
assert.equal(rows(), stable);
const rejoined = { ...room };
assert.notEqual(read(rejoined), stable, 'a replacement room must start fresh');
assert.equal(read().length, 0, 'the previous room is released on logout');
assert.notEqual(rows(), stable);
const other = pack({ ...brief, at: at - 86_400_000 });
edit('$one', body.replace(pack(brief), other), at + 10, '@1-99:chat.invalid');
assert.equal(rows()[0].hash, pack(brief), 'ignore another user’s edit');
edit('$one', body.replace(pack(brief), other), at + 20);
edit('$one', body, at + 15);
assert.deepEqual(rows().map(r => [r.hash, r.edited]), [[other, true]], 'newest valid edit, old observation');
add('$two', body);
add('$copy', body)!.ts = Infinity;
assert.deepEqual(rows().map(r => [r.hash, r.at]), [[pack(brief), 0], [other, at]], 'newest first and one row per report');
edit('$one', 'report withdrawn', at + 30);
assert.equal(rows().length, 1);
for (const redacts of ['$two', '$copy']) ingest(room, { type: 'm.room.redaction', redacts }, 'append');
assert.deepEqual(rows(), []);
add('$boundary', body);
for (let i = 0; i < 99; i++) add('$plain' + i, 'hello');
assert.equal(rows().length, 1);
add('$plain99', 'hello');
assert.equal(rows().length, 0, 'only the last 100 loaded messages');
const prior = { at: at - 60_000, height: 120, target: {
  name: 'Crew nickname', guildId: '', playerId: '1-3', planetId:'2-7', ore: 9, shield: 25, idle: 4,
  queued: true, visitor: '9-2', visitors: 1, capacity: 1, firstBlock: 18, guards: 0, cannons: 0,
  defence: 'away', command: '', layer: '', health: 0, hidden: false,
} } as const;
const sight = { at, height: 130, target: { ...prior.target, queued: false, visitors: 0, visitor: '' } };
const pair = pack({ role: 'scout', sight, prior, at });
const dispatch = body.replace(pack(brief), pair);
add('$comparison', dispatch);
const change = rows()[0].brief;
assert.ok(change.role === 'scout' && change.prior);
assert.equal(change.prior.target.name, '1-3');
assert.equal(change.sight.height, 130);
assert.equal(pack(change), pair);
const malformed = '#brief=' + Buffer.from(JSON.stringify([1, { ...change, prior: { ...change.prior, height: 140 } }])).toString('base64url');
edit('$comparison', dispatch.replace(pair, malformed), at + 5000);
assert.deepEqual(rows(), [], 'a regressed second scan cannot circulate as a comparison');

// A bare practice link carries a role and a dated seed only. Neither the
// report reader nor the browser's forgiving URL parser interprets it.
const watch = 'https://game.invalid/docs/watch';
const scout = watch + '/scout/relay1-19001', maker = watch + '/maker/relay1-19002';
const captain = watch + '/captain/relay1-19003';
const links = () => practiceLinks(room, watch);
for (const bad of [
  scout.replace('https:', 'http:'), scout.replace('https:', 'javascript:'),
  scout.replace('game.invalid', 'game.invalid.example'), scout.replace('game.invalid', 'game.invalid@elsewhere.invalid'),
  scout.replace('/docs/', '/'), scout.replace('/docs/', '/docs/../docs/'),
  scout.replace('/scout/', '/maker/../scout/'), scout.replace('/scout/', '/%2e%2e/scout/'),
  scout.replace('scout', 'SCOUT'), scout.replace('scout', 'commander'), scout.replace('relay1', 'relay2'),
  scout.replace('19001', '18261'), scout.replace('19001', '019001'), scout.replace('19001', '99999'),
  scout + '?via=lobby', scout + '#', scout + '/', scout + '\n', scout + ' ', ' ' + scout, scout + '\n' + maker,
  'Try ' + scout, 'Guild Watch · Practice\n' + scout, '<a href="' + scout + '">' + scout + '</a>',
]) add('$invalid-link-' + room.timeline.length, bad);
add('$empty-sender', scout, '');
add('$blank-sender', scout, '   ');
add('$not-text', scout)!.kind = 'notice';
add('$pending-link', scout)!.pending = true;
add('$failed-link', scout)!.failed = 'offline';
add('$local-link', scout)!.local = { kind: 'help' };
add('$reply-link', scout)!.replyTo = '$one';
ingest(room, { type: 'm.room.message', sender, event_id: '$html', content: {
  msgtype: 'm.text', body: scout, format: 'org.matrix.custom.html', formatted_body: '<b>Unrelated</b>',
} }, 'append');
addLocal(room, me, 'help', {}, scout);
addEcho(room, me, 'rejected', { msgtype: 'm.text', body: scout });
failEcho(room, 'rejected', 'offline');
const dup = add('$duplicate', scout)!;
room.timeline.push({ ...dup, kind: 'redacted' });
assert.deepEqual(links(), [], 'a newer redacted copy suppresses the original ID');
assert.deepEqual(rows(), []);
add('$ordinary-brief', body);
const baseline = rows();
assert.equal(baseline.length, 1);
add('$initial', scout);
add('$captain', captain);
add('$newer', watch + '/scout/relay1-19004', me);
addEcho(room, me, 'exercise', { msgtype: 'm.text', body: maker });
assert.deepEqual(links(), [
  { role: 'scout', day: 19004, sender: me, edited: false },
  { role: 'captain', day: 19003, sender, edited: false },
], 'only the newest loaded link per role, ignoring the pending echo');
settleEcho(room, 'exercise', '$settled');
edit('$captain', 'withdrawn', at + 6000, me);
edit('$newer', watch + '/scout/relay1-19005', at + 6001, me);
const timeline = room.timeline.slice();
assert.deepEqual(links(), [
  { role: 'maker', day: 19002, sender: me, edited: false },
  { role: 'scout', day: 19005, sender: me, edited: true },
  { role: 'captain', day: 19003, sender, edited: false },
]);
assert.deepEqual(room.timeline, timeline, 'reading does not reorder room messages');
assert.equal(rows(), baseline, 'the practice links never affect the handoff count');
edit('$newer', 'withdrawn', at + 6002, me);
for (const redacts of ['$captain', '$settled']) ingest(room, { type: 'm.room.redaction', redacts }, 'append');
assert.deepEqual(links(), [{ role: 'scout', day: 19001, sender, edited: false }]);
add('$last-visible', maker);
for (let i = 0; i < 99; i++) add('$ordinary-' + i, 'hello');
assert.deepEqual(links(), [{ role: 'maker', day: 19002, sender, edited: false }]);
add('$ordinary-99', 'hello');
assert.deepEqual(links(), [], 'the 101st most recent entry is outside the window');
assert.equal(sent.length, 1, 'inbox reads never post');
assert.equal(connections, 0);
console.log('Guild Watch chat · confirmation, identity, guild, edits, links and limits passed offline');
