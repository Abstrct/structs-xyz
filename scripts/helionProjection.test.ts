/** Verify the default camera against a range of actual space left for play.
 * The world needs canvas and image handles for its lights and sky. This
 * test projects the real 3D hulls and pins without drawing a frame. */
import assert from 'node:assert/strict';
import { WebGLCoordinateSystem, type Object3D, type WebGLRenderer } from 'three';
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
{
  const {HelionWorld}=await import('../src/gfx/helion');
  const {beginHelion}=await import('../src/game/helion');
  const story=new HelionWorld(), s=beginHelion();
  story.resize(390,844);
  story.show('title',s);
  story.update(0,true);
  const sky=story.scene.background;
  assert.equal(!!(story['sam'] || story['tank']),false,'The title does not need both shipyard models');
  scene['backdrop']('homeworld');
  assert.equal(scene.scene.background,sky,'One homeworld texture between story and live');
  const crop=scene['art'].offset.clone();
  scene.resize(844,390);
  scene.update(0,true);
  assert.ok(!scene['art'].offset.equals(crop));
  story.update(0,true);
  assert.ok(scene['art'].offset.equals(crop),'The title restores its own framing');
  for (const fit of ['Tank','SAM'] as const) {
    story.show('yard',{...s,fit,effect:'shot'},true);
    story.update(.1,false);
    const hull=story[fit==='Tank'?'tank':'sam'];
    assert.ok(hull && story['ray'].visible && hull.root.visible && story['anchors'].fit===hull.root);
  }
  story.show('riptide',{...s,effect:'hit'},true);
  story.update(.1,false);
  assert.ok(story['ray'].visible && story['tank']?.root.position.x===4);
}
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
// Borrow Skylight, then bring a spare to the same Land rig. Test the
// projected positions and actual ray picks, including unsorted mixed rows.
for (const [w,h,top,bottom] of [[320,568,128,245],[390,844,150,182]]) {
  scene.resize(w,h);
  scene.frame(top,bottom);
  for (const types of [[14,1,4],[14,1,4,3],[14,9,4,7,3],[1,9,13,7,4],[7,9,4],[7,9,4,13],[13,7,9,3,4],[7,4,4,13,7]]) {
    const levels=types.map(t=>t<5?0:t<8?1:t===13?2:3);
    const fleet=types.map((typeId,i):FieldPiece=>({
      id:'5-'+(i+1),typeId,side:'own',label:'Guard',value:'3 HP',
      ambit:['space','air','water','land'][levels[i]],state:i?'ready':'selected',
    }));
    scene.field({kind:'guard',planet:'',lead:fleet[0],pieces:fleet.slice(1)});
    scene.update(0,true);
    assert.deepEqual(scene.pins.map(p=>p.id),fleet.map(p=>p.id),'navigation order');
    const centers=fleet.map(({id},i)=>{
      const pin=scene.project(id);
      assert.ok(pin.visible && pin.y>=top && pin.y+43<=h-bottom+1,'missing pin '+id+' in '+types);
      const pad=scene['board']['slots'][i];
      const p=pad.icon.position.clone().project(scene.camera);
      const x=w*(1+p.x)/2,y=h*(1-p.y)/2;
      assert.equal(scene.pick(x,y),id,'pick '+id+' in '+types+' at '+w);
      assert.ok(Math.abs(pin.x-x)<4 && y<pin.y,'label follows hull '+id+' in '+types);
      return y;
    });
    for (const [i,y] of centers.entries()) for (const [j,other] of centers.entries()) {
      if (levels[i]<levels[j]) assert.ok(y<=other+6,'inverted formation '+types+' at '+w);
    }
    if (types[0]===14) assert.ok(centers[0]>centers[2]+40,'Lasersword rests below Skylight');
  }
}
scene.release();
console.log(checked+' guard layouts passed for land, wounded aircraft and mixed layers.');

// A render-scale adjustment during a pan leaves camera easing intact.
// Resizing the actual viewport must still reframe on the very next draw.
scene.resize(390,844);
scene.update(0,true);
const eye=scene.camera.position.clone();
scene.drag(65,0);
scene.resize(390,844);
scene.update(0,false);
assert.ok(eye.equals(scene.camera.position),'a buffer resize cannot skip ahead in a pan');
scene.resize(844,390);
scene.update(0,false);
assert.ok(eye.distanceTo(scene.camera.position)>1,'rotation should immediately reframe');

// Rehearse Engine.releaseContext. Every parked pad and targeting object
// needs the same cleanup as an active one, without reattaching to the field.
const pieces=[1,2,3].map((n):FieldPiece=>({id:'5-'+n,typeId:n,label:'Ship',value:'Ready',
  side:n===1?'own':'target',state:n===1?'selected':'ready'}));
const locked:FieldPiece={...pieces[1],forecast:'In range',guards:['5-3'],counters:['5-2','5-3'],state:'locked'};
const escort:FieldPiece={...pieces[2],forecast:'In range',counters:['5-3']};
const aim=(targets:FieldPiece[])=>{
  scene.field({kind:'attack',planet:'',lead:pieces[0],pieces:targets});
  scene.update(0,true);
  return scene['board']['shields']!;
};
const marks=aim([locked,escort]);
const count=()=>marks.geometry.drawRange.count;
const complete=count();
assert.ok(complete>0 && complete<=marks.geometry.attributes.position.count);
assert.ok(marks.geometry.attributes.position.array.slice(0,complete*3).every(Number.isFinite));
assert.equal(aim([locked,{...escort,state:'locked'}]),marks,'do not rebuild the sights on a second lock');
assert.equal(count(),complete,'one arrow per responder even if both targets draw fire');
aim([{...locked,guards:[]},escort]);
assert.ok(count()<complete && count()>0,'counterfire without an interceptor remains visible in reduced motion');
aim([{...locked,counters:[]}]);
assert.equal(count(),0,'never attach an off-page interceptor to a reused slot');
aim([{...locked,counters:[],guards:[],powerCut:true},{...escort,powerCut:true,counters:[]}]);
assert.equal(count(),0,'no lingering traces on a grid failure');
await scene['effects']({kind:'battle',units:[]},[]);
const overlay=scene['overlay']!.root;
const [active,...parked]=scene['board']['slots'];
scene.field({kind:'fleet',planet:'',pieces:[pieces[0]]});
const visits=new Map<Object3D,number>();
const visit=(node:Object3D)=>{
  node.userData.releaseContext?.(visit);
  visits.set(node,(visits.get(node) || 0)+1);
};
scene.scene.traverse(visit);
for (const pad of [active,...parked]) for (const node of [pad.icon,pad.lamp]) {
  assert.equal(visits.get(node),1,'mounted and parked pads release exactly once');
  assert.equal(!!node.parent,pad===active);
}
for (const root of [overlay,scene['radar'],scene['pulse'],marks]) {
  assert.ok(!root.parent);
  root.traverse(node=>assert.equal(visits.get(node),1,'docked effects must also release'));
}
scene.release();

// Preparing the first orbital view should neither attach a hidden world
// to the harbor nor depend on an optimistic order or a stale fleet read.
const away={
  readHeight:200,readAt:1000,playerId:'1-7',planetId:'2-3',fleetId:'9-8',
  planet:{Planet:{id:'2-3',owner:'1-7'}},structs:new Map(),steps:new Map(),
  fleet:{id:'9-8',owner:'1-7',locationId:'2-9',locationType:'planet',status:'away'},
} as unknown as PlayerState;
let programs=0, faces=0, uploads=0;
scene['sky'].get('observatory')!.image={};
const renderer={
  getContext:()=>({getExtension:()=>null,getParameter:()=>'Hardware'}),
  compile:()=>{programs++;},initTexture:()=>{uploads++;},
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
assert.equal(uploads,0);
scene.observe(away,true);
prepare();
assert.equal(uploads,1,'upload the decoded sky by itself');
assert.equal(programs,0,'defer geometry and shaders');
prepare(scene.camera.clone());
assert.equal(programs,0,'reflections do not prepare the globe');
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
assert.ok(scene.approachReady('2-9') && !scene.approachReady('2-10'));
scene.observe(away,true);
prepare();
assert.equal(faces,12,'do not repaint a prepared world');
assert.equal(programs,3,'prepare the first orbital view only once');
assert.equal(sizes(),baseline,'no placeholder ship or world enters the scene');
assert.equal(scene.pins.length,0);
scene.release();
assert.ok(!scene.approachReady('2-9'),'changing pilots releases the old approach');
scene.observe(away,true);
prepare();
assert.equal(faces,24,'restore the released maps before returning to the same orbit');
scene.observe({...away,fleet:{...away.fleet!,locationId:'2-10'}},true);
prepare();
assert.equal(faces,36,'a new destination needs its own surface and cloud data');
assert.ok(scene.approachReady('2-10') && !scene.approachReady('2-9'));
scene.scene.userData.releaseContext(noop);
assert.ok(!scene.approachReady('2-10'),'dropped context invalidates a prepared world');
scene.observe(undefined,false,'2-10');
prepare();
assert.equal(uploads,2);
assert.equal(faces,36);
prepare();
assert.equal(faces,48);
assert.ok(scene.approachReady('2-10'));
scene.release();

// An unfinished ship can become ready between blocks. A stale report
// or a change to automatic finishing must retire that prompt again.
const {live}=await import('../src/chain/live');
live.state='live';live.lastBlockAt=Date.now();
const dock={...away,readAt:Date.now(),fleet:{...away.fleet!,status:'onStation',locationId:away.planetId},
  structs:new Map([['5-1',{id:'5-1',typeId:1,locationId:away.fleetId,ambit:'space',built:false,health:6}]])} as unknown as PlayerState;
let solved=false;
const yard=new VoyageWorld(()=>solved);
function role() {yard.show(dock,'fleet');return yard.pins[0].value;}
assert.equal(role(),'Building');
solved=true;
assert.equal(role(),'Ready');
live.lastBlockAt=0;
assert.equal(role(),'Building');
live.lastBlockAt=Date.now();
assert.equal(role(),'Ready');
solved=false;
assert.equal(role(),'Building');
yard.release();
