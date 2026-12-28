/** The same decision is displayed in Operations and consumed by the signer.
 * Computing one never queues a message, requests a key or fetches a planet. */
import { lcd, num } from '../chain/lcd';
import { live } from '../chain/live';
import { rigKind, typeOf, type StructType } from '../data/catalogue';
import { inactiveStep, type StepReview } from '../wallet/orderReview';
import { txq, type TxJob } from '../wallet/queue';
import type { VaultAccount } from '../wallet/vault';
import { wallet } from '../wallet/wallet';
import { act, buildBlock, formatDraw, reservedSlots } from './actions';
import { currentReading } from './bridge';
import { formatDecimal } from './economy';
import { empire, type OwnedStruct, type PlayerState } from './empire';
import { LOADOUTS, sameAccount, type Doctrine, type Replicants, type Role } from './replicants';

export type Decision = { text: string } & (
  { kind: 'blocked' | 'hold' | 'explore' } |
  { kind: 'power'; unit: OwnedStruct; review?: StepReview } |
  { kind: 'build'; type: StructType; layer: string; slot: number } |
  { kind: 'sail'; target: string } |
  { kind: 'sweep'; target: string; amount: bigint }
);
const blocked = (text: string): Decision => ({ kind: 'blocked', text });
const hold = (text: string): Decision => ({ kind: 'hold', text });
export const roleOf = (a: VaultAccount): Role => a.role === 'raider' || a.role === 'bait' ? a.role : 'productive';

function spent(world: PlayerState['planet']) {
  // A failed or incomplete read must never look like an empty planet.
  return world?.Planet.status === 'complete' || world?.gridAttributes?.ore === '0';
}

export function powerChoice(p: PlayerState, unit: OwnedStruct, now: number): Decision | undefined {
  if (!unit.built || unit.online || unit.destroyed || !unit.type || !p.online ||
      p.load + p.structsLoad + BigInt(unit.type.passiveDraw) > p.capacity + p.connectionCapacity) return;
  const kind = rigKind(unit.type);
  let review: StepReview | undefined;
  if (kind) {
    const step = p.steps.get(unit.id), day = p.day;
    if (!step || !day || !(Number(day.deadline) * 1000 > now) || p.retainedSteps?.has(unit.id) ||
        step.playerId !== p.playerId || step.structId !== unit.id || step.planetId !== p.planetId ||
        step.kind !== unit.typeId - 13 || !step.attempt || !inactiveStep(step) ||
        p.planet?.Planet.locationListStart || Number(p.planet?.Planet.locationListCount) > 0) return;
    review = { operator:wallet.primary?.address, kind: unit.typeId === 14 ? 'mine' : 'refine', player: p.playerId, id: unit.id, home: p.planetId,
      day: day.day, deadline: day.deadline, height: day.height, attempt: step.attempt, progress: step.progress, required: step.required };
  }
  return { kind: 'power', unit, review, text: `Power up ${unit.type.type} ${unit.id} · ${formatDraw(unit.type.passiveDraw)}` };
}

export function nextDecision(p: PlayerState, role: Role, d: Doctrine, primary: string, jobs: TxJob[], now: number): Decision {
  if (!p.planetId) return { kind: 'explore', text: 'Claim first planet' };
  const home = p.planet?.Planet;
  if (!home || home.id !== p.planetId || home.owner !== p.playerId) return blocked('Check home planet');
  if (p.ore === 0 && spent(p.planet)) return { kind: 'explore', text: `Leave spent planet ${p.planetId} · claim a new world` };
  const units = [...p.structs.values()].filter(s => !s.destroyed);
  for (const unit of units) {
    const power = powerChoice(p, unit, now);
    if (power) return power;
  }
  if (p.account === 0) return hold('Hold');
  const underway = units.find(s => !s.built);
  const why = buildBlock(p);
  if (!why && !underway) {
    const held = reservedSlots(p.playerId, jobs);
    for (const [id, layers] of LOADOUTS[role]) {
      const type = typeOf(id);
      if (!type || units.filter(s => s.typeId === id).length >= (type.buildLimit || 1)) continue;
      if (p.load + p.structsLoad + BigInt(type.buildDraw) > p.capacity + p.connectionCapacity)
        return blocked(`Needs ${formatDraw(type.buildDraw)} free to build ${type.type}`);
      const holder = (type.category === 'planet' ? home : p.fleet) as unknown as Record<string, string[] | string>;
      for (const layer of layers) {
        const slots = holder[layer] || [];
        const count = Math.max(num(holder[layer + 'Slots'] as string), slots.length);
        for (let slot = 0; slot < count; slot++) if (!slots[slot] && !held.has(`${type.category}:${layer}:${slot}`))
          return { kind: 'build', type, layer, slot, text: `Build ${type.type} · ${layer} ${slot + 1}` };
      }
    }
  }
  const fleet = p.fleet;
  if (role === 'raider' && fleet) {
    if (fleet.id !== p.fleetId || fleet.owner !== p.playerId) return blocked('Check fleet');
    const target = d.rally || p.planetId;
    if (fleet.locationId === target) return hold(d.rally ? 'On station at ' + target : 'Holding at home');
    if (fleet.status === (d.rally ? 'onStation' : 'away'))
      return { kind: 'sail', target, text: (d.rally ? 'Rally at ' : 'Return home to ') + target };
    return blocked('Away at ' + fleet.locationId + ' · recall before rally');
  }
  if (role === 'productive' && primary !== p.playerId && /^1-[1-9]\d*$/.test(primary)) {
    const amount = p.alpha - BigInt(Math.round(d.sweepAbove * 1e6));
    if (amount > 100_000n) return { kind: 'sweep', target: primary, amount, text: `Send ${formatDecimal(amount, 6)} alpha to ${primary}` };
  }
  if (underway) return hold('Building ' + (underway.type?.type || underway.id));
  const steps = [...p.steps.values()];
  if (steps.some(v => v.underRaid)) return blocked('Visitor holds production');
  if (steps.some(v => v.online)) return hold(role === 'bait' ? 'Mining · accumulating bait' : 'Working on today’s steps');
  if (steps.length && steps.every(v => v.solvedToday || v.activationBlocker === 'no_ore')) return hold('No further steps today');
  return blocked(why || 'Waiting for power, room or a fresh step');
}

export function preview(engine: Replicants, a: VaultAccount, role = roleOf(a)) {
  const p = a.playerId ? empire.players.get(a.playerId) : undefined;
  const d = engine.doctrine;
  const paused = engine.paused(a);
  const enabled = a.index === 0 ? d.commanderAutopilot : d.enabled;
  const jobs = txq.active.filter(j => j.account === a.index && (!j.signer || j.signer === a.address));
  const last = [...txq.jobs].reverse().find(j => j.signer === a.address && j.playerId === a.playerId &&
    ['replicant', 'autopilot', 'armada'].includes(j.source));
  const until = engine.benched.get(a.address) || 0;
  const stop = !a.playerId ? 'Awaiting registration'
    : a.role === 'key' || !sameAccount(wallet.account(a.index), a) || !p || p.account !== a.index || p.address !== a.address || p.playerId !== a.playerId ? 'Check account'
    : !currentReading(p) ? 'Waiting for a fresh reading'
    : engine.births.some(b => b.index === a.index && !b.done && !b.error) ? 'Signup in progress'
    : jobs.length ? 'Wait for Moves to settle'
    : last?.unknown ? 'Unknown outcome · check Moves'
    : last?.status === 'success' && last.updatedAt > p.readAt ? 'Waiting for the colony to refresh'
    : until > live.height ? 'Refused move · retry after block ' + until : '';
  const decision = p && !stop ? nextDecision(p, role, d, wallet.primary?.playerId || '', jobs, live.now()) : blocked(stop);
  const gate = paused ? 'Paused' : !enabled ? 'Orders off' : !wallet.unlocked ? 'Vault locked'
    : !txq.signerHere ? 'Another tab signs' : txq.paused ? 'Queue paused' : '';
  const exception = paused || !!stop || decision.kind === 'blocked' || last?.status === 'failed' || (!!enabled && !!gate);
  return { a, p, role, paused, jobs, last, decision, gate, exception };
}

export async function dispatchNext(engine: Replicants, a: VaultAccount) {
  const { p, decision: move, gate } = preview(engine, a);
  if (!p || gate) return;
  const source = a.index === 0 ? 'autopilot' : 'replicant';
  switch (move.kind) {
    case 'explore': {
      const home = p.planetId;
      if (home) {
        const world = await lcd.planet(home);
        // A pause, lock, new player, changed planet or queued order while
        // reading invalidates this decision before any message is made.
        const now = preview(engine, a);
        if (world?.Planet.id !== home || world.Planet.owner !== p.playerId || !spent(world) ||
            now.gate || now.p !== p || p.planetId !== home || now.decision.kind !== 'explore') return;
      }
      act.explore(p, source);
      break;
    }
    case 'power': act.activate(p, move.unit, source, move.review); break;
    case 'build': act.build(p, move.type, move.layer, move.slot, source); break;
    case 'sail': act.fleetMove(p, move.target, source); break;
    case 'sweep': act.send(p, move.target, move.amount, source); break;
  }
  return move.text;
}
