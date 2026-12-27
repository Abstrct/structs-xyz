/** Black Sunrise. The two scans, dock times and mission brief are fiction.
 * The shipyard uses catalogue reach. The flight is a real simulator block.
 * Only the choices are saved. Rebuild every outcome, including on resume. */
import { AMBITS, AMBIT_NAME, ambitsOf, typeOf, type Ambit } from '../data/catalogue';
import { CPU, chainSetup, unitId, type Side, type Unit } from '../sim/fleets';
import { playTurn, turnFromReplay } from '../sim/turning';
import { uid, type Operation } from './campaign';
import { canHit } from './practice';

export const contacts = [
  { id: 'sim-2', name: 'Lyra', ore: 8, slots: 1, threat: 3, flight: 'space' },
  { id: 'sim-3', name: 'Cinder', ore: 6, slots: 2, threat: 10, flight: 'air' },
] as const;

function design(id: number, wait: number) {
  const type = typeOf(id);
  const from = ambitsOf(type.possibleAmbit)[0];
  const reach = AMBITS.filter(a => canHit(type, from, a));
  return { id, name: type.type, wait, reach, layers: reach.map(a => AMBIT_NAME[a]).join(' + ') };
}

export const yard = [design(3, 8), design(9, 0), design(4, 0)];

function unit(side: Side, type: number, ambit: Ambit, health?: number): Unit {
  return { id: unitId(side, type, ambit, 0), side, type, ambit, slot: 0, protects: null, health };
}

/** A six-case flight recorder. Use the unmodified incoming shot as the
 * original so the next pilot can compare any answer against the same attack. */
export function intercept(route: number, design: number) {
  const target = contacts[route], hull = yard[design];
  const enemy = typeOf(target.threat);
  const layer = ambitsOf(enemy.possibleAmbit)[0];
  const units = [
    unit('player', 1, target.flight, 2),
    unit('player', hull.id, ambitsOf(typeOf(hull.id).possibleAmbit)[0]),
    unit('computer', 1, 'water'),
    unit('computer', enemy.id, layer),
  ];
  const seed = route ? 'sunrise-2' : 'sunrise';
  const { idMap } = chainSetup(units, seed, { player: 9, computer: 9 });
  const turn = turnFromReplay({ units, seed, start: 1000, txs: [{ signer: CPU.id, height: 1001,
    msg: { '@type': '/structs.structs.MsgStructAttack', operatingStructId: idMap[units[3].id],
      targetStructId: [idMap[units[0].id]], weaponSystem: 'primaryWeapon' } }] });
  if (!turn) throw Error('This flight is unavailable. Try another escort.');
  const incoming = AMBITS.filter(a => canHit(enemy, layer, a)).map(a => AMBIT_NAME[a]).join(' + ');
  return { target, enemy, layer, hull, turn, incoming };
}

export function trial(path: number[]) {
  const flight = intercept(path[0], path[1]);
  const { target, hull, layer, turn } = flight;
  const order = turn.choices[path[2]];
  const result = playTurn(turn, order.msg);
  // The visitor arrives at 05:08. The five-minute trial runs after fitting.
  const minutes = hull.wait + 5;
  const slots = target.slots - Number(minutes >= 8);
  const covered = hull.reach.includes(layer);
  const risk = !slots ? 'Another fleet took the last slot.' : !covered
    ? hull.name + ' weapons cannot reach ' + AMBIT_NAME[layer] + '.' : !result.success
      ? 'The flagship fell in the trial.' : '';
  return { ...flight, order, result, slots, covered, risk, minutes };
}

export function outcome(path: number[]) {
  const run = trial(path);
  const { risk, target, hull, slots, covered, result, order, layer, enemy } = run;
  const hold = path[3] === 1;
  const success = hold === !!risk;
  const title = hold ? risk ? 'Fleet safe' : 'Window missed' : risk ? 'Sortie denied' : 'Approach clear';
  const ending = hold
    ? risk ? risk + ' You kept the fleet home.' : 'The route was open. We waited until the window closed.'
    : risk ? risk + ' Flight control stopped the launch.' : 'You cleared the approach. The crew can make a run for ' + target.ore + ' ore.';
  const reason = covered ? 'can cover ' : 'cannot cover ';
  const report = [
    target.name + ' · ' + target.ore + ' ore. ' + enemy.type + ' in ' + AMBIT_NAME[layer] + '.',
    hull.name + ' ' + reason + AMBIT_NAME[layer] + '. ' + (hull.wait ? 'We waited eight minutes for the dock.' : 'Ready at the dock.'),
    order.label + '. ' + result.reason,
    'Last scan · ' + slots + (slots === 1 ? ' slot' : ' slots') + ' open. ' + (hold ? 'Hold the fleet.' : 'Request launch.'),
  ];
  return { ...run, title, ending, success, report, hold };
}

export function chapter(path: number[], author: string): Operation {
  const { target, layer, hull, turn, hold, report, ending } = outcome(path);
  const at = Date.now() - 4;
  const world = target.id;
  const entry = (id: string, index: number, parent?: string) => ({ id, at: at + index, world, author, parent, note: report[index] });
  return {
    id: uid(), title: 'Black Sunrise · ' + target.name, emblem: 1, world: 'sim-1', at,
    goal: 'Find a route to six ore before dawn. Keep the flagship safe.',
    entries: [
      { ...entry('scan', 0), role: 'scout' },
      { ...entry('fit', 1, 'scan'), role: 'maker', world: 'sim-5', hull: hull.id, layer: hull.reach.includes(layer) ? layer : hull.reach[0] },
      { ...entry('flight', 2, 'fit'), role: 'pilot', turn: turn.code, choice: path[2],
        note: 'Flight test over ' + target.name + '. Two hull points left. Save the flagship in one order.' },
      { ...entry('bridge', 3, 'flight'), role: 'captain', call: hold ? 'hold' : 'review', note: report[3] + ' ' + ending },
      { ...entry('next', 4, 'bridge'), role: 'captain', request: 'pilot', turn: turn.code, choice: path[2],
        note: 'Fly our approach to ' + target.name + ' with the ' + hull.name + '. What order would you give and why?' },
    ],
  };
}

type Progress = { path: number[]; campaign?: string };
const temporary = new Map<string, Progress>();
const key = (scope: string) => 'xyz.sunrise.1:' + scope;

export function resumeSunrise(scope: string): Progress {
  const unsaved = temporary.get(scope);
  if (unsaved) return unsaved;
  try {
    const raw = localStorage.getItem(key(scope));
    if (raw && raw.length < 160) {
      const { path, campaign } = JSON.parse(raw);
      if (Array.isArray(path) && path.length <= 4 && path.every((x, i) =>
        Number.isInteger(x) && x >= 0 && x < [contacts.length, yard.length, 3, 2][i])) {
        const saved = path.length === 4 && typeof campaign === 'string' && /^[\w-]{16}$/.test(campaign);
        return { path, ...(saved && { campaign }) };
      }
    }
  } catch { /* Storage is optional. */ }
  return { path: [] };
}

export function saveSunrise(scope: string, progress: Progress) {
  try {
    localStorage.setItem(key(scope), JSON.stringify(progress));
    temporary.delete(scope);
    return true;
  } catch {
    temporary.set(scope, progress);
    return false;
  }
}
