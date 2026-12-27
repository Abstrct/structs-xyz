/* Guild campaign table. At chart depth, one world unit equals one CSS pixel.
 * Keep the chart under the HUD even when only part of the viewport is playable. */
import * as THREE from 'three';
import { LOOK, PIXEL_RATIO } from '../core/engine';
import { clamp, damp, hash32, lerp, rngFor } from '../core/util';
import { NOISE_GLSL } from '../gfx/space';

export interface World {
  id: string;
  x: number;
  y: number;
  kind: 'ocean' | 'ember' | 'ice' | 'sand' | 'forest';
  tone: 'ally' | 'rival' | 'neutral';
  size?: number;
}

type Link = { from: string; to: string; tone: World['tone'] };
const signal = { ally: 0x3ee6ff, rival: 0xff6144, neutral: 0xffbd54 };
const biomes = {
  // Water, continent, stratosphere, cloud cover.
  ocean:  [0x0241aa, 0x43a39c, 0x3bafff, .52],
  ember:  [0x762234, 0xfc6135, 0xff552e, .22],
  ice:    [0x2458b1, 0x9ddaff, 0x74dfff, .65],
  sand:   [0x98411c, 0xffac5b, 0xffb34b, .24],
  forest: [0x074c73, 0x56ba69, 0x4affc6, .43],
};

/** These worlds occupy a few thousand pixels. Shade the visible cap in one pass,
 * with no intermediate render targets to bake when new worlds arrive. */
const SURFACE = NOISE_GLSL + /* glsl */ `
  uniform float seed, clock, clouds, lava;
  uniform vec3 water, land, sky;
  varying vec3 vPoint, vNormal, vEye;
  void main() {
    vec3 n = normalize(vNormal);
    vec3 sun = normalize(vec3(-.89, .63, .13));
    float incidence = dot(n, sun);
    float day = smoothstep(-.18, .32, incidence);
    vec3 eye = normalize(vEye);
    float edge = 1. - clamp(dot(n,eye), 0., 1.);
    vec3 p = normalize(vPoint);
    vec3 q = p * 2.95 + seed;
    float height = fbm(q);
    float grit = snoise(15. * q);
    float ridge = 1. - abs(snoise(q * 3.9 + height));
    float continent = smoothstep(-.05, .04, height + .038 * grit);
    float beach = exp(-abs(height) * 18.);
    vec3 ocean = water * (.7 + .5 * ridge + .12 * grit);
    ocean += vec3(.01, .42, .57) * beach * (1. - lava);
    float hills = clamp(.31 + 1.25 * height + .33 * ridge + .22 * grit, .0, 1.);
    vec3 soil = land * (.26 + hills * hills);
    soil = mix(soil, vec3(.91,.84,.69), .41 * beach + .45 * smoothstep(.37,.57,height + .09 * grit));
    vec3 rock = mix(ocean, soil, continent);
    float ice = smoothstep(.84,.95,abs(p.y) + .18 * height) * smoothstep(.24,.6,clouds);
    rock = mix(rock, vec3(.78,.92,1.), ice);
    // Thin cloud bands advect above the crust. Warp them by latitude.
    vec3 air = q * vec3(1.,1.85,1.) + vec3(.16 * height + p.y * p.y, 1., .015 * clock);
    float mist = fbm(air * 1.42) + grit * .028;
    float cover = smoothstep(.05,.38,mist + .4 * clouds - .2);
    vec3 albedo = mix(rock, vec3(.89,.93,1.), cover * .93);
    float glint = pow(max(0., dot(n, normalize(sun + eye))), 95.);
    vec3 c = albedo * vec3(1.48,1.37,1.2) * pow(max(incidence,.0), .72);
    c += vec3(1.25,1.13,.89) * (1. - continent) * glint * (1. - cover);
    // Warm ports follow the coast. Fissures in volcanic crust remain hot by day.
    float city = smoothstep(.51,.81,grit) * beach * smoothstep(-.05,.12,ridge - .45);
    float fracture = pow(ridge,23.) * smoothstep(.04,.49,height + .15 * grit);
    c += vec3(3.4,1.16,.24) * city * (1. - day) * (1. - cover);
    c += vec3(2.1,.32,.015) * fracture * lava;
    c += (.015 + .035 * edge) * (albedo + sky * .38) + vec3(.002,.005,.016);
    c += sky * (.43 * pow(edge,1.7) + 1.65 * pow(edge,4.)) * (.34 + day);
    c += vec3(2.3,2.52,2.7) * pow(edge,7.) * (.08 + day);
    c += sky * day * .072;
    gl_FragColor = vec4(c,1.);
  }
`;

const PLANE = /* glsl */ `
  varying vec2 plane;
  void main() {
    plane = uv * 2. - 1.;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`;

// Angular graduations stay sharp at every zoom and renderer resolution.
const DIAL = /* glsl */ `
  float stroke(float d, float halfWidth) {
    float aa = max(.001, .58 * fwidth(d));
    return 1. - smoothstep(halfWidth - aa, halfWidth + aa, abs(d));
  }
  float ticks(float turn, float count, float radius) {
    return stroke((fract(turn * count + .5) - .5) * 6.283185 * radius / count, .52);
  }
`;

const HALO = DIAL + /* glsl */ `
  varying vec2 plane;
  uniform vec3 sky, ink;
  uniform float radius, focus, clock;
  void main() {
    vec2 p = plane * 1.66;
    float r = length(p);
    float turn = .5 + atan(p.y,p.x) / 6.283185;
    float sun = clamp(dot(p,vec2(-.82,.58)),0.,1.);
    float altitude = max(0.,r - 1.);
    float glow = .65 * exp(-29. * altitude) + .14 * exp(-5. * altitude);
    vec3 c = sky * glow * (.25 + .94 * sun);
    float orbit = mix(1.32,1.225,focus);
    float d = (r - orbit) * radius;
    float scale = orbit * radius;
    float phase = turn + clock * .009;
    float arc = abs(fract(phase * 3. + .5) - .5);
    float mask = 1. - smoothstep(.24,.25,arc);
    float bracket = 1. - smoothstep(.05,.06,abs(fract(turn * 4.) - .5));
    float ring = stroke(d,.59) * (.39 + .26 * focus);
    ring += stroke(d,1.28) * mask * (.24 + .64 * focus);
    ring += exp(-abs(d)*.31) * (.11 + .15 * mask);
    ring += stroke(d - min(4., radius * .18),.58) * bracket * 1.12;
    float hashmarks = ticks(turn,96.,scale) * stroke(d - 7.,1.25);
    hashmarks += ticks(turn,12.,scale) * stroke(d - 8.,2.62);
    ring += hashmarks * focus * .59;
    ring += focus * stroke(d + 5.,.48) * .31;
    float bead = length(p - vec2(cos(clock * .42),sin(clock * .42)) * orbit) * radius;
    ring += focus * (1.52 * stroke(bead,2.12) + .95 * exp(-bead * .31));
    gl_FragColor = vec4((c + ink * ring) * (1. - smoothstep(1.50,1.65,r)),1.);
  }
`;

const CHART = DIAL + /* glsl */ `
  varying vec2 plane;
  uniform float radius;
  void main() {
    float distanceToCore = length(plane);
    float r = distanceToCore * radius;
    float turn = .5 + atan(plane.y,plane.x) / 6.283185;
    float band = fract(distanceToCore * 6. + .5) - .5;
    float d = band * radius / 6.;
    float ink = stroke(d,.59) * .24 + .036 * exp(-abs(d) * .13);
    ink += ticks(turn,144.,r) * stroke(d - 4.,1.93) * .28;
    ink += ticks(turn,24.,r) * stroke(d - 5.,3.98) * .49;
    ink += ticks(turn,12.,r) * .089;
    ink *= smoothstep(.075,.22,distanceToCore) * (1. - smoothstep(.78,1.,distanceToCore));
    gl_FragColor = vec4(vec3(.059,.42,.74) * ink * clamp(radius / 565., .47, 1.),1.);
  }
`;

function additive(uniforms: THREE.ShaderMaterial['uniforms'], fragmentShader: string, vertexShader = PLANE) {
  return new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
}

/** Dust, clusters, flare stars and unresolved gas occupy one point cloud.
 * Use the same spiral for all four so even small stars follow the arms. */
function makeSpiral(clock: { value: number }) {
  const random = rngFor('war-table');
  const points = [], sparks = [];
  const count = LOOK.dc ? 9200 : 15600;
  for (let i = 0; i < count; i++) {
    const gas = i % 13 === 0;
    const r = random() ** 1.18;
    const scatter = () => random() + random() + random() - 1.5;
    const angle = i * (Math.PI / 2) - 5.7 * r + scatter() * (.31 + .28 * r);
    const width = .04 + .085 * r;
    points.push(r * Math.cos(angle) + scatter() * width, r * Math.sin(angle) + scatter() * width, scatter() * width * .22);
    sparks.push(gas ? -(.3 + random()) : .13 + random() ** 7, random() * 6.28, r);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('spark', new THREE.Float32BufferAttribute(sparks, 3));
  return new THREE.Points(geometry, additive({ clock, ratio: PIXEL_RATIO, radius: { value: 1 } }, /* glsl */ `
    varying vec3 radiance;
    varying float size;
    void main() {
      vec2 p = (gl_PointCoord - .5) * 2.;
      float r2 = dot(p,p);
      float glow = exp(-r2 * 4.);
      if (size > 0.) {
        glow = exp(-r2 * 31.) + .09 * glow;
        glow += .28 * exp(-min(abs(p.x),abs(p.y)) * 54.) * max(0., 1. - r2);
      }
      gl_FragColor = vec4(radiance * glow,1.);
    }
  `, /* glsl */ `
    uniform float clock, ratio, radius;
    attribute vec3 spark;
    varying vec3 radiance;
    varying float size;
    void main() {
      size = spark.x;
      vec3 p = position;
      float beat = sin(clock * (.7 + .06 * spark.y) + spark.y);
      p.z += .006 * beat;
      float phase = clock * (.006 + .003 * spark.z);
      p.xy = mat2(cos(phase),sin(phase),-sin(phase),cos(phase)) * p.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
      float cold = smoothstep(.02,.34,spark.z + .11 * sin(spark.y));
      vec3 ice = mix(vec3(.11,.58,1.),vec3(.44,.28,1.),.5 + .47 * sin(spark.y));
      radiance = mix(vec3(1.,.62,.24),ice,cold);
      radiance *= 1. - smoothstep(.57,1.,spark.z);
      radiance *= size < 0. ? .024 : (.14 + size * size * .69) * (.8 + .29 * beat);
      radiance *= clamp(radius / 650., .31, 1.);
      // Cap the fill cost of the soft dust even on a zoomed, high-DPI table.
      gl_PointSize = clamp(ratio * (size < 0. ? -radius * size * .144 : 2. + size * 7.),1.,85.);
    }
  `));
}

/** One reusable skiff hull. Pale dorsal plates, a graphite keel, two swept
 * engine nacelles and a pair of ion nozzles over the route's exhaust plume. */
function makeSkiff() {
  const points: number[] = [], colors: number[] = [];
  const facet = (color: number, vertices: number[]) => {
    const c = new THREE.Color(color);
    points.push(...vertices);
    for (let i = 0; i < 3; i++) colors.push(c.r, c.g, c.b);
  };
  for (const sign of [1, -1]) {
    const lit = sign > 0;
    facet(lit ? 0xf9ffff : 0x38638b, [1,0,0, -.48,0,.38, -.64,.38*sign,.12]);
    facet(lit ? 0x779ab9 : 0x1a2643, [1,0,0, -.64,.38*sign,.12, -.36,0,-.3]);
    facet(lit ? 0x365273 : 0x152137, [.53,.15*sign,.1, -.84,.69*sign,.09, -.59,.23*sign,.19]);
    facet(lit ? 0xd6ebfc : 0xb0bacf, [.56,.13*sign,.2, -.91,.61*sign,.28, -.67,.35*sign,.28]);
    facet(0x5feaff, [-.76,.37*sign,.25, -.98,.57*sign,.25, -1.04,.28*sign,.28]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: true }));
}

// The hull and ribbon share the parabola 4t(1-t), in route-local coordinates.
const ROUTE_VERT = /* glsl */ `
  uniform float span, rise;
  varying vec2 vPath;
  void main() {
    float t = uv.x;
    float y = position.y * 18.;
    float pitch = 4. * (1. - 2. * t);
    vec3 p = vec3(span * t, rise * 4. * t * (1. - t), 0.);
    p.xy += normalize(vec2(-pitch * rise,span)) * y;
    vPath = vec2(span * t, y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
  }
`;

const ROUTE = DIAL + /* glsl */ `
  uniform float start, finish, head, clock;
  uniform vec3 ink;
  varying vec2 vPath;
  void main() {
    float d = vPath.x;
    float h = vPath.y;
    float tail = head - d;
    float dash = smoothstep(.14,.3,abs(fract((d - clock*9.) / 12.) - .5));
    float plume = exp(-abs(tail) / 26.) * smoothstep(-4.,7.,tail);
    float beam = stroke(h,.75) * (.18 + dash * .97 + plume);
    beam += exp(-abs(h) * .53) * (.16 + .83 * plume);
    float visibility = smoothstep(start - 4., start + 5., d) * (1. - smoothstep(finish - 5., finish + 4., d));
    vec3 color = ink * beam + (ink + .24) * plume * exp(-h * h * .058);
    gl_FragColor = vec4(color * visibility * (1. - smoothstep(6.,9.,abs(h))),1.);
  }
`;

type Mesh = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
type Site = { world: World; sphere: Mesh; halo: Mesh; focus: number };
type Transit = { plane: Mesh; ship: THREE.Mesh; phase: number; link: Link };

export class WarScene {
  private root = new THREE.Group();
  private clock = { value: 0 };
  private globe = new THREE.SphereGeometry(1, LOOK.dc ? 44 : 64, LOOK.dc ? 26 : 36);
  private quad = new THREE.PlaneGeometry(2, 2);
  private ribbon = new THREE.PlaneGeometry(1, 1, 56);
  private skiff = makeSkiff();
  private spiral = makeSpiral(this.clock);
  private chart = new THREE.Mesh(this.quad, additive({ radius: { value: 1 } }, CHART));
  private sites = new Map<string, Site>();
  private transits: Transit[] = [];
  private selected = '';
  private major = 1;
  private minor = 1;
  private viewWidth = 1;
  private viewHeight = 1;
  private field = new DOMRect();

  constructor(scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    scene.add(this.root);
    this.root.add(this.spiral, this.chart);
    this.frame(new DOMRect(0, 0, window.innerWidth, window.innerHeight));
  }

  private makeSite(world: World): Site {
    const sky = { value: new THREE.Color() };
    const seed = (hash32(world.id) % 10000) / 91.;
    const sphere = new THREE.Mesh(this.globe, new THREE.ShaderMaterial({
      uniforms: {
        sky, clock: this.clock, seed: { value: seed }, clouds: { value: 0 }, lava: { value: 0 },
        water: { value: new THREE.Color() }, land: { value: new THREE.Color() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vPoint, vNormal, vEye;
        void main() {
          vPoint = position;
          vNormal = normalMatrix * normal;
          vec4 mv = modelViewMatrix * vec4(position, 1.);
          vEye = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: SURFACE,
    }));
    sphere.rotation.order = 'ZXY';
    sphere.rotation.z = .39 * Math.cos(seed);
    sphere.rotation.x = .27;
    const halo = new THREE.Mesh(this.quad, additive({
      sky, clock: this.clock, ink: { value: new THREE.Color() }, radius: { value: 1 }, focus: { value: 0 },
    }, HALO));
    this.root.add(sphere, halo);
    return { world, sphere, halo, focus: +(world.id === this.selected) };
  }

  private makeTransit(link: Link) {
    const plane = new THREE.Mesh(this.ribbon, additive({
      clock: this.clock, ink: { value: new THREE.Color() },
      span: { value: 0 }, rise: { value: 0 }, head: { value: 0 },
      start: { value: 0 }, finish: { value: 0 },
    }, ROUTE, ROUTE_VERT));
    plane.frustumCulled = false; // The ribbon is stretched by the vertex shader.
    const ship = this.skiff.clone();
    plane.add(ship);
    this.root.add(plane);
    return { link, plane, ship, phase: 0 };
  }

  set(worlds: World[], selected: string, links: Link[]) {
    this.selected = selected;
    for (const [id, site] of this.sites) {
      if (!worlds.some(w => w.id === id)) {
        this.root.remove(site.sphere, site.halo);
        site.sphere.material.dispose();
        site.halo.material.dispose();
        this.sites.delete(id);
      }
    }
    for (const world of worlds) {
      const site = this.sites.get(world.id) ?? this.makeSite(world);
      this.sites.set(world.id, site);
      site.world = world;
      const [sea, land, sky, clouds] = biomes[world.kind];
      const u = site.sphere.material.uniforms;
      u.water.value.setHex(sea);
      u.land.value.setHex(land);
      u.sky.value.setHex(sky);
      u.clouds.value = clouds;
      u.lava.value = +(world.kind === 'ember');
      site.halo.material.uniforms.ink.value.setHex(signal[world.tone]);
    }

    while (this.transits.length > links.length) {
      const t = this.transits.pop()!;
      this.root.remove(t.plane);
      t.plane.material.dispose();
    }
    links.forEach((link, i) => {
      const t = this.transits[i] ??= this.makeTransit(link);
      t.link = link;
      t.phase = (hash32(link.from + ':' + link.to) % 1024) / 1024;
      t.plane.material.uniforms.ink.value.setHex(signal[link.tone]);
    });
    this.update(0, false);
  }

  frame(rect: DOMRect) {
    this.field = rect;
    this.viewWidth = window.innerWidth;
    this.viewHeight = window.innerHeight;
    const distance = Math.max(this.viewWidth, this.viewHeight, rect.width, rect.height) * 4.8;
    this.camera.position.set(0, 0, distance);
    this.camera.rotation.set(0, 0, 0);
    this.camera.fov = THREE.MathUtils.radToDeg(Math.atan(.5 * this.viewHeight / distance) * 2);
    this.camera.aspect = this.viewWidth / this.viewHeight;
    this.camera.near = distance * .1;
    this.camera.far = distance * 3;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    const short = Math.min(rect.width, rect.height);
    const mobile = Math.min(this.viewWidth, this.viewHeight) < 600;
    const extra = clamp((short - 355) * .07, 0, short * .025);
    this.major = clamp(short * .12 + extra, 27, mobile ? 62 : 98);
    this.minor = clamp(short * .047, 12, mobile ? 28 : 45);
    const radius = Math.max(rect.width * .73, rect.height * 1.12);
    // Tilt the galactic disc out of the chart plane and offset it behind
    // the star systems. Compensate scale at its centre for perspective.
    const depth = radius * 1.15;
    const scale = 1 + depth / distance;
    const x = rect.left + rect.width * .5 - this.viewWidth * .5;
    const y = this.viewHeight * .5 - rect.top - rect.height * .5;
    for (const layer of [this.chart, this.spiral]) {
      layer.rotation.set(-.84, 0, .21, 'ZXY');
      layer.position.set(x * scale, y * scale, -depth);
      layer.scale.setScalar(radius * scale);
      layer.material.uniforms.radius.value = radius;
    }
    this.update(0, false);
  }

  update(dt: number, still: boolean) {
    if (!still) this.clock.value += dt;
    const rect = this.field;
    for (const site of this.sites.values()) {
      const { world, sphere, halo } = site;
      const selected = +(world.id === this.selected);
      const focus = site.focus = still ? selected : damp(site.focus, selected, 11., dt);
      const radius = lerp(this.minor * (world.size ?? 1), this.major, focus);
      const x = rect.left + rect.width * world.x - this.viewWidth * .5;
      const y = this.viewHeight * .5 - rect.top - rect.height * world.y;
      sphere.position.set(x, y, 0);
      sphere.scale.setScalar(radius);
      sphere.rotation.y = this.clock.value * .036;
      halo.position.copy(sphere.position);
      halo.scale.setScalar(radius * 1.66);
      halo.material.uniforms.focus.value = focus;
      halo.material.uniforms.radius.value = radius;
    }
    for (const transit of this.transits) this.fly(transit);
  }

  private fly({ plane, ship, link, phase }: Transit) {
    const from = this.sites.get(link.from)?.sphere;
    const to = this.sites.get(link.to)?.sphere;
    plane.visible = false;
    if (!from || !to) return;
    const dx = to.position.x - from.position.x;
    const dy = to.position.y - from.position.y;
    const span = Math.hypot(dx, dy);
    if (span === 0) return;
    // Send long diagonal routes around the rally point. Limit the bow of
    // horizontal routes on landscape phones so they stay below the header.
    const diagonal = Math.abs(dx) > .5 * this.field.width && Math.abs(dy) > .37 * this.field.height;
    const rise = diagonal ? Math.min(span * .30, this.field.height * .31) : Math.min(span * .135, this.field.height * .15);
    const edge = 1.28 / Math.hypot(1, 4 * rise / span);
    const start = from.scale.x * edge;
    const finish = span - to.scale.x * edge;
    if (finish <= start) return;
    plane.visible = true;
    plane.position.copy(from.position);
    plane.rotation.z = Math.atan2(dy, dx);
    const progress = (phase + this.clock.value * (.073 + .037 * phase)) % 1;
    const head = lerp(start, finish, progress);
    const u = plane.material.uniforms;
    u.span.value = span;
    u.rise.value = rise;
    u.head.value = head;
    u.start.value = start;
    u.finish.value = finish;
    const t = head / span;
    ship.position.set(head, rise * 4 * t * (1 - t), 4);
    ship.rotation.z = Math.atan(4 * rise * (1 - 2 * t) / span);
    ship.scale.setScalar(Math.min(clamp(this.minor * .47, 6, 14), head - start, finish - head));
  }

  project(id: string) {
    const sphere = this.sites.get(id)?.sphere;
    if (!sphere) return null;
    return { x: sphere.position.x + .5 * this.viewWidth, y: .5 * this.viewHeight - sphere.position.y, r: sphere.scale.x };
  }

  dispose() {
    this.root.removeFromParent();
    this.set([], '', []);
    this.globe.dispose();
    this.quad.dispose();
    this.ribbon.dispose();
    this.skiff.geometry.dispose();
    this.skiff.material.dispose();
    this.spiral.geometry.dispose();
    this.spiral.material.dispose();
    this.chart.material.dispose();
  }
}
