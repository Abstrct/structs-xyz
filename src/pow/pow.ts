/* The proof-of-work engine. Finds every proof your empire owes the chain — structs being
 * built, today's mining and refining steps, raids to finish — hashes them on a pool of Web
 * Workers, and submits each proof the moment the chain will accept it.
 *
 * A job is its challenge (src/pow/work.ts). Builds and raids are timed: shut until their gate
 * opens, then the bar falls every few blocks. A mining or refining step asks for a fixed amount
 * of work and is due before midnight UTC. The lowest score found is kept for as long as the
 * challenge stands, so hashing before a gate opens, or while a raider blocks the rig, is never
 * wasted; a job whose score already clears its bar just waits for its moment. Workers go to the
 * tasks closest to finishing; a WebGPU device, when there is one (gpu.ts), takes the hardest task
 * it can still finish within a minute.
 *
 * The engine never switches a rig on: that spends charge and power, so it is the player's move
 * (or their standing orders', src/game/replicants.ts). */
import { live } from '../chain/live';
import { empire, raidReport, type PlayerState } from '../game/empire';
import { txq, type TxJob } from '../wallet/queue';
import { wallet } from '../wallet/wallet';
import { ageFor, bitsOf, challengeHex, etaSeconds, limitFor, OPENING_BITS, passes, proofFor, scoreOf, timedBits, timedWork } from './work';
import { GpuHasher } from './gpu';
import { safeEach } from '../core/util';
import { leader } from '../core/leader';

export type TaskKind = 'build' | 'mine' | 'refine' | 'raid';
const completion = {build:'MsgStructBuildComplete',mine:'MsgStructOreMinerComplete',refine:'MsgStructOreRefineryComplete',raid:'MsgPlanetRaidComplete'};
export type TaskStatus = 'idle' | 'hashing' | 'submitting' | 'done' | 'failed';

export interface PowTask {
  id: string;
  kind: TaskKind;
  objectId: string;        // struct (build/mine/refine) or fleet (raid)
  planetId?: string;
  /** 64 hex digits; a new one is a new task. */
  challenge: string;
  /** Timed jobs (build, raid): when the clock started and how fast the bar falls. */
  start: number;
  range: number;
  /** Daily steps (mine, refine): the fixed work, the first block a proof may land in, the unix
   * second it is due by, and which step of how many. */
  work: bigint;
  firstLegal: number;
  deadline: number;
  step: number;
  steps: number;
  /** Why the chain would refuse it now: a raider at the planet, no ore, or its player offline. The
   * puzzle still stands. */
  held: string;
  account: number;
  playerId: string;
  label: string;
  best: { score: string; nonce: string; hash: string } | null;
  hashes: number;
  rate: number;            // hashes / s, smoothed
  workers: number;
  status: TaskStatus;
  jobId?: string;
  error?: string;
  /** No auto-submit before this height (after a refusal). */
  holdUntil?: number;
  /** Refusals in a row for anything but the proof itself: each waits twice as long as the last. */
  refused?: number;
  createdAt: number;
  doneAt?: number;
  /** Its proof landed: it never comes back, whatever a lagging read says. */
  won?: boolean;
}

type Fn = () => void;
/** An optional Fleet Depot handover borrows the existing worker budget.
 * It is never a signing task and never enters the persistent order queue. */
export type HandoverWork = Pick<PowTask,'id'|'challenge'|'work'|'account'|'best'|'createdAt'|'hashes'|'workers'|'rate'|'status'> & {
  kind:'handover'; start:0; range:0; deadline:0;
};
type Assignment = PowTask | HandoverWork;
const SETTINGS = 'structs.pow';
const HELP = SETTINGS+'.help';
const MANUAL = SETTINGS+'.manual';

// Older clients saved the answer but not its assignment. Only an exact
// match can hold this step. Never infer one from the machine alone.
function matches(t:PowTask,j:TxJob) {
  if (j.playerId!==t.playerId) return false;
  if (j.work) return j.work.challenge===t.challenge;
  const v=j.msgs[0]?.value;
  return j.source==='pow' && !!v && (v.structId || v.fleetId)===t.objectId &&
    /^\d{1,20}$/.test(String(v.nonce)) && proofFor(t.challenge,String(v.nonce))===v.proof;
}

export type PowEngineKind = 'auto' | 'cpu' | 'gpu';
/** `startBits`: how hard a timed job may be (zero bits asked) when hashing starts on it; 0 lets the
 * machine's own speed decide. */
interface PowSettings { enabled: boolean; threads: number; startBits: number; autoSubmit: boolean; engine: PowEngineKind; signers?: Record<string, number> }
/** The GPU lane: `available` once a WebGPU device is up; `error` says why it isn't. */
export interface GpuState { available: boolean; adapter: string; rate: number; task: string | null; error?: string }

class PowEngine {
  tasks = new Map<string, PowTask>();
  private preparation?:HandoverWork;
  private workers: { w: Worker; task: string | null }[] = [];
  private listeners = new Set<Fn>();
  private emitTimer = 0;
  settings: PowSettings;
  totalHashes = 0;
  rate = 0;
  private rateWindow: { t: number; n: number }[] = [];
  gpu: GpuState = { available: false, adapter: '', rate: 0, task: null };
  private gpuHasher: GpuHasher | null = null;
  private gpuOpening = false;
  // A cancellation is a decision about this attempt, even after a
  // reload, a change of signing tab or clearing the order history.
  private manual = new Map<string,[challenge:string,cancelledOrder:string]>();
  private manualUnsaved = false;

  constructor() {
    txq.checkWork=j=>this.checkWork(j);
    txq.keepWork=j=>{
      if (j.source!=='pow' || !(j.unknown || j.status==='success' ||
          j.error==='Cancelled' && (!j.work || this.manualUnsaved))) return false;
      const p=empire.players.get(j.playerId!);
      if (!p || p.workPending) return true;
      return [...this.tasks.values()].some(t=>matches(t,j));
    };
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    this.settings = { enabled: true, threads: Math.max(1, Math.min(8, Math.floor(cores / 2))), startBits: 0, autoSubmit: true, engine: 'auto' };
    this.readSettings();
    if (typeof window === 'undefined') return;
    txq.onSettled(j=>this.settled(j));
    this.assignments();
    window.addEventListener('storage',e=>{
      if (!e.key || e.key===SETTINGS || e.key===HELP || e.key===MANUAL) {
        this.assignments();
        this.discover();
      }
    });
    empire.onChange(() => this.discover());
    leader.onChange(on => { if (on) this.takeOver(); else this.schedule(); });
    live.onBlock(() => { this.tick(); });
    setInterval(() => this.sampleRate(), 1000);
  }

  // The queue has just reloaded. A receipt may have arrived while this
  // tab slept. Missing history is never permission to send a second time.
  private takeOver() {
    this.assignments();
    for (const t of this.tasks.values()) {
      if (t.status!=='submitting' || !t.jobId) continue;
      const j=txq.jobs.find(j=>j.id===t.jobId);
      if (!j) {
        this.manual.set(t.playerId+'/'+t.objectId,[t.challenge,t.jobId]);
        this.saveManual();
        t.status='idle'; t.jobId=undefined; t.error='Check recent orders';
      } else if (['success','cancelled','failed'].includes(j.status)) this.settled(j);
    }
    this.discover(true);
  }

  private settled(j:TxJob,restored?:PowTask) {
    const cancel=j.status==='cancelled' && j.error==='Cancelled';
    const work=j.work || cancel && (restored || [...this.tasks.values()].find(t=>matches(t,j)));
    if (j.source==='pow' && work && j.msgs.length===1 && (cancel || j.status==='success')) {
      const v=j.msgs[0].value,key=j.playerId+'/'+(v.structId || v.fleetId);
      if (cancel || this.manual.get(key)?.[0]===work.challenge) {
        if (cancel) this.manual.set(key,[work.challenge,j.id]);
        else this.manual.delete(key);
        if (leader.isLeader) this.saveManual();
      }
    }
    for (const t of this.tasks.values()) {
      if (t.jobId !== j.id) continue;
      if (j.status === 'success') { t.status = 'done'; t.won = true; t.doneAt = Date.now(); this.release(t.id); }
      else if (j.status==='cancelled') {
        t.status='idle'; t.jobId=undefined; t.holdUntil=undefined; t.error=undefined; t.refused=0;
        // A withdrawn helper may no longer be watched. There won't
        // necessarily be another refresh to retire its assignment.
        if (!cancel) this.discover();
      }
      else {
        // Keep the proof: it stays good while the challenge stands. The gate names its height; a
        // refused proof or a job the chain says is gone is read again before another try; any
        // other refusal (a raider, no power) holds it about twenty seconds, then twice that, up to
        // about five minutes.
        const opens = /opens at block (\d+)/i.exec(j.error || '');
        t.status = 'idle'; t.error = j.error; t.jobId = undefined;
        const proof = /puzzle/i.test(j.error || '');
        if (!opens && !proof) t.refused = (t.refused || 0) + 1;
        t.holdUntil = opens ? Number(opens[1]) - 1 : live.height + (proof ? 4 : Math.min(192, 12 * 2 ** ((t.refused || 1) - 1)));
        void empire.refresh(t.playerId);
      }
      this.emit();
    }
  }

  onChange(f: Fn) { this.listeners.add(f); f(); return () => this.listeners.delete(f); }
  private emit() {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => { this.emitTimer = 0; safeEach(this.listeners, (f) => f()); }, 120) as unknown as number;
  }

  // A tab can change its worker count before the storage event for
  // another tab's Auto-submit or signer change arrives.
  private readSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS) || '{}');
      delete saved.startAt;   // counted hex zeros of the old scheme
      Object.assign(this.settings, saved, {signers:saved.signers});
      return true;
    } catch { return false; }
  }

  save(patch: Partial<PowSettings>) {
    return this.readSettings() && this.applySettings(patch);
  }
  private applySettings(patch: Partial<PowSettings>) {
    if (!this.write(SETTINGS,{...this.settings,...patch})) return false;
    Object.assign(this.settings, patch);
    if (patch.threads != null) { for (const x of this.workers) x.w.terminate(); this.workers = []; }
    this.schedule();
    this.emit();
    return true;
  }

  /** The limit a proof must clear if it is included at `height` (default: the next block); '' while
   * nothing would pass. */
  limitAt(t: PowTask, height = live.height + 1): string {
    if (height <= 1) return '';
    if (t.work) return height >= t.firstLegal ? limitFor(t.work) : '';
    return limitFor(timedWork(timedBits(t.start, height, t.range)));
  }
  /** Zero bits asked in the next block (a timed job before its gate asks for more than 31). */
  required(t: Assignment, height = live.height + 1): number {
    return t.work ? bitsOf(limitFor(t.work)) : height > 1 ? timedBits(t.start, height, t.range) : 256;
  }
  /** The limit the hashing works towards: the next block's, or the opening one while the gate is shut. */
  goal(t: Assignment): string {
    return t.work ? limitFor(t.work) : limitFor(timedWork(Math.min(OPENING_BITS, this.required(t))));
  }
  /** Solved: the score in hand clears the goal, so there is nothing left to hash. */
  solved(t: Assignment): boolean { return !!t.best && passes(t.best.score, this.goal(t)); }
  bits(t: PowTask): number { return t.best ? bitsOf(t.best.score) : 0; }

  /** Blocks from now until the chain takes a proof of `bits` (default: any proof at all). */
  blocksUntil(t: PowTask, bits = OPENING_BITS): number {
    const next = live.height + 1;
    if (t.work) return Math.max(0, t.firstLegal - next);
    return Math.max(0, t.start + ageFor(t.range, bits) - next);
  }
  /** Seconds left in a daily step's day (Infinity for timed jobs). */
  secondsLeft(t: Assignment): number { return t.deadline ? t.deadline - live.now() / 1000 : Infinity; }
  /** Expected seconds to solve it at `rate`. */
  eta(t: PowTask, rate = this.rate || 1): number { return this.solved(t) ? 0 : etaSeconds(this.goal(t), rate); }

  get active() { return [...this.tasks.values()].filter((t) => t.status !== 'done'); }

  /* ── Discovery: what does the empire owe? ─────────────────────────── */

  /** Guildmates whose proofs this browser grinds (player id → our signing account). The chain
   * accepts a proof from anyone the owner granted the matching Hash permission. */
  helping = new Map<string, number>();

  help(playerId: string, signer: number | null) {
    if (!this.assignments()) return false;
    const next=new Map(this.helping);
    if (signer===null) {
      if (!next.delete(playerId)) return true;
    } else next.set(playerId,signer);
    if (!this.write(HELP,[...next])) return false;
    const fresh=!this.helping.has(playerId);
    this.helping=next;
    if (signer===null) empire.unwatch(playerId);
    else if (fresh) empire.watch(playerId);
    this.discover();
    return true;
  }
  stopHelping(playerId: string) { return this.help(playerId,null); }
  /** Sign one player's proofs with another key (a linked field key with the Hash permissions). */
  setSigner(playerId: string, account: number | null) {
    if (!this.readSettings()) return false;
    const m = { ...(this.settings.signers || {}) };
    if (account == null) delete m[playerId]; else m[playerId] = account;
    if (!this.applySettings({ signers: m })) return false;
    this.discover();
    return true;
  }
  /** Forget every per-vault setting (crew, signers): they name accounts of a phrase that is gone. */
  resetForVault() {
    if (this.preparation) this.stopPreparing(this.preparation);
    this.assignments();
    for (const pid of [...this.helping.keys()]) this.stopHelping(pid);
    this.manual.clear();
    this.saveManual();
    this.save({ signers: {} });
  }
  private write(key:string,value:unknown) {
    try { localStorage.setItem(key,JSON.stringify(value)); return true; }
    catch { return false; }
  }
  private saveManual() { this.manualUnsaved=!this.write(MANUAL,[...this.manual]); }

  // A pilot can withdraw help or change the signing account in another
  // tab. Release only this engine's watch, preserving other observers.
  private assignments() {
    const old=this.helping;
    try {
      if (!this.manualUnsaved) this.manual=new Map(JSON.parse(localStorage.getItem(MANUAL) || '[]'));
      if (!this.readSettings()) return false;
      this.helping=new Map(JSON.parse(localStorage.getItem(HELP) || '[]'));
    } catch { return typeof window==='undefined'; }
    for (const id of old.keys()) if (!this.helping.has(id)) empire.unwatch(id);
    for (const id of this.helping.keys()) if (!old.has(id)) empire.watch(id);
    return true;
  }

  discover(recover=false) {
    const seen = new Set<string>();
    for (const p of empire.players.values()) for (const t of tasksFor(p, p.account < 0 ? this.helping.get(p.playerId) : this.settings.signers?.[p.playerId])) {
      seen.add(t.id);
      const old = this.tasks.get(t.id);
      // The queue may have saved a cancellation when the separate
      // preference write failed. Check on discovery or a signer change.
      if ((!old || recover) && this.manual.get(t.playerId+'/'+t.objectId)?.[0]!==t.challenge) {
        const stop=txq.jobs.find(j=>j.status==='cancelled' && j.error==='Cancelled' && matches(t,j));
        if (stop) this.settled(stop,t);
      }
      if (!old || old.status!=='submitting' && old.account!==t.account) {
        if (old) this.release(old.id);
        this.tasks.set(t.id,t);
        continue;
      }
      // The same challenge: keep what was found, take what moved (a raid's shield, a raider, ore).
      if (old.held && !t.held) { old.holdUntil = undefined; old.refused = 0; }   // what was in the way is gone
      Object.assign(old, { start: t.start, range: t.range, held: t.held, firstLegal: t.firstLegal, label: t.label });
      // Gone for a moment and back (a raid closed and reopened): its proof is still good.
      if (old.status === 'done' && !old.won && this.secondsLeft(old) > 0) { old.status = 'idle'; old.doneAt = undefined; }
    }
    // A task whose condition went away (built, switched off, day over, raid over) retires.
    for (const [id, t] of this.tasks) {
      if (!seen.has(id) && t.status !== 'submitting') {
        if (t.status !== 'done') { t.status = 'done'; t.doneAt = t.doneAt ?? Date.now(); }
        this.release(id);
        if (Date.now() - (t.doneAt || 0) > 10 * 60_000) this.tasks.delete(id);
      }
    }
    this.schedule();
    this.emit();
  }

  /* ── Each block: submit what's ready, re-plan the workers ─────────── */

  private tick() {
    for (const t of this.tasks.values()) {
      if (t.status === 'done' || t.status === 'submitting') continue;
      if (this.secondsLeft(t) <= 0) { t.status = 'done'; t.doneAt = Date.now(); t.error = 'The day ended first: the run starts over'; this.release(t.id); continue; }
      if (this.ripe(t)) this.submit(t);
    }
    this.schedule();
    this.emit();
  }

  automatic(t:PowTask) {
    return this.settings.autoSubmit && this.manual.get(t.playerId+'/'+t.objectId)?.[0]!==t.challenge;
  }

  // Two tabs can finish the same assignment before either sees the
  // other's tap. The signer serializes dispatch, so its first pending
  // order wins. The UI also waits while either order is still queued.
  private reserved(t:PowTask,dispatch?:string) {
    return txq.jobs.some(j=>j.id!==dispatch &&
      (j.unknown || ['signing','pending','success'].includes(j.status) || !dispatch && ['queued','waiting'].includes(j.status)) &&
      matches(t,j));
  }

  canFinish(t:PowTask) {
    return !txq.paused && !!t.best && (t.status==='idle' || t.status==='hashing') && !t.held &&
      passes(t.best.score,this.limitAt(t)) && this.secondsLeft(t)>0 && (t.holdUntil || 0)<=live.height &&
      !this.reserved(t);
  }

  // A linked field key finishes our work. When lending help the roles
  // reverse: this pilot signs for a separate, watched colony.
  assigned(p:PlayerState,t:PowTask) {
    if (p.account<0) return false;
    if (t.playerId!==p.playerId) return t.account===p.account &&
      this.helping.get(t.playerId)===p.account && empire.players.get(t.playerId)?.account===-1;
    const key=this.settings.signers?.[p.playerId];
    return key==null ? t.account===p.account : t.account===key && wallet.account(key)?.role==='key';
  }

  // The receipt can outlive the assignment. Check the actual signer
  // before including a delegated order in either pilot's history.
  ownsOrder(p:PlayerState,j:TxJob) {
    if (p.account<0) return false;
    if (j.account===p.account && j.playerId===p.playerId) return !j.signer || j.signer===p.address;
    if (j.source!=='pow' || !j.signer) return false;
    if (j.account===p.account) return j.signer===p.address && !!j.playerId;
    const key=wallet.account(j.account);
    return j.playerId===p.playerId && key?.role==='key' && key.address===j.signer;
  }

  readyAt(p:PlayerState,id:string) {
    if (p.workPending || p.account<0 || this.settings.autoSubmit && !this.manual.size) return;
    for (const t of this.tasks.values()) if (t.objectId===id && t.playerId===p.playerId && this.assigned(p,t) &&
        !this.automatic(t) && this.canFinish(t)) return t;
  }

  /** Ready to send by itself: solved for the next block, nothing in the way. */
  private ripe(t: PowTask): boolean {
    return leader.isLeader && this.automatic(t) && this.canFinish(t);
  }

  // Queue and signer can survive a reload or outlive the original worker.
  // Match against this pilot's current assignment, even if a stale task
  // is still marked submitting. A temporary hold keeps the answer intact.
  private checkWork(j:TxJob) {
    const {work,playerId,account,msgs}=j;
    if (!work || !playerId || msgs.length!==1) return false;
    const check='Checking progress';
    // A storage event can arrive after the final signing check. Read the
    // choice now, including cancellation if the queue itself failed to save.
    if (!this.assignments()) return check;
    const {value,typeUrl}=msgs[0], id=String(value.structId || value.fleetId);
    // Only a Finish chosen *after* this cancellation can release it.
    const stop=this.manual.get(playerId+'/'+id);
    if (stop?.[0]===work.challenge ? work.manual!==stop[1] : !work.manual && !this.settings.autoSubmit) return false;
    const p=empire.players.get(playerId);
    if (!p && !this.helping.has(playerId) && !wallet.byPlayer(playerId)) return false;
    if (!live.height || live.state!=='live' || Date.now()-live.lastBlockAt>15000) return check;
    if (work.deadline && live.now()/1000>=work.deadline) return false;
    if (!p || p.workPending) return check;
    const signer=p.account<0?this.helping.get(playerId):this.settings.signers?.[playerId] ?? p.account;
    if (signer!==account) return false;
    const rig=p.structs.get(id);
    if (p.unreadWork?.has(id) || (!rig && (!p.fleet && p.fleetId || value.structId && !p.planet && p.planetId))) return check;
    if (rig && !rig.destroyed && (!rig.built?!p.builds.has(id):
        [14,15].includes(rig.typeId) && (!p.steps.has(id) || p.retainedSteps?.has(id)))) return check;
    if (id===p.fleetId && p.fleet?.status==='away' && (!p.target || !p.raid)) return check;
    const task=tasksFor(p,account).find(t=>t.objectId===id && typeUrl.endsWith('.'+completion[t.kind]));
    if (!task || task.challenge!==work.challenge || task.deadline!==work.deadline || this.reserved(task,j.id)) return false;
    if (task.held==='under_raid') return 'Orbit blocked';
    if (task.held==='offline') return 'Restore power';
    if (task.held || !passes(scoreOf(String(value.proof)),this.limitAt(task))) return check;
    return null;
  }

  submit(t: PowTask) {
    if (!t.best || !this.canFinish(t) || this.tasks.get(t.id)!==t || !wallet.account(t.account)) return;
    // A rejected order may return to idle after its raid was withdrawn.
    if (t.kind === 'raid') {
      const p = empire.players.get(t.playerId), r = p && raidReport(p);
      if (!p?.online || p.gridPending || !r || r.status === 'queued' || challengeHex(r.challenge) !== t.challenge) return;
    }
    const value: Record<string, unknown> = t.kind === 'raid'
      ? { fleetId: t.objectId, proof: t.best.hash, nonce: t.best.nonce }
      : { structId: t.objectId, proof: t.best.hash, nonce: t.best.nonce };
    const type = completion[t.kind];
    // The queue survives a reload. A rediscovered task has no jobId yet.
    if (txq.active.some(j=>j.playerId===t.playerId && j.msgs.some(m=>m.typeUrl.endsWith('.'+type) &&
        (m.value.structId || m.value.fleetId)===t.objectId))) return;
    try {
      const manual=this.automatic(t)?undefined:this.manual.get(t.playerId+'/'+t.objectId)?.[1] || 'finish';
      const job = txq.enqueue({ typeUrl: `/structs.structs.${type}`, value }, { account: t.account, playerId: t.playerId,
        work:{challenge:t.challenge,deadline:t.deadline,manual},source: 'pow', label: `${t.label} · proof`, front: true, maxAttempts: 2 });
      t.jobId = job.id;
      t.status = 'submitting';
      t.error=undefined;
      this.release(t.id);
    } catch (e) {
      t.error = (e as Error).message;
    }
    this.emit();
  }

  prepare(t:HandoverWork) {
    if (this.preparation) this.stopPreparing(this.preparation);
    this.preparation=t;
    this.schedule();
  }
  preparing(t:HandoverWork) { return this.preparation===t; }
  stopPreparing(t:HandoverWork) {
    if (this.preparation!==t) return;
    this.preparation=undefined;
    this.release(t.id);
    this.schedule();
    this.emit();
  }
  private assignment(id:string) {
    return this.preparation?.id===id ? this.preparation : this.tasks.get(id);
  }

  /** Point the worker pool at the most promising tasks. */
  private schedule() {
    // Only the signing tab hashes, and only while its vault is open: a locked vault grinds nothing.
    const active = this.settings.enabled && leader.isLeader;
    const gpuOn = active && this.settings.engine !== 'cpu';
    if (gpuOn) this.openGpu();
    const g = gpuOn ? this.gpuHasher : null;
    const want = active && !(g && this.settings.engine === 'gpu') ? this.settings.threads : 0;
    const height = live.height;
    const work:Assignment[] = [...this.tasks.values()];
    if (this.preparation) work.push(this.preparation);
    const candidates = work
      .filter((t) => (t.status === 'idle' || t.status === 'hashing') && height > 0)
      .filter((t) => wallet.account(t.account))
      .filter((t) => !this.solved(t))
      .map((t) => ({ t, req: this.required(t) }))
      .filter(({ t, req }) => t.work || req <= this.startBits)
      // A daily step that is running out of day goes first, then whatever is closest to done.
      .sort((a, b) => Number(this.pressed(b.t)) - Number(this.pressed(a.t)) || a.req - b.req || a.t.createdAt - b.t.createdAt);
    // The GPU takes the hardest task it can expect to crack within a minute (else the easiest),
    // leaving the CPU threads the rest; with a single task they share it.
    let gpuTask: string | null = null;
    if (g && candidates.length) {
      const reach = Math.log2(Math.max(1e6, g.rate || 5e8) * 60);
      gpuTask = (this.pressed(candidates[0].t) ? candidates[0] : candidates.filter((c) => c.req <= reach).pop() ?? candidates[0]).t.id;
      if (candidates.length > 1) candidates.splice(candidates.findIndex((c) => c.t.id === gpuTask), 1);
    }
    if (g) {
      if (gpuTask) { const t = this.assignment(gpuTask)!; g.run(t.id, t.challenge, t.best?.score ?? ''); } else g.stop();
      this.gpu.task = g.task;
    } else if (this.gpuHasher) { this.gpuHasher.stop(); this.gpu.task = null; this.gpu.rate = 0; }
    // Spread threads: each candidate gets ⌊want/n⌋, the closest get the remainder.
    const plan = new Map<string, number>();
    if (candidates.length && want) {
      const n = Math.min(candidates.length, want);
      for (let i = 0; i < want; i++) { const id = candidates[i % n].t.id; plan.set(id, (plan.get(id) || 0) + 1); }
    }
    // Grow or shrink the pool.
    while (this.workers.length < want) this.workers.push({ w: this.spawn(), task: null });
    while (this.workers.length > want) this.workers.pop()!.w.terminate();
    // Keep workers already on a planned task; reassign the rest.
    const have = new Map<string, number>();
    for (const x of this.workers) if (x.task && plan.has(x.task) && (have.get(x.task) || 0) < plan.get(x.task)!) have.set(x.task, (have.get(x.task) || 0) + 1); else if (x.task) { x.w.postMessage({ type: 'stop' }); x.task = null; }
    for (const x of this.workers) {
      if (x.task) continue;
      const next = [...plan].find(([id, k]) => (have.get(id) || 0) < k);
      if (!next) break;
      const t = this.assignment(next[0])!;
      have.set(t.id, (have.get(t.id) || 0) + 1);
      x.task = t.id;
      x.w.postMessage({ type: 'start', taskId: t.id, challenge: t.challenge, hi: Math.floor(Math.random() * 2 ** 32), lo: 0, floor: t.best?.score ?? '' });
    }
    for (const t of work) {
      t.workers = this.workers.filter((x) => x.task === t.id).length;
      const busy = t.workers > 0 || this.gpu.task === t.id;
      if (t.status === 'idle' && busy) t.status = 'hashing';
      if (t.status === 'hashing' && !busy) t.status = 'idle';
    }
  }

  /** Guesses a second this browser can bring to bear, measured or (before it has run) assumed. */
  private power(): number { return Math.max(this.rate, this.settings.threads * 2.5e6 + (this.gpuHasher ? this.gpuHasher.rate || 5e8 : 0)); }
  /** Zero bits the pool can expect to find within about five minutes. */
  private reachable(): number { return Math.floor(Math.log2(this.power() * 300)); }
  /** Where timed jobs start: the player's setting, else what this machine can reach. */
  get startBits(): number { return this.settings.startBits || this.reachable(); }
  /** A daily step with less than four times its expected hashing left in the day. */
  private pressed(t: Assignment): boolean {
    return !!t.work && this.secondsLeft(t) < 4 * etaSeconds(limitFor(t.work), this.power()) + 60;
  }

  private release(id: string) {
    for (const x of this.workers) if (x.task === id) { x.w.postMessage({ type: 'stop' }); x.task = null; }
    if (this.gpuHasher && this.gpu.task === id) { this.gpuHasher.stop(); this.gpu.task = null; this.gpu.rate = 0; }
  }

  /** Bring up the GPU lane once; without WebGPU this quietly leaves the CPU pool in charge. */
  private openGpu() {
    if (this.gpuHasher || this.gpuOpening || this.gpu.error) return;
    this.gpuOpening = true;
    void GpuHasher.open().then((g) => {
      this.gpuOpening = false;
      if (!g) { this.gpu.error = 'WebGPU unavailable'; this.emit(); return; }
      this.gpuHasher = g;
      Object.assign(this.gpu, { available: true, adapter: g.adapter });
      g.onProgress = (taskId, n, ms) => {
        this.gpu.rate = g.rate;
        this.progress(taskId, n);
        const t = this.assignment(taskId);
        if (t && !t.workers) t.rate = n / (ms / 1000);   // with CPU threads too, their reports add the GPU's rate
        this.emit();
      };
      g.onFound = (f) => {
        const t = this.assignment(f.taskId);
        if (!t) return;
        this.found(t, f.nonce, f.hash);
      };
      g.onFail = (why) => {
        this.gpuHasher = null;
        Object.assign(this.gpu, { available: false, rate: 0, task: null, error: why });
        this.schedule();
        this.emit();
      };
      this.schedule();
      this.emit();
    });
  }

  private progress(taskId: string, n: number) {
    const t = this.assignment(taskId);
    if (t) t.hashes += n;
    this.totalHashes += n;
    this.rateWindow.push({ t: performance.now(), n });
  }

  private found(t: Assignment, nonce: string, hash: string) {
    const score = scoreOf(hash);
    if (t.best && score >= t.best.score) return;
    t.best = { score, nonce, hash };
    if (t.kind!=='handover' && t.status !== 'submitting' && t.status !== 'done' && this.ripe(t)) this.submit(t);
    if (this.solved(t)) this.schedule();   // nothing left to hash here: move on now, not next block
    this.emit();
  }

  private spawn(): Worker {
    const w = new Worker(new URL('./hash.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent) => {
      const m = e.data as { type: string; taskId: string; nonce?: string; hash?: string; hashes?: number; ms?: number };
      const t = this.assignment(m.taskId);
      if (!t) return;
      if (m.type === 'progress') {
        this.progress(t.id, m.hashes!);
        const r = m.hashes! / (m.ms! / 1000) * t.workers + (this.gpu.task === t.id ? this.gpu.rate : 0);
        t.rate = t.rate ? t.rate * 0.8 + r * 0.2 : r;
        this.emit();
      } else if (m.type === 'found') this.found(t, m.nonce!, m.hash!);
    };
    w.onerror = (e) => { console.error('[pow] worker', e.message); };
    return w;
  }

  private sampleRate() {
    const now = performance.now();
    this.rateWindow = this.rateWindow.filter((x) => now - x.t < 4000);
    const n = this.rateWindow.reduce((s, x) => s + x.n, 0);
    this.rate = this.rateWindow.length ? n / 4 : 0;
  }
}

/** The proofs one player owes, from their live state. `signer` grinds and signs for a player we
 * only watch (crew help); without it, watched players owe us nothing. */
export function tasksFor(p: PlayerState, signer?: number): PowTask[] {
  const out: PowTask[] = [];
  // Daily production reports the rig's own state. Its owner can still
  // lose power while the rig and its challenge remain online.
  const dark = p.gridPending ? 'checking_power' : p.online ? '' : 'offline';
  if (p.account < 0 && signer == null) return out;
  const add = (kind: TaskKind, objectId: string, raw: string, label: string, x: Partial<PowTask>) => {
    const challenge = challengeHex(raw);
    if (!challenge) return;
    out.push({
      id: `${kind}:${objectId}:${challenge}`, kind, objectId, challenge, label: signer != null && p.account < 0 ? `${p.name}: ${label}` : label,
      start: 0, range: 0, work: 0n, firstLegal: 0, deadline: 0, step: 0, steps: 0, held: '', ...x,
      account: signer ?? p.account, playerId: p.playerId, best: null, hashes: 0, rate: 0, workers: 0, status: 'idle', createdAt: Date.now(),
    });
  };
  for (const s of p.structs.values()) {
    if (!s.type || s.destroyed) continue;
    const w = p.builds.get(s.id);
    if (w && !s.built) add('build', s.id, w.challenge, `Build ${s.type.type} ${s.id}`, { start: Number(w.startHeight), range: Number(w.workRange),
      held:p.unreadWork?.has(s.id) || (s.blockStartBuild && s.blockStartBuild!==Number(w.startHeight))?'checking_shift':dark });
    const v = p.steps.get(s.id);
    if (v?.online && v.job && s.built && /^[1-9]\d*$/.test(v.job.work)) {
      const kind = v.kind === 1 ? 'mine' as const : 'refine' as const;
      // A fast orbit update can precede the production read. Keep the
      // work, but don't submit from a retained step or a different day.
      const checking=!s.online || p.retainedSteps?.has(s.id) || v.job.day!==p.day?.day;
      const visit=v.underRaid || p.planet?.Planet.locationListStart || Number(p.planet?.Planet.locationListCount)>0;
      add(kind, s.id, v.job.challenge, `${kind === 'mine' ? 'Mine' : 'Refine'} ${v.job.step}/${v.required} ${s.id}`, {
        planetId: v.planetId, work: BigInt(v.job.work), firstLegal: Number(v.firstLegalHeight), deadline: Number(p.day?.deadline || 0), step: v.job.step, steps: v.required,
        held: checking?'checking_shift':visit?'under_raid':v.submissionBlocker === 'activation_block' ? dark : v.submissionBlocker || dark,
      });
    }
  }
  // A raid: the chain opens it for the fleet at the head of the queue while the defender's Command
  // Ship is down. Queued or shielded, it has no challenge yet.
  const r = raidReport(p);
  if (r && r.status !== 'queued') add('raid', p.fleetId, r.challenge, `Raid ${r.planetId}`, { planetId: r.planetId, start: Number(r.startHeight), range: Number(r.workRange), held: dark });
  return out;
}

export const pow = new PowEngine();
