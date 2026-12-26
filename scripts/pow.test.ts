/* Proof-of-work checks against structsd v0.24: the chain's own wire vectors (timed_work_test.go,
 * v0.24.0.md), real testnet proofs (scripts/fixtures/work-proofs.json), the timed target and gate,
 * and the one-block hasher against a second SHA-256. */
import { readFileSync } from 'node:fs';
import { digest, digestHex, makeJob, nonceOf, search, setNonce } from '../src/pow/sha';
import { ageFor, bitsOf, buildChallenge, challengeHex, etaSeconds, firstLegal, fromHex, hex16, limitFor, passes, proofFor, raidChallenge, raidRange, scoreOf, stepChallenge, timedBits, timedWork, toHex } from '../src/pow/work';

let fails = 0;
const ok = (c: unknown, m: string) => { if (!c) { fails++; console.error('FAIL', m); } else console.log('ok  ', m); };
const header = Uint8Array.from({ length: 32 }, (_, i) => i);

/* ── The chain's wire vectors ───────────────────────────────────────────── */
ok(toHex(buildChallenge('structs-test', '1-7', '5-31', 14, 321, header)) === 'c38d81bccb89948cfa9edb848d8dfdaa45aba95c7781c2aacac638293c9d5abd', 'build challenge bytes');
const raid = toHex(raidChallenge('structs-test', '9-7', '2-9', 321, header));
ok(raid === 'de356aaeba5a939d6c166370a32bd22d8fe14e87ad821f71e896947eb0f7e2c4', 'raid challenge bytes');
ok(proofFor(raid, '18446744073709551615') === '00036ceb6027a97bc2faa166675044372caa5634c0ce5b4df7664af84ae03e70', 'the largest nonce hashes exactly');
const base = { owner: '1-7', planet: '2-9', day: 20801, attempt: 1, start: 321, work: 65536, header };
const mine = toHex(stepChallenge('structs-test', { ...base, kind: 1, struct: '5-31', step: 1 })), refine = toHex(stepChallenge('structs-test', { ...base, kind: 2, struct: '5-32', step: 6 }));
ok(mine === '879ca5f58008ccc782e6622f45e9209601d09c65c20319b021a678460c77f005' && proofFor(mine, 24258n) === '0000b42cf43edec03a788ba0f7dab46f73d3a14b4107846174d05e8f12eff837', 'extraction step: challenge and proof');
ok(refine === '9524bace7104fc9bf3f80c50b81f41e014837d98c958b8696fd8f353222614ad' && proofFor(refine, 7933n) === '0000d7da858bf518f33db1a8b2d464db65618514685baa1a44d806790aafd5f4', 'refinement step: challenge and proof');
ok(passes(scoreOf(proofFor(mine, 24258n)), limitFor(65536n)), 'the documented proof clears its limit');

/* ── Limits ─────────────────────────────────────────────────────────────── */
ok(BigInt('0x' + limitFor(600_000_000n)) === 30744573456n && bitsOf(limitFor(600_000_000n)) === 29, 'a daily step: limit 30,744,573,456 (29 bits)');
ok(BigInt('0x' + limitFor(1n << 31n)) === 8589934591n && BigInt('0x' + limitFor(16n)) === 1152921504606846975n, 'timed limits at the gate and at the floor');
ok(passes(limitFor(65536n), limitFor(65536n)) && !passes(hex16(BigInt('0x' + limitFor(65536n)) + 1n), limitFor(65536n)) && !passes('0'.repeat(16), '') && limitFor(0n) === '', 'the limit is inclusive; no limit, no pass');
ok(bitsOf('f'.repeat(16)) === 0 && bitsOf('0'.repeat(16)) === 64 && bitsOf('') === 0, 'leading zero bits');
ok(Math.abs(etaSeconds(limitFor(600_000_000n), 6e8) - 1) < 1e-6, 'expected time: work over rate');

/* ── Real proofs from the live chain ────────────────────────────────────── */
type Fx = { kind: string; proof: string; nonce: string; activated?: { window: { chainId: string }; production: { playerId: string; planetId: string; structId: string; kind: 1 | 2; attempt: string; job: { day: string; step: number; startHeight: string; work: string; header: string; challenge: string } } } } | null;
const fx = (JSON.parse(readFileSync(new URL('./fixtures/work-proofs.json', import.meta.url), 'utf8')) as (Fx | Fx[])[]).flat().filter((x): x is NonNullable<Fx> => !!x?.activated);
for (const x of fx) {
  const p = x.activated!.production, j = p.job, c = challengeHex(j.challenge);
  const ours = toHex(stepChallenge(x.activated!.window.chainId, { kind: p.kind, owner: p.playerId, planet: p.planetId, struct: p.structId, day: j.day, step: j.step, attempt: p.attempt, start: j.startHeight, work: j.work, header: fromHex(Buffer.from(j.header, 'base64').toString('hex')) }));
  ok(ours === c && proofFor(c, x.nonce) === x.proof && passes(scoreOf(x.proof), limitFor(BigInt(j.work))), `a real ${x.kind} step (${p.structId}): challenge, proof and limit`);
}
ok(fx.length === 2, 'both real steps are in the fixture');
ok(challengeHex('nope') === '' && challengeHex(null) === '', 'a missing challenge reads as none');

/* ── Timed targets (TestTimedTargets, TestRaidBalance) ──────────────────── */
ok([93, 95, 97, 99, 101].every((age, i) => timedBits(1, age + 1, 160) === 31 - i), 'Command Ship: 31 bits at age 93, one fewer every two blocks');
ok([[0, 100, 25], [100, 99, 25], [1, 2, 25], [1, 500, 1], [1, 500, 0]].every(([s, h, r]) => timedWork(timedBits(s, h, r)) === 0n), 'no start, too young or no range: shut');
let gate = true;
for (const { type, buildDifficulty: r } of (JSON.parse(readFileSync(new URL('../src/data/structTypes.json', import.meta.url), 'utf8')) as { types: { type: string; buildDifficulty: number }[] }).types) {
  const at = firstLegal(100, r);
  // An independent linear count at both edges of the gate.
  for (const h of [at - 1, at, 100 + r - 1, 100 + r]) {
    const a = BigInt(h - 100) ** 252n; let q = BigInt(r), want = 256;
    while (want > 4 && q <= a) { want--; q *= BigInt(r); }
    if (timedBits(100, h, r) !== want || (timedWork(want) > 0n) !== (h >= at)) { gate = false; console.error('  ', type, r, h, timedBits(100, h, r), want); }
  }
}
ok(gate, 'every struct type: bits and first legal height, by an independent count');
ok(firstLegal(6, 160) === 99 && firstLegal(1, raidRange(212)) === 97 && firstLegal(1, raidRange(225)) === 102, 'first legal heights the chain documents');
ok(([[0, 0], [24, 0], [25, 25], [26, 25], [29, 28], [212, 165], [224, 174], [225, 175], [226, 176], [275, 225]]).every(([s, r]) => raidRange(s) === r), 'raid range from the shield');
let ages = true;
for (const r of [10, 25, 160, 305, 700, 3600]) for (const b of [4, 8, 20, 31, 40]) { const a = ageFor(r, b); if (timedBits(1, 1 + a, r) > b || (a > 2 && timedBits(1, a, r) <= b)) ages = false; }
ok(ages, 'ageFor is the first age that asks for so many bits');

/* ── The hasher ─────────────────────────────────────────────────────────── */
const out = new Int32Array(8);
let good = true;
for (const c of [mine, refine, raid]) for (const [hi, lo] of [[0, 0], [0, 24258], [1, 0xffffffff], [0xffffffff, 0xffffffff], [123456, 7]]) {
  const j = makeJob(c); setNonce(j, hi, lo); digest(j, out);
  if (digestHex(out) !== proofFor(c, nonceOf(j)) || nonceOf(j) !== ((BigInt(hi) << 32n) | BigInt(lo)).toString()) good = false;
}
ok(good, 'the one-block hash equals a second SHA-256, nonces exact past 2^53');
{
  const j = makeJob(mine), best = new Uint32Array([0xffffffff, 0xffffffff]);
  setNonce(j, 3, 0xffffffff - 5000);
  const hit = search(j, 20000, best, out)!;
  let low = 'f'.repeat(64);
  for (let i = 0n; i < 20000n; i++) { const p = proofFor(mine, (3n << 32n) + 0xffffffffn - 5000n + i); if (p < low) low = p; }
  ok(hit.hash === low && proofFor(mine, hit.nonce) === low && hex16((BigInt(best[0]) << 32n) | BigInt(best[1])) === scoreOf(low), 'search keeps the lowest score, across the low word wrapping');
  ok(search(j, 10, new Uint32Array([0, 0]), out) === null, 'nothing better: nothing reported');
}
const job = makeJob(mine), best = new Uint32Array([0, 0]);
const t0 = performance.now(); let n = 0;
while (performance.now() - t0 < 500) { search(job, 20000, best, out); n += 20000; }
console.log(`     ${(n / ((performance.now() - t0) / 1000) / 1e6).toFixed(2)} MH/s on one thread`);
if (fails) process.exit(1);
console.log('pow: all checks passed');
