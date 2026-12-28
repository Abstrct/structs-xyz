import { deepEqual, equal, notDeepEqual, notEqual, ok } from 'node:assert/strict';
import * as THREE from 'three';
import { hash32 } from '../src/core/util';
import { creditRack, HelionBay } from '../src/gfx/helionBay';
import { shoreline, worldLook } from '../src/gfx/helionShore';

// No DOM, cube bake or WebGL context. Use two palettes so we also exercise
// distinct harbors on planets with the same set of orbital colours.
const palettes:[number,number,number][]=[
  [0x13203a,0x6a5a48,0xb3a38c], [0x062a3a,0x1d4a3a,0x5d7e5a],
];
const make=(id:string)=>shoreline(worldLook(id,palettes));
const id='2-80', key=hash32(id);
const look=worldLook(id,palettes);
equal(look.seed,(key%1000)/37);
equal(look.palette,palettes[key%palettes.length]);
const a=make(id), b=make('2-81'), back=make(id);
const shape=(s:typeof a)=>s.geometry.getAttribute('position').array;
notDeepEqual(shape(a),shape(b));
notDeepEqual(shape(a),shape(make('2-82')));
notEqual(a.sun.getHex(),b.sun.getHex());
notEqual(a.water.getHex(),b.water.getHex());
notDeepEqual(a.surf,b.surf);
deepEqual(shape(a),shape(back));
deepEqual(a.sun,back.sun);
deepEqual(a.surf,back.surf);

const bay=new HelionBay();
bay.arrange(2);
bay.pad(0,1,-1,.72);
bay.pad(1,-2,0,.84);
const quay=bay.root.children[0] as THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>;
const pads=()=>quay.material.uniforms.pads.value.map((p:THREE.Vector3)=>p.toArray());
const layout=pads(), original=bay.root.children.length;
let disposed=false;
a.geometry.addEventListener('dispose',()=>{disposed=true;});
bay.setShore(a);
bay.update(11,0,true,true);
bay.setShore(b);
ok(disposed);
equal(bay.root.children.length,original+1);
equal(quay.material.uniforms.warning.value,1);
equal(quay.material.uniforms.clock.value,0);
deepEqual(pads(),layout);
bay.setShore();
equal(bay.root.children.length,original);
deepEqual(pads(),layout);

// A single batch keeps a fixed empty socket for the last stamp. Neither
// a blockade nor an unchanged report moves or fills that socket.
const rig=new THREE.Group(), meter=creditRack(rig,false);
const rack=rig.children[0] as THREE.InstancedMesh;
equal(rack.visible,false);
meter(5,6);
equal(rack.count,8); // housing, bezel, six lamps
const lit=()=>Array.from({length:rack.count-2},(_,i)=>rack.instanceColor!.getX(i+2)>1);
deepEqual(lit(),[true,true,true,true,true,false]);
const positions=rack.instanceMatrix.array.slice(), version=rack.instanceMatrix.version;
bay.update(18,0,true,true);
meter(5,6);
equal(rack.instanceMatrix.version,version);
meter(6,6);
deepEqual(lit(),[true,true,true,true,true,true]);
deepEqual(rack.instanceMatrix.array,positions);
meter(0);
equal(rack.visible,false,'no current report');
meter(0,6);
equal(rack.visible,true);
ok(!lit().some(Boolean),'new run');
meter(11,13);
equal(rack.visible,false,'never truncate a longer run into a full display');
meter(7,6,'credited');
equal(rack.visible,false,'malformed progress must not light the bank');
const signals=new Set<string>();
for (const mode of ['idle','running','held','credited'] as const) {
  meter(5,6,mode);
  ok(rack.visible && rack.count>8 && rack.count<=rack.instanceMatrix.count);
  deepEqual(rack.instanceMatrix.array.slice(0,8*16),positions.slice(0,8*16),'A signal cannot move a credit');
  deepEqual(lit().slice(0,6),[true,true,true,true,true,false]);
  const geometry:number[]=Array.from(rack.instanceMatrix.array.slice(8*16,rack.count*16));
  ok(geometry.every(Number.isFinite));
  signals.add(String(geometry));
  if (mode==='idle') equal(geometry[12],positions[7*16+12],'The pointer marks the next unlit socket');
  const sent=rack.instanceMatrix.version;
  meter(5,6,mode);
  equal(rack.instanceMatrix.version,sent,'A static cue needs no animation or repeated buffer updates');
}
equal(signals.size,4,'Every signal has a distinct silhouette without colour');
meter(11,12,'running');
equal(rack.count,rack.instanceMatrix.count,'The longest bank and both chevrons fit in one draw');
meter(0,6,'credited');
ok(!lit().slice(0,6).some(Boolean),'A closed shift with zero progress does not imply a payout');
meter(0,6,'off');
equal(rack.count,8,'A neutral reading removes the signal');

for(let i=1;i<=100;i++) {
  const {geometry}=make('2-'+i);
  ok(geometry.getAttribute('position').count/3<360);
  ok(geometry.boundingBox!.max.z < -10.5,'clear the shipping channel');
  ok(geometry.boundingBox!.min.y < -.93 && geometry.boundingBox!.max.y < 4);
  ok(geometry.getAttribute('normal').array.every(Number.isFinite));
  geometry.dispose();
}
console.log('Planet identity, repeatable coastlines, clear berths, budget and shore replacement passed.');
