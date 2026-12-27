import assert from 'node:assert/strict';
import type { Entry, Notice } from '../src/core/notices';

const prefs = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => prefs.get(key) ?? null,
  setItem: (key: string, value: string) => prefs.set(key, value),
} });
const { NoticeFeed, notices, notify, priority } = await import('../src/core/notices');
const attack: Notice = { source: 'Defense', level: 'urgent', key: 'fire', text: 'Under fire' };
const mention: Notice = { source: 'Comms', level: 'attention', text: 'Guild mention' };
const update: Notice = { source: 'Orders', level: 'update', text: 'Ship built' };
const intel: Notice = { source: 'Intel', level: 'ambient', text: 'Distant battle' };
assert.deepEqual([attack, mention, update, intel].map(priority), [true, true, false, false]);

const events: (Entry | undefined)[] = [];
const stop = notices.subscribe(row => events.push(row));
const first = notify(attack);
assert.equal(events[0], first);
assert.equal(first.unread, true);
notices.markRead([first]);
assert.equal(first.unread, false);
assert.equal(events[1], undefined);
stop();
notices.clear();
assert.equal(events.length, 2);
assert.equal(notices.rows.length, 0);

// A fresh hit replaces the old replay destination without changing a snapshot
// being read. Marking that snapshot read must leave the new hit unread.
const feed = new NoticeFeed();
let opened = 0;
const original = feed.post({ ...attack, action: { label: 'Replay', run: () => { opened = 1; } } }, 0);
feed.post({ ...attack, source: 'System' }, 1);
feed.post({ ...attack, level: 'update' }, 2);
feed.post({ ...attack, key: 'fire-2' }, 3);
const latest = feed.post({ ...attack, text: 'More fire', action: { label: 'Replay', run: () => { opened = 2; } } }, 29999);
assert.deepEqual(feed.rows.map(r => r.count), [2, 1, 1, 1]);
assert.equal(feed.rows[0], latest);
assert.equal(latest.text, 'More fire');
feed.markRead([original]);
assert.equal(latest.unread, true);
assert.equal(opened, 0);
latest.action?.run();
assert.equal(opened, 2);
feed.markRead([latest]);
assert.equal(feed.post(attack, 59998).count, 3, 'grouping follows the latest occurrence');
assert.equal(feed.rows[0].unread, true);
assert.equal(feed.post(attack, 89998).count, 1, 'exactly 30 seconds starts another group');
assert.equal(feed.post(update).count, 1);
assert.equal(feed.post(update).count, 1, 'unkeyed receipts stay distinct');
assert.equal(feed.post({ ...update, text: 'x'.repeat(800) }).text.length, 512);

const burst = new NoticeFeed();
const lost = burst.post(attack);
const review = burst.post(mention);
for (let i = 0; i < 100; i++) burst.post({ ...intel, text: 'Sector ' + i });
assert.equal(burst.rows.length, 10);
assert.equal(burst.rows[7].text, 'Sector 92');
assert.deepEqual(burst.rows.filter(r => r.unread), [review, lost]);
for (let i = 0; i < 100; i++) burst.post(update);
assert.equal(burst.rows.length, 60);
assert.deepEqual(burst.rows.slice(-2), [review, lost]);
assert.ok(burst.rows.every(r => r.unread));
const read = burst.rows[0];
burst.markRead([read]);
burst.post(update);
assert.ok(!burst.rows.includes(read), 'discard a reviewed report before an older unread one');
for (let i = 0; i < 60; i++) burst.post({ ...attack, key: 'receipt-' + i });
assert.equal(burst.rows.length, 60);
assert.ok(burst.rows.every(r => r.level === 'urgent'));
assert.equal(burst.rows.at(-1)?.key, 'receipt-0');
let emitted = 0;
burst.subscribe(() => { emitted++; });
for (const event of [intel, update, mention]) burst.post(event);
assert.equal(emitted, 0, 'no badge updates for discarded lower priority events');
assert.equal(burst.rows.length, 60);

assert.equal(prefs.size, 0);
burst.toggleQuiet();
assert.deepEqual([...prefs], [['structs.notices.quiet', '1']]);
const reload = new NoticeFeed();
assert.equal(reload.quiet, true);
assert.equal(reload.rows.length, 0);
reload.post(attack);
assert.equal(reload.rows[0].unread, true, 'quiet still records threats');
reload.clear();
assert.equal(reload.quiet, true);
reload.toggleQuiet();
assert.equal(new NoticeFeed().quiet, false);
Object.defineProperty(globalThis, 'localStorage', { get() { throw Error('Storage disabled'); } });
const privateTab = new NoticeFeed();
privateTab.toggleQuiet();
assert.equal(privateTab.quiet, true);
assert.equal(new NoticeFeed().quiet, false);
console.log('Notifications · grouping, snapshots, priority, burst limits and private preferences passed');
