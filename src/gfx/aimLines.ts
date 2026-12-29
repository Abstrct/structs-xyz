/** One set of marks over both planets. A solid path links an interceptor
 * to its ward. Dashed arcs point back at the ship that could draw fire.
 * None of these lines move like a fired shot, even in a busy formation. */
import * as THREE from 'three';
import { uploadRange } from './stream';
import type { Pad } from './voyageField';

const amber=new THREE.Color(1.7,.87,.2), guard=new THREE.Color(.1,1.45,1.6), reply=new THREE.Color(2,.19,.06);
const edge=new THREE.Color(.004,.016,.036);
const V=THREE.Vector3;

/** One draw call with room for the sight, a cannon and all visible hulls.
 * Endpoints are always read from the current pads, never cached ships. */
export class AimLines extends THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial> {
  private start=new V();
  private end=new V();
  private across=new V();
  private forward=new V();
  private a=new V();
  private b=new V();
  private n=0;
  private points=new THREE.BufferAttribute(new Float32Array(224*12*3),3).setUsage(THREE.DynamicDrawUsage);
  private colors=new THREE.BufferAttribute(new Float32Array(224*12*3),3).setUsage(THREE.DynamicDrawUsage);
  halfWidth=0;

  constructor() {
    super(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial({
      transparent:true,depthWrite:false,vertexColors:true,side:THREE.DoubleSide,forceSinglePass:true,
    }));
    this.geometry.setAttribute('position',this.points);
    this.geometry.setAttribute('color',this.colors);
    this.frustumCulled=false;
    this.renderOrder=4;
  }
  private point(v:THREE.Vector3,d:number,c:THREE.Color) {
    const {x,y,z}=this.across;
    this.points.setXYZ(this.n,v.x+x*d,v.y+y*d,v.z+z*d);
    this.colors.setXYZ(this.n++,c.r,c.g,c.b);
  }
  // A native GL line can be a fraction of a CSS pixel on a phone.
  // Give each stroke a dark edge over bright terrain in the same draw.
  private stroke(c:THREE.Color,size=1) {
    if (this.n+12>this.points.count) return;
    for (let i=1;i>=0;i--) {
      const d=this.halfWidth*(size+i), ink=i?edge:c;
      this.point(this.a,-d,ink); this.point(this.b,-d,ink); this.point(this.a,d,ink);
      this.point(this.a,d,ink); this.point(this.b,-d,ink); this.point(this.b,d,ink);
    }
  }
  private arc(camera:THREE.Camera,from:Pad|THREE.Vector3,to:Pad,c:THREE.Color,w:number,vertical:boolean,cannonBow=0) {
    const {start,end,forward,across,a,b}=this;
    if (from instanceof V) start.copy(from);
    else start.copy(from.frame!.root.position).y+=from.frame!.center;
    end.copy(to.frame!.root.position).y+=to.frame!.center;
    const dashed=c===reply,steps=dashed?19:12;
    const length=forward.subVectors(end,start).length();
    across.crossVectors(forward,camera.position).normalize();
    // Bend the possible reply away from our outgoing sightline. A cannon
    // draws from the planet's limb rather than any particular installation.
    const bow=cannonBow || (dashed?w*.076:c===guard?.59:0);
    for (let i=0;i<steps;i++) {
      const u=i/steps,v=(i+(dashed?.56:1))/steps;
      a.lerpVectors(start,end,u).addScaledVector(across,Math.sin(Math.PI*u)*bow);
      b.lerpVectors(start,end,v).addScaledVector(across,Math.sin(Math.PI*v)*bow);
      this.stroke(c);
    }
    if (dashed) {
      // The middle of a long arc can run behind a second hull. Bring
      // its tip toward the responder, aligned to this part of the curve.
      const u=.5-.22*THREE.MathUtils.smoothstep(length/w,.47,.62);
      const r=w*(vertical?.025:.014),v=u-Math.min(.1,r/length);
      a.lerpVectors(start,end,u).addScaledVector(across,Math.sin(Math.PI*u)*bow);
      for (let side=-1;side<=1;side+=2) {
        b.lerpVectors(start,end,v).addScaledVector(across,Math.sin(Math.PI*v)*bow+r*.65*side);
        this.stroke(c,1.75);
      }
    }
  }
  draw(camera:THREE.Camera,pads:Pad[],focus:string,w:number,vertical:boolean,cannon?:THREE.Vector3,h=0) {
    this.n=0;
    let shooter,hover,locked=false;
    for (const pad of pads) if (pad.frame) {
      const s=pad.piece;
      if (s.side==='own' && s.state==='selected') shooter=pad;
      if (s.state==='locked') locked=true;
      if (s.state==='ready' && s.id===focus) hover=pad;
    }
    if (locked) hover=undefined;
    if (shooter && hover) this.arc(camera,shooter,hover,amber,w,vertical);
    let guns=false;
    // A guard can answer several shots. Show its arrow just once.
    // The formation has at most six visible pads, one bit per responder.
    let responders=0;
    for (const pad of pads) if (pad.frame) {
      const {guards,counters,state,cannon:armed}=pad.piece;
      if (hover?pad!==hover:locked && state!=='locked') continue;
      guns ||= !!armed;
      if (!guards?.length && !counters?.length) continue;
      for (let i=0;i<pads.length;i++) {
        const other=pads[i];
        if (!other.frame) continue;
        if (guards?.includes(other.piece.id)) this.arc(camera,pad,other,guard,w,vertical);
        if (shooter && !(responders & (1<<i)) && counters?.includes(other.piece.id)) {
          this.arc(camera,other,shooter,reply,w,vertical);
          responders|=1<<i;
        }
      }
    }
    if (shooter && guns && cannon) this.arc(camera,cannon,shooter,reply,w,vertical,-.066*(vertical?w:h));
    this.geometry.setDrawRange(0,this.n);
    if (this.n) {
      uploadRange(this.points,0,this.n);
      uploadRange(this.colors,0,this.n);
    }
  }
}
