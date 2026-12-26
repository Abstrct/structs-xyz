/* The GPU engine: WebGPU SHA-256 proof-of-work, ~100× a CPU thread.
 *
 * The message is one block: the challenge in words 0..7, the nonce in words 8 (high) and 9 (low),
 * then padding. The high word is fixed for an `epoch`, so rounds 0..8 read only constants and the
 * CPU runs them once. Each GPU thread owns a `row` of 256 low words and runs rounds 9..63 on each.
 * An epoch is 2^24 rows = 2^32 nonces.
 *
 * Each dispatch lists the nonces whose first digest word is at or under the one to beat (up to
 * SLOTS of them; more only happens while the bar is still very easy). Every one is re-hashed on
 * the CPU with @noble/hashes before it is believed, and the lowest score is kept; a mismatch
 * switches the engine off. */
import { digest, makeJob, setNonce } from './sha';
import { proofFor, scoreOf } from './work';

/* ── CPU side: precompute and decoding (pure; unit-tested in scripts/gpu.test.ts) ─────── */

export const PER_ROW = 256;
export const ROWS_PER_EPOCH = 2 ** 24;
export const SLOTS = 255;
/** The nonce word the kernel varies; rounds before it are done on the CPU. */
const LOW = 9;
/** The first digest word to beat before a task has any proof: 12 zero bits, so an easy job is met
 * at once and a hard one doesn't drown in hits. */
const EASY = 0x000fffff;

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
const IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

/** SHA-256 rounds [from, to) on state `s` (a..h) with schedule `w`, in place. */
function rounds(s: Uint32Array, w: ArrayLike<number>, from: number, to: number) {
  let a = s[0], b = s[1], c = s[2], d = s[3], e = s[4], f = s[5], g = s[6], h = s[7];
  for (let i = from; i < to; i++) {
    const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
    const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
  }
  s[0] = a; s[1] = b; s[2] = c; s[3] = d; s[4] = e; s[5] = f; s[6] = g; s[7] = h;
}

export interface EpochJob {
  hi: number;          // the nonce's high word
  pre: Uint32Array;    // a..h after rounds 0..8
  w: Uint32Array;      // the block's 16 words (word 9 zero)
}
export function epochJob(challenge: string, hi: number): EpochJob {
  const j = makeJob(challenge);
  setNonce(j, hi, 0);
  const w = Uint32Array.from(j.w, (x) => x >>> 0);
  const pre = new Uint32Array(IV);
  rounds(pre, w, 0, LOW);
  return { hi: hi >>> 0, pre, w };
}
/** The decimal nonce of try `index` in a dispatch that began at `row`. */
export const gpuNonce = (job: EpochJob, row: number, index: number) => ((BigInt(job.hi) << 32n) | BigInt(row * PER_ROW + index)).toString();

/** What the GPU should list for rows [row, row+rows): indexes whose first word is ≤ `beat` (CPU mirror). */
export function kernelRef(challenge: string, hi: number, row: number, rows: number, beat: number): number[] {
  const j = makeJob(challenge), out = new Int32Array(8), hits: number[] = [];
  for (let i = 0; i < rows * PER_ROW; i++) { setNonce(j, hi, row * PER_ROW + i); digest(j, out); if (out[0] >>> 0 <= beat) hits.push(i); }
  return hits;
}
/** The listed indexes of a readback: [count, index…]. */
export const decodeHits = (a: Uint32Array): number[] => Array.from(a.subarray(1, 1 + Math.min(a[0], SLOTS)));

/* ── The shader ───────────────────────────────────────────────────────────────────────── */

const XYZW = 'xyzw';
const u = (n: number) => `0x${(n >>> 0).toString(16)}u`;

export function shaderSource(): string {
  // Schedule words that move with the low nonce word; the rest are per thread.
  const dep = new Array<boolean>(64).fill(false);
  dep[LOW] = true;
  for (let j = 16; j < 64; j++) dep[j] = dep[j - 2] || dep[j - 7] || dep[j - 15] || dep[j - 16];
  const word = (i: number) => (i < 16 ? `let w${i} = P[${2 + (i >> 2)}].${XYZW[i & 3]};` : `let w${i} = g1(w${i - 2}) + w${i - 7} + g0(w${i - 15}) + w${i - 16};`);
  const round = (i: number) => `t1 = h + S1(e) + ch(e, f, g) + ${u(K[i])} + w${i}; t2 = S0(a) + mj(a, b, c); h = g; g = f; f = e; e = d + t1; d = c; c = b; b = a; a = t1 + t2;`;
  const outer: string[] = [], inner: string[] = [`let w${LOW} = low + k;`];
  for (let i = 0; i < 64; i++) if (i !== LOW) (dep[i] ? inner : outer).push(word(i));
  for (let i = LOW; i < 64; i++) inner.push(round(i));
  return /* wgsl */ `
@group(0) @binding(0) var<uniform> P: array<vec4<u32>, 7>;   // pre(2) words(4) ctl(row, rows, beat, -)
@group(0) @binding(1) var<storage, read_write> hits: array<atomic<u32>, ${SLOTS + 1}>;

fn rotr(x: u32, n: u32) -> u32 { return (x >> n) | (x << (32u - n)); }
fn S0(x: u32) -> u32 { return rotr(x, 2u) ^ rotr(x, 13u) ^ rotr(x, 22u); }
fn S1(x: u32) -> u32 { return rotr(x, 6u) ^ rotr(x, 11u) ^ rotr(x, 25u); }
fn g0(x: u32) -> u32 { return rotr(x, 7u) ^ rotr(x, 18u) ^ (x >> 3u); }
fn g1(x: u32) -> u32 { return rotr(x, 17u) ^ rotr(x, 19u) ^ (x >> 10u); }
fn ch(x: u32, y: u32, z: u32) -> u32 { return (x & y) ^ (~x & z); }
fn mj(x: u32, y: u32, z: u32) -> u32 { return (x & y) ^ (x & z) ^ (y & z); }

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let ctl = P[6];
  let t = gid.x;
  if (t >= ctl.y) { return; }
  let low = (ctl.x + t) * ${PER_ROW}u;
  ${outer.join('\n  ')}
  for (var k = 0u; k < ${PER_ROW}u; k++) {
    var a = P[0].x; var b = P[0].y; var c = P[0].z; var d = P[0].w;
    var e = P[1].x; var f = P[1].y; var g = P[1].z; var h = P[1].w;
    var t1: u32; var t2: u32;
    ${inner.join('\n    ')}
    if (a + ${u(IV[0])} <= ctl.z) {
      let i = atomicAdd(&hits[0], 1u);
      if (i < ${SLOTS}u) { atomicStore(&hits[i + 1u], t * ${PER_ROW}u + k); }
    }
  }
}`;
}

/* ── The engine ───────────────────────────────────────────────────────────────────────── */

export interface GpuFound { taskId: string; nonce: string; hash: string }

/** `floor`: the score to beat, 16 hex digits, or '' for none yet. */
interface Task { id: string; challenge: string; job: EpochJob; row: number; floor: string }
interface Slot { uni: GPUBuffer; res: GPUBuffer; read: GPUBuffer; bind: GPUBindGroup }
interface Flight { slot: Slot; task: Task; job: EpochJob; base: number; rows: number; beat: number; done: Promise<Uint32Array> }

const TARGET_MS = 40;
const BYTES = (SLOTS + 1) * 4;
const MIN_ROWS = 16;
const MAX_ROWS = 65_535 * 64;   // the most threads one dispatch may have
// Usage flags (lib.dom has the types but not the GPUBufferUsage constants).
const MAP_READ = 1, COPY_SRC = 4, COPY_DST = 8, UNIFORM = 64, STORAGE = 128, COMPUTE = 4;

export class GpuHasher {
  adapter = '';
  rate = 0;              // hashes / s, smoothed
  task: string | null = null;
  error = '';
  onFound: (f: GpuFound) => void = () => {};
  onProgress: (taskId: string, hashes: number, ms: number) => void = () => {};
  onFail: (why: string) => void = () => {};

  private pipe: Promise<GPUComputePipeline> | null = null;
  private layout: GPUBindGroupLayout;
  private slots: Slot[];
  private cur: Task | null = null;
  private rows = 256;
  private spinning = false;
  private dead = false;
  private acc = { n: 0, t: 0 };

  private constructor(private device: GPUDevice, adapter: string) {
    this.adapter = adapter;
    this.layout = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: COMPUTE, buffer: { type: 'uniform' } },
      { binding: 1, visibility: COMPUTE, buffer: { type: 'storage' } },
    ] });
    this.slots = [0, 1].map(() => {
      const uni = device.createBuffer({ size: 112, usage: UNIFORM | COPY_DST });
      const res = device.createBuffer({ size: BYTES, usage: STORAGE | COPY_SRC | COPY_DST });
      const read = device.createBuffer({ size: BYTES, usage: MAP_READ | COPY_DST });
      const bind = device.createBindGroup({ layout: this.layout, entries: [{ binding: 0, resource: { buffer: uni } }, { binding: 1, resource: { buffer: res } }] });
      return { uni, res, read, bind };
    });
    device.lost.then((info) => { if (!this.dead) this.fail(`device lost: ${info.message || info.reason}`); });
    device.addEventListener('uncapturederror', (e) => this.fail(`webgpu: ${(e as GPUUncapturedErrorEvent).error.message}`));
  }

  /** A hasher on the best GPU, or null where WebGPU isn't there (never throws). A software
   *  fallback adapter (SwiftShader) would only steal cores from the CPU workers, so it's
   *  refused unless `allowFallback` (the browser check page uses it). */
  static async open(opts: { allowFallback?: boolean } = {}): Promise<GpuHasher | null> {
    try {
      const gpu = (typeof navigator !== 'undefined' && navigator.gpu) || null;
      if (!gpu) return null;
      const ad = await gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!ad) return null;
      const fallback = (ad.info as { isFallbackAdapter?: boolean } | undefined)?.isFallbackAdapter || (ad as { isFallbackAdapter?: boolean }).isFallbackAdapter;
      if (fallback && !opts.allowFallback) return null;
      const dev = await ad.requestDevice();
      const i = ad.info;
      const name = [i?.vendor, i?.architecture, i?.device || i?.description].filter(Boolean).join(' ') || 'WebGPU';
      const h = new GpuHasher(dev, name);
      if (!(await h.selfTest())) { h.fail('self-test: GPU hashes disagree with the CPU'); return null; }
      return h.dead ? null : h;
    } catch (e) {
      console.info('[pow] no GPU engine:', (e as Error).message);
      return null;
    }
  }

  /** Grind `challenge` for scores under `floor` (switches immediately). */
  run(taskId: string, challenge: string, floor: string) {
    if (this.dead) return;
    if (this.cur?.id === taskId) { if (floor && (!this.cur.floor || floor < this.cur.floor)) this.cur.floor = floor; return; }
    this.cur = { id: taskId, challenge, job: epochJob(challenge, Math.floor(Math.random() * 2 ** 32)), row: 0, floor };
    this.task = taskId;
    this.acc = { n: 0, t: performance.now() };
    void this.pipeline();
    if (!this.spinning) { this.spinning = true; void this.spin(); }
  }

  stop() { this.cur = null; this.task = null; }

  destroy() {
    this.stop();
    this.dead = true;
    this.device.destroy();
  }

  private pipeline(): Promise<GPUComputePipeline> {
    let p = this.pipe;
    if (!p) {
      p = this.device.createComputePipelineAsync({
        layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.layout] }),
        compute: { module: this.device.createShaderModule({ code: shaderSource() }), entryPoint: 'main' },
      });
      p.catch((e) => this.fail(`shader: ${(e as Error).message}`));
      this.pipe = p;
    }
    return p;
  }

  /* Two dispatches in flight: the GPU never waits on a readback, and a task switch lands
   * within one dispatch (~40 ms). Results for a task that's no longer current are dropped. */
  private async spin() {
    const flights: Flight[] = [];
    let lastDone = 0, measured = false;
    let win = { n: 0, t: 0 };
    try {
      while (!this.dead && (this.cur || flights.length)) {
        while (this.cur && flights.length < 2 && !this.dead) {
          const free = this.slots.find((s) => !flights.some((f) => f.slot === s))!;
          const f = await this.dispatch(free, this.cur);
          if (!f) break;
          if (!flights.length) { lastDone = performance.now(); win = { n: 0, t: lastDone }; }
          flights.push(f);
        }
        const f = flights.shift();
        if (!f) continue;     // the task switched mid-dispatch: go again with the new one
        let a: Uint32Array;
        try { a = await f.done; } catch (e) { this.fail(`readback: ${(e as Error).message}`); break; }
        const now = performance.now();
        const gap = now - lastDone;
        lastDone = now;
        const hashes = f.rows * PER_ROW;
        // Size dispatches to TARGET_MS from throughput over half-second windows (completions
        // can land in the same tick, so single gaps lie); before the first window, ramp up.
        win.n += hashes;
        if (now - win.t >= 500) {
          const perMs = win.n / (now - win.t);
          this.rate = measured ? this.rate * 0.7 + perMs * 300 : perMs * 1000;
          this.rows = Math.round(Math.min(MAX_ROWS, Math.max(MIN_ROWS, (perMs * TARGET_MS) / PER_ROW)));
          win = { n: 0, t: now };
          measured = true;
        } else if (!measured && gap < TARGET_MS / 2) this.rows = Math.min(MAX_ROWS, this.rows * 2);
        if (f.task !== this.cur) continue;
        this.acc.n += hashes;
        if (now - this.acc.t > 250) { this.onProgress(f.task.id, this.acc.n, now - this.acc.t); this.acc = { n: 0, t: now }; }
        this.report(f, decodeHits(a));
      }
    } finally {
      this.spinning = false;   // synchronous with the exit, so run() can never miss a stopped loop
    }
  }

  private async dispatch(slot: Slot, task: Task): Promise<Flight | null> {
    const pipe = await this.pipeline().catch(() => null);
    if (!pipe || this.dead || task !== this.cur) return null;
    const job = task.job, base = task.row;
    const rows = Math.min(this.rows, ROWS_PER_EPOCH - base);
    const beat = task.floor ? parseInt(task.floor.slice(0, 8), 16) : EASY;
    const done = this.launch(slot, pipe, job, base, rows, beat);
    task.row += rows;
    if (task.row >= ROWS_PER_EPOCH) {
      task.job = epochJob(task.challenge, task.job.hi + 1);
      task.row = 0;
    }
    return { slot, task, job, base, rows, beat, done };
  }

  /** One dispatch over rows [base, base+rows) of `job`; resolves to the readback. */
  private launch(slot: Slot, pipe: GPUComputePipeline, job: EpochJob, base: number, rows: number, beat: number): Promise<Uint32Array> {
    const u = new Uint32Array(28);
    u.set(job.pre, 0); u.set(job.w, 8);
    u[24] = base; u[25] = rows; u[26] = beat;
    this.device.queue.writeBuffer(slot.uni, 0, u);
    const enc = this.device.createCommandEncoder();
    enc.clearBuffer(slot.res);
    const pass = enc.beginComputePass();
    pass.setPipeline(pipe);
    pass.setBindGroup(0, slot.bind);
    pass.dispatchWorkgroups(Math.ceil(rows / 64));
    pass.end();
    enc.copyBufferToBuffer(slot.res, 0, slot.read, 0, BYTES);
    this.device.queue.submit([enc.finish()]);
    return slot.read.mapAsync(1).then(() => {
      const a = new Uint32Array(slot.read.getMappedRange()).slice();
      slot.read.unmap();
      return a;
    });
  }

  /** A small dispatch checked against the CPU before the engine is trusted: it must list exactly
   *  the nonces a full CPU search of the same rows does (no thread skipped work or ran past its
   *  bound), and the first of them must hash right by the second implementation too. */
  private async selfTest(): Promise<boolean> {
    const c = '879ca5f58008ccc782e6622f45e9209601d09c65c20319b021a678460c77f005', hi = 77, row = 4242, rows = 40, beat = 0x01ffffff;
    const job = epochJob(c, hi);
    const a = await this.launch(this.slots[0], await this.pipeline(), job, row, rows, beat);
    const got = decodeHits(a).sort((x, y) => x - y), want = kernelRef(c, hi, row, rows, beat);
    return want.length > 0 && a[0] === want.length && got.every((x, i) => x === want[i]) && parseInt(proofFor(c, gpuNonce(job, row, got[0])).slice(0, 8), 16) <= beat;
  }

  /** Re-hash on the CPU before believing anything the GPU says; keep the lowest score. */
  private report(f: Flight, hits: number[]) {
    let best: { nonce: string; hash: string } | null = null;
    for (const i of hits) {
      const nonce = gpuNonce(f.job, f.base, i), hash = proofFor(f.task.challenge, nonce);
      if (i >= f.rows * PER_ROW || parseInt(hash.slice(0, 8), 16) > f.beat) { this.fail(`proof mismatch: nonce ${nonce} gives ${hash}, not under ${f.beat}`); return; }
      if (!best || hash < best.hash) best = { nonce, hash };
    }
    if (!best || (f.task.floor && scoreOf(best.hash) >= f.task.floor)) return;
    f.task.floor = scoreOf(best.hash);
    this.onFound({ taskId: f.task.id, ...best });
  }

  private fail(why: string) {
    if (this.dead) return;
    console.warn('[pow] GPU engine disabled:', why);
    this.error = why;
    this.dead = true;
    this.cur = null; this.task = null; this.rate = 0;
    try { this.device.destroy(); } catch { /* already gone */ }
    this.onFail(why);
  }
}
