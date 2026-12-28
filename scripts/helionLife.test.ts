/** Production, orbital contact and cover have independent evidence. */
import assert from 'node:assert/strict';
import { Mesh } from 'three';
import type { OwnedStruct, PlayerState } from '../src/game/empire';
import type { ProductionView } from '../src/chain/lcd';
import { harborAlert, onPatrol, rigMode, rigReading } from '../src/game/helionLife';
import { bearings, HelionIndustry } from '../src/gfx/helionIndustry';
import { hullGeometry } from '../src/gfx/hull/recipes';

const playerId='1-5',planetId='2-64',fleetId='9-12';
const now=10_000;
const p={playerId,planetId,fleetId,online:true,steps:new Map(),structs:new Map(),
  planet:{Planet:{id:planetId,owner:playerId,status:'active',locationListStart:'',locationListCount:'0'}},
  day:{day:'1',deadline:'12'},
  fleet:{id:fleetId,owner:playerId,locationId:planetId,status:'onStation',commandStruct:'5-1'},
} as unknown as PlayerState;
const home=p.planet!.Planet;
for (const typeId of [14,15]) {
  const id='5-'+typeId;
  const rig={id,typeId,locationId:planetId,locationType:'planet',online:true,built:true} as OwnedStruct;
  const step:ProductionView={playerId,planetId,structId:id,online:true,solvedToday:false,hasOre:true,
    progress:1,kind:typeId-13,required:typeId===14?3:6,nextStep:2,underRaid:false,submissionBlocker:'',
    attempt:'1',activationBlocker:'active',firstLegalHeight:'941',
    job:{day:'1',step:2,startHeight:'940',challenge:'fixture',work:'1'}};
  p.structs.set(id,rig); p.steps.set(id,step);
  const mode=()=>rigMode(rig,rigReading(p,rig,now),p.online,harborAlert(p,now));
  assert.equal(mode(),'running');
  assert.equal(rigReading(p,rig,12_000),undefined,'midnight closes the window');
  home.locationListStart='9-47';
  assert.equal(mode(),'held','the queue blocks production credit even before a rig reread');
  home.locationListStart='';
  step.submissionBlocker='under_raid';
  assert.equal(mode(),'held','the daily report can also arrive first');
  p.retainedSteps=new Set([id]);
  assert.equal(mode(),'off','a cached report must not animate new work');
  assert.equal(harborAlert(p,now),false);
  p.retainedSteps.clear();
  step.submissionBlocker='activation_block';
  assert.equal(mode(),'running');
  for (const change of [{hasOre:false},{job:null},{submissionBlocker:'no_ore'},
    {submissionBlocker:'invalid_challenge'},{planetId:'2-9'},{playerId:'1-9'},{job:{...step.job,day:'0'}}]) {
    p.steps.set(id,{...step,...change} as ProductionView);
    assert.equal(mode(),'off');
  }
  p.steps.set(id,step);
  step.online=rig.online=false;
  step.job=null;step.activationBlocker='';
  assert.equal(mode(),'idle');
  step.solvedToday=true;
  assert.equal(mode(),'credited');
  assert.equal(rigMode(rig,step,false,false),'off');

  const original=hullGeometry(typeId,false)!;
  const body=new Mesh(original);
  const start=original.getAttribute('position').array.slice();
  const effect=new HelionIndustry(body,typeId);
  for (const state of ['idle','running','held','credited','off'] as const) effect.update(state,.8,false);
  assert.deepEqual(original.getAttribute('position').array,start);
  effect.dispose();
  assert.equal(body.geometry,original);
  assert.equal(body.children.length,0);
}
const ship={id:'5-1',typeId:1,ambit:'space',built:true,online:true,health:6,locationId:fleetId,locationType:'fleet'} as OwnedStruct;
assert.equal(onPatrol(p,ship),true);
assert.equal(onPatrol(p,{...ship,ambit:'air'}),true);
for (const patch of [{ambit:'land'},{ambit:'water'},{ambit:''},{online:false},{hidden:true},{built:false},{health:0},{typeId:8},{locationId:'9-11'},{destroyed:true}])
  assert.equal(onPatrol(p,{...ship,...patch}),false);
p.fleet!.locationId='2-38';
assert.equal(onPatrol(p,ship),false,'no phantom cover when the fleet sails');
assert.equal(harborAlert(p,now),false,'raiding another world does not put home on alert');
for (const id of [16,17,19,20,22]) {
  const original=hullGeometry(id,false)!;
  const body=new Mesh(original), drive=bearings(body,id);
  drive.pose(1.9,1);
  const moved=body.geometry.getAttribute('position').array;
  assert.ok(moved.every(Number.isFinite));
  assert.notDeepEqual(moved,original.getAttribute('position').array);
  drive.dispose();
  assert.equal(body.geometry,original);
}
console.log('Helion life passed production, held work, stale reads, flyable cover and independent mechanical bearings.');
