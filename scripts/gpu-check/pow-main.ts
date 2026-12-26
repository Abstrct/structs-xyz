/* In-browser check of pow.ts's GPU lane (not part of the app). Offline: a fake chain height,
 * a stubbed wallet account and autoSubmit off, so nothing is ever signed or sent. */
import { live } from '../../src/chain/live';
import { wallet } from '../../src/wallet/wallet';
import { leader } from '../../src/core/leader';
import { pow, type PowTask } from '../../src/pow/pow';
import { ageFor, proofFor, scoreOf } from '../../src/pow/work';

const out = document.getElementById('log')!;
const log = (s: string) => { out.textContent += '\n' + s; console.log(s); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const result: Record<string, unknown> = { done: false };
(window as unknown as { __gpuCheck: unknown }).__gpuCheck = result;
const schedule = () => (pow as unknown as { schedule(): void }).schedule();

async function main() {
  pow.save({ autoSubmit: false, threads: 2, engine: 'auto' });
  (wallet as unknown as { account: () => unknown }).account = () => ({ index: 0 });
  (leader as { isLeader: boolean }).isLeader = true;   // only the signing tab hashes
  live.height = 100000;
  const mk = (id: string, challenge: string, start: number, range: number): PowTask => ({
    id, kind: 'build', objectId: id, challenge, start, range, work: 0n, firstLegal: 0, deadline: 0, step: 0, steps: 0, held: '', account: 0, playerId: '1-1', label: id,
    best: null, hashes: 0, rate: 0, workers: 0, status: 'idle', createdAt: Date.now(),
  });
  // Hard: still shut, worked on early towards the opening bar. Easy: open and asking less.
  pow.tasks.set('hard', mk('hard', 'a5'.repeat(32), 100000 - ageFor(3600, 36), 3600));
  pow.tasks.set('easy', mk('easy', '3c'.repeat(32), 100000 - ageFor(3600, 29), 3600));
  const req = (id: string) => pow.required(pow.tasks.get(id)!);
  log(`required: hard ${req('hard')}, easy ${req('easy')}`);
  schedule();
  const snap = (tag: string) => {
    const s = [...pow.tasks.values()].map((t) => `${t.id}:${t.status} cpu×${t.workers} best ${pow.bits(t)} ${(t.rate / 1e6).toFixed(1)}MH/s`).join(' | ');
    log(`${tag} gpu ${JSON.stringify(pow.gpu)} pool ${(pow.rate / 1e6).toFixed(1)} MH/s :: ${s}`);
  };
  for (let i = 0; i < 6; i++) { await sleep(1000); snap(`t+${i + 1}s`); }
  result.auto = { gpu: { ...pow.gpu }, tasks: [...pow.tasks.values()].map((t) => ({ id: t.id, best: t.best, workers: t.workers, status: t.status })) };
  pow.save({ engine: 'cpu' });
  await sleep(1500);
  snap('engine=cpu');
  result.cpu = { gpuTask: pow.gpu.task, workers: [...pow.tasks.values()].reduce((s, t) => s + t.workers, 0) };
  pow.save({ engine: 'gpu' });
  await sleep(1500);
  snap('engine=gpu');
  result.gpuOnly = { gpuTask: pow.gpu.task, workers: [...pow.tasks.values()].reduce((s, t) => s + t.workers, 0) };
  pow.save({ enabled: false });
  await sleep(500);
  snap('disabled');
  result.disabled = { gpuTask: pow.gpu.task, workers: [...pow.tasks.values()].reduce((s, t) => s + t.workers, 0) };
  // Every best proof must check out against a second SHA-256.
  result.verified = [...pow.tasks.values()].every((t) => !t.best || (proofFor(t.challenge, t.best.nonce) === t.best.hash && scoreOf(t.best.hash) === t.best.score));
  log(`verified ${result.verified}`);
  pow.save({ enabled: true, engine: 'auto' });
  result.done = true;
}
main().catch((e) => { result.error = String(e); result.done = true; log('error ' + e); });
