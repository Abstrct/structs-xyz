/* Scout from the public galaxy. A selection never commits a move. Only the last,
 * confirmed and revalidated step enters the same signed queue as the Command Deck. */
import '../styles/targets.css';
import { h, toast, confirmBox } from '../core/dom';
import { audio } from '../core/audio';
import { currentRoute } from '../core/nav';
import { checkFleet, coverage, friendlyRoster, openShield, queueFull, raidBlock, rankTargets, sameRaid, scout, ScoutError, targets, type Scout, type Sort, type Target } from '../game/targets';
import { chartNames, displayName, orderProblem, pilotName, worldName } from '../game/helionNames';
import { store } from '../chain/store';
import { live } from '../chain/live';
import type { Sighting } from '../game/watch/scout';
import { empire, type PlayerState } from '../game/empire';
import { wallet } from '../wallet/wallet';
import { txq } from '../wallet/queue';
import { act } from '../game/actions';
import { pow } from '../pow/pow';
import { raidRange } from '../pow/work';
import { openVault } from './vault';
import { blocksToDuration, cap } from '../core/util';
import { icon } from './icons';

const ico = (name: string, size = 18) => h('span', { class: 'tg-icon', 'aria-hidden': 'true', html: icon(name, size) });
const state = (t: Target | Scout) => 'visitors' in t && queueFull(t) ? 'Full' : t.queued ? 'Queue'
  : !raidRange(t.shield) ? 'Check' : openShield(t) ? 'Open' : t.defence === 'armed' ? 'Defended' : 'Scout';
const badge = (t: Target) => h('span', { class: 'tg-status ' + state(t).toLowerCase() }, state(t));
const status = (text: string) => h('div', { class: 'tg-message', role: 'status' }, text);
const pilot = (t: Pick<Target, 'name' | 'playerId'>) => displayName(t.name, pilotName(t.playerId));
const destination = (t: Target & Pick<Scout, 'worldName'>) =>
  displayName(t.worldName, worldName(t.planetId, undefined, t.playerId));
const subtitle = (t: Target) => destination(t) + ' · Shield ' + t.shield;
const risk = (p: PlayerState, t: Scout, friendly = friendlyRoster()) => [
  p.fleet?.status === 'away' ? 'Leaving ' + worldName(p.fleet.locationId, p) + ' ends your current visit.' : '',
  p.ore ? 'All ' + p.ore + ' of your stored ore can be stolen while you’re away.' : 'Your home is open while you’re away. You have no stored ore.',
  p.planet?.Planet.locationListStart ? 'A visitor is already at your base.' : '',
  t.queued && !queueFull(t) ? 'Your fleet would join behind ' + t.visitors + ' visiting fleet' + (t.visitors > 1 ? 's.' : '.') : '',
  !t.ore ? 'There is no ore to take.' : '',
  !t.firstBlock ? 'The shield is too strong to take ore.' : '',
  friendly(t.playerId, t.guildId) ? 'This target belongs to your guild or another of your commanders.' : '',
].filter(Boolean).join(' ');

function intel(t: Scout, p: PlayerState | undefined) {
  const line = (i: string, title: string, detail: string) =>
    h('div', { class: 'tg-fact' }, ico(i), h('div', null, h('strong', null, title), h('p', null, detail)));
  const metric = (i: string, value: number | string, label: string) =>
    h('div', null, h('strong', null, ico(i), String(value)), h('small', null, label));
  const cov = p && coverage(p, t.layer, t.hidden);
  const def = { away: 'Fleet away', offline: 'Command Ship offline', missing: 'No Command Ship',
    armed: 'Command Ship in ' + cap(t.layer) + ' · ' + t.health + ' HP', unknown: 'Defence unknown' }[t.defence];
  const step = queueFull(t) ? 'All visitor slots are occupied. Wait for a departure before sailing.' : t.defence === 'armed'
    ? !cov ? 'Destroy it to start the raid clock.' : !cov.guns ? 'No online ship in range. Move a ship into range or wait for an opening.'
      : cov.escorts ? cov.guns + ' in range. Fire on the flagship and watch for return fire.' : 'Only your flagship can reach it. Return fire can end your raid.'
    : openShield(t) ? 'The clock can start when you reach the front. A powered flagship returning home closes it.'
      : 'Check the planet before sailing. An active flagship at home blocks the raid clock.';
  const hold = !pow.settings.enabled ? 'Work is paused. Resume it in Orders to finish the raid.'
    : !pow.settings.autoSubmit ? 'Finish the raid in Orders when your crew is ready.'
      : 'Keep the game open and your commander unlocked while the fleet takes the ore.';
  return [
    h('div', { class: 'tg-world' }, h('img', { src: '/img/sortie.webp', alt: '', draggable: false }),
      h('div', null, h('small', null, [destination(t), displayName(store.guildName(t.guildId), '')].filter(Boolean).join(' · ')),
        h('h2', null, pilot(t)), h('div', { class: 'tg-sub' }, badge(t),
          t.idle ? 'Last move ' + blocksToDuration(t.idle) + ' ago' : 'Activity unknown'))),
    h('div', { class: 'tg-metrics' }, metric('ore', t.ore, 'Ore held'), metric('shield', t.shield, 'Shield'),
      metric('clock', t.firstBlock ? '~' + blocksToDuration(t.firstBlock) : '—', 'Min. wait')),
    line('target', def, [step, t.hidden ? 'Hidden outside its layer.' : '', t.guards ? t.guards + ' guard links.' : '',
      t.cannons ? t.cannons + ' defence cannon' + (t.cannons > 1 ? 's.' : '.') : ''].filter(Boolean).join(' ')),
    line('clock', t.firstBlock ? 'Hold orbit after the shield drops' : 'Shield too strong', hold),
    p ? line('base', 'Home risk', risk(p, t)) : line('ore', 'What you can win', 'A successful raid takes all the ore still stored there. Your fleet returns home automatically.'),
  ];
}

let dismiss: (() => void) | undefined;

// Stamp the actual LCD read, never the later Save click or an empire repaint.
async function readTarget(id: string): Promise<Sighting> {
  const target = await scout(id);
  const at = Date.now();
  // Keep a scouted name searchable after the pilot inspects another world.
  const name = displayName(target.worldName, '');
  if (name) {
    chartNames.set(id, name);
    if (chartNames.size > 128) chartNames.delete(chartNames.keys().next().value!);
  }
  return { target, at, height: at - live.lastBlockAt < 15_000 ? live.height : 0 };
}

export function openTargets(navigate: (hash: string) => void, planetId?: string, playerId = wallet.active?.playerId, onClose?: () => void) {
  dismiss?.();
  const key = wallet.activeIndex;
  const returnTo = document.activeElement as HTMLElement | null;
  const me = () => playerId ? empire.players.get(playerId) : undefined;
  const moving = () => txq.active.some(j => j.playerId === playerId && j.msgs.some(m => m.typeUrl.endsWith('.MsgFleetMove')));
  const list = h('div', { class: 'tg-list scroll', 'aria-label': 'Raid candidates' });
  const details = h('div', { class: 'tg-detail scroll' });
  const foot = h('div', { class: 'tg-foot' });
  const ready = h('div', { class: 'tg-ready' });
  const order = h('select', { class: 'input', 'aria-label': 'Sort targets', onchange: () => paintList(true) },
    h('option', { value: 'opening' }, 'Openings first'), h('option', { value: 'ore' }, 'Most ore'), h('option', { value: 'shield' }, 'Lowest shield'));
  const query = h('input', { class: 'input', type: 'search', placeholder: 'Player or planet', 'aria-label': 'Find in targets', oninput: () => paintList(false, true) });
  const refresh = h('button', { class: 'btn ghost', 'aria-label': 'Refresh targets', title: 'Refresh targets', onclick: () => {
    if (selected && panel.classList.contains('chosen')) void inspect(selected);
    void scan();
  } }, ico('refresh'));
  const close = () => {
    if (dismiss !== close) return;
    dismiss = undefined;
    window.removeEventListener('popstate', close);
    window.removeEventListener('structs:navigate', close);
    offWallet();
    offEmpire();
    offQueue();
    back.remove();
    returnTo?.focus({ preventScroll: true });
    onClose?.();
  };
  const go = (path: string) => { close(); navigate(path); };
  // The planner also opens from the Watch itself. A distinct path there
  // remounts the field, so it can read the newly saved observation.
  const openWatch = (s: Sighting) => go(currentRoute() === '/watch/scout' ? '/watch/scout/' + s.target.planetId : '/watch/scout');
  const backBtn = h('button', { class: 'btn ghost tg-return', onclick: () => {
    if (busy) return;
    panel.classList.remove('chosen');
    list.querySelector<HTMLElement>('[aria-pressed=true]')?.focus();
    if (!loaded) void scan();
  } }, ico('back'), 'Targets');
  const exit = h('button', { class: 'btn ghost', 'aria-label': 'Close raid planner', onclick: close }, '×');
  const panel = h('section', { class: 'modal panel tg', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Raid planner',
    style: { overflowWrap: 'anywhere' } },
    h('div', { class: 'tg-head' }, ico('target', 26), h('h1', null, 'Raid planner'), ready, refresh, exit),
    h('div', { class: 'tg-body' },
      h('div', { class: 'tg-search' }, h('div', { class: 'tg-tools' }, query, order), list),
      h('div', { class: 'tg-report' }, backBtn, details, foot)));
  const back = h('div', { class: 'modal-back targets-back', onclick: (e: Event) => { if (e.target === back) close(); },
    onkeydown: (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      if (e.key !== 'Tab') return;
      const keys = [...panel.querySelectorAll<HTMLElement>('button:enabled,input:enabled,select:enabled')].filter(el => el.getClientRects().length);
      const at = keys.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey ? at === 0 : at === keys.length - 1) { e.preventDefault(); keys[e.shiftKey ? keys.length - 1 : 0]?.focus(); }
    } }, panel);
  let data: Target[] = [], selected = '', loaded = false, busy = false;
  let report: Sighting | null = null, saved: Sighting | null = null, saving: Sighting | null = null;
  let temporary = false;
  let revision = 0;
  let issue = '';
  const saveError = 'Could not save this report. Refresh the target and try again.';

  function paintList(choose = false, filtering = false) {
    const needle = query.value.trim().toLowerCase();
    const current = (t: Target) => report?.target.planetId === t.planetId ? report.target : t;
    const hits = data.filter(t => {
      const row = current(t);
      return !needle || [row.planetId, row.playerId, pilot(row), destination(row)].some(x => x.toLowerCase().includes(needle));
    });
    // An indexed shortlist can arrive after the detailed read. Show the same
    // queue, flagship and ore on both sides of the report being saved.
    const rows = rankTargets(hits, order.value as Sort).slice(0, 60).map(current);
    list.replaceChildren(...rows.map(t => h('button', { class: 'tg-row', 'data-id': t.planetId, 'aria-pressed': String(t.planetId === selected),
      onclick: () => { audio.play('select'); void inspect(t.planetId); } },
      h('span', { class: 'tg-name' }, h('strong', null, pilot(t)), h('small', null, subtitle(t))),
      badge(t), h('span', { class: 'tg-ore' }, ico('ore', 15), String(t.ore)))));
    // The public shortlist only includes rivals holding ore. A known planet
    // can still be inspected directly, with the same risks and confirmation.
    const direct = /^2-[1-9]\d{0,19}$/.test(needle) && !rows.some(t => t.planetId === needle);
    if (direct) list.prepend(h('button', { class: 'btn secondary tg-lookup', onclick: () => void inspect(needle) },
      ico('eye'), 'Scout ' + worldName(needle)));
    if (!rows.length && !direct) list.append(status(needle ? 'No matching targets.' : 'No rivals holding ore. Check again after the next mining cycle.'));
    if (rows.length) list.append(h('p', { class: 'tg-caption' }, 'Stored ore outside your guild. Select a target to verify its defences.'));
    if (filtering && !rows.some(t => selected === t.planetId)) {
      selected = '';
      report = null;
      ++revision;
      details.replaceChildren();
      foot.replaceChildren();
      panel.classList.remove('chosen');
    }
    if (!direct && !filtering && (choose || !selected) && rows[0] && !matchMedia('(max-width: 680px)').matches) void inspect(rows[0].planetId, false);
  }

  async function save(s: Sighting) {
    if (busy || report !== s || saving === s) return;
    if (saved === s) { openWatch(s); return; }
    saving = s;
    if (issue === saveError) issue = '';
    paintReadiness();
    try {
      const watch = await import('../game/watch/store');
      if (!back.isConnected || report !== s || busy) return;
      watch.saveScout(s);
      temporary = watch.temporaryJournal();
      saved = s;
      audio.play('confirm');
    } catch {
      if (report === s) issue = saveError;
    } finally {
      if (saving === s) saving = null;
      if (report === s && back.isConnected) paintReadiness();
    }
  }

  function paintReadiness() {
    const p = me();
    const s = report;
    const t = s?.target;
    const reason = p && t ? raidBlock(p, t, moving()) : '';
    ready.textContent = p ? pilot(p) + ' · ' + coverage(p, '').ships + ' online' : playerId ? 'Loading fleet' : 'Scout mode';
    if (!t || busy) return;
    const link = (label: string, run: () => void) => h('button', { class: 'btn solid tg-review', onclick: run }, label);
    const cta = wallet.state === 'empty' || !playerId ? link('Enlist', () => go('/lobby'))
      : queueFull(t) ? link('Check again', () => void inspect(t.planetId))
      : wallet.state === 'locked' ? link('Unlock vault', () => openVault())
        : !p || reason ? link('Base', () => go('/command')) : link('Review raid', () => void review(p, t));
    const focus = foot.contains(document.activeElement) ? document.activeElement : null;
    const active = focus?.classList.contains('tg-review') ? '.tg-review' : focus?.classList.contains('tg-watch') ? '.tg-watch' : '.tg-map';
    const label = saved === s ? 'Open Watch' : saving === s ? 'Saving…' : 'Save to Watch';
    const seen = new Date(s.at);
    const watch = h('button', { class: 'btn ghost tg-watch' + (saved === s ? ' saved' : ''), 'aria-label': label,
      title: label + ' · ' + seen.toLocaleString(), onclick: () => void save(s) },
      ico(saved === s ? 'check' : 'flag', 16), h('span', null, label));
    foot.replaceChildren(h('div', { class: 'tg-reason' + (issue ? ' c-warn' : ''), role: 'status' },
      issue || reason || (p ? pilot(p) + '’s fleet is ready' : playerId ? 'Reading your commander…' : 'Enlist to send a fleet.'),
      saved === s ? h('small', null, temporary ? 'Saved in this tab only' : 'Saved locally') : issue || reason ? null :
        h('small', { title: seen.toLocaleString() }, 'Seen ' + seen.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))),
      h('button', { class: 'btn ghost tg-map', 'aria-label': 'Planet', title: 'Planet', onclick: () => go('/planet/' + t.planetId) }, ico('eye'), h('span', null, 'Planet')),
      watch, cta);
    if (focus) foot.querySelector<HTMLButtonElement>(active)?.focus({ preventScroll: true });
  }

  function show(s: Sighting) {
    report = s;
    const t = s.target;
    const row = list.querySelector<HTMLElement>('[data-id="' + t.planetId + '"]');
    if (row) {
      row.querySelector('.tg-status')?.replaceWith(badge(t));
      row.querySelector('.tg-ore')?.replaceChildren(ico('ore', 15), String(t.ore));
      row.querySelector('strong')?.replaceChildren(pilot(t));
      row.querySelector('small')?.replaceChildren(subtitle(t));
    }
    details.replaceChildren(...intel(t, me()).filter((n): n is HTMLDivElement => !!n));
    details.scrollTop = 0;
    paintReadiness();
  }

  async function inspect(id: string, focus = true) {
    if (busy) return;
    selected = id;
    issue = '';
    const token = ++revision;
    report = null;
    panel.classList.add('chosen');
    if (focus && backBtn.getClientRects().length) backBtn.focus({ preventScroll: true });
    list.querySelectorAll<HTMLElement>('.tg-row').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.id === id)));
    details.replaceChildren(status('Checking ' + worldName(id) + ' and its fleet…'));
    foot.replaceChildren();
    try {
      const t = await readTarget(id);
      if (token !== revision || !back.isConnected) return;
      show(t);
    } catch (e) {
      if (token !== revision || !back.isConnected) return;
      details.replaceChildren(status(e instanceof ScoutError ? e.message : 'Lost contact with ' + worldName(id) + '. Scout again.'),
        h('button', { class: 'btn', onclick: () => void inspect(id) }, 'Retry'));
    }
  }

  async function scan() {
    if (busy || refresh.disabled) return;
    refresh.disabled = true;
    query.disabled = order.disabled = true;
    list.replaceChildren(status('Scanning rival holds…'));
    try {
      data = await targets();
      if (!back.isConnected) return;
      loaded = true;
      paintList();
    } catch {
      list.replaceChildren(status('Scan unavailable. Check your connection and refresh.'),
        h('button', { class: 'btn', onclick: () => void scan() }, 'Retry'));
    } finally {
      refresh.disabled = query.disabled = order.disabled = false;
    }
  }

  async function review(p: PlayerState, t: Scout) {
    if (busy || report?.target !== t || !back.isConnected) return;
    const base = location.href, origin = p.fleet?.locationId;
    const valid = () => {
      if (!back.isConnected || location.href !== base || report?.target !== t) return false;
      const signer = wallet.account(p.account);
      if (!wallet.unlocked || key !== wallet.activeIndex || signer?.address !== p.address || signer?.playerId !== p.playerId)
        throw new Error('Commander changed or vault locked. Reopen the raid planner.');
      const fresh = me();
      if (!fresh || fresh.fleetId !== p.fleetId || fresh.fleet?.locationId !== origin ||
        fresh.planetId !== p.planetId || fresh.account !== p.account || fresh.ore !== p.ore)
        throw new Error('Your position changed. Check your base and review again.');
      const why = raidBlock(fresh, t, moving());
      if (why) throw new Error(why);
      return true;
    };
    busy = true;
    issue = '';
    try {
      if (!valid()) return;
      const warning = risk(p, t);
      panel.inert = true;
      const answer = await confirmBox('Send ' + pilot(p) + '’s fleet to ' + destination(t) + '?',
        pilot(t) + ' · ' + (t.ore ? 'Up to ' + t.ore + ' stored ore in reach. ' : '') + warning, 'Send fleet', 'enemy');
      if (!answer || !valid()) return;
      foot.replaceChildren(status('Rechecking both fleets…'));
      const [latest, ore] = await Promise.all([readTarget(t.planetId), checkFleet(p)]);
      if (!valid()) return;
      // A different reward, owner, queue, shield, or Command Ship needs a new decision.
      if (ore !== p.ore || warning !== risk(p, latest.target) || !sameRaid(t, latest.target)) {
        show(latest);
        void empire.refresh(p.playerId);
        throw new Error('Conditions changed. Review the new report before sending.');
      }
      act.fleetMove(p, t.planetId);
      audio.play('warp');
      toast('Course set for ' + destination(latest.target), 'player');
      go(p.playerId === wallet.active?.playerId ? '/command' : '/command/' + p.playerId);
    } catch (e) {
      if (back.isConnected) issue = orderProblem(e, 'Could not verify the raid. Scout again.');
    } finally {
      busy = false;
      panel.inert = false;
      if (back.isConnected) {
        paintReadiness();
        foot.querySelector<HTMLButtonElement>('.tg-review')?.focus({ preventScroll: true });
      }
    }
  }

  dismiss = close;
  document.body.append(back);
  window.addEventListener('popstate', close);
  window.addEventListener('structs:navigate', close);
  const offWallet = wallet.onChange(paintReadiness);
  const offEmpire = empire.onChange(() => {
    if (report && !busy) {
      const scroll = details.scrollTop;
      show(report);
      details.scrollTop = scroll;
    } else paintReadiness();
  });
  const offQueue = txq.onChange(paintReadiness);
  exit.focus({ preventScroll: true });
  if (planetId) void inspect(planetId);
  void scan();
  return close;
}
