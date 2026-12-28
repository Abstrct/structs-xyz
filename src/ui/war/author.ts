import { h } from '../../core/dom';
import { formatPower } from '../../core/util';
import { routeUrl } from '../../core/nav';
import { store } from '../../chain/store';
import { AMBITS, type Ambit, typeOf } from '../../data/catalogue';
import { MAX_AUTHOR, MAX_GOAL, MAX_ENTRIES, MAX_NOTE, MAX_TITLE, readLibrary, uid, type Entry, type Station } from '../../game/campaign';
import { validId } from '../../game/depotId';
import { empire } from '../../game/empire';
import { comparable, hullsFor, pack, unpack, type Brief } from '../../game/watch/brief';
import { changes, observe, sightingStatus } from '../../game/watch/scout';
import { journal } from '../../game/watch/store';
import { challengePath } from '../../game/turnLinks';
import type { TurnInvite } from '../../game/warTurn';
import { btn, crest, date, effects, exercise, fail, glyph, label, name, nightfall, roles, row, shortRole, sim, stations, text, type Table } from './kit';
import { rememberAuthor } from './signals';

const field = (title: string, control: HTMLElement) => h('label', { class: 'wt-line' }, label(title), control);
const input = (key: string, placeholder: string, maxLength: number) =>
  h('input', { class: 'wt-' + key, maxLength, placeholder, autocomplete: 'off' });
const opt = (value: string, title: string) => h('option', { value }, title);
const worlds = () => exercise.map((n, i) => opt('sim-' + (i + 1), n));
const distinct = (ids: string[]) => [...new Set(ids.filter(Boolean))];

export function homeSector() {
  const places: string[] = [];
  if (empire.commander?.planetId) places.push(empire.commander.planetId);
  for (const p of store.planets.values()) {
    if (p.active) places.push(p.id);
    if (places.length >= 18) break;
  }
  // The public roster is already loaded. Keep the full planet survey lazy.
  for (const id of store.homeOf.keys()) {
    if (places.length >= 18) break;
    if (validId(id, '2-') && !places.includes(id)) places.push(id);
  }
  return places;
}

function locationField(ids: string[], active: string) {
  const planet = input('planet', 'Planet ID, e.g. 2-42', 22);
  planet.value = active;
  planet.setAttribute('list', 'wt-locations');
  const options = distinct([...ids, ...journal().sightings.map(s => s.target.planetId), ...homeSector()]);
  return { planet, content: h('div', null, field('Network planet', planet),
    h('datalist', { id: 'wt-locations' }, options.map(id => opt(id, store.planets.get(id)?.name || id))),
    h('div', { class: 'wt-suggest' }, options.slice(0, 5).map(id => btn('pick', id, '', () => {
      planet.value = id;
      planet.dispatchEvent(new Event('input'));
    })))) };
}

/** Attach a handoff only after choosing a local network campaign. */
export function handoff(table: Table, report: Brief) {
  const choices = readLibrary(table.scope).filter(o => !sim(o.world) && !o.closed && o.entries.length < MAX_ENTRIES);
  const attach = () => compose(table, undefined, report.role, { report });
  const world = report.sight?.target.planetId || '';
  table.modal('Guild Watch report', label(stations[report.role].name + (world ? ' · ' + world : '') + ' · ' + date(report.at)),
    text('Choose a campaign for this report. Review the details before you log it.'),
    ...choices.map(op => btn('attach', op.title, 'flag', () => { table.select(op); attach(); })),
    btn('begin', 'New campaign', 'planet', () => create(table, world, attach, true), true));
}

export function create(table: Table, anchor = '', ready?: () => void, networkOnly = false) {
  const title = input('title', 'Name your campaign', MAX_TITLE);
  const goal = h('textarea', { class: 'wt-goal', maxLength: MAX_GOAL, rows: 2, placeholder: 'What will the next shift need to do?' });
  const { planet, content } = locationField([], anchor || homeSector()[0] || '');
  const place = h('select', { class: 'wt-exercise' }, worlds());
  const mode = h('select', { class: 'wt-mode' }, opt('network', 'Network planets'), opt('sim', 'Fictional exercise'));
  mode.value = anchor || planet.value || ready ? 'network' : 'sim';
  mode.disabled = networkOnly;
  const location = h('div');
  const show = () => location.replaceChildren(mode.value === 'network' ? content : field('Rally point', place));
  mode.onchange = show;
  show();
  const emblem = h('div', { class: 'wt-emblem' });
  let mark = 0;
  const cycle = (by: number) => { mark = (mark + by) % 32; emblem.replaceChildren(crest(mark)); };
  cycle(0);
  const start = () => {
    const world = mode.value === 'network' ? planet.value.trim() : place.value;
    if (mode.value === 'network' && !validId(world, '2-')) return fail(Error('Enter a planet ID such as 2-42.'));
    const op = { id: uid(), at: Date.now(), world, title: title.value, goal: goal.value, emblem: mark, entries: [] };
    table.save(op);
    if (table.op.id === op.id) ready?.();
  };
  table.modal('New campaign', row(emblem, btn('cycle', 'Insignia', 'refresh', () => cycle(1)),
    btn('color', 'Colour', 'star', () => cycle(8))), field('Campaign name', title), field('Objective', goal),
    field('Theatre', mode), location, text('Choose a starting world. Each dispatch can bring a new world into the story. The name, crest and objective travel with every copy.'),
    btn('start', 'Open War Table', 'flag', start, true));
}

const drills = [['intercept', 'Last Light'], ['riptide', 'Riptide'], ['crossfire', 'Crossfire']];
const formName = (key: string) => {
  try { return localStorage.getItem(key) || empire.commander?.name || ''; }
  catch { return ''; }
};

export async function answer(table: Table, invite: TurnInvite, parent?: Entry) {
  const source = table.op;
  const { openTurn } = await import('../../sim/turning');
  if (!table.valid() || table.op !== source) return;
  const battle = openTurn(invite.code);
  if (!battle || (invite.choice !== undefined && !battle.choices[invite.choice]) ||
      (invite.entry && parent?.turn !== invite.code)) return fail(Error('This exercise is unavailable. Ask for a new challenge.'));
  const choice = battle.choices[invite.choice ?? -1];
  const order = choice ? choice.label + ' · ' + choice.detail : battle.title;
  compose(table, parent, 'pilot', { invite, order });
}

const prompts: Record<Station, string> = {
  scout: 'Check the flagship and visitor slots. Is the approach still clear?',
  maker: 'Choose an escort that can reach the threat. Which layer should we cover?',
  pilot: 'Fly the approach and send back your order. Can you protect the flagship?',
  captain: 'Should we hold or review the raid? Tell us what would change your call.',
};
type Attachment = { invite?: TurnInvite; order?: string; report?: Brief; request?: Station; answering?: boolean };
export function compose(table: Table, parent?: Entry, initial: Station = 'scout', options: Attachment = {}) {
  const { invite, order, report, request } = options;
  const answering = parent?.request === initial && (options.answering || invite);
  if (report && sim(table.world)) return fail(Error('Choose a network campaign to attach this report.'));
  const { op, scope } = table;
  const author = input('author', 'Your callsign', MAX_AUTHOR);
  const callsign = 'xyz.callsign:' + scope;
  author.value = formName(callsign);
  const note = h('textarea', { class: 'wt-note', rows: 3, maxLength: MAX_NOTE });
  const credit = h('select', { class: 'wt-effect' }, opt('', 'Reply only'),
    Object.entries(effects).map(([id, title]) => opt(id, title)));
  const ask = h('select', { class: 'wt-request' }, !request && opt('', 'No request'),
    roles.map(r => opt(r, stations[r].name)));
  ask.value = request || '';
  const drill = h('select', { class: 'wt-challenge' });
  const flight = field('Flight recorder', drill);
  const source = h('select', { class: 'wt-source' }, roles.map(r => opt(r, stations[r].name)));
  source.value = initial;
  let role = initial;
  function updateFlight() {
    flight.hidden = ask.value !== 'pilot' || !!invite || !request && role === 'pilot';
    const testHull = request ? parent?.hull : role === 'maker';
    drill.replaceChildren(...testHull ? [opt('escort', 'Test this escort')] : [], ...drills.map(([id, name]) => opt(id, name)));
  }
  let suggested = '';
  ask.onchange = () => {
    updateFlight();
    const prompt = prompts[ask.value as Station] || '';
    if (!note.value.trim() || note.value === suggested) note.value = prompt;
    suggested = prompt;
  };
  if (request) ask.dispatchEvent(new Event('change'));
  const rolesBar = h('div', { class: 'wt-stations' });
  const desk = h('div', { class: 'wt-desk' });
  const fake = sim(op.world);
  const planets = () => distinct([op.world, ...op.entries.map(e => e.world)]);
  const place = fake ? h('select', { class: 'wt-place' },
    [...worlds(), ...planets().filter(id => +id.slice(4) > exercise.length).map(id => opt(id, name(id)))]) : null;
  if (place) place.value = parent?.world || table.world;
  const real = fake ? null : locationField(planets(), report?.sight?.target.planetId || parent?.world || table.world);
  const planet = place || real!.planet;
  const world = () => planet.value.trim();
  const tools = h('div', { class: 'wt-tools' });
  let read: () => Partial<Entry> = () => ({});
  let pending: AbortController | undefined;
  const putBrief = (b: Brief): Partial<Entry> => ({
    brief: pack(b), ...(b.role === 'maker' ? { hull: b.hull, layer: b.layer } : b.role === 'captain' ? { call: b.call } : {}),
  });

  function change(r: Station, supplied?: Brief) {
    pending?.abort();
    role = r;
    updateFlight();
    for (const el of rolesBar.querySelectorAll('button')) el.setAttribute('aria-pressed', String(el.dataset.role === role));
    note.placeholder = { scout: 'What changed since the last watch?', maker: 'What can this hull do for the crew?',
      captain: 'What would change your call?', pilot: 'Give the next pilot a hint. Keep the order secret.' }[role];
    tools.replaceChildren();
    desk.replaceChildren();
    read = () => ({});
    if (role === 'maker') {
      const layer = h('select', { class: 'wt-layer' }, AMBITS.map(a => opt(a, a)));
      const hull = h('select', { class: 'wt-hull' });
      const target = parent?.brief && parent.world === world() ? unpack(parent.brief)?.sight?.target : undefined;
      layer.value = target?.layer || parent?.layer || 'space';
      const power = text('');
      const compare = () => {
        const t = typeOf(+hull.value);
        power.textContent = 'Build ' + formatPower(t.buildDraw) + ' · ' + t.buildCharge + ' charge · Online ' + formatPower(t.passiveDraw);
      };
      const fill = () => {
        hull.replaceChildren(...hullsFor(layer.value as Ambit, target?.hidden).map(id => opt(String(id), typeOf(id).type)));
        compare();
      };
      hull.onchange = compare;
      layer.onchange = fill;
      fill();
      if (target?.layer) desk.append(text('Reported flagship · ' + target.layer + (target.hidden ? ' · Concealed, match its layer' : '')));
      desk.append(row(field('Target layer', layer), field('Escort design', hull)), power);
      read = () => ({ layer: layer.value as Ambit, hull: +hull.value });
    } else if (role === 'captain') {
      const call = h('select', { class: 'wt-call' }, opt('hold', 'Hold the fleet'), opt('review', 'Review the raid'));
      desk.append(field('Recommendation only · no fleet orders', call));
      read = () => ({ call: call.value === 'hold' ? 'hold' : 'review' });
    } else if (role === 'pilot') {
      if (invite) {
        desk.append(label(invite.choice === undefined ? 'Attach exercise' : 'Attach my simulated order'),
          text(order || invite.code.slice(0, 32)), text('The crew can replay the exercise' +
            (invite.choice === undefined ? '.' : ' and compare your order after trying their own.') +
            (invite.code.startsWith('T') ? ' Includes the battle seed, fleets and recorded orders.' : '')));
        read = () => ({ turn: invite.code, choice: invite.choice });
      } else {
        const pick = h('select', { class: 'wt-drill' }, drills.map(([id, name]) => opt(id, name)), opt('link', 'Paste a challenge link'));
        const link = input('link', 'Turning Point' + (fake ? '' : ' or recorded attack') + ' link', 18000);
        link.hidden = true;
        pick.onchange = () => { link.hidden = pick.value !== 'link'; };
        desk.append(field('Flight challenge', pick), link);
        read = () => {
          if (pick.value !== 'link') return { turn: pick.value };
          const path = challengePath(link.value.trim(), routeUrl('/'));
          if (path.startsWith('/turn')) return { turn: path.slice(path.indexOf('#play=') >= 0 ? 11 : 6) };
          if (path && !fake) return { attack: path };
          throw Error('Paste a challenge from this site for the selected theatre.');
        };
      }
    }
    if (fake || role === 'pilot') {
      if (role === 'scout') desk.append(text('Exercise log · name a threat or an opening for your crew.'));
      return;
    }
    const reports = journal().reports.filter(b => b.role === role && (!b.sight || b.sight.target.planetId === world()) &&
      (b.role !== 'maker' || !b.depot));
    const attach = (b: Brief) => {
      const status = b.sight ? sightingStatus(b.sight) + ' · ' + b.sight.target.ore + ' ore · block ' + b.sight.height : '';
      const detail = b.role === 'maker' ? typeOf(b.hull).type + ' · ' + b.layer : b.role === 'captain' ? b.call : '';
      desk.replaceChildren(label('Attached · ' + date(b.at)), text([detail, status].filter(Boolean).join(' · ')),
        btn('detach', 'Remove attachment', 'back', () => change(role)));
      tools.replaceChildren();
      read = () => putBrief(b);
    };
    if (supplied) { attach(supplied); return; }
    if (role === 'scout' || role === 'captain') {
      const scan = btn('scan', 'Scan planet', 'eye', async () => {
        scan.disabled = true;
        scan.querySelector('span')!.textContent = 'Scanning…';
        const task = pending = new AbortController();
        try {
          const sight = await observe(world(), task.signal);
          if (!scan.isConnected || task.signal.aborted || !table.valid()) return;
          const earlier = [...op.entries].reverse().find(e => e.world === world() && e.brief && unpack(e.brief)?.sight);
          const prior = earlier?.brief ? unpack(earlier.brief)?.sight : undefined;
          const pair = comparable(prior, sight);
          if (role === 'captain') {
            const recommendation = read;
            read = () => putBrief({ role: 'captain', at: Date.now(), sight, call: recommendation().call! });
            desk.append(label('Attached · ' + date(sight.at) + ' · block ' + sight.height),
              text(sightingStatus(sight) + ' · ' + sight.target.ore + ' ore'),
              btn('detach', 'Remove attachment', 'back', () => change(role)));
            tools.replaceChildren();
          } else attach({ role: 'scout', at: Date.now(), sight, ...(pair && { prior }) });
          if (pair) {
            const diff = changes(prior, sight);
            desk.append(label('Since ' + earlier!.author + ' · block ' + prior.height),
              ...diff.map(c => text(c.label + ' · ' + c.before + ' → ' + c.after)));
            if (!diff.length) desk.append(text('No change in observed defences, visitors or ore.'));
          }
        } catch (e) {
          if (scan.isConnected && !task.signal.aborted) {
            fail(e);
            scan.disabled = false;
            scan.querySelector('span')!.textContent = 'Retry scan';
          }
        }
      });
      tools.append(scan);
    }
    if (reports.length) {
      const choose = h('select', { class: 'wt-report', 'aria-label': 'Attach from Guild Watch' }, opt('', 'Attach from Guild Watch…'),
        reports.map((b, i) => opt(String(i), date(b.at) + ' · ' + (b.role === 'maker' ? typeOf(b.hull).type : b.role === 'captain' ? b.call : sightingStatus(b.sight)))));
      choose.onchange = () => { if (choose.value) attach(reports[+choose.value]); };
      tools.append(choose);
    }
  }

  if (!invite && !request && !answering) for (const r of roles) {
    const key = h('button', { type: 'button', 'data-role': r, onclick: () => change(r) }, glyph(stations[r].glyph, 23),
      h('span', null, shortRole[r]));
    rolesBar.append(key);
  }
  if (!request) {
    planet.oninput = () => change(role);
    change(initial, report);
  }
  const save = btn('save', request ? 'Log call' : answering ? 'Save reply locally' : 'Log dispatch', 'check', async () => {
    try {
      if (!fake && !validId(world(), '2-')) throw Error('Enter a planet ID such as 2-42.');
      const e: Entry = { id: uid(), at: Math.max(Date.now(), (op.entries.at(-1)?.at || 0) + 1),
        role: request ? source.value as Station : role, world: world(), parent: parent?.id, author: author.value, note: note.value, ...read() };
      if (credit.value && parent) e.effect = credit.value as Entry['effect'];
      if (ask.value) {
        e.request = ask.value as Station;
        if (e.request === 'pilot' && !e.turn) {
          if (drill.value === 'escort') {
            const blueprint = request ? parent : e;
            if (!blueprint?.hull || !blueprint.layer) throw Error('Pick an escort first.');
            const { escortTurn } = await import('../../sim/escortTurn');
            if (!save.isConnected || !table.valid()) return;
            e.turn = escortTurn(blueprint.hull, blueprint.layer).code;
          } else e.turn = drill.value;
        }
      }
      if (e.turn && !invite) {
        const { openTurn } = await import('../../sim/turning');
        if (!save.isConnected || !table.valid()) return;
        if (!openTurn(e.turn)) throw Error('This drill cannot be replayed. Check the challenge link.');
      }
      table.save({ ...op, entries: [...op.entries, e] }, e.id);
      const saved = table.op.entries.find(v => v.id === e.id);
      if (!saved) return;
      try { localStorage.setItem(callsign, author.value.trim()); } catch { /* Optional. */ }
      rememberAuthor(scope, table.op, saved);
      table.celebrate();
    } catch (e) { fail(e); }
  }, true);

  const header = row(label(op.title + (parent ? ' · Reply to ' + parent.author : ' · Local copy')));
  if (invite && !parent) {
    const all = readLibrary(scope);
    if (!all.some(o => o.id === nightfall.id)) all.push(nightfall);
    const list = h('select', { class: 'wt-dest', 'aria-label': 'Campaign' },
      all.filter(o => !o.closed).map(o => opt(o.id, o.title)), opt('', 'New campaign…'));
    list.value = op.id;
    list.onchange = () => {
      const next = all.find(o => o.id === list.value);
      if (!next) return create(table, '', () => compose(table, undefined, 'pilot', options));
      table.select(next);
      compose(table, undefined, 'pilot', options);
    };
    header.replaceChildren(field('Destination', list));
  }
  const title = request ? 'Raise a call' : invite ? 'Flight recorder' : answering ? 'Answer as ' + shortRole[initial] : 'New dispatch';
  if (answering && parent) header.append(label(name(parent.world)), text(parent.note));
  const where = place ? field('Exercise world', place) : real!.content;
  const target = field(request ? 'Request help from' : 'Ask the next station', ask);
  const detail = request ? [row(field('Your station', source), target)] : [rolesBar, desk, tools, target];
  detail.push(flight);
  if (parent && !request) detail.push(field('Credit ' + parent.author, credit));
  const dialog = table.modal(title, header, field('Callsign', author),
    ...answering ? [] : [where], ...detail, field(request ? 'What do you need?' : 'Dispatch', note),
    text('Only your copy changes. Choose Share to send it to the crew.'), save);
  dialog.addEventListener('wt-close', () => pending?.abort(), { once: true });
}
