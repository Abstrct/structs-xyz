import * as THREE from 'three';

/** A shallow volume over the shipping channel. The front faces of the box
 * bound raster work and let opaque ships occlude the mist. Integrate along
 * the actual view ray so the shafts stay in the harbor during camera drags. */
export function harborMist(clock:THREE.IUniform<number>,warning:THREE.IUniform<number>) {
  const mist=new THREE.Mesh(new THREE.BoxGeometry(36,6,10),new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    uniforms:{clock,warning}, vertexShader:`
      varying vec3 edge;
      void main() {
        edge=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(edge,1.);
      }`,
    fragmentShader:`
      varying vec3 edge;
      uniform float clock,warning;
      // The three gaps under the upper rail of the solar collector.
      float band(float y,float low,float high,float penumbra) {
        return smoothstep(low-penumbra,low+penumbra,y)*(1.-smoothstep(high-penumbra,high+penumbra,y));
      }
      void main() {
        vec3 d=normalize(edge-cameraPosition);
        vec3 exitDistance=(sign(d)*vec3(18.,3.,5.)-(edge-vec3(0.,2.08,-7.7)))/(d+vec3(.00001));
        float len=clamp(min(exitDistance.x,min(exitDistance.y,exitDistance.z)),0.,12.);
        float haze=0., light=0.;
        float offset=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
        for (int i=0;i<12;i++) {
          vec3 p=edge+(float(i)+.28+.44*offset)*len/12.*d;
          float taper=band(p.z,-11.8,-3.6,.89)*band(p.y,-.47,4.5,.6);
          float density=taper*(.72+.28*sin(p.x*2.1+p.y*1.5+sin(p.z*3.+clock*.31)+clock*.24));
          float drop=13.5-p.x;
          float softness=.035+.009*max(drop,0.);
          float h=p.y+drop*.355-(p.z+8.8)*.385;
          float window=band(h,1.64,1.96,softness)+band(h,2.28,2.91,softness)+
            .65*band(h,3.14,3.35,softness)+.58*band(h,3.84,4.12,softness);
          light+=density*band(p.z,-10.1,-6.2,1.1)*window*smoothstep(-.4,1.6,drop)*(1.-smoothstep(4.,14.,drop));
          haze+=density*exp(-max(p.y,0.)*.92);
        }
        vec3 scatter=mix(vec3(.006,.021,.036),vec3(.042,.007,.012),warning)*haze
          +mix(vec3(.15,.076,.027),vec3(.16,.022,.005),warning)*light;
        gl_FragColor=vec4(scatter*(len/12.),1.);
      }`,
  }));
  mist.position.set(0,2.08,-7.7);
  mist.renderOrder=2;
  return mist;
}
