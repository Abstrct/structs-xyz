/* Device-only practice, with a memory store and a simulated Web Lock. */
import assert from 'node:assert/strict';
globalThis.fetch = async () => { throw Error('Unexpected network request'); };
const { finishRelay, relayKey, relayProgress } = await import('../src/game/watch/relay');
const { PATROL_KEY, utcDay } = await import('../src/game/watch/patrol');
const { roles } = await import('../src/game/watch/brief');
const day = 20000, saved = new Map([[PATROL_KEY, 'untouched']]);
let blocked = false, full = false, writes = 0;
const storage = {
  getItem: (key: string) => saved.get(key) ?? null,
  setItem(key: string, value: string) {
    assert.equal(key, relayKey);
    if (full) throw Error('Quota exceeded');
    writes++;
    saved.set(key, value);
  },
};
Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() {
  if (blocked) throw Error('No storage');
  return storage;
} });
const install = (locks?: object) => Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks } });
install();
assert.equal(relayProgress(day).size, 0);
for (const bad of ['{', 'null', '{}', 'true', 'x'.repeat(4096), JSON.stringify([
  null, 5, [day], [day, 7, 'name'], [day, 0], [day, -1], [day, '1'], [day, true], [day, 8],
  [day, 1.5], [String(day), 1], [day + .5, 2], [utcDay() + 1, 7], [18261, 7],
])]) {
  saved.set(relayKey, bad);
  assert.equal(relayProgress(day).size, 0);
  assert.equal(relayProgress(utcDay() + 1).size, 0);
  assert.equal(relayProgress(18261).size, 0);
}
for (const bad of [0, NaN, 18261, day + .5, utcDay() + 1]) await finishRelay('maker', bad);
await finishRelay('__proto__' as never, day);
assert.equal(writes, 0);
await finishRelay('scout', day);
await finishRelay('scout', day);
assert.deepEqual([...relayProgress(day)], ['scout']);
assert.equal(relayProgress(day - 1).size, 0);
relayProgress(day).clear();
assert.deepEqual([...relayProgress(day)], ['scout']);

// Another tab saves a captain clear before our pending maker gets the lock.
let release!: () => void;
install({ request: (key: string, fn: () => void) => {
  assert.equal(key, relayKey);
  return new Promise<void>(done => { release = () => { fn(); done(); }; });
} });
const pending = finishRelay('maker', day);
assert.deepEqual([...relayProgress(day)], ['scout']);
saved.set(relayKey, JSON.stringify([[day, 5]]));
release();
await pending;
assert.deepEqual([...relayProgress(day)], roles);
install({ request: async () => { throw Error('Lock denied'); } });
for (let i = 1; i <= 31; i++) await finishRelay('maker', day + i);
await finishRelay('scout', day); // Refresh recency, even though solved.
await finishRelay('captain', 18262);
assert.equal(relayProgress(day + 1).size, 0);
assert.deepEqual([...relayProgress(day)], roles);
assert.deepEqual([...relayProgress(18262)], ['captain']);
assert.equal(JSON.parse(saved.get(relayKey)!).length, 32);
assert.match(saved.get(relayKey)!, /^[\[\],0-9]+$/);

// Inaccessible storage and write-only failures both retain local progress.
install();
full = true;
await finishRelay('captain', day - 10);
const otherTab = JSON.parse(saved.get(relayKey)!);
otherTab.shift();
otherTab.push([day - 11, 1]);
saved.set(relayKey, JSON.stringify(otherTab));
full = false;
await finishRelay('maker', day - 10);
assert.deepEqual([...relayProgress(day - 10)], ['maker', 'captain']);
assert.deepEqual([...relayProgress(day - 11)], ['scout'], 'a recovered tab cannot evict a recent external solve');
saved.delete(relayKey);
blocked = true;
await finishRelay('maker', day);
assert.deepEqual([...relayProgress(day)], ['maker']);
blocked = false;
full = true;
saved.set(relayKey, JSON.stringify([[day, 1]]));
await finishRelay('captain', day);
assert.deepEqual([...relayProgress(day)], roles);
full = false;
await finishRelay('scout', day - 1);
assert.deepEqual([...relayProgress(day)], roles);
assert.deepEqual([...saved.keys()], [PATROL_KEY, relayKey]);
assert.equal(saved.get(PATROL_KEY), 'untouched');
console.log('Watch archive · role marks, oldest replay, 32-case bound, locks, corruption and storage recovery passed');
