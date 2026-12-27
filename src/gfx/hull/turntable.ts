/* The inspection rig uses the upright mesh. Pivot coordinates come from
 * the recipe, before centering and framing. Board geometry stays static. */
import * as THREE from 'three';
import { hullGeometry } from './recipes';
import type { Bearing } from './kit';
import type { HullModel } from './model';

const channels = { track:1, elevate:2, reel:3, spin:4, orbit:5, counter:6, scan:7, burn:8 };

export function fitTurntable(type: number, model: HullModel, mat: THREE.MeshStandardMaterial, time: THREE.IUniform<number>) {
  const geo = model.geometry;
  if (!geo.hasAttribute('joint')) {
    const raw = hullGeometry(type)!;
    const c = raw.boundingBox!.getCenter(new THREE.Vector3());
    const scale = model.width / raw.boundingBox!.getSize(new THREE.Vector3()).x;
    const joints = new THREE.BufferAttribute(new Float32Array(geo.getAttribute('position').count*4),4);
    for (const j of raw.userData.joints as Bearing[]) {
      // A bell faces along X. Its first component is the radius at the lip.
      const x = (j.motion==='burn' ? j.x : j.x-c.x)*scale;
      for (let i=j.from;i<j.to;i++) joints.setXYZW(i,x,(j.y-c.y)*scale,(j.z-c.z)*scale,channels[j.motion]);
    }
    geo.setAttribute('joint',joints);
  }
  const base = mat.onBeforeCompile;
  mat.customProgramCacheKey = () => 'codex-rig-1';
  mat.onBeforeCompile = (s,renderer) => {
    base.call(mat,s,renderer);
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader
      .replace('#include <common>','#include <common>\nattribute vec4 joint; uniform float uTime; varying vec3 vBell;')
      .replace('#include <beginnormal_vertex>', /* glsl */ `
        #include <beginnormal_vertex>
        float channel = joint.w;
        vBell.xy = channel==8. ? (position.yz-joint.yz)/joint.x : vec2(2.);
        // Interpolate along the actual wall, including the hexagonal facets.
        vBell.z = step(.8,length(vBell.xy));
        float t = uTime;
        float angle = 0.;
        // A gun traverses its arc, pauses on the far bearing, then returns.
        float swing = sin(t*.84 + joint.x*.35);
        if (channel==1.) angle = .28*swing*(1.5-.5*swing*swing);
        if (channel==2.) angle = .1*sin(t*1.27);
        if (channel==3.) angle = -t*1.04;
        if (channel==4.) angle = t*.76;
        if (channel==5.) angle = t*.38;
        if (channel==6.) angle = -t*.47;
        if (channel==7.) angle = .67*sin(.87*t);
        bool hinge = channel==2. || channel==3.;
        float a = cos(angle), b = sin(angle);
        mat3 drive = hinge ? mat3(a,b,0.,-b,a,0.,0.,0.,1.) : mat3(a,0.,-b,0.,1.,0.,b,0.,a);
        objectNormal = drive*objectNormal;
      `)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = joint.xyz + drive*(transformed-joint.xyz);');
    s.fragmentShader = 'varying vec3 vBell;\n' + s.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
      float tag = floor(vMapUv.x*16.);
      float r = length(vBell.xy);
      float w = max(.012,fwidth(r)), fw = fwidth(vBell.z);
      if (r<1.01) {
        float arc = 1.-smoothstep(.055,.085+fw,abs(vBell.z-.47));
        float core = 1.-smoothstep(.17,.36+w,r);
        vec3 tint = normalize(uRim);
        outgoingLight = outgoingLight * (.15+.23*arc) + tint * (arc*.71+.17*(1.-r))
          + totalEmissiveRadiance * (.22+core) + vec3(1.4)*core*length(totalEmissiveRadiance);
      }
      // Ripple highlights run from bow to stern in local space. The
      // wake is outside the hull. Keep its water out of the faction rim.
      if (tag==13.) {
        vec2 p = vObjPos.xz;
        float wave = sin(23.*p.x + uTime*2.8 + 3.*cos(p.y*8.-uTime));
        float edge = smoothstep(.64,1.,wave);
        outgoingLight = diffuseColor.rgb*(.69+.11*wave) + vec3(.004,.046,.09)*edge;
      }
      // Clear facets on condensed Alpha, with light welling up inside.
      if (tag==5. || tag==6.) {
        float f = pow(saturate(dot(normal,geometryViewDir)),4.);
        float core = .17+.83*f*(.86+.14*sin(uTime*2.+vObjPos.y*2.));
        outgoingLight *= core;
        outgoingLight += vec3(.77,.44,1.)*f*f;
      }
      if (tag==3. || tag==4.) outgoingLight += totalEmissiveRadiance * (.17+.16*sin(uTime*3.2-vObjPos.x));
      #include <opaque_fragment>
    `);
  };
}

// Bake a contact print from the actual triangles. Weight and spread
// follow height above the deck. The texture turns with the platform.
export function contactPrint(model: HullModel, vehicle: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 192;
  const g = canvas.getContext('2d')!;
  const p = model.geometry.getAttribute('position');
  const span = Math.max(model.width,model.depth)*1.4;
  const k = 192/span;
  g.translate(96,96);
  g.scale(k,k);
  for (let i=0; i<p.count; i+=3) {
    const height = Math.min(p.getY(i),p.getY(i+1),p.getY(i+2))+model.height/2;
    if (height>span*.26) continue;
    g.globalAlpha = .76/(1+height*42/span);
    g.beginPath();
    for(let j=i;j<i+3;j++) g.lineTo(p.getX(j),p.getZ(j));
    g.fill();
  }
  // Two blur scales without a canvas filter dependency.
  const print = document.createElement('canvas');
  print.width = print.height = 192;
  const ctx = print.getContext('2d')!;
  // A projected grid gives the wheels and articulated feet a plane to
  // stand on. It fades at the edges and disappears from underneath.
  if (vehicle) {
    const base = ctx.createRadialGradient(96,96,38,96,96,96);
    base.addColorStop(0,'#243953fa');
    base.addColorStop(.7,'#182e4cda');
    base.addColorStop(1,'#10244400');
    ctx.fillStyle = base;
    ctx.fillRect(0,0,192,192);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = '#7ec9fa26';
    for(let i=0;i<192;i+=16) {
      ctx.fillRect(i,0,.7,192);
      ctx.fillRect(0,i,192,.7);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  for (const size of [20,78]) {
    const blur = document.createElement('canvas');
    blur.width = blur.height = size;
    const b = blur.getContext('2d')!;
    b.imageSmoothingQuality='high';
    b.drawImage(canvas,0,0,size,size);
    ctx.globalAlpha = size===20 ? .56 : .87;
    ctx.drawImage(blur,0,0,192,192);
  }
  const map = new THREE.CanvasTexture(print);
  map.colorSpace = THREE.SRGBColorSpace;
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(span,span),
    new THREE.MeshBasicMaterial({ map, transparent:true, depthWrite:false }));
  shadow.renderOrder = 3;
  shadow.position.y = -model.height/2-.004;
  shadow.rotation.x = -Math.PI/2;
  return shadow;
}
