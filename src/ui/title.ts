/* The illustrated title is a cover for the real map. The map remains usable if the art
 * fails to load, and is revealed again during the idle tour. */
import { h } from '../core/dom';
import { icon, MARK } from './icons';
import { audio } from '../core/audio';
import { toggleManual } from './reference';
import { dailyKey, dailyScenario } from '../sim/fleets';
import { dailyBest } from '../screens/battle/record';
import { live } from '../chain/live';
import { store } from '../chain/store';
import { formatInt } from '../core/util';
import type { CombatRecord } from '../chain/combat';
import '../styles/title.css';

export function titleFrame(opts: {
  started: boolean;
  open: () => void;
  navigate: (path: string) => void;
  visit: (path: string | null) => void;
  covered: (state: boolean) => void;
  latest: () => CombatRecord | undefined;
  offline: () => boolean;
  reduced: () => boolean;
}, doors: HTMLElement, save: HTMLElement) {
  const largeIcon = (name: string) => h('span', { html: icon(name, 22) });
  const art = h('img', { class: 'title-art', alt: '', draggable: false, fetchpriority: 'high',
    onload: () => {
      if (!root.isConnected || root.classList.contains('out')) return;
      root.classList.add('illustrated');
      opts.covered(!root.classList.contains('demo'));
    }, src: '/img/first-light.webp' });
  const stats = h('div', { class: 'title-live' });
  const sound = h('button', { onclick: () => { audio.toggle(); paintAudio(); audio.play('select'); } });
  const paintAudio = () => {
    const label = audio.muted ? 'Enable sound' : 'Mute sound';
    if (sound.title === label) return;
    sound.title = label;
    sound.setAttribute('aria-label', label);
    sound.innerHTML = icon(audio.muted ? 'mute' : 'sound', 22);
  };
  const settings = h('button', { 'aria-label': 'Settings', title: 'Settings', html: icon('gear', 22),
    onclick: () => { audio.play('select'); window.dispatchEvent(new Event('structs:settings')); } });
  const press = h('button', { class: 'dc-press', onclick: opts.open }, largeIcon('play'), 'PRESS START', h('i'));
  const dailyName = h('strong');
  const dailyLabel = h('span');
  const daily = h('button', { class: 'title-event', onclick: () => opts.visit('/sim/daily') },
    largeIcon('daily'), h('span', { class: 'event-caption' }, dailyLabel, dailyName), h('i'));
  const story = h('button', { class: 'title-event title-helion', 'aria-label': 'Play Helion · The Last Hour', onclick: () => opts.visit('/helion') },
    largeIcon('clock'), h('span', { class: 'event-caption' }, h('span', null, 'Helion · Story'), h('strong', null, 'The Last Hour')), h('i'));
  const versus = h('strong');
  let hash = '';
  const replay = h('button', { class: 'title-event title-replay', hidden: true, onclick: () => opts.visit('/combat/' + hash + '/e') },
    largeIcon('replay'), h('span', { class: 'event-caption' }, h('span', null, 'Last engagement'), versus), h('i'));
  const root = h('div', { class: 'title-overlay dc-title' + (opts.started ? ' menu' : '') },
    art, h('div', { class: 'title-shade' }),
    h('div', { class: 'title-bar' },
      h('div', { class: 'title-net' }, h('span', { html: MARK }), h('span', null, h('span', { class: 'title-brand' }, 'Structs '), 'Testnet'), stats),
      h('div', { class: 'title-options' }, sound, settings)),
    h('div', { class: 'title-inner' },
      h('h1', { class: 'dc-logo' }, h('img', { src: '/img/structs-xyz.svg', alt: 'Structs XYZ', draggable: false })),
      press, doors, save),
    h('div', { class: 'title-foot' },
      h('div', { class: 'title-events' }, daily, story, replay),
      h('div', { class: 'title-links' },
        h('button', { onclick: () => opts.visit('/command') }, largeIcon('planet'), 'Homeworld'),
        h('button', { onclick: () => toggleManual(opts.navigate) }, largeIcon('book'), 'Field manual'),
        h('button', { onclick: () => opts.visit(null) }, largeIcon('explore'), 'Galaxy map'))));
  let lastState = '', day = '';
  const stat = (name: string, n: number, title: string) =>
    h('span', { class: 'title-stat', title }, h('span', { html: icon(name, 16) }), formatInt(n));
  const refresh = () => {
    if (document.hidden) return;
    paintAudio();
    root.classList.toggle('still', opts.reduced());
    const on = live.state === 'live';
    const link = on ? 'Live' : live.state === 'down' || opts.offline() ? 'Offline' : 'Connecting';
    const state = [link, store.maxPlanetIndex, store.players.size, live.height].join('/');
    if (state !== lastState) {
      lastState = state;
      stats.replaceChildren(h('span', { class: 'title-dot' + (on ? ' on' : ''), title: on ? 'Block stream connected' : 'Training works offline' }, link));
      if (on && store.coreLoaded) {
        if (store.maxPlanetIndex) stats.append(stat('explore', store.maxPlanetIndex, 'Worlds discovered'));
        stats.append(stat('team', store.players.size, 'Commanders'));
        if (live.height) stats.append(h('span', { class: 'x-only' }, stat('clock', live.height, 'Latest block')));
      }
    }
    const utc = dailyKey();
    if (day !== utc) {
      day = utc;
      dailyLabel.textContent = dailyBest(day)?.won ? 'Daily cleared' : 'Daily challenge';
      const name = dailyScenario(day).name;
      dailyName.replaceChildren();
      if (name.startsWith('Operation ')) dailyName.append(h('span', { class: 'operation-prefix' }, 'Operation '));
      dailyName.append(name.replace(/^Operation /, ''));
      daily.setAttribute('aria-label', dailyLabel.textContent + ' · ' + name);
    }
    const rec = opts.latest();
    if (rec) {
      const target = rec.attack.eventAttackShotDetail?.[0]?.targetPlayerId;
      const attacker = store.playerName(rec.attack.attackerPlayerId);
      const defender = target && store.playerName(target);
      const label = 'Watch ' + attacker + (defender ? ' vs ' + defender : '');
      if (hash !== rec.hash || replay.title !== label) {
        hash = rec.hash;
        versus.replaceChildren(h('span', null, attacker));
        if (defender) versus.append(' vs ', h('span', null, defender));
        replay.title = label;
        replay.setAttribute('aria-label', label);
        replay.hidden = false;
      }
    }
  };
  refresh();
  const timer = window.setInterval(refresh, 1000);
  return { root, dispose: () => { clearInterval(timer); opts.covered(false); } };
}
