/** The same decision is displayed in Operations and consumed by the signer.
 * Computing one never queues a message, requests a key or fetches a planet. */
import { lcd, num } from '../chain/lcd';
import { live } from '../chain/live';
import { rigKind, typeOf, type StructType } from '../data/catalogue';
import { inactiveStep } from '../wallet/productionReview';
import type { StepReview } from '../wallet/orderReview';
import { txq, type TxJob } from '../wallet/queue';
import type { VaultAccount } from '../wallet/vault';
import { wallet } from '../wallet/wallet';
import { act, buildBlock, formatDraw, reservedSlots } from './actions';
import { currentReading } from './bridge';
import { formatDecimal } from './economy';
import { empire, type OwnedStruct, type PlayerState } from './empire';
import { powered, readPower } from './gridPower';
import { LOADOUTS, sameAccount, type Doctrine, type Replicants, type Role } from './replicants';

type Blocker='power'|'fleet'|'raid'|'report'|'placement';
export type Decision = { text: string } & (
  { kind: 'blocked';reason:Blocker;buildShortfall?:bigint } |
  { kind: 'hold' | 'explore' } |
  { kind: 'power'; unit: OwnedStruct; review?: StepReview } |
  { kind: 'build'; type: StructType; layer: string; slot: number } |
  { kind: 'sail'; target: string } |
  { kind: 'sweep'; target: string; amount: bigint }
);
const blocked = (text: string,reason:Blocker='report'): Decision => ({ kind: 'blocked', text, reason });
const hold = (text: string): Decision => ({ kind: 'hold', text });
export const roleOf = (a: VaultAccount): Role => a.role === 'raider' || a.role === 'bait' ? a.role : 'productive';
const readings=(p:PlayerState)=>[...p.steps.values()].filter(s=>s.playerId===p.playerId &&
  s.planetId===p.planetId && !p.retainedSteps?.has(s.structId));

function spent(world: PlayerState['planet']) {
  // A failed or incomplete read must never look like an empty planet.
  return world?.Planet.status === 'complete' || world?.gridAttributes?.ore === '0';
}
const homeFleet=(p:PlayerState,f:PlayerState['fleet'])=>f && f.id===p.fleetId && f.owner===p.playerId &&
  f.status==='onStation' && f.locationId===p.planetId;

export function powerChoice(p: PlayerState, unit: OwnedStruct, now: number): Decision | undefined {
  if (!unit.built || unit.online || unit.destroyed || !unit.type || !p.online ||
      !powered(p,unit.type.passiveDraw)) return;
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
  if (p.gridPending) return blocked('Checking station power.');
  if (!p.online) return blocked('Restore power to the colony.','power');
  if (!p.planetId) return { kind: 'explore', text: 'Claim first planet' };
  const home = p.planet?.Planet;
  if (!home || home.id !== p.planetId || home.owner !== p.playerId) return blocked('Check home planet');
  if (p.ore === 0 && spent(p.planet)) {
    if (homeFleet(p,p.fleet)) return { kind: 'explore', text: `Leave spent planet ${p.planetId} · claim a new world` };
    // A raider with a standing recall can still bring its fleet home.
    if (role!=='raider' || d.rally || p.fleet?.status!=='away') return blocked('Fleet needed at home to explore','fleet');
  }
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
      const short = p.load + p.structsLoad + BigInt(type.buildDraw) - p.capacity - p.connectionCapacity;
      if (short > 0n) return { kind:'blocked', reason:'power', buildShortfall:short,
        text:`${type.defaultCosmeticName || type.type} needs ${formatDraw(Number(short))} more · ${formatDraw(type.buildDraw)} to build` };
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
    return blocked('Away at ' + fleet.locationId + ' · recall before rally','fleet');
  }
  if (role === 'productive' && primary !== p.playerId && /^1-[1-9]\d*$/.test(primary)) {
    const amount = p.alpha - BigInt(Math.round(d.sweepAbove * 1e6));
    if (amount > 100_000n) return { kind: 'sweep', target: primary, amount, text: `Send ${formatDecimal(amount, 6)} alpha to ${primary}` };
  }
  if (underway) return hold('Building ' + (underway.type?.type || underway.id));
  const steps = readings(p);
  if (steps.some(v => v.underRaid)) return blocked('Visitor holds production','raid');
  if (steps.length!==p.steps.size) return blocked('Waiting for production readings');
  if (steps.some(v => v.online)) return hold(role === 'bait' ? 'Mining · accumulating bait' : 'Working on today’s steps');
  if (steps.length && steps.every(v => v.solvedToday || v.activationBlocker === 'no_ore')) return hold('No further steps today');
  if (!p.fleet) return blocked('Waiting for the fleet report');
  return blocked(why || 'Check space and daily production',why?'fleet':'placement');
}

// The review list prioritises evidence over ordinary waits. These ranks
// change presentation only, never whether dispatchNext can send an order.
export const triage={
  unknown:'Unconfirmed orders', account:'Check account', interrupted:'Orders interrupted',
  failed:'Orders refused', raid:'Under raid', power:'Power needed', fleet:'Fleet needs orders',
  placement:'Check production', report:'Waiting for readings', working:'Open orders',
  paused:'Paused', routine:'On watch',
} as const;
export type Triage=keyof typeof triage;

export function preview(engine: Replicants, a: VaultAccount, role = roleOf(a)) {
  const p = a.playerId ? empire.players.get(a.playerId) : undefined;
  const d = engine.doctrine;
  const paused = engine.paused(a);
  const enabled = a.index === 0 ? d.commanderAutopilot : d.enabled;
  const pending = txq.active.filter(j => j.account === a.index && (!j.signer || j.signer === a.address));
  // Other work at the same signing index blocks the helper. Never display
  // another player's order as this colony's work, even after a role swap.
  const jobs = pending.filter(j => !!a.playerId && j.playerId===a.playerId && j.signer===a.address);
  const history = txq.jobs.filter(j => j.account===a.index && !!a.playerId && j.playerId===a.playerId &&
    j.signer===a.address).reverse();
  // A manual transfer can spend the same reserve as a helper. Never
  // repeat an uncertain send, even if another order has since completed.
  const last = history.find(j=>j.unknown && j.msgs?.some(m=>m.typeUrl.endsWith('Send'))) ??
    history.find(j => ['replicant', 'autopilot', 'armada'].includes(j.source));
  // A completion goes to the front of the queue for signing. Show it first
  // once confirmed, without replacing the helper decision checked below.
  history.sort((a,b)=>b.updatedAt-a.updatedAt);
  const error=engine.interruptions.get(a.address);
  const interrupted=error && error.owner===wallet.primary?.address && sameAccount(error.actor,a)?error.at:undefined;
  const until = engine.benched.get(a.address) || 0;
  const mismatch=a.role==='key' || !sameAccount(wallet.account(a.index),a) ||
    !!p && (p.account!==a.index || p.address!==a.address || p.playerId!==a.playerId);
  const stop = !a.playerId ? 'Awaiting registration'
    : mismatch ? 'Check account'
    : !p || !currentReading(p) ? 'Waiting for a fresh reading'
    : engine.births.some(b => b.index === a.index && !b.done && !b.error) ? 'Signup in progress'
    : pending.length ? 'Wait for Moves to settle'
    : last?.unknown ? 'Unknown outcome · check Moves'
    : history.some(j=>j.status==='success' && (j.updatedAt>p.readAt || (j.height || 0)>p.readHeight)) ? 'Waiting for the colony to refresh'
    : until > live.height ? 'Refused move · retry after block ' + until : '';
  const decision = p && !stop ? nextDecision(p, role, d, wallet.primary?.playerId || '', jobs, live.now()) : blocked(stop);
  const gate = paused ? 'Paused' : !enabled ? 'Orders off' : !wallet.unlocked ? 'Vault locked'
    : !txq.signerHere ? 'Another tab signs' : txq.paused ? 'Queue paused' : '';
  const raid=p && !mismatch && currentReading(p) && readings(p).some(s=>s.underRaid);
  const state:Triage=last?.unknown?'unknown':mismatch?'account':interrupted?'interrupted':
    last?.status==='failed'?'failed':raid?'raid':jobs.length?'working':paused?'paused':
      decision.kind==='blocked'?decision.reason:'routine';
  const exception=!['working','paused','report','routine'].includes(state);
  // Never attach a different colony's balance or work to this pilot.
  return { a, p:mismatch?undefined:p, role, paused, jobs, last, decision, gate, exception, state, history, interrupted, until };
}

export async function dispatchNext(engine: Replicants, a: VaultAccount) {
  const { p, decision: move, gate } = preview(engine, a);
  if (!p || gate) return;
  const source = a.index === 0 ? 'autopilot' : 'replicant';
  switch (move.kind) {
    case 'blocked': case 'hold': return;
    case 'explore': {
      const home = p.planetId;
      if (home) {
        const [world,fleet,pilot] = await Promise.all([lcd.planet(home),lcd.fleet(p.fleetId),lcd.player(p.playerId)]);
        if (pilot.Player.id!==p.playerId || pilot.Player.planetId!==home || pilot.Player.fleetId!==p.fleetId ||
            pilot.gridAttributes?.ore!=='0' || !powered(await readPower(pilot))) return;
        // A pause, lock, new player, changed planet or queued order while
        // reading invalidates this decision before any message is made.
        const now = preview(engine, a);
        if (world?.Planet.id !== home || world.Planet.owner !== p.playerId || !spent(world) || !homeFleet(p,fleet) ||
            now.gate || now.p !== p || p.planetId !== home || now.decision.kind !== 'explore') return;
      }
      act.explore(p, source);
      break;
    }
    case 'power': act.activate(p, move.unit, source, move.review); break;
    case 'build': act.build(p, move.type, move.layer, move.slot, source); break;
    case 'sail': act.fleetMove(p, move.target, source); break;
    case 'sweep': act.send(p, move.target, move.amount, source, {kind:'sweep',operator:wallet.primary!.address,
      player:p.playerId,target:move.target,amount:String(move.amount),balance:String(p.alpha)}); break;
  }
  return move.text;
}
