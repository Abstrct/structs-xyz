import type { VaultAccount } from '../../wallet/vault';
import type { Mine } from './data';

export type Actor = Pick<Mine, 'account' | 'playerId' | 'address'>;

/** Freeze each displayed signer's identity before the review opens. Checking
 * the active account alone misses alternate vaults and group migrations. */
export function reviewedActors<T extends { as: Actor }>(selection: T[]) {
  const jobs = selection.map(({ as: { account, playerId, address }, ...order }) => {
    return { ...order, as: { account, playerId, address } };
  });
  const matches = (accounts: Pick<VaultAccount, 'index' | 'playerId' | 'address'>[]) =>
    jobs.every(({ as }) => accounts.some(x =>
      x.index === as.account && x.address === as.address && x.playerId === as.playerId));
  return { jobs, matches };
}
