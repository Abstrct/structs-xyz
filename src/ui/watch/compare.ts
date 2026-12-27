import { h } from '../../core/dom';
import { type Sighting } from '../../game/watch/scout';
import { age, buttons, link, note, stamp } from './kit';

type Cells = (string | number | HTMLElement)[];
function paint(table: HTMLTableElement, columns: string[], keys: string[], a: Cells, b: Cells, mark = false) {
  table.replaceChildren(h('thead', null, h('tr', null,
    columns.map(name => h('th', { scope: 'col' }, name)))),
  h('tbody', null, keys.map((title, i) =>
    h('tr', null, h('th', { scope: 'row' }, title), h('td', null, a[i]),
      h('td', null, mark && a[i] !== b[i] ? h('b', null, b[i]) : b[i])))));
}

/** The two public readings that travel together. Names never travel.
 * UTC times and nearby blocks stay distinct, even inside the same minute. */
export function scanPair(a: Sighting, b: Sighting) {
  const table = h('table', { class: 'gw-compare', 'aria-label': 'Shared scan comparison' });
  const pair = h('details', { class: 'gw-entry gw-pair gw-both scout' },
    h('summary', null, 'Compare scans · #' + a.height + ' → #' + b.height), table,
    note('Approximate blocks. Anyone with the link can read both scans. No names or earlier orders.'));
  pair.ontoggle = () => {
    if (!pair.open || table.children.length) return;
    const facts = ({ at, height, target: t }: Sighting) => [
      new Date(at).toISOString().slice(0, 19).replace('T', ' '), height,
      t.playerId, t.guildId || '—', t.ore, t.visitors + ' / ' + t.capacity, t.visitor || '—',
      t.shield, t.firstBlock ? t.firstBlock + ' blocks' : 'Blocked', t.cannons, t.defence, t.command || '—', t.layer || '—',
      t.health, t.hidden ? 'Yes' : 'No', t.guards, t.idle,
    ];
    paint(table, [b.target.planetId, 'Earlier', 'Later'],
      ['UTC', 'Block', 'Owner', 'Guild', 'Ore', 'Visitors', 'First fleet', 'Shield', 'Raid wait', 'Guns',
        'Flagship', 'Ship ID', 'Layer', 'HP', 'Hidden', 'Guards', 'Idle blocks'], facts(a), facts(b), true);
  };
  return pair;
}

function column({ target: t, at }: Sighting) {
  const free = t.capacity - t.visitors;
  return [
    h('time', { title: stamp(at), 'data-gw-at': at }, age(at)),
    t.playerId, t.ore, free + ' / ' + t.capacity,
    t.shield, t.cannons,
    t.defence === 'armed' ? t.layer + (t.hidden ? ' · hidden' : '') : t.defence,
    t.command ? t.guards : '—',
  ];
}

/** Two independent scans, not a simultaneous snapshot or a raid score. */
export function comparePlanets(first: Sighting, others: Sighting[]) {
  const id = first.target.planetId;
  const select = h('select', { class: 'input', 'aria-label': 'Compare with', 'data-k': 'gw-compare-world' },
    others.map(({ target }) => h('option', { value: target.planetId }, target.planetId)));
  const table = h('table', { class: 'gw-compare', 'aria-label': 'Pinned planets' });
  const controls = buttons(select);
  const render = () => {
    const other = others[select.selectedIndex];
    const a = column(first), b = column(other);
    const planet = other.target.planetId;
    paint(table, ['Planet', id, planet], ['Scan', 'Owner', 'Ore', 'Free slots', 'Shield', 'Guns', 'Flagship', 'Guards'], a, b);
    controls.querySelector('a')?.remove();
    controls.append(link('Open ' + planet, '/watch/scout/' + planet));
  };
  select.onchange = render;
  const box = h('details', { class: 'gw-entry gw-pair scout' },
    h('summary', null, 'Compare pinned planets'), controls, table,
    note('Scans were taken at different times. Recheck before a decision.'));
  box.ontoggle = () => { if (box.open && !table.children.length) render(); };
  return box;
}
