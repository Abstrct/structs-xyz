/** Production, orbital contact and cover have independent evidence. */
import assert from 'node:assert/strict';
import { BufferAttribute, DynamicDrawUsage, Mesh } from 'three';
import type { OwnedStruct, PlayerState } from '../src/game/empire';
import type { ProductionView } from '../src/chain/lcd';
import { harborAlert, onPatrol, rigMode, rigReading, rigCaption, rigMarker } from '../src/game/helionLife';
import type { Arena } from '../src/game/bridgeFight';
import { defendedShift, homeDistress, homeOrbit, survivingRig } from '../src/game/raidHome';
import { typeOf } from '../src/data/catalogue';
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
  const caption=(ready=false)=>rigCaption(p,rig,now,ready);
  const observed=()=>rigCaption({...p,account:-1},rig,now,false);
  const count='/'+step.required,work=step.kind===1?'Mining':'Refining';
  assert.equal(mode(),'running');
  assert.equal(caption(),work+' 2'+count+' · 2 sec left');
  assert.equal(observed(),caption());
  assert.equal(rigCaption(p,rig,12000,true),'Checking shift');
  assert.equal(rigReading(p,rig,12_000),undefined,'midnight closes the window');
  home.locationListStart='9-47';
  assert.equal(caption(),'1'+count+' done · Orbit blocked');
  assert.equal(observed(),'1'+count+' done · Orbit blocked');
  assert.equal(mode(),'held','the queue blocks production credit even before a rig reread');
  home.locationListStart='';
  step.submissionBlocker='under_raid';
  assert.equal(mode(),'held','the daily report can also arrive first');
  assert.equal(caption(),work+' 2'+count+' · Clear orbit for credit · 2 sec left');
  assert.equal(rigCaption({...p,online:false},rig,now,false),'1'+count+' done · Orbit blocked');
  p.retainedSteps=new Set([id]);
  assert.equal(caption(),'Checking shift');
  assert.equal(mode(),'off','a cached report must not animate new work');
  assert.equal(harborAlert(p,now),false);
  p.retainedSteps.clear();
  step.submissionBlocker='activation_block';
  assert.equal(mode(),'running');
  for (const change of [{hasOre:false},{job:null},{submissionBlocker:'no_ore'},
    {attempt:''},{nextStep:3},{activationBlocker:'bound_elsewhere'},{solvedToday:true},
    {submissionBlocker:'invalid_challenge'},{solvedToday:true,activationBlocker:'destroyed'},
    {solvedToday:true,activationBlocker:'invalid_location'},{planetId:'2-9'},{playerId:'1-9'},{job:{...step.job,day:'0'}}]) {
    p.steps.set(id,{...step,...change} as ProductionView);
    assert.equal(mode(),'off');
  }
  p.steps.set(id,step);
  step.online=rig.online=false;
  step.job=null;step.submissionBlocker='inactive';
  step.activationBlocker='bound_elsewhere';
  assert.equal(caption(),'Another rig has this shift');
  step.activationBlocker='no_ore';
  assert.equal(caption(),step.kind===1?'Vein empty':'Needs ore');
  step.activationBlocker='';
  assert.equal(caption(true),'Step 2'+count+' · 2 sec left');
  assert.equal(mode(),'idle');
  assert.equal(observed(),'1'+count+' done · Idle');
  assert.equal(caption(),'1'+count+' done · On hold');
  assert.equal(rigMarker(step),'1'+count+' done','pin counts completed steps, even during the next one');
  step.solvedToday=true;
  assert.equal(mode(),'credited');
  assert.equal(caption(),'1'+count+' done · Resume in 2 sec');
  assert.equal(observed(),'1'+count+' done · Next shift in 2 sec');
  assert.equal(rigMarker(step),'1'+count+' ✓');
  step.progress=0;
  assert.equal(rigMarker(step),'Done');
  assert.equal(caption(),'Done today · Next shift in 2 sec','zero progress does not prove a payout');
  step.progress=1;
  assert.equal(rigMode(rig,step,false,false),'off');

  const original=hullGeometry(typeId,false)!;
  const body=new Mesh(original);
  const start=original.getAttribute('position').array.slice();
  const effect=new HelionIndustry(body,typeId);
  for (const state of ['idle','running','ready','held','credited','off'] as const) effect.update(state,.8,false);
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
// The raider sees only a current, unfinished shift on their own world.
const raid={...p,account:0,readHeight:11,readAt:now,ore:2,
  fleet:{...p.fleet!,status:'away'},steps:new Map(),structs:new Map()} as PlayerState;
const pier={id:'5-40',locationId:planetId,typeId:14,built:true,type:typeOf(14)} as OwnedStruct;
const work={playerId,planetId,kind:1,structId:pier.id,required:3,progress:2,hasOre:true,solvedToday:false} as ProductionView;
raid.structs.set(pier.id,pier);
raid.steps.set(pier.id,work);
assert.equal(homeDistress(raid,now),undefined);
home.locationListStart='9-100';
assert.equal(homeDistress(raid,now)?.label,'Lasersword');
assert.equal(homeDistress(raid,now)?.progress,'2/3');
assert.equal(homeDistress(raid,now,id=>id===pier.id)?.rig,undefined,'the loss can precede the colony reading');
assert.equal(homeDistress(raid,now,()=>false)?.rig,pier);
assert.equal(homeDistress(raid,now)?.reset,'2 sec to reset');
assert.equal(homeDistress(raid,12_000)?.rig,undefined,'an expired shift cannot supply progress');
assert.equal(homeDistress({...raid,account:-1},now),undefined);
assert.equal(homeDistress({...raid,retainedSteps:new Set([pier.id])},now)?.rig,undefined);
assert.equal(homeDistress({...raid,playerId:'1-8'},now),undefined);
work.solvedToday=true;
assert.equal(homeDistress(raid,now)?.rig,undefined);
home.locationListStart=fleetId;
assert.equal(homeDistress(raid,now),undefined,'misplaced friendly fleet');
home.locationListStart='';
work.solvedToday=false;work.underRaid=true;
assert.match(homeDistress(raid,now)!.arrival,/Shift held/,'no invented fleet count before the roster arrives');

// The last opposing hull, the queue and the shift can update independently.
const landed={...raid,fleet:{...raid.fleet!,status:'onStation',locationId:planetId}};
Object.assign(pier,{health:4,online:false});
Object.assign(work,{attempt:'1',online:false,nextStep:3,job:null,activationBlocker:'',submissionBlocker:'inactive'});
Object.assign(home,{locationListStart:'9-100',locationListLast:'9-100',locationListCount:'1'});
const scan={planet:{...home},readAt:Date.now(),structs:new Map([[pier.id,{structAttributes:{health:'4',isDestroyed:false}}]])} as Arena;
const shift=defendedShift(landed,now);
assert.ok(shift);
assert.equal(defendedShift(landed,now,id=>id===pier.id),undefined);
assert.equal(homeOrbit(landed,scan,now),'occupied');
home.locationListStart='9-101';
assert.equal(homeOrbit(landed,scan,now),'changed','a replacement visitor invalidates the old sightline');
Object.assign(home,{locationListStart:'',locationListLast:'',locationListCount:'0'});
assert.equal(homeOrbit(landed,scan,now),'changed');
scan.planet={...home};
assert.equal(homeOrbit(landed,scan,now),'held');
work.underRaid=false;
assert.equal(homeOrbit(landed,{...scan,issue:'incomplete'},now),'checking');
assert.equal(homeOrbit(landed,{...scan,readAt:Date.now()-60_001},now),'checking');
assert.equal(homeOrbit(landed,scan,now),'clear');
assert.equal(survivingRig(landed,scan,shift,now)?.rig,pier);
assert.equal(survivingRig(landed,scan,shift,12_000),undefined);
assert.equal(survivingRig({...landed,retainedSteps:new Set([pier.id])},scan,shift,now),undefined);
assert.equal(survivingRig(landed,{...scan,structs:new Map()},shift,now),undefined);
work.attempt='2';
assert.equal(survivingRig(landed,scan,shift,now),undefined);
work.attempt='1';
scan.structs.get(pier.id)!.structAttributes!.health='0';
assert.equal(survivingRig(landed,scan,shift,now),undefined,'a scan can lose the rig before the colony reading');
for (const id of [14,16,17,19,20,22]) {
  const original=hullGeometry(id,false)!;
  const body=new Mesh(original), drive=bearings(body,id);
  drive.pose(1.9,1);
  const moved=body.geometry.getAttribute('position').array;
  assert.ok(moved.every(Number.isFinite));
  assert.notDeepEqual(moved,original.getAttribute('position').array);
  drive.pose(3.2,.3);
  for (const field of ['position','normal']) {
    const attr=body.geometry.getAttribute(field);
    assert.ok(attr instanceof BufferAttribute);
    assert.equal(attr.usage,DynamicDrawUsage);
    assert.equal(attr.updateRanges.length,1);
    const [{start,count}]=attr.updateRanges;
    assert.ok(count>0 && count<attr.array.length && start+count<=attr.array.length);
    const rest=original.getAttribute(field).array;
    for (let i=0;i<attr.array.length;i++) if(i<start || i>=start+count)
      assert.equal(attr.array[i],rest[i],field+' changed outside the uploaded joint span');
  }
  drive.dispose();
  assert.equal(body.geometry,original);
}
console.log('Helion life passed production, held work, stale reads, flyable cover and independent mechanical bearings.');
