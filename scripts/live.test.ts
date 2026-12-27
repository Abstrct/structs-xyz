/* The block subscription on a sleeping phone, with fake time, sockets and browser lifecycle events. */
import assert from 'node:assert/strict';
import { live, type LiveTx } from '../src/chain/live';

const sockets: FakeSocket[] = [];
class FakeSocket {
  sent: string[] = [];
  closed = false;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  constructor() { sockets.push(this); }
  send(data: string) { this.sent.push(data); }
  close() { this.closed = true; }  // We don't get a close event from a half-open connection.
  block(height: number) {
    const header = { height: String(height), time: new Date(Date.now()).toISOString() };
    this.onmessage?.({ data: JSON.stringify({ result: { data: { type: 'tendermint/event/NewBlock', value: { block: { header } } } } }) });
  }
  tx(code: number) {
    const attrs = [{ key: 'action', value: '"start"' }, { key: 'job', value: '{"objectId":"5-1"}' }, { key: 'msg_index', value: '0' }];
    const tx = { height: '12', result: { code, events: [{ type: 'structs.structs.EventWork', attributes: attrs }] } };
    this.onmessage?.({ data: JSON.stringify({ result: { events: { 'tx.hash': ['abc'] }, data: { type: 'tendermint/event/Tx', value: { TxResult: tx } } } }) });
  }
}

let now = Date.UTC(2026, 11, 26);
Date.now = () => now;
let tick: () => void;
let timer = 0;
const retries = new Map<number, () => void>();
const browser = Object.assign(new EventTarget(), {
  setInterval: (fn: () => void) => { tick = fn; },
  setTimeout: (fn: () => void) => { retries.set(++timer, fn); return timer; },
  clearTimeout: (id: number) => { retries.delete(id); },
});
Object.assign(globalThis, { window: browser, document: browser, WebSocket: FakeSocket });
const blocks: number[] = [], refreshes: number[] = [], transactions: LiveTx[] = [];
live.onBlock(b => blocks.push(b.height));
live.onReconnect(() => refreshes.push(live.height));
live.onTx(tx => transactions.push(tx));
live.start();
live.start();
assert.equal(sockets.length, 1);
now += 20_000;
tick!();
assert.ok(sockets[0].closed && live.state === 'down', 'a connection that never opens times out');
assert.equal(retries.size, 1);
browser.dispatchEvent(new Event('online'));
assert.equal(retries.size, 0, 'coming online replaces the scheduled retry');
const socket = sockets[1];
socket.onopen?.();
assert.equal(socket.sent.length, 2);
assert.equal(live.state, 'connecting', 'an open port alone cannot prove the subscriptions work');
socket.block(10);
assert.equal(live.state, 'live');
socket.block(10);
socket.block(9);
socket.block(NaN);
socket.block(11);
assert.deepEqual(blocks, [10, 11], 'each block advances the clock exactly once');
socket.tx(1);
socket.tx(0);
assert.deepEqual(transactions[0].events, [], 'a rolled-back transaction does not change the board');
assert.equal(transactions[0].hash, 'abc', 'the queue can still fetch the failure receipt');
assert.deepEqual(transactions[1].events, [{ type: 'EventWork', data: { action: 'start', job: { objectId: '5-1' } } }]);
browser.dispatchEvent(new Event('visibilitychange'));
assert.equal(sockets.length, 2, 'a quick tab switch leaves a healthy connection alone');
now += 60_000;
browser.dispatchEvent(new Event('visibilitychange'));
assert.ok(socket.closed);
assert.equal(sockets.length, 3, 'a suspended tab wakes immediately');
socket.onclose?.();
socket.block(987);
socket.tx(0);
assert.equal(retries.size, 0);
assert.equal(live.height, 11);
assert.equal(transactions.length, 2, 'retired socket callbacks cannot affect a new subscription');
const resumed = sockets[2];
resumed.onopen?.();
refreshes.length = 0;
resumed.block(50);
resumed.block(51);
resumed.block(53);
assert.deepEqual(refreshes, [50, 53], 'both reconnect and skipped block refresh at the current height');
assert.equal(live.now(), now);
now += 60_000;
tick!();
assert.ok(resumed.closed);
assert.equal(retries.size, 1, 'a silent connection gets one retry even without a close event');
console.log('live ok');
