/** A single continuous shot, from the departure world to two formations
 * above the destination. The course is cinematic. No progress or position
 * is extrapolated while the player is waiting for a fleet move. */
import * as THREE from 'three';
import type { HarborBeat } from '../game/harborBattle';
import { WORLD_PALETTES } from './planet';
import { HarborFire } from './harborFire';
import { uploadRange } from './stream';
import { worldLook } from './helionShore';
import type { Craft } from './voyage';
import type { Pad } from './voyageField';

const {min,max,sin,cos,PI}=Math;
const {smoothstep:ease,lerp}=THREE.MathUtils;
const V=THREE.Vector3;
const amber=new THREE.Color(1.7,.87,.2), guard=new THREE.Color(.1,1.45,1.6), reply=new THREE.Color(2,.052,.01);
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

// A single relief pass under the installation line, even while the sights
// are hidden for a hit. A negative footprint is sea. Keep the relief out of
// the pick list so the ship, its control and the globe stay in that order.
function terrain(planet:string) {
  const {seed,palette}=worldLook(planet,WORLD_PALETTES);
  const grid=new THREE.PlaneGeometry(2.52,2.24,34,26);
  const g=new THREE.InstancedBufferGeometry();
  g.setAttribute('position',grid.attributes.position);
  g.setIndex(grid.index);
  const mesh=new THREE.Mesh(g,new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true,
    uniforms:{
      base:{value:[new THREE.Vector4(),new THREE.Vector4(),new THREE.Vector4()]},
      sea:{value:new THREE.Color(palette[0])}, stone:{value:new THREE.Color(palette[2])},
      seed:{value:seed}, clock:{value:0},
    },
    vertexShader:`
      uniform vec4 base[3];
      uniform float seed;
      varying vec3 p;
      varying float land;
      void main(){
        vec4 site=base[gl_InstanceID];
        land=step(0.,site.w);
        vec2 q=position.xy;
        float n=fract(sin(dot(q,vec2(37.,73.))+seed)*567.3);
        // An intact pad at the crest, broken ridges on the flanks.
        float rim=smoothstep(.4,.78,length(q));
        q+=land*rim*(n-.5)*.08;
        float h=.012+q.y*.205-.085*q.y*q.y;
        h+=land*rim*(.133*n+.068*sin(q.x*14.+seed)-.104+.09*q.y);
        p=vec3(q.x,h,-q.y);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(site.xyz+p*abs(site.w),1.);
      }`,
    fragmentShader:`
      uniform vec3 stone,sea;
      uniform float clock;
      varying vec3 p;
      varying float land;
      void main(){
        float r=length(p.xz*vec2(.99,1.04));
        float shadow=smoothstep(.36,.58,r);
        vec3 col;
        if(land>.5){
          vec3 normal=normalize(cross(dFdx(p),dFdy(p)));
          float sun=max(0.,dot(normal,vec3(-.79,.46,.4)));
          col=vec3(.018,.027,.05)+stone*.06;
          col+=(.29*stone+vec3(.32,.144,.032))*pow(sun,1.7)*vec3(1.32,.92,.68);
          col*=.92+.08*sin(115.*p.y+5.*p.x);
        }else{
          float wave=sin(11.*p.x+12.*p.z-clock)+sin(22.*p.z+clock*1.4);
          float glint=.5+.5*sin(75.*p.z+wave*1.8-clock*2.);
          float foam=pow(.5+.5*cos(45.*r+wave*1.45-2.*clock),6.)*(1.-smoothstep(.47,.84,r));
          col=sea*1.4+vec3(.0,.18,.21)*(.59+.23*wave);
          col+=vec3(.22,.87,1.)*(.45*foam+pow(glint,5.)*(.26+.11*wave));
          float lights=abs(abs(p.x+.058*wave)-.19);
          col+=vec3(1.23,.35,.12)*exp(-15.*lights)*glint*step(.32,p.z);
        }
        gl_FragColor=vec4(col*(.19+.81*shadow),1.-smoothstep(.59,1.04,r));
      }`,
  }));
  mesh.frustumCulled=mesh.visible=false;
  mesh.renderOrder=3;
  return mesh;
}

export class RaidStage {
  readonly root=new THREE.Group();
  private fire=new HarborFire(this.root);
  private surface=new THREE.Sphere();
  private stars=traces(185,0x90eaff);
  private shields=traces(224,0xffffff);
  private hover='';
  private across=new V();
  private forward=new V();
  private coast?:ReturnType<typeof terrain>;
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
  globe?:THREE.Group;
  departure?:THREE.Group;
  travel:number;
  beat?:HarborBeat;
  time=0;
  get impact() {return this.beat?.kind==='recoil' ? .3 : this.beat?.guard ? .87 : .71;}
  get duration() {return this.impact+((this.beat?.guard || this.beat?.to)?.destroyed?1.46:1);}
  get travelling() {return this.travel<approach;}
  constructor(readonly origin:string,private planet:string) {
    this.travel=origin?0:approach;
    this.shields.material.vertexColors=true;
    this.shields.material.blending=THREE.NormalBlending;
    this.shields.geometry.setAttribute('color',new THREE.BufferAttribute(
      new Float32Array(this.shields.geometry.attributes.position.array.length),3));
    this.shields.renderOrder=4;
    this.root.add(this.stars,this.shields);
  }
  dispose() {
    this.fire.dispose();
    this.coast?.geometry.dispose();
    this.coast?.material.dispose();
    for (const l of [this.stars,this.shields]) {l.geometry.dispose();l.material.dispose();}
    this.root.removeFromParent();
    this.clearBerths();
  }
  // Keep only reusable geometry, materials and scratch space. The globe
  // and every pad belong to the world and may be reused at home.
  detach() {
    this.root.removeFromParent();
    this.clearBerths();
    this.fire.clear();
    this.beat=this.globe=this.departure=undefined;
    this.time=0;this.travel=approach;this.hover='';
    this.wreck.set(0,0,0);
    if (this.coast) this.coast.geometry.instanceCount=0;
    return this;
  }
  private clearBerths() {
    // Landing lights return to the shared pool when the formation changes.
    for (const {pad} of this.berths) pad.lamp.renderOrder=0;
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
    this.clearBerths();
    let sites=0;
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
        const layer=pad.piece.ambit;
        if (building && side>0 && (layer==='land' || layer==='water')) {
          if (!this.coast) this.root.add(this.coast=terrain(this.planet));
          pad.lamp.renderOrder=4;
          this.coast.material.uniforms.base.value[sites++].set(...m.position.toArray(),layer==='land'?size:-size);
        }
        const heading=building?(m.typeId===19?-2.65:.52):side===1?PI+.44:-.44;
        const drop=max(frame.height*.54,size*.21);
        this.berths.push({pad,size,heading,side,wing,drop});
      }
    }
    if (this.coast) this.coast.geometry.instanceCount=sites;
    return width;
  }
  overPlanet(ray:THREE.Ray) {
    return !!this.globe && !this.beat && !this.travelling && ray.intersectsSphere(this.surface.set(this.globe.position,this.globe.scale.x));
  }
  link(hover:string) {
    this.hover=hover;
    if (this.travelling || this.beat) return;
    const lead=this.berths.find(x=>x.side<0 && x.pad.piece.state==='selected');
    if (!lead) return;
    const locks=this.berths.filter(({pad:{piece:s}})=>s.state==='locked');
    return {mode:'battle' as const,intercept:false,frames:[lead.pad.frame!,...locks.map(({pad})=>pad.frame!)]};
  }
  private course(camera:THREE.Camera) {
    const {travel:t,w,h,stars,globe,departure,vertical:v}=this;
    if (!globe) return;
    const skip=ease(t,.27,1.44), warp=skip*(1-ease(t,2.05,3.28)), drift=ease(t,1.62,approach);
    if (departure) {
      this.at(departure.position,(-.42-.8*skip)*w,(-.34-.69*skip)*h,-13);
      departure.scale.setScalar(min(11,.52*w*(1+13/this.distance))*(1-skip*.91));
    }
    // Keep the near limb behind even the rear wing on ultrawide displays.
    const r=min(11.5,(v?.51:.304)*w*(1+14/this.distance));
    const rise=ease(t,1.3,3.67);
    // Keep the distant world behind the formation as the pilot banks the
    // camera. Its limb stays beyond the far wing at every bearing.
    this.at(globe.position,w*lerp(.065,v?.046:.338,drift),h*lerp(.09,v?.34:-.058,drift),0);
    this.delta.copy(camera.position).normalize();
    globe.position.multiplyScalar(1+14/this.distance);
    globe.position.addScaledVector(this.delta,-14-globe.position.dot(this.delta));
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
  private cannon() {
    // A planetary salvo is credited to the world. Use the open limb so
    // the extractor under the sights doesn't appear to fire.
    this.at(this.start,this.w*(this.vertical?.21:.12),this.h*(this.vertical?.04:-.29),-1.4);
  }
  private cover(camera:THREE.Camera) {
    const {shields,berths,start,end,delta,across,forward}=this;
    const {position:points,color}=shields.geometry.attributes;
    const shooter=berths.find(x=>x.pad.piece.side==='own' && x.pad.piece.state==='selected');
    const locked=berths.some(x=>x.pad.piece.state==='locked');
    const hover=!locked && berths.find(x=>x.pad.piece.state==='ready' && x.pad.piece.id===this.hover);
    let n=0;
    const point=(c:THREE.Color)=>{
      if (n>=points.count) return;
      points.setXYZ(n,delta.x,delta.y,delta.z);
      color.setXYZ(n++,c.r,c.g,c.b);
    };
    // A possible reply bends away from the outgoing sightline, even on a
    // portrait display. Direction stays legible without animation.
    const arc=(id:string,other:string,c:THREE.Color)=>{
      if (!id) this.cannon();
      else if (!this.center(id,start)) return;
      if (!this.center(other,end)) return;
      const dashed=c===reply,steps=dashed?19:12;
      forward.subVectors(end,start).normalize();
      across.crossVectors(forward,camera.position).normalize();
      // The low cannon arc clears the middle of the formation. Keep the
      // dashes still so this can't be confused with a shot in flight.
      const bow=!id?-.066*(this.vertical?this.w:this.h):dashed?this.w*.076:c===guard?.59:0;
      for (let i=0;i<steps;i++) for (let j=0;j<2;j++) {
        const u=(i+(dashed?j*.56:j))/steps;
        delta.lerpVectors(start,end,u).addScaledVector(across,sin(PI*u)*bow);
        point(c);
      }
      if (dashed) {
        const r=this.w*(this.vertical?.025:.014);
        for (const side of [-1,1]) {
          delta.lerpVectors(start,end,.5).addScaledVector(across,bow);
          point(c);
          delta.addScaledVector(forward,-r).addScaledVector(across,r*.65*side);
          point(c);
        }
      }
    };
    if (shooter && hover) arc(shooter.pad.piece.id,hover.pad.piece.id,amber);
    const compare=(x:Berth)=>hover?x===hover:!locked || x.pad.piece.state==='locked';
    if (shooter && berths.some(x=>compare(x) && x.pad.piece.cannon)) arc('',shooter.pad.piece.id,reply);
    for (const {pad:{piece}} of berths) {
      if (piece.guards) for (const id of piece.guards) arc(piece.id,id,guard);
      // One trace per possible responder, including a counter from a
      // different layer or a guard also selectable as a target.
      if (shooter && berths.some(x=>compare(x) && x.pad.piece.counters?.includes(piece.id)))
        arc(piece.id,shooter.pad.piece.id,reply);
    }
    shields.geometry.setDrawRange(0,n);
    if (n) {
      uploadRange(points as THREE.BufferAttribute,0,n);
      uploadRange(color as THREE.BufferAttribute,0,n);
    }
  }
  draw(t:number,still:boolean,camera:THREE.Camera) {
    this.course(camera);
    const {travelling,travel,beat:b,vertical:v}=this;
    if (this.coast) {
      this.coast.visible=!travelling && this.coast.geometry.instanceCount>0;
      this.coast.material.uniforms.clock.value=still?0:t;
    }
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
        r.position.lerp(this.globe!.position,(1-sweep)*.59);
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
    if (this.shields.visible) this.cover(camera);
    this.fire.clear();
    if (!b) return;
    const {start,end,aim,delta,time,impact}=this, hit=b.guard || b.to;
    const from=this.center(b.from.id,start);
    // A last-resort blast can resolve after the destroyed hull has
    // already left the formation. Keep its last impact point.
    if (!from && b.kind==='blast') start.copy(this.wreck);
    else if (!from && b.kind!=='cannon') return;
    else if (!from) this.cannon();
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
