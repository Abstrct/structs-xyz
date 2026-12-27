/* Local exercises for Guild Watch. No live targets or orders enter training. */
import '../../styles/watch-drill.css';
import { audio } from '../../core/audio';
import { copyText, h } from '../../core/dom';
import { routeUrl } from '../../core/nav';
import { record } from '../../game/record';
import { roles, station, type Role } from '../../game/watch/brief';
import { drillProgress, drills, type Call, type Drill } from '../../game/watch/drill';
import { completePatrol, dailyPatrol, DAY, PATROL_KEY, PATROL_XP, patrolName, patrolProgress, relayPath, utcDay } from '../../game/watch/patrol';
import { finishRelay, relayKey, relayProgress } from '../../game/watch/relay';
import { icon } from '../icons';
import { portrait } from './portrait';

const cities = { scout: 'Manila', maker: 'Lagos', captain: 'Recife' };
const glyph = (id: string, size = 16) => h('span', { class: 'wd-icon', html: icon(id, size), 'aria-hidden': 'true' });
const action = (key: string, symbol: string, text: string, onclick: () => void, primary = false) =>
  h('button', { type: 'button', class: primary ? 'wd-next' : 'wd-practice', 'data-k': key, onclick }, glyph(symbol), text);
const bar = (role: Role, meter: HTMLElement) => h('div', { class: 'wd-bar' },
  glyph(station[role].glyph, 17), h('strong', null, 'Local training'),
  h('span', { class: 'wd-shift' }, cities[role], ' · ', station[role].name), meter);

function createRoot(host: HTMLElement, role: Role) {
  const root = h('section', { class: 'watch-drill', 'aria-label': station[role].name + ' training' });
  host.replaceChildren(root);
  // Enter can move focus from a choice to Next before the key comes up.
  root.addEventListener('keydown', e => {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
  });
  return root;
}

function figure(choice: Call) {
  if (!choice.typeId) return glyph(choice.icon, 21);
  const img = portrait(choice.typeId, 144);
  return h('span', { class: 'wd-hull' }, img, glyph(choice.icon, 23));
}

interface Result {
  lead: string;
  actions: HTMLButtonElement[];
}

function present(root: HTMLElement, drill: Drill, header: HTMLElement[], round: number, focus: boolean,
  won: () => Result | Promise<Result | void>, valid = () => true) {
  let solved = false;
  const readings = h('div', { class: 'wd-readings' }, ...drill.readings.map(r =>
    h('div', { class: 'wd-read' }, h('small', null, r.label), h('div', null,
      r.before ? h('span', { class: 'wd-before' }, r.before, ' → ') : null, h('strong', null, r.value)))));
  const message = h('div', { class: 'wd-msg', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const footer = h('div', { class: 'wd-footer' }, message);
  const options = h('div', { class: 'wd-options', role: 'group', 'aria-label': drill.prompt });
  const buttons: HTMLButtonElement[] = [];
  const answer = async (btn: HTMLButtonElement, choice: Call, fromKeys: boolean) => {
    if (solved || btn.disabled || !root.contains(btn) || !valid()) return;
    btn.disabled = true;
    btn.classList.add(choice.correct ? 'wd-hit' : 'wd-miss');
    btn.append(glyph(choice.correct ? 'check' : 'back', 14));
    footer.className = 'wd-footer ' + (choice.correct ? 'success' : 'retry');
    if (!choice.correct) {
      audio.play('deny', .5);
      message.replaceChildren(h('strong', null, 'Try again. '), choice.reason);
      if (fromKeys) buttons.find(b => !b.disabled)?.focus({ preventScroll: true });
    } else {
      solved = true;
      for (const b of buttons) b.disabled = true;
      audio.play('confirm', .75);
      const result = await won();
      if (!result || !root.contains(btn) || !valid()) return;
      const { lead, actions } = result;
      message.replaceChildren(h('strong', null, lead + ' '), choice.reason);
      footer.append(h('div', { class: 'wd-actions' }, ...actions));
      if (fromKeys) actions[0].focus({ preventScroll: true });
    }
    footer.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  // Keep the answer keys attached to their choices as the cards rotate on replay.
  for (let i = 0; i < drill.calls.length; i++) {
    const key = (i + round) % drill.calls.length;
    const choice = drill.calls[key];
    const btn = h('button', {
      class: 'wd-choice', type: 'button', 'data-k': drill.id + '-' + key,
      onclick: (e: MouseEvent) => answer(btn, choice, e.detail === 0),
    }, figure(choice), h('span', { class: 'wd-label' }, choice.label, choice.detail ? h('small', null, choice.detail) : null));
    buttons.push(btn);
    options.append(btn);
  }
  options.addEventListener('keydown', e => {
    const dir = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
    if (!dir) return;
    const available = buttons.filter(b => !b.disabled);
    const target = available[available.indexOf(e.target as HTMLButtonElement) + dir];
    if (target) { e.preventDefault(); target.focus(); }
  });

  root.replaceChildren(...header, h('h3', null, drill.title), h('p', { class: 'wd-brief' }, drill.prompt), readings, options, footer);
  if (focus) {
    buttons[0].focus({ preventScroll: true });
    root.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

export function mountDrill(host: HTMLElement, role: Role, onWin: (id: string) => void, navigate: (p: string) => void): () => void {
  const deck = drills[role];
  const root = createRoot(host, role);
  let marks = drillProgress(record.r.missions);
  const pending = deck.findIndex(d => !marks.has(d.id));
  let at = Math.max(0, pending);
  let round = pending < 0 ? 1 : 0;
  let light: () => void;

  const paint = (focus = false) => {
    const drill = deck[at];
    const last = at === deck.length - 1;
    const meter = h('span', { class: 'wd-meter', role: 'img' });
    const credit = h('span', { class: 'wd-credit' });
    const status = h('div', { class: 'wd-career' }, 'Career drill ' + (at + 1), credit);
    const replay = marks.has(drill.id);
    light = () => {
      const count = deck.filter(d => marks.has(d.id)).length;
      credit.textContent = !marks.has(drill.id) ? '40 XP on first clear' : replay ? 'Already cleared' : '40 XP earned';
      meter.setAttribute('aria-label', count + ' of ' + deck.length + ' cleared. Drill ' + (at + 1) + '.');
      meter.replaceChildren(...deck.map((d, i) => h('i', { class: marks.has(d.id) ? 'done' : i === at ? 'current' : '' })),
        h('span', null, count + ' / ' + deck.length));
    };
    light();
    present(root, drill, [bar(role, meter), status], round, focus, () => {
      const first = !marks.has(drill.id);
      const next = action(last ? 'drill-replay' : 'drill-next', last ? 'replay' : 'play', last ? 'Replay' : 'Next', () => {
        if (!root.contains(next)) return;
        audio.play('select');
        if (last) { at = 0; round++; } else at++;
        paint(true);
      }, true);
      const actions = [next];
      if (last) actions.push(action('drill-practice', 'target', 'Practice battle', () => navigate('/sim')));
      if (first) onWin(drill.id);
      const lead = last && role === 'captain' ? 'Good hold.' : last ? 'Drills complete.' : 'Good call.';
      return { lead: first ? lead : 'Replay · no XP.', actions };
    });
  };
  paint();
  const off = record.onChange(r => { marks = drillProgress(r.missions); light(); });
  return () => { off(); root.remove(); root.replaceChildren(); };
}

/** Replay one station or pick up the next unfinished station in the same case. */
export function mountPatrol(host: HTMLElement, role: Role, navigate: (p: string) => void, fixedDay?: number): () => void {
  const root = createRoot(host, role);
  const meter = h('span', { class: 'wd-meter', role: 'img' });
  const credit = h('span', { class: 'wd-credit' });
  const route = h('div', { class: 'wd-route' });
  const relay = fixedDay !== undefined;
  let patrol = dailyPatrol(relay ? fixedDay * DAY : Date.now());
  const toggle = h('summary', { 'data-k': 'patrol-archive' }, 'Past patrols · 7 days');
  const week = h('div');
  const archive = h('details', { class: 'wd-archive' }, toggle,
    h('p', null, 'Play as ' + station[role].name + '. Earn one stamp per station on this device. No XP.'), week);
  const refresh = () => {
    if (!archive.open || !root.isConnected || document.hidden) return;
    const today = utcDay(), active = document.activeElement;
    const href = active instanceof HTMLAnchorElement && week.contains(active) && active.href;
    week.replaceChildren(...Array.from({ length: 7 }, (_, i) => {
      const day = today - i - 1, done = relayProgress(day);
      const date = new Date(day * DAY).toISOString().slice(0, 10);
      const stamps = [...done].map(r => station[r].name).join(', ');
      return h('a', { href: relayPath(role, day), 'aria-current': day === fixedDay ? 'page' : undefined,
        'aria-label': patrolName(day) + ' · ' + date + ' UTC · ' + (stamps ? 'Stamped · ' + stamps : 'No stamps') },
        h('b', null, patrolName(day)), h('time', { dateTime: date }, date),
        h('span', null, roles.map(r => h('i', { class: r + (done.has(r) ? ' stamped' : ''),
          title: station[r].name + (done.has(r) ? ' · stamped' : '') }, glyph(station[r].glyph))),
          h('strong', null, done.size + ' / 3')));
    }));
    if (href) ([...week.querySelectorAll('a')].find(a => a.href === href) || toggle).focus({ preventScroll: true });
  };
  archive.ontoggle = () => {
    // A closed details can retain link geometry in Chromium. Keep those
    // links out of controller navigation while the list is folded.
    if (!archive.open) { week.replaceChildren(); return; }
    refresh();
    archive.scrollIntoView({ block: 'nearest' });
  };
  const collection = h('span');
  let timer = 0;
  let round = 0;
  const update = () => {
    if (relay) {
      // A relay link tells you which question to play. It makes no claims
      // about other players, even if they passed it on after solving it.
      const done = relayProgress(patrol.day);
      meter.textContent = done.size + ' / 3 · No XP';
      collection.textContent = done.size + ' / 3 stamps · No XP';
      meter.setAttribute('aria-label', done.size + ' of 3 practice stamps. No XP.');
      if (!route.childElementCount) route.append(...roles.map(r => h('a', { href: relayPath(r, patrol.day),
        'aria-current': r === role ? 'step' : undefined })));
      roles.forEach((r, i) => {
        const el = route.children[i];
        el.classList.toggle('done', done.has(r));
        el.setAttribute('aria-label', cities[r] + ' · ' + station[r].name + (done.has(r) ? ' · stamped' : ''));
        el.replaceChildren(glyph(done.has(r) ? 'check' : station[r].glyph), cities[r]);
      });
      refresh();
      return done;
    }
    const done = patrolProgress();
    meter.setAttribute('aria-label', done.size + ' of 3 patrol stations cleared today');
    meter.replaceChildren(...roles.map(r => h('i', { class: done.has(r) ? 'done' : r === role ? 'current' : '' })),
      h('span', null, done.size + ' / 3'));
    route.replaceChildren(...roles.map(r => h('span', { class: done.has(r) ? 'done' : '', 'aria-current': r === role ? 'step' : undefined,
      title: station[r].name }, glyph(done.has(r) ? 'check' : station[r].glyph), cities[r])));
    credit.textContent = done.has(role) ? 'Cleared today' : PATROL_XP + ' XP on first clear';
    return done;
  };
  const current = () => {
    if (relay || patrol.day === utcDay()) return true;
    patrol = dailyPatrol();
    round = 0;
    paint(false);
    return false;
  };
  const paint = (focus: boolean) => {
    window.clearTimeout(timer);
    if (!relay) timer = window.setTimeout(current, Math.max(1, (patrol.day + 1) * DAY - Date.now() + 50));
    const cleared = update();
    const day = patrol.day;
    const date = new Date(day * DAY).toISOString().slice(0, 10) + ' UTC';
    const name = h('strong', null, (relay ? 'Patrol relay · ' : 'Daily patrol · ') + patrol.name);
    if (relay) credit.textContent = date;
    const prior = roles[(roles.indexOf(role) + 2) % roles.length];
    const strip = h('div', { class: 'wd-patrol' }, glyph('target'), name, credit,
      (relay ? role !== 'scout' : cleared.has(prior))
        ? h('span', { class: 'wd-signal' }, cities[prior] + ' · ' + patrol.signal[prior])
        : h('span', null, relay ? 'First scan · Manila' : 'New case at 00:00 UTC'));
    const nextRole = roles[(roles.indexOf(role) + 1) % roles.length];
    const pass = h('div', { class: 'wd-pass' });
    const invite = (to: Role) => {
      const copy = action(to === role ? 'patrol-copy' : 'patrol-pass', 'link',
        to === role ? 'Copy challenge' : 'Copy for ' + cities[to],
        () => copyText(routeUrl(relayPath(to, day)), cities[to] + ' practice link copied'));
      const other = relay
        ? action('patrol-today', 'target', 'Today’s patrol', () => navigate('/watch/' + role + '/patrol'))
        : action('patrol-yesterday', 'clock', 'Play yesterday', () => navigate(relayPath(role, day - 1)));
      pass.replaceChildren(h('div', null,
        h('strong', null, to === role ? 'Challenge a ' + station[to].name : cities[to] + ' · ' + station[to].name),
        h('span', null, 'Anyone with the link can play. Paste it alone in guild chat to list it in Handoffs.')),
        h('div', { class: 'wd-actions' }, copy, other));
    };
    const replay = action('patrol-replay', 'replay', 'Replay', () => {
      if (current()) { round++; paint(true); }
    });
    const report = (paid = false, focus = false) => {
      const d = patrol.debrief;
      const home = action('patrol-home', 'team', 'Back to Watch', () => navigate('/watch'), true);
      const escort = h('button', { type: 'button', 'data-k': 'patrol-hull', title: d.hull.label + ' vs ' + patrol.scout.readings[1].value,
        onclick: () => navigate('/watch/maker/' + d.layer + '-' + d.hull.typeId) }, figure(d.hull), 'View escort');
      if (!relay) name.textContent = patrol.name;
      strip.lastElementChild?.replaceWith(h('span', null, d.assignment));
      credit.replaceWith(h('span', { class: 'wd-credit' },
        relay ? date : paid ? cities[role] + ' · +' + PATROL_XP + ' XP' : round ? 'Replay · no XP' : 'Local training'));
      const team = h('div', { class: 'wd-team' + (paid ? ' earned' : ''), role: 'status' },
        h('div', null, h('strong', null, relay ? 'Relay debrief' : 'Patrol complete'),
          relay ? collection : roles.length + ' stations · ' + roles.length * PATROL_XP + ' XP today'),
        roles.map(r => h('span', { class: r, title: station[r].name }, glyph(station[r].glyph, 18))));
      invite(nextRole);
      root.replaceChildren(team, strip,
        h('div', { class: 'wd-verdict' }, h('div', null,
          h('small', null, patrol.crew + (patrol.hold ? ' · Hold confirmed' : ' · Checks met')),
          h('h3', { role: 'status' }, d.verdict)), escort),
        h('ol', { class: 'wd-report wd-msg' }, roles.map(r =>
          h('li', null, glyph(station[r].glyph, 20), h('div', null, h('strong', null, cities[r] + ' · ' + station[r].name), h('br'), d[r])))),
        h('div', { class: 'wd-actions' }, home, replay), pass, archive);
      if (focus) {
        // A short panel cannot show both the crew and the footer. Start
        // at the first visible control so the award stays in view.
        const short = root.offsetHeight > (root.closest('.gw')?.clientHeight ?? innerHeight);
        root.scrollIntoView({ block: short ? 'start' : 'nearest' });
        (short ? escort : home).focus({ preventScroll: true });
      }
    };
    if (!relay && !round && cleared.size === roles.length) return report();
    invite(role);
    present(root, patrol[role], [bar(role, meter), strip, route], round, focus, async () => {
      if (relay) {
        await finishRelay(role, day);
        if (!root.isConnected) return;
        const complete = update().size === roles.length;
        invite(nextRole);
        const captain = role === 'captain';
        const follow = captain || complete
          ? action('patrol-debrief', 'team', 'Open debrief', () => report(false, true), true)
          : action('patrol-next', station[nextRole].glyph, 'Play ' + cities[nextRole],
            () => navigate(relayPath(nextRole, day)), true);
        const lead = captain ? (patrol.hold ? 'Good hold.' : 'Ready for review.') : 'Ready for ' + cities[nextRole] + '.';
        const award = complete ? 'All three stamps collected.' : cities[role] + ' stamp earned. ' + lead;
        return { lead: cleared.has(role) ? lead : award, actions: [follow, replay] };
      }
      const paid = await completePatrol(role, day, xp => record.gain(xp));
      if (!root.isConnected || day !== patrol.day || !current()) return;
      const done = update();
      const here = roles.indexOf(role);
      const next = [...roles.slice(here + 1), ...roles.slice(0, here)].find(r => !done.has(r));
      if (!next) return report(paid, true);
      invite(nextRole);
      const follow = action('patrol-next', station[next].glyph, station[next].name, () => navigate('/watch/' + next + '/patrol'), true);
      const lead = role === 'scout' ? 'Lagos has your fix.' : role === 'maker' ? 'Recife has your design.'
        : patrol.hold ? 'Good hold.' : 'Ready for review.';
      return { lead: paid ? lead + ' +' + PATROL_XP + ' XP.' : 'Replay · no XP.', actions: [follow, replay] };
    }, current);
    root.append(pass, archive);
    refresh();
  };
  const sync = (event: Event) => {
    if (document.hidden) return;
    if (event instanceof StorageEvent && event.key && event.key !== PATROL_KEY && event.key !== relayKey) return;
    if (current()) {
      update();
      if (!relay) refresh();
    }
  };
  paint(false);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('storage', sync);
  return () => {
    document.removeEventListener('visibilitychange', sync);
    window.removeEventListener('storage', sync);
    window.clearTimeout(timer);
    root.remove();
    root.replaceChildren();
  };
}
