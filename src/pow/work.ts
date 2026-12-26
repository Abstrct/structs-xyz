/* What a proof must be, as structsd v0.24 decides it (x/structs/types/timed_work.go,
 * production_work.go). Pure; unit-tested against the chain's vectors and real proofs.
 *
 * Every job has a 32-byte challenge. A proof is sha256(challenge ‖ nonce as 8 big-endian bytes);
 * its score is the digest's first 8 bytes as an unsigned number, and it passes when
 * score ≤ limit = ⌊(2^64 − 1) / work⌋. Lower is better, and a proof stays good for as long as the
 * challenge does, so the lowest score found is always worth keeping.
 *
 *   mine, refine   a daily step: fixed work (600 million guesses), due before midnight UTC. Three
 *                  mine steps lift one ore, six refine steps turn one ore into one alpha.
 *   build, raid    timed: nothing passes until the gate opens (31 bits), then the bar falls with
 *                  age until age = range, where 4 bits do.
 *
 * Scores and limits are carried as 16 lowercase hex digits: they compare as text and never pass
 * through a float. */
import { sha256 } from '@noble/hashes/sha2.js';

/** The hardest bar the chain accepts for a timed job; before it opens every proof is refused. */
export const OPENING_BITS = 31;
const U64 = (1n << 64n) - 1n;

export const hex16 = (v: bigint) => v.toString(16).padStart(16, '0');
/** The score a job's work asks for (inclusive); '' while nothing passes. */
export function limitFor(work: bigint): string { return work > 0n ? hex16(U64 / work) : ''; }
/** True when `score` (16 hex digits) clears `limit`. */
export const passes = (score: string, limit: string) => !!score && !!limit && score <= limit;
/** Leading zero bits of a score or limit. */
export function bitsOf(score: string): number {
  if (!score) return 0;
  const v = BigInt('0x' + score);
  return v === 0n ? 64 : 64 - v.toString(2).length;
}

/* ── Timed work: builds and raids ───────────────────────────────────────── */

const memo = new Map<string, number>();
/** Bits asked of a timed job at `height` (types.TimedTarget): 256 − max{k : range^k ≤ age^252},
 * 4 from age = range on, 256 while the job is younger than two blocks. Above OPENING_BITS it's shut. */
export function timedBits(start: number, height: number, range: number): number {
  const age = height - start;
  if (!start || age < 2 || range < 2) return 256;
  if (age >= range) return 4;
  const key = `${age}:${range}`;
  const hit = memo.get(key);
  if (hit !== undefined) return hit;
  const a = BigInt(age) ** 252n, r = BigInt(range);
  let lo = 0, hi = 252;
  while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (r ** BigInt(mid) <= a) lo = mid; else hi = mid; }
  if (memo.size > 4096) memo.clear();
  memo.set(key, 256 - lo);
  return 256 - lo;
}
export const timedWork = (bits: number): bigint => (bits > OPENING_BITS ? 0n : 1n << BigInt(bits));

/** The youngest age at which a timed job asks for `bits` or fewer (types.FirstLegalHeight for 31). */
export function ageFor(range: number, bits: number): number {
  if (range < 2) return Infinity;
  if (bits < 4) return Infinity;
  if (bits >= 256) return 2;
  const want = BigInt(range) ** BigInt(256 - bits);
  let lo = 1, hi = range;
  while (lo + 1 < hi) { const mid = lo + Math.floor((hi - lo) / 2); if (BigInt(mid) ** 252n >= want) hi = mid; else lo = mid; }
  return hi;
}
export const firstLegal = (start: number, range: number) => (start && range >= 2 ? start + ageFor(range, OPENING_BITS) : 0);

/** The range a raid is priced on (types.RaidRange): the first 200 points above the base 25 count
 * at three quarters. Below the base no raid opens. */
export function raidRange(shield: number): number {
  if (shield < 25) return 0;
  const band = Math.min(shield - 25, 200);
  return shield - band + Math.floor((band * 75) / 100);
}

/* ── Challenges ─────────────────────────────────────────────────────────── */

class Bytes {
  private b: number[] = [];
  ascii(s: string) { for (const c of new TextEncoder().encode(s)) this.b.push(c); return this; }
  /** Two-byte length, then the string. */
  lp(s: string) { const e = new TextEncoder().encode(s); this.b.push(e.length >> 8, e.length & 255, ...e); return this; }
  u8(n: number) { this.b.push(n & 255); return this; }
  u64(v: bigint | number | string) { let n = BigInt(v); const o: number[] = []; for (let i = 0; i < 8; i++) { o.unshift(Number(n & 255n)); n >>= 8n; } this.b.push(...o); return this; }
  raw(b: Uint8Array) { this.b.push(...b); return this; }
  sha() { return sha256(Uint8Array.from(this.b)); }
}

export const buildChallenge = (chain: string, owner: string, struct: string, type: number, start: bigint | number | string, header: Uint8Array) =>
  new Bytes().ascii('structs/build/v1').lp(chain).lp(owner).lp(struct).u64(type).u64(start).raw(header).sha();
export const raidChallenge = (chain: string, fleet: string, planet: string, start: bigint | number | string, header: Uint8Array) =>
  new Bytes().ascii('structs/raid/v1').lp(chain).lp(fleet).lp(planet).u64(start).raw(header).sha();
export interface StepJob { kind: 1 | 2; owner: string; planet: string; struct: string; day: string | number; step: number; attempt: string | number; start: string | number; work: string | number; header: Uint8Array }
export const stepChallenge = (chain: string, j: StepJob) =>
  new Bytes().ascii('structs/production/v1').lp(chain).u8(j.kind).lp(j.owner).lp(j.planet).lp(j.struct).u64(j.day).u8(j.step).u64(j.attempt).u64(j.start).u64(j.work).raw(j.header).sha();

/* ── Bytes and proofs ───────────────────────────────────────────────────── */

export const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export const fromHex = (h: string) => Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16));
/** A challenge as the LCD sends it (base64) or the Guild API does (hex), as 64 hex digits; '' if it isn't one. */
export function challengeHex(v: unknown): string {
  const s = String(v ?? '');
  if (/^[0-9a-f]{64}$/.test(s)) return s;
  try { const b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); return b.length === 32 ? toHex(b) : ''; } catch { return ''; }
}

/** The whole proof for one nonce, on the CPU and by a second implementation: what the engines'
 * finds are checked against before they are believed. */
export function proofFor(challenge: string, nonce: bigint | string): string {
  const m = new Uint8Array(40);
  m.set(fromHex(challenge));
  new DataView(m.buffer).setBigUint64(32, BigInt(nonce));
  return toHex(sha256(m));
}
export const scoreOf = (proof: string) => proof.slice(0, 16);

/** Expected seconds to find a score at or under `limit`, at `rate` guesses a second. */
export function etaSeconds(limit: string, rate: number): number {
  if (!limit) return Infinity;
  return 2 ** 64 / (Number(BigInt('0x' + limit)) + 1) / Math.max(1, rate);
}
