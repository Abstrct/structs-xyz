import { displayName, reportText } from '../../game/helionNames';
import { affiliation, distinct } from './names';
import '../../styles/watch-log.css';
import { withBase } from '../../core/base';
import { h, toast } from '../../core/dom';
import { wallet } from '../../wallet/wallet';
import { empire } from '../../game/empire';
import { DEFAULT_GUILD } from '../../guild/directory';
import { store } from '../../chain/store';
import { roles, station } from '../../game/watch/brief';
import { listenPulse, pulseHours, type PulseEvent } from '../../game/watch/pulse';
import { patrolName, patrolProgress, utcDay, PATROL_KEY } from '../../game/watch/patrol';
import { watchKey } from '../../game/watch/store';
import { shift } from './shift';
import { memberPanel } from './members';
import { recap } from './recap';
import { chartStart, crewView, eligible, eventDay, eventTime, markVisits, readVisits, shiftLabel, sourceWindow, visitId,
  type LogPeriod } from '../../game/watch/visits';
import { action, age, buttons, label, link, note, panel, progress, stamp, symbol, type Page } from './kit';

// Only the last jump out of a member view can be resumed. History carries
// a random marker, never the person, event, filters or account.
interface Bookmark {
  token: string; key: string; person: string; category: string; period: LogPeriod;
  link?: string; row?: string; anchor?: string; offset: number; fromRecap?: boolean;
}
let jump: Bookmark | undefined;
const pageSize = 30;

const temporary = new Map<string, Set<string>>();
function visits(key: string) {
  if (temporary.has(key)) return temporary.get(key)!;
  try { return readVisits(localStorage.getItem(key)); }
  catch { return new Set<string>(); }
}
function text(el: Element, value: string) {
  if (el.textContent !== value) el.textContent = value;
}

function scope() {
  const player = wallet.active?.playerId;
  const mine = empire.commander?.guildId || (player && store.players.get(player)?.guildId);
  const guild = mine || DEFAULT_GUILD;
  return { mine, guild, key: watchKey() + ':seen:' + guild };
}

export function bridge(host: HTMLElement, page: Page, log: boolean) {
  const flag = label('');
  const bars = h('div', { class: 'gw-bars', role: 'img' });
  const total = h('b');
  const feed = h('div', { class: 'gw-feed' });
  const patrol = link('Daily patrol', '/watch/scout/patrol');
  const dispatch = h('div', { class: 'gw-training' });
  let refreshShift: ReturnType<typeof shift> | undefined;
  let day = -1;
  const refreshPatrol = () => {
    const done = patrolProgress();
    day = utcDay();
    const next = roles.find(r => !done.has(r));
    patrol.textContent = next ? 'Daily patrol · ' + done.size + '/3' : 'Patrol complete · 3/3';
    patrol.title = next ? 'Next · ' + station[next].name + ' training' : 'Review today’s training';
    patrol.setAttribute('href', withBase('/watch/' + (next || 'scout') + '/patrol'));
    if (!log) {
      const order = next ? {
        scout: 'Locate the flagship.',
        maker: 'Fit an escort.',
        captain: 'Review the final scan.',
      }[next] : 'Next patrol · 00:00 UTC';
      dispatch.className = 'gw-training ' + (next || '');
      dispatch.replaceChildren(symbol(next ? station[next].glyph : 'star', 24),
        h('div', null, label('Training · ' + patrolName(day)), h('span', null, order)));
    }
  };
  const onStorage = (event: StorageEvent) => {
    if (document.hidden) return;
    if (!event.key || event.key === PATROL_KEY) refreshPatrol();
    if (!event.key || event.key === watchKey()) refreshShift?.();
    if (!event.key || event.key === current) { seen = visits(current); paint(); }
  };
  window.addEventListener('storage', onStorage);
  page.dispose(() => window.removeEventListener('storage', onStorage));
  const filters = buttons();
  const totals = h('div', { class: 'gw-rollup', role: 'status' });
  const chartNote = note('');
  const windows = [['chart', 'In chart'], ['earlier', 'Before chart'], ['unclear', 'Time unclear']] as const;
  const catchup = h('div', { class: 'gw-buttons gw-catchup', role: 'group', 'aria-label': 'Unseen actions by event time' });
  let category = '', period: LogPeriod = 'all', offset = 0;
  let crew: ReturnType<typeof memberPanel> | undefined, person = '', revision = 0;
  let back = log && jump && history.state?.crew === jump.token && jump.key === scope().key ? jump : undefined;
  let resumeUntil = performance.now() + 3000, settle = 0;
  const bookmark = (token: string, a: HTMLElement | null): Bookmark => ({
    token, key: current, person, category, period, offset,
    link: a?.dataset.k, row: a?.dataset.event && visitId(a.dataset.event),
  });
  const position = h('small', { 'data-k': 'gw-range' });
  const prior = action('', 'newer', () => turn(-1));
  const more = action('', 'more', () => turn(1));
  function turn(step: -1 | 1) {
    if (document.hidden || !current || (step < 0 ? prior : more).hidden) return;
    if (current !== scope().key) { connect(); return; }
    back = jump = undefined;
    // The first page can be short after jumping into the middle of a
    // log. Keep its unclipped start so paging back is exactly reversible.
    restart(offset + step * pageSize);
    paint(true);
    const row = feed.querySelector<HTMLAnchorElement>(step < 0 ? 'a:last-child' : 'a');
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: 'center' });
  }
  const chart = h('a', { class: 'gw-chart', href: log ? '/intel/activity' : '/watch/log' }, bars, total);
  const highlights = log ? undefined : recap(chart, () => scope().key, (person, row) => {
    if (document.hidden || scope().key !== current || store.players.get(person)?.guildId !== scope().guild) return;
    const token = Math.random().toString(36);
    // The destination needs its marker before the router mounts the log.
    // goTo recognizes the route and won't push another entry.
    try {
      history.pushState({ crew: token }, '', withBase('/watch/log'));
      jump = { ...bookmark(token, null), person, row, fromRecap: true };
    } catch { jump = undefined; }
    page.go('/watch/log');
  });
  const mounted = new Map<string, HTMLAnchorElement>(), exposed = new Set<string>();
  let seen = new Set<string>(), commit = false;
  const candidates = () => eligible(mounted.keys(), exposed, seen);
  const mark = action('Mark seen', 'seen', async () => {
    if (document.hidden || !current || commit) return;
    if (current !== scope().key) { connect(); return; }
    const ids = candidates(), key = current, view = revision;
    if (!ids.length) return;
    commit = true;
    const save = () => {
      commit = false;
      if (key !== current || document.hidden || key !== scope().key || view !== revision) return;
      // Re-read inside the lock. A second tab may have marked a different
      // filter or page while this one was reading.
      const next = markVisits(visits(key), ids.filter(id => mounted.has(id) && exposed.has(id)));
      try { localStorage.setItem(key, [...next].join(',')); temporary.delete(key); }
      catch { temporary.set(key, next); toast('Marked in this tab only.', 'warn'); }
      seen = next;
      paint();
    };
    try {
      if (navigator.locks) return await navigator.locks.request(key, save);
    } catch { /* Web Locks can be blocked in a private context. */ }
    if (commit) save();
  });
  function countExposed() {
    const n = candidates().length;
    text(mark, n ? 'Mark seen · ' + n : 'Mark seen');
    mark.setAttribute('aria-disabled', String(!n));
  }
  const observer = log ? new IntersectionObserver(entries => {
    if (document.hidden || !current) return;
    for (const e of entries) if (e.intersectionRatio >= .6 && e.target.parentNode === feed) {
      exposed.add(visitId((e.target as HTMLElement).dataset.event!));
      observer?.unobserve(e.target);
    }
    countExposed();
  }, { root: host.closest('.gw'), rootMargin: '-60px 0px 0px', threshold: .6 }) : null;
  let reset: (() => void) | undefined, shiftFocus: HTMLElement | undefined;
  let updateShifts: ((shifts: number[], next: number | undefined, unclear: number, now: number) => void) | undefined;
  if (log) {
    host.addEventListener('click', e => {
      if (!person || e.button || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
      const a = (e.target as Element)?.closest('a');
      if (!a) return;
      const token = Math.random().toString(36);
      try {
        history.replaceState({ ...history.state, crew: token }, '');
        jump = bookmark(token, a);
      } catch { /* The normal link still works with history disabled. */ }
    });
    const options = h('optgroup', { label: 'Unseen · 8-hour shifts' });
    const span = h('select', { class: 'input', 'aria-label': 'Time range' },
      h('option', { value: 'all' }, 'All times'), h('option', { value: 'new' }, 'Unseen'),
      h('option', { value: '24' }, 'Past 24 hours'), h('option', { value: '1' }, 'Past hour'),
      ...windows.map(([value, name]) => h('option', { value }, 'Unseen · ' + name)), options);
    const select = (value: LogPeriod) => {
      back = jump = undefined;
      period = value;
      restart();
      paint(true);
    };
    crew = memberPanel(() => select(period), span);
    span.onchange = () => select(span.selectedOptions[0]?.parentElement === options ? Number(span.value) : span.value);
    const readShift = (advance: boolean) => {
      if (!current || document.hidden) return;
      if (scope().key !== current) { connect(); return; }
      // A second tab can get here before its storage event reaches us.
      seen = visits(current);
      const view = crewView(listed, seen, category, period, Date.now());
      const start = advance ? view.next : view.shifts[0];
      if (start === undefined) { paint(); return; }
      select(start);
      const first = feed.querySelector<HTMLElement>('.gw-event');
      first?.focus({ preventScroll: true });
      first?.scrollIntoView({ block: 'center' });
    };
    const oldest = action('Read oldest', 'oldest', () => readShift(false));
    oldest.setAttribute('aria-label', 'Read oldest unseen shift');
    const onward = action('Next shift', 'next-shift', () => readShift(true));
    const hint = note('');
    catchup.append(h('div', { class: 'gw-row gw-log-start' }, label('Unseen · all times'), oldest));
    let menu = '';
    updateShifts = (shifts, next, unclear, now) => {
      const active = typeof period === 'number' ? period : undefined;
      // Keep the selected date in the menu if a correction or another
      // tab removes its last entry. Never silently jump to another shift.
      const starts = active !== undefined && !shifts.includes(active) ?
        [...shifts, active].sort((a, b) => a - b) : shifts;
      const key = utcDay(now) + '/' + starts;
      if (menu !== key) {
        menu = key;
        options.replaceChildren(...starts.map(at => h('option', { value: String(at) }, shiftLabel(at, now))));
      }
      if (span.value !== String(period)) span.value = String(period);
      oldest.setAttribute('aria-disabled', String(!shifts.length));
      onward.hidden = active === undefined;
      onward.setAttribute('aria-disabled', String(next === undefined));
      shiftFocus = active !== undefined ? next !== undefined ? onward : shifts.length ? oldest : span : undefined;
      text(hint, (active !== undefined ? shiftLabel(active, now) + ' · Oldest first. Next shift skips gaps.' :
        period === 'unclear' || (!shifts.length && unclear) ?
          'Missing times and dates ahead of this device stay outside the chart and shifts.' :
          'Actions can arrive late. Read oldest opens one 8-hour UTC shift.') +
        ' Mark seen covers only entries viewed here.');
    };
    for (const [value, name] of windows) {
      const chip = action('', 'unseen-' + value, () => select(period === value ? 'new' : value));
      chip.append(h('b'), ' ' + name.toLowerCase());
      catchup.append(chip);
    }
    reset = () => {
      period = span.value = 'all';
      category = '';
      crew?.reset();
      offset = 0;
      for (const btn of filters.querySelectorAll('button')) btn.setAttribute('aria-pressed', String(btn === filters.firstChild));
    };
    const latest = action('Latest', 'latest', () => {
      reset!();
      select('all');
      filters.scrollIntoView({ block: 'start' });
    });
    host.append(h('div', { class: 'gw-banner' }, flag, h('h1', null, 'Crew log'), chart),
      h('div', { class: 'gw-log-layout' }, crew.root,
        panel(chartNote, filters, catchup, totals, hint, prior,
          h('div', { class: 'gw-row gw-log' }, latest, onward, position, mark), feed, more)));
    for (const [id, text] of [['', 'All'], ['scout','Movement'], ['maker','Industry'], ['captain','Combat'], ['guild','Guild']]) {
      const el = action(text, 'filter-' + (id || 'all'), () => {
        category = id;
        for (const btn of filters.querySelectorAll('button')) btn.setAttribute('aria-pressed', String(btn === el));
        select(period);
      });
      el.setAttribute('aria-pressed', String(id === category));
      filters.append(el);
    }
    filters.append(span);
  } else {
    host.append(h('div', { class: 'gw-hero' }, h('img', { src: '/img/watch.webp', alt: '', fetchpriority: 'high',
      onerror: (e: Event) => (e.currentTarget as HTMLElement).remove() }),
      h('div', { class: 'gw-hero-copy' }, flag, h('h1', null, 'Guild Watch'), chart)), highlights!.root,
      h('div', { class: 'gw-stations' }, ...roles.map(role => {
        const r = station[role];
        return h('a', { class: 'gw-post ' + role, href: '/watch/' + role },
          symbol(r.glyph, 26), h('div', null, h('h2', null, r.name), h('span', null, r.goal), progress(role)));
      })), h('div', { class: 'gw-bottom' }, feed, patrol));
    refreshShift = shift(host);
  }
  let events: (PulseEvent & { token: string })[] = [], current = '', off: (() => void) | undefined;
  let listed = events;
  let slot = -1, histogram = '', timer = 0, future = Infinity, paintedAt = 0;
  // Only exposure on this page, member and filter counts, even when
  // the same row survives the change.
  function restart(start = 0) {
    revision++;
    offset = start;
    observer?.disconnect();
    observer?.takeRecords();
    exposed.clear();
    for (const el of mounted.values()) observer?.observe(el);
  }
  function paint(turning = false, resume?: Bookmark) {
    if (document.hidden || !current) return;
    const now = Date.now(), selected = crew?.update(events, now);
    if (person !== (selected?.id || '')) {
      person = selected?.id || '';
      restart();
    }
    if (resume) offset = resume.offset;
    listed = selected?.rows || events;
    highlights?.update(events, seen, now, current);
    const bins = pulseHours(listed, now);
    const count = bins.reduce((a, n) => a + n, 0);
    const newDay = utcDay(paintedAt) !== utcDay(now);
    paintedAt = now;
    slot = Math.floor(now / 3600000);
    const key = person + '/' + slot + '/' + bins;
    if (histogram !== key) {
      histogram = key;
      const max = Math.max(1, ...bins);
      const range = (person ? person + ' · ' : '') + count + (count === 1 ? ' action' : ' actions') + ' observed since ' + stamp(chartStart(now));
      bars.setAttribute('aria-label', range);
      chart.title = range;
      text(chartNote, 'Chart · ' + range + '. Amber marks the current hour. Current roster only. History may have gaps.');
      bins.forEach((n, i) => {
        const bar = bars.children[i] as HTMLElement || bars.appendChild(h('i'));
        const title = stamp((slot + i - 23) * 3600000) + ' · ' + n;
        if (bar.title !== title) bar.title = title;
        bar.classList.toggle('signal', !!n);
        bar.style.height = Math.max(3, Math.sqrt(n / max) * 29) + 'px';
      });
    }
    const view = crewView(listed, seen, category, period, now, log);
    const { counts, filtered, unseen } = view;
    future = view.future;
    text(total, unseen ? unseen + ' unseen' : count ? count + ' observed · 24h' : 'Quiet shift · 24h');
    const active = document.activeElement;
    const focused = !turning && active instanceof HTMLElement && feed.contains(active) ? active : null;
    const neighbor = focused?.nextElementSibling || focused?.previousElementSibling;
    const readingShift = typeof period === 'number';
    if (log) {
      updateShifts?.(view.shifts, view.next, counts.unclear, now);
      // Restore a receipt within one bounded page. Keep a reader's place
      // when new activity lands above a page they're already browsing.
      const size = filtered.length;
      const anchor = !turning && !resume && (focused || (offset > 0 && feed.querySelector('a')));
      if (resume?.row) {
        const i = filtered.findIndex(e => e.token === resume.row);
        if (i >= 0 && (i < offset || i >= offset + pageSize))
          offset = Math.max(0, Math.min(i - pageSize / 2, size - pageSize));
      } else if (anchor) {
        const i = filtered.findIndex(e => e.id === anchor.dataset.event);
        if (i >= 0 && (offset > 0 || i >= offset + pageSize))
          offset = Math.max(0, i - Array.from(feed.children).indexOf(anchor));
      }
      if (size <= pageSize || offset >= size) offset = Math.max(0, size - pageSize);
      const start = Math.max(0, offset), end = Math.min(size, offset + pageSize);
      const span = size > pageSize ? (start + 1) + '–' + end + ' / ' : '';
      position.hidden = !span || readingShift;
      text(position, span + size);
      prior.hidden = !start;
      more.hidden = end === size;
      text(prior, (readingShift ? 'Older' : 'Newer') + ' · ' + Math.min(start, pageSize));
      text(more, (readingShift ? 'Newer' : 'Older') + ' · ' + Math.min(size - end, pageSize));
      const actors = new Set(filtered.flatMap(e => e.playerId ? [e.playerId] : []));
      text(totals, span + size + (size === 1 ? ' event' : ' events') + ' · ' +
        (selected ? selected.name : actors.size + (actors.size === 1 ? ' commander' : ' commanders')));
      windows.forEach(([value], i) => {
        const button = catchup.children[i + 1];
        text(button.firstElementChild!, String(counts[value]));
        const pressed = String(period === value);
        if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
      });
    }
    const rows = filtered.slice(Math.max(0, offset), log ? offset + pageSize : 1);
    feed.classList.toggle('gw-shift-feed', readingShift);
    const keep = new Set(rows.map(e => e.token));
    for (const [id, el] of mounted) if (!keep.has(id)) {
      observer?.unobserve(el);
      mounted.delete(id);
      exposed.delete(id);
      el.remove();
    }
    if (!log && !rows.length) {
      if (!feed.contains(dispatch)) feed.replaceChildren(dispatch);
    } else if (!rows.length) {
      const msg = !events.length ? 'No activity observed yet.' :
        typeof period === 'number' ? 'No unseen actions in this shift.' :
        period === 'new' || windows.some(([value]) => period === value) ? 'No unseen actions in this view.' : 'No matching activity.';
      if (feed.querySelector('p')?.textContent !== msg) feed.replaceChildren(h('div', { class: 'gw-row' }, note(msg),
        buttons(patrol, link('Intel', '/intel/activity'))));
    } else if (!mounted.size && feed.childElementCount) feed.replaceChildren();
    let before = feed.firstElementChild;
    for (const e of rows) {
      let el = mounted.get(e.token);
      if (!el) {
        el = h('a', { class: 'gw-event ' + e.role, 'data-event': e.id },
          symbol(e.role === 'guild' ? 'team' : station[e.role].glyph, 22),
          h('div', null, h('strong'), h('span')), h('time'));
        mounted.set(e.token, el);
        observer?.observe(el);
      }
      const path = withBase(log ? e.path || '/intel/activity' : '/watch/log');
      if (el.getAttribute('href') !== path) el.setAttribute('href', path);
      // An eight-hour shift contains only unseen records. Keep seconds
      // visible in the log for quick exchanges between the same pilots.
      text(el.children[1].children[0], e.title + (readingShift || seen.has(e.token) ? '' : ' · Unseen'));
      text(el.children[1].children[1], e.detail);
      const time = el.lastElementChild as HTMLTimeElement;
      const date = sourceWindow(e.at, now);
      if (newDay || time.dataset.at !== String(e.at) || time.dataset.window !== date ||
        time.hasAttribute('data-shift') !== readingShift) {
        time.toggleAttribute('data-shift', readingShift);
        time.dataset.at = String(e.at);
        time.dataset.window = date;
        const iso = e.at ? new Date(e.at).toISOString() : '';
        time.title = iso ? iso.slice(0, 19).replace('T', ' ') + ' UTC' : 'Time unknown';
        if (iso) time.dateTime = iso;
        else time.removeAttribute('datetime');
        if (readingShift) time.setAttribute('aria-label', 'Unseen · ' + time.title);
        else time.removeAttribute('aria-label');
        if (!log) time.dataset.gwAt = date === 'unclear' ? '0' : String(e.at);
        text(time, !e.at ? time.title
          : date === 'unclear' ? 'Clock ahead\n' + time.title
          : readingShift ? iso.slice(5, 10) + '\n' + iso.slice(11, 19) + ' UTC'
          : log ? (date === 'earlier' ? 'Before chart\n' : '') +
            eventDay(e.at, now) + '\n' + iso.slice(11, 19) + ' UTC' : age(e.at, now));
      }
      if (el !== before) feed.insertBefore(el, before);
      before = el.nextElementSibling;
    }
    if (log) countExposed();
    // While the pulse cache is loading, a different row must not take
    // the keyboard focus the returning receipt needs to reclaim.
    if ((focused && document.activeElement !== focused && !back?.row) ||
        (!turning && ((active === more && more.hidden) || (active === prior && prior.hidden)))) {
      const next = focused?.isConnected ? focused : neighbor?.isConnected ? neighbor as HTMLElement :
        (!rows.length && shiftFocus) ||
        feed.querySelector<HTMLAnchorElement>(active === more ? 'a:last-child' : 'a') || (log ? mark : patrol);
      next.focus();
    }
  }
  function connect() {
    if (document.hidden) return;
    const { mine, guild, key } = scope();
    text(flag, (mine ? '' : 'Public · ') + affiliation(guild));
    if (current === key && off) return;
    off?.();
    if (current !== key) {
      observer?.disconnect();
      observer?.takeRecords();
      exposed.clear();
      if (current) back = jump = undefined;
      reset?.();
    }
    current = key;
    seen = visits(key);
    off = listenPulse(guild, rows => {
      clearTimeout(settle);
      // Keep roster choices distinct across stations and reports. Tokens
      // and player keys alone still select the actual receipt.
      const pilots = new Map(rows.flatMap(e => e.playerId
        ? [[e.playerId, displayName(e.playerName, 'Unknown pilot')] as const] : []));
      const ids = [...pilots.keys()].sort();
      distinct(ids.map(id => pilots.get(id)!)).forEach((name, i) => pilots.set(ids[i], name));
      events = rows.map(e => {
        const playerName = e.playerId && pilots.get(e.playerId);
        const subject = e.subject && reportText(e.subject);
        const detail = [playerName || affiliation(guild), subject].filter(Boolean).join(' · ');
        return { ...e, playerName, subject, detail, at: eventTime(e.at), token: visitId(e.id) };
      });
      // Feed and local history can arrive in either order. Only restore
      // an observed player, and never take focus from a reader.
      const waiting = document.activeElement === document.body ||
        (document.body.classList.contains('pad') && document.activeElement?.matches('.gw-nav a[aria-current]'));
      const owner = back?.person || (back?.row && listed.find(e => e.token === back?.row)?.playerId);
      if (back && (back.key !== current || performance.now() > resumeUntil ||
          (owner && store.players.get(owner)?.guildId !== guild) || (back.fromRecap && !waiting))) {
        if (back === jump) jump = undefined;
        back = undefined;
      }
      // A different receipt from this player may arrive first. Don't
      // steal focus or switch to a namesake while the original loads.
      const target = back;
      const wanted = target?.row || target?.anchor;
      const resume = target && events.some(e => (!target.person || e.playerId === target.person) &&
        (!wanted || e.token === wanted)) ? target : undefined;
      // The live feed only retains 300 rows. Give a returning tab's
      // mounted page a moment to reunite with the deeper local cache.
      if (target && !target.token && wanted && !resume && mounted.has(wanted)) {
        settle = window.setTimeout(() => { if (target === back) paint(); }, 400);
        return;
      }
      if (resume) {
        crew?.reset(resume.person);
        category = resume.category;
        period = resume.period;
        for (const btn of filters.querySelectorAll('button'))
          btn.setAttribute('aria-pressed', String(btn.dataset.k === 'gw-filter-' + (category || 'all')));
      }
      paint(false, resume);
      // WatchScreen parks controller focus on the active navigation link
      // while the page is loading. Let the original control take its place.
      if (resume && (waiting || document.activeElement === document.body)) {
        const target = resume.row ? mounted.get(resume.row) : resume.link ?
          [...host.querySelectorAll<HTMLElement>('[data-k]')].find(a => a.dataset.k === resume.link) : null;
        if (target) {
          back = undefined;
          target.focus({ preventScroll: true });
          target.scrollIntoView({ block: 'center' });
        }
      } else if (resume) back = undefined;
    });
    for (const el of mounted.values()) observer?.observe(el);
  }
  function pause() {
    clearInterval(timer);
    clearTimeout(settle);
    observer?.disconnect();
    off?.();
    off = undefined;
  }
  function visibility() {
    pause();
    if (document.hidden) return;
    if (log && (person || offset || feed.contains(document.activeElement))) {
      const focus = document.activeElement;
      back = bookmark('', focus instanceof HTMLElement && host.contains(focus) ? focus : null);
      const first = feed.querySelector('a')?.dataset.event;
      if (offset && first) back.anchor = visitId(first);
      resumeUntil = performance.now() + 3000;
    }
    refreshPatrol();
    refreshShift?.();
    connect();
    timer = window.setInterval(() => {
      if (day !== utcDay()) refreshPatrol();
      refreshShift?.(false);
      connect();
      const now = Date.now();
      if (period === '1' || period === '24' || slot !== Math.floor(now / 3600000) || future <= now || now < paintedAt) paint();
    }, 15000);
  }
  visibility();
  document.addEventListener('visibilitychange', visibility);
  page.dispose(empire.onChange(connect));
  page.dispose(() => {
    current = '';
    document.removeEventListener('visibilitychange', visibility);
    pause();
  });
}
