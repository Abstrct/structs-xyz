/** The galaxy and Academy display the daily without constructing fleets.
 * Hand the generator on at the same draw so layouts stay reproducible. */
import { rngFor } from '../core/util';

export interface DailyTwist { id: 'standard' | 'outnumbered' | 'battered' | 'no-guards' | 'orbit' | 'fortress'; name: string; note: string }

const DAILY_ADJ = ['Silent', 'Iron', 'Hollow', 'Crimson', 'Last', 'Broken', 'Pale', 'Burning', 'Quiet', 'Frozen', 'Sunken', 'Black', 'Long', 'Narrow', 'Bitter', 'Distant'];
const DAILY_NOUN = ['Anvil', 'Meridian', 'Lantern', 'Tide', 'Spire', 'Harvest', 'Vigil', 'Ledger', 'Furnace', 'Orbit', 'Margin', 'Covenant', 'Shoal', 'Ember', 'Frontier', 'Reckoning'];
export const DAILY_TWISTS: DailyTwist[] = [
  { id: 'standard', name: 'Even terms', note: 'Matched fleets. Read the board and plan your strikes.' },
  { id: 'outnumbered', name: 'Outnumbered', note: 'The enemy brought four more ships than you.' },
  { id: 'battered', name: 'Battered', note: 'Your ships arrive already damaged from the last fight.' },
  { id: 'no-guards', name: 'No escorts', note: 'Nobody is guarding anything, on either side.' },
  { id: 'orbit', name: 'High orbit', note: 'Both Command Ships hold space.' },
  { id: 'fortress', name: 'Fortress', note: 'Every enemy ship that can guard is guarding its Command Ship.' },
];

/** Today's key in UTC (YYYY-MM-DD), so every commander shares the same daily. */
export const dailyKey = (d = new Date()) => d.toISOString().slice(0, 10);

export function dailyBrief(key = dailyKey()) {
  const seed = 'daily:' + key;
  const random = rngFor(seed);
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const name = `Operation ${pick(DAILY_ADJ)} ${pick(DAILY_NOUN)}`;
  const twist = pick(DAILY_TWISTS);
  return { key, seed, name, twist, random };
}
