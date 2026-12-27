/* Assembling a droid from its spec: each PFP family has a recipe of kit parts, each part rides a
 * bone, and the whole thing is one rigidly skinned mesh. The geometry is pure (no DOM, no images):
 * skin.ts bakes the enamel and instrument atlas in the browser and defaultSkin() supplies
 * the palette for untextured previews and geometry tests. */
import * as THREE from 'three';
import { GeoBuilder, type V3 } from './kit';
import { Armour, type Rect, type UV } from './armor';
import { type DroidSpec, type Gait } from '../../data/droidParts';

export const BONES = ['root', 'torso', 'head', 'armL', 'foreL', 'armR', 'foreR', 'thighL', 'shinL', 'thighR', 'shinR'] as const;
export type BoneName = (typeof BONES)[number];
const B = Object.fromEntries(BONES.map((b, i) => [b, i])) as Record<BoneName, number>;

export interface Palette {
  main: THREE.Color;
  second: THREE.Color;
}
export interface DroidSkin {
  head: Palette;
  body: Palette;
  arms: Palette;
  neck: Palette;
  /** Atlas UVs: the white texel and the lit swatches. */
  white: [number, number];
  swatch: { aura: [number, number]; glow: [number, number]; core: [number, number]; thrust: [number, number] };
  /** Instruments are painted separately from the portrait sprite. */
  decal: { head?: Rect; body?: Rect; padL?: Rect; padR?: Rect; lens?: Rect; badge?: Rect };
}

const col = (hex: string) => new THREE.Color(hex);
// Main and secondary enamels, sampled by hand in PFP index order. The
// secondary is a second *material*, skipping shadows of the main colour.
const paints: Record<string, string> = {
  S: '#d7e4f3', D: '#576d8b', B: '#2979fe', O: '#ff9020', G: '#e6c68d',
  T: '#8fabc9', R: '#ff6316',
};
const pairs = {
  head: ('SD SG SG SO BD SD SO BO OG ' +
    'SD GD SO SD SD SD SD SD SD BO SO SG OB GS OS BO OS SO SD SG SD SD ' +
    'BD OS BO OS OB OS BO SD SO GO BO GD SO GO SD GD GD ' +
    'SD GD GD OD SD SD OD OD SD GD OS OS SD SO SD ' +
    'SO SO SO SD SG SO SO SG SO OB BO BG SD SG ' +
    'SO SG SD SG SD BO SO SO SD SD').split(' '),
  body: ('OS SD SG SD SG OS GD SO SG SD TO SD ' +
    'GS SD GD SO GD SD OD TD GS GD SO ST ' +
    'OB OS SD SG OB RS TD TG SG OD SD OD SG GD SD ' +
    'OG GO SG BO OG TG GO BO OS GS SD SD GS OS SD SO RS GD').split(' '),
  arms: 'SD GD OS OD GD SD OS OB GS OS OB OB GS OS OB GS OS OD OB GD SD OB OS GD GD SD OD OD GD SD OD GD OD SD'.split(' '),
  neck: 'BD SD SG GO SO DS DO DB GD DD'.split(' '),
};

export function defaultSkin(spec?: DroidSpec): DroidSkin {
  const pal = (part: keyof typeof pairs): Palette => {
    const [main, second] = pairs[part][(spec?.attrs[part] ?? 1) - 1];
    return { main: col(paints[main]), second: col(paints[second]) };
  };
  return {
    head: pal('head'), body: pal('body'), arms: pal('arms'), neck: pal('neck'),
    white: [0.5, 0.5],
    swatch: { aura: [0.5, 0.5], glow: [0.5, 0.5], core: [0.5, 0.5], thrust: [0.5, 0.5] },
    decal: {},
  };
}

/** Rest positions of the bones (relative to their parents), per gait. */
export interface Frame {
  hipY: number; // root height above the floor
  legs: { thigh: number; shin: number; foot: V3; width: number; spread: number } | null;
  bones: Record<BoneName, V3>;
  parent: Record<BoneName, BoneName | null>;
  height: number;
}

export function frameFor(gait: Gait): Frame {
  const leg =
    gait === 'heavy'
      ? { thigh: 0.24, shin: 0.29, foot: [0.28, 0.14, 0.39] as V3, width: 0.24, spread: 0.166 }
      : gait === 'long'
      ? { thigh: 0.305, shin: 0.36, foot: [0.21, 0.115, 0.33] as V3, width: 0.17, spread: 0.133 }
      : gait === 'reverse'
      ? { thigh: 0.275, shin: 0.34, foot: [0.22, 0.12, 0.32] as V3, width: 0.185, spread: 0.145 }
      : gait === 'legs'
      ? { thigh: 0.26, shin: 0.3, foot: [0.24, 0.125, 0.355] as V3, width: 0.2, spread: 0.145 }
      : null;
  const hipY = leg ? leg.foot[1] + leg.shin + leg.thigh : 0.67;
  const torsoH = 0.48;
  return {
    hipY,
    legs: leg,
    height: hipY + 0.06 + torsoH + 0.045 + 0.394,
    parent: {
      root: null,
      torso: 'root',
      head: 'torso',
      armL: 'torso',
      foreL: 'armL',
      armR: 'torso',
      foreR: 'armR',
      thighL: 'root',
      shinL: 'thighL',
      thighR: 'root',
      shinR: 'thighR',
    },
    bones: {
      root: [0, hipY, 0],
      torso: [0, 0.06, 0],
      head: [0, torsoH + 0.045, 0.026],
      armL: [0.355, torsoH - 0.145, 0],
      foreL: [0, -0.255, 0],
      armR: [-0.355, torsoH - 0.145, 0],
      foreR: [0, -0.255, 0],
      thighL: [leg?.spread ?? 0.1, 0, 0],
      shinL: [0, -(leg?.thigh ?? 0.3), 0],
      thighR: [-(leg?.spread ?? 0.1), 0, 0],
      shinR: [0, -(leg?.thigh ?? 0.3), 0],
    },
  };
}

/** Bone origins in model space (the bind pose). */
function origins(f: Frame): Record<BoneName, THREE.Vector3> {
  const out = {} as Record<BoneName, THREE.Vector3>;
  for (const b of BONES) {
    const p = f.parent[b];
    out[b] = new THREE.Vector3(...f.bones[b]).add(p ? out[p] : new THREE.Vector3());
  }
  return out;
}

const ink = col('#101a2d'),
  joint = col('#243349'),
  steel = col('#607692');
const rim = col('#a0b7ce'),
  gold = col('#ff971c');
const sides = [-1, 1];
const shade = (p: THREE.Color, k: number) => p.clone().multiplyScalar(k);
type Part = (bone: BoneName, side?: number) => Armour;

function helmet(part: Part, spec: DroidSpec, skin: DroidSkin) {
  const { head: H, decal, swatch: light } = skin;
  const id = spec.attrs.head,
    kind = spec.head,
    h = part('head');
  const wrap = [17, 24, 26, 30].includes(id);
  const goggles = kind === 'goggle' && !wrap;
  const skull = kind === 'skull',
    hood = kind === 'cowl',
    slit = kind === 'slit',
    screen = kind === 'screen';
  const width = hood ? 0.5 : skull ? 0.415 : screen ? 0.49 : 0.46;
  const brow = hood ? 0.34 : screen ? 0.32 : 0.296;
  const crown = hood ? 0.424 : 0.389;
  const jaw = kind === 'vee' || skull ? 0.215 : screen ? 0.37 : 0.3;
  const cap = shade(H.main, 0.62);

  // The face sits inside two shells. The bottom one narrows into a chin,
  // and a raised brow keeps the visor in shadow even in the bright bay.
  h.shell(
    [
      [0, jaw, 0.26, joint, 0.022],
      [0.065, width * 0.91, 0.378, H.second, 0.015],
      [0.114, width, 0.405, ink],
      [brow, width, 0.41, cap],
      [crown - 0.046, width * 0.89, 0.356, H.main],
      [crown, width * 0.62, 0.247, H.main],
    ],
    0.23
  );
  h.shell(
    [
      [brow - 0.043, width + 0.009, 0.423, H.main, 0.002],
      [brow + 0.006, width + 0.018, 0.445, H.main, 0.002],
      [crown - 0.014, width * 0.72, 0.32, H.main],
    ],
    0.22
  );
  const face = (w: number, b: number, t: number): UV[] => [
    [-w + 0.056, b],
    [w - 0.056, b],
    [w, b + 0.045],
    [w, t - 0.029],
    [w - 0.03, t],
    [-w + 0.03, t],
    [-w, t - 0.029],
    [-w, b + 0.045],
  ];
  if (goggles) {
    const round = [18, 22, 23, 31].includes(id);
    h.plate(ink, joint, 0.225, 0.084, face(0.22, 0.069, 0.276), 0.95);
    h.plate(H.main, cap, 0.23, 0.055, [
      [-0.094, 0.347],
      [0.094, 0.347],
      [0.078, 0.287],
      [0, 0.218],
      [-0.078, 0.287],
    ]);
    for (const s of sides) {
      const x = 0.109 * s;
      const r = round ? 0.111 : 0.095;
      h.lens(x, 0.167, 0.253, r, 0.057, steel, ink, undefined, round ? 12 : 8);
      h.lens(x, 0.167, 0.274, r * 0.9, 0.023, ink, light.glow, decal.lens, round ? 12 : 8);
      if (!round) h.box(H.main, x, 0.237, 0.269, 0.188, 0.046, 0.03, s * 0.14);
    }
    h.plate(H.main, H.second, 0.232, 0.061, [
      [-0.109, 0.081],
      [0, 0.129],
      [0.109, 0.081],
      [0.068, 0.011],
      [-0.068, 0.011],
    ]);
    h.mark(ink, 0, 0.067, 0.233, 0.071, 0.03);
    h.mark(light.core, 0, 0.067, 0.234, 0.048, 0.011);
    h.mark(steel, -0.033, 0.312, 0.231, 0.012, 0.06, undefined, -0.67);
  } else if (slit) {
    for (const s of sides)
      part('head', s).plate(
        H.main,
        cap,
        0.228,
        0.117,
        [
          [0.036, 0.048],
          [0.102, 0.014],
          [0.213, 0.109],
          [0.217, 0.283],
          [0.047, 0.353],
        ],
        0.86
      );
    h.box(joint, 0, 0.174, 0.206, 0.064, 0.301, 0.037);
    h.mark(light.glow, 0, 0.18, 0.226, 0.03, 0.091);
    for (const y of [0.079, 0.281]) h.mark(steel, 0, y, 0.226, 0.019, 0.08);
  } else if (hood) {
    h.plate(
      H.main,
      cap,
      0.235,
      0.1,
      [
        [-0.229, 0.276],
        [-0.133, 0.383],
        [0.133, 0.383],
        [0.229, 0.276],
        [0.142, 0.049],
        [0, 0.006],
        [-0.142, 0.049],
      ],
      0.81
    );
    h.lens(id < 34 ? -0.078 : 0, 0.182, 0.263, id < 34 ? 0.091 : 0.062, 0.031, ink, light.glow, decal.lens, 8);
  } else {
    const b = screen ? 0.036 : skull ? 0.091 : kind === 'band' ? 0.126 : 0.066;
    const t = screen ? 0.299 : kind === 'band' ? 0.229 : 0.273;
    h.plate(ink, steel, 0.239, 0.109, face(width * 0.485, b, t), 0.89, decal.head);
    if (skull) {
      h.plate(H.second, joint, 0.254, 0.083, [
        [-0.132, 0.052],
        [-0.047, 0.154],
        [0.047, 0.154],
        [0.132, 0.052],
        [0.085, 0],
        [-0.085, 0],
      ]);
      h.mark(ink, 0, 0.056, 0.256, 0.13, 0.061, decal.badge);
      if ([79, 84, 86].includes(id)) h.box(joint, -0.084, 0.347, 0.153, 0.098, 0.097, 0.072);
    } else if (kind === 'vee' || wrap) {
      h.plate(H.main, cap, 0.255, 0.1, [
        [-0.129, 0.328],
        [0.129, 0.328],
        [0, 0.174],
      ]);
      h.plate(H.second, steel, 0.244, 0.1, [
        [-0.09, 0.039],
        [0, 0.131],
        [0.09, 0.039],
        [0, -0.006],
      ]);
    } else if (kind === 'band') {
      h.plate(H.main, cap, 0.235, 0.09, [
        [-0.206, 0.136],
        [0.206, 0.136],
        [0.106, 0.012],
        [-0.106, 0.012],
      ]);
      if (id < 54) h.lens(-0.111, 0.236, 0.265, 0.055, 0.055, steel, light.glow, decal.lens, 8);
    }
    if (id === 78 || id === 5 || id === 8 || id === 9) h.box(id === 78 ? gold : H.second, -0.087, 0.343, 0.154, 0.051, 0.095, 0.082);
  }
  for (const s of sides) {
    const ear = part('head', s);
    const radio = (slit && id !== 43 && s < 0) || id === 35 || (screen && s > 0) || ([2, 62, 82].includes(id) && s > 0);
    ear.axle(joint, width / 2, 0.176, -0.012, 0.098, 0.055, 'x', 6);
    ear.axle(kind === 'goggle' || radio ? gold : H.second, width / 2 + 0.027, 0.176, -0.012, 0.072, 0.031, 'x', 6, 0.061);
    if (radio) {
      ear.box(joint, width / 2 + 0.01, 0.315, -0.04, 0.036, 0.224, 0.052);
      ear.box(light.core, width / 2 + 0.01, 0.428, -0.04, 0.037, 0.032, 0.053);
    }
    if (id === 55 || id === 63) ear.box(light.glow, 0.245, 0.226, 0.001, 0.132, 0.016, 0.022, 0.58);
  }
}

function chassis(part: Part, s: DroidSpec, skin: DroidSkin) {
  const { body: b, neck, swatch: led, decal } = skin,
    id = s.attrs.body;
  const t = part('torso'),
    type = s.body;
  const heavy = type === 'bulwark',
    spire = type === 'spire',
    twin = type === 'twin',
    seam = type === 'seam';
  const w = heavy ? 0.612 : spire ? 0.397 : twin ? 0.51 : 0.526;
  const waist = heavy ? 0.402 : type === 'vee' ? 0.239 : 0.31;
  const cut = shade(b.main, 0.58);
  t.shell(
    [
      [-0.032, waist * 0.84, 0.22, joint],
      [0.1, waist, 0.289, b.second],
      [0.176, w * 0.87, 0.361, joint],
      [0.371, w, 0.393, steel],
      [0.464, w * 0.74, 0.277, ink],
    ],
    0.21
  );
  t.box(ink, 0, 0.281, -0.191, w * 0.57, 0.296, 0.137);
  t.box(b.second, 0, 0.31, -0.25, w * 0.46, 0.152, 0.058);
  t.box(led.core, 0, 0.292, -0.283, 0.071, 0.113, 0.015);
  t.mark(ink, 0, 0.074, 0.146, 0.13, 0.051, decal.badge);

  t.axle(neck.second, 0, 0.494, 0, 0.095, 0.142, 'y');
  if (s.neck === 'piston') {
    for (const sign of sides) t.axle(neck.main, sign * 0.124, 0.477, 0.093, 0.032, 0.113, 'y', 6);
  } else {
    const r = 0.175 + 0.008 * (s.attrs.neck % 4);
    t.axle(neck.main, 0, 0.469, 0, r, 0.048, 'y', 8, r - 0.024);
    if (s.neck === 'gem') t.lens(0, 0.469, 0.178, 0.037, 0.04, steel, led.glow, undefined, 6);
  }
  for (const side of sides) {
    const c = part('torso', side);
    if (spire) {
      c.shell([
        [0.092, 0.077, 0.22, joint, 0, 0.205],
        [0.245, 0.117, 0.293, b.main, 0, 0.25],
        [0.526, 0.092, 0.225, b.second, 0, 0.267],
      ]);
      c.box(led.aura, 0.255, 0.38, 0.14, 0.017, 0.149, 0.021);
    } else if (twin) {
      c.axle(b.second, 0.13, 0.27, 0.033, 0.145, 0.351, 'y', 8, 0.132);
    }
    // The two cuirass plates meet along the centre line. They have
    // different cuts for the barrel, twin, slim and broad-chest frames.
    const x = w * 0.526;
    const low = type === 'vee' ? 0.244 : heavy ? 0.132 : 0.141;
    const y = seam ? 0.435 : twin ? 0.381 : heavy ? 0.399 : 0.45;
    const inner = seam ? 0.016 : twin ? 0.023 : 0.002;
    c.plate(
      b.main,
      cut,
      0.238,
      twin ? 0.115 : 0.148,
      [
        [inner, heavy ? 0.39 : seam ? 0.363 : 0.306],
        [x * 0.68, y],
        [x, y - 0.047],
        [x - 0.024, low + 0.058],
        [x * 0.53, low],
        [inner, twin ? 0.175 : low + 0.008],
      ],
      0.88
    );
    if (twin || heavy || [15, 16, 22, 23].includes(id)) {
      c.box(b.second, x * 0.69, 0.401, 0.116, 0.047, 0.145, 0.164, -0.26);
    }
    if (seam && side === -1 && id <= 51) {
      c.box(ink, 0.152, 0.297, 0.239, 0.085, 0.199, 0.043);
      c.mark(steel, 0.152, 0.29, 0.262, 0.076, 0.123, decal.badge);
    } else {
      const ty = heavy ? 0.327 : twin ? 0.298 : 0.312;
      c.mark(steel, x * 0.544, ty, 0.239, x * 0.55, 0.027, undefined, heavy ? 0 : 0.34);
      c.mark(led.thrust, x * 0.534, ty + 0.001, 0.24, x * 0.424, 0.012, undefined, heavy ? 0 : 0.34);
      for (let j = 0; j < 1 + (id % 3); j++)
        c.mark(j === 0 ? gold : b.second, x * 0.72 - j * 0.021, low + 0.077, 0.239, 0.013, 0.036, undefined, -0.32);
    }
  }
  if (twin || seam) {
    t.box(ink, 0, 0.253, 0.234, 0.065, 0.239, 0.029);
    for (const y of [0.184, 0.251, 0.318]) t.mark(twin ? led.core : led.glow, 0, y, 0.25, 0.035, 0.04);
  } else {
    const diamond = [13, 14, 19, 20, 21].includes(id);
    const y = heavy ? 0.297 : type === 'vee' ? 0.233 : 0.181;
    t.lens(0, y, 0.259, 0.092, 0.055, ink, steel, undefined, diamond ? 4 : 10);
    t.lens(0, y, 0.274, 0.073, 0.018, rim, led.glow, decal.body, diamond ? 4 : 10);
  }
}

function limb(part: Part, side: number, s: DroidSpec, skin: DroidSkin) {
  const { arms: a, swatch: led, decal } = skin;
  const arm = part(side > 0 ? 'armL' : 'armR', side),
    fore = part(side > 0 ? 'foreL' : 'foreR', side);
  const pad = part('torso', side),
    id = s.attrs.arms;
  const cap = s.arms === 'cap',
    slab = s.arms === 'slab',
    fin = s.arms === 'fin',
    crown = s.arms === 'crown';
  const x = 0.366,
    outer = fin ? 0.527 : slab ? 0.477 : 0.518,
    bottom = slab ? 0.167 : cap ? 0.315 : 0.253;
  const top = fin ? 0.546 : cap ? 0.465 : crown && id >= 27 ? 0.539 : 0.49;
  const edge = shade(a.main, 0.6);
  // Keep the shoulder pauldrons on the collar during a wave.
  pad.axle(joint, 0.343, 0.325, 0, 0.116, 0.234, 'x', 6);
  pad.plate(
    a.main,
    edge,
    0.153,
    0.302,
    [
      [0.242, 0.368],
      [0.287, cap ? 0.467 : 0.432],
      [outer - 0.051, top],
      [outer, top - 0.063],
      [outer - 0.022, bottom + 0.019],
      [x - 0.058, bottom],
    ],
    0.9,
    side > 0 ? decal.padL : decal.padR
  );
  pad.box(joint, x, 0.33, -0.116, 0.233, 0.142, 0.102);
  pad.box(led.aura, x, 0.34, -0.17, 0.114, 0.02, 0.01);
  if (fin) pad.box(a.second, 0.474, 0.424, -0.01, 0.056, 0.352, 0.187, -0.37);
  else if (crown) pad.box(joint, 0.402, 0.491, -0.029, 0.12, 0.035, 0.128, id < 27 ? 0 : 0.32);

  arm.axle(joint, 0, -0.152, 0, 0.062, 0.196, 'y', 6);
  arm.axle(a.second, 0, -0.134, 0, 0.086, 0.097, 'y', 6, 0.064);
  arm.axle(steel, 0, -0.251, 0, 0.074, 0.169, 'x', 6);
  fore.shell(
    [
      [-0.222, 0.135, 0.149, joint, 0, 0.012],
      [-0.192, 0.173, 0.189, edge, 0, 0.015],
      [-0.056, 0.209, 0.223, a.main, 0, 0.017],
      [-0.017, 0.15, 0.159, joint],
    ],
    0.23
  );
  fore.plate(
    a.main,
    edge,
    0.116,
    0.064,
    [
      [-0.079, -0.043],
      [0.049, -0.003],
      [0.114, -0.061],
      [0.081, -0.171],
      [-0.041, -0.174],
    ],
    0.8
  );
  fore.mark(ink, 0.019, -0.098, 0.117, 0.09, 0.045, decal.badge);
  fore.mark(led.aura, 0.019, -0.137, 0.117, 0.058, 0.009);
  // Palm, knuckles, separated fingers and thumb.
  fore.box(ink, 0, -0.267, 0.01, 0.125, 0.123, 0.139);
  fore.box(steel, -0.06, -0.26, 0.063, 0.055, 0.068, 0.071, -0.23);
  for (let j = 0; j < 3; j++) fore.mark(steel, -0.031 + j * 0.042, -0.283, 0.081, 0.034, 0.058);
  fore.box(a.second, 0.065, -0.26, 0.007, 0.028, 0.084, 0.132);
}

function undercarriage(part: Part, f: Frame, s: DroidSpec, skin: DroidSkin) {
  const { body: b, swatch: led, arms: a } = skin,
    L = f.legs;
  const h = part('root');
  const span = (L?.spread ?? 0.144) * 2 + 0.146;
  h.shell(
    [
      [-0.078, span * 0.81, 0.238, joint],
      [0.033, span, 0.313, steel],
      [0.085, span * 0.84, 0.253, ink],
    ],
    0.17
  );
  h.plate(b.second, joint, 0.185, 0.075, [
    [-0.11, 0.054],
    [0.11, 0.054],
    [0.068, -0.083],
    [-0.068, -0.083],
  ]);
  h.mark(led.aura, 0, 0, 0.186, 0.068, 0.013);
  if (!L) {
    const pods = s.gait === 'pods';
    for (const side of pods ? sides : [1]) {
      const x = pods ? 0.142 : 0,
        d = pods ? 0.23 : 0.323;
      const p = part('root', side);
      p.shell([
        [-0.32, d * 0.82, d * 0.82, steel, 0, x],
        [-0.234, d * 0.68, d * 0.68, joint, 0, x],
        [-0.119, d, d, b.main, 0, x],
        [0.018, d * 0.88, d * 0.84, b.second, 0, x],
      ]);
      p.axle(led.thrust, x, -0.332, 0, d * 0.35, 0.034, 'y', 8, d * 0.375);
      p.axle(led.aura, x, -0.369, 0, d * 0.11, 0.046, 'y', 8, d * 0.23);
      p.box(led.thrust, x, -0.19, d * 0.43, 0.025, 0.084, 0.022);
    }
    return;
  }
  const [w, hgt, d] = L.foot,
    knee = L.shin;
  for (const side of sides) {
    const th = part(side > 0 ? 'thighL' : 'thighR', side),
      sn = part(side > 0 ? 'shinL' : 'shinR', side);
    th.shell([
      [-L.thigh + 0.008, L.width * 0.76, 0.148, steel],
      [-0.093, L.width, 0.19, b.second],
      [-0.02, L.width, 0.218, b.main],
    ]);
    th.plate(b.main, steel, 0.177, 0.12, [
      [-0.072, 0.054],
      [0.085, 0.059],
      [0.098, -0.086],
      [-0.042, -0.109],
    ]);
    sn.axle(steel, 0, 0, 0, 0.077, L.width + 0.018, 'x', 6);

    sn.shell(
      [
        [-knee - 0.024, w * 0.61, d * 0.52, joint],
        [-knee + 0.065, w * 0.93, d * 0.67, b.second],
        [-0.085, w * 0.91, d * 0.66, b.main],
        [-0.03, w * 0.69, d * 0.48, joint],
      ],
      0.22
    );
    sn.plate(b.main, shade(b.main, 0.66), d * 0.39, 0.099, [
      [-w * 0.412, -0.083],
      [0, 0.038],
      [w * 0.412, -0.042],
      [w * 0.336, -knee + 0.057],
      [0, -knee + 0.01],
      [-w * 0.29, -knee + 0.06],
    ]);
    sn.mark(joint, 0, -0.102, d * 0.39 + 0.001, w * 0.46, 0.037);
    sn.mark(led.thrust, 0, -0.102, d * 0.39 + 0.002, w * 0.31, 0.014);
    sn.mark(a.main, 0, -0.172, d * 0.39 + 0.001, w * 0.38, 0.034, undefined, 0.27);
    const sole = -knee - hgt;
    sn.shell(
      [
        [sole, w, d, ink, 0.052],
        [sole + 0.039, w, d, steel, 0.052],
        [sole + 0.052, w * 0.97, d * 0.975, a.main, 0.051],
        [sole + 0.104, w * 0.94, d * 0.888, b.main, 0.042],
        [-knee + 0.042, w * 0.695, d * 0.574, joint, -0.012],
      ],
      0.183,
      s.gait === 'reverse' ? -knee : undefined
    );
  }
}

export interface DroidGeometry {
  geometry: THREE.BufferGeometry;
  frame: Frame;
  triangles: number;
}

export function buildDroidGeometry(spec: DroidSpec, skin: DroidSkin = defaultSkin(spec)): DroidGeometry {
  const g = new GeoBuilder(),
    frame = frameFor(spec.gait),
    o = origins(frame);
  g.white = skin.white;
  const part: Part = (name, side) => new Armour(g, B[name], o[name], side);
  helmet(part, spec, skin);
  chassis(part, spec, skin);
  for (const side of sides) limb(part, side, spec, skin);
  undercarriage(part, frame, spec, skin);
  const geometry = g.build();
  // Bake the falloff below the helmet, shoulder and hip plates once. The
  // gradient travels with each bone and doesn't dim the emissive atlas.
  const pos = geometry.getAttribute('position'),
    colors = geometry.getAttribute('color');
  const bones = geometry.getAttribute('skinIndex');
  const ramp = THREE.MathUtils.smoothstep;
  for (let i = 0; i < pos.count; i++) {
    const name = BONES[bones.getX(i)],
      y = pos.getY(i) - o[name].y;
    const exposure =
      name === 'head'
        ? ramp(y, 0.04, 0.32)
        : name === 'torso'
        ? ramp(y, 0.07, 0.44)
        : name.startsWith('fore')
        ? ramp(y, -0.22, 0)
        : name.startsWith('shin')
        ? ramp(y, -0.34, -0.06)
        : name.startsWith('thigh')
        ? ramp(y, -0.12, 0.07)
        : 0.25;
    const k = 0.42 + 0.58 * exposure;
    colors.setXYZ(i, colors.getX(i) * k, colors.getY(i) * k, colors.getZ(i) * (0.15 + 0.85 * k));
  }
  frame.height = geometry.boundingBox!.max.y;
  return { geometry, frame, triangles: g.triangles };
}

/** The rig: bones by name, posed by the actor. */
export interface DroidRig {
  bones: Record<BoneName, THREE.Bone>;
  rest: Record<BoneName, THREE.Vector3>;
  frame: Frame;
  gait: Gait;
}

/** A skinned droid mesh around a built geometry. */
export function skinnedDroid(dg: DroidGeometry, material: THREE.Material, gait: Gait): { mesh: THREE.SkinnedMesh; rig: DroidRig } {
  const mesh = new THREE.SkinnedMesh(dg.geometry, material);
  const bones = {} as Record<BoneName, THREE.Bone>;
  const rest = {} as Record<BoneName, THREE.Vector3>;
  for (const b of BONES) {
    const bone = new THREE.Bone();
    bone.name = b;
    bone.position.set(...dg.frame.bones[b]);
    rest[b] = bone.position.clone();
    bones[b] = bone;
  }
  for (const b of BONES) {
    const p = dg.frame.parent[b];
    (p ? bones[p] : mesh).add(bones[b]);
  }
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(BONES.map((b) => bones[b])));
  return { mesh, rig: { bones, rest, frame: dg.frame, gait } };
}
