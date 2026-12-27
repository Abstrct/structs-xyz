/* The comms dock: a right-side drawer holding a narrow CommsPanel, and a ready-made
 * top-bar button with the unread badge. Mounting it resumes a saved comms session and
 * starts the alerts; the panel itself is built on first open. */
import { h } from '../../core/dom';
import { audio } from '../../core/audio';
import { comms, type Unread } from '../../chat/matrix';
import '../../styles/dock.css';
import type { CommsPanel } from './panel';
import { activeComms, setCommsOpener, startCommsAlerts } from './alerts';
import type { Nav } from './rich';
import { currentRoute, goTo } from '../../core/nav';

export interface CommsDock {
  /** The drawer (already in the document). */
  el: HTMLElement;
  /** A top-bar button that toggles the drawer, with the unread badge on it. */
  button: HTMLButtonElement;
  toggle(): void;
  open(roomId?: string): void;
  /** Open the drawer with `text` waiting in the composer (nothing is sent until the person sends it). */
  draft(text: string): void;
  close(): void;
  isOpen(): boolean;
}

let dock: CommsDock | null = null;

export function mountCommsDock(navigate: Nav = (path) => { goTo(path); }): CommsDock {
  if (dock) return dock;
  startCommsAlerts();
  const el = h('aside', { class: 'cp-dock', 'aria-label': 'Comms', 'aria-hidden': 'true' });
  document.body.appendChild(el);
  let panel: CommsPanel | null = null;
  let isOpen = false;
  let loading = false;
  let room: string | undefined, draft: string | undefined;
  const status = h('span', { role: 'status' });
  const wait = h('div', { class: 'cp-wait' }, status,
    h('button', { class: 'btn ghost', onclick: () => d.close() }, 'Close'));

  // Lobby commands can open a room and draft a message in the same tick. Preserve that order.
  const loadPanel = async () => {
    el.append(wait);
    if (loading) return;
    loading = true;
    status.textContent = 'Opening chat…';
    try {
      const { CommsPanel } = await import('./panel');
      if (!isOpen || activeComms.full) { d.close(); return; }
      panel = new CommsPanel(el, { mode: 'dock', nav: (hash) => { d.close(); navigate(hash); }, key: 'dock', onClose: () => d.close() });
      wait.remove();
      panel.setVisible(true);
      if (room) panel.openRoom(room);
      if (draft !== undefined) panel.draft(draft);
      room = draft = undefined;
    } catch {
      if (isOpen) status.replaceChildren(h('button', { class: 'btn', onclick: () => void loadPanel() }, 'Retry chat'));
    } finally { loading = false; }
  };

  const badge = h('span', { class: 'cp-dock-badge' });
  const button = h('button', {
    type: 'button', class: 'btn ghost icon cp-dock-btn', title: 'Chat with your guild (C)', 'aria-label': 'Chat',
    onclick: () => { audio.play('select'); d.toggle(); },
    html: '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M1 2h12v8H6l-3 3v-3H1z" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M4 5h6M4 7h4" stroke="currentColor" stroke-width="1.2"/></svg>',
  }) as HTMLButtonElement;
  button.appendChild(badge);
  const paint = (u: Unread) => {
    const n = u.mentions || u.count;
    badge.textContent = n ? (n > 99 ? '99+' : String(n)) : '';
    badge.classList.toggle('on', n > 0);
    badge.classList.toggle('hot', u.mentions > 0);
    button.title = n ? `Chat — ${u.count} unread${u.mentions ? `, ${u.mentions} for you` : ''} (C)` : 'Chat with your guild (C)';
  };
  comms.onUnread(paint);
  comms.onState((s) => button.classList.toggle('cp-dock-live', s === 'live'));

  const d: CommsDock = {
    el, button,
    isOpen: () => isOpen,
    open(roomId?: string) {
      // The full comms screen is up: it takes the room instead of a second panel.
      if (activeComms.full) { if (roomId) activeComms.full.openRoom(roomId); return; }
      if (!isOpen) {
        isOpen = true;
        el.classList.add('open');
        el.setAttribute('aria-hidden', 'false');
        button.classList.add('active');
        panel?.setVisible(true);
      }
      if (panel) { if (roomId) panel.openRoom(roomId); }
      else { if (roomId) room = roomId; void loadPanel(); }
    },
    draft(text: string) {
      if (activeComms.full) { activeComms.full.draft(text); return; }
      d.open();
      if (panel) panel.draft(text); else draft = text;
    },
    close() {
      if (!isOpen) return;
      isOpen = false;
      room = draft = undefined;
      wait.remove();
      el.classList.remove('open');
      el.setAttribute('aria-hidden', 'true');
      button.classList.remove('active');
      panel?.setVisible(false);
    },
    // Opening chat signs the commander in to their guild's chat server too, if nothing has yet
    // (it already tries by itself as soon as the wallet is open), unless they signed out on purpose.
    toggle() { if (isOpen) d.close(); else { d.open(); comms.autoSignIn(); } },
  };
  // On a phone the dock covers the screen and the top bar's chat button is gone: it carries its own
  // close button (shown only there, by CSS), and going to another screen puts it away.
  const phone = () => matchMedia('(max-width: 760px)').matches;
  el.appendChild(h('button', { type: 'button', class: 'cp-dock-close', 'aria-label': 'Close chat', title: 'Close chat', onclick: () => { audio.play('select'); d.close(); } }, '×'));
  const away = () => { if (isOpen && (!panel || phone() || /^\/comms(?:\/|$)/.test(currentRoute()))) d.close(); };
  window.addEventListener('structs:navigate', away);
  window.addEventListener('popstate', away);
  setCommsOpener((id) => d.open(id));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen && !e.defaultPrevented && !el.contains(e.target as Node)) d.close(); });
  dock = d;
  return d;
}
