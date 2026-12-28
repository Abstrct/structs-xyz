/* The transaction queue. Every write the client makes — a click, a proof-of-work completion,
 * a replicant's standing order, a hand-built message from the Forge — goes through here.
 *
 *   lanes      'immediate' jobs sign as soon as they reach the front; 'action' jobs (struct
 *              actions that spend charge) also wait for the player's battery and for the
 *              previous action of the same player to land, since two in one block would fail.
 *   per block  up to four txs per account per block (a node takes five free txs per address).
 *   sequence   kept locally per account and pipelined; a mismatch re-reads it from the chain
 *              and re-signs.
 *   hashes     computed before broadcast (sha256 of the tx bytes), so a reload mid-flight can
 *              find out whether the tx landed instead of sending it twice.
 *   lifetime   every tx carries timeout_height = tip + 60. The bytes, chain, account number and
 *              expiry are stored before broadcast. A tx not found is "dropped" only once that
 *              height has passed and the account's sequence slot is still unused: then it can
 *              never land, and the move may be signed again. A used slot, or a record without an
 *              expiry, is an unknown outcome: it is never re-sent.
 *   versions   a job prepared for an older chain protocol (PROTO_REF) and never signed is refused,
 *              not signed: v0.22 reads some old shapes differently (spends moved to vaults).
 *   storage    an unreadable saved queue is set aside under QUARANTINE, never silently dropped.
 *   gas        simulated, ×1.6; a simulation that fails for a reason that time fixes (charge,
 *              proof) waits and retries, anything else fails the job with the chain's reason.
 * Jobs persist in localStorage (messages only — never keys). */
import type { OrderReview } from './orderReview';
import { sha256 } from '@noble/hashes/sha2.js';
import { wallet, WalletLockedError } from './wallet';
import { account, broadcast, ChainTxError, stripCosmosTail, chainId, DEFAULT_GAS, FEE_DENOM, GAS_MULTIPLIER, getTx, humanError, signTx, simulate, TX_LIFETIME_BLOCKS, type TxResult } from './tx';
import { msgName, validateMsg, type Msg } from './encode';
import { toB64, toHex } from './keys';
import { PROTO_REF } from './schema.gen';
import { eventData, live } from '../chain/live';
import { lcd } from '../chain/lcd';
import { accountAt } from '../chain/history';
import { safeEach } from '../core/util';
import { leader } from '../core/leader';

export type JobStatus = 'queued' | 'waiting' | 'signing' | 'pending' | 'success' | 'failed' | 'cancelled';
export type Lane = 'immediate' | 'action';

export interface TxJob {
  review?: OrderReview;
  id: string;
  account: number;
  label: string;
  msgs: Msg[];
  memo?: string;
  lane: Lane;
  /** Charge this action spends (blocks since the player's last action). */
  chargeCost?: number;
  playerId?: string;
  /** Who asked: 'you', 'pow', 'forge', 'replicant', 'order:<id>'… */
  source: string;
  status: JobStatus;
  waitReason?: string;
  attempts: number;
  maxAttempts: number;
  hash?: string;
  height?: number;
  gasUsed?: number;
  error?: string;
  code?: number;
  createdAt: number;
  updatedAt: number;
  /** Not before (ms epoch): back-off between attempts. */
  notBefore?: number;
  /** The address the job was queued for; a different key at that index never signs it. */
  signer?: string;
  /** The account sequence this job was last signed at, and when it went pending. */
  signedSeq?: string;
  pendingSince?: number;
  /** Events the chain emitted for this tx, once included (type + JSON payloads). */
  events?: { type: string; data: unknown }[];
  /** The chain protocol the job was prepared for (schema PROTO_REF). */
  proto?: string;
  /** The signed identity, written before broadcast: chain, account number, expiry and the exact bytes. */
  chainId?: string;
  accountNumber?: string;
  timeoutHeight?: string;
  txBytes?: string;
  /** Hashes of earlier signings proven dropped (expired with their sequence slot unused). */
  dropped?: string[];
  /** Failed with an unknown outcome: it may have landed. Never re-sent, not even by Retry. */
  unknown?: boolean;
  /** Not before (ms epoch) for the next inclusion lookup of a pending job (back-off on read failures). */
  checkAfter?: number;
  checkFails?: number;
}

export interface EnqueueOpts {
  review?: OrderReview;
  account?: number; label?: string; lane?: Lane; chargeCost?: number; playerId?: string;
  source?: string; memo?: string; maxAttempts?: number; front?: boolean;
}

type Fn = (jobs: TxJob[]) => void;
type DoneFn = (job: TxJob) => void;

const KEY = 'structs.txq.v1';
const KEEP_DONE = 200;

/** Battery reader: charge available to a player right now, or null when unknown. */
export type ChargeOf = (playerId: string) => number | null;

class TxQueue {
  jobs: TxJob[] = [];
  paused = false;
  private listeners = new Set<Fn>();
  private doneL = new Set<DoneFn>();
  private seq = new Map<number, { accountNumber: bigint; sequence: bigint }>();
  /** A node takes at most 5 free txs per address per block (ante 2041, CheckTx): send up to 4. */
  private sentAt = new Map<number, { height: number; at: number; n: number }>();
  private running = false;
  private kick: (() => void) | null = null;
  chargeOf: ChargeOf = () => null;
  private frozen = false;

  constructor() {
    if (typeof window === 'undefined') return;
    this.load();
    live.onBlock(() => { if (leader.isLeader) void this.checkPending(); this.wake(); });
    live.onTx((tx) => { if (leader.isLeader && tx.hash && this.jobs.some((j) => j.status === 'pending' && j.hash === tx.hash)) void this.checkPending(); });
    // Only an unlocked tab may sign, and only one: the signer role follows the vault.
    const follow = () => { if (wallet.unlocked) leader.want(); else leader.resign(); };
    wallet.onChange(() => { follow(); this.wake(); });
    follow();
    leader.onChange((on) => { if (on) { this.load(); this.drainInbox(); this.emitLocal(); this.wake(); } });
    // Other tabs: the signer's queue changed (mirror it) or someone handed us moves (sign them).
    window.addEventListener('storage', (e) => {
      if (e.key === KEY && !leader.isLeader) this.mirror();
      if (e.key === INBOX && leader.isLeader) { this.drainInbox(); this.wake(); }
    });
    // Blocks drive confirmation; when the live feed is quiet, poll instead.
    setInterval(() => { if (Date.now() - live.lastBlockAt > 15_000 && this.jobs.some((j) => j.status === 'pending')) void this.checkPending(); }, 6000);
    void this.loop();
  }

  onChange(f: Fn) { this.listeners.add(f); f(this.jobs); return () => this.listeners.delete(f); }
  /** Fires once per job when it lands or fails for good. */
  onSettled(f: DoneFn) { this.doneL.add(f); return () => this.doneL.delete(f); }
  private emit() { this.save(); this.emitLocal(); }
  private emitLocal() { safeEach(this.listeners, (f) => f(this.jobs)); }

  /* ── Tabs: one signer, the others hand it their moves ─────────────── */

  /** Apply a change here and, when another tab is the signer, hand it the same change. */
  private op(o: QueueOp) {
    applyOp(this.jobs, o);
    if (leader.isLeader) { this.emit(); this.wake(); return; }
    try {
      const inbox = JSON.parse(localStorage.getItem(INBOX) || '[]') as QueueOp[];
      inbox.push(o);
      localStorage.setItem(INBOX, JSON.stringify(inbox.slice(-200)));
    } catch { /* storage blocked: this tab's view still shows it */ }
    this.emitLocal();
  }

  private drainInbox() {
    let ops: QueueOp[] = [];
    try { ops = JSON.parse(localStorage.getItem(INBOX) || '[]'); localStorage.removeItem(INBOX); } catch { return; }
    if (!ops.length) return;
    for (const o of ops) applyOp(this.jobs, o);
    this.emit();
  }

  /** Follow the signer tab's queue; settle our own promises and toasts as its jobs finish. */
  private mirror() {
    const before = new Map(this.jobs.map((j) => [j.id, j.status]));
    this.load();
    for (const j of this.jobs) {
      const was = before.get(j.id);
      if (was && was !== j.status && ['success', 'failed', 'cancelled'].includes(j.status)) safeEach(this.doneL, (f) => f(j));
    }
    this.emitLocal();
  }

  enqueue(msgs: Msg | Msg[], o: EnqueueOpts = {}): TxJob {
    const list = Array.isArray(msgs) ? msgs : [msgs];
    const idx = o.account ?? wallet.activeIndex;
    const acct = wallet.account(idx);
    // Fill the signer in, so callers can leave `creator` out.
    for (const m of list) if (acct && !m.value.creator) m.value.creator = acct.address;
    const errs = list.flatMap(validateMsg);
    if (errs.length) throw new Error(errs[0]);
    const now = Date.now();
    const job: TxJob = {
      id: now.toString(36) + Math.random().toString(36).slice(2, 7),
      account: idx, label: o.label || list.map((m) => humanMsg(m.typeUrl)).join(' + '),
      msgs: list, memo: o.memo, lane: o.lane ?? 'immediate', chargeCost: o.chargeCost, playerId: o.playerId ?? acct?.playerId,
      ...(o.review ? { review: o.review } : {}),
      source: o.source ?? 'you', status: 'queued', attempts: 0, maxAttempts: o.maxAttempts ?? 4, createdAt: now, updatedAt: now, proto: PROTO_REF,
    };
    job.signer = acct?.address;
    this.op({ op: 'add', job, front: !!o.front });
    return job;
  }

  /** Enqueue and resolve when the tx lands (or reject when it fails). */
  submit(msgs: Msg | Msg[], o: EnqueueOpts = {}): Promise<TxJob> {
    const job = this.enqueue(msgs, o);
    return this.waitFor(job.id);
  }

  waitFor(id: string): Promise<TxJob> {
    return new Promise((resolve, reject) => {
      const check = (j: TxJob) => {
        if (j.id !== id) return false;
        off();
        if (j.status === 'success') resolve(j); else reject(new Error(j.error || j.status));
        return true;
      };
      const off = this.onSettled((j) => { check(j); });
      const now = this.jobs.find((j) => j.id === id);
      if (now && (now.status === 'success' || now.status === 'failed' || now.status === 'cancelled')) check(now);
    });
  }

  cancel(id: string) {
    const j = this.jobs.find((x) => x.id === id);
    if (!j || !['queued', 'waiting'].includes(j.status)) return false;
    this.op({ op: 'cancel', id });
    safeEach(this.doneL, (f) => f(j));
    return true;
  }

  retry(id: string) {
    const j = this.jobs.find((x) => x.id === id);
    if (!j || !this.canRetry(j)) return;
    this.op({ op: 'retry', id });
  }

  /** Failed or cancelled, of known outcome, and prepared for the chain protocol this client speaks. */
  canRetry(j: TxJob) { return ['failed', 'cancelled'].includes(j.status) && !j.unknown && j.proto === PROTO_REF; }

  move(id: string, delta: number) { this.op({ op: 'move', id, delta }); }

  clearDone() { this.op({ op: 'clear' }); }

  /** Which tab signs: this one, another one, or none (every vault locked). */
  get signerHere() { return leader.isLeader; }

  setPaused(p: boolean) { this.paused = p; this.emit(); this.wake(); }

  get active() { return this.jobs.filter((j) => ['queued', 'waiting', 'signing', 'pending'].includes(j.status)); }

  /* ── The pump ─────────────────────────────────────────────────────── */

  private wake() { this.kick?.(); }

  private async loop() {
    if (this.running) return;
    this.running = true;
    for (;;) {
      let worked = false;
      try { worked = await this.step(); } catch (e) { console.error('[txq]', e); }
      if (!worked) await new Promise<void>((r) => { this.kick = r; setTimeout(r, 3000); });
      this.kick = null;
    }
  }

  /** Picks the first job that can go now and sends it. True if it did anything. */
  private async step(): Promise<boolean> {
    // Another tab signs; this one only shows the queue.
    if (!leader.isLeader) return false;
    // Saved records couldn't be set aside: signing now could never be recorded, and a reload would
    // sign the same moves again. Nothing signs until storage is sorted out.
    if (this.frozen) {
      for (const j of this.jobs) if (j.status === 'queued' && j.waitReason !== FROZEN) this.set(j, { status: 'waiting', waitReason: FROZEN });
      return false;
    }
    if (this.paused || !wallet.unlocked) {
      for (const j of this.jobs) if (j.status === 'queued' && !wallet.unlocked) this.set(j, { status: 'waiting', waitReason: 'wallet locked' });
      return false;
    }
    const now = Date.now();
    for (const j of this.jobs) {
      if (j.status !== 'queued' && j.status !== 'waiting') continue;
      if (j.notBefore && j.notBefore > now) continue;
      // Queued for a key that has since left the vault (forgotten, replaced): never sign it with another.
      const acct = wallet.account(j.account);
      if (j.signer && acct && acct.address !== j.signer) { this.fail(j, 'Queued for a key that is no longer this account — not signing it'); continue; }
      // However it got here (an older tab's inbox, a retry), a move prepared for another protocol never signs.
      if (j.proto !== PROTO_REF) { this.fail(j, `Prepared for an older chain version (${j.proto || 'before v0.22'}): not sent. Make the move again.`); continue; }
      const why = this.blockedBy(j);
      if (why) { if (j.waitReason !== why || j.status !== 'waiting') this.set(j, { status: 'waiting', waitReason: why }); continue; }
      await this.send(j);
      return true;
    }
    return false;
  }

  private blockedBy(j: TxJob): string | null {
    if (!wallet.account(j.account)) return 'account not in this wallet';
    // One signer at a time per account: earlier jobs of the same account go first.
    const earlier = this.jobs.slice(0, this.jobs.indexOf(j));
    if (earlier.some((x) => x.account === j.account && x.status === 'signing')) return 'signing';
    const sent = this.sentAt.get(j.account);
    // Without a live height (socket down), wait a little longer than a few blocks take instead.
    if (sent && sent.n >= PER_BLOCK && (live.height ? sent.height >= live.height : Date.now() - sent.at < SLOW_BLOCK_MS)) return 'next block';
    if (j.lane === 'action') {
      if (earlier.some((x) => x.account === j.account && x.lane === 'action' && ['queued', 'waiting', 'signing'].includes(x.status))) return 'behind another action';
      if (this.jobs.some((x) => x !== j && x.account === j.account && x.lane === 'action' && x.status === 'pending')) return 'previous action landing';
      if (j.chargeCost && j.playerId) {
        const c = this.chargeOf(j.playerId);
        if (c != null && c < j.chargeCost) return `charging ${c}/${j.chargeCost}`;
      }
    }
    return null;
  }

  private async send(j: TxJob) {
    this.set(j, { status: 'signing', waitReason: undefined, attempts: j.attempts + 1 });
    let sent = false;
    try {
      const review = j.review ? await import('./orderReview') : null;
      const approved = () => leader.isLeader && !this.paused && wallet.unlocked &&
        (!review || (review.reviewActor(j,wallet.account(j.account),wallet.active,wallet.primary) &&
          Number.isSafeInteger(j.createdAt) && j.createdAt<=Date.now()+1000 && Date.now()-j.createdAt<=120_000));
      const changed = () => new ChainTxError(-5, 'client', 'Order review expired or the situation changed. Review the move again.');
      if (review && !approved()) throw changed();
      const key = wallet.key(j.account);
      const checkKey = () => {
        if (wallet.account(j.account)?.address !== key.address || (j.signer && j.signer !== key.address))
          throw new ChainTxError(-3, 'client', 'The signing key changed before sending: not sent');
      };
      checkKey();
      const cid = await chainId();
      let s = this.seq.get(j.account);
      if (!s) {
        const a = await account(key.address);
        if (!a.exists) throw new ChainTxError(-1, 'client', 'This account has no funds or history on chain yet, so it cannot sign. Join a guild or receive alpha first.');
        s = { accountNumber: a.accountNumber, sequence: a.sequence };
        this.seq.set(j.account, s);
      }
      const fee0 = { amount: [{ denom: FEE_DENOM, amount: '0' }], gas: DEFAULT_GAS };
      let gas = DEFAULT_GAS;
      // The live feed's height only while it is fresh: after a sleep or a blocked socket it lags, and
      // an expiry computed from it would already be past.
      const tip = live.height && Date.now() - live.lastBlockAt < 15_000 ? live.height : (await lcd.latestHeight()).height;
      const timeoutHeight = BigInt(tip + TX_LIFETIME_BLOCKS);
      checkKey();
      if (review && !approved()) throw changed();
      // Proofs are judged at the inclusion height, but simulation runs a block behind and would
      // refuse a proof that is valid next block. Their gas is small and fixed; skip the dry run.
      if (!j.msgs.some((m) => PROOF_MSGS.has(msgName(m.typeUrl)))) try {
        const used = await simulate(signTx(key, j.msgs, { chainId: cid, ...s, timeoutHeight }, fee0, j.memo));
        gas = Math.max(200_000, Math.ceil(used * GAS_MULTIPLIER));
      } catch (e) {
        const msg = (e as Error).message || '';
        const m = /expected (\d+), got (\d+)/.exec(msg);
        if (m) { s.sequence = BigInt(m[1]); throw new RetryNow(); }
        // The ante handler or the message itself refused: the same reason the real tx would fail with.
        throw new ChainTxError(-2, 'simulate', stripCosmosTail(msg.replace(/^.*?message index: \d+: /, '').replace(/: unknown request$/, '')));
      }
      if (review && (!await review.matchesReview(j) || !approved())) throw changed();
      checkKey();
      const bytes = signTx(key, j.msgs, { chainId: cid, ...s, timeoutHeight }, { ...fee0, gas }, j.memo);
      const hash = toHex(sha256(bytes)).toUpperCase();
      // The broadcasting marker. Before it, a refusal leaves the move provably unsent; so check here
      // that the vault still holds this job's key (it may have been forgotten or replaced meanwhile).
      checkKey();
      this.set(j, { hash, signedSeq: s.sequence.toString(), chainId: cid, accountNumber: s.accountNumber.toString(), timeoutHeight: timeoutHeight.toString(), txBytes: toB64(bytes), checkAfter: undefined, checkFails: 0 });
      // The marker must be on disk before the bytes leave, or a reload would sign this move again.
      if (!this.saved && storageWorks()) throw new ChainTxError(-4, 'client', 'Couldn’t save the transaction before sending (storage full?): not sent');
      const prev = this.sentAt.get(j.account);
      const same = prev && (live.height ? prev.height === live.height : Date.now() - prev.at < SLOW_BLOCK_MS);
      this.sentAt.set(j.account, { height: live.height, at: same ? prev!.at : Date.now(), n: same ? prev!.n + 1 : 1 });
      sent = true;
      await broadcast(bytes);
      s.sequence += 1n;
      this.set(j, { status: 'pending', pendingSince: Date.now() });
    } catch (e) {
      if (e instanceof RetryNow) { this.set(j, { status: 'queued', attempts: j.attempts - 1, hash: undefined }); return; }
      if (e instanceof WalletLockedError) { this.set(j, { status: 'waiting', waitReason: 'wallet locked', attempts: j.attempts - 1 }); return; }
      const ce = e instanceof ChainTxError ? e : null;
      if (ce?.expectedSequence != null) {
        const s = this.seq.get(j.account);
        if (s) s.sequence = ce.expectedSequence;
        this.set(j, { status: 'queued', hash: undefined, attempts: j.attempts - 1 });
        return;
      }
      if (ce && ce.code === 19) { this.set(j, { status: 'pending', pendingSince: Date.now() }); return; }   // already in the mempool
      // The broadcast may have reached the node even though we never heard back: never re-sign
      // blind. Treat it as pending; confirmation (or the account's sequence) decides.
      if (!ce && sent && j.hash) { this.seq.delete(j.account); this.set(j, { status: 'pending', pendingSince: Date.now() }); return; }
      const msg = ce ? ce.message : (e as Error).message || String(e);
      const proof = j.msgs.some((m) => PROOF_MSGS.has(msgName(m.typeUrl)));
      const transient = !ce || isTransient(ce.log || msg, ce.code, proof);
      // A failed simulation leaves the sequence alone; a network failure might not have.
      if (!ce) this.seq.delete(j.account);
      if (transient && j.attempts < j.maxAttempts) {
        this.set(j, { status: 'waiting', waitReason: msg, hash: undefined, notBefore: Date.now() + backoff(j.attempts) });
      } else {
        this.fail(j, msg, ce?.code);
      }
    }
  }

  private fail(j: TxJob, error: string, code?: number, unknown = false) {
    this.set(j, { status: 'failed', error, code, ...(unknown ? { unknown: true } : {}) });
    safeEach(this.doneL, (f) => f(j));
  }

  private checking = false;
  private async checkPending() {
    if (this.checking) return;
    this.checking = true;
    try {
      for (const j of this.jobs.filter((x) => x.status === 'pending' && x.hash)) {
        if (j.checkAfter && j.checkAfter > Date.now()) continue;
        let r: TxResult | null = null;
        try { r = await getTx(j.hash!); } catch { this.later(j); continue; }
        if (!r) { await this.notFound(j); continue; }
        const events = r.events.filter((e) => e.type.startsWith('structs.structs.')).map((e) => {
          return { type: e.type.slice('structs.structs.'.length), data: eventData(e.attributes) };
        });
        if (r.code === 0) {
          this.set(j, { status: 'success', height: r.height, gasUsed: r.gasUsed, events });
          safeEach(this.doneL, (f) => f(j));
        } else {
          this.set(j, { height: r.height, gasUsed: r.gasUsed });
          const msg = humanError(r.code, '', r.log);
          if (isTransient(r.log, r.code, j.msgs.some((m) => PROOF_MSGS.has(msgName(m.typeUrl)))) && j.attempts < j.maxAttempts) this.set(j, { status: 'waiting', waitReason: msg, hash: undefined, notBefore: Date.now() + backoff(j.attempts) });
          else this.fail(j, msg, r.code);
        }
      }
    } finally {
      this.checking = false;
      this.wake();
    }
  }

  /** A pending tx the chain doesn't know. Before its expiry it can still land: wait. After it, read
   * the account: an unused sequence slot proves it never landed (and now never can); a used one
   * means something signed at that number landed, perhaps this very move: unknown, never re-sent. */
  private async notFound(j: TxJob) {
    const addr = j.signer || wallet.account(j.account)?.address;
    if (!j.timeoutHeight || j.signedSeq == null || !j.accountNumber) {
      // Signed by an older client, without an expiry: nothing proves it can't still land.
      if (Date.now() - (j.pendingSince ?? j.updatedAt) > 90_000) this.fail(j, 'Not found, and it was signed without an expiry: its outcome stays unknown, so it is not re-sent', undefined, true);
      return;
    }
    if (!addr) { this.fail(j, 'Its signing key left this vault: outcome unknown, not re-sending', undefined, true); return; }
    const tip = await lcd.latestHeight().then((t) => t.height, () => 0);
    if (!tip) { this.later(j); return; }
    // The account as committed at the first height after expiry: pinned, so a lagging node can't
    // answer with older state (it refuses a height it hasn't reached).
    const after = Number(j.timeoutHeight) + 1;
    if (tip <= after) return;
    const a = await accountAt(addr, after).catch(() => undefined);
    if (a === null) { this.fail(j, 'Not found, and its account type can’t be read at a height: outcome unknown, not re-sending', undefined, true); return; }
    if (!a) { this.later(j); return; }
    // One more lookup after the expiry: a lagging node may only now have it.
    const again = await getTx(j.hash!).catch(() => undefined);
    if (again === undefined) { this.later(j); return; }
    if (again) return;   // it landed after all: the next pass records it
    this.seq.delete(j.account);
    if (a.accountNumber.toString() !== j.accountNumber) { this.fail(j, 'Its account changed on chain since it was signed: outcome unknown, not re-sending', undefined, true); return; }
    if (a.sequence > BigInt(j.signedSeq)) { this.fail(j, 'Not found, but its slot in the account sequence was used: it may have landed. Not re-sending', undefined, true); return; }
    const dropped = [...(j.dropped || []), j.hash!];
    const clear = { hash: undefined, signedSeq: undefined, txBytes: undefined, timeoutHeight: undefined, dropped, checkAfter: undefined, checkFails: 0 };
    if (j.attempts < j.maxAttempts) this.set(j, { status: 'queued', ...clear });
    else { this.set(j, clear); this.fail(j, 'Expired without landing: not sent'); }
  }

  /** Back off a lookup that couldn't be read: 10 blocks, doubling to 600 (active sends keep priority). */
  private later(j: TxJob) {
    const n = (j.checkFails ?? 0) + 1;
    j.checkFails = n;
    j.checkAfter = Date.now() + Math.min(600, 10 * 2 ** Math.min(6, n - 1)) * live.blockTime * 1000;
  }

  private set(j: TxJob, patch: Partial<TxJob>) {
    Object.assign(j, patch, { updatedAt: Date.now() });
    this.emit();
  }

  /** Whether the last save reached storage. */
  private saved = true;
  private save() {
    // Only the signer writes the shared queue; other tabs hand it changes through the inbox.
    if (!leader.isLeader && leader.supported) return;
    // Unreadable records couldn't be set aside: never write over them.
    if (this.frozen) { this.saved = false; return; }
    this.saved = false;
    try {
      const done = this.jobs.filter((j) => ['success', 'failed', 'cancelled'].includes(j.status));
      const keep = new Set(done.slice(-KEEP_DONE));
      this.jobs = this.jobs.filter((j) => !['success', 'failed', 'cancelled'].includes(j.status) || keep.has(j));
      localStorage.setItem(KEY, JSON.stringify(this.jobs));
      this.saved = true;
    } catch { /* storage full or blocked: the queue still works this session */ }
  }

  private load() {
    let text: string | null = null;
    try { text = localStorage.getItem(KEY); } catch { this.jobs = []; return; }
    let raw: unknown;
    try { raw = JSON.parse(text || '[]'); } catch { raw = null; }
    if (!Array.isArray(raw)) { if (!quarantine(text || '')) this.frozen = true; this.jobs = []; return; }
    const jobs = raw.filter(isJob), bad = raw.filter((j) => !isJob(j));
    // Records this client can't read are kept aside unchanged: they may be sends of unknown outcome.
    if (bad.length && !quarantine(JSON.stringify(bad))) this.frozen = true;
    for (const j of jobs) {
      // A tab closed mid-sign: if the hash was computed it may have landed — check it; else re-queue.
      if (j.status === 'signing') { j.status = j.hash ? 'pending' : 'queued'; j.updatedAt = Date.now(); }
      if (j.status === 'pending') j.pendingSince = Date.now();
      // Prepared for an older protocol and never signed: refused, never signed as it stands.
      if ((j.status === 'queued' || j.status === 'waiting') && !j.hash && j.proto !== PROTO_REF) {
        Object.assign(j, { status: 'failed', error: `Prepared for an older chain version (${j.proto || 'before v0.22'}): not sent. Make the move again.`, updatedAt: Date.now() });
      }
    }
    this.jobs = jobs;
  }
}

class RetryNow extends Error {}

const INBOX = 'structs.txq.inbox';
const FROZEN = 'saved queue unreadable: signing paused';

/** Whether this browser keeps the queue at all (private modes may refuse every write: then a reload
 * starts empty and can't sign anything twice). */
let works: boolean | null = null;
function storageWorks(): boolean {
  if (works == null) try { localStorage.setItem('structs.txq.probe', '1'); localStorage.removeItem('structs.txq.probe'); works = true; } catch { works = false; }
  return works;
}
/** Saved queue records this client couldn't read, kept as found (never cleared, not even by logout). */
export const QUARANTINE = 'structs.txq.quarantine.v1';

function isJob(j: unknown): j is TxJob {
  const x = j as TxJob | null;
  return !!x && typeof x === 'object' && typeof x.id === 'string' && typeof x.account === 'number' && Array.isArray(x.msgs) && typeof x.status === 'string';
}

/** Copy unreadable records aside; true once the copy is verified (only then may the queue be rewritten). */
function quarantine(text: string): boolean {
  if (!text) return true;
  try {
    let kept: { at: number; text: string }[] = [];
    try { kept = JSON.parse(localStorage.getItem(QUARANTINE) || '[]'); } catch { /* the quarantine itself is unreadable: never overwrite it */ return false; }
    if (!kept.some((k) => k.text === text)) {
      kept.push({ at: Date.now(), text });
      localStorage.setItem(QUARANTINE, JSON.stringify(kept));
    }
    const ok = (JSON.parse(localStorage.getItem(QUARANTINE) || '[]') as { text: string }[]).some((k) => k.text === text);
    if (ok) console.warn('[txq] set aside unreadable queue records under', QUARANTINE);
    return ok;
  } catch { return false; }
}
type QueueOp = { op: 'add'; job: TxJob; front: boolean } | { op: 'cancel'; id: string } | { op: 'retry'; id: string } | { op: 'move'; id: string; delta: number } | { op: 'clear' };

/** The queue's changes as data, so a tab that doesn't sign can hand them to the one that does. */
function applyOp(jobs: TxJob[], o: QueueOp) {
  const now = Date.now();
  if (o.op === 'add') { if (!jobs.some((j) => j.id === o.job.id)) { if (o.front) jobs.unshift(o.job); else jobs.push(o.job); } return; }
  if (o.op === 'clear') { const keep = jobs.filter((j) => !['success', 'failed', 'cancelled'].includes(j.status)); jobs.splice(0, jobs.length, ...keep); return; }
  const i = jobs.findIndex((j) => j.id === o.id);
  if (i < 0) return;
  const j = jobs[i];
  if (o.op === 'cancel' && ['queued', 'waiting'].includes(j.status)) Object.assign(j, { status: 'cancelled', error: 'Cancelled', updatedAt: now });
  if (o.op === 'retry' && ['failed', 'cancelled'].includes(j.status) && !j.unknown && j.proto === PROTO_REF) Object.assign(j, { status: 'queued', attempts: 0, error: undefined, code: undefined, hash: undefined, notBefore: undefined, signedSeq: undefined, updatedAt: now });
  if (o.op === 'move') { const k = i + o.delta; if (k >= 0 && k < jobs.length) [jobs[i], jobs[k]] = [jobs[k], jobs[i]]; }
}

const PER_BLOCK = 4;
/** Longer than a block takes when it's slow (they average about 1.6 s). */
const SLOW_BLOCK_MS = 7000;

/** Messages judged on proof-of-work (ante ProofMessages). */
const PROOF_MSGS = new Set(['MsgStructBuildComplete', 'MsgStructOreMinerComplete', 'MsgStructOreRefineryComplete', 'MsgPlanetRaidComplete']);

const backoff = (attempt: number) => Math.min(60_000, 4000 * 2 ** Math.max(0, attempt - 1));

/** Reasons that time (a block, a recharge) can fix. The structs ante handler's per-block
 * limits (one charge action, one proof per object, five txs per address) clear next block. */
function isTransient(log: string, code?: number, proof = false): boolean {
  if (code != null && [2021, 2022, 2031, 2033, 2040, 2041, 2043].includes(code)) return true;
  // A proof refused for work is usually a block early; the proof engine re-checks the clock.
  if (/work failure/i.test(log)) return proof;
  return /insufficient charge|charge|timed out|timeout|ECONN|fetch|network|503|502|429|mempool is full|sequence|took too long|this block/i.test(log);
}

/** "/structs.structs.MsgStructBuildInitiate" → "Struct build initiate" */
export function humanMsg(typeUrl: string): string {
  const n = msgName(typeUrl).replace(/^Msg/, '');
  return n.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^(.)/, (c) => c.toUpperCase()).replace(/ ([A-Z])/g, (_, c: string) => ' ' + c.toLowerCase());
}

export const txq = new TxQueue();
