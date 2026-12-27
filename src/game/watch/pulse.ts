/** Guild Watch reads public gameplay, never chat, orders in progress or presence.
 * Membership means the current roster. A player's actions before a guild change
 * cannot be assigned historically from that roster alone. */
import { cache } from '../../cache/idb';
import { LCD_URL } from '../../chain/lcd';
import { live, RPC_WS_URL, txEvents, type LiveTx } from '../../chain/live';
import { store, type FeedItem } from '../../chain/store';
import { typeOf } from '../../data/catalogue';
import { grass, type GrassEvent } from '../../grass/grass';
import { session } from '../../guild/session';
import { chainId } from '../../wallet/tx';
import { txq, type TxJob } from '../../wallet/queue';
import { formatDecimal } from '../economy';

export interface PulseEvent {
  id: string;
  at: number;
  height: number;
  playerId?: string;
  playerName?: string;
  hull?: number;
  subject?: string;
  /** Reported planet, trading depot or attack transaction. Never a battle ID. */
  context?: string;
  role: 'scout' | 'maker' | 'captain' | 'guild';
  title: string;
  detail: string;
  path?: string;
}

const HOUR = 3_600_000, LIMIT = 512, NS = 'watch-pulse';
const network = LCD_URL + '|' + RPC_WS_URL;

/** Observations, not a census. Unknown times cannot support an hourly count. */
export function pulseHours(events: PulseEvent[], now: number): number[] {
  const hours = Array<number>(24).fill(0);
  const first = Math.floor(now / HOUR) - 23;
  for (const e of events) {
    if (!(e.at > 0 && e.at <= now)) continue;
    const i = Math.floor(e.at / HOUR) - first;
    if (i >= 0 && i < 24) hours[i]++;
  }
  return hours;
}

const labels = {
  explore: ['scout', 'Planet discovered'], fleet: ['scout', 'Fleet moved'],
  build: ['maker', 'Construction started'], built: ['maker', 'Assembly complete'], power: ['maker', 'Machine activated'],
  mine: ['maker', 'Ore mined'], refine: ['maker', 'Alpha refined'], step: ['maker', 'Production step credited'],
  infuse: ['maker', 'Generator fueled'], buy: ['maker', 'Ship purchased'], sell: ['maker', 'Ship sold'],
  attack: ['captain', 'Attack recorded'], raid: ['captain', 'Raid update'], theft: ['captain', 'Ore seized'],
  guard: ['captain', 'Guard assigned'], import: ['guild', 'Depot delivery'], guild: ['guild', 'Guild updated'],
} as const;
type Kind = keyof typeof labels;
// Persist only a compact, allowlisted public fact. Names and links are derived at
// display time. Never accept a path, job label, account or raw payload from disk.
interface Fact {
  kind: Kind; player?: string; guild?: string; seq?: number; height: number; at: number;
  // Undefined means missing. Null means sources disagree for this headline.
  planet?: string | null; depot?: string | null; hash?: string | null;
  // A catalogue ID, settled amount in base units, or a production credit.
  info?: number | [rig: number, step: number, required: number] | null;
}
type Put = (f: Fact) => void;
const id = (value: unknown, prefix: string): value is string =>
  typeof value === 'string' && value.startsWith(prefix + '-') && /^\d{1,2}-[1-9]\d{0,19}$/.test(value) &&
  (value.length < prefix.length + 21 || value.slice(-20) <= '18446744073709551615');
function integer(value: unknown) {
  if (typeof value === 'string' && /^[1-9]\d{0,15}$/.test(value)) value = Number(value);
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
}
const stamp = (s: unknown) => typeof s === 'string' && /^\d{4}-\d\d-\d\d[T ]/.test(s) ? integer(Date.parse(s)) : 0;
const combat = (s: unknown) => typeof s === 'string' && /^[0-9a-f]{64}$/i.test(s) ? s.toUpperCase() : undefined;
function member(player: unknown, guild: string) {
  if (!id(player, '1')) return false;
  const row = store.players.get(player);
  return !!row && row.id === player && row.guildId === guild;
}
function nickname(player: string) {
  const raw = store.players.get(player)?.name;
  return (typeof raw === 'string' && raw.slice(0, 60).replace(/[<>\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/gu, '').trim()) || player;
}
const belongs = (f: Fact, guild: string) => f.kind === 'guild' || f.kind === 'import'
  ? !f.player && f.guild === guild : member(f.player, guild);

// Rebuild from numbers even on cache restore. Never take a hull name or
// amount from a feed sentence, player nickname or job label.
function checkedInfo({ kind, info: raw }: Fact): Fact['info'] {
  if (raw == null) return;
  if (kind === 'step' && Array.isArray(raw) && raw.length === 3) {
    const rig = integer(raw[0]), step = integer(raw[1]), required = integer(raw[2]);
    if ((rig === 1 || rig === 2) && step && step <= required && required <= 0xffffffff) return [rig, step, required];
    return;
  }
  const n = integer(raw);
  if (!n) return;
  switch (kind) {
    case 'buy': case 'sell': case 'import': return n >= 2 && n <= 13 ? n : undefined;
    case 'build': case 'attack': return typeOf(n)?.id;
    case 'mine': case 'theft': case 'refine': case 'infuse': return n;
  }
}

function describe({ kind, info }: Fact) {
  if (!info) return;
  if (Array.isArray(info)) return (info[0] === 1 ? 'Mining ' : 'Refining ') + info[1] + '/' + info[2];
  if (kind === 'mine' || kind === 'theft') return info + ' ore';
  if (kind === 'refine' || kind === 'infuse') return formatDecimal(BigInt(info), 6) + ' Alpha';
  return typeOf(info)?.type;
}

// Two actions can share the block/player key. Keep a known detail through
// sparse duplicates but never choose a conflicting one by arrival order.
function agree<T>(a: T | undefined, b: T | undefined) {
  if (a === undefined) return b;
  return b === undefined || String(a) === String(b) ? a : null;
}

function reconcile(next: Fact, prev: Fact) {
  next.planet = agree(prev.planet, next.planet);
  next.hash = agree(prev.hash, next.hash);
  next.depot = agree(prev.depot, next.depot);
  next.info = agree(prev.info, next.info);
  return next;
}

// A headline per block, commander and action. This is the stable common key
// across feeds: the store often lacks hashes, GRASS has planet sequences instead.
function key(f: Fact) {
  const stamp = f.height || (f.seq && f.planet ? f.planet + '.' + f.seq : f.hash || 'at' + f.at);
  return [f.player || f.guild, f.kind, stamp].join(':');
}

// Derive this after reconciliation, including on cache restore. Only these
// planet events carry their own location across every source. Other links
// can come from today's home or fleet, or a planet owner standing in for an actor.
function context({ kind, planet, depot, hash, info }: Fact) {
  if (planet === null || depot === null || hash === null || info === null) return;
  if (kind === 'attack') return hash;
  if (kind === 'buy' || kind === 'sell') return depot;
  if (!depot && (kind === 'explore' || kind === 'raid' || kind === 'step')) return planet;
}

function event(f: Fact, playerName?: string): PulseEvent {
  const [role, title] = labels[f.kind];
  // An attack can name the same ship, and ore can have the same number.
  // Only an unambiguous build or depot receipt supports trying a hull.
  const { kind, info } = f;
  const hull = typeof info === 'number' && info >= 2 && info <= 13 && f.depot !== null &&
    (kind === 'build' || kind === 'buy' || kind === 'sell' || kind === 'import') &&
    typeOf(info)?.category === 'fleet' ? info : undefined;
  // A single transaction can include several attackers. The archive
  // checks this actor against the transaction before staging the replay.
  const path = f.hash && f.player && f.kind === 'attack' ? '/combat/' + f.hash + '/by/' + f.player
    : f.depot ? '/economy/depot/' + f.depot
    : f.planet ? '/planet/' + f.planet : f.player ? '/player/' + f.player : '/guild/' + f.guild;
  const subject = [describe(f), f.depot || f.planet].filter(Boolean).join(' · ');
  return { id: key(f), at: f.at, height: f.height, playerId: f.player, playerName, hull, role, title, subject, context: context(f),
    detail: [playerName || f.guild, subject].filter(Boolean).join(' · '), path };
}

function feed(item: FeedItem, put: Put) {
  const { playerId: player, height, planetId: planet, hash } = item;
  let kind: Kind;
  switch (item.kind) {
    case 'attack': case 'explore': case 'raid': case 'theft': case 'infuse': case 'mine': case 'refine': kind = item.kind; break;
    case 'build': kind = item.tone === 'player' ? 'built' : 'build'; break;
    case 'fleet':
      if (item.tone === 'neutral' && / at depot 12-\d+$/.test(item.text)) {
        const depot = item.text.split(' ').at(-1);
        put({ kind: item.text.lastIndexOf(' sold ') > item.text.lastIndexOf(' bought ') ? 'sell' : 'buy',
          depot, player, height, at: item.replay ? 0 : item.at });
        return;
      }
      kind = 'fleet'; break;
    case 'other':
      if (!/ finished (mining|refining) step \d+\/\d+$/.test(item.text)) return;
      kind = 'step'; break;
    default: return; // includes player-arrival narration, which is not presence
  }
  // The store can substitute the current time for an undated replay. Only
  // attribute an age to that record once we have its actual block or receipt.
  put({ kind, player, planet, hash, height, at: item.replay ? 0 : item.at });
}

function transaction(tx: LiveTx, put: Put) {
  const { height, hash, time: at } = tx;
  const signer = tx.signer && store.byAddress.get(tx.signer);
  for (const { type, data } of tx.events) {
    if (!data || typeof data !== 'object') continue;
    const d = data[type[0]?.toLowerCase() + type.slice(1) + 'Detail'] || data;
    const base = { height, at, player: d.playerId, planet: d.planetId };
    switch (type) {
      case 'EventFleetDepotShipIn': case 'EventFleetDepotShipOut':
        put({ ...base, kind: type.endsWith('In') ? 'buy' : 'sell', depot: d.depotId, info: d.typeId }); break;
      case 'EventFleetDepotImport':
        for (const side of [d.source, d.receiver]) {
          if (id(side?.depotId, '12') && side.guildId === '0-' + side.depotId.slice(3))
            put({ kind: 'import', height, at, guild: side.guildId, depot: side.depotId, info: d.typeId });
        }
        break;
      case 'EventGuild': put({ kind: 'guild', height, at, guild: (d.guild || d).id }); break;
      case 'EventOreMine': put({ ...base, kind: 'mine', info: d.amount }); break;
      case 'EventAlphaRefine': put({ ...base, kind: 'refine', info: d.amount }); break;
      case 'EventAlphaInfuse': put({ ...base, kind: 'infuse', info: d.amount }); break;
      case 'EventOreTheft': put({ ...base, kind: 'theft', player: d.thiefPlayerId, info: d.amount }); break;
      case 'EventRaid': put({ ...base, kind: 'raid', player: store.fleets.get(d.fleetId)?.owner }); break;
      case 'EventAttack': put({ ...base, kind: 'attack', hash, player: d.attackerPlayerId, info: d.attackerStructTypeId }); break;
      case 'EventStruct': {
        const s = d.structure || d;
        if (tx.action?.endsWith('MsgStructBuildInitiate')) put({ height, at, kind: 'build', player: s.owner, planet: s.locationId, info: s.type });
        break;
      }
      case 'EventPlanet':
        if (tx.action?.endsWith('MsgPlanetExplore')) put({ ...base, kind: 'explore', player: d.owner, planet: d.id });
        break;
      case 'EventFleet':
        if (tx.action?.endsWith('MsgFleetMove')) put({ ...base, kind: 'fleet', player: d.owner, planet: d.locationId });
        break;
      case 'EventProduction': {
        const credit = d.action ? d : d.production;
        const rig = credit?.production, step = integer(credit?.creditedStep);
        if (credit?.action === 'credited' && (credit.payout ?? false) === false && rig && step)
          put({ kind: 'step', player: rig.playerId, planet: rig.planetId, height, at, info: [rig.kind, step, rig.required] });
        break;
      }
      case 'EventHashSuccess':
        if (d.category === 'build' && id(d.playerId, '1')) put({ ...base, kind: 'built' });
        break;
    }
  }
  if (tx.action?.endsWith('MsgStructActivate') && signer) put({ kind: 'power', player: signer, at, height });
}

function receipt(j: TxJob, put: Put) {
  if (j.status !== 'success' || !j.height || !j.playerId) return;
  // updatedAt is a local queue transition, potentially days after settlement.
  // A matching dated event or block will supply the time if available.
  const base = { player: j.playerId, height: j.height, at: 0 };
  if (j.events?.length) transaction({ ...base, hash: j.hash || '', time: 0, events: j.events }, put);
  for (const { typeUrl, value } of j.msgs) {
    const depot = typeof value?.depotId === 'string' ? value.depotId : undefined;
    switch (typeUrl) {
      case '/structs.structs.MsgStructActivate': put({ ...base, kind: 'power' }); break;
      case '/structs.structs.MsgStructBuildInitiate':
        if (!value.playerId || value.playerId === j.playerId) put({ ...base, kind: 'build', info: integer(value.structTypeId) });
        break;
      case '/structs.structs.MsgStructBuildComplete': put({ ...base, kind: 'built' }); break;
      case '/structs.structs.MsgFleetMove': put({ ...base, kind: 'fleet' }); break;
      case '/structs.structs.MsgPlanetExplore': put({ ...base, kind: 'explore' }); break;
      case '/structs.structs.MsgStructDefenseSet': put({ ...base, kind: 'guard' }); break;
      case '/structs.structs.MsgFleetDepotBuy':
        if (value.deliveryMode === 'fleet') put({ ...base, kind: 'buy', depot, info: integer(value.typeId) });
        break;
      case '/structs.structs.MsgFleetDepotSell': put({ ...base, kind: 'sell', depot }); break;
    }
  }
}

function activity(e: GrassEvent, put: Put) {
  if (e.stub || e.kind !== 'planet' || !id(e.planetId, '2')) return;
  const { detail: d, height, seq, planetId: planet } = e;
  const player = d.player_id || e.playerId || store.homeOf.get(planet);
  const base = { player, planet, seq, at: stamp(e.data.time) || e.at, height: height || 0 };
  switch (e.category) {
    case 'struct_block_build_start': if (Number(d.block) !== 0) put({ ...base, kind: 'build' }); break;
    case 'struct_status': {
      const gained = Number(d.status) & ~Number(d.status_old);
      if (gained & (128 | 256 | 32)) return;
      if (gained & 2) put({ ...base, kind: 'built' });
      else if (gained & 4) put({ ...base, kind: 'power' });
      break;
    }
    case 'struct_defense_add': put({ ...base, kind: 'guard' }); break;
    case 'struct_attack': {
      const attack = d.eventAttackDetail || d;
      put({ ...base, kind: 'attack', player: attack.attackerPlayerId, hash: e.data.tx_hash, info: attack.attackerStructTypeId });
      break;
    }
    case 'raid_status': case 'fleet_arrive': case 'fleet_depart':
      // The player in the subject owns the *planet*, not the visiting fleet.
      if (e.category === 'raid_status' && d.planet_id !== undefined && d.planet_id !== planet) return;
      put({ ...base, kind: e.category === 'raid_status' ? 'raid' : 'fleet', player: store.fleets.get(d.fleet_id)?.owner }); break;
  }
}

type HistoryTx = Parameters<typeof txEvents>[0] & { txhash: string; height: string; timestamp: string };
async function publicPage(height: number, signal: AbortSignal, put: Put) {
  const query = encodeURIComponent('tx.height>' + Math.max(0, height - 400));
  const r = await fetch(LCD_URL + '/cosmos/tx/v1beta1/txs?query=' + query + '&order_by=ORDER_BY_DESC&limit=50', { signal });
  if (signal.aborted || !r.ok || Number(r.headers.get('content-length')) > 4_000_000) {
    void r.body?.cancel().catch(() => {});
    return false;
  }
  const rows: HistoryTx[] = (await r.json())?.tx_responses;
  if (signal.aborted || !Array.isArray(rows) || rows.length > 50) return false;
  // Publish the page atomically. A corrupt tail must not leave partial facts.
  const batch: Fact[] = [];
  for (const row of rows) {
    if (!integer(row?.height) || !combat(row.txhash) || !/^\d+$/.test(String(row.code ?? 0)) ||
        !Array.isArray(row.events) || row.events.length > 500 ||
        row.events.some(e => typeof e?.type !== 'string' || (e.attributes != null && (!Array.isArray(e.attributes) ||
          e.attributes.some(a => typeof a?.key !== 'string' || typeof a.value !== 'string'))))) return false;
    transaction({ height: Number(row.height), time: stamp(row.timestamp), hash: row.txhash, ...txEvents(row) }, f => batch.push(f));
  }
  for (const f of batch) put(f);
  return true;
}

const recentFirst = (a: Fact, b: Fact) => b.at - a.at || b.height - a.height || key(a).localeCompare(key(b));
function trim(rows: Map<string, Fact>) {
  if (rows.size <= LIMIT) return;
  const sorted = [...rows.values()].sort(recentFirst);
  // Reserve hourly samples and the latest dated detail of each kind. A
  // later replay of store narration alone loses the hull and uses arrival time.
  const keep = new Set<Fact>(), hours = new Set<number>(), detailed = new Set<Kind>();
  for (const row of sorted) {
    if (!row.at) break;
    if (row.info && !detailed.has(row.kind)) { detailed.add(row.kind); keep.add(row); }
    const hour = Math.floor(row.at / HOUR);
    if (hours.size < 25 && !hours.has(hour)) { hours.add(hour); keep.add(row); }
  }
  for (const row of sorted) { if (keep.size >= LIMIT) break; keep.add(row); }
  for (const [k, row] of rows) if (!keep.has(row)) rows.delete(k);
}

const watches = new Map<string, { rows: PulseEvent[]; notify: Set<(events: PulseEvent[]) => void>; close: () => void }>();
// A quick return to the tab can use its cached headlines instead of repeatedly
// asking the public LCD for the same page. Failed or cancelled attempts only
// carry a short retry delay, even across remounts.
const readAt = new Map<string, { until: number; success: boolean }>();
export function listenPulse(guildId: string, onChange: (events: PulseEvent[]) => void): () => void {
  if (!id(guildId, '0')) { onChange([]); return () => {}; }
  let watch = watches.get(guildId);
  if (!watch) {
    const notify = new Set<(events: PulseEvent[]) => void>();
    watch = { rows: [], notify, close: () => {} };
    watches.set(guildId, watch);
    watch.close = openWatch(guildId, rows => {
      watch!.rows = rows;
      for (const fn of notify) fn(rows);
    });
  }
  const notify = (rows: PulseEvent[]) => onChange(rows);
  watch.notify.add(notify);
  onChange(watch.rows);
  return () => {
    if (!watch.notify.delete(notify) || watch.notify.size) return;
    watch.close();
    watches.delete(guildId);
  };
}

function openWatch(guild: string, notify: (rows: PulseEvent[]) => void) {
  const cacheKey = network + '|' + guild;
  const rows = new Map<string, Fact>(), indexed = new Map<string, Fact>(), blocks = new Map<number, number>();
  let closed = false, dirty = false, loaded = false;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined, saveTimer: ReturnType<typeof setTimeout> | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let page: AbortController | undefined, indexSession = '', epoch = 0, lastPublic = readAt.get(cacheKey), lastIndex = 0;
  const names = new Map<string, string>();
  const visible = () => typeof document === 'undefined' || !document.hidden;
  let snapshot: Fact[] = [];

  const save = () => {
    if (!loaded || !dirty || snapshot.length) return;
    dirty = false;
    trim(rows);
    void cache.set(cacheKey, [...rows.values()].map(f => ({ ...f })), 48 * HOUR, NS).catch(() => {});
  };
  const render = () => {
    if (closed) return;
    trim(rows);
    const all = new Map(indexed);
    for (const [k, row] of rows) {
      const richer = all.get(k);
      // An indexed disagreement must never mutate the public cache.
      all.set(k, richer ? reconcile({ ...row, at: richer.at || row.at }, richer) : row);
    }
    trim(all);
    const matching = [...all.values()].filter(f => belongs(f, guild)).sort(recentFirst);
    names.clear();
    for (const { player } of matching) if (player && !names.has(player)) names.set(player, nickname(player));
    notify(matching.map(f => event(f, f.player && names.get(f.player))));
  };
  const schedule = (persist = false) => {
    if (closed) return;
    if (!refreshTimer) refreshTimer = setTimeout(() => { refreshTimer = undefined; render(); }, 160);
    if (!persist) return;
    dirty = true;
    if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = undefined; save(); }, 5000);
  };

  const insert = (f: Fact, target = rows, restoring = false) => {
    if (closed || typeof f?.kind !== 'string' || !Object.hasOwn(labels, f.kind) || !belongs(f, guild)) return;
    const height = integer(f.height);
    const next: Fact = {
      kind: f.kind, height, at: blocks.get(height) || integer(f.at),
      player: id(f.player, '1') ? f.player : undefined,
      guild: f.guild === guild ? guild : undefined,
      planet: restoring && f.planet === null ? null : id(f.planet, '2') ? f.planet : undefined,
      depot: restoring && f.depot === null ? null : id(f.depot, '12') ? f.depot : undefined,
      info: restoring && f.info === null ? null : checkedInfo(f),
      seq: integer(f.seq) || undefined,
      hash: restoring && f.hash === null ? null : f.kind === 'attack' ? combat(f.hash) : undefined,
    };
    if (!height && !(next.seq && next.planet) && !next.at && !next.hash) return;
    const k = key(next), prev = target.get(k);
    if (prev) {
      next.at = blocks.get(height) || (prev.at && next.at ? Math.min(prev.at, next.at) : prev.at || next.at);
      reconcile(next, prev);
      if (prev.at === next.at && prev.planet === next.planet && prev.depot === next.depot && prev.hash === next.hash && prev.info === next.info) return;
    }
    target.set(k, next);
    if (target.size > LIMIT + 128) trim(target);
    schedule(target === rows && !restoring);
  };
  const put: Put = f => insert(f);

  // Read only the already open session's planet feed. Its rows are transient,
  // purged on logout or account switch and never shared via persistent storage.
  const indexHistory = async () => {
    const api = session.status.guildId === guild ? session.api() : null;
    const scope = api ? guild + '|' + session.status.playerId : '';
    if (scope !== indexSession) {
      epoch++;
      indexSession = scope;
      lastIndex = 0;
      indexed.clear();
      schedule();
    }
    if (!api || closed || !visible() || !store.coreLoaded || Date.now() - lastIndex < 120_000) return;
    lastIndex = Date.now();
    const generation = epoch;
    for (let n = 1; n <= 2; n++) {
      const list = (await api.activity('all', n, 100)).data;
      if (closed || !visible() || generation !== epoch || !Array.isArray(list)) return;
      for (const r of list.slice(0, 100)) {
        if (!id(r?.planet_id, '2')) continue;
        let detail = r.detail_json;
        if (!detail && typeof r.detail === 'string' && r.detail.length < 16_384) {
          try { detail = JSON.parse(r.detail); } catch { continue; }
        }
        if (!detail || typeof detail !== 'object') continue;
        activity({ kind: 'planet', category: r.category, planetId: r.planet_id, height: r.block_height, seq: r.seq,
          at: stamp(r.time), detail, data: {}, n: 0, stub: false, subject: '' }, f => insert(f, indexed));
      }
      if (list.length < 100 || !visible() || stamp(list[99].time) < Date.now() - 24 * HOUR) break;
    }
  };

  const remember = (success: boolean) => {
    lastPublic = { until: Date.now() + (success ? 120_000 : 15_000), success };
    readAt.set(cacheKey, lastPublic);
    if (readAt.size > 32) readAt.delete(readAt.keys().next().value!);
  };
  const catchup = () => {
    if (closed) return;
    if (!visible()) { page?.abort(); save(); }
    void indexHistory().catch(() => {});
    if (!visible() || !store.coreLoaded || !live.height || indexSession || page || Date.now() < (lastPublic?.until || 0)) return;
    remember(false);
    const controller = page = new AbortController();
    timeout = setTimeout(() => controller.abort(), 10_000);
    void publicPage(live.height, controller.signal, put).then(ok => {
      if (ok && !closed && !controller.signal.aborted && visible()) remember(true);
    }).catch(() => {}).finally(() => {
      clearTimeout(timeout);
      page = undefined;
    });
  };
  // The queue survives network changes. Check the persisted chain id before
  // considering any old receipt. Missing ids are never borrowed from another chain.
  let chain: Promise<string> | undefined;
  const settled = (j: TxJob) => {
    if (!visible() || j.status !== 'success' || !member(j.playerId, guild)) return;
    if (!j.chainId) return;
    chain ??= chainId();
    void chain.then(name => { if (!closed && name === j.chainId) receipt(j, put); }, () => { chain = undefined; });
  };
  const restore = (replay = true) => {
    if (closed || !store.coreLoaded || !visible()) return;
    for (const f of snapshot) insert(f, rows, true);
    snapshot = [];
    for (const list of [rows, indexed]) for (const [k, f] of list) {
      if (!belongs(f, guild)) { list.delete(k); schedule(list === rows); }
    }
    if (!replay) return;
    // A full roster refresh can replace nicknames without a player event.
    for (const [player, name] of names) if (nickname(player) !== name) { schedule(); break; }
    for (const item of store.feed) feed(item, put);
    for (const e of grass.recent({ kind: 'planet' }, 500)) activity(e, put);
    for (const j of txq.jobs.slice(-256)) settled(j);
    catchup();
  };
  void cache.get<Fact[]>(cacheKey, NS).then(list => {
    if (closed) return;
    loaded = true;
    if (Array.isArray(list)) snapshot = list.slice(0, LIMIT);
    restore(false);
  }, () => { loaded = true; });

  // Allow one block-driven retry per visit. A broken endpoint must not turn
  // every open watch into a background poller for the duration of the outage.
  let retry = true;
  const off = [
    store.onFeed(item => feed(item, put)), store.onCore(() => restore()),
    store.onChange(change => {
      if (change.kind !== 'player' || !names.has(change.id)) return;
      if (!member(change.id, guild)) {
        for (const list of [rows, indexed]) for (const [k, f] of list) if (f.player === change.id) list.delete(k);
        schedule(true);
      } else if (names.get(change.id) !== nickname(change.id)) schedule();
    }),
    grass.on({ kind: 'planet' }, e => activity(e, put)),
    live.onTx(tx => transaction(tx, put)),
    live.onBlock(b => {
      const at = stamp(b.time);
      if (at) {
        blocks.set(b.height, at);
        if (blocks.size > 64) blocks.delete(blocks.keys().next().value!);
        for (const f of rows.values()) if (f.height === b.height && f.at !== at) { f.at = at; schedule(true); }
      }
      if (retry && !lastPublic?.success && !lastIndex && visible() && Date.now() >= (lastPublic?.until || 0)) {
        if (lastPublic) retry = false;
        catchup();
      }
    }),
    live.onReconnect(catchup), session.onChange(catchup), txq.onSettled(settled),
  ];
  const visibility = () => visible() ? restore() : catchup();
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', visibility);
  render();
  return () => {
    closed = true;
    for (const stop of off) stop();
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', visibility);
    clearTimeout(refreshTimer); clearTimeout(saveTimer); clearTimeout(timeout);
    page?.abort();
    save();
  };
}
