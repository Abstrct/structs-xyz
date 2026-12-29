import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { StreakPass } from '../gfx/streaks';
import { rumble } from './pad';
import { FrameBudget, renderRatio, type Look, type Quality } from './render';
export type { Look } from './render';

/** The renderer's current pixel ratio, shared by every point-sprite shader
 * (gl_PointSize is in device pixels). Updated on resize and quality change. */
export const PIXEL_RATIO = { value: Math.min(window.devicePixelRatio, 2) };

/** Whether WebGL runs on a software rasteriser (SwiftShader, llvmpipe): VMs, remote desktops,
 * blocklisted GPUs. Such a context gets a lighter pipeline and smaller procedural bakes. */
let softGL: boolean | null = null;
export function softwareGL(renderer: THREE.WebGLRenderer): boolean {
  if (softGL === null) {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    softGL = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
  }
  return softGL;
}

/** One full-screen mode of the client: owns a scene, a camera and its DOM. */
export interface Screen {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  /** Positive camera-space distance to the selected subject. Omit to disable depth of field. */
  readonly focalDepth?: number;
  /** Bloom for this screen; the engine eases toward it on switch. */
  readonly bloom?: { strength: number; radius: number; threshold: number };
  /** Anamorphic lens streak strength through hot highlights (default 0.22; 0 for none). */
  readonly streaks?: number;
  /** A fully opaque overlay is covering the scene. Keep the screen ticking for input and timers. */
  readonly occluded?: boolean;
  /** The scene is still. Preserve its last frame until resize, capture or motion resumes. */
  readonly atRest?: boolean;
  enter(params: Record<string, string>): void | Promise<void>;
  exit(): void;
  update(dt: number, time: number): void;
  resize?(width: number, height: number): void;
}

/* A guard between the scene and bloom: one NaN or Inf pixel from any shader would be smeared by
 * bloom's blur chain into flickering black squares, so such pixels are zeroed here. */
const SanitizeShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    float ok(float x) { return isnan(x) || isinf(x) ? 0.0 : x; }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      gl_FragColor = vec4(ok(c.r), ok(c.g), ok(c.b), ok(c.a));
    }
  `,
};

/* Final grade, in display space after tone mapping: a light unsharp mask so
 * pixel art and type stay crisp through MSAA and bloom; a filmic split tone
 * (cool, deep shadows; warm highlights), a soft S-curve and a touch of
 * saturation; vignette, a whisper of chromatic aberration toward the edges,
 * scanline shimmer and luma-weighted grain. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uLinear: { value: false },
    uDither: { value: false },
    uTime: { value: 0 },
    uVignette: { value: 0.9 },
    uAberration: { value: 0.00028 },
    uGrain: { value: 0.02 },
    uSharpen: { value: 0.22 },
    uMaterialize: { value: 0 },
    uFlash: { value: 0 },
    uFlashColor: { value: new THREE.Color(1, 1, 1) },
    uResolution: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform bool uLinear, uDither;
    uniform float uTime, uVignette, uAberration, uGrain, uFlash, uSharpen, uMaterialize;
    uniform vec3 uFlashColor;
    uniform vec2 uResolution;
    varying vec2 vUv;
    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
    float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
    float ok(float x) { return isnan(x) || isinf(x) ? 0.0 : x; }
    vec3 grade(vec3 c) {
      float l = luma(c);
      // Split tone: shadows sink toward deep teal-navy, highlights warm a hair.
      c += vec3(-0.006, 0.002, 0.012) * (1.0 - smoothstep(0.0, 0.3, l));
      c = mix(c, c * vec3(1.03, 1.0, 0.955), smoothstep(0.4, 1.0, l));
      c = clamp(c, 0.0, 1.0);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.16);
      return max(mix(vec3(luma(c)), c, 1.07), 0.0);
    }
    void main() {
      vec2 uv = vUv;
      // Materialize: a new screen resolves in coarse digital blocks, bands of scanlines slipping sideways.
      float m = uMaterialize;
      if (m > 0.0) {
        float band = floor(uv.y * uResolution.y / 6.0);
        float slip = step(1.0 - m * 0.6, hash(vec2(band, floor(uTime * 24.0)))) * (hash(vec2(band * 1.7, 3.1)) - 0.5) * 0.04 * m;
        uv.x += slip;
      }
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);
      vec3 col;
      if (uLinear) {
        // One tap on the compact path. Three injects the screen's ACES and sRGB functions.
        vec3 raw = texture2D(tDiffuse, uv).rgb;
        col = linearToOutputTexel(vec4(toneMapping(vec3(ok(raw.r), ok(raw.g), ok(raw.b))), 1.0)).rgb;
      } else {
        vec2 off = c * r2 * (uAberration + m * 0.01) * 12.0;
        col.r = texture2D(tDiffuse, uv + off).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, uv - off).b;
        vec2 px = 1.0 / uResolution;
        vec3 nb = texture2D(tDiffuse, uv + vec2(px.x, 0.0)).rgb + texture2D(tDiffuse, uv - vec2(px.x, 0.0)).rgb
                + texture2D(tDiffuse, uv + vec2(0.0, px.y)).rgb + texture2D(tDiffuse, uv - vec2(0.0, px.y)).rgb;
        col = max(col + (col - nb * 0.25) * uSharpen, 0.0);
      }
      col = grade(col);
      float vig = 1.0 - smoothstep(0.18, 0.95, r2 * uVignette * 1.6);
      col *= mix(0.5, 1.0, vig);
      float scan = 0.992 + 0.008 * sin(vUv.y * uResolution.y * 1.5 + uTime * 6.0);
      col *= scan;
      // Grain lives in the mid-tones, like film; pure black stays black.
      float l = luma(col);
      col += (hash(vUv * uResolution + fract(uTime * 13.7) * 97.0) - 0.5) * uGrain * (0.35 + 0.65 * smoothstep(0.0, 0.25, l) * (1.0 - smoothstep(0.6, 1.0, l)));
      if (m > 0.0) {
        // Block grid: big blocks resolve first, then finer cells, with a hot teal leading edge.
        // Three fixed grid sizes (16, 8, 4 px): a cell keeps its hash while it resolves, so nothing strobes.
        vec2 cell = floor(gl_FragCoord.xy / exp2(2.0 + floor(m * 2.99)));
        float n = hash(cell + 0.37) * 0.7 + (1.0 - vUv.y) * 0.3;
        float th = m * 1.15 - 0.075;
        float vis = smoothstep(th, th + 0.03, n);
        float edge = (1.0 - smoothstep(0.0, 0.03, abs(n - th - 0.012))) * step(0.001, m);
        col = col * vis + vec3(0.26, 0.80, 0.71) * edge * 0.55;
      }
      col = mix(col, uFlashColor, uFlash);
      if (uDither) {
        // Dreamcast RGB565 with a 4×4 ordered dither in drawing-buffer pixels.
        vec3 levels = vec3(31.0, 63.0, 31.0);
        col = floor(clamp(col, 0.0, 1.0) * levels + bayer4(gl_FragCoord.xy)) / levels;
      }
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/** Mesh budget only. Auto pairs the compact Dreamcast meshes (~60k triangles a frame)
 * with a sharp modern display. Objects built before a change keep their detail. */
export const LOOK = { dc: true };

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  private sceneTarget: THREE.WebGLRenderTarget;
  private lightTarget: THREE.WebGLRenderTarget;
  private displayTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private sanitizePass = new ShaderPass(SanitizeShader);
  private focusPass?: import('../gfx/helionFocus').HelionFocus;
  private requestedFocus = false;
  private bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 1.0, 0.6, 0.2);
  private streakPass = new StreakPass();
  private streakTarget = 0.22;
  private outputPass = new OutputPass();
  private gradePass = new ShaderPass(GradeShader);
  look: Look = 'modern';
  private quality: Quality = 'auto';
  private screen: Screen | null = null;
  /** The router keeps one scene per screen, including screens off stage. */
  private scenes = new Set<THREE.Scene>();
  /** Last frame's timestamp (ms); 0 until the first frame. */
  private lastFrame = 0;
  private elapsed = 0;
  /** The last frame's wall-clock step in seconds (at most 0.25). */
  realDt = 0;
  private shake = 0;
  private flash = 0;
  /** WebGL runs on a software rasteriser: see the constructor. */
  private soft = false;
  private materializeT = 0;
  private bloomTarget = { strength: 1.0, radius: 0.6, threshold: 0.2 };
  private perf = new FrameBudget();
  private needsDraw = true;
  private lost = false;
  get contextLost() { return this.lost; }
  private compact = false;
  private samples: number;
  private hdr: boolean;
  private viewSize = new THREE.Vector2();
  private beforeShake = new THREE.Vector3();
  /** Accessibility: no camera shake, no full-screen flashes. */
  reduceMotion = false;
  private bloomEnabled = true;
  /** What the last frame cost the GPU, summed over every pass (the studio's hardware budget reads it). */
  readonly stats = { calls: 0, triangles: 0, points: 0, lines: 0, textures: 0, geometries: 0, width: 0, height: 0 };
  /** Seconds since start; screens animate off this so pauses stay smooth. */
  get time() { return this.elapsed; }

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x0b0f15, 1);
    // Counted per frame (all passes), not per render call: see stats.
    this.renderer.info.autoReset = false;

    // Multisample only the geometry. Fullscreen filters have no geometry edges,
    // need no depth and never need to resolve a multisampled framebuffer.
    this.soft = softwareGL(this.renderer);
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    this.hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    const type = this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const supported: Int32Array | null = gl.getInternalformatParameter(gl.RENDERBUFFER, this.hdr ? gl.RGBA16F : gl.RGBA8, gl.SAMPLES);
    this.samples = this.soft ? 0 : supported?.find(n => n <= 4) ?? 0;
    this.sceneTarget = new THREE.WebGLRenderTarget(1, 1, { type, resolveDepthBuffer: false });
    this.lightTarget = new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false });
    this.gradePass.renderToScreen = true;
    document.addEventListener('visibilitychange', () => {
      this.lastFrame = 0;
      this.perf.reset();
    });
    canvas.addEventListener('webglcontextlost', () => {
      this.lost = true;
      this.releaseContext();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this.lastFrame = 0;
      this.perf.reset();
      this.renderer.info.autoReset = false;
      this.resize();
    });
    window.addEventListener('resize', () => this.resize());
    matchMedia('(pointer: coarse)').addEventListener('change', () => this.resize());
    this.resize();
  }

  /** Three attaches disposal listeners to each geometry, texture and target it uploads.
   * Release those listeners while the old context is lost. Otherwise the first screen
   * change after recovery tries to delete old WebGL handles in the new context.
   * This leaves the CPU copies intact for Three to upload on the next draw. */
  private releaseContext() {
    const releaseTexture = (v: unknown) => {
      if (v instanceof THREE.Texture) (v.renderTarget ?? v).dispose();
    };
    const materials = new Set<THREE.Material>();
    const release=(obj:THREE.Object3D)=>{
      // A scene can own cached objects outside the current render tree.
      obj.userData.releaseContext?.(release);
      const { geometry, material } = obj as THREE.Mesh;
      geometry?.dispose();
      if (obj instanceof THREE.InstancedMesh) obj.dispose();
      if (Array.isArray(material)) material.forEach(m => materials.add(m));
      else if (material) materials.add(material);
    };
    for (const scene of this.scenes) scene.traverse(release);
    for (const mat of materials) {
      Object.values(mat).forEach(releaseTexture);
      if (mat instanceof THREE.ShaderMaterial) Object.values(mat.uniforms).forEach(u => releaseTexture(u.value));
      mat.dispose();
    }
    this.sceneTarget.dispose();
    this.lightTarget.dispose();
    this.displayTarget.dispose();
    this.sanitizePass.dispose();
    this.focusPass?.dispose();
    this.streakPass.dispose();
    this.bloomPass.dispose();
    this.outputPass.dispose();
    this.gradePass.dispose();
  }

  resize() {
    const w = Math.max(window.innerWidth, 1), h = Math.max(window.innerHeight, 1);
    const coarse = matchMedia('(pointer: coarse)').matches;
    const dc = this.look === 'dc';
    LOOK.dc = dc || this.soft || this.quality !== 'high';
    const ratio = renderRatio({ width: w, height: h, dpr: window.devicePixelRatio,
      maxSide: this.renderer.capabilities.maxTextureSize, coarse, software: this.soft,
      quality: this.quality, look: this.look }, this.perf.scale);
    const size = this.renderer.getSize(this.viewSize);
    if (size.x !== w || size.y !== h || this.renderer.getPixelRatio() !== ratio) {
      this.renderer.setDrawingBufferSize(w, h, ratio);
    }
    PIXEL_RATIO.value = ratio;
    this.needsDraw = true;
    const width = Math.max(1, this.canvas.width), height = Math.max(1, this.canvas.height);
    const low = this.quality === 'low' || this.perf.strained;
    this.compact = dc || this.soft || low || (coarse && this.quality === 'auto');
    const samples = low ? 0 : this.samples;
    const optics = !this.compact && this.quality === 'high' && !!this.screen && 'focalDepth' in this.screen;
    if (optics && !this.requestedFocus) {
      this.requestedFocus = true;
      void import('../gfx/helionWatch').then(({ HelionFocus }) => {
        this.focusPass = new HelionFocus();
        if (!this.lost && this.screen && 'focalDepth' in this.screen) this.resize();
      }).catch(error => console.warn('Depth of field unavailable', error));
    }
    // Keep the attachment across selection changes. Three owns its disposal
    // and resolves the matching DEPTH_COMPONENT24 MSAA buffer when requested.
    const depth = optics && !!this.focusPass;
    if (this.sceneTarget.samples !== samples || !!this.sceneTarget.depthTexture !== depth) {
      this.sceneTarget.dispose();
      this.sceneTarget.samples = samples;
      this.sceneTarget.depthTexture = depth ? new THREE.DepthTexture(width, height) : null;
      this.focusPass?.resetFocus();
    }
    this.sceneTarget.setSize(width, height);
    // Shrinking unused targets releases their storage. Three allocates only on first draw.
    const glow = this.bloomEnabled && !this.soft && this.hdr;
    // Keep the hull paint readable in direct light. The gradual threshold lets
    // engine trails and weapon flashes bloom without turning white armour into a lamp.
    this.renderer.toneMappingExposure = dc ? 1 : 0.96;
    this.bloomPass.materialHighPassFilter.uniforms.smoothWidth.value = dc ? 0.01 : 2.9;
    this.bloomPass.enabled = glow;
    this.streakPass.enabled = glow && !this.compact;
    this.lightTarget.setSize(glow || !this.compact ? width : 1, glow || !this.compact ? height : 1);
    this.displayTarget.setSize(this.compact ? 1 : width, this.compact ? 1 : height);
    this.streakPass.setSize(this.streakPass.enabled ? width : 1, this.streakPass.enabled ? height : 1);
    // Glow is low frequency. Bound the blur pyramid independently of display DPI.
    const scale = glow ? Math.min(1, Math.sqrt((this.compact ? 480_000 : 1_200_000) / (width * height))) : 0;
    this.bloomPass.setSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    const u = this.gradePass.uniforms;
    u.uResolution.value.set(width, height);
    u.uLinear.value = this.compact;
    u.uDither.value = dc;
    u.uGrain.value = this.compact ? 0 : 0.02;
    u.uVignette.value = dc ? 0.55 : 0.9;
    if (this.screen) {
      this.screen.camera.aspect = w / h;
      this.screen.camera.updateProjectionMatrix();
      this.screen.resize?.(w, h);
    }
  }

  private captureCb: ((b: Blob | null) => void) | null = null;
  /** Grab the next rendered frame as a PNG (read right after render, so the buffer is intact). */
  capture(): Promise<Blob | null> {
    return this.screen ? new Promise((r) => { this.captureCb = r; }) : Promise.resolve(null);
  }

  setBloom(on: boolean) {
    if (this.bloomEnabled === on) return;
    this.bloomEnabled = on;
    this.resize();
  }
  /** The picture: the Dreamcast's (low resolution, 16-bit dither, no lens or film effects) or the modern grade. */
  setLook(look: Look) {
    this.look = look;
    this.canvas.classList.toggle('dc', look === 'dc');
    this.perf.reset(true);
    this.resize();
  }
  setQuality(q: Quality) { this.quality = q; this.perf.reset(true); this.resize(); }
  get bloomOn() { return this.bloomEnabled; }

  setScreen(screen: Screen) {
    this.screen = screen;
    this.scenes.add(screen.scene);
    this.perf.reset();
    if (screen.bloom) Object.assign(this.bloomTarget, screen.bloom);
    this.streakTarget = screen.streaks ?? 0.22;
    this.resize();
  }

  /** Stop updates and rendering even if exit throws or the next module never loads. */
  exitScreen() {
    const screen = this.screen;
    this.screen = null;
    this.shake = this.flash = this.materializeT = 0;
    this.captureCb?.(null);
    this.captureCb = null;
    screen?.exit();
  }

  /** Camera shake in world units, decaying; a connected pad rumbles with it. */
  addShake(amount: number) { if (!this.reduceMotion) { this.shake = Math.min(1.6, this.shake + amount); rumble(amount); } }
  /** A full-frame flash (0..1) that fades over ~0.3 s. */
  addFlash(amount: number, color = 0xffffff) {
    if (this.reduceMotion) return;
    this.flash = Math.min(0.85, this.flash + amount);
    (this.gradePass.uniforms.uFlashColor.value as THREE.Color).set(color);
  }

  /** Resolve the current screen in with a digital dissolve (skipped for reduced motion). */
  materialize() { if (!this.reduceMotion) this.materializeT = 1; }

  start() {
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Tooling: render `seconds` of frames synchronously at a fixed step
   * (screenshots and checks while the page's own frame loop is throttled). */
  advance(seconds: number, fps = 60) {
    const n = Math.max(1, Math.round(seconds * fps));
    for (let i = 0; i < n; i++) this.frame(1 / fps);
    this.delta();
  }

  /** Seconds since the previous call (0 on the first). */
  private delta() {
    const now = performance.now();
    const d = this.lastFrame ? (now - this.lastFrame) / 1000 : 0;
    this.lastFrame = now;
    return d;
  }

  private frame(fixedDt?: number) {
    if (this.lost || (fixedDt === undefined && document.hidden)) return;
    const raw = fixedDt ?? this.delta();
    const dt = Math.min(raw, 1 / 20);
    // Animation steps are capped so a stall never teleports anything; clocks that
    // must keep wall time (a battle's block timer) read this instead.
    this.realDt = Math.min(raw, 0.25);
    this.elapsed += dt;
    const screen = this.screen;
    if (!screen) return;
    screen.update(dt, this.elapsed);
    const covered = (screen.occluded || screen.atRest) && !this.needsDraw && !this.captureCb && fixedDt === undefined;
    if (!covered && fixedDt === undefined && this.look === 'modern' && this.perf.sample(raw)) this.resize();

    // Ease bloom toward the screen's preference.
    const b = this.bloomPass;
    const modern = this.look === 'modern';
    b.strength += (this.bloomTarget.strength * (modern ? 0.8 : 1) - b.strength) * Math.min(1, dt * 3);
    b.radius += (this.bloomTarget.radius - b.radius) * Math.min(1, dt * 3);
    b.threshold += (Math.max(this.bloomTarget.threshold, modern ? 0.82 : 0) - b.threshold) * Math.min(1, dt * 3);
    this.streakPass.strength += (this.streakTarget - this.streakPass.strength) * Math.min(1, dt * 3);

    // Keep transitions and idle tours on time while an opaque title covers the galaxy.
    this.flash *= Math.exp(-dt * 9);
    this.materializeT = Math.max(0, this.materializeT - this.realDt / 0.75);
    if (covered) { this.shake = 0; return; }
    this.needsDraw = false;

    // Shake: offset the camera for the render only, then restore.
    const cam = screen.camera;
    let restore: THREE.Vector3 | null = null;
    if (this.shake > 0.001) {
      restore = this.beforeShake.copy(cam.position);
      const s = this.shake * this.shake;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      this.shake *= Math.exp(-dt * 7);
    }
    this.gradePass.uniforms.uMaterialize.value = this.materializeT * this.materializeT * (3 - 2 * this.materializeT);
    this.gradePass.uniforms.uTime.value = this.reduceMotion ? 0 : this.elapsed;
    this.gradePass.uniforms.uFlash.value = this.flash;
    this.renderer.info.reset();
    this.draw(screen, dt);
    const info = this.renderer.info, st = this.stats;
    st.calls = info.render.calls; st.triangles = info.render.triangles; st.points = info.render.points; st.lines = info.render.lines;
    st.textures = info.memory.textures; st.geometries = info.memory.geometries;
    st.width = this.canvas.width; st.height = this.canvas.height;
    if (this.captureCb) { const cb = this.captureCb; this.captureCb = null; this.canvas.toBlob((b) => cb(b), 'image/png'); }
    if (restore) cam.position.copy(restore);
  }

  private draw(screen: Screen, dt: number) {
    const { renderer, sceneTarget, lightTarget, displayTarget } = this;
    const lens = sceneTarget.depthTexture && this.focusPass?.prepare(
      sceneTarget.depthTexture, screen.camera, screen.focalDepth, dt, this.reduceMotion);
    sceneTarget.resolveDepthBuffer = !!lens;
    renderer.setRenderTarget(sceneTarget);
    renderer.render(screen.scene, screen.camera);
    let source = sceneTarget;
    if (this.bloomPass.enabled || !this.compact) {
      // Both passes read the resolved scene, writing to the separate light target.
      (lens || this.sanitizePass).render(renderer, lightTarget, source, dt, false);
      source = lightTarget;
    }
    // Both light effects add into the sanitized image itself.
    if (this.streakPass.enabled && this.streakPass.strength > 0.001) this.streakPass.render(renderer, displayTarget, source);
    if (this.bloomPass.enabled) this.bloomPass.render(renderer, displayTarget, source, dt, false);
    if (!this.compact) {
      // The film grade needs neighbours in display space for the unsharp mask.
      this.outputPass.render(renderer, displayTarget, source, dt, false);
      source = displayTarget;
    }
    this.gradePass.render(renderer, sceneTarget, source, dt, false);
  }
}
