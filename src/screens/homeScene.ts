import * as THREE from 'three';
import { withBase } from '../core/base';
import { HomeModels, type HomeModel } from '../gfx/homeworld';

type Subject = Omit<HomeModel, 'x' | 'y' | 'size' | 'onPad'> & { offshore?: boolean };
export interface View {
  world: HTMLElement;
  flight: Parameters<HomeModels['set']>[1];
  fleet: Subject[];
  pads: Subject[];
  guards: Subject[];
  visitors?: number;
  raided?: boolean;
}

/** The scene uses the engine's normal viewport. Align the deck to the actual
 * playable area including browser safe insets, scroll and text zoom. */
export class HomeScene {
  private models: HomeModels;
  // One point cloud for fixed stars, orbital traffic and highlights on the bay.
  private lights = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    uniforms: { clock: { value: 0 }, viewport: { value: new THREE.Vector4() } },
    vertexShader: `
      uniform vec4 viewport;
      uniform float clock;
      varying vec3 light;
      void main() {
        float id = position.x;
        float phase = id * 2.4;
        float flicker = sin(clock * (1.2 + position.y) + phase);
        vec2 xy = position.yz;
        if (id < 100.) {
          xy.y *= .35;
          light = vec3(.46,.74,1.) * (.52 + .45*flicker);
          gl_PointSize = 2. + xy.x;
        } else if (id < 160.) {
          xy = vec2(.59 + xy.x*.405, .6 + xy.y*.089);
          light = mix(vec3(.2,.68,1.), vec3(1.,.72,.26), smoothstep(.78,.93,xy.x)) * pow(max(0.,flicker),4.);
          gl_PointSize = 6.;
        } else {
          float n = mod(id - 160., 18.), lane = floor((id-160.)/18.);
          xy.x = fract(clock * (.029+.006*lane) + lane*.47) - n*.0016;
          xy.y = .21 + lane*.21 - xy.x*.16;
          light = vec3(.48,.89,1.) * exp(-n*.18) * (n < 1. ? 2.5 : 1.);
          gl_PointSize = n < 1. ? 6. : 2.;
        }
        gl_Position = vec4((viewport.xy+xy*viewport.zw)*vec2(2.,-2.)+vec2(-1.,1.),.999,1.);
      }`,
    fragmentShader: `
      varying vec3 light;
      void main() {
        vec2 p = gl_PointCoord-.5;
        gl_FragColor = vec4(light, max(0., 1.-length(p)*2.));
        #include <colorspace_fragment>
      }`,
  }));
  private hidden: THREE.Object3D[];
  private backdrop: THREE.Scene['background'];
  private sky = new THREE.TextureLoader().load(withBase('/img/homeworld.webp'));
  private last?: View;
  private bounds?: DOMRect;
  private settled = 0;
  get still() { return this.settled >= 1; }
  private w = 0;
  private h = 0;
  constructor(private scene: THREE.Scene) {
    this.hidden = scene.children.filter(o => o.visible);
    for (const o of this.hidden) o.visible = false;
    this.backdrop = scene.background;
    this.sky.colorSpace = THREE.SRGBColorSpace;
    scene.background = this.sky;
    const seeds = new Float32Array(196*3);
    for (let i = 0; i < 196; i++) seeds.set([i, (i*.61803)%1, (i*i*.41421)%1], i*3);
    this.lights.geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
    this.lights.frustumCulled = false;
    this.lights.renderOrder = -5;
    scene.add(this.lights);
    this.models = new HomeModels(scene);
  }

  update(v: View, camera: THREE.PerspectiveCamera, dt: number, time: number, still: boolean) {
    const rect = v.world.getBoundingClientRect(), b = this.bounds;
    const { width, height, left, top } = rect;
    if (!width || !height) return;
    if (this.last !== v || !b || b.left !== left || b.top !== top || b.width !== width || b.height !== height
        || this.w !== innerWidth || this.h !== innerHeight) {
      this.settled = 0;
      this.bounds = rect;
      this.last = v;
      this.w = innerWidth;
      this.h = innerHeight;
      // Keep the dawn visible in a portrait crop, anchor the horizon on the pads.
      const span = Math.min(1, width / (height * 1.7));
      this.sky.repeat.set(innerWidth * span / width, innerHeight / height);
      this.sky.offset.set(.96 * (1 - span) - left * span / width, (rect.bottom - innerHeight) / height);
      this.lights.material.uniforms.viewport.value.set(
        (left - .96 * (1-span)*width/span)/innerWidth, top/innerHeight, width/span/innerWidth, height/innerHeight);
      const pieces: HomeModel[] = [];
      const place = (s: Subject, x: number, y: number, size: number) =>
        pieces.push({ ...s, onPad: v.pads.includes(s), size, x: left + width*x, y: top + height*y });
      const pad = Math.min(width * .225, height * .264, Math.max(54, (height * .3 - 44)*1.55));
      // An offshore rig stands on the bay side of the apron.
      v.pads.forEach((s,i) => place(s, .18 + i*.32, s.offshore ? .651 : .71, pad * (s.offshore ? .85 : 1)));
      v.guards.slice(0,2).forEach((s,i) => place(s, .34 + i*.32, .734, pad*.46));
      const out = v.flight === 'away' || v.flight === 'preview';
      const x = out ? .79 : .45;
      let y = out ? .17 : height < 310 ? .257 : .224;
      let ship = Math.min(width * .42, height * (height < 260 ? .32 : height < 335 ? .4 : .47)) * (out ? .44 : 1);
      // On compact screens clear both the fleet label and the action above it.
      const hud = v.world.querySelector('.hw-horizon')?.getBoundingClientRect();
      if (!out && hud && hud.left-left < x*width + .5*ship && hud.height) {
        const bottom = v.world.querySelector('.hw-raid .hw-pin')?.getBoundingClientRect().top ?? top+height*.4;
        ship = Math.min(ship, Math.max(42, (bottom-hud.bottom)*1.75));
        y = (bottom+hud.bottom-2*top)*.5/height;
      }
      v.fleet.slice(0,5).forEach((s,i) => {
        if (!i) place(s,x,y,ship);
        else place(s,x+((i%2 ? -1 : 1) * (i>2 ? .15 : .56)) * ship / width,
          y+(i>2 ? -.36 : width<540 ? .19 : .26)*ship/height,ship*.31);
      });
      // Plot up to three distant fleet contacts. A queue by itself is
      // not evidence of a raid. The horizon button opens the actual orbit.
      const n = Math.min(3,v.visitors || 0);
      const d = Math.min(width*.17,height*.205,out ? ship : ship*.66)*(n>1 ? .77 : 1);
      for (let i=0; i<n; i++) {
        place({ id:'contact'+i, type:1, built:true, online:true, contact:v.raided ? 'enemy' : 'neutral' },
          (out ? .43 : .83)+(i ? .073 : 0), (out ? .16 : .36)+(i===1 ? -.087 : i ? .087 : 0), i ? d*.6 : d);
      }
      this.models.set(pieces, v.flight);
    }
    this.lights.visible = !still;
    this.lights.material.uniforms.clock.value = time;
    this.settled = still && this.sky.image ? this.settled + dt : 0;
    if (!this.still) this.models.update(camera, dt, time, still);
  }

  dispose() {
    this.models.dispose();
    this.lights.removeFromParent();
    this.lights.material.dispose();
    this.lights.geometry.dispose();
    this.sky.dispose();
    this.scene.background = this.backdrop;
    for (const o of this.hidden) o.visible = true;
  }
}
