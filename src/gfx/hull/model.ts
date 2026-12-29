/* Hull models for the boards and the codex: a struct's hull (recipes.ts) framed, sized and lit for
 * the battle view, with the effects the boards drive (faction rim, hit flash, stealth, the
 * construction hologram, light bounced up from the battleground).
 *
 * The boards were laid out round the old pixel art, so a board hull is tipped into the same
 * three-quarter view the portraits use and sized to its struct's old footprint (recipes.ts
 * FOOTPRINT): pads, pick boxes, muzzle points and spacing all still fit. The codex takes the hull
 * upright instead, and turns it on its pedestal. */
import * as THREE from 'three';
import { hullPaint } from './finish';
export { hullFxMaterial, type HullUniforms } from './finish';
import { hullGeometry, FOOTPRINT } from './recipes';
import { swatchColors, swatchAt, type Faction, type Variant } from './kit';
import { VIEW_TURN, VIEW_UP } from './portrait';

export type { Faction, Variant };

/** World units per old art pixel: the boards' unit of size. */
export const PX = 1 / 16;
/** A solid hull fills less of its box than a sprite filled its footprint: board hulls draw this
 * much bigger, while keeping the footprint's size for pads, picking and muzzles. */
const BOARD_GROW = 1.25;


export interface HullModel {
  /** Framed, centred and sized; shared, never dispose it. */
  geometry: THREE.BufferGeometry;
  map: THREE.Texture;
  emissiveMap: THREE.Texture;
  faction: Faction;
  /** The hull as seen from the front, one point per art pixel on its nearest surface (model space,
   * sRGB colours): what the shatter breaks into and the damaged codex hull smokes from. */
  readonly pixels: { x: number; y: number; z: number; r: number; g: number; b: number }[];
  /** The size as drawn (model units). */
  width: number;
  height: number;
  depth: number;
  /** The old footprint's width: the boards size the pad under a hull by it (pads keep their spacing). */
  padWidth: number;
}

export type Frame = 'board' | 'upright';

const frames = new Map<string, { geometry: THREE.BufferGeometry; width: number; height: number; depth: number; padWidth: number }>();
function framed(typeId: number, frame: Frame) {
  const key = typeId + frame;
  let f = frames.get(key);
  if (!f) {
    const board = frame === 'board';
    const g = (hullGeometry(typeId, !board) ?? hullGeometry(1, !board)!).clone();
    if (board) { g.rotateY(-VIEW_TURN); g.rotateX(VIEW_UP); }
    g.computeBoundingBox();
    const bb = g.boundingBox!, c = bb.getCenter(new THREE.Vector3()), size = bb.getSize(new THREE.Vector3());
    g.translate(-c.x, -c.y, -c.z);
    // Fill the old footprint (upright: the same size, so the codex shows hulls at the boards' scale).
    const [fw, fh] = FOOTPRINT[typeId] ?? [64, 64];
    const s = Math.min(fw * PX / size.x, fh * PX / size.y);
    const grow = board ? BOARD_GROW : 1, k = s * grow;
    g.scale(k, k, k);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    // Two groups over the whole hull: a see-through hull draws a depth-only pass first, then its
    // colour, so only its nearest surface shows (battle/view.ts).
    const n = g.getAttribute('position').count;
    g.addGroup(0, n, 0);
    g.addGroup(0, n, 1);
    f = { geometry: g, width: size.x * k, height: size.y * k, depth: size.z * k, padWidth: fw * PX };
    frames.set(key, f);
  }
  return f;
}

/** The front view rasterised on a grid of art pixels: each cell keeps the nearest face's colour. */
function rasterPixels(geo: THREE.BufferGeometry, faction: Faction, variant: Variant): HullModel['pixels'] {
  const pos = geo.getAttribute('position'), col = geo.getAttribute('color'), uv = geo.getAttribute('uv'), nor = geo.getAttribute('normal');
  const sw = swatchColors(faction, variant).color.map((h) => new THREE.Color(h));
  const cells = new Map<string, { z: number; c: THREE.Color; x: number; y: number }>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    if (nor.getZ(i) < 0.05) continue;                      // only what faces the viewer
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    const area = Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
    const n = Math.min(60, Math.max(1, Math.round(area / (PX * PX))));
    b.sub(a); c.sub(a);
    const tint = sw[swatchAt(uv.getX(i))];
    const colour = new THREE.Color(col.getX(i), col.getY(i), col.getZ(i)).multiply(tint);
    for (let k = 0; k < n; k++) {
      // Spread samples over the triangle (a fixed low-discrepancy pattern, so every build matches).
      let u = ((k * 0.618034) % 1), v = ((k * 0.754878 + 0.31) % 1);
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      p.copy(a).addScaledVector(b, u).addScaledVector(c, v);
      const key = Math.floor(p.x / PX) + ',' + Math.floor(p.y / PX);
      const prev = cells.get(key);
      if (!prev || p.z > prev.z) cells.set(key, { z: p.z, c: colour, x: (Math.floor(p.x / PX) + 0.5) * PX, y: (Math.floor(p.y / PX) + 0.5) * PX });
    }
  }
  const out: HullModel['pixels'] = [];
  const s = new THREE.Color();
  for (const { c: lin, x, y, z } of cells.values()) {
    s.copy(lin).convertLinearToSRGB();
    out.push({ x, y, z, r: Math.round(s.r * 255), g: Math.round(s.g * 255), b: Math.round(s.b * 255) });
  }
  return out;
}

const models = new Map<string, HullModel>();
/** A struct's hull model for a faction (board frame unless asked). Built once and shared. */
export function getHullModel(typeId: number, faction: Faction, variant: Variant = 'base', frame: Frame = 'board'): HullModel {
  const key = `${typeId}:${faction}:${variant}:${frame}`;
  let m = models.get(key);
  if (!m) {
    const f = framed(typeId, frame);
    // Only a shatter or a smoking Codex exhibit uses the pixel cloud.
    let pixels: HullModel['pixels'] | undefined;
    m = { ...f, ...hullPaint(faction, variant),
      get pixels() { return pixels ??= rasterPixels(f.geometry, faction, variant); } };
    models.set(key, m);
  }
  return m;
}
