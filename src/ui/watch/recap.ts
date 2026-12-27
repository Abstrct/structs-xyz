import { h } from '../../core/dom';
import { typeOf } from '../../data/catalogue';
import { station } from '../../game/watch/brief';
import { briefing, onShift, related, type CrewAction, type Observation } from '../../game/watch/crew';
import { chartStart } from '../../game/watch/visits';
import { pulseHours } from '../../game/watch/pulse';
import { action, buttons, label, link, stamp, symbol } from './kit';
import { avatar, designLinks } from './members';

// A trip to the source carries no receipt in the URL or in history. Only
// this page in this tab can resume the same observed activity on Back.
let last: { token: string; key: string; row: string; control: string; origin?: string; path?: string | null } | undefined;

export function recap(fallback: HTMLElement, scope: () => string, follow: (person: string, receipt: string) => void) {
  const title = h('span');
  const head = h('summary', { 'data-k': 'gw-brief' }, symbol('book'), title, h('time', { datetime: 'PT24H' }, '24h'));
  const root = h('details', { class: 'gw-entry gw-recap', hidden: true }, head);
  const box = h('div', { class: 'gw-briefing' });
  const report = h('div', { role: 'status', 'aria-atomic': 'true' });
  const member = h('button', { type: 'button', class: 'gw-portrait', 'data-k': 'gw-brief-log',
    onclick: () => {
      if (!chosen?.playerId || document.hidden || scope() !== key || !onShift(chosen, Date.now())) return;
      remember('gw-brief-log');
      follow(chosen.playerId, chosen.token);
    } });
  const face = h('div', { class: 'gw-face' }, member, report);
  let key = '', rows: Observation[] = [], chosen: Observation | undefined, origin: string | undefined;
  let seen: ReadonlySet<string>, painted = '', clock = 0;
  let feed: Observation[] = [], track: Observation[] = [];
  let back = last && last.token === history.state?.recap ? last : undefined;
  let parked: HTMLElement | undefined;
  const until = performance.now() + 3000;
  const control = (name: string) => box.querySelector<HTMLElement>('[data-k="' + name + '"]');

  function choose(e: Observation, target: string = e.role, from?: string) {
    const changed = chosen !== e;
    origin = from;
    chosen = e;
    draw('gw-brief-' + target);
    if (changed && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const offset = target === 'earlier' ? -9 : 9;
      report.animate([{ transform: 'translateX(' + offset + 'px)', opacity: .78 }, {}], { duration: 170, easing: 'ease-out' });
    }
  }

  // Drag on the illustration only. Vertical movement and pinch zoom stay
  // with the browser. A new selection during a gesture invalidates it.
  face.onpointerdown = start => {
    if (!start.isPrimary || start.pointerType !== 'touch' || track.length < 2 || member.contains(start.target as Node)) return;
    const event = chosen;
    face.setPointerCapture(start.pointerId);
    face.onpointerup = end => {
      if (end.pointerId !== start.pointerId || event !== chosen) return;
      const dx = end.clientX - start.clientX;
      if (Math.abs(dx) > Math.max(42, Math.abs(end.clientY - start.clientY) * 2))
        control(dx > 0 ? 'gw-brief-earlier' : 'gw-brief-later')?.click();
    };
    face.onlostpointercapture = () => { face.onpointerup = null; };
  };

  // Source order is newest first. Play back one station from left to
  // right without acknowledging receipts or displacing an open action.
  function timeline(index: number, bins: number[]) {
    const step = (name: string, key: string, i: number) => {
      const button = action(name, 'brief-' + key, () => {
        if (track[i]) choose(track[i], key);
      });
      button.setAttribute('aria-disabled', String(!track[i]));
      return button;
    };
    const hour = Math.floor((track[index].at - chartStart(clock)) / 3600000);
    const max = Math.max(...bins);
    const bars = h('div', { class: 'gw-bars', 'aria-hidden': 'true' }, ...bins.map((n, i) =>
      h('i', { class: i === hour ? 'here' : n ? 'signal' : '', style: { height: Math.max(3, 22 * Math.sqrt(n / max)) + 'px' } })));
    return h('div', { class: 'gw-brief-track', role: 'group', 'aria-label': 'Station history · left and right arrows' },
      step('Earlier', 'earlier', index + 1),
      h('div', null, bars, h('span', null, (track.length - index) + ' / ' + track.length)),
      step('Later', 'later', index - 1));
  }

  function relatedReports(context: string, peers: CrewAction[]) {
    const caption = context.length === 64 ? 'Same transaction' :
      'Also at ' + (context.startsWith('12-') ? 'depot ' : 'planet ') + context;
    return h('div', { class: 'gw-related', role: 'group', 'aria-label': caption },
      label(caption), ...peers.map(e => {
        const returning = origin === e.token;
        const jump = action('', 'brief-peer-' + e.token, () => {
          if (!chosen || document.hidden || scope() !== key) return;
          // A late observation can remove a match before the next click.
          const next = related(feed, chosen, Date.now(), origin).find(p => p.token === e.token);
          if (next) choose(next, next.role, returning ? undefined : origin || chosen.token);
        });
        jump.classList.add(e.role);
        const name = e.playerName && e.playerName !== e.playerId ? h('bdi', null, e.playerName) : null;
        jump.append(avatar(e.playerId), h('div', null,
          h('span', null, name, name && ' ', e.playerId),
          h('b', null, e.title + (e.hull ? ' · ' + typeOf(e.hull).type : '')), h('time', null, stamp(e.at))),
          symbol(returning ? 'back' : station[e.role].glyph));
        if (returning) jump.setAttribute('aria-label', 'Return to ' + e.playerId + ' · ' + e.title + ' · ' + stamp(e.at));
        return jump;
      }));
  }

  function draw(restore?: string) {
    const row = chosen;
    if (!row || !row.playerId || row.role === 'guild' || !root.open) {
      box.remove();
      painted = '';
      return;
    }
    const { role, playerId, playerName, at, height, path, subject } = row;
    const newer = rows.find(e => e.role === role && e.token !== row.token);
    const read = seen.has(row.token);
    track = feed.filter(e => e.role === role && onShift(e, clock));
    const index = track.indexOf(row), bins = pulseHours(track, clock);
    const peers = related(feed, row, clock, origin);
    // A cached peer may precede its original report on Back. Keep the
    // token until the reader changes selection. Only live matches link.
    const signature = JSON.stringify([row, read, rows.map(e => e.token), index, bins, peers, origin]);
    if (signature !== painted) {
      const focused = document.activeElement as HTMLElement | null;
      if (focused && box.contains(focused)) restore ||= focused.dataset.k;
      painted = signature;
      const tabs = buttons(...rows.map((e, i) => {
        const tab = action(e.role === 'maker' ? 'Yard' : e.role === 'scout' ? 'Scout' : 'Fleet', 'brief-' + e.role, () => choose(rows[i]));
        tab.setAttribute('aria-pressed', String(e.role === role));
        return tab;
      }));
      const [test, market] = designLinks(row);
      const planet = path?.startsWith('/planet/') && path.slice(8);
      const source = market || link(path?.startsWith('/combat/') ? 'Watch replay' : planet ? 'View planet' :
        path?.startsWith('/player/') ? 'View player' : 'View source', path || '/watch/log');
      source.dataset.k = 'gw-brief-source';
      const start = test || (planet && role === 'scout' && link('Scout ' + planet, '/watch/scout/' + planet, true));
      if (start) start.dataset.k = test ? 'gw-brief-test' : 'gw-brief-scan';
      box.className = 'gw-briefing ' + role;
      member.replaceChildren(avatar(playerId), 'Log');
      member.setAttribute('aria-label', 'Crew log · ' + (playerName && playerName !== playerId ? playerName + ' ' : '') + playerId);
      report.replaceChildren(
        label(station[role].name + (read ? ' · Seen' : ' · Unseen')),
        h('h2', null, row.title), ...(subject ? [h('span', null, subject)] : []),
        h('bdi', null, playerName || playerId), playerName && playerId !== playerName ? ' ' + playerId : '',
        h('time', null, stamp(at) + (height ? ' · #' + height : '')));
      box.replaceChildren(tabs, face,
        ...(track.length > 1 ? [timeline(index, bins)] : []),
        buttons(source, start || null, newer ? action(newer.at > row.at ? 'Newer report' : 'Highlight',
          'brief-update', () => choose(rows.find(e => e.role === role)!)) : null),
        ...(row.context && peers.length ? [relatedReports(row.context, peers)] : []));
      if (!box.isConnected) root.append(box);
    }
    if (restore) (control(restore) || control('gw-brief-' + role) || head).focus();
  }

  root.onkeydown = event => {
    back = undefined;
    if (!root.open || event.defaultPrevented || event.isComposing) return;
    if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
      (event.target as Element).closest('.gw-brief-track')) {
      event.preventDefault();
      control(event.key === 'ArrowLeft' ? 'gw-brief-earlier' : 'gw-brief-later')?.click();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      root.open = false;
      head.focus();
    }
  };
  root.ontoggle = () => {
    if (!root.open) {
      chosen = undefined;
      origin = undefined;
    } else chosen ||= rows[0];
    draw();
    if (root.open && root.contains(document.activeElement)) root.scrollIntoView({ block: 'nearest' });
  };
  root.onauxclick = root.onclick = (event: MouseEvent) => {
    back = undefined;
    const a = (event.target as Element).closest('a');
    if (!a) return;
    if (!chosen || document.hidden || scope() !== key || !root.contains(a) || !onShift(chosen, Date.now())) {
      event.preventDefault();
      return;
    }
    if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
    remember(a.dataset.k!, a.getAttribute('href'));
  };

  function remember(control: string, path?: string | null) {
    if (!chosen) return;
    const token = Math.random().toString(36);
    try {
      history.replaceState({ ...history.state, recap: token }, '');
      last = { token, key, row: chosen.token, control, origin, path };
    } catch { /* normal link */ }
  }

  function update(events: Observation[], markers: ReadonlySet<string>, now: number, owner: string) {
    if (key && key !== owner) {
      root.open = false;
      chosen = back = undefined;
      origin = undefined;
    }
    key = owner;
    seen = markers;
    feed = events;
    clock = now;
    rows = briefing(events, seen, now);
    if (!rows.length && root.contains(document.activeElement)) fallback.focus();
    root.hidden = !rows.length;
    title.textContent = 'Brief me · ' + rows.length + (rows.length === 1 ? ' station' : ' stations');
    // A new arrival must not silently retarget a link under the pilot's
    // thumb. Keep the original while it still belongs to this chart.
    const retain = (token: string) => events.find(e => e.token === token && onShift(e, now));
    const active = document.activeElement;
    if (back && (back.key !== key || performance.now() > until || (parked && active !== parked))) back = undefined;
    const resume = back && retain(back.row);
    if (back && resume && (parked || active === document.body || active?.matches('.gw-nav a[aria-current]'))) {
      root.open = true;
      chosen = resume;
      origin = back.origin;
      draw();
      // A feed headline can precede the dated receipt carrying the hull.
      // Wait on the station tab, never a different listing or replay.
      const target = control(back.control);
      if (target && (!back.path || target.getAttribute('href') === back.path)) {
        target.focus();
        back = undefined;
      } else {
        parked = control('gw-brief-' + resume.role) || head;
        parked.focus();
      }
    } else {
      const before = chosen;
      if (root.open) chosen = (before && retain(before.token)) || rows.find(e => e.role === before?.role) || rows[0];
      const moved = before?.token !== chosen?.token || before?.path !== chosen?.path || before?.hull !== chosen?.hull;
      if (before?.token !== chosen?.token) origin = undefined;
      draw(moved && chosen && box.contains(document.activeElement) ? 'gw-brief-' + chosen.role : undefined);
    }
  }
  return { root, update };
}
