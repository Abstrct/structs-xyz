/* Proof-of-work hashing on the CPU (x/structs/types/production_work.go WorkDigest):
 *   digest = sha256(challenge ‖ nonce), a 32-byte challenge and an 8-byte big-endian nonce.
 * Forty bytes and their padding fit one SHA-256 block, so a try is a single compression: only the
 * two nonce words change. What counts as a win is src/pow/work.ts. Checked against @noble/hashes
 * in the tests. */

const K = new Int32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

const W = new Int32Array(64);

export interface HashJob {
  /** The block's 16 words: challenge (8), nonce (2), padding and length (6). */
  w: Int32Array;
}

/** A job for one challenge (64 hex digits). */
export function makeJob(challenge: string): HashJob {
  const w = new Int32Array(16);
  for (let i = 0; i < 8; i++) w[i] = parseInt(challenge.slice(i * 8, i * 8 + 8), 16) | 0;
  w[10] = 0x80000000 | 0;
  w[15] = 320;
  return { w };
}

/** Point the job at nonce hi·2^32 + lo. */
export function setNonce(job: HashJob, hi: number, lo: number) { job.w[8] = hi | 0; job.w[9] = lo | 0; }
export const nonceOf = (job: HashJob): string => ((BigInt(job.w[8] >>> 0) << 32n) | BigInt(job.w[9] >>> 0)).toString();

/** Hash the job's current nonce into `out` (8 words). */
export function digest(job: HashJob, out: Int32Array) {
  W.set(job.w);
  for (let i = 16; i < 64; i++) {
    const x = W[i - 15], y = W[i - 2];
    const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
    const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
    W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
  }
  let a = IV[0] | 0, b = IV[1] | 0, c = IV[2] | 0, d = IV[3] | 0, e = IV[4] | 0, f = IV[5] | 0, g = IV[6] | 0, h = IV[7] | 0;
  for (let i = 0; i < 64; i++) {
    const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const ch = (e & f) ^ (~e & g);
    const t1 = (h + S1 + ch + K[i] + W[i]) | 0;
    const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const t2 = (S0 + maj) | 0;
    h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
  }
  out[0] = (a + IV[0]) | 0; out[1] = (b + IV[1]) | 0; out[2] = (c + IV[2]) | 0; out[3] = (d + IV[3]) | 0;
  out[4] = (e + IV[4]) | 0; out[5] = (f + IV[5]) | 0; out[6] = (g + IV[6]) | 0; out[7] = (h + IV[7]) | 0;
}

export function digestHex(st: Int32Array): string {
  let s = '';
  for (let i = 0; i < 8; i++) s += (st[i] >>> 0).toString(16).padStart(8, '0');
  return s;
}

/** Try `n` nonces from the job's own, keeping the lowest score. `best` holds the score to beat as
 * two unsigned words and is lowered in place; returns the winning nonce's low word and digest, or
 * null. The job is left at the next untried nonce (the high word moves on when the low one wraps). */
export function search(job: HashJob, n: number, best: Uint32Array, out: Int32Array): { nonce: string; hash: string } | null {
  let found: { nonce: string; hash: string } | null = null;
  const w = job.w;
  for (let i = 0; i < n; i++) {
    digest(job, out);
    const hi = out[0] >>> 0;
    if (hi < best[0] || (hi === best[0] && (out[1] >>> 0) < best[1])) {
      best[0] = hi; best[1] = out[1] >>> 0;
      found = { nonce: nonceOf(job), hash: digestHex(out) };
    }
    w[9] = (w[9] + 1) | 0;
    if (w[9] === 0) w[8] = (w[8] + 1) | 0;
  }
  return found;
}
