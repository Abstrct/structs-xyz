import assert from 'node:assert/strict';
import { briefing, observedCrew, related, type Observation } from '../src/game/watch/crew';
import { visitId } from '../src/game/watch/visits';
import { trialFor, watchTrialFor } from '../src/sim/trials';

const now = Date.UTC(2026, 11, 26, 22);
function row(playerId: string | undefined, role: Observation['role'], age: number, hull?: number): Observation {
  const id = [playerId, role, age].join('.');
  return { id, token: id, playerId, playerName: 'Juno', role, at: now - age, height: 100 - age,
    title: role, detail: '', hull };
}

// The latest scout also has the only manufacturing event. A greedy pick
// here leaves a specialist out even though all three can be represented.
const scout = row('1-1', 'scout', 1), maker = row('1-1', 'maker', 8, 10);
const other = row('1-2', 'scout', 2), captain = row('1-3', 'captain', 5);
const crew = observedCrew([scout, other, captain, maker, row('1-4', 'scout', 10)], now);
assert.deepEqual([...crew.faces.values()], [other, maker, captain]);
assert.equal(crew.members.size, 4);
assert.deepEqual(crew.members.get('1-1')!.signals, [scout, maker]);
assert.equal(crew.members.get('1-1')!.design, maker);
const solo = observedCrew([scout, row('1-1', 'captain', 2), row('1-1', 'maker', 3), maker,
  row('1-1', 'maker', 9, 11)], now);
assert.deepEqual([...solo.faces.values()], [scout]);
assert.equal(solo.members.get('1-1')!.signals.length, 3);
assert.equal(solo.members.get('1-1')!.design, maker);
assert.equal(solo.members.get('1-1')!.rows.length, 5);
assert.equal(observedCrew(Array.from({ length: 12 }, (_, i) => row('1-' + (i + 1), 'maker', i)), now).faces.size, 3);

const future = row('1-18446744073709551615', 'maker', -42, 9);
const unknown = row('1-5', 'captain', now);
const pending = observedCrew([future, unknown, row('1-18446744073709551616', 'scout', 1),
  row('1-0', 'scout', 2), row('1-04', 'maker', 3), row(undefined, 'guild', 4)], now);
assert.equal(pending.next, now + 42);
assert.equal(pending.members.size, 2);
assert.equal(pending.faces.size, 0);
for (const m of pending.members.values()) {
  assert.equal(m.signals.length, 0);
  assert.equal(m.design, undefined);
  assert.equal(m.rows.length, 1);
}
assert.equal(observedCrew([future, unknown], pending.next).faces.get(future.playerId!), future);

// A solo pilot can cover all three stations. Read status is by token, never by name or role.
const captainSolo = row('1-1', 'captain', 3);
const seen = new Set([scout.token, maker.token]);
assert.deepEqual(briefing([captainSolo, maker, scout], seen, now), [scout, maker, captainSolo]);
assert.deepEqual(briefing([captainSolo, maker, scout, other], seen, now), [other, maker, captainSolo]);
assert.deepEqual(briefing([other, scout], new Set(), now), [scout]);
const laterBlock = { ...other, at: scout.at, height: scout.height + 1 };
assert.deepEqual(briefing([scout, laterBlock], new Set(), now), [laterBlock]);
assert.deepEqual(briefing([row(undefined, 'guild', 1, 9), row(undefined, 'guild', 2)], seen, now), []);
assert.deepEqual(briefing([row(undefined, 'scout', 0), row('1-00', 'maker', 1),
  row('1-18446744073709551616', 'captain', 0), row('1-1', 'guild', 0)], seen, now), []);

// The chart begins at 01:00 yesterday through the last millisecond of today's midnight hour.
const until = Date.UTC(2026, 11, 27, 0, 59, 59, 999);
const first = { ...maker, at: Date.UTC(2026, 11, 26, 1) };
const last = { ...scout, at: until };
const invalid = [0, -1, NaN, Infinity, until - 0.5, first.at - 1].map(at => ({ ...captain, at }));
assert.deepEqual(briefing([...invalid, first, last], seen, until), [last, first]);
assert.deepEqual(briefing([first, last], seen, until + 1), [last]);
assert.deepEqual(briefing([first, last], seen, until - 1), [first]);
assert.deepEqual(briefing([future, unknown], seen, now), []);
assert.deepEqual(briefing([future, unknown], seen, future.at), [future]);

// Two quieter stations survive beyond the visible page and a 510-receipt industry surge.
const surge = Array.from({ length: 510 }, (_, i) => ({ ...maker, id: String(i), token: visitId(String(i)), at: now - i }));
const tail = [{ ...scout, at: now - 3600000 }, { ...captain, at: now - 7200000 }];
const events = [...surge, ...tail], everyThird = new Set(surge.filter((_, i) => !(i % 3)).map(e => e.token));
Object.freeze(events);
for (const e of events) Object.freeze(e);
assert.deepEqual(briefing(events, everyThird, now), [tail[0], surge[1], tail[1]]);
assert.equal(everyThird.size, 170);
assert.deepEqual(briefing(events, new Set(events.map(e => e.token)), now), [tail[0], surge[0], tail[1]]);
assert.deepEqual(briefing([], seen, now), []);

// Shared context is supplied by Pulse. A matching path alone can point to
// today's home, and a shared nickname can belong to a different pilot.
const atSite = (e: Observation, context = '2-42') => ({ ...e, context, path: '/planet/2-42' });
const firstScout = atSite(scout), firstRaid = atSite(captain);
const soleBuilder = atSite(row('1-3', 'maker', 7));
const secondRaid = atSite(row('1-4', 'captain', 6));
const priorRaid = atSite(row('1-3', 'captain', 9));
const site = [firstScout, atSite(other), firstRaid, secondRaid, soleBuilder, priorRaid];
assert.deepEqual(related(site, firstScout, now), [secondRaid, soleBuilder]);
assert.deepEqual(related(site, firstScout, now, priorRaid.token), [priorRaid, atSite(other)]);
assert.deepEqual(related(site, firstScout, now, 'removed'), [secondRaid, soleBuilder]);
assert.deepEqual(related(site, soleBuilder, now, secondRaid.token), [secondRaid, firstScout]);
assert.deepEqual(related([priorRaid, soleBuilder], firstRaid, now), []);
assert.deepEqual(related([atSite(future), atSite(unknown), atSite(row('1-4', 'maker', 86400000)),
  atSite(row('1-9', 'guild', 4)), atSite(row('1-0', 'captain', 5)), atSite(other,'2-43'),
  atSite(captain,'12-42'), { ...other, path: firstScout.path }], firstScout, now), []);
assert.deepEqual(related(site, atSite(unknown), now), []);
assert.deepEqual(related(site, { ...scout, path: firstScout.path }, now), []);
assert.deepEqual(related([atSite(maker, '12-5')], atSite(other, '12-5'), now), [atSite(maker, '12-5')]);
assert.deepEqual(related(site, firstScout, now + 86400000), []);
assert.deepEqual(related([...surge.map(e => atSite(e)), firstRaid, secondRaid], firstScout, now), [firstRaid, secondRaid]);

for (let hull = 2; hull <= 13; hull++) {
  const layer = trialFor(hull).units[3].ambit;
  assert.equal(watchTrialFor(hull, layer).units[1].type, hull);
}
console.log('Crew highlights · distinct contributors, three stations, 512-receipt briefing, UTC boundaries and escort trial links passed.');
