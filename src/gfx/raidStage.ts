/** A single continuous shot, from the departure world to two formations
 * above the destination. The course is cinematic. No progress or position
 * is extrapolated while the player is waiting for a fleet move. */
import * as THREE from 'three';
import type { HarborBeat } from '../game/harborBattle';
import { HarborFire } from './harborFire';
import type { Craft } from './voyage';
import type { Pad } from './voyageField';

const {min,max,sin,cos,PI}=Math;
const {smoothstep:ease,lerp}=THREE.MathUtils;
const V=THREE.Vector3;
export const approach=3.9;
type Berth={pad:Pad;size:number;heading:number;side:number;wing:number;drop:number};

function traces(count:number,color:number) {
  const lines=new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position',
    new THREE.BufferAttribute(new Float32Array(count*6),3)),new THREE.LineBasicMaterial({
      transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,color,
    }));
  lines.frustumCulled=false;
  return lines;
}

export class RaidStage {
  readonly root=new THREE.Group();
  private fire=new HarborFire(this.root);
  private surface=new THREE.Sphere();
  private stars=traces(185,0x90eaff);
  private shields=traces(144,0xffb060);
  private berths:Berth[]=[];
  private w=0;
  private h=0;
  private distance=0;
  private pitch=0;
  private vertical=false;
  private start=new V();
  private wreck=new V();
  private end=new V();
  private aim=new V();
  private delta=new V();
  globe!:THREE.Group;
  departure?:THREE.Group;
  travel:number;
  beat?:HarborBeat;
  time=0;
  get impact() {return this.beat?.kind==='recoil' ? .3 : this.beat?.guard ? .87 : .71;}
  get duration() {return this.impact+((this.beat?.guard || this.beat?.to)?.destroyed?1.46:1);}
  get travelling() {return this.travel<approach;}
  constructor(readonly origin:string) {
    this.travel=origin?0:approach;
    this.root.add(this.stars,this.shields);
  }
  dispose() {
    this.fire.dispose();
    for (const l of [this.stars,this.shields]) {l.geometry.dispose();l.material.dispose();}
    this.root.removeFromParent();
    this.berths=[];
  }
  private at(point:THREE.Vector3,x:number,y:number,z:number) {
    const k=1-z/this.distance, c=cos(this.pitch),s=sin(this.pitch);
    return point.set(x*k,y*k*c+z*s,z*c-y*k*s);
  }
  arrange(pads:Pad[],w:number,h:number,open:number,pitch:number) {
    const area=h*open, ratio=w/area;
    const v=this.vertical=ratio<1.32;
    const width=this.w=v?10.8:16.4, height=this.h=width/ratio;
    this.distance=width*h/w/.728;this.pitch=pitch;
    const tag=min(42,area*.16)*width/w;
    this.berths=[];
    for (const side of [-1,1]) {
      const line=pads.filter(s=>(s.piece.side==='own'?-1:1)===side);
      for (let i=0;i<line.length;i++) {
        const pad=line[i], m=pad.hull as Craft;
        const wing=!i?0:i===1?-1:1;
        const building=m.typeId>=14;
        // Flagships spearhead each wedge. On narrow screens turn the
        // encounter through a quarter turn so both wings have elbow room.
        const spread=line.length===2?.225:.31;
        const x=v?line.length===2?(i?-1:1)*spread:wing*spread:
          side*(line.length===1?.276:wing?.365:.17);
        const y=v?side*(line.length===1?.245:wing?.327:.152):
          line.length===2?(i?.205:-.092)*side:wing*.302*side;
        const z=wing?-1.4+wing*.38:.72;
        const size=min(width*(v?line.length===3?.286:.356:wing?.205:line.length===1?.34:.278),
          max(.85,(height*(v?.25:line.length===1?.68:wing?.3:.45)-tag*.62)/max(.55,m.height+.12)))*(1-z/this.distance);
        const frame=pad.frame!;
        frame.height=m.height*size;
        frame.center=building?frame.height*.5:0;
        this.at(m.position,x*width,y*height+tag*.45,z).y-=frame.center;
        const heading=building?(m.typeId===19?-2.65:.52):side===1?PI+.44:-.44;
        const drop=max(frame.height*.54,size*.21);
        this.berths.push({pad,size,heading,side,wing,drop});
      }
    }
    return width;
  }
  overPlanet(ray:THREE.Ray) {
    return !this.beat && !this.travelling && ray.intersectsSphere(this.surface.set(this.globe.position,this.globe.scale.x));
  }
  link(hover:string) {
    if (this.travelling || this.beat) return;
    const lead=this.berths.find(x=>x.side<0 && x.pad.piece.state==='selected');
    if (!lead) return;
    const locks=this.berths.filter(({pad:{piece:s}})=>s.state==='locked' || s.state==='ready' && s.id===hover);
    return {mode:'battle' as const,intercept:false,frames:[lead.pad.frame!,...locks.map(({pad})=>pad.frame!)]};
  }
  private course() {
    const {travel:t,w,h,stars,globe,departure,vertical:v}=this;
    const skip=ease(t,.27,1.44), warp=skip*(1-ease(t,2.05,3.28)), drift=ease(t,1.62,approach);
    if (departure) {
      this.at(departure.position,(-.42-.8*skip)*w,(-.34-.69*skip)*h,-13);
      departure.scale.setScalar(min(11,.52*w*(1+13/this.distance))*(1-skip*.91));
    }
    // Keep the near limb behind even the rear wing on ultrawide displays.
    const r=min(11.5,(v?.48:.27)*w*(1+14/this.distance));
    const rise=ease(t,1.3,3.67);
    this.at(globe.position,w*lerp(.065,v?.095:.365,drift),h*lerp(.09,v?.39:-.094,drift),-14);
    globe.scale.setScalar(lerp(.12,r,rise));
    stars.visible=warp>0;
    if (!stars.visible) return;
    const p=stars.geometry.attributes.position;
    stars.material.opacity=.76*warp;
    for (let i=0;i<p.count;i+=2) {
      const a=i*1.944, u=(t*1.4+(i*.3137)%1)%1;
      const length=(.18+u*u*.7)*w;
      for (let j=0;j<2;j++) {
        const d=length*(1+j*warp*.63);
        this.at(this.delta,d*cos(a),d*sin(a),-4+2*j);
        p.setXYZ(i+j,this.delta.x,this.delta.y,this.delta.z);
      }
    }
    p.needsUpdate=true;
  }
  private center(id:string,p:THREE.Vector3) {
    const x=this.berths.find(b=>b.pad.piece.id===id);
    if (x) p.copy(x.pad.hull!.root.position).y+=x.pad.frame!.center;
    return x;
  }
  private cover(t:number) {
    const {shields,berths,start,end,delta}=this, points=shields.geometry.attributes.position;
    const shooter=berths.find(x=>x.pad.piece.side==='own' && x.pad.piece.state==='selected');
    let n=0;
    // Solid arches protect the ward. Broken lines point back at the
    // selected attacker, and can cross layers independently of the arch.
    const arc=(id:string,other:string,dashed=false)=>{
      if (!this.center(id,start) || !this.center(other,end)) return;
      const steps=dashed?24:12;
      for (let i=0;i<steps && n<points.count;i++) for (let j=0;j<2;j++) {
        const u=(i+(dashed?j*.48+(t*.86)%.52:j))/steps;
        delta.lerpVectors(start,end,u).y+=sin(PI*u)*.56;
        points.setXYZ(n++,delta.x,delta.y,delta.z);
      }
    };
    for (const {pad:{piece}} of berths) {
      if (piece.guards) for (const id of piece.guards) arc(piece.id,id);
      if (shooter && piece.counters) for (const id of piece.counters) arc(id,shooter.pad.piece.id,true);
    }
    shields.geometry.setDrawRange(0,n);
    points.needsUpdate=true;
    shields.material.opacity=.84;
  }
  draw(t:number,still:boolean) {
    this.course();
    const {travelling,travel,beat:b,vertical:v}=this;
    const sweep=ease(travel,2.11,approach);
    for (const {pad,size,heading,side,wing,drop} of this.berths) {
      const m=pad.hull as Craft,{root:r}=m;
      r.visible=!travelling || side<0 || sweep>.02;
      pad.icon.visible=pad.lamp.visible=!travelling && !b;
      const pursue=side<0 && travelling;
      const offset=still?0:sin(t*.71+m.phase);
      r.rotation.y=heading;
      r.scale.setScalar(size);
      if (pursue) {
        const lift=ease(travel,0,1.54);
        const turn=ease(travel,1.94,3.77);
        this.at(this.delta,this.w*(wing*(v?.31:.25)-.15+.18*lift),this.h*((wing?.12:-.15)+.06*lift),wing?-2:1.4);
        r.position.lerp(this.delta,1-sweep);
        r.rotation.y=lerp(.93+lift*.58,heading,turn);
        r.rotation.z+=sin(turn*PI)*.47;
        r.scale.setScalar(lerp(this.w*(wing?.175:.39)*(1-.56*lift),size,sweep));
        for (const jet of m.jets) if (jet instanceof THREE.Mesh) jet.scale.y*=1+3*lift*(1-sweep);
      } else if (travelling) {
        r.position.lerp(this.globe.position,(1-sweep)*.59);
        r.scale.multiplyScalar(sweep);
      } else if (m.air) {
        r.position.x+=offset*.08;
        r.rotation.y+=offset*.036;
      }
      pad.lamp.scale.setScalar(size*.53);
      pad.lamp.position.copy(r.position).y+=pad.frame!.center-drop;
      pad.label.position.copy(pad.lamp.position).y-=size*.066;
    }
    this.shields.visible=!b && !travelling;
    if (this.shields.visible) this.cover(t);
    this.fire.clear();
    if (!b) return;
    const {start,end,aim,delta,time,impact}=this, hit=b.guard || b.to;
    const from=this.center(b.from.id,start);
    // A last-resort blast can resolve after the destroyed hull has
    // already left the formation. Keep its last impact point.
    if (!from && b.kind==='blast') start.copy(this.wreck);
    else if (!from && b.kind!=='cannon') return;
    else if (!from) this.at(start,this.w*(v?.22:.39),this.h*(v?.26:-.33),-1.4);
    if (!this.center(b.to.id,aim)) return;
    const target=this.center(hit.id,end);
    if (!target) return;
    const radius=target.size*.52, m=target.pad.hull as Craft;
    if (b.guard && m.typeId<14) {
      const intercept=still?1:ease(time,0,.62)*(1-ease(time,impact+.26,this.duration));
      delta.lerpVectors(aim,start,.25).sub(end).multiplyScalar(intercept);
      m.root.position.add(delta);end.add(delta);
    }
    if (hit.destroyed) this.wreck.copy(end);
    delta.subVectors(start,end).normalize();
    if (from) start.addScaledVector(delta,-from.size*.28);
    if (b.miss==='evade') end.y+=radius*1.55;
    else if (b.kind!=='recoil') end.addScaledVector(delta,b.guard || b.miss?radius:radius*.36);
    const age=time-impact;
    if (!b.miss && age>=0 && !still) {
      m.fx.uFlash.value=max(0,1-age*2.7);
      if (hit.destroyed) m.root.scale.multiplyScalar(1-ease(age,.04,.52));
      else if (m.air) m.root.position.addScaledVector(delta,-.23*sin(PI*ease(age,0,.56)));
    }
    this.fire.draw({...b,origin:start,end,aim,time,impact,duration:this.duration,home:b.from.side==='home',
      blocked:!!b.guard,destroyed:!!hit.destroyed,radius,still,shooter:b.from.typeId});
  }
}
