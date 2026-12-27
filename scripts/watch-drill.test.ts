/** Local watch scenarios. Run with node --import tsx scripts/watch-drill.test.ts. */
import assert from 'node:assert/strict';
import { AMBIT_NAME, AMBITS } from '../src/data/catalogue';
import { formatPower } from '../src/core/util';
import { roles } from '../src/game/watch/brief';
import { dailyPatrol, DAY, completePatrol, patrolProgress, PATROL_KEY, readRelay, relayPath, utcDay } from '../src/game/watch/patrol';
import { drillProgress, drills, fitHull } from '../src/game/watch/drill';

const ids = new Set<string>();
for (const [role, deck] of Object.entries(drills)) {
  assert.ok(deck.length >= 3);
  for (const drill of deck) {
    assert.match(drill.id, new RegExp('^watch-drill-' + role + '-[a-z-]+$'));
    assert.ok(!ids.has(drill.id), 'duplicate training ID');
    ids.add(drill.id);
    assert.equal(drill.calls.length, 3);
    assert.equal(drill.calls.filter(c => c.correct).length, 1, drill.title);
    assert.equal(new Set(drill.calls.map(c => c.label)).size, drill.calls.length);
    assert.ok(drill.calls.every(c => c.reason.length && c.reason !== c.label));
    assert.equal(drill.readings.length, 3);
  }
}
assert.ok(drills.scout.every(d => d.readings.every(r => r.before)));
assert.ok(drills.scout.some(d => d.readings.some(r => r.value === 'No read')));
assert.deepEqual(drills.maker.map(d => d.calls.find(c => c.correct)?.typeId), [10, 13, 12]);
assert.equal(drills.captain.at(-1)?.calls.find(c => c.correct)?.label, 'Call off the raid');

// The catalogue is in milliwatts. A valid design needs both a legal slot
// and enough power for each phase. Include a hull with a secondary weapon.
assert.equal(fitHull(10, 'water', ['air'], 80000), null);
assert.equal(fitHull(19, 'land', ['air'], 9999999), null);
assert.equal(fitHull(10, 'land', ['air'], 75000)?.fits, true);
assert.equal(fitHull(10, 'land', ['air'], 74999)?.fits, false);
assert.deepEqual(fitHull(10, 'land', ['air', 'water'], 75000)?.missed, ['water']);
assert.equal(fitHull(11, 'water', ['air', 'water'], 110000)?.fits, true);
assert.equal(fitHull(11, 'water', ['air', 'water'], 105000)?.fits, false);
assert.equal(fitHull(12, 'water', ['air', 'water'], 105000)?.fits, true);

// Read only the drill subset of the service record. No other mission should
// count toward training, and a duplicate cannot inflate the meter.
assert.equal(drillProgress().size, 0);
const marks = [drills.scout[0].id, drills.maker[2].id];
const saved = ['academy', ...marks, marks[0], 'watch-drill-unknown'];
assert.deepEqual([...drillProgress(saved)], marks);
assert.deepEqual(drillProgress([...ids]), ids);
console.log('Guild Watch drills passed', ids.size, 'decisions');

// Exercise a full leap year. Compare the decisions themselves, excluding
// the fiction, date and card ordering so cosmetic changes cannot fake variety.
// A challenge is portable across UTC days. Releasing a new deck or
// changing the generator must preserve the v1 case and its decisions.
const reef = dailyPatrol(Date.UTC(2026, 11, 26));
assert.deepEqual([reef.day, reef.name, reef.debrief.hull.typeId, reef.debrief.layer, reef.debrief.verdict],
  [20813, 'Glass Reef', 13, 'space', 'Below ore goal']);
for (const r of roles) {
  const path = relayPath(r, reef.day);
  assert.equal(path, '/watch/' + r + '/relay1-20813');
  assert.deepEqual(readRelay(path, reef.day), { role: r, day: reef.day });
  assert.deepEqual(readRelay(path, reef.day + 3000), { role: r, day: reef.day });
  assert.equal(readRelay(path, reef.day - 1), undefined);
}
for (const path of ['/watch/other/relay1-20813', '/watch/maker/relay2-20813', '/watch/scout/relay1-18261',
  '/watch/scout/relay1-020813', '/watch/captain/relay1-20813/more', '/watch/captain/relay1-NaN',
  '/watch/scout/relay1-20813#brief=bad', '/watch/maker/relay1-20813?answer=1']) {
  assert.equal(readRelay(path, reef.day), undefined, path);
}
const midnight = Date.UTC(2028, 0, 1);
const latest = new Map<string, number>();
const outcomes = new Set<string>();
const designs = new Set<number>();
const stories = new Set<string>(), crews = new Set<string>(), tasks = new Set<string>();
const ambit = (name: string) => AMBITS.find(a => AMBIT_NAME[a] === name)!;
for (let i = 0; i < 366; i++) {
  const t = midnight + i * DAY;
  const patrol = dailyPatrol(t);
  const { scout, maker, captain, debrief } = patrol;
  assert.equal(patrol.day, utcDay(t - 1) + 1);
  assert.deepEqual(patrol, dailyPatrol(t + DAY - 1));
  assert.notEqual(patrol.name, dailyPatrol(t - 1).name);
  assert.notEqual(scout.title, dailyPatrol(t - 1).scout.title);
  stories.add(patrol.crew + '|' + scout.title);
  crews.add(patrol.crew);
  tasks.add(scout.prompt.split(' and ').at(-1)!);
  for (const role of roles) {
    const d = patrol[role];
    assert.equal(d.calls.length, 3);
    assert.equal(d.calls.filter(c => c.correct).length, 1);
    assert.equal(new Set(d.calls.map(c => c.label)).size, 3);
    assert.ok(d.calls.every(c => c.reason));
    const key = JSON.stringify([role, role === 'captain' ? d.prompt : null, d.readings, d.calls.map(c => c.label).sort()]);
    assert.ok(i - (latest.get(key) ?? -Infinity) >= 28, role + ' repeated within four weeks');
    latest.set(key, i);
  }
  const [from, threats, power] = maker.readings;
  const targets = threats.value.split(' + ').map(ambit);
  assert.equal(AMBIT_NAME[targets[0]], scout.readings[1].value);
  assert.deepEqual(captain.readings.map(r => r.before), scout.readings.map(r => r.value));
  for (const choice of maker.calls) {
    assert.equal(fitHull(choice.typeId!, ambit(from.value), targets, parseInt(power.value) * 1000)?.fits, choice.correct);
  }
  const escort = maker.calls.find(c => c.correct)!;
  designs.add(escort.typeId!);
  assert.ok(captain.prompt.includes(escort.label));
  const [stock, flagship, occupied] = captain.readings.map(r => r.value);
  const [visitors, capacity] = occupied.split(' / ').map(Number);
  const goal = Number(captain.prompt.match(/(\d+)\+ ore/)![1]);
  const expected = Number(stock) < goal ? 'Below ore goal' : visitors >= capacity ? 'Wait for entry'
    : flagship === 'No read' ? 'Rescan flagship'
      : fitHull(escort.typeId!, ambit(from.value), [ambit(flagship)], Infinity)?.fits ? 'Review sortie' : 'Change escort';
  assert.equal(captain.calls.find(c => c.correct)?.label, expected);
  assert.equal(patrol.hold, expected !== 'Review sortie');
  assert.equal(patrol.signal.captain, expected);
  assert.equal(patrol.signal.scout, scout.calls.find(c => c.correct)!.label);
  assert.ok(scout.prompt.includes(patrol.crew + ' needs ' + goal + ' ore'));
  assert.ok(scout.prompt.startsWith(debrief.assignment));
  assert.ok(maker.title.includes(patrol.crew) && captain.title.includes(patrol.crew));
  // The final dispatch must use this day's readings and chosen hull,
  // even on days where the last scan invalidates the original plan.
  const [, position, slots] = scout.readings;
  assert.ok(debrief.scout.includes(position.before! + ' to ' + position.value));
  const free = (s: string) => capacity - parseInt(s);
  if (scout.prompt.includes('ore above our goal')) {
    assert.ok(patrol.signal.scout.endsWith((Number(scout.readings[0].value) - goal) + ' extra ore'));
  }
  if (scout.prompt.includes('whether a slot')) {
    assert.ok(patrol.signal.scout.endsWith(free(slots.value) > free(slots.before!) ? '1 slot opened' : '1 slot closed'));
  }
  assert.ok(debrief.scout.includes(free(slots.before!) + ' → ' + free(slots.value)));
  assert.equal(debrief.layer, targets[0]);
  assert.deepEqual(debrief.hull, escort);
  const peak = fitHull(escort.typeId!, ambit(from.value), targets, Infinity)!.peak;
  assert.equal(patrol.signal.maker, escort.label + ' · ' + formatPower(peak));
  assert.ok(debrief.maker.includes(escort.label) && debrief.maker.includes(threats.value));
  assert.ok(debrief.maker.includes(formatPower(parseInt(power.value) * 1000 - peak)));
  assert.equal(debrief.verdict, expected);
  assert.equal(debrief.captain, captain.calls.find(c => c.correct)?.reason);
  assert.equal(new Set(roles.map(r => debrief[r])).size, 3);
  outcomes.add(expected);
}
assert.equal(outcomes.size, 5);
assert.equal(stories.size, 63);
assert.equal(crews.size, 7);
assert.equal(tasks.size, 5);
assert.ok(designs.size >= 9);

// A tab left open at midnight cannot submit the previous day's answer for
// new credit. Simulate shared storage and a browser that refuses writes.
let savedLedger = '';
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => key === PATROL_KEY ? savedLedger : null,
  setItem: (key: string, value: string) => { assert.equal(key, PATROL_KEY); savedLedger = value; },
} });
let xp = 0;
const gain = (n: number) => { assert.equal(n, 10); xp += n; };
for (let i = 0; i < 366; i++) {
  const now = midnight + i * DAY;
  const day = utcDay(now);
  assert.equal(patrolProgress(now).size, 0);
  assert.equal(await completePatrol('maker', day - 1, gain, () => now), false);
  for (const role of roles) {
    assert.equal(await completePatrol(role, day, gain, () => now), true);
    assert.equal(await completePatrol(role, day, gain, () => now), false);
  }
  assert.deepEqual([...patrolProgress(now + DAY - 1)], roles);
  assert.equal(xp, (i + 1) * 30);
  assert.deepEqual(Object.keys(JSON.parse(savedLedger)), roles);
}
Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { throw Error('Blocked'); } });
const next = midnight + 366 * DAY;
assert.equal(await completePatrol('scout', utcDay(next), gain, () => next), true);
assert.equal(await completePatrol('scout', utcDay(next), gain, () => next), false);
assert.deepEqual([...patrolProgress(next)], ['scout']);
const earned = xp;
for (const role of ['captain', 'maker', 'captain', 'scout', 'maker'] as const) {
  await completePatrol(role, utcDay(next), gain, () => next);
}
assert.equal(patrolProgress(next).size, 3);
assert.equal(xp, earned + 20, 'no new rewards for repeats or the combined debrief');
console.log('Daily patrol passed 366 UTC days,', stories.size, 'crew assignments,', tasks.size, 'scout tasks,', designs.size, 'escort designs and bounded XP');

// Keep the queue in non-browser mode. The UI kit's audio constructor needs
// an event target, but the record projection needs no DOM or stored data.
await import('../src/wallet/queue');
Object.defineProperty(globalThis, 'window', { value: new EventTarget() });
const { stationRecord } = await import('../src/ui/watch/kit');
const { markId } = await import('../src/game/watch/store');
for (const role of roles) {
  const field = [0, 1, 2].map(i => markId(role, i));
  const training = drills[role].map(d => d.id);
  const tasks = [...field, ...training];
  const unrelated = ['academy', 'patrol-' + role, ...roles.filter(r => r !== role)
    .flatMap(r => [markId(r, 0), ...drills[r].map(d => d.id)])];
  for (let mask = 0; mask < 64; mask++) {
    const earned = tasks.filter((_, i) => mask & (1 << i));
    const done = new Set([...earned, ...unrelated, ...earned]);
    for (const local of [false, true]) {
      const result = stationRecord(role, done, local);
      assert.deepEqual(result.ids, tasks);
      assert.equal(result.n, earned.length);
      assert.equal(result.xp, earned.length * 40);
      const order = local ? [...training, ...field] : tasks;
      assert.equal(result.next, order.find(id => !done.has(id)));
      assert.equal(!result.next, mask === 63);
    }
  }
}
console.log('Station records passed all six-task combinations in three roles and both priority orders');
