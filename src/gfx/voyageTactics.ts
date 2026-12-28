/* Tactical projections never predict combat results or change a unit.
 * Only the receipt handed to set() can start the beam. */
import * as THREE from 'three';
import { ember, glow, ice, ring, type lights } from './helionKit';

export interface TacticalView {
  kind:'build'|'defend'|'raid'|'battle';
  units:{
    id:string; typeId:number; health:number; ambit?:string;
    side:'own'|'target'|'ally'; label?:string; selected?:boolean;
    built?:boolean; online?:boolean; hidden?:boolean;
  }[];
  planet?:string;
  intercept?:boolean;
  shot?:{id:string; from:string; to:string; blocked?:boolean; miss?:boolean};
}

type Unit = TacticalView['units'][number];
export type FramedUnit = Unit & { root:THREE.Object3D; height:number; center:number };
type Sprite = ReturnType<ReturnType<typeof lights>>;
const V = THREE.Vector3;
const up = new V(0,1,0);
const gold = 0xffae4e;
const dots = 17;

/** Transparent projection: an assembly scan or the area a defender covers. */
function projection(scan:boolean) {
  const geometry = scan ? new THREE.CylinderGeometry(1,1,1,48,1,true) : new THREE.SphereGeometry(1,32,20);
  return new THREE.Mesh(geometry,new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    side:scan ? THREE.DoubleSide : THREE.FrontSide,
    vertexShader:`
      varying vec3 p;
      varying float edge;
      void main() {
        p = position;
        vec4 v = modelViewMatrix * vec4(position,1.);
        edge = 1. - abs(dot(normalize(normalMatrix * normal),normalize(v.xyz)));
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader:`
      varying vec3 p;
      varying float edge;
      void main() {
        float stripe = smoothstep(.95,1.,cos(p.y * 65.));
        float power = ${scan
          ? '(.096 + .45 * edge * edge + .16 * stripe) * pow(.5-p.y, 3.)'
          : '.025 + .65 * pow(edge, 2.) + .041 * stripe'};
        gl_FragColor = vec4(.09,.95,1.55,power);
      }`,
  }));
}

/** Small reusable pieces. Keeping these independent of the hulls lets a
 * changed target or new block move the same sight without restarting a shot. */
export class TacticalOverlay {
  readonly root = new THREE.Group();
  private scan = projection(true);
  private guard = projection(false);
  private sweep = ring(.99,ice,.012);
  private brackets:THREE.Group[] = [];
  private locks:FramedUnit[] = [];
  private course = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(new Float32Array(dots*3),3)),
    new THREE.PointsMaterial({size:2.25, sizeAttenuation:false, transparent:true, depthWrite:false, blending:THREE.AdditiveBlending}),
  );
  private volley = new THREE.Group();
  private beam = new THREE.Mesh(new THREE.CylinderGeometry(.026,.026,1,8),glow(ice));
  private halo = new THREE.Mesh(new THREE.CylinderGeometry(.105,.105,1,8),glow(ice));
  private recoil = ring(.97,ice,.03);
  private muzzle:Sprite;
  private flare:Sprite;
  private start = new V();
  private end = new V();
  private direction = new V();
  private sight?:FramedUnit;
  private from?:FramedUnit;
  private towards?:FramedUnit;
  private kind?:TacticalView['kind'];
  private seen = new Set<string>();
  private shot?:{id:string; from:FramedUnit; to:FramedUnit; age:number; blocked:boolean; miss:boolean};

  constructor(makeGlow:ReturnType<typeof lights>) {
    this.course.frustumCulled = false;
    const sight = new THREE.Group();
    for (let i=0;i<4;i++) {
      const arc = new THREE.RingGeometry(.986,1.014,20,1,i*Math.PI/2-.29,.58);
      sight.add(new THREE.Mesh(arc,glow(ember)));
    }
    this.brackets.push(sight,sight.clone(),sight.clone());
    this.muzzle = makeGlow(ice,1);
    this.flare = makeGlow(gold,1);
    this.volley.add(this.muzzle,this.flare,this.beam,this.halo,this.recoil);
    this.root.add(this.guard,this.scan,this.sweep,...this.brackets,this.course,this.volley);
  }

  set(view:TacticalView, units:FramedUnit[]) {
    this.kind = view.kind;
    const actor = units.find(u=>u.side==='own');
    const ally = units.find(u=>u.side==='ally') || units[1];
    this.locks = view.kind==='battle' ? units.filter(u=>u.selected) : [];
    this.from = actor;
    this.towards = view.kind==='defend' ? ally : this.locks[0];
    this.sight = view.kind==='build' ? units[0] : view.intercept===false ? undefined : this.towards;
    this.scan.visible = this.sweep.visible = view.kind==='build' && !!this.sight;
    this.course.visible = !!actor && !!this.towards && !view.shot;
    this.course.material.color.set(view.kind==='defend' ? ice : gold);
    const s = view.shot;
    if (view.kind!=='battle' || !s?.id) { this.shot = undefined; return; }
    const from = units.find(u=>u.id===s.from), to = units.find(u=>u.id===s.to);
    if (!from || !to || from===to) { this.shot = undefined; return; }
    if (!this.seen.has(s.id)) {
      this.seen.add(s.id);
      this.shot = {id:s.id,from,to,age:0,blocked:!!s.blocked,miss:!!s.miss};
      const tint = from.side==='target' ? ember : ice;
      this.beam.material.color.set(tint).multiplyScalar(2.75);
      this.halo.material.color.copy(this.beam.material.color);
      this.muzzle.material.color.copy(this.beam.material.color);
    } else if (this.shot && (s.id!==this.shot.id || from.root!==this.shot.from.root || to.root!==this.shot.to.root)) {
      this.shot = undefined;
    }
  }

  private endpoints(a:FramedUnit,b:FramedUnit,margin:number,firing=false) {
    this.start.copy(a.root.position).y += a.center;
    this.end.copy(b.root.position).y += b.center;
    if (a.typeId===1) this.start.y -= a.root.scale.x*.082;
    if (b.typeId===1) this.end.y -= b.root.scale.x*.067;
    this.direction.subVectors(this.end,this.start).normalize();
    this.start.addScaledVector(this.direction,a.root.scale.x*(firing ? .21 : .47));
    this.end.addScaledVector(this.direction,-b.root.scale.x*margin);
  }

  private shield(unit:FramedUnit) {
    this.guard.visible = true;
    this.guard.position.copy(unit.root.position).y += unit.center;
    this.guard.scale.setScalar(Math.max(unit.height,unit.root.scale.x)*.61);
  }

  update(camera:THREE.Camera, t:number, dt:number, still:boolean) {
    const a = this.from, b = this.towards, u = this.sight;
    this.guard.visible = false;
    if (u) {
      const r = u.root.scale.x*.56;
      if (this.scan.visible) {
        const height = u.height+1.1;
        this.scan.scale.set(r,height,r);
        this.scan.position.set(0,height/2,u.root.position.z);
        this.sweep.scale.setScalar(r);
        this.sweep.position.set(0,(.5+.45*Math.sin(t*1.93))*(height-.55),u.root.position.z);
      } else if (this.kind==='defend') this.shield(u);
    }
    for (let i=0;i<this.brackets.length;i++) {
      const target = this.locks[i], sight = this.brackets[i];
      sight.visible = !!target;
      if (!target) continue;
      sight.scale.setScalar(Math.max(target.root.scale.x,target.height)*.56);
      sight.position.copy(target.root.position).y += target.center;
      sight.quaternion.copy(camera.quaternion);
      sight.rotateZ(.72+.09*Math.sin(t*1.7));
    }
    if (this.course.visible && a && b) {
      this.endpoints(a,b,.57);
      const points = this.course.geometry.attributes.position;
      for (let i=0;i<dots;i++) {
        const f = (i+.5)/dots;
        points.setXYZ(i,this.start.x*(1-f)+this.end.x*f,
          this.start.y*(1-f)+this.end.y*f+(this.kind==='defend' ? Math.sin(Math.PI*f)*.78 : 0),
          this.start.z*(1-f)+this.end.z*f);
      }
      points.needsUpdate = true;
    }
    const shot = this.shot;
    this.volley.visible = false;
    if (!shot || still || (shot.age+=dt)>1.04) { this.shot=undefined; return; }
    this.volley.visible = true;
    const age = shot.age;
    this.endpoints(shot.from,shot.to,shot.blocked ? .59 : .22,true);
    if (shot.miss) {
      const clearance = Math.max(shot.to.height,shot.to.root.scale.x);
      this.end.y += clearance*.87;
      this.end.x += Math.sign(this.direction.x)*clearance*.82;
      this.direction.subVectors(this.end,this.start).normalize();
    }
    const head = THREE.MathUtils.smoothstep(age,.11,.36);
    const tail = THREE.MathUtils.smoothstep(age,.44,.64);
    const length = this.start.distanceTo(this.end);
    this.muzzle.position.copy(this.start);
    this.muzzle.scale.setScalar(3.1*Math.max(0,1-Math.abs(age-.16)*2.65));
    this.beam.position.copy(this.start).addScaledVector(this.direction,length*(head+tail)/2);
    this.beam.scale.y = Math.max(.001,(head-tail)*length);
    this.beam.quaternion.setFromUnitVectors(up,this.direction);
    this.halo.position.copy(this.beam.position);
    this.halo.quaternion.copy(this.beam.quaternion);
    this.halo.scale.y = this.beam.scale.y;
    this.beam.visible = this.halo.visible = head>tail;
    this.halo.material.opacity = .19;
    const fade = THREE.MathUtils.smoothstep(age,.33,1.04);
    this.flare.position.copy(this.start).lerp(this.end,head);
    this.flare.material.color.set(shot.blocked ? ice : gold).multiplyScalar(2);
    this.flare.scale.setScalar((age<.33 ? .75 : shot.miss ? 0 : 3.8)*(1-fade));
    this.recoil.visible = !shot.miss && age>.33;
    this.recoil.position.copy(this.end);
    this.recoil.quaternion.copy(camera.quaternion);
    this.recoil.scale.setScalar(.15+fade*1.44);
    this.recoil.material.opacity = (1-fade)**2;
    if (!shot.miss && shot.blocked && age>.28) this.shield(shot.to);
  }

  hide() {
    this.locks = [];
    this.from = this.towards = this.sight = this.shot = undefined;
  }

  dispose() {
    this.root.removeFromParent();
    this.root.traverse(node=>{
      if (node instanceof THREE.Mesh || node instanceof THREE.Points) node.geometry.dispose();
      if (node instanceof THREE.Mesh || node instanceof THREE.Sprite || node instanceof THREE.Points) node.material.dispose();
    });
  }
}
