/** Hashes per second, in the unit that reads best. */
export function fmtRate(r: number): string { return r >= 1e9 ? `${(r / 1e9).toFixed(2)} GH/s` : r >= 1e6 ? `${(r / 1e6).toFixed(2)} MH/s` : `${Math.round(r / 1e3)} kH/s`; }

/** Children without the gaps (replaceChildren would print "null"). */
export function kids(...xs: (Node | null | undefined | false)[]): Node[] { return xs.filter((x): x is Node => !!x); }
