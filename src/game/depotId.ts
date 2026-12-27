/** Depot addresses can come from a public listing, a handoff or a tab's
 * return ticket. Accept one canonical unsigned network ID in every case. */
export const validId = (id: unknown, prefix: string): id is string =>
  typeof id === 'string' && id.startsWith(prefix) &&
  /^[1-9]\d{0,19}$/.test(id.slice(prefix.length)) && BigInt(id.slice(prefix.length)) <= 18446744073709551615n;
export const validDepot = (id: unknown): id is string => validId(id, '12-');
