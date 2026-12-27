/* A droid in the world: built once per PFP (shared geometry and textures, freed when nobody has
 * worn that PFP for a while), posed every frame. Walkers swing their legs in a gait their body
 * family picks, and whichever foot is lower stays on the floor; hover bodies bob and bank. Talking
 * nods the head and pulses the lit parts; stamps play an emote that blends in and out. On software
 * GL, far away, or past a crowd's full-detail count, the droid is its flat PFP bust on a sprite. */
import * as THREE from 'three';
import { enamel } from '../enamel';
import { droidSpec, pfpAttrs, HOVERS, AURA_COLOR, type DroidSpec, type PfpAttrs } from '../../data/droidParts';
import { BONES, buildDroidGeometry, skinnedDroid, type DroidGeometry, type DroidRig, type BoneName } from './droid';
import { loadBust, paintSkin } from './skin';

export type Emote = 'wave' | 'bow' | 'cheer' | 'shrug' | 'point' | 'sit' | 'yes' | 'no';
export const EMOTES: Emote[] = ['wave', 'bow', 'cheer', 'shrug', 'point', 'sit', 'yes', 'no'];
const EMOTE_TIME: Record<Emote, number> = { wave: 2.2, bow: 1.8, cheer: 2.2, shrug: 1.8, point: 2.2, sit: 6, yes: 1.6, no: 1.6 };
const FADE_OUT = 0.35;

/* ── The shared builds: one per PFP, counted, the unused ones freed oldest first ── */

interface Built { bustTex: THREE.CanvasTexture; model?: DroidGeometry & ReturnType<typeof paintSkin> }
interface Entry { p: Promise<Built>; refs: number }
const cache = new Map<string, Entry>();
const idle: string[] = [];
/** Builds kept with nobody wearing them (a Mirror session or a deck switch comes back to them). */
const KEEP_IDLE = 24;

function acquire(spec: DroidSpec): Promise<Built> {
  const key = spec.key;
  let e = cache.get(key);
  if (!e) {
    const entry: Entry = { refs: 0, p: loadBust(spec).then(bustTex => ({ bustTex })) };
    // A failure isn't kept: the next droid in this PFP tries again.
    entry.p.catch(() => { if (cache.get(key) === entry) cache.delete(key); });
    cache.set(key, entry);
    e = entry;
  }
  e.refs++;
  const i = idle.indexOf(key);
  if (i >= 0) idle.splice(i, 1);
  return e.p;
}

function release(key: string) {
  const e = cache.get(key);
  if (!e) return;
  e.refs = Math.max(0, e.refs - 1);
  if (e.refs) return;
  idle.push(key);
  while (idle.length > KEEP_IDLE) {
    const k = idle.shift()!;
    const old = cache.get(k);
    if (!old || old.refs) continue;
    cache.delete(k);
    old.p.then(({ model, bustTex }) => {
      bustTex.dispose();
      if (model) { model.geometry.dispose(); model.map.dispose(); model.emissive.dispose(); }
    }).catch(() => { /* never built */ });
  }
}

const ringGeo = new THREE.RingGeometry(0.36, 0.46, 24);
ringGeo.rotateX(-Math.PI / 2);
const discGeo = new THREE.CircleGeometry(0.36, 24);
discGeo.rotateX(-Math.PI / 2);

export interface ActorOpts {
  /** Far-away/low-end: never build the 3D droid, keep the sprite. */
  lite?: boolean;
  seed?: string;
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k;

export class DroidActor {
  readonly group = new THREE.Group();
  spec: DroidSpec;
  mesh: THREE.SkinnedMesh | null = null;
  rig: DroidRig | null = null;
  private material: THREE.MeshStandardMaterial | null = null;
  private sprite: THREE.Sprite | null = null;
  private ring: THREE.Mesh;
  private disc: THREE.Mesh;
  private ringMat: THREE.MeshBasicMaterial;
  private discMat: THREE.MeshBasicMaterial;
  private disposed = false;
  private token = 0;
  private held: string | null = null;
  private faded = false;

  /** Ground speed this frame (m/s); the owner sets it. */
  speed = 0;
  /** How hard it is turning (rad/s), for hover banking. */
  turn = 0;
  /** 0..1, decays: set to 1 when a line is spoken. */
  talk = 0;
  /** Head yaw toward someone (radians, relative to the body), or null to idle. */
  look: number | null = null;
  dim = false;
  private emote: { name: Emote; t: number } | null = null;
  private phase = 0;
  private headYaw = 0;
  private readonly seedT: number;

  constructor(attrs: PfpAttrs | string | null | undefined, private opts: ActorOpts = {}) {
    this.spec = droidSpec(typeof attrs === 'object' && attrs && 'head' in attrs ? attrs as PfpAttrs : pfpAttrs(attrs as string, opts.seed));
    this.seedT = [...(opts.seed || this.spec.key)].reduce((a, c) => a + c.charCodeAt(0), 0) % 100;
    const aura = new THREE.Color(AURA_COLOR[this.spec.aura]);
    this.ringMat = new THREE.MeshBasicMaterial({ color: aura, transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false });
    this.discMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false });
    this.ring = new THREE.Mesh(ringGeo, this.ringMat);
    this.disc = new THREE.Mesh(discGeo, this.discMat);
    this.ring.position.y = 0.012; this.disc.position.y = 0.01;
    this.ring.renderOrder = 1;
    this.group.add(this.disc, this.ring);
    void this.load();
  }

  get height() { return this.rig?.frame.height ?? 1.7; }
  get hovers() { return HOVERS(this.spec.gait); }

  /** Change the PFP (the builder, or a portrait update on chain). */
  setAttrs(attrs: PfpAttrs) {
    const spec = droidSpec(attrs);
    if (spec.key === this.spec.key) return;
    this.spec = spec;
    this.ringMat.color.set(AURA_COLOR[spec.aura]);
    void this.load();
  }

  play(e: Emote) { this.emote = { name: e, t: 0 }; }
  get emoting() { return this.emote?.name ?? null; }

  private async load() {
    const my = ++this.token;
    const key = this.spec.key;
    let b: Built | null = null;
    try { b = await acquire(this.spec); } catch { b = null; }
    if (!b) return;
    if (this.disposed || my !== this.token) { release(key); return; }
    if (this.held) release(this.held);
    this.held = key;
    this.setSprite(b.bustTex);
    if (this.opts.lite) return;
    // Don't allocate a skeleton's geometry or paint two atlases for a
    // sprite-only crowd member or a discarded step in the parts picker.
    if (!b.model) {
      const paint = paintSkin(this.spec);
      b.model = { ...paint, ...buildDroidGeometry(this.spec, paint.skin) };
    }
    this.dropMesh();
    this.material = new THREE.MeshStandardMaterial({
      map: b.model.map, emissiveMap: b.model.emissive, emissive: 0xffffff, emissiveIntensity: 1.3,
      vertexColors: true, roughness: 0.38, metalness: 0.36, transparent: this.faded, opacity: this.faded ? 0.35 : 1,
    });
    this.material.onBeforeCompile = enamel;
    const { mesh, rig } = skinnedDroid(b.model, this.material, this.spec.gait);
    this.mesh = mesh; this.rig = rig;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    if (this.sprite) this.sprite.visible = false;
  }

  /** The mesh, its material and its skeleton's bone texture go; the shared geometry stays. */
  private dropMesh() {
    if (this.mesh) { this.mesh.removeFromParent(); this.mesh.skeleton.dispose(); }
    this.material?.dispose();
    this.mesh = null; this.material = null;
  }

  private setSprite(tex: THREE.CanvasTexture) {
    if (!this.sprite) {
      this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
      this.sprite.scale.set(1.1, 1.1, 1);
      this.sprite.position.y = 1.15;
      this.group.add(this.sprite);
    } else (this.sprite.material as THREE.SpriteMaterial).map = tex;
    this.sprite.visible = !this.mesh;
  }

  /** Far droids (or a crowd on a weak device) show the sprite instead of the mesh. */
  setFar(far: boolean) {
    if (!this.mesh) return;
    this.mesh.visible = !far;
    if (this.sprite) this.sprite.visible = far;
  }

  update(dt: number, t: number, reduced = false) {
    this.talk = Math.max(0, this.talk - dt * 0.35);
    const lit = this.dim ? 0.35 : 1;
    this.ringMat.opacity = (0.45 + this.talk * 0.5) * lit;
    if (this.sprite) (this.sprite.material as THREE.SpriteMaterial).opacity = lit;
    if (this.material) {
      this.material.emissiveIntensity = (1.1 + this.talk * 0.65 * (reduced ? 1 : 1 + Math.sin(t * 14))) * lit;
      this.material.opacity = lit;
      // Opaque and see-through compile differently: switch only when it changes.
      if (this.faded !== lit < 1) { this.faded = lit < 1; this.material.transparent = this.faded; this.material.needsUpdate = true; }
    } else this.faded = lit < 1;
    const float = reduced ? 0 : Math.sin(t * 2.2 + this.seedT) * 0.045;
    if (this.sprite?.visible) this.sprite.position.y = 1.15 + (this.hovers ? 0.25 + float : reduced ? 0 : Math.abs(Math.sin(this.phase)) * 0.03);
    const r = this.rig;
    if (!r) { this.phase += dt * this.speed * 6; return; }
    const B = r.bones;
    for (const b of BONES) { B[b].rotation.set(0, 0, 0); B[b].position.copy(r.rest[b]); }

    const w = Math.min(1, this.speed / 1.6), idle = 1 - w;
    const g = r.gait;
    const stride = g === 'heavy' ? 0.75 : g === 'long' ? 1.15 : 0.95;
    this.phase += dt * (this.speed / stride) * Math.PI;
    const hover = HOVERS(g), swing = hover ? 0 : Math.sin(this.phase) * w;
    const breath = reduced ? 0 : idle * Math.sin(t * 1.85 + this.seedT);
    const reverse = g === 'reverse', shinRest = reverse ? -0.22 : 0;

    // The chest lifts inside the hip shell. Keep daylight between the fists
    // and hips, with one elbow cocked and the shoulders turned at rest.
    B.torso.position.y += 0.006 * breath;
    B.torso.rotation.set((hover ? 0.14 : 0.09) * w - 0.02 * breath, 0.095 * idle + 0.1 * swing, -0.026 * idle);
    const elbow = 0.2 + 0.025 * breath;
    B.armL.rotation.set(elbow + swing * 0.52, 0, 0.23);
    B.armR.rotation.set(elbow - swing * 0.52, 0, -0.2);
    B.foreL.rotation.set(-0.71 - 0.04 * breath, 0, -0.17);
    B.foreR.rotation.set(-0.46 - 0.25 * w, 0, 0.11);
    if (hover) {
      B.root.position.y += float;
      B.root.rotation.z = reduced ? 0 : THREE.MathUtils.clamp(-this.turn * 0.14, -0.25, 0.25);
    } else {
      // The knee rolls back through the hip's splay *before* it bends.
      // This gives the boots toe-out without rolling onto their edges.
      const reach = swing * (g === 'heavy' ? 0.44 : g === 'long' ? 0.6 : 0.52);
      // Release the toe just ahead of the swing. Reverse knees lead with
      // the heel instead and need less bend to clear the floor.
      const lift = Math.cos(this.phase + (reverse ? 0 : 0.42)) * w;
      const strideLeg = (thigh: THREE.Bone, shin: THREE.Bone, side: number) => {
        const flex = Math.max(0, side * lift) * (reverse ? -0.77 : 1.35);
        const rest = reverse ? 0.27 : -0.12;
        const splay = side * (0.1 - 0.07 * w);
        thigh.rotation.set(rest + 0.13 * w - side * reach - flex * 0.55, side * 0.16 * idle, splay, 'YXZ');
        shin.rotation.set(shinRest - rest + flex, 0, -splay, 'ZXY');
      };
      strideLeg(B.thighL, B.shinL, 1);
      strideLeg(B.thighR, B.shinR, -1);
    }

    // Glance, hold and return to centre. A conversation takes priority.
    const glance = reduced ? 0 : Math.sin(t * 0.72 + this.seedT);
    const want = this.look ?? 0.26 * glance ** 7 * idle;
    this.headYaw = THREE.MathUtils.damp(this.headYaw, THREE.MathUtils.clamp(want, -1, 1), 7, dt);
    B.head.rotation.y = this.headYaw - B.torso.rotation.y;
    B.head.rotation.x = -0.06 * w + (reduced ? 0 : Math.sin(t * 11 + this.seedT) * 0.07 * this.talk);
    B.head.rotation.z = 0.046 * idle - 0.16 * this.headYaw;

    // Emotes blend over the pose: in over 0.3 s, out over FADE_OUT (walking off cuts a sit short).
    const e = this.emote;
    if (e) {
      e.t += dt;
      const dur = EMOTE_TIME[e.name];
      if (e.name === 'sit' && w > 0.3) e.t = Math.max(e.t, dur - FADE_OUT);
      if (e.t >= dur) this.emote = null;
      else {
        const k = THREE.MathUtils.smoothstep(Math.min(e.t / 0.3, (dur - e.t) / FADE_OUT), 0, 1);
        const wob = Math.sin(e.t * 9);
        const set = (b: BoneName, axis: 'x' | 'y' | 'z', v: number) => { B[b].rotation[axis] = mix(B[b].rotation[axis], v, k); };
        switch (e.name) {
          case 'wave':
            set('armR', 'z', -2.18); set('armR', 'x', 0.42);
            set('foreR', 'z', -0.87 + wob * 0.57); set('foreR', 'x', -0.24);
            set('head', 'z', 0.14); break;
          case 'bow': set('torso', 'x', 0.55); set('head', 'x', 0.35); break;
          case 'cheer': set('armL', 'z', 2.6); set('armR', 'z', -2.6); if (!reduced) B.root.position.y += wob * wob * 0.08 * k; break;
          case 'shrug': set('armL', 'z', 0.5); set('armR', 'z', -0.5); set('foreL', 'x', -1.2); set('foreR', 'x', -1.2); set('head', 'z', 0.25); break;
          case 'point': set('armR', 'x', -1.5); set('foreR', 'x', 0); break;
          case 'sit':
            if (HOVERS(g)) B.root.position.y -= 0.22 * k;
            else { set('thighL', 'x', -1.4); set('thighR', 'x', -1.4); set('shinL', 'x', 1.4 + shinRest); set('shinR', 'x', 1.4 + shinRest); }
            break;
          case 'yes': set('head', 'x', 0.05 + wob * 0.2); break;
          case 'no': B.head.rotation.y += wob * 0.45 * k; break;
        }
      }
    }

    // Boots ride the shin. Their soles are centred 52 mm ahead of the ankle.
    const L = r.frame.legs;
    if (L) {
      const reach = (thigh: THREE.Bone, shin: THREE.Bone) => {
        const angle = thigh.rotation.x + shin.rotation.x, pitch = angle - shinRest, tilt = Math.sin(pitch);
        return L.thigh * Math.cos(thigh.rotation.x) * Math.cos(thigh.rotation.z) + L.shin * Math.cos(angle)
          + L.foot[1] * Math.cos(pitch) + 0.052 * tilt + L.foot[2] * 0.5 * Math.abs(tilt);
      };
      B.root.position.y += Math.max(reach(B.thighL, B.shinL), reach(B.thighR, B.shinR)) - r.frame.hipY;
    }
  }

  dispose() {
    this.disposed = true;
    this.dropMesh();
    if (this.held) { release(this.held); this.held = null; }
    this.ringMat.dispose(); this.discMat.dispose();
    this.sprite?.material.dispose();
    this.group.removeFromParent();
  }
}
