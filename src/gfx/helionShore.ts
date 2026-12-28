import * as THREE from 'three';
import { hash32, mulberry } from '../core/util';
import { GeoBuilder, type Paint } from './droid/kit';

type Palette = [number, number, number];

// Match the planet dossier's cube map. A rename, a change of commander or
// the order in which planets are visited must never change the shoreline.
export function worldLook(id:string,palettes:Palette[]) {
  const key=hash32(id);
  return {seed:(key%1000)/37, palette:palettes[key%palettes.length], key};
}

export function shoreline({key,palette}:ReturnType<typeof worldLook>) {
  const random=mulberry(key);
  const [sea,low,high]=palette.map(c=>new THREE.Color(c));
  const g=new GeoBuilder();
  // A sunlit headland, a lower spit on the opposite bank and a clear
  // channel between them. Stay behind the boats, including during combat.
  const side=random()<.5 ? -1 : 1;
  const spires=random();
  const height=1.36+1.47*spires;
  const cape=side*(4.1+random()*1.7);
  const rock=(x:number,z:number,w:number,h:number)=>{
    const center=new THREE.Vector3(x,-.9,z);
    const color=low.clone().lerp(high,.36);
    const vertex=(a:number,r:number,y:number)=>new THREE.Vector3(
      x+w*Math.cos(a)*r,y,z+1.48*Math.sin(a)*r);
    const lean=(random()-.5)*w*.6;
    const summit=new THREE.Vector3(x+lean,h,z);
    const ribs=Array.from({length:9},(_,i)=>{
      const a=i*2*Math.PI/9;
      const foot=vertex(a,.92+random()*.28,-1.05);
      const shelf=vertex(a,.48+random()*.4,h*(.07+random()*.28)-.44);
      const crown=vertex(a,(.67-.45*spires)*(.55+random()*.69),h*(.48+random()*.51));
      crown.x+=lean;
      return {foot,shelf,crown};
    });
    g.white=[-1,0]; // rock has no machined panel edges
    ribs.forEach(({foot,shelf,crown},i)=>{
      const next=ribs[(i+1)%ribs.length];
      g.poly([foot,next.foot,next.shelf,shelf],low,0,center);
      g.poly([shelf,next.shelf,next.crown,crown],color,0,center);
      g.poly([crown,next.crown,summit],high,0,center);
    });
  };
  rock(cape,-15,2.65,height);
  rock(cape-side*1.6,-13.4,1.34,height*.22);
  rock(-side*5.6,-15,3.1,height*.44);
  rock(-side*(3.1+random()*1.4),-12.85,1.68,.04+random()*.26);

  // Navigation tower on the lower bank. Its base is sunk into the ridge,
  // and the lantern shares the port's power cut and emergency colours.
  const x=-side*5.6, y=height*.44+.42+random()*.8;
  const steel:Paint={color:new THREE.Color(0x394359),swatch:[0,0]};
  const lamp:Paint={color:new THREE.Color(0xffb45d),swatch:[1,0]};
  // Wind-cut stacks at the foot of the cliff.
  for (let i=0;i<4;i++) {
    const h=.88+height*(.37+.5*random());
    g.cyl(0,[cape+side*(i-.9)*.48,h/2-1,-14+.52*random()],.08+.21*random(),.46,h,5,{color:low,swatch:[-1,0]});
  }
  g.cyl(0,[x,y/2,-15],.14,.44,y,6,steel);
  g.cyl(0,[x,y,-15],.39,.26,.19,6,steel);
  g.cyl(0,[x,y+.16,-15],.23,.23,.14,6,lamp);
  g.cyl(0,[x,y+.28,-15],.09,.36,.13,6,steel);
  g.cyl(0,[x,y+.62,-15],.015,.056,.61,5,steel);

  // Cool skylight keeps the mineral colour on shaded rock. Keep the
  // warmest possible light short of the harbor's red alert.
  const tint=(c:THREE.Color)=>c.clone().multiplyScalar(1/Math.max(.01,c.r,c.g,c.b));
  const sun=tint(high).lerp(new THREE.Color(0xffba81).lerp(new THREE.Color(0xffecdc),spires),.48);
  const haze=tint(low).multiplyScalar(.24).lerp(new THREE.Color(.06,.15,.34),.6);
  const water=sea.multiplyScalar(3.6).lerp(new THREE.Color(.008,.086,.153),.36);
  return {geometry:g.build(true),sun,haze,water,surf:{steepness:spires,brightness:(key%1000)/1000}};
}
