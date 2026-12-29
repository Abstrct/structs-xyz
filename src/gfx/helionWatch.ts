import * as THREE from 'three';
// One lazy download for the live waterfront. The camera still creates
// the depth pass only on high quality, and the campaign uses neither.
export {HelionFocus} from './helionFocus';
export {HelionMirror,reflectedWave,harborMist} from './helionMirror';
export {HelionPatrol} from './helionPatrol';
export {HelionIndustry,bearings,damageTrail} from './helionIndustry';

// The port goes to night watch. Grade only the distant artwork. Nearby
// machines, the visitor and even the sea retain their own lighting.
function watchSky() {
  const mesh=new THREE.Mesh(new THREE.PlaneGeometry(2,2), new THREE.ShaderMaterial({
    uniforms:{art:{value:null as THREE.Texture|null}, crop:{value:new THREE.Vector4()}, alarm:{value:0}},
    depthWrite:false,toneMapped:false,
    vertexShader:`
      varying vec2 v;
      void main(){v=uv;gl_Position=vec4(position.xy,1.,1.);}
    `,
    fragmentShader:`
      varying vec2 v;
      uniform sampler2D art;
      uniform vec4 crop;
      uniform float alarm;
      void main(){
        vec2 p=v*crop.xy+crop.zw;
        vec3 sky=texture2D(art,p).rgb;
        float haze=exp(-abs(p.y-.51)*5.8);
        float l=dot(sky,vec3(.22,.63,.15));
        vec3 night=sky*vec3(.55,.19,.39)+vec3(.51,.022,.013)*l;
        night+=vec3(.35,.027,.009)*haze*(.14+1.34*l+.38*v.x);
        gl_FragColor=vec4(mix(sky,night,alarm),1.);
        #include <colorspace_fragment>
      }
    `,
  }));
  mesh.frustumCulled=false;
  mesh.renderOrder=-100;
  return mesh;
}

// Four soft searchlights anchored to the crossbars of the harbor masts.
// Face each fan toward the eye, including in the planar reflection.
function searchlights() {
  const geo=new THREE.BufferGeometry(), points:number[]=[], uv:number[]=[], indices:number[]=[];
  for (const x of [-8.7,-6.4,6.4,8.7]) {
    const i=points.length/3;
    for (const u of [-1,1]) for (const v of [0,1]) {
      points.push(x,1.26,-1.59);
      uv.push(u,v);
    }
    indices.push(i,i+1,i+2,i+1,i+2,i+3);
  }
  geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);
  const mesh=new THREE.Mesh(geo,new THREE.ShaderMaterial({
    uniforms:{time:{value:0},alarm:{value:0}}, depthWrite:false, transparent:true,
    side:THREE.DoubleSide,forceSinglePass:true,blending:THREE.AdditiveBlending,
    vertexShader:`
      uniform float time;
      varying vec2 path;
      void main(){
        float edge=step(8.,abs(position.x));
        float angle=sin(time*.79+sign(position.x)*.7+edge*1.9);
        vec3 ray=vec3(-sign(position.x)*(.94+edge*4.+angle*2.5),6.4,-2.9+1.4*angle);
        vec3 normal=normalize(cross(ray,cameraPosition-position));
        float w=.18+uv.y*.9;
        vec3 p=position+uv.y*ray+uv.x*w*normal;
        path=vec2(uv.x*w,uv.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader:`
      varying vec2 path;
      uniform float alarm;
      void main(){
        float v=path.y, u=abs(path.x)/(.18+v*.9);
        float cone=(1.-smoothstep(.48,1.,u))*(1.-smoothstep(.0,.94,v));
        float core=exp(-4.*u-15.*v);
        gl_FragColor=vec4(vec3(1.65,.58,.21),alarm*(.31*cone+1.55*core));
      }
    `,
  }));
  mesh.frustumCulled=false;
  mesh.renderOrder=3;
  return mesh;
}

export class HelionWatch {
  private sky=watchSky();
  private fans=searchlights();
  constructor(parent:THREE.Group) {
    parent.add(this.sky,this.fans);
    this.sky.visible=this.fans.visible=false;
  }
  update(art:THREE.Texture,time:number,alarm:number,ground:boolean) {
    const u=this.sky.material.uniforms;
    this.sky.visible=alarm>0;
    this.fans.visible=ground && alarm>0;
    if (!this.sky.visible) return false;
    u.art.value=art;
    u.crop.value.set(art.repeat.x,art.repeat.y,art.offset.x,art.offset.y);
    u.alarm.value=alarm;
    this.fans.material.uniforms.time.value=time;
    this.fans.material.uniforms.alarm.value=alarm;
    return true;
  }
  dispose() {
    for (const mesh of [this.sky,this.fans]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
