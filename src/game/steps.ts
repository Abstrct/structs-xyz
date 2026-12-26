/* Mining and refining since v0.24: an extractor lifts one ore in three daily steps, a refinery turns
 * one ore into one alpha in six. A step is: switch the machine on (charge and power), solve its
 * puzzle, submit it. The machine then goes dark until after midnight UTC, when it is switched on
 * again for the next step. A missed day loses the run. */
import { live } from '../chain/live';
import type { ProductionView, ProductionWindow } from '../chain/lcd';
import { fmtDuration } from '../core/util';

/** Where a mining or refining rig stands today: its run of daily steps in a few characters, a
 * sentence, and what to do. */
export function stepText(v: ProductionView, day: ProductionWindow | null): { short: string; words: string; tone: 'c-player' | 'c-warn' | 'c-enemy' | ''; canStart: boolean } {
  const mine = v.kind === 1, what = mine ? 'one ore' : 'one alpha', left = day ? Number(day.deadline) - live.now() / 1000 : 0;
  const reset = left > 0 ? fmtDuration(left) : 'a moment';
  const run = `${v.progress}/${v.required}`;
  const each = `${mine ? 'Mining' : 'Refining'} takes ${v.required} daily steps for ${what}`;
  // Zero progress on a solved day: the run finished, or its machine was lost after the step. The
  // chain's answer is the same for both, so say only what holds for both.
  if (v.solvedToday) return { short: v.progress ? `${run} ✓` : '✓', words: !v.progress ? `Today’s step is done. A new run can start in ${reset}, after midnight UTC.` : `Today’s step is done (${run}). Switch it on again in ${reset}, after midnight UTC, or the run starts over.`, tone: 'c-player', canStart: false };
  if (v.online) return { short: `${run} …`, words: v.underRaid ? `Step ${v.nextStep} of ${v.required} is held up by a raider at the planet. Due in ${reset}.` : `Step ${v.nextStep} of ${v.required} is being solved. Due in ${reset}, at midnight UTC.`, tone: v.underRaid ? 'c-enemy' : 'c-warn', canStart: false };
  if (!v.activationBlocker) return { short: `${run} ▸`, words: `${each}. Step ${v.nextStep} is waiting: switch it on before midnight UTC (${reset})${v.progress ? ', or the run starts over' : ''}.`, tone: 'c-warn', canStart: true };
  if (v.activationBlocker === 'no_ore') return { short: '—', words: mine ? 'Nothing left in the ground to mine.' : 'No ore in the hold to refine.', tone: '', canStart: false };
  return { short: '—', words: v.activationBlocker === 'bound_elsewhere' ? 'Another of your machines already does this today.' : each + '.', tone: '', canStart: false };
}
