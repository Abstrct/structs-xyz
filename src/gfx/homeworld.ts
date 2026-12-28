/** Foreground for the command screen. Ship sockets, foundations and process
 * effects use the same local coordinates as the hull recipes. */
import * as THREE from 'three';
import { getHullModel, hullFxMaterial, type HullUniforms } from './hull/model';
import { hullGeometry } from './hull/recipes';

export interface HomeModel {
  id: string;
  type: number;
  built: boolean;
  online: boolean;
  /** Projected centre and longest dimension of the hull in viewport CSS pixels. */
  x: number;
  y: number;
  size: number;
  site?: boolean;
  onPad?: boolean;
  /** Generic fleet marker. Its paint conveys the observed state, not allegiance. */
  contact?: 'neutral' | 'enemy';
  /** Fraction of today's confirmed steps. Omit when the day is unknown. */
  progress?: number;
  working?: boolean;
  commissioned?: boolean;
}
type Flight = 'home' | 'preview' | 'away' | 'returning';
type Subject = {
  data: HomeModel;
  root: THREE.Group;
  hull: THREE.Mesh;
  heading: number;
  span: number;
  jets: THREE.Mesh[];
  moving?: THREE.Mesh;
  impact?: THREE.Mesh;
  pad?: THREE.ShaderMaterial;
  from: THREE.Vector3;
  now: THREE.Vector3;
  progress: number;
};

// Local x and mirrored z for the engine outlets, including the length of the bell.
const outlets = [
  [], [-1.282, .744], [-1.47, .275], [-.69, .66], [-1.13, .15],
  [-1.04, .122], [-.5, .24], [-.86, .46],
];

// Four columns with head braces, top and bottom rails. One shared line draw.
function scaffold() {
  const v: number[] = [];
  for (const a of [-.5, .5]) for (const b of [-.5, .5]) {
    v.push(a,-.5,b, a,.5,b,  -.5,a,b, .5,a,b,  a,b,-.5, a,b,.5);
    v.push(a,.25,b, a*.55,.5,b,  a,.25,b, a,.5,b*.55);
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
}

// The deck is a single foreshortened surface. Its dark centre grounds the
// hull even without a shadow map. Keep thin markings filtered at phone scale.
const deck = `
  float r = length(p);
  float w = max(.007, fwidth(r));
  float a = atan(p.y, p.x + 0.00001);
  float tick = smoothstep(.48, .82, cos(12.*a));
  float band = 1.-smoothstep(0.,w+.018,abs(r-.79));
  float stripe = 1.-smoothstep(0.,w+.006,abs(r-.89));
  float edge = 1.-smoothstep(.81,.85,r);
  float glow = exp(-12.*abs(r-.79));
  float light = band * (.18+tick) + stripe*.29;
  vec3 steel = vec3(.008,.016,.035) * (1.+2.*smoothstep(.52,.75,r));
  // A bank of lights on the near lip. Only confirmed steps fill it.
  float arc = (a+2.42)*.4;
  float gauge = step(0.,fill)*step(0.,arc)*step(arc,1.)*(1.-smoothstep(.02,.05+w,abs(r-.88)));
  float lit = gauge * (1.-smoothstep(fill-.009,fill+.009,arc));
  vec3 col = steel + tint * (light+.11*glow);
  col += vec3(.03,.66,.86)*lit + vec3(.24,.95,.78)*flare*glow;
  gl_FragColor = vec4(col, max(edge, max(gauge,.7*stripe+.25*glow)));
`;
// A contact is a fleet symbol in a plot ring, not a scan of the visitor's loadout.
const contact = `
  float r=length(p);
  float arc=atan(p.y,p.x+.00001);
  float w=max(.015,fwidth(r));
  float line=1.-smoothstep(.012,.024+w,abs(r-.86));
  float tick=smoothstep(.6,.9,cos(4.*arc));
  float scan=pow(.5+.5*cos(arc+clock*1.6),10.);
  gl_FragColor=vec4(tint*((.16+tick+scan)*line+.23*scan*(1.-smoothstep(.42,.89,r))),1.);
`;
// Anchored at the mouth of a nozzle or stack. Two filaments in a softer
// envelope; the stacks widen in the updraft, exhaust narrows downstream.
const gas = `
  float u = uv0.y;
  float a = u*18.-clock*4.;
  float x = p.x + plume*.19*u*sin(a*.5);
  float d = abs(x)/mix((.38-.27*u)*(1.+.24*sin(2.*a)),.32+.4*u,plume);
  float fall = (1.-u)*(1.-u);
  float core = exp(-d*d*3.)*(1.+.18*sin(a));
  float halo = exp(-d*d*.63)*.48;
  float filaments = exp(-abs(d-.43)*12.)*(.45+.24*cos(a));
  vec3 color = mix(tint,vec3(.085,.28,1.),(1.-plume)*smoothstep(.0,.67,u));
  gl_FragColor = vec4((color*(core+halo+filaments)+.42*core)*fall, 1.);
`;

export class HomeModels {
  private layer = new THREE.Group();
  private subjects = new Map<string, Subject>();
  private flight: Flight = 'home';
  private width = 0;
  private height = 0;
  private clock = { value: 0 };
  private quad = new THREE.PlaneGeometry();
  private cradle = new THREE.CylinderGeometry(.28, .43, .17, 10);
  private ring = new THREE.TorusGeometry(1, .065, 5, 28);
  private frame = scaffold();
  private materials = new Map<string, THREE.Material>();

  constructor(scene: THREE.Scene) {
    // Low sunset to the right of the landing apron, cold fill from the open sky.
    const sun = new THREE.DirectionalLight(0xffcd96, 3.5);
    sun.position.set(5, 2, -4);
    const sky = new THREE.DirectionalLight(0xd8e8ff, 2.35);
    sky.position.set(-3, 6, 4);
    this.layer.add(new THREE.HemisphereLight(0xd3eaff, 0x40354e, .88), sun, sky);
    this.layer.visible = false;
    scene.add(this.layer);
  }

  private material(key: string, make: () => THREE.Material) {
    let m = this.materials.get(key);
    if (!m) this.materials.set(key, m = make());
    return m;
  }

  private effect(code: string, color: number, plume = false) {
    const pad = code === deck;
    const make = () => new THREE.ShaderMaterial({
      uniforms: { tint: { value: new THREE.Color(color) }, clock: this.clock, plume: { value: +plume },
        fill: { value: -1 }, flare: { value: 0 } },
      transparent: true, depthWrite: false,
      side: code === gas && !plume ? THREE.DoubleSide : THREE.FrontSide, forceSinglePass: true,
      blending: pad ? THREE.NormalBlending : THREE.AdditiveBlending,
      vertexShader: `
        varying vec2 uv0;
        void main(){
          uv0=uv;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `
        varying vec2 uv0;
        uniform vec3 tint;
        uniform float clock, plume, fill, flare;
        void main(){
          vec2 p=uv0*2.-1.;
          ${code}
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    // Deck readouts are per hull, including where adjacent guns have identical paint.
    const mat = pad ? make() : this.material((code === contact ? 'ring' : plume ? 'vapor' : 'jet') + color, make);
    return new THREE.Mesh(this.quad, mat as THREE.ShaderMaterial);
  }

  private create(data: HomeModel, geometry: THREE.BufferGeometry): Subject {
    const { x, y, size, type, built, online, site } = data;
    const fleet = type <= 13, active = built && online && !site;
    const state = data.contact || (site ? 'site' : !built ? 'building' : active ? 'active' : 'idle');
    const mat = this.material(state, () => {
      // All player hulls share an atlas. Use the raw recipe geometry below
      // to keep fittings aligned and skip per-type portrait rasterisation.
      const m = hullFxMaterial(getHullModel(1, data.contact || 'player'));
      const u = m.userData.hull as HullUniforms;
      u.uTime = this.clock;
      m.onBeforeRender = () => {};
      u.uBounce.value.setRGB(.06, .16, .23);
      u.uShade.value = active ? .87 : .5;
      u.uRimStrength.value = active ? .73 : .34;
      u.uHolo.value = site ? 1 : built ? 0 : .65;
      m.emissiveIntensity = active ? 1.4 : .1;
      m.transparent = !!site || !built;
      m.opacity = site ? .56 : 1;
      return m;
    });
    const root = new THREE.Group();
    const hull = new THREE.Mesh(geometry, mat);
    hull.rotation.set(fleet && !data.onPad ? .58 : .4, data.contact ? Math.PI-.24 : fleet ? .24 : -.4, 0);
    const box = new THREE.Box3().setFromObject(hull, true);
    const ext = box.getSize(new THREE.Vector3());
    hull.position.copy(box.getCenter(new THREE.Vector3())).negate();
    root.add(hull);
    root.matrixAutoUpdate = false;
    const now = new THREE.Vector3(x, y, size);
    const s: Subject = { data, root, hull, heading: hull.rotation.y, span: Math.max(ext.x, ext.y),
      now, from: now.clone(), progress: 1, jets: [] };
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const bounds = geometry.boundingBox!;
    const dims = bounds.getSize(new THREE.Vector3());
    const amber = 0xff9d35, aqua = 0x43ffdb, violet = 0xbc7cff;
    const color = site ? aqua : !built ? amber : !active ? 0x607385 : type >= 20 ? violet : aqua;
    if (data.contact) {
      const plot = this.effect(contact, data.contact === 'enemy' ? 0xff453d : amber);
      plot.scale.set(1.46*s.span,1.05*s.span,1);
      plot.position.z = -s.span*.6;
      root.add(plot);
    } else if (!fleet || data.onPad || site || !built) {
      const pad = this.effect(deck, color);
      s.pad = pad.material;
      const d = Math.max(dims.x, dims.z) * 1.47;
      pad.scale.set(d, d, 1);
      pad.rotation.x = -Math.PI / 2;
      pad.position.y = bounds.min.y - (type === 16 || type === 17 ? .15 : .005);
      pad.renderOrder = -1;
      if (data.onPad && fleet) {
        const dock = new THREE.Mesh(this.cradle, this.material('dock', () =>
          new THREE.MeshStandardMaterial({ color: 0x566683, metalness: .3 })));
        pad.position.y -= .14;
        dock.position.y = pad.position.y + .085;
        hull.add(dock);
      }
      hull.add(pad);
    }
    if (site || !built) {
      const lines = new THREE.LineSegments(this.frame, this.material('frame' + color, () =>
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: .64 })));
      lines.scale.copy(dims).multiplyScalar(1.06);
      bounds.getCenter(lines.position);
      lines.renderOrder = 1;
      hull.add(lines);
    } else if (active && !data.onPad && !data.contact && outlets[type]) {
      const [end, z] = outlets[type];
      for (const side of [-1, 1]) {
        const jet = this.effect(gas, 0x42d9ff);
        jet.rotation.z = Math.PI / 2;
        jet.position.set(end, type === 4 ? -.02 : 0, side * z);
        jet.scale.x = .19 * s.span;
        hull.add(jet);
        s.jets.push(jet);
      }
    } else if (active && (type === 15 || type === 21)) {
      const stack = (x: number, y: number, z: number, width: number) => {
        const glow = this.effect(gas, violet, true);
        glow.position.set(x, y + .36, z);
        glow.scale.set(width, .72, 1);
        hull.add(glow);
      };
      if (type === 15) stack(-.4, 1.55, -.2, .54);
      else { stack(-.42, 1.18, -.28, .93); stack(.05, 1.06, -.48, .8); }
    } else if (active && (type === 14 || type === 20 || type === 22)) {
      const drill = type === 14;
      const band = new THREE.Mesh(this.ring, this.material('band' + type, () =>
        new THREE.MeshBasicMaterial({ color: new THREE.Color(drill ? amber : violet).multiplyScalar(2) })));
      band.rotation.x = Math.PI / 2;
      band.scale.setScalar(drill ? .17 : type === 20 ? .32 : .66);
      band.position.y = type === 20 ? .9 : 1.3;
      hull.add(band);
      s.moving = band;
      if (drill) {
        const impact = this.effect(gas, amber, true);
        impact.position.z = .1;
        impact.scale.x = .85;
        s.impact = impact;
        hull.add(impact);
      }
    }
    this.layer.add(root);
    return s;
  }

  set(models: HomeModel[], flight: Flight) {
    const next = new Map<string, Subject>();
    const resized = innerWidth !== this.width || innerHeight !== this.height;
    for (const model of models) {
      const { type, id } = model;
      const geometry = hullGeometry(type, false);
      if (!geometry || model.size <= 0 || !Number.isFinite(model.x + model.y + model.size) || next.has(id)) continue;
      let s = this.subjects.get(id);
      const prev = s?.data;
      if (!s || !prev || prev.type !== type || prev.online !== model.online || prev.built !== model.built || prev.site !== model.site || prev.onPad !== model.onPad || prev.contact !== model.contact) {
        s = this.create(model, geometry);
        if (!prev && !model.contact && type <= 7 && !model.onPad && flight === 'returning') {
          s.from.set(model.x-model.size*.27,model.y,model.size*.46);
          s.heading = -1.3;
          s.progress = 0;
        }
      } else if (!resized && !model.onPad && type <= 7 && flight !== this.flight && (prev.x !== model.x || prev.y !== model.y || flight === 'away')) {
        s.from.copy(s.now);
        s.heading = s.hull.rotation.y;
        // Inbound ships turn toward the camera, bringing the bow into view.
        if (this.flight === 'away' && s.heading > 2) s.heading -= 2*Math.PI;
        s.progress = 0;
      }
      if (model.built && !model.site && (model.commissioned && !prev?.commissioned || prev && !prev.built)) {
        s.progress = 0;
      }
      if (s.pad) s.pad.uniforms.fill.value = model.progress ?? -1;
      s.data = { ...model };
      next.set(id, s);
    }
    for (const [id, s] of this.subjects) if (next.get(id) !== s) {
      s.root.removeFromParent();
      s.pad?.dispose();
    }
    this.subjects = next;
    this.layer.visible = !!next.size;
    this.flight = flight;
  }

  update(camera: THREE.PerspectiveCamera, dt: number, time: number, reduced: boolean) {
    if (!this.subjects.size) return;
    const w = innerWidth, h = innerHeight;
    const snap = reduced || !!this.width && (this.width !== w || this.height !== h);
    this.width = w;
    this.height = h;
    const t = this.clock.value = reduced ? 0 : time;
    const depth = 10, pixel = 2 * depth / (h * camera.projectionMatrix.elements[5]);
    for (const s of this.subjects.values()) {
      const { data, root, from, now, moving, impact } = s;
      const p = s.progress = snap ? 1 : Math.min(1, s.progress + dt / 1.25);
      const ease = p * p * (3 - 2 * p), boost = 4 * ease * (1 - ease);
      now.set(data.x, data.y, data.size);
      if (p < 1) now.lerp(from, 1 - ease);
      // The distant lane dips below the outbound formation during a preview.
      const arc = Math.min(now.y * .22, Math.abs(data.x - from.x) * .16) * boost * (data.contact ? -1.25 : 1);
      const hover = data.type <= 7 && data.built && data.online && !data.site && !data.onPad && !reduced;
      if (s.pad) s.pad.uniforms.flare.value = 1.3*boost + (data.working ? .42+.35*Math.sin(t*3) : 0);
      if (data.type <= 7 && !data.contact && !data.onPad && !data.site) {
        const heading = this.flight === 'away' ? Math.PI-.24 : .24;
        s.hull.rotation.y = s.heading + (heading-s.heading)*ease;
        s.hull.rotation.z = .19*boost*(1-2*ease);
      }
      const bob = hover ? Math.sin(t * 1.36 + data.type) * .012 : 0;
      const x = (now.x - w * .5) * pixel, y = (h * .5 - now.y + arc + bob * now.z) * pixel;
      const k = now.z * pixel / s.span;
      // Shear along the view ray, so even a ship at a far edge keeps its
      // silhouette and stays centred on its DOM hit target.
      root.matrix.set(
        k, 0, -x * k / depth, x,
        0, k, -y * k / depth, y,
        0, 0, k, camera.position.z - depth,
        0, 0, 0, 1,
      );
      root.matrixWorldNeedsUpdate = true;
      for (const jet of s.jets) {
        jet.scale.y = s.span * (.24 + .02 * Math.sin(9 * t) + .46 * boost);
        jet.position.x = outlets[data.type][0] - jet.scale.y * .5;
      }
      if (moving) {
        if (impact) {
          const stroke = .5 - .5 * Math.cos(t * 3.5);
          moving.position.y = 1.06 - .68 * stroke;
          impact.scale.y = .15 + .55 * stroke ** 4;
          impact.position.y = .33 + impact.scale.y * .5;
        } else moving.rotation.x = Math.PI / 2 + .68 * Math.sin(t * 1.75);
      }
    }
  }

  dispose() {
    this.layer.removeFromParent();
    this.layer.clear();
    for (const s of this.subjects.values()) s.pad?.dispose();
    this.subjects.clear();
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
    this.quad.dispose();
    this.cradle.dispose();
    this.ring.dispose();
    this.frame.dispose();
  }
}
