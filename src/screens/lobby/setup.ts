/* The lift below the Concourse. Only Launch signs anything. The guild creates the player,
 * and enlist.ts handles the separate request for a first planet even if you leave the lift. */
import { h, portrait } from '../../core/dom';
import { audio } from '../../core/audio';
import { wallet } from '../../wallet/wallet';
import { insecurePage } from '../../wallet/secure';
import { openVault, randomName } from '../../ui/vault';
import { icon } from '../../ui/icons';
import { enlist, enlisting, retryEnlist, type Enlistment } from '../../game/enlist';
import { NAME_RULE, validCommanderName } from '../../game/commanderName';
import { displayName, guildName, orderProblem } from '../../game/helionNames';
import { guilds, guildsNow, type GuildEntry } from '../../guild/directory';
import { canReach, reachableNow } from '../../guild/transport';
import { store } from '../../chain/store';
import { AURA_COLOR, HOVERS, familyLabel, droidSpec, pfpAttrs, rollAttrs, type PfpAttrs } from '../../data/droidParts';
import { partRows } from './menus';

export type SetupStep = 'droid' | 'name' | 'guild' | 'review' | 'arrival' | 'locked';

export function watchGalaxy(navigate: (path: string) => void) {
  try { sessionStorage.setItem('structs.watch', '1'); } catch { /* Watch is also on the title */ }
  navigate('/galaxy');
}

export interface SetupHooks {
  preview(a: PfpAttrs): void;
  lift(ready: boolean): void;
  rise(destination?: '/command'|'/live'): void;
  navigate(path: string): void;
}

const DRAFT = 'structs.lobby.draft';
interface Draft { attrs: PfpAttrs; name: string; guildId?: string }
function readDraft(): Draft {
  try {
    const d = JSON.parse(sessionStorage.getItem(DRAFT) || 'null');
    if (d?.attrs && typeof d.name === 'string') return { attrs: pfpAttrs(d.attrs), name: d.name, guildId: d.guildId };
  } catch { /* storage is optional */ }
  return { attrs: rollAttrs(), name: '' };
}
function saveDraft(d: Draft) { try { sessionStorage.setItem(DRAFT, JSON.stringify(d)); } catch { /* in memory only */ } }

const STEPS = ['Droid', 'Name', 'Guild', 'Launch'];
const stepNumber: Record<SetupStep, number> = { droid: 0, name: 1, guild: 2, review: 3, arrival: 3, locked: -1 };
const glyph = (name: string, size = 18) => h('span', { class: 'su-icon', html: icon(name, size) });
const hint = (text: string) => h('p', { class: 'su-cap' }, text);
const errorBox = () => h('div', { class: 'su-err', role: 'alert' });
const button = (name: string, label: string, click: () => void) => h('button', { type: 'button', class: 'cw-btn', onclick: click }, glyph(name), label);
const proceed = (text: string, click: () => void) => h('button', { type: 'button', class: 'cw-btn primary', 'data-act': 'next', onclick: click },
  h('span', { class: 'dc-face start' }, 'START'), text, glyph('ship'));
const back = (click: () => void) => h('button', { type: 'button', class: 'cw-btn', 'data-act': 'back', onclick: click }, glyph('back'), 'Back');
const actions = (...buttons: HTMLButtonElement[]) => h('div', { class: 'su-go' }, ...buttons);

// A pending signup may outlive the screen (practice, a lesson, a reload). A commander who
// has already taken the lift should walk straight into the plaza on the next visit.
let boarded: Enlistment | null = null;
function mySignup() {
  const e = enlisting.current;
  if (!e || e === boarded || e.index !== wallet.activeIndex) return null;
  const pid = wallet.active?.playerId;
  if (e.status === 'done' && (!pid || e.playerId !== pid)) return null;
  if (pid && (e.status === 'failed' || (e.playerId && e.playerId !== pid))) return null;
  return e;
}

export class Setup {
  readonly el = h('div', { class: 'su' });
  readonly stage = h('div', { class: 'su-stage' });
  private step: SetupStep = 'droid';
  private draft = readDraft();
  private history: PfpAttrs[] = [];
  private pick?: GuildEntry;
  private stop: (() => void)[] = [];
  private stopStep?: () => void;
  private launching = false;

  constructor(private hooks: SetupHooks) {}

  /** Only a completed signup owns a portrait. Restoring or switching accounts must never
   * publish the random droid on the lift. */
  board(): PfpAttrs | null {
    const e = mySignup();
    if (!e?.playerId || e.playerId !== wallet.active?.playerId || e.status !== 'done') return null;
    boarded = e;
    try { sessionStorage.removeItem(DRAFT); } catch { /* optional */ }
    return e.pfp ? pfpAttrs(e.pfp) : null;
  }

  static stepFor(): SetupStep | null {
    if ((wallet.state === 'locked' && !wallet.deviceSealed) || wallet.active?.role === 'key') return 'locked';
    if (mySignup()) return 'arrival';
    return wallet.active?.playerId ? null : 'droid';
  }

  start(step: SetupStep) {
    this.step = step;
    const sync = () => {
      const next = Setup.stepFor();
      if (next === 'arrival' && (this.step === 'arrival' || enlisting.current?.status !== 'failed')) {
        const e = mySignup()!;
        if (this.step !== 'arrival' || e.name !== this.draft.name || e.guildId !== this.draft.guildId) {
          this.draft = { name: e.name, guildId: e.guildId, attrs: e.pfp ? pfpAttrs(e.pfp) : this.draft.attrs };
          this.hooks.preview(this.draft.attrs);
        }
        this.step = 'arrival';
        this.paint();
        if (this.el.isConnected) enlisting.presented(e);
      } else if (next && (this.step === 'arrival' || this.step === 'locked' || next === 'locked')) this.go(next);
    };
    this.stop.push(enlisting.onChange(sync), wallet.onChange(sync));
    // The pad sends synthetic key presses. A real space in a name field or on a
    // focused button retains its native meaning. Never advance on a held key.
    const key = (e: KeyboardEvent) => {
      if (this.launching || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || !this.el.isConnected || document.querySelector('.modal-back')) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('.topbar, .hub-menu, .more-menu, .tabbar')) return;
      const act = (a: string) => {
        const b = this.el.querySelector<HTMLButtonElement>(`[data-act="${a}"]:not([disabled])`);
        if (!b) return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat) b.click();
      };
      if (e.key === 'Escape') return act('back');
      if (e.repeat && e.key === 'Enter' && t?.closest?.('.su')) { e.preventDefault(); return; }
      if (e.key === ' ' && (!e.isTrusted || !t?.matches?.('button, a, input, textarea'))) {
        if (this.step === 'review') {
          e.preventDefault();
          this.el.querySelector<HTMLButtonElement>('[data-act="launch"]')?.focus();
        } else act(this.el.querySelector('[data-act="bridge"]')?'bridge':'next');
        return;
      }
      if (t?.matches?.('input, textarea') && e.isTrusted) return;
      if (e.key === 'g' || e.key === 'x' || e.key === 'X') act('roll');
    };
    window.addEventListener('keydown', key);
    this.stop.push(() => window.removeEventListener('keydown', key));
    const job = step === 'arrival' && mySignup();
    if (job) this.draft = { name: job.name, guildId: job.guildId, attrs: job.pfp ? pfpAttrs(job.pfp) : this.draft.attrs };
    if (!this.draft.name) { this.draft.name = randomName(); saveDraft(this.draft); }
    this.hooks.preview(this.draft.attrs);
    this.paint();
  }

  dispose() { this.stopStep?.(); for (const f of this.stop.splice(0)) f(); this.el.replaceChildren(); }

  private go(step: SetupStep) {
    this.step = step;
    audio.play('select', 0.6);
    this.paint();
  }

  private paint() {
    this.stopStep?.(); this.stopStep = undefined;
    const step = this.step;
    const at = stepNumber[step];
    const focus = document.activeElement;
    const focusHere = !document.querySelector('.modal-back') && (focus === document.body || this.el.contains(focus));
    const keep = this.el.classList.contains('su-arrival') && step === 'arrival' && this.el.contains(focus)
      ? (focus as HTMLElement)?.dataset.act : undefined;
    this.el.className = `su su-${step}`;
    this.hooks.lift(step !== 'arrival' || !!wallet.active?.playerId);
    const rail = h('ol', { class: 'su-rail', 'aria-label': 'Setup steps' }, ...STEPS.map((label, i) =>
      h('li', { class: `su-pill${i === at ? ' on' : i < at ? ' done' : ''}`, 'aria-current': i === at ? 'step' : null },
        i < at ? glyph('check', 14) : h('b', null, `0${i + 1}`), label)));
    const [title, body, controls] = this[step]();
    const panel = h('section', { class: 'su-panel', 'aria-labelledby': 'su-title' },
      at < 0 ? null : rail,
      h('div', { class: 'su-head' }, portrait(this.draft.attrs, 'su-pfp'), h('div', null,
        h('span', { class: 'su-over' }, step === 'locked' ? 'Vault' : 'Enlistment'), h('h1', { id: 'su-title', 'aria-live': 'polite' }, title))),
      body, controls);
    this.stage.replaceChildren(h('div', { class: 'su-feature' }),
      h('span', { class: 'su-gesture' }, glyph('refresh', 15), 'Drag to rotate', h('i'), 'Tap to emote'));
    this.el.replaceChildren(this.stage, h('div', { class: 'su-console' }, panel, this.side()));
    this.paintCard();
    requestAnimationFrame(() => {
      if (!panel.isConnected || !focusHere || document.querySelector('.modal-back')) return;
      const target = (keep && panel.querySelector<HTMLElement>(`[data-act="${keep}"]:not(:disabled)`)) || panel.querySelector<HTMLElement>('[data-first]');
      if (target?.matches('input') && matchMedia('(pointer: coarse)').matches) return;
      target?.focus({ preventScroll: true });
      if (target instanceof HTMLInputElement) target.select();
    });
  }

  private side() {
    const fresh = wallet.state === 'empty';
    return h('div', { class: 'su-side' },
      button(fresh ? 'key' : 'lock', fresh ? 'Restore' : 'Vault', () => openVault('restore')),
      this.step === 'arrival' && enlisting.running ? null : button('target', 'Practice', () => this.hooks.navigate('/sim')),
      button('explore', 'Watch', () => watchGalaxy(this.hooks.navigate)));
  }

  private paintCard() {
    const s = droidSpec(this.draft.attrs);
    this.el.style.setProperty('--aura', AURA_COLOR[s.aura]);
    this.stage.querySelector('.su-feature')?.replaceChildren(
      h('span', { class: 'su-design' }, familyLabel(s.head), ' ', familyLabel(s.body)),
      h('span', { class: 'su-spec' }, h('i'), familyLabel(s.aura), ' glow · ', HOVERS(s.gait)?'Hover':'Walker'));
  }

  private droid() {
    const undo = button('back', '', () => {
      const last = this.history.pop();
      if (last) { rows.set(last); apply(last); audio.play('tick'); }
    });
    undo.setAttribute('aria-label', 'Undo part change');
    undo.title = 'Undo part change';
    undo.disabled = !this.history.length;
    const apply = (a: PfpAttrs) => {
      this.draft.attrs = a;
      saveDraft(this.draft);
      this.hooks.preview(a);
      this.el.querySelector('.su-pfp')?.replaceWith(portrait(a, 'su-pfp'));
      this.paintCard();
      undo.disabled = !this.history.length;
    };
    const rows = partRows(this.draft.attrs, (a) => {
      this.history.push(this.draft.attrs);
      if (this.history.length > 40) this.history.shift();
      apply(a);
    });
    const parts = [...rows.el.querySelectorAll<HTMLElement>('.pr-row')];
    rows.el.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const row = (e.target as HTMLElement).closest<HTMLElement>('.pr-row');
      if (!row) return;
      const to = parts[parts.indexOf(row) + (e.key === 'ArrowDown' ? 1 : -1)];
      if (to) { e.preventDefault(); to.querySelector<HTMLButtonElement>('.pr-step')?.focus(); }
    });
    rows.el.querySelector('.pr-step')?.setAttribute('data-first', '');
    const roll = rows.el.querySelector<HTMLButtonElement>('.pr-roll')!;
    roll.prepend(glyph('dice'));
    return ['Build your droid', h('div', { class: 'su-body su-parts' }, rows.el),
      actions(roll, undo, proceed('Choose name', () => this.go('name')))] as const;
  }

  private name() {
    const input = h('input', { id: 'su-name', class: 'su-input', maxlength: 20, spellcheck: false, autocomplete: 'off', autocapitalize: 'none', value: this.draft.name, placeholder: 'Commander name', 'data-first': '', 'aria-describedby': 'su-rules' });
    const err = errorBox();
    const count = h('span', { class: 'su-count' });
    const submit = () => {
      const nm = input.value.trim();
      if (!validCommanderName(nm)) { err.textContent = NAME_RULE; input.setAttribute('aria-invalid', 'true'); audio.play('deny'); return; }
      this.draft.name = nm; saveDraft(this.draft);
      this.go('guild');
    };
    const type = () => {
      count.textContent = `${[...input.value].length} / 20`;
      err.textContent = ''; input.removeAttribute('aria-invalid');
      this.draft.name = input.value; saveDraft(this.draft);
    };
    type();
    input.addEventListener('input', type);
    // Many phone keyboards shrink the visual viewport only. Keep the name and
    // submit button inside the area the player can still see.
    const viewport = window.visualViewport;
    if (viewport) {
      const fit = () => {
        const open = input === document.activeElement && viewport.height < innerHeight * .82 && viewport.scale === 1;
        this.el.classList.toggle('su-typing', open);
        if (open) {
          this.el.style.setProperty('--keyboard-top', `${viewport.offsetTop}px`);
          this.el.style.setProperty('--keyboard-height', `${viewport.height}px`);
        }
      };
      input.addEventListener('focus', fit);
      viewport.addEventListener('resize', fit);
      viewport.addEventListener('scroll', fit);
      this.stopStep = () => { viewport.removeEventListener('resize', fit); viewport.removeEventListener('scroll', fit); };
    }
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (!e.repeat) submit(); } });
    const roll = button('dice', 'Random', () => { input.value = randomName(); type(); audio.play('tick'); });
    roll.dataset.act = 'roll';
    return ['Pick a name', h('div', { class: 'su-body' },
      h('label', { class: 'su-label', for: 'su-name' }, 'Commander name', count),
      h('div', { class: 'su-namerow' }, input, roll),
      h('p', { id: 'su-rules', class: 'su-cap' }, 'Your name is public. ', NAME_RULE),
      h('strong', { class: 'su-warning' }, 'Never use your real name.'), err),
      actions(back(() => this.go('droid')), proceed('Find a guild', submit))] as const;
  }

  private guild() {
    const list = h('div', { class: 'su-guilds', role: 'radiogroup', 'aria-label': 'Guild' });
    const status = h('div', { class: 'su-status', role: 'status' });
    const err = errorBox();
    const insecure = insecurePage();
    if (insecure) err.textContent = insecure;
    const review = proceed('Review', () => { if (this.pick) this.go('review'); });
    review.disabled = true;
    let usable: GuildEntry[] = [];
    let waiting = 0;
    let choosing = !!this.draft.guildId;
    const paint = () => {
      if (!list.isConnected) return;
      usable.sort((a, b) => store.members(b.id) - store.members(a.id));
      this.pick = (choosing && usable.find((g) => g.id === this.draft.guildId)) || usable[0];
      const pick = this.pick;
      review.disabled = !pick || !!insecure;
      if (!pick && waiting) return;
      if (!pick) { unavailable('No guild is open for signup here right now. You can still practice or watch.'); return; }
      status.replaceChildren();
      const focused = list.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.id : null;
      list.replaceChildren(...usable.map((g) => {
        const members = store.members(g.id);
        const opt = h('button', {
          type: 'button', role: 'radio', 'aria-checked': String(g === pick), class: 'su-guild', 'data-id': g.id,
          title: g.meta?.description || guildName(g), tabindex: g === pick ? 0 : -1,
          onclick: () => {
            this.draft.guildId = g.id;
            choosing = true; saveDraft(this.draft); audio.play('select');
            paint();
          },
        }, h('span', { class: 'su-crest', style: { color: '#' + store.guildColor(g.id).toString(16).padStart(6, '0') } }, glyph('flag', 22)),
        h('span', { class: 'su-guild-copy' },
          h('strong', null, guildName(g)),
          h('span', { class: 'su-data' }, [g.meta?.tag, store.coreLoaded && `${members.toLocaleString()} member${members === 1 ? '' : 's'}`,
            g.services?.matrix && 'Chat'].filter(Boolean).join(' · ')),
          g.meta?.description ? h('span', { class: 'su-summary' }, g.meta.description) : null),
        h('span', { class: 'su-check' }, glyph('check', 15)));
        return opt;
      }));
      if (focused || (document.activeElement === document.body && !document.querySelector('.modal-back'))) {
        const all = [...list.querySelectorAll('button')];
        const target = (choosing && all.find((b) => b.dataset.id === focused)) || all[usable.indexOf(pick)];
        target?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: 'nearest' });
      }
    };
    list.addEventListener('keydown', (e) => {
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) || !this.pick) return;
      const d = ['ArrowUp', 'ArrowLeft'].includes(e.key) ? -1 : 1;
      const i = usable.indexOf(this.pick) + d;
      if (i < 0 || i >= usable.length) return; // let the pad move on to the footer
      e.preventDefault();
      list.querySelectorAll('button')[i]?.click();
      list.querySelectorAll('button')[i]?.focus();
    });
    const unavailable = (reason: string) => {
      const retry = button('refresh', 'Try again', () => void load(true));
      status.replaceChildren(hint(reason), retry);
      if (document.activeElement === document.body && !document.querySelector('.modal-back')) retry.focus({ preventScroll: true });
    };
    const load = async (fresh = false) => {
      status.replaceChildren(glyph('news'), 'Finding guilds…');
      try {
        const entries = (await guilds({ fresh })).filter((g) => g.services?.guild_api);
        if (!list.isConnected) return;
        waiting = entries.length;
        if (!waiting) { paint(); return; }
        // Show confirmed options as they answer. One slow API cannot hold up all the others.
        for (const g of entries) void canReach(g.id).then((ok) => {
          if (!list.isConnected) return;
          if (ok) usable.push(g);
          if (!--waiting || ok) paint();
        });
      } catch { if (list.isConnected) unavailable('Can’t reach the guild directory. Check your connection.'); }
    };
    if (!store.coreLoaded) this.stopStep = store.onCore(() => { if (usable.length) paint(); });
    void load();
    return ['Choose a guild', h('div', { class: 'su-body' }, hint('Your guild is your team. It brings your commander into the game.'), list, status, err),
      actions(back(() => this.go('name')), review)] as const;
  }

  private review() {
    const g = this.pick!;
    const err = errorBox();
    const index = wallet.activeIndex;
    const address = wallet.active?.address;
    const cancel = back(() => this.go('guild'));
    cancel.dataset.first = '';
    // A fresh, explicit button press is needed here. Holding Start or Enter through
    // the preceding steps must not sign a request.
    const launch = button('join', 'Join & launch', () => void submit());
    launch.classList.add('primary');
    launch.dataset.act = 'launch';
    const submit = async () => {
      if (this.launching || !launch.isConnected || launch.disabled) return;
      const known = guildsNow()?.find((x) => x.id === g.id);
      const changed = wallet.activeIndex !== index || wallet.active?.address !== address || !!wallet.active?.playerId;
      if (changed || wallet.active?.role === 'key' || !validCommanderName(this.draft.name) || insecurePage() || reachableNow(g.id) !== true ||
          known?.services?.guild_api !== g.services?.guild_api || !known || guildName(known) !== guildName(g)) {
        err.textContent = 'Your account or guild changed. Go back and review your choices.';
        launch.disabled = true;
        return;
      }
      this.launching = true;
      cancel.disabled = launch.disabled = true;
      launch.textContent = 'Launching…';
      this.draft.guildId = g.id;
      saveDraft(this.draft);
      try {
        await enlist(this.draft.name, g.id, guildName(g), index, this.draft.attrs);
        if (!this.el.isConnected) return;
        audio.play('confirm');
        if (this.step !== 'arrival') this.go('arrival');
      } catch (e) {
        err.textContent = orderProblem(e,'Couldn’t save this commander. Check browser storage and try again.');
        cancel.disabled = launch.disabled = false;
        launch.textContent = 'Join & launch';
        audio.play('deny');
        if (launch.isConnected && /unlock/i.test(err.textContent)) openVault();
      } finally { this.launching = false; }
    };
    const item = (ico: string, title: string, text: string) => h('div', { class: 'su-line' }, glyph(ico), title, h('strong', null, text));
    return ['Ready to launch?', h('div', { class: 'su-body' },
      h('div', { class: 'su-ticket' }, item('robot', 'Commander', this.draft.name), item('team', 'Guild', guildName(g)), item('alpha', 'Alpha sent', '0 g')),
      hint('Join & launch signs a guild request with your public name and portrait. We’ll look for your first planet.'),
      h('strong', { class: 'su-warning' }, address ? 'This uses your active vault account.' : 'Your key stays in this browser. Save your recovery phrase after launch.'), err),
      actions(cancel, launch)] as const;
  }

  private arrival() {
    const e = mySignup();
    const landed = !!e?.playerId && e.playerId === wallet.active?.playerId && e.status === 'done';
    const failed = e?.status === 'failed';
    const seen = e?.steps ?? [];
    const steps = ['Checking the game', 'Asking your guild to let you in', 'Your guild is creating your commander'];
    const progress = Math.max(0, ...steps.map((s, i) => seen.includes(s) ? i : 0), wallet.active?.playerId ? 3 : 0);
    const labels = ['Check account', 'Hail the guild', 'Join the crew', 'Locate home'];
    const manifest = h('div', { class: 'su-manifest' }, h('strong', null, e?.name || this.draft.name), h('span', null, displayName(e?.guildName,this.pick?guildName(this.pick):'')));
    if (landed) {
      const enter = button('base','Go to base',()=>{ if (e===mySignup()) this.hooks.rise('/command'); });
      enter.dataset.act='next';
      const backup = button('key', 'Save recovery phrase', () => openVault());
      const bridge=proceed('Take command',()=>{ if (e===mySignup()) this.hooks.rise('/live'); });
      bridge.dataset.act='bridge';
      bridge.dataset.first='';
      return ['Welcome aboard', h('div', { class: 'su-body' }, manifest,
        hint('Spearpoint is yours. After landing, choose Build and pick an open pad. Choose Build Lasersword to start your mine.'),enter,
        wallet.backedUp ? null : h('div', { class: 'su-backup' }, hint('Save your recovery phrase before you switch devices or clear browser data.'), backup)),
        actions(button('team', 'Concourse', () => this.hooks.rise()), bridge)] as const;
    }
    const items = labels.map((label, i) => {
      const done = i < progress;
      const now = !failed && i === progress;
      return h('li', { class: `su-step${done ? ' done' : now ? ' now' : ''}` }, h('span', { class: 'su-dot' }, done ? glyph('check', 14) : null), label);
    });
    const elsewhere = seen.some((s) => s.startsWith('Another tab'));
    const error = errorBox();
    if (failed) error.textContent = e?.error || 'Your guild did not answer.';
    const retry = button('refresh', 'Retry', () => { if (e === mySignup()) { retry.disabled = true; retryEnlist(); } });
    retry.classList.add('primary');
    const practice = button('target', 'Practice', () => this.hooks.navigate('/sim'));
    practice.dataset.act = 'practice';
    const lesson = button('academy', 'First lesson', () => this.hooks.navigate('/academy'));
    lesson.dataset.act = 'lesson';
    const another = button('team', 'Another guild', () => this.go(validCommanderName(this.draft.name) ? 'guild' : 'name'));
    (failed ? another : lesson).dataset.first = '';
    return [failed ? 'Launch stalled' : 'Joining the fleet', h('div', { class: 'su-body', role: 'status' },
      manifest, elsewhere ? hint('Another tab is finishing your signup.') : h('ol', { class: 'su-steps' }, ...items),
      failed ? error : hint('Waiting for the guild. You can practice while you wait and return here to take command.')),
      failed ? actions(another, retry) : actions(lesson, practice)] as const;
  }

  private locked() {
    const open = proceed('Open vault', () => openVault());
    open.dataset.first = '';
    if (wallet.active?.role === 'key' && wallet.unlocked) {
      return ['Field key active', h('div', { class: 'su-body' }, hint('Open the vault and choose your commander to enter the lobby.')), actions(open)] as const;
    }
    return ['Welcome back', h('div', { class: 'su-body' }, hint('Unlock your vault to return to your commander.')), actions(open)] as const;
  }
}
