import '../../styles/watch-shift.css';
import { changeLine, contact } from './names';
import { withBase } from '../../core/base';
import { h } from '../../core/dom';
import { typeOf } from '../../data/catalogue';
import { callReason, pack, roles, station, type Brief } from '../../game/watch/brief';
import { changes, sightingStatus } from '../../game/watch/scout';
import { assignments, REFRESH_AFTER } from '../../game/watch/shift';
import { journal, watchKey } from '../../game/watch/store';
import { action, age, label, link, note, stamp, symbol } from './kit';

let returning: { owner: string; planet: string } | undefined;
export function returnToLead(owner: string, planet: string) {
  returning = { owner, planet };
}

/** Only the lead changes. Keep controls and station cards mounted so a
 * returning player can browse planets by keyboard or pad without losing focus. */
export function shift(host: HTMLElement) {
  const posts = host.querySelectorAll<HTMLAnchorElement>('.gw-post');
  const source = label(''), title = h('h2'), scan = h('time');
  const start = link('', '', true);
  const next = action('', 'next-lead', () => {
    if (!leads.length) return;
    index = (index + 1) % leads.length;
    selected = leads[index].current.target.planetId;
    render();
  });
  const record = h('div');
  const history = h('details', { class: 'gw-trail' }, h('summary', null, 'Local history'), record);
  history.ontoggle = showHistory;
  const bar = h('section', { class: 'gw-lead', hidden: true, 'aria-label': 'Next assignment' },
    h('div', { 'aria-live': 'polite' }, source, title), scan, start, next, history);
  host.querySelector('.gw-stations')!.before(bar);
  let selected = returning?.owner === watchKey() ? returning.planet : '';
  returning = undefined;
  let leads: ReturnType<typeof assignments> = [], index = 0, expires = Infinity, last = 0;
  let trailKey = '';

  // Keep the original observation attached to every proposal and call. A new
  // scan may change what the crew should do without rewriting its history.
  function showHistory() {
    const lead = leads[index];
    if (!history.open || !lead) return;
    const { current, prior, plan, decision, fits } = lead;
    const key = JSON.stringify([current, prior, plan, decision]);
    if (key === trailKey) return;
    trailKey = key;
    const focus = record.contains(document.activeElement) && (document.activeElement as HTMLElement).dataset.role;
    const reports: Brief[] = [{ role: 'scout', sight: current, at: current.at }];
    if (plan) reports.push(plan);
    if (decision) reports.push(decision);
    const delta = prior && changes(prior, current)[0];
    record.replaceChildren(note('Last scan and local plans for ' + contact(current.target).world + '. Open a record to check it again.'));
    record.style.setProperty('--steps', String(reports.length));
    for (const b of reports.sort((a, b) => b.at - a.at)) {
      const text = b.role === 'captain' ? callReason(b) || (b.call === 'hold' ? 'Hold position' : 'Review requested')
        : b.role === 'maker' ? typeOf(b.hull).type + (fits ? ' proposed' : ' · check fit')
        : delta ? changeLine(delta) : sightingStatus(current);
      const row = h('a', { href: '/watch/report' + pack(b), class: b.role, 'data-role': b.role,
        title: 'Open ' + station[b.role].name + ' record' },
        symbol(station[b.role].glyph), h('div', null, h('b', null, text),
          h('time', null, stamp(b.at, true))), symbol('link'));
      record.append(row);
    }
    if (focus) (record.querySelector<HTMLElement>('.' + focus) || history.querySelector('summary'))?.focus({ preventScroll: true });
  }

  function render() {
    const focused = document.activeElement;
    const lead = leads[index];
    const id = lead?.current.target.planetId;
    const path = (role: string) => withBase('/watch/' + role + (id ? '/' + id : ''));
    const world = lead && contact(lead.current.target).world;
    const goals = { scout: 'Rescan ' + world, maker: 'Choose an escort', captain: 'Check readiness' };
    bar.hidden = !lead;
    if (!lead) history.open = false;
    if (lead) {
      const { current, title: text, role, plan, decision, fits } = lead;
      bar.className = 'gw-lead ' + role;
      source.textContent = 'Pinned · ' + world;
      title.textContent = text;
      scan.dataset.gwAt = String(current.at);
      scan.title = 'Last scan · ' + stamp(current.at);
      scan.textContent = age(current.at);
      start.replaceChildren(symbol(station[role].glyph), station[role].name);
      start.setAttribute('href', path(role));
      next.hidden = leads.length < 2;
      next.textContent = 'Next planet · ' + (index + 1) + '/' + leads.length;
      showHistory();
      if (plan) goals.maker = (fits ? 'Check ' : 'Refit ') + typeOf(plan.hull).type;
      if (decision) goals.captain = 'Last call · ' + (decision.call === 'hold' ? 'Hold' : 'Review');
    }
    roles.forEach((role, i) => {
      const post = posts[i];
      post.setAttribute('href', path(role));
      post.classList.toggle('recommended', role === lead?.role);
      post.querySelector('h2 + span')!.textContent = lead ? goals[role] : station[role].goal;
    });
    if (bar.contains(focused) && (bar.hidden || (next.hidden && focused === next))) (lead ? start : posts[0]).focus();
  }
  return (force = true) => {
    const now = Date.now();
    if (!force && now >= last && now < expires) { last = now; return; }
    const restore = !last && selected;
    last = now;
    const focused = document.activeElement;
    const keep = bar.contains(focused) || focused?.matches('.gw-post') ? leads[index]?.current.target.planetId : '';
    leads = assignments(journal(), now);
    index = leads.findIndex(l => l.current.target.planetId === (keep || selected));
    if (index < 0) { index = 0; selected = ''; }
    expires = Math.min(...leads.map(({ current }) => current.at > now ? current.at : current.at + REFRESH_AFTER).filter(at => at > now));
    render();
    if (restore && leads[index]?.current.target.planetId === selected) {
      start.focus({ preventScroll: true });
      start.scrollIntoView({ block: 'nearest' });
    }
  };
}
