/** A shift comparison reads a public station once and handles private reports
 * locally. No account selection, network access or order queue is needed. */
import assert from 'node:assert/strict';
import { readStation, sharedShift } from '../src/game/replicantWait';

const id='4-41';
const grid={capacity:'500000',load:'150000',connectionCount:'3',connectionCapacity:'100000',connectionCapacityMaximum:'0'};
const source={id,owner:'0-5'};
let meter:object=grid,station:object=source,reads=0;
globalThis.fetch=async (input,init)=>{
  assert.equal(new URL(String(input)).pathname,'/structs/substation/'+id);
  assert.equal(init?.method ?? 'GET','GET');
  reads++;
  return Response.json({Substation:station,gridAttributes:meter});
};

type Report=Parameters<typeof sharedShift>[0];
function report(index:number,short:bigint,gate='') {
  const playerId='1-'+index;
  return {a:{index,playerId},gate,rig:{short,name:'Lasersword',wait:''},
    p:{playerId,substationId:id,connectionCapacity:100000n,day:{day:'8',deadline:'5000'}}} as Report;
}
const a=report(1,150000n),b=report(2,75000n,'Paused'),c=report(3,250000n);
assert.equal(await readStation('4-0'),undefined);
assert.equal(sharedShift(a,[a]),undefined);
assert.deepEqual(sharedShift(a,[a,b]),{id});
assert.equal(reads,0);
const s=await readStation(id);
assert.ok(s);
const group=[a,b,c];
const plan=sharedShift(a,group,s)?.plan;
assert.ok(plan);
assert.equal(plan.needed,500000n);
assert.equal(plan.flow.share,250000n);
assert.equal(plan.flow.next,187500n);
assert.deepEqual(plan.rows.map(x=>[x.a.index,x.gate,x.short,x.after]),[
  [1,'',0n,62500n],[2,'Paused',-75000n,-12500n],[3,'',100000n,162500n],
]);
assert.equal(sharedShift(b,group,s)?.plan?.needed,250000n);
assert.equal(sharedShift(c,group,s)?.plan?.needed,833334n);
assert.equal(sharedShift(a,group,{...s,max:175000n})?.capped,true);
assert.equal(sharedShift(a,group,{...s,at:Date.now()-46000})?.plan,undefined);
assert.equal(sharedShift(a,group,{...s,at:Date.now()+46000})?.plan,undefined);
assert.equal(sharedShift(a,group,{...s,id:'4-42'})?.plan,undefined);
assert.equal(sharedShift(a,group,{...s,connections:2n})?.plan,undefined);
assert.equal(sharedShift(a,[a,{...b,rig:undefined}],s),undefined);
b.p!.connectionCapacity=1n;
assert.equal(sharedShift(a,group,s)?.plan,undefined);
b.p!.substationId='4-42';
assert.equal(sharedShift(a,[b],s),undefined);
assert.equal(sharedShift(a,group,s)?.plan?.rows.length,2);
assert.equal(reads,1);
for (const change of [{connectionCount:'4'},{load:'-'},{connectionCapacityMaximum:null},
  {capacity:'18446744073709551616'},{connectionCapacityMaximum:'18446744073709551615'},{connectionCapacity:'100001'}]) {
  meter={...grid,...change};
  assert.equal(await readStation(id),undefined);
}
meter=grid;
for (const change of [{id:'4-42'},{deletion_pending:true},{owner:''}]) {
  station={...source,...change};
  assert.equal(await readStation(id),undefined);
}
console.log('Shared helper forecasts account for station losses, limits, other connections and paused pilots.');
