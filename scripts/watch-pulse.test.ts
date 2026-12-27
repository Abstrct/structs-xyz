/** Offline Guild Watch checks. No real socket, API session, key or transaction. */
import assert from 'node:assert/strict';
import { cache } from '../src/cache/idb';
import { live, RPC_WS_URL, type LiveBlock, type LiveTx } from '../src/chain/live';
import { LCD_URL } from '../src/chain/lcd';
import { store, type FeedItem } from '../src/chain/store';
import { grass, type GrassEvent, parseGrass } from '../src/grass/grass';
import { session } from '../src/guild/session';
import { txq, type TxJob } from '../src/wallet/queue';
import { listenPulse, pulseHours, type PulseEvent } from '../src/game/watch/pulse';
import { chartStart, crewView, eligible, eventDay, eventTime, markVisits, matchesTime, readVisits, shiftLabel, sourceWindow,
  visitId } from '../src/game/watch/visits';

const hour = 3600000, now = Date.UTC(2026, 11, 26, 0, 12);
const midnight = now - 12 * 60000;
const points = [0, now, now + 1, midnight, midnight - 1, midnight - 23 * hour, midnight - 23 * hour - 1].map(at => ({ at }) as PulseEvent);
const bins = pulseHours(points, now);
assert.equal(bins.length, 24);
assert.equal(bins[0], 1);
assert.equal(bins[22], 1);
assert.equal(bins[23], 2);
assert.equal(bins.reduce((a, b) => a + b), 4, 'timestamps outside the current UTC window do not count');

// Leaving, filtering and paginating reveal no evidence that an entry was read.
// Only an explicit confirmation can acknowledge visible IDs on the current page.
const ids = Array.from({ length: 80 }, (_, i) => visitId('1-3:mine:' + i));
const firstPage = ids.slice(0, 30), exposed = new Set(ids.slice(0, 4));
const never = readVisits(String(now + 5 * hour));
assert.equal(never.size, 0, 'a future exit timestamp cannot silence the feed');
assert.deepEqual(eligible(firstPage, new Set(), never), [], 'a hidden visit observes nothing');
exposed.add(ids[33]);
const shown = eligible(firstPage.slice(1), exposed, never);
assert.deepEqual(shown, ids.slice(1, 4), 'exclude hidden, filtered and paginated rows');
const one = markVisits(never, shown);
assert.equal(never.size, 0);
assert.equal(one.size, 3);
assert.deepEqual(eligible(firstPage, exposed, one), [ids[0]]);
const another = readVisits([...one].join(','));
const both = markVisits(another, [ids[33], ids[1]]);
assert.deepEqual([...both], [...shown, ids[33]], 'another tab merges its own visible rows without duplicates');
assert.equal(matchesTime('new', 0, true, now), true, 'unknown time does not hide an unread observation');
assert.equal(matchesTime('new', now - 99 * hour, true, now), true, 'old backfill can be new to the watch');
assert.equal(matchesTime('new', now + hour, false, now), false, 'corrected time does not reopen an acknowledged ID');
assert.equal(matchesTime('1', now + 1, true, now), false);
assert.equal(matchesTime('1', now - hour, true, now), false);
assert.equal(matchesTime('24', now - hour, false, now), true);
assert.equal(matchesTime('24', 0, true, now), false);
assert.equal(matchesTime('all', 0, false, now), true);
// Yesterday's partial hour still matches the rolling filter after its bar leaves.
const start = chartStart(now);
assert.equal(eventTime(now + 1), now + 1, 'preserve a future source time for later correction');
assert.equal(eventTime(Date.UTC(10000, 0, 1)), 0);
assert.equal(eventTime(Number.MAX_SAFE_INTEGER), 0);
assert.equal(eventTime(NaN), 0);
assert.equal(start, midnight - 23 * hour);
assert.equal(sourceWindow(start, now), 'chart');
assert.equal(sourceWindow(start - 1, now), 'earlier');
assert.equal(matchesTime('24', start - 1, true, now), true);
assert.equal(matchesTime('chart', start - 1, true, now), false);
assert.equal(matchesTime('earlier', start - 1, true, now), true);
for (const at of [NaN, -1, 0, now + 1, now - .5, Infinity]) {
  assert.equal(sourceWindow(at, now), 'unclear');
  assert.equal(matchesTime('unclear', at, true, now), true);
  assert.equal(matchesTime('unclear', at, false, now), false);
  assert.equal(matchesTime('24', at, true, now), false);
  assert.equal(matchesTime('1', at, true, now), false);
}
assert.equal(matchesTime('unrecognized', now, true, now), false);
for (const asOf of [midnight - 1, midnight, now, now + 24 * hour, now + 48 * hour]) {
  const inChart = points.filter(({ at }) => matchesTime('chart', at, true, asOf));
  assert.equal(inChart.length, pulseHours(points, asOf).reduce((n, v) => n + v));
  for (const { at } of points) {
    const ranges = ['chart', 'earlier', 'unclear'];
    assert.equal(ranges.filter(span => matchesTime(span, at, true, asOf)).length, 1);
    assert.equal(ranges.filter(span => matchesTime(span, at, false, asOf)).length, 0);
  }
}
// No connection for a full UTC day. Missing times stay unclear, activities
// leave the chart and a late block can correct time without reopening a mark.
assert.equal(matchesTime('earlier', now, true, now + 24 * hour), true);
assert.equal(matchesTime('unclear', 0, true, now + 24 * hour), true);
assert.equal(matchesTime('chart', now + 1, true, now + 1), true);
assert.equal(matchesTime('chart', now + 1, false, now + 1), false);

// A commander returning after two days can start at the first known missed
// action even if that action would be several pages down in the usual list.
const firstShift = midnight - 48 * hour;
const action = (id: number, at: number, role = 'captain') => ({ token: ids[id], at, role });
const entries = [action(71, now + 1000), action(70, now), action(69, firstShift + 24 * hour),
  action(68, firstShift + 8 * hour), action(67, firstShift + 8 * hour - 1),
  ...Array.from({ length: 64 }, (_, i) => action(63 - i, firstShift + (63 - i) * 60000)),
  action(66, firstShift - 1, 'maker'), action(65, firstShift - 2), action(64, 0)];
const visited = new Set([ids[65], ids[68]]);
const allViews = crewView(entries, visited, '', 'all', now);
const captain = crewView(entries, visited, 'captain', 'all', now);
assert.equal(allViews.shifts[0], firstShift - 8 * hour, 'a different activity has an older action');
assert.deepEqual(captain.shifts, [firstShift, firstShift + 24 * hour, midnight]);
assert.equal(captain.future, now + 1000);
assert.equal(captain.counts.unclear, 2);
assert.equal(captain.filtered[0].token, ids[70], 'future receipts cannot displace the most recent known event');
assert.equal(captain.filtered.at(-1)?.token, ids[64]);
const review = crewView(entries, visited, 'captain', firstShift, now);
assert.equal(review.filtered.length, 65);
assert.equal(review.filtered[0].token, ids[0]);
assert.equal(review.filtered.at(-1)?.token, ids[67], 'the final millisecond belongs to this shift');
assert.equal(review.next, firstShift + 24 * hour, 'skip empty and fully seen shifts');
assert.deepEqual([...visited], [ids[65], ids[68]], 'navigation never marks seen');
assert.equal(matchesTime(firstShift, firstShift + 8 * hour, true, now), false);
assert.equal(matchesTime(firstShift, firstShift, false, now), false);
assert.equal(matchesTime(midnight, now + 1000, true, now), false);
assert.equal(matchesTime(midnight, now + 1000, true, now + 1000), true);
assert.equal(matchesTime(0, 0, true, now), false);
assert.equal(crewView(entries, visited, '', 'all', now, false).shifts.length, 0, 'bridge skips the shift menu');
assert.equal(crewView([action(64, 0), action(71, now + 1)], visited, '', 'all', now).shifts.length, 0);

// Late source time moves an item between shifts. The selected window, IDs,
// other tabs' marks and original pulse order all survive the correction.
const marked = markVisits(visited, review.filtered.slice(0, 30).map(e => e.token));
const corrected = entries.map(e => e.token === ids[31] || e.token === ids[0] ? { ...e, at: firstShift - 1 } : e)
  .sort((a, b) => b.at - a.at);
const after = crewView(corrected, marked, 'captain', firstShift, now);
assert.equal(after.filtered[0].token, ids[30]);
assert.equal(after.filtered[1].token, ids[32]);
assert.deepEqual(crewView(corrected, marked, 'captain', firstShift - 8 * hour, now).filtered.map(e => e.token), [ids[31]]);
assert.equal(entries[0].token, ids[71]);
const complete = markVisits(marked, after.filtered.map(e => e.token));
const empty = crewView(corrected, complete, 'captain', firstShift, now);
assert.deepEqual(empty.filtered, []);
assert.equal(empty.next, firstShift + 24 * hour, 'a cleared window never changes the selected date');
assert.equal(shiftLabel(midnight, now), 'Today · 00–08 UTC');
assert.equal(shiftLabel(midnight - 8 * hour, now), 'Yesterday · 16–24 UTC');
assert.equal(shiftLabel(firstShift + 8 * hour, now), '2026-12-24 · 08–16 UTC');
assert.equal(eventDay(Date.UTC(2026, 11, 31, 23, 59), Date.UTC(2027, 0, 1)), 'Yesterday');
assert.equal(eventDay(midnight, midnight + 48 * hour), '2026-12-26');

const burst = Array.from({ length: 4000 }, (_, i) => visitId('1-8:attack:' + i));
const cap = markVisits(both, burst);
assert.equal(cap.size, 1024);
assert.ok(cap.has(burst.at(-1)!));
assert.deepEqual(readVisits([...cap].join(',')), cap);
assert.equal(readVisits('corrupt,1-8:attack:100,').size, 0);
assert.equal(readVisits('a.b,'.repeat(10000)).size, 0);

function bus<T>() {
  const listeners = new Set<(e: T) => void>();
  return {
    on(fn: (e: T) => void) { listeners.add(fn); return () => listeners.delete(fn); },
    emit(e: T) { for (const f of listeners) f(e); },
    count: () => listeners.size,
  };
}
const tx = bus<LiveTx>(), block = bus<LiveBlock>(), feed = bus<FeedItem>(), events = bus<GrassEvent>(), jobs = bus<TxJob>();
const roster = bus<void>(), change = bus<{ kind: string; id: string }>(), reconnect = bus<void>(), auth = bus<void>();
const streams = [tx, block, feed, events, jobs, roster, change, reconnect, auth];
const pause = () => new Promise(resolve => setTimeout(resolve, 220));
Object.assign(live, { onTx: tx.on, onBlock: block.on, onReconnect: reconnect.on, height: 1000 });
Object.assign(store, { onFeed: feed.on, onCore: (f: () => void) => { if (store.coreLoaded) f(); return roster.on(f); }, onChange: change.on });
Object.assign(grass, { on: (_: unknown, f: (e: GrassEvent) => void) => events.on(f) });
Object.assign(txq, { onSettled: jobs.on });
let indexReads = 0;
const index = { activity: async () => {
  indexReads++;
  return { data: [{ time: new Date(now - hour).toISOString(), block_height: 808, category: 'struct_block_build_start',
    seq: 5, planet_id: '2-1', detail_json: { block: 808 } }, {
    time: new Date(now - hour).toISOString(), block_height: 806, category: 'struct_attack', seq: 6, planet_id: '2-1',
    detail_json: { attackerPlayerId: '1-1', attackerStructTypeId: '3', attackerStructType: 'PRIVATE' },
  }, {
    time: new Date(now - hour).toISOString(), block_height: 807, category: 'struct_attack', seq: 7, planet_id: '2-1',
    detail_json: { attackerPlayerId: '1-1' },
  }, {
    time: new Date(now - hour).toISOString(), block_height: 809, category: 'raid_status', seq: 8, planet_id: '2-1',
    detail_json: { fleet_id: '9-1', planet_id: '2-1' },
  }] };
} };
Object.assign(session, { onChange: auth.on, api: () => session.status.state === 'open' ? index : null });
store.players.set('1-1', { id: '1-1', guildId: '0-1', name: 'Astra' } as never);
store.players.set('1-2', { id: '1-2', guildId: '0-2', name: 'Foreign' } as never);
store.fleets.set('9-1', { id: '9-1', owner: '1-1', locationId: '2-22' } as never);
store.fleets.set('9-2', { id: '9-2', owner: '1-2' } as never);
store.homeOf.set('2-1', '1-1');

let publicReads = 0, chainReads = 0, signal: AbortSignal | null | undefined;
globalThis.fetch = async (input, init) => {
  const u = new URL(String(input));
  if (u.pathname.endsWith('/node_info')) {
    chainReads++;
    return Response.json({ default_node_info: { network: 'fixture-chain' } });
  }
  assert.ok(u.pathname.endsWith('/txs'));
  assert.equal(u.searchParams.get('limit'), '50');
  signal = init?.signal;
  publicReads++;
  const row = { timestamp: new Date(now - 5000).toISOString(), height: '999', txhash: 'a'.repeat(64), events: [{
    type: 'structs.structs.EventOreMine', attributes: [{ key: 'detail', value: '{"playerId":"1-1","amount":"2"}' }],
  }] };
  return Response.json({ tx_responses: [row, { ...row, code: 2, height: '998' }, { ...row, height: '997', timestamp: '' }] });
};
const item = (kind: string, height: number, playerId = '1-1', at = now) =>
  ({ kind, playerId, text: 'untrusted label', hash: '../jump', planetId: '2-1', tone: 'hint', height, at } as FeedItem);
const settled = (status: string, height: number, chainId = 'fixture-chain') =>
  ({ status, height, chainId, playerId: '1-1', label: 'PRIVATE', memo: 'PRIVATE', updatedAt: now, msgs: [
    { typeUrl: '/structs.structs.MsgStructBuildComplete', value: { structId: '5-7' } },
  ] } as unknown as TxJob);
const planet = (category: string, detail: unknown, block_height: number) =>
  parseGrass('structs.planet.2-1.1-1', JSON.stringify({ category, detail, block_height, seq: 100 }), now)!;

let list: PulseEvent[] = [], renders = 0;
const observe = (value: PulseEvent[]) => { list = value; renders++; };
listenPulse('../leak', observe)();
assert.equal(streams.reduce((n, b) => n + b.count(), 0), 0);
const stop = listenPulse('0-1', observe);
const stopAgain = listenPulse('0-1', () => {});
assert.ok(streams.every(b => b.count() === 1), 'listeners are shared while both subscribers are present');
stopAgain();
assert.equal(publicReads, 0, 'no early read before the roster');
store.coreLoaded = true;
store.feed.push(item('attack', 1000), item('mine', 999), item('mine', 996, '1-2'));
roster.emit();
tx.emit({ time: now, height: 1000, hash: 'b'.repeat(64), events: [
  { type: 'EventAttack', data: { eventAttackDetail: { attackerPlayerId: '1-1' } } },
  { type: 'EventFleetDepotShipIn', data: { playerId: '1-1', depotId: '12-5' } },
  { type: 'EventGuild', data: { id: '0-2' } },
] });
events.emit(planet('struct_attack', { attackerPlayerId: '1-1' }, 1000));
events.emit(planet('fleet_arrive', { fleet_id: '9-2' }, 1001));
events.emit(planet('struct_attack', { attackerPlayerId: '1-2' }, 1002));
events.emit(planet('struct_status', { status_old: 1, status: 3 }, 1003));
feed.emit(item('player', 1004));
feed.emit({ ...item('explore', 1005), planetId: '2-1/../../jump' });
feed.emit({ ...item('raid', 1006), replay: true });
jobs.emit(settled('success', 1003));
jobs.emit(settled('pending', 1007));
jobs.emit(settled('failed', 1008));
jobs.emit(settled('success', 1009, 'other-chain'));
jobs.emit(settled('success', 1010));
reconnect.emit();
await pause();
const at = (n: number) => list.find(r => r.height === n);
assert.equal(publicReads, 1);
assert.equal(chainReads, 1);
assert.equal(list.filter(r => r.title === 'Attack recorded').length, 1, 'chain, roster, and GRASS coalesce');
assert.equal(at(1000)?.path, '/combat/' + 'B'.repeat(64) + '/by/1-1');
assert.equal(at(1000)?.context, 'B'.repeat(64), 'only the transaction can link attacks');
assert.equal(list.find(r => r.title === 'Ship purchased')?.path, '/economy/depot/12-5');
assert.equal(list.find(r => r.title === 'Ship purchased')?.context, '12-5');
assert.equal(at(1005)?.path, '/player/1-1');
assert.equal(at(1005)?.context, undefined, 'invalid planet');
assert.equal(at(999)?.at, now - 5000, 'public receipt has the true time');
assert.equal(at(999)?.detail, 'Astra · 2 ore · 2-1', 'dated receipt enriches the store row');
assert.equal(at(999)?.playerName, 'Astra');
assert.equal(at(999)?.hull, undefined, 'two ore is not hull two');
assert.equal(at(999)?.context, undefined, 'the store can supply a current home for historical mining');
for (const n of [997, 1006, 1010]) assert.equal(at(n)?.at, 0, 'unknown time ' + n);
for (const n of [996, 998, 1001, 1002, 1004, 1007, 1008, 1009]) assert.equal(at(n), undefined, 'wrong scope or unsettled ' + n);
assert.ok(!/PRIVATE|Foreign|\.\.\/|online/i.test(JSON.stringify(list)));
assert.ok(list.every((e, i) => !i || e.at <= list[i - 1].at));
assert.equal(list.filter(r => r.height === 1003).length, 1);
block.emit({ height: 1010, time: new Date(now + 500).toISOString() } as LiveBlock);
await pause();
assert.equal(list[0].height, 1010);
assert.equal(list[0].at, now + 500);
feed.emit(item('attack', 806));
feed.emit({ ...item('attack', 807), planetId: '2-8' });
feed.emit({ ...item('raid', 809), planetId: '2-8' });
Object.assign(session.status, { state: 'open', playerId: '1-1', guildId: '0-1' });
auth.emit();
await pause();
assert.equal(indexReads, 1);
assert.ok(at(808));
assert.equal(at(806)?.detail, 'Astra · Starfighter · 2-1');
assert.equal(at(806)?.hull, undefined, 'identifying the attacker is not a delivery');
assert.equal(at(807)?.path, '/player/1-1', 'a private index and public feed disagree on the planet');
assert.equal(at(807)?.detail, 'Astra');
assert.equal(at(809)?.path, '/player/1-1');
assert.equal(at(809)?.context, undefined, 'the private raid report disagrees with public history');
Object.assign(session.status, { state: 'off', playerId: null, guildId: null });
auth.emit();
await pause();
assert.equal(at(808), undefined, 'session-only rows are dropped at logout');
assert.equal(at(806)?.detail, 'Astra · 2-1', 'session-only details leave a public row at logout');
assert.equal(at(807)?.path, '/planet/2-8', 'the transient disagreement never rewrites a public record');
assert.equal(at(807)?.context, undefined, 'a reported location is no substitute for a transaction hash');
assert.equal(at(809)?.context, '2-8', 'logging out removed the private report');

// Keep the digest independent of user-entered hull names, job labels and
// addresses. Only structured, allowlisted values enrich an existing headline.
const emit = (height: number, type: string, data: unknown, time = now, action?: string) =>
  tx.emit({ height, time, hash: '', action, events: [{ type, data }] });
const trade = { playerId: '1-1', depotId: '12-5', structId: '5-44', typeId: '10',
  callerAddress: 'PRIVATE', payment: { address: 'PRIVATE' }, type: 'PRIVATE' };
const summary = (height: number) => feed.emit({ ...item('fleet', height), tone: 'neutral',
  text: 'PRIVATE sold a Tank at depot 12-5' });
summary(1100);
emit(1100, 'EventFleetDepotShipOut', { eventFleetDepotShipOutDetail: trade }, now - 2 * hour);
emit(1100, 'EventFleetDepotShipOut', trade);
summary(1100);
summary(1101);
emit(1102, 'EventFleetDepotShipIn', { ...trade, typeId: 1 });
emit(1103, 'EventFleetDepotShipIn', { ...trade, typeId: '14' });
emit(1104, 'EventFleetDepotShipIn', { ...trade, typeId: '0xA' });
emit(1105, 'EventFleetDepotImport', { typeId: '5', source: { guildId: '0-2', depotId: '12-2' },
  receiver: { guildId: '0-1', depotId: '12-1' } });
emit(1106, 'EventStruct', { structure: { owner: '1-1', type: '14', locationId: '2-1' } }, now, '/structs.structs.MsgStructBuildInitiate');
emit(1107, 'EventAttack', { attackerPlayerId: '1-1', attackerStructTypeId: '7', attackerStructType: 'PRIVATE' });
emit(1108, 'EventFleetDepotShipIn', { ...trade, playerId: '1-2' });
emit(1109, 'EventFleetDepotShipIn', trade);
const credit = { action: 'credited', creditedStep: 2, payout: false,
  production: { kind: 1, required: 3, playerId: '1-1', planetId: '2-1', job: 'PRIVATE' } };
emit(1110, 'EventProduction', credit, now - 3 * hour);
emit(1111, 'EventProduction', { production: { ...credit, production: { ...credit.production, kind: '2', required: '6' } } });
emit(1112, 'EventProduction', { ...credit, payout: true });
emit(1112, 'EventAlphaRefine', { eventAlphaRefineDetail: { playerId: '1-1', amount: '1234567', vaultAddress: 'PRIVATE' } });
emit(1113, 'EventProduction', { ...credit, action: 'repair' });
emit(1114, 'EventProduction', { ...credit, creditedStep: 0 });
emit(1115, 'EventProduction', { ...credit, creditedStep: 4 });
emit(1116, 'EventProduction', { ...credit, production: { playerId: '1-1' } });
emit(1117, 'EventAlphaInfuse', { playerId: '1-1', amount: '1' });
emit(1118, 'EventOreTheft', { thiefPlayerId: '1-1', amount: '3', victimPrimaryAddress: 'PRIVATE' });
emit(1119, 'EventOreMine', { playerId: '1-1', amount: '9007199254740993' });
jobs.emit({ ...settled('success', 1120), msgs: [{ typeUrl: '/structs.structs.MsgFleetDepotBuy',
  value: { typeId: '9', deliveryMode: 'fleet', depotId: '12-2', maximumTotal: 'PRIVATE' } }] });
jobs.emit({ ...settled('success', 1121), msgs: [{ typeUrl: '/structs.structs.MsgFleetDepotBuy',
  value: { typeId: '10', deliveryMode: 'depot', depotId: '12-2' } }] });
jobs.emit({ ...settled('success', 1122), msgs: [{ typeUrl: '/structs.structs.MsgStructBuildInitiate',
  value: { playerId: '1-1', structTypeId: 9 } }] });
const sale = { typeUrl: '/structs.structs.MsgFleetDepotSell', value: { structId: '5-44', typeId: '7', depotId: '12-5' } };
jobs.emit({ ...settled('success', 1123), msgs: [sale], events: [{ type: 'EventFleetDepotShipOut', data: trade }] });
jobs.emit({ ...settled('success', 1124), msgs: [sale] });
emit(1125, 'EventFleetDepotShipOut', trade);
emit(1125, 'EventFleetDepotShipOut', { ...trade, depotId: null, typeId: null });
for (const [height, type] of [[1126, 2], [1127, 13], [1128, 1]]) {
  emit(height, 'EventStruct', { structure: { owner: '1-1', type, locationId: '9-1' } },
    now, '/structs.structs.MsgStructBuildInitiate');
}
feed.emit({ ...item('build', 1129), text: 'Astra began building a Tank' });
emit(1130, 'EventPlanet', { owner: '1-1', id: '2-18446744073709551615' }, now, '/structs.structs.MsgPlanetExplore');
emit(1131, 'EventRaid', { eventRaidDetail: { fleetId: '9-1', planetId: '2-9' } });
events.emit(planet('raid_status', { fleet_id: '9-1', planet_id: '2-1' }, 1132));
events.emit(planet('raid_status', { fleet_id: '9-1', planet_id: '2-2' }, 1133));
for (const [i, kind] of ['fleet', 'refine', 'infuse', 'theft'].entries()) feed.emit(item(kind, 1134 + i));
events.emit(planet('struct_defense_add', { defender_struct_id: '5-44' }, 1138));
events.emit(planet('struct_status', { status_old: 3, status: 7 }, 1139));
emit(1140, 'EventFleetDepotShipOut', { ...trade, depotId: '12-18446744073709551616' });
jobs.emit({ ...settled('success', 1141), msgs: [{ ...sale, value: { ...sale.value, depotId: ['12-7'] } }] });
feed.emit({ ...item('explore', 1142), planetId: '2-01' });
feed.emit({ ...item('raid', 1143), planetId: '2-18446744073709551616' });
await pause();
assert.equal(at(1100)?.detail, 'Astra · SAM Launcher · 12-5');
assert.equal(at(1100)?.path, '/economy/depot/12-5');
assert.equal(list.filter(e => e.height === 1100).length, 1, 'typed, wrapped and store duplicates make one receipt');
for (const n of [1101, 1102, 1103, 1104]) assert.equal(at(n)?.detail, 'Astra · 12-5');
assert.equal(at(1105)?.detail, '0-1 · Pursuit Fighter · 12-1');
assert.equal(at(1106)?.detail, 'Astra · Ore Extractor · 2-1');
assert.equal(at(1107)?.detail, 'Astra · High Altitude Interceptor');
assert.equal(at(1109)?.detail, 'Astra · SAM Launcher · 12-5');
assert.equal(at(1110)?.detail, 'Astra · Mining 2/3 · 2-1');
assert.equal(at(1111)?.detail, 'Astra · Refining 2/6 · 2-1');
assert.equal(list.filter(e => e.height === 1112).length, 1, 'a paid step only reports the actual payout');
assert.equal(at(1112)?.detail, 'Astra · 1.234567 Alpha');
for (const n of [1108, 1113, 1114, 1121]) assert.equal(at(n), undefined);
assert.equal(at(1115)?.detail, 'Astra · 2-1', 'no impossible progress fraction');
assert.equal(at(1116)?.detail, 'Astra', 'old receipt without production rules');
assert.equal(at(1117)?.detail, 'Astra · 0.000001 Alpha');
assert.equal(at(1118)?.detail, 'Astra · 3 ore');
assert.equal(at(1119)?.detail, 'Astra', 'no approximate amount from unsafe integer');
assert.equal(at(1120)?.detail, 'Astra · Tank · 12-2');
assert.equal(at(1122)?.detail, 'Astra · Tank');
assert.equal(at(1123)?.detail, 'Astra · SAM Launcher · 12-5');
assert.equal(at(1124)?.detail, 'Astra · 12-5', 'a sell message alone never names a hull');
assert.equal(at(1125)?.detail, 'Astra · SAM Launcher · 12-5', 'missing data cannot erase a verified depot or hull');
assert.equal(at(1100)?.context, '12-5');
assert.equal(at(1109)?.context, '12-5');
assert.equal(at(1110)?.context, '2-1', 'a production credit identifies the planet');
assert.equal(at(1130)?.context, '2-18446744073709551615');
assert.equal(at(1131)?.context, '2-9', 'use the raid location even when the fleet has moved');
assert.equal(at(1132)?.context, '2-1');
assert.equal(at(1133), undefined, 'ignore a contradictory raid envelope');
for (const n of [1105, 1106, 1107, 1129, 1134, 1135, 1136, 1137, 1138, 1139, 1140, 1141, 1142, 1143]) {
  assert.ok(at(n));
  assert.equal(at(n)?.context, undefined, 'no crew association for inferred, guild-only or invalid evidence ' + n);
}
for (const [height, hull] of [[1100, 10], [1105, 5], [1109, 10], [1120, 9], [1122, 9], [1123, 10],
  [1125, 10], [1126, 2], [1127, 13]]) assert.equal(at(height)?.hull, hull, 'receipt ' + height);
for (const height of [1101, 1102, 1103, 1104, 1106, 1107, 1110, 1111, 1112, 1118, 1124, 1128, 1129])
  assert.equal(at(height)?.hull, undefined, 'no verified ship in receipt ' + height);
assert.equal(at(1105)?.playerId, undefined, 'an import identifies a guild only');
assert.equal(at(1105)?.playerName, undefined);
assert.equal(at(1122)?.at, 0, 'a known ship cannot establish the time of a settled job');
assert.ok(!JSON.stringify(list).includes('PRIVATE'));
const stableId = at(1109)?.id;
emit(1109, 'EventFleetDepotShipIn', { ...trade, typeId: 9 });
emit(1109, 'EventFleetDepotShipIn', trade);
emit(1125, 'EventFleetDepotShipOut', { ...trade, depotId: '12-6' });
emit(1125, 'EventFleetDepotShipOut', trade);
emit(1111, 'EventProduction', credit);
await pause();
assert.equal(at(1109)?.id, stableId);
assert.equal(at(1109)?.detail, 'Astra · 12-5', 'conflicting same-block hulls stay generic after a duplicate');
assert.equal(at(1109)?.hull, undefined);
assert.equal(at(1125)?.hull, undefined, 'ambiguous trade no longer offers a hull');
assert.equal(at(1111)?.detail, 'Astra · 2-1', 'do not conflate mining and refining in one block');
assert.equal(at(1125)?.path, '/player/1-1', 'a mixed-depot headline cannot identify a unique market');
for (const n of [1109, 1111, 1125]) assert.equal(at(n)?.context, undefined, 'conflicting details ' + n);
assert.deepEqual([publicReads, indexReads, chainReads], [1, 1, 1], 'no lookups to identify a receipt');
const before = renders;
for (let i = 0; i < 1500; i++) feed.emit(item('mine', 2000 + i, '1-1', now + i));
await pause();
assert.equal(renders, before + 1, 'one coalesced repaint per burst');
assert.ok(list.length <= 512 && list.length > 0);
assert.equal(list[0].height, 3499);
stop();
assert.ok(streams.every(b => b.count() === 0));
const saved = await cache.get<unknown[]>(LCD_URL + '|' + RPC_WS_URL + '|0-1', 'watch-pulse');
assert.ok(saved?.length && saved.length <= 512);
assert.ok(!/PRIVATE|Astra|Foreign|path|hash.*jump|SAM Launcher|Mining|playerName|hull|context/.test(JSON.stringify(saved)), 'only sanitized public facts on disk');
const finalRenders = renders;
feed.emit(item('attack', 9999));
await pause();
assert.equal(finalRenders, renders);

// Simulate a fresh tab with a cold roster and no recent feed.
store.feed.length = 0;
store.coreLoaded = false;
const cold = listenPulse('0-1', observe);
await pause();
assert.equal(list.length, 0, 'cached player data waits for the roster');
store.coreLoaded = true;
roster.emit();
await pause();
assert.equal(list[0]?.height, 3499, 'persisted public history restored');
assert.equal(at(1100)?.detail, 'Astra · SAM Launcher · 12-5');
assert.equal(at(1100)?.hull, 10, 'restored from the typed fact');
assert.equal(at(1100)?.playerName, 'Astra');
assert.equal(at(1100)?.context, '12-5', 'restored from the verified depot ID');
assert.equal(at(1110)?.detail, 'Astra · Mining 2/3 · 2-1');
assert.equal(publicReads, 1, 'quick reopening avoids an extra public request');
assert.equal(at(808), undefined);
store.players.get('1-1')!.guildId = '0-2';
change.emit({ kind: 'player', id: '1-1' });
await pause();
assert.deepEqual(list.map(e => [e.id, e.playerId, e.hull]), [['0-1:import:1105', undefined, 5]],
  'departed player no longer matches, but the guild delivery still belongs to the guild');
cold();
live.height = 0;
const other = listenPulse('0-2', observe);
await pause();
assert.equal(list.length, 0, 'another guild cannot read this cache');
other();

// A pending read may complete after teardown. It must never publish.
live.height = 4000;
const last = listenPulse('0-2', observe);
last();
assert.equal(signal?.aborted, true);
assert.ok(streams.every(b => b.count() === 0));
await pause();
assert.equal(list.length, 0);

// A hidden route must not start a read or accept a cancelled response, even
// when the transport ignores abort. Only a valid page earns two minutes.
const clock = Date.now, tab = Object.assign(new EventTarget(), { hidden: true });
let simulated = clock(), requests = 0, replays = 0;
const flush = () => new Promise(resolve => setTimeout(resolve, 10));
Date.now = () => simulated;
Object.defineProperty(globalThis, 'document', { value: tab, configurable: true });
const hide = (hidden: boolean) => { tab.hidden = hidden; tab.dispatchEvent(new Event('visibilitychange')); };
store.players.get('1-1')!.guildId = '0-7';
Object.assign(grass, { recent: () => { replays++; return []; } });
const mine = { height: '3980', txhash: 'a'.repeat(64), events: [{
  type: 'structs.structs.EventOreMine', attributes: [{ key: 'detail', value: '{"playerId":"1-1"}' }],
}] };
const failures = [
  new Response(null, { status: 503 }), new Response('{'), Response.json({ tx_responses: {} }),
  Response.json({ tx_responses: [mine, { ...mine, events: [null] }] }),
  Response.json({ tx_responses: [] }, { headers: { 'content-length': '4000001' } }),
];
let finish!: (response: Response) => void;
globalThis.fetch = async (_, init) => {
  signal = init?.signal;
  requests++;
  if (requests <= failures.length) return failures[requests - 1];
  if (requests === failures.length + 1) return new Promise<Response>(resolve => { finish = resolve; });
  return Response.json({ tx_responses: [] });
};
let stopRetry = listenPulse('0-7', observe);
reconnect.emit();
await flush();
assert.equal(requests, 0);
assert.equal(replays, 0);
hide(false);
await flush();
assert.equal(requests, 1);
stopRetry();
stopRetry = listenPulse('0-7', observe);
await flush();
assert.equal(replays, 2, 'one replay on show, one on warm mount, none when cache resolves');
for (let i = 1; i <= failures.length; i++) {
  for (let n = 0; n < 20; n++) reconnect.emit();
  assert.equal(requests, i, 'retry cooldown survives remount and reconnect storms');
  simulated += 16_000;
  block.emit({ height: 4000 + i, time: '' } as LiveBlock);
  if (i > 1) {
    assert.equal(requests, i, 'blocks cannot poll an unhealthy endpoint indefinitely');
    reconnect.emit();
  }
  await flush();
  assert.equal(requests, i + 1, 'a failed read can retry before two minutes');
}
hide(true);
assert.equal(signal?.aborted, true);
finish(Response.json({ tx_responses: [mine] }));
simulated += 16_000;
await pause();
reconnect.emit();
assert.equal(requests, failures.length + 1);
assert.equal(at(3980), undefined, 'malformed and aborted pages leave no partial facts');
hide(false);
await flush();
assert.equal(requests, failures.length + 2);
stopRetry();
simulated += 16_000;
stopRetry = listenPulse('0-7', observe);
reconnect.emit();
await flush();
assert.equal(requests, failures.length + 2, 'valid empty page earns the success cooldown');
simulated += 120_000;
reconnect.emit();
await flush();
assert.equal(requests, failures.length + 3);
stopRetry();
hide(true); hide(false);
assert.ok(streams.every(b => b.count() === 0));
Date.now = clock;
Reflect.deleteProperty(globalThis, 'document');

// Old caches have no extra fields. Damaged entries cannot smuggle labels,
// paths, addresses or noncanonical numeric values through the new detail.
live.height = 0;
const legacy = { player: '1-1', kind: 'buy', depot: '12-7', height: 6001, at: now };
const duplicate = { id: '1-3', name: 'Astra', guildId: '0-7' };
store.players.set(duplicate.id, duplicate as never);
const invalid = ['1-0', '1-01', '1-18446744073709551616', '1-1/other'];
for (const id of invalid) store.players.set(id, { id, name: 'PRIVATE', guildId: '0-7' } as never);
await cache.set(LCD_URL + '|' + RPC_WS_URL + '|0-7', [
  legacy,
  { ...legacy, info: 'PRIVATE', path: '/PRIVATE', playerName: 'PRIVATE', hull: 10, context: '12-8', height: 6002 },
  { ...legacy, info: [10], height: 6003 },
  { ...legacy, info: '1e1', height: 6004 },
  { ...legacy, kind: 'step', depot: '', info: [1, true, 3], height: 6005 },
  { ...legacy, kind: 'step', depot: '', info: [2, 1, 6, 'PRIVATE'], height: 6006 },
  { ...legacy, kind: 'mine', depot: '', context: '2-1', info: { toString: 'PRIVATE' }, height: 6007 },
  { ...legacy, info: 9, hull: 10, playerName: 'PRIVATE', at: 0, height: 6008 },
  { ...legacy, info: null, height: 6009 },
  { ...legacy, player: duplicate.id, height: 6010 },
  { ...legacy, kind: 'import', guild: '0-7', info: 10, height: 6011 },
  { ...legacy, kind: 'guild', guild: '0-8', height: 6012 },
  ...invalid.map(player => ({ ...legacy, player })),
], hour, 'watch-pulse');
const oldLog = listenPulse('0-7', observe);
await pause();
assert.equal(list.length, 10);
for (const n of [6001, 6002, 6003, 6004]) assert.equal(at(n)?.detail, 'Astra · 12-7');
for (const n of [6005, 6006, 6007]) assert.equal(at(n)?.detail, 'Astra');
assert.equal(at(6002)?.hull, undefined, 'cache cannot inject presentation fields');
assert.equal(at(6002)?.context, '12-7', 'ignore an injected depot');
assert.equal(at(6007)?.context, undefined, 'ignore an injected planet');
assert.equal(at(6008)?.hull, 9);
assert.equal(at(6008)?.playerName, at(6010)?.playerName, 'two contributors can share a nickname');
assert.notEqual(at(6008)?.playerId, at(6010)?.playerId);
assert.ok(!JSON.stringify(list).includes('PRIVATE'));
const receipt = at(6008)?.id, player = store.players.get('1-1')!;
const readCount = requests;
player.name = '  <Vega>\u202e\u0000\u200b🌙\u2028 ';
change.emit({ kind: 'player', id: player.id });
feed.emit({ ...item('fleet', 6009), tone: 'neutral', text: 'Vega bought a Tank at depot 12-7' });
emit(6009, 'EventFleetDepotShipIn', { ...trade, depotId: '12-7' });
await pause();
assert.equal(at(6008)?.playerName, 'Vega🌙');
assert.equal(at(6008)?.detail, 'Vega🌙 · Tank · 12-7');
assert.equal(at(6008)?.id, receipt);
assert.equal(at(6008)?.at, 0);
assert.equal(at(6009)?.hull, undefined, 'a restored conflict remains ambiguous after a typed duplicate');
assert.equal(at(6010)?.playerName, 'Astra');
const unchanged = renders;
for (let n = 0; n < 500; n++) change.emit({ kind: 'player', id: player.id });
await pause();
assert.equal(renders, unchanged, 'an unchanged name and guild need no repaint');
player.name = '<>\u2066\u0000  ';
duplicate.name = '界'.repeat(59) + '🚀' + 'x'.repeat(300);
roster.emit(); // a full refresh can replace several names without a player event
await pause();
assert.equal(at(6008)?.playerName, '1-1', 'empty sanitized name falls back to the stable ID');
assert.equal(at(6010)?.playerName, '界'.repeat(59), 'the name limit cannot leave a lone surrogate');
player.guildId = '0-8';
roster.emit();
await pause();
assert.deepEqual(list.map(e => e.playerId), [duplicate.id], 'a bulk roster change removes departed members');
assert.equal(requests, readCount);
oldLog();
assert.ok(streams.every(b => b.count() === 0));

// The store may still hold a sale's narration, stamped at arrival, after
// another source has filled the Watch window with more recent activity.
// Returning must not promote that copy above the original dated sale.
store.players.set('1-9', { id: '1-9', name: 'Juno', guildId: '0-5' } as never);
const flood = listenPulse('0-5', observe);
const saleTime = now - 8 * 60_000;
const narration: FeedItem = { ...item('fleet', 5010, '1-9', now + 1), tone: 'neutral',
  text: 'Juno sold a ship at depot 12-5' };
store.feed.push(narration);
feed.emit(narration);
const order = { ...trade, playerId: '1-9' };
emit(5009, 'EventFleetDepotShipOut', order, saleTime - 60_000);
emit(5010, 'EventFleetDepotShipOut', order, saleTime);
emit(5011, 'EventFleetDepotShipIn', order, saleTime);
emit(5012, 'EventFleetDepotShipOut', order, 0);
feed.emit({ ...narration, height: 5013, at: now - 60_000 });
for (let i = 0; i < 520; i++) feed.emit(item('explore', 6000 + i, '1-9'));
await pause();
assert.equal(list.length, 512);
assert.equal(at(5010)?.at, saleTime, 'a burst must preserve the latest dated sale');
assert.equal(at(5011)?.hull, 10, 'a different transaction kind has its own sample');
assert.equal(at(5009), undefined, 'only one receipt per kind merits a reserved slot');
assert.equal(at(5012), undefined, 'undated receipts have no reserved slot');
assert.equal(at(5013), undefined, 'untyped narration cannot replace the dated sample');
flood();
store.feed.push(item('explore', 7000, '1-9', now + 2));
const back = listenPulse('0-5', observe);
await pause();
assert.equal(list.length, 512);
assert.equal(list[0].height, 7000);
assert.equal(list[30].height, 6490, 'one new receipt pushes the last row onto page two');
assert.equal(list.filter(e => e.height === 5010).length, 1);
assert.equal(at(5010)?.at, saleTime);
assert.equal(at(5010)?.hull, 10);
assert.equal(at(5010)?.path, '/economy/depot/12-5');
assert.equal(requests, readCount);
back();
assert.ok(streams.every(b => b.count() === 0));

// One public headline may cover multiple planets or attacks. Keep each field
// only if all its known values agree, even across duplicate feeds and reloads.
const watchShots = () => listenPulse('0-8', observe);
const endShots = watchShots();
const a = 'a'.repeat(64), b = 'b'.repeat(64);
const shot = (height: number, planetId?: string, hash?: string) =>
  feed.emit({ ...item('attack', height), planetId, hash });
const repeat = () => {
  for (const h of [8001, 8002, 8003, 8004]) {
    shot(h);
    shot(h, '2-1', a.toUpperCase());
  }
  feed.emit(item('explore', 8005));
};
repeat();
shot(8001, '../jump', 'invalid');
tx.emit({ height: 8002, time: now, hash: b, events: [{ type: 'EventAttack', data: { attackerPlayerId: '1-1' } }] });
shot(8003, '2-2', b);
shot(8004, '2-2', a);
feed.emit({ ...item('explore', 8005), planetId: '2-2' });
repeat();
// Without a shared block, hashes and per-planet sequences remain distinct.
shot(0, '2-1', a);
shot(0, '2-1', b);
const unknownHeight = planet('struct_attack', { attackerPlayerId: '1-1' }, 0);
for (const planetId of ['2-1', '2-2']) events.emit({ ...unknownHeight, planetId });
const checkShots = () => {
  assert.equal(list.length, 9, 'five shared block headlines and four independent source IDs');
  assert.equal(at(8001)?.path, '/combat/' + a.toUpperCase() + '/by/1-1', 'sparse copies preserve a unique replay');
  assert.equal(at(8001)?.subject, '2-1');
  assert.equal(at(8001)?.context, a.toUpperCase());
  assert.equal(at(8002)?.path, '/planet/2-1', 'different hashes, one location');
  assert.equal(at(8003)?.path, '/player/1-1', 'different hashes and locations');
  assert.equal(at(8004)?.path, '/combat/' + a.toUpperCase() + '/by/1-1', 'one transaction but no unique location');
  assert.equal(at(8005)?.path, '/player/1-1', 'two discoveries do not imply a preferred destination');
  for (const h of [8002, 8003, 8004, 8005]) assert.equal(at(h)?.context, undefined, 'ambiguous source ' + h);
  for (const h of [8003, 8004, 8005]) assert.equal(at(h)?.subject, '');
  assert.deepEqual(list.filter(e => !e.height).map(e => e.id).sort(),
    ['2-1.100', '2-2.100', a.toUpperCase(), b.toUpperCase()].map(id => '1-1:attack:' + id));
};
await pause();
checkShots();
endShots();
const returnShots = watchShots();
repeat(); // public duplicates can arrive before the cache resolves
await pause();
checkShots();
const replayRenders = renders;
repeat();
await pause();
checkShots();
assert.equal(renders, replayRenders, 'duplicates cannot reopen a settled conflict or cause a repaint');
returnShots();
assert.equal(requests, readCount);
assert.ok(streams.every(b => b.count() === 0));
console.log('Guild Watch · roster, receipt details, scope, UTC shifts, cache reload, retry limits, visibility and teardown passed');
