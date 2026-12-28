import { h, toast } from '../core/dom';
import { notices, priority, type Entry } from '../core/notices';

// When the harbor tells this exact story, retire only its transient
// banner. The notice and unread badge remain, as do unrelated alerts.
let showing: { attack?: string; grid?: string; alert: HTMLElement } | undefined;
export function dismissAttackBanner(attack: string) {
  if (showing?.attack === attack) showing.alert.textContent = '';
}

export function noticeBell() {
  let opening = false;
  const count = h('span', { 'aria-hidden': 'true' });
  const bell = h('button', { class: 'tb-btn tb-notices', 'aria-haspopup': 'dialog',
    html: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M5 11a7 7 0 0 1 14 0v3l2 4H3l2-4zM12 2v2m-3 17h6"/></svg>',
    onclick: async () => {
      if (opening) return;
      opening = true;
      try { (await import('./noticePanel')).openNotices(bell); }
      catch { toast('Could not load notifications. Try again.', 'warn'); }
      finally { opening = false; }
    },
  }, count);
  const alert = h('div', { class: 'notice-urgent', role: 'alert' });
  document.body.append(alert);
  let timer = 0;
  function paint(entry?: Entry) {
    const unread = notices.rows.filter(r => r.unread);
    const high = unread.filter(priority);
    const urgent = high.some(r => r.level === 'urgent');
    bell.dataset.state = urgent ? 'urgent' : high.length ? 'attention' : unread.length ? 'update' : '';
    bell.title = 'Notifications' + (unread.length ? ' · ' + unread.length + ' new' : '') + (notices.quiet ? ' · Quiet' : '');
    bell.setAttribute('aria-label', bell.title);
    count.textContent = high.length > 9 ? '9+' : high.length ? String(high.length) : '';
    // A restoration supersedes only the matching grid's on-screen warning.
    // Both readings stay in history. Another outage can follow immediately,
    // even while the feed is grouping incidents from the same commander.
    const grid=entry?.source==='Defense' && entry.key?.startsWith('power:')?entry.key:undefined;
    if (!urgent || notices.quiet || (grid && grid===showing?.grid && entry?.level==='update')) alert.textContent = '';
    if (entry?.level !== 'urgent' || (entry.count > 1 && !grid) || notices.quiet || document.hidden || document.querySelector('.modal-back')) return;
    clearTimeout(timer);
    // Borrow the non-interactive readout. Its position follows the HUD
    // through phone rotation, safe areas and the narrow landscape layout.
    (document.querySelector('.lf-pilot + .lf-stats') ?? document.body).append(alert);
    showing = { attack: entry.attack, grid, alert };
    alert.dataset.source = entry.source;
    alert.textContent = entry.text;
    timer = window.setTimeout(() => { showing = undefined; alert.textContent = ''; document.body.append(alert); }, 5400);
  }
  notices.subscribe(paint);
  paint();
  return bell;
}
