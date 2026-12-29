/* The galaxy store: every player, fleet and guild (paged), every
 * planet ever discovered (streamed in pages), kept current by the live feed
 * and re-read on reconnect. Also turns raw chain events into feed items a
 * person can read. */
import { LCD_URL, lcd, type RawFleet, type RawGuild, type RawPlanet, type RawPlayer } from './lcd';
import { batches } from '../core/batches';
import { live, txEvents, type LiveTx } from './live';
import { idIndex, safeEach } from '../core/util';
import { typeOf } from '../data/catalogue';
import { missed } from './combat';

/** row is the local, dense slot in the survey. index is the chain's discovery number. */
export interface PlanetLite { id: string; index: number; row: number; owner: string; active: boolean; structs: number; maxOre: number; name: string }
const byActivity = (a: PlanetLite, b: PlanetLite) => b.structs - a.structs || a.index - b.index;

/** Count fielded pieces without flattening every layer into a new list. */
function count(row: string[]) {
  let n = 0;
  if (row) for (let i = 0; i < row.length; i++) if (row[i]) n++;
  return n;
}
export function occupiedSlots(site: RawPlanet | RawFleet) {
  return count(site.space) + count(site.air) + count(site.land) + count(site.water);
}

export type FeedKind = 'attack' | 'raid' | 'build' | 'mine' | 'refine' | 'explore' | 'fleet' | 'player' | 'theft' | 'infuse' | 'guild' | 'other';
export interface FeedItem {
  kind: FeedKind; text: string; planetId?: string; toPlanetId?: string; playerId?: string; height: number; at: number;
  tone: 'player' | 'enemy' | 'neutral' | 'warn' | 'hint'; hash?: string;
  /** Backfilled from recent history rather than seen live. */
  replay?: boolean;
}

type Fn<T> = (v: T) => void;

/** Last resort for older guilds that have neither a directory name nor
 * a public name on chain. */
const KNOWN_GUILDS: Record<string, { name: string; tag: string }> = {
  '0-1': { name: 'Orbital Hydro', tag: 'OH' },
};
export const GUILD_COLORS = [0x43cdb6, 0xebaa49, 0x94a4e4, 0xee7d69, 0x86dfc6, 0xf3c878, 0xbbcaef, 0xf4a990];

/** Maintain membership with the canonical rows. Updating a call sign or
 * fleet position keeps the row in place. Changing group removes it from
 * the old group even when a reconnect clears and rebuilds the roster. */
class Roster<Row> extends Map<string,Row> {
  private groups=new Map<string,Map<string,Row>>();
  constructor(private group:(row:Row)=>string|undefined) { super(); }
  list(key:string):ReadonlyMap<string,Row>|undefined { return this.groups.get(key); }
  private leave(id:string,key?:string) {
    if (key===undefined) return;
    const group=this.groups.get(key);
    if (group?.delete(id) && !group.size) this.groups.delete(key);
  }
  override set(id:string,row:Row) {
    const before=this.get(id), from=before?this.group(before):undefined, to=this.group(row);
    if (from!==to) this.leave(id,from);
    if (to!==undefined) {
      let group=this.groups.get(to);
      if (!group) this.groups.set(to,group=new Map());
      group.set(id,row);
    }
    return super.set(id,row);
  }
  override delete(id:string) {
    const row=this.get(id);
    if (row) this.leave(id,this.group(row));
    return super.delete(id);
  }
  override clear() { this.groups.clear();super.clear(); }
}

interface Core { players: RawPlayer[]; fleets: RawFleet[]; guilds: RawGuild[] }
type Restore = (stage: (part: Core) => Promise<void>, stop: () => boolean) => Promise<boolean>;

class RosterIndex {
  players = new Roster<RawPlayer>(p=>p.guildId);
  byAddress = new Map<string, string>();
  fleets = new Roster<RawFleet>(f=>f.status==='away'?'away':undefined);
  guilds = new Map<string, RawGuild>();
  /** Planet id → player id living there (from player.planetId). */
  homeOf = new Map<string, string>();
  maxPlanetIndex = 0;
  private names:Set<string>|null = null;

  // Chat only needs the index when a guest uses a display name. Its
  // lifetime follows the roster, including a same-size reconnect.
  hasCallSign(name:string) {
    if (!this.names) {
      this.names=new Set();
      for (const p of this.players.values()) if (p.name) this.names.add(p.name.toLowerCase());
    }
    return this.names.has(name.toLowerCase());
  }

  putPlayer(p: RawPlayer) {
    const old = this.players.get(p.id);
    if (old?.name!==p.name) this.names=null;
    if (old) {
      if (old.planetId && this.homeOf.get(old.planetId) === p.id) this.homeOf.delete(old.planetId);
      for (const address of [old.primaryAddress, old.creator]) {
        if (address && this.byAddress.get(address) === p.id) this.byAddress.delete(address);
      }
    }
    this.players.set(p.id, p);
    if (p.primaryAddress) this.byAddress.set(p.primaryAddress, p.id);
    if (p.creator && p.creator !== p.primaryAddress) this.byAddress.set(p.creator, p.id);
    if (p.planetId) {
      this.homeOf.set(p.planetId, p.id);
      const idx = p.planetId[0] === '2' && p.planetId[1] === '-' ? Number(p.planetId.slice(2)) : idIndex(p.planetId);
      if (Number.isSafeInteger(idx) && idx > this.maxPlanetIndex) this.maxPlanetIndex = idx;
    }
  }
}

class Store extends RosterIndex {
  planets = new Map<string, PlanetLite>();
  private active = new Set<PlanetLite>();
  private busiest: PlanetLite[] = [];
  private planetChanges: Set<string> | null = null;
  private guildColors = new Map<string, number>();
  coreLoaded = false;
  planetsLoaded = false;
  planetsProgress = 0;
  feed: FeedItem[] = [];
  /** Struct id → type id, learned from EventStruct payloads as they pass. */
  private structTypes = new Map<string, number>();
  observedType(id:string) { return this.structTypes.get(id); }
  private coreP: Promise<void> | null = null;
  private rosterRead?: AbortController;
  /** Rows that changed live during a paged roster read, by id. */
  private rosterChanges: Set<string> | null = null;
  private rosterRetryAt = 0;
  /** Transactions already narrated live (backfill skips them). */
  private liveSeen = new Set<string>();
  private planetsP: Promise<void> | null = null;
  private coreL = new Set<Fn<void>>();
  private planetL = new Set<Fn<PlanetLite[]>>();
  private feedL = new Set<Fn<FeedItem>>();
  private changeL = new Set<Fn<{ kind: 'player' | 'fleet' | 'planet'; id: string }>>();

  constructor() {
    super();
    live.onTx((tx) => { if (tx.hash) { this.liveSeen.add(tx.hash); if (this.liveSeen.size > 2000) this.liveSeen.delete(this.liveSeen.values().next().value!); } this.ingest(tx); });
    live.onReconnect(() => {
      this.rosterRead?.abort();
      this.coreP = null;
      void this.loadCore().catch(() => { /* retry when the LCD has had a chance to recover */ });
    });
    live.onBlock(() => {
      if (this.rosterRetryAt && Date.now() >= this.rosterRetryAt) void this.loadCore().catch(() => { /* another block will retry */ });
    });
  }

  onCore(f: Fn<void>) { this.coreL.add(f); if (this.coreLoaded) f(); return () => this.coreL.delete(f); }
  onPlanets(f: Fn<PlanetLite[]>) { this.planetL.add(f); return () => this.planetL.delete(f); }
  onFeed(f: Fn<FeedItem>) { this.feedL.add(f); return () => this.feedL.delete(f); }
  onChange(f: Fn<{ kind: 'player' | 'fleet' | 'planet'; id: string }>) { this.changeL.add(f); return () => this.changeL.delete(f); }

  guildName(id: string) { return this.guildNames.get(id)?.name || this.guilds.get(id)?.name?.trim() || KNOWN_GUILDS[id]?.name || (id ? `Guild ${id}` : 'Independent'); }
  guildTag(id: string) { return this.guildNames.get(id)?.tag || KNOWN_GUILDS[id]?.tag || (id ? 'G' + idIndex(id) : '—'); }
  /** Names and tags from each guild's own guild.json (fed in by the app once the directory loads). */
  guildNames = new Map<string, { name: string; tag: string }>();
  setGuildNames(list: { id: string; name?: string; tag?: string }[]) {
    for (const g of list) if (g.name) this.guildNames.set(g.id, { name: g.name, tag: g.tag || this.guildTag(g.id) });
  }

  // The last complete sky stays interactive while a replacement is indexed.
  // Movement and guild events continue to update the visible maps.
  private async index(next: RosterIndex, snap: Partial<Core>, stop: () => boolean) {
    if (snap.players?.length) await batches(snap.players, 256, rows => { for (const p of rows) next.putPlayer(p); }, stop);
    if (snap.fleets?.length) await batches(snap.fleets, 256, rows => { for (const f of rows) next.fleets.set(f.id, f); }, stop);
    if (snap.guilds?.length) await batches(snap.guilds, 256, rows => { for (const g of rows) next.guilds.set(g.id, g); }, stop);
  }

  private publish(next: RosterIndex) {
    next.maxPlanetIndex = Math.max(next.maxPlanetIndex, this.maxPlanetIndex);
    Object.assign(this, next);
    this.guildColors.clear();
    this.coreLoaded = true;
    safeEach(this.coreL, f => f());
  }

  /** A live read may beat the disk cache. Never replace it with older data. */
  async hydrate(snap: Core | Restore) {
    if (this.coreLoaded) return;
    const next = new RosterIndex(), stop = () => this.coreLoaded;
    const stage = (rows: Core) => this.index(next, rows, stop);
    if (typeof snap === 'function') {
      if (!await snap(stage, stop)) return;
    } else await stage(snap);
    if (this.coreLoaded) return;
    for (const p of this.players.values()) next.putPlayer(p);
    for (const f of this.fleets.values()) next.fleets.set(f.id, f);
    for (const g of this.guilds.values()) next.guilds.set(g.id, g);
    this.publish(next);
  }
  /** Set by the app: persists each fresh roster (the cache lives outside the chain layer). */
  onRosterRead: ((snap: Core) => void) | null = null;
  guildColor(id: string) {
    if (!id) return 0x7394a5;
    // Thousands of beacons share a handful of guilds. Sort once per roster.
    if (this.guildColors.size !== this.guilds.size) {
      this.guildColors.clear();
      const ids = [...this.guilds.keys()].sort((a, b) => idIndex(a) - idIndex(b));
      ids.forEach((gid, i) => this.guildColors.set(gid, GUILD_COLORS[i % GUILD_COLORS.length]));
    }
    return this.guildColors.get(id) ?? GUILD_COLORS[idIndex(id) % GUILD_COLORS.length];
  }
  playerName(id: string) {
    const p = this.players.get(id);
    return p?.name ? p.name : id || 'unknown';
  }
  members(guildId: string) {
    return this.players.list(guildId)?.size ?? 0;
  }

  loadCore(): Promise<void> {
    if (!this.coreP) {
      this.rosterRetryAt = 0;
      const changes = this.rosterChanges = new Set<string>();
      const read = this.rosterRead = new AbortController();
      this.coreP = this.refreshCore(changes, read.signal).catch((e) => {
        // A replaced read's callers follow the new roster, without an outage alert.
        if (read.signal.aborted && this.coreP) return this.coreP;
        read.abort(); // stop both sibling walks when a page fails
        this.rosterRead = undefined;
        this.rosterChanges = null;
        this.coreP = null;
        this.rosterRetryAt = Date.now() + 15_000;
        throw e;
      });
    }
    return this.coreP;
  }

  private async refreshCore(changes: Set<string>, signal: AbortSignal) {
    const next = new RosterIndex(), stop = () => signal.aborted;
    // Index each page while the next one is in flight. One queue keeps
    // page order intact, even when a large page yields between batches.
    await new Promise<void>((ready, fail) => {
      let pending = Promise.resolve();
      const stage = (part: Partial<Core>) => {
        pending = pending.then(() => this.index(next, part, stop));
        void pending.catch(fail); // abort sibling walks immediately on an indexing error
      };
      const options = { signal, streamOnly: true };
      Promise.all([
        lcd.list<RawPlayer>('player', 'Player', { ...options, onPage: players => stage({ players }) }),
        lcd.list<RawFleet>('fleet', 'Fleet', { ...options, onPage: fleets => stage({ fleets }) }),
        lcd.list<RawGuild>('guild', 'Guild', { ...options, onPage: guilds => stage({ guilds }) }),
      ]).then(() => ready(pending), fail);
    });
    signal.throwIfAborted();
    this.rosterRead = undefined;
    this.rosterChanges = null;
    // Overlay every change since paging began, including those that arrived
    // between batches. Commit all indexes and the disk snapshot together.
    for (const id of changes) {
      const p = this.players.get(id), f = this.fleets.get(id), g = this.guilds.get(id);
      if (p) next.putPlayer(p);
      if (f) next.fleets.set(id, f);
      if (g) next.guilds.set(id, g);
    }
    this.publish(next);
    try {
      this.onRosterRead?.({
        players: [...next.players.values()], fleets: [...next.fleets.values()], guilds: [...next.guilds.values()],
      });
    } catch { /* caching is best effort */ }
  }

  loadPlanets(): Promise<void> {
    if (!this.planetsP) {
      this.planetsProgress = 0;
      const changes = this.planetChanges = new Set<string>();
      this.planetsP = lcd.list<RawPlanet>('planet', 'Planet', {
        limit: 10000, streamOnly: true,
        onPage: (rows) => {
          const lite = rows.map((r) => changes.has(r.id) ? this.planets.get(r.id)! : this.putPlanet(r));
          this.planetsProgress += rows.length;
          safeEach(this.planetL, (f) => f(lite));
        },
      }).then(() => { this.planetsLoaded = true; }, (e) => { this.planetsP = null; throw e; })
        .finally(() => { this.planetChanges = null; });
    }
    return this.planetsP;
  }

  get activePlanets(): ReadonlySet<PlanetLite> { return this.active; }
  get busiestPlanets(): readonly PlanetLite[] { return this.busiest; }

  /** Keep the eight tour stops as worlds arrive. Revisit the active set only
   * when one of those eight drops out of contention. */
  private rankPlanet(p: PlanetLite) {
    if (!p.owner || (this.busiest.length === 8 && byActivity(p, this.busiest[7]) >= 0)) return;
    this.busiest.push(p);
    this.busiest.sort(byActivity);
    if (this.busiest.length > 8) this.busiest.pop();
  }

  private putPlanet(r: RawPlanet): PlanetLite {
    const old = this.planets.get(r.id);
    const structs = occupiedSlots(r);
    const p: PlanetLite = { id: r.id, index: idIndex(r.id), row: old?.row ?? this.planets.size, owner: r.owner, active: r.status === 'active' || r.status === '0', structs, maxOre: Number(r.maxOre || 0), name: r.name || '' };
    this.planets.set(r.id, p);
    if (old?.active) this.active.delete(old);
    if (p.active) this.active.add(p);
    const rank = old?.active ? this.busiest.indexOf(old) : -1;
    if (old && rank >= 0 && (!p.active || !p.owner || p.structs < old.structs)) {
      this.busiest.length = 0;
      for (const world of this.active) this.rankPlanet(world);
    } else {
      if (rank >= 0) this.busiest.splice(rank, 1);
      if (p.active) this.rankPlanet(p);
    }
    if (Number.isSafeInteger(p.index) && p.index > this.maxPlanetIndex) this.maxPlanetIndex = p.index;
    return p;
  }

  /** Where a struct/fleet location resolves to, as a planet id. */
  planetOfLocation(locationId: string | undefined): string | undefined {
    if (!locationId) return undefined;
    if (locationId.startsWith('2-')) return locationId;
    if (locationId.startsWith('9-')) return this.fleets.get(locationId)?.locationId;
    if (locationId.startsWith('1-')) return this.players.get(locationId)?.planetId;
    return undefined;
  }

  playerPlanet(playerId: string | undefined) { return playerId ? this.players.get(playerId)?.planetId : undefined; }

  private replayAt = 0;
  private backfilled = false;

  /** Recent history from the LCD's tx search, narrated like live events. */
  async backfill(blocks = 400) {
    if (this.backfilled) return;
    this.backfilled = true;
    try {
      const latest = live.height || (await lcd.latestHeight()).height;
      const res = await fetch(`${LCD_URL}/cosmos/tx/v1beta1/txs?query=${encodeURIComponent(`tx.height>${latest - blocks}`)}&order_by=ORDER_BY_DESC&limit=100`, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) { this.backfilled = false; return; }
      const body = await res.json() as { tx_responses?: { height: string; txhash: string; timestamp: string; code: number; events: { type: string; attributes: { key: string; value: string }[] }[] }[] };
      const txs = (body.tx_responses || []).map((t) => ({
        hash: t.txhash, time: Date.parse(t.timestamp) || Date.now(), height: Number(t.height), ...txEvents(t),
      })).sort((a, b) => a.height - b.height);
      // Name what was built: completions of structs started before this window need one lookup each (capped).
      const built = new Set<string>(), seen = new Set<string>();
      for (const t of txs) for (const e of t.events) {
        if (e.type === 'EventStruct' && e.data?.id) seen.add(e.data.id);
        if (e.type === 'EventHashSuccess' && e.data?.category === 'build' && e.data.objectId) built.add(e.data.objectId);
      }
      // Newest first: those land at the top of the feed.
      const unknown = [...built].filter((id) => !seen.has(id) && !this.structTypes.has(id)).reverse().slice(0, 30);
      await Promise.all(unknown.map((id) => lcd.struct(id).then((r) => { this.structTypes.set(id, Number(r.Struct.type)); }).catch(() => { /* leave it unnamed */ })));
      for (const t of txs) {
        if (this.liveSeen.has(t.hash)) continue;
        this.replayAt = t.time;
        this.ingest(t);
      }
    } catch (e) {
      console.warn('[store] backfill failed', e);
      this.backfilled = false;     // a later visit may try again
    } finally {
      this.replayAt = 0;
    }
  }

  private push(item: Omit<FeedItem, 'at'>) {
    const full: FeedItem = { ...item, at: this.replayAt || Date.now(), replay: this.replayAt ? true : undefined };
    // History lands in block order, behind anything newer that already arrived live.
    let i = this.feed.length;
    if (full.replay) while (i > 0 && this.feed[i - 1].height > full.height) i--;
    this.feed.splice(i, 0, full);
    if (this.feed.length > 300) this.feed.splice(0, this.feed.length - 300);
    safeEach(this.feedL, (f) => f(full));
  }

  /* ── Live events → state + feed ──────────────────────────────────────── */
  private ingest(tx: LiveTx) {
    const h = tx.height;
    // The frontier as it stood before this tx: an exploration's EventPlayer (carrying the new
    // planetId) comes before its EventPlanet and would otherwise hide the discovery.
    const frontier = this.maxPlanetIndex;
    const signerPlayer = tx.signer ? this.byAddress.get(tx.signer) : undefined;
    const seenStructs = new Set<string>();
    for (const e of tx.events) {
      const d = e.data;
      if (!d || typeof d !== 'object') continue;
      switch (e.type) {
        case 'EventPlayer': {
          const p = d as RawPlayer;
          // History is older than the roster just read: it neither overwrites state nor counts as new.
          if (!p.id || this.replayAt) break;
          // Before the roster loads every commander looks new; only after it do arrivals count.
          const isNew = this.coreLoaded && !this.players.has(p.id);
          this.rosterChanges?.add(p.id);
          this.putPlayer(p);
          safeEach(this.changeL, (f) => f({ kind: 'player', id: p.id }));
          if (isNew) this.push({ kind: 'player', text: `New commander ${p.name || p.id} came online`, playerId: p.id, planetId: p.planetId || undefined, height: h, tone: 'player' });
          break;
        }
        case 'EventPlanet': {
          const r = d as RawPlanet;
          if (!r.id) break;
          if (this.replayAt) {
            // History: narrate a world that has since been spent, change nothing.
            if (!(r.status === 'active' || r.status === '0')) this.push({ kind: 'other', text: `Planet ${r.id} is spent: ore exhausted, the world is lost`, planetId: r.id, height: h, tone: 'warn' });
            break;
          }
          const isNew = (this.coreLoaded || this.planetsLoaded) && !this.planets.has(r.id) && idIndex(r.id) > frontier;
          this.planetChanges?.add(r.id);
          const lite = this.putPlanet(r);
          safeEach(this.planetL, (f) => f([lite]));
          safeEach(this.changeL, (f) => f({ kind: 'planet', id: r.id }));
          if (isNew) this.push({ kind: 'explore', text: `${this.playerName(r.owner)} discovered planet ${r.id}`, planetId: r.id, playerId: r.owner, height: h, tone: 'neutral' });
          else if (!lite.active) this.push({ kind: 'other', text: `Planet ${r.id} is spent: ore exhausted, the world is lost`, planetId: r.id, height: h, tone: 'warn' });
          break;
        }
        case 'EventFleet': {
          const f = d as RawFleet;
          // History can't be compared with today's fleet state: skip it rather than invent moves.
          if (!f.id || this.replayAt) break;
          const prev = this.fleets.get(f.id);
          this.rosterChanges?.add(f.id);
          this.fleets.set(f.id, f);
          safeEach(this.changeL, (fn) => fn({ kind: 'fleet', id: f.id }));
          if (prev && (prev.status !== f.status || prev.locationId !== f.locationId)) {
            const home = this.playerPlanet(f.owner);
            if (f.status === 'away') this.push({ kind: 'fleet', text: `${this.playerName(f.owner)}'s fleet jumped to ${f.locationId}`, planetId: f.locationId, toPlanetId: f.locationId, playerId: f.owner, height: h, tone: 'enemy' });
            else this.push({ kind: 'fleet', text: `${this.playerName(f.owner)}'s fleet returned home`, planetId: home || f.locationId, playerId: f.owner, height: h, tone: 'player' });
          }
          break;
        }
        case 'EventStruct': {
          const s = d as { id: string; type: string; owner: string; locationType: string; locationId: string; operatingAmbit: string };
          if (!s.id || seenStructs.has(s.id)) break;
          seenStructs.add(s.id);
          this.structTypes.set(s.id, Number(s.type));
          if (this.structTypes.size > 5000) this.structTypes.delete(this.structTypes.keys().next().value!);
          // A build initiation emits the struct with a fresh id; moves re-emit it.
          if (tx.action?.includes('StructBuildInitiate')) {
            const t = typeOf(s.type);
            this.push({ kind: 'build', text: `${this.playerName(s.owner)} began building ${t ? t.type : 'a struct'} (${s.operatingAmbit})`, planetId: this.planetOfLocation(s.locationId), playerId: s.owner, height: h, tone: 'hint' });
          } else if (tx.action?.includes('StructMove')) {
            this.push({ kind: 'fleet', text: `${this.playerName(s.owner)} moved ${typeOf(s.type)?.type || 'a struct'} to ${s.operatingAmbit}`, planetId: this.planetOfLocation(s.locationId), playerId: s.owner, height: h, tone: 'hint' });
          }
          break;
        }
        case 'EventFleetDepotShipIn':
        case 'EventFleetDepotShipOut': {
          const buy = e.type === 'EventFleetDepotShipIn';
          const trade = d[buy ? 'eventFleetDepotShipInDetail' : 'eventFleetDepotShipOutDetail'] || d;
          if (!trade.playerId || !trade.structId || !trade.depotId) break;
          const hull = typeOf(trade.typeId)?.type || 'ship';
          const article = /^[AEIOU]/.test(hull) ? 'an' : 'a';
          this.push({ kind: 'fleet', text: `${this.playerName(trade.playerId)} ${buy ? 'bought' : 'sold'} ${article} ${hull} at depot ${trade.depotId}`,
            playerId: trade.playerId, planetId: trade.planetId, height: h, tone: 'neutral' });
          break;
        }
        case 'EventAttack': {
          const a = d.eventAttackDetail || d;
          const shots: any[] = a.eventAttackShotDetail || [];
          let dmg = 0, destroyed = 0, evaded = 0, blocked = 0;
          for (const s of shots) {
            dmg += Number(s.damage || 0);
            if (s.targetDestroyed) destroyed++;
            if (missed(s)) evaded++;
            if (s.blocked) blocked++;
          }
          const target = shots[0];
          // A fleet may have moved since this attack. Prefer a planet named by the event.
          const planet = [a.attackerStructLocationId, target?.targetStructLocationId].find((id) => /^2-\d+$/.test(id))
            || this.planetOfLocation(a.attackerStructLocationId) || this.planetOfLocation(target?.targetStructLocationId);
          const who = this.playerName(a.attackerPlayerId);
          const tgt = target ? `${target.targetStructType || 'struct'} of ${this.playerName(target.targetPlayerId)}` : 'a target';
          let text = `${who}'s ${a.attackerStructType || 'struct'} fired on ${tgt}`;
          if (dmg) text += `: ${dmg} dmg`;
          if (evaded) text += ', evaded';
          if (blocked) text += ', blocked';
          if (destroyed) text += ' — DESTROYED';
          this.push({ kind: 'attack', text, planetId: planet, playerId: a.attackerPlayerId, height: h, tone: 'enemy', hash: tx.hash });
          break;
        }
        case 'EventRaid': {
          const r = d.eventRaidDetail || d;
          const fleet = this.fleets.get(r.fleetId);
          const owner = fleet?.owner;
          const status = String(r.status || '');
          const label: Record<string, string> = {
            initiated: 'began a raid on', ongoing: 'is raiding', raidSuccessful: 'breached', attackerDefeated: 'was repelled from',
            demilitarized: 'demilitarized', attackerRetreated: 'retreated from', shieldsVulnerable: 'broke the shields of',
          };
          this.push({ kind: 'raid', text: `${owner ? this.playerName(owner) : r.fleetId} ${label[status] || status} planet ${r.planetId}`, planetId: r.planetId, playerId: owner, height: h, tone: status === 'attackerDefeated' ? 'player' : 'enemy' });
          break;
        }
        case 'EventOreTheft': {
          const t = d.eventOreTheftDetail || d;
          this.push({ kind: 'theft', text: `${this.playerName(t.thiefPlayerId)} stole ${t.amount} ore from ${this.playerName(t.victimPlayerId)}`, planetId: this.playerPlanet(t.victimPlayerId), playerId: t.thiefPlayerId, height: h, tone: 'enemy' });
          break;
        }
        case 'EventProduction': {
          // v0.24 credits daily progress separately. Only the actual payout events below
          // may increase the mined/refined totals in News.
          const result = d.action ? d : d.production;
          if (result?.action !== 'credited' || result.payout) break;
          const rig = result.production;
          const step = Number(result.creditedStep), required = Number(rig?.required), kind = Number(rig?.kind);
          if (!rig?.playerId || (kind !== 1 && kind !== 2) || !(step > 0 && step <= required)) break;
          this.push({ kind: 'other', text: `${this.playerName(rig.playerId)} finished ${kind === 1 ? 'mining' : 'refining'} step ${step}/${required}`,
            playerId: rig.playerId, planetId: rig.planetId, height: h, tone: 'hint' });
          break;
        }
        case 'EventOreMine': {
          const m = d.eventOreMineDetail || d;
          this.push({ kind: 'mine', text: `${this.playerName(m.playerId)} mined ${m.amount || 1} ore`, planetId: this.playerPlanet(m.playerId), playerId: m.playerId, height: h, tone: 'neutral' });
          break;
        }
        case 'EventAlphaRefine': {
          const m = d.eventAlphaRefineDetail || d;
          this.push({ kind: 'refine', text: `${this.playerName(m.playerId)} refined Alpha Matter`, planetId: this.playerPlanet(m.playerId), playerId: m.playerId, height: h, tone: 'player' });
          break;
        }
        case 'EventAlphaInfuse': {
          const m = d.eventAlphaInfuseDetail || d;
          this.push({ kind: 'infuse', text: `${this.playerName(m.playerId)} infused Alpha into a generator`, planetId: this.playerPlanet(m.playerId), playerId: m.playerId, height: h, tone: 'neutral' });
          break;
        }
        case 'EventHashSuccess': {
          const x = d.eventHashSuccessDetail || d;
          const player = signerPlayer || (x.callerAddress ? this.byAddress.get(x.callerAddress) : undefined);
          const name = player ? this.playerName(player) : 'A commander';
          const planet = x.planetId || (player ? this.playerPlanet(player) : undefined);
          if (x.category === 'build') {
            const say = (typeId?: number) => {
              const tn = typeId && typeOf(typeId) ? typeOf(typeId).type : '';
              const what = tn ? `${/^[AEIOU]/.test(tn) ? 'an' : 'a'} ${tn}` : `struct ${x.objectId}`;
              this.push({ kind: 'build', text: `${name} completed ${what}`, planetId: planet, playerId: player, height: h, tone: 'player' });
            };
            const known = this.structTypes.get(x.objectId);
            // Live and unknown: one lookup names it (history replays stay offline).
            if (!known && !this.replayAt && x.objectId) {
              lcd.struct(x.objectId).then((r) => { this.structTypes.set(x.objectId, Number(r.Struct.type)); say(Number(r.Struct.type)); }).catch(() => say());
            } else say(known);
          }
          else if (x.category === 'raid') {
            // The matching raid outcome names the attacking fleet. The proof may
            // have been submitted by a helper, and should not trigger a second alert.
            const reported = tx.events.some((ev) => {
              if (ev.type !== 'EventRaid') return false;
              const raid = ev.data?.eventRaidDetail || ev.data;
              return raid?.status === 'raidSuccessful' && raid.fleetId === x.objectId && raid.planetId === x.planetId;
            });
            if (!reported) {
              const owner = this.fleets.get(x.objectId)?.owner || player;
              this.push({ kind: 'raid', text: `${owner ? this.playerName(owner) : name} breached planet ${x.planetId}`, planetId: x.planetId, playerId: owner, height: h, tone: 'enemy' });
            }
          }
          else if (x.category === 'mine' || x.category === 'refine') { /* EventOreMine / EventAlphaRefine narrate these */ }
          break;
        }
        case 'EventGuild': {
          // A guild founded or updated: the registry is small and rarely changes, so tell everyone.
          const g = ((d as { guild?: RawGuild }).guild ?? d) as RawGuild;
          if (!g.id || this.replayAt) break;
          const isNew = this.coreLoaded && !this.guilds.has(g.id);
          this.rosterChanges?.add(g.id);
          this.guilds.set(g.id, g);
          if (isNew) this.push({ kind: 'guild', text: `A new guild is founded: ${g.id}`, height: h, tone: 'neutral' });
          if (this.coreLoaded) safeEach(this.coreL, (f) => f());
          break;
        }
        case 'EventGuildBankMint':
          this.push({ kind: 'guild', text: `Guild ${d.guildId || ''} minted tokens against Alpha collateral`, height: h, tone: 'neutral' });
          break;
        default: break;
      }
    }
  }
}

export const store = new Store();
