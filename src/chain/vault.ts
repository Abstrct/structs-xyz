/* Vaults (structsd v0.22). A player (1-N) or guild (0-N) owns a vault: a bank and staking account
 * the chain controls through Structs permissions, never a key anyone signs with. Everything the
 * chain spends for a player now comes out of it (sends, reactor infusions, generator fuel, guild
 * bank trades, agreement collateral), and refined alpha lands in it.
 *
 * A player's signing addresses (the primary one and any linked keys) can still hold coins: a
 * vesting account the upgrade left in place, or alpha someone sent to the address itself. Those
 * are "retained" funds. The chain won't spend them by itself; a spend that needs them carries one
 * MsgPlayerSend per address, moving only the shortfall into the vault, ahead of the spend in the
 * same transaction. Nothing is ever swept in the background or sent on its own.
 *
 * The public LCD won't pin a read to a height for a browser (it refuses the header in CORS and
 * hides the response height), so these reads are a recent picture, not one height. That is safe:
 * every spend is simulated as one atomic transaction before it is signed, and a stale picture
 * fails the simulation instead of moving anything. */
import { lcd, infusionOwner, type RawAddress, type RawInfusion, type RawVault } from './lcd';
import type { Msg } from '../wallet/encode';

export interface Coin { denom: string; amount: string }
export interface Retained { address: string; coins: Coin[] }
export interface Funds {
  ownerId: string;
  vault: RawVault;
  /** What the vault can spend now (locked and vesting coins excluded). */
  coins: Coin[];
  /** Signing addresses of the player still holding spendable coins, primary first. */
  retained: Retained[];
  /** False when a retained address couldn't be read: its coins are unknown, not zero. */
  retainedComplete: boolean;
  readAt: number;
}

export const isPlayerId = (id: string) => /^1-\d+$/.test(id);
export const isOwnerId = (id: string) => /^[01]-\d+$/.test(id);
export const coinAmount = (coins: Coin[] | undefined, denom: string): bigint => {
  const c = coins?.find((x) => x.denom === denom);
  try { return c ? BigInt(c.amount) : 0n; } catch { return 0n; }
};

/* ── Reads ──────────────────────────────────────────────────────────────── */

/** The address never changes, so it is asked once; `provisioned` can flip, so a fresh read updates it. */
const vaults = new Map<string, Promise<RawVault>>();
export function vaultOf(ownerId: string, fresh = false): Promise<RawVault> {
  let p = vaults.get(ownerId);
  if (!p || fresh) {
    p = lcd.vault(ownerId).then((v) => {
      if (v.ownerId !== ownerId || !v.address || typeof v.provisioned !== 'boolean') throw new Error(`The chain answered for vault ${v.ownerId || '?'}, not ${ownerId}`);
      return v;
    });
    p.catch(() => vaults.delete(ownerId));
    vaults.set(ownerId, p);
  }
  return p;
}
/** The vault address if it is already known (no read). */
const known = new Map<string, string>();
export const vaultAddressNow = (ownerId: string) => known.get(ownerId) ?? null;

/** Addresses that may hold a player's retained coins: the primary, this browser's keys for the
 * player and the addresses its reactor positions sit at. Each is checked against the chain's own
 * address record before it counts. fundsOf adds every other address the chain has registered to them. */
export function retainedCandidates(playerId: string, primary: string, walletAddrs: string[], infusions: RawInfusion[] = []): string[] {
  const rest = new Set<string>();
  for (const a of walletAddrs) rest.add(a);
  for (const i of infusions) if (infusionOwner(i) === playerId && i.address) rest.add(i.address);
  rest.delete(primary);
  return [...(primary ? [primary] : []), ...[...rest].sort()];
}

const owners = new Map<string, { at: number; rec: Promise<RawAddress> }>();
/** Who an address belongs to now (30 s cache: ownership moves only through a transaction). */
export function addressRecord(address: string): Promise<RawAddress> {
  const hit = owners.get(address);
  if (hit && Date.now() - hit.at < 30_000) return hit.rec;
  const rec = lcd.address(address);
  rec.catch(() => owners.delete(address));
  owners.set(address, { at: Date.now(), rec });
  return rec;
}

/** A player's or guild's funds: the vault's spendable coins, plus (players) the retained ones. */
export async function fundsOf(ownerId: string, candidates: string[] = []): Promise<Funds> {
  const vault = await vaultOf(ownerId, true);
  known.set(ownerId, vault.address);
  // v0.24 pages through one player's addresses alone, so a key linked on another device is found too.
  const linked = isPlayerId(ownerId) ? await registeredAddresses(ownerId).catch(() => null) : [];
  const mine = new Set((linked || []).map((r) => r.address));
  const every = [...new Set([...candidates, ...[...mine].sort()])], all = every.slice(0, MAX_KEYS);
  const [coins, retained] = await Promise.all([
    // An unprovisioned vault can still be funded already (a first transfer provisions nothing).
    lcd.spendable(vault.address),
    Promise.all(all.filter((a) => a !== vault.address).map(async (address) => {
      try {
        if (!mine.has(address) && (await addressRecord(address)).playerId !== ownerId) return { address, coins: [] as Coin[], ok: true };
        return { address, coins: (await lcd.spendable(address)).filter((c) => c.amount !== '0'), ok: true };
      } catch { return { address, coins: [] as Coin[], ok: false }; }
    })),
  ]);
  return {
    ownerId, vault, coins, readAt: Date.now(),
    retained: retained.filter((r) => r.coins.length).map(({ address, coins: c }) => ({ address, coins: c })),
    retainedComplete: !!linked && every.length <= MAX_KEYS && retained.every((r) => r.ok),
  };
}

/** The most of a player's keys to look for coins on. */
const MAX_KEYS = 40;

/** Every address registered to a player (cached a few minutes). */
const regs = new Map<string, { at: number; list: Promise<RawAddress[]> }>();
export function registeredAddresses(playerId: string, maxPages = 20): Promise<RawAddress[]> {
  const hit = regs.get(playerId);
  if (hit && Date.now() - hit.at < 300_000) return hit.list;
  const list = (async () => {
    const out: RawAddress[] = [];
    let key = '';
    for (let p = 0; p < maxPages; p++) {
      const page = await lcd.addressPage(playerId, key);
      out.push(...page.rows);
      key = page.next;
      if (!key) return out;
    }
    throw new Error(`More than ${maxPages} pages of addresses: the list would be incomplete`);
  })();
  list.catch(() => regs.delete(playerId));
  regs.set(playerId, { at: Date.now(), list });
  return list;
}
export function forgetRegistered(playerId: string) { regs.delete(playerId); }

/* ── Planning a spend (pure; unit-tested) ───────────────────────────────── */

export interface FundingPlan {
  /** Collection legs, in order: from a retained address into the vault. */
  legs: { from: string; amount: bigint }[];
  /** Taken from the vault itself. */
  fromVault: bigint;
  /** Still missing after every eligible address (0 when the spend is covered). */
  missing: bigint;
}

/** Vault first; then only the shortfall, from retained addresses in the order given (primary first). */
export function planFunding(need: bigint, vault: bigint, retained: { address: string; amount: bigint }[]): FundingPlan {
  if (need <= 0n) return { legs: [], fromVault: 0n, missing: 0n };
  const fromVault = vault >= need ? need : vault > 0n ? vault : 0n;
  let short = need - fromVault;
  const legs: FundingPlan['legs'] = [];
  for (const r of retained) {
    if (short <= 0n) break;
    if (r.amount <= 0n) continue;
    const take = r.amount < short ? r.amount : short;
    legs.push({ from: r.address, amount: take });
    short -= take;
  }
  return { legs, fromVault, missing: short };
}

export function planFor(f: Funds, need: bigint, denom = 'ualpha'): FundingPlan {
  return planFunding(need, coinAmount(f.coins, denom), f.retained.map((r) => ({ address: r.address, amount: coinAmount(r.coins, denom) })));
}

/** The collection legs as messages (the signer needs Token Transfer on the player, even when the
 * spend that follows is an infusion). */
export function collectMsgs(plan: FundingPlan, vaultAddress: string, denom = 'ualpha'): Msg[] {
  return plan.legs.map((l) => ({ typeUrl: '/structs.structs.MsgPlayerSend', value: { from_address: l.from, to_address: vaultAddress, amount: [{ denom, amount: l.amount.toString() }] } }));
}

/** A funded group: collection legs, then the spend, signed and simulated together. */
export function funded(f: Funds, need: bigint, spend: Msg[], denom = 'ualpha'): { msgs: Msg[]; plan: FundingPlan } {
  const plan = planFor(f, need, denom);
  return { msgs: [...collectMsgs(plan, f.vault.address, denom), ...spend], plan };
}

/** Plain words for a plan ("1 alpha from structs1abc…"), for confirm boxes. */
export function describePlan(plan: FundingPlan, fmt: (u: bigint) => string): string {
  if (!plan.legs.length) return '';
  return ` First ${plan.legs.map((l) => `${fmt(l.amount)} moves from ${l.from.slice(0, 12)}…${l.from.slice(-4)}`).join(' and ')} into the vault, in the same transaction.`;
}

/* ── Sends (pure; unit-tested) ──────────────────────────────────────────── */

/** A transfer: to a player or guild, vault to vault; to a literal address, from the vault to exactly
 * that address. Never from a signing key: the vault holds the funds. `fromOwnerId` (v0.24) lets a vault
 * that was funded before it was opened pay out too; the chain checks it against the address. */
export function transferMsg(from: Funds | { ownerId: string; vault: { address: string } }, to: string, amount: bigint, denom = 'ualpha'): Msg {
  const coins = [{ denom, amount: amount.toString() }];
  if (isOwnerId(to)) return { typeUrl: '/structs.structs.MsgVaultSend', value: { ownerId: from.ownerId, recipientOwnerId: to, amount: coins } };
  return { typeUrl: '/structs.structs.MsgPlayerSend', value: { from_address: from.vault.address, to_address: to, amount: coins, fromOwnerId: from.ownerId } };
}

