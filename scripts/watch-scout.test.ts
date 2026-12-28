/* Browser-independent observation fixtures. All LCD calls terminate here. */
import assert from 'node:assert/strict';
import { live } from '../src/chain/live';
import { changes, observe, parseSighting, pendingMove, REVIEW_WINDOW, reviewCurrent, sightingStatus } from '../src/game/watch/scout';
import { sameScan } from '../src/game/watch/shift';

const planetId = '2-42';
let owner = '1-5', ore = 4, away = true, visitor = '', extra = 0, layer = 'air', guards = 0, cannons = 1;
let fault = '', planetReads = 0, tipReads = 0;
globalThis.fetch = async (request, init) => {
  assert.equal(init?.method ?? 'GET', 'GET');
  const path = new URL(String(request)).pathname;
  if (path.endsWith('/blocks/latest')) {
    tipReads++;
    return Response.json({ block: { header: { height: '380', time: new Date().toISOString() } } });
  }
  if (path === '/structs/planet/' + planetId) {
    if (fault === 'network') throw new TypeError('Offline');
    if (fault === 'missing') return Response.json({}, { status: 404 });
    const changed = ++planetReads === 2;
    return Response.json({
      Planet: { id: planetId, status: fault === 'complete' ? 'complete' : 'active',
        owner: changed && fault === 'owner' ? '1-9' : owner, locationListStart: visitor,
        locationListCount: visitor ? '1' : '0', locationListExtra: String(changed && fault === 'slots' ? extra + 1 : extra) },
      planetAttributes: { planetaryShield: '25', defensiveCannonQuantity: String(cannons) },
    });
  }
  if (path === '/structs/player/' + owner) return Response.json({
    Player: { id: owner, name: 'Vega', guildId: '0-1', fleetId: '9-5', planetId: fault === 'moved' ? '2-78' : planetId },
    gridAttributes: { ore: String(ore), lastAction: '300' },
  });
  if (path === '/structs/fleet/9-5') return Response.json({
    Fleet: { id: '9-5', owner, commandStruct: '5-5', status: away ? 'away' : 'onStation', locationId: away ? '2-72' : planetId },
  });
  if (path === '/structs/struct/5-5') return Response.json({
    Struct: { id: '5-5', owner: fault === 'ship' ? '1-8' : owner, locationId: '9-5', operatingAmbit: layer },
    structAttributes: fault === 'incomplete' ? {} : { health: '6', isOnline: true, isBuilt: true },
    structDefenders: Array.from({ length: guards }, (_, i) => '5-' + (i + 10)),
  });
  throw Error('Unexpected request ' + path);
};

const at = Date.now();
const old = await observe(planetId);
assert.equal(old.height, 380);
assert.equal(tipReads, 1);
assert.ok(old.at >= at && old.at <= Date.now());
assert.equal(sightingStatus(old), 'Flagship away');
assert.equal(old.target.ore, 4);
assert.equal(old.target.firstBlock, 18);
assert.deepEqual(changes(old, { ...old, at: old.at + 1000, height: 381, target: { ...old.target, idle: 200 } }), []);

// Only the acting commander's active fleet moves consume the review slot.
const move = { typeUrl: '/structs.structs.MsgFleetMove' };
const mine = { typeUrl: '/structs.structs.MsgStructOreMinerMine' };
const active = [{ playerId: '1-2', msgs: [move] }, { playerId: '1-3', msgs: [mine] }];
assert.equal(pendingMove(active, '1-3'), false);
assert.equal(pendingMove([{ msgs: [move] }]), false);
active[1].msgs.push(move);
assert.equal(pendingMove(active, '1-3'), true, 'a move inside a batch still counts');
assert.equal(pendingMove([], '1-3'), false);
assert.equal(reviewCurrent({ ...old, height: 0 }, old.at), false, 'unknown height is not a checked scan');
assert.equal(reviewCurrent(old, old.at - 1), false);
assert.equal(reviewCurrent(old, old.at + REVIEW_WINDOW - 1), true);
assert.equal(reviewCurrent(old, old.at + REVIEW_WINDOW), false);
assert.equal(sameScan(undefined, old), false, 'another tab removed the selected pin');
assert.equal(sameScan({ ...old, target: { ...old.target, ore: 10 } }, old), false, 'a changed pin invalidates the pre-modal scan');
assert.equal(sameScan(parseSighting(old)!, old), true, 'report-only journal edits preserve checks');

// The raid we called off. One visiting fleet takes the last slot while the
// defender returns. Ore unchanged must not imply a theft.
live.height = 420;
live.lastBlockAt = Date.now();
away = false;
visitor = '9-8';
const back = await observe(planetId);
assert.equal(back.height, 420);
assert.equal(tipReads, 1, 'fresh feed already supplied a nearby tip');
assert.equal(sightingStatus(back), 'Orbit full');
const diff = changes(old, back);
assert.deepEqual(diff.slice(0, 2), [
  { label: 'Visitor slots', before: '0 of 1', after: '1 of 1 · Full', danger: true },
  { label: 'Flagship', before: 'Away', after: 'Online', danger: true },
]);
assert.equal(diff.some(r => r.label === 'Stored ore'), false);
assert.equal(changes(back, old).find(r => r.label === 'Visitor slots')?.danger, false);
extra = 1;
layer = 'space';
guards = 2;
cannons = 3;
ore = 2;
const next = await observe(planetId);
assert.equal(sightingStatus(next), 'Fleet ahead');
const changed = changes(back, next);
assert.deepEqual(changed.map(c => c.label), ['Visitor slots', 'Stored ore', 'Layer', 'Defence cannons', 'Guard links']);
assert.equal(changed.find(c => c.label === 'Layer')?.after, 'Space');
assert.equal(changed.find(c => c.label === 'Stored ore')?.danger, true);
owner = '1-19';
assert.deepEqual(changes(next, await observe(planetId))[0], { label: 'Owner', before: '1-5', after: '1-19', danger: true });

// A briefing may cross a room boundary. Never import actions, identity claims,
// missed fields, impossible slot counts, malformed ids or unsafe text.
const imported = parseSighting({ ...next, verified: true, target: { ...next.target, action: 'sail', sign: true } });
assert.deepEqual(imported, next);
assert.notEqual(imported!.target, next.target);
assert.deepEqual(parseSighting(JSON.parse(JSON.stringify(old))), old);
assert.ok(parseSighting({ ...old, height: 0 }), 'a planner without a block feed has an unknown height');
for (const bad of [null, [], true, {}, { ...next, at: Date.now() + 86400000 }, { ...next, height: '5' },
  { ...next, at: -5 }, { ...next, target: null }, Object.create(next)]) {
  assert.equal(parseSighting(bad), null);
}
for (const patch of [{ playerId: '1-0' }, { planetId: '2-900/raid' }, { guildId: '1-4' }, { visitor: '' }, { visitors: 3 },
  { capacity: 0 }, { queued: false }, { ore: '2' }, { ore: -1 }, { shield: Infinity }, { idle: 1.25 }, { firstBlock: 0 },
  { defence: 'away' }, { layer: 'other' }, { command: '' }, { hidden: 1 }, { guards: undefined }, { health: Number.MAX_VALUE },
  { name: '<b>spoof</b>' }, { name: '\u202etrap' }, { name: 'x'.repeat(200) }]) {
  assert.equal(parseSighting({ ...next, target: { ...next.target, ...patch } }), null, JSON.stringify(patch));
}
for (const [key, message] of [
  ['missing', /missing/i], ['complete', /no longer active/i], ['network', /connection/i], ['owner', /changed hands/i],
  ['moved', /moved/i], ['slots', /changed/i], ['ship', /defending fleet/i], ['incomplete', /incomplete/i],
] as const) {
  fault = key;
  planetReads = 0;
  await assert.rejects(observe(planetId), message);
}
await assert.rejects(observe('2-18446744073709551616'), /Choose a planet/);
await assert.rejects(observe('2-01'), /Choose a planet/);
// A cached response can still resolve after cancellation. No dependent
// player, fleet, flagship or second planet read may start in that case.
const cancelled = new AbortController();
const read = globalThis.fetch;
let attempts = 0;
fault = '';
globalThis.fetch = async (request, init) => {
  attempts++;
  cancelled.abort();
  assert.ok(init?.signal?.aborted);
  return read(request, init);
};
await assert.rejects(observe(planetId, cancelled.signal), { name: 'AbortError' });
await assert.rejects(observe(planetId, cancelled.signal), { name: 'AbortError' });
assert.equal(attempts, 1);
console.log('Guild Watch scout reports passed · returning flagship, capacity, owner, failed reads and untrusted input');
