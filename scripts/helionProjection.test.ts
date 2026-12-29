/** Verify the default camera against a range of actual space left for play.
 * The world needs canvas and image handles for its lights and sky. This
 * test projects the real 3D hulls and pins without drawing a frame. */
import assert from 'node:assert/strict';
import { WebGLCoordinateSystem, type WebGLRenderer } from 'three';
import type { PlayerState } from '../src/game/empire';
import type { FieldPiece } from '../src/gfx/voyageField';

// Load the queue in its normal Node mode before installing canvas stubs.
// It must never start browser polling in this test.
await import('../src/wallet/queue');
const noop=()=>{};
Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null}});
Object.assign(globalThis,{
  window:{addEventListener:noop,setInterval:noop,setTimeout:noop,
    matchMedia:()=>({matches:false,addEventListener:noop})},
  document:{hidden:false,addEventListener:noop,
    createElement:()=>({getContext:()=>({createRadialGradient:()=>({addColorStop:noop}),fillRect:noop})}),
    createElementNS:()=>({addEventListener:noop})},
});
const {VoyageWorld}=await import('../src/gfx/voyage');
const scene=new VoyageWorld();
let checked=0;
for (const types of [[8,8,8,8,8],[4,4,4,4,4],[15,8,9,4,1]]) {
  const fleet=types.map((typeId,i):FieldPiece=>({
    id:'5-'+(i+1),typeId,side:'own',health:typeId===4?1:3,
    ambit:typeId===4?'air':typeId===1?'space':'land',
    label:'Escort',value:'Assigned',state:typeId===4?'critical':'ready',
  }));
  for (let count=1;count<=4;count++) {
    const pieces=fleet.slice(1,count+1);
    for (let width=320;width<=920;width+=10) for(let area=195;area<=550;area+=20) {
      scene.resize(width,area+320);
      scene.frame(80,240);
      scene.field({kind:'guard',planet:'',lead:fleet[0],pieces});
      scene.update(0,true);
      assert.equal(scene.pins.length,count+1);
      for (const pin of scene.pins) {
        const {visible,x,y}=scene.project(pin.id),half=Math.min(width*.205,78);
        assert.ok(visible && x>=half && x+half<=width && y>=79 && y+43<=81+area,
          'Missing guard control '+pin.id+' in '+width+' by '+area+' with '+count+' choices');
      }
      checked++;
    }
  }
}
scene.release();
console.log(checked+' guard layouts passed for land, wounded aircraft and mixed layers.');

// Preparing the first orbital view should neither attach a hidden world
// to the harbor nor depend on an optimistic order or a stale fleet read.
const away={
  readHeight:200,readAt:1000,playerId:'1-7',planetId:'2-3',fleetId:'9-8',
  planet:{Planet:{id:'2-3',owner:'1-7'}},structs:new Map(),steps:new Map(),
  fleet:{id:'9-8',owner:'1-7',locationId:'2-9',locationType:'planet',status:'away'},
} as unknown as PlayerState;
let programs=0, faces=0;
const renderer={
  getContext:()=>({getExtension:()=>null,getParameter:()=>'Hardware'}),
  compile:()=>{programs++;},initTexture:noop,
  coordinateSystem:WebGLCoordinateSystem,domElement:{addEventListener:noop},
  capabilities:{maxCubemapSize:256},xr:{enabled:false},
  getRenderTarget:()=>null,getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
  setRenderTarget:noop,render:()=>{faces++;},
} as unknown as WebGLRenderer;
// Three calls Scene with four arguments. The common Object3D type
// declares two extra mesh arguments unused by this scene.
const prepare=(camera=scene.camera)=>Reflect.apply(scene.scene.onBeforeRender,scene.scene,[renderer,scene.scene,camera,null]);
const sizes=()=>{let count=0;scene.scene.traverse(()=>count++);return count;};
const baseline=sizes();
scene.observe(away,false);
prepare();
scene.observe({...away,fleetId:'9-2'},true);
prepare();
assert.equal(programs,0);
scene.observe(away,true);
scene.release();
prepare();
assert.equal(programs,0,'exiting the scene cancels pending work');
scene.observe(away,true);
prepare();
assert.equal(programs,3,'two terrain passes and the globe');
prepare(scene.camera.clone());
assert.equal(faces,0,'keep map generation off the compilation frame and its water reflection');
scene.observe(away,false);
prepare();
assert.equal(faces,0,'a stale read cancels offstage work');
scene.observe(away,true);
prepare();
assert.equal(faces,12,'both cube maps are ready on the next main view');
scene.observe(away,true);
prepare();
assert.equal(faces,12,'do not repaint a prepared world');
assert.equal(programs,3,'prepare the first orbital view only once');
assert.equal(sizes(),baseline,'no placeholder ship or world enters the scene');
assert.equal(scene.pins.length,0);
scene.release();
scene.observe(away,true);
prepare();
assert.equal(faces,24,'restore the released maps before returning to the same orbit');
scene.observe({...away,fleet:{...away.fleet!,locationId:'2-10'}},true);
prepare();
assert.equal(faces,36,'a new destination needs its own surface and cloud data');
scene.release();
