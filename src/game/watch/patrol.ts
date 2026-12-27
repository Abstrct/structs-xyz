/* Daily patrol is one fictional planet, followed from first sighting to
 * final review. All stations see the same case regardless of play order. */
import { formatPower, rngFor } from '../../core/util';
import { AMBITS, AMBIT_NAME, STRUCT_TYPES } from '../../data/catalogue';
import { roles, type Role } from './brief';
import { call, fitHull, read, yard, type Drill } from './drill';

export const DAY = 86_400_000;
export const utcDay = (now = Date.now()) => Math.floor(now / DAY);
export const PATROL_XP = 10;
export const PATROL_KEY = 'xyz.watch.patrol.v1';

// Relay v1 identifies a seeded exercise, never a result. Keep the seed
// and deck order stable when updating the story. New decks get a version.
export const relayPath = (role: Role, day: number) => '/watch/' + role + '/relay1-' + day;
export function readRelay(path: string, today = utcDay()) {
  const match = /^\/watch\/(scout|maker|captain)\/relay1-([1-9]\d{4})$/.exec(path);
  if (!match) return;
  const day = Number(match[2]);
  if (day > today || day < 18262) return; // 2020-01-01 UTC
  return { role: match[1] as Role, day };
}

function shuffled<T>(items: T[], random: () => number) {
  const deck = [...items];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

/** Keep cases with exactly one affordable counter. Ties would punish a valid
 * choice. The first layer is always the flagship and the second a guard. */
function coverageDeck() {
  const deck = [];
  for (const slot of AMBITS) {
    const ids = STRUCT_TYPES.filter(t => t.id !== 1 && fitHull(t.id, slot, [], 0)).map(t => t.id);
    for (const layer of AMBITS) for (const guard of [undefined, ...AMBITS]) {
      if (guard === layer) continue;
      const threats = guard ? [layer, guard] : [layer];
      const valid = ids.map(id => ({ id, ...fitHull(id, slot, threats, Infinity)! }))
        .filter(f => f.fits).sort((a, b) => a.peak - b.peak);
      if (!valid.length || valid[0].peak === valid[1]?.peak) continue;
      const escort = valid[0];
      const min = Math.ceil(escort.peak / 1000);
      const max = Math.min(min + 24, valid[1] ? Math.ceil(valid[1].peak / 1000) - 1 : Infinity);
      if (min <= max) deck.push({ slot, threats, escort, ids, min, max });
    }
  }
  return shuffled(deck, rngFor('watch-coverage-v1'));
}
let coverage: ReturnType<typeof coverageDeck> | undefined;

const colors = ['Amber', 'Glass', 'Copper', 'Silent', 'Golden', 'Ivory', 'Scarlet', 'Pale', 'Ash', 'Indigo', 'Silver'];
const places = ['Reef', 'Spire', 'Sound', 'Reach', 'Haven', 'Gate', 'Basin', 'Heart', 'Rock', 'Fall', 'Cape', 'Rift', 'Delta'];
// The bridge only needs the name. Build the scenario when training starts.
export const patrolName = (day: number) => colors[day % colors.length] + ' ' + places[day % places.length];
const occupied = (count: number, capacity: number) => count + ' / ' + capacity;

// A crew rotates through different assignments. Keep the story off the
// simulation's random stream so changing a line never reshuffles the cards.
const crews = ['Petrel', 'Kite', 'Rook', 'Heron', 'Puffin', 'Tern', 'Swift'];
const scenes = [
  ['Blackout', 'relight the runway'],
  ['Last ferry', 'patch a ferry hull'],
  ['Dry season', 'repair the water pumps'],
  ['Blind landing', 'replace a radar dish'],
  ['Broken tow', 'forge a new tow hook'],
  ['Cold start', 'restart the foundry'],
  ['Flood warning', 'seal a breach in the seawall'],
  ['Dead air', 'rebuild the radio mast'],
  ['Night train', 'mend a rail bridge'],
];

export function dailyPatrol(now = Date.now()) {
  const day = utcDay(now);
  const random = rngFor('watch-patrol-v1-' + day);
  const pick = <T>(options: T[]) => options[Math.floor(random() * options.length)];
  const name = patrolName(day);
  const crew = crews[day % crews.length];
  const [scene, job] = scenes[day % scenes.length];
  coverage ??= coverageDeck();
  const { slot, threats, escort, ids, min, max } = coverage[day % coverage.length];
  const layer = threats[0];
  const oldLayer = pick(AMBITS.filter(a => a !== layer));
  const other = pick(AMBITS.filter(a => !escort.reach.includes(a)));
  const watts = min + Math.floor(random() * (max - min + 1));
  // The stock and the two four-day cycles give both scouts and pilots
  // at least 28 distinct decisions before numbers can line up again.
  const ore = [4, 7, 6, 9, 5, 10, 8][day % 7];
  const oldOre = ore + [-1, 1, 2, 3][day % 4];
  const floor = ore - [2, 0, 3, 1][day % 4];
  const assignment = `${crew} needs ${floor} ore to ${job}.`;
  const capacity = pick([1, 2, 3]);
  const visitors = Math.floor(random() * (capacity + 1));
  const oldVisitors = visitors === capacity ? visitors - 1 : visitors + 1;
  const slots = (n: number) => occupied(n, capacity);
  const change = (n: number) => (n > 0 ? '+' : '') + n + ' ore';

  // The scout can be asked for a delta or a fresh count, never a guess
  // about why another player moved. Both shipyards and pilots need it.
  const [need, fact, stale, why] = pick([
    ['the ore change', change(ore - oldOre), change(oldOre - ore),
      'The count went from ' + oldOre + ' to ' + ore + '. Report the difference, even if the cause is unknown.'],
    ['how many visitor slots are open', capacity - visitors + ' free', capacity - oldVisitors + ' free',
      'Open slots = ' + capacity + ' − ' + visitors + ' = ' + (capacity - visitors) + '. An opening cannot be reserved.'],
    ['the ore count', ore + ' ore', oldOre + ' ore', 'The last scan has ' + ore + ' ore. The old count could mislead the pilot.'],
    ['the ore above our goal', ore - floor + ' extra ore', oldOre - floor + ' extra ore',
      `The scan shows ${ore} ore. Subtract the ${floor} ore goal to get ${ore - floor} extra.`],
    ['whether a slot opened or closed', visitors < oldVisitors ? '1 slot opened' : '1 slot closed',
      visitors < oldVisitors ? '1 slot closed' : '1 slot opened',
      `Free slots went from ${capacity - oldVisitors} to ${capacity - visitors}. Subtract occupied slots from capacity.`],
  ]);
  const fix = AMBIT_NAME[layer] + ' · ' + fact;
  const scout: Drill = {
    id: 'patrol-scout', title: scene,
    prompt: `${assignment} Give Lagos the new flagship layer and ${need}.`,
    readings: [read('Ore', String(ore), String(oldOre)), read('Flagship', AMBIT_NAME[layer], AMBIT_NAME[oldLayer]),
      read('Occupied', slots(visitors), slots(oldVisitors))],
    calls: shuffled([
      call(layer, fix, true, why),
      call(oldLayer, AMBIT_NAME[oldLayer] + ' · ' + fact, false, 'The flagship moved out of ' + AMBIT_NAME[oldLayer] + '. Use the latest position.'),
      call(layer, AMBIT_NAME[layer] + ' · ' + stale, false, why),
    ], random),
  };
  const maker = yard('patrol', 'Escort ' + crew, slot, threats, watts, shuffled(ids, random));
  maker.id = 'patrol-maker';
  maker.prompt = 'Manila spotted the flagship in ' + AMBIT_NAME[layer] + (threats[1] ? ' and a guard in ' + AMBIT_NAME[threats[1]] : '')
    + '. Cover all targets within budget. Cards show reach and peak draw.';

  // The last scan always has zero or one failed review condition. This is
  // a pilot's risk policy, not a new chain restriction or a win guarantee.
  const outcome = pick(['open', 'open', 'short', 'busy', 'moved', 'gap']);
  const stock = outcome === 'short' ? floor - 1 : ore;
  const occupiedNow = outcome === 'busy' ? capacity : Math.min(visitors, capacity - 1);
  const current = outcome === 'moved' ? other : layer;
  const go = outcome === 'open';
  const hull = maker.calls.find(c => c.correct)!;
  const reach = escort.reach.map(a => AMBIT_NAME[a]).join(' + ');
  const checks = [
    call('ore', 'Below ore goal', outcome === 'short', stock < floor
      ? `Stock fell to ${stock}, below the ${floor} ore goal. Ask Manila for a new count.` : 'There is enough ore for the agreed goal.'),
    call('clock', 'Wait for entry', outcome === 'busy', occupiedNow === capacity
      ? `No room for ${crew} (${slots(occupiedNow)} occupied). Manila can check after a departure.` : 'At least one slot is open on this scan.'),
    call('build', 'Change escort', outcome === 'moved', current === other
      ? `The flagship moved beyond the ${hull.label}’s reach. Ask Lagos for ${AMBIT_NAME[other]} cover.` : 'The chosen hull covers the last known layer.'),
    call('eye', 'Rescan flagship', outcome === 'gap', outcome === 'gap'
      ? `Lost contact after the ${AMBIT_NAME[layer]} sighting. ${crew} needs a fresh fix from Manila.` : 'This scan already has a fresh flagship position.'),
  ];
  const holds = shuffled(checks.filter(c => !c.correct), random).slice(0, go ? 2 : 1);
  const block = checks.find(c => c.correct);
  if (block) holds.push(block);
  const captain: Drill = {
    id: 'patrol-captain', title: crew + ' awaits orders',
    prompt: `Lagos picked the ${hull.label} for ${reach}. Review only with ${floor}+ ore, a free slot and the flagship confirmed in reach.`,
    readings: [read('Ore', String(stock), String(ore)), read('Flagship', outcome === 'gap' ? 'No read' : AMBIT_NAME[current], AMBIT_NAME[layer]),
      read('Occupied', slots(occupiedNow), slots(visitors))],
    calls: shuffled([...holds, call('ship', 'Review sortie', go,
      block?.reason ?? `In range with ${stock} ore and room for ${crew}. Check home defenses before issuing any order.`)], random),
  };
  // Rebuild the handoff from the day's actual readings, regardless of the
  // order in which the stations were played. No additional saved state.
  const decision = captain.calls.find(c => c.correct)!;
  const debrief = {
    hull, layer, verdict: decision.label, assignment,
    scout: `Flagship moved from ${AMBIT_NAME[oldLayer]} to ${AMBIT_NAME[layer]}. Ore ${oldOre} → ${ore}. Free slots ${capacity - oldVisitors} → ${capacity - visitors}.`,
    maker: `${hull.label} covers ${maker.readings[1].value} from ${AMBIT_NAME[slot]} with ${formatPower(watts * 1000 - escort.peak)} spare at peak draw.`,
    captain: decision.reason,
  };
  const signal = { scout: fix, maker: hull.label + ' · ' + formatPower(escort.peak), captain: decision.label };
  return { day, name, scout, maker, captain, debrief, crew, signal, hold: !go };
}

// One last UTC day per station, shared by the same browser as the service
// record. No daily IDs accumulate in its permanent mission list.
type Ledger = Partial<Record<Role, number>>;
const memory: Ledger = {};
function ledger(): Ledger {
  const result = { ...memory };
  try {
    const saved = JSON.parse(localStorage.getItem(PATROL_KEY) || '{}');
    for (const role of roles) if (Number.isSafeInteger(saved?.[role])) {
      result[role] = Math.max(result[role] ?? -1, saved[role]);
    }
  } catch { /* Browser storage unavailable. */ }
  return result;
}

export function patrolProgress(now = Date.now()): Set<Role> {
  const saved = ledger();
  return new Set(roles.filter(role => saved[role] === utcDay(now)));
}

export async function completePatrol(role: Role, day: number, gain: (xp: number) => void, now = Date.now) {
  const complete = () => {
    const saved = ledger();
    if (day !== utcDay(now()) || (saved[role] ?? -1) >= day) return false;
    saved[role] = day;
    try { localStorage.setItem(PATROL_KEY, JSON.stringify(saved)); }
    catch { Object.assign(memory, saved); }
    gain(PATROL_XP);
    return true;
  };
  // Serialize simultaneous first clears in browsers with Web Locks.
  try {
    if (typeof navigator !== 'undefined' && navigator.locks?.request) return await navigator.locks.request(PATROL_KEY, complete);
  } catch { /* Some private profiles expose but refuse Web Locks. */ }
  return complete();
}
