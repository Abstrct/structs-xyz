/** A commander's first colony. All four chapters stay playable in parallel. */
import '../styles/landfall.css';
import { h, portrait, toast } from '../core/dom';
import { audio } from '../core/audio';
import { replaceRoute } from '../core/nav';
import { formatAlpha, formatPower, fmtDuration } from '../core/util';
import { live } from '../chain/live';
import { store } from '../chain/store';
import { lcd } from '../chain/lcd';
import { wallet } from '../wallet/wallet';
import { txq, type TxJob } from '../wallet/queue';
import { pow } from '../pow/pow';
import { empire, type PlayerState, type OwnedStruct } from '../game/empire';
import type { View } from './homeScene';
import type { HomeBriefing } from './homeBriefing';
import type { HomeDrill } from '../game/homeDrill';
import { lastVolley } from '../game/lastVolley';
import { observeHome, saveHome, recallFleet, recallReason, visitorCount, type Arrival } from '../game/homeworld';
import { enlisting } from '../game/enlist';
import { act, reservedSlots } from '../game/actions';
import { buildReason, focusTrack, ordersFor, powerReason, rigRun, sites, tracks, type Run, type Track } from '../game/landfall';
import { firstShipment, type Shipment } from '../game/depot';
import { validId } from '../game/depotId';
import { AMBITS, AMBIT_FLAG, AMBIT_NAME, STRUCT_TYPES, reachLabel, typeOf, weaponLabel } from '../data/catalogue';
import { fmtRate } from '../ui/orderFormat';
import { openTargets } from '../ui/targets';
import { openVault } from '../ui/vault';
import { icon } from '../ui/icons';
import { structPortrait } from '../gfx/hull/portrait';

const glyph = (id: string, size = 18) => h('span', { class: 'lf-icon', html: icon(id, size), 'aria-hidden': 'true' });
const picture = (id: number) => {
  const img = h('img', { alt: '', draggable: false });
  void structPortrait(id).then(src => { if (src) img.src = src; });
  return img;
};
const info = {
  mine: ['Extractor', 'mine'],
  refine: ['Refinery', 'alpha'],
  raid: ['Fleet', 'ship'],
  depot: ['Shipyard', 'trade'],
};
const siteName = (site: string) => {
  const [, zone, slot] = site.split(':');
  return zone + ' ' + (Number(slot) + 1);
};
const metric = (id: string, label: string, text: string, cls = '') => h('div', { class: 'lf-stat' }, glyph(id),
  h('span', null, label), h('b', { class: cls }, text));
const shipped = { select: 'Build or trade', build: 'Build ship', online: 'Power up', ship: 'Check bids', complete: 'Build or trade' };
const yardIntro = 'Build a ship here or buy one ready for duty from your guild’s Fleet Depot. Sell a ship to restock the depot and earn guild tokens.';
const pending = (p: PlayerState) => ordersFor(p, txq.jobs);
const moving = (jobs: TxJob[]) => jobs.some(j => j.msgs.some(m => m.typeUrl.endsWith('.MsgFleetMove')));
const deck = (p: PlayerState) => '/command/' + p.playerId;
const away = (p: PlayerState) => p.fleet?.status === 'away';
const fleet = (p: PlayerState) => [...p.structs.values()].filter(s => !s.destroyed && s.locationId === p.fleetId && s.typeId !== 1);
const ready = (s: OwnedStruct) => s.online && s.built;
const btn = (key: string, label: string, ico: string, run: () => void, off = false) =>
  h('button', { class: 'btn', 'data-k': key, disabled: off, onclick: () => { audio.play('select'); run(); } }, glyph(ico), label);
const copy = (title: string, words: string, primary: HTMLElement, more?: HTMLElement | HTMLElement[] | null, detail?: HTMLElement | null) => {
  primary.classList.add('solid');
  return h('div', { class: 'lf-brief hw-brief' }, h('div', { class: 'hw-message', 'aria-live': 'polite' }, h('h1', null, title), h('p', null, words), detail),
    h('div', { class: 'lf-actions' }, primary, more));
};

export class Landfall {
  readonly el = h('div', { class: 'lf' });
  private player = '';
  private track?: Track;
  private plan?: { type: number; site?: string };
  private expired = false;
  private claiming = false;

  private session = '';
  private arrival?: Arrival;
  private briefing?: HomeBriefing;
  private opening = false;
  private noBriefing = false;
  private entered = Date.now();
  private waitingForRead = true;
  private outbound = false;
  private workId = '';
  private pin = '';
  private wasAway = false;
  private returned = false;
  private lesson?: HomeDrill;
  private loadingLesson = false;
  view?: View;

  constructor(private nav: (path: string) => void, private repaint: () => void, start?: Track, readonly practice = false) {
    this.track = start;
  }

  leave() {
    this.briefing?.dispose();
    this.briefing = undefined;
  }

  /** Keep campaign reads and the transmission artwork off the practice flight. */
  private transmissions(p?: PlayerState) {
    if (this.briefing) {
      this.briefing.bind(p, this.arrival);
    } else if (!this.opening && !this.noBriefing) {
      this.opening = true;
      void import('./homeBriefing').then(({ HomeBriefing }) => {
        this.opening = false;
        if (!this.el.isConnected) return;
        this.briefing = new HomeBriefing(this.el, (t) => this.select(t));
        this.briefing.bind(this.player ? empire.commander ?? undefined : undefined, this.arrival);
      }, () => {
        // Keep the colony usable when the optional briefing cannot load.
        this.noBriefing = true;
        this.el.querySelector('[data-k=hw-brief]')?.remove();
      });
    }
  }

  private go(label: string, ico: string, path: string) { return btn('go:' + path, label, ico, () => this.nav(path)); }
  private select(t: Track) {
    this.track = t;
    this.plan = undefined;
    this.outbound = this.returned = false;
    if (!this.practice) replaceRoute('/command/' + t);
    this.repaint();
    this.focus();
  }
  private focus() {
    this.el.scrollTop = 0;
    const action = this.el.querySelector<HTMLElement>(this.plan ?
      '.lf-review select,.lf-review [aria-pressed=true],.lf-actions button:enabled' : '.lf-actions button:enabled');
    action?.focus({ preventScroll: true });
    const panel = this.el.querySelector<HTMLElement>('.lf-stage');
    if (action && panel && (action.getBoundingClientRect().bottom > Math.min(panel.getBoundingClientRect().bottom, this.el.getBoundingClientRect().bottom)
      || action.getBoundingClientRect().top < panel.getBoundingClientRect().top)) action.scrollIntoView({ block: 'nearest' });
  }

  /** The proof rate changes often. Don't remount the world beneath a touch. */
  work(p: PlayerState) {
    const output = this.el.querySelector('.hw-work');
    if (!output || this.player !== p.playerId) return;
    const job = [...pow.tasks.values()].find(j => j.playerId === p.playerId && j.objectId === this.workId && j.status !== 'done');
    output.textContent = !job ? '' : job.status === 'submitting' ? 'Submitting proof' :
      job.status === 'hashing' && job.rate ? 'Solving · ' + fmtRate(job.rate) :
      job.status === 'failed' ? 'Check puzzle in Ops' : '';
  }

  /** Only the small readouts follow the block clock. */
  tick(p: PlayerState) {
    const ch = this.el.querySelector('.lf-charge');
    if (ch) ch.textContent = String(Math.min(9999, empire.charge(p))) + (empire.charge(p) > 9999 ? '+' : '');
    if (!p.day) return;
    const left = Number(p.day.deadline) - live.now() / 1000;
    const clock = this.el.querySelector('.lf-clock');
    if (clock) clock.textContent = left > 0 ? fmtDuration(left) : 'Syncing';
    if (left <= 0 && !this.expired) { this.expired = true; this.repaint(); }
  }

  private render(scene: Omit<View, 'world'>, title: string, labels: Record<Track, string>, task: HTMLElement,
    hud: HTMLElement, kicker: string, extras?: HTMLElement) {
    const out = scene.flight === 'away' || scene.flight === 'preview';
    const t = this.track || 'mine';
    const station = (id: Track) => {
      const [label, icon] = info[id];
      return h('button', { class: 'hw-station hw-' + id, 'data-k': 'track:' + id, 'aria-pressed': String(t === id),
        onclick: () => { audio.play('tick'); this.select(id); } },
        h('span', { class: 'hw-pin' }, h('b', null, glyph(icon, 15), label), h('small', null, labels[id])));
    };
    const world = h('section', { class: 'hw-world ' + scene.flight, 'aria-label': 'Homeworld · ' + title },
      h('div', { class: 'hw-location' }, h('small', null, kicker), h('strong', { title }, title)),
      h('div', { class: 'hw-beacon', 'aria-hidden': 'true' }),
      out ? h('div', { class: 'hw-arc', 'aria-hidden': 'true', html:
        '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M45 34 Q56 1 78 17"/></svg>' }) : null,
      extras, ...tracks.map(station));
    this.view = { ...scene, world };
    this.el.dataset.track = t;
    if (!this.practice && !this.noBriefing) {
      const radio = btn('hw-brief', '', 'news', () => this.briefing?.open(), !this.briefing);
      radio.append(h('span', { class: 'hw-radio-name' }, 'Your shift'));
      radio.title = 'Your shift';
      radio.setAttribute('aria-label', 'Your shift');
      radio.setAttribute('aria-haspopup', 'dialog');
      hud.querySelector('.lf-tools')!.prepend(radio);
    }
    const shift = this.player && !this.plan && !this.outbound ? h('aside', { class:'hw-shift', 'aria-label':'Your shift' }) : null;
    // The same chain receipt that raised a warning can refresh this HUD.
    // Keep the original node and its expiry instead of restarting its timer.
    const warning = this.el.querySelector('.notice-urgent:not(:empty)');
    if (warning) (hud.querySelector('.lf-pilot + .lf-stats') ?? document.body).append(warning);
    this.el.replaceChildren(h('div', { class: 'lf-wrap' + (!this.player && !this.practice ? ' lf-guest' : '') },
      hud, world, h('section', { class: 'lf-stage' + (this.plan ? ' plan' : '') }, shift, task)));
  }

  private example(d?: HomeDrill) {
    const guest = !d;
    const model = (type: number, site = false) => ({ id: String(type), type, built: !site, online: !site, site });
    return {
      fleet: guest ? [model(1), model(3), model(4)] : d.escort ? [model(1), model(3)] : [model(1)],
      guards: [],
      pads: [model(14, !guest && !d.rig), model(15, !guest && !d.forge), model(3, !guest)].map(s => ({
        ...s, id: 'pad' + s.type, offshore: !guest && (s.type === 14 ? d.sea : s.type === 15 && !d.sea && d.rig),
      })),
    };
  }

  previewChapters() {
    this.plan = undefined;
    this.session = this.player = '';
    this.outbound = this.returned = this.wasAway = false;
    this.arrival = undefined;
    const t = this.track || 'mine';
    const [title, words] = ({
      mine: ['First landing', 'Build your base. Lead your first raid.'],
      refine: ['Light the forge', 'Six daily steps turn exposed ore into alpha, safe from raiders.'],
      raid: ['Cross the line', 'Command the fleet. Break the flagship. Take the ore. Bring your crew home.'],
      depot: ['Outfit your fleet', yardIntro],
    })[t];
    this.render({ ...this.example(), flight: 'home' }, 'Helion',
      { mine: 'Mine', refine: 'Alpha', raid: 'Raid', depot: shipped.select },
      copy(title, words, btn('hw-practice', 'Practice flight', 'play', () => this.nav('/command/practice')), this.go('Create droid', 'robot', '/lobby')),
      h('header', { class: 'lf-hud' }, h('b', { class: 'hw-tag' }, glyph('planet'), 'Homeworld'),
        h('div', { class: 'lf-tools' }, this.go('Academy', 'academy', '/academy'), btn('restore', 'Restore', 'key', () => openVault('restore')))),
      'Training world', h('button', { class: 'hw-sunrise', 'data-k': 'go:/sunrise', onclick: () => {
        audio.play('warp'); this.nav('/sunrise');
      } }, glyph('space', 23), h('span', null, h('small', null, 'Answer the call'), h('b', null, 'Black Sunrise'))));
    this.transmissions();
  }

  /** An isolated walk-through, including when entered with a real wallet. */
  drill() {
    if (!this.lesson) {
      if (this.loadingLesson) return;
      this.loadingLesson = true;
      void import('../game/homeDrill').then(({ HomeDrill }) => {
        this.lesson = new HomeDrill();
        if (this.el.isConnected) this.repaint();
      }, () => {
        this.loadingLesson = false;
        this.el.replaceChildren(btn('retry', 'Retry practice flight', 'refresh', () => this.repaint()), this.go('Exit', 'back', '/command'));
      });
      return;
    }
    const d = this.lesson, { station, title, text, action, alternate } = d.order;
    const t = this.track ??= station;
    const advance = (alt = false) => {
      audio.play(d.beat === 'launch' && !alt || d.beat === 'recall' ? 'warp' : alt ? 'tick' : 'confirm');
      d.advance(alt);
      this.track = d.order.station;
      this.repaint(); this.focus();
    };
    const labels = {
      mine: d.rig ? (d.sea ? 'Water 1' : 'Land 1') : 'Site',
      refine: d.forge ? (d.banked ? 'Secured' : 'Online') : 'Site',
      depot: d.escort ? 'Fitted' : 'Starfighter',
      raid: d.out || d.beat === 'launch' ? d.target : 'Home',
    };
    const focus = btn('drill-next', 'Go to ' + info[station][0], info[station][1], () => this.select(station));
    const task = t === station ? copy(title, text,
      btn(d.beat === 'plot' ? 'hw-preview' : 'drill-' + d.beat, action, info[t][1], () => advance()),
      alternate ? btn('drill-switch', alternate, 'replay', () => advance(true)) :
        d.done ? this.go(wallet.active?.playerId ? 'Homeworld' : 'Create droid', 'robot', wallet.active?.playerId ? '/command' : '/lobby') : null)
      : copy(info[t][0], ({
        mine: 'An extractor lifts ore from your planet. Missing a daily step resets the run.',
        refine: 'Refining turns ore into alpha. Raiders can steal stored ore before you finish.',
        raid: 'When the flagship leaves, the fleet can no longer defend your home.',
        depot: yardIntro,
      })[t], focus);
    const preview = d.beat === 'launch';
    this.render({ ...this.example(d), flight: d.out ? 'away' : preview ? 'preview' : d.done ? 'returning' : 'home' }, 'Helion', labels, task,
      h('header', { class: 'lf-hud' }, h('b', { class: 'hw-tag' }, glyph('academy'), 'Practice'),
        h('div', { class: 'lf-stats' }, metric('ore', 'Ore', String(d.ore)), metric('alpha', 'Alpha', String(+d.banked))),
        h('div', { class: 'lf-tools' }, this.go('Exit', 'back', '/command'))), 'Simulation · no orders',
      preview || d.out ? h('b', { class: 'hw-alert' }, preview ? 'Flight preview' : 'Fleet away') : undefined);
  }

  resume() {
    this.entered = Date.now();
    this.waitingForRead = true;
    this.repaint();
  }

  private observe(p: PlayerState) {
    const key = p.playerId + '/' + p.planetId;
    if (this.session !== key) {
      if (this.session) { this.track = undefined; this.plan = undefined; }
      this.session = key;
      this.pin = '';
      this.wasAway = away(p);
      this.returned = this.outbound = false;
      this.arrival = undefined;
      this.waitingForRead = true;
    }
    // Compare a cached arrival, then the first complete refresh. Orders
    // observed while playing belong to this visit, not the next recap.
    if (this.waitingForRead) {
      const arrival = observeHome(p);
      if (arrival) {
        this.arrival = arrival;
        if (arrival.returned) this.returned = true;
      }
      if (arrival || (p.readAt >= this.entered && p.planet && p.fleet && !document.hidden)) this.waitingForRead = false;
    } else saveHome(p);
    this.player = p.playerId;
    if (p.fleet) {
      if (this.wasAway && p.fleet.status === 'onStation' && p.fleet.locationId === p.planetId) {
        this.returned = true;
        audio.play('warp');
      }
      this.wasAway = away(p);
      if (this.wasAway) { this.returned = this.outbound = false; this.plan = undefined; }
    }
  }

  paint(p: PlayerState) {
    this.observe(p);
    const jobs = pending(p), now = live.now();
    const mine = rigRun(p, 'mine', jobs, now), refine = rigRun(p, 'refine', jobs, now);
    const shipment = firstShipment(p.playerId);
    const t = this.track ??= moving(jobs) ? 'raid' : focusTrack(p, mine, refine);
    const planet = p.planet?.Planet;
    const landing = !p.planetId || !planet || !p.fleet;
    const cmd = p.structs.get(p.fleet?.commandStruct || '');
    const f = fleet(p), escorts = f.filter(ready).length;
    const guard = [...p.structs.values()].filter(s => !s.destroyed && s.locationId === p.planetId && s.typeId === 19);
    const guns = guard.filter(ready).length;
    const visitors = visitorCount(p);
    const canPreview = !landing && t === 'raid' && !this.plan && !moving(jobs) && !away(p) && cmd && !cmd.destroyed && ready(cmd) && p.online;
    if (!canPreview) this.outbound = false;
    const unfinished = f.find(s => !s.built);
    this.workId = this.plan || landing ? '' : t === 'raid' && away(p) ? p.fleetId :
      t === 'mine' ? mine.rig?.id || '' : t === 'refine' ? refine.rig?.id || '' : unfinished?.id || '';
    const task = landing ? this.landing(p, jobs) : this.plan ? this.build(p, jobs, this.plan)
      : t === 'depot' ? this.shipment(p, shipment, jobs) : t === 'raid' ? this.raid(p, jobs) : this.production(p, t === 'mine' ? mine : refine);
    if (this.workId) task.querySelector('.hw-message')!.append(h('b', { class: 'hw-work', 'aria-live': 'off' }));
    const free = p.capacity + p.connectionCapacity - p.load - p.structsLoad;
    const rig = (v: Run) => this.plan?.type === v.typeId && this.plan.site ? siteName(this.plan.site) :
      v.phase === 'ready' && v.required === v.progress + 1 ? 'Final step · ' + v.progress + '/' + v.required :
      v.phase === 'missing' ? 'Build site' : v.status + (v.step && (v.progress || v.phase !== 'done') ? ` · ${v.progress}/${v.required}` : '');
    const hud = h('header', { class: 'lf-hud' },
      h('button', { class: 'lf-pilot', title: 'Commander and vault', 'data-k': 'pilot', onclick: () => openVault() },
        portrait(p.pfp, 'player', p.playerId), h('span', null, h('b', null, p.name), h('small', null, store.guildName(p.guildId) || p.guildId))),
      h('div', { class: 'lf-stats' }, metric('charge', 'Charge', '', 'lf-charge'), metric('power', free >= 0n ? 'Free power' : 'Overload', formatPower(free)),
        metric('ore', 'Ore held', String(p.ore)), metric('alpha', 'Alpha', formatAlpha(String(p.alpha)))),
      h('div', { class: 'lf-tools' }, wallet.state !== 'unlocked' ? btn('unlock', 'Unlock', 'lock', () => openVault()) : null,
        !wallet.backedUp && wallet.state === 'unlocked' ? btn('save', 'Back up', 'key', () => openVault()) : null,
        planet ? btn('hw-map', 'Map', 'planet', () => this.nav('/planet/' + planet.id)) : null, this.go('Deck', 'base', deck(p))));
    const unit = (s: OwnedStruct) => ({ id: s.id, type: s.typeId, built: s.built, online: s.online, offshore: s.ambit === 'water',
      commissioned: this.arrival?.commissioned.includes(s.id) });
    const rigPad = (v: Run) => ({ ...pad(v.typeId, v.rig), working: v.phase === 'running',
      progress: v.step && v.phase !== 'sync' ? Math.max(0, Math.min(1, v.progress / v.required)) : undefined });
    const pad = (type: number, s?: OwnedStruct) => s ? unit(s) :
      { id: 'site' + type, type, built: false, online: false, site: true,
        offshore: this.plan?.type === type && this.plan.site?.split(':')[1] === 'water' };
    const flight = away(p) ? 'away' : this.outbound ? 'preview' : this.returned ? 'returning' : 'home';
    const label = moving(jobs) ? 'Order sent' : away(p) ? 'At ' + p.fleet?.locationId : this.outbound ? 'Preview' :
      !cmd || cmd.destroyed ? 'Check deck' : !cmd.online ? 'Offline' : escorts ? escorts + (escorts === 1 ? ' escort' : ' escorts') : 'At home';
    const plannedHull = this.plan && this.plan.type < 14;
    const yard = this.plan && plannedHull ? this.plan.type : unfinished?.typeId || shipment.typeId || 3;
    const toggle = canPreview ? btn('hw-preview', this.outbound ? 'End preview' : 'Preview flight', 'target', () => {
      this.outbound = !this.outbound; audio.play('warp'); this.repaint();
      if (this.outbound) this.watchPin(p);
    }) : null;
    toggle?.setAttribute('aria-pressed', String(this.outbound));
    const volley = !visitors && !away(p) && !toggle && !this.plan ? lastVolley(p.playerId) : undefined;
    const review = volley && this.go('Last volley', 'replay', volley.path);
    if (review) review.title = 'Predict the last observed attack involving this commander · block ' + volley.height;
    const alerts = h('div', { class: 'hw-horizon' }, visitors ? this.go(visitors + (visitors === 1 ? ' visitor' : ' visitors'), 'eye', '/planet/' + p.planetId) : review, toggle);
    if (t === 'depot' && !this.plan && !landing) alerts.append(this.go('All depots', 'trade', '/economy/depot'));
    const station = t === 'mine' ? mine.rig : t === 'refine' ? refine.rig : null;
    if (!landing && !this.plan && station?.built && !station.destroyed && p.playerId === wallet.active?.playerId) {
      const path = '/mastery/' + (t === 'mine' ? 'mine-blaster' : 'machine-chemical-romance') + '/' + station.id;
      alerts.append(btn('mastery', t === 'mine' ? 'Mine Blaster' : 'Refinery drill', 'target', () => this.nav(path)));
    }
    const footer = h('div', { class: 'hw-links' },
      p.day ? h('span', { class: 'lf-reset', title: 'Daily steps reset at midnight UTC' }, glyph('clock', 15),
        'Reset in ', h('b', { class: 'lf-clock' })) : null,
      this.go('Guild Watch', 'team', '/watch'), this.go('Missions', 'flag', '/ops/record'));
    task.append(footer);
    this.render({
      flight, visitors, raided: mine.phase === 'held' || refine.phase === 'held',
      guards: guard.map(unit), pads: [rigPad(mine),rigPad(refine),pad(yard, plannedHull ? undefined : unfinished)],
      fleet: cmd && !cmd.destroyed ? [unit(cmd), ...f.filter(s => s.built && s.typeId <= 7).sort((a,b) => +b.online - +a.online).map(unit)] : [],
    }, planet?.name || p.planetId || 'Approach',
    { mine: rig(mine), refine: rig(refine), raid: label, depot: this.plan?.type === yard && this.plan?.site ? siteName(this.plan.site) : unfinished ? 'Building' : shipped[shipment.stage] },
    task, hud, this.outbound || away(p) ? (this.outbound ? 'Preview' : 'Away') + ' · ' + p.ore + ' ore held · ' + guns + (guns === 1 ? ' cannon' : ' cannons') :
      'Homeworld' + (planet?.name ? ' / ' + planet.id : ''), alerts);
    this.transmissions(p);
    this.expired = !!p.day && Number(p.day.deadline) * 1000 <= now;
    this.tick(p);
    this.work(p);
  }

  private landing(p: PlayerState, jobs: TxJob[]) {
    const claiming = this.claiming || (enlisting.running && enlisting.current?.index === p.account) ||
      jobs.some(j => j.msgs.some(m => m.typeUrl.endsWith('.MsgPlanetExplore')));
    if (claiming) return copy('On approach', 'Your guild has cleared you for landing. The first claim is underway.', this.go('Track orders', 'queue', '/ops/queue'));
    if (p.planetId) return this.sync(p);
    return copy('Landfall', 'Your droid is online. Claim a home world to anchor the fleet and start mining.',
      btn('claim', 'Claim home', 'planet', () => void this.claim(p)));
  }

  private async claim(p: PlayerState) {
    if (!this.authorized(p) || this.claiming) return;
    this.claiming = true; this.repaint();
    try {
      const fresh = await lcd.player(p.playerId);
      if (!this.authorized(p)) return;
      if (fresh.Player.id !== p.playerId || fresh.Player.planetId) { void empire.refresh(p.playerId); return; }
      if (!(enlisting.running && enlisting.current?.index === p.account)
        && !pending(p).some(j => j.msgs.some(m => m.typeUrl.endsWith('.MsgPlanetExplore')))) act.explore(p);
    } catch { toast('Couldn’t verify the landing. Check your connection.', 'warn'); }
    finally { this.claiming = false; if (this.el.isConnected) this.repaint(); }
  }

  private sync(p: PlayerState) {
    return copy('Reading the signal', 'Waiting for a fresh report from your colony.',
      btn('sync', 'Refresh', 'replay', () => void empire.refresh(p.playerId)), this.go('Connection', 'grid', '/ops/health'));
  }

  private authorized(p: PlayerState) {
    if (!this.el.isConnected || wallet.active?.playerId !== p.playerId || wallet.byPlayer(p.playerId)?.index !== p.account || empire.commander !== p) {
      toast('Commander changed. Check the new orders.', 'warn'); return false;
    }
    if (wallet.state !== 'unlocked') { openVault(); return false; }
    return true;
  }

  private order(p: PlayerState, run: () => TxJob | undefined) {
    if (!this.authorized(p)) return;
    try {
      const j = run();
      if (!j) { toast('Orders changed. Review your options again.', 'warn'); this.repaint(); return; }
      this.plan = undefined;
      audio.play('confirm'); this.repaint();
    } catch (error) { toast((error as Error).message, 'enemy'); }
  }

  private preview(type: number) {
    return btn('preview-' + type, type === 14 ? 'Place extractor' : type === 15 ? 'Place refinery' : this.track === 'depot' ? 'Build ship' : 'Build escort', 'build',
      () => { this.plan = { type }; this.repaint(); this.focus(); });
  }

  private build(p: PlayerState, jobs: TxJob[], plan: { type: number; site?: string }) {
    const t = typeOf(plan.type);
    const all = sites(p, t, reservedSlots(p.playerId, jobs));
    const selected = plan.site ? all.find(s => s.id === plan.site) : all[0];
    if (selected) plan.site = selected.id;
    const reason = buildReason(p, t, jobs, all) || (!selected ? 'Pick another free slot.' : '');
    const swap = (type: number) => { this.plan = { type }; this.repaint(); };
    const back = btn('back', 'Cancel', 'back', () => this.select(this.track!));
    const review = h('div', { class: 'lf-review' },
      t.category !== 'fleet' ? null : this.track === 'depot' ?
        h('select', { class: 'input', 'aria-label': 'Fleet design', 'data-k': 'hull-design',
          // Synthetic D-pad events don't trigger a native select's defaults.
          onkeydown: (e: KeyboardEvent) => {
            if (e.isTrusted || !['ArrowLeft','ArrowRight'].includes(e.key)) return;
            e.preventDefault();
            const select = e.currentTarget as HTMLSelectElement;
            const next = select.options[select.selectedIndex + (e.key === 'ArrowRight' ? 1 : -1)];
            if (next) { select.value = next.value; select.dispatchEvent(new Event('change')); }
          },
          onchange: (e: Event) => { swap(Number((e.target as HTMLSelectElement).value)); this.focus(); } },
          ...AMBITS.map(a => h('optgroup', { label: AMBIT_NAME[a] }, ...STRUCT_TYPES
            .filter(s => s.category === 'fleet' && s.possibleAmbit === AMBIT_FLAG[a])
            .map(s => h('option', { value: s.id, selected: s.id === t.id }, s.type))))) :
        h('div', { class: 'lf-hulls' }, ...[3, 4, 2].map(id => h('button', { class: 'btn', 'data-k': 'hull-' + id,
          'aria-pressed': String(id === t.id), onclick: () => swap(id) }, typeOf(id).type))),
      h('div', { class: 'lf-pick' }, picture(t.id),
        h('div', { class: 'lf-slots' }, ...Array.from(new Set(all.map(s => s.ambit)), ambit =>
          h('div', null, h('b', null, AMBIT_NAME[ambit]), ...all.filter(s => s.ambit === ambit).map(s =>
            h('button', { class: 'btn', 'data-k': 'slot-' + s.id, 'aria-label': AMBIT_NAME[ambit] + ' ' + (s.slot + 1),
              'aria-pressed': String(s.id === selected?.id), onclick: () => { audio.play('tick'); plan.site = s.id; this.repaint(); } }, String(s.slot + 1))))))),
      h('strong', null, reason || `${AMBIT_NAME[selected!.ambit]} ${selected!.slot + 1} · ${formatPower(t.buildDraw)} to build · ${formatPower(t.passiveDraw)} online`));
    const commit = btn('build-' + selected?.id + '-' + t.id, 'Queue build · ⚡' + t.buildCharge, 'build', () => this.order(p, () => {
      const latest = pending(p);
      const list = sites(p, t, reservedSlots(p.playerId, latest));
      if (selected && list.some(s => s.id === selected.id) && !buildReason(p, t, latest, list)) return act.build(p, t, selected.ambit, selected.slot);
    }), !!reason);
    const role = t.category === 'fleet' ? weaponLabel(t, 'primaryWeapon') + ' · ' + reachLabel(t, 'primaryWeapon') :
      'Pick a slot. Keep the game open to finish construction.';
    return copy(t.type, role, reason && !all.length ? this.go('Open deck', 'base', deck(p)) : commit, back, review);
  }

  private switchOn(p: PlayerState, s: OwnedStruct, label: string, run?: Run) {
    return btn('on-' + s.id, label + ' · ⚡' + s.type!.activateCharge, 'power', () => this.order(p, () => {
      const jobs = pending(p);
      if (powerReason(p, s) || jobs.some(j => j.msgs.some(m => m.value.structId === s.id))) return;
      if (run) {
        const current = rigRun(p, run.kind, jobs, live.now());
        if (current.phase !== 'ready' || current.rig !== s) return;
      }
      return act.activate(p, s);
    }));
  }

  private production(p: PlayerState, v: Run): HTMLElement {
    const mine = v.kind === 'mine', rig = v.rig;
    const reserve = p.planet?.gridAttributes?.ore;
    const puzzle = this.go('Puzzles', 'hash', '/ops/proofs');
    const map = this.go('Planet map', 'planet', '/planet/' + p.planetId);
    const next = mine ? btn('next-refine', 'Refinery', 'alpha', () => this.select('refine'))
      : btn('next-depot', 'Shipyard', 'build', () => this.select('depot'));
    const hint = !pow.settings.enabled ? 'Puzzles are paused. Enable them in Ops.' : !pow.settings.autoSubmit
      ? 'Auto-submit is off. Submit the solution in Ops.' : 'Keep the game open while your droid solves the puzzle.';
    const visitDeck = this.go('Open deck', 'base', deck(p));
    if (v.phase === 'ordered') return copy('Order in flight', 'Your crew is waiting for confirmation from the network.', this.go('Track orders', 'queue', '/ops/queue'), next);
    if (v.phase === 'building') return copy('Under construction', typeOf(v.typeId).type + ' · ' + hint, puzzle, next);
    if (v.phase === 'missing') {
      if (mine && reserve === '0') return copy('Vein exhausted', 'Explore from the deck when you’re ready to leave this world.', visitDeck, next);
      if (!p.online) return copy('Grid offline', 'Switch off a machine on deck or connect to a power source.', visitDeck, this.go('Power grid', 'power', '/economy/power'));
      if (away(p)) return copy('Fleet away', 'Bring the Command Ship home to start construction.', btn('fleet', 'View fleet', 'ship', () => this.select('raid')));
      const cmd = p.structs.get(p.fleet!.commandStruct);
      if (cmd && !cmd.online && !powerReason(p, cmd)) return copy('Wake the fleet', 'Your Command Ship powers the construction crew.', this.switchOn(p, cmd, 'Power up'), visitDeck);
      return mine ? copy('Break ground', (reserve ? `Survey complete. ${reserve} ore below the surface.` : 'Your crew is ready.') +
        ` Place an extractor and power it for ${v.required} daily steps to lift one ore.`, this.preview(14), map)
        : copy('Secure the haul', `Raiders can steal ore. A refinery turns one ore into one safe alpha in ${v.required} daily steps. You can build it early.`, this.preview(15), map);
    }
    if (v.phase === 'sync') return this.sync(p);
    if (v.phase === 'held') return copy('Raid at home', 'Your droid can keep working. Drive off the raider before midnight UTC to submit today’s step.', map, visitDeck);
    if (v.phase === 'power') return copy('Power needed', v.detail, visitDeck, this.go('Power grid', 'power', '/economy/power'));
    if (v.phase === 'blocked') return copy('Step on hold', 'Network report · ' + v.detail, puzzle, visitDeck);
    if (v.phase === 'empty') return mine
      ? copy('Vein exhausted', 'Explore from the deck when you’re ready to leave this world.', visitDeck, next)
      : copy('Feed the forge', 'Your refinery needs ore. Lift it from the ground or send your fleet to raid a rival.',
        btn('next-mine', 'Extraction', 'mine', () => this.select('mine')), btn('next-raid', 'Plan raid', 'target', () => this.select('raid')));
    const done = v.phase === 'done', running = v.phase === 'running';
    const sequence = h('div', { class: 'lf-days' }, ...Array.from({ length: v.required }, (_, i) =>
      h('span', { class: i < v.progress ? 'lit' : !done && i === v.progress ? 'now' : '' }, i < v.progress ? glyph('check') : String(i + 1))),
      glyph(mine ? 'ore' : 'alpha', 25));
    if (done) return copy('Step secured', v.progress ? `${v.progress} of ${v.required} complete. Power up after midnight UTC tomorrow to keep the run alive.`
      : 'Today’s step is logged. Check your hold and come back after midnight UTC.', next, this.go('Receipts', 'queue', '/ops/queue'), sequence);
    if (running) return copy(mine ? 'Drill spinning' : 'Forge burning', `Step ${v.step!.nextStep} of ${v.required} is due at midnight UTC. ` + hint, puzzle, next, sequence);
    return copy(mine ? 'Strike the vein' : 'Light the forge',
      v.step!.underRaid ? 'Start the puzzle now. Clear the raider before midnight UTC to submit your work.'
        : `Step ${v.step!.nextStep} of ${v.required} for one ${mine ? 'ore' : 'alpha'}. Finish before midnight UTC. A missed day resets the run.`,
      this.switchOn(p, rig!, mine ? 'Start mining' : 'Start refining', v), puzzle, sequence);
  }

  /** Pins only supply a planet ID. The planner scouts again and rechecks before sending. */
  private watchPin(p: PlayerState) {
    void import('../game/watch/store').then(({ journal }) => {
      if (!this.outbound || !this.el.isConnected || this.player !== p.playerId || wallet.active?.playerId !== p.playerId) return;
      const id = journal().sightings.find(s => s.target.planetId !== p.planetId && !empire.commands(s.target.playerId)
        && (!p.guildId || p.guildId !== s.target.guildId))?.target.planetId;
      if (id && id !== this.pin) { this.pin = id; this.repaint(); }
    }).catch(() => { /* The scout list works without a Watch journal. */ });
  }

  private raid(p: PlayerState, jobs: TxJob[]) {
    const f = p.fleet!, cmd = p.structs.get(f.commandStruct);
    const visit = this.go('Fleet deck', 'ship', deck(p));
    if (moving(jobs)) return copy('Under way', 'A fleet order is awaiting confirmation. Check the destination before issuing another.', this.go('Track orders', 'queue', '/ops/queue'));
    if (away(p)) {
      const at = f.locationId;
      const state = p.raid?.status;
      const fighting = state === 'eligible' || state === 'waiting';
      const words = state === 'queued' ? 'Another fleet is ahead of you. Watch the planet for your opening.'
        : fighting ? 'The raid puzzle is active. Watch your fleet and check the solution in Ops.'
          : 'Check the defender’s Command Ship. While it’s online at home, your raid clock can’t start.';
      const reason = recallReason(p, txq.jobs);
      const back = btn('hw-recall', 'Recall fleet', 'back', () => {
        if (this.authorized(p)) void recallFleet(p, () => this.el.isConnected && this.track === 'raid' && this.player === p.playerId);
      }, !!reason);
      const task = copy('Raid · ' + at, words + (reason ? ' ' + reason : ''), this.go('Take command', 'target', '/planet/' + at), back);
      task.querySelector('.lf-actions')!.append(fighting ? this.go('Puzzles', 'hash', '/ops/proofs') : visit);
      return task;
    }
    if (!cmd || cmd.destroyed || !p.online) return copy('Grounded', 'Check your grid and Command Ship before leaving home.', visit);
    if (!cmd.online) return copy('Boot the flagship', 'The fleet needs a powered Command Ship to sail.',
      powerReason(p, cmd) ? visit : this.switchOn(p, cmd, 'Power up'));
    const escorts = fleet(p);
    const idle = escorts.find(s => !powerReason(p, s));
    const plan = (id?: string) => openTargets(path => {
      if (path === '/command' && this.el.isConnected && wallet.active?.playerId === p.playerId) this.select('raid');
      else this.nav(path);
    }, id, p.playerId);
    const scout = btn('scout', 'Scout targets', 'target', () => plan());
    if (this.outbound) return copy('Flight preview', 'No orders sent. Your fleet would leave ' + p.ore +
      ' stored ore behind. Check the target’s defences and the visitor queue before you sail.', scout,
      this.pin ? btn('hw-pin', 'Recheck ' + this.pin, 'team', () => plan(this.pin)) : btn('protect', 'Refinery', 'alpha', () => this.select('refine')));
    if (visitorCount(p)) return copy(this.returned ? 'Welcome home' : 'Visitors in orbit',
      (this.returned ? 'Your fleet is back. ' : '') + (p.ore ? p.ore + ' ore held. ' : '') + 'Identify the visitors before you leave.',
      btn('hw-orbit', 'Inspect orbit', 'eye', () => this.nav('/planet/' + p.planetId)), scout);
    if (this.returned) return copy('Welcome home', 'Fleet back on station. ' + p.ore + ' ore held. Check the refinery or plan another sortie.',
      btn('secure', 'Refinery', 'alpha', () => this.select('refine')), scout);
    if (idle) return copy('Wake your escort', 'Power the ' + idle.type!.type + ' to bring another weapon into the fight.', this.switchOn(p, idle, 'Power up'), scout);
    if (escorts.some(s => !s.built) || jobs.some(j => j.msgs.some(m => m.typeUrl.endsWith('.MsgStructBuildInitiate') && typeOf(Number(m.value.structTypeId))?.category === 'fleet')))
      return copy('Fitting out', 'An escort is in production. Check its puzzle before sailing or scout ahead now.', this.go('Puzzles', 'hash', '/ops/proofs'), scout);
    const count = escorts.filter(ready).length;
    return copy('Cross the line', count ? `${count} escort${count > 1 ? 's' : ''} online. Scout for stored ore and a weak defence. Your base loses fleet cover when you sail.`
      : 'Your flagship is flying solo. Build an escort for cover or scout for undefended ore. Sailing leaves home exposed.',
    count ? scout : this.preview(3), count ? this.preview(3) : scout);
  }

  private shipment(p: PlayerState, s: Shipment, jobs: TxJob[]) {
    const hulls = fleet(p);
    const waiting = jobs.some(j => j.msgs.some(m => m.typeUrl.endsWith('.MsgStructBuildInitiate')
      && typeOf(Number(m.value.structTypeId))?.category === 'fleet'));
    if (waiting || hulls.some(h => !h.built))
      return copy('Fitting out', 'Your hull is in the yard. Finish the construction puzzle to join the fleet.',
        waiting ? this.go('Track orders', 'queue', '/ops/queue') : this.go('Puzzles', 'hash', '/ops/proofs'),
        btn('next-raid', 'View fleet', 'ship', () => this.select('raid')));
    // A tracked design can come from another guild. Keep it separate from
    // the two shortcuts to this commander's own depot.
    const guild = validId(p.guildId, '0-') ? '/economy/depot/12-' + p.guildId.slice(2) : '';
    const trade = guild ? [this.go('Buy ship', 'trade', guild + '-buy'), this.go('Sell to guild', 'team', guild + '-sell')] : null;
    const plan = s.typeId && s.stage !== 'complete' ? typeOf(s.typeId) : undefined;
    if (!plan) {
      const idle = hulls.find(h => !powerReason(p,h) && !jobs.some(j => j.msgs.some(m => m.value.structId === h.id)));
      if (idle) return copy(idle.type!.type + ' ready', 'Bring this ship online to join a raid or fill a guild bid.',
        this.preview(3), trade, this.switchOn(p, idle, 'Power up'));
      return copy('Outfit your fleet', guild ? yardIntro :
        'Build a ship for your fleet. Browse Fleet Depots to buy a ready ship or sell one for guild tokens.', this.preview(3), trade,
        s.stage === 'complete' ? h('b', { class: 'hw-trade' }, `First trade · Depot ${s.depotId} · Block ${s.height}`) : null);
    }
    const name = plan.type;
    const build = this.preview(plan.id);
    const listing = '/economy/depot/' + s.depotId + '-hull-' + plan.id;
    if (s.stage === 'online') {
      const idle = hulls.find(h => h.typeId === plan.id && !powerReason(p, h));
      return copy('Power up your ' + name, 'Only powered ships at full health can be sold. Check the bid before you sell.',
        idle ? this.switchOn(p, idle, 'Power up') : this.go('Inspect ship', 'ship', deck(p)), trade);
    }
    if (s.stage === 'ship') return copy(name + ' online',
      `Keep it for patrol or sell it to stock Depot ${s.depotId}. Check the current bid and ship condition first.`,
      this.go('Check bid', 'trade', '/economy/depot/' + s.depotId + '-sell-' + plan.id), build);
    return copy('Build a ' + name,
      `You saved this design from Depot ${s.depotId}. Build it for your fleet or sell it later if the depot is buying.`,
      build, trade, this.go('View listing', 'trade', listing));
  }
}
