/** A single local exchange. Only the ordered inputs travel. The viewer
 * rebuilds both the lead-in and the result, never trusting a shared score.
 * All ids here are simulator ids, never handles to a real commander. */
import { AMBITS, AMBIT_NAME, WEAPON_SYSTEMS, hasWeapon, weaponLabel, type Ambit, type WeaponSystem } from '../data/catalogue';
import { Chain, type AttackDetail, type Block, type Msg } from './chain';
import { MAX_TURN_CODE } from '../game/turnLinks';
import { CPU, YOU, chainSetup, decodeReplay, encodeReplay, unitId, validate, type ReplayCode, type Side, type Unit } from './fleets';

export interface Choice {
  label: string;
  detail: string;
  actor: string;
  target: string;
  msg: Msg | null;
}

export interface Exchange {
  chain: Chain;
  block: Block;
  changes: { id: string; before: number; after: number }[];
  success: boolean;
  summary: string;
  reason: string;
}

interface Mission {
  before: Chain;
  focus: string;
  /** On defence keep at least this much hull. On offence leave at most this much. */
  threshold: number;
}

export interface Turn extends Mission {
  code: string;
  title: string;
  goal: string;
  intel: string;
  replay: ReplayCode;
  height: number;
  original: Exchange;
  originalMsg: Msg | null;
  originalLabel: string;
  choices: Choice[];
  replace: boolean;
}

const attack = (operatingStructId: string, target: string, weaponSystem: WeaponSystem = 'primaryWeapon'): Msg =>
  ({ '@type': '/structs.structs.MsgStructAttack', operatingStructId, targetStructId: [target], weaponSystem });
const guard = (defenderStructId: string, protectedStructId: string): Msg =>
  ({ '@type': '/structs.structs.MsgStructDefenseSet', defenderStructId, protectedStructId });
const move = (structId: string, ambit: Ambit): Msg =>
  ({ '@type': '/structs.structs.MsgStructMove', structId, locationType: 'fleet', slot: 0, ambit });
const charge = { player: 9, computer: 9 };

function unit(side: Side, type: number, ambit: Ambit, health?: number): Unit {
  return { id: unitId(side, type, ambit, 0), side, type, ambit, health, protects: null, slot: 0 };
}

export const TURNING_CASES = [
  { id: 'intercept', title: 'Last Light', goal: 'Save your flagship.',
    intel: 'Starfighter locked on. You have 2 HP left.' },
  { id: 'riptide', title: 'Riptide', goal: 'Break the missile lock.',
    intel: 'A SAM Launcher is tracking your flagship. Its missiles reach Air and Space.' },
  { id: 'crossfire', title: 'Crossfire', goal: 'Destroy the enemy flagship.',
    intel: 'Their Command Ship is climbing to Space. You have one shot before it leaves Air.' },
] as const;

type Row = ReplayCode['txs'][number];
const order = (height: number, signer: string, msg: Msg): Row => ({ height, signer, msg });

/** Authored drills use exactly the same block execution as a pilot's
 * challenge. A case id is a permanent shortcut to its script. */
function lesson(info: typeof TURNING_CASES[number]): Turn {
  const { id, title } = info;
  const units = id === 'intercept' ? [
    unit('player', 1, 'space', 2), unit('player', 3, 'space'),
    unit('computer', 1, 'space', 3), unit('computer', 3, 'space'),
  ] : id === 'riptide' ? [
    unit('player', 1, 'air', 2), unit('player', 9, 'land'),
    unit('computer', 1, 'land'), unit('computer', 10, 'land'),
  ] : [
    unit('player', 1, 'land'), unit('player', 11, 'water'),
    unit('computer', 1, 'water', 4), unit('computer', 6, 'air'),
  ];
  const seed = id === 'intercept' ? 'return' : id;
  const { setup, idMap } = chainSetup(units, seed, charge);
  const [me, ally, foe, threat] = units.map(u => idMap[u.id]);
  const before = new Chain(setup);
  const start = before.height;
  const txs: Row[] = [];
  const choices = id === 'intercept' ? [attack(ally, foe), guard(ally, me), attack(ally, threat)]
    : id === 'riptide' ? [move(me, 'water'), move(me, 'space'), guard(ally, me)]
    : [attack(ally, threat, 'secondaryWeapon'), guard(ally, me), attack(ally, foe, 'secondaryWeapon')];

  // The earlier volley and change of layer explain why the Cruiser now
  // needs its second weapon. Leave three blocks for the next move.
  if (id === 'crossfire') {
    txs.push(order(start + 1, YOU.id, attack(ally, foe)), order(start + 2, CPU.id, move(foe, 'air')));
    for (let i = 1; i <= 4; i++) advance(before, txs.filter(t => t.height === start + i));
  }
  const height = before.height + 1;
  txs.push(order(height, YOU.id, choices[id === 'riptide' ? 2 : 0]),
    order(height, CPU.id, id === 'crossfire' ? move(foe, 'space') : attack(threat, me)));
  const replay = { units, start, seed, title, txs, end: height };
  const mission = { before, focus: id === 'crossfire' ? foe : me, threshold: id === 'crossfire' ? 0 : 1 };
  return compose(id, replay, mission, info.title, info.goal, info.intel, choices.map(msg => describe(before, msg)));
}

/** Chain.fork normally salts rolls for AI experiments. Here the prefix,
 * nonces, seed and execution height must be identical on every attempt. */
function copy(chain: Chain): Chain {
  const out = chain.fork('turn');
  out.seed = chain.seed;
  return out;
}

function advance(chain: Chain, rows: Row[]): Block {
  for (const tx of rows) chain.submit(tx.signer, tx.msg);
  return chain.produceBlock();
}

function name(c: Chain, id: string): string {
  const s = c.structs[id];
  if (!s) return 'ship';
  if (c.isCommand(s)) return 'flagship';
  const duplicate = Object.values(c.structs).some(o => o !== s && o.owner === s.owner && o.typeId === s.typeId && !c.isDestroyed(o));
  return c.typeOf(s).type + (duplicate ? ' ' + (s.slot + 1) : '');
}

function describe(c: Chain, msg: Msg | null): Choice {
  const own = c.fleets[YOU.fleetId].commandStruct!;
  if (!msg) return { msg, actor: own, target: '', label: 'Hold fire', detail: 'Give no order this block' };
  const actor = 'operatingStructId' in msg ? msg.operatingStructId : 'defenderStructId' in msg ? msg.defenderStructId : msg.structId;
  const a = c.structs[actor];
  const source = a && c.isCommand(a) ? 'Flagship' : name(c, actor);
  const choice = (label: string, detail: string, target = '') => ({ actor, target, label, detail, msg });
  switch (msg['@type']) {
    case '/structs.structs.MsgStructAttack': {
      const id = msg.targetStructId[0];
      const weapon = a ? weaponLabel(c.typeOf(a), msg.weaponSystem) : 'Weapon';
      return choice('Fire on ' + name(c, id), source + ' · ' + weapon, id);
    }
    case '/structs.structs.MsgStructDefenseSet':
      return choice('Guard ' + name(c, msg.protectedStructId), source + (a ? ' · ' + AMBIT_NAME[a.ambit] : ''), msg.protectedStructId);
    case '/structs.structs.MsgStructMove': return choice('Move to ' + AMBIT_NAME[msg.ambit], source + (a ? ' · From ' + AMBIT_NAME[a.ambit] : ''));
    case '/structs.structs.MsgStructDefenseClear': return choice('Stand down', source);
    case '/structs.structs.MsgStructStealthActivate': return choice('Hide', source);
    case '/structs.structs.MsgStructStealthDeactivate': return choice('Reveal', source);
    case '/structs.structs.MsgStructActivate': return choice('Power up', source);
    case '/structs.structs.MsgStructDeactivate': return choice('Power down', source);
  }
}

/** Replace the existing player order in place. A block with no player
 * order is a what-if about acting first. Holding omits just that slot. */
function branch(rows: Row[], msg: Msg | null): Row[] {
  const at = rows.findIndex(t => t.signer === YOU.id);
  const result = rows.slice();
  result.splice(Math.max(0, at), Number(at >= 0), ...(msg ? [order(rows[0].height, YOU.id, msg)] : []));
  return result;
}

function resolve({ before, focus, threshold }: Mission, rows: Row[]): Exchange {
  const chain = copy(before);
  const block = advance(chain, rows);
  const changes: Exchange['changes'] = [];
  for (const s of Object.values(before.structs)) {
    const after = chain.structs[s.id]?.health ?? 0;
    if (s.health !== after) changes.push({ id: s.id, before: s.health, after });
  }
  const ally = before.structs[focus].owner === YOU.id;
  const hp = chain.structs[focus].health;
  const success = ally ? hp >= threshold : hp <= threshold;
  const summary = (ally ? 'Your ' : 'Enemy ') + name(before, focus) + (hp ? ' · ' + hp + ' HP' : ' destroyed');
  return { chain, block, changes, success, summary, reason: explain(before, block, focus) };
}

/** Describe an observed interaction, even if the counterfactual invalidates
 * the second order. Projectile rows carry the total only on the last hit. */
function explain(c: Chain, b: Block, focus: string): string {
  const rival = b.txs.find(t => t.signer === CPU.id);
  if (rival && !rival.ok) {
    const m = rival.msg;
    if (rival.error?.endsWith('out_of_range')) return 'Their weapon could no longer reach the target.';
    if (rival.error?.endsWith('is destroyed')) return 'Their ship fell before it could act.';
    if (m['@type'] === '/structs.structs.MsgStructAttack') return 'The return shot could not be fired.';
  }
  const hits = b.events.flatMap(e => e.category === 'struct_attack' ? (e.detail as AttackDetail).eventAttackShotDetail : []);
  const hit = hits.slice().reverse().find(h => h.targetStructId === focus);
  if (hit?.blocked) {
    const counter = hit.targetCounterDestroyedAttacker ? ' Counterfire finished the attacker.' : '';
    return 'The ' + hit.blockedByStructType + ' intercepted the volley.' + counter;
  }
  if (hit?.evaded) return 'The target evaded the attack.';
  if (hit?.eventAttackDefenderCounterDetail?.some(d => d.counterDestroyedAttacker))
    return 'A guard destroyed the attacker before the shot landed.';
  if (hit?.damageReduction) return 'Armour absorbed ' + hit.damageReduction + ' damage.';
  const guardOrder = b.txs.find(t => t.ok && t.msg['@type'] === '/structs.structs.MsgStructDefenseSet')?.msg;
  if (hit?.damage && guardOrder?.['@type'] === '/structs.structs.MsgStructDefenseSet' && guardOrder.protectedStructId === focus &&
    c.structs[guardOrder.defenderStructId]?.ambit !== c.structs[focus].ambit) return 'Guards can only block in the same layer as their target.';
  if (hit) return 'The volley dealt ' + (hit.damage ?? 0) + ' damage.' + (hit.targetCountered ? ' The target fired back.' : '');
  if (hits.some(h => h.targetCountered || h.eventAttackDefenderCounterDetail?.length)) return 'The attack drew counterfire.';
  if (rival?.ok && rival.msg['@type'] === '/structs.structs.MsgStructMove')
    return 'The enemy reached ' + AMBIT_NAME[rival.msg.ambit] + '.';
  return 'No direct hit on the ' + name(c, focus) + '.';
}

function compose(code: string, replay: ReplayCode, mission: Mission, title: string, goal: string, intel: string, choices: Choice[]): Turn {
  const height = mission.before.height + 1;
  const rows = replay.txs.filter(t => t.height === height);
  const originalMsg = rows.find(t => t.signer === YOU.id)?.msg ?? null;
  const originalLabel = describe(mission.before, originalMsg).label;
  return { ...mission, code, replay, height, title, goal, intel, choices, original: resolve(mission, rows),
    originalLabel, originalMsg, replace: !!originalMsg };
}

export function playTurn(turn: Turn, msg: Msg | null): Exchange {
  const rows = turn.replay.txs.filter(t => t.height === turn.height);
  return resolve(turn, branch(rows, msg));
}

/** One decision per pilot per block, up to the simulator's hard stop.
 * Shorter bounds than the general replay viewer keep shared links cheap
 * to inspect, including a hostile replay full of failed transactions. */
const LIMIT = 120;

/** Canonicalize incoming challenges and finished simulator battles alike.
 * Strip end banners, honours, scenario titles and pilot names. */
function publicReplay(r: ReplayCode): string | null {
  if (r.start !== 1000 || !r.units.length || r.units.length > 34 || r.units.some(u => !AMBITS.includes(u.ambit)) || validate(r.units)
    || !r.txs.length || r.txs.length > LIMIT * 2 || !r.seed || r.seed.length > 200) return null;
  let previous = r.start, signer = '', count = 0;
  for (const t of r.txs) {
    if (t.height !== previous) count = 0;
    if (!Number.isInteger(t.height) || t.height <= r.start || t.height > r.start + LIMIT || t.height < previous ||
      (t.signer !== YOU.id && t.signer !== CPU.id) || ++count > 2 || (count === 2 && signer === t.signer)) return null;
    previous = t.height;
    signer = t.signer;
  }
  // A standoff may run well beyond the last order. Keep that duration
  // for full playback, but never take a reported winner as an input.
  const decision = r.stalemate && r.end && Number.isInteger(r.end) && r.end >= previous && r.end <= r.start + LIMIT ?
    { end: r.end, stalemate: r.stalemate } : {};
  const encoded = encodeReplay({ units: r.units, start: r.start, seed: r.seed, txs: r.txs, ...decision });
  return encoded.length < MAX_TURN_CODE - 6 ? encoded : null;
}

export function openTurn(code: string): Turn | null {
  const lessonInfo = TURNING_CASES.find(item => item.id === code);
  if (lessonInfo) return lesson(lessonInfo);
  if (typeof code !== 'string' || code.length > MAX_TURN_CODE) return null;
  const parts = /^T([1-9]\d{0,2})\.(R[\w-]+)$/.exec(code);
  if (!parts || Number(parts[1]) > LIMIT) return null;
  const replay = decodeReplay(parts[2]);
  if (!replay || publicReplay(replay) !== parts[2]) return null;
  return findTurn(replay, parts[2], replay.start + Number(parts[1]));
}

/** Height names the block about to execute, not the frozen frame. */
export function turnFromReplay(replay: ReplayCode, height?: number): Turn | null {
  let encoded: string | null;
  try { encoded = publicReplay(replay); } catch { return null; }
  if (!encoded) return null;
  const r = decodeReplay(encoded);
  if (!r || publicReplay(r) !== encoded) return null;
  return findTurn(r, encoded, height);
}

interface Moment { before: Chain; rows: Row[]; rank: number; focus: string }

/** Rank by actual hull loss. A decoy ending supplied in the URL cannot
 * pick the pivotal shot, and a failed transaction still occupies its turn. */
function findTurn(replay: ReplayCode, encoded: string, height?: number): Turn | null {
  const chain = new Chain(chainSetup(replay.units, replay.seed, charge).setup);
  const moments: Moment[] = [];
  let i = 0;
  while (i < replay.txs.length) {
    const h = replay.txs[i].height;
    if (height != null && h > height) break;
    if (chain.fleetsAtBattle().length !== 2) break;
    while (chain.height < h - 1) chain.produceBlock();
    const first = i;
    while (replay.txs[i]?.height === h) i++;
    const rows = replay.txs.slice(first, i);
    const before = copy(chain);
    advance(chain, rows);
    if (height != null && height !== h) continue;
    let rank = 0, focus = '';
    for (const s of Object.values(before.structs)) {
      const current = chain.structs[s.id];
      if (!current || current.health >= s.health) continue;
      // A deliberate strike is a better decision than incidental recoil.
      const hit = rows.some(t => t.msg['@type'] === '/structs.structs.MsgStructAttack' && t.msg.targetStructId.includes(s.id));
      const score = (chain.isCommand(s) ? 100 : 0) + (chain.isDestroyed(current) ? 40 : 0)
        + (s.owner === YOU.id ? 10 : 0) + (hit ? 20 : 0) + s.health - current.health;
      if (score > rank) { rank = score; focus = s.id; }
    }
    if (!focus) {
      const incoming = rows.find(r => r.signer === CPU.id)?.msg;
      focus = incoming?.['@type'] === '/structs.structs.MsgStructAttack' ? incoming.targetStructId[0] : chain.fleets[CPU.fleetId].commandStruct!;
    }
    if (!before.structs[focus] || before.isDestroyed(before.structs[focus])) continue;
    moments.push({ before, rows, rank, focus });
  }
  // An enemy that already fired first may have left the pilot no choice.
  // Try earlier moments rather than inventing a chance to beat that order.
  moments.sort((a, b) => b.rank - a.rank || b.before.height - a.before.height);
  for (const m of moments.slice(0, 8)) {
    const result = playable(m, replay, encoded);
    if (result) return result;
  }
  return null;
}

/** A small menu of actual weapons, guards and changes of layer. Resolve
 * every candidate in its real slot before offering it, including charges,
 * guards, damage, failed enemy actions and the original random stream. */
function options({ before: c, focus, rows }: Moment): (Msg | null)[] {
  const own = c.structs[c.fleets[YOU.fleetId].commandStruct!];
  const other = c.structs[c.fleets[CPU.fleetId].commandStruct!];
  const allies = Object.values(c.structs).filter(s => s.owner === YOU.id && c.isOnline(s));
  const ward = c.structs[focus].owner === YOU.id ? c.structs[focus] : own;
  const original = rows.find(t => t.signer === YOU.id)?.msg;
  const enemy = rows.find(t => t.signer === CPU.id)?.msg;
  const list: (Msg | null)[] = original ? [original] : [];
  for (const layer of AMBITS) if (layer !== own.ambit) list.push(move(own.id, layer));
  const escorts = allies.filter(s => s !== ward && c.canDefend(s) && s.protectedStructId !== ward.id);
  escorts.sort((a, b) => Number(b.ambit === ward.ambit) - Number(a.ambit === ward.ambit));
  for (const s of escorts.slice(0, 2)) list.push(guard(s.id, ward.id));
  const targets = new Set([focus, other.id]);
  if (enemy?.['@type'] === '/structs.structs.MsgStructAttack') targets.add(enemy.operatingStructId);
  for (const s of Object.values(c.structs)) if (s.owner === CPU.id && !c.isDestroyed(s)) targets.add(s.id);
  for (const target of targets) {
    const to = c.structs[target];
    if (!to || to.owner !== CPU.id || c.isDestroyed(to)) continue;
    let n = 0;
    for (const actor of allies) for (const w of WEAPON_SYSTEMS) {
      if (n >= 3 || !hasWeapon(c.typeOf(actor), w) || c.canAttack(actor, to, w)) continue;
      list.push(attack(actor.id, target, w));
      n++;
    }
    if (list.length >= 12) break;
  }
  list.push(null);
  return list;
}

function playable(m: Moment, replay: ReplayCode, encoded: string): Turn | null {
  const { before, focus, rows } = m;
  const unit = before.structs[focus];
  const defend = unit.owner === YOU.id;
  const generated = new Set<string>();
  const candidates: { choice: Choice; hp: number }[] = [];
  for (const msg of options(m)) {
    const choice = describe(before, msg);
    const key = choice.label + '/' + choice.detail;
    if (generated.has(key)) continue;
    generated.add(key);
    const result = copy(before);
    const block = advance(result, branch(rows, msg));
    if (msg && !block.txs.find(t => t.signer === YOU.id)?.ok) continue;
    candidates.push({ choice, hp: result.structs[focus].health });
  }
  const hulls = candidates.map(c => c.hp);
  const high = Math.max(...hulls), low = Math.min(...hulls);
  if (candidates.length < 2 || high === low) return null;
  const threshold = defend ? high : low;
  const target = name(before, focus);
  const goal = defend ? (low === 0 ? 'Save your ' + target + '.' : 'Keep your ' + target + ' at ' + high + ' HP.')
    : low === 0 ? 'Destroy the enemy ' + target + '.' : 'Reduce the enemy ' + target + ' to ' + low + ' HP.';
  const mission = { before, focus, threshold: defend && low === 0 ? 1 : threshold };

  // Contrast two attack vectors when on offence. Defensive situations
  // offer a mix of evasions, guards and strikes on the incoming threat.
  const best = candidates.find(c => c.hp === threshold)!;
  const attackOrder = (v: typeof best) => v.choice.msg?.['@type'] === '/structs.structs.MsgStructAttack';
  const misses = candidates.filter(c => c.hp === (defend ? low : high));
  const worst = misses.find(attackOrder) ?? misses[0];
  const rest = candidates.filter(c => c !== best && c !== worst);
  const distractors = rest.filter(c => defend ? c.hp < mission.threshold : c.hp > mission.threshold);
  const pool = distractors.length ? distractors : rest;
  const type = (v: typeof best) => v.choice.msg?.['@type'];
  const third = (!defend && pool.find(attackOrder))
    || pool.find(c => c.choice.msg && type(c) !== type(best) && type(c) !== type(worst)) || pool[0];
  const selected = third ? [worst, best, third] : [worst, best];
  const height = before.height + 1;
  const spin = (height + replay.seed.length) % selected.length;
  const choices = selected.slice(spin).concat(selected.slice(0, spin)).map(c => c.choice);
  const code = 'T' + (height - replay.start) + '.' + encoded;
  return compose(code, replay, mission, 'Fleet encounter', goal, briefing(m), choices);
}

function briefing({ before, rows }: Moment): string {
  const incoming = rows.find(t => t.signer === CPU.id)?.msg;
  if (!incoming) return 'One order. The enemy has no orders this block.';
  const first = rows.length > 1 && rows[0].signer === CPU.id;
  const timing = first ? 'They act first.' : 'You act first.';
  if (incoming['@type'] === '/structs.structs.MsgStructAttack')
    return 'Enemy ' + name(before, incoming.operatingStructId) + ' targets your ' + name(before, incoming.targetStructId[0]) + '. ' + timing;
  return 'Enemy order · ' + describe(before, incoming).label + '. ' + timing;
}
