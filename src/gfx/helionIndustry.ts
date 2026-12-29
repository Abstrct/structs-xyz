import * as THREE from 'three';
import { typeOf } from '../data/catalogue';
import type { RigMode } from '../game/helionLife';
import type { Bearing } from './hull/kit';
import { hullGeometry } from './hull/recipes';
import { uploadInstances,uploadRange } from './stream';

const { sin, cos, PI }=Math;
const cycle=(v:number)=>v-Math.floor(v);
const steel=0x748ca1, dark=0x15263b, ore=0xff9a31, plasma=0x58eaff;

// Only the animated copy moves. Recipe coordinates stay intact for the
// other boards and every frame starts from the authored neutral pose.
export function bearings(body:THREE.Mesh,id:number) {
  const joints:Bearing[]=hullGeometry(id)!.userData.joints;
  const rest=body.geometry, moving=rest.clone();
  const pos=moving.getAttribute('position') as THREE.BufferAttribute;
  const norm=moving.getAttribute('normal') as THREE.BufferAttribute;
  pos.setUsage(THREE.DynamicDrawUsage);
  norm.setUsage(THREE.DynamicDrawUsage);
  const p=rest.getAttribute('position'), n=rest.getAttribute('normal');
  const muzzle=id===19 ? new THREE.Vector3() : undefined;
  let last=0, prev=0, pitch=0, yaw=0;
  function pose(time:number,warn=0,sight?:{point:THREE.Vector3;weight:number}) {
    let turn=THREE.MathUtils.lerp(.24*sin(time*.55),-1.67,warn),lift=0;
    if (sight) {
      const {x,y,z}=body.worldToLocal(sight.point);
      const range=Math.hypot(x,z);
      // Aim down the right barrel, offset from the turret's centre.
      turn=THREE.MathUtils.lerp(turn,Math.atan2(-z,x)+Math.asin(.239/range),sight.weight);
      lift=(Math.atan2(y-.894,range)-.487)*sight.weight;
    }
    if (last===time && prev===warn && pitch===lift && yaw===turn) return;
    last=time; prev=warn; pitch=lift; yaw=turn;
    body.geometry=moving;
    if (muzzle) {
      // Elevate both barrels about the trunnions, then traverse the
      // entire turret. The muzzle follows exactly the same two hinges.
      muzzle.set(1.264*cos(.487+lift),.894+1.264*sin(.487+lift),.239).applyAxisAngle(body.up,turn);
    }
    for (const joint of joints) {
      const {motion,x,y,z,from,to}=joint;
      // Sweep the horizon, then turn out over the approach lane. The
      // warning never fires a weapon or modifies a defense assignment.
      const angle=motion==='reel' ? 0 : motion==='track' ? turn :
        motion==='scan' ? .79*sin(time*.87) :
        time*(motion==='spin' ? .76 : motion==='counter' ? -.47 : .38);
      const hinge=motion==='reel' ? time/.179 : muzzle && y ? lift : 0;
      const c=cos(angle),s=sin(angle),a=cos(hinge),b=sin(hinge);
      for (let i=from;i<to;i++) {
        const dx=p.getX(i)-x, dy=p.getY(i)-y, dz=p.getZ(i)-z;
        const nx=n.getX(i),ny=n.getY(i),nz=n.getZ(i);
        const u=a*dx-b*dy, v=a*nx-b*ny;
        pos.setXYZ(i,x+c*u+s*dz,y+b*dx+a*dy,z-s*u+c*dz);
        norm.setXYZ(i,c*v+s*nz,b*nx+a*ny,-s*v+c*nz);
      }
    }
    // Joints are ordered, nonoverlapping runs of whole faces. One span
    // covers the adjacent bearings without uploading the base every frame.
    if (joints.length) {
      const from=joints[0].from,to=joints[joints.length-1].to;
      uploadRange(pos,from,to);
      uploadRange(norm,from,to);
    }
  }
  return {pose,muzzle,dispose(){body.geometry=rest;moving.dispose();}};
}

// One batch for both additive light spills and translucent exhaust. Create
// quads in view space to keep their shape even in the mirrored harbor.
function atmosphere(capacity=24) {
  return new THREE.InstancedMesh(new THREE.PlaneGeometry(),new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,premultipliedAlpha:true,
    vertexShader:`
      varying vec2 q; varying vec3 tint; varying float age;
      void main() {
        q=2.*uv-1.;
        tint=instanceColor;
        age=instanceMatrix[2].z-2.;
        vec4 eye=modelViewMatrix*instanceMatrix[3];
        eye.xy+=position.xy*instanceMatrix[0].x*length(modelViewMatrix[0].xyz);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying vec2 q; varying vec3 tint; varying float age;
      void main() {
        float d=dot(q,q);
        if (age<0.) {
          float beam=.54*exp(-d*5.5)+.46*exp(-d*36.);
          gl_FragColor=vec4(tint*beam,0.);
        } else {
          // A curling, wind-sheared wisp with a narrow sunlit rim.
          vec2 p=q+.1*sin(q.yx*5.+age*9.)+.045*cos(q*12.+age*12.);
          float r=dot(p,p);
          float fog=(1.-smoothstep(.2,.78,r))*(1.-age);
          float a=.42*fog;
          gl_FragColor=vec4(tint*(.66+r)*a,a);
        }
      }`,
  }),capacity);
}

/** One exhaust batch for both patrol berths and all three installations.
 * A fire marks confirmed critical HP, never a forecast from an order. */
export function damageTrail(parent:THREE.Group) {
  const smoke=atmosphere(60), at=new THREE.Vector3(), mat=new THREE.Matrix4(), tint=new THREE.Color();
  smoke.visible=smoke.frustumCulled=false;
  smoke.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  parent.add(smoke);
  function update(hulls:{root:THREE.Group;health?:number;typeId:number;height:number}[],t:number) {
    smoke.count=0;
    for (const {root,health,typeId,height} of hulls) {
      if (!health || health*2>typeOf(typeId).maxHealth || !root.visible || smoke.count>=60) continue;
      const size=typeId>=14 ? 1.72 : 1;
      if (typeId>=14) at.set(.09,height*.81,.18);
      else at.set(-.26,.07,.11);
      at.multiplyScalar(root.scale.x).applyQuaternion(root.quaternion).add(root.position);
      for (let i=0;i<12;i++) {
        const u=cycle(t*.88+i/10), fire=i>=10;
        const age=fire ? -1 : u*u, r=size*(fire ? .5+.084*sin(t*16+i) : .28+.66*u);
        const n=smoke.count++;
        smoke.setMatrixAt(n,mat.makeScale(r,r,2+age).setPosition(
          at.x-(fire ? 0 : u*(.52+.11*cos(t*4+i))),at.y+size*(fire ? .09*u : u),at.z));
        smoke.setColorAt(n,tint.setHex(fire?0xff5510:0x251d29).multiplyScalar(fire?3.7:1));
      }
    }
    smoke.visible=!!smoke.count;
    uploadInstances(smoke);
  }
  return {smoke,update,dispose(){
    smoke.removeFromParent(); smoke.dispose(); smoke.geometry.dispose(); smoke.material.dispose();
  }};
}

/** Two draws per working rig. Everything is in local recipe coordinates,
 * including the drill's skip, the pressure tanks and the offset exhaust.
 * A stroke never advances the separate daily credit lamps. */
export class HelionIndustry {
  private root=new THREE.Group();
  private parts=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial({vertexColors:true}),64);
  private vapor=atmosphere();
  private pivot=new THREE.Object3D();
  private tint=new THREE.Color();
  private reel?:ReturnType<typeof bearings>;
  private last='';

  constructor(body:THREE.Mesh,typeId:number) {
    if (typeId===14) this.reel=bearings(body,14);
    // Facet shading keeps the tumbling ore and metal collars readable even
    // with the harbor lights down. Bright inserts retain an emissive core.
    const g=this.parts.geometry,n=g.getAttribute('normal');
    const shade=new THREE.BufferAttribute(new Float32Array(n.count*3),3);
    for(let i=0;i<n.count;i++) {
      const v=.67+.26*n.getY(i)+.13*n.getZ(i)-.15*n.getX(i);
      shade.setXYZ(i,v,v,v);
    }
    g.setAttribute('color',shade);
    for (const batch of [this.parts,this.vapor]) {
      batch.count=0;
      batch.raycast=()=>{};
      // The owning rig is already limited to the visible inspection pads.
      batch.frustumCulled=false;
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.root.add(batch);
    }
    this.root.visible=false;
    body.add(this.root);
  }

  private block(x:number,y:number,z:number,w:number,h:number,d:number,color:number,
                gain=1,yaw=0,roll=0) {
    this.pivot.position.set(x,y,z);
    this.pivot.rotation.set(0,yaw,roll,'YXZ');
    this.pivot.scale.set(w,h,d);
    this.pivot.updateMatrix();
    const i=this.parts.count++;
    this.parts.setMatrixAt(i,this.pivot.matrix);
    this.parts.setColorAt(i,this.tint.setHex(color).multiplyScalar(gain));
  }

  private haze(x:number,y:number,z:number,width:number,color:number,gain:number,age=-1) {
    const i=this.vapor.count++;
    this.vapor.setMatrixAt(i,this.pivot.matrix.makeScale(width,width,2+age).setPosition(x,y,z));
    this.vapor.setColorAt(i,this.tint.setHex(color).multiplyScalar(gain));
  }

  private extract(t:number) {
    // Pay out cable, bite the seam, wind back up. Spin the cutter sleeve
    // continuously around the fixed beam while both winches reverse.
    const turn=2.65*t/(2*PI);
    const bite=.5-.5*cos(2.65*t), stroke=.39*bite, y=.958-stroke;
    const heat=.19+.81*bite**4;
    this.reel!.pose(stroke);
    this.block(0,y,0,.187,.208,.187,dark,1,t*3.2);
    this.block(0,y-.072,0,.216,.049,.216,ore,2+heat*3,t*3.2);
    this.block(0,y+.097,0,.224,.044,.224,steel,1,t*3.2);
    for (let i=0;i<6;i++) {
      const a=t*3.2+i*PI/3;
      this.block(.135*cos(a),y,.135*sin(a),.052,.112,.079,i%2?steel:ore,1.5,-a,.26);
    }
    this.haze(0,.477,.08,1.37,0xff671c,1.65*heat);
    this.haze(0,y,.12,.74,ore,.72+heat);
    // Each downstroke sends a short burst into the existing ore skip.
    for (let i=0;i<5;i++) {
      const u=cycle(turn-.34-i*.067)/.32;
      if (u>=1) continue;
      const size=.057+.009*(i%3);
      this.block(.12+.046*sin(i*5)+u*.06,.42+.1*u+(1.16+.17*(i%2))*u*(1-u),.06+.47*u,
        size,size*.78,size*1.3,ore,1.3+heat*2,i+7*u,5*u);
    }
    // Gravity bends the swarf away from the bore. Align each spark to
    // its velocity and cool it before it reaches the deck.
    for (let i=0;i<20;i++) {
      const v=1.05+.32*(i%5), reach=.41+.12*(i%4);
      const u=cycle(turn-.27-.34*cycle(i*.618))/(.23*Math.sqrt(v));
      if (u>=1) continue;
      const a=i*2.4, r=.115+u*reach;
      const k=(1-u)*1.5;
      this.block(r*cos(a),.42+v*u*(1-u),r*sin(a),.082*k,.021*k,.02*k,
        i%3?ore:0xffdd76,2.8+heat*4,-a,Math.atan2(v*(1-2*u),reach));
    }
    for (let i=0;i<6;i++) {
      const u=cycle(t*.72+i/6), a=i*2.4;
      this.haze(.48*u*cos(a),.42+.51*u,.42*u*sin(a),.25+.49*u,0xffaa52,.28+heat,u);
    }
  }

  private refine(t:number,warning:number) {
    // Ignite the three furnace doors in sequence, then run the condensate
    // collars up both pressure vessels and into their common return pipe.
    for (let i=0;i<3;i++) {
      const x=-.406+.229*i,k=.16+.84*(.5+.5*cos(t*3.2-i*1.14))**2;
      for (const side of [-1,1]) this.block(x,.548+.043*side,.461,.112,.047,.016,plasma,k*5);
      this.haze(x,.548,.49,.62,plasma,.61*k);
    }
    for (const side of [-1,1]) {
      const u=cycle(t*.52+.125*side), z=.32*side;
      const y=.426+.64*u, gain=sin(PI*u);
      for (let i=0;i<10;i++) {
        const a=i*PI/5+t*1.9, r=.232-.126*THREE.MathUtils.smoothstep(y,.821,.96);
        this.block(.453+r*cos(a),y,z+r*sin(a),.03,.035,.105,plasma,1+3.8*gain,-a);
      }
      this.haze(.453,y,z,.93,plasma,.92*gain);
      this.block(.45-.28*u,1.054,z,.074,.108,.108,0xa8fcff,3);
    }
    const pulse=.5+.5*sin(3.27*t);
    this.haze(-.4,1.56,-.2,1.2,plasma,.84+.5*pulse);
    // Low, windblown steam keeps the firing lane legible under red alert.
    for (let i=0;i<14;i++) {
      const u=cycle(.54*t+i/14);
      const drift=(.64+.57*warning)*u*u+.081*u*sin(t*2-8*u);
      this.haze(-.4+drift+.055*sin(13*u+i),1.55+u*(1.46-.26*u-.57*warning),-.2+.09*cos(i*5+u*6),
        .26+(.62+.13*sin(i*4)-.22*warning)*u,0xb4ecff,1.38+.35*pulse,u);
    }
  }

  update(mode:RigMode,time:number,still:boolean,warning=0) {
    const working=mode==='running'||mode==='held';
    if (mode===this.last && (!working || still)) return;
    this.last=working&&!still?'':mode;
    this.parts.count=this.vapor.count=0;
    this.root.visible=mode!=='off';
    if (working) {
      const t=still?1.03:time;
      if (this.reel) this.extract(t);
      else this.refine(t,warning);
    } else this.reel?.pose(0);

    // A single cool lamp invites a start. A pair of steady warm lights
    // and a stopped motor mean the pilot can finish the shift here.
    if (mode==='idle' || mode==='ready') {
      const [x,y,z]=this.reel?[0,1.508,0]:[-.4,1.556,-.2];
      const ready=mode==='ready', color=ready?0xffdb75:plasma;
      this.block(x,y+.022,z,ready?.32:.135,.048,.135,dark);
      for (const dx of ready?[-.095,.095]:[0]) this.block(x+dx,y+.088,z,.084,.09,.084,color,3.7);
      this.haze(x,y+.088,z,.52,color,.74);
    }
    // Mount the gate on the plinth face above the credit lamps. The near
    // facet differs for the two machines because their workings face out.
    if (mode==='held' || mode==='credited') {
      const a=this.reel ? -PI/6 : PI/6, r=this.reel ? .742 : .789;
      const x=(r+.043)*sin(a),z=(r+.043)*cos(a);
      this.block(r*sin(a),.209,r*cos(a),.594,.129,.062,dark,1,a);
      for (const side of [-.267,.267]) this.block(x+side*cos(a),.209,z-side*sin(a),.026,.102,.031,steel,1.3,a);
      if (mode==='held') {
        for(let i=-1.5;i<=1.5;i++) this.block(x+i*.122*cos(a),.209,z-i*.122*sin(a),
          .06,.091,.026,ore,3,a,-.45);
      } else this.block(x,.209,z,.437,.049,.026,0x53ffb9,3,a);
    }
    for (const batch of [this.parts,this.vapor]) {
      batch.visible=!!batch.count;
      uploadInstances(batch);
    }
  }

  dispose() {
    this.root.removeFromParent();
    this.reel?.dispose();
    for (const batch of [this.parts,this.vapor]) {
      batch.dispose();
      batch.geometry.dispose();
      batch.material.dispose();
    }
  }
}
