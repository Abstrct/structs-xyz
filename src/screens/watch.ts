import '../styles/watch.css';
import { PerspectiveCamera, Scene } from 'three';
import type { Screen } from '../core/engine';
import { h } from '../core/dom';
import { currentRoute } from '../core/nav';
import { wallet } from '../wallet/wallet';
import { record } from '../game/record';
import { watchKey } from '../game/watch/store';
import { readRelay } from '../game/watch/patrol';
import { roles, station, unpack } from '../game/watch/brief';
import { age, career, commendations, label, link, note, panel, showProgress, symbol, type Page } from '../ui/watch/kit';
import { bridge } from '../ui/watch/bridge';
import { returnToLead } from '../ui/watch/shift';
import { field } from '../ui/watch/field';
import { handoffSignal, inbox } from '../ui/watch/reports';
import { mountDrill, mountPatrol } from '../ui/watch/drill';

function buttonsFor(path: string, mode: string) {
  const choices = [
    ['Field', '', 'Work with public observations and real fleet plans'],
    ['Drill', '/drill', 'Practise three decisions at this station'],
    ['Patrol', '/patrol', 'Play a new training case every UTC day'],
  ];
  return h('nav', { class: 'gw-buttons', 'aria-label': 'Station mode' }, ...choices.map(([text, suffix, title]) => {
    const active = text.toLowerCase() === mode;
    const el = link(text, path + suffix, active);
    if (active) el.setAttribute('aria-current', 'page');
    el.title = title;
    return el;
  }));
}

/** The art is opaque. Don't allocate planets or render the sky behind it. */
export class WatchScreen implements Screen {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera();
  readonly occluded = true;
  private root!: HTMLElement;
  private cleanup: (() => void)[] = [];
  constructor(private go: (path: string) => void) {}
  enter(params: Record<string, string>) {
    const { tab, view, brief } = params;
    const owner = watchKey();
    const page: Page = { go: this.go, dispose: off => this.cleanup.push(off) };
    const body = h('div', { class: 'gw-body' });
    const clock = h('time', { class: 'gw-clock' });
    const menu = h('nav', { class: 'gw-nav', 'aria-label': 'Guild Watch' },
      ...[['Bridge', ''], ['Handoffs', 'inbox'], ['Crew log', 'log']].map(([text, path]) =>
        h('a', { href: '/watch' + (path ? '/' + path : ''), 'aria-current': tab === path ? 'page' : undefined }, text)), h('a', { href: '/war' }, 'War Table'), clock);
    this.root = h('div', { class: 'screen panel-screen watch', 'data-pad-scroll': '' }, h('main', { class: 'gw', 'aria-label': 'Guild Watch' },
      h('div', { class: 'gw-wrap' }, menu, body)));
    document.getElementById('ui')!.append(this.root);
    // A second window can switch the active player without wallet.emit().
    // Listen before mounting any journal consumer. Capture actions as well
    // for the interval before the browser delivers the storage event.
    const root = this.root;
    const syncOwner = (event?: Event) => {
      if (!root.isConnected || owner === watchKey()) return;
      if (event?.type === 'click' || event?.type === 'submit') {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      this.exit();
      this.enter(roles.some(r => r === tab) ? { ...params, view: currentRoute().split('/')[3] || '' } : params);
    };
    root.addEventListener('click', syncOwner, true);
    root.addEventListener('submit', syncOwner, true);
    // The controller sends synthetic arrow events, which cannot operate
    // native selectors. Leave real keyboard behavior to the browser.
    root.addEventListener('keydown', e => {
      if (e.isTrusted || e.defaultPrevented || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const input = e.target;
      const step = e.key === 'ArrowLeft' ? -1 : 1;
      if (input instanceof HTMLSelectElement) {
        input.selectedIndex = (input.selectedIndex + step + input.length) % input.length;
      } else if (input instanceof HTMLInputElement && input.type === 'range') input.stepUp(step);
      else return;
      e.preventDefault();
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    page.dispose(wallet.onChange(syncOwner));
    window.addEventListener('storage', syncOwner);
    document.addEventListener('visibilitychange', syncOwner);
    page.dispose(() => {
      window.removeEventListener('storage', syncOwner);
      document.removeEventListener('visibilitychange', syncOwner);
    });
    commendations(this.root, page);
    const role = roles.find(r => r === tab);
    const relay = view?.startsWith('relay');
    const challenge = relay && readRelay(currentRoute());
    if (relay && !challenge) {
      const today = link('Today’s patrol', '/watch/' + (role || 'scout') + '/patrol', true);
      today.dataset.k = 'patrol-today';
      body.append(panel(h('h2', null, 'Patrol unavailable'),
        note('Check the date or ask for a new practice link.'), today));
    } else if (tab === 'inbox') inbox(body, page, roles.find(r => r === view));
    else if (tab === 'report') {
      const b = unpack(brief);
      const data = panel();
      body.append(data);
      const answer = b?.sight && roles.find(r => r === view);
      if (b) field(data, page, answer || b.role, '', b);
      else data.append(h('h2', null, 'Unreadable handoff'), note('Ask for a new link. No report was saved.'), link('Back to Watch', '/watch'));
    } else if (role) {
      const job = station[role], drill = view === 'drill', patrol = view === 'patrol' || relay;
      const desk = h('section', { class: drill || patrol ? 'gw-drill' : 'gw-panel' });
      const path = '/watch/' + role;
      const modes = buttonsFor(path, drill ? 'drill' : patrol ? 'patrol' : 'field');
      body.classList.add(role);
      body.append(h('div', { class: 'gw-banner' }, label('Guild Watch'), h('h1', null, symbol(job.glyph, 32), job.name),
        modes),
      h('div', { class: 'gw-columns' }, desk, career(role)));
      if (patrol) page.dispose(mountPatrol(desk, role, this.go, challenge ? challenge.day : undefined));
      else if (drill) page.dispose(mountDrill(desk, role, id => {
        record.award(id, 40);
      }, page.go));
      else field(desk, page, role, view);
    } else bridge(body, page, tab === 'log');
    handoffSignal(menu.children[1] as HTMLElement, page, tab === 'inbox', body.querySelector('.gw-recap'));
    page.dispose(record.onChange(() => showProgress(body)));
    if (tab) {
      const back = (e: KeyboardEvent) => {
        if (e.key !== 'Escape' || e.repeat || e.defaultPrevented || e.isComposing ||
          (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable=true]')) ||
          document.querySelector('.modal-back,.guide-card,.more-menu,.hub-menu,.pal-input')) return;
        e.preventDefault();
        const planet = currentRoute().split('/')[3];
        if (role && /^2-\d+$/.test(planet)) returnToLead(owner, planet);
        this.go(role && (view === 'drill' || view === 'patrol' || relay) ? '/watch/' + role : '/watch');
      };
      document.addEventListener('keydown', back);
      page.dispose(() => document.removeEventListener('keydown', back));
    }
    if (document.body.classList.contains('pad') && !root.contains(document.activeElement)) {
      const focus = this.root.querySelector<HTMLElement>('.gw-banner nav a[aria-current],.gw-nav a[aria-current]') ?? menu.querySelector('a');
      focus?.focus({ preventScroll: true });
    }
    let last = -1, timer = 0;
    const tick = () => {
      if (document.hidden) {
        clearInterval(timer);
        timer = 0;
        return;
      }
      if (!timer) timer = window.setInterval(tick, 1000);
      const now = Date.now();
      clock.textContent = new Date(now).toISOString().slice(11, 19) + ' UTC';
      if (last === Math.floor(now / 15000)) return;
      last = Math.floor(now / 15000);
      for (const el of body.querySelectorAll<HTMLElement>('time[data-gw-at]')) {
        const ts = Number(el.dataset.gwAt);
        const next = ts && age(ts, now);
        if (next && el.textContent !== next) el.textContent = next;
      }
    };
    tick();
    document.addEventListener('visibilitychange', tick);
    page.dispose(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    });
  }
  update() { /* The browser composites the station. */ }
  exit() {
    for (const off of this.cleanup.splice(0)) off();
    this.root.remove();
  }
}
