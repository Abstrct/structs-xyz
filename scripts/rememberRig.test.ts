import assert from 'node:assert/strict';
import {typeOf} from '../src/data/catalogue';
import {rememberRig, rememberedRig} from '../src/game/rememberRig';
import type {PlayerState,OwnedStruct} from '../src/game/empire';

const data=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{
  getItem:(k:string)=>data.get(k), setItem:(k:string,v:string)=>data.set(k,v), removeItem:(k:string)=>data.delete(k),
}});
const now=Date.now(), pilot='1-2', home='2-4';
const rig={id:'5-7',type:typeOf(15),typeId:15,locationType:'planet',locationId:home,built:true} as OwnedStruct;
const step={kind:2,playerId:pilot,planetId:home,structId:rig.id,required:6,progress:5,attempt:'11',solvedToday:true,activationBlocker:''};
const p={account:2,address:'nova',playerId:pilot,planetId:home,readHeight:13,
  planet:{Planet:{owner:pilot,id:home}},structs:new Map([[rig.id,rig]]),steps:new Map([[rig.id,step]]),
  day:{day:'7',deadline:String(Math.floor(now/1000)+3600)}} as unknown as PlayerState;
const report=(extra:Partial<PlayerState>={})=>rememberedRig({...p,...extra},now);
assert.equal(report(),undefined);
assert.equal(rememberRig(p,rig,now),true);
assert.deepEqual(report(),{name:'Greybox',id:rig.id,hint:'Credited today · 5/6'});
for (const extra of [{account:-1},{account:1},{address:'second account'},{playerId:'1-3'},{planetId:'2-17'},
  {readHeight:12},{structs:new Map()},{structs:new Map([[rig.id,{...rig,typeId:14,type:typeOf(14)}]])},
  {structs:new Map([[rig.id,{...rig,id:'5-8'}]])},{structs:new Map([[rig.id,{...rig,destroyed:true}]])}]) {
  assert.equal(report(extra),undefined);
}
p.planet!.Planet.owner='1-4';
assert.equal(report(),undefined);
p.planet!.Planet.owner=pilot;
assert.equal(report({retainedSteps:new Set([rig.id])})?.hint,'Shift unconfirmed');
assert.equal(report({steps:new Map()})?.hint,'Shift unconfirmed');
assert.equal(rememberedRig(p,now+4000000)?.hint,'Shift unconfirmed');
step.playerId='1-7';
assert.equal(report()?.hint,'Shift unconfirmed');
assert.equal(rememberRig(p,rig,now),false);
step.playerId=pilot;
step.activationBlocker='bound_elsewhere';
assert.equal(report()?.hint,'Shift unconfirmed');
assert.equal(rememberRig(p,rig,now),false);
step.activationBlocker='';
step.progress=0;
assert.equal(report()?.hint,'Credited today');
step.progress=5;
step.solvedToday=false;
p.day!.day='8';
assert.equal(rememberRig(p,rig,now),false);
assert.equal(report()?.hint,'Next shift · 5/6');
step.attempt='12';
assert.equal(report()?.hint,'New attempt · 5/6');
step.progress=0;
assert.equal(report()?.hint,'Run reset · 0/6');
assert.equal(rememberRig(p,rig,now,true),true);
assert.equal(report(),undefined);
console.log('Remembered rig checked across owner, session, colony, machine, credited, changed, stale and reset readings.');
