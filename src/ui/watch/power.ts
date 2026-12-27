import { h } from '../../core/dom';
import { formatPower } from '../../core/util';
import { typeOf } from '../../data/catalogue';
import { empire } from '../../game/empire';
import { gridHealth } from '../../game/economy';
import type { PracticeLimit } from '../../game/watch/return';
import { action, buttons, note } from './kit';

// The grid check is for one additional hull, before other builds or moves.
// The construction and running costs apply in different phases.
function peak(id: number) {
  const t = typeOf(id);
  return BigInt(Math.max(t.buildDraw, t.passiveDraw));
}

const watts = (n: bigint) => n < 100n ? n + ' mW' : formatPower(n);

export function powerTest(initial?: PracticeLimit) {
  const name = h('summary');
  const state = note(''), result = note('');
  const slider = h('input', { type: 'range', min: 40, max: 150, step: 5, value: '100', 'aria-label': 'Practice power in watts' });
  const reset = action('Use my grid', 'grid', () => { simulated = false; refresh(); });
  const panel = h('details', { class: 'gw-entry gw-power' }, name, state, slider,
    buttons(...[-5, 5].map(step => action((step > 0 ? '+' : '−') + ' 5 W', step > 0 ? 'raise' : 'lower', () => {
      slider.valueAsNumber += step;
      rehearse();
    })), reset), note('Try one more hull at peak draw. Rehearsing changes no orders or allocations.'));
  if (initial) {
    slider.valueAsNumber = initial.watts;
    panel.open = initial.open;
  }
  let simulated = initial?.simulated ?? false;
  let selected: number | undefined;
  let options: { id: number; draw: bigint; hint: HTMLElement }[] = [];
  let choose: (id: number) => void, cheaper: number | undefined;
  const refit = action('', 'economize', () => {
    // The available power may have changed since the pilot read this.
    const original = cheaper;
    refresh();
    if (cheaper && cheaper === original) choose(cheaper);
  });
  const projection = h('div', { class: 'gw-projection' }, result, refit);
  result.setAttribute('role', 'status');
  const rehearse = () => { simulated = true; refresh(); };
  slider.oninput = rehearse;
  function refresh() {
    const p = empire.commander;
    const actual = p ? gridHealth(p).headroom : undefined;
    const live = !simulated && actual !== undefined;
    const headroom = live ? actual : BigInt(slider.value) * 1000n;
    const room = (n: bigint) => n < 0n ? watts(-n) + ' deficit' : watts(n);
    const supplied = room(headroom);
    const source = live ? 'Grid' : 'Practice';
    reset.hidden = !p;
    reset.setAttribute('aria-pressed', String(!!live));
    slider.setAttribute('aria-valuetext', slider.value + ' watts');
    const reading = (actual !== undefined ? 'Grid room · ' + room(actual) + '. ' : '') + 'Practice limit · ' + slider.value + ' W';
    if (state.textContent !== reading) state.textContent = reading;
    let count = 0;
    for (const { draw, hint } of options) {
      if (draw <= headroom) count++;
      const value = watts(draw) + (draw > headroom ? ' · over' : '');
      if (hint.textContent !== value) hint.textContent = value;
      hint.classList.toggle('short', draw > headroom);
    }
    const title = source + ' · ' + supplied + ' · ' + count + '/' + options.length + ' fit';
    if (name.textContent !== title) name.textContent = title;
    cheaper = undefined;
    if (selected) {
      const cost = peak(selected);
      const margin = (left: bigint) => left < 0n ? watts(-left) + ' short' : watts(left) + ' left at peak draw';
      const limit = actual !== undefined && actual < headroom ? actual : headroom;
      result.classList.toggle('gw-caution', limit < cost);
      let text = source + ' · ' + margin(headroom - cost) +
        (simulated && actual !== undefined ? ' / Grid · ' + margin(actual - cost) : '');
      if (limit < cost && options.length) {
        const light = options.reduce((a, b) => a.draw <= b.draw ? a : b);
        if (light.draw <= limit) {
          cheaper = light.id;
          const title = 'Fit ' + typeOf(light.id).type + ' · save ' + watts(cost - light.draw);
          if (refit.textContent !== title) refit.textContent = title;
        } else {
          text += '. Lightest counter needs ' + watts(light.draw) + '.';
        }
      }
      if (text !== result.textContent) result.textContent = text;
    }
    if (!cheaper && document.activeElement === refit) panel.querySelector('summary')?.focus();
    refit.hidden = !cheaper;
  }
  return {
    panel, refresh,
    settings: (): PracticeLimit => ({ watts: slider.valueAsNumber, simulated, open: panel.open }),
    list: (list: HTMLElement, ids: number[], swap: (id: number) => void) => {
      choose = swap;
      options = ids.map((id, i) => {
        const hint = h('span', { class: 'gw-draw' });
        list.children[i].append(hint);
        return { id, draw: peak(id), hint };
      });
      selected = undefined;
      refresh();
    },
    select: (id: number) => { selected = id; refresh(); return projection; },
  };
}
