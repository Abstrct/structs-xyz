/* The droid kit: faceted low-poly primitives (chamfered boxes, prisms, gems) written straight into
 * one flat-shaded buffer. Every vertex carries the bone it rides on, so a whole droid is a single
 * rigidly skinned mesh: one draw call, and the parts still swing.
 *
 * Plain faces sample a white texel, glowing parts sample a swatch and
 * armour plates supply their own UVs for instruments and insignia. */
import * as THREE from 'three';

export type V3 = [number, number, number];

export interface Paint {
  color: THREE.Color;
  /** Bevels and corners: darker by default, so plates read as plates. */
  trim?: THREE.Color;
  swatch?: [number, number];
}

export interface BoxOpts {
  chamfer?: number;
  /** Width scale at the top and bottom (1 = straight); applied to depth too when taperDepth. */
  taperTop?: number;
  taperBottom?: number;
  taperDepth?: boolean;
  rot?: V3;
}

const WHITE_UV: [number, number] = [0.5, 0.5];

export class GeoBuilder {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private uvs: number[] = [];
  private bones: number[] = [];
  // The four distances to the sides of a panel, in the unposed model.
  // Preserve the real boundaries, never the diagonal of the triangle fan.
  private panels: number[] = [];
  /** The plain white texel (set by the atlas layout). */
  white: [number, number] = WHITE_UV;

  get triangles() { return this.pos.length / 9; }

  /** One triangle, flat-shaded, wound so its normal faces away from `inside`. */
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.Color, bone: number,
    uv: [[number, number], [number, number], [number, number]] | null, inside: THREE.Vector3) {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (n.lengthSq() < 1e-14) return;
    const mid = new THREE.Vector3().add(a).add(b).add(c).multiplyScalar(1 / 3);
    if (n.dot(mid.sub(inside)) < 0) { [b, c] = [c, b]; if (uv) uv = [uv[0], uv[2], uv[1]]; n.negate(); }
    n.normalize();
    for (const [i, p] of [a, b, c].entries()) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      this.col.push(color.r, color.g, color.b);
      const t = uv ? uv[i] : this.white;
      this.uvs.push(t[0], t[1]);
      this.bones.push(bone);
    }
  }

  /** A convex polygon (fan), with optional per-vertex UVs. */
  poly(pts: THREE.Vector3[], color: THREE.Color, bone: number, inside: THREE.Vector3, uv?: [number, number][], swatch?: [number, number]) {
    const first = this.bones.length;
    for (let i = 1; i + 1 < pts.length; i++) {
      const u = uv ? [uv[0], uv[i], uv[i + 1]] as [[number, number], [number, number], [number, number]]
        : swatch ? [swatch, swatch, swatch] as [[number, number], [number, number], [number, number]] : null;
      this.tri(pts[0].clone(), pts[i].clone(), pts[i + 1].clone(), color, bone, u, inside);
    }
    if (pts.length !== 4 || this.bones.length - first !== 6) return;
    const edge = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 0; i < 4; i++) {
      const a = pts[i];
      edge.subVectors(pts[(i + 1) % 4], a).normalize();
      for (let j = first; j < first + 6; j++) {
        const d = v.fromArray(this.pos, j * 3).sub(a).cross(edge).length();
        this.panels[j * 4 + i] = Math.min(255, Math.round(d * 120));
      }
    }
  }

  /** A chamfered (or sharp) box centred on `at`. */
  box(bone: number, at: V3, size: V3, paint: Paint, o: BoxOpts = {}) {
    const [hw, hh, hd] = [size[0] / 2, size[1] / 2, size[2] / 2];
    const c = Math.min(o.chamfer ?? 0, hw * 0.45, hh * 0.45, hd * 0.45);
    const tt = o.taperTop ?? 1, tb = o.taperBottom ?? 1;
    const rot = o.rot ? new THREE.Euler(...o.rot) : null;
    const centre = new THREE.Vector3(...at);
    const place = (x: number, y: number, z: number) => {
      const t = (y + hh) / (2 * hh);
      const s = tb + (tt - tb) * t;
      const v = new THREE.Vector3(x * s, y, o.taperDepth ? z * s : z);
      if (rot) v.applyEuler(rot);
      return v.add(centre);
    };
    const trim = paint.trim ?? paint.color.clone().multiplyScalar(0.62);
    const allSw = paint.swatch;

    const vx = (sx: number, sy: number, sz: number): V3 => [sx * hw, sy * (hh - c), sz * (hd - c)];
    const vy = (sx: number, sy: number, sz: number): V3 => [sx * (hw - c), sy * hh, sz * (hd - c)];
    const vz = (sx: number, sy: number, sz: number): V3 => [sx * (hw - c), sy * (hh - c), sz * hd];
    const S = [-1, 1];
    const P = (v: V3) => place(...v);
    for (const s of S) {
      this.poly([vx(s, -1, -1), vx(s, 1, -1), vx(s, 1, 1), vx(s, -1, 1)].map(P), paint.color, bone, centre, undefined, allSw);
      this.poly([vy(-1, s, -1), vy(1, s, -1), vy(1, s, 1), vy(-1, s, 1)].map(P), paint.color, bone, centre, undefined, allSw);
      const zq: V3[] = [vz(-1, -1, s), vz(1, -1, s), vz(1, 1, s), vz(-1, 1, s)];
      this.poly(zq.map(P), paint.color, bone, centre, undefined, allSw);
    }
    if (c <= 1e-6) return;
    for (const a of S) for (const b of S) {
      this.poly([vy(-1, a, b), vy(1, a, b), vz(1, a, b), vz(-1, a, b)].map(P), trim, bone, centre, undefined, allSw);
      this.poly([vx(a, -1, b), vx(a, 1, b), vz(a, 1, b), vz(a, -1, b)].map(P), trim, bone, centre, undefined, allSw);
      this.poly([vx(a, b, -1), vx(a, b, 1), vy(a, b, 1), vy(a, b, -1)].map(P), trim, bone, centre, undefined, allSw);
    }
    for (const sx of S) for (const sy of S) for (const sz of S) {
      this.poly([vx(sx, sy, sz), vy(sx, sy, sz), vz(sx, sy, sz)].map(P), trim, bone, centre, undefined, allSw);
    }
  }

  /** A prism / cone frustum along +y (rotate it with `rot`), `seg` sides, flat caps. */
  cyl(bone: number, at: V3, rTop: number, rBot: number, h: number, seg: number, paint: Paint, rot?: V3) {
    const centre = new THREE.Vector3(...at);
    const e = rot ? new THREE.Euler(...rot) : null;
    const place = (x: number, y: number, z: number) => { const v = new THREE.Vector3(x, y, z); if (e) v.applyEuler(e); return v.add(centre); };
    const top: THREE.Vector3[] = [], bot: THREE.Vector3[] = [];
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2 + Math.PI / seg;
      top.push(place(Math.cos(a) * rTop, h / 2, Math.sin(a) * rTop));
      bot.push(place(Math.cos(a) * rBot, -h / 2, Math.sin(a) * rBot));
    }
    const sw = paint.swatch;
    const trim = paint.trim ?? paint.color.clone().multiplyScalar(0.62);
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      this.poly([bot[i], bot[j], top[j], top[i]], paint.color, bone, centre, undefined, sw);
    }
    if (rTop > 1e-4) this.poly(top, trim, bone, centre, undefined, sw);
    if (rBot > 1e-4) this.poly(bot, trim, bone, centre, undefined, sw);
  }

  /** A faceted gem (icosahedron). */
  gem(bone: number, at: V3, r: number, paint: Paint) {
    const ico = new THREE.IcosahedronGeometry(r, 0);
    const g = ico.index ? ico.toNonIndexed() : ico;
    const p = g.getAttribute('position');
    const centre = new THREE.Vector3(...at);
    const sw = paint.swatch;
    for (let i = 0; i < p.count; i += 3) {
      const v = [0, 1, 2].map((k) => new THREE.Vector3(p.getX(i + k), p.getY(i + k), p.getZ(i + k)).add(centre));
      this.tri(v[0], v[1], v[2], paint.color, bone, sw ? [sw, sw, sw] : null, centre);
    }
    g.dispose();
    ico.dispose();
  }

  build(rigid = false): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    const n = this.bones.length;
    this.panels.length = n * 4;
    g.setAttribute('panel', new THREE.Uint8BufferAttribute(this.panels, 4, true));
    if (!rigid) {
      const idx = new Uint16Array(n * 4), w = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { idx[i * 4] = this.bones[i]; w[i * 4] = 1; }
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w, 4));
    }
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}
