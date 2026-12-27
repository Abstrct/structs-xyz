import { h } from '../../core/dom';
import { store } from '../../chain/store';
import { friendlyRoster } from '../../game/targets';
import { journal } from '../../game/watch/store';
import { action, age, note, symbol, type Page } from './kit';

/** A few leads from data already in the game. Recent events only establish
 * activity, not a planet's current ore, visitor list or flagship status. */
export function contacts(page: Page, input: HTMLInputElement) {
  const list = h('div', { class: 'gw-readings' });
  const more = action('More planets', 'more-planets', () => show(true));
  const changed = h('div', { role: 'status' });
  const box = h('details', { class: 'gw-entry gw-contacts' },
    h('summary', null, symbol('eye'), h('span', null, 'Find a planet')),
    note('Public roster · Choose an ID, then scan to verify it. Known allies and pinned planets are left out.'),
    changed, list, more);
  const matches = (player: string, id: string, friendly: ReturnType<typeof friendlyRoster>) => {
    const p = store.players.get(player), planet = store.planets.get(id);
    return p?.planetId === id && !friendly(player, p.guildId) && planet?.active !== false &&
      (!planet?.owner || planet.owner === player);
  };
  let cursor = 0;
  function show(advance = false) {
    if (!box.open || !box.isConnected) return;
    changed.replaceChildren();
    const friendly = friendlyRoster();
    const seen = new Set(journal().sightings.map(s => s.target.planetId));
    const leads: { id: string; at: number; player: string }[] = [];
    function offer(player: string, at = 0, eventPlanet?: string) {
      const id = store.players.get(player)?.planetId;
      if (!id || !/^2-[1-9]\d{0,19}$/.test(id) || seen.has(id) || (eventPlanet && id !== eventPlanet)) return;
      if (!matches(player, id, friendly)) return;
      seen.add(id);
      leads.push({ id, at, player });
    }
    const now = Date.now();
    // A replay may have its arrival time substituted for an unknown block
    // time. Sort actual observations by time, independent of delivery order.
    const recent = store.feed.filter(item => !item.replay && item.at > now - 86400000 && item.at <= now);
    for (const item of recent.sort((a, b) => b.at - a.at)) {
      if (item.playerId && item.planetId) offer(item.playerId, item.at, item.planetId);
    }
    cursor = advance ? cursor + 3 : 0;
    for (const id of store.players.keys()) {
      if (leads.length > cursor + 3) break;
      offer(id);
    }
    if (cursor >= leads.length) cursor = 0;
    more.hidden = leads.length <= 3;
    more.textContent = leads.length <= cursor + 3 ? 'First planets' : 'More planets';
    list.replaceChildren();
    for (const { id, player, at } of leads.slice(cursor, cursor + 3)) {
      const pick = action('', 'pick-' + id, () => {
        // The roster or a saved pin can change while this list is open.
        if (!matches(player, id, friendlyRoster()) || journal().sightings.some(s => s.target.planetId === id)) {
          show();
          changed.append(note('Roster or pins changed. Choose again.', true));
          (list.querySelector('button') || box.querySelector('summary'))?.focus();
          return;
        }
        box.open = false;
        input.value = id;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const scan = input.form?.querySelector('button');
        scan?.focus();
        input.form?.scrollIntoView({ block: 'nearest' });
      });
      pick.append(h('b', null, id), h('span', null, player), at ?
        h('time', { 'data-gw-at': at, title: 'Public activity' }, age(at)) : h('span', null, 'Roster'));
      list.append(pick);
    }
    if (!leads.length) list.append(note(store.coreLoaded
      ? 'No other planets on this roster. Try the raid planner or a drill.'
      : 'No leads loaded yet. The drill and daily patrol work without a roster.'));
    if (advance) list.querySelector('button')?.focus();
  }
  box.ontoggle = () => show();
  page.dispose(store.onCore(() => {
    if (!list.querySelector('button')) show();
  }));
  return box;
}
