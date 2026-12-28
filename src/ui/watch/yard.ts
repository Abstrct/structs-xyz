import { h, toast } from '../../core/dom';
import { formatPower } from '../../core/util';
import { typeOf, AMBITS, AMBIT_NAME, WEAPON_SYSTEMS, ambitsOf, canTargetAmbit, hasWeapon, weaponLabel, weaponField, type Ambit } from '../../data/catalogue';
import { empire } from '../../game/empire';
import { canHit } from '../../game/practice';
import { hullsFor, pack, type Brief } from '../../game/watch/brief';
import type { Sighting } from '../../game/watch/scout';
import { earn, journal, watchKey } from '../../game/watch/store';
import { historyFor, sameScan } from '../../game/watch/shift';
import { proposal } from '../../game/watch/proposal';
import { leaveYard, takeFlightNotes, yardTrip, type FlightResult } from '../../game/watch/return';
import { testStars, watchFlightLog, watchTrialFor } from '../../sim/trials';
import { encodeBattle } from '../../sim/fleets';
import { action, buttons, label, link, note, stamp, symbol } from './kit';
import { heading, save } from './reports';
import { contact } from './names';
import { portrait } from './portrait';
import { powerTest } from './power';
import { supplyDesk } from './supply';
import '../../styles/watch-yard.css';

/** Use the firing position and the weapon that actually cover the target.
 * For example, a Cruiser needs its secondary AA-Cannons against Air. */
function stats(id: number, layer: Ambit) {
  const t = typeOf(id);
  const from = watchTrialFor(id, layer).units[1].ambit;
  const guns = WEAPON_SYSTEMS.filter(ws => hasWeapon(t, ws) && canTargetAmbit(t, ws, from, layer));
  return [AMBIT_NAME[from], guns.map(ws => weaponLabel(t, ws)).join(' / '),
    AMBITS.filter(a => guns.some(ws => canTargetAmbit(t, ws, from, a))).map(a => AMBIT_NAME[a]).join(' · '),
    guns.map(ws => weaponField(t, ws, 'Charge')).join(' / ') + ' charge',
    formatPower(t.buildDraw) + ' · ' + t.buildCharge + ' charge', formatPower(t.passiveDraw)];
}

function comparison(id: number, layer: Ambit, others: number[], swap: (id: number) => void) {
  const table = h('table', { class: 'gw-compare', 'aria-label': 'Counters for ' + AMBIT_NAME[layer] });
  const first = stats(id, layer);
  let i = 0;
  const use = action('', 'compare-use', () => swap(others[i]));
  const paint = () => {
    const alt = others[i], name = typeOf(alt).type, second = stats(alt, layer);
    use.textContent = 'Use ' + name;
    table.replaceChildren(h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'vs ' + AMBIT_NAME[layer]),
      h('th', { scope: 'col' }, typeOf(id).type), h('th', { scope: 'col', 'aria-live': 'polite' }, name))),
    h('tbody', null, ...['Fires from', 'Weapon', 'Reach', 'Shot cost', 'Build', 'Online'].map((key, j) =>
      h('tr', null, h('th', { scope: 'row' }, key), h('td', null, first[j]), h('td', null, second[j])))));
  };
  paint();
  return h('div', { class: 'gw-compare-box' }, table, buttons(use, others.length > 1 &&
    action('Next alternative', 'compare-next', () => { i = (i + 1) % others.length; paint(); })));
}

/** Keep the next exercise in free design. A flight result cannot change
 * a pinned target, a saved blueprint or a received observation. */
function flightBook(log: ReturnType<typeof watchFlightLog>) {
  const courses = AMBITS.map(layer => {
    const ids = hullsFor(layer);
    return { layer, ids, cleared: log.filter(p => p.layer === layer).length };
  });
  const count = courses.reduce((n, c) => n + c.ids.length, 0);
  const latest = log[0];
  const remaining = courses.flatMap(({ layer, ids }) => ids
    .filter(id => !log.some(p => p.id === id && p.layer === layer)).map(id => ({ id, layer })));
  const next = remaining.find(p => p.id === latest.id) || remaining.find(p => p.layer === latest.layer) || remaining[0];
  return h('details', { class: 'gw-entry gw-flight-log' },
    h('summary', null, symbol('star'), h('span', null, 'Watch flights passed · ' + log.length + '/' + count)),
    h('div', { class: 'gw-courses' }, ...courses.map(({ layer, ids, cleared }) =>
      h('div', { class: cleared === ids.length ? 'done' : '' }, AMBIT_NAME[layer],
        h('b', null, cleared + '/' + ids.length),
        h('progress', { value: cleared, max: ids.length, 'aria-label': AMBIT_NAME[layer] + ' tests passed' })))),
    next ? link('Next test · ' + typeOf(next.id).type + ' vs ' + AMBIT_NAME[next.layer],
      '/watch/maker/' + next.layer + '-' + next.id) : label('Every escort and layer cleared'),
    note('Last wins and best turns across all settings on this device. Open a win to refit.'),
    log.map(p => h('a', { class: 'gw-row', href: '/watch/maker/' + p.layer + '-' + p.id },
      h('span', null, typeOf(p.id).type + ' vs ' + AMBIT_NAME[p.layer], h('time', null, stamp(p.at))),
      h('b', null, p.best ? p.best + ' turns' : 'Passed'))));
}

// Keep only the identity of the offer. The lookup that travels with a flight
// must not retain the yard DOM or outlive a change of pilot or guild.
function lookup(trip: NonNullable<Parameters<typeof proposal>[0]>, key: string) {
  const owner = watchKey(), guild = empire.commander?.guildId;
  return () => {
    if (watchKey() !== owner || guild !== empire.commander?.guildId) return;
    const next = proposal(trip, journal());
    if (next?.key === key) return next;
  };
}

function testPartner(s: Sighting, hull: number, layer: Ambit) {
  const planet = s.target.planetId, book = journal();
  if (!sameScan(book.sightings.find(p => p.target.planetId === planet), s)) return;
  const trip = { via: 'flight', hull, layer, planet, owner: s.target.playerId } as const;
  const saved = proposal(trip, book);
  if (!saved) return;
  const t = typeOf(saved.hull), from = watchTrialFor(hull, layer).units[1].ambit;
  const world = contact(s.target).world;
  if (saved.matched) return { panel: note('Blueprint saved · ' + world +
    '. Your saved counter is selected. Pick another ' + AMBIT_NAME[from] + ' escort to compare on a test flight.') };
  if (!ambitsOf(t.possibleAmbit).includes(from) || !canHit(t, from, layer)) {
    const bay = watchTrialFor(t.id, layer).units[1].ambit;
    return { panel: note('Saved ' + t.type + ' fires from ' + AMBIT_NAME[bay] + '. Test it separately.') };
  }
  const read = lookup(trip, saved.key);
  const hint = note('Try your saved hull after the battle.');
  hint.setAttribute('role', 'status');
  const toggle = action('Bring ' + t.type, 'pack-plan', () => {
    if (!read()) return changed();
    const on = !selected;
    selected = on;
    toggle.setAttribute('aria-pressed', String(on));
    toggle.textContent = (on ? '✓ Bringing ' : 'Bring ') + t.type;
    hint.textContent = on ? 'After the fight, choose Try a refit. Only this tab carries the plan.' :
      'Try your saved hull after the battle.';
  });
  let selected = false;
  toggle.setAttribute('aria-pressed', 'false');
  function changed() {
    selected = false;
    toggle.hidden = true;
    hint.textContent = 'Plan changed. Check the planet or start a normal test.';
    hint.tabIndex = -1;
    hint.focus();
  }
  const panel = h('section', { class: 'gw-pack', 'aria-label': 'Saved counter' },
    h('div', { class: 'gw-row' }, portrait(saved.hull), label('Saved · ' + world)),
    toggle, hint, note('Target scan · ' + stamp(s.at)));
  return { panel, hull: saved.hull, take: () => {
    if (!selected) return;
    if (read()) return read;
    changed();
    return false as const;
  } };
}

function rounds(original: number, layer: Ambit, result: FlightResult) {
  const { hull, before, after, lostBefore, lostAfter, countersBefore, countersAfter } = result.refit!;
  const from = watchTrialFor(original, layer).units[1].ambit;
  const round = (id: number, battle: Pick<FlightResult, 'winner' | 'turns'>, lost: boolean, shots: number, counters: number) =>
    h('section', null, label(id === hull ? 'Refit' : 'Original'), portrait(id), h('b', null, typeOf(id).type),
      h('span', null, ({ you: 'Win', cpu: 'Loss', draw: 'Draw' })[battle.winner] + ' · ' + battle.turns + ' turns'),
      h('span', null, shots + ' shot damage'), h('span', null, counters + ' counter damage'),
      h('strong', { class: lost ? 'lost' : '' }, lost ? 'Lost' : 'Survived'));
  const watts = (typeOf(hull).buildDraw - typeOf(original).buildDraw) / 1000;
  return h('div', null,
    note(AMBIT_NAME[from] + ' escort · ' + (!watts ? 'Same build power' : Math.abs(watts) + (watts > 0 ? ' W more to build' : ' W saved'))),
    h('div', { class: 'gw-rounds' }, round(original, result, lostBefore, before, countersBefore),
      round(hull, result.refit!, lostAfter, after, countersAfter)));
}

export function flightNotes(s: Sighting) {
  const trip = yardTrip(), t = s.target;
  if (!trip?.result?.refit || trip.planet !== t.planetId || trip.owner !== t.playerId) return;
  const content = h('div');
  const box = h('details', { class: 'gw-entry gw-notes' },
    h('summary', null, 'Practice vs ' + AMBIT_NAME[trip.layer] + ' · Flight notes'), content);
  box.ontoggle = () => {
    if (!box.open) return;
    const result = yardTrip()?.result;
    if (!result?.refit || result !== trip.result) {
      content.replaceChildren(note('Flight notes expired.', true));
      return;
    }
    const layer = t.layer as Ambit;
    const tested = [trip.hull, result.refit.hull];
    const from = watchTrialFor(trip.hull, trip.layer).units[1].ambit;
    const fit = layer && tested.filter(id => (!t.hidden || from === layer) && canHit(typeOf(id), from, layer));
    const text = !fit ? 'No flagship layer in this scan.' : fit.length ?
      'Weapon reach against this scan · ' + fit.map(id => typeOf(id).type).join(' and ') :
      'Neither tested hull covers this scan. Choose another counter.';
    content.replaceChildren(note(text, !fit || !fit.length), rounds(trip.hull, trip.layer, result),
      note('Private practice results. Check your deployed escorts separately.'));
  };
  return box;
}

export function blueprint(host: HTMLElement, sight: Sighting | undefined,
  plan: Pick<Extract<Brief, { role: 'maker' }>, 'layer' | 'hull' | 'depot'> | undefined, incoming: boolean, current: () => boolean) {
  const threat = sight?.target;
  const log = watchFlightLog();
  // Never merge a private return into an incoming briefing. A new reading
  // can change the owner or hide the flagship while the pilot is away.
  const draft = incoming ? undefined : yardTrip();
  const restore = draft && draft.planet === threat?.planetId && draft.owner === threat?.playerId;
  if (restore) plan = draft;
  const power = powerTest(restore ? draft : undefined);
  const supply = supplyDesk(current, plan?.depot);
  // Return links select a specific match, never the last unrelated design.
  // Restoring a planet blueprint goes through the usual recheck.
  const { reports } = journal();
  const last = sight && historyFor(sight, reports);
  const saved = sight ? last?.plan : reports.find(b => b.role === 'maker' &&
    (!plan || b.hull === plan.hull && b.layer === plan.layer));
  let layer = plan?.layer || (threat?.layer as Ambit) || 'air';
  let selected = plan?.hull ?? (last?.fits ? last.plan?.hull : undefined);
  const selectLayer = (a: Ambit) => {
    layer = a;
    selected = undefined;
    show();
    host.querySelector<HTMLButtonElement>('[data-k="gw-layer-' + layer + '"]')?.focus({ preventScroll: true });
  };
  const show = () => {
    supply.cancel();
    const hidden = threat?.layer === layer && threat.hidden;
    const matches = hullsFor(layer, hidden).sort((a, b) => Number(typeOf(a).buildDraw) - Number(typeOf(b).buildDraw));
    const list = h('div', { class: 'gw-hulls' });
    const detail = h('div', { class: 'gw-design' });
    host.replaceChildren(label('Enemy layer' + (threat?.layer ? ' · last seen in ' + threat.layer : '')),
      buttons(...AMBITS.map(a => {
        const el = action(AMBIT_NAME[a], 'layer-' + a, () => selectLayer(a), layer === a);
        el.setAttribute('aria-pressed', String(layer === a));
        return el;
      })), note(hidden ? 'Concealed target. Only same-layer counters shown.' :
        'Choose an escort with weapon reach. Lightest build first.'), power.panel, list, detail);
    if (threat?.layer && threat.layer !== layer) {
      const observed = threat.layer as Ambit;
      list.before(buttons(note('Design for ' + AMBIT_NAME[layer] + '. Flagship sighted in ' + AMBIT_NAME[observed] + '.', true),
        action('Match ' + AMBIT_NAME[observed], 'match', () => selectLayer(observed))));
    }
    if (draft?.planet && !restore) list.before(note('The saved target changed or was unpinned. Check the planet again.', true));
    if (saved?.role === 'maker' && !threat && (!plan || saved.sight)) {
      list.before(buttons(link('Restore ' + heading(saved), saved.sight ? '/watch/report' + pack(saved) :
        '/watch/maker/' + saved.layer + '-' + saved.hull)));
    }
    const passed = (id: number) => log.some(row => row.id === id && row.layer === layer);
    const swap = (id: number) => {
      choose(id, true);
      // A design with the market open can be taller than the viewport.
      // A nearest-edge scroll can leave the new heading entirely above it.
      detail.scrollIntoView({ block: 'start' });
      detail.querySelector('h2')?.focus({ preventScroll: true });
    };
    const choose = (id: number, intent: boolean) => {
      const previous = selected;
      selected = id;
      const t = typeOf(id);
      const tested = testStars().has(id);
      const p = empire.commander;
      const deployed = p && [...p.structs.values()].some(s => s.typeId === id && s.locationId === p.fleetId && s.built && s.online && !s.destroyed);
      for (const el of list.querySelectorAll('button')) el.setAttribute('aria-pressed', String(el.dataset.k === 'gw-hull-' + id));
      if (intent) earn('maker', 0);
      if ((tested || deployed) && intent) earn('maker', 1);
      const partner = sight && !incoming ? testPartner(sight, id, layer) : undefined;
      const alt = partner?.hull ?? previous;
      const others = matches.filter(n => n !== id).sort((a, b) => Number(b === alt) - Number(a === alt));
      const status = [passed(id) && '✓ Watch · ' + AMBIT_NAME[layer], tested && '★ Kestrel', deployed && 'In service'].filter(Boolean);
      const visit = (via: 'flight' | 'depot', text: string, path: string, depot?: string) => {
        const a = link(text, path);
        a.onclick = e => {
          if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
          e.preventDefault();
          if (!a.isConnected || !current()) return;
          const packed = via === 'flight' ? partner?.take?.() : undefined;
          if (packed === false) return;
          leaveYard(path, { via, layer, hull: id, depot, planet: threat?.planetId, owner: threat?.playerId, ...power.settings() },
            packed);
        };
        return a;
      };
      detail.replaceChildren(h('div', { class: 'gw-row' }, h('h2', { tabindex: '-1' }, t.type), label('vs ' + AMBIT_NAME[layer])),
        power.select(id),
        ...(status.length ? [label(status.join(' · '))] : []),
        ...(!partner && saved?.role === 'maker' && !!saved.sight === !!sight && saved.hull === id && saved.layer === layer
          ? [note('Blueprint saved · ' + stamp(saved.at))] : []),
        ...(others.length ? [comparison(id, layer, others, swap)] : []),
        ...(partner ? [partner.panel] : []),
        buttons(visit('flight', 'Test flight', '/sim/' + encodeBattle(watchTrialFor(id, layer))),
          visit('depot', 'Fleet Depot', '/economy/depot/hull-' + id)),
        supply.select(id, layer, others, swap, depot => {
          const market = visit('depot', 'View listing', '/economy/depot/' + depot + '-hull-' + id, depot);
          market.dataset.k = 'gw-listing';
          return market;
        }),
        save({ role: 'maker', at: Date.now(), layer, hull: id, sight }, current));
      if (intent) detail.scrollIntoView({ block: 'nearest' });
    };
    if (restore && draft.result && layer === draft.layer) {
      const { winner, turns, attacks, damage, blocked, evaded, failed, countered, refit } = draft.result;
      const outcome = winner === 'you' ? 'Passed' : winner === 'cpu' ? 'Defeat' : 'Draw';
      const best = log.find(p => p.id === draft.hull && p.layer === layer)?.best;
      const recap = h('section', { class: 'gw-return ' + winner, 'aria-label': 'Last test' },
        h('div', { class: 'gw-row' }, label('Last test · ' + outcome),
          best ? h('strong', null, 'Personal best · ' + best + ' turns') : null),
        h('h3', null, typeOf(draft.hull).type + ' vs ' + AMBIT_NAME[layer]),
        note(turns + ' turns · ' + attacks + (attacks === 1 ? ' attack' : ' attacks') + ' · ' + damage + ' damage'));
      if (winner !== 'you') {
        const alt = matches.find(id => id !== draft.hull && id !== refit?.hull);
        if (!matches.includes(draft.hull)) {
          recap.append(note('The flagship is concealed. Refit for a same-layer shot.'));
        } else if (!attacks) {
          const [from, weapon] = stats(draft.hull, layer);
          recap.append(note((failed ? 'Orders failed. ' : 'No attacks recorded. ') +
            'Try ' + weapon + ' from ' + from + ' against ' + AMBIT_NAME[layer] + '.'));
        } else if (blocked) recap.append(note('Guards intercepted fire. Target the blocking escort first.'));
        else if (countered) recap.append(note(countered + ' damage from return fire. Check counters in the forecast before firing.'));
        else if (evaded) recap.append(note('They evaded fire. Check the hit chance in the forecast.'));
        else recap.append(note('Try a guard on your Command Ship while the escorts attack.'));
        if (alt) recap.append(action('Try ' + typeOf(alt).type + ' · ' + formatPower(typeOf(alt).buildDraw), 'refit', () => swap(alt)));
      }
      if (refit) {
        const { hull } = refit;
        const name = typeOf(hull).type;
        recap.append(label('Refit · Practice only'), rounds(draft.hull, draft.layer, draft.result));
        if (matches.includes(hull)) {
          recap.append(action('Inspect ' + name, 'inspect-refit', () => swap(hull)));
        } else {
          const other = AMBITS.find(a => a !== layer && hullsFor(a).includes(hull));
          recap.append(note(name + (hidden && hullsFor(layer).includes(hull)
            ? ' cannot hit the concealed flagship.' : ' cannot reach ' + AMBIT_NAME[layer] + '.')));
          if (other) recap.append(link('Practice ' + name + ' vs ' + AMBIT_NAME[other], '/watch/maker/' + other + '-' + hull));
        }
        if (threat) {
          const next = (role: 'scout' | 'captain', title: string) => {
            const a = link(title, '/watch/' + role + '/' + threat.planetId);
            a.onclick = e => {
              if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
              e.preventDefault();
              if (a.isConnected && current() && !takeFlightNotes(role, draft.token)) toast('Flight notes expired. Check the planet again.', 'warn');
            };
            return a;
          };
          recap.append(note('Take these flight notes to your next station. Only this tab can see them.'),
            buttons(next('scout', 'Scout again'), next('captain', 'Assess fleet')));
        }
      }
      host.prepend(recap);
    }
    for (const id of matches) {
      const btn = action(typeOf(id).type, 'hull-' + id, () => choose(id, true));
      btn.prepend(portrait(id));
      if (passed(id)) btn.append(h('span', { class: 'gw-pass', 'aria-label': 'Watch flight passed' }, '✓'));
      btn.setAttribute('aria-pressed', 'false');
      list.append(btn);
    }
    power.list(list, matches, swap);
    if (selected && matches.includes(selected)) choose(selected, false);
    else if (!matches.length) detail.append(note('No hull covers this layer.', true));
    else if (selected && hidden) list.before(note('The planned escort cannot hit this concealed flagship. Choose a replacement.', true));
    if (log.length) host.append(flightBook(log));
  };
  show();
  return { refresh: power.refresh, supply };
}
