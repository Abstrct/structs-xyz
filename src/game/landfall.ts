/* The campaign is a lens on the commander's real slots, orders and daily windows.
 * It never advances a clock, unlocks an action or submits a proof. */
import { AMBITS, AMBIT_FLAG, type Ambit, type StructType } from '../data/catalogue';
import type { PlayerState, OwnedStruct } from './empire';
import type { TxJob } from '../wallet/queue';
import { buildBlock, formatDraw } from './actions';
import { powered } from './gridPower';

export type Track = 'mine' | 'refine' | 'raid' | 'depot';
export const tracks: Track[] = ['mine', 'refine', 'raid', 'depot'];

export interface Site { ambit: Ambit; slot: number; id: string }

/** An unread occupant is still an occupant. An empty array is not a free slot. */
export function sites(p: PlayerState, t: StructType, reserved: Set<string>): Site[] {
  const board = t.category === 'planet' ? p.planet?.Planet : p.fleet;
  if (!board || board.owner !== p.playerId) return [];
  const out: Site[] = [];
  for (const ambit of AMBITS) {
    if (!(t.possibleAmbit & AMBIT_FLAG[ambit])) continue;
    const slots = board[ambit] || [];
    const count = Math.max(slots.length, Number((board as unknown as Record<string, string>)[ambit + 'Slots'] || 0));
    for (let slot = 0; slot < count; slot++) {
      if (!slots[slot] && !reserved.has(`${t.category}:${ambit}:${slot}`)) out.push({ ambit, slot, id: `${board.id}:${ambit}:${slot}` });
    }
  }
  return out;
}

export function buildReason(p: PlayerState, t: StructType, pending: TxJob[], available: Site[]) {
  if (!p.planetId || !p.planet || !p.fleet) return 'Waiting for the planet and fleet.';
  const orders = pending.flatMap(j => j.msgs).filter(m => m.typeUrl.endsWith('.MsgStructBuildInitiate'));
  const count = [...p.structs.values()].filter(s => !s.destroyed && s.typeId === t.id).length;
  if (t.buildLimit && count + orders.filter(m => Number(m.value.structTypeId) === t.id).length >= t.buildLimit) return 'Build limit reached.';
  if (!available.length) return 'No free slots in this layer.';
  if (pending.some(j => j.msgs.some(m => /\.(MsgFleetMove|MsgPlanetExplore)$/.test(m.typeUrl)))) return 'Your fleet or home is changing.';
  return buildBlock(p, t);
}

/** Keep a confirmed order in view until a new empire read can reflect it. */
export function ordersFor(p: PlayerState, jobs: TxJob[]): TxJob[] {
  return jobs.filter(j => j.playerId === p.playerId && (['queued', 'waiting', 'pending', 'signing'].includes(j.status) ||
    (j.status === 'success' && (j.updatedAt > p.readAt || (j.height || 0) > p.readHeight))));
}

export function powerReason(p: PlayerState, s: OwnedStruct) {
  if (!s.type || !s.built || s.destroyed || s.online || s.locked) return 'Check this machine on deck.';
  if (p.gridPending) return 'Checking station power.';
  if (!p.online || !powered(p,s.type.passiveDraw))
    return `Free up ${formatDraw(s.type.passiveDraw)} of grid capacity to power this machine.`;
  return null;
}

export type Phase = 'missing' | 'ordered' | 'building' | 'sync' | 'done' | 'held' | 'running' | 'empty' | 'blocked' | 'power' | 'ready';
export function rigRun(p: PlayerState, kind: 'mine' | 'refine', pending: TxJob[], now: number) {
  const mining = kind === 'mine', typeId = mining ? 14 : 15;
  const rig = [...p.structs.values()].find(s => s.typeId === typeId && !s.destroyed && s.locationId === p.planetId);
  const step = rig && p.steps.get(rig.id);
  const required = step?.required || (mining ? p.day?.rules?.mineSteps || 3 : p.day?.rules?.refineSteps || 6);
  const progress = step?.progress || 0;
  const view = (phase: Phase, status: string, detail = '') => ({ kind, typeId, rig, step, required, progress, phase, status, detail });
  const queued = pending.some(j => j.msgs.some(m =>
    (m.typeUrl.endsWith('.MsgStructBuildInitiate') && Number(m.value.structTypeId) === typeId)
    || (rig && m.value.structId === rig.id)));
  if (queued) return view('ordered', 'Order sent');
  if (!rig) return view('missing', 'Build rig');
  if (!rig.built) return view('building', 'Building');
  if (!step || step.structId !== rig.id || step.playerId !== p.playerId || step.planetId !== p.planetId ||
      !p.day || !(Number(p.day.deadline) * 1000 > now)) return view('sync', 'Checking shift');
  if (step.solvedToday) return view('done', 'Done today');
  if (p.gridPending) return view('sync', 'Checking station power');
  const blocked=(reason:string)=>view('blocked','Shift held',
    reason==='bound_elsewhere'?'Another rig has this shift.':
    reason==='building'?'Finish construction first.':
    reason==='destroyed'?'This rig was destroyed.':
    reason==='no_ore'?(mining?'Vein empty.':'Mine ore to feed the refinery.'):
    reason==='invalid_location'?'Check the rig on your current world.':'Check this shift again.');
  if (step.online) {
    // A visiting fleet blocks submission. Eligible rigs can still start work.
    if (step.underRaid || step.submissionBlocker === 'under_raid') return view('held', 'Under raid');
    if (step.submissionBlocker && step.submissionBlocker !== 'activation_block') return blocked(step.submissionBlocker);
    return view('running', 'In progress');
  }
  if (step.activationBlocker === 'no_ore') return view('empty', mining ? 'Vein empty' : 'Needs ore');
  if (step.activationBlocker) return blocked(step.activationBlocker);
  if (rig.online) return view('sync', 'Reading rig');
  const reason = powerReason(p, rig);
  if (reason) return view('power', 'Check power', reason);
  return view('ready', 'Start step');
}
export type Run = ReturnType<typeof rigRun>;

/** A visit resumes at a live fight, a threatened run, or the next useful job.
 * An explicit selection always wins. Running or finished rigs free the player to explore. */
export function focusTrack(p: PlayerState, mine: Run, refine: Run): Track {
  if (p.fleet?.status === 'away') return 'raid';
  if (refine.phase === 'ready' || refine.phase === 'held' || (p.ore && refine.phase === 'missing')) return 'refine';
  if (['ready', 'missing', 'building', 'ordered', 'held'].includes(mine.phase)) return 'mine';
  if (refine.phase === 'missing' || refine.phase === 'running') return 'refine';
  return 'mine';
}
