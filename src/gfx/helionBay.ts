import * as THREE from 'three';
import { asset } from '../core/base';
import { GeoBuilder, type Paint, type V3 } from './droid/kit';
import { releaseHullUploads } from './hull/recipes';
import type { HelionMirror } from './helionMirror';
import type { shoreline } from './helionShore';
import type { RigMode } from '../game/helionLife';

// The campaign and the live port use the same renderer, one view at a
// time. Each camera sets the crop before drawing. Keep a single upload.
const skies = new Map<string, THREE.Texture>();
export function baySky(name:string) {
  let map=skies.get(name);
  if (!map) {
    map=new THREE.TextureLoader().load(asset('/img/'+name+'.webp'));
    map.colorSpace=THREE.SRGBColorSpace;
    skies.set(name,map);
  }
  return map;
}

// The mineral port. The hulls sit on the y=0 datum above the tramway.
// Batch even the moving cars into the quay. uv.x identifies a light circuit,
// uv.y the signed start position of a car on its rail (0 for fixed parts)
// or the index of an adjustable turntable (100 and above).
const pierVertex = /* glsl */ `
  uniform float rail;
  uniform vec4 feeds;
  uniform vec3 pads[4];
  attribute vec4 panel;
  varying vec4 sides;
  varying vec3 p, n, base;
  varying float lamp;
  varying vec3 socket;
  void main() {
    p = position;
    socket = vec3(0.);
    if (uv.y >= 100.) {
      int i = int(uv.y - 100.);
      socket = vec3(p.xz, feeds[i]);
      vec3 pad = pads[i];
      p.xz = p.xz * pad.z + pad.xy;
    } else if (uv.y != 0.) p.x += sign(uv.y) * (mod(rail + abs(uv.y), 20.) - 10.);
    sides = panel * 2.125;
    n = normal;
    base = color;
    lamp = uv.x;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
  }
`;
const pierFragment = /* glsl */ `
  uniform float clock, power, warning;
  uniform vec3 sunlight, haze;
  uniform vec3 pads[4];
  varying vec4 sides;
  varying vec3 p, n, base;
  varying float lamp;
  varying vec3 socket;
  float turntable(vec2 q) {
    float d = 100.;
    for (int i=0; i<4; i++) d = min(d, length(q-pads[i].xy) / pads[i].z);
    return d;
  }
  void main() {
    vec3 eye = normalize(cameraPosition - p);
    vec3 sun = normalize(vec3(1.,.41,-.7));
    vec3 fill = normalize(vec3(-.54,.92,.46));
    vec3 col = base * (vec3(.34,.44,.62)
      + vec3(.47,.7,.99) * max(dot(n,fill),0.)
      + sunlight * max(dot(n,sun),0.));
    float r = turntable(p.xz);
    float face = max(0., n.y);
    float shadow = smoothstep(1.12,1.6,r);
    float gutter = min(min(sides.x,sides.y), min(sides.z,sides.w));
    float aa = max(.001, fwidth(gutter));
    float lip = (1.-smoothstep(.0,.009+aa,gutter)) * smoothstep(.1,.5,sides.x+sides.z);
    float shine = pow(max(0., dot(reflect(-eye,n),sun)),12.);
    col += vec3(.052,.102,.16) * lip + vec3(.32,.13,.06) * shine;
    col *= mix(1.,.28+.72*shadow,face);
    if (p.y < -.33 && face > .97 && p.z > -2.5) {
      // Deck expansion joints, recesses under the turntables and the two traffic lanes.
      vec2 tile = abs(fract(p.xz * vec2(.735,1.34) - vec2(.5,.3))-.5);
      float joint = min(tile.x,tile.y);
      float edge = max(.005, fwidth(joint));
      col *= .28 + .72*smoothstep(.012,.018+edge,joint);
      col += vec3(.04,.072,.085) * (1.-smoothstep(.01,.022+edge,abs(joint-.026))) * .52;
      col *= .48 + .52*smoothstep(.027,.041+edge,length(tile-vec2(.06,.087)));
      // Contact shadows, short cast shadows and the reflection of the live ring.
      vec2 q = vec2(abs(p.x),p.z);
      float towers = length(vec2(abs(q.x-7.55)-1.15,q.y+1.7));
      float vents = length(vec2(q.x-2.,abs(q.y-.5)-1.9));
      col *= (.12+.88*smoothstep(.36,.8,min(towers,vents)))
        * (.17+.83*smoothstep(1.72,2.2,r))
        * (.47+.53*smoothstep(1.4,2.22,turntable(p.xz+vec2(.66,-.34))));
      col += vec3(.002,.083,.082) * exp(-6.*abs(r-1.8)) * power;
      col *= .65 + .35*smoothstep(.29,.33,abs(p.z-3.6));
    }
    col += vec3(.0,.07,.09) * power * exp(-abs(p.y+.178)*32.) * (1.-smoothstep(1.79,1.9,r));
    float sweep=.5+.5*cos(clock*3.1+abs(p.x)*1.5);
    if (warning>0.) {
      // Strip lights chase inward. Cast their glow across the loading dock.
      float glow=exp(-abs(r-1.81)*2.7)+.7*exp(-abs(p.z-3.6)*2.5);
      col=col*mix(vec3(1.),vec3(.98,.57,.79),warning)
        +vec3(.58,.047,.009)*glow*(.26+.74*sweep)*warning;
    }
    if (lamp > .5) {
      float pulse = pow(.5+.5*cos(clock*3.-p.z*5.+abs(p.x)*3.),6.);
      float brightness = lamp < 1.5 ? 1. :
        lamp < 2.5 ? .18 + pulse : .32 + .68*pow(.5+.5*sin(clock*3.+p.x),3.);
      vec3 color = mix(base,vec3(1.,.037+.108*sweep,.009),warning);
      float supply = lamp > 2.5 ? max(power,warning) : power;
      col = color * (.012 + supply*mix(brightness*2.15,1.15+2.55*sweep*sweep,warning));
    }
    // Amber arcs when isolated. When a rig can start, the shore side
    // turns blue and closes, leaving a break on the seaward edge.
    // Only a live machine closes the full circuit and sends a pulse.
    if (socket.z != 0.) {
      float edge = abs(length(socket.xy)-1.405);
      float hot = step(.75,socket.z);
      float ready = float(socket.z==.5);
      // Keep both ends clear of the nameplate even on the phone layout.
      float front = ready*step(0.,socket.y);
      float span = abs(socket.x)-.66*front;
      float part = max(smoothstep(.38,.52,span),max(hot,ready-front));
      float wave = .5+.5*cos(socket.y*4.2-clock*4.);
      float flow = mix(.7,.62+1.5*wave*wave,hot);
      if (lamp>.5) col *= mix(.055,1.,hot);
      float light = exp(-edge*17.) + .23*exp(-edge*5.);
      vec3 glow = mix(vec3(1.,.32,.045),vec3(.08,.97,.88),hot);
      glow = mix(glow,vec3(.17,.72,1.65),ready)+front*(1.-smoothstep(.53,.70,span))*2.;
      col += glow*light*part*flow*face*(1.-warning*.8);
    }
    // Striated cliffs catch the last light above a pale tide line.
    if (lamp<0.) {
      float detail = 1./(1.+12.*length(fwidth(p)));
      float split = p.x*6.2+p.z*4.1+sin(p.x*13.+p.y*3.);
      float layer = detail*sin(p.y*31.+split*.6+sin(split*3.));
      float crag = detail*sin(split*3.7+layer*.61);
      float crest = smoothstep(.28,.92,n.y+.14*crag+.1*layer);
      col = base*(.36+.13*crag+.09*layer+1.04*crest)
        + sunlight*max(0.,dot(n,sun)+.16*crag)*(.17+.08*layer+.21*crest);
      col += vec3(.14,.28,.31)*(1.-smoothstep(-.9,-.76,p.y+.055*crag));
    }
    // Cool haze separates the shipping channel from the machinery.
    float farBank = smoothstep(3.,17.,-p.z);
    vec3 distant = mix(col,vec3(dot(col,vec3(.2126,.7152,.0722))),farBank*(lamp<0. ? .19 : .58));
    col = mix(distant,mix(haze,vec3(.195,.041,.098),warning),farBank*(lamp<0. ? .63 : .74));
    gl_FragColor = vec4(col,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// The sea surrounds the dock when orbiting the camera. Fade the distant
// edge into the painted shore at low angles and skip the fade overhead.
const waterFragment = (mirror='') => /* glsl */ `
  uniform float clock,warning;
  uniform vec3 water;
  varying vec3 p;
  #ifdef HARBOR_MIRROR
    uniform sampler2D reflected;
    uniform float reflectionGain;
    varying vec4 reflectionPoint;
  #endif
  void main() {
    vec2 q = p.xz;
    float radius = length(q);
    float overhead = smoothstep(.27,.48,viewMatrix[1][2]);
    float angle = normalize(cameraPosition-p).y;
    float fade = smoothstep(5.,16.,radius) * (1.-smoothstep(.07,.19,angle)*overhead);
    #ifdef HARBOR_MIRROR
      // The far wharf meets the water even when looking along the quay.
      float bank=smoothstep(13.,18.,-p.z);
      fade=bank*(1.-smoothstep(.39,.65,viewMatrix[1][2]));
      fade=max(fade,smoothstep(14.,26.,radius)*(1.-overhead));
    #endif
    if (fade >= 1.) discard;
    float swell = sin(q.x*2.+q.y*6. + clock*.75) + .6*sin(q.x*4.-q.y*9. + clock);
    float wave = sin(q.y*28. - clock*1.4 + swell*2.) * sin(q.x*2.+swell);
    float glint = exp(-.09*pow(abs(q.x+q.y*.5-6.+.8*swell),2.));
    vec3 c = water * mix(vec3(1.),vec3(2.,1.93,2.157), smoothstep(4.,13.,radius));
    c += vec3(.048,.14,.18)*pow(.5+.5*wave,3.)*(1.-smoothstep(11.,27.,radius));
    ${mirror}
    c += vec3(1.45,.67,.18)*glint*(.15+pow(.5+.5*wave,5.));
    if (warning>0.) {
      float runway=exp(-abs(abs(q.x+wave*.27)-6.4)*1.32);
      c=mix(c,c*vec3(1.03,.47,.69)+vec3(.73,.045,.003)*(.054+runway*(.38+.32*wave)),warning);
    }
    gl_FragColor = vec4(c, 1.-fade);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const coat = (color: number, circuit = 0): Paint => ({ color: new THREE.Color(color), swatch: [circuit, 0] });
const graphite = coat(0x172336), iron = coat(0x364965), steel = coat(0x657d95);
const asphalt = coat(0x1b293a), ochre = coat(0xa05826), stripe = coat(0xb7cfdb);
const guide = coat(0x10aaa4,1), flux = coat(0x2ffaf0,2), lit = coat(0xff883c,1), beacon = coat(0xff6528,3);
const tau = Math.PI * 2;

export type PortDetail = (box:(at:V3,size:V3,paint:Paint)=>void,
  palette:Record<'steel'|'iron'|'beacon'|'lit'|'guide'|'graphite',Paint>)=>void;
function port(extra?:PortDetail) {
  const g = new GeoBuilder();
  const flares:number[] = [];
  const flare = (x:number,y:number,z:number,r:number) => flares.push(x,y,z,r);
  const box = (at: V3, size: V3, paint: Paint, yaw = 0) =>
    g.box(0,at,size,paint,yaw ? { rot:[0,yaw,0] } : undefined);
  const cylinder = (x:number, y:number, z:number, r:number, h:number, paint:Paint, sides = 24, foot = r) =>
    g.cyl(0,[x,y,z],r,foot,h,sides,paint);

  box([0,-.94,22.5],[20,1.2,50],asphalt);
  const tables:number[] = [];
  for (let i=0;i<4;i++) {
    const x=0, z=0;
    tables.push(g.triangles*3);
    // Stacked tapered caissons, a dark bearing gap and a luminous load ring.
    cylinder(x,-.29,z,1.75,.126,graphite,24,1.88);
    cylinder(x,-.195,z,1.694,.072,guide);
    cylinder(x,-.121,z,1.72,.115,iron);
    cylinder(x,-.04,z,1.6,.08,asphalt,24,1.705);
    for (let i=0; i<24; i++) {
      const a = i*tau/24, c = Math.cos(a), s = Math.sin(a);
      const spoke = (r:number, h:number, size:V3, paint:Paint) => box([x+r*c,h,z+r*s],size,paint,-a);
      spoke(1.69,-.112,[.105,.081,.37],i%6===0?ochre:steel);
      spoke(1.49,.003,[.048,.012,.34],i%6===0?lit:flux);
      if (i%3 === 0) {
        spoke(1.738,-.188,[.178,.247,.166],iron);
        spoke(1.80,-.055,[.068,.023,.12],stripe);
        spoke(1.833,-.167,[.016,.064,.09],i%6===0?lit:guide);
      } else {
        spoke(1.752,-.105,[.027,.039,.21],graphite);
      }
    }
  }
  tables.push(g.triangles*3);
  for (const x of [-4,0,4]) {
    // Shore power, grouped service lines and retaining straps.
    for (const dx of [-.21,0,.21]) {
      g.cyl(0,[x+dx,-.275,-1.63],.079,.079,1.51,8,dx===0?flux:iron,[Math.PI/2,0,0]);
    }
    for (const dz of [-2.26,-1.83,-1.46]) box([x,-.19,dz],[.69,.08,.098],steel);
  }

  for (const side of [-1,1]) {
    // A small local substation between each pair of machines.
    const x = side*2;
    box([x,-.209,.7],[1.7,.16,.61],graphite,side*.2);
    for (const dz of [-.19,0,.19]) {
      box([x,-.112,.7+dz],[1.65,.061,.073],dz===0?flux:ochre,side*.2);
    }
    for (const dz of [-1.4,2.4]) {
      g.box(0,[x,-.237,dz],[.73,.21,.82],iron,{chamfer:.04});
      box([x,-.129,dz],[.51,.025,.65],graphite);
      for (let j=-2; j<=2; j++) box([x,-.108,dz+.12*j],[.42,.06,.056],steel);
      box([x,-.19,dz+.42],[.33,.044,.042],lit);
      flare(x,-.19,dz+.46,.42);
    }

    // Port lights, breakwater and a pair of towers behind the edge of the deck.
    for (const d of [6.4,8.7]) {
      const k = side*d;
      g.box(0,[k,.05,-1.7],[.62,.8,.57],iron,{chamfer:.052,taperTop:.66,taperDepth:true});
      box([k,.14,-1.44],[.24,.61,.053],graphite);
      box([k,.14,-1.411],[.052,.51,.022],guide);
      box([k,-.26,-1.7],[.71,.16,.66],graphite);
      box([k,.52,-1.7],[.56,.18,.47],graphite);
      box([k,.51,-1.462],[.445,.048,.043],guide);
      cylinder(k,.93,-1.7,.078,.68,steel,6,.13);
      cylinder(k,1.47,-1.7,.035,.48,iron,6,.071);
      cylinder(k,1.92,-1.7,.012,.51,steel,6,.028);
      box([k,2.17,-1.7],[.045,.049,.045],beacon);
      flare(k,2.17,-1.65,.34);
      box([k,1.26,-1.7],[.72,.092,.14],graphite);
      for (const u of [-.205,.205]) {
        box([k+u,1.26,-1.625],[.24,.052,.048],lit);
        flare(k+u,1.26,-1.585,.63);
      }
    }

    // Across the channel are the ore terminal and two loading cranes.
    const cx = side===1 ? 13.58 : -10.03;
    box([cx,-.84,-8.45],[5.3,.61,1.8],graphite);
    box([cx,-.52,-8.45],[5.5,.12,1.96],iron);
    for (let i=-4; i<=4; i++) {
      const portX = cx + i*.58;
      const h = .18+.55*Math.pow(Math.sin(i*4.1+side),2);
      box([portX,-.46+h/2,-8.22],[.54,h,.69],iron);
      box([portX,h-.52,-7.868],[.42,.036,.021],i%2?lit:guide);
      box([portX,-.742,-7.536],[.23,.43,.12],graphite);
      if (i%3===0) {
        cylinder(portX,h-.255,-8.22,.136,.412,steel,8);
        cylinder(portX,h-.052,-8.22,.161,.05,graphite,8);
        box([portX,h-.018,-8.22],[.035,.041,.035],beacon);
      }
    }
    const gx = cx + (side===1 ? -.5 : -.36), gy = side===1 ? .66 : .88;
    const leg = gy+.58;
    for (const u of [-1,1]) {
      g.box(0,[gx+u*.25,gy-leg*.5,-8.8],[.132,leg,.21],iron,{rot:[0,0,u*.19]});
      g.box(0,[gx+u*.61,gy+.23,-8.8],[1.43,.035,.044],graphite,{rot:[0,0,-u*.334]});
    }
    box([gx,gy,-8.8],[3.03,.135,.24],iron);
    box([gx,gy+.22,-8.8],[.095,.56,.095],iron);
    box([gx,gy+.51,-8.8],[.05,.043,.05],beacon);
    box([gx+.28,gy-.086,-8.8],[.44,.31,.36],graphite);
    box([gx+.28,gy-.08,-8.605],[.31,.07,.048],lit);
    box([gx+1.24,gy-.262,-8.8],[.019,.51,.019],iron);
    box([gx+1.24,gy-.52,-8.8],[.39,.17,.22],ochre);
    for (const x of [1,2,3,4,5,6,7,8]) {
      box([x*side,-.203,-2.39],[.062,.32,.06],steel);
      box([(x-.5)*side,-.234,-2.26],[.11,.072,.071],beacon);
      flare((x-.5)*side,-.202,-2.22,.34);
    }
  }
  for (const y of [-.17,-.06]) box([0,y,-2.39],[16,.033,.041],steel);

  extra?.(box,{steel,iron,beacon,lit,guide,graphite});

  // Rail traffic. Each car shares the quay shader. The lights move with
  // their own chassis and the car bodies wrap outside the playable view.
  for (const side of [-1,1]) {
    const z=3.6+side*.18;
    box([0,-.327,3.6+side*.37],[20,.034,.061],steel);
    box([0,-.328,3.6+side*.423],[20,.04,.026],ochre);
    for (const phase of [1,6.65,13.77]) {
      const car = (at:V3,size:V3,paint:Paint) =>
        box(at,size,{...paint, swatch:[paint.swatch![0],side*(phase+(side>0?0:1.77))]});
      car([0,-.279,z],[.58,.089,.181],graphite);
      car([.18*side,-.206,z],[.15,.105,.15],steel);
      car([-.092*side,-.191,z],[.337,.091,.167],side>0?iron:ochre);
      car([.29*side,-.28,z],[.024,.026,.143],lit);
      car([.18*side,-.194,z+.08],[.116,.04,.021],guide);
    }
    for (let n=0; n<5; n++) {
      const x=side*(.7+n*1.83);
      box([x,-.325,3.6],[.52,.02,.026],stripe);
      box([x,-.303,4.08],[.15,.066,.09],guide);
      for (let j=0; j<4; j++) box([x+side*j*.12,-.327,4.34],[.072,.022,.239],ochre,side*.5);
    }

    // Covered freight ramps hide trams entering and leaving the channel.
    const portal = side*9.45;
    for (const dz of [3.15,4.05]) {
      box([portal,-.14,dz],[1.17,.43,.146],iron);
      box([portal,.05,dz],[1.23,.092,.18],ochre);
    }
    g.box(0,[portal,.134,3.6],[1.21,.146,1.13],graphite,{chamfer:.03});
    box([portal-side*.61,.13,3.6],[.036,.049,.73],guide);
    box([portal-side*.31,.21,3.6],[.094,.02,1.01],stripe);

    // The service trench along the inside edge of the road.
    box([0,-.327,5.14+side*.36],[20,.053,.12],steel);
    box([0,-.31,5.14+side*.27],[20,.054,.037],guide);
    for (let n=0; n<9; n++) {
      const x=side*(.56+n*1.12);
      box([x,-.311,5.14],[1.087,.094,.47],graphite);
      for (let j=-2; j<=2; j++) box([x+.192*j,-.265,5.14],[.082,.064,.426],iron);
      if (n%2===1) {
        g.box(0,[x,-.26,5.14],[.67,.23,.79],iron,{chamfer:.046});
        box([x,-.14,5.14],[.48,.028,.51],graphite);
        box([x,-.127,5.14],[.049,.024,.344],lit);
      }
    }
    // Parallel pipe runs recede under the bridge towards the camera.
    for (const x of [2.78,3,3.22,8.74,8.96]) {
      g.cyl(0,[side*x,-.27,26.4],.097,.097,41.79,8,x===3?ochre:iron,[Math.PI/2,0,0]);
    }
    for (let i=0; i<9; i++) {
      const z=6.01+i*2.71;
      box([3*side,-.202,z],[.79,.171,.21],graphite);
      box([3*side,-.114,z],[.63,.019,.068],guide);
      box([1.56*side,-.327,z],[.057,.046,2.67],ochre);
      box([1.39*side,-.318,z],[.084,.055,.61],stripe);
      box([9.33*side,-.22,z],[.73,.25,2.64],iron);
      box([9.33*side,-.079,z],[.32,.054,2.13],graphite);
    }
  }
  // Small additive lens halos only at working lights. Camera-facing quads
  // allow fixed world sizes independent of pixel ratio and render scale.
  const halos = new THREE.BufferGeometry();
  const points:number[]=[], corners:number[]=[];
  for (let i=0; i<flares.length; i+=4) {
    for (const [x,y] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]) {
      points.push(flares[i],flares[i+1],flares[i+2]);
      corners.push(x,y,flares[i+3]);
    }
  }
  halos.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  halos.setAttribute('corner',new THREE.Float32BufferAttribute(corners,3));
  const quay=g.build(true);
  const uv=quay.getAttribute('uv');
  for (let i=0;i<4;i++) {
    for (let v=tables[i];v<tables[i+1];v++) uv.setY(v,100+i);
  }
  return { quay, halos };
}

/** A fixed bank of sockets on the front ledge, above the gate and pad
 * label. A raised signal is legible even when the nameplate hides the
 * gate. It never fills a socket or depends on colour or animation. */
export function creditRack(root:THREE.Group,mine:boolean) {
  const rack=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial(),20);
  const pose=new THREE.Matrix4(), tint=new THREE.Color(),size=new THREE.Vector3();
  rack.visible=false;
  rack.rotation.y=mine?-.4:.48;
  root.add(rack);
  let last=-1,sockets=0,shown:RigMode='off';
  return (count:number,required=0,mode:RigMode='off')=>{
    rack.visible=Number.isInteger(required) && required>0 && required<=12 &&
      Number.isInteger(count) && count>=0 && count<=required;
    if (!rack.visible || (last===count && sockets===required && shown===mode)) return;
    last=count;sockets=required;shown=mode;
    rack.count=required+2;
    const pitch=Math.min(.09,.54/required), width=pitch*required;
    const box=(i:number,x:number,z:number,w:number,h:number,d:number,color:number,gain=1,y=.224,turn=0)=>{
      rack.setMatrixAt(i,pose.makeRotationZ(turn).scale(size.set(w,h,d)).setPosition(x,y,z));
      rack.setColorAt(i,tint.setHex(color).multiplyScalar(gain));
    };
    box(0,0,.371,width+.052,.116,.089,0x102039);
    box(1,0,.418,width+.018,.089,.012,0x72869b);
    for (let i=0;i<required;i++) {
      box(i+2,(i-(required-1)/2)*pitch,.427,pitch*.72,.065,.012,i<count?0xffad41:0x07101b,i<count?2.4:1);
    }
    if (mode!=='off') {
      const x=mode==='idle'?(count-(required-1)/2)*pitch:0;
      box(rack.count++,x,.385,.214,.174,.061,0x637d91,1,.35);
      box(rack.count++,x,.406,.196,.155,.05,0x08142a,1,.35);
      const stroke=(dx:number,dy:number,w:number,turn:number,color:number)=>
        box(rack.count++,x+dx,.44,w,mode==='idle'?.024:.035,.013,color,1.8,.35+dy,turn);
      if (mode==='idle') {
        // Point to the next empty socket. The light is not a credit.
        for (const i of [-1,1]) stroke(i*.032,-.005,.128,i*.97,0x36ebff);
        stroke(0,.043,.149,0,0x36ebff);
      } else if (mode==='running') {
        for (const dx of [-.04,.037]) for (const i of [-1,1]) stroke(dx,i*.021,.079,-i*.8,0xf5ffff);
      } else if (mode==='ready') {
        // A hollow diamond waits for the pilot. Keep the socket below empty.
        for (const i of [-1,1]) for (const j of [-1,1]) stroke(i*.031,j*.031,.092,-i*j*Math.PI/4,0xffdb75);
      } else if (mode==='held') {
        for (const i of [-1,1]) stroke(i*.037,0,.098,Math.PI/2,0xff942d);
      } else if (mode==='credited') {
        stroke(-.047,-.016,.061,-.83,0x41ff91);
        stroke(.022,.006,.134,.8,0x41ff91);
      }
    }
    rack.instanceColor!.needsUpdate=rack.instanceMatrix.needsUpdate=true;
    rack.computeBoundingSphere();
  };
}

export class HelionBay {
  readonly root = new THREE.Group();
  private readonly pads=Array.from({length:4},()=>new THREE.Vector3());
  readonly feeds=new THREE.Vector4(0,0,0,0);
  private readonly uniforms = { feeds:{value:this.feeds}, clock:{value:0}, power:{value:1}, warning:{value:0}, rail:{value:0}, pads:{value:this.pads},
    sunlight:{value:new THREE.Color(1.33,.77,.4)}, haze:{value:new THREE.Color(.071,.15,.307)} };
  private readonly water={value:new THREE.Color(.008,.086,.153)};
  private readonly quay:THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>;
  private coast?:THREE.Mesh;
  setShore(shore?:ReturnType<typeof shoreline>) {
    this.coast?.removeFromParent();
    this.coast?.geometry.dispose();
    this.coast=undefined;
    this.uniforms.sunlight.value.setRGB(1.33,.77,.4);
    this.uniforms.haze.value.setRGB(.071,.15,.307);
    this.water.value.setRGB(.008,.086,.153);
    this.releaseMirror();
    if (!shore) return;
    this.uniforms.sunlight.value.copy(shore.sun).multiplyScalar(1.33);
    this.uniforms.haze.value.copy(shore.haze);
    this.water.value.copy(shore.water);
    this.coast=new THREE.Mesh(shore.geometry,this.quay.material);
    this.root.add(this.coast);
  }
  // The inspection scene has three permanent stands. Interactive fields
  // use only their actual slots and keep contact shadows under each one.
  arrange(count?:number) {
    if (count==null) {
      this.pad(0,-4,.3,1);
      this.pad(1,0,1.1,1);
      this.pad(2,4,.3,1);
      count=3;
    }
    for (let i=count;i<4;i++) this.pad(i,0,-300,.01);
  }
  pad(index:number,x:number,z:number,scale:number) {
    this.pads[index].set(x,z,scale);
  }
  private last = 0;
  private mirror?:HelionMirror;
  releaseMirror() { this.mirror?.release(); }
  constructor(reflections=false,extra?:PortDetail) {
    this.root.userData.releaseContext=()=>{
      for (const sky of skies.values()) sky.dispose();
      releaseHullUploads();
    };
    this.arrange();
    const geometry = port(extra);
    const quay = this.quay = new THREE.Mesh(geometry.quay,new THREE.ShaderMaterial({
      uniforms:this.uniforms, vertexColors:true, vertexShader:pierVertex, fragmentShader:pierFragment,
    }));
    const halos = new THREE.Mesh(geometry.halos,new THREE.ShaderMaterial({
      uniforms:this.uniforms, transparent:true, blending:THREE.AdditiveBlending, depthWrite:false,
      vertexShader:`
        attribute vec3 corner;
        varying vec2 xy;
        varying float emergency;
        void main() {
          xy = corner.xy;
          emergency = corner.z < .4 ? 1. : 0.;
          vec4 p = modelViewMatrix * vec4(position,1.);
          p.xy += xy * corner.z * vec2(.68,.46);
          gl_Position = projectionMatrix * p;
        }
      `,
      fragmentShader:`
        varying vec2 xy;
        varying float emergency;
        uniform float power, warning;
        void main() {
          float d = dot(xy,xy);
          float a = .3*exp(-4.*d)+.49*exp(-34.*d);
          float red = emergency * warning;
          gl_FragColor=vec4(1.,.34-.3*red,.066,max(power,red)*a);
        }
      `,
    }));
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(360,360),new THREE.ShaderMaterial({
      defines:reflections?{HARBOR_MIRROR:1}:{},
      uniforms:{clock:this.uniforms.clock,warning:this.uniforms.warning,water:this.water,reflected:{value:null},reflectionGain:{value:0},
        reflectionMatrix:{value:new THREE.Matrix4()}}, transparent:true, depthWrite:false,
      vertexShader:`
        varying vec3 p;
        #ifdef HARBOR_MIRROR
          uniform mat4 reflectionMatrix;
          varying vec4 reflectionPoint;
        #endif
        void main(){
          p = (modelMatrix * vec4(position,1.)).xyz;
          #ifdef HARBOR_MIRROR
            reflectionPoint = reflectionMatrix * vec4(p,1.);
          #endif
          gl_Position = projectionMatrix * viewMatrix * vec4(p,1.);
        }
      `,
      fragmentShader:waterFragment(),
    }));
    sea.rotation.x=-Math.PI/2;
    sea.position.set(0,-.93,-6);
    this.root.add(quay,sea,halos);
    if (reflections) void import('./helionWatch').then(({HelionMirror,reflectedWave,harborMist})=>{
      this.root.add(harborMist(this.uniforms.clock,this.uniforms.warning));
      sea.material.fragmentShader=waterFragment(reflectedWave);
      sea.material.needsUpdate=true;
      const mirror=this.mirror=new HelionMirror(sea);
      sea.onBeforeRender=(renderer,scene,camera)=>mirror.capture(renderer,scene,camera,this.uniforms.clock.value===0);
      sea.userData.releaseContext=()=>mirror.release();
    }).catch(()=>{/* The procedural sea remains available when offline. */});
  }

  update(time:number,energy:number,alert:boolean|number,still:boolean) {
    const dt = THREE.MathUtils.clamp(time-this.last,0,.2);
    this.last = time;
    const warning=Number(alert);
    if (!still) this.uniforms.rail.value += dt*.88*energy*(1-warning);
    this.uniforms.clock.value = still ? 0 : time;
    this.uniforms.power.value = energy;
    this.uniforms.warning.value = warning;
  }
}
