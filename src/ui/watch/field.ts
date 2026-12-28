import { worldName } from '../../game/helionNames';
import { contact, distinct } from './names';
import { replaceRoute } from '../../core/nav';
import { h } from '../../core/dom';
import { type Ambit } from '../../data/catalogue';
import { empire } from '../../game/empire';
import { queueFull, friendlyRoster } from '../../game/targets';
import { callReason, holdReasons, station, type Brief, type HoldReason, type Role } from '../../game/watch/brief';
import { historyFor, replyStation, sameScan } from '../../game/watch/shift';
import { observe, pendingMove, pinnedWorlds, REVIEW_WINDOW, reviewCurrent, type Sighting } from '../../game/watch/scout';
import { earn, journal, saveScout, temporaryJournal, watchKey, writeJournal } from '../../game/watch/store';
import { blueprint, flightNotes } from './yard';
import { txq } from '../../wallet/queue';
import { action, age, buttons, label, link, note, stamp, symbol, type Page } from './kit';
import { sentry } from './sentry';
import { contacts } from './contacts';
import { comparePlanets } from './compare';
import { wallet } from '../../wallet/wallet';
import { followReports, heading, save, summary } from './reports';
import { replyTo } from './reply';
import { afterHold, assess, proposalView, type Plan } from './readiness';

/** No untrusted data enters the journal. A shared report stays a comparison
 * baseline only, even if the same planet is already pinned on this device. */
export function field(host: HTMLElement, page: Page, role: Role, view: string, incoming?: Brief) {
  const owner = watchKey();
  const report = incoming?.sight;
  const pins = () => journal().sightings;
  let active = report?.target.planetId || view || pins()[0]?.target.planetId || '';
  let checked: Sighting | undefined;
  let displayed: Sighting | undefined;
  let closePlanner: ((reviewOnly?: boolean) => void) | undefined;
  const visible = () => host.isConnected && !document.hidden && owner === watchKey();
  const moving = () => pendingMove(txq.active, wallet.active?.playerId);
  let request = 0, expires = 0;
  let pending: AbortController | undefined;
  let monitor: ReturnType<typeof sentry> | undefined;
  let supply: ReturnType<typeof blueprint>['supply'] | undefined;
  let refresh: (() => void) | undefined;
  let refreshNotes: (() => void) | undefined;
  const refreshHome = () => { if (!document.hidden) refresh?.(); };
  page.dispose(() => { clearTimeout(expires); pending?.abort(); monitor?.stop(); closePlanner?.(); supply?.cancel(); });
  const input = h('input', { class: 'input', 'aria-label': 'Exact planet key', placeholder: 'Planet key', maxlength: 22, autocomplete: 'off', spellcheck: false });
  const manual = h('details', null, h('summary', null, 'Exact lookup'), input);
  const selection = h('b', { class: 'gw-choice', role: 'status' });
  let choice = active;
  const status = h('div', { class: 'gw-feedback', role: 'status' });
  const results = h('div', { class: 'gw-results' });
  const pinsBar = h('div', { class: 'gw-pins' });
  const scan = h('button', { class: 'gw-btn primary', 'data-k': 'gw-scan', type: 'submit' });
  const select = (planet: string) => {
    active = choice = planet;
    input.value = '';
    if (planet) manual.open = false;
    if (!incoming) replaceRoute('/watch/' + role + (planet ? '/' + planet : ''));
  };
  function current() {
    if (role !== 'captain' || !checked || !visible()) return false;
    const latest = pins().find(p => p.target.planetId === active);
    if (sameScan(latest, checked) && reviewCurrent(checked)) return true;
    checked = undefined;
    closePlanner?.(true);
    const hadFocus = results.contains(document.activeElement);
    draw();
    status.replaceChildren(note('Check again. Conditions may have changed.', true));
    if (hadFocus) scan.focus();
    return false;
  }
  // Loading the planner is asynchronous. Its source scan, actor and orders
  // must still match when the chunk arrives. A modal can save a pin in this
  // tab, which fires no storage event, so revalidate again on dismissal.
  async function planner(s?: Sighting) {
    const { openTargets } = await import('../targets');
    if (!visible() || document.querySelector('.modal-back') ||
        (s && (s !== checked || !current() || moving()))) return;
    const close = openTargets(page.go, s?.target.planetId, wallet.active?.playerId, () => {
      if (!closePlanner) return;
      closePlanner = undefined;
      resume();
    });
    closePlanner = reviewOnly => {
      if (reviewOnly && !s) return; // The general planner is independent of a Watch decision.
      closePlanner = undefined;
      close();
    };
  }
  const read = async () => {
    supply?.pause();
    const key = watchKey(), id = ++request;
    pending?.abort();
    pending = new AbortController();
    const planet = choice;
    const base = pins().find(s => s.target.planetId === planet);
    clearTimeout(expires);
    monitor?.stop();
    if (checked) {
      checked = undefined;
      draw();
    }
    scan.disabled = true;
    results.inert = true;
    if (reply) reply.menu.inert = true;
    status.replaceChildren(note('Checking planet, owner and fleet…'));
    try {
      const next = await observe(planet, pending.signal);
      if (id !== request || !host.isConnected || key !== watchKey()) return;
      const before = pins().find(s => s.target.planetId === next.target.planetId);
      if (base ? !sameScan(before, base) : before) {
        if (!incoming && active === planet) draw();
        throw new Error('Pin changed during the check. Scan again.');
      }
      if (before && before.height > next.height) throw new Error('This report predates your last scan. Try again shortly.');
      if (before && before.at >= next.at) throw new Error('Saved scan is newer. Check your clock and try again.');
      saveScout(next);
      select(next.target.planetId);
      checked = next;
      if (role === 'captain') earn('captain', 0);
      draw();
      status.replaceChildren(label('Observed · ' + contact(next.target).world + ' · ' + new Date(next.at).toISOString().slice(11, 19) + ' UTC'));
      if (report && report.target.playerId !== next.target.playerId) {
        status.append(note('Owner changed. Review the new commander before using this plan.', true));
      }
      if (role === 'captain' || incoming) expires = window.setTimeout(() => {
        if (id === request && host.isConnected) current();
      }, REVIEW_WINDOW);
    } catch (e) {
      if (id === request && host.isConnected) status.replaceChildren(note(e instanceof Error ? e.message : 'Check failed.', true));
    } finally {
      if (id === request) {
        pending = undefined;
        scan.disabled = false;
        results.inert = false;
        if (reply) reply.menu.inert = false;
      }
    }
  };
  const lookup = h('form', { class: 'gw-lookup', onsubmit: (e: Event) => { e.preventDefault(); if (!scan.disabled) void read(); } },
    selection, !incoming && manual, scan, !incoming && action('Raid planner', 'targets', () => void planner()));
  function choose(planet: string, name: string) {
    choice = planet;
    selection.textContent = name;
    supply?.cancel();
    request++;
    pending?.abort();
    pending = undefined;
    clearTimeout(expires);
    monitor?.stop();
    checked = undefined;
    status.replaceChildren();
    scan.disabled = !planet;
    results.inert = false;
    scan.textContent = 'Scan';
    results.replaceChildren();
    refresh = refreshNotes = undefined;
    if (!planet && !incoming) {
      select('');
      draw();
    }
  }
  input.oninput = () => choose(input.value.trim(), 'Exact lookup');
  manual.ontoggle = () => {
    if (!manual.open && input.value) {
      input.value = '';
      choose('', '');
    }
  };
  const reply = incoming && replyTo(incoming, page, job => {
    if (!visible() || pending || role === job) return;
    closePlanner?.(true);
    role = job;
    if (role === 'captain' && checked && !current()) return;
    draw();
  });
  if (reply) {
    host.append(reply.root);
    input.readOnly = true;
  }
  if (!incoming && role === 'maker') host.append(status, pinsBar);
  else if (!incoming || report) host.append(lookup, status, pinsBar);
  if (!incoming && role !== 'maker') host.append(contacts(page, (planet, name) => {
    input.value = '';
    manual.open = false;
    choose(planet, name);
    scan.focus();
    lookup.scrollIntoView({ block: 'nearest' });
  }));
  host.append(results);
  function draw() {
    supply?.cancel();
    supply = undefined;
    refresh = refreshNotes = undefined;
    monitor?.stop();
    const book = journal(), all = book.sightings;
    const rows = pinnedWorlds(all);
    const [saved, older] = all.filter(s => s.target.planetId === active);
    displayed = saved;
    const s = checked ?? (incoming ? undefined : saved);
    const id = s?.target.planetId;
    reply?.update(role, checked);
    const names = distinct(rows.map(r => contact(r.current.target).world));
    const index = rows.findIndex(r => r.current.target.planetId === choice);
    selection.textContent = report && !checked ? contact(report.target).world : names[index] ||
      (choice ? worldName(choice) : 'Choose a world in Find a planet');
    if (!pending) scan.disabled = !choice;
    scan.textContent = report && !checked
      ? 'Scan as ' + ({ scout: 'scout', maker: 'manufacturer', captain: 'commander' })[role]
      : s ? 'Check again' : 'Scan';
    pinsBar.replaceChildren();
    if (temporaryJournal()) pinsBar.append(note('Changes in this tab only. Copy report links before reloading.', true));
    if (rows.length && !incoming) {
      if (role === 'maker') pinsBar.append(link('Free design', '/watch/maker/free', view === 'free'));
      const list = h('div', { class: 'gw-pin-list' });
      for (const [i, { current: target, hint, priority }] of rows.entries()) {
        const pid = target.target.planetId;
        const pin = link(names[i], '/watch/' + role + '/' + pid);
        if (pid === id) pin.setAttribute('aria-current', 'page');
        if (priority) pin.classList.add(priority === 2 ? 'risk' : 'change');
        pin.append(h('time', { title: stamp(target.at), 'data-gw-at': target.at }, age(target.at)),
          h('span', null, contact(target.target).crew + ' · ' + hint));
        list.append(pin);
      }
      const summary = h('summary', null, symbol('eye'), 'Watch list · ' + rows.length,
        (rows[0].priority ? ' · ' + rows.filter(r => r.priority).length + ' changed' : ''));
      pinsBar.append(h('details', { class: 'gw-list', open: rows.length > 1 && rows.length < 4 }, summary, list));
    }
    results.replaceChildren();
    if (report && !checked) results.append(summary(report, incoming?.role === 'scout' ? incoming.prior : undefined));
    if (s) {
      const friendly = h('div', { class: 'gw-friendly' }, symbol('team'), 'Friendly · one of your players or guilds');
      const affiliation = () => { friendly.hidden = !friendlyRoster()(s.target.playerId, s.target.guildId); };
      affiliation();
      results.append(friendly);
      refresh = affiliation;
      // Compare against the reading that prompted the hold, even if
      // intervening checks pushed it out of the two most recent pins.
      const shared = incoming?.role === 'captain' && incoming.call === 'hold' ? incoming : undefined;
      const call = shared || historyFor(s, book.reports).decision;
      const after = call?.call === 'hold' && afterHold(call, s, !!shared);
      const prior = report || (after ? call.sight : older);
      const dispatch = h('div', { role: 'status' });
      results.append(dispatch);
      const updateCall = (latest: typeof call) => {
        if (shared) latest = shared;
        const follow = latest === call ? after : latest && afterHold(latest, s, !!shared);
        if (follow) dispatch.replaceChildren(follow);
        else if (role === 'scout' && latest?.call === 'hold' && latest.sight.target.playerId === s.target.playerId)
          dispatch.replaceChildren(note((callReason(latest) || 'Hold position') + ' · ' + stamp(latest.at) + '. Check the planet again to answer the hold.'));
        else dispatch.replaceChildren();
      };
      updateCall(call);
      if (!shared && role === 'scout') refreshNotes = () => updateCall(historyFor(s, journal().reports).decision);
      if (role !== 'maker' || report) results.append(summary(s, prior));
      if (role !== 'maker' && !incoming) {
        const practice = flightNotes(s);
        if (practice) results.append(practice);
      }
      if (role === 'maker' && !report) results.append(note('Reference · ' + contact(s.target).world + ' · ' + new Date(s.at).toISOString().slice(0,16).replace('T', ' ') + ' UTC'));
      if (role === 'maker') results.append(buttons(link('Brief fleet', '/watch/captain/' + id), link('Back to scout', '/watch/scout/' + id)));
      if (role === 'scout') {
        if (!incoming) {
          const others = rows.map(r => r.current).filter(row => row.target.planetId !== id);
          if (others.length) results.append(comparePlanets(s, others, [names[index], ...names.filter((_, i) => i !== index)]));
          monitor = sentry(s, (next, changed) => {
            if (!visible()) return;
            const latest = pins().find(row => row.target.planetId === next.target.planetId);
            if (!sameScan(latest, s)) {
              resume();
              return;
            }
            saveScout(next, 'sentry');
            checked = next;
            const hadFocus = results.contains(document.activeElement);
            draw();
            status.replaceChildren(changed ? note('Conditions changed on ' + contact(next.target).world + '. Watch stopped.', true)
              : note('Last check pinned · ' + stamp(next.at) + '. Save a report to hand it off.'));
            if (hadFocus) {
              if (changed) scan.focus();
              else results.querySelector<HTMLButtonElement>('[data-k=gw-save-scout]')?.focus();
            }
          });
          results.append(monitor.root);
        }
        results.append(buttons(link('Plan a counter', '/watch/maker/' + id), link('Brief fleet', '/watch/captain/' + id)),
          save({ role, at: Date.now(), sight: s }, () => pinned(s), prior));
      }
      if (role === 'captain') {
        const verdict = h('div', { role: 'status' });
        const notes = h('div', { class: 'gw-last' });
        let proposed: Plan;
        results.append(notes);
        refreshNotes = () => {
          const { reports } = journal();
          const { plan, decision } = historyFor(s, reports);
          if (!shared) updateCall(decision);
          const sharedDesign = incoming?.role === 'maker' && incoming.sight?.target.playerId === s.target.playerId;
          proposed = sharedDesign ? incoming : plan;
          notes.replaceChildren();
          if (decision) notes.append(note('Last local call · ' + heading(decision, reports) + ' · ' + stamp(decision.at)));
          if (proposed) notes.append(proposalView(proposed, s, sharedDesign));
        };
        refreshNotes();
        let assessed = false;
        let prepare: ((reason: HoldReason) => void) | undefined;
        const launch = checked && !queueFull(s.target) ? action('Open raid review', 'review', () => void planner(s)) : null;
        const review = () => {
          affiliation();
          if (!verdict.isConnected) return;
          if (launch) {
            const pending = moving();
            if (pending) closePlanner?.(true);
            if (launch.disabled !== pending) {
              launch.disabled = pending;
              launch.textContent = pending ? 'Fleet move pending' : 'Open raid review';
            }
          }
          if (!assessed) return;
          const next = assess(s, proposed, prior, prepare);
          if (verdict.textContent === next.textContent) return;
          const focused = document.activeElement;
          const location = focused instanceof HTMLAnchorElement && verdict.contains(focused) ? focused.href : '';
          const key = focused instanceof HTMLButtonElement && verdict.contains(focused) && focused.dataset.k;
          verdict.replaceChildren(next);
          if (location) Array.from(next.querySelectorAll('a')).find(a => a.href === location)?.focus({ preventScroll: true });
          if (key) (next.querySelector<HTMLElement>('[data-k=' + key + ']') ||
            results.querySelector<HTMLElement>('[data-k=gw-assess]'))?.focus();
        };
        results.append(action('Assess readiness', 'assess', () => {
          if (checked && !current()) return;
          assessed = true;
          review();
          verdict.scrollIntoView({ block: 'nearest' });
          if (checked) { earn('captain', 0); earn('captain', 1); }
        }), verdict);
        if (checked) {
          const order: Brief = { role, at: Date.now(), sight: s, call: 'hold' };
          const hold = save(order, current);
          const why = h('select', { class: 'input', 'aria-label': 'Reason for holding', 'data-k': 'gw-why' },
            h('option', { value: '' }, 'Reason for hold (optional)'),
            Object.entries(holdReasons).map(([value, text]) => h('option', { value }, text)));
          const draft = h('div', { class: 'gw-draft' });
          const choose = () => {
            const reason = order.reason = why.value as HoldReason || undefined;
            draft.replaceChildren();
            if (!reason) return;
            const message = {
              slot: 'Watch for a free slot, then report the change.',
              home: 'Check home before departure. Home readings stay private.',
              escort: 'Test a counter. Confirm the actual escort before sailing.',
              intel: 'Return a fresh reading of the planet.',
            };
            draft.append(label('Draft · ' + station[replyStation(order)].name), note(message[reason]));
          };
          why.onchange = choose;
          prepare = reason => {
            if (!why.isConnected || !current()) return;
            why.value = reason;
            choose();
            why.focus({ preventScroll: true });
            hold.scrollIntoView({ block: 'center' });
          };
          hold.prepend(why, draft);
          hold.querySelector('button')!.addEventListener('click', () => {
            if (why.isConnected) return;
            prepare = undefined;
            verdict.querySelector('.gw-prepare')?.remove();
          });
          const review = save({ role, at: Date.now(), sight: s, call: 'review' }, current);
          const decisions = buttons(hold, review);
          decisions.classList.add('gw-decisions');
          results.append(note('Log a call for the crew. Neither choice moves the fleet.'), decisions);
          if (launch) results.append(launch);
        } else results.append(note('Check again before logging a decision.'));
        refresh = review;
        review();
      }
      if (role === 'scout' && !incoming) results.append(action('Unpin', 'unpin', () => {
        const j = journal();
        j.sightings = j.sightings.filter(p => p.target.planetId !== id);
        writeJournal(j);
        request++;
        checked = undefined;
        scan.disabled = false;
        select(j.sightings[0]?.target.planetId || '');
        status.replaceChildren();
        draw();
      }));
    } else if (role !== 'maker' && !incoming) {
      const scout = role === 'scout';
      results.append(h('div', { class: 'gw-intro' }, symbol(scout ? 'eye' : 'ship', 34),
        h('div', null, label('First assignment'), h('h2', null, scout ? 'Catch a flagship leaving' : 'Should we sail?'),
          note(scout ? 'Choose a world in Find a planet. Scan twice to spot a change.'
            : 'Check a planet, weigh your home defenses and log a hold or a review. Your fleet stays put.'),
          buttons(link('Try a drill', '/watch/' + role + '/drill'), link('Daily patrol', '/watch/' + role + '/patrol')))));
    }
    if (role === 'maker' && (!report || checked)) {
      const shelf = h('div', { class: 'gw-yard' });
      results.append(shelf);
      const returning = /^(air|space|land|water)-([2-9]|1[0-3])$/.exec(view);
      const trial = returning ? { layer: returning[1] as Ambit, hull: Number(returning[2]) } : undefined;
      const affiliation = refresh;
      const yard = blueprint(shelf, s, incoming?.role === 'maker' ? incoming : trial, !!incoming,
        () => visible() && (!s || pinned(s)));
      supply = yard.supply;
      refresh = () => { affiliation?.(); yard.refresh(); };
    }
  }
  if (!incoming && wallet.state === 'empty') host.append(h('div', { class: 'gw-guest' },
    note('Guest saves stay in this browser.'), link('Create droid', '/lobby')));
  // Storage events can arrive after a click. Check the actual pin again
  // before saving a report or leaving for a flight or the Fleet Depot.
  function pinned(s: Sighting) {
    if (!visible()) return false;
    if (sameScan(pins().find(p => p.target.planetId === active), s)) return true;
    resume();
    return false;
  }
  function resume() {
    if (!visible()) return supply?.pause();
    if (checked && role === 'captain') current();
    else if ((!incoming || checked) && !scan.disabled && active && choice === active) {
      const latest = pins().find(p => p.target.planetId === active);
      const expected = checked || displayed;
      if (expected ? !sameScan(latest, expected) : latest) {
        const focused = results.contains(document.activeElement);
        checked = undefined;
        draw();
        status.replaceChildren(note(latest ? 'Pin updated. Check the new observation.' : 'Pin removed. Scan to pin again.', true));
        if (!scan.isConnected) status.append(link('Check as scout', '/watch/scout/' + active));
        if (focused) (scan.isConnected ? scan : status.querySelector('a'))?.focus();
      }
    }
    refreshNotes?.();
    refreshHome();
  }
  draw();
  if (role === 'captain' || incoming) page.dispose(txq.onChange(refreshHome));
  document.addEventListener('visibilitychange', resume);
  followReports(page, resume);
  page.dispose(() => document.removeEventListener('visibilitychange', resume));
  page.dispose(empire.onChange(refreshHome));
}
