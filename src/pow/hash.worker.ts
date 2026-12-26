/* One hashing thread. Searches nonces for one challenge at a time and reports its lowest score as
 * soon as it improves, plus a hash count a few times a second. */
import { makeJob, search, setNonce, type HashJob } from './sha';

/** `floor`: the score to beat (16 hex digits), or '' for any. */
type In = { type: 'start'; taskId: string; challenge: string; hi: number; lo: number; floor: string } | { type: 'stop' };

let job: HashJob | null = null;
let taskId = '';
let token = 0;
const out = new Int32Array(8);

const yieldNow = () => new Promise<void>((r) => setTimeout(r, 0));

self.onmessage = (e: MessageEvent<In>) => {
  const m = e.data;
  token++;
  if (m.type === 'stop') { job = null; return; }
  job = makeJob(m.challenge);
  taskId = m.taskId;
  setNonce(job, m.hi, m.lo);
  const best = new Uint32Array([0xffffffff, 0xffffffff]);
  if (m.floor) { best[0] = parseInt(m.floor.slice(0, 8), 16); best[1] = parseInt(m.floor.slice(8), 16); }
  void run(token, best);
};

async function run(my: number, best: Uint32Array) {
  let count = 0;
  let lastReport = performance.now();
  while (my === token && job) {
    const hit = search(job, 40000, best, out);
    if (hit) (self as unknown as Worker).postMessage({ type: 'found', taskId, nonce: hit.nonce, hash: hit.hash });
    count += 40000;
    const now = performance.now();
    if (now - lastReport > 250) {
      (self as unknown as Worker).postMessage({ type: 'progress', taskId, hashes: count, ms: now - lastReport });
      count = 0;
      lastReport = now;
      await yieldNow();
    }
  }
}
