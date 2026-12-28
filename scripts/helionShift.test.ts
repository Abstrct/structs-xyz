import assert from 'node:assert/strict';
import type { OwnedStruct, PlayerState } from '../src/game/empire';
import { rememberShift, savedShift, forgetShift, resumeShift } from '../src/game/helionShift';
import { rememberContacts, remembered, earlierContact, replayPath } from '../src/game/helionMemory';
import type { VoyageSignal } from '../src/game/voyageNetwork';

const pilot='1-51', key='5-19', world='2-11', other='1-3';
const rig={id:key,typeId:15,locationId:world} as OwnedStruct;
const p={account:0,address:'alice',playerId:pilot,planetId:world,planet:{Planet:{id:world,owner:pilot}},
  readHeight:8,structs:new Map([[key,rig]]),steps:new Map([[key,{attempt:'A'}]]),day:{day:'2',deadline:'3'}} as unknown as PlayerState;
const store=new Map<string,string>();
const storage={getItem:(k:string)=>store.get(k),setItem:(k:string,v:string)=>store.set(k,v),removeItem:(k:string)=>store.delete(k)};
Object.defineProperties(globalThis,{localStorage:{value:storage},sessionStorage:{value:storage}});
const shift=rememberShift(p,rig,[.2,.1,.3])!;
assert.deepEqual(savedShift(),shift);
assert.deepEqual(resumeShift(p,shift),{unit:rig,changed:false});
for (const change of [{address:'bob'},{account:1},{account:-1},{planetId:'2-42'},{playerId:other},{readHeight:7},{structs:new Map()}])
  assert.equal(resumeShift({...p,...change},shift),undefined);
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
