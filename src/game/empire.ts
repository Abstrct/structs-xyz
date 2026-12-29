/* Your empire: live state of every player this wallet controls — the commander and each
 * replicant. Player + grid, home planet + attributes, fleet, and every struct in their slots.
 * Player, planet and fleet come from the LCD (one composite read each); the structs come from the
 * guild's indexer in one read when a guild session is open (src/chain/reader.ts), else one LCD read
 * each. Unfinished builds, a raid in progress and each rig's daily step bring their proof-of-work job
 * from the chain. Refreshed when the chain says something of yours changed (live tx events), after your own
 * transactions land, and every few blocks as a backstop. */
import { lcd, big, num, gridRecord, type PlayerFull, type PlanetFull, type ProductionView, type ProductionWindow, type RawFleet, type StructFull, type WorkView } from '../chain/lcd';
import { structsByIds } from '../chain/reader';
import { grass, type GrassEvent } from '../grass/grass';
import { live } from '../chain/live';
import { wallet } from '../wallet/wallet';
import { txq } from '../wallet/queue';
import { safeEach } from '../core/util';
import { rigKind, typeOf, type StructType } from '../data/catalogue';
import { gridAmount, powered, readPower } from './gridPower';

export interface OwnedStruct {
  id: string; typeId: number; type: StructType | undefined;
  locationType: string; locationId: string; ambit: string; slot: number;
  health: number; status: number;
  built: boolean; online: boolean; hidden: boolean; destroyed: boolean; materialized: boolean; locked: boolean;
  blockStartBuild: number;
  defenders: string[];
  protectedStructIndex: number;
  ore: number;
}

export interface PlayerState {
  playerId: string;
  account: number;
  address: string;
  name: string;
  pfp: string;
  guildId: string;
  substationId: string;
  planetId: string;
  fleetId: string;
  alpha: bigint;          // ualpha in the player's wallet (playerInventory)
  ore: number;            // stored ore (raidable)
  load: bigint; structsLoad: bigint; capacity: bigint; connectionCapacity: bigint;
  /** Only capacity is usable. The ledger reports deltas against storedCapacity. */
  storedCapacity?: bigint;
  /** An incomplete supply reading is not a verified outage. */
  gridPending?: boolean;
  lastAction: number;
  online: boolean;
  planet: PlanetFull | null;
  fleet: RawFleet | null;
  /** The planet our fleet sits at while away (a raid target), with its raid clock and shield. */
  target: PlanetFull | null;
  structs: Map<string, OwnedStruct>;
  /** Unfinished builds, by struct id. A failed read keeps the last answer. */
  builds: Map<string, WorkView>;
  /** Never carry a breach across a failed read. The same planet can close and reopen. */
  raid: WorkView | null;
  /** Each built extractor's and refinery's daily step, by struct id, and the day they are in. */
  steps: Map<string, ProductionView>;
  /** A prior report was retained for inspection after a failed rig read. */
  retainedSteps?: Set<string>;
  /** A receipt or reconnect is newer than this player's work report. */
  workPending?: boolean;
  /** Occupied slots or construction clocks that failed their last read. */
  unreadWork?: Set<string>;
  day: ProductionWindow | null;
  readAt: number;
  readHeight: number;
}

/** The fleet, target and raid clock are separate reads. A promotion can
 * inherit the previous leader's clock. Check the queue as well as the start. */
export function raidReport(p: PlayerState) {
  const { fleet: f, target, raid: r } = p, w = target?.Planet;
  if (!r || r.category !== 'raid' || !f || f.owner !== p.playerId || f.id !== p.fleetId || r.objectId !== f.id ||
      f.status !== 'away' || f.locationType !== 'planet' || f.locationId !== r.planetId ||
      !w || w.id !== r.planetId || !w.owner || w.owner === p.playerId || !['active', '0'].includes(w.status) ||
      !w.locationListStart) return;
  const first = w.locationListStart === f.id;
  if (r.status === 'queued') return !first && f.locationListForward ? r : undefined;
  if (first && !f.locationListForward && (r.status === 'waiting' || r.status === 'eligible') &&
      Number(r.startHeight) > 0 && r.startHeight === target?.planetAttributes?.blockStartRaid) return r;
}

type Fn = () => void;
interface Batch { wait: Fn[]; retry?: boolean; receipt?: number }
interface Reading extends Batch {
  account: number; address?: string; controller: AbortController;
  patches?: Map<string, (p: PlayerState) => void>;
}

/** Route events without scanning the roster. A raid target is shared, never owned by the raider. */
class Roster extends Map<string, PlayerState> {
  readonly owner = new Map<string, string>();
  readonly shared = new Map<string, Set<PlayerState>>();

  private index(p: PlayerState, add: boolean) {
    for (const key of [p.planetId, p.fleetId, ...(p.structs?.keys() ?? [])]) if (key) {
      if (add) this.owner.set(key, p.playerId);
      else if (this.owner.get(key) === p.playerId) this.owner.delete(key);
    }
    for (const key of [p.planetId, p.target?.Planet.id, p.substationId]) if (key) {
      const group = this.shared.get(key);
      if (add) {
        if (group) group.add(p);
        else this.shared.set(key, new Set([p]));
      } else if (group?.delete(p) && !group.size) this.shared.delete(key);
    }
  }
  override set(id: string, p: PlayerState) {
    const prev = this.get(id);
    if (prev) this.index(prev, false);
    this.index(p, true);
    return super.set(id, p);
  }
  override delete(id: string) {
    const prev = this.get(id);
    if (prev) this.index(prev, false);
    return super.delete(id);
  }
  override clear() { super.clear(); this.owner.clear(); this.shared.clear(); }
}

class Empire {
  players = new Roster();
  /** Players followed read-only (another commander's deck); account is -1 for these. */
  private watched = new Map<string, number>();   // player → how many holders (deck, crew…)
  private foreground = ''; // pilot visible on the bridge, independent of work lent to this pilot
  private listeners = new Set<Fn>();
  /** One queued follow-up per pilot. Refresh callers wait for that specific read. */
  private dirty = new Map<string, Batch>();
  /** A cancelled read still occupies a slot until its network request finishes. */
  private reading = new Map<string, Reading | null>();
  private cooling = new Set<string>();
  private lastFull = 0;
  /** Players re-read because their day ended: the block of the last try. */
  private dayTry = new Map<string, number>();
  private grassTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {
    if (typeof window === 'undefined') return;
    wallet.onChange(() => this.sync());
    // A gap can hide combat receipts. The advancing block immediately following
    // this signal drains these requests together with any backstop due that block.
    live.onReconnect(() => {
      const active = wallet.active?.playerId;
      const refresh=(id:string)=>{this.awaitPower(id);this.invalidate(id);};
      if (active) refresh(active);
      for (const id of this.watched.keys()) refresh(id);
      for (const [id, read] of this.reading) if (read) refresh(id);
      // A missed connection can dilute a station-only helper's share too.
      for (const p of this.players.values()) if (p.storedCapacity || p.substationId) refresh(p.playerId);
      this.emit();
    });
    live.onBlock((b) => {
      // Midnight UTC switches every rig off, and no event says so.
      const now = Date.parse(b.time) / 1000;
      for (const [id, p] of this.players) {
        if (!p.day || now < Number(p.day.deadline)) { this.dayTry.delete(id); continue; }
        // A read that couldn't get the new day is tried again every 8 blocks, not every block.
        const tried = this.dayTry.get(id);
        if (tried == null || b.height - tried >= 8) { this.dayTry.set(id, b.height); this.queue(id); }
      }
      // The backstop re-read: every 20 blocks (about half a minute), or every 40 while GRASS patches values as they change
      // (it never says when a value drops to zero: the guild deletes that row without a word).
      if (b.height - this.lastFull >= (grass.state === 'live' ? 40 : 20)) {
        this.lastFull = b.height;
        for (const id of this.players.keys()) this.queue(id);
        this.sync(); // Includes pilots whose first read failed.
      } else this.flush();
    });
    live.onTx((tx) => {
      let affected = false, pending=false;
      for (const e of tx.events) {
        const g=e.type==='EventGrid' && gridRecord(e.data);
        const power=e.type==='EventOwnerReactorDiversity' || g && (g.objectType===4 ? g.field==='connectionCapacity' :
          g.objectType===1 && ['capacity','load','structsLoad'].includes(g.field));
        for (const id of touchedIds(e.type, e.data)) {
          if (this.route(id, pilot=>{
            if (power) {this.awaitPower(pilot);pending=true;}
            this.invalidate(pilot,tx.height);
          })) affected=true;
        }
      }
      if (pending) this.emit();
      if (affected) this.flush();
    });
    txq.onSettled((j) => {
      if (!j.playerId || !this.players.has(j.playerId)) return;
      if (j.status === 'success') this.invalidate(j.playerId, j.height);
      else this.queue(j.playerId);
      this.flush();
    });
    // The queue asks us how charged a player is before it sends a struct action.
    txq.chargeOf = (pid) => { const p = this.players.get(pid); return p ? this.charge(p) : null; };
    this.sync();
  }

  onChange(f: Fn) { this.listeners.add(f); f(); return () => this.listeners.delete(f); }
  private emit() { safeEach(this.listeners, (f) => f()); }

  private awaitPower(id:string) {
    const p=this.players.get(id);
    if (p) {p.gridPending=true;p.online=false;}
  }

  get commander(): PlayerState | null {
    const a = wallet.active;
    return a?.playerId ? this.players.get(a.playerId) ?? null : null;
  }

  /** Blocks since the player's last action — the battery every struct action draws on. */
  charge(p: PlayerState): number {
    const h = live.height || p.readHeight;
    return Math.max(0, h - p.lastAction);
  }

  /** Re-read the roster of players from the wallet's accounts. */
  sync() {
    const want = new Map(wallet.accounts.filter((a) => a.playerId).map((a) => [a.playerId!, a]));
    let changed = false;
    for (const id of new Set([...this.players.keys(), ...this.reading.keys(), ...this.dirty.keys()])) {
      const a = want.get(id), p = this.players.get(id) ?? this.reading.get(id);
      if ((!a && !this.watched.has(id)) || (p && (p.account !== (a?.index ?? -1) || (a && p.address !== a.address)))) {
        changed = this.forget(id) || changed;
      }
    }
    for (const id of [...want.keys(), ...this.watched.keys()]) if (!this.players.has(id) && !this.reading.get(id)) this.queue(id);
    if (changed) this.emit();
    this.flush();
  }

  /** Follow any player read-only. */
  watch(playerId: string, foreground = false) {
    if (wallet.byPlayer(playerId)) return;
    if (foreground) this.foreground=playerId;
    this.watched.set(playerId, (this.watched.get(playerId) || 0) + 1);
    if (!this.reading.get(playerId)) this.queue(playerId);
    this.flush();
  }
  unwatch(playerId: string, foreground = false) {
    if (foreground && this.foreground===playerId) this.foreground='';
    const n = this.watched.get(playerId) || 0;
    if (n > 1) { this.watched.set(playerId, n - 1); return; }
    if (!this.watched.delete(playerId) || wallet.byPlayer(playerId)) return;
    this.forget(playerId);
    this.emit();
  }
  private forget(id: string) {
    const active = this.reading.get(id);
    if (active) { this.reading.set(id, null); active.controller.abort(); }
    this.cancelGrass(id);
    this.dirty.get(id)?.wait.forEach((done) => done());
    this.dirty.delete(id);
    this.dayTry.delete(id);
    return this.players.delete(id);
  }
  /** True when this wallet can sign for the player. */
  commands(playerId: string) { return !!wallet.byPlayer(playerId); }

  async refresh(playerId?: string) {
    const ids = playerId ? [playerId] : [...wallet.playerIds(), ...this.watched.keys()];
    const pending = ids.map((id) => new Promise<void>((done) => this.queue(id).wait.push(done)));
    this.flush();
    await Promise.all(pending);
  }

  private route(id: string, request: (pilot: string) => void) {
    const shared = this.players.shared.get(id);
    if (shared) {
      for (const p of shared) request(p.playerId);
      return true;
    }
    const owner = this.players.has(id) || this.reading.get(id) ? id : this.players.owner.get(id);
    if (!owner) return false;
    request(owner);
    return true;
  }

  private queue = (id: string) => {
    if (!this.dirty.has(id)) this.dirty.set(id, { wait: [] });
    return this.dirty.get(id)!;
  };

  // A transaction or a gap can invalidate the entire draft. Keep the
  // slot until it unwinds. A manual caller waits through at most one retry.
  private invalidate(id: string, receipt?: number) {
    const previous=this.players.get(id);
    if (previous) previous.workPending=true;
    const next = this.queue(id), active = this.reading.get(id);
    // Several receipts can describe one committed block. Keep its read
    // running and coalesce the remaining notifications into one follow-up.
    if (receipt) {
      next.receipt = Math.max(next.receipt || 0, receipt);
      if (receipt <= (active?.receipt || 0)) return;
    }
    if (!active) return;
    this.reading.set(id, null);
    active.controller.abort();
    if (!active.retry) next.wait.push(...active.wait.splice(0));
    next.retry = true;
  }

  /** Refill each free slot immediately. Commander, visible pilot, then FIFO. */
  private flush() {
    if (!this.dirty.size || this.reading.size >= 4) return;
    const start = (id: string) => {
      if (this.reading.has(id) || this.cooling.has(id)) return;
      const batch = this.dirty.get(id)!;
      this.dirty.delete(id);
      void this.read(id, batch).finally(() => {
        this.reading.delete(id);
        batch.wait.forEach((done) => done());
        this.flush();
      });
    };
    const active = this.dirty.size > 1 && wallet.active?.playerId;
    if (active && this.dirty.has(active)) start(active);
    if (this.reading.size<4 && this.foreground && this.dirty.has(this.foreground)) start(this.foreground);
    for (const id of this.dirty.keys()) {
      if (this.reading.size >= 4) break;
      start(id);
    }
  }

  private async read(playerId: string, batch: Batch) {
    this.cancelGrass(playerId);
    const acct = wallet.byPlayer(playerId);
    const controller = new AbortController(), { signal } = controller;
    this.reading.set(playerId, { ...batch, account: acct?.index ?? -1, address: acct?.address, controller });
    if (!acct && !this.watched.has(playerId)) return;
    try {
      // A long read cannot speak for blocks that arrived after it started.
      const minHeight = Math.max(live.height, batch.receipt || 0) || await lcd.latestHeight(signal).then((r) => r.height).catch(() => 0);
      if (signal.aborted) return;
      const readAt = Date.now();
      const pf: PlayerFull = await lcd.player(playerId, signal);
      if (!this.reading.get(playerId)) return;
      const P = pf.Player;
      if (P.id !== playerId) throw Error('Player changed');
      const g = pf.gridAttributes || {};
      const [planet, fleet, grid] = await Promise.all([
        P.planetId ? lcd.planet(P.planetId, signal).catch(() => null) : Promise.resolve(null),
        P.fleetId ? lcd.fleet(P.fleetId, signal).catch(() => null) : Promise.resolve(null),
        readPower(pf,signal),
      ]);
      if (!this.reading.get(playerId)) return;
      if (planet && (planet.Planet.id !== P.planetId || planet.Planet.owner !== playerId) ||
          fleet && (fleet.id !== P.fleetId || fleet.owner !== playerId)) throw Error('Colony changed');
      const destination = fleet && fleet.status === 'away' && fleet.locationType === 'planet' && fleet.locationId
        ? lcd.planet(fleet.locationId, signal).catch(() => null) : undefined;
      const ids = new Map<string, string>();
      for (const site of [planet?.Planet, fleet]) if (site)
        for (const row of [site.space, site.air, site.land, site.water])
          for (const id of row || []) if (id) ids.set(id, site.id);
      if (fleet?.commandStruct) ids.set(fleet.commandStruct, fleet.id);
      // The roster comes from home and our fleet. Read it while checking
      // the other world, then validate both before starting any work reads.
      const [target,roster] = await Promise.all([destination ?? null,
        structsByIds(ids.keys(), [playerId], minHeight, { fresh: true, signal, concurrentRead:destination })]);
      if (signal.aborted) return;
      if (target && target.Planet.id !== fleet?.locationId) throw Error('Destination changed');
      const structs = new Map<string, OwnedStruct>();
      for (const s of roster.values()) {
        const o = toOwned(s);
        if (!o.locationId || s.Struct.owner !== playerId || ids.get(o.id) !== o.locationId) throw Error('Roster changed');
        if (o.typeId) structs.set(o.id, o);
      }
      if (!this.reading.get(playerId)) return;
      const prev = this.players.get(playerId);
      const unreadWork = new Set([...ids.keys()].filter(id=>!structs.has(id)));
      const mineNow = [...structs.values()].filter((s) => !s.destroyed);
      const [builds, steps, raid] = await Promise.all([
        jobs(mineNow.filter((s) => s.materialized && !s.built), (id) => lcd.buildWork(id, signal), (id)=>{
          unreadWork.add(id);
          return prev?.builds.get(id);
        }),
        jobs(mineNow.filter((s) => s.built && rigKind(s.type)), (id) => lcd.production(id, signal)),
        target && P.fleetId ? lcd.raidWork(P.fleetId, signal).catch(() => null) : Promise.resolve(null),
      ]);
      const scope = this.reading.get(playerId);
      if (!scope) return;
      const stepOf = new Map([...steps].map(([id, x]) => [id, x.production]));
      const retainedSteps = new Set<string>();
      // A step that couldn't be read keeps its last answer, while its day lasts.
      for (const s of mineNow) if (rigKind(s.type) && !stepOf.has(s.id)) {
        const old = prev?.steps.get(s.id);
        if (old && prev?.day && live.now() / 1000 < Number(prev.day.deadline)) {
          stepOf.set(s.id, old);
          retainedSteps.add(s.id);
        }
      }
      const day = [...steps.values()].map((x) => x.window).sort((a, b) => Number(b.height) - Number(a.height))[0]
        // No rig, no day to wait for the end of.
        ?? (mineNow.some((s) => s.built && rigKind(s.type)) ? prev?.day : null) ?? null;
      // A reset can land between the two machine reads. A solved or
      // inactive step has no job.day of its own to reveal that mismatch.
      for (const [id,x] of steps)
        if (x.window.day!==day?.day || x.window.deadline!==day.deadline) retainedSteps.add(id);
      const current = wallet.byPlayer(playerId);
      if ((current?.index ?? -1) !== scope.account || current?.address !== scope.address) { this.sync(); return; }
      const st: PlayerState = {
        playerId, account: scope.account, address: scope.address ?? P.primaryAddress,
        name: P.name || playerId, pfp: P.pfpClientRenderAttributes, guildId: P.guildId, substationId: P.substationId,
        planetId: P.planetId, fleetId: P.fleetId,
        alpha: big(pf.playerInventory?.rocks?.amount), ore: num(g.ore),
        ...grid,
        lastAction: num(g.lastAction),
        online: powered(grid),
        planet, fleet, target, structs, builds, unreadWork, raid, steps: stepOf, retainedSteps, day, readAt, readHeight: minHeight,
      };
      if (scope.patches) {
        for (const apply of scope.patches.values()) apply(st);
        st.online = powered(st);
      }
      this.players.set(playerId, st);
      // Keep the vault's label in step with the chain name.
      if (current && P.name && current.label !== P.name && (current.label === 'Commander' || /^Replicant/.test(current.label))) wallet.setAccount(current.index, { label: P.name });
      this.emit();
    } catch (e) {
      if (signal.aborted) return;
      console.warn('[empire] read failed', playerId, e);
      // Throttle only this pilot. A failure alone never schedules another request.
      this.cooling.add(playerId);
      setTimeout(() => { this.cooling.delete(playerId); this.flush(); }, 2000);
    }
  }

  /** The object identifies the affected colony more precisely than the event's actor.
   * Coalesce bursts per pilot. A read starting in the meantime already covers the event. */
  onGrass(e: GrassEvent): void {
    if (this.applyGrass(e)) return;
    const object = e.objectId || e.detail?.struct_id || e.detail?.fleet_id || (e.kind === 'player' && e.playerId);
    for (const id of [object, e.planetId, e.playerId]) if (id && this.route(id, this.deferGrass)) return;
  }
  private deferGrass = (id: string) => {
    if (this.grassTimers.has(id) || this.dirty.has(id)) return;
    this.grassTimers.set(id, setTimeout(() => {
      this.grassTimers.delete(id);
      void this.refresh(id);
    }, 2500));
  };
  private cancelGrass(id: string) {
    const timer = this.grassTimers.get(id);
    if (timer !== undefined) { clearTimeout(timer); this.grassTimers.delete(id); }
  }

  /** Apply a GRASS event to what we hold, in place. True when that was all it needed; false when
   * the player should be re-read (an event we don't patch, a stub, or a value that doesn't follow
   * from the one we hold, which means we missed something). */
  applyGrass(e: GrassEvent): boolean {
    if (e.stub) return false;
    const changed = e.kind === 'grid' ? this.patchGrid(e) : e.kind === 'planet' ? this.patchPlanet(e) : null;
    if (changed === true) this.emit();
    return changed !== false && changed !== null;
  }

  /** Retry once. On a busy feed retain only the latest write per field, so
   * continuous updates can't starve either the snapshot or its callers. */
  private patched(id: string, field: string, apply: (p: PlayerState) => void) {
    const active = this.reading.get(id);
    if (!active) return;
    if (!active.retry) return this.invalidate(id);
    (active.patches ??= new Map()).set(field, apply);
  }

  /** A planet can be the home of one pilot and a raid target for several others. */
  private patchWorld(id: string, field: string, write: (pl: PlanetFull) => boolean) {
    let change: true | 'same' | null = null;
    for (const p of this.players.shared.get(id) ?? []) for (const pl of [p.planet, p.target]) {
      if (pl?.Planet.id !== id) continue;
      if (write(pl)) {
        this.patched(p.playerId, id + field, (next) => {
          for (const world of [next.planet, next.target]) if (world?.Planet.id === id) write(world);
        });
        change = true;
      }
      else change ??= 'same';
    }
    return change;
  }

  /** A grid value: the player's own (ore, power, lastAction), their substation's share, their planet's ore. */
  private patchGrid(e: GrassEvent): boolean | 'same' | null {
    // Only the chain-precision value: `value` is in display units (watts, alpha), not what we hold.
    const v = e.data.value_p, was = e.data.value_old_p;
    const id = e.objectId;
    if (v == null || !id) return false;
    const val = String(v), old = was == null ? null : String(was);
    // Holds `cur`? Then nothing to do. Holds the old value? Then patch. Else we're out of step.
    const step = (cur: string): 'same' | 'patch' | 'resync' => (cur === val ? 'same' : old == null || cur === old ? 'patch' : 'resync');
    const p = this.players.get(id);
    const exact=typeof v!=='number' || Number.isSafeInteger(v);
    if (p) {
      const fields: Record<string, 'ore' | 'load' | 'structsLoad' | 'capacity' | 'lastAction'> = { ore: 'ore', load: 'load', structsLoad: 'structsLoad', capacity: 'capacity', lastAction: 'lastAction' };
      const f = fields[e.category];
      if (!f) return 'same';      // a value we don't hold (nonce, proxyNonce…)
      const r = step(String(f==='capacity'?p.storedCapacity ?? p.capacity:p[f]));
      // Neither a raw capacity nor a raw structsLoad can replace its
      // projection. Ask the keeper to discount stake and expired shifts.
      if (r!=='same' && (f==='capacity' || f==='structsLoad' || f==='load' && (r==='resync' || !exact || !gridAmount(val)))) {
        this.awaitPower(id);
        this.invalidate(id);
        this.flush();
        return true;
      }
      if (r !== 'patch') return r === 'same' ? 'same' : false;
      const write = (next: PlayerState) => {
        if (f === 'ore' || f === 'lastAction') next[f] = Number(val); else next[f] = big(val);
      };
      write(p);
      p.online = powered(p);
      this.patched(id, f, write);
      return true;
    }
    if (e.category === 'connectionCapacity') {
      const group = this.players.shared.get(id);
      if (!group) return null;
      const on = [...group].filter((x) => x.substationId === id);
      if (!on.length) return null;
      const verified=exact && gridAmount(val);
      const next = big(val);
      let changed = false, resync=false;
      for (const x of on) {
        if (!verified || x.gridPending || step(String(x.connectionCapacity))==='resync') {
          this.awaitPower(x.playerId);
          resync=true;
          continue;
        }
        if (x.connectionCapacity===next) continue;
        x.connectionCapacity = next;
        x.online = powered(x);
        this.patched(x.playerId, id, (p) => {
          if (p.substationId === id) p.connectionCapacity = next;
        });
        changed = true;
      }
      if (resync) {this.emit();return false;}
      return changed || 'same';
    }
    if (e.category === 'ore') return this.patchWorld(id, e.category, (pl) => {
      if (pl.gridAttributes?.ore === val) return false;
      pl.gridAttributes = { ...pl.gridAttributes, ore: val };
      return true;
    });
    return null;
  }

  /** Planet activity: a struct's health, status or build clock; a planet's shield. */
  private patchPlanet(e: GrassEvent): boolean | 'same' | null {
    const d = e.detail;
    const sid = typeof d.struct_id === 'string' ? d.struct_id : '';
    const p = this.ownerOf(sid);
    const struct = p?.structs.get(sid);
    const update = (fields: Partial<OwnedStruct>) => {
      Object.assign(struct!, fields);
      this.patched(p!.playerId, sid + e.category, (next) => {
        const unit = next.structs.get(sid);
        if (unit) Object.assign(unit, fields);
      });
    };
    switch (e.category) {
      case 'struct_health': {
        if (!struct) return null;
        if (struct.health === Number(d.health)) return 'same';
        if (d.health_old != null && struct.health !== Number(d.health_old)) return false;
        update({ health: Number(d.health) });
        return true;
      }
      case 'struct_status': {
        if (!struct) return null;
        const st = Number(d.status);
        if (struct.status === st) return 'same';
        if (d.status_old != null && struct.status !== Number(d.status_old)) return false;
        // A struct that finished building, came online or fell has new actions and new loads:
        // the flags patch now, the re-read brings the rest.
        // Sold to a Fleet Depot: gone, its slot free.
        if (st & 256) return false;
        update({ status: st, materialized: !!(st & 1), built: !!(st & 2), online: !!(st & 4), hidden: !!(st & 16), destroyed: !!(st & 32), locked: !!(st & 64) });
        // A rig going on or off changes its daily step too.
        return (st & 32) || ((st ^ Number(d.status_old ?? st)) & 2) || rigKind(struct.type) ? false : true;
      }
      case 'struct_block_build_start': {
        if (!struct) return null;
        update({ blockStartBuild: Number(d.block) || 0 });
        return false;   // a new clock is a new challenge: read it
      }
      case 'shield_change': {
        const pid = e.planetId;
        if (!pid || d.planetary_shield == null) return null;
        const planetaryShield = String(d.planetary_shield);
        return this.patchWorld(pid, e.category, (pl) => {
          if (pl.planetAttributes?.planetaryShield === planetaryShield) return false;
          pl.planetAttributes = { ...pl.planetAttributes, planetaryShield };
          return true;
        });
      }
    }
    return null;
  }

  /** Every struct across the empire. */
  *allStructs(): Iterable<[PlayerState, OwnedStruct]> {
    for (const p of this.players.values()) for (const s of p.structs.values()) yield [p, s];
  }

  ownerOf(objectId: string): PlayerState | null { const pid = this.players.owner.get(objectId); return pid ? this.players.get(pid) ?? null : null; }
  /** True when the object belongs to a player this wallet commands (not one we only watch). */
  isMine(objectId: string) { const pid = this.players.owner.get(objectId) ?? (this.players.has(objectId) ? objectId : undefined); return !!pid && this.commands(pid); }
  /** True for any object we track, watched players included. */
  isTracked(objectId: string) { return this.players.owner.has(objectId) || this.players.has(objectId) || this.players.shared.has(objectId); }
}

/** A previous answer can keep a worker occupied while a fresh reading is unavailable. */
async function jobs<T>(list: OwnedStruct[], read: (id: string) => Promise<T>, fallback?: (id:string)=>T|undefined): Promise<Map<string, T>> {
  const out = new Map<string, T>();
  await Promise.all(list.map(async (s) => { const v = await read(s.id).catch(() => fallback?.(s.id)); if (v) out.set(s.id, v); }));
  return out;
}

export function toOwned(s: StructFull): OwnedStruct {
  const a = s.structAttributes || {};
  const st = num(a.status);
  return {
    id: s.Struct.id, typeId: Number(s.Struct.type), type: typeOf(s.Struct.type),
    locationType: s.Struct.locationType, locationId: s.Struct.locationId, ambit: s.Struct.operatingAmbit, slot: num(s.Struct.slot),
    health: num(a.health), status: st,
    materialized: !!(st & 1), built: !!(st & 2), online: !!(st & 4), hidden: !!(st & 16), destroyed: !!(st & 32), locked: !!(st & 64),
    blockStartBuild: num(a.blockStartBuild),
    defenders: s.structDefenders || [], protectedStructIndex: num(a.protectedStructIndex), ore: num(s.gridAttributes?.ore),
  };
}

/** Object ids an event payload touches. */
export function touchedIds(type: string, d: any): string[] {
  if (!d || typeof d !== 'object') return [];
  const out: string[] = [];
  const push = (v: unknown) => { if (typeof v === 'string' && /^\d+-\d+$/.test(v)) out.push(v); };
  // Each typed event's attribute is its single field, so payloads arrive unwrapped; accept both.
  const u = (k: string) => (d[k] && typeof d[k] === 'object' ? d[k] : d) as any;
  const attrObject = (rec: any) => { const m = /^\d+-(\d+)-(\d+)$/.exec(String(rec?.attributeId ?? '')); if (m) out.push(`${m[1]}-${m[2]}`); };
  switch (type) {
    case 'EventGrid': attrObject(u('gridRecord')); break;
    case 'EventStructAttribute': attrObject(u('structAttributeRecord')); break;
    case 'EventPlanetAttribute': attrObject(u('planetAttributeRecord')); break;
    case 'EventStruct': { const x = u('structure'); push(x.id); push(x.owner); push(x.locationId); break; }
    case 'EventPlanet': { const x = u('planet'); push(x.id); push(x.owner); break; }
    case 'EventFleet': { const x = u('fleet'); push(x.id); push(x.owner); push(x.locationId); break; }
    case 'EventPlayer': push(u('player').id); break;
    case 'EventStructDefender': { const x = u('structDefender'); push(x.protectedStructId); push(x.defendingStructId); break; }
    case 'EventAttack': { const a = u('eventAttackDetail'); push(a.attackerStructId); push(a.attackerPlayerId); for (const s of a.eventAttackShotDetail || []) { push(s.targetStructId); push(s.targetPlayerId); } break; }
    case 'EventRaid': { const r = u('eventRaidDetail'); push(r.planetId); push(r.fleetId); break; }
    case 'EventOreMine': case 'EventAlphaRefine': case 'EventOreTheft': {
      const x = u(type === 'EventOreMine' ? 'eventOreMineDetail' : type === 'EventAlphaRefine' ? 'eventAlphaRefineDetail' : 'eventOreTheftDetail');
      push(x.playerId); push(x.victimPlayerId); push(x.thiefPlayerId); break;
    }
    case 'EventHashSuccess': { const x = u('eventHashSuccessDetail'); push(x.objectId); push(x.planetId); break; }
    case 'EventWork': { const j = d.job || {}; push(j.objectId); push(j.planetId); break; }
    case 'EventProduction': { const x = u('production'); push((x.production || x).playerId); push((x.production || x).structId); break; }
    case 'EventProductionOwner': { const o = (u('snapshot').owner || {}) as any; push(o.playerId); break; }
    default:
      for (const v of Object.values(d)) { push(v); if (v && typeof v === 'object') for (const w of Object.values(v as object)) push(w); }
  }
  return out;
}

export const empire = new Empire();
