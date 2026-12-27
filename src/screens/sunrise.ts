import { PerspectiveCamera, Scene } from 'three';
import '../styles/sunrise.css';
import { audio } from '../core/audio';
import { h, portrait, toast, ui } from '../core/dom';
import type { Engine, Screen } from '../core/engine';
import { goTo } from '../core/nav';
import { AMBIT_NAME, ambitsOf, typeOf } from '../data/catalogue';
import { MAX_AUTHOR, readLibrary, saveOp } from '../game/campaign';
import { chapter, contacts, intercept, outcome, resumeSunrise, saveSunrise, trial, yard } from '../game/sunrise';
import { watchKey } from '../game/watch/store';
import { structPortrait } from '../gfx/hull/portrait';
import { icon } from '../ui/icons';
import { wallet } from '../wallet/wallet';

const stations = ['Scout', 'Manufacturer', 'Pilot', 'Fleet command'];
const signs = ['eye', 'build', 'battle', 'ship'];
const glyph = (key: string, size = 18) => h('i', { html: icon(key, size), 'aria-hidden': 'true' });
const label = (words: string) => h('small', null, words);
const btn = (key: string, title: string, sign: string, act: () => void) =>
  h('button', { type: 'button', 'data-sun': key, 'aria-label': title, onclick: act }, glyph(sign), h('span', null, title));

function ship(id: number, foe = false) {
  const img = h('img', { alt: '', draggable: false });
  void structPortrait(id, 'base', foe ? 'enemy' : 'player').then(src => { if (src) img.src = src; });
  return h('i', { class: 'sun-ship' }, img);
}

function voice(name: string, line: string) {
  return h('div', { class: 'sun-voice' }, portrait(null, '', 'sunrise-' + name),
    h('div', null, label(name), h('p', null, '“' + line + '”')));
}

type Option = [title: string, detail: string, visual: HTMLElement];

function briefing(path: number[]) {
  const target = contacts[path[0]];
  if (!path.length) return {
    title: 'Black Sunrise',
    line: voice('Ana', 'We need six ore before dawn. A rival arrives at 05:08. Which planet should we scout?'),
    options: contacts.map((c, i): Option => [c.name + ' · ' + c.ore + ' ore',
      c.slots + (c.slots === 1 ? ' slot' : ' slots') + ' open · ' + typeOf(c.threat).type,
      h('i', { class: 'sun-world ' + (i ? 'ember' : '') })]),
    verb: 'Scan planet',
  };
  if (path.length === 1) {
    const foe = typeOf(target.threat);
    const layer = AMBIT_NAME[ambitsOf(foe.possibleAmbit)[0]];
    return {
      title: 'One escort',
      line: voice('Tunde', target.name + ' has a ' + foe.type + ' in ' + layer + '. Allow five minutes for a trial. Whose guns can reach it in time?'),
      options: yard.map((v): Option => [v.name, v.layers + ' · ' + (v.wait ? '8 min wait' : 'Ready'), ship(v.id)]),
      verb: 'Fit escort',
    };
  }
  if (path.length === 2) {
    const { turn, enemy, incoming, hull } = intercept(path[0], path[1]);
    return {
      title: 'Missile lock',
      line: voice('Sol', hull.name + ' fitted. Their ' + enemy.type + ' can hit ' + incoming + '. One order to save the flagship.'),
      intel: h('div', { class: 'sun-scope' }, ship(1), label(AMBIT_NAME[target.flight] + ' · 2 HP'),
        h('i', { class: 'sun-beam' }), label(enemy.type), ship(enemy.id, true)),
      options: turn.choices.map((v): Option => [v.label, v.detail, glyph(
        v.msg?.['@type'] === '/structs.structs.MsgStructMove' ? 'ship' :
          v.msg?.['@type'] === '/structs.structs.MsgStructDefenseSet' ? 'shield' : 'target', 24)]),
      verb: 'Execute trial',
    };
  }

  const { slots, result, covered, minutes, hull } = trial(path);
  const check = (name: string, value: string, good: boolean) => h('div', { class: good ? 'ready' : 'danger' },
    label(name), h('b', null, value));
  return {
    title: 'Final call',
    line: voice('Ana', (result.success ? 'You saved the flagship. ' : 'We lost the flagship. ') +
      result.reason + ' Launch only if all three checks pass.'),
    intel: h('div', { class: 'sun-scan' },
      check(target.name + ' · 05:' + String(minutes).padStart(2, '0'), slots ? slots + (slots === 1 ? ' open slot' : ' open slots') : 'Full', slots > 0),
      check(hull.name, covered ? 'In range' : 'Out of range', covered), check('Trial', result.success ? 'Survived' : 'Lost', result.success)),
    options: [
      ['Launch', 'Commit to the approach', glyph('ship', 24)],
      ['Hold', 'Keep the fleet home', glyph('shield', 24)],
    ] as Option[],
    verb: 'Confirm',
  };
}

export class SunriseScreen implements Screen {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera();
  readonly occluded = true;
  private root!: HTMLElement;
  private scope = '';
  private path: number[] = [];
  private campaign?: string;
  private selected = -1;
  private off?: () => void;
  private temporary = false;

  constructor(private engine: Engine) {}

  enter() {
    this.root = h('div', { class: 'screen sunrise', 'data-pad-scroll': '' },
      h('img', { class: 'sun-sky', alt: '', src: '/img/sunrise.webp', draggable: false }),
      h('div', { class: 'sun-shade' }), h('main', { class: 'sun-deck' }));
    ui().append(this.root);
    this.resume();
    this.off = wallet.onChange(this.sync);
    window.addEventListener('keydown', this.key);
    this.root.addEventListener('click', this.sync, true);
  }

  private resume() {
    this.scope = watchKey();
    const run = resumeSunrise(this.scope);
    this.path = run.path;
    this.campaign = run.campaign;
    this.temporary = false;
    this.draw();
  }

  private sync = (event?: Event) => {
    if (!this.root.isConnected || this.scope === watchKey()) return;
    event?.stopImmediatePropagation();
    this.resume();
  };

  private save(path: number[], campaign?: string) {
    this.path = path;
    this.campaign = campaign;
    this.temporary = !saveSunrise(this.scope, { path, campaign });
  }

  private startAt(index: number) {
    audio.play('select');
    this.save(this.path.slice(0, index));
    this.draw();
  }

  private draw() {
    const step = this.path.length;
    this.selected = -1;
    this.root.dataset.stage = String(step);
    const track = h('div', { class: 'sun-track', 'aria-label': 'Stations' }, stations.map((name, i) =>
      h('div', { class: i < step ? 'past' : i === step ? 'now' : '', 'aria-current': i === step ? 'step' : undefined },
        glyph(i < step ? 'check' : signs[i]), label(name))));
    const deck = this.root.querySelector('main')!;
    const bar = h('header', null, btn('back', 'War Table', 'back', () => goTo('/war')),
      label((step ? 'Black Sunrise' : 'The Living War') + '   /   Exercise'));
    const clock = step === 0 ? '05:00' : step === 1 ? '8 min lead' : step === 2 ? 'Test flight' : 'New scan';
    const stage = h('section', { class: 'sun-stage', 'aria-live': 'polite' },
      label(step < 4 ? '0' + (step + 1) + '   /   ' + stations[step] + '   /   ' + clock : 'After action   /   Exercise'));
    if (step < 4) {
      const data = briefing(this.path);
      const next = btn('confirm', data.verb, 'play', () => {
        if (this.selected < 0 || !next.isConnected) return;
        this.save([...this.path, this.selected]);
        if (step === 0) audio.play('ping');
        if (step === 1) audio.play('charge');
        if (step === 2) audio.play(trial(this.path).result.success ? 'evade' : 'impact');
        if (step === 3) audio.play(outcome(this.path).success ? 'confirm' : 'deny');
        this.draw();
      });
      next.disabled = true;
      const choices = h('div', { class: 'sun-orders' });
      for (const [i, [title, detail, visual]] of data.options.entries()) {
        const button = h('button', { type: 'button', 'aria-pressed': 'false', 'data-sun-choice': i, onclick: () => {
          if (this.selected === i) return next.click();
          audio.play('select');
          this.selected = i;
          for (const b of choices.children) b.setAttribute('aria-pressed', String(b === button));
          next.disabled = false;
          if (next.getBoundingClientRect().bottom > deck.getBoundingClientRect().bottom)
            next.scrollIntoView({ block: 'nearest' });
        } }, visual, h('div', null, h('b', null, title), h('span', null, detail)), glyph('check'));
        choices.append(button);
      }
      stage.append(h('h1', null, data.title), data.line);
      if (data.intel) stage.append(data.intel);
      stage.append(choices, h('footer', null, next,
        step > 0 && btn('undo', 'Back', 'back', () => this.startAt(step - 1))));
    } else this.debrief(stage);
    if (this.temporary) stage.append(label('Progress in this tab only'));
    deck.replaceChildren(bar, stage, track);
    deck.scrollTop = 0;
    if (document.body.classList.contains('pad') && !document.querySelector('.modal-back,.hub-menu,.guide-card'))
      stage.querySelector<HTMLButtonElement>(step === 4 ? '[data-sun=export]' : 'button')?.focus();
    if (!this.engine.reduceMotion && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      stage.animate([{ opacity: .4, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' });
  }

  private debrief(stage: HTMLElement) {
    const { title, ending, success, report } = outcome(this.path);
    const prior = this.campaign && readLibrary(this.scope).find(op => op.id === this.campaign);
    const name = h('input', { class: 'sun-callsign', value: 'Rook', placeholder: 'Callsign', autocomplete: 'off',
      'aria-label': 'Callsign for your exercise', maxLength: MAX_AUTHOR });
    const log = h('div', { class: 'sun-log' }, report.map((value, index) =>
      h('button', { type: 'button', 'data-sun-retry': index, title: 'Replay from ' + stations[index],
        onclick: () => this.startAt(index) }, glyph(signs[index]), h('div', null, label(stations[index]), h('p', null, value)), glyph('replay'))));
    const open = btn('export', prior ? 'Open campaign' : 'Save to War Table', 'flag', async () => {
      if (prior) return goTo('/war/' + prior.id + '/next');
      open.disabled = true;
      try {
        const { rememberAuthor } = await import('../ui/war/signals');
        if (!open.isConnected || this.scope !== watchKey()) return;
        const op = chapter(this.path, name.value);
        const status = saveOp(this.scope, op);
        if (status === 'full') throw Error('Campaign library full. Remove a local copy in the War Table first.');
        if (status === 'memory') toast('Campaign in this tab only. Copy a link before leaving.', 'warn');
        for (const entry of op.entries) rememberAuthor(this.scope, op, entry);
        this.save(this.path, op.id);
        goTo('/war/' + op.id + '/next');
      } catch (e) {
        if (open.isConnected) toast(e instanceof Error ? e.message : 'Could not save the campaign.', 'warn');
      } finally { open.disabled = false; }
    });
    stage.append(h('h1', { class: success ? 'ready' : 'danger' }, title), voice('Mika', ending), log,
      h('p', { class: 'sun-caption' }, prior ? 'Your exercise is saved. Pass it on from the War Table.' :
        'Start a local campaign with your choices and a challenge for the next pilot.'),
      h('footer', null, !prior && name, open, btn('reset', 'Replay', 'replay', () => this.startAt(0))));
  }

  private key = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing || e.repeat || e.ctrlKey || e.metaKey || e.altKey ||
        document.querySelector('.modal-back,.hub-menu,.palette-back,.more-menu,.guide-card') ||
        e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('input,select,textarea,.cp-dock,.topbar'))) return;
    const step = this.path.length;
    const target = /^[1-3]$/.test(e.key) ? this.root.querySelector<HTMLButtonElement>('[data-sun-choice="' + (+e.key - 1) + '"]') : null;
    if (target) {
      target.focus();
      if (this.selected !== +e.key - 1) target.click();
    } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement) && step < 4) {
      this.root.querySelector<HTMLButtonElement>('[data-sun-choice]')?.click();
    } else if (e.key === 'Escape') {
      if (step > 0 && step < 4) this.startAt(step - 1);
      else goTo('/war');
    } else return;
    e.preventDefault();
  };

  update() {}
  exit() {
    this.off?.();
    window.removeEventListener('keydown', this.key);
    this.root.remove();
  }
}
