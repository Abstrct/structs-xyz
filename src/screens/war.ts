import { PerspectiveCamera, Scene } from 'three';
import '../styles/war.css';
import { audio } from '../core/audio';
import { dismissConfirms, h, toast, ui } from '../core/dom';
import type { Engine, Screen } from '../core/engine';
import { goTo, replaceRoute } from '../core/nav';
import { hash32 } from '../core/util';
import { store } from '../chain/store';
import { wallet } from '../wallet/wallet';
import { comms } from '../chat/matrix';
import { validId } from '../game/depotId';
import { watchKey } from '../game/watch/store';
import { unpack } from '../game/watch/brief';
import { decodeOp, libraryKey, MAX_ENTRIES, readLibrary, saveOp, type Entry, type Operation, type Station } from '../game/campaign';
import { playInvite, readInvite } from '../game/warTurn';
import { answer, compose, create, handoff, homeSector } from '../ui/war/author';
import { library, mine, review, roster, share, updatesFor } from '../ui/war/library';
import { action, btn, crest, date, exercise, fail, glyph, label, name, nightfall, row, sim, stations, text, time, type Table } from '../ui/war/kit';
import { WarChart } from './warChart';
import type { World } from './warScene';

const layout = [[.5,.42], [.17,.22], [.82,.19], [.18,.69], [.81,.68]];
const biome: World['kind'][] = ['ocean', 'ice', 'ember', 'sand', 'forest'];
const next: Record<Station, Station> = { scout: 'maker', maker: 'captain', captain: 'scout', pilot: 'pilot' };
const activeKey = (scope: string) => 'xyz.war.last:' + scope;
function resume(scope: string) {
  try { return localStorage.getItem(activeKey(scope)); } catch { return null; }
}

/** Each step connects the reports received so far. Travel on this chart
 * represents information passing between people, never a fleet order. */
export class WarScreen implements Screen, Table {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera();
  readonly bloom = { strength: .57, radius: .42, threshold: .78 };
  readonly streaks = .11;
  op!: Operation;
  world = '';
  scope = '';
  preview = false;
  private chart?: WarChart;
  private root!: HTMLElement;
  private main!: HTMLElement;
  private head!: HTMLElement;
  private panel!: HTMLElement;
  private log!: HTMLElement;
  private deck!: HTMLElement;
  private ticker!: HTMLElement;
  private strip!: HTMLElement;
  private cursor!: HTMLInputElement;
  private page?: HTMLElement;
  private off: (() => void)[] = [];
  private index = 0;
  private elapsed = 0;
  private playing = false;
  private savedFocus?: HTMLElement;
  private inboxTimer = 0;
  private notice?: AbortController;
  private fresh = new Set<string>();
  private freshFor = '';
  private sector: string[] = [];
  private get entry() { return this.op.entries[this.index] as Entry | undefined; }

  constructor(private engine: Engine) {}

  enter(params: Record<string, string>) {
    this.scope = watchKey();
    const { op, entry, hash } = params;
    const invite = hash.startsWith('#reply=') ? readInvite(hash) : null;
    const shared = decodeOp(hash);
    const all = readLibrary(this.scope);
    const planning = op === 'plan' && validId(entry, '2-');
    const id = invite?.op || (planning ? '' : op) || resume(this.scope);
    const local = all.find(o => o.id === id) || (id === nightfall.id ? nightfall : undefined);
    this.op = shared || (invite && !invite.op && local?.closed ? null : local) || all.find(o => !o.closed) || nightfall;
    this.preview = !!shared;
    this.sector = homeSector();
    this.fresh.clear();
    this.freshFor = '';
    this.head = h('header', { class: 'wt-head' });
    this.panel = h('aside', { class: 'wt-panel', 'aria-label': 'Dispatch' });
    this.ticker = h('div', { class: 'wt-ticker' });
    const field = h('div', { class: 'wt-field' }, this.ticker);
    this.log = h('footer', { class: 'wt-log' });
    this.main = h('main', { class: 'wt-main', 'aria-label': 'War Table' }, this.head, field, this.panel, this.log);
    this.root = h('div', { class: 'screen war' }, this.main);
    ui().append(this.root);
    this.chart = new WarChart(this.scene, this.camera, field, this.focusWorld);
    this.draw(invite?.entry || (planning ? '' : entry));
    window.addEventListener('keydown', this.key);
    window.addEventListener('storage', this.sync);
    document.addEventListener('visibilitychange', this.sync);
    this.root.addEventListener('click', this.sync, true);
    this.off.push(wallet.onChange(this.sync), store.onCore(() => {
      if (!sim(this.op.world) && this.sector.length < layout.length) {
        this.sector = homeSector();
        this.plot();
      }
    }), store.onFeed(item => {
      const target = item.toPlanetId || item.planetId;
      if (this.preview || sim(this.world) || item.replay || !target || ![this.world, this.op.world, ...this.op.entries.map(e => e.world)].includes(target)) return;
      this.ticker.replaceChildren(btn('signal', '#' + item.height + ' · ' + target + ' · ' + item.kind, 'hot', () => this.signals(target)));
      this.markActivity();
    }), comms.onChange(this.checkInbox));
    if (shared) return;
    const report = unpack(hash);
    if (report && !(report.role === 'maker' && report.depot)) return handoff(this, report);
    if (hash) {
      if (!invite || invite.op && !local || this.op.closed || invite.entry && this.entry?.id !== invite.entry)
        return this.problem('This campaign or exercise is unavailable. Check your active commander or ask for a new link.');
      void answer(this, invite, invite.entry ? this.entry : undefined).catch(fail);
    } else if (planning) create(this, entry);
    else if (op && !local) this.problem('This campaign isn’t on this device. Open the full link from your crew.');
  }

  /** Activity belongs to the client’s public feed. It never becomes part
   * of an authored story just because the crew happened to be watching. */
  private markActivity() {
    if (this.preview || sim(this.world)) return;
    const recent = new Set(store.feed.map(e => e.toPlanetId || e.planetId));
    for (const marker of this.root.querySelectorAll<HTMLElement>('.wt-world'))
      marker.classList.toggle('wt-active', recent.has(marker.dataset.world));
    const detail = this.panel.querySelector('button.wt-detail');
    if (detail && recent.has(this.world)) {
      detail.classList.add('wt-active');
      detail.setAttribute('aria-label', 'Details and recent activity');
    }
  }

  private signals(world: string) {
    const rows = store.feed.filter(e => (e.toPlanetId || e.planetId) === world).slice(-8).reverse();
    const list = rows.map(item => {
      const hash = item.kind === 'attack' && item.hash && /^[a-f0-9]{64}$/i.test(item.hash) ? item.hash : '';
      return h('section', { class: 'wt-event' }, label('#' + item.height + ' · ' + item.kind), text(item.text),
        hash && btn('witness', 'Replay attack', 'replay', () => goTo('/combat/' + hash)));
    });
    this.modal('Activity · ' + world, text('Recent public events in this browser. Recheck the planet before acting.'),
      ...list, btn('inspect', 'Open planet', 'planet', () => goTo('/planet/' + world)));
  }

  private checkInbox = () => {
    if (this.preview || this.inboxTimer) return;
    this.inboxTimer = window.setTimeout(() => {
      this.inboxTimer = 0;
      if (!this.valid() || this.preview) return;
      const count = updatesFor(this.op);
      const library = this.head.querySelector<HTMLButtonElement>('.wt-library');
      if (!library) return;
      const title = count ? count + ' new dispatches' : 'Campaigns';
      library.title = title;
      library.setAttribute('aria-label', title);
      library.querySelector('span')!.textContent = count ? 'Campaigns +' + count : title;
      library.classList.toggle('unread', count > 0);
    }, 900);
  };

  private problem(message: string) {
    this.modal('Signal lost', text(message), btn('browse', 'Open campaigns', 'book', () => library(this), true));
  }
  valid() { return this.root.isConnected && this.scope === watchKey(); }

  private sync = (event?: Event) => {
    if (!this.root.isConnected) return;
    if (!this.valid()) {
      if (event?.type === 'click') { event.preventDefault(); event.stopImmediatePropagation(); }
      this.exit();
      replaceRoute('/war');
      this.enter({ op: '', entry: '', hash: '' });
    } else if (event instanceof StorageEvent && event.key === libraryKey(this.scope)) {
      this.head.querySelector('.wt-library')?.classList.add('unread');
    }
  };

  select(op: Operation, entry?: string) {
    this.close();
    this.notice?.abort();
    this.preview = false;
    this.op = op;
    this.sector = homeSector();
    this.draw(entry);
    try { localStorage.setItem(activeKey(this.scope), op.id); } catch { /* In-memory campaigns also have deep links. */ }
    replaceRoute('/war/' + op.id + (entry ? '/' + entry : ''));
  }

  save(op: Operation, entry?: string) {
    if (!this.valid()) return;
    try {
      const before = !this.preview && op.id === this.op.id ? this.op : readLibrary(this.scope).find(o => o.id === op.id);
      const saved = saveOp(this.scope, op);
      if (saved === 'full') return fail(Error('Campaign library full. Remove a local copy first.'));
      if (saved === 'memory') toast('Saved in this tab only. Copy a link before leaving.', 'warn', 7000);
      const updated = readLibrary(this.scope).find(o => o.id === op.id)!;
      this.freshFor = op.id;
      this.fresh = new Set(updated.entries.filter(e => !before?.entries.some(old => old.id === e.id)).map(e => e.id));
      this.select(updated, entry);
      audio.play('confirm');
    } catch (e) { fail(e); }
  }

  celebrate() {
    this.notice = new AbortController();
    toast('Logged for ' + name(this.world), 'player', 3400, { label: 'Share', run: () => share(this), signal: this.notice.signal });
  }

  private draw(entry?: string) {
    const { op, preview } = this;
    const kind = sim(op.world) ? 'Exercise' : 'Network';
    const mode = preview ? 'Preview' : op.closed ? 'Archived' : 'War Table';
    const banner = h('button', { class: 'wt-banner', 'aria-label': op.title + ' · ' + op.goal, onclick: () => roster(this) },
      crest(op.emblem), h('div', null, label(mode + ' / ' + kind), h('h1', null, op.title), text(op.goal)));
    const actions = row(btn('library', 'Campaigns', 'book', () => library(this)),
      btn('crew', 'Crew', 'team', () => roster(this)), btn('new', 'New', 'flag', () => create(this)),
      preview ? btn('follow', 'Review', 'check', () => review(this, op), true) : btn('share', 'Share', 'send', () => share(this)));
    this.head.replaceChildren(banner, actions);
    this.checkInbox();
    const entries = op.entries;
    this.deck = h('div', { class: 'wt-deck' });
    this.strip = h('div', { class: 'wt-strip' }, entries.map((e, i) => h('button', {
      class: 'wt-step', 'data-role': e.role, title: e.author + ' · ' + action(e) + ' · ' + name(e.world),
      onclick: () => this.seek(i),
    }, glyph(stations[e.role].glyph, 21), h('div', null, h('b', null, e.author), h('small', null, time(e.at), h('span', null, ' · ' + name(e.world)))),
    op.id === this.freshFor && this.fresh.has(e.id) ? h('em', { title: 'New dispatch' }) : null)));
    this.cursor = h('input', { class: 'wt-scrub', type: 'range', min: '0', max: String(Math.max(0, entries.length - 1)),
      'aria-label': 'Dispatch timeline', oninput: () => this.seek(+this.cursor.value) });
    this.log.replaceChildren(this.deck, this.strip, this.cursor);
    const i = entries.findIndex(v => v.id === entry);
    this.ticker.replaceChildren(label('Dispatch routes · ' + (sim(op.world) ? 'Simulation' : 'Schematic')));
    this.seek(i < 0 ? entries.length - 1 : i);
  }

  private focusWorld = (id: string) => {
    const i = this.op.entries.map(v => v.world).lastIndexOf(id);
    this.seek(i, false, id);
  };

  jump(entry: string) {
    this.close();
    this.seek(this.op.entries.findIndex(v => v.id === entry));
  }

  private seek(index: number, playing = false, focus?: string) {
    const entries = this.op.entries;
    this.index = Math.max(-1, Math.min(index, entries.length - 1));
    this.playing = playing && this.index < entries.length - 1;
    this.elapsed = 0;
    this.world = focus || this.entry?.world || this.op.world;
    if (this.index >= 0 && this.index < entries.length) audio.play('tick');
    this.plot();
    this.dispatch();
    this.cursor.value = String(Math.max(0, this.index));
    this.cursor.disabled = entries.length < 2;
    this.cursor.setAttribute('aria-valuetext', this.entry ? this.entry.author + ' · ' + name(this.world) : 'Rally point');
    this.cursor.style.setProperty('--pct', (entries.length > 1 ? Math.max(0, this.index) / (entries.length - 1) : 0) * 100 + '%');
    const prev = btn('prev', 'Previous', 'back', () => this.seek(this.index - 1));
    const after = btn('next', 'Next', 'back', () => this.seek(this.index + 1));
    prev.disabled = this.index < 1;
    after.disabled = this.index >= entries.length - 1;
    const replay = btn('rewind', this.playing ? 'Pause' : 'Replay', this.playing ? 'pause' : 'replay', () =>
      this.playing ? this.seek(this.index) : this.seek(0, true));
    replay.disabled = entries.length < 2;
    const keep = this.deck.contains(document.activeElement) ? (document.activeElement as HTMLElement).getAttribute('aria-label') : null;
    this.deck.replaceChildren(prev, replay, after, label((this.index + 1) + ' / ' + entries.length));
    if (keep) (keep === 'Previous' ? prev : keep === 'Next' ? after : replay).focus({ preventScroll: true });
    for (const [i, b] of [...this.strip.children].entries()) {
      b.setAttribute('aria-current', String(i === this.index));
      b.classList.toggle('wt-later', i > this.index);
    }
    const stop = this.strip.children[this.index] as HTMLElement | undefined;
    if (stop) {
      const left = stop.offsetLeft - (this.strip.clientWidth - stop.offsetWidth) / 2;
      this.strip.scrollLeft = Math.max(0, left);
    }
  }

  private plot() {
    const { op, world } = this;
    const past = this.index < 0 ? op.entries : op.entries.slice(0, this.index + 1);
    const fake = sim(world);
    const others = fake ? exercise.map((_, i) => 'sim-' + (i + 1)) : this.sector;
    const ids = [...new Set([op.world, ...op.entries.map(e => e.world), ...others, world])].slice(0, 5);
    if (!ids.includes(world)) ids[4] = world;
    const origin = past.find(e => e.id === this.entry?.parent)?.world || past[this.index - 1]?.world;
    if (origin && !ids.includes(origin)) ids[ids[4] === world ? 3 : 4] = origin;
    const labels = new Map<string, { name: string; by?: string }>();
    const worlds = ids.map((id, i): World => {
      const [x, y] = layout[i];
      const report = [...past].reverse().find(e => e.world === id);
      const tone = id === 'sim-3' || report?.call === 'hold' ? 'rival' : report ? 'ally' : 'neutral';
      const owner = !fake && store.homeOf.get(id);
      const caption = id === op.world ? 'Rally point' : owner ? store.playerName(owner) : '';
      labels.set(id, { name: name(id), by: report?.author || caption });
      return { id, x, y, kind: biome[(fake ? +id.slice(4) - 1 : hash32(id)) % biome.length], tone, size: i === 0 ? 1.35 : 1 };
    });
    const links = new Map<string, { from: string; to: string; tone: World['tone'] }>();
    for (const [i, e] of past.entries()) {
      const from = past.find(a => a.id === e.parent)?.world || past[i - 1]?.world || op.world;
      const to = e.world;
      if (from === to || !ids.includes(from) || !ids.includes(to)) continue;
      const tone = e.call === 'hold' || to === 'sim-3' ? 'rival' : e.role === 'pilot' ? 'neutral' : 'ally';
      links.set([from, to].sort().join(':'), { from, to, tone });
    }
    this.chart?.set(worlds, world, [...links.values()], labels);
  }

  private dispatch() {
    const { op, world, entry: e, preview } = this;
    const parent = e && op.entries.find(p => p.id === e.parent);
    const replies = e ? op.entries.filter(v => v.parent === e.id) : [];
    const canAdd = !preview && !op.closed && op.entries.length < MAX_ENTRIES;
    const tools = row();
    const job = e && stations[e.role];
    const brief = e?.brief ? unpack(e.brief) : null;
    const meta = name(world) + (e ? '  /  ' + time(e.at) + ' UTC' : '');
    const head = h('div', { class: 'wt-by' }, glyph(job?.glyph || 'flag', 30),
      h('div', null, label(e?.call || e?.hull ? action(e) : job?.name || (world === op.world ? 'Rally point' : 'Unreported')), h('strong', null, e?.author || name(world))));
    let summary = op.goal;
    if (e) {
      if (e.note) summary = e.note;
      else if (brief?.sight) summary = 'Observed near block ' + brief.sight.height + ' · ' + brief.sight.target.ore + ' ore · ' + date(brief.sight.at);
      else if (e.hull) summary = 'Take this escort into a Guild Watch trial. Report back on how it handles the threat.';
      else if (e.call) summary = e.call === 'hold' ? 'Keep the fleet home until the next watch checks the target.' : 'Recheck the target and your home defence before committing.';
      else if (e.attack) summary = 'Predict the first direct volley, then watch the recorded attack.';
      else summary = e.choice === undefined ? 'Try the exercise and send your order back to the crew.' : 'Give your order first. Then replay the other pilot’s decision.';
    }
    const info = h('div', { class: 'wt-story' },
      h('div', { class: 'wt-signal-line' }, label(meta), h('i', { class: 'wt-frequency', 'aria-hidden': 'true' })),
      head, h('h2', null, e ? e.call || e.hull ? stations[e.role].name : action(e) : op.entries.length ? 'New frontier' : 'Take first watch'),
      text(summary));
    if (e?.turn) tools.append(btn('play', 'Fly the order', 'play', () => {
      const path = playInvite({ code: e.turn!, author: e.author, choice: e.choice, ...(canAdd && { op: op.id, entry: e.id }) });
      if (path) goTo(path); else fail(Error('This flight recorder could not be read.'));
    }, true));
    if (e?.brief) tools.append(btn('brief', 'Read report', 'book', () => goTo('/watch/report' + e.brief), true));
    if (e?.hull) tools.append(btn('test', 'Test escort', 'build', () => goTo('/watch/maker/' + e.layer + '-' + e.hull), !e.brief));
    if (e?.attack) tools.append(btn('attack', 'Predict attack', 'battle', () => goTo(e.attack!), true));
    if (!sim(world)) tools.append(btn('inspect', 'Planet', 'planet', () => goTo('/planet/' + world)));
    if (canAdd) tools.append(btn('add', 'Add dispatch', 'record', () => compose(this, e, e ? next[e.role] : 'scout'), !tools.childElementCount));
    else if (preview) tools.append(btn('merge', 'Review copy', 'check', () => review(this, op), true));
    else tools.append(btn('archive-info', op.closed ? 'Archived' : 'Table full', 'book', () => library(this)));
    const chain = h('div', { class: 'wt-chain' });
    if (parent) chain.append(btn('parent', 'From ' + (!preview && mine(this, parent) ? 'your report' : parent.author), 'back', () => this.jump(parent.id)));
    if (replies.length) chain.append(btn('replies', replies.length === 1 ? replies[0].author + ' replied' : replies.length + ' replies', 'chat', () => {
      if (replies.length === 1) return this.jump(replies[0].id);
      this.modal('Replies', ...replies.map(v => btn('reply', v.author + ' · ' + action(v) + ' · ' + date(v.at), stations[v.role].glyph, () => this.jump(v.id))));
    }));
    if (!chain.childElementCount) chain.append(label(sim(world) ? 'Local simulation' : 'Player report'));
    const foot = row(btn('detail', 'Details', 'more', () => {
      const lines = [text(op.goal), label(name(world) + (e ? ' · ' + date(e.at) : '')), text(e?.note || (e ? action(e) : name(world)))];
      if (!preview && store.feed.some(v => (v.toPlanetId || v.planetId) === world))
        lines.push(btn('activity', 'Recent activity', 'hot', () => this.signals(world)));
      if (brief?.sight) lines.push(text('Observed on ' + date(brief.sight.at) + ' · block ' + brief.sight.height),
        btn('ready', 'Review as commander', 'ship', () => goTo('/watch/report/captain' + e!.brief)));
      if (!sim(world)) lines.push(text('Routes trace dispatches. Recheck live conditions before acting.'),
        btn('scout', 'Scout in Guild Watch', 'eye', () => goTo('/watch/scout/' + world)));
      if (canAdd && e) lines.push(btn('independent', 'Write without replying', 'record', () => compose(this)));
      this.modal(op.title, ...lines);
    }));
    this.panel.dataset.role = e?.role || 'pilot';
    this.panel.replaceChildren(info, h('div', { class: 'wt-under' }, chain, foot), tools);
    this.panel.scrollTop = 0;
    this.markActivity();
  }

  modal(title: string, ...body: HTMLElement[]) {
    if (this.playing) this.seek(this.index);
    this.close();
    this.notice?.abort();
    this.savedFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    const back = h('div', { class: 'wt-shade', onclick: (e: MouseEvent) => { if (e.target === back) this.close(); } });
    const dialog = h('section', { class: 'wt-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': title,
      'data-pad-scroll': '', tabindex: -1 }, h('div', { class: 'wt-bar' }, h('h2', null, title),
      btn('close', 'Close', 'back', () => this.close())), ...body);
    back.append(dialog);
    this.page = dialog;
    this.main.inert = true;
    this.root.append(back);
    dialog.focus({ preventScroll: true });
    return dialog;
  }
  private close() {
    if (!this.page) return;
    this.page.dispatchEvent(new Event('wt-close'));
    this.page.parentElement?.remove();
    this.page = undefined;
    this.main.inert = false;
    this.savedFocus?.focus({ preventScroll: true });
    this.savedFocus = undefined;
  }

  private key = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || e.isComposing ||
        document.querySelector('.modal-back,.hub-menu,.palette-back,.more-menu,.guide-card')) return;
    if (this.page) {
      if (!e.isTrusted && e.target instanceof HTMLSelectElement && ['ArrowLeft','ArrowRight'].includes(e.key)) {
        const t = e.target;
        t.selectedIndex = Math.max(0, Math.min(t.options.length - 1, t.selectedIndex + (e.key === 'ArrowLeft' ? -1 : 1)));
        t.dispatchEvent(new Event('input'));
        t.dispatchEvent(new Event('change'));
        e.preventDefault();
      }
      if (e.key === 'Escape') { this.close(); e.preventDefault(); }
      if (e.key === 'Tab') {
        const stops = [...this.page.querySelectorAll<HTMLElement>('input,button,select,textarea')].filter(el => el.offsetWidth && !el.matches(':disabled'));
        const at = stops.indexOf(document.activeElement as HTMLElement);
        if (at < 0 || e.shiftKey && at === 0 || !e.shiftKey && at === stops.length - 1) {
          e.preventDefault();
          stops[e.shiftKey ? stops.length - 1 : 0]?.focus();
        }
      }
      return;
    }
    if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('input,select,textarea,.cp-dock,.topbar'))) return;
    if (e.key === 'ArrowLeft') this.seek(Math.max(0, this.index - 1));
    else if (e.key === 'ArrowRight') this.seek(this.index + 1);
    else if (e.key === 'Escape' && this.playing) this.seek(this.index);
    else return;
    e.preventDefault();
  };

  resize() { this.chart?.resize(); }
  update(dt: number) {
    if (this.playing && !document.hidden && (this.elapsed += dt) > 3 + (this.entry?.note.length || 0) * .032) this.seek(this.index + 1, true);
    this.chart?.update(dt, this.engine.reduceMotion);
  }
  exit() {
    clearTimeout(this.inboxTimer);
    this.inboxTimer = 0;
    this.notice?.abort();
    dismissConfirms();
    this.close();
    for (const fn of this.off.splice(0)) fn();
    window.removeEventListener('keydown', this.key);
    window.removeEventListener('storage', this.sync);
    document.removeEventListener('visibilitychange', this.sync);
    this.chart?.dispose();
    this.chart = undefined;
    this.playing = false;
    this.root.remove();
  }
}
