/* The live channel: Tendermint's WebSocket on the public testnet. NewBlock is
 * the client's clock; every Tx carries structsd's typed events
 * (structs.structs.Event*) with JSON payloads. No replay: anything missed
 * while disconnected is gone, so the connection state is always surfaced and
 * the stores re-read REST on reconnect. */
import { blockClock, safeEach } from '../core/util';

export const RPC_WS_URL = ((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_RPC_WS_URL) || 'wss://public.testnet.structs.network:26657/websocket';

export type LinkState = 'connecting' | 'live' | 'down';

export interface ChainTxEvent {
  /** Short type, e.g. "EventAttack". */
  type: string;
  /** Parsed JSON payload of the event's container attribute. */
  data: any;
}
export interface LiveTx { height: number; hash: string; events: ChainTxEvent[]; signer?: string; action?: string; time: number }
export interface LiveBlock { height: number; time: string; txCount: number; receivedAt: number }

type Listener<T> = (v: T) => void;
type RawEvent = { type: string; attributes?: { key: string; value: string }[] };

/** A typed event's payload: its single field's value, or an object of its fields when it has several
 * (EventWork's action and job). */
export function eventData(attributes: { key: string; value: string }[] | undefined): any {
  const own = (attributes || []).filter((a) => a.key !== 'msg_index');
  const read = (v: string) => { try { return JSON.parse(v); } catch { return v; } };
  if (!own.length) return null;
  return own.length === 1 ? read(own[0].value) : Object.fromEntries(own.map((a) => [a.key, read(a.value)]));
}

/** Both the LCD and WebSocket return ABCI events. Keep the transaction hash even on
 * failure (the queue uses it to look up the receipt), but don't apply rolled-back changes. */
export function txEvents(result: { code?: number | string; events?: RawEvent[] }): Pick<LiveTx, 'events' | 'signer' | 'action'> {
  const events: ChainTxEvent[] = [];
  if (Number(result.code ?? 0) !== 0) return { events };
  let signer: string | undefined, action: string | undefined;
  for (const e of result.events || []) {
    if (e.type === 'message') {
      for (const a of e.attributes || []) {
        if (a.key === 'sender' && !signer) signer = a.value;
        if (a.key === 'action' && !action) action = a.value;
      }
    } else if (typeof e.type === 'string' && e.type.startsWith('structs.structs.')) {
      events.push({ type: e.type.slice('structs.structs.'.length), data: eventData(e.attributes) });
    }
  }
  return { events, signer, action };
}

class LiveFeed {
  state: LinkState = 'connecting';
  height = 0;
  lastBlockAt = 0;
  /** Running estimate of seconds per block. */
  blockTime = 1.6;
  /** The latest block's own time (ms), and when it arrived here. */
  private stamp = { chain: 0, at: 0 };
  /** The chain's clock now (ms): the last block's time plus what has passed since. Daily steps are
   * due by it, not by this computer's clock. */
  now(): number { return this.stamp.chain ? this.stamp.chain + (Date.now() - this.stamp.at) : Date.now(); }
  private ws: WebSocket | null = null;
  private backoff = 1000;
  private started = false;
  private blockL = new Set<Listener<LiveBlock>>();
  private txL = new Set<Listener<LiveTx>>();
  private stateL = new Set<Listener<LinkState>>();
  private reconnectL = new Set<() => void>();
  private dialledAt = 0;
  private retryTimer = 0;

  start() {
    if (this.started) return;
    this.started = true;
    this.connect();
    // The browser can suspend timers and leave a stale socket open while a phone sleeps.
    // Check on return as well as on the timer. Waking up must not dial a second healthy socket.
    const check = (waking: boolean) => {
      if (this.ws) {
        const age = Date.now() - Math.max(this.lastBlockAt, this.dialledAt);
        if (age < (waking || this.state === 'connecting' ? 15_000 : 45_000)) return;
        this.disconnect();
      }
      if (waking) this.connect();
    };
    window.setInterval(() => check(false), 5000);
    window.addEventListener('online', () => check(true));
    window.addEventListener('pageshow', (e) => { if (e.persisted) check(true); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(true); });
  }

  onBlock(f: Listener<LiveBlock>) { this.blockL.add(f); return () => this.blockL.delete(f); }
  onTx(f: Listener<LiveTx>) { this.txL.add(f); return () => this.txL.delete(f); }
  onState(f: Listener<LinkState>) { this.stateL.add(f); f(this.state); return () => this.stateL.delete(f); }
  /** Fires after a reconnect: time to re-read authoritative state. */
  onReconnect(f: () => void) { this.reconnectL.add(f); return () => this.reconnectL.delete(f); }

  private setState(s: LinkState) {
    if (s === this.state) return;
    this.state = s;
    safeEach(this.stateL, (f) => f(s));
  }

  private connect() {
    if (this.ws) return;
    window.clearTimeout(this.retryTimer);
    this.dialledAt = Date.now();
    this.setState('connecting');
    let ws: WebSocket;
    try { ws = new WebSocket(RPC_WS_URL); } catch { this.retry(); return; }
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      try {
        ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'subscribe', id: 1, params: { query: "tm.event='NewBlock'" } }));
        ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'subscribe', id: 2, params: { query: "tm.event='Tx'" } }));
      } catch { this.disconnect(); }
    };
    ws.onmessage = (m) => { if (this.ws === ws) this.handle(m.data); };
    ws.onerror = () => { /* onclose follows */ };
    ws.onclose = () => { if (this.ws === ws) { this.ws = null; this.retry(); } };
  }

  /** Don't wait for a half-open socket's close handshake before scheduling its replacement. */
  private disconnect() {
    const old = this.ws;
    this.ws = null;
    try { old?.close(); } catch { /* ignore */ }
    this.retry();
  }

  private retry() {
    this.setState('down');
    const wait = this.backoff;
    this.backoff = Math.min(this.backoff * 2, 30000);
    this.retryTimer = window.setTimeout(() => this.connect(), wait);
  }

  private handle(raw: unknown) {
    let msg: any;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (msg?.error) {
      // The node refused (e.g. too many subscribers): say so and try again later.
      console.warn('[live] subscription refused:', msg.error.message || msg.error);
      this.disconnect();
      return;
    }
    const data = msg?.result?.data;
    if (!data) return;
    if (data.type === 'tendermint/event/NewBlock') {
      const header = data.value?.block?.header;
      if (!header) return;
      const height = Number(header.height);
      if (!Number.isSafeInteger(height) || height <= this.height) return;
      const now = Date.now();
      // Only an advancing block proves the subscription is live. A gap can also
      // occur on a socket that never closed: invalidate affected caches first.
      const gap = this.height > 0 && height > this.height + 1;
      if (gap) this.setState('connecting');
      const reconnect = this.height > 0 && this.state !== 'live';
      this.backoff = 1000;
      if (this.lastBlockAt && !reconnect) {
        const dt = (now - this.lastBlockAt) / 1000;
        if (dt > 0.05 && dt < 30) blockClock.seconds = this.blockTime = this.blockTime * 0.95 + dt * 0.05;
      }
      this.height = height;
      this.lastBlockAt = now;
      const t = Date.parse(header.time);
      if (Number.isFinite(t)) this.stamp = { chain: t, at: now };
      this.setState('live');
      if (reconnect) safeEach(this.reconnectL, (f) => f());
      const b: LiveBlock = { height, time: header.time, txCount: (data.value?.block?.data?.txs || []).length, receivedAt: now };
      safeEach(this.blockL, (f) => f(b));
    } else if (data.type === 'tendermint/event/Tx') {
      const tr = data.value?.TxResult;
      if (!tr) return;
      const hashes = msg.result?.events?.['tx.hash'];
      const tx: LiveTx = { height: Number(tr.height), hash: Array.isArray(hashes) ? hashes[0] : '', ...txEvents(tr.result || {}), time: Date.now() };
      safeEach(this.txL, (f) => f(tx));
    }
  }
}

export const live = new LiveFeed();
