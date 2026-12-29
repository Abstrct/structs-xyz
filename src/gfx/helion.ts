import * as THREE from 'three';
import { baySky, HelionBay } from './helionBay';
import { ice, ember, glow, ring, lights, makeHull, lamps, type Hull } from './helionKit';
import { Planet } from './planet';
import type { HelionState, Lens } from '../game/helion';
import type { Rehearsal } from '../game/riptide';

export type View = Lens | 'title' | Rehearsal['view'];
export type Anchor = 'mine'|'rig'|'cannon'|'fleet'|'orbit'|'here'|'there'|'escort'|'fit'|'sub';
const V = THREE.Vector3;
const { clamp, lerp, smoothstep } = THREE.MathUtils;
const levels = { Space: 3.6, Air: 2.1, Land: 0.65, Water: -0.6 };
/** All of the colony shots use one space. The chart and orbital views are
 * separate sets, using the same physical ships, paint and engine lights. */
export class HelionWorld {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, .08, 180);
  private bay = new HelionBay();
  private ground = new THREE.Group();
  private makeLight = lights();
  private mine = makeHull(14, 2.65);
  private rig = makeHull(15, 2.9);
  private cannon = makeHull(19, 2.76);
  private flag = makeHull(1, 3.5);
  private rival = makeHull(1, 3.5, true);
  private wing = makeHull(3, 1.75);
  private sam?:Hull;
  private tank?:Hull;
  private sub?:Hull;
  private practice?:Rehearsal;
  private hullLights = lamps(this.flag,ice,1);
  private rivalLights = lamps(this.rival,ember,-1);
  private credits = lamps(this.rig,0xffaa28,0);
  private gram = new THREE.Mesh(new THREE.OctahedronGeometry(.24),new THREE.MeshStandardMaterial({
    color:0x94fffe,emissive:0x09888e,emissiveIntensity:1.7,flatShading:true,metalness:.35,roughness:.12,
  }));
  private beam = this.makeLight(ember, 1.3);
  private furnace = this.makeLight(0xffb634, 1.5);
  private plume = Array.from({ length: 7 }, () => this.makeLight(0xc9e2fe, .6));
  private boost: THREE.Mesh[] = [];
  private charge = ring(1.48,ice,.025);
  private shield = new THREE.Mesh(new THREE.SphereGeometry(1,32,18),
    new THREE.MeshBasicMaterial({ color: ice, transparent: true, opacity: .14, depthWrite: false, wireframe: true, blending: THREE.AdditiveBlending }));
  private flash = this.makeLight(ember, 6);
  private ray = new THREE.Mesh(new THREE.CylinderGeometry(.042,.023,1,8), glow(ice));
  private pickRay = new THREE.Raycaster();
  private previous?: HelionState;
  preview?: 'SAM'|'Tank'|'greybox'|'extractor';
  private specks: THREE.Points;
  private chart = new THREE.Group();
  private globes: Planet[] = [];
  private route = new THREE.QuadraticBezierCurve3(new V(-3,1.8,0), new V(0,4.75,1.3), new V(3,1.8,0));
  private pulse = this.makeLight(ice, 1.2);
  private focus = new V();
  private eye = new V();
  private pos = new V();
  private aim = new V();
  private temp = new V();
  private up = new V(0,1,0);
  private anchors = {} as Record<Anchor, THREE.Object3D>;
  private time = 0;
  private age = 10;
  private current: View = 'title';
  private snap = true;
  private effect: HelionState['effect'] = 'none';
  private width = 1;
  private height = 1;
  private lift = 0;
  private usable = 1;
  private pan = 0;
  private tilt = 0;
  private zoom = 1;
  private state!: HelionState;

  constructor() {
    const sun = new THREE.DirectionalLight(0xffc185, 3.5);
    sun.position.set(5,2,-4);
    const fill = new THREE.DirectionalLight(0xc7e1ff, 2.3);
    fill.position.set(-3,6,4);
    this.scene.add(sun, fill, new THREE.HemisphereLight(0xd3eaff,0x453354,1.1),
      this.ground, this.chart, this.flag.root, this.rival.root, this.wing.root, this.shield, this.ray, this.flash);
    this.ground.add(this.bay.root, this.mine.root, this.rig.root, this.cannon.root, this.charge);
    this.mine.root.position.set(-4,.01,.3);
    this.rig.root.position.set(0,.01,1.1);
    this.cannon.root.position.set(4,.01,.3);
    this.mine.root.rotation.y = .4;
    this.rig.root.rotation.y = -.48;
    this.cannon.root.rotation.y = -2.65;
    this.charge.position.set(0,.046,1.1);
    this.beam.position.set(0,.66,0);
    this.mine.body.add(this.beam);
    this.furnace.position.set(-.4,1.57,-.2);
    this.rig.body.add(this.furnace, ...this.plume);
    this.gram.add(this.makeLight(ice,1.78));
    this.rig.root.add(this.gram);
    this.thrusters(this.flag, ice);
    this.thrusters(this.rival, ember);
    this.thrusters(this.wing, ice);
    const points = new THREE.BufferGeometry(), dust = [];
    for (let i = 0; i < 250; i++) dust.push(24*Math.random()-12, 13*Math.random()-3, Math.random()*16-11);
    points.setAttribute('position', new THREE.Float32BufferAttribute(dust,3));
    this.specks = new THREE.Points(points, new THREE.PointsMaterial({ color: 0xbaf7ff, size: .022, opacity: .66, transparent:true, depthWrite:false }));
    this.scene.add(this.specks);
    this.anchors = { mine:this.mine.root, rig:this.rig.root, cannon:this.cannon.root, fleet:this.flag.root,
      escort:this.wing.root, orbit:this.rival.root, here:this.chart, there:this.chart, fit:new THREE.Group(), sub:new THREE.Group() };
    this.scene.background=baySky('homeworld');
  }

  private thrusters(ship: Hull, color:number) {
    const small = ship === this.wing;
    for (const z of small ? [0] : [-.744,.744]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(small ? .09 : .14,1,12), glow(color));
      cone.rotation.z = Math.PI/2;
      cone.geometry.translate(0,.5,0);
      cone.position.set(small ? -.6 : -1.28,0,z);
      const flare = this.makeLight(color, small ? .85 : 1.6);
      flare.position.copy(cone.position);
      ship.body.add(cone, flare);
      this.boost.push(cone);
    }
  }

  private makeChart() {
    const sun = new V(.82,.32,.29).normalize();
    this.globes = [
      new Planet({radius:1.46, seed:4, detail:128, palette:[0x135b95,0x478b78,0xc2b693], sun}),
      new Planet({radius:1.15, seed:23, detail:128, palette:[0x372442,0x9d5041,0xc5a37e], atmosphere:0xff8660, sun}),
    ];
    this.globes.forEach(({group}, i) => {
      group.position.set(i ? 3 : -3,1.8,0);
      const orbit = ring(i ? 1.78 : 2.05, i ? ember : ice);
      orbit.position.copy(group.position);
      orbit.rotation.x = -1.15;
      orbit.rotation.y = i ? .25 : -.35;
      this.chart.add(group, orbit);
      this.anchors[i ? 'there' : 'here'] = group;
    });
    const arc = new THREE.Mesh(new THREE.TubeGeometry(this.route, 40,.015,6,false),glow(ice));
    this.chart.add(arc, this.pulse);
  }

  resize(w:number,h:number) { this.width = w; this.height = h; this.snap = true; }
  frame(top:number, bottom:number) {
    this.lift = (bottom-top)/2;
    this.usable = Math.max(.18,1-(top+bottom)/this.height);
  }
  drag(x:number,y:number) {
    this.pan = clamp(this.pan - x/this.width*1.9, -1.16,1.16);
    this.tilt = clamp(this.tilt + y/this.height*1.4, -.2,.65);
  }
  dolly(d:number) { this.zoom = clamp(this.zoom * Math.exp(d*.001), .6,1.25); }
  center() { this.pan = this.tilt = 0; this.zoom = 1; }

  pick(x:number,y:number,ids:Anchor[]) {
    this.pickRay.setFromCamera(new THREE.Vector2(2*x/this.width-1,1-2*y/this.height),this.camera);
    if (this.practice?.step==='pad') {
      const hit=this.pickRay.ray.intersectPlane(new THREE.Plane(this.up,-this.charge.position.y),this.temp);
      if (hit && hit.distanceTo(this.charge.position)<1.48) return this.practice.blueprint.id===14?'mine':'fleet';
    }
    if (ids.includes('fleet')) ids.push('escort');
    let distance = Infinity, result:Anchor|undefined;
    for (const id of ids) {
      const object = this.anchors[id];
      if (!object.visible) continue;
      const hit = this.pickRay.intersectObject(object,true)[0];
      if (hit && hit.distance < distance) { distance = hit.distance; result = id; }
    }
    return result === 'escort' ? 'fleet' : result;
  }

  show(view:View, state:HelionState, animate = false, previous?:HelionState, practice?:Rehearsal) {
    const inSpace = (v:View) => ['chart','battle','departure','orbit','fleet'].includes(v);
    if (view !== this.current || animate) this.center();
    this.snap ||= inSpace(view) !== inSpace(this.current) || view === 'chart' || this.current === 'chart';
    this.current = view;
    this.previous = previous;
    this.practice = practice;
    if ((view==='yard' || view==='riptide') && !this.sam) {
      this.sam=makeHull(10,2.48);
      this.tank=makeHull(9,2.48);
      this.anchors.fit=this.sam.root;
      for (const hull of [this.sam,this.tank]) {
        hull.root.position.set(-4,.01,.3);
        hull.root.rotation.y=-.42;
        this.ground.add(hull.root);
      }
    }
    if (view==='riptide' && practice?.twin && !this.sub) {
      this.sub=makeHull(13,2.55,true);
      this.anchors.sub=this.sub.root;
      this.sub.root.position.set(-2.82,-.99,-5.75);
      this.sub.root.rotation.y=-.4;
      this.ground.add(this.sub.root);
    }
    if (this.sub) this.sub.root.visible=view==='riptide' && !!practice?.twin;
    if (this.tank) this.tank.root.position.x=view==='riptide'?4:-4;
    if (view==='berth' && practice?.blueprint.id===14) this.mine.root.position.set(0,.01,1.1);
    else this.mine.root.position.set(-4,.01,.3);
    this.preview = undefined;
    this.state = state;
    this.effect = animate ? state.effect : 'none';
    this.age = animate ? 0 : 10;
    this.ground.visible = !inSpace(view);
    this.chart.visible = view === 'chart';
    if (this.chart.visible && !this.globes.length) this.makeChart();
    this.scene.background=baySky(view === 'chart' ? 'observatory' : inSpace(view) ? 'last-light' : state.world === 'Rill' && view !== 'title' ? 'landfall' : 'homeworld');
  }

  /** Reframe from the actual free space between instruments and dialogue. */
  private compose(dt:number, t:number, still:boolean) {
    const w = this.width, h = this.height, a = w/h;
    const view = this.current, cover = view === 'title', narrow = a < 1;
    const map = this.scene.background as THREE.Texture;
    const crop = cover ? .89 : this.ground.visible && !narrow ? .78 : 1;
    map.repeat.set(Math.min(1, a/1.78*crop), Math.min(crop, 1.78/a));
    map.offset.set((1-map.repeat.x)*.97, (1-map.repeat.y)*(cover ? .98 : .13));
    const look = this.aim, eye = this.pos;
    look.set(0,2,.55);
    eye.set(.06,3.3,13.65);
    let span = 12.7;
    switch (view) {
      case 'title':
        look.set(0, narrow ? 2.5 : 3.25, 0);
        eye.set(0,2.2,13.5);
        span = narrow ? 7.1 : 14.5;
        break;
      case 'mine': case 'rig': case 'cannon': {
        const x = this.anchors[view].position.x;
        look.set(x,1.02, x ? .3 : 1.28);
        eye.set(x > 0 ? -1.55 : 1.65, 2.2, 7.6);
        span = 4.9;
        break;
      }
      case 'yard':
        look.set(-2.35,1.88,.3);
        eye.set(0,2.7,10.8);
        span = 8.3;
        break;
      case 'riptide':
        // The extra row of actions on a short phone would push the waterline
        // below the dock. Keep both boats above their projected labels.
        if (this.state.layer==='Water') {
          look.set(0,-.42,-4.45);
          eye.set(0,6,-15);
        } else {
          look.set(0,1.3,-2.2);
          eye.set(0,4.9,-13);
        }
        span=13; break;
      case 'berth': look.set(0,1.15,1.1); eye.set(.75,2.7,7); span=6.7; break;
      case 'fleet': case 'orbit':
        look.copy(this.anchors[view].position);
        eye.set(view === 'fleet' ? 2.1 : -2.1,1.65,6.5);
        span = 5.7;
        break;
      case 'chart': look.set(0,1.85,0); eye.set(0,1.55,11); span = 11; break;
      case 'battle':
        look.set(0,(levels[this.state.layer]+levels[this.state.enemyLayer])/2,0);
        eye.set(0,2,11.2); span = 11.7;
        break;
      case 'departure': look.set(0,2.4,0); eye.set(-3,2.3,9.5); span = 7.6; break;
    }
    const yaw = this.pan + .022*Math.sin(t*.34);
    const spanY = view==='home' || view==='yard' ? .59 : .52;
    const r = Math.max(eye.length(),span/(a*.728),cover ? 0 : eye.length()*spanY/this.usable)*this.zoom;
    const pitch = clamp(Math.asin(eye.y/eye.length())+this.tilt, .06,1.12);
    const theta = Math.atan2(eye.x,eye.z)+yaw;
    eye.set(r*Math.cos(pitch)*Math.sin(theta),r*Math.sin(pitch),r*Math.cos(pitch)*Math.cos(theta)).add(look);
    const f = this.snap || still ? 1 : 1-Math.exp(-dt*5.4);
    this.snap = false;
    this.focus.lerp(look,f);
    this.eye.lerp(eye,f);
    this.camera.position.copy(this.eye);
    this.camera.lookAt(this.focus);
    this.camera.setViewOffset(w,h,0,cover ? 0 : this.lift,w,h);
    this.camera.updateMatrixWorld();
  }

  project(id:Anchor) {
    const p = this.temp.copy(this.anchors[id].position);
    p.y += ['mine','rig','cannon','fit'].includes(id) ? -.08 : ['here','there'].includes(id) ? -1.6 : -.68;
    p.project(this.camera);
    return { x:(p.x+1)*.5*this.width, y:(1-p.y)*.5*this.height, visible: Math.abs(p.z)<1 };
  }

  private flight(t:number) {
    const s = this.state, view = this.current;
    const intro = view === 'title', narrow = this.width/this.height < 1;
    const yard = view === 'yard';
    const a = this.flag.root, b = this.rival.root, c = this.wing.root;
    const fighting = view === 'battle';
    const flyIn = this.effect === 'arrival' ? 8*Math.exp(-this.age*5) : 0;
    const old = this.previous;
    const k = smoothstep(this.age,0,.66);
    a.visible = !this.chart.visible && !yard && (intro || s.hp > 0 || view === 'fleet' || fighting);
    b.visible = !this.chart.visible && !intro && view !== 'departure' && (yard || s.visitor || view === 'orbit' || !!old);
    c.visible = a.visible && (intro || s.escortHp > 0 || !!old?.escortHp);
    this.flag.fx.uHolo.value = !old && !intro && s.hp <= 0 ? .87 : 0;
    this.rival.fx.uHolo.value = yard ? .72 : 0;
    const space = !this.ground.visible;
    const bob = .12*Math.sin(t*1.07);
    this.hullLights(intro ? 2 : old?.hp ?? s.hp);
    this.rivalLights(yard || s.stage==='relief' ? 6 : old?.enemyHp ?? s.enemyHp);
    if (intro) {
      a.position.set(narrow ? 0 : 3.06,(narrow ? 4.95 : 4.32)+bob,2.45);
      c.position.set(narrow ? -2.45 : .25,5.4-bob,-2.45);
    } else if (space) {
      const layer = lerp(levels[old?.layer ?? s.layer],levels[s.layer],k);
      const enemy = lerp(levels[old?.enemyLayer ?? s.enemyLayer],levels[s.enemyLayer],k);
      a.position.set(view === 'departure' ? .5 : -2.96,view === 'departure' ? 2.4+bob : layer+bob,0);
      b.position.set(2.96+flyIn,enemy-bob,-.45);
      c.position.set(s.guard || old?.guard ? -.95 : -4.1,4.86-bob,-.85);
    } else if (this.practice) {
      b.visible=c.visible=false;
      if (view==='berth') {
        a.visible=this.practice.blueprint.id===1 && ['blueprint','finish'].includes(this.practice.step);
        a.position.set(0,1.26+bob,1.1);
      } else {
        const water=s.layer==='Water', land=s.layer==='Land';
        const y=water?-.85:land?.68:levels[s.layer]+.92;
        const k=this.practice.step==='preview'?smoothstep(this.age,0,.58):1;
        a.position.set(lerp(2.35,land?0:2.35,k),lerp(3.02,y,k)+(land?0:bob),lerp(-.8,water?-5.75:land?1.1:-.8,k));
        a.visible=true;
        this.flag.fx.uHolo.value=s.hp?(this.practice.step==='preview'?.46:0):.9;
      }
    } else {
      a.position.set(-3.2,4.12+bob,-3.1);
      b.position.set(yard ? -.55 : 3.1+flyIn,yard ? s.trialLayer === 'Land' ? 1.15 : 3.48-bob : 4-bob,yard && s.trialLayer==='Land' ? 1.95 : -2);
      c.position.set(-5.65,3.55-bob,-4);
    }
    a.scale.setScalar(intro ? (narrow ? 1.15 : 1.55) : space || view==='berth' ? 1 : .72);
    b.scale.setScalar(space || yard ? 1 : .72);
    a.rotation.set(.32+.07*Math.sin(t),intro ? -.46 : -.34,.06+.04*Math.sin(t*.74),'YXZ');
    if (view==='riptide') a.rotation.y+=Math.PI;
    b.rotation.set(-.25,Math.PI+.48,-.06+.04*Math.sin(t),'YXZ');
    c.rotation.set(.36,-.5,.07-.09*Math.sin(t*.77),'YXZ');
    for (const cone of this.boost) cone.scale.y = .65 + .18*Math.sin(t*22);
    this.shield.visible = s.guard && s.layer === 'Space' && a.visible && !intro && s.hp > 0;
    this.shield.position.copy(a.position);
    this.shield.scale.copy(a.scale).multiply(this.temp.set(2.14,1.06,1.52));
    this.shield.material.opacity = .095+.04*Math.sin(t*2.5);
  }

  get shotIndex() { return Math.floor((this.age-.1)/.43); }
  get resolved() { return this.age >= .82 + this.state.volley.length * .43; }

  private impact() {
    const s = this.state;
    const ship = (id:string) => id === 'rival' ? this.rival : id === 'wing' ? this.wing : this.flag;
    const i = this.shotIndex;
    const shot = this.previous && s.volley[Math.min(i,s.volley.length-1)];
    const age = shot ? this.age-.1-Math.min(i,s.volley.length-1)*.43 : this.age;
    const hit=this.current==='riptide' && this.effect==='hit';
    const fired = hit || !!shot || (this.current==='yard' && this.effect==='shot');
    const target = shot ? ship(shot.to) : hit ? this.flag : this.rival;
    const b = target.root.position;
    this.ray.visible = fired && age < .27;
    if (this.ray.visible) {
      // Yard and Riptide always stock both candidates before they can fire.
      const source = shot ? ship(shot.from) : hit && s.layer==='Water' && this.sub ? this.sub : s.fit === 'SAM' ? this.sam! : this.tank!;
      const a = this.temp.copy(source.root.position);
      if (!shot) a.y += source.height*.8;
      this.ray.position.lerpVectors(a,b,.5);
      this.ray.scale.y = a.distanceTo(b);
      this.ray.quaternion.setFromUnitVectors(this.up, this.temp.subVectors(b,a).normalize());
      this.ray.material.opacity = 1-age/.27;
      this.ray.material.color.set(hit || source === this.rival ? ember : ice).multiplyScalar(3);
    }
    this.flash.visible = fired && age < .85 && !this.chart.visible;
    if (this.flash.visible) {
      this.flash.position.copy(b);
      this.flash.material.opacity = Math.pow(1-age/.85,2);
      this.flash.scale.setScalar((shot?.destroyed ? 14 : 6)*(1+age));
    }
    this.flag.fx.uFlash.value = this.rival.fx.uFlash.value = this.wing.fx.uFlash.value = 0;
    if (fired) target.fx.uFlash.value = Math.max(0,1-age/.45);
    if (this.previous) s.volley.forEach((hit,j)=>{
      if (hit.destroyed && this.age > .28+j*.43) ship(hit.to).root.visible = false;
    });
  }

  update(dt:number, still:boolean) {
    if (!this.state) return;
    const t = still ? 0 : (this.time += dt);
    this.age = still ? 10 : this.age + dt;
    const s = this.state, intro = this.current === 'title', yard = this.current === 'yard' || !!this.practice;
    this.specks.position.set(Math.sin(t*.6),Math.cos(t*.46),Math.sin(t*.52));
    if (this.ground.visible) {
      const fresh = !intro && s.world === 'Rill';
      const energy = intro ? 1 : fresh && !s.ending ? .2 : s.visitor ? .06 : 1;
      this.bay.update(t, energy, !intro && s.visitor, still);
      this.mine.root.visible = !yard && (!fresh || !!s.mine || this.preview==='extractor');
      this.rig.root.visible = this.charge.visible = !yard && (!fresh || !!s.refine || this.preview==='greybox');
      this.cannon.root.visible = !yard && !fresh;
      this.rig.fx.uHolo.value = this.mine.fx.uHolo.value = fresh && !s.ending ? .8 : 0;
      const paid = s.stage==='receipt' && (s.day===1 ? s.paid : s.lastPaid) && !intro;
      this.credits(intro ? 5 : paid ? 6 : s.refine);
      this.gram.visible = paid;
      if (paid) {
        this.gram.position.set(.08,2.87+.1*Math.sin(t*2),0);
        this.gram.rotation.y = 1.5*t;
        this.gram.scale.setScalar(smoothstep(this.age,0,.58));
      }
      if (this.sam && this.tank) {
        this.sam.root.visible = this.current==='riptide' || this.current==='yard' && (this.preview ?? s.fit) === 'SAM';
        this.tank.root.visible = this.current==='riptide' || this.current==='yard' && !this.sam.root.visible;
        this.anchors.fit=this.sam.root.visible ? this.sam.root : this.tank.root;
      }
      if (this.practice) {
        this.charge.visible=this.current==='berth';
        if (this.current==='berth' && this.practice.blueprint.id===14) {
          this.mine.root.visible=['blueprint','finish'].includes(this.practice.step);
          this.mine.fx.uHolo.value=this.practice.step==='blueprint'?.82:0;
        }
      }
      this.mine.fx.uShade.value = this.rig.fx.uShade.value = .55 + energy*.4;
      this.beam.material.opacity = !this.practice && (s.buried || intro) ? energy*(.75+.2*Math.sin(t*8)) : 0;
      this.charge.material.opacity = energy*(.6+.3*Math.cos(t*3));
      this.furnace.material.opacity = energy*(.5+.2*Math.sin(t*6));
      this.plume.forEach((cloud,i) => {
        const u = (t*.47+i/this.plume.length)%1;
        cloud.position.set(-.43-u*u*.45,1.57+u*1.4,-.2+.045*Math.cos(4*t+i));
        cloud.material.opacity = .27*(1-u)*energy;
        cloud.scale.setScalar(.48+u);
      });
    }
    if (this.chart.visible) {
      for (const planet of this.globes) planet.update(still ? 0 : dt,t);
      this.route.getPoint((t*.24)%1,this.pulse.position);
    }
    for (const ship of [this.mine,this.rig,this.cannon,this.flag,this.rival,this.wing]) ship.fx.uTime.value = t;
    this.flight(t);
    this.impact();
    this.compose(dt,t,still);
  }
}
