/* The same five portrait layers still compose the flat bust. In 3D we use
 * their enamel colours, and bake lenses, instruments and insignia at the
 * scale of the model. No GPU readback or per-frame texture updates. */
import * as THREE from 'three';
import { asset } from '../../core/base';
import { layerUrl, AURA_COLOR, type DroidSpec } from '../../data/droidParts';
import { defaultSkin } from './droid';

export const ATLAS_W = 256, ATLAS_H = 192;

const images = new Map<string, Promise<HTMLImageElement | null>>();
export function loadImage(url: string): Promise<HTMLImageElement | null> {
  let p = images.get(url);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => { images.delete(url); resolve(null); };
      img.src = asset(url);
    });
    images.set(url, p);
  }
  return p;
}

function texture(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c.getContext('2d')!;
}

// Texel centres keep adjacent panels out of the bilinear filter.
function rect(x: number, y: number, w: number, h: number): [number, number, number, number] {
  return [(x + .5) / ATLAS_W, 1 - (y + h - .5) / ATLAS_H, (x + w - .5) / ATLAS_W, 1 - (y + .5) / ATLAS_H];
}

const parts = ['body', 'arms', 'neck', 'head'] as const;

export async function loadBust(spec: DroidSpec) {
  const layers = await Promise.all(parts.map(p => loadImage(layerUrl(p, spec.attrs[p]))));
  const bust = canvas(72, 72);
  for (const img of layers) if (img) bust.drawImage(img, 0, 0, 72, 72);
  const tex = texture(bust.canvas);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  return tex;
}

export function paintSkin(spec: DroidSpec) {
  const { attrs, head } = spec;
  const skin = defaultSkin(spec);
  const c = canvas(ATLAS_W, ATLAS_H), e = canvas(ATLAS_W, ATLAS_H);
  const h = attrs.head, ink = '#040d20', white = '#fff', cyan = '#43edff';
  const light = head === 'slit' ? (h < 42 || h === 47 ? '#ff305e' : '#ff9958')
    : [51,52,53,59,60,61,62,63,66,70,71,81].includes(h) ? '#ff465d'
    : [9,32,49,54,57,58,64,72].includes(h) ? '#ffad31' : cyan;
  const box = (color: string, x: number, y: number, w: number, height: number) => {
    c.fillStyle = color; c.fillRect(x, y, w, height);
  };
  const path = (color: string, d: string) => {
    c.fillStyle = color; c.fill(new Path2D(d));
  };
  const disc = (r: number, color: string | CanvasGradient, x = 0, y = 0) => {
    c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
  };
  box(ink, 0, 0, ATLAS_W, ATLAS_H);
  skin.decal = {
    head: rect(0, 0, 160, 64), lens: rect(176, 0, 80, 80), body: rect(176, 112, 80, 80),
    badge: rect(0, 72, 92, 44), padL: rect(0, 124, 84, 68), padR: rect(88, 124, 84, 68),
  };

  // Canopy and luminous readout.
  path('#233958', 'M0 0H160V15Q32 10 0 45Z');
  path('#405771', 'M29 0H63L32 27L0 39Z');
  // Etched portrait variants retain their diagonal cuts across the glass.
  if ([10,17,26,64,65,66,67,68].includes(h)) {
    path('#7ca6cb', 'M31 0H44L0 44V31ZM55 0H60L0 60V55Z');
  }
  c.save();
  c.shadowColor = light; c.shadowBlur = 9;
  if (head === 'screen' && h !== 14) {
    c.font = 'bold 50px monospace'; c.textAlign = 'center'; c.fillStyle = light;
    c.fillText(h === 11 || h === 13 ? 'O' : h === 15 ? '≡ ≡' : '01', 80, 49);
  } else if (head === 'band' || head === 'goggle') {
    path(light, head !== 'band' ? 'M7 14L80 28L153 14L139 41L80 53L21 41Z'
      : h === 57 || h === 59 ? 'M8 11L80 23L152 11L141 35L80 48L19 35Z' : 'M5 25H155L144 40H16Z');
    box(white, 52, 30, 56, 4);
  } else if (head === 'slit') {
    box(light, 71, 8, 18, 48); box(white, 77, 22, 6, 20);
  } else {
    for (const s of [-1, 1]) {
      c.save(); c.translate(80, 32); c.scale(s, 1);
      if (head === 'vee') path(light, 'M11 3L57 -18L53 0L12 14Z');
      else if (head === 'skull') {
        disc(21, '#000', 33);
        if (h === 80 || h === 81 || h === 82 && s > 0) box(light, 22, -3, 22, 6);
        else { disc(9, light, 33); disc(4, white, 33); }
      } else if (h === 6 || h === 7) {
        path(light, 'M10 0Q30 -30 51 0L48 9Q30 -8 12 9Z');
      } else {
        c.beginPath(); c.roundRect(21, -18, 17, h === 14 ? 23 : 36, 9); c.fillStyle = light; c.fill();
        box(white, 26, -11, 7, 10);
      }
      c.restore();
    }
    if (h === 14) path(light, 'M61 40Q80 51 99 40Q80 64 61 40');
  }
  c.restore();

  // Recessed optical glass with a reflected horizon and two pin lights.
  c.save(); c.translate(216, 40);
  const lens = c.createRadialGradient(0, 6, 0, 0, 0, 36);
  const aperture = [25,27,28,29,31].includes(h);
  const rim = h === 32 ? light : aperture ? '#04a1ff' : '#275dff';
  ['#0ceeff', rim, '#0921a3', '#010626', rim].forEach((color, i) => lens.addColorStop(i / 4, color));
  disc(37, rim); disc(34, lens); disc(21, rim); disc(18, cyan);
  disc(aperture ? 11 : 15, '#020624');
  path('#70aeff64', 'M-32 -8Q-8 -49 27 -19Q-6 -21 -24 0Z');
  disc(6, white, -12, -13); disc(2.5, white, 11, 10);
  c.restore();

  // Reactor housing, intake vanes and floating diamond.
  c.save(); c.translate(216, 152);
  disc(39, '#445874'); disc(37, ink);
  for (let i = 0; i < 18; i++) {
    c.rotate(Math.PI / 9); box('#657895', -3, -36, 6, 10);
  }
  disc(26, '#008ae3'); disc(23, cyan); disc(19, ink);
  c.rotate(Math.PI / 4);
  box('#ff891a', -11, -11, 22, 22); box('#fff7bc', -7, -7, 14, 14);
  c.restore();

  // Only the optics and core emit. Keep the enamel and service vents unlit.
  e.fillStyle = '#000'; e.fillRect(0, 0, ATLAS_W, ATLAS_H);
  e.globalAlpha = .85;
  e.drawImage(c.canvas, 0, 0, 160, 64, 0, 0, 160, 64);
  e.globalAlpha = .67;
  e.drawImage(c.canvas, 176, 0, 80, ATLAS_H, 176, 0, 80, ATLAS_H);
  e.globalAlpha = 1;
  for (let i = 0; i < 6; i++) {
    c.save(); c.translate(12 + i * 13, 78); c.transform(1, 0, -.22, 1, 0, 0);
    box('#354a65', 0, 0, 8, 32); box('#91a6c1', 0, 0, 3, 32); c.restore();
  }
  for (const side of [0, 1]) {
    c.save(); c.translate(88 * side, 124);
    box('#' + skin.arms.main.getHexString(), 0, 0, 84, 68);
    box('#ffffff65', 0, 0, 84, 4);
    for (const x of [7, 77]) disc(2, ink, x, 8);
    if (!side) {
      // The heavy chest overlaps the inside edge of a slab shoulder.
      c.translate(spec.body === 'bulwark' ? 7 : 0, 0);
      if (spec.arms === 'slab') { c.translate(0, 11); c.scale(1, .7); }
      box('#17283e', -7, 19, 91, 33);
      c.textAlign = 'center'; c.font = 'italic 900 32px sans-serif'; c.fillStyle = white;
      c.fillText(String(attrs.arms).padStart(2, '0'), 42, 47);
    } else {
      path('#17283e', 'M0 13L42 34L84 13V34L42 55L0 34Z');
      path(white, 'M0 12L42 33L84 12V18L42 39L0 18Z');
    }
    c.restore();
  }

  function swatch(i: number, color: string): [number, number] {
    const x = 96 + i * 16;
    box(color, x, 88, 16, 16);
    e.fillStyle = i ? color : '#000'; e.fillRect(x, 88, 16, 16);
    return [(x + 8) / ATLAS_W, 1 - 96 / ATLAS_H];
  }
  skin.white = swatch(0, white);
  skin.swatch = { aura: swatch(1, AURA_COLOR[spec.aura]), glow: swatch(2, light), core: swatch(3, '#ff791d'), thrust: swatch(4, cyan) };
  return { skin, map: texture(c.canvas), emissive: texture(e.canvas) };
}
