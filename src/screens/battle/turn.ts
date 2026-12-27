import * as THREE from 'three';
import '../../styles/turn.css';
import { h, ui, copyText, toast, dismissConfirms } from '../../core/dom';
import { goTo, routeUrl } from '../../core/nav';
import { audio } from '../../core/audio';
import type { Engine, Screen } from '../../core/engine';
import { icon } from '../../ui/icons';
import { TURNING_CASES, openTurn, playTurn, type Turn, type Exchange, type Choice } from '../../sim/turning';
import { encodeReplay } from '../../sim/fleets';
import { turnPath } from '../../game/turnLinks';
import { answerPath, readInvite, type TurnInvite } from '../../game/warTurn';
import { TurnStage } from './turnStage';

type Film = 'ours' | 'original' | 'peer';

const glyph = (k: string, size = 18) => h('i', { html: icon(k, size) });
const button = (k: string, text: string, image: string, action: () => void) =>
  h('button', { type: 'button', class: 'tp-btn tp-' + k, 'data-tp': k, onclick: action, 'aria-label': text },
    glyph(image), h('span', null, text));

const wins = new Set<string>();
const key = 'xyz.turning.drills.1';
function loadMarks() {
  try {
    const ids = (localStorage.getItem(key) || '').split(',');
    for (const c of TURNING_CASES) if (ids.includes(c.id)) wins.add(c.id);
  } catch { /* Only this tab can keep the marks. */ }
}
function earned(id: string) {
  if (!TURNING_CASES.some(c => c.id === id)) return;
  loadMarks();
  wins.add(id);
  try { localStorage.setItem(key, [...wins].join(',')); } catch { /* In memory. */ }
}

function reason(t: Turn, x: Exchange) {
  if (t.code === 'intercept') return x.success
    ? 'Your Starfighter blocked 2 damage. Both ships fired back and destroyed the attacker.'
    : 'The attacker survived to fire. A guard in the same layer can intercept the shot.';
  if (t.code === 'riptide') return x.success
    ? 'The flagship reached Water before the SAM Launcher fired. Its missiles could no longer reach you.'
    : 'The launcher covers Air and Space. A guard on Land cannot block a shot in Air.';
  if (t.code === 'crossfire') return x.success
    ? 'Your Cruiser hit the flagship in Air before it could climb to Space.'
    : 'The flagship escaped to Space. Your Cruiser had a shot while it was in Air.';
  return x.reason;
}

/** Turning Point owns no wallet, order queue, battle rewards or live subscriptions.
 * The only write outside the browser is an explicitly reviewed guild message. */
export class TurnScreen implements Screen {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(34, 1, .1, 2000);
  readonly bloom = { strength: .7, radius: .46, threshold: .72 };
  private root!: HTMLElement;
  private dock!: HTMLElement;
  private status!: HTMLElement;
  private stage?: TurnStage;
  private t!: Turn;
  private index = -1;
  private picked = -1;
  private attempt?: Exchange;
  private invite?: TurnInvite;
  private peer?: { label: string; result: Exchange };
  private playing: Film | null = null;
  private showing: Film = 'ours';
  private slow = false;
  private sharing = false;
  private busy = false;
  private paused = false;
  private timer = 0;
  private get choice(): Choice | undefined { return this.t.choices[this.picked]; }
  private get comparison() {
    return this.peer ?? { label: this.t.originalLabel, result: this.t.original };
  }

  private orderLabel(choice: Choice) {
    // Two weapons in a generated drill can share the same target.
    return this.t.choices.some(c => c !== choice && c.label === choice.label)
      ? choice.label + ' · ' + choice.detail : choice.label;
  }

  constructor(private engine: Engine) {}

  async enter({ code, invite }: Record<string, string>) {
    loadMarks();
    this.root = h('div', { class: 'screen turning' });
    ui().append(this.root);
    const t = openTurn(code);
    const crew = invite?.startsWith('#crew=') ? readInvite(invite) : null;
    this.invite = crew ?? undefined;
    this.peer = undefined;
    if (!t || (invite && crew?.code !== code) || (crew?.choice !== undefined && !t.choices[crew.choice])) {
      this.root.append(h('div', { class: 'tp-error' }, glyph('alert', 36), h('h2', null, 'Challenge unavailable'),
        h('p', null, 'This link is incomplete or uses a different set of rules.'),
        button('restart', 'Play Last Light', 'play', () => goTo('/turn'))));
      return;
    }
    this.t = t;
    this.index = TURNING_CASES.findIndex(c => c.id === code);
    this.picked = -1;
    this.playing = null;
    this.attempt = undefined;
    this.sharing = this.busy = this.paused = this.slow = false;
    this.root.dataset.case = this.index < 0 ? 'custom' : t.code;
    const layer = h('div', { class: 'tags-layer' }), field = h('div', { class: 'tp-field' });
    const exit = crew?.op ? '/war/' + crew.op + (crew.entry ? '/' + crew.entry : '') : this.index === -1 ? '/sim' : '/command';
    const tools = h('div', { class: 'tp-tools' },
      button('share', 'Challenge guild', 'send', () => this.share()),
      button('exit', crew?.op ? 'War Table' : 'Exit', 'back', () => goTo(exit)));
    const nav = crew ? h('div', { class: 'tp-crew' }, glyph('team'),
      h('bdi', { title: crew.author }, crew.author || 'War Table'), h('span', { class: 'tp-seal' }))
      : h('nav', { class: 'tp-chapters', 'aria-label': 'Fleet challenges' },
        ...TURNING_CASES.map((c, i) => h('a', { href: turnPath(c.id), 'data-id': c.id, title: c.title,
          'aria-label': c.title, 'aria-current': i === this.index ? 'page' : null },
          h('b', null, '0' + (i + 1)), h('span', null, c.title))));
    const title = h('div', { class: 'tp-title' },
      h('div', { class: 'tp-kicker' }, glyph('battle'), 'Turning Point'),
      h('h1', null, t.title));
    this.status = h('div', { class: 'tp-status', role: 'status' });
    this.dock = h('section', { class: 'tp-dock', 'aria-label': 'Fleet orders' });
    this.root.append(h('div', { class: 'tp-shade' }), layer,
      h('div', { class: 'tp-layout', 'data-pad-scroll': '' }, h('header', null, title, nav, tools), field, this.status, this.dock));
    this.markChapters();
    this.stage = new TurnStage(this.scene, this.camera, this.engine, t, layer, field);
    // A hull is a shortcut to the matching order. If several weapons can
    // engage it, tapping again cycles them. Execute is always separate.
    field.onclick = e => {
      if (!this.stage || this.busy || this.sharing || this.playing || this.attempt) return;
      const hits = t.choices.map((c, i) => {
        const p = c.target && this.stage!.view.screenOf(c.target);
        return { i, id: c.target, distance: p ? Math.hypot(e.clientX - p.x, e.clientY - p.y) : Infinity };
      }).sort((a, b) => a.distance - b.distance);
      if (hits[0].distance > Math.min(62, Math.max(25, field.clientWidth * .075))) return;
      const matches = hits.filter(h => h.id === hits[0].id);
      this.select(matches[(matches.findIndex(h => h.i === this.picked) + 1) % matches.length].i);
    };
    this.orders();
    this.busy = true;
    await this.stage.reset();
    if (!this.stage || !this.root.isConnected) return;
    this.busy = false;
    if (document.body.classList.contains('pad')) this.dock.querySelector<HTMLElement>('[data-order]')?.focus();
    window.addEventListener('keydown', this.keydown);
    document.addEventListener('visibilitychange', this.visibility);
  }

  private markChapters() {
    this.root.querySelectorAll<HTMLAnchorElement>('.tp-chapters a').forEach(a => {
      const done = wins.has(a.dataset.id!);
      a.classList.toggle('solved', done);
      a.setAttribute('aria-label', a.title + (done ? ' · solved on this device' : ''));
    });
  }

  private flag(mode: string, glyphName = 'pause') {
    this.status.replaceChildren(h('span', null, glyph(glyphName, 14), mode),
      h('span', null, 'Simulation', h('i'), 'Turn ' + (this.t.height - this.t.replay.start)));
  }

  private seal() {
    const seal = this.root.querySelector<HTMLElement>('.tp-seal');
    if (!seal || !this.invite) return;
    if (this.invite.choice === undefined) seal.replaceChildren(glyph('flag', 15), 'Campaign drill');
    else if (!this.peer) seal.replaceChildren(glyph('lock', 15), 'Order sealed');
    else seal.replaceChildren(glyph('eye', 15), this.picked === this.invite.choice ? 'Same order' : 'Orders differ');
  }

  private orders() {
    const t = this.t;
    this.seal();
    this.flag('Give one order');
    const commit = button('commit', 'Execute', 'play', () => {
      if (!this.choice || this.busy || this.playing || this.sharing) return;
      this.attempt = playTurn(t, this.choice.msg);
      void this.play('ours', true);
    });
    commit.disabled = !this.choice;
    const list = h('div', { class: 'tp-list' }, ...t.choices.map((c, i) => {
      const image = !c.msg ? 'pause' : 'operatingStructId' in c.msg ? 'target' : 'defenderStructId' in c.msg ? 'shield' : 'ship';
      return h('button', { class: 'tp-choice', 'data-order': i, 'aria-pressed': String(i === this.picked),
        onclick: () => this.select(i) }, glyph(image, 24), h('span', null, h('b', null, c.label), h('small', null, c.detail)),
        h('kbd', null, String(i + 1)));
    }));
    this.dock.replaceChildren(h('div', { class: 'tp-brief' }, h('h2', null, t.goal), h('p', null, t.intel)),
      h('div', { class: 'tp-actions' }, list, commit));
    this.stage?.preview(this.choice);
  }

  private select(i: number) {
    if (!this.t.choices[i] || this.busy || this.sharing || this.playing || this.attempt) return;
    this.picked = i;
    this.stage?.preview(this.choice);
    audio.play('select');
    this.dock.querySelectorAll<HTMLElement>('[data-order]').forEach((b, k) => b.setAttribute('aria-pressed', String(i === k)));
    this.dock.querySelector<HTMLButtonElement>('.tp-commit')!.disabled = false;
    if (document.body.classList.contains('pad')) this.dock.querySelector<HTMLElement>('.tp-commit')?.focus();
  }

  private async play(source: Film, ready = false) {
    const stage = this.stage;
    if (!stage || this.busy || this.playing || !this.attempt) return;
    this.busy = true;
    this.playing = source;
    this.paused = false;
    this.timer = 0;
    this.flag(source === 'ours' ? 'Your order' : source === 'peer' ? 'Crew order' : 'Original order', 'play');
    const pause = button('pause', 'Pause', 'pause', () => this.pause());
    const rates = button('speed', this.slow ? '½×' : '1×', 'clock', () => {
      this.slow = !this.slow;
      const label = this.slow ? '½×' : '1×';
      rates.querySelector('span')!.textContent = label;
      rates.setAttribute('aria-label', label + ' speed');
      rates.setAttribute('aria-pressed', String(this.slow));
    });
    rates.title = 'Toggle half speed';
    this.dock.replaceChildren(h('div', { class: 'tp-film' },
      h('h2', null, source === 'ours' ? this.orderLabel(this.choice!) : this.comparison.label), pause, rates,
      button('skip', 'Skip', 'play', () => this.finish())));
    this.root.querySelector<HTMLButtonElement>('.tp-share')!.disabled = true;
    if (!ready && !await stage.reset()) return;
    if (stage !== this.stage) return;
    this.busy = false;
    audio.play('confirm');
    stage.play(source === 'ours' ? this.attempt : this.comparison.result);
    pause.focus({ preventScroll: true });
  }

  private visibility = () => {
    if (document.hidden && this.playing && !this.paused) this.pause();
  };

  private pause() {
    if (this.busy || !this.playing) return;
    this.paused = this.stage!.view.paused = !this.paused;
    const label = this.paused ? 'Resume' : 'Pause';
    const b = this.dock.querySelector<HTMLButtonElement>('.tp-pause')!;
    b.replaceChildren(glyph(this.paused ? 'play' : 'pause'), h('span', null, label));
    b.setAttribute('aria-label', label);
  }

  private finish() {
    if (!this.playing || this.busy || !this.attempt) return;
    const ours = this.playing === 'ours', v = this.stage!.view;
    v.paused = this.paused = false;
    this.stage!.settle(ours ? this.attempt : this.comparison.result);
    this.showing = this.playing;
    this.playing = null;
    // Rebuild the crew's call only after the player has seen their own
    // outcome, using the very same frozen exchange and random stream.
    if (!this.peer && this.invite?.choice !== undefined) {
      const choice = this.t.choices[this.invite.choice];
      this.peer = { label: this.orderLabel(choice), result: playTurn(this.t, choice.msg) };
      this.seal();
    }
    if (ours && this.attempt.success) {
      if (!wins.has(this.t.code)) audio.play('ping');
      earned(this.t.code);
      this.markChapters();
    }
    this.root.querySelector<HTMLButtonElement>('.tp-share')!.disabled = false;
    this.results();
    this.dock.querySelector<HTMLElement>(ours ? '.tp-original,.tp-peer' : '.tp-ours')?.focus({ preventScroll: true });
  }

  private results() {
    const t = this.t, ours = this.showing === 'ours', other = this.comparison, x = ours ? this.attempt! : other.result;
    if (ours) this.flag(x.success ? 'Objective complete' : 'Try a different order', x.success ? 'check' : 'replay');
    else this.flag(this.peer ? 'Crew replay' : 'Original replay', 'replay');
    const replay = (source: Film, name: string, order: string, result: Exchange) =>
      h('button', { class: 'tp-choice tp-' + source, 'data-tp': source, 'aria-pressed': String(this.showing === source), onclick: () => void this.play(source) },
        glyph('replay', 23), h('span', null, h('small', null, name + ' · ' + order), h('b', null, result.summary)));
    const next = TURNING_CASES[this.index + 1];
    const forward = this.invite ? null : this.index === -1
      ? button('full', 'Full replay', 'play', () => goTo('/sim#replay=' + encodeReplay(t.replay)))
      : next ? button('next', next.title, 'play', () => goTo(turnPath(next.id)))
        : button('fly', 'Fly a fleet', 'battle', () => goTo('/sim'));
    const reply = button('reply', 'Send my order', 'send', () =>
      goTo(answerPath({ code: t.code, op: this.invite?.op, entry: this.invite?.entry, choice: this.picked })));
    reply.title = 'Review your order at the War Table';
    this.dock.replaceChildren(h('div', { class: 'tp-brief' }, h('h2', null, x.success ? 'Mission secured' : 'Mission missed'),
      h('p', null, reason(t, x))),
      h('div', { class: 'tp-actions' }, h('div', { class: 'tp-list' },
        replay('ours', 'Your call', this.orderLabel(this.choice!), this.attempt!),
        replay(this.peer ? 'peer' : 'original', this.peer ? 'Crew call' : 'Original', other.label, other.result)),
        h('div', { class: 'tp-continue' }, button('retry', 'Retry', 'refresh', () => void this.reset()), reply, forward)));
  }

  private async reset() {
    if (this.busy || this.playing) return;
    this.busy = true;
    this.attempt = undefined;
    this.peer = undefined;
    this.picked = -1;
    this.orders();
    if (!await this.stage!.reset()) return;
    this.busy = false;
    this.dock.querySelector<HTMLElement>('[data-order]')?.focus({ preventScroll: true });
  }

  private share() {
    if (this.playing || this.busy) return;
    this.sharing = !this.sharing;
    if (!this.sharing) {
      if (this.attempt) this.results(); else this.orders();
      this.root.querySelector<HTMLElement>('.tp-share')?.focus();
      return;
    }
    const url = routeUrl(turnPath(this.t.code));
    const text = this.index < 0 ? 'The link includes both fleets, the seed and the original orders. Your choice stays private.' :
      'Only the exercise travels. Your crew gets the same decision with the ending hidden.';
    this.flag('Share challenge', 'send');
    const copy = button('copy', 'Copy link', 'copy', () => copyText(url, 'Challenge link copied'));
    const title = 'Turning Point · ' + this.t.title;
    const post = button('post', 'Post to guild', 'team', async () => {
      if (post.disabled) return;
      post.disabled = true;
      try {
        const { sendChallenge } = await import('./turnPost');
        const sent = await sendChallenge(title, url, text, () => post.isConnected && !document.hidden);
        if (sent) post.replaceChildren(glyph('check'), 'Posted');
        else post.disabled = false;
      } catch {
        toast('Post unconfirmed. Check guild chat before trying again.', 'warn', 5000);
        post.disabled = false;
      }
    });
    const table = button('table', 'War Table', 'flag', () => goTo(answerPath({ code: this.t.code })));
    table.title = 'Add the challenge without your order';
    this.dock.replaceChildren(h('div', { class: 'tp-brief' }, h('h2', null, this.t.title), h('p', null, text)),
      h('div', { class: 'tp-continue tp-share-options' }, copy, table, post, button('back', 'Back', 'back', () => this.share())));
    copy.focus({ preventScroll: true });
  }

  private keydown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.repeat ||
        document.querySelector('.modal-back, .hub-menu, .palette-back, .more-menu') ||
        (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('input,textarea,select,.topbar,.cp-dock')))) return;
    if (e.key.startsWith('Arrow') && document.activeElement === document.body && !this.playing && !this.sharing && !this.attempt) {
      this.dock.querySelector<HTMLElement>('[data-order]')?.focus();
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      if (this.sharing) this.share();
      else if (this.playing) this.finish();
      else if (this.attempt) void this.reset();
      else if (this.picked >= 0) {
        const picked = this.picked;
        this.picked = -1;
        this.orders();
        this.dock.querySelector<HTMLElement>('[data-order="' + picked + '"]')?.focus();
      }
      else return;
    } else if (this.playing && e.key === ' ') this.pause();
    else if (!this.sharing && !this.playing && !this.attempt && /^[1-3]$/.test(e.key)) {
      this.select(+e.key - 1);
      if (this.choice) this.dock.querySelector<HTMLElement>('.tp-commit')?.focus();
    } else return;
    e.preventDefault();
  };

  update(dt: number) {
    if (!this.stage) return;
    const step = dt * (this.slow && this.playing ? .5 : 1);
    this.stage.update(step);
    if (this.playing && !this.busy && !this.paused) {
      this.timer += step;
      if (!this.stage.view.busy && this.timer > .85) this.finish();
    }
  }
  resize() { this.stage?.resize(); }
  exit() {
    window.removeEventListener('keydown', this.keydown);
    document.removeEventListener('visibilitychange', this.visibility);
    if (this.sharing) dismissConfirms();
    this.stage?.dispose();
    this.stage = undefined;
    this.sharing = false;
    this.root.remove();
  }
}
