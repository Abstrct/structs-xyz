/** Background events only. Local validation, clipboard confirmations and
 * battle cues belong to their screen and never enter this history. */
export interface Notice {
  source: 'Defense' | 'Orders' | 'Progress' | 'Comms' | 'Intel' | 'System';
  level: 'urgent' | 'attention' | 'update' | 'ambient';
  text: string;
  key?: string;
  /** A standalone incoming volley, scoped to its commander and transaction. */
  attack?: string;
  /** Only a durable, non-committing destination. No retries or signed actions. */
  action?: { label: string; run: () => void };
}
export interface Entry extends Notice { at: number; count: number; unread: boolean }
export const priority = (n: Notice) => n.level === 'urgent' || n.level === 'attention';

const quietKey = 'structs.notices.quiet';
export class NoticeFeed {
  readonly rows: Entry[] = [];
  quiet = false;
  private listeners = new Set<(entry?: Entry) => void>();

  constructor() {
    try { this.quiet = localStorage.getItem(quietKey) === '1'; } catch { /* session only */ }
  }
  subscribe(fn: (entry?: Entry) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit(entry?: Entry) { for (const f of this.listeners) f(entry); }

  post(n: Notice, at = Date.now()) {
    const list = this.rows;
    const i = n.key ? list.findIndex(r => r.source === n.source && r.level === n.level && r.key === n.key && at - r.at < 30000) : -1;
    const count = i < 0 ? 1 : list.splice(i, 1)[0].count + 1;
    const entry = { ...n, text: n.text.slice(0, 512), at, count, unread: n.level !== 'ambient' };
    list.unshift(entry);
    // A busy galaxy cannot push a personal warning out of history.
    const ambient = list.filter(r => r.level === 'ambient');
    if (ambient.length > 8) list.splice(list.indexOf(ambient[8]), 1);
    if (list.length > 60) {
      const oldest = [...list].reverse();
      const victim = oldest.find(r => !r.unread) ?? oldest.find(r => !priority(r)) ?? oldest.find(r => r.level !== 'urgent');
      if (victim) list.splice(list.indexOf(victim), 1);
      else list.pop();
    }
    if (list.includes(entry)) this.emit(entry);
    return entry;
  }
  markRead(rows: Entry[]) {
    for (const row of rows) row.unread = false;
    this.emit();
  }
  clear() { this.rows.length = 0; this.emit(); }
  toggleQuiet() {
    this.quiet = !this.quiet;
    try { localStorage.setItem(quietKey, this.quiet ? '1' : '0'); } catch { /* session only */ }
    this.emit();
  }
}
export const notices = new NoticeFeed();
export const notify = (event: Notice) => notices.post(event);
