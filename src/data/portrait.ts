/** Shared identity for layered portraits, crew sprites and 3D droids. */
export const PFP_PARTS = ['background', 'body', 'arms', 'neck', 'head'] as const;
export type PfpPart = typeof PFP_PARTS[number];
export const PFP_MAX: Record<PfpPart, number> = { background: 6, body: 57, arms: 34, neck: 10, head: 87 };
export type PfpAttrs = Record<PfpPart, number>;

/** A player's portrait attributes, read the way the 2D portrait reads them: player-set JSON that
 * isn't a plain object counts as none, and none is derived from the seed (the player or Matrix id)
 * so the same commander always gets the same face. Every index is clamped into its layer's range. */
export function pfpAttrs(attrs: string | Record<string, unknown> | null | undefined, seed = ''): PfpAttrs {
  let a: Record<string, unknown> = {};
  try { const v = typeof attrs === 'string' ? JSON.parse(attrs || '{}') : attrs; a = v && typeof v === 'object' && !Array.isArray(v) ? { ...v } : {}; } catch { a = {}; }
  if (!Object.keys(a).length) {
    let n = 2166136261;
    for (const c of seed || 'anon') n = Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0;
    for (const p of PFP_PARTS) { a[p] = 1 + (n % PFP_MAX[p]); n = Math.imul(n ^ (n >>> 13), 2654435761) >>> 0; }
  }
  const out = {} as PfpAttrs;
  for (const p of PFP_PARTS) out[p] = Math.max(1, Math.min(PFP_MAX[p], Math.round(Number(a[p])) || 1));
  return out;
}

/** One layer's image, as the 2D portrait loads it (root-relative; callers add the base). */
export const layerUrl = (p: PfpPart, i: number) => `/img/pfp/${p}/pfp_${p}_${i}.webp`;
