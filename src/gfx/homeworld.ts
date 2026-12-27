/** Foreground for the command screen. Ship sockets, foundations and process
 * effects use the same local coordinates as the hull recipes. */
import * as THREE from 'three';
import { Hull, C, paint, ink } from './hull/kit';
import { getHullModel, hullFxMaterial, type HullUniforms } from './hull/model';
import { hullGeometry, RECIPES } from './hull/recipes';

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
}
type Flight = 'home' | 'preview' | 'away' | 'returning';
type Subject = {
  data: HomeModel;
  root: THREE.Group;
  span: number;
  jets: THREE.Mesh[];
  moving?: THREE.Mesh;
  impact?: THREE.Mesh;
  from: THREE.Vector3;
  now: THREE.Vector3;
  progress: number;
};

// Local x and mirrored z for the engine outlets, including the length of the bell.
const outlets = [
  [], [-1.18, .74], [-1.45, .28], [-.64, .66], [-1.13, .15],
  [-1.04, .07], [-.5, .1], [-.69, .42],
];

// Homeworld sees these four hulls close up. Fit the hardware directly into
// their normal recipes so even the lit windows share the hull's draw call.
function fitOut(type: number) {
  const h = new Hull(false);
  RECIPES[type](h);
  const dark = paint(C.deep), steel = paint(C.grey), light = paint(C.pearl);
  const blue = ink('cyan'), gold = ink('amber');
  if (type === 1) {
    // Recessed command gallery, armoured prow, illuminated dorsal crest.
    h.box([-.32,.39,0],[.38,.11,.34],dark,{chamfer:.025});
    h.box([-.34,.46,0],[.33,.05,.32],light,{chamfer:.02});
    h.fin([[-.71,.73],[-.55,.74],[-.54,.7],[-.7,.69]],0,.055,gold);
    h.tube([-1.17,0,0],.175,.102,12,dark);
    h.tube([-1.19,0,0],.181,.022,12,blue);
    h.box([.43,.188,0],[.81,.045,.1],dark,{rot:[0,0,-.175],chamfer:.01});
    h.box([.47,.203,0],[.57,.022,.03],gold,{rot:[0,0,-.175]});
    h.pair(s => {
      for (let i=0;i<4;i++) h.lamp([-.444+.08*i,.39,.172*s],[.055,.038,.012],'cyan');
      // Hull plating follows the taper. Windows in the near-side belt are
      // inset in a dark rail to stay readable against the bright armour.
      h.box([.075,.035,.308*s],[.97,.09,.16],dark,{rot:[0,.215*s,0]});
      for (let i=0;i<6;i++) h.lamp([-.31+.137*i,.038,(.473-.03*i)*s],[.064,.03,.029],i%3?'cyan':'amber');
      h.box([-.218,.212,.258*s],[.39,.05,.12],steel,{rot:[-.33*s,.12*s,-.1],chamfer:.016});
      for (let i=0;i<3;i++) h.box([-.332+i*.073,.242-i*.007,.26*s],[.034,.014,.073],dark,{rot:[-.33*s,0,-.1]});
      h.box([-.92,.05,.355*s],[.26,.15,.09],steel,{chamfer:.025});
      for (let i=0;i<3;i++) h.box([-.996+.074*i,.085,.405*s],[.036,.077,.012],dark);
      // Reinforced drive bells with luminous collars and cooling fins.
      const z = .74*s;
      h.tube([-1.065,0,z],.155,.21,12,dark,.168);
      h.tube([-1.12,0,z],.165,.036,12,blue);
      h.tube([-.98,0,z],.177,.045,12,steel);
      h.tube([-.816,0,z],.156,.28,10,steel);
      for (let i=0;i<4;i++) h.tube([-.88+.05*i,0,z],.166+i*.004,.021,10,dark);
      h.box([-.44,.136,z],[.26,.05,.1],dark);
      h.lamp([-.44,.163,z],[.18,.014,.042],'amber');
      h.tube([-.15,0,z],.11,.137,10,steel,.086);
    });
  } else if (type === 3) {
    h.pair(s => {
      const z = .66*s;
      h.tube([-.5,0,z],.1,.16,8,dark);
      h.tube([-.48,0,z],.103,.028,8,blue);
      h.stripe(.04,-.21,.2*s,.05,.6*s,.045,'trimDark');
      h.box([-.05,.071,z],[.35,.045,.08],steel);
      h.lamp([.02,.097,z],[.12,.022,.042],'amber');
    });
  } else if (type === 14) {
    // Breaker teeth, extraction collar and a beacon above the derrick.
    h.cyl([0,.35,0],.22,.33,.08,10,dark);
    h.ring(10,a => h.box([.33*Math.cos(a),.364,.33*Math.sin(a)],[.12,.1,.12],steel,{rot:[0,-a,0]}));
    h.ring(3,a => h.box([.38*Math.cos(a),.83,.38*Math.sin(a)],[.155,.095,.13],dark,{rot:[0,-a,0]}),Math.PI/6);
    h.cyl([0,1.16,0],.13,.1,.065,10,gold);
    h.cyl([0,1.54,0],.055,.1,.12,8,dark);
    h.gem([0,1.62,0],.044,gold);
  } else {
    // Braced stack, heat exchangers and pressure bands on the tanks.
    for (const y of [1,1.31,1.49]) h.cyl([-.4,y,-.2],.127,.127,.053,10,steel);
    for (let i=0;i<5;i++) h.box([-.27+.086*i,.958,.11],[.047,.08,.34],dark);
    h.pair(s => {
      for (const y of [.41,.713]) h.cyl([.45,y,.34*s],.235,.235,.042,10,dark);
      h.cyl([.45,.91,.34*s],.061,.09,.067,8,steel);
    });
    for (const x of [-.38,-.15,.08]) h.box([x,.58,.383],[.016,.14,.011],dark);
  }
  return h.build();
}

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
  gl_FragColor = vec4(steel + tint * (light+.11*glow), max(edge, .7*stripe+.25*glow));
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
  private fittings = new Map<number, THREE.BufferGeometry>();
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
    const mat = this.material((pad ? 'pad' : plume ? 'vapor' : 'jet') + color, () => new THREE.ShaderMaterial({
      uniforms: { tint: { value: new THREE.Color(color) }, clock: this.clock, plume: { value: +plume } },
      transparent: true, depthWrite: false,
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
        uniform float clock, plume;
        void main(){
          vec2 p=uv0*2.-1.;
          ${code}
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    return new THREE.Mesh(this.quad, mat);
  }

  private create(data: HomeModel, geometry: THREE.BufferGeometry): Subject {
    const { x, y, size, type, built, online, site } = data;
    const fleet = type <= 13, active = built && online && !site;
    const state = site ? 'site' : !built ? 'building' : active ? 'active' : 'idle';
    const mat = this.material(state, () => {
      // All player hulls share an atlas. Use the raw recipe geometry below
      // to keep fittings aligned and skip per-type portrait rasterisation.
      const m = hullFxMaterial(getHullModel(1, 'player'));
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
    hull.rotation.set(fleet && !data.onPad ? .58 : .4, fleet ? .24 : -.4, 0);
    const box = new THREE.Box3().setFromObject(hull, true);
    const ext = box.getSize(new THREE.Vector3());
    hull.position.copy(box.getCenter(new THREE.Vector3())).negate();
    root.add(hull);
    root.matrixAutoUpdate = false;
    const now = new THREE.Vector3(x, y, size);
    const s: Subject = { data, root, span: Math.max(ext.x, ext.y), now, from: now.clone(), progress: 1, jets: [] };
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const bounds = geometry.boundingBox!;
    const dims = bounds.getSize(new THREE.Vector3());
    const amber = 0xff9d35, aqua = 0x43ffdb, violet = 0xbc7cff;
    const color = site ? aqua : !built ? amber : !active ? 0x607385 : type >= 20 ? violet : aqua;
    if (!fleet || data.onPad || site || !built) {
      const pad = this.effect(deck, color);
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
    } else if (active && !data.onPad && outlets[type]) {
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
      if ([1,3,14,15].includes(type) && !this.fittings.has(type)) this.fittings.set(type, fitOut(type));
      const geometry = this.fittings.get(type) ?? hullGeometry(type, false);
      if (!geometry || model.size <= 0 || !Number.isFinite(model.x + model.y + model.size) || next.has(id)) continue;
      let s = this.subjects.get(id);
      const prev = s?.data;
      if (!s || !prev || prev.type !== type || prev.online !== model.online || prev.built !== model.built || prev.site !== model.site || prev.onPad !== model.onPad) {
        s = this.create(model, geometry);
      } else if (!resized && !model.onPad && type <= 13 && flight !== this.flight && (prev.x !== model.x || prev.y !== model.y)) {
        s.from.copy(s.now);
        s.progress = 0;
      }
      s.data = { ...model };
      next.set(id, s);
    }
    for (const [id, s] of this.subjects) if (next.get(id) !== s) s.root.removeFromParent();
    this.subjects = next;
    this.layer.visible = !!next.size;
    this.flight = flight;
  }

  update(camera: THREE.PerspectiveCamera, dt: number, time: number, reduced: boolean) {
    if (!this.subjects.size) return;
    const w = innerWidth, h = innerHeight;
    const snap = reduced || this.width !== w || this.height !== h;
    this.width = w;
    this.height = h;
    const t = this.clock.value = reduced ? 0 : time;
    const depth = 10, pixel = 2 * depth / (h * camera.projectionMatrix.elements[5]);
    for (const s of this.subjects.values()) {
      const { data, root, from, now, moving, impact } = s;
      const p = s.progress = snap ? 1 : Math.min(1, s.progress + dt / 1.25);
      const ease = p * p * (3 - 2 * p), boost = 4 * p * (1 - p);
      now.set(data.x, data.y, data.size);
      if (p < 1) now.lerp(from, 1 - ease);
      const arc = Math.min(now.y * .22, Math.abs(data.x - from.x) * .12) * boost;
      const hover = data.type <= 7 && data.built && data.online && !data.site && !data.onPad && !reduced;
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
    this.subjects.clear();
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
    for (const geometry of this.fittings.values()) geometry.dispose();
    this.fittings.clear();
    this.quad.dispose();
    this.cradle.dispose();
    this.ring.dispose();
    this.frame.dispose();
  }
}
