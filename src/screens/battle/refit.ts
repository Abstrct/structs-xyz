import { audio } from '../../core/audio';
import { copyText, h } from '../../core/dom';
import { routeUrl } from '../../core/nav';
import { AMBIT_NAME, COMMAND_SHIP_ID, typeOf, type Ambit } from '../../data/catalogue';
import { worldName } from '../../game/helionNames';
import { carriedPlan, type FlightResult } from '../../game/watch/return';
import { structPortrait } from '../../gfx/hull/portrait';
import type { Difficulty } from '../../sim/ai';
import { encodeBattle, type Unit } from '../../sim/fleets';
import { applyRefit, type Refit } from '../../sim/refit';
import '../../styles/refit.css';

export interface Score extends FlightResult {
  dealt: number[];
  returned: number[];
  lost: boolean[];
}
export interface Original {
  units: Unit[];
  seed: string;
  title: string | null;
  difficulty: Difficulty;
  pace: number;
  score: Score;
}
export interface Rematch { original: Original; pick: Refit }

export const refitTitle = (pick: Refit) => 'Refit · ' + typeOf(pick.to).type;

// Name the original escort by its place among identical hulls. A change
// of design or the loss of a wingmate must not rename it in the debrief.
function escort(units: Unit[], pick: Refit) {
  const peers = units.filter(u => u.side === 'player' && u.type === pick.from);
  const suffix = peers.length > 1 ? ' ' + String.fromCharCode(65 + peers.indexOf(units[pick.index])) : '';
  return AMBIT_NAME[pick.layer] + ' · ' + typeOf(pick.from).defaultCosmeticName + suffix;
}

export function comparison({ original, pick }: Rematch, score: Score) {
  const line = (id: number, result: Score) =>
    h('div', null, h('b', null, typeOf(id).type + (result.lost[pick.index] ? ' · Lost' : '')),
      h('span', null, { you: 'Win', cpu: 'Loss', draw: 'Draw' }[result.winner] + ' · ' +
        result.turns + ' turns · ' + result.dealt[pick.index] + ' shot damage · ' + result.returned[pick.index] + ' counter damage'));
  return h('section', { class: 'rf-result', 'aria-label': 'Original and refit battle results' },
    h('strong', null, 'Original → Refit · ' + escort(original.units, pick)),
    line(pick.from, original.score), line(pick.to, score));
}

/** A player decides whether to fly again. The card only compares the
 * opening formations. It cannot replay the pilot's decisions for them. */
export function refitPanel(original: Original, choices: Refit[], current: Refit | undefined,
  cancel: () => void, launch: (pick: Refit) => void, range?: { id: number; layer: Ambit }) {
  const { units, difficulty, pace } = original;
  const target = AMBIT_NAME[units.find(u => u.side === 'computer' && u.type === COMMAND_SHIP_ID)!.ambit];
  const slots = [...new Set(choices.map(r => r.index))];
  let pick = choices.find(r => r.index === current?.index && r.to === current.to) ?? choices[0];
  const card = h('div', { class: 'rf-card', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const control = (key: string, title: string, click: () => void) => h('button', {
    type: 'button', class: 'btn secondary', 'data-k': 'rf-' + key, onclick: click,
  }, title);
  // A packed design is a shortcut to a legal pick. Never append a hull
  // or replace a player's selection merely because a plan is present.
  const read = () => range && carriedPlan(range.id, range.layer);
  const plan = read();
  const fits = plan && choices.filter(r => r.to === plan.hull && r.shotAfter !== null);
  let manual: Refit | undefined;
  const proposal = h('div', { class: 'rf-plan' });
  function valid() {
    if (plan && read()?.key === plan.key) return true;
    if (manual) pick = manual;
    manual = undefined;
    const message = h('p', { role: 'alert', tabindex: '-1' }, 'Plan changed or expired. Pick a hull manually or return to the yard.');
    proposal.replaceChildren(message);
    paint();
    message.focus();
    return false;
  }
  const load = control('plan', '', () => {
    if (!fits?.length || !valid()) return;
    if (manual) {
      pick = manual;
      manual = undefined;
    } else {
      manual = pick;
      pick = fits.find(r => r.index === pick.index) || fits[0];
    }
    paint();
  });
  if (plan && fits?.length) {
    proposal.append(h('strong', null, 'Saved · ' + worldName(plan.planet)), load);
  }
  const slot = control('slot', 'Next escort', () => {
    const index = slots[(slots.indexOf(pick.index) + 1) % slots.length];
    if (manual && !valid()) return;
    const next = manual && fits?.find(r => r.index === index);
    if (!next) manual = undefined;
    pick = next || choices.find(r => r.index === index)!;
    paint();
  });
  const hull = control('hull', 'Next hull', () => {
    manual = undefined;
    const group = choices.filter(r => r.index === pick.index);
    pick = group[(group.indexOf(pick) + 1) % group.length];
    paint();
  });
  const launchButton = control('fly', 'Fly refit', () => { if (!manual || valid()) launch(pick); });
  launchButton.className = 'btn solid';
  const copy = control('copy', 'Copy fleets', () => {
    if (manual && !valid()) return;
    const draft = applyRefit(units, pick);
    if (draft) copyText(routeUrl('/sim/' + encodeBattle({ units: draft, difficulty, blockMs: pace, title: refitTitle(pick) })),
      'Refit copied · same fleets with new rolls', 2800);
  });
  const close = control('cancel', 'Back to results', cancel);
  const panel = h('section', { class: 'modal panel rf-panel', role: 'dialog',
    'aria-modal': 'true', 'aria-label': 'Refit one escort' },
    h('div', { class: 'rf-body', tabindex: '0', 'aria-label': 'Compare escorts' },
      h('header', null, h('strong', null, 'Guild Watch · Simulator'), h('h2', null, 'Refit one escort')),
      fits?.length ? proposal : null,
      card,
      h('div', { class: 'rf-actions' }, slot, hull),
      h('p', null, 'Same enemy fleet and starting rolls. You control the rematch. Standard battle rewards. No flight or ladder credit.'),
      h('p', null, 'Copy fleets shares this layout with fresh rolls. No planet or orders included.')),
    h('footer', null, close, copy, launchButton));

  function paint() {
    const { from, to, reachBefore, reachAfter, watts, shotBefore, shotAfter } = pick;
    const members = choices.filter(r => r.index === pick.index);
    slot.disabled = slots.length < 2;
    hull.disabled = members.length < 2;
    if (plan) {
      load.setAttribute('aria-pressed', String(!!manual));
      load.textContent = manual ? '✓ Loaded · Undo' : 'Fit ' + typeOf(plan.hull).type;
    }
    hull.textContent = 'Next hull · ' + (members.indexOf(pick) + 1) + '/' + members.length;
    const craft = (id: number, cost: number | null) => {
      const t = typeOf(id);
      const image = h('img', { alt: '', draggable: false });
      void structPortrait(id).then(url => { if (image.isConnected) image.src = url; }).catch(() => image.remove());
      return h('div', { class: 'rf-hull' },
        h('span', null, id === from ? 'Original' : manual ? 'Saved refit' : 'Refit'), image, h('b', null, t.type),
        h('span', null, t.buildDraw / 1000 + ' W to build'),
        h('span', null, cost === null ? 'Out of range' : cost + ' charge to fire'),
        h('span', null, t.attackCounterable ? 'Can draw counters' : 'Avoids counters'),
        t.attackReduction ? h('span', null, 'Armour · ' + t.attackReduction) : null);
    };
    const power = !watts ? 'Same build power' : Math.abs(watts) + (watts > 0 ? ' W more' : ' W saved');
    card.replaceChildren(
      h('div', { class: 'rf-line' }, h('b', null, escort(units, pick) +
        (units[pick.index].protects ? ' · Guard' : '')), h('span', null, difficulty + ' · ' + pace / 1000 + 's turns')),
      h('div', { class: 'rf-pair' }, craft(from, shotBefore), craft(to, shotAfter)),
      h('div', { class: 'rf-diff' + (reachAfter < reachBefore ? ' warn' : '') },
        h('b', null, 'Ships in range vs ' + target + ' · ' + reachBefore + ' → ' + reachAfter), h('span', null, power)));
    if (panel.isConnected) audio.play('select');
  }
  paint();
  return panel;
}
