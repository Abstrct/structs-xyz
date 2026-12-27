import '../styles/homeBriefing.css';
import { h, toast } from '../core/dom';
import { audio } from '../core/audio';
import { currentRoute, goTo } from '../core/nav';
import { live } from '../chain/live';
import { empire, type PlayerState } from '../game/empire';
import { ordersFor, rigRun, type Track } from '../game/landfall';
import { txq } from '../wallet/queue';
import { wallet } from '../wallet/wallet';
import { icon } from '../ui/icons';
import { signals, watchKey, watchSignals, type Signal } from '../ui/war/signals';

const glyph = (key: string, size = 20) => h('i', { html: icon(key, size), 'aria-hidden': 'true' });
const stamp = (at: number) => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const seenKey = (scope: string) => 'xyz.briefing.v1:' + scope;
const memory = new Map<string, string[]>();

// Acknowledgements belong to the active profile. They have no effect on
// campaign history, other players' briefings or room read receipts.
function seen(scope: string) {
  try {
    const ids = JSON.parse(localStorage.getItem(seenKey(scope)) || '[]');
    if (Array.isArray(ids) && ids.length <= 96 && ids.every(v => typeof v === 'string' && v.length <= 200))
      return new Set<string>([...ids, ...(memory.get(scope) || [])]);
  } catch { /* Reads may be blocked. */ }
  return new Set(memory.get(scope));
}

function remember(scope: string, shown: Signal[]) {
  if (!shown.length) return;
  const ids = [...new Set([...shown.map(s => s.id), ...seen(scope)])].slice(0, 96);
  try { localStorage.setItem(seenKey(scope), JSON.stringify(ids)); memory.delete(scope); }
  catch { memory.set(scope, ids); }
}

type Highlight = { kind: string; glyph: string; source: string; title: string; detail: string; action: string; run: () => void };

// Read the same eligibility as the station. A decision here only changes
// the selected station. Power, proof and launch controls remain inside it.
function colony(p: PlayerState, changes: string[], select: (t: Track) => void): Highlight | undefined {
  if (!p.fleet || p.fleet.owner !== p.playerId || p.planet?.Planet.owner !== p.playerId ||
      p.planet.Planet.id !== p.planetId || !p.readHeight) return;
  const source = 'Home · #' + p.readHeight + ' · ' + stamp(p.readAt);
  const pick = (t: Track, title: string, detail: string): Highlight => ({
    kind: 'home', source, title, detail, glyph: t === 'raid' ? 'ship' : t === 'mine' ? 'mine' : 'alpha',
    action: t === 'raid' ? 'View fleet' : t === 'mine' ? 'Extractor' : 'Refinery', run: () => select(t),
  });
  const world = p.planet.Planet;
  if (world.locationListStart || Number(world.locationListCount) > 0) return {
    kind: 'home', source, glyph: 'eye', title: 'Visitors in orbit',
    detail: 'Check the visiting fleets before leaving home.', action: 'Inspect orbit', run: () => goTo('/planet/' + p.planetId),
  };
  if (p.fleet.status === 'away') return pick('raid', 'Fleet away', 'Review your position at ' + p.fleet.locationId + ' or bring the fleet home.');
  const jobs = ordersFor(p, txq.jobs);
  for (const t of ['refine', 'mine'] as const) {
    const v = rigRun(p, t, jobs, live.now());
    if (v.phase !== 'ready') continue;
    const last = v.progress + 1 === v.required;
    const title = last ? 'One step from ' + (t === 'mine' ? 'ore' : 'alpha') : (t === 'mine' ? 'Extractor' : 'Refinery') + ' ready';
    return pick(t, title, 'Step ' + (v.progress + 1) + ' of ' + v.required + ' · Reset ' + stamp(Number(p.day!.deadline) * 1000));
  }
  if (changes.length) return { ...pick(p.ore ? 'refine' : 'raid', 'Since your last visit', changes.join('  /  ')), source: 'Home · Arrival report' };
  if (p.ore) return pick('refine', p.ore + ' ore held', 'Check your refinery. Raiders can take stored ore.');
}

const training: Highlight = {
  kind: 'training', source: 'Local exercise', title: 'Black Sunrise', glyph: 'space',
  detail: 'Take four stations through one operation.', action: 'Play', run: () => goTo('/sunrise'),
};
const campaign: Highlight = {
  kind: 'call', source: 'War Table', title: 'Call your crew', glyph: 'flag',
  detail: 'Ask the next shift for help or answer a call.', action: 'War Table', run: () => goTo('/war#calls'),
};

export class HomeBriefing {
  private scope = '';
  private player?: PlayerState;
  private changes: string[] = [];
  private list: Signal[] = [];
  private page?: HTMLElement;
  private shown: Signal[] = [];
  private unread = false;
  private stop: () => void;

  constructor(private root: HTMLElement, private select: (t: Track) => void) {
    this.stop = watchSignals(this.refresh);
  }

  bind(p: PlayerState | undefined, changes: string[]) {
    if (this.player?.planetId !== p?.planetId) this.close(false);
    this.player = p;
    this.changes = changes;
    if (this.scope === watchKey()) return this.badge();
    this.close(false);
    this.scope = watchKey();
    this.refresh();
    // A fresh briefing can welcome a returning player. Never interrupt a
    // targeted visit, a station interaction or a review already in progress.
    if (this.unread && currentRoute() === '/command' &&
        !document.hidden && !this.root.contains(document.activeElement) &&
        !document.querySelector('.modal-back,.hub-menu,.guide-card,.more-menu')) this.open();
  }

  private valid() {
    return this.root.isConnected && this.scope === watchKey() &&
      this.player?.playerId === (wallet.active?.playerId || undefined);
  }

  private refresh = () => {
    if (!this.valid()) return this.close(false);
    this.list = signals();
    if (this.page && this.shown.some(s => !this.list.some(v => v.id === s.id && v.path === s.path))) this.close(false);
    const read = seen(this.scope);
    this.unread = this.list.some(s => !read.has(s.id));
    this.badge();
  };

  private badge() {
    const b = this.root.querySelector<HTMLButtonElement>('[data-k=hw-brief]');
    if (!b) return;
    b.disabled = false;
    b.classList.toggle('unread', this.unread);
    b.setAttribute('aria-label', this.unread ? 'Shift briefing · new transmissions' : 'Shift briefing');
  }

  open() {
    if (!this.valid() || this.page) return;
    this.refresh();
    const read = seen(this.scope);
    const home = this.player && colony(this.player, this.changes, this.select);
    const ordered = [...this.list].sort((a, b) => Number(read.has(a.id)) - Number(read.has(b.id)));
    this.shown = ordered.slice(0, home ? 2 : 3);
    const stories: Highlight[] = this.shown.map(s => ({
      kind: s.kind, glyph: s.glyph, title: s.title, detail: s.detail, source: s.campaign + ' · ' + stamp(s.at),
      action: s.kind === 'impact' ? 'See impact' : s.kind === 'incoming' ? 'Review copy' : 'Answer call',
      run: () => goTo(s.path + (s.kind === 'impact' ? '#impact' : '')),
    }));
    if (home) stories.splice(Math.min(1, stories.length), 0, home);
    if (!this.shown.length) stories.push(training, campaign);
    const greeting = this.player?.name ? 'Welcome back, ' + this.player.name : 'Answer the call';
    const planet = this.player?.planetId;
    const back = h('div', { class: 'hw-transmission modal-back', 'data-pad-scroll': '',
      onkeydown: (e: KeyboardEvent) => {
        if (e.key === 'Escape') { e.preventDefault(); this.close(); }
        if (e.key !== 'Tab') return;
        const all = [...back.querySelectorAll('button')];
        e.preventDefault();
        all[(all.indexOf(document.activeElement as HTMLButtonElement) + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
      }, onclick: (e: MouseEvent) => { if (e.target === back) this.close(); } });
    const entries = stories.map(item => h('button', { class: 'hw-story', 'data-kind': item.kind,
      onclick: () => {
        if (back !== this.page) return;
        if (!this.valid() || planet !== empire.commander?.planetId) return this.close(false);
        this.refresh();
        if (!this.page) return toast('Transmission changed. Reopen the briefing.', 'warn');
        this.close();
        item.run();
      } }, glyph(item.glyph, 24),
      h('span', null, h('small', null, item.source), h('strong', null, item.title), h('span', null, item.detail)),
      h('b', null, item.action, glyph('ship', 14))));
    const sheet = h('section', { class: 'hw-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Shift briefing' },
      h('header', null, h('small', null, glyph('news'), 'Shift briefing'), h('h2', { title: greeting }, greeting)),
      h('div', { class: 'hw-stories' }, ...entries),
      h('footer', null, h('span', null, this.shown.length ? 'Crew reports are unverified. Check conditions before acting.' : 'Training and planning issue no orders.'),
        h('button', { class: 'btn', 'data-k': 'hw-close', onclick: () => this.close() }, glyph('back'), 'Homeworld')));
    back.append(sheet);
    this.page = back;
    this.root.inert = true;
    document.body.append(back);
    entries[0].focus({ preventScroll: true });
    audio.play('ping');
  }

  private close(acknowledge = true) {
    if (!this.page) return;
    this.page.remove();
    this.page = undefined;
    this.root.inert = false;
    if (acknowledge && this.valid()) {
      remember(this.scope, this.shown);
      const read = seen(this.scope);
      this.unread = this.list.some(s => !read.has(s.id));
      this.badge();
      this.root.querySelector<HTMLButtonElement>('[data-k=hw-brief]')?.focus({ preventScroll: true });
      audio.play('select');
    }
    this.shown = [];
  }

  dispose() { this.stop(); this.close(false); }
}
