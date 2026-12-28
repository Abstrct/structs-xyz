import { h } from '../../core/dom';
import { audio } from '../../core/audio';
import { record } from '../../game/record';
import { station, type Role } from '../../game/watch/brief';
import { drills } from '../../game/watch/drill';
import { PATROL_XP } from '../../game/watch/patrol';
import { markId, marks } from '../../game/watch/store';
import { icon } from '../icons';

export interface Page {
  go: (path: string) => void;
  dispose: (off: () => void) => void;
}
export const symbol = (name: string, size = 18) => h('span', { class: 'gw-icon', 'aria-hidden': 'true', html: icon(name, size) });
export function action(text: string, key: string, run: () => void, major = false) {
  return h('button', { class: 'gw-btn' + (major ? ' primary' : ''), type: 'button', 'data-k': 'gw-' + key,
    onclick: () => { audio.play('select'); run(); } }, text);
}
export function link(text: string, href: string, major = false) {
  return h('a', { class: 'gw-btn' + (major ? ' primary' : ''), href }, text);
}
export const note = (text: string, caution = false) => h('p', { class: caution ? 'gw-note gw-caution' : 'gw-note' }, text);
export const buttons = (...nodes: (HTMLElement | null | false)[]) => h('div', { class: 'gw-buttons' }, ...nodes);
export const label = (text: string) => h('span', { class: 'gw-label' }, text);
export const panel = (...nodes: (HTMLElement | null | false)[]) => h('section', { class: 'gw-panel' }, ...nodes);
export function stamp(at: number, precise = false) {
  return at ? new Date(at).toISOString().slice(5, precise ? 19 : 16).replace('T', ' ') + ' UTC' : 'Time unknown';
}
// A second can contain several observations. Keep the original height
// attached for matching while the crew reads the same clock across stations.
export function observed({ at, height }: { at: number; height: number }) {
  return h('time', { 'data-height': height }, stamp(at, true));
}
export function age(at: number, now = Date.now()) {
  const s = Math.floor((now - at) / 1000);
  if (!at) return 'Time unknown';
  if (s < -30) return 'Clock ahead';
  return s < 60 ? 'Just now' : s < 3600 ? Math.floor(s / 60) + 'm ago' : s < 86400 ? Math.floor(s / 3600) + 'h ago' : stamp(at);
}
export function progress(role: Role) {
  return h('div', { class: 'gw-progress', 'data-gw-progress': role });
}
function missionIds(role: Role) {
  return [...marks[role].map((_, i) => markId(role, i)), ...drills[role].map(d => d.id)];
}
/** Follow the current mode first. Patrol is local, so its next career
 * task should be playable offline while there are still drills to do. */
export function stationRecord(role: Role, done: ReadonlySet<string>, training: boolean) {
  const ids = missionIds(role);
  const open = ids.filter(id => !done.has(id));
  const n = ids.length - open.length;
  const next = training ? drills[role].find(d => !done.has(d.id))?.id ?? open[0] : open[0];
  return { ids, n, xp: n * 40, next };
}
export function showProgress(host: HTMLElement) {
  const done = new Set(record.r.missions);
  const training = !!host.querySelector('.gw-drill');
  for (const el of host.querySelectorAll<HTMLElement>('[data-gw-progress]')) {
    const role = el.dataset.gwProgress as Role;
    const { ids, n, xp, next } = stationRecord(role, done, training);
    const card = el.closest('.gw-career');
    const medal = station[role].medal;
    const count = n + ' / ' + ids.length;
    el.replaceChildren(h('span', { class: 'gw-pips', 'aria-hidden': 'true' },
      ...ids.map(id => h('i', { class: done.has(id) ? 'filled' : '' }))),
    h('span', null, !next ? '★ ' + medal : count + (card ? ' toward ' + medal : '')));
    const score = xp + ' / ' + ids.length * 40 + ' XP';
    el.title = score + ' on this device';
    el.classList.toggle('complete', !next);
    if (!card) continue;
    card.querySelector('.gw-career-xp')!.textContent = score;
    card.querySelector<HTMLElement>('.gw-citation')!.hidden = !!next;
    const rows = card.querySelectorAll<HTMLElement>('[data-gw-mark]');
    for (const row of rows) {
      const id = row.dataset.gwMark!;
      const ok = done.has(id);
      row.classList.toggle('earned', ok);
      if (next === id) row.setAttribute('aria-current', 'step');
      else row.removeAttribute('aria-current');
      const status = row.firstElementChild!;
      status.textContent = ok ? '✓' : next === id ? 'Next' : '○';
      status.setAttribute('aria-label', ok ? 'Earned' : next === id ? 'Next task' : 'Pending');
    }
    for (const group of card.querySelectorAll('.gw-group')) {
      const count = group.querySelectorAll('.earned').length;
      group.querySelector('.gw-row b')!.textContent = count + ' / ' + group.querySelectorAll('li').length;
    }
  }
}
export function career(role: Role) {
  const citation = {
    scout: 'You spotted the returning flagship and the last slot closing.',
    maker: 'You covered two fronts with one hull and stayed within budget.',
    captain: 'You called off a raid when the escort could no longer reach the flagship.',
  };
  const medal = h('div', { class: 'gw-citation', hidden: true }, symbol(station[role].glyph, 32),
    h('div', null, label('Station mastered'), note(citation[role])));
  const group = (name: string, tasks: { id: string; title: string }[]) =>
    h('div', { class: 'gw-group' }, h('div', { class: 'gw-row' }, label(name), h('b')),
      h('ul', { class: 'gw-marks', 'aria-label': name }, tasks.map(d =>
        h('li', { 'data-gw-mark': d.id }, h('b', { role: 'img' }), d.title))));
  return h('section', { class: 'gw-panel gw-career', 'aria-label': station[role].name + ' career' },
    h('div', { class: 'gw-row' }, label('Career'), h('strong', { class: 'gw-career-xp' })),
    progress(role), medal, note('40 XP once per task in this browser.'),
    group('Field', marks[role].map((title, i) => ({ title, id: markId(role, i) }))),
    group('Drills', drills[role]),
    note('Daily patrol pays ' + PATROL_XP + ' XP per station each UTC day.'));
}

/** A single low-profile commendation, even when a scan completes two marks.
 * The service record remains the only persistent source of XP. */
export function commendations(host: HTMLElement, page: Page) {
  const live = h('div', { class: 'gw-award', role: 'status', hidden: true });
  // Dock the original live regions, including their actions and timers.
  const dock = h('div', { class: 'gw-notices' }, live);
  host.append(dock);
  const collect = () => {
    const incoming = document.querySelectorAll('body > .toasts, body > .banner');
    if (incoming.length) dock.append(...incoming);
    // Keep the latest expiry for identical successes. The count is a
    // separate text node so another arrival still matches the original.
    const seen = new Map<string, HTMLElement>();
    for (const toast of dock.querySelectorAll<HTMLElement>('.toast.player:not(.has-action)')) {
      const text = toast.firstChild?.textContent || '';
      const prior = seen.get(text);
      if (prior) {
        toast.dataset.repeats = String(Number(prior.dataset.repeats || 1) + 1);
        toast.append(' ×' + toast.dataset.repeats);
        prior.remove();
      }
      seen.set(text, toast);
    }
  };
  const arrivals = new MutationObserver(collect);
  arrivals.observe(document.body, { childList: true });
  arrivals.observe(dock, { childList: true, subtree: true });
  collect();
  let edge = innerHeight;
  const resize = new ResizeObserver(() => {
    const previous = edge;
    edge = dock.getBoundingClientRect().top;
    if (edge >= previous) return;
    const focus = host.querySelector('.gw :focus-visible, .gw input:focus, body.pad .gw :focus');
    const rect = focus?.getBoundingClientRect();
    if (rect && rect.top < previous && rect.bottom > edge) focus?.scrollIntoView({ block: 'nearest' });
  });
  resize.observe(dock);
  page.dispose(() => {
    arrivals.disconnect();
    resize.disconnect();
    document.body.append(...dock.querySelectorAll('.toasts,.banner'));
  });
  let done = new Set(record.r.missions), timer = 0;
  page.dispose(record.onChange(r => {
    const now = new Set(r.missions);
    for (const role of ['scout', 'maker', 'captain'] as const) {
      const ids = missionIds(role);
      const added = ids.filter(id => now.has(id) && !done.has(id));
      if (!added.length) continue;
      const mastered = ids.every(id => now.has(id));
      live.className = 'gw-award ' + role;
      const main = mastered ? station[role].medal : station[role].name;
      live.replaceChildren(symbol(mastered ? 'star' : station[role].glyph), h('b', null, main), ' +' + added.length * 40 + ' XP');
      live.hidden = false;
      clearTimeout(timer);
      timer = window.setTimeout(() => { live.hidden = true; }, mastered ? 4200 : 1800);
    }
    done = now;
  }));
  page.dispose(() => clearTimeout(timer));
}
