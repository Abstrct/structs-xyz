/* The struct recipes: every struct type's hull, designed fresh in the family look (kit.ts).
 * Nose along +x, near side +z; ships run about 2–2.7 units nose to tail, buildings stand on a
 * plinth about 1.7 across. Each one shows what it does: what it fires, where it fights. */
import * as THREE from 'three';
import { Hull, C, paint, ink, releaseHullPaint, type Section } from './kit';
import type { V3 } from '../droid/kit';

type Recipe = (h: Hull) => void;

const P = {
  white: paint(C.white, C.pearl), pearl: paint(C.pearl, C.grey), grey: paint(C.grey, C.slate), slate: paint(C.slate, C.deep),
  deep: paint(C.deep, C.black), black: paint(C.black), orange: paint(C.orange, '#B5611C'), gold: paint(C.gold, '#A87E28'),
  water: paint(C.water, '#1F4C91'), foam: paint(C.foam), ore: paint(C.ore, '#8A6420'), cable: paint(C.cable),
};
const T = ink('trim'), G = ink('glow');

/** A bow curling away from the stem, two broken trails and a prop wash.
 * This is only for the turntable. In battle the board supplies its own sea. */
function water(h: Hull, rx: number, rz: number, x = 0) {
  if (!h.scenery) return;
  const swatch = ink('sea').swatch;
  const wash = paint('#318ABE'), shadow = paint('#0B2643');
  h.pair(s => {
    const point = (u: number, v: number, y: number) => new THREE.Vector3(x + u * rx, y, v * s * rz);
    const inside = point(0, 0, -20);
    // Individual triangles skip the armour seam UVs used on quadrilateral panels.
    const face = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, p: Enamel) =>
      h.g.poly([a, b, c], p.color, 0, inside, undefined, swatch);
    // The crests are knife-edged. No flat slab rim around a warship.
    const ribbon = (row: [number, number, number, number][], color: Enamel) => {
      let edge: THREE.Vector3[] | undefined;
      for (const [u, a, b, height] of row) {
        const next = [point(u, a, height), point(u, b, height + 0.006)];
        if (edge) {
          face(edge[0], edge[1], next[1], color);
          face(edge[0], next[1], next[0], color);
        }
        edge = next;
      }
    };
    ribbon([[0.91, 0, 0.037, -0.012], [0.61, 0, 0.437, -0.018], [0.28, 0, 0.683, -0.023],
      [-0.41, 0, 0.82, -0.019], [-0.762, 0, 0.768, -0.022], [-0.928, 0, 0.133, -0.03]], shadow);
    ribbon([[0.893, 0, 0.12, 0.001], [0.675, 0.031, 0.442, 0.004], [0.368, 0.17, 0.696, -0.002],
      [0.037, 0.461, 0.751, -0.006]], P.water);
    ribbon([[0.896, 0, 0.091, 0.012], [0.777, 0.071, 0.296, 0.055], [0.579, 0.272, 0.462, 0.046],
      [0.309, 0.607, 0.629, 0.01]], P.foam);
    ribbon([[0.611, 0.419, 0.426, 0.009], [0.392, 0.553, 0.656, 0.017], [0.24, 0.749, 0.752, 0.006]], wash);
    ribbon([[0.346, 0.516, 0.586, -0.001], [-0.125, 0.505, 0.871, 0.003], [-0.659, 0.721, 0.953, -0.004]], wash);
    ribbon([[0.181, 0.658, 0.693, 0.012], [-0.223, 0.727, 0.845, 0.043], [-0.496, 0.908, 0.919, 0.008]], P.foam);
    ribbon([[-0.41, 0.305, 0.584, -0.009], [-0.733, 0.274, 0.864, 0.002],
      [-0.809, 0.384, 0.817, -0.004], [-0.875, 0.473, 0.669, -0.005], [-0.939, 0.54, 0.604, -0.003]], P.water);
    ribbon([[-0.53, 0.295, 0.311, 0.013], [-0.752, 0.338, 0.631, 0.033],
      [-0.797, 0.381, 0.562, 0.021], [-0.903, 0.524, 0.563, 0.007]], P.foam);
    ribbon([[-0.496, 0.763, 0.771, 0.015], [-0.674, 0.76, 0.886, 0.031], [-0.817, 0.921, 0.933, 0.009]], wash);
    ribbon([[-0.633, 0.027, 0.22, -0.001], [-0.794, 0.024, 0.368, 0.004],
      [-0.912, 0.112, 0.348, -0.002], [-1.036, 0.273, 0.282, -0.004]], wash);
    ribbon([[-0.718, 0.064, 0.143, 0.012], [-0.815, 0.066, 0.279, 0.019],
      [-0.892, 0.113, 0.245, 0.015], [-0.95, 0.119, 0.137, 0.011]], P.foam);
  });
}

/** A strut from b to a (a box whose long axis joins two points), for legs, pylons and braces. */
function strut(h: Hull, a: V3, b: V3, t: number, p: ReturnType<typeof paint>, depth = t) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = A.clone().sub(B), len = d.length();
  const mid = A.clone().add(B).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  const e = new THREE.Euler().setFromQuaternion(q);
  h.box([mid.x, mid.y, mid.z], [t, len, depth], p, { rot: [e.x, e.y, e.z] });
}

/* ── Fleet: space ─────────────────────────────────────────────────────── */

// Longitudinal stations are in nose (+x) order. Each colour runs to the
// next break in the skin. Repeat a station with a new radius for a step.
type Enamel = ReturnType<typeof paint>;
type Station = [x: number, width: number, height: number, y?: number, finish?: Enamel, belly?: number];
function fuselage(h: Hull, rows: Station[], z = 0, base = P.white, round = 3, sides = 8) {
  h.loft(rows.map(([x, w, height, y, p, hb]) => ({ x, w, h: height, y, z, p, hb })), sides, base, { round });
}

// An open bell with a hot throat set back behind a rolled rim. The inside
// faces point towards the axis so the engine has depth seen from astern.
function nozzle(h: Hull, x: number, y: number, z: number, r: number, length: number) {
  const ring = (t: number, k: number) => Array.from({ length: 8 }, (_, i) => {
    const a = (i + 0.5) * Math.PI / 4;
    return new THREE.Vector3(x - t * length, y + r * k * Math.sin(a), z + r * k * Math.cos(a));
  });
  let last = ring(-0.08, 0.85);
  let bell = 0;
  for (const [t, k, p, inward] of [[0.32, 1, P.slate], [0.44, 0.84, P.deep], [1, 1, P.grey],
    [1, 0.81, P.black], [0.58, 0.56, ink('trimDark'), true]] as const) {
    if (inward) bell = h.triangles;
    const next = ring(t, k);
    last.forEach((a, i) => {
      const j = (i + 1) % last.length;
      const inside = inward ? a.clone().lerp(last[j], 0.5).setX(x) : new THREE.Vector3(x, y, z);
      h.g.poly([a, last[j], next[j], next[i]], p.color, 0, inside, undefined, p.swatch);
    });
    last = next;
  }
  h.g.poly(last, G.color, 0, new THREE.Vector3(x, y, z), undefined, G.swatch);
  h.bearing(bell, 'burn', r*.81, y, z);
}

const glass = ink('glass');
function canopy(h: Hull, x: number, y: number, w: number, l: number) {
  h.loft([[-0.56, 0.25, 0.08], [-0.29, 0.93, 0.96], [0.02, 1, 1], [0.09, 1, 0.93], [0.46, 0.49, 0.26], [0.52, 0.14, 0.04]]
    .map(([u, b, a], i) => ({ x: x + u * l, y, w: w * b, h: w * a, hb: w * 0.54, p: i === 2 ? P.slate : glass })), 8, glass);
  // The canopy rail follows the curved sill and the dorsal instrument
  // light sits just behind the arch between the two panes of glass.
  h.lamp([x - 0.117 * l, y + w * 0.926, 0], [0.22 * l, 0.01, w * 0.146], 'cyan');
  h.slab([[x - 0.566 * l, 0], [x - 0.27 * l, -w * 1.03], [x + 0.068 * l, -w * 1.08], [x + 0.495 * l, -w * 0.545],
    [x + 0.54 * l, 0], [x + 0.495 * l, w * 0.545], [x + 0.068 * l, w * 1.08], [x - 0.27 * l, w * 1.03]],
    y - w * 0.41, y + w * 0.106, P.deep, { bevel: 0.007 });
}

// A continuous airfoil through each half-span. Thin trailing edges, a
// broken leading edge and a shadow underneath keep a banked wing legible.
type Rib = [z: number, aft: number, fore: number, y: number, rise: number, p?: Enamel];
function wing(h: Hull, s: number, ribs: Rib[], base = P.pearl) {
  const spans = ribs.map(([z, a, b, y, t]) =>
    [[0, -0.24], [0, 0.08], [0.16, 0.44], [0.7, 1], [0.94, 0.7], [1, -0.08], [0.75, -0.68]]
      .map(([x, k]) => new THREE.Vector3(a + x * (b - a), y + k * t, s * z)));
  spans.forEach((span, n) => {
    const [z, a, b, y, , p = base] = ribs[n];
    const next = spans[n + 1];
    if (next) {
      const [z1, a1, b1, y1] = ribs[n + 1];
      const inside = new THREE.Vector3((a + b + a1 + b1) / 4, (y + y1) / 2, s * (z + z1) / 2);
      span.forEach((v, i) => {
        const j = (i + 1) % span.length;
        const q = i === 0 ? P.deep : i === 1 || i === 6 ? P.slate : i === 4 ? P.grey : p;
        h.g.poly([v, next[i], next[j], span[j]], q.color, 0, inside, undefined, q.swatch);
      });
    }
    if (!n || !next) h.g.poly(span, p.color, 0, new THREE.Vector3(a, y, s * (z + (n ? -1 : 1))), undefined, p.swatch);
  });
}

/** 1 · Spearpoint. The gold vanes on the command deck repeat the swept
 * silhouette of the outriggers. A dark trench divides the two bow plates. */
const commandShip: Recipe = (h) => {
  // The outboard drives have hexagonal bells with deep, flared cavities.
  // The glowing collar is visible in profile. The aft lip sits exactly at
  // the jet origin used by Homeworld, with the hot core set well inside.
  const drive = (z: number) => {
    const ring = (x: number, r: number) => [[0, 1], [0.9, 0.55], [0.9, -0.55], [0, -1], [-0.9, -0.55], [-0.9, 0.55]]
      .map(([a, b]) => new THREE.Vector3(x, a * r, z + b * r));
    let last = ring(-1.068, 0.163);
    let bell = 0;
    for (const [x, r, p, inner] of [
      [-1.129, 0.186, P.grey], [-1.142, 0.158, P.black], [-1.197, 0.158, G],
      [-1.216, 0.214, P.deep], [-1.265, 0.207, P.slate], [-1.282, 0.185, P.gold],
      [-1.282, 0.16, P.black], [-1.157, 0.104, ink('trimDark'), true],
    ] as const) {
      if (inner) bell = h.triangles;
      const next = ring(x, r);
      last.forEach((a, i) => {
        const j = (i + 1) % last.length;
        const mid = a.clone().lerp(next[j], 0.5);
        const inside = inner ? mid.clone().setX(mid.x + 0.1) :
          new THREE.Vector3(a.x === x ? x + 0.1 : mid.x, 0, z);
        h.g.poly([a, last[j], next[j], next[i]], p.color, 0, inside, undefined, p.swatch);
      });
      last = next;
    }
    h.g.poly(last, G.color, 0, new THREE.Vector3(-1.1, 0, z), undefined, G.swatch);
    h.bearing(bell, 'burn', .16, 0, z);
  };
  fuselage(h, [
    [-1.09, 0.31, 0.19, 0, P.deep], [-0.87, 0.39, 0.27, 0, T, 0.2], [-0.7, 0.44, 0.3, 0, P.white, 0.21],
    [-0.1, 0.38, 0.26, 0, P.pearl, 0.18], [0.37, 0.24, 0.19, 0, P.slate, 0.12], [1.31, 0.02, 0.027],
  ]);
  fuselage(h, [[-0.99, 0.23, 0.03, -0.17], [-0.34, 0.34, 0.12, -0.16], [0.96, 0.07, 0.01, -0.063]], 0, P.deep);
  h.tube([1.29, 0, 0], 0.038, 0.31, 6, P.gold, 0.005);
  // The bridge is a wraparound strip of glass under a projecting roof.
  fuselage(h, [[-0.77, 0.17, 0.04, 0.24], [-0.55, 0.22, 0.21, 0.26], [-0.22, 0.18, 0.15, 0.26], [0.14, 0.06, 0.03, 0.23]], 0, P.slate);
  h.slab([[-0.65, -0.21], [-0.18, -0.165], [-0.09, 0], [-0.18, 0.165], [-0.65, 0.21]], 0.36, 0.437, glass);
  h.slab([[-0.69, -0.22], [-0.19, -0.18], [-0.07, 0], [-0.19, 0.18], [-0.69, 0.22]], 0.43, 0.485, P.white, { bevel: 0.024 });
  h.fin([[-0.64, 0.47], [-0.38, 0.47], [-0.72, 0.88], [-0.79, 0.88]], 0, 0.057, P.gold);
  h.fin([[-0.7, 0.456], [-0.59, 0.456], [-0.73, 0.78], [-0.8, 0.78]], 0, 0.033, P.deep);
  h.lamp([-0.614, 0.699, 0], [0.258, 0.018, 0.062], 'amber', [0, 0, -1.045]);
  h.lamp([0.511, 0.152, 0], [0.688, 0.022, 0.043], 'amber', [0, 0, -0.174]);
  h.pair(s => {
    // A single command insignia on the broad facet below the bridge.
    // Its broken arrow follows the Structs mark and points to the bow.
    const slope: V3 = [-s * 0.92, s * 0.081, 0.023];
    const center = new THREE.Vector3(-0.405, 0.207, s * 0.305);
    h.box(center.toArray(), [0.458, 0.221, 0.041], P.deep, { rot: slope });
    const rotation = new THREE.Euler(...slope);
    for (const sign of [-1, 1]) {
      const stamp = (x: number, y: number, depth = 0.025) =>
        new THREE.Vector3(x, sign * y, s * depth).applyEuler(rotation).add(center);
      const a = stamp(-0.155, 0.084), b = stamp(0.057, 0.084), c = stamp(0.153, 0);
      const d = stamp(0.066, 0), e = stamp(0.004, 0.047), f = stamp(-0.113, 0.047);
      for (const pts of [[a, b, e, f], [b, c, d, e]]) h.g.poly(pts, T.color, 0, center, undefined, T.swatch);
      h.g.poly([b, c, stamp(0.153, 0, 0.015), stamp(0.057, 0.084, 0.015)], P.slate.color, 0, center);
    }
    // Leading edges and two vented cheeks join the central lance.
    wing(h, s, [[0.024, -0.17, 1.29, 0.011, 0.052, P.gold], [0.14, -0.28, 1.04, 0.05, 0.12],
      [0.41, -0.78, 0.39, 0.034, 0.15], [0.48, -0.69, 0.13, 0.032, 0.06, T], [0.55, -0.63, -0.17, 0.03, 0.035]]);
    h.fin([[-0.74, 0.355], [-0.49, 0.38], [-0.8, 0.63], [-0.865, 0.62]], s * 0.149, 0.034, T);
    for (let i = 0; i < 3; i++) {
      h.lamp([-0.499 + i * 0.107, 0.396, s * (0.201 - i * 0.01)], [0.079, 0.028, 0.022], 'cyan', [0, s * 0.1, 0]);
      h.box([-0.032 + i * 0.087, 0.246 - i * 0.013, s * 0.185], [0.047, 0.036, 0.119], P.deep, { rot: [-s * 0.318, s * 0.08, -0.155] });
    }
    h.slab([[-0.94, s * 0.23], [-0.57, s * 0.18], [-0.26, s * 0.81], [-0.94, s * 0.8]], -0.083, 0.064, P.slate, { bevel: 0.023 });
    h.box([-0.81, 0.076, s * 0.495], [0.14, 0.052, 0.23], P.gold);
    // A hardpoint under each nacelle, keyed into the dark armour band.
    const z = s * 0.744;
    fuselage(h, [[-1.09, 0.142, 0.135, 0, P.deep], [-0.95, 0.18, 0.18, 0, T], [-0.76, 0.18, 0.18],
      [-0.25, 0.142, 0.145, 0, P.pearl], [-0.09, 0.122, 0.124, 0, P.deep], [0.115, 0.078, 0.079, 0, P.gold], [0.21, 0.017, 0.032]], z);
    drive(z);
    h.fin([[-0.99, 0.095], [-0.64, 0.16], [-1.01, 0.39], [-1.13, 0.39]], z, 0.045, P.white, [s * 0.48, 0, 0]);
    h.box([-0.196, -0.142, z], [0.38, 0.13, 0.14], P.deep, { taperBottom: 0.76 });
    h.tube([0.129, -0.138, z], 0.038, 0.36, 6, P.grey);
    h.tube([0.31, -0.138, z], 0.045, 0.092, 6, P.orange, 0.031);
    h.box([-0.499, 0.022, s * 0.899], [0.391, 0.083, 0.022], P.deep, { rot: [0, s * 0.084, 0] });
    h.lamp([-0.55, 0.026, s * 0.916], [0.24, 0.026, 0.021], 'glow', [0, s * 0.084, 0]);
    for (const x of [-0.467, -0.356]) h.box([x, 0.152 - (x + 0.499) * 0.084, z], [0.056, 0.031, 0.115], P.slate, { rot: [0, 0, -0.084] });
  });
  nozzle(h, -1.07, 0, 0, 0.201, 0.261);
};

/** 2 · Cataclysm. Stepped casemate armour, a split-level conning tower,
 * a forward battery and a smaller point-defence pair guarding the stern. */
const battleship: Recipe = (h) => {
  fuselage(h, [[-1.27, 0.435, 0.19, 0, P.deep], [-0.95, 0.54, 0.266], [-0.52, 0.542, 0.27, 0, T],
    [-0.34, 0.54, 0.27], [0.49, 0.46, 0.24, 0, P.pearl], [1.08, 0.225, 0.174, 0, P.grey, 0.156], [1.345, 0.082, 0.12, 0, P.grey, 0.05]]);
  h.slab([[-1.23, -0.365], [0.65, -0.345], [1.14, 0], [0.65, 0.345], [-1.23, 0.365]], 0.16, 0.302, P.pearl, { bevel: 0.047 });
  fuselage(h, [[-1.137, 0.217, 0.067, -0.213], [-0.61, 0.351, 0.124, -0.23],
    [0.546, 0.258, 0.077, -0.221], [1.016, 0.089, 0.071, -0.146]], 0, P.deep, 2.9, 4);
  h.pair(s => {
    const z = s * 0.535;
    fuselage(h, [[-1.07, 0.08, 0.125, 0, P.slate], [-0.92, 0.149, 0.195], [-0.54, 0.15, 0.2, 0, T],
      [-0.33, 0.15, 0.2, 0, P.pearl], [0.37, 0.122, 0.17, 0, P.grey], [0.57, 0.057, 0.081]], z);
    h.fin([[-0.96, -0.09], [0.26, -0.068], [0.365, 0.02], [-0.86, 0.042]], s * 0.666, 0.046, P.deep);
    for (let i = 0; i < 4; i++) h.lamp([-0.73 + i * 0.211, -0.021, s * 0.692], [0.149, 0.03, 0.015], 'cyan');
    h.slab([[0.43, s * 0.34], [0.84, s * 0.28], [1.195, s * 0.063], [0.73, s * 0.092]], 0.056, 0.22, P.white, { bevel: 0.039 });
    h.box([-0.543, 0.489, s * 0.24], [0.159, 0.371, 0.122], T, { taperTop: 0.74 });
    h.lamp([-0.463, 0.745, s * 0.177], [0.224, 0.032, 0.027], 'glow');
  });
  h.box([-0.4, 0.437, 0], [0.635, 0.319, 0.454], P.white, { chamfer: 0.049, taperTop: 0.78 });
  h.box([-0.44, 0.625, 0], [0.402, 0.173, 0.347], P.grey, { taperBottom: 0.73 });
  h.box([-0.435, 0.726, 0], [0.386, 0.104, 0.367], glass, { taperBottom: 0.81 });
  h.box([-0.437, 0.789, 0], [0.414, 0.058, 0.406], P.white, { taperTop: 0.941 });
  h.lamp([-0.254, 0.729, 0], [0.026, 0.03, 0.252], 'glow');
  h.fin([[-0.59, 0.803], [-0.38, 0.803], [-0.538, 1.05], [-0.622, 1.05]], 0, 0.088, P.deep);
  h.box([-0.56, 0.98, 0], [0.051, 0.048, 0.27], P.pearl);
  h.lamp([-0.584, 1.061, 0], [0.042, 0.04, 0.042], 'red');
  const turret = (x: number, k: number, d: 1 | -1) => {
    h.cyl([x, 0.345, 0], 0.194 * k, 0.259 * k, 0.118, 8, P.deep);
    const bearing = h.triangles;
    h.box([x, 0.472, 0], [0.421 * k, 0.178, 0.388 * k], P.white, { chamfer: 0.035, taperTop: 0.77 });
    h.box([x - d * 0.028, 0.563, 0], [0.108 * k, 0.016, 0.319 * k], T);
    h.pair(s => {
      const z = s * 0.092 * k;
      h.tube([x + d * 0.31 * k, 0.469, z], 0.067 * k, 0.302 * k, 6, P.grey);
      h.tube([x + d * 0.622 * k, 0.469, z], 0.04 * k, 0.446 * k, 6, P.deep);
      h.tube([x + d * 0.85 * k, 0.469, z], 0.056 * k, 0.133 * k, 6, P.orange);
      h.tube([x + d * 0.92 * k, 0.469, z], 0.032 * k, 0.022, 4, P.black);
    });
    h.bearing(bearing, 'track', x);
  };
  turret(0.456, 1, 1);
  turret(-1, 0.736, -1);
  h.box([0.059, 0.342, 0], [0.246, 0.09, 0.314], P.deep);
  for (const x of [0.006, 0.117]) for (const z of [-0.072, 0.072]) h.box([x, 0.39, z], [0.073, 0.029, 0.095], P.orange);
  for (const z of [-0.275, 0, 0.275]) nozzle(h, -1.26, 0, z, 0.127, 0.21);
};

/** 3 · Gambit. A compact capsule hung between two forward-swept booms.
 * The split aerofoils clear the cheek guns and expose their hardpoints. */
const starfighter: Recipe = (h) => {
  fuselage(h, [[-0.616, 0.138, 0.13, 0, P.deep], [-0.45, 0.2, 0.172, 0, T], [-0.298, 0.202, 0.19],
    [0.061, 0.16, 0.172, 0, P.pearl], [0.474, 0.119, 0.102, 0, P.deep], [0.777, 0.024, 0.017]]);
  canopy(h, 0.171, 0.143, 0.119, 0.514);
  nozzle(h, -0.6, 0, 0, 0.126, 0.137);
  h.pair(s => {
    wing(h, s, [[0.128, -0.417, 0.035, 0, 0.102], [0.263, -0.299, 0.134, 0.028, 0.059],
      [0.42, -0.18, 0.211, 0.054, 0.042, T], [0.48, -0.129, 0.233, 0.058, 0.041], [0.651, 0.005, 0.329, 0.024, 0.028]]);
    const z = 0.66 * s;
    fuselage(h, [[-0.56, 0.093, 0.093, 0, P.deep], [-0.362, 0.112, 0.112, 0, T], [-0.253, 0.109, 0.11],
      [0.146, 0.083, 0.094, 0, P.pearl], [0.329, 0.084, 0.081, 0, T], [0.437, 0.078, 0.073, 0, P.deep], [0.701, 0.021, 0.018]], z);
    nozzle(h, -0.557, 0, z, 0.099, 0.133);
    h.fin([[-0.48, 0.066], [-0.178, 0.075], [-0.395, 0.278], [-0.52, 0.302]], z, 0.037, P.pearl, [s * 0.59, 0, 0]);
    h.fin([[-0.502, 0.209], [-0.34, 0.188], [-0.392, 0.271], [-0.519, 0.302]], s * 0.698, 0.051, T, [s * 0.59, 0, 0]);
    h.box([-0.103, 0.136, s * 0.144], [0.174, 0.053, 0.088], P.slate, { taperTop: 0.817 });
    for (let i = 0; i < 3; i++) h.box([-0.157 + i * 0.051, 0.162, s * 0.144], [0.018, 0.019, 0.06], P.black);
    h.tube([0.131, -0.069, s * 0.415], 0.046, 0.601, 6, P.deep);
    h.tube([0.454, -0.069, s * 0.415], 0.051, 0.132, 6, P.orange, 0.023);
    h.box([0.054, -0.007, s * 0.415], [0.24, 0.141, 0.083], P.grey, { taperBottom: 0.73 });
    h.box([-0.072, 0.09, z], [0.233, 0.054, 0.109], P.deep, { taperTop: 0.82 });
    for (const x of [-0.134, -0.072, -0.01]) h.box([x, 0.118, z], [0.03, 0.017, 0.084], P.grey);
    h.lamp([0.17, 0.092, z], [0.146, 0.012, 0.025], 'amber');
    h.box([0.351, -0.008, s * 0.135], [0.177, 0.056, 0.028], P.slate, { rot: [0, s * 0.136, 0] });
    h.lamp([0.389, -0.01, s * 0.145], [0.117, 0.025, 0.023], 'glow', [0, s * 0.136, 0]);
  });
};

/** 4 · Skylight. A raised radar disc with a lit bearing and a stepped
 * keel. The paired shoulder batteries guard its forward field of view. */
const frigate: Recipe = (h) => {
  fuselage(h, [[-1, 0.289, 0.211, 0, P.deep], [-0.824, 0.331, 0.239, 0, T], [-0.577, 0.34, 0.252],
    [0.09, 0.301, 0.229, 0, P.pearl], [0.621, 0.214, 0.185, 0, P.deep], [0.778, 0.172, 0.141], [1.072, 0.083, 0.037]]);
  h.fin([[-0.78, -0.136], [0.339, -0.137], [-0.28, -0.444], [-0.582, -0.423]], 0, 0.131, P.slate);
  h.fin([[-0.484, -0.39], [-0.158, -0.337], [-0.288, -0.474], [-0.556, -0.463]], 0, 0.152, T);
  const bearing = h.triangles;
  h.lathe([-0.137, 0, 0], [[0.232, 0.211], [0.227, 0.299], [0.132, 0.36], [0.132, 0.422],
    [0.338, 0.457], [0.372, 0.512], [0.355, 0.558], [0.247, 0.604], [0.078, 0.632]], 14, P.white,
    [P.grey, P.deep, G, P.slate, glass, T, P.white, P.pearl]);
  h.cyl([-0.137, 0.639, 0], 0.063, 0.088, 0.028, 8, ink('amber'));
  h.ring(6, a => {
    const rotor = (r: number): V3 => [-0.137 + Math.cos(a) * r, 0.596, Math.sin(a) * r];
    h.box(rotor(0.205), [0.225, 0.052, 0.059], P.slate, { rot: [0, -a, -0.227] });
    h.lamp(rotor(0.269), [0.066, 0.029, 0.037], 'cyan', [0, -a, -0.227]);
  });
  h.bearing(bearing, 'spin', -0.137);
  h.pair(s => {
    h.fin([[-0.942, 0.071], [-0.497, 0.139], [-0.804, 0.496], [-0.979, 0.496]], s * 0.183, 0.059, P.pearl, [s * 0.344, 0, 0]);
    h.box([-0.051, 0.019, s * 0.295], [0.364, 0.149, 0.267], P.deep);
    fuselage(h, [[-0.457, 0.063, 0.036, 0, P.grey], [-0.206, 0.125, 0.124, 0, T], [0.008, 0.128, 0.143],
      [0.415, 0.109, 0.114, 0, P.deep], [0.49, 0.094, 0.112]], s * 0.428);
    for (const y of [-0.047, 0.047]) for (const z of [0.39, 0.466]) h.tube([0.496, y, s * z], 0.031, 0.061, 5, P.orange, 0.018);
    h.lamp([0.186, 0.035, s * 0.547], [0.221, 0.035, 0.022], 'cyan', [0, s * 0.042, 0]);
    h.box([0.176, 0.13, s * 0.431], [0.228, 0.034, 0.137], P.slate, { rot: [0, 0, -0.071] });
    for (let i = 0; i < 3; i++) h.box([0.115 + i * 0.065, 0.151 - 0.005 * i, s * 0.431], [0.027, 0.017, 0.106], P.deep);
    h.lamp([0.102, -0.053, s * 0.296], [0.386, 0.031, 0.022], 'glow', [0, s * 0.11, 0]);
    nozzle(h, -0.993, -0.02, 0.15 * s, 0.124, 0.137);
  });
  fuselage(h, [[0.157, 0.11, 0.018, 0.196], [0.295, 0.171, 0.116, 0.177, glass],
    [0.47, 0.147, 0.086, 0.172], [0.654, 0.065, 0.028, 0.143]], 0, P.white);
  h.lamp([0.403, 0.266, 0], [0.068, 0.018, 0.125], 'glow', [0, 0, -0.16]);
};

/* ── Fleet: air ───────────────────────────────────────────────────────── */

/** 5 · Squall. A compact dogfighter with canted tails, split exhausts
 * and a cranked delta. The clipped fins follow the wing sweep. */
const pursuitFighter: Recipe = (h) => {
  fuselage(h, [[-0.89, 0.186, 0.081], [-0.586, 0.207, 0.138, 0, P.pearl], [-0.096, 0.167, 0.143],
    [0.287, 0.117, 0.119], [0.665, 0.083, 0.076, 0, P.grey], [1.091, 0.007, 0.007, -0.022]]);
  canopy(h, 0.316, 0.101, 0.093, 0.537);
  h.pair(s => {
    const z = s * 0.122;
    wing(h, s, [[0.067, -0.485, 0.59, 0, 0.068], [0.265, -0.511, 0.13, 0, 0.058],
      [0.603, -0.613, -0.248, 0.018, 0.041, T], [0.772, -0.591, -0.441, 0.034, 0.023]]);
    wing(h, s, [[0.14, -0.962, -0.527, 0.016, 0.045], [0.354, -0.98, -0.647, 0.011, 0.039, P.grey],
      [0.491, -0.962, -0.824, 0.014, 0.028]]);
    fuselage(h, [[-0.909, 0.102, 0.102, 0, P.slate], [-0.73, 0.121, 0.113],
      [-0.372, 0.136, 0.127, -0.024, P.grey], [0.177, 0.089, 0.084, -0.049, glass], [0.205, 0.078, 0.065, -0.048]], z);
    h.box([0.202, -0.046, z], [0.053, 0.091, 0.148], P.black, { taperBottom: 0.536 });
    h.fin([[-0.86, 0.03], [-0.397, 0.081], [-0.738, 0.409], [-0.936, 0.421]], s * 0.234, 0.032, T, [s * 0.571, 0, 0]);
    h.fin([[-0.846, 0.042], [-0.448, 0.061], [-0.675, 0.29], [-0.899, 0.31]], s * 0.201, 0.051, P.white, [s * 0.571, 0, 0]);
    h.box([-0.347, -0.047, s * 0.45], [0.155, 0.139, 0.031], P.slate, { taperTop: 1.12 });
    h.tube([-0.3, -0.117, s * 0.45], 0.036, 0.456, 6, P.deep);
    h.tube([-0.02, -0.117, s * 0.45], 0.036, 0.115, 6, P.orange, 0.004);
    h.fin([[-0.451, -0.126], [-0.347, -0.142], [-0.477, -0.205], [-0.544, -0.205]], s * 0.45, 0.018, P.grey);
    h.slab([[-0.546, s * 0.347], [-0.414, s * 0.45], [-0.546, s * 0.553], [-0.562, s * 0.45]], -0.129, -0.111, P.pearl);
    h.box([-0.53, 0.115, s * 0.087], [0.234, 0.047, 0.088], P.deep, { rot: [s * 0.162, 0, 0.059] });
    for (let i = 0; i < 3; i++) h.box([-0.602 + i * 0.072, 0.138 + i * 0.004, s * 0.087],
      [0.034, 0.015, 0.068], P.grey, { rot: [s * 0.162, 0, 0.059] });
    h.tube([-0.499, 0.035, s * 0.771], 0.024, 0.244, 6, P.deep);
    nozzle(h, -0.903, 0, z, 0.098, 0.137);
    h.lamp([-0.373, 0.039, s * 0.772], [0.054, 0.033, 0.034], s > 0 ? 'green' : 'red');
  });
};

/** 6 · Rolling Thunder. A flying wing with a continuous sawtooth trailing
 * edge. Its buried engines breathe through dorsal intakes. */
const stealthBomber: Recipe = (h) => {
  h.pair(s => {
    wing(h, s, [[0.021, -0.526, 0.814, 0.008, 0.117, P.deep], [0.293, -0.328, 0.529, 0.006, 0.113, P.deep],
      [0.52, -0.512, 0.297, 0.021, 0.071, P.slate], [0.747, -0.348, 0.069, 0.026, 0.053, P.slate],
      [0.872, -0.442, -0.071, 0.025, 0.043, T], [1.044, -0.311, -0.25, 0.047, 0.022]]);
    const z = s * 0.24;
    fuselage(h, [[-0.493, 0.102, 0.042, 0.018, P.black], [-0.365, 0.123, 0.069, 0.034, P.grey],
      [0.004, 0.145, 0.108, 0.061, P.slate], [0.263, 0.125, 0.077, 0.073, glass], [0.299, 0.109, 0.059, 0.069]], z, P.slate, 4);
    h.box([-0.485, 0.012, z], [0.04, 0.061, 0.186], P.deep, { taperTop: 0.87 });
    h.lamp([-0.496, 0.012, z], [0.022, 0.024, 0.135], 'cyan');
    h.box([0.289, 0.101, z], [0.048, 0.058, 0.177], P.black, { taperBottom: 0.734, rot: [0, 0, 0.404] });
    h.lamp([0.307, 0.108, z], [0.013, 0.009, 0.109], 'glow');
    h.lamp([-0.277, 0.044, s * 1.04], [0.054, 0.024, 0.025], s > 0 ? 'green' : 'red');
    // Flush paired weapons bays, with hinge rails, arm indicators and a
    // split at the keel. Keep the upper silhouette unbroken by stores.
    h.box([-0.083, -0.039, s * 0.121], [0.673, 0.102, 0.195], P.black, { chamfer: 0.024 });
    h.box([-0.079, -0.092, s * 0.122], [0.586, 0.024, 0.147], P.slate, { chamfer: 0.014, taperBottom: 0.916 });
    h.box([-0.079, -0.105, s * 0.124], [0.329, 0.017, 0.053], P.deep);
    h.lamp([0.137, -0.104, s * 0.123], [0.063, 0.021, 0.021], 'amber');
    for (const x of [-0.291, -0.021, 0.155]) h.box([x, -0.087, s * 0.205], [0.076, 0.024, 0.039], P.grey);
    for (let i = 0; i < 3; i++) h.box([-0.153 + i * 0.061, 0.138 + i * 0.009, z], [0.031, 0.031, 0.151], P.deep, { rot: [0, 0, 0.126] });
  });
  fuselage(h, [[-0.534, 0.031, 0.016], [-0.183, 0.165, 0.166, 0, P.slate, 0.071], [0.202, 0.174, 0.212, 0, P.deep, 0.072],
    [0.439, 0.163, 0.18, 0, glass, 0.06], [0.59, 0.123, 0.119, 0, P.slate, 0.053], [0.881, 0.014, 0.023]], 0, P.deep, 3);
  h.fin([[0.343, 0.098], [0.441, 0.189], [0.595, 0.122], [0.662, 0.046]], 0, 0.016, P.grey);
  h.slab([[-0.467, 0], [-0.088, -0.091], [0.092, 0], [-0.088, 0.091]], 0.091, 0.172, T, { bevel: 0.012, rot: [0, 0, 0.263] });
  h.lamp([0.492, 0.157, 0], [0.022, 0.014, 0.162], 'cyan', [0, 0, -0.404]);
};

/** 7 · Skimmer. A long needle flanked by two ramjets with intake spikes.
 * The nacelles grow out of the wing roots and carry their own stabilisers. */
const interceptor: Recipe = (h) => {
  fuselage(h, [[-0.876, 0.054, 0.061, 0, P.deep], [-0.632, 0.121, 0.091], [0.097, 0.137, 0.139, 0, P.pearl],
    [0.431, 0.114, 0.106], [0.825, 0.065, 0.065, 0, P.slate], [1.267, 0.005, 0.005]]);
  canopy(h, 0.346, 0.095, 0.081, 0.442);
  h.pair(s => {
    wing(h, s, [[0.044, -0.853, 0.957, 0, 0.053], [0.215, -0.738, 0.385, 0.004, 0.059],
      [0.471, -0.69, 0.019, 0.015, 0.061], [0.891, -0.609, -0.266, 0.062, 0.032, T], [1.077, -0.537, -0.391, 0.12, 0.018]]);
    const z = s * 0.46;
    fuselage(h, [[-0.692, 0.112, 0.113, 0, P.deep], [-0.55, 0.138, 0.144, 0, T],
      [-0.416, 0.145, 0.145], [0.136, 0.122, 0.117, 0, P.slate], [0.248, 0.113, 0.113, 0, P.black], [0.268, 0.113, 0.113]], z);
    h.tube([0.264, 0, z], 0.099, 0.025, 10, P.black);
    h.tube([0.315, 0, z], 0.073, 0.119, 10, P.orange, 0.064);
    h.tube([0.474, 0, z], 0.069, 0.234, 10, P.deep, 0.003);
    h.fin([[-0.624, 0.063], [-0.171, 0.072], [-0.604, 0.399], [-0.757, 0.417]], s * 0.402, 0.038, P.slate, [-s * 0.364, 0, 0]);
    h.box([-0.501, -0.064, s * 0.224], [0.317, 0.123, 0.154], P.grey, { chamfer: 0.023 });
    h.box([-0.499, -0.119, s * 0.224], [0.194, 0.029, 0.108], P.deep);
    h.lamp([-0.545, -0.134, s * 0.224], [0.071, 0.015, 0.059], 'glow');
    h.box([-0.149, 0.131, z], [0.377, 0.027, 0.115], P.deep, { rot: [0, 0, -0.049] });
    for (let i = 0; i < 4; i++) h.box([-0.221 + i * 0.066, 0.149 - i * 0.003, z], [0.029, 0.019, 0.091], P.slate);
    h.lamp([-0.313, 0.154, z], [0.088, 0.018, 0.056], 'glow');
    h.tube([-0.064, 0.029, s * 0.586], 0.022, 0.241, 6, P.orange);
    nozzle(h, -0.678, 0, z, 0.118, 0.182);
    h.lamp([-0.476, 0.114, s * 1.076], [0.044, 0.029, 0.024], s > 0 ? 'green' : 'red');
  });
  h.fin([[-0.808, 0.022], [-0.33, 0.044], [-0.652, 0.245], [-0.823, 0.236]], 0, 0.044, T);
  fuselage(h, [[-0.551, 0.031, 0.047, 0.072], [-0.221, 0.072, 0.053, 0.117], [0.148, 0.079, 0.02, 0.122]], 0, P.slate);
};

/* ── Fleet: land ──────────────────────────────────────────────────────── */

/** 8 · Archer. The feet spread wider than the shoulder pivots. The bent knees and
 * offset shin braces leave daylight between each pair of legs in side view. */
const mobileArtillery: Recipe = (h) => {
  h.loft([
    { x: -0.58, w: 0.21, h: 0.12, y: 0.75, p: P.slate },
    { x: -0.4, w: 0.32, h: 0.2, y: 0.74 },
    { x: -0.22, w: 0.36, h: 0.2, y: 0.74, p: T },
    { x: -0.05, w: 0.36, h: 0.2, y: 0.74 },
    { x: 0.32, w: 0.3, h: 0.18, y: 0.74 },
    { x: 0.56, w: 0.17, h: 0.11, y: 0.68 },
  ], 8, P.white, { round: 4, cap: P.deep });
  h.lamp([0.56, 0.7, 0], [0.025, 0.052, 0.24], 'cyan');
  h.pair(s => {
    h.tube([-0.61, 0.749, s * 0.097], 0.079, 0.1, 6, P.grey);
    h.lamp([-0.662, 0.749, s * 0.097], [0.021, 0.068, 0.073], 'amber');
  });
  for (const sx of [-1, 1]) h.pair(s => {
    const hip: V3 = [sx * 0.26, 0.72, s * 0.31];
    const knee: V3 = [sx * 0.56, 0.54, s * 0.55];
    const foot: V3 = [sx * 0.42, 0.09, s * 0.64];
    h.wheel(hip, 0.127, 0.21, 8, P.slate);
    strut(h, knee, hip, 0.17, P.pearl, 0.16);
    h.wheel(knee, 0.123, 0.19, 8, P.deep);
    h.wheel([knee[0], 0.54, s * 0.65], 0.087, 0.04, 8, T);
    h.wheel([knee[0], 0.54, s * 0.67], 0.044, 0.02, 6, P.black);
    strut(h, foot, knee, 0.11, P.grey, 0.116);
    strut(h, [foot[0] - sx * 0.05, 0.11, foot[2]], [sx * 0.4, 0.625, s * 0.45], 0.047, P.deep);
    h.box([0.46 * sx, 0.305, s * 0.64], [0.17, 0.23, 0.134], P.white,
      { rot: [-s * 0.17, 0, -sx * 0.3], taperBottom: 0.62, chamfer: 0.024 });
    h.box([foot[0] + sx * 0.034, 0.064, foot[2]], [0.29, 0.128, 0.21], P.deep, { chamfer: 0.026, taperTop: 0.68 });
    h.box([sx * 0.56, 0.066, foot[2]], [0.086, 0.06, 0.17], P.orange, { rot: [0, 0, -sx * 0.48] });
  });
  // Elevation pivot, breech and long, nested sleeves on one sloping axis.
  h.wheel([-0.06, 0.977, 0], 0.165, 0.38, 10, P.deep);
  h.pair(s => h.wheel([-0.06, 0.977, s * 0.2], 0.107, 0.05, 8, P.orange));
  const bearing = h.triangles;
  const tilt = 0.32;
  const axis = (x: number, y = 0, z = 0): V3 =>
    [x * Math.cos(tilt) - y * Math.sin(tilt), 1.061 + x * Math.sin(tilt) + y * Math.cos(tilt), z];
  h.box(axis(-0.03), [0.65, 0.231, 0.33], P.pearl, { chamfer: 0.04, rot: [0, 0, tilt] });
  h.box(axis(0, 0.115), [0.41, 0.03, 0.17], T, { rot: [0, 0, tilt] });
  const tube = (x: number, r: number, length: number, p: typeof T) =>
    h.cyl(axis(x), r, r, length, 8, p, [0, 0, tilt - Math.PI / 2]);
  tube(0.38, 0.117, 0.215, P.slate);
  tube(0.49, 0.113, 0.055, T);
  tube(0.86, 0.065, 0.73, P.deep);
  tube(0.65, 0.092, 0.28, P.white);
  tube(1.21, 0.104, 0.23, P.orange);
  tube(1.32, 0.088, 0.075, P.grey);
  tube(1.361, 0.06, 0.024, P.black);
  h.pair(s => h.box(axis(1.2, 0, s * 0.096), [0.102, 0.04, 0.01], P.deep, { rot: [0, 0, tilt] }));
  h.bearing(bearing, 'elevate', -0.06, 0.977);
};

/** 9 · Breakaway. Heavy flank plates hang over recessed track rollers.
 * The turret is its own wedge floating on a dark traverse ring. */
const tank: Recipe = (h) => {
  h.loft([
    { x: -0.86, y: 0.25, w: 0.36, h: 0.14 },
    { x: -0.71, y: 0.25, w: 0.44, h: 0.18 },
    { x: 0.4, y: 0.25, w: 0.44, h: 0.18 },
    { x: 0.9, y: 0.25, w: 0.27, h: 0.045 },
  ], 8, P.slate, { round: 5, cap: P.deep });
  h.box([0.645, 0.337, 0], [0.478, 0.095, 0.574], P.white, { rot: [0, 0, -0.265], taperTop: 0.97 });
  h.box([0.641, 0.386, 0], [0.467, 0.017, 0.103], T, { rot: [0, 0, -0.265] });
  h.box([-0.571, 0.56, 0], [0.04, 0.119, 0.384], P.grey);
  h.box([-0.593, 0.56, 0], [0.028, 0.047, 0.308], P.deep);
  h.pair(s => {
    h.fin([[-0.85, 0.24], [-0.63, 0], [0.62, 0], [0.88, 0.26], [0.68, 0.35], [-0.68, 0.35]], s * 0.437, 0.226, P.black);
    for (const x of [-0.54, -0.27, 0, 0.27, 0.54]) {
      h.wheel([x, 0.15, s * 0.537], 0.121, 0.042, 8, P.grey);
      h.wheel([x, 0.15, s * 0.561], 0.064, 0.027, 6, P.slate);
    }
    for (let i = -1; i <= 1; i++) {
      h.box([i * 0.54, 0.329, s * 0.475], [0.527, 0.235, 0.265], i === 0 ? T : P.pearl, { chamfer: 0.045, taperTop: 0.9 });
      h.box([i * 0.54, 0.29, s * 0.608], [0.25, 0.034, 0.024], P.deep);
    }
    h.lamp([0.81, 0.346, s * 0.475], [0.035, 0.059, 0.143], 'glow', [0, 0, 0.1]);
    h.lamp([-0.862, 0.29, s * 0.23], [0.02, 0.057, 0.118], 'red');
  });
  for (let i = 0; i < 4; i++) h.box([-0.744 + i * 0.055, 0.425, 0], [0.031, 0.026, 0.54], P.black);
  const bearing = h.triangles;
  h.cyl([-0.07, 0.444, 0], 0.32, 0.334, 0.077, 12, P.black);
  h.loft([
    { x: -0.56, w: 0.3, h: 0.116, hb: 0.067, y: 0.56 },
    { x: -0.39, w: 0.36, h: 0.18, hb: 0.098, y: 0.56, p: T },
    { x: -0.24, w: 0.37, h: 0.18, hb: 0.098, y: 0.56 },
    { x: 0.12, w: 0.34, h: 0.165, hb: 0.098, y: 0.56 },
    { x: 0.4, w: 0.166, h: 0.072, hb: 0.076, y: 0.56 },
  ], 8, P.white, { round: 4, cap: P.slate });
  h.pair(s => {
    h.fin([[-0.14, 0.52], [0.15, 0.52], [0.11, 0.635], [-0.19, 0.635]], s * 0.345, 0.063, P.grey);
    h.lamp([0.244, 0.591, s * 0.253], [0.108, 0.042, 0.036], 'glow', [0, s * 0.56, 0]);
  });
  h.lathe([-0.134, 0.71, -0.144], [[0.131, 0], [0.131, 0.05], [0.103, 0.08]], 10, P.grey, [P.deep, P.grey]);
  h.box([-0.044, 0.743, 0.147], [0.18, 0.11, 0.14], P.slate, { taperTop: 0.76 });
  h.lamp([0.04, 0.752, 0.147], [0.024, 0.056, 0.103], 'cyan');
  h.tube([0.476, 0.57, 0], 0.127, 0.21, 8, P.deep, 0.108);
  h.tube([0.668, 0.57, 0], 0.085, 0.205, 8, P.pearl);
  h.tube([0.986, 0.57, 0], 0.06, 0.439, 8, P.slate);
  h.tube([1.233, 0.57, 0], 0.075, 0.192, 8, P.orange, 0.099);
  h.tube([1.339, 0.57, 0], 0.063, 0.024, 8, P.black);
  h.bearing(bearing, 'track', -0.07);
};

/** 10 · Longshot. Three independent wheel arches under a stepped frame.
 * The launch rack sits on a pivot and twin rams, with six recessed sockets. */
const samLauncher: Recipe = (h) => {
  // Rim, recess and hub share edges. Each ring winds in local coordinates,
  // so an inward-facing socket wall works just like a tire's sidewall.
  const inset = (point: (t: number, u: number, v: number) => V3, n: number,
    sections: [number, number, Enamel][], end: Enamel) => {
    const axis = (t: number) => new THREE.Vector3(...point(t, 0, 0));
    let last: THREE.Vector3[] = [], prevT = 0, prevR = 0;
    for (const [t, radius, p] of sections) {
      const next = Array.from({ length: n }, (_, i) => {
        const a = (i + 0.5) * Math.PI * 2 / n;
        return new THREE.Vector3(...point(t, radius * Math.cos(a), radius * Math.sin(a)));
      });
      if (!last.length) h.g.poly(next, p.color, 0, axis(t + 1));
      last.forEach((v, i) => {
        const j = (i + 1) % n;
        const radial = v.clone().sub(axis(prevT)).normalize();
        const inside = v.clone().addScaledVector(radial, prevT - t).addScaledVector(axis(1).sub(axis(0)), radius - prevR);
        h.g.poly([v, last[j], next[j], next[i]], p.color, 0, inside, undefined, p.swatch);
      });
      last = next;
      prevT = t;
      prevR = radius;
    }
    h.g.poly(last, end.color, 0, axis(0), undefined, end.swatch);
  };

  h.box([-0.049, 0.295, 0], [1.768, 0.177, 0.63], P.deep);
  h.box([-0.384, 0.388, 0], [1.137, 0.082, 0.703], P.slate, { taperTop: 0.9 });
  h.pair(s => {
    for (const x of [-0.697, -0.222, 0.56]) {
      inset((t, u, v) => [x + u, 0.189 + v, s * t], 8,
        [[0.281, 0.204, P.black], [0.438, 0.204, P.black], [0.471, 0.164, P.deep],
          [0.473, 0.121, P.black], [0.447, 0.081, P.grey], [0.484, 0.054, P.slate]], P.pearl);
      // Fender skins are open underneath to clear the wheel.
      const edge = [[-0.235, 0.303], [-0.138, 0.435], [0.138, 0.435], [0.235, 0.303]];
      const pt = (i: number, z: number, dy = 0) => new THREE.Vector3(x + edge[i][0], edge[i][1] + dy, s * z);
      const inside = new THREE.Vector3(x, 0.19, s * 0.35);
      for (let i = 0; i < 3; i++) {
        const j = i + 1;
        const cap = i === 1 ? P.pearl : P.grey;
        h.g.poly([pt(i, 0.29), pt(i, 0.495), pt(j, 0.495), pt(j, 0.29)], cap.color, 0, inside);
        h.g.poly([pt(i, 0.495), pt(j, 0.495), pt(j, 0.495, -0.048), pt(i, 0.495, -0.048)], cap.trim!, 0, inside);
      }
    }
    h.box([0.172, 0.316, s * 0.38], [0.25, 0.249, 0.162], P.slate, { taperBottom: 0.824 });
    h.box([0.17, 0.295, s * 0.46], [0.181, 0.05, 0.023], T);
    h.lamp([-0.938, 0.354, s * 0.253], [0.026, 0.057, 0.122], 'red');
  });
  // Raked nose and split windscreen with a roof visor.
  h.loft([
    { x: 0.304, y: 0.48, w: 0.31, h: 0.086, hb: 0.096 },
    { x: 0.441, y: 0.475, w: 0.418, h: 0.103, hb: 0.128 },
    { x: 0.757, y: 0.45, w: 0.392, h: 0.106, hb: 0.116 },
    { x: 0.94, y: 0.412, w: 0.312, h: 0.064, hb: 0.079 },
  ], 8, P.white, { round: 4, cap: P.slate });
  h.box([0.562, 0.613, 0], [0.466, 0.207, 0.701], glass, { taperTop: 0.733, taperDepth: true, rot: [0, 0, 0.192] });
  h.box([0.521, 0.716, 0], [0.42, 0.056, 0.638], P.grey, { rot: [0, 0, 0.086], taperTop: 0.84 });
  h.box([0.776, 0.64, 0], [0.051, 0.208, 0.038], P.pearl, { rot: [0, 0, 0.49] });
  h.box([0.914, 0.343, 0], [0.114, 0.099, 0.74], P.deep, { taperBottom: 0.69 });
  h.box([0.942, 0.436, 0], [0.029, 0.082, 0.246], P.black);
  h.pair(s => {
    h.lamp([0.94, 0.431, s * 0.214], [0.034, 0.054, 0.113], 'amber');
    h.box([0.352, 0.58, s * 0.286], [0.078, 0.251, 0.102], T, { rot: [0, 0, -0.075] });
  });

  const tilt = 0.566;
  const pos = (x: number, y: number, z = 0): V3 =>
    [x * Math.cos(tilt) - y * Math.sin(tilt) - 0.43, 0.903 + x * Math.sin(tilt) + y * Math.cos(tilt), z];
  const rot: V3 = [0, 0, tilt];
  h.box(pos(-0.034, 0), [0.986, 0.46, 0.691], P.white, { chamfer: 0.06, rot });
  h.box(pos(-0.459, 0), [0.151, 0.478, 0.707], P.slate, { rot });
  h.box(pos(0.215, 0), [0.124, 0.48, 0.713], T, { rot });
  h.box(pos(-0.079, 0.234), [0.347, 0.024, 0.271], P.slate, { rot });
  h.box(pos(-0.54, 0), [0.025, 0.236, 0.536], P.deep, { rot });
  h.pair(s => {
    const z = s * 0.262;
    const pin: V3 = [-0.536, 0.598, z];
    h.box([-0.536, 0.505, z], [0.377, 0.197, 0.128], P.grey, { taperTop: 0.44 });
    h.wheel(pin, 0.113, 0.157, 6, P.deep);
    h.wheel([-0.536, 0.598, s * 0.351], 0.064, 0.04, 6, T);
    strut(h, [-0.259, 0.416, z], pos(0.18, -0.203, z), 0.072, P.orange);
    strut(h, [-0.259, 0.416, z], [-0.207, 0.641, z], 0.118, P.deep);
    h.box(pos(-0.079, 0, s * 0.344), [0.443, 0.119, 0.028], P.slate, { rot });
  });
  h.box(pos(0.462, 0), [0.027, 0.421, 0.659], P.black, { rot });
  for (const y of [-0.1, 0.1]) for (const z of [-0.211, 0, 0.211]) {
    inset((t, u, v) => pos(t, y + u, z + v), 6,
      [[0.468, 0.104, P.slate], [0.54, 0.104, P.slate], [0.541, 0.08, P.pearl],
        [0.481, 0.063, P.black]], P.orange);
  }
  // Keep the sweeping sensor clear of the cab visor at full traverse.
  h.box([0.13, 0.561, 0.269], [0.098, 0.355, 0.085], P.slate);
  const bearing = h.triangles;
  h.box([0.141, 0.772, 0.269], [0.103, 0.244, 0.299], P.deep, { rot: [0, 0, 0.39] });
  h.box([0.192, 0.791, 0.269], [0.012, 0.164, 0.25], T, { rot: [0, 0, 0.39] });
  h.lamp([0.098, 0.897, 0.269], [0.042, 0.037, 0.042], 'red');
  h.bearing(bearing, 'scan', .13, 0, .269);
};

/* ── Fleet: water ─────────────────────────────────────────────────────── */

/** A flat deck over a colored boot stripe. The cruiser's stem flares outward.
 * The destroyer's low tumblehome sides taper inwards up to the deck. */
function foredeck(h: Hull, flare: number) {
  const plan: [number, number][] = [[-1.18, -0.236], [-0.61, -0.344], [0.47, -0.281], [1.334, 0], [0.47, 0.281], [-0.61, 0.344], [-1.18, 0.236]];
  h.slab(plan.map(([x, z]) => [x * flare, z * flare]), -0.035, 0.077, T, { taperBottom: 0.954 });
  h.slab(plan, 0.069, 0.277, P.pearl, { bevel: 0.029, taperBottom: flare });
  h.slab(plan.map(([x, z]) => [x * 0.94, z * 0.88]), 0.271, 0.294, P.slate);
}

function turret(h: Hull, x: number, y: number, dir: number) {
  h.cyl([x, y + 0.037, 0], 0.121, 0.145, 0.091, 8, P.deep);
  const bearing = h.triangles;
  h.box([x, y + 0.121, 0], [0.235, 0.114, 0.227], P.white, { taperTop: 0.677, taperDepth: true, chamfer: 0.021 });
  h.pair(s => {
    const barrel = (d: number, r: number, p: typeof T) =>
      ({ x: x + dir * d, y: y + 0.11 + d * 0.195, z: s * 0.054, w: r, h: r, p });
    h.loft([barrel(0.08, 0.04, P.deep), barrel(0.342, 0.029, P.orange), barrel(0.409, 0.033, P.orange)], 6, P.deep, { cap: P.black });
  });
  h.bearing(bearing, 'track', x);
}

/** 11 · Hydra. Three hulls, the outer two joined by a swept platform.
 * The short bow battery steps up to keep both pairs of barrels visible. */
const cruiser: Recipe = (h) => {
  water(h, 1.617, 0.927, -0.05);
  foredeck(h, 0.891);
  h.pair(s => {
    const z = s * 0.57;
    h.loft([
      { x: -1.08, y: 0.077, z, w: 0.074, h: 0.093 },
      { x: -0.848, y: 0.09, z, w: 0.13, h: 0.123, p: T },
      { x: -0.672, y: 0.09, z, w: 0.138, h: 0.13 },
      { x: 0.119, y: 0.086, z, w: 0.118, h: 0.12 },
      { x: 0.654, y: 0.08, z, w: 0.013, h: 0.075 },
    ], 8, P.pearl, { round: 3 });
    h.slab([[-0.835, s * 0.56], [-0.726, s * 0.202], [0.235, s * 0.203], [0.024, s * 0.56]], 0.137, 0.263, P.slate, { bevel: 0.026 });
    h.box([-0.32, 0.245, s * 0.572], [0.622, 0.035, 0.051], G);
    h.box([-0.33, 0.28, s * 0.448], [0.555, 0.05, 0.132], P.deep);
    for (const x of [-0.511, -0.333, -0.155])
      h.box([x, 0.303, s * 0.448], [0.125, 0.025, 0.081], P.orange);
  });
  h.box([-0.27, 0.42, 0], [0.707, 0.296, 0.511], P.pearl, { chamfer: 0.042, taperTop: 0.815, taperDepth: true });
  h.pair(s => {
    h.box([-0.325, 0.435, s * 0.233], [0.442, 0.089, 0.02], ink('glass'), { rot: [-s * 0.155, 0, 0] });
    for (const x of [-0.415, -0.235]) h.box([x, 0.433, s * 0.244], [0.026, 0.108, 0.022], P.grey, { rot: [-s * 0.155, 0, 0] });
    h.box([-0.031, 0.403, s * 0.239], [0.06, 0.178, 0.036], T, { rot: [-s * 0.155, 0, 0] });
    h.lamp([-1.085, 0.092, s * 0.57], [0.025, 0.084, 0.094], 'glow');
    h.lamp([-0.234, 0.555, s * 0.23], [0.056, 0.025, 0.033], s === 1 ? 'green' : 'red');
  });
  h.box([-0.27, 0.552, 0], [0.574, 0.1, 0.459], ink('glass'), { taperBottom: 0.946, taperDepth: true });
  h.box([-0.27, 0.622, 0], [0.602, 0.058, 0.467], P.white, { taperTop: 0.921, taperDepth: true });
  h.box([-0.602, 0.421, 0], [0.059, 0.181, 0.221], P.slate, { rot: [0, 0, -0.21] });
  for (const y of [0.392, 0.456]) h.box([-0.634, y, 0], [0.042, 0.031, 0.193], P.grey);
  h.lathe([-0.316, 0.635, 0], [[0.182, 0], [0.13, 0.125], [0.118, 0.184], [0.06, 0.28]], 8, P.pearl, [T, P.deep, P.white]);
  h.cyl([-0.316, 0.975, 0], 0.017, 0.038, 0.204, 6, P.slate);
  h.box([-0.316, 1.011, 0], [0.061, 0.033, 0.333], P.grey);
  h.box([-0.316, 0.923, 0], [0.064, 0.054, 0.437], P.deep);
  h.pair(s => h.gem([-0.316, 0.941, s * 0.203], 0.046, P.white));
  h.lamp([-0.316, 1.08, 0], [0.037, 0.038, 0.037], 'red');
  h.box([0.24, 0.392, 0], [0.379, 0.213, 0.364], P.grey, { taperTop: 0.72, taperDepth: true });
  turret(h, 0.574, 0.29, 1);
  turret(h, 0.231, 0.498, 1);
  turret(h, -0.91, 0.29, -1);
};

/** 12 · Kraken. The reverse bow and a single faceted deckhouse make the
 * profile. Ship identification stripes frame an aft recovery pad. */
const destroyer: Recipe = (h) => {
  water(h, 1.626, 0.688);
  foredeck(h, 1.079);
  h.box([-0.137, 0.44, 0], [1.02, 0.347, 0.517], P.white, { taperTop: 0.662, taperDepth: true, chamfer: 0.039 });
  h.box([-0.137, 0.605, 0], [0.662, 0.065, 0.331], ink('glass'), { taperTop: 0.896, taperDepth: true });
  h.box([-0.137, 0.66, 0], [0.614, 0.056, 0.314], P.pearl, { taperTop: 0.857, taperDepth: true });
  h.box([-0.204, 0.765, 0], [0.306, 0.184, 0.266], T, { taperTop: 0.624, taperDepth: true });
  h.cyl([-0.211, 0.93, 0], 0.045, 0.113, 0.174, 4, P.slate);
  h.cyl([-0.211, 0.897, 0], 0.121, 0.13, 0.059, 4, P.pearl);
  h.box([-0.586, 0.432, 0], [0.096, 0.244, 0.261], P.slate, { rot: [0, 0, -0.45] });
  h.box([-0.635, 0.451, 0], [0.048, 0.134, 0.182], P.deep, { rot: [0, 0, -0.45] });
  h.box([0.318, 0.435, 0], [0.064, 0.181, 0.284], P.grey, { rot: [0, 0, 0.464] });
  h.lamp([0.329, 0.472, 0], [0.028, 0.034, 0.191], 'glow', [0, 0, 0.464]);
  h.lamp([-0.211, 1.025, 0], [0.053, 0.027, 0.053], 'red');
  h.pair(s => {
    const rot: V3 = [-s * 0.254, 0, 0];
    h.box([-0.17, 0.45, s * 0.219], [0.435, 0.144, 0.027], P.slate, { rot, taperTop: 0.782 });
    for (const x of [-0.26, -0.151, -0.042])
      h.box([x, 0.46, s * 0.231], [0.056, 0.093, 0.023], T, { rot });
    h.box([0.049, 0.145, s * 0.318], [0.649, 0.041, 0.026], P.deep, { rot: [0, s * 0.062, 0] });
    h.lamp([0.069, 0.145, s * 0.332], [0.437, 0.021, 0.02], 'glow', [0, s * 0.062, 0]);
    h.box([-0.887, 0.3, s * 0.189], [0.404, 0.022, 0.026], P.white);
    h.box([-0.789, 0.173, s * 0.336], [0.286, 0.112, 0.043], P.slate, { rot: [0, -s * 0.189, 0] });
    h.box([-0.789, 0.181, s * 0.35], [0.226, 0.05, 0.029], T, { rot: [0, -s * 0.189, 0] });
    h.box([0.506, 0.174, s * 0.287], [0.118, 0.163, 0.029], T, { rot: [0, s * 0.224, 0] });
    for (const x of [-0.475, 0.383]) h.lamp([x, 0.306, s * 0.24], [0.106, 0.032, 0.03], 'amber');
    h.lamp([-0.093, 0.608, s * 0.167], [0.057, 0.032, 0.02], s === 1 ? 'green' : 'red');
    h.lamp([-1.174, 0.157, s * 0.141], [0.033, 0.047, 0.122], 'cyan');
  });
  h.torus([-0.878, 0.303, 0], 0.136, 0.016, 12, 3, T);
  for (const z of [-0.049, 0.049]) h.box([-0.878, 0.305, z], [0.114, 0.023, 0.024], P.white);
  h.box([-0.878, 0.305, 0], [0.025, 0.022, 0.081], P.white);
  h.box([-1.188, 0.172, 0], [0.052, 0.103, 0.206], P.slate);
  h.box([-1.218, 0.176, 0], [0.018, 0.042, 0.172], P.deep);
  h.box([0.55, 0.31, 0], [0.372, 0.073, 0.342], P.deep, { chamfer: 0.02 });
  for (const x of [0.44, 0.55, 0.66]) for (const z of [-0.077, 0.077]) {
    h.box([x, 0.353, z], [0.084, 0.022, 0.118], P.grey);
    h.box([x, 0.365, z], [0.056, 0.013, 0.082], P.orange);
  }
  turret(h, 0.874, 0.29, 1);
};

/** 13 · Leviathan. A black pressure hull between two swept fins, a raked
 * sail with dive planes, and two bright pump jets just above the wake. */
const submersible: Recipe = (h) => {
  water(h, 1.493, 0.836);
  h.loft([
    { x: -1.115, w: 0.071, h: 0.063 },
    { x: -0.716, w: 0.278, h: 0.143, hb: 0.12 },
    { x: -0.411, w: 0.323, h: 0.174, hb: 0.165 },
    { x: 0.604, w: 0.307, h: 0.187, hb: 0.18 },
    { x: 0.954, w: 0.248, h: 0.144 },
    { x: 1.129, w: 0.167, h: 0.094, p: P.slate },
    { x: 1.194, w: 0.035, h: 0.038 },
  ], 12, P.deep, { round: 2.2 });
  h.pair(s => {
    h.slab([[-0.76, s * 0.188], [-0.682, s * 0.68], [-0.381, s * 0.633], [0.624, s * 0.235]], 0.011, 0.094, P.slate, { bevel: 0.036 });
    h.stripe(0.094, -0.412, s * 0.579, 0.265, s * 0.316, 0.049);
    h.tube([-0.653, 0.087, s * 0.44], 0.117, 0.587, 8, P.deep, 0.067);
    h.tube([-0.9, 0.087, s * 0.44], 0.122, 0.104, 8, T);
    h.tube([-0.967, 0.087, s * 0.44], 0.139, 0.062, 8, P.grey, 0.129);
    h.tube([-1.002, 0.087, s * 0.44], 0.097, 0.015, 8, P.black);
    h.tube([-1.014, 0.087, s * 0.44], 0.061, 0.015, 8, G);
    h.fin([[-1.015, 0.075], [-0.645, 0.074], [-0.894, 0.253], [-1.0, 0.251]], s * 0.44, 0.048, P.slate);
    h.box([0.677, 0.111, s * 0.217], [0.297, 0.051, 0.068], T, { rot: [-s * 0.356, s * 0.163, -0.074] });
    h.lamp([0.922, 0.102, s * 0.181], [0.151, 0.034, 0.052], 'glow', [0, s * 0.281, -0.173]);
    for (let i = 0; i < 3; i++)
      h.box([-0.489 + i * 0.147, 0.164, s * 0.099], [0.119, 0.044, 0.123], P.grey, { rot: [-s * 0.213, 0, 0], chamfer: 0.014 });
  });
  h.loft([
    { x: -0.119, y: 0.246, w: 0.059, h: 0.088, hb: 0.088 },
    { x: 0.022, y: 0.303, w: 0.122, h: 0.186, hb: 0.182 },
    { x: 0.303, y: 0.303, w: 0.131, h: 0.186, hb: 0.182 },
    { x: 0.45, y: 0.217, w: 0.064, h: 0.094, hb: 0.095 },
  ], 8, P.pearl, { round: 4 });
  h.box([0.154, 0.473, 0], [0.314, 0.063, 0.231], T, { taperTop: 0.887, taperDepth: true });
  h.box([0.138, 0.519, 0], [0.256, 0.054, 0.195], ink('glass'), { taperTop: 0.86 });
  h.box([0.15, 0.551, 0], [0.256, 0.026, 0.193], P.grey);
  h.lathe([0.659, 0.159, 0], [[0.1, 0], [0.1, 0.038], [0.074, 0.048]], 10, P.slate, [P.black, P.grey]);
  h.pair(s => h.box([0.087, 0.375, s * 0.122], [0.185, 0.042, 0.02], P.deep));
  h.slab([[0.057, -0.378], [0.224, -0.31], [0.224, 0.31], [0.057, 0.378]], 0.314, 0.365, P.deep, { bevel: 0.019 });
  for (const x of [0.079, 0.21]) {
    h.cyl([x, 0.611, 0], 0.014, 0.021, x < 0.1 ? 0.235 : 0.152, 6, P.grey);
    h.lamp([x, x < 0.1 ? 0.732 : 0.689, 0], [0.061, 0.039, 0.039], x < 0.1 ? 'orange' : 'glow');
  }
};

/* ── Planet ───────────────────────────────────────────────────────────── */

/** Locate station hardware on radial rails. The optional offset runs along the tangent. */
function radial(a: number, r: number, y: number, offset = 0): V3 {
  return [Math.cos(a) * r - Math.sin(a) * offset, y, Math.sin(a) * r + Math.cos(a) * offset];
}

/** 14 · Ore Extractor "Lasersword". Stay the headframe on three outriggers,
 * leaving a clear bore for the animated stroke and space for the ore skip. */
const extractor: Recipe = (h) => {
  const base = h.plinth(0.9);
  h.lathe([0, base, 0], [[0.44, 0], [0.38, 0.07], [0.31, 0.11], [0.25, 0.115]], 12, P.black, [P.slate, P.deep, P.black]);
  h.cyl([0, 0.397, 0], 0.145, 0.17, 0.03, 10, ink('orange'));
  h.ring(9, a => h.box(radial(a, 0.329, 0.366), [0.115, 0.095, 0.105], P.grey, { rot: [0, -a, 0.36] }));
  h.ring(3, a => {
    const rot: V3 = [0, -a, 0];
    h.box(radial(a, 0.607, 0.403), [0.31, 0.252, 0.285], P.slate, { rot, chamfer: 0.038, taperTop: 0.74 });
    h.lamp(radial(a, 0.746, 0.386), [0.023, 0.054, 0.18], 'amber', [0, -a, 0.15]);
    strut(h, radial(a, 0.63, 0.44), radial(a, 0.158, 1.302), 0.105, P.white, 0.146);
    strut(h, radial(a, 0.69, 0.46), radial(a, 0.355, 1.085), 0.042, T, 0.098);
    strut(h, radial(a, 0.433, 0.36), radial(a, 0.355, 0.926), 0.058, P.orange);
    h.box(radial(a, 0.404, 0.84), [0.164, 0.094, 0.174], P.deep, { rot: [0, -a, 0.5] });
  }, 0.12);

  // Opposing lift pulleys carry the cutting head. The beam lands inside the toothed collar.
  h.box([0, 1.361, 0], [0.48, 0.274, 0.432], P.white, { chamfer: 0.055 });
  h.box([0, 1.308, 0], [0.496, 0.074, 0.44], T);
  for (const x of [-0.09, 0, 0.09]) h.box([x, 1.497, 0], [0.041, 0.022, 0.247], P.slate);
  h.pair(s => {
    const bearing = h.triangles;
    h.wheel([0, 1.412, s * 0.236], 0.179, 0.102, 12, P.orange);
    h.wheel([0, 1.412, s * 0.289], 0.124, 0.032, 10, P.black);
    h.wheel([0, 1.412, s * 0.302], 0.059, 0.047, 6, P.pearl);
    h.ring(6, a => h.box([Math.cos(a) * 0.085, 1.412 + Math.sin(a) * 0.085, s * 0.304],
      [0.089, 0.025, 0.02], P.orange, { rot: [0, 0, a] }));
    h.bearing(bearing, 'reel', 0, 1.412);
    strut(h, [-0.139, 1.43, s * 0.242], [-0.624, 0.523, s * 0.284], 0.026, P.deep);
  });
  h.box([-0.605, 0.424, 0], [0.24, 0.3, 0.627], P.deep, { chamfer: 0.035 });
  h.wheel([-0.607, 0.544, 0], 0.094, 0.607, 8, P.orange);
  h.lathe([0, 1.045, 0], [[0.083, 0], [0.118, 0.075], [0.127, 0.126], [0.191, 0.218]], 8, P.deep, [P.slate, ink('amber'), P.deep]);
  h.cyl([0, 0.709, 0], 0.048, 0.067, 0.716, 8, ink('amber'));
  h.box([0.17, 0.409, 0.53], [0.419, 0.264, 0.286], P.pearl, { chamfer: 0.029, taperBottom: 0.58 });
  h.box([0.17, 0.544, 0.53], [0.342, 0.024, 0.215], P.deep);
  for (const [x, z, size] of [[0.077, 0.514, 0.096], [0.244, 0.52, 0.109], [0.144, 0.579, 0.088]]) h.gem([x, 0.568, z], size, x < 0.2 ? P.gold : P.ore);
};

/** 15 · Ore Refinery "Greybox". A furnace gallery, twin pressure vessels
 * and an offset fractionating stack with a service riser and access decks. */
const refinery: Recipe = (h) => {
  const base = h.plinth(0.954);
  h.box([-0.177, base + 0.26, 0], [0.814, 0.538, 0.798], P.deep, { chamfer: 0.064 });
  h.box([-0.17, 0.845, 0], [0.865, 0.161, 0.87], P.pearl, { chamfer: 0.035 });
  h.box([-0.17, 0.738, 0], [0.834, 0.059, 0.824], T);
  for (const x of [-0.406, -0.177, 0.052]) {
    h.box([x, 0.505, 0.402], [0.193, 0.35, 0.08], P.grey, { taperTop: 0.8 });
    h.lamp([x, 0.548, 0.444], [0.114, 0.144, 0.024], 'amber');
    h.box([x, 0.548, 0.46], [0.124, 0.026, 0.013], P.deep);
    h.box([x, 0.495, -0.427], [0.15, 0.25, 0.077], P.slate);
  }
  for (let i = 0; i < 5; i++) h.box([-0.39 + i * 0.093, 0.949, 0.187], [0.054, 0.067, 0.252], P.slate);
  h.pair(s => {
    const z = s * 0.32;
    h.lathe([0.453, base, z], [
      [0.222, 0], [0.222, 0.105], [0.202, 0.137], [0.202, 0.324], [0.202, 0.411],
      [0.215, 0.439], [0.215, 0.494], [0.174, 0.58], [0.097, 0.641], [0.066, 0.65],
    ], 10, P.white, [P.deep, P.slate, P.pearl, ink('violet'), P.grey, P.deep, P.white, P.white, P.pearl]);
    h.cyl([0.453, 0.96, z], 0.083, 0.083, 0.085, 8, P.slate);
    h.box([0.452, 0.583, 0.521 * s], [0.081, 0.475, 0.031], P.deep);
    h.lamp([0.452, 0.606, 0.54 * s], [0.035, 0.214, 0.023], 'violet');
    h.tube([0.227, 0.525, z], 0.075, 0.22, 8, P.slate);
    h.cyl([0.453, 1.016, z], 0.044, 0.044, 0.108, 6, P.orange);
    h.tube([0.316, 1.054, z], 0.045, 0.311, 6, P.orange);
    h.box([0.453, 1.054, z], [0.106, 0.105, 0.105], P.slate);
  });
  // Valve manifold feeds both tanks through a single capped return pipe.
  h.wheel([0.164, 1.054, 0], 0.061, 0.702, 8, P.slate);
  h.cyl([0.164, 0.986, 0], 0.07, 0.085, 0.167, 8, P.slate);
  h.lathe([-0.4, 0.917, -0.2], [[0.175, 0], [0.13, 0.135], [0.13, 0.238], [0.117, 0.28],
    [0.117, 0.415], [0.107, 0.567], [0.136, 0.602], [0.136, 0.632]], 10, P.white,
    [P.slate, P.pearl, T, P.pearl, P.white, P.slate, P.deep]);
  h.cyl([-0.4, 1.55, -0.2], 0.091, 0.091, 0.012, 10, ink('violet'));
  for (const y of [1.092, 1.342]) h.cyl([-0.4, y, -0.2], 0.184, 0.163, 0.038, 10, P.grey);
  h.cyl([-0.171, 1.152, -0.2], 0.042, 0.042, 0.505, 6, P.orange);
  h.tube([-0.254, 1.391, -0.2], 0.042, 0.212, 6, P.orange);
  h.box([-0.171, 1.391, -0.2], [0.1, 0.103, 0.098], P.slate);
  h.box([-0.588, 0.52, 0.071], [0.035, 0.288, 0.467], P.slate);
  h.lamp([-0.608, 0.562, 0.071], [0.021, 0.054, 0.344], 'amber');
};

/** 16 · Orbital Shield Generator "Shieldwall". Six overlapping sectors,
 * each with its own emitter, on a continuous powered rail. */
const orbitalShield: Recipe = (h) => {
  const y = 0.735;
  const bearing = h.triangles;
  h.torus([0, y, 0], 0.739, 0.049, 24, 4, P.deep);
  h.torus([0, y - 0.055, 0], 0.806, 0.032, 24, 3, G);
  h.ring(6, (a, i) => {
    const wedge = [[0.62, -0.4], [0.85, -0.5], [0.91, -0.32], [0.91, 0.32], [0.85, 0.5], [0.62, 0.4]]
      .map(([r, d]): [number, number] => [Math.cos(a + d) * r, Math.sin(a + d) * r]);
    h.slab(wedge, y - 0.062, y + 0.075, i % 2 ? P.pearl : P.white, { bevel: 0.025 });
    h.box(radial(a, 0.788, y), [0.292, 0.218, 0.128], T, { rot: [0, -a, 0] });
    h.pair(s => {
      h.box(radial(a, 0.765, y + 0.079, s * 0.146), [0.153, 0.022, 0.047], P.slate, { rot: [0, -a, 0] });
      h.box(radial(a, 0.445, y + 0.051, s * 0.031), [0.36, 0.018, 0.022], P.grey, { rot: [0, -a, 0] });
    });
    h.lamp(radial(a, 0.82, y + 0.113), [0.128, 0.022, 0.061], 'glow', [0, -a, 0]);
    h.box(radial(a, 0.432, y), [0.497, 0.092, 0.09], P.slate, { rot: [0, -a, 0] });
    if (i % 2) {
      h.box(radial(a, 0.251, y), [0.154, 0.489, 0.164], P.pearl, { rot: [0, -a, 0], chamfer: 0.03 });
      h.box(radial(a, 0.327, y), [0.026, 0.312, 0.097], T, { rot: [0, -a, 0] });
    }
  }, 0.2);
  h.bearing(bearing, 'orbit');
  h.gem([0, y, 0], 0.235, G);
  h.pair(s => {
    h.cyl([0, y + s * 0.24, 0], 0.254, 0.254, 0.103, 8, P.deep);
    h.cyl([0, y + s * 0.31, 0], 0.196, 0.196, 0.046, 8, P.gold);
    h.cyl([0, y + s * 0.47, 0], s > 0 ? 0.045 : 0.16, s > 0 ? 0.16 : 0.045, 0.29, 8, P.white);
    h.gem([0, y + s * 0.624, 0], 0.059, G);
  });
};

/** 17 · Jamming Satellite "Observer". A concave dish on a gimbal with
 * three feed supports and a separate downward-facing emitter cluster. */
const jammingSat: Recipe = (h) => {
  const y = 0.606;
  h.box([0, y, 0], [0.521, 0.464, 0.482], P.white, { chamfer: 0.065 });
  h.box([0, y + 0.03, 0], [0.53, 0.081, 0.494], T);
  h.box([0, y - 0.091, 0.244], [0.325, 0.11, 0.062], P.deep);
  for (const x of [-0.089, 0, 0.089]) h.lamp([x, y - 0.091, 0.276], [0.052, 0.046, 0.013]);
  h.pair(s => {
    h.tube([s * 0.368, y, 0], 0.072, 0.277, 8, P.slate);
    h.tube([s * 0.365, y, 0], 0.09, 0.066, 8, P.gold);
    // A pitched spar keeps the photovoltaic cells legible from the board.
    const point = (x: number, b: number, z: number): V3 => [s * x, y + b * 0.819 - z * 0.574, b * 0.574 + z * 0.819];
    const rot: V3 = [0.611, 0, 0];
    h.box(point(0.878, 0, 0), [0.837, 0.046, 0.653], P.grey, { rot });
    for (const x of [0.62, 0.879, 1.138]) {
      for (const z of [-0.153, 0.153]) h.box(point(x, 0, z), [0.231, 0.072, 0.278], paint('#203D80'), { rot });
      h.box(point(x, 0.038, 0), [0.017, 0.009, 0.596], paint('#769FDB'), { rot });
    }
    for (const x of [0.484, 1.277]) h.box(point(x, 0, 0), [0.058, 0.086, 0.681], P.gold, { rot });
  });

  h.cyl([0, 0.866, 0], 0.061, 0.144, 0.094, 8, P.slate);
  const bearing = h.triangles;
  const tilt = 0.557;
  const rot: V3 = [tilt, 0, 0];
  const local = (angle: number, r: number, height: number): V3 => {
    const z = Math.sin(angle) * r;
    return [Math.cos(angle) * r, 0.922 + Math.cos(tilt) * height - Math.sin(tilt) * z, Math.sin(tilt) * height + Math.cos(tilt) * z];
  };
  const pt = (angle: number, r: number, height: number) => new THREE.Vector3(...local(angle, r, height));
  const axis = pt(0, 0, -0.45), upper = pt(0, 0, 0.6);
  h.cyl(local(0, 0, 0.039), 0.087, 0.087, 0.031, 12, P.grey, rot);
  h.cyl(local(0, 0, -0.039), 0.089, 0.071, 0.081, 10, P.gold, rot);
  h.ring(16, a => {
    const b = a + Math.PI / 8;
    const rim = [pt(a, 0.398, 0.16), pt(b, 0.398, 0.16)];
    h.g.poly([pt(0, 0, 0.031), ...rim], P.white.color, 0, axis);
    h.g.poly([pt(0, 0, -0.039), ...rim], P.slate.color, 0, upper);
  });
  h.torus(local(0, 0, 0.16), 0.397, 0.017, 16, 4, P.pearl, rot);
  h.ring(3, a => {
    strut(h, local(a, 0.324, 0.128), local(0, 0, 0.419), 0.023, P.slate);
    strut(h, local(a, 0.072, -0.048), local(a, 0.384, 0.136), 0.034, P.grey);
    strut(h, radial(a, 0.308, 0.153), radial(a, 0.122, 0.398), 0.062, P.slate);
    h.gem(radial(a, 0.324, 0.133), 0.066, ink('violet'));
  }, Math.PI / 6);
  h.cyl(local(0, 0, 0.402), 0.041, 0.062, 0.105, 8, P.gold, rot);
  h.gem(local(0, 0, 0.458), 0.052, ink('magenta'));
  h.bearing(bearing, 'scan');
  h.cyl([0, 0.349, 0], 0.214, 0.136, 0.106, 8, P.deep);
};

/** 18 · Ore Bunker "Hardshell". Blast ribs and a double seal protect
 * the two approaches to the ore vault, its crown hatch and its freight ramp. */
const oreBunker: Recipe = (h) => {
  const top = h.plinth(0.973, 0.18);
  h.lathe([0, top, 0], [[0.785, 0], [0.774, 0.135], [0.724, 0.204], [0.699, 0.267], [0.477, 0.456],
    [0.445, 0.492], [0.318, 0.544]], 16, P.white, [P.slate, P.grey, T, P.pearl, P.deep, P.white]);
  h.ring(8, a => {
    if (Math.abs(a - Math.PI / 2) < 0.01) return;
    h.box(radial(a, 0.731, 0.376), [0.154, 0.29, 0.135], P.deep, { rot: [0, -a, 0.33] });
    h.box(radial(a, 0.557, 0.645), [0.52, 0.105, 0.122], P.white, { rot: [0, -a, -0.684] });
    h.box(radial(a, 0.663, 0.619), [0.116, 0.039, 0.128], P.slate, { rot: [0, -a, -0.684] });
    h.lamp(radial(a, 0.786, 0.438), [0.037, 0.057, 0.08], 'amber', [0, -a, 0.33]);
  });
  h.lathe([0, 0.77, 0], [[0.311, 0], [0.29, 0.042], [0.274, 0.07], [0.257, 0.078]], 12, P.grey, [P.deep, T, P.slate]);
  h.cyl([0, 0.856, 0], 0.202, 0.207, 0.023, 8, P.white);
  h.ring(3, a => h.box(radial(a, 0.112, 0.872), [0.173, 0.021, 0.043], P.deep, { rot: [0, -a, 0] }));
  h.cyl([0, 0.89, 0], 0.055, 0.06, 0.044, 6, ink('red'));

  h.box([0, 0.445, 0.69], [0.614, 0.45, 0.44], P.slate, { taperTop: 0.764, chamfer: 0.056 });
  h.box([0, 0.421, 0.906], [0.416, 0.345, 0.065], P.black, { taperTop: 0.816 });
  h.lamp([0, 0.615, 0.902], [0.252, 0.031, 0.036], 'amber');
  h.pair(s => {
    h.box([s * 0.094, 0.412, 0.948], [0.159, 0.278, 0.031], P.grey, { taperTop: 0.77 });
    h.lamp([s * 0.028, 0.412, 0.966], [0.024, 0.207, 0.011], 'amber');
    h.box([s * 0.226, 0.158, 1.003], [0.067, 0.092, 0.438], P.orange, { rot: [0.536, 0, 0] });
  });
  h.box([0, 0.125, 1.003], [0.48, 0.059, 0.454], P.slate, { rot: [0.536, 0, 0] });
  for (const d of [-0.094, 0, 0.094, 0.188]) {
    h.box([0, 0.152 - d * 0.511, 1.019 + d * 0.86], [0.393, 0.022, 0.043], P.deep, { rot: [0.536, 0, 0] });
  }
  for (const x of [-0.106, 0, 0.106]) h.box([x, 0.669, 0.73], [0.052, 0.022, 0.144], P.deep);
};

/** 19 · Planetary Defense Cannon "Lookout". The twin barrels pivot on
 * outboard trunnions with a separate sight in the gap between them. */
const pdc: Recipe = (h) => {
  const top = h.plinth(0.874);
  h.lathe([0, top, 0], [[0.634, 0], [0.525, 0.156], [0.52, 0.216], [0.481, 0.32], [0.398, 0.343], [0.398, 0.428]],
    12, P.white, [P.slate, T, P.pearl, P.slate, P.deep]);
  h.ring(8, a => {
    h.box(radial(a, 0.589, 0.372), [0.151, 0.224, 0.125], P.grey, { rot: [0, -a, 0.51] });
    h.lamp(radial(a, 0.655, 0.409), [0.032, 0.051, 0.086], 'amber', [0, -a, 0.51]);
  });
  let bearing = h.triangles;
  h.box([-0.101, 0.835, 0], [0.71, 0.355, 0.743], P.deep, { chamfer: 0.053 });
  h.box([-0.182, 0.982, 0], [0.548, 0.242, 0.774], P.white, { taperTop: 0.614, chamfer: 0.047 });
  h.box([0.156, 0.943, 0], [0.311, 0.213, 0.213], P.white, { chamfer: 0.033 });
  h.box([0.32, 0.942, 0], [0.044, 0.13, 0.18], P.black);
  h.lamp([0.345, 0.957, 0], [0.021, 0.044, 0.121]);
  const tilt = 0.487, rot: V3 = [0, 0, tilt - Math.PI / 2];
  h.pair(s => {
    h.wheel([-0.026, 0.881, s * 0.387], 0.191, 0.083, 10, P.slate);
    h.wheel([-0.026, 0.881, s * 0.432], 0.143, 0.049, 10, T);
    h.wheel([-0.026, 0.881, s * 0.459], 0.078, 0.036, 8, P.deep);
    h.wheel([-0.026, 0.881, s * 0.479], 0.049, 0.018, 6, P.grey);
    for (const x of [-0.294, -0.225, -0.156]) h.box([x, 1.104, s * 0.188], [0.036, 0.021, 0.243], P.slate);
    h.bearing(bearing, 'track');
    const barrel = h.triangles;
    const p = (r: number): V3 => [Math.cos(tilt) * r, 0.894 + Math.sin(tilt) * r, s * 0.239];
    h.cyl(p(0.287), 0.115, 0.145, 0.354, 8, P.pearl, rot);
    h.cyl(p(0.445), 0.123, 0.123, 0.084, 8, T, rot);
    h.cyl(p(0.797), 0.061, 0.089, 0.68, 8, P.slate, rot);
    h.cyl(p(0.591), 0.093, 0.093, 0.056, 8, P.deep, rot);
    h.cyl(p(1.057), 0.112, 0.079, 0.122, 8, P.black, rot);
    h.cyl(p(1.185), 0.084, 0.111, 0.154, 8, P.orange, rot);
    h.cyl(p(1.264), 0.059, 0.059, 0.024, 8, P.black, rot);
    // The barrels turn with the turret and can also rise about this axle.
    h.bearing(barrel, 'track', 0, 0.894);
    bearing = h.triangles;
  });
  h.cyl([-0.27, 1.239, 0], 0.014, 0.022, 0.35, 6, P.slate);
  h.lamp([-0.27, 1.42, 0], [0.052, 0.048, 0.052], 'red');
  for (const z of [-0.202, -0.067, 0.067, 0.202]) h.box([-0.458, 0.811, z], [0.039, 0.151, 0.076], P.slate);
  h.box([-0.27, 1.281, 0], [0.035, 0.04, 0.273], P.grey);
  h.bearing(bearing, 'track');
};

/** 20 · Field Generator "Magenta". An armoured induction cage leaves
 * the levitating crystal visible through three tall inspection bays. */
const fieldGenerator: Recipe = (h) => {
  const top = h.plinth(0.85), cy = top + 0.62;
  h.lathe([0, top, 0], [[0.632, 0], [0.588, 0.093], [0.522, 0.136], [0.522, 0.189],
    [0.431, 0.224], [0.317, 0.235]], 12, P.slate, [P.pearl, P.white, T, P.slate, P.deep]);
  h.cyl([0, 0.531, 0], 0.244, 0.273, 0.047, 10, ink('violet'));
  h.ring(3, a => {
    const rot: V3 = [0, -a, 0];
    h.box(radial(a, 0.48, cy), [0.178, 0.92, 0.219], P.deep, { chamfer: 0.029, rot });
    h.box(radial(a, 0.576, cy), [0.082, 0.653, 0.179], P.white, { chamfer: 0.024, rot });
    h.box(radial(a, 0.62, cy), [0.026, 0.391, 0.103], T, { rot });
    h.lamp(radial(a, 0.392, cy), [0.041, 0.642, 0.094], 'violet', rot);
    h.pair(s => {
      h.box(radial(a, 0.529, cy + s * 0.346), [0.274, 0.145, 0.265], P.pearl, { rot: [0, -a, 0.312 * s] });
      h.box(radial(a, 0.48, cy + s * 0.214), [0.211, 0.043, 0.234], P.gold, { rot });
    });
  }, 0.102);
  const bearing = h.triangles;
  h.lathe([0, cy, 0], [[0, -0.301], [0.184, -0.077], [0.205, -0.025], [0.202, 0.043], [0, 0.317]],
    6, ink('magenta'), [ink('violet'), ink('magenta'), ink('white'), ink('magenta')]);
  h.torus([0, cy, 0], 0.296, 0.018, 18, 4, ink('magenta'), [0.338, 0, 0.289]);
  h.bearing(bearing, 'spin');
  h.lathe([0, 1.262, 0], [[0.249, 0], [0.292, 0.067], [0.513, 0.11], [0.572, 0.177], [0.5, 0.237],
    [0.332, 0.294], [0.266, 0.312]], 12, P.white, [ink('violet'), P.deep, T, P.slate, P.white, P.pearl]);
  h.cyl([0, 1.58, 0], 0.212, 0.233, 0.043, 10, P.deep);
  h.cyl([0, 1.614, 0], 0.128, 0.146, 0.032, 10, ink('magenta'));
  h.ring(6, a => {
    h.box(radial(a, 0.395, 1.546), [0.137, 0.026, 0.094], P.slate, { rot: [0, -a, -0.32] });
    h.box(radial(a, 0.621, 0.383), [0.133, 0.103, 0.094], P.deep, { rot: [0, -a, 0.41] });
  });
};

/** 21 · Continental Power Plant "Homestead". Twin cooling towers sit
 * behind the turbine hall. The flared lips surround recessed hot vents. */
const powerPlant: Recipe = (h) => {
  const base = h.plinth(1.018);
  for (const [x, z, k] of [[-0.42, -0.28, 1], [0.05, -0.48, 0.863]]) {
    h.lathe([x, base, z], [[0.269, 0], [0.253, 0.123], [0.271, 0.157], [0.249, 0.253], [0.2, 0.494],
      [0.183, 0.681], [0.201, 0.801], [0.233, 0.847], [0.233, 0.901]].map(([r, y]) => [r * k, y * k]),
      12, P.white, [P.deep, P.slate, T, P.pearl, P.white, P.white, P.orange, P.deep]);
    h.torus([x, base + 0.913 * k, z], 0.212 * k, 0.03 * k, 12, 4, P.grey);
    h.cyl([x, base + 0.905 * k, z], 0.151 * k, 0.156 * k, 0.019, 12, ink('violet'));
  }
  h.lathe([0.339, base, 0.213], [[0.396, 0], [0.389, 0.106], [0.389, 0.158],
    [0.363, 0.249], [0.296, 0.334], [0.207, 0.395], [0.125, 0.419]], 12, P.white,
    [P.slate, ink('violet'), P.pearl, P.white, P.white, P.slate]);
  h.cyl([0.339, 0.714, 0.213], 0.112, 0.14, 0.052, 8, T);
  h.cyl([0.339, 0.752, 0.213], 0.065, 0.078, 0.03, 8, P.deep);
  h.box([-0.298, 0.427, 0.294], [0.579, 0.303, 0.347], P.slate, { chamfer: 0.032 });
  h.box([-0.298, 0.596, 0.294], [0.608, 0.07, 0.381], P.pearl);
  for (const x of [-0.499, -0.367, -0.235, -0.103]) {
    h.lamp([x, 0.487, 0.471], [0.09, 0.073, 0.021], 'amber');
    h.box([x, 0.647, 0.294], [0.082, 0.052, 0.24], P.deep);
  }
  // A return main follows the front of the turbine hall, with saddles at
  // both bends so the pipe has a physical connection to the intake.
  h.tube([-0.127, 0.373, 0.577], 0.046, 0.599, 8, P.orange);
  for (const x of [-0.411, 0.154]) {
    h.wheel([x, 0.373, 0.481], 0.042, 0.201, 8, P.orange);
    h.box([x, 0.355, 0.578], [0.107, 0.164, 0.112], P.grey);
  }
  h.tube([-0.06, 0.394, 0.026], 0.049, 0.492, 6, P.orange);
  h.wheel([0.193, 0.391, -0.186], 0.079, 0.356, 8, P.slate);
  h.wheel([-0.394, 0.387, -0.011], 0.066, 0.352, 8, P.slate);
};

/** 22 · World Engine "Constellation". Three articulated vanes suspend
 * a miniature star in a pair of inclined orbital tracks. */
const worldEngine: Recipe = (h) => {
  const top = h.plinth(1.048, 0.24), cy = top + 1;
  h.lathe([0, top, 0], [[0.827, 0], [0.776, 0.097], [0.704, 0.141], [0.622, 0.17], [0.452, 0.181]],
    12, P.pearl, [P.slate, P.white, T, P.deep]);
  h.cyl([0, 0.489, 0], 0.341, 0.387, 0.046, 12, ink('violet'));
  h.cyl([0, 0.517, 0], 0.258, 0.269, 0.049, 10, P.slate);
  h.cyl([0, 0.579, 0], 0.134, 0.18, 0.097, 8, ink('magenta'));
  h.ring(3, a => {
    const rot: V3 = [0, -a, 0];
    h.box(radial(a, 0.699, 0.55), [0.294, 0.349, 0.324], P.slate, { rot, taperTop: 0.577 });
    h.lamp(radial(a, 0.822, 0.514), [0.035, 0.117, 0.087], 'violet', [0, -a, 0.183]);
    h.box(radial(a, 0.709, 0.808), [0.166, 0.659, 0.247], P.white, { rot: [0, -a, -0.133] });
    h.box(radial(a, 0.795, 0.822), [0.043, 0.541, 0.123], T, { rot: [0, -a, -0.133] });
    h.box(radial(a, 0.746, 1.104), [0.22, 0.21, 0.257], P.deep, { chamfer: 0.04, rot });
    h.box(radial(a, 0.863, 1.101), [0.04, 0.125, 0.151], P.gold, { rot });
    h.box(radial(a, 0.609, 1.458), [0.155, 0.805, 0.218], P.white, { rot: [0, -a, 0.421], taperTop: 0.49 });
    h.box(radial(a, 0.529, 1.511), [0.053, 0.601, 0.157], T, { rot: [0, -a, 0.421] });
    h.box(radial(a, 0.546, 1.742), [0.144, 0.079, 0.231], P.gold, { rot: [0, -a, 0.421] });
    h.box(radial(a, 0.689, 1.438), [0.032, 0.399, 0.123], P.grey, { rot: [0, -a, 0.373] });
    h.gem(radial(a, 0.435, 1.839), 0.058, ink('cyan'));
  }, 0.124);
  const bearing = h.triangles;
  h.gem([0, cy, 0], 0.308, ink('violet'));
  h.torus([0, cy, 0], 0.342, 0.029, 18, 3, ink('magenta'), [0, 0, 0.197]);
  h.bearing(bearing, 'spin');
  const goldRing = h.triangles;
  h.torus([0, cy, 0], 0.571, 0.029, 24, 4, P.gold, [0.372, 0, 0.263]);
  h.bearing(goldRing, 'counter');
  const halo = h.triangles;
  h.torus([0, cy, 0], 0.478, 0.018, 22, 3, ink('cyan'), [-0.512, 0, -0.326]);
  h.bearing(halo, 'orbit');
  h.ring(3, a => h.gem(radial(a, 0.831, cy + Math.sin(a) * 0.27), 0.064, ink('violet')), 1.318);
};

export const RECIPES: Record<number, Recipe> = {
  1: commandShip, 2: battleship, 3: starfighter, 4: frigate,
  5: pursuitFighter, 6: stealthBomber, 7: interceptor,
  8: mobileArtillery, 9: tank, 10: samLauncher,
  11: cruiser, 12: destroyer, 13: submersible,
  14: extractor, 15: refinery, 16: orbitalShield, 17: jammingSat, 18: oreBunker, 19: pdc, 20: fieldGenerator, 21: powerPlant, 22: worldEngine,
};

/** Each struct's footprint on the boards and in the UI, in the old 128 px art's pixels (width,
 * height as drawn). The new hulls fill the same footprint, so the boards' pads, pick boxes, muzzle
 * points and spacing, and the UI's thumbnail crops, all stay as they were laid out. */
export const FOOTPRINT: Record<number, [number, number]> = {
  1: [59, 52], 2: [62, 48], 3: [42, 64], 4: [64, 51], 5: [63, 49], 6: [53, 64], 7: [62, 58], 8: [51, 64], 9: [62, 50],
  10: [63, 64], 11: [76, 48], 12: [87, 45], 13: [76, 37], 14: [72, 64], 15: [64, 64], 16: [64, 63], 17: [59, 64],
  18: [64, 61], 19: [57, 62], 20: [46, 64], 21: [70, 66], 22: [70, 72],
};

const geoCache = new Map<string, THREE.BufferGeometry | ReturnType<Hull['build']>>();
/** A hull can leave the last visible rack while its shared buffers still
 * have listeners for the old renderer. Leave unfinished recipes alone. */
export function releaseHullUploads() {
  releaseHullPaint();
  // Scenery belongs to the separate portrait renderer.
  for (const [key,body] of geoCache) if (!key.endsWith('s') && !('next' in body)) body.dispose();
}

/** Shared geometry, or null for an unknown type. A visible hull finishes
 * any pending work immediately. The cache owns the finished mesh. */
export function hullGeometry(typeId: number, scenery = true) {
  return buildHull(typeId, scenery, false);
}

/** One step toward a board model (no scenery). Drop the type from the
 * queue when it's ready or has no recipe. No GPU resources are allocated. */
export function prepareHull(typeId: number) {
  return !RECIPES[typeId] || !!buildHull(typeId, false, true);
}

function buildHull(typeId: number, scenery: boolean, prepare: boolean): THREE.BufferGeometry | null {
  const r = RECIPES[typeId];
  if (!r) return null;
  const key = typeId + (scenery ? 's' : '');
  let g = geoCache.get(key);
  if (!g) {
    const h = new Hull(scenery);
    r(h);
    g = h.build();
    geoCache.set(key, g);
    if (prepare) return null;
  }
  if ('next' in g) {
    let step = g.next();
    if (prepare && !step.done) return null;
    while (!step.done) step = g.next();
    g = step.value;
    geoCache.set(key, g);
  }
  return g;
}

export type { Section };
