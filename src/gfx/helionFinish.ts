import * as THREE from 'three';
import { clamp, lerp, rngFor, smooth } from '../core/util';
import { SW } from './hull/kit';

// One seamless, linear texture for the entire fleet. RG holds the slope of
// the surface, B the variation in paint and A the cuts through the coating.
let sheet: THREE.DataTexture | undefined;
// This uniform lives on a compiled program, outside the material's maps.
export function releaseHullFinish() { sheet?.dispose(); }

function finishMap() {
  if (sheet) return sheet;
  const n=256, count=n*n, rnd=rngFor('Helion hull finish');
  const cuts=new Float32Array(count), height=new Float32Array(count);
  const data=new Uint8Array(count*4);
  const at=(x:number,y:number)=>(x & (n-1))+n*(y & (n-1));
  // Small clusters of tapered scrapes, mostly along the flight axis.
  for (let i=0;i<108;i++) {
    const a=(rnd()-.5)*(i%5 ? .68 : 2.5), dx=Math.cos(a), dy=Math.sin(a);
    const x=n*rnd(), y=n*rnd();
    for (let j=0;j<1+i%3;j++) {
      const length=6+rnd()*28, depth=.3+rnd()*.7;
      const ox=x+rnd()*7, oy=y+rnd()*6;
      for (let k=0;k<length;k++) {
        const u=ox+dx*k, v=oy+dy*k;
        const taper=depth*Math.sin(Math.PI*k/length);
        for (let b=0;b<2;b++) for (let c=0;c<2;c++) {
          const px=Math.floor(u)+b, py=Math.floor(v)+c, index=at(px,py);
          cuts[index]=Math.max(cuts[index],taper*(1-Math.abs(u-px))*(1-Math.abs(v-py)));
        }
      }
    }
  }
  // Periodic value noise keeps broad changes in polish legible at a distance.
  const noise=(cells:number)=>{
    const values=Float32Array.from({length:cells*cells},()=>rnd()-.5);
    // Reuse each horizontal blend across scanlines. Keep the intermediate
    // precision until the final texture is packed, including the seam.
    const rows=new Float64Array((cells+1)*n);
    for (let x=0;x<n;x++) {
      const u=x*cells/n, a=Math.floor(u), t=smooth(u-a);
      for (let j=0;j<cells;j++)
        rows[j*n+x]=lerp(values[j*cells+a],values[j*cells+(a+1)%cells],t);
    }
    rows.copyWithin(cells*n,0,n);
    return (x:number,y:number)=>{
      const v=y*cells/n, b=Math.floor(v);
      return lerp(rows[b*n+x],rows[(b+1)*n+x],smooth(v-b));
    };
  };
  const broad=noise(6), grain=noise(32);
  for (let i=0;i<count;i++) {
    const x=i%n,y=Math.floor(i/n), fine=rnd()-.5;
    const paint=.55*broad(x,y)+.3*grain(x,y)+.15*fine;
    height[i]=.06*fine+.09*paint-cuts[i];
    data[i*4+2]=Math.round(255*(.5+paint));
    data[i*4+3]=Math.round(255*cuts[i]);
  }
  const encode=(s:number)=>Math.round(128+127*clamp(s,-1,1));
  for (let i=0;i<count;i++) {
    const x=i%n, row=i-x;
    data[i*4]=encode(height[row+((x-1)&(n-1))]-height[row+((x+1)&(n-1))]);
    data[i*4+1]=encode(height[(i-n)&(count-1)]-height[(i+n)&(count-1)]);
  }
  sheet=new THREE.DataTexture(data,n,n);
  sheet.wrapS=sheet.wrapT=THREE.RepeatWrapping;
  sheet.magFilter=THREE.LinearFilter;
  sheet.minFilter=THREE.LinearMipmapLinearFilter;
  sheet.generateMipmaps=true;
  sheet.needsUpdate=true;
  return sheet;
}

// The existing UV is a colour swatch. Project along the three local axes
// instead, so no detail slides when the ship turns, moves or changes size.
// The recipe and its parent use uniform scaling, so the transpose of the
// normal matrix returns the local direction after normalisation.
const finish=/* glsl */ `
  {
    vec3 hn=normal*normalMatrix;
    float scale=max(length(hn),.00001);
    vec3 weights=hn/scale;
    weights*=weights; weights*=weights;
    weights/=max(.00001, dot(weights,vec3(1.)));
    vec3 p=vObjPos*.74+uHullOffset;
    vec4 x=texture2D(uHullFinish,p.zy), y=texture2D(uHullFinish,p.xz), z=texture2D(uHullFinish,p.xy);
    vec2 wear=x.ba*weights.x+y.ba*weights.y+z.ba*weights.z;
    vec3 slope=vec3(0.);
    slope.zy+=(x.rg-128./255.)*weights.x;
    slope.xz+=(y.rg-128./255.)*weights.y;
    slope.xy+=(z.rg-128./255.)*weights.z;

    // vPlate measures actual panel edges. Fade out the gasket and exposed
    // lip before they become subpixel. Triangles without a panel use zero.
    vec2 edge=min(vPlate.xy,vPlate.zw), span=vPlate.xy+vPlate.zw;
    float d=min(edge.x,edge.y), aa=max(.0001,fwidth(d));
    float big=smoothstep(.06,.15,min(span.x,span.y))*(1.-smoothstep(.006,.025,aa));
    float channel=big*(1.-smoothstep(.001,.006+aa*.45,abs(d-.012)));
    float lip=big*(1.-smoothstep(.001,.006+aa*.45,d));
    float bare=clamp(wear.y*1.55+lip*(.33+wear.x*.52),0.,1.);
    vec3 tangent=cross(dFdy(-vViewPosition),normal)*dFdx(d)
                +cross(normal,dFdx(-vViewPosition))*dFdy(d);
    tangent*=inversesqrt(max(1.e-14,dot(tangent,tangent)));
    vec3 perturb=normalMatrix*slope*(.37/scale)
      +tangent*channel*clamp((.012-d)*230.,-1.,1.)*.16;
    float tag=floor(vMapUv.x*16.);
    if (tag==${SW.plain}. || tag==${SW.trim}. || tag==${SW.trimDark}.) {
      float steel=1.-smoothstep(.08,.42,diffuseColor.g);
      float paint=wear.x-.5;
      float coat=(1.-uHolo)*(1.-uCloak);
      roughnessFactor=mix(roughnessFactor,clamp(.49-.105*steel+.29*paint+.11*channel-.175*bare,.19,.72),coat);
      metalnessFactor=mix(metalnessFactor,mix(.24+.265*steel,.84,bare),coat);
      diffuseColor.rgb=mix(diffuseColor.rgb,
        mix(diffuseColor.rgb*(1.-paint*.14),vec3(.52,.56,.61),bare*.48),coat);
      normal=normalize(normal+coat*(perturb-normal*dot(normal,perturb)));
    } else if (tag==${SW.glass}.) {
      roughnessFactor=.19;
      metalnessFactor=.08;
    }
  }
`;

/** Install once on each new live hull material before its first render.
 * Keep the shared atlas, all hull FX uniforms and the base program intact. */
export function finishHull(material:THREE.MeshStandardMaterial,id:string) {
  const base=material.onBeforeCompile, key=material.customProgramCacheKey();
  const random=rngFor(id), offset=new THREE.Vector3(random(),random(),random());
  material.customProgramCacheKey=()=>key+'-helion-finish-1';
  material.onBeforeCompile=(shader,renderer)=>{
    base.call(material,shader,renderer);
    shader.uniforms.uHullFinish={value:finishMap()};
    shader.uniforms.uHullOffset={value:offset};
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>
        uniform mat3 normalMatrix;
        uniform sampler2D uHullFinish;
        uniform vec3 uHullOffset;`)
      .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n'+finish);
  };
}
