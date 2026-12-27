/* Where a planet sits in the drawn galaxy. Structs has no coordinates on
 * chain, so the map encodes the one spatial fact it does have: discovery
 * order. Planet 2-1 is at the core; every exploration pushes the frontier
 * outward along four spiral arms. Positions depend only on the planet's
 * index, so they never move as the galaxy grows. */
import * as THREE from 'three';
import { hash32, mulberry } from '../core/util';
import type { PlanetLite } from '../chain/store';

export const GALAXY_RADIUS = 130;
const ARMS = 4;

/** Keep roughly uniform density through 120k discoveries, then taper into the rim.
 * A new world never shifts the positions of the ones already on the map. */
export function discoveryRadius(index: number) {
  const t = Math.sqrt(Math.max(0, index) / 170_000);
  return t <= 0.85 ? t : 1 - 0.15 * Math.exp((0.85 - t) / 0.15);
}

export function planetPosition(index: number, out = new THREE.Vector3()): THREE.Vector3 {
  const rnd = mulberry(hash32('planet:' + index));
  const g = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;           // ~gaussian in [-1, 1]
  const t = discoveryRadius(index);
  const r = GALAXY_RADIUS * t * (0.9 + rnd() * 0.2) + 2;
  const arm = Math.floor(rnd() * ARMS);
  const twist = r * 0.042;
  const spread = 0.28 + 0.5 * (1 - t);
  const angle = (arm / ARMS) * Math.PI * 2 + twist + g() * spread;
  const thickness = 1.2 + 7 * Math.exp(-r / 18);
  out.set(Math.cos(angle) * r, g() * thickness, Math.sin(angle) * r);
  return out;
}

/** Survey points share a single draw. The attribute buffers grow with the number
 * of rows received, even if an isolated discovery has a very large chain id. */
export class PlanetCloud extends THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  private v = new THREE.Vector3();

  constructor(material: THREE.ShaderMaterial) {
    super(new THREE.BufferGeometry(), material);
    this.frustumCulled = false;
    this.visible = false;
  }

  private reserve(count: number) {
    const old = this.geometry;
    const capacity = old.attributes.order?.count ?? 0;
    if (count <= capacity) return;
    const next = Math.max(count, Math.ceil(capacity * 1.5), 16_384);
    const g = new THREE.BufferGeometry();
    for (const key of ['position', 'color', 'size', 'order']) {
      const stride = key === 'position' || key === 'color' ? 3 : 1;
      const array = key === 'color' ? new Uint8Array(next * stride) : new Float32Array(next * stride);
      if (capacity) array.set(old.attributes[key].array);
      const attr = new THREE.BufferAttribute(array, stride, key === 'color').setUsage(THREE.DynamicDrawUsage);
      // First render uploads the whole buffer, including any queued changes.
      attr.onUpload(() => attr.clearUpdateRanges());
      g.setAttribute(key, attr);
    }
    this.geometry = g;
    old.dispose();
  }

  apply(rows: Iterable<PlanetLite>, count: number, tint: (p: PlanetLite) => THREE.Color) {
    if (!count) return;
    this.reserve(count);
    const { position, order, color, size } = this.geometry.attributes;
    let min = Infinity, max = -1, firstNew = Infinity, lastNew = -1;
    for (const p of rows) {
      const i = p.row;
      if (!Number.isSafeInteger(p.index) || p.index < 1 || i < 0 || i >= count) continue;
      if (!order.getX(i)) {
        planetPosition(p.index, this.v);
        position.setXYZ(i, this.v.x, this.v.y, this.v.z);
        order.setX(i, p.index);
        firstNew = Math.min(firstNew, i);
        lastNew = Math.max(lastNew, i);
      }
      const c = tint(p);
      color.setXYZ(i, c.r, c.g, c.b);
      size.setX(i, p.active ? 1.5 : 0.75);
      min = Math.min(min, i);
      max = Math.max(max, i);
    }
    if (max < 0) return;
    const dirty = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, from: number, to: number) => {
      if (to < from || !(attr instanceof THREE.BufferAttribute)) return;
      attr.addUpdateRange(from * attr.itemSize, (to - from + 1) * attr.itemSize);
      attr.needsUpdate = true;
    };
    dirty(position, firstNew, lastNew);
    dirty(order, firstNew, lastNew);
    dirty(color, min, max);
    dirty(size, min, max);
    this.geometry.setDrawRange(0, count);
    this.visible = true;
  }
}
