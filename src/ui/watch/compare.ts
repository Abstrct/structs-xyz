import { displayName, pilotName, reportText, machineName } from '../../game/helionNames';
import { affiliation, contact } from './names';
import { h } from '../../core/dom';
import { blocksToDuration, cap } from '../../core/util';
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

/** The two public readings that travel together. Keep dates distinct on
 * midnight crossings and show seconds for scans inside the same minute. */
export function scanPair(a: Sighting, b: Sighting) {
  const table = h('table', { class: 'gw-compare', 'aria-label': 'Shared scan comparison' });
  const pair = h('details', { class: 'gw-entry gw-pair gw-both scout' },
    h('summary', null, 'Compare scans · ' + contact(b.target).world), table,
    note('Anyone with the link can read both scans. Names and earlier orders stay here.'));
  pair.ontoggle = () => {
    if (!pair.open || table.children.length) return;
    const identify = (id: string, previous: string, text: string) =>
      id && previous && id !== previous ? text + ' · changed' : text;
    const facts = ({ at, target: t }: Sighting) => [
      ...new Date(at).toISOString().slice(0, 19).split('T'),
      identify(t.playerId, a.target.playerId, displayName(t.name, pilotName(t.playerId))),
      identify(t.guildId, a.target.guildId, affiliation(t.guildId)), t.ore, t.visitors + ' / ' + t.capacity,
      identify(t.visitor, a.target.visitor, reportText(t.visitor) || '—'),
      t.shield, t.firstBlock ? '~' + blocksToDuration(t.firstBlock) : 'Blocked', t.cannons, t.defence,
      t.command ? identify(t.command, a.target.command, machineName(t.command, undefined, 'Flagship')) : '—', cap(t.layer) || '—',
      t.health, t.hidden ? 'Yes' : 'No', t.guards, t.idle ? '~' + blocksToDuration(t.idle) : '—',
    ];
    paint(table, [contact(b.target).world, 'Earlier', 'Later'],
      ['Date', 'Time UTC', 'Owner', 'Guild', 'Ore', 'Visitors', 'First fleet', 'Shield', 'Raid wait', 'Guns',
        'Flagship', 'Ship', 'Layer', 'HP', 'Hidden', 'Guards', 'Idle time'], facts(a), facts(b), true);
  };
  return pair;
}

function column({ target: t, at }: Sighting) {
  const free = t.capacity - t.visitors;
  return [
    h('time', { title: stamp(at), 'data-gw-at': at }, age(at)),
    displayName(t.name, pilotName(t.playerId)), t.ore, free + ' / ' + t.capacity,
    t.shield, t.cannons,
    t.defence === 'armed' ? cap(t.layer) + (t.hidden ? ' · hidden' : '') : t.defence,
    t.command ? t.guards : '—',
  ];
}

/** Two independent scans, not a simultaneous snapshot or a raid score. */
export function comparePlanets(first: Sighting, others: Sighting[], names: string[]) {
  const select = h('select', { class: 'input', 'aria-label': 'Compare with', 'data-k': 'gw-compare-world' },
    others.map(({ target }, i) => h('option', { value: target.planetId }, names[i + 1])));
  const table = h('table', { class: 'gw-compare', 'aria-label': 'Pinned planets' });
  const controls = buttons(select);
  const render = () => {
    const other = others[select.selectedIndex];
    const a = column(first), b = column(other);
    const planet = names[select.selectedIndex + 1];
    paint(table, ['Planet', names[0], planet], ['Scan', 'Owner', 'Ore', 'Free slots', 'Shield', 'Guns', 'Flagship', 'Guards'], a, b);
    controls.querySelector('a')?.remove();
    controls.append(link('Open ' + planet, '/watch/scout/' + other.target.planetId));
  };
  select.onchange = render;
  const box = h('details', { class: 'gw-entry gw-pair scout' },
    h('summary', null, 'Compare pinned planets'), controls, table,
    note('Scans were taken at different times. Recheck before a decision.'));
  box.ontoggle = () => { if (box.open && !table.children.length) render(); };
  return box;
}
