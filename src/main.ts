// Shared deck styles precede the screen rules in the production cascade.
import './styles/deck.css';
import './styles/main.css';
import './styles/screens.css';
import { Engine, type Screen } from './core/engine';
import { h, fade, holdNotices, portrait, toast, ui } from './core/dom';
import { safeEach } from './core/util';
import { commander } from './chain/commander';
import { audio } from './core/audio';
import { live } from './chain/live';
import { store } from './chain/store';
import { lcd } from './chain/lcd';
import { TIPS } from './data/lore';
import { STRUCT_TYPES } from './data/catalogue';
import { applySettings, loadSettings, openSettings, setExpert } from './core/settings';
import { wallet } from './wallet/wallet';
import { txq } from './wallet/queue';
import { empire } from './game/empire';
import { savedShift } from './game/helionShift';
import { pow } from './pow/pow';
import { replicants } from './game/replicants';
import { noticeBell } from './ui/noticeBell';
import { notices, notify } from './core/notices';
import { startAlerts } from './game/alerts';
import { readInvite } from './game/warTurn';
import { MAX_TURN_CODE } from './game/turnLinks';
import { record } from './game/record';
import { startMissions } from './game/missions';
import { openVault } from './ui/vault';
import { resumeEnlist } from './game/enlist';
import { displayName, pilotName } from './game/helionNames';
import { openOps, narrateJobs } from './ui/orderNotices';
import { kids, fmtRate } from './ui/orderFormat';
import { togglePalette, toggleManual } from './ui/reference';
import { session } from './guild/session';
import { grass } from './grass/grass';
import { mountCommsDock } from './ui/comms/dock';
import { onGuilds, guilds } from './guild/directory';
import { loadRoster, saveRoster, cache } from './cache/idb';
import { comms } from './chat/matrix';
import type { RawFleet, RawGuild, RawPlayer } from './chain/lcd';
import { currentRoute, goTo, interceptLinks, normalizeRoute, setPageMeta } from './core/nav';
import { asset, withBase } from './core/base';
import { withStyles } from './core/sceneAssets';
import { describeRoute } from './data/seo';
import { academy } from './game/academy';
import { buildHubNav, type HubNav } from './ui/hubs';
import { showGuide, closeGuide, tipsOn, setTips } from './ui/guide';
import { showWelcome, markWelcomed } from './ui/welcome';
import { icon, MARK } from './ui/icons';
import { startPad } from './core/pad';
import { startPeek } from './ui/peek';
// Last, so the hubs and the learning layer's chrome win over the older top-bar rules.
import './styles/learn.css';
// The Dreamcast skin re-points every token and primitive: it must come after all of them.
import './styles/dc.css';
// The hubs' names (after dc.css, which made them icons only).
import './styles/dc-nav.css';
import './styles/dc-polish.css';
// The phone layer, last: safe areas, the visible height, touch taps (desktop doesn't move).
import './styles/mobile.css';

/* ── Boot ───────────────────────────────────────────────────────────────── */
const bootTip = document.getElementById('boot-tip')!;
bootTip.textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
const bootBar = document.querySelector('.boot-bar i') as HTMLElement;
const bootStep = document.getElementById('boot-step');
const bootN = document.getElementById('boot-n');
/** Progress, and the step it is on (the bar says how far; the label says what is happening). */
const setBoot = (p: number, step?: string, n?: number) => {
  bootBar.style.width = Math.round(p * 100) + '%';
  if (step && bootStep) bootStep.textContent = step;
  if (n && bootN) bootN.textContent = `${n} / 4`;
};

let engineOrNull: Engine | null = null;
try { engineOrNull = new Engine(document.getElementById('gl') as HTMLCanvasElement); } catch (e) {
  bootTip.textContent = 'This browser can’t draw the game’s 3D graphics (WebGL). Try a recent Chrome, Firefox or Safari, with hardware acceleration switched on.';
  bootTip.style.color = '#EE7D69';
  throw e;
}
const engine: Engine = engineOrNull;
(window as unknown as { __structs: unknown }).__structs = { engine, notify, navigate: (p: string) => navigate(p), screens: () => screens, store, live, wallet, txq, empire, pow, replicants, step: (s: number) => engine.advance(s) };

type RouteName = 'live' | 'helion' | 'galaxy' | 'planet' | 'turn' | 'sim' | 'codex' | 'combat' | 'grid' | 'command' | 'ops' | 'forge' | 'comms' | 'intel' | 'economy' | 'guild' | 'academy' | 'lobby' | 'watch' | 'war' | 'sunrise' | 'mastery';
const screens: Partial<Record<RouteName, Screen>> = {};
/* Fetch on first visit. Constructors wait until the old screen has exited. */
const LOADERS: Record<RouteName, () => Promise<() => Screen>> = {
  live: () => import('./screens/voyage').then(m => () => new m.VoyageScreen(engine, navigate)),
  helion: () => import('./screens/helion').then(m => () => new m.HelionScreen(engine, navigate, () => !!wallet.active?.playerId)),
  galaxy: () => import('./screens/galaxy').then((m) => () => new m.GalaxyScreen(engine, navigate)),
  planet: () => import('./screens/planet').then((m) => () => new m.PlanetScreen(engine, navigate)),
  turn: () => import('./screens/battle/turn').then(m => () => new m.TurnScreen(engine)),
  sim: () => import('./screens/battle/battle').then((m) => () => new m.BattleScreen(engine, navigate)),
  codex: () => import('./screens/codex').then((m) => () => new m.CodexScreen(engine, navigate)),
  combat: () => import('./screens/combat').then((m) => () => new m.CombatScreen(engine, navigate)),
  grid: () => import('./screens/grid').then((m) => () => new m.GridScreen(engine, navigate)),
  command: () => import('./screens/command').then((m) => () => new m.CommandScreen(engine, navigate)),
  ops: () => import('./screens/ops').then((m) => () => new m.OpsScreen(engine, navigate)),
  forge: () => import('./screens/forge').then((m) => () => new m.ForgeScreen(engine, navigate)),
  comms: () => import('./screens/comms').then((m) => () => new m.CommsScreen(engine, navigate)),
  intel: () => import('./screens/intel').then((m) => () => new m.IntelScreen(engine, navigate)),
  war: () => import('./screens/war').then(m => () => new m.WarScreen(engine)),
  sunrise: () => import('./screens/sunrise').then(m => () => new m.SunriseScreen(engine)),
  mastery: () => import('./screens/mastery').then(m => () => new m.MasteryScreen(engine)),
  watch: () => import('./screens/watch').then(m => () => new m.WatchScreen(navigate)),
  guild: () => import('./screens/guild').then((m) => () => new m.GuildScreen(engine, navigate)),
  economy: () => import('./screens/economy').then((m) => () => new m.EconomyScreen(engine, navigate)),
  academy: () => import('./screens/academy').then((m) => () => new m.AcademyScreen(engine, navigate)),
  lobby: () => import('./screens/lobby/lobby').then((m) => () => new m.LobbyScreen(engine, navigate)),
};

/* ── Router ─────────────────────────────────────────────────────────────── */
let current: { name: RouteName; screen: Screen; key: string; url:string } | null = null;
let switching = false;
let entering: Screen | null = null;
let pending: string | null = null;
// Start the import during the fade and handle an early rejection even
// if navigation changes before we reach the awaiting route.
function prepare(name:RouteName) {
  const load=withStyles(name,LOADERS[name]);
  void load.catch(()=>{});
  return load;
}
let openingScreen:{name:RouteName;load:ReturnType<typeof prepare>} | undefined;
function approach() {
  const route=currentRoute();
  if (!/^\/(live|helion)(\/|$)/.test(route)) return;
  const {name}=parse(route);
  openingScreen={name,load:prepare(name)};
}
/** A URL the entering screen rewrote itself to (replaceRoute during enter). */
let replaced: string | null = null;

function parse(path: string): { name: RouteName; params: Record<string, string> } {
  const parts = normalizeRoute(path).slice(1).split('/').filter(Boolean);
  const [head, arg] = parts;
  if (head === 'live') return { name:'live', params:arg ? { player:arg,...(parts[2]?{unit:parts[2]}:{}) } : {} };
  if (head === 'helion') return { name: 'helion', params: {} };
  if (head === 'planet' && arg) return { name: 'planet', params: { id: arg } };
  if (head === 'player' && arg) return { name: 'planet', params: { player: arg } };
  if (head === 'war') return { name: 'war', params: { op: arg || '', entry: parts[2] || '', hash: location.hash.slice(0, 49153) } };
  if (head === 'sunrise') return { name: 'sunrise', params: {} };
  if (head === 'mastery') return { name:'mastery', params:{ station:arg || '', machine:parts[2] || '',
    code:location.hash.startsWith('#run=') ? location.hash.slice(5, 202006) : '' } };
  if (head === 'turn' && !arg && location.hash.startsWith('#crew=')) {
    return { name: 'turn', params: { code: readInvite(location.hash)?.code || 'invalid', invite: location.hash.slice(0, MAX_TURN_CODE + 671) } };
  }
  if (head === 'turn') {
    // Keep shared local battle orders in a fragment, out of HTTP requests.
    const code = location.hash.startsWith('#play=') ? location.hash.slice(6, 7 + MAX_TURN_CODE) : arg;
    return { name: 'turn', params: { code: parts.length > 2 || arg && code !== arg ? 'invalid' : code ?? 'intercept' } };
  }
  if (head === 'sim' && !arg && location.hash.startsWith('#replay=')) return { name: 'sim', params: { code: location.hash.slice(8, 200009) } };
  if (head === 'sim') return { name: 'sim', params: arg ? { code: arg } : {} };
  if (head === 'codex') return { name: 'codex', params: arg ? { type: arg } : {} };
  if (head === 'combat') {
    const pick = parts.slice(2).join('/');
    return { name: 'combat', params: arg === 'by' && parts[2] ? { by: parts[2] } : arg ?
      { hash: arg, ...(pick === 'e' ? { engage: '1' } : pick ? { pick } : {}) } : {} };
  }
  if (head === 'grid') return { name: 'grid', params: {} };
  if (head === 'lobby') return { name: 'lobby', params: {} };
  // The commander's own screens: /command[/<playerId>], /ops[/<tab>], /forge[/<Msg>], /comms[/<room>], /intel[/<tab>[/<arg>]]
  if (head === 'command') return { name: 'command', params: arg ? { player: arg, ...(parts[2] ? { struct:parts[2] } : {}) } : {} };
  if (head === 'ops') return { name: 'ops', params: arg ? { tab: arg } : {} };
  if (head === 'forge') return { name: 'forge', params: arg ? { msg: arg } : {} };
  if (head === 'comms') return { name: 'comms', params: arg ? { room: decodeURIComponent(parts.slice(1).join('/')) } : {} };
  if (head === 'watch') return { name: 'watch', params: { tab: arg || '', view: parts[2] || '',
    ...(arg === 'report' ? { brief: location.hash.slice(0, 4104) } : {}) } };
  if (head === 'guild') return { name: 'guild', params: arg ? { guild: arg } : {} };
  if (head === 'economy') return { name: 'economy', params: { ...(arg ? { tab: arg } : {}), ...(parts[2] ? { arg: parts[2] } : {}) } };
  // /academy/<track>/<lesson>, or /academy/glossary/<word…> (a multi-word search, in segments or encoded).
  if (head === 'academy') return { name: 'academy', params: { ...(arg ? { track: arg } : {}), ...(parts[2] ? { lesson: safeDecode(parts.slice(2).join(' ')) } : {}) } };
  if (head === 'intel') return { name: 'intel', params: { ...(arg ? { tab: arg } : {}), ...(parts[2] ? { arg: parts[2] } : {}) } };
  return { name: 'galaxy', params: arg ? { focus: arg } : {} };
}

export function navigate(path: string) { goTo(path); }

function safeDecode(s: string) { try { return decodeURIComponent(s); } catch { return s; } }

async function route(fallback?:'helion'|'live') {
  if (switching) { pending = currentRoute(); return; }
  switching = true;
  try {
    const url=location.href, destination=currentRoute();
    const { name, params } = parse(destination);
    const key = name + JSON.stringify(params);
    if (current && current.key === key) return;
    const sameScreen = current && current.name === name;
    closeGuide();
    document.querySelector('.more-menu')?.remove();
    // Fetch during the fade. Keep the current world until the next
    // screen's code and styles are available, even on a dropped connection.
    const load = !screens[name] && (openingScreen?.name===name ? openingScreen.load : prepare(name));
    openingScreen=undefined;
    if (current && !sameScreen) await fade(true);
    let create:(()=>Screen)|undefined;
    if (load) {
      const note = h('div', { class: 'dc-now-loading', 'aria-hidden': 'true' }, 'NOW LOADING');
      const t = setTimeout(() => document.body.appendChild(note), 300);
      try { create = await load; }
      catch (error) {
        // Leave the requested destination in place while a missing chunk
        // checks for a release. Going back must cancel this recovery.
        if (await (releaseChecks.get(error as object) ?? checkRelease())) return;
        if (pending || location.href!==url) { await fade(false); return; }
        // The installed icon has no explicit destination. Try the other
        // playable opening once if only that scene is available offline.
        if (!current && fallback) {
          pending='/'+fallback;
          history.replaceState(history.state,'',withBase(pending)+location.search+location.hash);
          return;
        }
        if (!current) throw error;
        history.replaceState(null,'',current.url);
        toast('Signal lost. Reconnect to open that view.', 'enemy');
        await fade(false);
        return;
      } finally { clearTimeout(t); note.remove(); }
    }
    // Back or an in-place game URL change can win even a successful
    // download. Don't tear down the world the player decided to keep.
    if (currentRoute()!==destination) {
      pending=currentRoute();
      await fade(false);
      return;
    }
    setPageMeta(describeRoute(name, params));
    if (current) {
      engine.exitScreen();
      clearScreenUi();
    }
    if (name === 'helion' || current?.name === 'helion') holdNotices(name === 'helion');
    if (create) screens[name] = create();
    const screen = screens[name]!;
    engine.setScreen(screen);
    entering = screen;
    replaced = null;
    // Leaving the opening for the main menu is distinct from a link to the map.
    await screen.enter(name === 'galaxy' && current ? { ...params, fromGame: current.name } : params);
    entering = null;
    // The screen may have rewritten its URL while opening (codex entry, attack): that's the route now.
    // Only its own rewrite counts; a real navigation meanwhile is queued in pending and entered next.
    const now = replaced ? parse(replaced) : null;
    replaced = null;
    current = { name, screen, url:now ? location.href : url, key: now && now.name === name ? name + JSON.stringify(now.params) : key };
    setActiveNav(name);
    if (!sameScreen) { engine.materialize(); riseIn(); }
    await fade(false);
    // The Academy counts screens seen; a screen opened for the first time explains itself.
    academy.visit(currentRoute());
    // (The Academy explains itself; its card is one ? away.)
    if (!sameScreen && name !== 'academy' && name !== 'mastery' && name !== 'helion' && name !== 'live') showGuide(name, currentRoute(), navigate);
    // A screen loaded fine: a later chunk failure (a new deploy) may reload once again.
    try { sessionStorage.removeItem('structs.reloaded'); } catch { /* ignore */ }
  } catch (e) {
    console.error(e);
    // Also detach a half-entered screen before the next navigation.
    try { engine.exitScreen(); } catch { /* best effort */ }
    entering = null;
    clearScreenUi();
    holdNotices(false);
    current = null;
    refitTopbar();
    toast('Could not open that screen: ' + String((e as Error).message || e), 'enemy', 5000);
    await fade(false);
  } finally {
    switching = false;
    if (pending) { pending = null; await route(); }
  }
}

function clearScreenUi() {
  document.querySelectorAll('#ui > .screen, .banner, .tooltip').forEach((n) => n.remove());
}

/* ── Top bar ────────────────────────────────────────────────────────────── */
/* Six hubs hold every screen (src/ui/hubs.ts); the Academy, Find, chat, the vault and your moves
 * sit on the right; status and client tools fold into one dot and a More menu (the pro status
 * bar in settings spells the links and the block out again). */
let hubNav: HubNav | null = null;
function setActiveNav(_name: RouteName) { hubNav?.setActive(currentRoute()); refitTopbar(); }
/** Re-fit the bar (buildTopbar sets it): which hub is active changes its width when only that one is named. */
let refitTopbar = () => {};

function buildTopbar() {
  // Helion hides the shell. Keep subscriptions and alerts running, but paint
  // each changed chip only once, with its latest state, when it returns.
  const hidden = () => current?.name === 'live' || current?.name === 'helion';
  const waiting = new Set<() => void>();
  const inShell = (paint: () => void) => () => { if (hidden()) waiting.add(paint); else paint(); };
  const mark = h('div', { class: 'brand-mark', html: MARK });
  const brand = h('a', { class: 'brand', href: '/galaxy', title: 'Structs: the galaxy map' }, mark, h('span', { class: 'brand-name' }, 'STRUCTS'));
  // A detour from the harbor keeps its return in the existing header slot.
  const paintReturn=inShell(()=>{
    const a=wallet.active, shift=savedShift();
    const back=shift && a && a.playerId===shift.pilot && a.index===shift.account && a.address===shift.address &&
      !/^\/(live|galaxy|helion)(\/|$)/.test(currentRoute());
    brand.setAttribute('href',withBase(back?'/live':'/galaxy'));
    brand.title=back?'Return to Helion':'Structs: the galaxy map';
    brand.lastElementChild!.textContent=back?'‹ Helion':'STRUCTS';
  });
  wallet.onChange(paintReturn);
  window.addEventListener('structs:navigate',paintReturn);
  window.addEventListener('popstate',paintReturn);
  paintReturn();
  // The home planet's view is My Base's own, so it lights the Base hub.
  const homePlanet = () => { const pid = wallet.active?.playerId; return (pid && empire.players.get(pid)?.planetId) || null; };
  hubNav = buildHubNav(() => togglePalette(navigate), homePlanet);
  // The commander loads after the first paint: when the home planet becomes known (or changes), the
  // highlight follows, the menu staying as it is. Only then: the top bar fits itself on the first
  // paint, and an early extra pass at it settled some routes one stage tighter.
  let knownHome: string | null = null;
  empire.onChange(inShell(() => { const h = homePlanet(); if (h === knownHome) return; knownHome = h; hubNav?.setActive(currentRoute(), false); }));

  // The Academy: the way in for anyone new, with how far along they are.
  const acad = h('a', { class: 'tb-academy', href: '/academy', title: 'Academy: short lessons on strategy, economics and technology, with XP', onclick: () => audio.play('select') });
  const paintAcad = inShell(() => {
    acad.classList.toggle('active', currentRoute().startsWith('/academy'));
    acad.replaceChildren(h('span', { class: 'tb-ico', html: icon('academy') }), h('span', { class: 'tb-academy-label' }, 'Academy'), h('span', { class: 'tb-academy-n' }, `${academy.doneCount}/${academy.total}`));
  });
  academy.onChange(paintAcad); paintAcad();
  window.addEventListener('structs:navigate', paintAcad); window.addEventListener('popstate', paintAcad);

  // Find: names, ids, addresses, screens and verbs, all in the command line.
  const findBtn = h('button', { class: 'tb-btn tb-find', title: 'Find a player, planet, screen or command (⌘K or /)', 'aria-label': 'Find', onclick: () => togglePalette(navigate) },
    h('span', { class: 'tb-ico', html: icon('find') }), h('span', { class: 'tb-find-label' }, 'Find'));

  // The links: one dot for everyone, each link spelled out in the pro status bar.
  const linkDot = h('span', { class: 'dot pulse' });
  const linkText = h('span', null, 'Linking');
  const link = h('div', { class: 'link-state warn', title: 'Live reports' }, linkDot, linkText);
  const grassDot = h('span', { class: 'dot' });
  const grassPill = h('button', { class: 'link-state grass-pill warn', title: 'GRASS — the guild event stream', onclick: () => navigate('/intel/activity') }, grassDot, h('span', null, 'Grass'));
  const heightEl = h('span', { class: 'num' }, '—');
  const clock = h('div', { class: 'blockclock', title: 'Current block height' }, h('span', { class: 't-label' }, 'Block'), heightEl);
  const conn = h('button', { class: 'tb-conn warn', 'aria-label': 'Connection', onclick: () => navigate('/ops/health') }, h('span', { class: 'dot' })) as HTMLButtonElement;
  let height = 0;
  const paintConn = () => {
    const liveState = live.state, grassState = grass.state;
    const ok = liveState === 'live';
    conn.className = 'tb-conn ' + (ok ? 'ok' : liveState === 'connecting' ? 'warn' : 'bad');
    conn.title = (ok ? 'Connected to the galaxy' : liveState === 'connecting' ? 'Connecting to the galaxy…' : 'Can’t reach the galaxy right now')
      + (height ? ` · block ${height.toLocaleString('en-US')} (a new one every ~${live.blockTime.toFixed(1)} s)` : '')
      + ` · event stream ${grassState === 'live' ? 'live' : grassState === 'down' ? 'down' : 'connecting'} · click for system health`;
  };
  live.onState(inShell(() => {
    const st = live.state;
    link.className = 'link-state ' + (st === 'live' ? 'ok' : st === 'connecting' ? 'warn' : 'bad');
    linkText.textContent = st === 'live' ? 'Live' : st === 'connecting' ? 'Linking' : 'Offline';
    paintConn();
  }));
  grass.onState(inShell(() => {
    const st = grass.state;
    grassPill.className = 'link-state grass-pill ' + (st === 'live' ? 'ok' : st === 'down' ? 'bad' : 'warn');
    const fo = grass.failedOver;
    grassPill.title = `GRASS ${st}${grass.guildId ? ' · ' + store.guildName(grass.guildId) : ''} — the guild event stream${fo ? ` (${store.guildName(fo.guildId)}’s server ${fo.url} is not answering)` : ''}`;
    paintConn();
  }));
  const paintBlock = inShell(() => {
    heightEl.textContent = height.toLocaleString('en-US');
    if (live.height) { clock.classList.remove('tick'); void clock.offsetWidth; clock.classList.add('tick'); }
    paintConn();
  });
  live.onBlock((b) => { height = b.height; paintBlock(); });
  lcd.latestHeight().then((r) => { if (!live.height) { height = r.height; paintBlock(); } }).catch(() => { /* live feed will fill it */ });

  window.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT' || !plainKey(e)) return;
    if (e.key === 'm' || e.key === 'M') toggleMute();
  });

  // Pinned commander: battery, grid status and ore at risk, one click from their world.
  const me = h('button', { class: 'me-chip', title: 'Your pinned commander' }) as HTMLButtonElement;
  me.addEventListener('click', () => { if (commander.id) navigate('/player/' + commander.id); });
  commander.onChange(inShell(() => {
    const st = commander.state;
    me.style.display = commander.id ? '' : 'none';
    if (!st) {
      me.title='Your pinned commander';
      me.replaceChildren(h('span', {class:'t-label c-hint'}, commander.id?pilotName(commander.id,'Finding pilot…'):''));
      return;
    }
    const name=displayName(st.name,pilotName(st.id,'Commander'));
    me.title = `${name} · ${st.charge} charge (builds need 8) · ${st.online ? 'Grid online' : 'Grid offline · Trade › Power'}${st.storedOre ? ` · ${st.storedOre} ore at risk · Refine into Alpha` : ''}`;
    me.replaceChildren(portrait(st.pfp, 'xs player', st.id), h('span', { class: 'me-name' }, name));
    if (!st.online) me.append(h('span', { class: 'chip enemy' }, 'Off'));
  }));

  const helpBtn = h('button', { class: 'tb-btn tb-help', title: 'What is this screen? (?)', 'aria-label': 'Help for this screen', onclick: () => toggleHelp(), html: icon('help') });
  const moreBtn = h('button', { class: 'tb-btn tb-more', title: 'More: manual, settings, sound, picture', 'aria-label': 'More', 'aria-haspopup': 'menu', onclick: () => toggleMore(moreBtn) }, h('span', { html: icon('more') })) as HTMLButtonElement;
  window.addEventListener('keydown', (e) => { if ((e.target as HTMLElement)?.tagName !== 'INPUT' && plainKey(e) && (e.key === 'p' || e.key === 'P')) void snap(); });
  window.addEventListener('keydown', (e) => {
    if (isTyping(e)) return;
    if (e.key === '?' && current?.name !== 'helion') toggleHelp();
    if (e.key === 'Escape') {
      // Closing the manual is all this Escape does, when the manual is the window on top
      // (the screen behind keeps its selection; a window above the manual takes its own Escape).
      const modals = document.querySelectorAll('.modal-back');
      const top = modals[modals.length - 1];
      if (top?.classList.contains('help-back')) { top.remove(); e.stopImmediatePropagation(); }
      closeGuide(); document.querySelector('.more-menu')?.remove();
    }
  });
  // The vault: who you are, and whether you can sign.
  const walletChip = h('button', { class: 'wallet-chip', title: 'Vault (V)', onclick: () => { audio.play('select'); if (wallet.state === 'empty') navigate('/lobby'); else openVault(); } }) as HTMLButtonElement;
  const paintWallet = inShell(() => {
    const st = wallet.state;
    const a = wallet.active;
    const sp = a?.playerId ? store.players.get(a.playerId) : undefined;
    walletChip.className = 'wallet-chip ' + st;
    const lock = `<svg class="lock" viewBox="0 0 12 12"><rect x="2" y="5" width="8" height="6" fill="currentColor"/><path d="M4 5V3.5a2 2 0 0 1 4 0${st === 'unlocked' ? 'V3' : 'V5'}" stroke="currentColor" stroke-width="1.3" fill="none"/></svg>`;
    // Not a lock (that means "needs a commander" on the hub tiles): a person joining.
    if (st === 'empty') { walletChip.innerHTML = icon('join', 16); walletChip.append(h('span', { class: 'nm' }, 'Enlist')); walletChip.title = 'Make your free commander and start playing (V)'; walletChip.setAttribute('aria-label', 'Enlist'); return; }
    walletChip.removeAttribute('aria-label');
    const name=displayName(sp?.name,displayName(a?.label,'Commander'));
    walletChip.replaceChildren(portrait(sp?.pfpClientRenderAttributes, 'xs', a?.address || ''), h('span', { class: 'nm' }, name));
    walletChip.insertAdjacentHTML('beforeend', lock);
    walletChip.title = st === 'unlocked' ? 'Vault open · Signing as ' + name + ' (V)' : 'Vault locked — click to unlock (V)';
  });
  wallet.onChange(paintWallet); store.onCore(paintWallet); paintWallet();
  // Moves: the queue and the hashers at a glance; click for the dock.
  const opsChip = h('button', { class: 'ops-chip', title: 'Moves in progress and proofs at work (Q)', onclick: () => openOps() }) as HTMLButtonElement;
  const paintOps = inShell(() => {
    const active = txq.active.length;
    const failed = txq.jobs.filter((j) => j.status === 'failed' && Date.now() - j.updatedAt < 120_000).length;
    const hashing = pow.active.filter((t) => t.status === 'hashing').length;
    opsChip.className = 'ops-chip' + (failed ? ' fail' : active ? ' busy' : hashing ? ' hash' : '');
    opsChip.style.display = wallet.state === 'empty' && !active ? 'none' : '';
    opsChip.replaceChildren(...kids(
      h('i', { class: 'glyph' }), h('span', null, 'Moves'), active ? h('span', { class: 'n' }, String(active)) : null,
      hashing ? h('span', { class: 'n c-secondary' }, fmtRate(pow.rate).replace(' ', '')) : null,
    ));
  });
  txq.onChange(paintOps); pow.onChange(paintOps); wallet.onChange(paintOps);
  window.addEventListener('structs:help', () => toggleManual(navigate));
  window.addEventListener('structs:settings', () => openSettings(engine));
  window.addEventListener('structs:mute', () => toggleMute());
  window.addEventListener('structs:expert', () => { const on = !document.body.classList.contains('expert'); setExpert(engine, on); toast(on ? 'Expert mode on' : 'Expert mode off', 'player', 1800); });
  // ⌘K / Ctrl-K anywhere (even in a field) opens the command line.
  window.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); togglePalette(navigate); } }, true);
  window.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA' || !plainKey(e)) return;
    if (e.key === '/' ) { e.preventDefault(); togglePalette(navigate); }
    if (current?.name === 'helion') return;
    if (current?.name !== 'live' && (e.key === 'q' || e.key === 'Q')) openOps();
    if (e.key === 'c' || e.key === 'C') commsDock.toggle();
    if (e.key === 'v' || e.key === 'V') {
      if (current?.name==='live' && wallet.state==='empty') navigate('/lobby');
      else openVault();
    }
  });
  // Comms: the slide-out chat with its unread badge (C toggles it).
  const commsDock = mountCommsDock(navigate);
  const cluster = h('div', { class: 'status-cluster' },
    acad, findBtn, commsDock.button, walletChip, opsChip, me,
    h('div', { class: 'x-only x-contents' }, link, grassPill, clock), conn, helpBtn, noticeBell(), moreBtn);
  const bar = h('div', { class: 'topbar' }, brand, hubNav.el, cluster);
  document.body.appendChild(h('div', { class: 'shell' }, bar));
  // The hubs keep their words while they fit beside whatever the right side holds (it grows with a
  // commander's chips): first everything tightens, then the hubs go to icons, then the extras step back.
  // Re-fit when the window or the right side changes size. fit() always lands on the same stage for
  // the same contents, so the resize its own stage change causes settles after one more pass.
  let fitQueued = 0;
  const fit = () => {
    fitQueued = 0;
    if (hidden()) return;
    for (const st of ['', 'tight', 'icons', 'min']) { bar.dataset.fit = st; if (hubNav!.el.scrollWidth <= hubNav!.el.clientWidth + 1) break; }
  };
  const queueFit = () => { if (!fitQueued) fitQueued = requestAnimationFrame(fit); };
  refitTopbar = () => {
    if (hidden()) return;
    safeEach(waiting, (paint) => paint());
    waiting.clear();
    queueFit();
  };
  window.addEventListener('resize', queueFit);
  new ResizeObserver(queueFit).observe(cluster);
  void document.fonts?.ready.then(queueFit);
  queueFit();
}

/** A new screen's panels rise into place as the fade lifts (dc-nav.css): only what is there on
 * arrival, so later repaints never replay it. */
let riseTimer = 0;
function riseIn() {
  document.body.classList.add('screen-rise');
  clearTimeout(riseTimer);
  riseTimer = window.setTimeout(() => document.body.classList.remove('screen-rise'), 900);
}

function toggleMute() {
  audio.toggle();
  document.querySelector('.more-menu')?.remove();
}

async function snap() {
  const blob = await engine.capture();
  if (!blob) { toast('Capture failed', 'warn'); return; }
  const a = h('a', { href: URL.createObjectURL(blob), download: `structs-${currentRoute().replace(/[^a-z0-9-]+/gi, '-').replace(/^-|-$/g, '') || 'deck'}-${Date.now()}.png` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  audio.play('confirm');
  toast('Picture saved', 'player', 1400);
}

/** The More menu: help, the glossary, the tour, settings, sound, a picture of the view. */
/** Closes the open More menu (and its listeners); `back` hands focus to ⋯. */
let closeMore: ((back: boolean) => void) | null = null;
function toggleMore(anchor: HTMLElement) {
  const open = document.querySelector('.more-menu');
  if (open) { if (closeMore) closeMore(true); else open.remove(); return; }
  audio.play('select');
  // A picture and a name per row; what each does is in its title. A key shortcut shows as a cap.
  // A row closes the menu and hands focus back to ⋯ first, so a pad's next press starts there (a
  // window the row opens takes focus for itself).
  const item = (ico: string, label: string, hint: string, run: () => void, key = '') => h('button', { class: 'mm-item', role: 'menuitem', title: hint, onclick: () => { close(true); run(); } },
    h('span', { class: 'mm-ico', html: icon(ico, 18) }), h('span', { class: 'mm-label' }, label), key ? h('kbd', { class: 'mm-hint' }, key) : h('span'));
  const phoneOnly = (el: HTMLElement) => { el.classList.add('phone-only'); return el; };
  // A switch reads as a switch: the name, then an on/off pill (the state, not the action).
  const toggleItem = (ico: string, label: string, on: boolean, hint: string, run: () => void) => h('button', { class: 'mm-item', role: 'menuitemcheckbox', 'aria-checked': String(on), title: hint, onclick: () => { close(true); run(); } },
    h('span', { class: 'mm-ico', html: icon(ico, 18) }), h('span', { class: 'mm-label' }, label), h('span', { class: 'mm-switch' + (on ? ' on' : '') }, on ? 'On' : 'Off'));
  // tabindex -1: a click on the menu's own gaps or separators focuses the menu, not the page, so
  // the focus-leaving check below doesn't take it for a click away.
  const menu = h('div', { class: 'more-menu panel', role: 'menu', tabindex: -1 },
    // On a phone the top bar keeps only the hubs, the vault and More: the Academy and chat come here.
    phoneOnly(item('academy', 'Academy', 'Lessons on strategy, economics and technology', () => navigate('/academy'))),
    phoneOnly(item('chat', 'Chat', 'Talk with your guild', () => navigate('/comms'))),
    item('help', 'Help', 'What this screen is, and three things to try', () => toggleHelp(), '?'),
    item('find', 'Find', 'A player, planet, place or word', () => togglePalette(navigate), '/'),
    item('book', 'Manual', 'The field manual: everything, in tabs', () => toggleManual(navigate)),
    item('academy', 'Glossary', 'Every game word, explained', () => navigate('/academy/glossary')),
    item('star', 'Welcome', 'Where to start', () => showWelcome(navigate)),
    toggleItem('check', 'Tips', tipsOn(), tipsOn() ? 'Screen tips on: a card on each new screen' : 'Screen tips off: press ? on any screen', () => { setTips(!tipsOn()); toast(tipsOn() ? 'Tips on' : 'Tips off · ? for help', 'player', 2600); }),
    h('div', { class: 'mm-sep' }),
    item('gear', 'Settings', 'Sound, picture, alerts', () => openSettings(engine)),
    toggleItem('terminal', 'Expert', document.body.classList.contains('expert'), 'Expert mode: chain links, block numbers and raw details', () => {
      const on = !document.body.classList.contains('expert');
      setExpert(engine, on);
      toast(on ? 'Expert mode on' : 'Expert mode off', 'player', 2600);
    }),
    toggleItem(audio.muted ? 'mute' : 'sound', 'Sound', !audio.muted, 'Sound on or off (M)', () => toggleMute()),
    item('play', 'Picture', 'Save a picture of the screen', () => void snap(), 'P'),
    item('health', 'Health', 'System health: every connection, measured', () => navigate('/ops/health')));
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.right = Math.max(8, window.innerWidth - r.right) + 'px';
  const away = (e: Event) => { if (!menu.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(false); };
  document.addEventListener('pointerdown', away, true);
  // Keys and the pad stay inside: focus starts on the first row, the arrows (the d-pad) step to the
  // nearest row that way (across too, where a short screen lays it out in two columns) and wrap at
  // the ends, Escape (B) closes it and hands focus back to ⋯, and focus leaving it closes it.
  const rows = () => [...menu.querySelectorAll<HTMLElement>('.mm-item')].filter((el) => el.offsetParent !== null);
  const close = (back: boolean) => {
    if (closeMore === close) closeMore = null;
    const had = menu.isConnected;
    menu.remove(); document.removeEventListener('pointerdown', away, true);
    if (back && had) anchor.focus({ preventScroll: true });
  };
  closeMore = close;
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
    const dir = ({ ArrowDown: [0, 1], ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] } as Record<string, [number, number]>)[e.key];
    if (!dir) return;
    e.preventDefault(); e.stopPropagation();
    const all = rows(), cur = document.activeElement as HTMLElement;
    if (!all.includes(cur)) { all[0]?.focus(); return; }
    const a = cur.getBoundingClientRect(), [dx, dy] = dir;
    let best: HTMLElement | null = null, bestScore = Infinity;
    for (const el of all) {
      if (el === cur) continue;
      const b = el.getBoundingClientRect();
      const x = b.left + b.width / 2 - (a.left + a.width / 2), y = b.top + b.height / 2 - (a.top + a.height / 2);
      const along = x * dx + y * dy, across = Math.abs(x * dy) + Math.abs(y * dx);
      if (along <= 4) continue;
      const score = along + across * 2;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    // Off an end: down wraps to the top, up to the bottom; across stays put.
    (best || (dy > 0 ? all[0] : dy < 0 ? all[all.length - 1] : cur)).focus();
    audio.play('hover', 0.5);
  });
  // Focus leaving for somewhere else closes it; leaving for nowhere (Tab past the last row) is
  // checked a frame later, once the browser has decided where focus went.
  menu.addEventListener('focusout', (e) => {
    const to = (e as FocusEvent).relatedTarget as Node | null;
    if (to) { if (!menu.contains(to) && !anchor.contains(to)) close(false); return; }
    requestAnimationFrame(() => { const at = document.activeElement; if (menu.isConnected && !menu.contains(at) && !anchor.contains(at)) close(false); });
  });
  rows()[0]?.focus({ preventScroll: true });
}

/** Help for where you are: the screen's guide card (the manual for anything without one). */
function toggleHelp() {
  if (document.querySelector('.guide-card')) { closeGuide(); return; }
  if (current) void showGuide(current.name, currentRoute(), navigate, true);
  else toggleManual(navigate);
}

/* ── Start ──────────────────────────────────────────────────────────────── */
/** A shortcut key on its own: not part of a system chord (Cmd/Ctrl+P, Cmd+M…), not auto-repeat,
 * and not typed into a field (a recovery phrase, a chat message). */
function plainKey(e: KeyboardEvent) { return !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat && !isTyping(e); }
function isTyping(e: KeyboardEvent) { const t = e.target as HTMLElement | null; return !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable); }

// A missed download on the road should not throw the pilot out of
// battle. Only recover by reloading when a newer release is available.
const buildId=document.documentElement.dataset.build;
const releaseChecks=new WeakMap<object,Promise<boolean|undefined>>();
window.addEventListener('vite:preloadError', event => {
  const error=(event as Event & {payload?:object}).payload;
  if (error && typeof error==='object')
    releaseChecks.set(error,checkRelease());
});
async function checkRelease() {
  if (!navigator.onLine || !buildId) return;
  const screen=current, url=location.href;
  try {
    if (sessionStorage.getItem('structs.reloaded')) return;
    const r=await fetch(asset('/'),{cache:'no-cache',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(3000)});
    const id=r.ok && /<html[^>]+data-build="([a-z0-9]+)"/.exec(await r.text())?.[1];
    if (id && id!==buildId && !pending && url===location.href && screen===current && !sessionStorage.getItem('structs.reloaded')) {
      sessionStorage.setItem('structs.reloaded','1');
      location.reload();
      return true;
    }
  } catch { /* keep the current scene */ }
}

async function boot() {
  // Old #/… links open the same screens at their path form.
  if (location.hash.startsWith('#/')) history.replaceState(null, '', withBase(normalizeRoute(location.hash)));
  interceptLinks();
  setBoot(0.1, 'Loading the game', 1);
  // Start the fonts together with saved state. A rejected font must never strand the boot screen.
  const fonts = Promise.allSettled(['900 10px "DC Display"', '500 14px "DC Text"', '800 14px "DC Text"']
    .map(font => document.fonts.load(font)));
  const fontDeadline = new Promise(resolve => setTimeout(resolve, 700));
  // Explicit flight links can download the scene during vault and
  // font restoration. Don't guess the root visitor's opening screen.
  approach();
  setBoot(0.3, 'Reading your last visit', 2);
  applySettings(engine, loadSettings());
  // Instant boot: last visit's roster paints first; the live read replaces it.
  store.onRosterRead = (snap) => { void saveRoster(snap).catch(()=>{ /* optional cache */ }); };
  void loadRoster<RawPlayer, RawFleet, RawGuild>().then(r => r ? store.hydrate(r) : undefined).catch(() => { /* no cache */ });
  onGuilds((list) => store.setGuildNames(list.map((g) => ({ id: g.id, name: g.meta?.name, tag: g.meta?.tag }))));
  void guilds().catch(() => { /* names fall back to ids */ });
  const grassOn = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_GRASS_URL !== 'off';
  if (grassOn) grass.start();
  if (grassOn) grass.on(undefined, (e) => empire.onGrass(e));
  live.start();
  // The guild session: members-only Guild API reads (src/chain/reader.ts), behind the scenes.
  session.start();
  narrateJobs((player,account)=>{
    if (current?.name!=='live') return false;
    (current.screen as import('./screens/voyage').VoyageScreen).showOrders(player,account);
    return true;
  });
  startAlerts();
  startMissions();
  // Forgetting the vault lets go of everything that acted for it.
  wallet.onForget(() => {
    notices.clear();
    // The session id an older version kept for its guild relay, if any.
    try { localStorage.removeItem('structs.relay.session'); } catch { /* ignore */ }
    void cache.clear('guild-api');
    void session.signOut();
    try { for (const k of Object.keys(sessionStorage)) if (k.startsWith('structs.guild.session')) sessionStorage.removeItem(k); } catch { /* ignore */ }
    void comms.forget();
    pow.resetForVault();
    replicants.resetDoctrine();
    commander.pin(null);
  });
  commander.owned = (pid) => empire.commands(pid);
  void empire; void pow; void replicants; void record;
  // The wallet's commander is the one whose vitals ride in the top bar, unless another was pinned.
  const pinOwn = () => { const pid = wallet.active?.playerId; if (pid && (!commander.id || wallet.byPlayer(commander.id))) { if (commander.id !== pid) commander.pin(pid); } };
  wallet.onChange(pinOwn); pinOwn();
  // A one-click vault opens itself; a signup the guild was still working on picks up again.
  await Promise.race([wallet.restore(), new Promise((r) => setTimeout(r, 5000))]).catch((e) => toast((e as Error).message, 'enemy', 9000, { label: 'Vault', run: () => openVault() }));
  wallet.onChange(resumeEnlist); resumeEnlist();
  // Choose an opening only on a cold visit to the site root. Replace that history
  // entry once, so Back, links to the map and explicit launch URLs stay predictable.
  let fallback:'live'|'helion'|undefined;
  if (currentRoute() === '/') {
    const { startIn } = loadSettings();
    const opening = startIn === 'auto'
      ? wallet.active?.playerId || commander.id ? 'live' : wallet.state === 'empty' ? 'helion' : ''
      : startIn === 'helion' || startIn === 'live' ? startIn : '';
    if (opening) {
      fallback=opening==='live'?'helion':'live';
      history.replaceState(history.state, '', withBase('/' + opening) + location.search + location.hash);
      approach();
    }
  }
  const helion = currentRoute() === '/helion';
  if (currentRoute() === '/live') bootTip.textContent = 'Your bridge follows the latest readings from your world.';
  if (helion) bootTip.textContent = 'On Helion the clock only moves when you give an order.';
  setBoot(0.45, helion ? 'Receiving the distress call' : 'Connecting to the galaxy', 3);
  if (wallet.state === 'locked' && txq.active.length) notify({ source: 'Orders', level: 'attention',
    text: 'Queued moves are waiting for your vault to unlock.', action: { label: 'Vault', run: () => openVault() } });
  void store.loadCore().catch((e) => { console.warn(e); notify({ source: 'System', level: 'attention', text: 'Live reports unavailable. Check the connection.', action: { label: 'Connection', run: () => navigate('/ops/health') } }); });
  // The bridge is a responsive DOM overlay. The voyage observes its
  // changing bounds, so a delayed typeface needn't hold up the first
  // draw or hide an incoming raid. Canvas screens still wait to measure.
  if (currentRoute() !== '/live') await Promise.race([fonts, fontDeadline]);
  buildTopbar();
  ui();
  engine.start();
  setBoot(0.6, helion ? 'Approaching Helion' : 'Drawing the galaxy', 4);
  window.addEventListener('popstate', () => void route());
  window.addEventListener('structs:navigate', () => void route());
  // A screen rewrote its URL in place: that is now the route being shown.
  window.addEventListener('structs:replace-route', (e) => {
    if (entering) { replaced = (e as CustomEvent<string>).detail; return; }
    if (!current) return;
    const { name, params } = parse((e as CustomEvent<string>).detail);
    if (name === current.name) {
      current.key = name + JSON.stringify(params);
      current.url = location.href;
    }
    academy.visit((e as CustomEvent<string>).detail);
    hubNav?.setActive(currentRoute(), false);
  });
  // A real attack anywhere on the chain: offer to watch it (at most one offer every 20 s).
  let lastOffer = 0;
  store.onFeed((item) => {
    if (item.kind !== 'attack' || item.replay || !item.hash || current?.name === 'combat' || current?.name === 'helion' || current?.name === 'live' || Date.now() - lastOffer < 20000) return;
    lastOffer = Date.now();
    notify({ source: 'Intel', level: 'ambient', text: item.text, action: { label: 'Watch battle', run: () => navigate('/combat/' + item.hash) } });
  });
  await route(fallback);
  setBoot(1, 'Ready');
  if (current?.name === 'helion' || current?.name === 'live' || document.querySelector('.title-overlay')) markWelcomed();
  // (Elsewhere, a newcomer finds the welcome from the Structs mark, the hubs or More › Welcome.)
  // Only when the title stepped aside on the galaxy itself, not because the galaxy is being left.
  window.addEventListener('structs:title-closed', () => { if (!switching && current?.name === 'galaxy' && parse(currentRoute()).name === 'galaxy') showGuide('galaxy', currentRoute(), navigate); });
  document.getElementById('boot')!.classList.add('done');
  setTimeout(() => { document.getElementById('boot')!.remove(); document.getElementById('seo')?.remove(); }, 350);
  // A controller plays the whole game: buttons become the keys every screen already knows.
  try { startPad(); } catch (e) { console.warn('[pad] no controllers here', e); }
  // A tap reads what a hover would (stat chips and icons explain themselves in their titles).
  startPeek();
  // Phones prepare only the visible and scouted pieces. An idle desktop
  // can use the same small steps to prepare the rest of the catalogue.
  const device = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (!window.requestIdleCallback || matchMedia('(pointer: coarse)').matches ||
    (device.deviceMemory ?? 8) <= 4 || device.connection?.saveData) return;
  const canWarm = () => !document.hidden && current && !current.screen.occluded;
  setTimeout(() => requestIdleCallback(async () => {
    if (!canWarm()) return;
    const { prepareHull } = await import('./gfx/hull/recipes').catch(() => ({ prepareHull: null }));
    if (!prepareHull) return;
    let next = 0;
    const build = (d: IdleDeadline) => {
      if (!canWarm()) return;
      if (d.timeRemaining() > 6 && prepareHull(STRUCT_TYPES[next].id)) next++;
      if (next < STRUCT_TYPES.length) requestIdleCallback(build);
    };
    requestIdleCallback(build);
  }), 1500);
}

const started=boot();
// Installed or not, the app shell works offline (production builds only; dev serves fresh files).
if ((import.meta as { env?: { PROD?: boolean } }).env?.PROD && 'serviceWorker' in navigator) {
  // A third-party script can hold window.load long after the first move.
  void started.then(async () => {
    const sw=navigator.serviceWorker;
    const url=location.origin+asset('/sw.js')+'?v='+buildId;
    // The first visit can load the whole scene before the worker takes
    // control. Only this build's worker should adopt those static files.
    const seed=()=>{
      if (sw.controller?.scriptURL!==url) return;
      sw.removeEventListener('controllerchange',seed);
      const files=performance.getEntriesByType('resource').map(r=>r.name)
        .filter(u=>u.startsWith(location.origin+asset('/')) && !/[?#]/.test(u) && /\/(assets|fonts|img|sound)\//.test(u));
      sw.controller.postMessage({visited:[...new Set(files)].slice(0,256)});
    };
    await sw.register(url);
    sw.addEventListener('controllerchange',seed);
    seed();
  }).catch(()=>{ /* offline storage is optional */ });
}
