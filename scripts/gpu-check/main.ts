/* In-browser check of the WebGPU hasher (not part of the app): `pnpm vite --port 5183`, open
 * /scripts/gpu-check/ in a WebGPU browser. Grinds several challenges, re-hashes every proof with
 * @noble/hashes, solves one whole daily step, switches tasks mid-flight, and reports the hashrate
 * as window.__gpuCheck. */
import { GpuHasher } from '../../src/pow/gpu';
import { bitsOf, limitFor, passes, proofFor, scoreOf } from '../../src/pow/work';

const out = document.getElementById('log')!;
const log = (s: string) => { out.textContent += '\n' + s; console.log(s); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const result: Record<string, unknown> = { done: false, ok: false };
(window as unknown as { __gpuCheck: unknown }).__gpuCheck = result;

const CHALLENGES = ['879ca5f58008ccc782e6622f45e9209601d09c65c20319b021a678460c77f005', 'de356aaeba5a939d6c166370a32bd22d8fe14e87ad821f71e896947eb0f7e2c4', 'f'.repeat(64), '0'.repeat(64)];

async function main() {
  const g = await GpuHasher.open({ allowFallback: true });
  if (!g) { result.error = 'no WebGPU adapter'; log('no WebGPU'); result.done = true; return; }
  log(`adapter: ${g.adapter}; self-test passed`);
  const g2 = await GpuHasher.open();
  result.fallbackRefused = g2 === null;
  g2?.destroy();
  result.adapter = g.adapter;
  const found: { taskId: string; nonce: string; hash: string; ok: boolean }[] = [];
  let hashes = 0;
  g.onFound = (f) => {
    const ok = proofFor(CHALLENGES[+f.taskId], f.nonce) === f.hash;
    found.push({ ...f, ok });
    log(`task ${f.taskId} ${ok ? 'ok ' : 'BAD'} ${bitsOf(scoreOf(f.hash))} bits  nonce ${f.nonce}  ${f.hash}`);
  };
  g.onProgress = (_t, n) => { hashes += n; };
  g.onFail = (why) => { result.fail = why; log('FAIL ' + why); };
  const best = (i: number) => found.filter((f) => f.taskId === String(i)).map((f) => scoreOf(f.hash)).sort()[0] || '';
  const per: Record<string, { ms: number; hashes: number; bits: number }> = {};
  const secs = +(new URLSearchParams(location.search).get('secs') || 3);
  for (let i = 0; i < CHALLENGES.length; i++) {
    hashes = 0;
    const t0 = performance.now();
    g.run(String(i), CHALLENGES[i], '');
    await sleep(secs * 1000);
    const ms = performance.now() - t0;
    per[i] = { ms, hashes, bits: bitsOf(best(i)) };
    log(`task ${i}: ${(hashes / ms / 1000).toFixed(1)} MH/s over ${(ms / 1000).toFixed(1)} s, best ${per[i].bits} bits; engine rate ${(g.rate / 1e6).toFixed(1)} MH/s`);
  }
  // One whole daily step (600 million guesses on average), against the clock.
  const limit = limitFor(600_000_000n), t0 = performance.now();
  g.run('0', CHALLENGES[0], best(0));
  while (!passes(best(0), limit) && performance.now() - t0 < 30_000) await sleep(20);
  result.step = { solved: passes(best(0), limit), ms: performance.now() - t0 };
  log(`daily step: ${passes(best(0), limit) ? 'solved' : 'not solved'} after ${((performance.now() - t0) / 1000).toFixed(1)} s more`);
  // A switch must drop the old task's in-flight results.
  g.run('2', CHALLENGES[2], '');
  await sleep(100);
  g.run('1', CHALLENGES[1], '0'.repeat(16));
  const before = found.length;
  await sleep(500);
  g.stop();
  await sleep(200);
  const leaked = found.slice(before).filter((f) => f.taskId === '2').length;
  Object.assign(result, { per, rate: g.rate, leaked, count: found.length });
  result.ok = !result.fail && found.length > 0 && found.every((f) => f.ok) && Object.values(per).every((p) => p.bits >= 12) && leaked === 0;
  log(`${found.length} proofs, all verified: ${found.every((f) => f.ok)}; leaked after switch: ${leaked}; RESULT ${result.ok ? 'PASS' : 'FAIL'}`);
  result.done = true;
}
main().catch((e) => { result.error = String(e); result.done = true; log('error ' + e); });
