import * as THREE from 'three';
import { softwareGL } from '../core/engine';
export { harborMist } from './helionAir';

// The shared campaign sea never needs the mirror sampler.
export const reflectedWave = /* glsl */ `
      if (reflectionGain > 0. && reflectionPoint.w > .001) {
        vec2 uv = .5 + .5*reflectionPoint.xy/reflectionPoint.w;
        // The same swells break up the specular light and reflected geometry.
        // Damp only the small ripples where a pixel spans multiple crests.
        float ripple = wave / (1. + 9.*fwidth(q.y));
        uv += vec2(.0014*swell + .001*ripple, .0027*swell + .006*ripple);
        vec2 edge = min(uv, 1.-uv);
        float grazing = pow(1. - clamp(angle,0.,1.), 3.);
        float gain = reflectionGain * smoothstep(0.,.028,min(edge.x,edge.y));
        vec3 light = texture2D(reflected,clamp(uv,0.,1.)).rgb;
        c = mix(c,light*vec3(.81,.92,.97),gain*(.29+.57*grazing));
      }
`;

/** One bounded reflection pass for the live port. Keep its projection with
 * the texture between captures so a moving camera doesn't slide the image. */
export class HelionMirror {
  private eye=new THREE.PerspectiveCamera();
  private look=new THREE.Vector3();
  private plane=new THREE.Plane();
  private clip=new THREE.Vector4();
  private corner=new THREE.Vector4();
  private viewport=new THREE.Vector4();
  private target?:THREE.WebGLRenderTarget;
  private next=0;
  private rendering=false;
  private failed=false;
  private compact=typeof matchMedia==='function' && matchMedia('(pointer: coarse)').matches;

  constructor(private sea:THREE.Mesh<THREE.PlaneGeometry,THREE.ShaderMaterial>) {}

  private project(camera:THREE.PerspectiveCamera) {
    const y=this.sea.matrixWorld.elements[13], eye=this.eye;
    eye.position.setFromMatrixPosition(camera.matrixWorld);
    if (eye.position.y<=y+.01) return false;
    eye.position.y=2*y-eye.position.y;
    // Reflect the forward vector and reverse the reflected up vector. This
    // keeps the view right-handed and the painted skyline facing the same way.
    this.look.setFromMatrixColumn(camera.matrixWorld,2);
    this.look.set(-this.look.x,this.look.y,-this.look.z).add(eye.position);
    eye.up.setFromMatrixColumn(camera.matrixWorld,1);
    eye.up.set(-eye.up.x,eye.up.y,-eye.up.z);
    eye.lookAt(this.look);
    eye.updateMatrixWorld();
    eye.layers.mask=camera.layers.mask;
    eye.near=camera.near;
    eye.far=camera.far;
    const projection=eye.projectionMatrix.copy(camera.projectionMatrix);
    // The bridge shifts its frustum to center play between the HUD panels.
    projection.elements[9]*=-1;
    // Make the sea the near clip plane of the mirrored frustum. Suppress
    // underwater geometry such as the bottoms of the quay and breakwater.
    const plane=this.plane.setComponents(0,1,0,-y).applyMatrix4(eye.matrixWorldInverse);
    const n=plane.normal, clip=this.clip.set(n.x,n.y,n.z,plane.constant);
    const corner=this.corner.set(Math.sign(n.x),Math.sign(n.y),1,1)
      .applyMatrix4(eye.projectionMatrixInverse.copy(projection).invert());
    const scale=clip.dot(corner);
    if (scale<=1e-5) return false;
    clip.multiplyScalar(2/scale);
    const e=projection.elements;
    e[2]=clip.x; e[6]=clip.y; e[10]=clip.z+1; e[14]=clip.w;
    eye.projectionMatrixInverse.copy(projection).invert();
    return true;
  }

  capture(renderer:THREE.WebGLRenderer,scene:THREE.Scene,camera:THREE.Camera,still:boolean) {
    if (this.rendering || this.failed) return;
    const current=renderer.getRenderTarget(), uniforms=this.sea.material.uniforms;
    // The engine drops geometry MSAA in low quality and on strained devices.
    if (!(camera instanceof THREE.PerspectiveCamera) || renderer.xr.isPresenting || softwareGL(renderer) ||
        (current && !current.samples && renderer.capabilities.maxSamples>0)) {
      uniforms.reflectionGain.value=0;
      return;
    }
    const now=performance.now();
    if (now<this.next && uniforms.reflectionGain.value) return;
    this.next=now+(still?200:this.compact?80:40);
    uniforms.reflectionGain.value=0;
    if (!this.project(camera)) return;
    const face=renderer.getActiveCubeFace(), level=renderer.getActiveMipmapLevel();
    const shadow=renderer.shadowMap.autoUpdate, xr=renderer.xr.enabled, visible=this.sea.visible;
    renderer.getCurrentViewport(this.viewport);
    this.rendering=true;
    try {
      this.sea.visible=false;
      renderer.xr.enabled=false;
      renderer.shadowMap.autoUpdate=false;
      const side=this.compact?320:640;
      const target=this.target??=new THREE.WebGLRenderTarget(side,side/2,{
        type:renderer.extensions.has('EXT_color_buffer_float')?THREE.HalfFloatType:THREE.UnsignedByteType,
      });
      renderer.setRenderTarget(target);
      renderer.state.buffers.depth.setMask(true);
      if (!renderer.autoClear) renderer.clear();
      renderer.render(scene,this.eye);
      uniforms.reflectionMatrix.value.multiplyMatrices(this.eye.projectionMatrix,this.eye.matrixWorldInverse);
      uniforms.reflected.value=target.texture;
      uniforms.reflectionGain.value=1;
    } catch {
      this.failed=true;
    } finally {
      this.sea.visible=visible;
      renderer.xr.enabled=xr;
      renderer.shadowMap.autoUpdate=shadow;
      renderer.setRenderTarget(current,face,level);
      renderer.state.viewport(this.viewport);
      this.rendering=false;
    }
  }

  release() {
    const uniforms=this.sea.material.uniforms;
    uniforms.reflectionGain.value=0;
    uniforms.reflected.value=null;
    this.target?.dispose();
    this.target=undefined;
    this.failed=false;
    this.next=0;
  }
}
