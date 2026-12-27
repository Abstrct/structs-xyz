/* The same buffer and bones as the shared hull kit. Armour is cut in local
 * coordinates. A mirrored part keeps its UVs upright and its winding outward. */
import { Color, Vector3 } from 'three';
import type { GeoBuilder, Paint, V3 } from './kit';

export type UV = [number, number];
export type Rect = [number, number, number, number];
export type Finish = Color | UV;
type Band = [y: number, width: number, depth: number, finish: Finish, z?: number, x?: number];
const white = new Color(1, 1, 1);
const paint = (p: Finish): Paint => (Array.isArray(p) ? { color: white, swatch: p } : { color: p });

export class Armour {
  constructor(private g: GeoBuilder, private bone: number, private origin: Vector3, private side = 1) {}
  private at(x: number, y: number, z: number) {
    return new Vector3(this.origin.x + x * this.side, this.origin.y + y, this.origin.z + z);
  }
  private face(points: Vector3[], inside: Vector3, p: Finish, uv?: UV[]) {
    const lamp = Array.isArray(p);
    this.g.poly(points, lamp ? white : p, this.bone, inside, uv, lamp ? p : undefined);
  }
  private join(a: Vector3[], b: Vector3[], center: Vector3, p: Finish) {
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      this.face([a[i], a[j], b[j], b[i]], center, p);
    }
  }

  box(p: Finish, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0) {
    this.g.box(this.bone, this.at(x, y, z).toArray(), [w, h, d], paint(p), tilt ? { rot: [0, 0, tilt * this.side] } : undefined);
  }
  axle(p: Finish, x: number, y: number, z: number, r: number, len: number, axis: 'x' | 'y' | 'z' = 'x', n = 8, tip = r) {
    const rot: V3 = axis === 'x' ? [0, 0, (-this.side * Math.PI) / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0];
    this.g.cyl(this.bone, this.at(x, y, z).toArray(), tip, r, len, n, paint(p), rot);
  }

  // Octagonal sections. Each coat runs up to the next seam. A boot can
  // rotate about the ankle so reverse knees still land on a flat sole.
  shell(rows: Band[], cut = 0.26, ankle?: number) {
    let last: Vector3[] | undefined;
    const place = (x: number, y: number, z: number) => {
      if (ankle == null) return this.at(x, y, z);
      const c = Math.cos(0.22),
        s = Math.sin(0.22);
      return this.at(x, ankle + (y - ankle) * c - z * s, z * c + (y - ankle) * s);
    };
    for (const [i, [y, w, d, p, z = 0, x = 0]] of rows.entries()) {
      const a = w / 2,
        b = d / 2,
        e = Math.min(w, d) * cut;
      const ring = [
        [-a + e, b],
        [a - e, b],
        [a, b - e],
        [a, -b + e],
        [a - e, -b],
        [-a + e, -b],
        [-a, -b + e],
        [-a, b - e],
      ].map(([u, v]) => place(x + u, y, z + v));
      if (last) {
        const [h, , , , dz = 0, dx = 0] = rows[i - 1];
        this.join(last, ring, place((x + dx) / 2, (y + h) / 2, (z + dz) / 2), rows[i - 1][3]);
      }
      if (!i || i === rows.length - 1) this.face(ring, place(x, y + (i ? -0.01 : 0.01), z), p);
      last = ring;
    }
  }

  // Bevel a convex XY outline towards the viewer. Local y points up.
  plate(p: Finish, edge: Finish, z: number, depth: number, outline: UV[], inset = 0.83, rect?: Rect) {
    const x = outline.map((v) => v[0]),
      y = outline.map((v) => v[1]);
    const l = Math.min(...x),
      r = Math.max(...x),
      b = Math.min(...y),
      t = Math.max(...y);
    const cx = (r + l) / 2,
      cy = (b + t) / 2;
    const inside = this.at(cx, cy, z - depth / 2);
    const back = outline.map(([u, v]) => this.at(u, v, z - depth));
    const front = outline.map(([u, v]) => this.at(cx + (u - cx) * inset, cy + (v - cy) * inset, z));
    this.face(back, inside, edge);
    this.join(back, front, inside, edge);
    const uv: UV[] | undefined =
      rect &&
      outline.map(([u, v]) => [
        rect[0] + ((rect[2] - rect[0]) * (this.side < 0 ? r - u : u - l)) / (r - l),
        rect[1] + ((rect[3] - rect[1]) * (v - b)) / (t - b),
      ]);
    this.face(front, inside, rect ? white : p, uv);
  }
  // A printed or illuminated detail on an existing flat panel.
  mark(p: Finish, x: number, y: number, z: number, w: number, h: number, rect?: Rect, tilt = 0) {
    const cs = Math.cos(tilt),
      sn = Math.sin(tilt);
    const pts: UV[] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    this.face(
      pts.map(([a, b]) => this.at(x + (a * w * cs - b * h * sn) / 2, y + (b * h * cs + a * w * sn) / 2, z)),
      this.at(x, y, z - 0.01),
      rect ? white : p,
      rect && pts.map(([a, b]) => [rect[a * this.side < 0 ? 0 : 2], rect[b < 0 ? 1 : 3]])
    );
  }
  // A recessed optical element. Vertex coordinates double as lens UVs.
  lens(x: number, y: number, z: number, r: number, depth: number, rim: Color, ink: Finish, rect?: Rect, n = 12) {
    const center = this.at(x, y, z - depth / 2);
    const circle: UV[] = Array.from({ length: n }, (_, i) => [
      Math.cos(((2 * i + 1) * Math.PI) / n),
      Math.sin(((2 * i + 1) * Math.PI) / n),
    ]);
    const ring = (scale: number, at: number) => circle.map(([a, b]) => this.at(x + a * r * scale, y + b * r * scale, at));
    const front = ring(0.88, z);
    this.join(ring(1, z - depth), front, center, rim);
    this.face(
      front,
      center,
      rect ? white : ink,
      rect &&
        circle.map(([a, b]) => [
          rect[0] + (rect[2] - rect[0]) * (0.5 + 0.5 * a * this.side),
          rect[1] + (rect[3] - rect[1]) * (0.5 + 0.5 * b),
        ])
    );
  }
}
