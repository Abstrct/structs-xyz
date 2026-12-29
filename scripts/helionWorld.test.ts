import { deepEqual, equal, notDeepEqual, notEqual, ok } from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { hash32 } from '../src/core/util';
import { creditRack, HelionBay } from '../src/gfx/helionBay';
import { finishHull, releaseHullFinish } from '../src/gfx/helionFinish';
import { hullGeometry, prepareHull } from '../src/gfx/hull/recipes';
import { shoreline, worldLook } from '../src/gfx/helionShore';
import { lamps, type Hull } from '../src/gfx/helionKit';
import { VoyageField } from '../src/gfx/voyageField';
import { uploadInstances } from '../src/gfx/stream';

// Capture the shared paint directly from the material hook. The reference
// covers every slope, coating and scratch byte from the original generator.
{
  const paint=(id:string)=>{
    const material=new THREE.MeshStandardMaterial();
    const uniforms:Record<string,THREE.IUniform>={};
    finishHull(material,id);
    Reflect.apply(material.onBeforeCompile,material,[{uniforms,fragmentShader:''}]);
    return uniforms.uHullFinish.value as THREE.DataTexture;
  };
  const sheet=paint('5-1');
  equal(paint('5-4'),sheet,'Every ship shares the same hull finish');
  const {width,height,data}=sheet.image;
  ok(width===256 && height===256 && data instanceof Uint8Array);
  equal(createHash('sha256').update(data).digest('hex'),
    '2e947bcff11584ce54099839c868548b974cd444011e1327dddd7c32eda39b91','Hull finish texture parity');
  let releases=0;
  sheet.addEventListener('dispose',()=>releases++);
  releaseHullFinish();
  equal(releases,1);
  equal(paint('5-3').image.data,data,'Recovery uploads the same paint without rebaking');
}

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
{
  const retired=hullGeometry(4,false)!,portrait=hullGeometry(4)!;
  let board=0,art=0;
  retired.addEventListener('dispose',()=>board++);
  portrait.addEventListener('dispose',()=>art++);
  equal(prepareHull(5),false);
  bay.root.userData.releaseContext();
  equal(board,1,'Retired bodies still release listeners when no ship is mounted');
  equal(art,0,'The portrait renderer keeps its separate body');
  equal(hullGeometry(4,false),retired);
  ok(hullGeometry(5,false)?.getAttribute('position'),'A partial recipe can still finish');
}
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
for (const mode of ['idle','running','ready','held','credited'] as const) {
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
equal(signals.size,5,'Every signal has a distinct silhouette without colour');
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
// Leaving a raid mid-flight can return unlit, unpickable pads to the pool.
const board = new VoyageField(), camera = new THREE.PerspectiveCamera();
const unit = {root:new THREE.Group(),position:new THREE.Vector3(),height:1};
const piece = {id:'5-2',typeId:2,label:'Archer',value:'2 HP'};
const pad = board.add(piece,unit);
pad.lamp.visible=pad.icon.visible=false;
board.clear();
const next = board.add({id:'pad',label:'Land',value:'Build',state:'open'});
equal(next,pad);
next.update(camera,'',1,.1,true);
ok(next.lamp.visible && next.icon.visible && next.icon.material.visible,'The reused pad can be seen and picked');
board.clear();
const quiet = board.add(piece,unit);
quiet.update(camera,'',1,.1,true);
ok(quiet.icon.visible && !quiet.icon.material.visible,'Skip the invisible overlay only');
quiet.update(camera,piece.id,1,.1,true);
ok(quiet.icon.material.visible,'Hover restores the overlay');
for (const extra of [{exposed:false},{state:'risk'} as const,{state:'ready',forecast:'in range'} as const]) {
  board.clear();
  const sight=board.add({...piece,...extra,side:'target'},unit);
  sight.update(camera,'',1,.1,true);
  ok(sight.icon.material.visible,'Keep a risk, reach or interceptor cue at zero intensity');
}
board.dispose();

for (const side of [-1,0,1]) {
  const rig={root:new THREE.Group(),body:new THREE.Mesh()} as Hull;
  const show=lamps(rig,0x60ffff,side);
  const parent=side?rig.body:rig.root;
  equal(parent.children.length,1,'Six sockets in one draw');
  const bank=parent.children[0] as THREE.InstancedMesh;
  const sockets=bank.instanceMatrix.array.slice();
  equal(bank.count,6);
  for (const n of [6,4,0,1]) {
    show(n);
    const colors=bank.instanceColor!;
    for (let i=0;i<6;i++) equal(colors.getY(i)>1,i<n);
    const revision=colors.version;
    show(n);
    equal(colors.version,revision,'No upload on an unchanged read');
    deepEqual(bank.instanceMatrix.array,sockets);
  }
  // A culled batch may be rewritten twice before its first GPU draw.
  for (const count of [5,2]) {
    bank.count=count;
    uploadInstances(bank);
    deepEqual(bank.instanceMatrix.updateRanges,[{start:0,count:count*16}]);
    deepEqual(bank.instanceColor!.updateRanges,[{start:0,count:count*3}]);
  }
}
console.log('Planet identity, shore replacement, landing lights, meters and active upload ranges passed.');
