import '../../styles/watch-inbox.css';
import { h, confirmBox, copyText, toast } from '../../core/dom';
import { displayName, pilotName } from '../../game/helionNames';
import { affiliation, changeLine, contact } from './names';
import { routeUrl } from '../../core/nav';
import { withBase } from '../../core/base';
import { comms } from '../../chat/matrix';
import { wallet } from '../../wallet/wallet';
import { empire } from '../../game/empire';
import { callReason, comparable, pack, type Brief, roles, station, type Role } from '../../game/watch/brief';
import { replyStation } from '../../game/watch/shift';
import { channel, postBrief, practiceLinks, turnInvites, reportReader } from './chat';
import { DAY, patrolName, relayPath } from '../../game/watch/patrol';
import { journal, writeJournal, saveReport, temporaryJournal, watchKey } from '../../game/watch/store';
import { sightingStatus, type Sighting, changes } from '../../game/watch/scout';
import { AMBIT_NAME, typeOf } from '../../data/catalogue';
import { cap } from '../../core/util';
import { action, age, buttons, label, link, note, panel, stamp, symbol, type Page } from './kit';
import { scanPair } from './compare';

const reportPath = '/watch/report';
const edits = new EventTarget();
export function followReports(page: Page, refresh: () => void) {
  let key = watchKey();
  const update = (event: StorageEvent) => {
    if (!event.key || event.key === key || key !== watchKey()) {
      key = watchKey();
      refresh();
    }
  };
  window.addEventListener('storage', update);
  edits.addEventListener('save', refresh);
  page.dispose(() => {
    window.removeEventListener('storage', update);
    edits.removeEventListener('save', refresh);
  });
  refresh();
}

function newer(b: Brief, reports: Brief[]) {
  const target = b.sight?.target;
  return reports.find(r => r.role === 'captain' && r.at > b.at &&
    r.sight.target.planetId === target?.planetId && r.sight.target.playerId === target.playerId);
}

export function heading(b: Brief, reports?: Brief[], publicPost = false) {
  const planet = publicPost ? '' : b.sight && contact(b.sight.target).world;
  if (b.role === 'maker') return (b.depot ? 'Escort request · ' : '') +
    typeOf(b.hull).type + ' vs ' + AMBIT_NAME[b.layer] + (planet ? ' · ' + planet : '');
  if (b.role === 'scout') return (b.prior ? 'Two scans · ' : '') + sightingStatus(b.sight) + (planet ? ' · ' + planet : '');
  const earlier = newer(b, reports || journal().reports);
  return [earlier && 'Earlier call', b.call === 'hold' ? 'Hold position' : 'Review requested', planet, callReason(b)].filter(Boolean).join(' · ');
}

export function reportTitle(b: Brief, page: Page) {
  const title = h('h2', null, heading(b));
  if (b.role !== 'captain') return title;
  const next = link('Open newer local call', reportPath);
  followReports(page, () => {
    const reports = journal().reports, call = newer(b, reports);
    const status = heading(b, reports);
    if (title.textContent !== status) title.textContent = status;
    if (!call && document.activeElement === next) { title.tabIndex = -1; title.focus(); }
    next.hidden = !call;
    if (call) next.href = withBase(reportPath + pack(call));
    else next.removeAttribute('href');
  });
  return h('div', { 'aria-live': 'polite' }, title, next);
}

export function summary(s: Sighting, old?: Sighting) {
  const t = s.target;
  const diff = old && changes(old, s);
  const { world, crew } = contact(t);
  const keys = h('div');
  const verify = h('details', { class: 'gw-verify' }, h('summary', null, 'Verify contact'),
    note(s.height ? 'Observed near block ' + s.height : 'Block unknown'), keys);
  verify.ontoggle = () => {
    keys.replaceChildren();
    if (verify.open) for (const item of old ? [old, s] : [s]) {
      const t = item.target;
      keys.append(note([stamp(item.at), t.planetId, t.playerId, t.guildId, t.command, t.visitor].filter(Boolean).join(' · ')));
    }
  };
  const when = h('time', { title: stamp(s.at), 'data-gw-at': s.at }, age(s.at));
  const scope = h('div', { class: 'gw-orbit', 'aria-hidden': 'true',
    style: '--used:' + (t.visitors / t.capacity) * 100 + '%;--hue:' + (Number(t.planetId.slice(-3).replace(/\D/g, '')) * 137 % 360) },
    h('i'), t.command && symbol('ship', 16));
  return h('div', { class: 'gw-summary' },
    h('div', { class: 'gw-contact' }, scope, h('div', null,
      h('div', { class: 'gw-row' }, h('b', null, world + ' · ' + sightingStatus(s)), when),
      note(crew))),
    h('dl', { class: 'gw-stats' }, ...[
      ['Ore', t.ore], ['Shield', t.shield], ['Visitors', t.visitors + '/' + t.capacity],
      ['Flagship', t.layer ? cap(t.layer) + ' · ' + t.health + ' HP' : t.defence], ['Guards', t.guards], ['Cannons', t.cannons],
    ].map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v)))),
    t.hidden && note('Concealed. Match its layer to hit.', true),
    old && diff && h('div', { class: 'gw-diff' }, label((old.at < s.at && old.height <= s.height ? 'Since ' : 'Compared with ') + stamp(old.at)),
      diff.length ? diff.map(c => h('p', { class: c.danger ? 'gw-caution' : '' }, changeLine(c)))
        : note('No change in tracked conditions.')), verify);
}

const crew = { comms, wallet, empire };
const seenKey = (dest: NonNullable<ReturnType<typeof channel>>) => 'xyz.watch.seen:' + dest.me + ':' + dest.roomId;

export function share(b: Brief, remove?: HTMLElement) {
  const hash = pack(b), url = routeUrl(reportPath) + hash;
  const owner = watchKey();
  const subject = () => station[b.role].name + ' · ' + heading(b, undefined, true);
  const includes = (b.role === 'scout' && b.prior ? '\nBoth scans · ' + stamp(b.prior.at) + ' → ' + stamp(b.sight.at) : '') +
    (b.sight ? '\nIncludes target, ore, defences, visitors and observation time.' : '');
  const copy = action('Copy link', 'copy', () => copyText(url, 'Report link copied'));
  const post = action('Post to guild', 'post', async () => {
    if (post.disabled) return;
    post.disabled = true;
    try {
      const title = subject();
      const result = await postBrief(crew, title, url, () => post.isConnected && owner === watchKey() && title === subject(), dest => {
        const preview = 'As ' + pilotName(dest.player) + ' in ' + affiliation(dest.guild) + '’s lobby. This chat may be public. Share the report and its link?\n\n' + title + includes;
        return confirmBox('Post briefing', preview, 'Post briefing', 'player', [dest.player, dest.guild, dest.alias].join(' · '));
      });
      if (typeof result === 'string') {
        if (result === 'unavailable') toast('Unlock and check that this player can post in your guild lobby in Chat.', 'warn', 5000);
        if (result === 'changed') toast('Crew, channel or call changed. Nothing posted.', 'warn');
        return;
      }
      post.textContent = 'Posted';
      toast('Briefing posted to the guild lobby', 'player');
    } catch {
      post.textContent = 'Check Chat';
      toast('Post unconfirmed. Check the message in Chat before retrying.', 'warn', 6000);
    } finally { post.disabled = post.textContent !== 'Post to guild'; }
  });
  return buttons(remove ? link('Open report', reportPath + hash, true) : null, copy, post,
    b.role === 'maker' && b.depot ? null : link('War Table', '/war' + hash), link('Chat', '/comms'), remove || null);
}

export function save(b: Brief, current?: () => boolean, prior?: Sighting): HTMLElement {
  const owner = watchKey();
  const slot = h('div', { class: 'gw-save', role: 'status' });
  const text = b.role === 'maker' ? 'Save blueprint' : b.role === 'scout' ? 'Save report' : b.call === 'hold' ? 'Log hold' : 'Log review';
  const submit = action(text, 'save-' + (b.role === 'captain' ? b.call : b.role), () => {
    if (!slot.isConnected || owner !== watchKey() || (current && !current())) return;
    const fresh = { ...b, at: Date.now() };
    try {
      const persisted = saveReport(fresh);
      edits.dispatchEvent(new Event('save'));
      slot.replaceChildren(note((persisted ? 'Saved here' : 'Saved in this tab only') + ' · ' + heading(fresh)), share(fresh));
      const next = replyStation(fresh);
      if (fresh.sight && next !== b.role) slot.append(link('Continue as ' + station[next].name,
        '/watch/' + next + '/' + fresh.sight.target.planetId));
      slot.querySelector('button')?.focus({ preventScroll: true });
    } catch { toast('Data changed. Check your report and try again.', 'warn'); }
  }, b.role !== 'captain' || b.call === 'hold');
  if (b.role === 'scout' && comparable(prior, b.sight)) {
    // Opt in for this save only. Neither a change of role nor opening an
    // incoming comparison checks this box on the scout's behalf.
    const toggle = action('Include earlier scan', 'include', () => {
      b.prior = b.prior ? undefined : prior;
      toggle.setAttribute('aria-pressed', String(!!b.prior));
      toggle.textContent = b.prior ? '✓ Earlier scan included' : 'Include earlier scan';
      submit.textContent = b.prior ? 'Save comparison' : text;
    });
    toggle.setAttribute('aria-pressed', 'false');
    slot.append(scanPair(prior, b.sight), buttons(toggle, submit));
  } else slot.append(submit);
  return slot;
}

// A room can be completely quiet as the session expires or the device
// clock catches up with a message. Only wake at a known boundary.
function roomClock(page: Page, wake: () => void) {
  let due = Infinity, timer = 0;
  page.dispose(() => clearTimeout(timer));
  return (rows?: { at: number }[]) => {
    const now = Date.now();
    let next = rows ? comms.session?.expires_at ?? Infinity : Infinity;
    if (rows) for (const row of rows) if (row.at > now) next = Math.min(next, row.at);
    if (next === due) return false;
    const elapsed = due <= now;
    clearTimeout(timer);
    due = next;
    if (Number.isFinite(next)) timer = window.setTimeout(() => {
      due = Infinity;
      wake();
    }, Math.min(2_147_483_647, Math.max(1, next - now)));
    return elapsed;
  };
}

export function inbox(host: HTMLElement, page: Page, role?: Role) {
  const info = label(''), list = h('div'), remote = panel();
  const jump = action('Guild lobby ↓', 'lobby', () => remote.querySelector<HTMLElement>('summary, a')?.focus());
  host.append(h('div', { class: 'gw-split' }, panel(h('div', { class: 'gw-row' }, info, jump), list), remote));
  let previous = '', owner = watchKey(), reports: Brief[] = [], pending = false;
  let cards: { id: string; el: HTMLDetailsElement }[] = [];
  function disclosure(b: Brief, id: string) {
    const remove = action('Remove', 'remove', () => {
      if (!remove.isConnected || owner !== watchKey()) return;
      const j = journal();
      const i = j.reports.findIndex(r => JSON.stringify(r) === id);
      if (i >= 0) {
        j.reports.splice(i, 1);
        writeJournal(j);
      }
      renderLocal(remove);
    });
    return h('details', { class: 'gw-entry ' + b.role },
      h('summary', null, symbol(station[b.role].glyph), h('span', null, h('b'), h('br'),
        h('time', { title: stamp(b.at), 'data-gw-at': b.at }, age(b.at)))),
      b.sight && summary(b.sight, b.role === 'scout' ? b.prior : undefined),
      b.role === 'scout' && b.prior && scanPair(b.prior, b.sight), share(b, remove));
  }
  function renderLocal(removed?: HTMLElement) {
    if (document.hidden) { pending = true; return; }
    pending = false;
    const active = removed || document.activeElement as HTMLElement;
    const index = cards.findIndex(c => c.el.contains(active));
    if (owner !== watchKey()) { owner = watchKey(); cards = []; list.replaceChildren(); }
    reports = journal().reports;
    info.textContent = (temporaryJournal() ? 'Changes in this tab only' : 'Saved on this device') + ' · ' + reports.length + ' / 24';
    jump.hidden = reports.length < 4;
    // Reuse each disclosure, including its open state and any pending post.
    // A timestamp alone cannot distinguish conflicting calls from two tabs.
    const prior = cards;
    if (!prior.length) list.replaceChildren();
    cards = reports.map(b => {
      const id = JSON.stringify(b), i = prior.findIndex(c => c.id === id);
      const el = i < 0 ? disclosure(b, id) : prior.splice(i, 1)[0].el;
      const title = el.querySelector('summary b')!, status = heading(b, reports);
      if (title.textContent !== status) title.textContent = status;
      return { id, el };
    });
    for (const c of prior) c.el.remove();
    let before = list.firstElementChild;
    for (const { el } of cards) {
      if (el !== before) list.insertBefore(el, before);
      before = el.nextElementSibling;
    }
    if (!reports.length) list.append(h('h2', null, 'Start a handoff'), note('Pin a planet or send a ship design to the next shift.'),
      buttons(link('Scout', '/watch/scout'), link('Design', '/watch/maker')));
    if (index >= 0) {
      const next = cards[Math.min(index, cards.length - 1)]?.el.querySelector('summary') || list.querySelector('a');
      (!removed && active.isConnected ? active : next)?.focus();
    }
    previous = '';
    sync();
  }
  const read = reportReader(routeUrl(reportPath));
  const watchUrl = routeUrl('/watch');
  const links = h('div'), count = h('span');
  const relayToggle = h('summary', null, symbol('target'), count);
  const practices = h('details', { class: 'gw-entry gw-relays' },
    relayToggle, note('Latest practice link per station. Open a case or pass it on.'), links);
  const turnList = h('div'), turnCount = h('span');
  const challenges = h('details', { class: 'gw-entry gw-relays gw-turns' },
    h('summary', null, symbol('battle'), turnCount), note('Pick a call from the guild lobby. Anyone can edit a shared exercise.'), turnList);
  let turnKey = '';
  let practiceKey = '';
  const alias = label('Guild lobby');
  const chat = link('Open Chat', '/comms'), incoming = h('div');
  const filter = h('select', { class: 'input', 'aria-label': 'Suggested response station', 'data-k': 'gw-respond' },
    h('option', { value: '' }, 'All handoffs'), roles.map(r => h('option', { value: r }, station[r].name)));
  const tip = note('Choose All handoffs to clear new markers on this device.');
  const chooser = h('label', { class: 'gw-respond' }, 'Suggested station', filter);
  remote.append(alias, chooser, tip, incoming, chat);
  let channelId = '';
  filter.onchange = () => { previous = ''; sync(); };
  let last: ReturnType<typeof read> | undefined;
  const schedule = roomClock(page, () => { previous = ''; sync(); });
  let room: ReturnType<typeof channel> = null;
  const sync = () => {
    if (document.hidden || !host.isConnected) { schedule(); return; }
    const dest = channel(crew);
    const rows = read(dest?.room);
    if (schedule(dest ? rows : undefined)) previous = '';
    const senderName = (id: string) => displayName(comms.nameOf(id, dest?.room), 'Unknown pilot');
    const names = rows.map(row => senderName(row.sender));
    // Practice invitations stay separate from field reports, badge counts
    // and receipt markers. Only the current lobby supplies suggestions.
    const invites = dest ? practiceLinks(dest.room, watchUrl).map(p => ({
      ...p, name: senderName(p.sender),
    })) : [];
    const turns = dest ? turnInvites(dest.room, routeUrl('/')).map(t => ({
      ...t, name: senderName(t.sender),
    })) : [];
    const turnId = JSON.stringify(turns);
    const key = dest ? JSON.stringify([dest.account, dest.me, dest.guild, dest.alias, dest.roomId, names, invites, turnId]) : 'offline';
    if (previous === key && rows === last && room?.room === dest?.room) return;
    room = dest;
    previous = key;
    last = rows;
    const active = document.activeElement as HTMLAnchorElement;
    const focused = incoming.contains(active);
    const scope = dest ? seenKey(dest) : '';
    if (scope !== channelId) {
      filter.value = role || '';
      challenges.open = false;
      practices.open = false;
      channelId = scope;
    }
    if (turnId !== turnKey) {
      turnKey = turnId;
      turnCount.textContent = 'Turning Point · ' + turns.length;
      turnList.replaceChildren(...turns.map(t => h('a', { href: t.path, class: 'gw-signal captain' },
        symbol('battle'), h('span', null, h('b', null, t.path.startsWith('/combat') ? 'Recorded attack' : 'Fleet challenge'),
          h('span', null, h('bdi', null, t.name), t.edited && ' · edited')))));
      if (turns.length) { if (!challenges.isConnected) chooser.before(challenges); }
      else challenges.remove();
    }
    const listKey = JSON.stringify(invites);
    if (practiceKey !== listKey) {
      practiceKey = listKey;
      const restore = practices.contains(active);
      count.textContent = 'Patrol relays · ' + invites.length;
      links.replaceChildren(...invites.map(({ role, day, name, edited }) =>
        h('a', { href: relayPath(role, day), class: 'gw-signal ' + role },
          symbol(station[role].glyph), h('span', null, h('b', null, station[role].name + ' · ' + patrolName(day)),
            h('span', null, new Date(day * DAY).toISOString().slice(0, 10) + ' · ', h('bdi', null, name), edited && ' · edited')))));
      if (invites.length) {
        if (!practices.isConnected) chooser.before(practices);
      } else {
        practices.open = false;
        practices.remove();
      }
      if (restore) {
        const same = practices.open && [...links.querySelectorAll('a')].find(a => a.href === active.href);
        (same || (invites.length ? relayToggle : chat)).focus({ preventScroll: true });
      }
    }
    chooser.hidden = !dest || (!rows.length && !filter.value);
    tip.hidden = true;
    if (chooser.hidden && document.activeElement === filter) chat.focus();
    alias.textContent = dest ? affiliation(dest.guild) + ' · Lobby' : 'Guild lobby';
    incoming.replaceChildren();
    if (dest) {
      let newest = 0, seen = Infinity;
      const now = Date.now();
      if (filter.value) try { seen = Number(localStorage.getItem(scope)) || 0; }
      catch { /* The station filter still works without a local marker. */ }
      const counts = { scout: 0, maker: 0, captain: 0 };
      for (const [i, { hash, brief, sender, at, edited }] of rows.entries()) {
        const job = replyStation(brief);
        counts[job]++;
        if (filter.value && filter.value !== job) continue;
        const path = reportPath + (filter.value ? '/' + job : '');
        const fresh = sender !== dest.me && at > seen && at <= now;
        if (fresh) tip.hidden = false;
        incoming.append(h('a', { class: 'gw-entry ' + job, href: path + hash },
          h('span', { class: 'gw-duty' }, symbol(station[job].glyph), 'Suggested · ' + station[job].name,
            fresh && h('b', { class: 'gw-new' }, 'New')),
          h('b', null, heading(brief, reports)),
          note(names[i] + (edited ? ' · edited' : '')),
          h('div', { class: 'gw-posted' }, 'Posted ', h('time', { title: stamp(at), 'data-gw-at': at }, age(at))),
          brief.sight && h('time', null, 'Scan · ' + stamp(brief.sight.at))));
        if (sender !== dest.me && at <= now) newest = Math.max(newest, at);
      }
      roles.forEach((role, i) => {
        const option = filter.options[i + 1], name = station[role].name + ' · ' + counts[role];
        if (option.textContent !== name) option.textContent = name;
      });
      // Only visible, verified handoffs advance this local marker. Presence,
      // typing and receipts must not cause writes in every open tab.
      // A filtered subset cannot mark the other stations' arrivals seen.
      if (newest && !filter.value) try {
        const id = seenKey(dest);
        if (newest > (Number(localStorage.getItem(id)) || 0)) localStorage.setItem(id, String(newest));
      } catch { /* Reading handoffs works without persistent storage. */ }
    }
    if (!incoming.childElementCount) incoming.append(h('h2', null, 'Awaiting dispatch'),
      note(dest && filter.value ? 'No matches for this station. Try All handoffs.' :
        dest ? 'No reports in the last 100 loaded messages.' : 'Join your guild lobby in Chat to see shared reports.'));
    if (focused) ([...incoming.querySelectorAll('a')].find(a => a.href === active.href) || chat).focus({ preventScroll: true });
  };
  remote.onclick = remote.onauxclick = (event: MouseEvent) => {
    const a = (event.target as Element).closest('a');
    if (!a || a === chat) return;
    const dest = channel(crew);
    if (document.hidden || !dest || room?.account !== dest.account || room.room !== dest.room ||
        channelId !== seenKey(dest) || (challenges.contains(a)
          ? !turnInvites(dest.room, routeUrl('/')).some(t => routeUrl(t.path) === a.href)
          : a.hash && !read(dest.room).some(row => row.hash === a.hash))) {
      event.preventDefault();
      sync();
    }
  };
  followReports(page, () => renderLocal());
  if (role && !document.hidden) {
    (chooser.hidden ? chat : filter).focus({ preventScroll: true });
    remote.scrollIntoView({ block: 'start' });
  }
  const resume = () => {
    previous = '';
    if (document.hidden) schedule();
    else if (pending) renderLocal();
    else sync();
  };
  const changed = (event: StorageEvent) => {
    if (filter.value && (!event.key || event.key === channelId)) { previous = ''; sync(); }
  };
  window.addEventListener('storage', changed);
  page.dispose(() => window.removeEventListener('storage', changed));
  document.addEventListener('visibilitychange', resume);
  page.dispose(() => document.removeEventListener('visibilitychange', resume));
  page.dispose(comms.onChange(sync));
  page.dispose(comms.onState(sync));
  page.dispose(empire.onChange(sync));
  page.dispose(wallet.onChange(sync));
}

/** A local marker for this view only. It never changes Matrix receipts.
 * Coalesce timeline churn, and never display a count left over from another room. */
export function handoffSignal(nav: HTMLElement, page: Page, inboxOpen: boolean, bridge: Element | null) {
  const badge = h('span', { class: 'gw-unseen', hidden: true });
  nav.append(badge);
  if (inboxOpen) return;
  // The bridge exposes aggregate counts only. A route leads to a filtered
  // lobby view, without a target, message body or recipient in its URL.
  const strip = bridge && h('section', { class: 'gw-dispatch', 'aria-label': 'New guild handoffs' },
    label('New handoffs'));
  const links = strip && roles.map((r, i) => {
    const count = h('b');
    const a = h('a', { class: 'gw-btn ' + r, href: '/watch/inbox/' + r },
      symbol(station[r].glyph), ['Scout', 'Yard', 'Fleet'][i], count);
    return { r, a, count };
  });
  function refreshStrip(totals: Record<Role, number>) {
    if (!strip || !links || !bridge) return;
    let previous = strip.firstElementChild!;
    for (const { r, a, count } of links) {
      if (totals[r]) {
        const n = String(totals[r]);
        if (count.textContent !== n) count.textContent = n;
        if (previous.nextElementSibling !== a) previous.after(a);
        previous = a;
      } else {
        if (a === document.activeElement) nav.focus();
        a.remove();
      }
    }
    if (strip.childElementCount < 2) strip.remove();
    else if (!strip.isConnected) bridge.before(strip);
  }
  const read = reportReader(routeUrl(reportPath));
  let previous: ReturnType<typeof read> | undefined;
  let last = '', timer = 0, account = '';
  const schedule = roomClock(page, () => refresh());
  const sync = () => {
    clearTimeout(timer);
    timer = 0;
    if (document.hidden) { schedule(); return; }
    const dest = channel(crew);
    const key = dest ? seenKey(dest) : 'offline';
    const rows = read(dest?.room);
    if (!schedule(dest ? rows : undefined) && key === last && rows === previous && account === (dest?.account || '')) return;
    account = dest?.account || '';
    last = key;
    previous = rows;
    const totals = { scout: 0, maker: 0, captain: 0 };
    let count = 0;
    if (dest) try {
      const at = Date.now();
      const seen = Number(localStorage.getItem(key)) || 0;
      for (const row of rows) if (row.sender !== dest.me && row.at > seen && row.at <= at) {
        count++;
        if (strip) totals[replyStation(row.brief)]++;
      }
    } catch { /* No persistent history. The handoffs tab still works. */ }
    badge.hidden = !count;
    if (count) {
      badge.textContent = String(count);
      badge.title = count + (count === 1 ? ' new handoff' : ' new handoffs') + ' in the loaded guild chat';
      badge.setAttribute('aria-label', badge.title);
    }
    refreshStrip(totals);
  };
  const queue = () => {
    if (!timer && !document.hidden && (last !== 'offline' || comms.state === 'live'))
      timer = window.setTimeout(sync, 240);
  };
  const refresh = () => { last = ''; sync(); };
  if (strip) strip.onclick = strip.onauxclick = (event: MouseEvent) => {
    const dest = channel(crew);
    if (document.hidden || !dest || account !== dest.account || seenKey(dest) !== last) {
      event.preventDefault();
      refresh();
    }
  };
  const update = (event: StorageEvent) => { if (!event.key || event.key === last) refresh(); };
  page.dispose(empire.onChange(queue));
  page.dispose(comms.onChange(queue));
  page.dispose(comms.onState(refresh));
  page.dispose(wallet.onChange(refresh));
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('storage', update);
  page.dispose(() => {
    window.removeEventListener('storage', update);
    document.removeEventListener('visibilitychange', refresh);
    clearTimeout(timer);
  });
}
