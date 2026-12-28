import * as THREE from 'three';

type Volley={
  origin:THREE.Vector3; end:THREE.Vector3; aim:THREE.Vector3;
  time:number; impact:number; duration:number; weapon:string; projectiles?:number;
  kind:'shot'|'counter'|'recoil'|'cannon'|'blast';
  home:boolean; miss?:'evade'|'planet'; blocked:boolean;
  damage:number; destroyed:boolean; still:boolean; radius:number; shooter?:number;
  boats?:THREE.Group[];
  ruin?:THREE.Vector3;
};
const V=THREE.Vector3;
const {sin,cos,min,max,exp}=Math;
const {smoothstep}=THREE.MathUtils;
const cyan=0x22eeff, amber=0xff6213;
const forward=new V(0,0,1), whiteHot=new THREE.Color(0xffbd61);

// A ball of light, a line between two 3D points, a wisp or a pressure
// wave. Expand into the eye of each camera, including the sea reflection.
// Premultiplied alpha mixes additive cores and dark smoke in one draw.
function volley() {
  return new THREE.InstancedMesh(new THREE.PlaneGeometry(),new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,premultipliedAlpha:true,
    vertexShader:`
      varying vec2 p;
      varying vec4 c;
      varying float mode;
      void main(){
        p=uv*2.-1.;
        vec4 a=modelViewMatrix*instanceMatrix[3], b=modelViewMatrix*instanceMatrix[1];
        vec3 k=instanceMatrix[0].xyz;
        c=vec4(instanceColor,k.y);
        mode=k.z;
        if(mode<.5){
          vec2 d=b.xy-a.xy;
          a=mix(a,b,uv.x);
          float w=mode<0. ? .23+.77*uv.x : 1.;
          a.xy+=p.y*k.x*w*vec2(-d.y,d.x)/max(length(d),.0001);
        }else a.xy+=p*k.x;
        gl_Position=projectionMatrix*a;
      }`,
    fragmentShader:`
      varying vec2 p;
      varying vec4 c;
      varying float mode;
      void main(){
        float d=dot(p,p);
        if(mode<.5){
          float a=abs(p.y);
          float core=1.-smoothstep(.04,.18,a);
          float edge=1.-smoothstep(.37,.9,a);
          float fade=mode==0. ? smoothstep(-1.,-.71,p.x) : 1.;
          gl_FragColor=vec4(c.rgb*(core*2.6+exp(-a*4.))+.8*core,.76*edge)*fade;
        }else if(mode<1.5){
          float flash=exp(-d*36.)+.22*exp(-d*5.);
          float streak=exp(-54.*abs(p.y)-3.5*abs(p.x));
          gl_FragColor=vec4(c.rgb*(flash+streak)+vec3(exp(-d*150.)),0.);
        }else if(mode<2.5){
          vec2 q=p+.13*sin(p.yx*5.+c.a*9.)+.07*cos(p*12.-c.a*15.);
          float r=length(q);
          float fog=.81*(1.-smoothstep(.3,.92,r));
          gl_FragColor=vec4(c.rgb*(.73+r)*fog,fog);
        }else{
          float r=abs(length(p)-.77);
          gl_FragColor=vec4(c.rgb*(.5*exp(-r*21.)+exp(-r*89.)),0.);
        }
        gl_FragColor*=min(1.,c.a);
      }`,
  }),128);
}

// The ripple propagates across the spherical field from the exact point
// of interception. Its cells stay fixed to the field while the view orbits.
function shield() {
  return new THREE.Mesh(new THREE.SphereGeometry(1,48,28),new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,premultipliedAlpha:true,
    uniforms:{strength:{value:0},age:{value:0},hit:{value:new V()},tint:{value:new THREE.Color()}},
    vertexShader:`
      varying vec2 p;
      varying vec2 arc;
      uniform vec3 hit;
      void main(){
        vec4 v=modelViewMatrix*vec4(position,1.);
        p=uv*vec2(18.,10.3923);
        arc=vec2(dot(normalMatrix*normal,normalize(-v.xyz)),dot(normal,hit));
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader:`
      varying vec2 p;
      varying vec2 arc;
      uniform vec3 tint;
      uniform float strength,age;
      void main(){
        vec2 m=vec2(1.,1.732);
        vec2 a=mod(p,m)-.5*m,b=mod(p+.5*m,m)-.5*m;
        vec2 h=abs(dot(a,a)<dot(b,b)?a:b);
        float cell=smoothstep(.42,.5,max(h.x,dot(h,vec2(.5,.866))));
        float wave=exp(-abs(1.-arc.y-age*3.7)*11.);
        float rim=exp(-max(0.,arc.x)*5.);
        float power=2.4*rim+.6*wave+cell*(.24+wave)+.038;
        gl_FragColor=vec4(tint*power,.24+.31*cell+.38*rim)*strength;
      }`,
  }));
}

/** Stateless with respect to the simulation. The same shot time gives the
 * same paths and debris, including a single readable reduced-motion pose. */
export class HarborFire {
  private batch=volley();
  private field=shield();
  private metal=new THREE.InstancedMesh(new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({roughness:.46,metalness:.52}),36);
  private part=new THREE.Object3D();
  private color=new THREE.Color();
  private p=new V();
  private q=new V();
  private center=new V();

  constructor(parent:THREE.Group) {
    for (const mesh of [this.field,this.batch,this.metal]) {
      mesh.frustumCulled=mesh.visible=false;
      mesh.renderOrder=mesh===this.batch?6:5;
      parent.add(mesh);
    }
    this.batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.metal.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  private light(mode:number,p:THREE.Vector3,r:number,tint:number,strength:number,q=p) {
    if (strength<=0) return;
    const i=this.batch.count++;
    this.batch.setMatrixAt(i,this.part.matrix.set(
      r,q.x,0,p.x,
      strength,q.y,0,p.y,
      mode,q.z,0,p.z,
      0,1,0,1,
    ));
    this.batch.setColorAt(i,this.color.setHex(tint).multiplyScalar(max(1,strength)));
  }

  draw(input:Volley) {
    this.clear();
    const {origin,end,aim,impact,weapon,kind,home,miss,blocked,destroyed,damage,radius}=input;
    const {batch,metal,p,q,field,center,part}=this;
    const time=input.still ? impact+.094 : input.time;
    const age=time-impact, fade=1-smoothstep(time,input.duration-.38,input.duration);
    const bolt=home?cyan:amber, barrier=home?amber:cyan;
    const evade=miss==='evade', planet=miss==='planet', guarded=blocked || planet;
    const r=planet ? max(1.28,radius) : radius;
    center.copy(end);
    if (guarded) {
      const u=field.material.uniforms;
      const axis=u.hit.value;
      if (planet) axis.subVectors(end,aim);
      else axis.subVectors(origin,end);
      axis.normalize();
      center.addScaledVector(axis,-r);
      field.position.copy(center);
      field.scale.setScalar(r);
      field.visible=age>-.29 && age<.82;
      u.strength.value=smoothstep(age,-.29,-.046)*(1-smoothstep(age,.24,.82));
      u.age.value=age;
      u.tint.value.setHex(barrier);
    }

    if (kind!=='recoil' && age<.56) {
      const shots=min(3,input.projectiles || 1);
      const guided=weapon==='guided' && shots===1;
      const power=kind==='cannon' ? 1.5 : kind==='counter' ? .82 : 1;
      const charge=smoothstep(time,.01,.22)*(1-smoothstep(time,.22,impact+.2));
      this.light(1,origin,1.25*power,bolt,3.9*charge);
      if (time>.22) {
        const t=(time-.22)/max(.02,impact-.22);
        const head=min(evade ? 1.64 : 1,t*(guided ? .64+.36*t : 1));
        const tail=evade ? min(1.64,max(0,t-1)) : smoothstep(age,.045,.56);
        const gain=(1-smoothstep(age,.06,.56))*power;
        // Plasma bombs clear the belly bay horizontally, then fall.
        const bomb=guided && input.shooter===6;
        const arc=bomb ? max(0,(origin.y-end.y)/4) : guided ? min(.92,.12*origin.distanceTo(end)) :
          input.shooter===8 && weapon==='unguided' ? min(1.25,.19*origin.distanceTo(end)) : 0;
        const n=arc?22:1;
        if (shots>1) {
          // Stagger the tracers. Only the last arrival resolves damage.
          for (let i=0;i<shots;i++) {
            const h=input.still ? 1-.19*i : t*(1+.18*(shots-1))-.18*i;
            if (h<=0) break;
            if (h>=1.17) continue;
            p.lerpVectors(origin,end,max(0,h-.17));
            q.lerpVectors(origin,end,min(1,h));
            p.y+=.12*(1-i)*max(0,h-.17);
            q.y+=.12*(1-i)*min(1,h);
            this.light(0,p,.133,bolt,gain,q);
            this.light(1,q,.42,bolt,gain);
          }
        } else {
          p.lerpVectors(origin,end,tail);
          p.y+=4*arc*tail*(1-tail);
          for (let i=1;i<=n;i++) {
            const u=tail+(head-tail)*i/n;
            q.lerpVectors(origin,end,u);
            q.y+=4*arc*u*(1-u);
            const k=arc ? min(1,.17+.078*i) : 1;
            this.light(arc ? .25 : 0,p,.238*k*power,bolt,k*gain,q);
            p.copy(q);
          }
          this.light(1,p,.82*power,bolt,4*gain);
        }
        if (guided && !bomb && age<0) {
          q.subVectors(end,origin);
          q.y+=4*arc*(1-2*head);
          q.normalize();
          part.quaternion.setFromUnitVectors(forward,q);
          // Sleeve, dark tip and stabilizers share the debris draw.
          for (let i=0;i<3;i++) {
            part.position.copy(p).addScaledVector(q,i===0 ? -.13 : i===1 ? .045 : -.25);
            part.scale.set(.084,i===2 ? .19 : .084,i ? .079 : .29);
            part.updateMatrix();
            metal.setMatrixAt(metal.count,part.matrix);
            metal.setColorAt(metal.count++,this.color.setHex(i ? 0x304465 : 0xfff6d6));
          }
        }
      }
    }

    if (age>=0 && !evade) {
      const burning=!planet && (damage>0 || destroyed);
      const scale=destroyed ? 1.62 : burning ? 1 : .8;
      const heat=guarded ? barrier : burning ? 0xff9227 : 0xabbffa;
      const pulse=exp(-5*age);
      this.light(3,end,(.34+age*4.3)*scale,heat,3.1*pulse);
      if (burning) {
        // Smoke catches the short burst of heat before darkening. Wind
        // bends it toward the water while the heavy plating falls clear.
        for (let i=0;i<14;i++) {
          const t=age-.031*i;
          if (t<0) break;
          const k=min(1,t*3)*scale;
          p.copy(center);
          p.x+=k*.34*sin(i*4.7)+.26*t*t;
          p.y+=t*(.67+.3*cos(i))+.19*k*cos(i*4.7);
          p.z+=.27*scale;
          this.light(2,p,(.21+.42*t)*scale,0x202338,.79*fade*(1-smoothstep(t,.32,1.1)));
          this.light(1,p,.61*scale,0xff4807,fade*1.84*exp(-t*12));
        }
      }
      for (let i=0;i<(destroyed?41:23);i++) {
        const a=i*2.4+.61*sin(i*7.31), t=age-.023*(i%5);
        if (t<0) continue;
        const speed=scale*(2.3+1.84*sin(i*7.1));
        const gain=1-smoothstep(t,.08,.34+.1*(i%5));
        const vx=cos(a)*speed,vy=sin(a)*speed+.68,vz=sin(2*a)*2;
        p.set(vx*t,vy*t-2.7*t*t,vz*t).add(end);
        if (gain) {
          q.set(vx,vy-5.4*t,vz).multiplyScalar((.083+.048*cos(i*5))*gain).add(p);
          this.light(-1,p,.09*scale,i%3 ? heat : 0xffe37b,gain,q);
        }
        if (burning && i%2===0 && p.y>0) {
          const size=(destroyed ? .13 : .052)*(1+.48*sin(i))*fade;
          part.position.copy(p);
          part.scale.set(size,.48*size,1.36*size);
          part.rotation.set(i+6*t,3*i-9*t,i*4+17*t);
          part.updateMatrix();
          metal.setMatrixAt(metal.count,part.matrix);
          metal.setColorAt(metal.count++,this.color.setHex(i%4?0x243450:0x873526).lerp(whiteHot,pulse));
        }
      }
      this.light(1,end,(guarded?1.25:1.9)*scale,heat,(guarded?3.6:5.3)*pulse);
    }
    // Keep the collapsed plating on the same foundation as the battery
    // answers. It belongs to this exchange and cannot be selected.
    if (input.ruin) {
      const fall=kind==='cannon' ? 1 : smoothstep(age,.08,.47);
      for (let i=0;i<13;i++) {
        const a=i*2.4,r=.29*Math.sqrt(i)*fall;
        p.set(r*cos(a),.13+.08*cos(i),r*sin(a)).add(input.ruin);
        part.position.copy(p);
        part.rotation.set(.5*sin(i),a,.46*cos(i));
        part.scale.set(.76,.21,.49).multiplyScalar(fall);
        part.updateMatrix();
        metal.setMatrixAt(metal.count,part.matrix);
        metal.setColorAt(metal.count++,this.color.setHex(i%2?0x465066:0x241e30));
        this.light(1,p,.6,0xff4506,fall*(1+.71*sin(time*9+i)));
        const u=(i/13+time*.58)%1;
        p.y+=u*1.86;
        p.x-=u*u;
        this.light(2,p,.58+.65*u,0x241e30,fall*(1-u));
      }
    }
    // Broken foam at the waterline, spreading out from each bow. At most
    // 24 extra quads in the same draw as the missile trail and sparks.
    if (input.boats) for (const boat of input.boats) {
      if (!boat.visible) continue;
      for (let i=0;i<12;i++) {
        const u=(time*.5+Math.floor(i/2)/6)%1;
        p.set(.43-u,0,(i%2?1:-1)*(.06+.26*u)).multiply(boat.scale).applyQuaternion(boat.quaternion).add(boat.position);
        p.y=-.91;
        this.light(2,p,.11+.27*u,0xb6edff,.62*sin(u*Math.PI)*fade);
      }
    }
    for (const mesh of [batch,metal]) {
      mesh.visible=mesh.count>0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate=mesh.instanceColor!.needsUpdate=true;
    }
  }

  clear() {
    this.field.visible=this.batch.visible=this.metal.visible=false;
    this.batch.count=this.metal.count=0;
  }

  dispose() {
    for (const mesh of [this.field,this.batch,this.metal]) {
      mesh.removeFromParent();
      if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
