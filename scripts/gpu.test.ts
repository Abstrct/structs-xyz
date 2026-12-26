/* GPU engine checks that run without a GPU: the CPU precompute plus the shader's rounds (run here
 * from its own generated text) equal SHA-256 of challenge ‖ nonce, nonces decode exactly, and
 * readbacks decode. The shader itself is verified in a real browser by scripts/gpu-check/. */
import { decodeHits, epochJob, gpuNonce, kernelRef, shaderSource, PER_ROW, ROWS_PER_EPOCH, SLOTS } from '../src/pow/gpu';
import { proofFor } from '../src/pow/work';

let fails = 0;
const ok = (c: unknown, m: string) => { if (!c) { fails++; console.error('FAIL', m); } else console.log('ok  ', m); };
const C = '879ca5f58008ccc782e6622f45e9209601d09c65c20319b021a678460c77f005';

/** The generated WGSL body as JavaScript: same words, same rounds, 32-bit arithmetic. */
const src = shaderSource();
const js = (() => {
  const body = src.slice(src.indexOf('let low ='), src.indexOf('if (a + '));
  const text = body.replace(/for \(var k = 0u; k < \d+u; k\+\+\) \{/, '').replace(/: u32/g, '').replace(/\bvar /g, 'let ')
    .replace(/(0x[0-9a-f]+|\d+)u\b/g, '$1').replace(/([;{]\s*)((?:let )?\w+) = ([^;]+);/g, (_m, a, l, r) => `${a}${l} = (${r}) | 0;`);
  return new Function('P', 'ctl', 't', 'k', `const rotr=(x,n)=>(x>>>n)|(x<<(32-n)),S0=x=>rotr(x,2)^rotr(x,13)^rotr(x,22),S1=x=>rotr(x,6)^rotr(x,11)^rotr(x,25),g0=x=>rotr(x,7)^rotr(x,18)^(x>>>3),g1=x=>rotr(x,17)^rotr(x,19)^(x>>>10),ch=(x,y,z)=>(x&y)^(~x&z),mj=(x,y,z)=>(x&y)^(x&z)^(y&z);\n;${text}\nreturn (a + 0x6a09e667) >>> 0;`) as (P: { x: number; y: number; z: number; w: number }[], ctl: { x: number }, t: number, k: number) => number;
})();
const kernel = (hi: number, row: number, t: number, k: number) => {
  const j = epochJob(C, hi), u = [...j.pre, ...j.w];
  const P = Array.from({ length: 6 }, (_, i) => ({ x: u[i * 4], y: u[i * 4 + 1], z: u[i * 4 + 2], w: u[i * 4 + 3] }));
  return js(P, { x: row }, t, k);
};
let same = true;
for (const [hi, row, t, k] of [[0, 0, 0, 0], [77, 4242, 3, 9], [0xffffffff, ROWS_PER_EPOCH - 1, 0, PER_ROW - 1], [123, 1_000_000, 77, 200]]) {
  const h0 = parseInt(proofFor(C, gpuNonce(epochJob(C, hi), row, t * PER_ROW + k)).slice(0, 8), 16);
  if (kernel(hi, row, t, k) !== h0) { same = false; console.error('  ', hi, row, t, k, kernel(hi, row, t, k), h0); }
}
ok(same, 'the shader’s own text, run on the CPU, gives the first word of SHA-256(challenge ‖ nonce)');
ok(gpuNonce(epochJob(C, 0xffffffff), ROWS_PER_EPOCH - 1, PER_ROW - 1) === '18446744073709551615' && gpuNonce(epochJob(C, 0), 0, 0) === '0', 'nonces cover the whole uint64, exactly');
const hits = kernelRef(C, 77, 4242, 40, 0x01ffffff);
ok(hits.length > 40 && hits.length < SLOTS && hits.every((i) => parseInt(proofFor(C, gpuNonce(epochJob(C, 77), 4242, i)).slice(0, 8), 16) <= 0x01ffffff), `the self-test’s rows list ${hits.length} hits, each re-hashed`);
ok(decodeHits(Uint32Array.from([2, 7, 9, 0])).join() === '7,9' && decodeHits(new Uint32Array(SLOTS + 1).fill(999)).length === SLOTS && !decodeHits(new Uint32Array(SLOTS + 1)).length, 'readbacks decode, overflow is clipped');
ok(/array<vec4<u32>, 7>/.test(src) && !/undefined|NaN/.test(src), 'shader text is whole');
if (fails) process.exit(1);
console.log('gpu: all checks passed');
