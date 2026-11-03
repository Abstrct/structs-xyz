/* The offline consents a key signs for the chain (pure; unit-tested). Each is the exact UTF-8 text
 * structsd rebuilds and checks (x/structs/types), signed as sha256 → secp256k1 by wallet.signMessage. */

/** v0.22 address registration (types.AddressRegisterProofInput): bound to the chain, and to the
 * per-address nonce the chain keeps (`proofNonce` on /structs/address/{a}), which survives a
 * revoke so an old proof can't sweep the address again. */
export function addressRegisterProofInput(chainId: string, playerId: string, address: string, nonce: string | number | bigint): string {
  const n = BigInt(nonce);
  if (n < 0n) throw new Error('A nonce is never negative');
  return `CHAIN${chainId}|REGISTERADDRESSPLAYER${playerId}ADDRESS${address}NONCE${n}`;
}

/** Proxy signup (MsgGuildMembershipJoinProxy): a fresh address joins with nonce 0. Unchanged in v0.22. */
export const joinProxyProofInput = (guildId: string, address: string, nonce: string | number | bigint = 0) => `GUILD${guildId}ADDRESS${address}NONCE${BigInt(nonce)}`;
