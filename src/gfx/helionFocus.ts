import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/** Replacement for the pre-bloom sanitize pass while inspecting a subject.
 * The camera and every nearby object remain sharp. Only the far field
 * contributes to the aperture, keeping bright hulls out of the sky. */
export class HelionFocus extends ShaderPass {
  private strength=0;
  private distance=0;

  constructor() {
    super({
      name:'HelionFocus',
      uniforms:{
        tDiffuse:{value:null}, tDepth:{value:null},
        uLens:{value:new THREE.Vector2()}, uRadius:{value:0},
      },
      vertexShader:/* glsl */ `
        varying vec2 vUv;
        void main() { vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }
      `,
      fragmentShader:/* glsl */ `
        varying vec2 vUv;
        uniform sampler2D tDiffuse;
        uniform highp sampler2D tDepth;
        uniform vec2 uLens;
        uniform float uRadius;
        // Perspective depth is affine in 1/z. This gives the signed optical
        // blur factor 1 - zSharp / z without a division at each sample.
        float defocus(vec2 uv) { return 1.-mix(uLens.x,uLens.y,texture2D(tDepth,uv).x); }
        float clean(float v) { return isnan(v) || isinf(v) ? 0. : v; }
        vec4 sampleLight(vec2 uv) {
          vec4 c=texture2D(tDiffuse,uv);
          return vec4(clean(c.r),clean(c.g),clean(c.b),clean(c.a));
        }
        // Two interleaved rings. Fixed taps prevent crawling over fine stars.
        const vec2 disk[12]=vec2[12](
          vec2(.35,.19),vec2(-.19,.35),vec2(-.35,-.19),vec2(.19,-.35),
          vec2(.87,.10),vec2(.54,.69),vec2(-.10,.87),vec2(-.69,.54),
          vec2(-.87,-.10),vec2(-.54,-.69),vec2(.10,-.87),vec2(.69,-.54)
        );
        void main() {
          vec4 light=sampleLight(vUv);
          float blur=smoothstep(0.,.72,defocus(vUv));
          float total=1.;
          if (blur>.02) {
            vec2 stepSize=uRadius*blur/vec2(textureSize(tDepth,0));
            for (int i=0;i<12;i++) {
              vec2 uv=vUv+disk[i]*stepSize;
              float weight=smoothstep(.025,.12+.22*blur,defocus(uv));
              light+=sampleLight(uv)*weight;
              total+=weight;
            }
          }
          gl_FragColor=light/total;
        }
      `,
    });
  }

  prepare(depth:THREE.DepthTexture,camera:THREE.PerspectiveCamera,distance:number|undefined,dt:number,still:boolean) {
    const selected=distance!==undefined && Number.isFinite(distance) && distance>camera.near && distance<camera.far;
    if (selected) this.distance=distance;
    const target=selected?1:0;
    this.strength=still?target:THREE.MathUtils.damp(this.strength,target,13,dt);
    if (this.strength<.01) return;
    const sharp=this.distance+Math.max(3.5,this.distance*.18);
    this.uniforms.tDepth.value=depth;
    this.uniforms.uLens.value.set(sharp/camera.near,sharp/camera.far);
    this.uniforms.uRadius.value=2.7*this.strength;
    return this;
  }

  resetFocus() {
    this.strength=0;
    this.uniforms.tDepth.value=this.uniforms.tDiffuse.value=null;
  }
}
