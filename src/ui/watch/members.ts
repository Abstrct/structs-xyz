import { store } from '../../chain/store';
import { h, portrait } from '../../core/dom';
import { AMBIT_NAME, typeOf } from '../../data/catalogue';
import { observedCrew, type Member, type Observation } from '../../game/watch/crew';
import { trialFor } from '../../sim/trials';
import { action, age, buttons, label, link, note, stamp, symbol } from './kit';

export const avatar = (id: string) => portrait(store.players.get(id)?.pfpClientRenderAttributes, 'sm', id);
const block = (row: Observation) => row.height ? ' · #' + row.height : '';

/** A confirmed hull type can open an exercise, never a saved target.
 * The receipt locates a listing but does not establish current supply. */
export function designLinks({ hull: id, path }: Observation) {
  if (!id) return [];
  const layer = trialFor(id).units[3].ambit;
  const test = link('Test ' + typeOf(id).type + ' · ' + AMBIT_NAME[layer], '/watch/maker/' + layer + '-' + id, true);
  test.dataset.k = 'gw-test-' + id;
  const yard = /^\/economy\/depot\/(12-\d+)$/.exec(path || '');
  if (!yard) return [test];
  const market = link('View listing · ' + yard[1], yard[0] + '-hull-' + id);
  market.dataset.k = 'gw-market-' + id;
  return [test, market];
}

/** Highlights are a sample of dated actions across the roster. Only the
 * actual log rows can mark a receipt seen. No selection leaves this view. */
export function memberPanel(change: () => void, fallback: HTMLElement) {
  const menu = h('select', { class: 'input', 'aria-label': 'Crew member', 'data-k': 'gw-member' });
  const body = h('div', { class: 'gw-faces' });
  const root = h('section', { class: 'gw-members', 'aria-label': 'Crew highlights', hidden: true },
    h('div', { class: 'gw-row' }, label('Crew highlights'), menu), body);
  let list = observedCrew([], 0), last: Observation[] | undefined, time = 0;
  let selected = '', painted = '', names = '';
  const choose = (id: string) => {
    selected = id;
    change();
    if (!root.hidden) menu.focus({ preventScroll: true });
  };
  menu.onchange = () => choose(menu.value);

  function card(person: Member) {
    const { id, name, signals, design } = person;
    const header = h('div', { class: 'gw-face ' + (signals[0]?.role || '') }, avatar(id),
      h('div', null, label(id), h('h2', null, h('bdi', null, name))));
    const el = h('section', { class: 'gw-member-card' }, header,
      signals.length ? label('Latest by activity · all times') : note('No dated actions observed.'));
    for (const row of signals) {
      const signal = h('a', { class: 'gw-signal ' + row.role, href: row.path || '/player/' + id,
        'data-k': 'gw-signal-' + row.role },
        symbol(row.role === 'maker' ? 'build' : row.role === 'scout' ? 'eye' : 'ship'),
        h('span', null, h('b', null, row.title + block(row)), row.subject && h('span', null, row.subject),
          h('time', null, stamp(row.at))));
      el.append(signal);
    }
    if (design?.hull) {
      if (!signals.includes(design)) el.append(note(design.title + block(design) + ' · ' + stamp(design.at)));
      el.append(...designLinks(design));
    }
    const profile = link('View player', '/player/' + id);
    profile.dataset.k = 'gw-player';
    el.append(buttons(profile, action('Everyone', 'everyone', () => choose(''))));
    return el;
  }

  function update(events: Observation[], now: number) {
    const dirty = events !== last || now < time || now >= list.next;
    if (dirty) {
      last = events;
      list = observedCrew(events, now);
    }
    time = now;
    const { members, faces } = list;
    const person = members.get(selected);
    // The bridge handles reconnects separately. A final departure must
    // clear this selection even when no other receipts remain.
    if (!person) selected = '';
    if (!dirty && painted === selected) return person;
    painted = selected;
    const active = document.activeElement;
    const focus = active instanceof HTMLElement && root.contains(active) ? active : null;
    root.hidden = !members.size;
    if (dirty) {
      const options = [...members.values()].sort((a,b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
      const next = JSON.stringify(options.map(p => [p.id,p.name]));
      if (names !== next) {
        names = next;
        menu.replaceChildren(h('option', { value: '' }, 'Everyone'),
          ...options.map(p => h('option', { value: p.id }, p.id + (p.name === p.id ? '' : ' · ' + p.name))));
      }
    }
    menu.value = person?.id || '';
    if (person) body.replaceChildren(card(person));
    else body.replaceChildren(...[...faces].map(([id,row]) => {
      const button = action('', 'member-' + id, () => choose(id));
      button.className = 'gw-face ' + row.role;
      button.append(avatar(id), h('div', null, h('bdi', null, members.get(id)!.name), h('small', null, id),
        h('span', null, row.title), h('time', { title: stamp(row.at), 'data-gw-at': row.at }, age(row.at, now))));
      return button;
    }));
    if (focus && (!focus.isConnected || root.hidden)) {
      const key = focus.dataset.k;
      const next = key && body.querySelector<HTMLElement>('[data-k="' + key + '"]');
      (root.hidden ? fallback : next || menu).focus({ preventScroll: true });
    }
    return person;
  }
  return { root, update, reset: (id = '') => { selected = id; } };
}
