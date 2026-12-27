import '../../styles/warBoard.css';
import { audio } from '../../core/audio';
import { h } from '../../core/dom';
import { goTo } from '../../core/nav';
import { readLibrary, type Entry, type Station } from '../../game/campaign';
import { answers, openCalls, thread } from '../../game/calls';
import { comparable, unpack } from '../../game/watch/brief';
import { changes, type Sighting } from '../../game/watch/scout';
import { compose } from './author';
import { action, btn, date, effects, fail, glyph, label, name, row, shortRole, sim, stations, text, type Table } from './kit';
import { mine, share } from './library';
import { authored, signals } from './signals';
import { answerButton, writable } from './calls';

const next: Record<Station, Station> = { scout: 'maker', maker: 'pilot', pilot: 'captain', captain: 'scout' };

/** Acknowledging a transmission takes it out of the return briefing, but
 * players should still be able to find it months later. Only local author
 * marks identify the player's work, including in archived campaigns. */
function history(table: Table, focus?: Entry) {
  const { scope } = table;
  const replies = readLibrary(scope).flatMap(op => {
    const mine = new Map(op.entries.filter(e => authored(scope, op, e)).map(e => [e.id, e]));
    return op.entries.flatMap(e => {
      const parent = e.parent && mine.get(e.parent);
      return parent && !mine.has(e.id) ? [{ op, parent, e }] : [];
    });
  }).sort((a, b) => b.e.at - a.e.at);
  const list = h('div', { class: 'wt-list' });
  const nav = row();
  const page = (start: number) => {
    list.replaceChildren();
    for (const { op, parent, e } of replies.slice(start, start + 8)) {
      const open = () => {
        const current = readLibrary(scope).find(o => o.id === op.id);
        const reply = current?.entries.find(r => r.id === e.id && r.at === e.at);
        if (!table.valid()) return;
        if (!current || !reply) return history(table, focus);
        table.select(current, e.id);
        debrief(table, reply);
      };
      list.append(h('button', { class: 'wt-record wt-memory', onclick: open },
        glyph(stations[parent.role].glyph, 25), h('div', null,
          label(op.title + ' · ' + date(e.at)), h('b', null, e.author + ' · ' + (e.effect ? '“' + effects[e.effect] + '”' : action(e))),
          text('Your ' + shortRole[parent.role] + ' dispatch · ' + name(parent.world)), e.note && text(e.note))));
    }
    nav.replaceChildren(btn('board', 'Calls', 'back', () => calls(table, focus)));
    if (start) nav.append(btn('newer', 'Newer', 'back', () => page(start - 8)));
    if (start + 8 < replies.length) nav.append(btn('older', 'Older', 'book', () => page(start + 8)));
    if (nav.isConnected) {
      nav.closest('.wt-dialog')!.scrollTop = 0;
      list.querySelector('button')?.focus({ preventScroll: true });
    }
  };
  page(0);
  table.modal('Your impact', label('On this device · ' + replies.length + (replies.length === 1 ? ' reply' : ' replies')),
    nav, text(replies.length ? 'Pick a reply to replay the thread. Credit comes from crew reports.' :
      'Log a dispatch and share it. When you merge your crew’s replies, come back to see what they did with your work.'), list);
}

/** A call is a request in a local copy. Nothing is assigned or posted by
 * opening the board. Branches from other crews can coexist after a merge. */
export function calls(table: Table, focus?: Entry) {
  const { op, preview, world } = table;
  const open = openCalls(op);
  const done = op.entries.filter(e => e.request && answers(op, e).length);
  const board = h('div', { class: 'wt-list' });
  for (const e of open) {
    const role = e.request!;
    const pick = btn('locate', 'On map', 'planet', () => table.jump(e.id));
    board.append(h('section', { class: 'wt-task', 'data-role': role },
      row(glyph(stations[role].glyph, 22), h('strong', null, stations[role].name), label(name(e.world))),
      text(e.note), label(e.author + ' · ' + date(e.at)),
      row(writable(table) && answerButton(table, e), pick)));
  }
  const actions = row();
  if (writable(table)) actions.append(btn('raise', 'Raise a call', 'news', () =>
    compose(table, focus, focus?.role || 'captain', { request: focus ? next[focus.role] : 'scout' }), true));
  if (focus) actions.append(btn('trace', 'Debrief', 'replay', () => debrief(table, focus)));
  if (!preview && op.entries.length) actions.append(btn('pass', 'Share', 'send', () => share(table)));
  const answered = done.reverse().map(e => btn('answered', shortRole[e.request!] + ' · ' + name(e.world) + ' · ' +
    answers(op, e).map(r => r.author).join(', '), 'check', () => debrief(table, e)));
  const news = !preview ? signals().filter(s => s.kind === 'incoming' || !s.path.startsWith('/war/' + op.id + '/')).slice(0, 3) : [];
  const other = news.map(s => btn('lead', s.campaign + ' · ' + s.title, s.glyph, () => {
    if (!table.valid()) return;
    const current = signals().find(v => v.id === s.id && v.path === s.path);
    if (current) goTo(current.path);
    else calls(table, focus);
  }));
  const exercise = h('button', { class: 'wt-sunrise', onclick: () => { audio.play('warp'); goTo('/sunrise'); } },
    h('img', { src: '/img/sunrise.webp', alt: '' }), label('Four stations · Solo exercise'),
    h('strong', null, 'Black Sunrise'), row(glyph('play'), 'Fly the operation'));
  const dialog = table.modal('Answer the Call', label(op.title + ' · ' + name(world) + (sim(world) ? ' · Exercise' : ' · Player reports')),
    actions, label(open.length + ' open · ' + done.length + ' answered'),
    ...!writable(table) ? [text(preview ? 'Review and follow this copy before answering.' :
      op.closed ? 'Reopen this campaign to take a call.' : 'The chapter is full. Start a new one to log more calls.')] :
      !open.length ? [text('No open calls. Ask a station for help here, then share the campaign with your crew.')] : [],
    board, ...other.length ? [label('From your crew'), ...other] : [],
    ...preview ? [] : [btn('history', 'Your impact', 'star', () => history(table, focus))],
    ...answered.length ? [label('Answered calls'), ...answered] : [], exercise);
  dialog.classList.add('wt-board');
}

/** Only compare readings on the selected thread. Keep a disputed or older
 * scan separate, even when players reused the same display name. */
function evidence(path: Entry[]) {
  const events: HTMLElement[] = [];
  const readings = new Map<string, Sighting>();
  for (const e of path) {
    const report = e.brief && unpack(e.brief);
    if (!report || !report.sight) continue;
    const after = report.sight;
    const before = readings.get(e.world);
    if (comparable(before, after)) {
      const diff = changes(before, after);
      if (diff.length) events.push(h('section', { class: 'wt-delta' },
        label('Reported · ' + name(e.world) + ' · #' + before.height + ' → #' + after.height),
        ...diff.slice(0, 3).map(change => text(change.label + ' · ' + change.before + ' → ' + change.after))));
    }
    if (!before || after.at > before.at && after.height >= before.height) readings.set(e.world, after);
  }
  return events.slice(-1);
}

/** Rebuild the requested order only on explicit reveal. Both pilots face
 * the same exchange. A shared claim can never supply the simulated result. */
function compare(table: Table, entries: Entry[], e: Entry) {
  const prior = entries.slice(0, entries.indexOf(e)).reverse().find(p => p.turn === e.turn && p.choice !== undefined);
  const reveal = btn('compare', prior ? 'Compare orders' : 'Reveal trial', 'battle', async () => {
    reveal.disabled = true;
    try {
      const { openTurn, playTurn } = await import('../../sim/turning');
      if (!reveal.isConnected || !table.valid()) return;
      const turn = openTurn(e.turn!);
      if (!turn) throw Error('Flight recorder unavailable.');
      const results = (prior ? [prior, e] : [e]).map(p => {
        const choice = turn.choices[p.choice!];
        if (!choice) throw Error('Unknown order. Try a newer recording.');
        const result = playTurn(turn, choice.msg);
        return h('section', { class: 'wt-delta', 'data-success': String(result.success) },
          label(p.author + ' · ' + choice.label), h('b', null, result.summary), text(result.reason));
      });
      const recap = h('div', { class: 'wt-recap', tabindex: -1, role: 'status' }, label('Simulator · ' + turn.goal), ...results);
      reveal.replaceWith(recap);
      recap.focus();
    } catch (err) { fail(err); reveal.disabled = false; }
  });
  return reveal;
}

/** Play a single line of replies. A split stays selectable, including
 * alternative pilot orders. Names and timestamps alone never link reports. */
export function debrief(table: Table, focus: Entry) {
  const { op, preview } = table;
  const path = thread(op, focus);
  const last = path.at(-1)!;
  const isMine = (e: Entry) => !preview && mine(table, e);
  const myPart = path.filter(isMine);
  const crew = path.filter((e, i) => i > 0 && !isMine(e) && isMine(path[i - 1]));
  const answered = path.filter((v, i) => i > 0 && answers(op, path[i - 1]).includes(v));
  const credited = crew.slice().reverse().find(e => e.effect);
  const headline = credited ? credited.author + ' · “' + effects[credited.effect!] + '”' :
    crew.length ? crew.at(-1)!.author + ' replied to you' :
    answered.length ? answered.at(-1)!.author + ' answered the call' : op.title;
  const worlds = new Set(path.map(e => e.world)).size;
  const hero = h('div', { class: 'wt-impact' }, h('img', { src: '/img/sunrise.webp', alt: '' }),
    label(sim(op.world) ? 'Exercise · Crew log' : 'Crew log · Player reports'),
    h('strong', null, headline), text(path.length + ' dispatch' + (path.length === 1 ? '' : 'es') +
      ' · ' + worlds + ' world' + (worlds === 1 ? '' : 's') +
      (myPart.length ? ' · ' + myPart.length + ' yours' : '')));
  const trace = h('div', { class: 'wt-trace-list' });
  for (const [i, e] of path.entries()) {
    const forks = op.entries.filter(v => v.parent === e.id && v.id !== path[i + 1]?.id);
    const verb = answered.includes(e) ? 'Answered ' + path[i - 1].author : e.parent ? 'Replied to ' + path[i - 1].author : 'First report';
    const trail = h('div', { class: 'wt-trace-point', 'data-role': e.role },
      h('button', { class: 'wt-moment', 'aria-current': String(e.id === focus.id), onclick: () => table.jump(e.id) },
        glyph(stations[e.role].glyph, 22),
        h('div', null, label(verb + ' · ' + name(e.world) + ' · ' + date(e.at)),
          h('b', null, e.author + (isMine(e) ? ' (you)' : '') + ' · ' + action(e)),
          e.effect && label('“' + effects[e.effect] + '”'),
          e.note && text(e.note),
          e.request && action(e) !== shortRole[e.request] + ' requested' && label(shortRole[e.request] + ' requested'))));
    if (e.role === 'pilot' && e.turn && e.choice !== undefined) trail.append(compare(table, path, e));
    for (const fork of forks) trail.append(btn('fork', 'Follow ' + fork.author + ' · ' + action(fork), 'link', () => debrief(table, fork)));
    trace.append(trail);
  }
  const actions = row(btn('run', 'Replay thread', 'replay', () => table.replay(path), true));
  if (last.request && writable(table)) actions.append(answerButton(table, last));
  if (!preview) actions.append(btn('pass', 'Share', 'send', () => share(table)));
  const dialog = table.modal('Operation debrief', hero, actions, ...evidence(path), trace,
    text('Choose a dispatch to revisit it on the map. This path follows replies in this copy. The crew supplies the names and reports.'));
  dialog.classList.add('wt-board');
}
