import * as THREE from 'three';
import { enamel } from '../enamel';
import { hullAtlas, type Faction, type Variant } from './kit';

/** World hulls use the faction's paint directly. Framing a board piece and
 * sampling debris from its silhouette are separate from lighting a ship. */
export function hullPaint(faction: Faction, variant: Variant = 'base'):
    { faction: Faction; map: THREE.Texture; emissiveMap: THREE.Texture } {
  const { map, glow } = hullAtlas(faction, variant);
  return { faction, map, emissiveMap: glow };
}

/** Per-material knobs the battle view drives (all live uniforms). */
export interface HullUniforms {
  uTime: { value: number };
  /** Faction rim colour (linear, HDR) and its strength. */
  uRim: { value: THREE.Color };
  uRimStrength: { value: number };
  /** Light bounced up from the battleground below (linear). */
  uBounce: { value: THREE.Color };
  /** Hit flash 0..1: white-hot hull, blazing rim. */
  uFlash: { value: number };
  /** Stealth 0..1: the hull dissolves to a shimmering outline. */
  uCloak: { value: number };
  /** Under construction 0..1: a scanning hologram. */
  uHolo: { value: number };
  /** How bright the paint is: toned down (0.8) for the boards, whose lights were set for the old,
   * darker art; a screen with a low bloom threshold takes it lower still. */
  uShade: { value: number };
}

/** Rim light per faction, linear HDR: hot enough to bloom along the edges. */
const FACTION_RIM: Record<Faction, [number, number, number]> = {
  player: [0.16, 1.05, 0.82],
  enemy: [1.25, 0.26, 0.15],
  neutral: [1.1, 0.6, 0.12],
};

const SHARED_TIME = { value: 0 };
const tick = () => { SHARED_TIME.value = (performance.now() / 1000) % 3600; };

const VERT_PARS = /* glsl */ `varying vec3 vObjPos; varying vec3 vWPos;`;
const VERT_MAIN = /* glsl */ `vObjPos = position; vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`;
const FRAG_PARS = /* glsl */ `
  uniform float uTime, uFlash, uCloak, uHolo, uRimStrength, uShade;
  uniform vec3 uRim, uBounce;
  varying vec3 vObjPos; varying vec3 vWPos;
  // The reflected sky has a cool zenith and a plum-and-amber horizon.
  // A warm sun shines from the front left and a cold star lights the rim.
  vec3 hxSky(vec3 r, float rough) {
    float y = r.y;
    vec3 zen = vec3(0.07, 0.11, 0.24), hor = vec3(0.34, 0.22, 0.30), gnd = vec3(0.06, 0.05, 0.06);
    vec3 c = y > 0.0 ? mix(hor, zen, pow(y, 0.55)) : mix(hor, gnd, pow(-y, 0.45));
    float sharp = mix(60.0, 6.0, rough);
    c += vec3(1.3, 1.05, 0.78) * pow(max(dot(r, normalize(vec3(-0.38, 0.49, 0.78))), 0.0), sharp);
    c += vec3(1.8, 1.55, 1.2) * pow(max(dot(r, normalize(vec3(-0.55, 0.45, -0.7))), 0.0), sharp * 0.8);
    c += vec3(0.45, 0.65, 1.6) * pow(max(dot(r, normalize(vec3(0.82, 0.14, -0.55))), 0.0), sharp * 0.6);
    return c;
  }
`;

/** The board material for a hull: clone-per-unit, so hit flashes and stealth fades stay local. Its
 * live uniforms are on `material.userData.hull` ({@link HullUniforms}). */
export function hullFxMaterial(m: ReturnType<typeof hullPaint>): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: m.map,
    emissiveMap: m.emissiveMap,
    emissive: new THREE.Color(1, 1, 1),
    emissiveIntensity: 1.6,
    alphaTest: 0.5,
    roughness: 0.45,
    metalness: 0.32,
    transparent: false,
  });
  const rim = FACTION_RIM[m.faction ?? 'player'];
  const u: HullUniforms = {
    uTime: SHARED_TIME,
    uRim: { value: new THREE.Color(rim[0], rim[1], rim[2]) },
    uRimStrength: { value: 1 },
    uBounce: { value: new THREE.Color(0, 0, 0) },
    uFlash: { value: 0 },
    uCloak: { value: 0 },
    uHolo: { value: 0 },
    uShade: { value: 0.88 },
  };
  mat.userData.hull = u;
  mat.onBeforeRender = tick;
  mat.customProgramCacheKey = () => 'hull-fx-v4';
  mat.onBeforeCompile = (sh, renderer) => {
    enamel(sh, renderer);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_MAIN);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= uShade;')
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        #include <emissivemap_fragment>
        // One continuous pulse across each light. No hard per-cell blink
        // when an engine or long strip spans two different hash regions.
        float pulse = .94 + .06 * sin(uTime * 1.85 + vObjPos.y * 1.2);
        totalEmissiveRadiance *= pulse * (1.0 + uFlash * 2.5);
      `)
      .replace('#include <lights_fragment_end>', /* glsl */ `
        vec3 hxNW = inverseTransformDirection(normal, viewMatrix);
        // The battleground below lights the belly: ocean blue, desert ochre, cloud white.
        irradiance += uBounce * pow(saturate(0.55 - 0.55 * hxNW.y), 1.6);
        radiance += hxSky(inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix), material.roughness) * 0.35;
        #include <lights_fragment_end>
      `)
      .replace('#include <opaque_fragment>', /* glsl */ `
        float hxNdv = saturate(dot(normal, geometryViewDir));
        float hxFres = pow(1.0 - hxNdv, 2.6);
        // Faction rim: the edges catch a light in the side's colour (a backlight from behind the
        // board, and some all round), so a hull stands off the busy scenery and reads as ours or
        // theirs, without a drawn outline.
        float hxEdge = pow(1.0 - hxNdv, 2.0);
        float hxBack = saturate(dot(hxNW, vec3(-0.5, 0.62, -0.6)) + 0.25);
        outgoingLight += uRim * hxEdge * (0.45 + 0.9 * hxBack) * uRimStrength * 0.95;
        if (uFlash > 0.001) outgoingLight += (vec3(2.6, 2.3, 2.0) * (0.25 + 0.5 * diffuseColor.rgb) + uRim * hxFres * 3.0) * uFlash;
        if (uHolo > 0.001) {
          float hxLines = 0.55 + 0.45 * step(0.4, fract(vWPos.y * 11.0 - uTime * 1.6));
          float hxSweep = smoothstep(0.92, 1.0, fract(vWPos.y * 0.45 - uTime * 0.5));
          float hxL = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          vec3 hxCol = mix(vec3(0.3, 1.0, 0.95), uRim, 0.25);
          vec3 hxHolo = hxCol * ((0.18 + hxL * 0.9) * hxLines + hxFres * 1.6 + hxSweep * 1.2) + totalEmissiveRadiance * 0.4;
          outgoingLight = mix(outgoingLight, hxHolo, uHolo);
          diffuseColor.a *= mix(1.0, (0.45 + 0.35 * hxLines + hxFres * 0.4 + hxSweep * 0.3), uHolo);
        }
        if (uCloak > 0.001) {
          float hxScan = 0.5 + 0.5 * sin(vWPos.y * 26.0 - uTime * 5.0 + vWPos.x * 2.0);
          vec3 hxGhost = outgoingLight * 0.22 + mix(uRim, vec3(0.58, 0.64, 0.9), 0.4) * (0.08 + hxFres * 1.8 + hxScan * 0.06);
          outgoingLight = mix(outgoingLight, hxGhost, uCloak);
          diffuseColor.a *= mix(1.0, 0.22 + 0.6 * hxFres + 0.18 * hxScan, uCloak);
        }
        #include <opaque_fragment>
      `);
  };
  return mat;
}
