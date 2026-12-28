/* Becoming a commander: join a guild (the guild's signer creates your player on chain from a
 * signed request), then claim a planet. Also how replicants are born — the same signup at
 * another HD index.
 *
 * Signup goes through the guild API (POST /api/auth/signup with a signature over
 * `GUILD{guildId}ADDRESS{address}NONCE{proxyNonce}`); the guild's transaction agent then
 * broadcasts MsgGuildMembershipJoinProxy. The new player id appears on chain a block or few later. */
import { wallet } from '../wallet/wallet';
import { txq } from '../wallet/queue';
import { lcd, num } from '../chain/lcd';
import { sleep } from '../core/util';
import { guildFetch } from '../guild/transport';
import { guilds } from '../guild/directory';
import { joinProxyProofInput } from '../wallet/proofs';

export interface GuildEntry {
  id: string;
  chain: { owner: string; joinInfusionMinimum: string; entrySubstationId: string; primaryReactorId: string; endpoint: string };
  meta: { name?: string; tag?: string; description?: string; logo?: string; website?: string; webapp?: string } | null;
  services: { guild_api: string | null; grass: string | null; matrix: string | null } | null;
  error: string | null;
}

/** The guild directory (one cache for the whole client: src/guild/directory.ts). */
export function loadGuilds(): Promise<GuildEntry[]> {
  return guilds() as unknown as Promise<GuildEntry[]>;
}

export async function guildCall<T = unknown>(guildId: string, path: string, init: RequestInit = {}): Promise<{ status: number; success: boolean; data: T; errors: Record<string, string> }> {
  const r = await guildFetch(guildId, path, {
    ...init, headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers || {}) },
  });
  let j: { success?: boolean; data?: T; errors?: Record<string, string> } = {};
  try { j = await r.json(); } catch { /* not json */ }
  return { status: r.status, success: !!j.success, data: j.data as T, errors: (j.errors && typeof j.errors === 'object' && !Array.isArray(j.errors) ? j.errors : {}) };
}

/** Sign up account `index` with guild `guildId` under `username`; resolves with the new player id. */
export async function joinGuild(index: number, guildId: string, username: string, onStep: (s: string) => void = () => {}, pfp?: Record<string, number>, newOnly=false): Promise<string> {
  const acct = wallet.account(index);
  if (!acct) throw new Error('No such account');
  // A replacement vault can reuse the same account index during a slow signup.
  const checkAddress = () => {
    if (wallet.account(index)?.address !== acct.address) throw new Error('Account changed during signup.');
  };
  onStep('Checking the game');
  const known = await lcd.address(acct.address).catch(() => null);
  checkAddress();
  if (newOnly && (!known || known.address!==acct.address || known.playerId && known.playerId!=='1-0' ||
      known.proofNonce && known.proofNonce!=='0')) throw Error('The helper key is not new. Check Accounts.');
  if (known?.playerId && known.playerId !== '1-0') { wallet.setAccount(index, { playerId: known.playerId }); return known.playerId; }
  // A fresh address has proxyNonce 0; the chain checks the nonce it holds.
  const message = joinProxyProofInput(guildId, acct.address);
  const sig = wallet.signMessage(index, message);
  onStep('Asking your guild to let you in');
  const r = await guildCall(guildId, 'auth/signup', {
    method: 'POST',
    // The portrait rides along (the guild's signup takes pfp_client_render_attributes), so the
    // commander's droid exists from its first block.
    body: JSON.stringify({ primary_address: sig.address, signature: sig.signature, pubkey: sig.pubkey, guild_id: guildId, username, ...(pfp ? { pfp_client_render_attributes: JSON.stringify(pfp) } : {}) }),
  });
  if (newOnly && /exist/i.test(Object.values(r.errors).join(' '))) throw Error('This player was already registered. Check Accounts.');
  if (!(r.status === 202 || r.success || /exist/i.test(Object.values(r.errors).join(' ')))) {
    const reason = Object.values(r.errors).filter(value=>typeof value==='string').join(' ').trim();
    throw new Error(reason || 'The guild couldn’t accept your request. Try again or choose another guild.');
  }
  onStep('Your guild is creating your commander');
  for (let i = 0; i < 40; i++) {
    await sleep(i < 5 ? 3000 : 6000);
    const a = await lcd.address(acct.address).catch(() => null);
    checkAddress();
    if (a?.playerId && a.playerId !== '1-0') {
      wallet.setAccount(index, { playerId: a.playerId });
      onStep('Commander ready');
      return a.playerId;
    }
  }
  throw new Error('The guild accepted the request but no player appeared in 4 minutes. It may still land — check again soon.');
}

/** Claim a fresh planet (a player with none, or whose planet is spent). */
export function explore(index: number, playerId: string) {
  return txq.enqueue({ typeUrl: '/structs.structs.MsgPlanetExplore', value: { playerId } }, { account: index, playerId, label: 'Explore a new planet', source: 'you' });
}

/** Whether the player's current planet still has ore to take. */
export async function planetSpent(planetId: string): Promise<boolean> {
  if (!planetId) return true;
  // A read failure is "don't know", never "spent": exploring on a hiccup abandons a planet.
  const p = await lcd.planet(planetId).catch(() => undefined);
  if (p === undefined) return false;
  return !p || p.Planet.status === 'complete' || num(p.gridAttributes?.ore) <= 0;
}
