/* The REST channel: the chain's LCD (Cosmos REST). Read-only, CORS-open on the
 * public testnet. Numbers arrive as strings; models keep big values as
 * strings and convert small, bounded fields (slots, health, status) once,
 * here at the boundary. */

const ENV = (import.meta as { env?: Record<string, string | undefined> }).env || {};
export const LCD_URL = ENV.VITE_LCD_URL || 'https://public.testnet.structs.network';

export class LcdError extends Error {
  status: number; code?: number;
  constructor(message: string, status: number, code?: number) { super(message); this.status = status; this.code = code; }
}

export async function get<T>(path: string, timeoutMs = 20000, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  const ctl = new AbortController();
  const abort = () => ctl.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  try {
    const res = await fetch(LCD_URL + path, { signal: ctl.signal });
    const text = await res.text();
    let body: unknown;
    try { body = JSON.parse(text); } catch { throw new LcdError(`LCD ${res.status}: non-JSON response`, res.status); }
    if (!res.ok) {
      const b = body as { message?: string; code?: number };
      throw new LcdError(b?.message || `LCD ${res.status}`, res.status, b?.code);
    }
    return body as T;
  } catch (e) {
    signal?.throwIfAborted();
    if ((e as Error).name === 'AbortError') throw new LcdError('LCD request timed out', 0);
    throw e;
  } finally {
    signal?.removeEventListener('abort', abort);
    clearTimeout(timer);
  }
}

/* ── Raw shapes (as the LCD sends them) ─────────────────────────────────── */

export interface RawPlayer {
  id: string; index: string; guildId: string; substationId: string; creator: string; primaryAddress: string;
  planetId: string; fleetId: string; guildRank: string; name: string; pfp: string; pfpClientRenderAttributes: string;
}
export interface Grid {
  ore?: string; fuel?: string; capacity?: string; load?: string; structsLoad?: string; power?: string;
  connectionCapacity?: string; connectionCount?: string; lastAction?: string; nonce?: string; ready?: string;
  /** Substations (v0.23): the most power one connection may draw, in mW; 0 is no limit. */
  connectionCapacityMaximum?: string;
}
export interface RawPlanet {
  id: string; maxOre: string; creator: string; owner: string; space: string[]; air: string[]; land: string[]; water: string[];
  spaceSlots: string; airSlots: string; landSlots: string; waterSlots: string; status: string; name: string;
  locationListStart: string; locationListLast: string; locationListExtra: string; locationListCount: string;
  /** v0.23: 127, 999 or 44 (0 before one was assigned). */
  sector?: string;
}
export interface PlanetAttributes {
  planetaryShield?: string; repairNetworkQuantity?: string; defensiveCannonQuantity?: string; coordinatedGlobalShieldNetworkQuantity?: string;
  lowOrbitBallisticsInterceptorNetworkQuantity?: string; advancedLowOrbitBallisticsInterceptorNetworkQuantity?: string;
  lowOrbitBallisticsInterceptorNetworkSuccessRateNumerator?: string; lowOrbitBallisticsInterceptorNetworkSuccessRateDenominator?: string;
  orbitalJammingStationQuantity?: string; advancedOrbitalJammingStationQuantity?: string; blockStartRaid?: string; blockRaiderArrived?: string;
  /** When today's mining or refining step was switched on (0: none running). A sign of life, not a clock. */
  blockStartOreMine?: string; blockStartOreRefine?: string; oreMiningActiveQuantity?: string; oreRefiningActiveQuantity?: string;
}
export interface RawFleet {
  id: string; owner: string; locationType: string; locationId: string; status: string; locationListForward: string; locationListBackward: string;
  space: string[]; air: string[]; land: string[]; water: string[]; commandStruct: string;
}
export interface RawStruct { id: string; index: string; type: string; creator: string; owner: string; locationType: string; locationId: string; operatingAmbit: string; slot: string }
export interface StructAttributes {
  health?: string; status?: string; blockStartBuild?: string; protectedStructIndex?: string;
  isMaterialized?: boolean; isBuilt?: boolean; isOnline?: boolean; isHidden?: boolean; isDestroyed?: boolean; isLocked?: boolean;
  /** v0.24 Fleet Depot: bought from one (it stays set), sold to one (the struct is gone). */
  isShippedIn?: boolean; isShippedOut?: boolean;
}
export interface RawGuild {
  id: string; index: string; endpoint: string; creator: string; owner: string; joinInfusionMinimum: string; primaryReactorId: string;
  entrySubstationId: string; entryRank: string; name: string; pfp: string;
  /** v0.22 rank sales, in base units of the guild's token. Minimum rank 0 means no sales. */
  rankPurchaseBasePrice?: string; rankPurchaseStepIncrease?: string; rankPurchaseMinimumRank?: string; joinByRankPurchaseEnabled?: boolean;
}

export interface RawReactor { id: string; validator: string; guildId: string; defaultCommission: string; owner: string }
export interface RawSubstation { id: string; owner: string; creator: string; name: string; pfp: string; deletion_pending?: boolean; deletion_migration_substation_id?: string }
export interface RawAllocation { id: string; type: string; sourceObjectId: string; index: string; destinationId: string; controller: string }
export interface RawProvider { id: string; substationId: string; rate: { denom: string; amount: string }; accessPolicy: string; capacityMinimum: string; capacityMaximum: string; durationMinimum: string; durationMaximum: string; owner: string;
  /** v0.24: the mW one `rate` payment buys for a block ('0' or missing: 1). */
  rateCapacity?: string;
  /** Being retired (settling its rentals 32 at a time), or on hold for repair: no new business. */
  closing?: boolean; reserveSetAside?: boolean }
/** `ownerId` (v0.22) is the asset owner, a player or a guild; empty means the legacy `playerId`.
 * `generatorDisabled`: burned fuel kept, but the generator makes no power now. */
export interface RawInfusion { destinationType: string; destinationId: string; fuel: string; power: string; commission: string; playerId: string; address: string; ratio: string; defusing: string; ownerId?: string; generatorDisabled?: boolean }
export const infusionOwner = (i: RawInfusion) => i.ownerId || i.playerId;
/** A player (1-N) or guild (0-N) vault: its deterministic bank address, which exists before it is provisioned. */
export interface RawVault { ownerId: string; address: string; provisioned: boolean }
export interface RawAddress { address: string; playerId: string; permissions: string; proofNonce?: string }
export interface StakeShare {
  reactorId: string; validatorAddress: string; validatorTokens: string; stakeDenominator: string; capBps: string; capActive: boolean;
  /** Empty when the cap is off (or 100%), else the most new stake the reactor admits. */
  externalDepositHeadroom: string; bondedRedelegationHeadroom: string; commissionRepairPending?: boolean;
}
export interface OwnerDiversity {
  stored: { ownerId: string; power: string; squaredPower: string; appliedBonus: string };
  liveBonus: string; usableBonus: string; livePortfolioComplete: boolean; maxBonusBps: string; targetExtraReactors: string;
  initialized: boolean; storedCapacity: string; usablePrimaryCapacity: string; infusionInventoryComplete: boolean;
}

export interface PlayerFull { Player: RawPlayer; gridAttributes?: Grid; playerInventory?: { rocks?: { denom: string; amount: string } } }
export interface PlanetFull { Planet: RawPlanet; gridAttributes?: Grid; planetAttributes?: PlanetAttributes }
export interface StructFull { Struct: RawStruct; structAttributes?: StructAttributes; gridAttributes?: Grid; structDefenders?: string[] }

/* ── Work (v0.24) ── a challenge is 32 bytes, base64 here; see src/pow/work.ts ─────────── */

/** /structs/work/build/{struct} and /structs/work/raid/{fleet}: a timed job. `waiting` can be hashed
 * but not yet submitted; `queued` and `closed` have no challenge. */
export interface WorkView {
  category: string; objectId: string; planetId: string; status: 'waiting' | 'eligible' | 'queued' | 'closed' | 'invalid';
  challenge: string; height: string; startHeight: string; firstLegalHeight: string; workRange: string; displayedShield: string;
  requiredBits: number; work: string; limit: string;
}
/** The day the chain is in: every step switched on in it is due by `deadline` (unix seconds). */
export interface ProductionWindow {
  height: string; day: string; deadline: string; work: string; limit: string; requiredBits: number;
  rules: { work: string; windowSeconds: number; mineSteps: number; refineSteps: number };
}
/** One extractor (`kind` 1) or refinery (2): its run of daily steps and today's job, if it is on. */
export interface ProductionView {
  playerId: string; structId: string; planetId: string; kind: number; required: number; progress: number; solvedToday: boolean; online: boolean;
  attempt: string; job: { day: string; startHeight: string; step: number; work: string; challenge: string } | null; nextStep: number;
  /** '' when it can be switched on; else solved_today, no_ore, active, building, bound_elsewhere, invalid_location… */
  activationBlocker: string;
  /** '' when a proof can land; else inactive, under_raid, no_ore, activation_block, invalid_challenge. */
  submissionBlocker: string;
  underRaid: boolean; hasOre: boolean; firstLegalHeight: string;
}

/* ── Queries ────────────────────────────────────────────────────────────── */

export const lcd = {
  player: (id: string, signal?: AbortSignal) => get<PlayerFull>(`/structs/player/${encodeURIComponent(id)}`, undefined, signal),
  planet: (id: string, signal?: AbortSignal) => get<PlanetFull>(`/structs/planet/${encodeURIComponent(id)}`, undefined, signal),
  fleet: (id: string, signal?: AbortSignal) => get<{ Fleet: RawFleet }>(`/structs/fleet/${encodeURIComponent(id)}`, undefined, signal).then((r) => r.Fleet),
  struct: (id: string, signal?: AbortSignal) => get<StructFull>(`/structs/struct/${encodeURIComponent(id)}`, undefined, signal),
  guild: (id: string) => get<{ Guild: RawGuild }>(`/structs/guild/${encodeURIComponent(id)}`).then((r) => r.Guild),
  address: (addr: string) => get<RawAddress>(`/structs/address/${encodeURIComponent(addr)}`),
  vault: (ownerId: string) => get<RawVault>(`/structs/vault/${encodeURIComponent(ownerId)}`),
  stakeShare: (reactorId: string) => get<StakeShare>(`/structs/reactor/${encodeURIComponent(reactorId)}/stake-share`),
  diversity: (ownerId: string, signal?: AbortSignal) => get<OwnerDiversity>(`/structs/owner/${encodeURIComponent(ownerId)}/reactor-diversity`, undefined, signal),
  /** The pilot's actual mining and refining assignments. A daily credit can
   * outlive the rig it came from in an individual machine report. */
  productionByPlayer: (id: string) => get<{window: ProductionWindow; mine: ProductionView; refine: ProductionView}>(`/structs/production/player/${encodeURIComponent(id)}`),
  /** One extractor's or refinery's daily step, with the window it is in. */
  production: (structId: string, signal?: AbortSignal) => get<{ window: ProductionWindow; production: ProductionView }>(`/structs/production/struct/${encodeURIComponent(structId)}`, undefined, signal),
  buildWork: (structId: string, signal?: AbortSignal) => get<WorkView>(`/structs/work/build/${encodeURIComponent(structId)}`, undefined, signal),
  raidWork: (fleetId: string, signal?: AbortSignal) => get<WorkView>(`/structs/work/raid/${encodeURIComponent(fleetId)}`, undefined, signal),
  /** One page of a player's registered addresses (v0.24 pages through that player's alone). */
  addressPage: (playerId: string, key = '') => get<{ address?: RawAddress[]; pagination?: { next_key: string | null } }>(`/structs/address_by_player/${encodeURIComponent(playerId)}?pagination.limit=1000${key ? `&pagination.key=${encodeURIComponent(key)}` : ''}`)
    .then((r) => ({ rows: r.address || [], next: r.pagination?.next_key || '' })),
  /** Coins an address can move now (vesting and locked coins excluded). */
  spendable: (addr: string) => get<{ balances?: { denom: string; amount: string }[] }>(`/cosmos/bank/v1beta1/spendable_balances/${encodeURIComponent(addr)}?pagination.limit=200`).then((r) => r.balances || []),
  unbonding: (addr: string) => get<{ unbonding_responses?: { delegator_address: string; validator_address: string; entries: { creation_height: string; completion_time: string; initial_balance: string; balance: string }[] }[] }>(`/cosmos/staking/v1beta1/delegators/${encodeURIComponent(addr)}/unbonding_delegations`),
  planetsByPlayer: (id: string) => get<{ Planet: RawPlanet[] }>(`/structs/planet_by_player/${encodeURIComponent(id)}`).then((r) => r.Planet || []),
  /** Any entity with its grid attributes: reactor, substation, allocation, provider… */
  entity: <T>(kind: string, id: string, signal?: AbortSignal) => get<T>(`/structs/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`, undefined, signal),
  latestHeight: (signal?: AbortSignal) => get<{ block: { header: { height: string; time: string } } }>(`/cosmos/base/tendermint/v1beta1/blocks/latest`, undefined, signal)
    .then((r) => ({ height: Number(r.block.header.height), time: r.block.header.time })),

  /** Page through a list endpoint. A stream-only consumer can release each raw page after use. */
  async list<T>(entity: string, field: string, opts: { limit?: number; onPage?: (rows: T[]) => void; streamOnly?: boolean; signal?: AbortSignal | { cancelled: boolean } } = {}): Promise<T[]> {
    const out: T[] = [];
    const signal = opts.signal && 'aborted' in opts.signal ? opts.signal : undefined;
    let key = '';
    const limit = opts.limit ?? 5000;
    // The public node can return substantially fewer rows than the requested limit.
    // A partial walk must never masquerade as a complete roster or galaxy.
    const pages = new Set<string>();
    for (;;) {
      if (opts.signal && 'cancelled' in opts.signal && opts.signal.cancelled) break;
      if (pages.has(key) || pages.size >= 4096) throw new LcdError('Incomplete LCD pagination for ' + entity, 0);
      pages.add(key);
      const q = `pagination.limit=${limit}` + (key ? `&pagination.key=${encodeURIComponent(key)}` : '');
      const page = await get<Record<string, unknown> & { pagination?: { next_key: string | null } }>(`/structs/${entity}?${q}`, 45000, signal);
      signal?.throwIfAborted();
      const rows = (page[field] as T[]) || [];
      if (!opts.streamOnly) out.push(...rows);
      opts.onPage?.(rows);
      key = page.pagination?.next_key || '';
      if (!key) break;
    }
    return out;
  },
};

/* ── Small conversions ──────────────────────────────────────────────────── */

export const num = (v: string | number | undefined | null) => (v == null || v === '' ? 0 : Number(v));
export const big = (v: string | undefined | null) => { try { return BigInt(String(v || '0').split('.')[0]); } catch { return 0n; } };

/** Struct status bit flags (types/keys.go). */
export const STATUS_FLAGS = { materialized: 1, built: 2, online: 4, stored: 8, hidden: 16, destroyed: 32, locked: 64 } as const;
export function statusText(mask: number): string {
  if (mask & 32) return 'Destroyed';
  if (!(mask & 2)) return mask & 1 ? 'Building' : 'Planned';
  if (mask & 16) return 'Hidden';
  if (mask & 4) return 'Online';
  return 'Offline';
}

/** structsd grid attribute ids: the first part of a gridRecord's `attributeId` ("<attr>-<objectType>-<index>"). */
const GRID_FIELDS: Record<number, keyof Grid> = { 0: 'ore', 1: 'fuel', 2: 'capacity', 3: 'load', 4: 'structsLoad', 5: 'power', 6: 'connectionCapacity', 7: 'connectionCount', 11: 'lastAction', 12: 'nonce', 13: 'ready', 15: 'connectionCapacityMaximum' };

/** An EventGrid payload as the object it touched, the field and the new value; null if it isn't one. */
export function gridRecord(data: unknown): { objectId: string; objectType: number; field: keyof Grid; value: string } | null {
  const rec = ((data as { gridRecord?: unknown })?.gridRecord ?? data) as { attributeId?: unknown; value?: unknown } | null;
  if (!rec || typeof rec !== 'object') return null;
  const m = /^(\d+)-(\d+)-(\d+)$/.exec(String(rec.attributeId ?? ''));
  if (!m) return null;
  const field = GRID_FIELDS[Number(m[1])];
  if (!field || rec.value == null || !/^-?\d+$/.test(String(rec.value))) return null;
  return { objectId: `${m[2]}-${m[3]}`, objectType: Number(m[2]), field, value: String(rec.value) };
}
