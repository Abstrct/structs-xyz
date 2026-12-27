import '../styles/notices.css';
import { h } from '../core/dom';
import { notices, priority, type Entry } from '../core/notices';
import { icon } from './icons';

const symbols = { Defense: 'shield', Intel: 'news', Orders: 'queue', System: 'gear', Comms: 'chat', Progress: 'star' };

/** A snapshot stays still under a finger or keyboard focus as events arrive. */
export function openNotices(bell: HTMLButtonElement) {
  if (!bell.isConnected || document.querySelector('.notice-back')) return;
  const lifetime = new AbortController();
  const list = h('div', { class: 'notice-list', tabIndex: 0, role: 'region', 'aria-label': 'Recent events' });
  const button = (key: string, label: string, onclick: () => void) =>
    h('button', { class: 'btn', 'data-k': 'notices-' + key, onclick }, label);
  const dismiss = button('close', 'Close', close);
  const quiet = button('quiet', 'Quiet', () => notices.toggleQuiet());
  const clear = button('clear', 'Clear all', () => { notices.clear(); render(); dismiss.focus(); });
  const refresh = button('refresh', 'Show new', () => { render(); list.focus(); });
  const all = button('all', 'All', () => render(false));
  const important = button('priority', 'Priority', () => render(true));
  const status = h('small');
  const back = h('div', { class: 'modal-back notice-back', onclick: (e: Event) => { if (e.target === back) close(); } },
    h('section', { class: 'notice-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Notifications' },
      h('header', null, h('div', null, h('h2', null, 'Notifications'), status), dismiss),
      h('nav', { 'aria-label': 'Notification filters' }, all, important, refresh),
      list,
      h('footer', null, quiet, h('span', null, 'This tab only'), clear)));
  let filtered = false;
  const stop = notices.subscribe((event) => {
    if (event) refresh.hidden = false;
    if (!notices.rows.length) { list.replaceChildren(); refresh.hidden = true; }
    quiet.setAttribute('aria-pressed', String(notices.quiet));
    quiet.textContent = notices.quiet ? 'Quiet on' : 'Quiet off';
    status.textContent = notices.quiet ? 'In-game alerts silenced' : 'Defense alerts on screen';
  });
  function close() {
    stop();
    lifetime.abort();
    back.remove();
    bell.focus({ preventScroll: true });
  }
  function item(row: Entry) {
    const { source, action, at, level, text, count } = row;
    return h('article', { class: 'notice-row ' + level + (row.unread ? ' fresh' : '') },
      h('i', { html: icon(symbols[source], 20), 'aria-hidden': 'true' }),
      h('div', null, h('div', { class: 'notice-meta' },
        h('b', null, source, level === 'urgent' ? ' · Urgent' : level === 'attention' ? ' · Review' : ''),
        count > 1 ? h('b', null, '×' + count) : null,
        h('time', null, new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))),
        h('p', null, text),
        action ? h('button', { class: 'btn', onclick: () => {
          if (!notices.rows.includes(row)) { render(); list.focus(); return; }
          close(); action.run();
        } }, action.label) : null));
  }
  function render(filter = filtered) {
    filtered = filter;
    refresh.hidden = true;
    all.setAttribute('aria-pressed', String(!filter));
    important.setAttribute('aria-pressed', String(filter));
    const rows = notices.rows.filter(r => !filter || priority(r));
    // Keep unreviewed requests ahead of a burst of routine reports.
    rows.sort((a, b) => Number(b.unread && priority(b)) - Number(a.unread && priority(a)));
    list.replaceChildren(...rows.map(item));
    list.scrollTop = 0;
    clear.disabled = !notices.rows.length;
    notices.markRead(rows);
    if (!rows.length) list.append(h('p', { class: 'notice-empty' }, filter ?
      'No urgent alerts or requests to review.' : 'Fleet orders, defense alerts and guild messages will appear here.'));
  }
  window.addEventListener('keydown', e => {
    const stack = document.querySelectorAll('.modal-back');
    if (stack[stack.length - 1] !== back) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); close(); return; }
    if (e.key === 'Tab') {
      const els = [...back.querySelectorAll<HTMLElement>('button:enabled, [tabindex="0"]')].filter(el => el.offsetWidth);
      const i = els.indexOf(document.activeElement as HTMLElement);
      els[(i + (e.shiftKey ? -1 : 1) + els.length) % els.length].focus();
      e.preventDefault();
    }
    e.stopImmediatePropagation();
  }, { capture: true, signal: lifetime.signal });
  for (const event of ['structs:navigate', 'popstate']) window.addEventListener(event, close, { signal: lifetime.signal });
  document.body.append(back);
  render();
  dismiss.focus();
}
