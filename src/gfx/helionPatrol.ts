import * as THREE from 'three';

type Flyer = {root:THREE.Group; position:THREE.Vector3; typeId:number; jets:THREE.Object3D[]};
export type Anchorage = {pilot:string;planet:string;height:number;at:number;flag:Flyer & {air:boolean}};
const {sin,cos,hypot,atan2} = Math;
const {damp,smoothstep} = THREE.MathUtils;
const samples=48, interval=1/20, anchor=-.81;
const crossingTime=3.1;
const up=new THREE.Vector3(0,1,0);
const track=(phase:number,i:number,p:THREE.Vector3)=>p.set(
  1.07-3.12*i+3.33*sin(phase),3.57-.45*i-.39*cos(phase)+.10*sin(2*phase),-3.22+.34*i-1.82*cos(phase),
);

/** Two nacelles per ship, one draw for the whole formation. The history is in
 * world space so the exhaust hangs in the air as a ship turns or banks. */
function wakes() {
  const geometry=new THREE.BufferGeometry();
  const centers=new THREE.BufferAttribute(new Float32Array(4*samples*6),3).setUsage(THREE.DynamicDrawUsage);
  const uv:number[]=[], indices:number[]=[];
  for (let i=0;i<4;i++) for (let n=0;n<samples;n++) {
    const v=2*(samples*i+n), t=n/(samples-1);
    uv.push(-1,t,1,t);
    if (n+1<samples) indices.push(v,v+1,v+2,v+1,v+3,v+2);
  }
  geometry.setAttribute('position',centers);
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  const material=new THREE.ShaderMaterial({
    depthWrite:false, transparent:true,
    side:THREE.DoubleSide, forceSinglePass:true,
    uniforms:{thrust:{value:0},time:{value:0},history:{value:0}},
    vertexShader:`
      varying vec2 trail;
      void main(){
        trail=uv;
        vec4 p=modelViewMatrix*vec4(position,1.);
        p.y+=uv.x*(.084-.049*uv.y);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      uniform float thrust, time, history;
      varying vec2 trail;
      void main(){
        float t=trail.y, d=abs(trail.x);
        float pulse=.5+.5*cos(31.*t-time*13.);
        float core=1.-smoothstep(.04,.39+.08*pulse,d);
        // A blue shadow under the bright filament keeps it legible against
        // sunlit clouds. Leave room for the white-hot cone at the nozzle.
        vec3 tint=mix(vec3(.005,.044,.12),vec3(.024,1.92,2.55)*(.76+.4*pulse),core);
        float alpha=(.64+.35*core)*(1.-smoothstep(.36,1.,d))*smoothstep(.025,.16,t);
        gl_FragColor=vec4(tint,alpha*(1.-smoothstep(history*.28,history,t))*thrust);
      }`,
  });
  const mesh=new THREE.Mesh(geometry,material);
  mesh.renderOrder=3;
  mesh.visible=mesh.frustumCulled=false;
  return {mesh,centers};
}

/** Only the surface overview flies a patrol. The location and facing belong
 * to this view, leaving the formation, assigned guards and real orders alone. */
export class HelionPatrol {
  private wake=wakes();
  private socket=new THREE.Vector3();
  private previous:THREE.Group[]=[];
  private angle=anchor;
  private berth=anchor;
  private leg=0;
  private facing=0;
  private speed=1;
  private elapsed=0;
  private station=new THREE.Quaternion().setFromEuler(new THREE.Euler(.29,-.24,.025,'YZX'));
  private turn=new THREE.Quaternion();
  private bearing=new THREE.Euler(0,0,0,'YZX');
  private delta=new THREE.Vector3();
  private seen?:Anchorage;
  private crossing=0;
  private intercept=0;

  constructor(parent:THREE.Group) {
    parent.add(this.wake.mesh);
  }

  update(ships:Flyer[],dt:number,still:boolean,hold:boolean,alert:number,home?:Anchorage) {
    const {mesh,centers}=this.wake;
    const count=Math.min(2,ships.length);
    mesh.visible=false;
    // Both shores must have been seen in play with the same hull. A saved
    // landing report, a visit or a delayed read can't start another pass.
    const old=this.seen;
    // A raider can reach the new shore during the flyover. Start the
    // intercept from the hull's last position instead of snapping to patrol.
    if (alert && this.crossing && old?.flag.air && old.flag===ships[0]) this.intercept=this.crossing;
    if (still || alert) home=undefined;
    const prior=home && old && home.pilot===old.pilot && home.flag===old.flag ? old : undefined;
    const delayed=home && prior && (home.height<prior.height || home.at<prior.at);
    if (!home || !prior || delayed) {
      if (this.crossing) this.previous.length=0;
      this.crossing=0;
    } else if (home.planet!==prior.planet) {
      this.crossing=Number(home.height>prior.height);
      if (this.crossing && home.flag.air) this.angle=-.42;
      this.previous.length=0;
    }
    if (!delayed) this.seen=home;
    if (this.crossing && !hold) this.crossing=Math.max(0,this.crossing-dt/crossingTime);
    if (this.crossing && home && !home.flag.air) {
      // Bring a moored flagship along the quay at its actual deck height.
      home.flag.root.position.x-=4.75*this.crossing**2;
    }
    if (!count) {
      this.previous.length=0;
      this.elapsed=0;
      this.angle=anchor;
      this.leg=this.facing=this.intercept=0;
      this.speed=1;
      return;
    }

    // Break off, turn and rendezvous at a fixed point *on* the track.
    // Complete a turn even if the contact vanishes during the maneuver.
    if (alert>0 || this.leg>0) {
      if (this.leg<1) {
        if (!this.leg) {
          const offset=atan2(sin(this.angle-anchor),cos(this.angle-anchor));
          // Already over the berth? Brake just ahead instead of doubling back.
          this.berth=offset>-.14 && offset<.34 ? anchor+offset+.16 : anchor;
        }
        this.leg=alert===1 || still ? 1 : Math.min(1,this.leg+dt/1.45);
        if (this.leg===1) {this.angle=this.berth;this.facing=1;}
      } else {
        this.facing=still ? alert : Math.max(alert,this.facing-1.25*dt);
        if (!this.facing) this.leg=0;
      }
    }
    const turning=this.leg>0 && this.leg<1;
    if (!turning) this.intercept=0;
    const crossing=this.intercept || (home?.flag.air ? this.crossing : 0);
    const fold=smoothstep(this.leg,.125,.58);
    this.speed=still ? 0 : damp(this.speed,hold ? 0 : 1,hold ? 26 : 4,dt);
    const stride=turning ? 0 : this.speed*(1-smoothstep(this.facing,0,.6));
    this.angle+=.42*stride*dt;
    mesh.material.uniforms.time.value+=dt;
    this.elapsed+=dt;
    const advance=Math.floor(this.elapsed/interval);
    this.elapsed-=advance*interval;
    const uniforms=mesh.material.uniforms;
    uniforms.history.value=Math.min(1,uniforms.history.value+dt/((samples-1)*interval));
    let nozzle=0;
    for (let i=0;i<count;i++) {
      const {root,jets}=ships[i];
      // Offset tracks keep the smaller hull clear of the lead, including
      // when both are head-on at the ends of the ellipse. Face the tangent,
      // bank harder at the tighter turns and climb on the near pass.
      const theta=this.angle-.09*i;
      const s=sin(theta), c=cos(theta);
      let dx=3.33*c, dz=1.82*s, dy=.39*s+.2*cos(2*theta), bank=.17+.31*s*s;
      track(theta,i,root.position);
      if (crossing) {
        // Dive over the new wharf and turn into the patrol. Both the offset
        // and its derivative vanish at the join. Wake sockets, hit tests and
        // the ship's name all travel with the same hull.
        const r=crossing, u=1-r, rate=1/(.42*crossingTime);
        root.position.x-=9*r*r;
        root.position.y+=(1.8-6*u)*r*r;
        root.position.z+=25*u*r*r;
        dx+=18*r*rate;
        dy+=(18*u-9.6)*r*rate;
        dz+=25*(1-3*u)*r*rate;
        bank+=.5*sin(Math.PI*u);
      }
      root.rotation.set(bank,atan2(-dz,dx),atan2(dy,hypot(dx,dz)),'YZX');
      if (turning) {
        // Follow the tangent of a curved approach. Pitch into the turn
        // before accelerating, then face the contact after braking.
        const d=track(this.berth-.09*i,i,this.delta).sub(root.position);
        const bend=.66*fold*(1-fold), slope=.66*(1-2*fold);
        root.position.addScaledVector(d,fold);
        root.position.x+=bend*d.z;
        root.position.z-=bend*d.x;
        const yaw=atan2(-d.z,d.x)+Math.atan(.66);
        const pitch=atan2(d.y,hypot(d.x,d.z));
        this.turn.setFromEuler(this.bearing.set(.4,yaw,pitch));
        root.quaternion.slerp(this.turn,smoothstep(this.leg,0,.24));
        root.rotateOnWorldAxis(up,Math.atan(slope)-Math.atan(.66));
        root.quaternion.slerp(this.station,smoothstep(this.leg,.58,1));
      } else root.quaternion.slerp(this.station,this.facing);

      // Age out old samples at fixed intervals even on a slow frame. Clear
      // each trail when its owner changes, never joining unrelated hulls.
      const reset=this.previous[i]!==root || advance>=samples || stride<.01;
      if (reset) uniforms.history.value=.01;
      this.previous[i]=root;
      root.updateWorldMatrix(true,true);
      for (const jet of jets) if (jet instanceof THREE.Mesh && nozzle<4) {
        jet.scale.y=.31+stride*(.41+.07*sin(theta*42));
        const p=this.socket.setFromMatrixPosition(jet.matrixWorld);
        const start=nozzle++*samples*2;
        if (!reset && advance) centers.array.copyWithin((start+advance*2)*3,start*3,(start+2*(samples-advance))*3);
        const n=reset?samples:Math.max(1,advance);
        for (let k=start;k<start+n*2;k++) centers.setXYZ(k,p.x,p.y,p.z);
      }
    }
    this.previous.length=count;
    if (nozzle && stride>=.01) {
      mesh.geometry.setDrawRange(0,nozzle*(samples-1)*6);
      mesh.material.uniforms.thrust.value=stride;
      centers.needsUpdate=true;
      mesh.visible=true;
    }
  }

  dispose() {
    const {mesh}=this.wake;
    mesh.removeFromParent();
    mesh.geometry.dispose();
    mesh.material.dispose();
    this.previous.length=0;
  }
}
