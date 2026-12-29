import assert from 'node:assert/strict';
import type { OwnedStruct, PlayerState } from '../src/game/empire';
import { rememberShift, savedShift, forgetShift, resumeShift } from '../src/game/helionShift';
import { rememberContacts, remembered, earlierContact, replayPath } from '../src/game/helionMemory';
import type { VoyageSignal } from '../src/game/voyageNetwork';

const pilot='1-51', key='5-19', world='2-11', other='1-3';
const rig={id:key,typeId:15,locationId:world} as OwnedStruct;
const p={account:0,address:'alice',playerId:pilot,planetId:world,
  planet:{Planet:{id:world,owner:pilot,land:[key],landSlots:'1',water:[''],air:[''],space:['']}},
  readHeight:8,structs:new Map([[key,rig]]),steps:new Map([[key,{attempt:'A'}]]),day:{day:'2',deadline:'3'}} as unknown as PlayerState;
const store=new Map<string,string>();
const storage={getItem:(k:string)=>store.get(k),setItem:(k:string,v:string)=>store.set(k,v),removeItem:(k:string)=>store.delete(k)};
Object.defineProperties(globalThis,{localStorage:{value:storage},sessionStorage:{value:storage}});
const shift=rememberShift(p,rig,[.2,.1,.3])!;
assert.deepEqual(savedShift(),shift);
assert.deepEqual(resumeShift(p,shift),{unit:rig,changed:false});
for (const change of [{address:'bob'},{account:1},{account:-1},{planetId:'2-42'},{playerId:other}])
  assert.equal(resumeShift({...p,...change},shift),undefined);
const partial={...p,structs:new Map()};
for (const change of [{planet:null},{readHeight:7},partial])
  assert.equal(resumeShift({...p,...change},shift),null,'wait for a complete reading');
assert.equal(resumeShift({...partial,planet:null,address:'bob'},shift),undefined,'never defer a different account');
const pads=p.planet!.Planet;
pads.land=[];
assert.equal(resumeShift(partial,shift),null,'the row is shorter than its declared capacity');
pads.land=[''];
assert.equal(resumeShift(partial,shift),undefined,'confirmed empty');
pads.land=['5-20'];
assert.equal(resumeShift(partial,shift),undefined,'a replacement cannot inherit the bookmark');
pads.water=[key];
assert.equal(resumeShift(partial,shift),null,'a moved rig can still have an unread record');
assert.deepEqual(resumeShift(p,savedShift()),{unit:rig,changed:false});
assert.equal(resumeShift(p,{...shift,at:Date.now()-86400001}),undefined);
assert.ok(resumeShift(p,{...shift,attempt:'B'})?.changed);
assert.ok(resumeShift(p,{...shift,day:'3'})?.changed);
rig.destroyed=true;
assert.equal(resumeShift(p,shift),undefined);
rig.destroyed=false;
rig.typeId=14;
assert.equal(resumeShift(p,shift),undefined);
forgetShift();
assert.equal(savedShift(),undefined);

const hash='A'.repeat(64);
const first={id:'shot:'+hash+':1',title:'Strike recorded',line:'Miss.',at:Date.now()-1234,source:'Encounter',
  name:'Lee',playerId:other,path:'/command/no'} as VoyageSignal;
const second={...first,id:'theft:'+hash+':2',at:Date.now()};
const rows=rememberContacts(pilot,[first,first,second,{...second,id:'oops'},{...first,source:'Observation',id:'shot:'+hash+':2'}]);
assert.equal(rows.length,2);
assert.equal(earlierContact(pilot,other,[second.id])?.id,first.id);
assert.equal(earlierContact(pilot,'1-7',[]),undefined);
assert.equal(replayPath(rows[0]),undefined);
assert.equal(replayPath(rows[1]),'/combat/'+hash+'/event/1');
assert.equal(remembered(other).length,0);
assert.equal(remembered(pilot).length,2);
assert.equal('path' in remembered(pilot)[1],false);
console.log('ok   Safe return, changed production attempts and attributed encounters');

const {encountersWith,pilotNote,savePilotNote}=await import('../src/game/helionMemory');
assert.deepEqual(encountersWith(pilot,other,[first,first]).map(c=>c.id),[second.id,first.id]);
assert.equal(encountersWith(other,pilot).length,0);
assert.equal(savePilotNote(pilot,other,'Try a guard in Air.'),true);
assert.equal(pilotNote(pilot,other),'Try a guard in Air.');
assert.equal(pilotNote(other,pilot),'');
assert.equal(savePilotNote(pilot,other,'x'.repeat(181)),false);
assert.equal(savePilotNote(pilot,pilot,'This is me.'),false);
assert.equal(savePilotNote(pilot,other,'  '),true);
assert.equal(pilotNote(pilot,other),'');
assert.equal(remembered(pilot).length,2);

// A quota failure leaves the previous disk value readable. Keep the
// new receipt in this tab, and save both when writes are restored.
const write=storage.setItem;
storage.setItem=()=>{throw Error('Quota exceeded');};
const third={...second,id:'theft:'+hash+':3',at:second.at+1};
rememberContacts(pilot,[third]);
assert.equal(remembered(pilot)[0].id,third.id);
assert.equal(remembered(other).length,0);
storage.setItem=write;
rememberContacts(pilot,[third]);
assert.equal(remembered(pilot).length,3);
assert.equal(encountersWith(pilot,other).filter(c=>c.id===third.id).length,1);

// The two starts are alternatives on the current grid. An account, queue
// or daily change must remove the comparison without sending either order.
const {rigChoice,shiftWatts}=await import('../src/game/rigChoice');
const {empire}=await import('../src/game/empire');
const {live}=await import('../src/chain/live');
const {txq}=await import('../src/wallet/queue');
const {wallet}=await import('../src/wallet/wallet');
const {typeOf}=await import('../src/data/catalogue');
const now=Date.now();
const units=[14,15].map((typeId,slot)=>({
  id:'5-'+typeId,typeId,type:typeOf(typeId),built:true,online:false,materialized:true,health:3,
  locationId:world,locationType:'planet',ambit:'land',slot,
}));
const home={id:world,owner:pilot,status:'active',land:units.map(s=>s.id),locationListCount:'0'};
const day={day:'7',height:'10',deadline:String(Math.floor(now/1000)+600),rules:{mineSteps:3,refineSteps:6}};
const steps=units.map(({id},i)=>({
  structId:id,playerId:pilot,planetId:world,kind:i+1,attempt:'4',progress:i?5:2,required:i?6:3,nextStep:i?6:3,
  hasOre:true,solvedToday:false,online:false,underRaid:false,job:null,activationBlocker:'',submissionBlocker:'inactive',
}));
const colony={account:0,address:'alice',playerId:pilot,planetId:world,online:true,ore:1,readAt:now,readHeight:10,
  day,planet:{Planet:home,gridAttributes:{ore:'1'}},structs:new Map(units.map(s=>[s.id,s])),
  steps:new Map(steps.map(s=>[s.structId,s])),capacity:1_000_000n,connectionCapacity:450_000n,load:75_000n,structsLoad:725_000n,
} as unknown as PlayerState;
Object.defineProperty(wallet,'active',{value:{index:0,playerId:pilot,address:'alice'}});
empire.players.set(pilot,colony);
live.state='live';live.lastBlockAt=now;live.height=10;
const choice=()=>rigChoice(colony,units[1].id);
const next=choice()!;
assert.equal(next.first.name,'Greybox');
assert.equal(next.first.remaining,'1 step to Alpha');
assert.equal(next.other.remaining,'1 step to ore');
assert.deepEqual([next.headroom,next.first.left,next.other.left,next.short],[650_000n,150_000n,150_000n,350_000n]);
assert.match(next.reset,/Reset in (9|10) min/);
assert.equal(rigChoice(colony,'5-3'),undefined);
assert.equal(rigChoice({...colony}),undefined,'A previous reading cannot represent the commander');
steps[0].progress=0;steps[0].nextStep=1;
assert.equal(choice()?.other.remaining,'3 steps to ore');
colony.connectionCapacity=799_999n;
assert.equal(shiftWatts(choice()!.short),'0.001 W');
colony.connectionCapacity=450_000n;
function hide<T extends object>(object:T,patch:Partial<T>) {
  const previous={...object};
  Object.assign(object,patch);
  assert.equal(choice(),undefined,'Hide comparison for '+Object.keys(patch).join(', '));
  Object.assign(object,previous);
}
for (const patch of [{connectionCapacity:800_000n},{connectionCapacity:299_999n},{account:-1},{ore:0},{readAt:now-61_000},
  {online:false},{load:-1n}]) hide(colony,patch);
hide(home,{locationListCount:'1'});
hide(home,{land:['',units[1].id]});
hide(colony.planet!.gridAttributes!,{ore:'0'});
hide(day.rules,{refineSteps:5});
hide(day,{deadline:String(Math.floor(now/1000))});
for (const step of steps) for (const patch of [{underRaid:true},{online:true},{hasOre:false},
  {attempt:''},{solvedToday:true},{playerId:other},{nextStep:0}]) hide(step,patch);
colony.retainedSteps=new Set([units[1].id]);
assert.equal(choice(),undefined);
colony.retainedSteps.clear();
assert.ok(choice());
assert.equal(txq.jobs.length,0);
txq.jobs.push({playerId:pilot,status:'queued',msgs:[]} as unknown as typeof txq.jobs[number]);
assert.equal(choice(),undefined,'A pending load change can spend the apparent headroom');
console.log('ok   Two ready rigs, exact headroom, stale reports and daily changes');
