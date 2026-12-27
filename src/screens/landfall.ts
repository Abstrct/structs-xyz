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
import { enlisting } from '../game/enlist';
import { act, reservedSlots } from '../game/actions';
import { buildReason, focusTrack, ordersFor, powerReason, rigRun, sites, tracks, type Run, type Track } from '../game/landfall';
import { firstShipment, type Shipment } from '../game/depot';
import { AMBIT_NAME, reachLabel, typeOf, weaponLabel } from '../data/catalogue';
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
  mine: ['Ore extraction', 'mine', 'landfall'],
  refine: ['Refinery', 'alpha', 'landfall'],
  raid: ['First raid', 'target', 'sortie'],
  depot: ['First shipment', 'trade', 'shipyard'],
};
const shipped = { select: 'Pick a depot', build: 'Build hull', online: 'Power hull', ship: 'Ready to ship', complete: 'Delivered' };
const pending = (p: PlayerState) => ordersFor(p, txq.jobs);
const moving = (jobs: TxJob[]) => jobs.some(j => j.msgs.some(m => m.typeUrl.endsWith('.MsgFleetMove')));
const deck = (p: PlayerState) => '/command/' + p.playerId;
const away = (p: PlayerState) => p.fleet?.status === 'away';
const fleet = (p: PlayerState) => [...p.structs.values()].filter(s => !s.destroyed && s.locationId === p.fleetId && s.typeId !== 1);
const ready = (s: OwnedStruct) => s.online && s.built;
const stages = (n: number, progress: number, working = false) => h('span', { class: 'lf-meter', 'aria-hidden': 'true' },
  ...Array.from({ length: n }, (_, i) => h('i', { class: progress > i ? 'lit' : working && i === progress ? 'working' : '' })));
const btn = (key: string, label: string, ico: string, run: () => void, off = false) =>
  h('button', { class: 'btn', 'data-k': key, disabled: off, onclick: () => { audio.play('select'); run(); } }, glyph(ico), label);
const copy = (title: string, words: string, primary: HTMLElement, more?: HTMLElement | null, detail?: HTMLElement | null) => {
  primary.classList.add('solid');
  return h('div', { class: 'lf-brief' }, h('h1', null, title), h('p', null, words), detail,
    h('div', { class: 'lf-actions' }, primary, more));
};

export class Landfall {
  readonly el = h('div', { class: 'lf' });
  private player = '';
  private track?: Track;
  private plan?: { type: number; site?: string };
  private expired = false;
  private claiming = false;

  constructor(private nav: (path: string) => void, private repaint: () => void, start?: Track) { this.track = start; }

  private go(label: string, ico: string, path: string) { return btn('go:' + path, label, ico, () => this.nav(path)); }
  private select(t: Track) {
    this.track = t;
    this.plan = undefined;
    replaceRoute('/command/' + t);
    this.repaint();
    this.focus();
  }
  private focus() {
    this.el.scrollTop = 0;
    this.el.querySelector<HTMLButtonElement>('.lf-actions button:enabled')?.focus({ preventScroll: true });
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

  /** A guest can look through each chapter without inventing an empire. */
  previewChapters() {
    this.plan = undefined;
    this.player = '';
    const t = this.track || 'mine';
    const [label, mark, art] = info[t];
    const [title, words, door, path] = ({
      mine: ['Your first base', 'Build a droid. Join a guild. Strike ore on your own world.', 'Practice', '/sim'],
      refine: ['Light the forge', 'Six daily steps turn exposed ore into alpha, safe from raiders.', 'Refinery', '/codex/15'],
      raid: ['Cross the line', 'Command the fleet. Break the flagship. Take the ore.', 'Practice', '/sim'],
      depot: ['Open the yard', 'Kestrel needs an escort. Build a hull and find a buyer.', 'Fleet Depot', '/economy/depot'],
    })[t];
    this.el.dataset.track = t;
    this.el.replaceChildren(h('div', { class: 'lf-wrap lf-guest' },
      h('header', { class: 'lf-hud' }, h('div', { class: 'lf-label' }, glyph('lock'), 'Free · signed locally'),
        btn('restore', 'Restore', 'key', () => openVault('restore'))),
      h('section', { class: 'lf-stage' },
        h('img', { class: 'lf-art', src: '/img/' + art + '.webp', alt: '', draggable: false }),
        h('div', { class: 'lf-label' }, glyph(mark), label),
        copy(title, words, this.go('Create droid', 'robot', '/lobby'), this.go(door, 'play', path))),
      h('div', { class: 'lf-log' }, h('span', null, 'Operations'), this.go('Academy', 'academy', '/academy')),
      h('div', { class: 'lf-tracks', role: 'group', 'aria-label': 'Preview operations' }, ...tracks.map((id, i) =>
        h('button', { class: 'lf-card', 'aria-pressed': String(t === id), 'data-k': 'track:' + id,
          onclick: () => { audio.play('tick'); this.select(id); } }, picture([14,15,1,2][i]),
          h('span', { class: 'lf-card-title' }, glyph(info[id][1], 16), info[id][0]),
          h('span', { class: 'lf-status' }, '0' + (i + 1)))))));
  }

  paint(p: PlayerState) {
    if (this.player && this.player !== p.playerId) { this.track = undefined; this.plan = undefined; }
    this.player = p.playerId;
    const jobs = pending(p), now = live.now();
    const mine = rigRun(p, 'mine', jobs, now), refine = rigRun(p, 'refine', jobs, now);
    const shipment = firstShipment(p.playerId);
    const t = this.track ??= moving(jobs) ? 'raid' : focusTrack(p, mine, refine);
    const [, ico, art] = info[t];
    const planet = p.planet?.Planet;
    const landing = !p.planetId || !planet || !p.fleet;
    const mineRun = t === 'mine' ? mine : refine;
    const task = landing ? this.landing(p, jobs) : this.plan ? this.build(p, jobs, this.plan)
      : t === 'depot' ? this.shipment(shipment) : t === 'raid' ? this.raid(p, jobs) : this.production(p, mineRun);
    const metric = (id: string, label: string, text: string, cls = '') => h('div', { class: 'lf-stat' }, glyph(id),
      h('span', null, label), h('b', { class: cls }, text));
    const free = p.capacity + p.connectionCapacity - p.load - p.structsLoad;
    const clock = p.day ? h('span', { class: 'lf-reset', title: 'Daily steps reset at midnight UTC' }, glyph('clock', 15),
      'Reset in ', h('b', { class: 'lf-clock' })) : null;
    const f = fleet(p), escorts = f.filter(ready).length;
    const tile = (id: Track, status: string, type: number, meter?: HTMLElement) => {
      const [name, mark] = info[id];
      return h('button', { class: 'lf-card', 'aria-pressed': String(t === id), 'data-k': 'track:' + id,
        onclick: () => { audio.play('tick'); this.select(id); } }, picture(type),
      h('span', { class: 'lf-card-title' }, glyph(mark, 16), name), h('span', { class: 'lf-status' }, status), meter);
    };
    const rig = (v: Run) => tile(v.kind, v.status + (v.step && (v.progress || v.phase !== 'done') ? ` · ${v.progress}/${v.required}` : ''), v.typeId,
      stages(v.required, v.progress, v.phase === 'running'));
    const title = planet?.name || p.planetId || 'Approach';
    this.el.dataset.track = t;
    this.el.replaceChildren(h('div', { class: 'lf-wrap' },
      h('header', { class: 'lf-hud' },
        h('button', { class: 'lf-pilot', title: 'Commander and vault', 'data-k': 'pilot', onclick: () => openVault() },
          portrait(p.pfp, 'player', p.playerId), h('span', null, h('b', null, p.name), h('small', null, store.guildName(p.guildId) || p.guildId))),
        h('div', { class: 'lf-stats' }, metric('charge', 'Charge', '', 'lf-charge'), metric('power', free >= 0n ? 'Free power' : 'Overload', formatPower(free)),
          metric('ore', 'Ore held', String(p.ore)), metric('alpha', 'Alpha', formatAlpha(String(p.alpha)))),
        h('div', { class: 'lf-tools' }, wallet.state !== 'unlocked' ? btn('unlock', 'Unlock', 'lock', () => openVault()) : null,
          !wallet.backedUp && wallet.state === 'unlocked' ? btn('save', 'Back up', 'key', () => openVault()) : null,
          planet ? this.go('Map', 'planet', '/planet/' + planet.id) : null, this.go('Deck', 'base', deck(p)))),
      h('section', { class: 'lf-stage' + (this.plan ? ' plan' : '') },
        h('img', { class: 'lf-art', src: '/img/' + (landing ? 'landfall' : art) + '.webp', alt: '', draggable: false, fetchpriority: 'high' }),
        h('div', { class: 'lf-label' }, glyph(landing ? 'planet' : ico), landing ? 'Landfall' : info[t][0], h('i'), h('b', null, title)),
        task),
      h('div', { class: 'lf-log' }, h('span', null, 'Operations'), clock, this.go('Missions', 'flag', '/ops/record')),
      h('div', { class: 'lf-tracks', role: 'group', 'aria-label': 'Choose an operation' },
        rig(mine), rig(refine),
        tile('raid', moving(jobs) ? 'In transit' : away(p) ? 'Away · ' + p.fleet?.locationId : escorts ? escorts + (escorts === 1 ? ' escort online' : ' escorts online') : 'Scout targets', 1),
        tile('depot', shipped[shipment.stage], shipment.typeId || 2))));
    this.expired = !!p.day && Number(p.day.deadline) * 1000 <= now;
    this.tick(p);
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
    return btn('preview-' + type, type === 14 ? 'Place extractor' : type === 15 ? 'Place refinery' : 'Build escort', 'build',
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
      t.category === 'fleet' ? h('div', { class: 'lf-hulls' }, ...[3, 4, 2].map(id => h('button', { class: 'btn', 'data-k': 'hull-' + id,
        'aria-pressed': String(id === t.id), onclick: () => swap(id) }, typeOf(id).type))) : null,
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
      return copy('Raid · ' + at, words, this.go('Take command', 'target', '/planet/' + at), fighting ? this.go('Puzzles', 'hash', '/ops/proofs') : visit);
    }
    if (!cmd || cmd.destroyed || !p.online) return copy('Grounded', 'Check your grid and Command Ship before leaving home.', visit);
    if (!cmd.online) return copy('Boot the flagship', 'The fleet needs a powered Command Ship to sail.',
      powerReason(p, cmd) ? visit : this.switchOn(p, cmd, 'Power up'));
    const escorts = fleet(p);
    const idle = escorts.find(s => !powerReason(p, s));
    const scout = btn('scout', 'Scout targets', 'target', () => openTargets(this.nav, undefined, p.playerId));
    if (idle) return copy('Wake your escort', 'Power the ' + idle.type!.type + ' to bring another weapon into the fight.', this.switchOn(p, idle, 'Power up'), scout);
    if (escorts.some(s => !s.built) || jobs.some(j => j.msgs.some(m => m.typeUrl.endsWith('.MsgStructBuildInitiate') && typeOf(Number(m.value.structTypeId))?.category === 'fleet')))
      return copy('Fitting out', 'An escort is in production. Check its puzzle before sailing or scout ahead now.', this.go('Puzzles', 'hash', '/ops/proofs'), scout);
    const count = escorts.filter(ready).length;
    return copy('Cross the line', count ? `${count} escort${count > 1 ? 's' : ''} online. Scout for stored ore and a weak defence. Your base loses fleet cover when you sail.`
      : 'Your flagship is flying solo. Build an escort for cover or scout for undefended ore. Sailing leaves home exposed.',
    count ? scout : this.preview(3), count ? this.preview(3) : scout);
  }

  private shipment(s: Shipment) {
    const hull = s.typeId && typeOf(s.typeId)?.type || 'hull';
    const [title, words, action] = ({
      select: ['Open the yard', 'Kestrel needs an escort. Pick a hull and build it at home. Field it yourself or sell it when a depot opens.', 'Find a depot'],
      build: ['Lay the keel', `Depot ${s.depotId} is on your board. Build a ${hull} and finish its construction puzzle.`, 'Start fabrication'],
      online: ['Sea trials', `Your ${hull} is assembled. Power it up and check the latest depot terms.`, 'Inspect hull'],
      ship: ['Clear to ship', `Kestrel clears your ${hull} for patrol. Fly it on a raid or check for bids at ${s.depotId}.`, 'Check offer'],
      complete: ['Shipment cleared', `The first transfer at ${s.depotId} landed at block ${s.height}. Your yard is open for another run.`, 'Visit depot'],
    })[s.stage];
    return copy(title, words, this.go(action, 'trade', '/economy/depot' + (s.depotId ? '/' + s.depotId : '')),
      s.stage === 'ship' ? btn('patrol', 'Plan patrol', 'target', () => this.select('raid')) : this.go('Unit guide', 'book', '/codex/' + (s.typeId || 2)));
  }
}
