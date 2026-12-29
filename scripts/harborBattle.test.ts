import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { TxResponse } from '../src/chain/combat';
import type { RawPlayer, StructFull } from '../src/chain/lcd';
import { txEvents, type LiveTx } from '../src/chain/live';
import type { Arena } from '../src/game/bridgeFight';
import type { OwnedStruct, PlayerState } from '../src/game/empire';
import { beatCaption, harborBeats, raidBeats, lastStand } from '../src/game/harborBattle';
import { RaidWatch } from '../src/game/raidWatch';

// Real receipt. A cruiser fires at a bomber. A one-HP interceptor takes
// the hit, two defenders counter and the untouched bomber fires back.
const raw=JSON.parse(readFileSync(new URL('./fixtures/attack-tx.json',import.meta.url),'utf8')) as TxResponse;
const tx:LiveTx={...txEvents(raw),height:Number(raw.height),time:Date.parse(raw.timestamp),hash:raw.txhash};
const planetId='2-80';
const player=(playerId='1-61',fleetId='9-61',visitor='9-2136')=>({
  playerId,planetId,fleetId,structs:new Map(),
  fleet:{id:fleetId,owner:playerId,status:'onStation',locationType:'planet',locationId:planetId},
  planet:{Planet:{id:planetId,owner:playerId,status:'active',locationListStart:visitor}},
} as PlayerState);
const p=player(), copy=structuredClone(tx), beats=harborBeats(p,tx);
assert.deepEqual(beats.map(b=>[b.kind,b.from.id,b.guard?.id ?? b.to.id,b.damage,b.weapon]),[
  ['counter','5-259784','5-292354',1,'guided'],
  ['counter','5-262384','5-292354',0,'unguided'],
  ['shot','5-292354','5-362049',1,'unguided'],
  ['counter','5-306105','5-292354',1,'guided'],
]);
assert.equal(beats[2].to.id,'5-306105');
assert.equal(beats[2].to.destroyed,undefined);
assert.equal(beats[2].guard?.destroyed,true);
assert.equal(beats[2].guard?.after,0);
assert.equal(beats[2].from.side,'visitor');
assert.deepEqual([beats[2].from.ambit,beats[2].to.ambit,beats[2].guard?.ambit],['water','air','air']);
assert.deepEqual(beats.filter(b=>b.kind==='counter').map(b=>b.from.ambit),['water','land','air']);
assert.equal(beats[2].mount,'AA-Cannons');
assert.equal(beats[3].mount,'Plasma Bomb');
assert.deepEqual(beats.filter(b=>b.kind==='counter').map(b=>[b.to.before,b.to.after]),[[3,2],[2,2],[2,1]]);
{
  const shot=beats[2];
  const names=new Map([[shot.from.id,'Cruiser'],[shot.to.id,'Bomber'],[shot.guard!.id,'Escort']]);
  const caption=(landed:boolean)=>beatCaption(shot,landed,s=>names.get(s.id)!).replaceAll('\u00a0',' ');
  assert.equal(caption(false),'Cruiser → Bomber','keep the intended target in view until impact');
  assert.equal(caption(true),'Escort took the hit for Bomber · 1 → 0 HP · Destroyed');
  assert.match(beatCaption(beats[1],true,()=> 'Ship'),/No damage/);
}
assert.deepEqual(harborBeats(p,tx),beats);
assert.deepEqual(tx,copy);
assert.equal(harborBeats(player('1-2136','9-2136','9-61'),tx)[2].from.side,'home');
assert.deepEqual(harborBeats(player('1-7'),tx),[]);
assert.deepEqual(harborBeats(player('1-61','9-61','9-10'),tx),[],'wrong queue');
assert.deepEqual(harborBeats(p,{...tx,...txEvents({...raw,code:4})}),[],'failed transaction');
for (const change of [{hash:'bad'},{height:0},{events:[{type:'MsgStructAttack',data:tx.events[0].data}]}])
  assert.deepEqual(harborBeats(p,{...tx,...change}),[]);

const rig={id:'5-14',locationId:planetId,typeId:14,ambit:'land'};
p.structs.set(rig.id,rig as OwnedStruct);
const shot={targetPlayerId:p.playerId,targetStructId:rig.id,targetHealthBefore:'6',targetHealthAfter:'4',damage:'2'};
const attack={attackerPlayerId:'1-2136',attackerStructId:'5-90',attackerStructTypeId:'1',
  attackerStructLocationId:'9-2136',attackerHealthBefore:6,activeWeaponry:'guidedWeaponry'};
const packet=(...events:unknown[])=>({...tx,hash:tx.hash.toLowerCase(),
  events:events.map(data=>({type:'EventAttack',data}))});
function read(s:object,a:object={}) {
  return harborBeats(p,packet(null,{eventAttackDetail:{...attack,eventAttackShotDetail:[s],...a}}));
}
{
  const returned=player(p.playerId,p.fleetId,'');
  returned.fleet!.commandStruct='';
  const old={planet:planetId,fleet:p.fleetId,command:'5-1',front:'9-2136',home:true};
  const packetFor=(changes:object={})=>packet({...attack,eventAttackShotDetail:[{...shot,
    targetStructId:old.command,targetStructTypeId:'1',targetStructLocationId:p.fleetId,targetHealthBefore:'2',
    targetHealthAfter:'0',targetDestroyed:true,...changes}]});
  assert.equal(lastStand(returned,packetFor(),old)?.beats[0].to.id,old.command);
  assert.equal(returned.planet!.Planet.locationListStart,'','a replay never restores a live visitor');
  for (const change of [{front:''},{front:'9-9'},{home:false},{planet:'2-2'},{fleet:'9-9'},{command:'5-9'}])
    assert.equal(lastStand(returned,packetFor(),{...old,...change}),undefined);
  assert.equal(lastStand(returned,packetFor({targetDestroyed:false}),old),undefined);
  returned.fleet!.commandStruct='5-10';
  assert.equal(lastStand(returned,packetFor(),old),undefined);
}
assert.equal(read(shot)[0].to.location,planetId);
assert.equal(read(shot)[0].to.ambit,undefined,'old reports cannot borrow a layer from a live pad');
assert.equal(read({...shot,targetStructOperatingAmbit:'water'})[0].to.ambit,'water');
assert.equal(read({...shot,targetStructOperatingAmbit:'air'})[0].to.ambit,undefined,'impossible historical layer');
assert.equal(read(shot,{attackerStructOperatingAmbit:'water'})[0].from.ambit,'water');
assert.equal(read(shot)[0].id,tx.hash+':1:0');
assert.equal(read(shot)[0].weapon,'guided');
assert.equal(read(shot)[0].mount,undefined);
assert.equal(read(shot,{weaponSystem:'primaryWeapon'})[0].mount,'Chimera Missile');
assert.equal(read(shot,{weaponSystem:'primaryWeapon',weaponControl:'unguided'})[0].mount,undefined);
assert.deepEqual(read({...shot,blocked:true}),[],'never redirect an unknown block onto the ward');
for (const change of [{targetPlayerId:'1-7'},{targetStructId:'5-01'},{targetStructLocationId:'2-7'},
  {targetStructTypeId:'1'},{blocked:'false'},{evaded:'true'}]) assert.deepEqual(read({...shot,...change}),[]);
for (const change of [{attackerStructTypeId:'501'},{attackerStructLocationId:p.fleetId},
  {attackerStructId:'5-14'},{attackerPlayerId:p.playerId},{attackerStructLocationType:'planet'}])
  assert.deepEqual(read(shot,change),[]);
const burst={...shot,damage:'0',damageDealt:'1',targetHealthAfter:6};
const rows=read(shot,{eventAttackShotDetail:[burst,burst,shot]});
assert.deepEqual(rows.map(b=>[b.kind,b.damage,b.projectiles]),[['shot',2,3]]);
const counter={counterByStructId:'5-4',counterByStructTypeId:'4',counterByStructLocationId:p.fleetId,
  counterDamage:'6',counterDestroyedAttacker:true};
const stop=read({...shot,eventAttackDefenderCounterDetail:[counter]});
assert.deepEqual(stop.map(b=>[b.kind,b.to.destroyed,b.damage]),[['counter',true,6]],
  'a lethal counter stops the attack');
// A battleship's jamming succeeded before the flagship killed its attacker.
// The chain emits both outcomes on the same row, with no direct damage.
const dodge=read({targetPlayerId:p.playerId,targetStructId:'5-6',targetStructTypeId:'2',
  targetStructLocationId:p.fleetId,targetHealthBefore:'3',targetHealthAfter:'3',evaded:true,
  eventAttackDefenderCounterDetail:[{...counter,counterByStructTypeId:'1',counterDamage:'2'}]},
  {attackerHealthBefore:'1',attackerHealthAfter:'0'});
assert.deepEqual(dodge.map(b=>[b.kind,b.miss,b.damage,b.from.before]),[
  ['shot','evade',0,1],['counter',undefined,1,undefined],
]);
assert.equal(dodge[1].to.destroyed,true);
const screened=read({...shot,targetStructId:'5-1',targetStructTypeId:'1',targetStructLocationId:p.fleetId,
  targetHealthAfter:'6',blocked:true,blockedByStructId:'5-4',blockedByStructTypeId:'4',
  blockedByStructLocationId:p.fleetId,blockerHealthBefore:'2',blockerHealthAfter:'0',blockerDestroyed:true,
  postDestructionDamageToAttacker:true,postDestructionDamage:'1',targetCountered:true,targetCounteredDamage:'1'});
assert.deepEqual(screened.map(b=>[b.kind,b.from.id,(b.guard || b.to).id]),[
  ['shot','5-90','5-4'],['blast','5-4','5-90'],['counter','5-1','5-90'],
],'the destroyed guard is the blast source while the ward survives');
const miss={...shot,damage:'0',targetHealthAfter:'6'};
assert.equal(read({...miss,evaded:true})[0].miss,'evade');
const defense=read({...miss,evadedByPlanetaryDefenses:true},{
  planetaryDefenseCannonDamageToAttacker:true,planetaryDefenseCannonDamage:'1',
  attackerHealthBefore:undefined,attackerHealthAfter:'5',
});
assert.equal(defense[0].miss,'planet');
assert.equal(defense[0].damage,0);
assert.equal(defense[1].from.id,planetId,'the report does not identify a particular cannon');
assert.equal(defense[1].from.typeId,0);
assert.equal(defense[1].to.after,5);
const blast=read({...shot,targetDestroyed:true,targetHealthBefore:'2',targetHealthAfter:'0',
  postDestructionDamageToAttacker:true,postDestructionDamage:1},{
  recoilDamageToAttacker:true,recoilDamage:2,
  planetaryDefenseCannonDamageToAttacker:true,planetaryDefenseCannonDamage:3,planetaryDefenseCannonDamageDestroyedAttacker:true,
});
assert.deepEqual(blast.map(b=>[b.kind,b.to.after]),[['shot',0],['blast',5],['recoil',3],['cannon',0]]);
assert.equal(blast[2].from.id,blast[2].to.id);
assert.equal(blast[3].to.destroyed,true);
const a={...attack,eventAttackShotDetail:[shot]};
assert.deepEqual(harborBeats(p,packet(a,a)).map(b=>b.id),[tx.hash+':0:0',tx.hash+':1:0']);
p.fleet!.locationId='2-51';
p.fleet!.status='away';
assert.deepEqual(harborBeats(p,tx),[],'the fleet is raiding elsewhere');
p.planet!.Planet.locationListStart='';
assert.equal(read(shot)[0].damage,2,'the receipt can name home explicitly even before the visitor list refreshes');
assert.deepEqual(harborBeats(p,packet({...a,attackerPlayerId:'1-61'})),[]);
assert.deepEqual(harborBeats({...p,planetId:'2-400'},packet(a)),[]);
console.log('Harbor battle passed real interception, return fire, bursts, losses, planet defense and orbit isolation.');

// Watch the very same interception from the cruiser's deck. The enemy
// orbit, including the guard that was lost, was scanned before the shot.
const raider=player('1-2136','9-2136');
const orbit='2-51', defender='1-61', stationed='9-61';
const fleet={...raider.fleet!,locationId:orbit,status:'away'};
raider.fleet=fleet;
const arena={
  planet:{id:orbit,owner:defender,status:'active',locationListStart:fleet.id},
  fleets:[fleet,{...fleet,id:stationed,owner:defender,status:'onStation'}],
  pilots:new Map([
    [fleet.owner,{id:fleet.owner,fleetId:fleet.id,planetId:raider.planetId} as RawPlayer],
    [defender,{id:defender,fleetId:stationed,planetId:orbit} as RawPlayer],
  ]),
  structs:new Map<string,StructFull>(),issue:'',attributes:{},lastActions:new Map(),readAt:Date.now(),
} as Arena;
function place(id:string,type:string,locationId:string,operatingAmbit:string,slot:string) {
  arena.structs.set(id,{Struct:{id,type,locationId,operatingAmbit,slot,index:id.slice(2),creator:'',
    owner:locationId===fleet.id?fleet.owner:defender,locationType:locationId===orbit?'planet':'fleet'}});
}
place('5-292354','11',fleet.id,'water','2');
place('5-306105','6',stationed,'air','3');
place('5-362049','7',stationed,'air','0');
place('5-259784','11',stationed,'water','3');
place('5-262384','8',stationed,'land','2');
place('5-14','14',orbit,'land','0');
const away=raidBeats(arena,raider,tx);
assert.deepEqual(away.map(b=>[b.kind,b.from.side,b.to.side,b.damage,b.to.after]),[
  ['counter','visitor','home',1,2],['counter','visitor','home',0,2],
  ['shot','home','visitor',1,undefined],['counter','visitor','home',1,1],
]);
assert.equal(away[2].guard?.side,'visitor');
assert.equal(away[2].guard?.destroyed,true);
assert.equal(away[2].guard?.after,0);
assert.equal(away[2].mount,beats[2].mount);
assert.deepEqual(tx,copy);
assert.deepEqual(harborBeats(raider,tx),[]);
const aim={targetStructId:'5-14',targetHealthBefore:'3',targetHealthAfter:'1',damage:'2'};
const raid={attackerStructId:'5-292354',attackerHealthBefore:'3',eventAttackShotDetail:[aim],
  recoilDamageToAttacker:true,recoilDamage:'1',planetaryDefenseCannonDamageToAttacker:true,
  planetaryDefenseCannonDamage:'3',planetaryDefenseCannonDamageDestroyedAttacker:true};
const raidDamage=raidBeats(arena,raider,packet(raid));
assert.deepEqual(raidDamage.map(b=>[b.kind,b.from.id,b.from.side,b.to.after,b.damage]),[
  ['shot','5-292354','home',1,2],['recoil','5-292354','home',2,1],['cannon',orbit,'visitor',0,2],
],'omitted identity fields come from the arena, damage only from the receipt');
assert.equal(raidDamage[2].to.destroyed,true);
const incoming={attackerStructId:'5-259784',attackerPlayerId:defender,
  eventAttackShotDetail:[{...aim,targetPlayerId:fleet.owner,targetStructId:'5-292354'}]};
const homeAttack={...incoming,eventAttackShotDetail:[{...shot,targetPlayerId:fleet.owner,targetStructLocationId:planetId}]};
const mixed=raidBeats(arena,raider,packet(homeAttack,incoming));
assert.deepEqual(mixed.map(b=>[b.id,b.from.side,b.to.side]),[[tx.hash+':1:0','visitor','home']]);
assert.deepEqual(raidBeats(arena,raider,packet({...incoming,eventAttackShotDetail:[aim]})),[],'third party exchange');
for (const change of [{attackerPlayerId:'1-42'},{attackerStructTypeId:'4'},{attackerStructLocationId:stationed},
  {attackerStructSlot:'0'},{attackerStructOperatingAmbit:'air'},{attackerStructLocationType:'planet'}])
  assert.deepEqual(raidBeats(arena,raider,packet({...raid,...change})),[]);
for (const change of [{targetStructId:'5-99'},{targetPlayerId:'1-42'},{targetStructLocationId:planetId},
  {blocked:true,blockedByStructId:'5-99'},{blocked:true,blockedByStructId:'5-362049',blockedByStructLocationId:fleet.id},
  {eventAttackDefenderCounterDetail:[{...counter,counterByStructId:'5-259784',counterByStructTypeId:'3'}]}])
  assert.deepEqual(raidBeats(arena,raider,packet({...raid,eventAttackShotDetail:[{...aim,...change}]})),[]);
for (const change of [{issue:'partial'},{fleets:arena.fleets.slice(1)},{pilots:new Map()},
  {planet:{...arena.planet,id:planetId}},{planet:{...arena.planet,status:'complete'}}])
  assert.deepEqual(raidBeats({...arena,...change},raider,tx),[]);
for (const change of [{status:'onStation'},{locationId:planetId},{owner:defender}])
  assert.deepEqual(raidBeats(arena,{...raider,fleet:{...fleet,...change}},tx),[]);
console.log('Raid battle passed interception, pilot perspective, planetary fire and simultaneous orbit isolation.');

// Leaving the orbit screen releases every target. The same visit still
// knows which ships actually took damage when the pilot was at home.
const visitor={...raider,readHeight:tx.height,account:0,address:'captain'};
{
  const watch=new RaidWatch(visitor), f=structuredClone(arena);
  const id='5-14';
  f.structs.set(id,{Struct:{id,locationId:orbit,owner:defender},structAttributes:{status:'3',isOnline:false}} as StructFull);
  assert.equal(watch.scan(f),true);
  const update=(n:number,delta:number,attributeId:string,...values:string[]):LiveTx=>({
    ...tx,height:tx.height+delta,hash:n.toString(16).padStart(64,'0'),
    events:values.map(value=>({type:'EventStructAttribute',data:{structAttributeRecord:{attributeId,value}}})),
  });
  const key='1-'+id;
  assert.equal(watch.receive(visitor,update(1,1,'1-5-99','7')),undefined,'another rig');
  assert.equal(watch.receive(visitor,update(2,1,'2-'+id,'7')),undefined,'a different attribute');
  assert.equal(watch.receive(visitor,update(3,1,key,'7','3')),undefined,'only the final state matters');
  assert.equal(watch.receive(visitor,update(4,1,key,'7 watts')),undefined);
  const start=update(5,3,key,'7');
  assert.deepEqual(watch.receive(visitor,start),[],'rig started with no change to station share');
  assert.equal(watch.receive(visitor,start),undefined,'same report');
  assert.equal(watch.receive(visitor,update(6,2,key,'3')),undefined,'older stop');
  assert.equal(watch.scan(f),false,'stale reading cannot rearm weapons');
  const started=structuredClone(f);
  Object.assign(started.structs.get(id)!.structAttributes!,{isOnline:true,status:'7'});
  assert.equal(watch.scan(started),true);
  assert.equal(watch.grid.pending,false);
  assert.deepEqual(watch.receive(visitor,update(7,4,key,'3')),[]);
  assert.deepEqual(watch.receive(visitor,update(8,4,key,'7')),[],'another change in the same block');
  assert.equal(watch.scan(f),false);
  assert.equal(watch.scan({...f,readAt:Date.now()+10000}),true,'an entirely new scan can settle a gap');
}
{
  const orbit=new RaidWatch(visitor);
  const f=structuredClone(arena);
  const wing='1-717', other='1-718';
  f.pilots.get(defender)!.substationId='4-44';
  for (const id of [wing,other]) f.pilots.set(id,{id,substationId:id===wing?'4-44':'4-45'} as RawPlayer);
  f.needs=new Map([[defender,50n],[wing,80n],[other,100n]]);
  f.power=new Map([[defender,true],[wing,true],[other,true]]);
  assert.equal(orbit.scan(f),true);
  const pulse=(n:number,delta:number,id:string,...values:string[]):LiveTx=>({
    ...tx,height:tx.height+delta,hash:n.toString(16).padStart(64,'0'),
    events:values.map(value=>({type:'EventGrid',data:{gridRecord:{attributeId:'6-'+id,value}}})),
  });
  assert.equal(orbit.receive(visitor,pulse(1,-1,'4-44','0')),undefined,'earlier deployment');
  assert.equal(orbit.receive(visitor,{...pulse(2,1,'4-44','0'),hash:'bad'}),undefined);
  assert.equal(orbit.receive(visitor,pulse(3,1,'4-46','0')),undefined,'unrelated station');
  assert.equal(orbit.receive(visitor,pulse(4,1,'4-44','0','80')),undefined,'settled share still covers both');
  assert.equal(orbit.grid.pending,false);
  assert.deepEqual(orbit.receive(visitor,pulse(5,2,'4-44','79')),[],'only the escort lost power');
  assert.equal(orbit.grid.pending,true);
  assert.equal(orbit.scan(f),false,'the first scan still claims full power');
  assert.equal(orbit.receive(visitor,pulse(6,3,'4-44','78')),undefined,'another low share must not restart the scan');
  assert.equal(orbit.receive(visitor,pulse(7,2,'4-44','80')),undefined,'older power reading');
  assert.deepEqual(orbit.receive(visitor,pulse(8,3,'4-45','0')),[],'independent outage in the same block');
  const dark=structuredClone(f);
  dark.power!.set(wing,false);
  assert.equal(orbit.scan(dark),false,'second station still stale');
  dark.power!.set(other,false);
  assert.equal(orbit.scan(dark),true);
  assert.equal(orbit.grid.pending,false);
  assert.deepEqual(orbit.receive(visitor,pulse(9,4,'4-44','80')),[]);
  assert.deepEqual(orbit.receive(visitor,pulse(10,4,'4-44','0')),[],'second outage before the grid recovered onscreen');
  assert.equal(orbit.scan(dark),false,'new share also cuts flagship power');
  assert.equal(orbit.receive(visitor,pulse(11,5,'4-44','18446744073709551616')),undefined);
  dark.power!.set(defender,false);
  assert.equal(orbit.scan(dark),true);
  assert.deepEqual(orbit.receive(visitor,pulse(12,6,'4-44','80')),[]);
  assert.equal(orbit.scan({...dark,readAt:Date.now()+10000}),true,'a fresh reading eventually supersedes an event across a gap');
}
const visit=new RaidWatch(visitor);
for (const change of [{account:-1},{address:'new owner'},{playerId:defender},{planetId:'2-600'},
  {fleetId:'9-10'},{fleet:{...fleet,status:'onStation'}},{fleet:{...fleet,locationId:'2-122'}}]) {
  assert.equal(visit.here({...visitor,...change}),false);
  assert.equal(visit.receive({...visitor,...change},tx),undefined);
}
assert.equal(visit.receive(visitor,tx),undefined,'no trusted formation');
visit.scan(arena);
assert.equal(visit.receive(visitor,{...tx,height:tx.height-1}),undefined);
const offscreen=visit.receive(visitor,tx)!;
assert.deepEqual(offscreen,away);
visit.away(visitor,offscreen);
assert.equal(visit.receive(visitor,{...tx,hash:tx.hash.toLowerCase()}),undefined,'same salvo across camera changes');
assert.deepEqual([...visit.dead],['5-362049']);
assert.equal(visit.awaiting.get('5-362049'),0);
assert.equal(visit.awaiting.get('5-292354'),1);
assert.match(visit.news,/1 HP/);
assert.doesNotMatch(visit.news,/5-\d+/);
visit.impact(away[0]);
assert.equal(visit.awaiting.get('5-292354'),1,'earlier impact cannot undo a later hit');
const delayed=structuredClone(arena);
delayed.structs.get('5-292354')!.structAttributes={health:'3'};
delayed.structs.get('5-362049')!.structAttributes={health:'1'};
visit.scan(delayed);
assert.equal(visit.awaiting.size,2,'an older reading does not clear an impact');
const reconciled=structuredClone(delayed);
reconciled.structs.get('5-292354')!.structAttributes!.health='1';
reconciled.structs.delete('5-362049');
visit.scan(reconciled);
assert.equal(visit.awaiting.size,0);
visit.scan(delayed);
assert.ok(visit.dead.has('5-362049') && visit.awaiting.has('5-362049'),'a late guard cannot rejoin the formation');
delayed.structs.delete('5-362049');
visit.scan(delayed);
assert.deepEqual([...visit.awaiting],[['5-292354',1]],'the pilot cannot regain two HP on a late read');
assert.ok(visit.belongs({...visitor,fleet:null}) && !visit.here({...visitor,fleet:null}));
{
  const opening=new RaidWatch(visitor);
  const addressed={...incoming,eventAttackShotDetail:[{...incoming.eventAttackShotDetail[0],targetStructLocationId:fleet.id}]};
  const early=packet(addressed);
  assert.equal(opening.receive(visitor,early),undefined,'an early hit must not cancel the first scan');
  assert.equal(opening.receive(visitor,{...early,hash:early.hash.toUpperCase()}),undefined);
  assert.equal(opening['deferred'].length,1);
  assert.ok(!opening.moving && !opening.awaiting.size && !opening.dead.size && !opening.news);
  assert.ok(opening.scan(delayed,visitor));
  assert.deepEqual([...opening.awaiting],[['5-292354',1]],'a verified arrival hit outranks stale HP');
  assert.match(opening.news,/1 HP/);
  assert.equal(opening.receive(visitor,early),undefined,'the opening receipt cannot replay');
  assert.ok(opening.scan(reconciled,visitor) && !opening.awaiting.size);
  const unknown=new RaidWatch(visitor);
  unknown.receive(visitor,packet(homeAttack));
  assert.equal(unknown['deferred'].length,0,'ignore combat at home');
  for (let i=1;i<=12;i++) unknown.receive(visitor,{...packet({...addressed,attackerPlayerId:'1-42'}),
    hash:i.toString(16).padStart(64,'0'),height:tx.height+i});
  assert.equal(unknown['deferred'].length,8);
  assert.ok(unknown.scan(delayed,visitor));
  assert.ok(!unknown.awaiting.size && !unknown.dead.size && !unknown.news);
  assert.deepEqual(unknown.receive(visitor,early),raidBeats(delayed,visitor,early),
    'a false owner cannot advance the last verified block');
}
const shuffled=new RaidWatch(visitor);
shuffled.scan(arena);
const first=shuffled.receive(visitor,{...tx,hash:'F'.repeat(64),height:tx.height+1,events:packet(incoming).events})!;
shuffled.away(visitor,first);
assert.deepEqual(shuffled.receive(visitor,tx),[],'a late loss is applied without replaying the volley');
assert.ok(shuffled.dead.has('5-362049'));
const ending=(status:unknown,change={},other:LiveTx['events']=[])=>({...tx,hash:'B'.repeat(64),events:[
  {type:'EventRaid',data:{eventRaidDetail:{status,fleetId:fleet.id,planetId:orbit,...change}}},...other]});
for (const change of [{fleetId:stationed},{planetId}]) assert.equal(visit.receive(visitor,ending(3,change)),undefined);
assert.equal(visit.receive(visitor,ending(0)),undefined,'a promotion alone does not clear damage');
const up=structuredClone(arena),down={...arena,attributes:{blockStartRaid:String(tx.height)}};
up.attributes.blockStartRaid='0';
up.fleets[1].commandStruct='5-51';
const flagship=structuredClone(up.structs.get('5-259784')!);
Object.assign(flagship.Struct,{id:'5-51',type:'1'});
flagship.structAttributes={isBuilt:true,isOnline:true,isDestroyed:false,health:'6'};
up.structs.set('5-51',flagship);
for (const status of ['2','ongoing','shieldsVulnerable',6]) {
  const gate=new RaidWatch(visitor);
  const vulnerable=status===6 || status==='shieldsVulnerable';
  gate.scan(vulnerable?up:down);
  assert.deepEqual(gate.receive(visitor,ending(status)),[]);
  assert.ok(gate.moving && !gate.scan(vulnerable?up:down));
  assert.ok(!gate.scan({...up,attributes:down.attributes}) && !gate.scan({...down,attributes:up.attributes}));
  assert.ok(gate.scan(vulnerable?down:up) && !gate.moving && !gate.result);
}
const outOfOrder=new RaidWatch(visitor);
outOfOrder.scan(up);
const at=(event:LiveTx,offset:number)=>({...event,height:tx.height+offset,hash:String(offset).repeat(64)});
outOfOrder.receive(visitor,at(ending(6),1));
outOfOrder.receive(visitor,at(packet(incoming),4));
assert.deepEqual(outOfOrder.receive(visitor,at(ending(2),3)),[]);
assert.ok(!outOfOrder.scan(down) && outOfOrder.scan(up),'a later shot cannot hide restored shields');
assert.equal(outOfOrder.receive(visitor,at(ending(6),2)),undefined,'an old breach cannot undo the later restoration');
const stolen={type:'EventOreTheft',data:{thiefPlayerId:visitor.playerId,victimPlayerId:defender,amount:'7'}};
assert.deepEqual(visit.receive(visitor,ending('3',{},[stolen])),[]);
assert.equal(visit.result,'Raid successful · 7 ore seized');
assert.equal(visit.receive(visitor,{...tx,height:tx.height+1}),undefined,'terminal result');
const launched={...tx,hash:'C'.repeat(64),height:tx.height+2,events:[{type:'EventFleet',data:fleet}]};
assert.equal(visit.receive(visitor,{...launched,events:[{type:'EventFleet',data:{...fleet,owner:defender}}]}),undefined);
assert.deepEqual(visit.receive(visitor,launched),[]);
assert.equal(visit.result,'');
assert.equal(visit.dead.size+visit.awaiting.size,0);
visit.scan(delayed);
assert.equal(visit.awaiting.size,0,'new visit has no old wounds');
assert.equal(visit.receive(visitor,ending(5)),undefined,'old return cannot end new visit');
for (const other of [[],[stolen,stolen],[{...stolen,data:{...stolen.data,victimPlayerId:'1-8'}}],
  [{...stolen,data:{...stolen.data,thiefPlayerId:defender}}]]) {
  const fresh=new RaidWatch(visitor);
  fresh.scan(arena);
  fresh.receive(visitor,ending('raidSuccessful',{seizedOre:'99'},other));
  assert.equal(fresh.result,'Raid successful','only a matching theft confirms a haul');
}
for (const [status,title] of [[1,'Fleet defeated'],['4','Demilitarized'],[5,'Fleet recalled']] as const) {
  const fresh=new RaidWatch(visitor);
  assert.equal(fresh.dead.size+fresh.awaiting.size,0);
  fresh.receive(visitor,ending(status));
  assert.ok(fresh.result.startsWith(title));
}
console.log('Raid watch passed offscreen damage, lagging defenders, commander changes and verified returns.');

// A flagship returning from its own raid can appear after the visitor
// scanned the planet. Do not reopen targeting on the old, empty harbor.
const arrival=new RaidWatch(visitor);
const absent={...arena,fleets:[fleet]};
assert.ok(arrival.scan(absent));
const guardFleet=arena.fleets[1];
const movement=(data:unknown,hash='1')=>({...tx,hash:hash.repeat(64),events:[{type:'EventFleet',data}]});
assert.equal(arrival.receive(visitor,movement({...guardFleet,locationId:planetId})),undefined);
assert.equal(arrival.receive(visitor,movement({...guardFleet,id:'9-x'})),undefined);
assert.deepEqual(arrival.receive(visitor,movement({fleet:guardFleet})),[]);
assert.ok(arrival.moving && !arrival.scan(absent));
assert.deepEqual(arrival.receive(visitor,packet(incoming)),[],'invalidate even an unfinished scan on the first shot back');
assert.ok(!arrival.news && !arrival.awaiting.size,'wait for the defense to be identified');
assert.ok(arrival.scan(arena,visitor) && !arrival.moving);
assert.equal(arrival.awaiting.get('5-292354'),1);
assert.match(arrival.news,/1 HP/);
assert.equal(arrival.receive(visitor,packet(incoming)),undefined);
assert.equal(arrival.receive(visitor,movement(guardFleet,'2')),undefined,'no rescan for an unchanged fleet');
assert.equal(arrival.receive(visitor,movement({...guardFleet,locationId:planetId,owner:visitor.playerId},'3')),undefined);
assert.deepEqual(arrival.receive(visitor,movement({...guardFleet,locationId:planetId,status:'away'},'4')),[]);
assert.ok(!arrival.scan(arena) && arrival.scan(absent) && !arrival.moving);
console.log('A returning flagship and departing fleets require a matching new formation.');

// v0.24 SetLocationToPlanet rewrites adjacent links, then CommitAll
// publishes the affected fleets and the updated planet.
const rival={...fleet,id:'9-776',owner:'1-776'};
const queue=(...ships:typeof fleet[]):Arena=>({...up,
  planet:{...up.planet,locationListStart:ships[0].id,locationListLast:ships.at(-1)!.id,
    locationListCount:String(ships.length),locationListExtra:'2'},
  fleets:[up.fleets[1],...ships.map((s,i)=>({...s,locationListForward:ships[i-1]?.id || '',
    locationListBackward:ships[i+1]?.id || ''}))]});
const queued=queue(rival,fleet),alone=queue(fleet),leading=queue(fleet,rival);
const position=(ship:typeof fleet)=>({type:'EventFleet',data:{fleet:ship}});
const planetEvent=(field:Arena)=>({type:'EventPlanet',data:{planet:field.planet}});
const retreat=position({...rival,status:'onStation',locationId:'2-776'});
const rejoin=[position(leading.fleets[2]),position(leading.fleets[1]),planetEvent(leading)];
const departure=[retreat,position(alone.fleets[1]),planetEvent(alone)];
const receipt=(n:number,...events:LiveTx['events'])=>at({...tx,events},n);
for (const status of ['initiated',0]) {
  const watch=new RaidWatch(visitor);
  watch.scan(queued);
  watch.away(visitor,away);
  assert.ok(watch.dead.size);
  assert.deepEqual(watch.receive(visitor,receipt(1,...ending(5,{fleetId:rival.id}).events,
    ...ending(status).events,...departure)),[]);
  assert.deepEqual(watch.receive(visitor,receipt(2,...rejoin)),[]);
  assert.ok(watch.moving && !watch.scan(queued),'same membership, wrong leader');
  assert.ok(watch.scan(leading) && !watch.moving && watch.dead.size,'promotion keeps existing damage');
}
const next={...fleet,id:'9-777',owner:'1-777'};
const third=queue(rival,next,fleet),second=queue(next,fleet),between=queue(next,fleet,rival);
const waiting=new RaidWatch(visitor);
waiting.scan(third);
for (const fleetId of [stationed,'9-778']) assert.equal(waiting.receive(visitor,receipt(4,
  ...ending(0,{fleetId}).events)),undefined,'an unknown fleet or defender cannot claim the lead');
assert.deepEqual(waiting.receive(visitor,receipt(2,...ending(5,{fleetId:rival.id}).events,
  ...ending(0,{fleetId:next.id}).events,retreat,position(second.fleets[1]),planetEvent(second))),[]);
assert.deepEqual(waiting.receive(visitor,receipt(3,position(between.fleets[3]),position(between.fleets[2]),
  planetEvent(between))),[]);
assert.equal(waiting.receive(visitor,receipt(1,...ending(0,{fleetId:rival.id}).events)),undefined);
assert.ok(!waiting.scan(third) && waiting.scan(between) && !waiting.moving,'a pilot further back also gains a place');
for (const events of [departure,departure.slice(0,2),[retreat,planetEvent(alone)]]) {
  const watch=new RaidWatch(visitor);
  watch.scan(alone);
  assert.deepEqual(watch.receive(visitor,receipt(2,...events)),[]);
  assert.ok(watch.moving && !watch.scan(leading),'a delayed scan cannot restore a departed contact');
  assert.equal(watch.receive(visitor,receipt(1,...rejoin)),undefined,'departed visitor must not return on late delivery');
  assert.ok(watch.scan(alone) && !watch.moving);
  assert.deepEqual(watch.receive(visitor,receipt(3,...rejoin)),[]);
  assert.ok(!watch.scan(alone) && watch.scan(leading),'a later visit still counts');
}
const unrelated=new RaidWatch(visitor);
unrelated.scan(alone);
assert.equal(unrelated.receive(visitor,receipt(2,retreat,position({...fleet,owner:defender}),
  position({...fleet,locationId:planetId}),planetEvent({...alone,planet:{...alone.planet,owner:rival.owner}}),
  planetEvent({...alone,planet:{...alone.planet,id:planetId}}))),undefined);
assert.deepEqual(unrelated.receive(visitor,receipt(1,...rejoin)),[],'another world cannot hide this arrival');
assert.ok(!unrelated.scan(alone) && unrelated.scan(leading));
const turnover=new RaidWatch(visitor);
turnover.scan(alone);
turnover.receive(visitor,receipt(2,...ending(2).events));
for (let i=1;i<=112;i++) {
  const ship={...rival,id:'9-'+(i+800),owner:'1-'+(i+800)};
  const changed=receipt(3,position({...ship,locationId:'2-'+(i+800),status:'onStation'}),planetEvent(alone));
  turnover.receive(visitor,{...changed,height:changed.height+i,hash:i.toString(16).padStart(64,'0')});
}
assert.ok(turnover['transitions'].size<=96 && turnover['moves'].size<=96);
assert.equal(turnover.receive(visitor,receipt(1,...ending(6).events)),undefined,'turnover cannot erase a later shield reading');
assert.ok(turnover.scan(alone) && !turnover.moving);

// A proof and one move can share a block. The proof commits our home
// position before the next message can put this fleet back in orbit.
const atHome=position({...fleet,status:'onStation',locationId:planetId});
const launch=position(alone.fleets[1]);
const again=new RaidWatch(visitor);
again.scan(alone);
again.away(visitor,away);
assert.ok(again.dead.size);
const batch=receipt(2,stolen,...ending(3).events,atHome,...ending(0).events,launch,planetEvent(alone));
assert.deepEqual(again.receive(visitor,batch),[]);
for (const beat of away) again.impact(beat); // the camera drains its previous animation on interrupt
assert.ok(!again.result && !again.dead.size && !again.awaiting.size && !again.moving);
assert.equal(again.receive(visitor,batch),undefined);
assert.equal(again.receive(visitor,receipt(1,...ending(3).events)),undefined);
assert.ok(again.scan(alone));
for (const events of [[launch,...ending(5).events,atHome],[...ending(5).events,launch,atHome],
  [...ending(5).events,atHome,position({...fleet,owner:rival.owner})],
  [...ending(5).events,position({...fleet,locationId:'2-776',status:'onStation'}),launch]]) {
  const watch=new RaidWatch(visitor);
  watch.scan(alone);
  assert.deepEqual(watch.receive(visitor,receipt(1,...events)),[]);
  assert.match(watch.result,/Fleet recalled/);
  assert.equal(watch.receive(visitor,{...receipt(1,launch),hash:'D'.repeat(64)}),undefined,'no order across receipts at one height');
  assert.match(watch.result,/Fleet recalled/);
}
console.log('Raid watch reconciles promotions, late departures, and a confirmed return and relaunch.');

// The first read after reconnect can already show a second visit to
// the same planet. RaidWork returns an LCD height even for closed and
// queued jobs. PlayerState.readHeight alone is the socket's lower bound.
function reading(field:Arena,offset=3,opened=offset):PlayerState {
  const visitorFleet=field.fleets.find(x=>x.id===fleet.id)!;
  return {...visitor,readAt:Date.now(),readHeight:tx.height+offset,fleet:visitorFleet,
    target:{Planet:field.planet,planetAttributes:{blockRaiderArrived:String(tx.height+opened),blockStartRaid:'0'}},
    raid:{category:'raid',objectId:fleet.id,planetId:orbit,height:String(tx.height+offset),workRange:'62',
      status:visitorFleet.locationListForward?'queued':'closed',startHeight:'0',firstLegalHeight:'0',
      challenge:'',displayedShield:'62',requiredBits:0,work:'0',limit:'0'}};
}
const old=reading(alone,0);
for (const field of [alone,queued]) {
  const returning=new RaidWatch(old);
  returning.scan(alone);
  returning.away(old,away);
  const win=receipt(1,...ending(3).events,atHome);
  assert.deepEqual(returning.receive(old,win),[]);
  assert.equal(returning.receive(old,{...receipt(1,launch),hash:'D'.repeat(64)}),undefined);
  returning.reconnect(old);
  const fresh=reading(field);
  for (const stale of [old,{...fresh,readAt:old.readAt-1000},{...fresh,readHeight:win.height},
    {...fresh,raid:old.raid},{...fresh,raid:null},{...fresh,account:22},{...fresh,address:'other'},
    {...fresh,fleet:null},{...fresh,fleet:{...fresh.fleet!,owner:defender}},
    {...fresh,fleet:{...fresh.fleet!,locationListForward:fleet.id}},
    {...fresh,target:null},{...fresh,target:{Planet:{...field.planet,status:'complete'}}},
    {...fresh,target:{Planet:{...field.planet,id:planetId}}},
    {...fresh,target:{Planet:{...field.planet,owner:rival.owner}}},
    ...[{category:'build'},{planetId},{objectId:stationed},{height:String(win.height)},
      {height:'garbage'},{workRange:'0'},{workRange:'Infinity'},{status:'invalid' as const},
      {status:field===alone?'queued' as const:'closed' as const}]
      .map(change=>({...fresh,raid:{...fresh.raid!,...change}}))]) {
    assert.equal(returning.recover(stale),false);
    assert.ok(returning.result && returning.dead.size);
  }
  assert.ok(returning.recover(fresh));
  assert.ok(!returning.result && !returning.news && !returning.dead.size && !returning.awaiting.size);
  assert.equal(returning.recover(fresh),false);
  assert.equal(returning.receive(fresh,win),undefined,'no repeat of the completed raid');
  assert.equal(returning.receive(fresh,receipt(4,...tx.events)),undefined,'no inherited targets before scanning');
  assert.ok(returning.scan(field));
}
const retained=new RaidWatch(old);
retained.scan(alone);
retained.receive(old,receipt(1,atHome,...ending(5).events));
assert.match(retained.result,/Fleet recalled/,'the explicit outcome wins over a movement update');
const aheadOfSocket=reading(alone);
retained.reconnect(aheadOfSocket);
assert.equal(retained.recover({...reading(alone),raid:aheadOfSocket.raid}),false,'a retained work report can be ahead of the socket');
assert.ok(retained.recover(reading(alone)));
const waitFleet=reading(queued,0);
for (const [move,result] of [[atHome,'Fleet returned home'],
  [position({...fleet,locationId:'2-88'}),'Fleet changed course']] as const) {
  const changed=new RaidWatch(waitFleet);
  changed.scan(queued);
  assert.equal(changed.receive(waitFleet,receipt(1,position({...fleet,locationId:planetId,status:'away'}))),undefined);
  assert.deepEqual(changed.receive(waitFleet,receipt(2,move)),[]);
  assert.equal(changed.result,result);
  changed.reconnect(waitFleet);
  assert.ok(changed.recover(reading(queued,3,0)) && !changed.result,'the old leader can still be there');
}
const gap=new RaidWatch(waitFleet);
gap.scan(queued);gap.away(waitFleet,away);gap.reconnect(waitFleet);
assert.equal(gap.recover(reading(alone,3,0)),false,'a promotion is not a new visit');
assert.equal(gap.recover(reading(alone,3,4)),false,'the arrival cannot be in the future');
assert.ok(gap.dead.size);
assert.ok(gap.recover(reading(alone,4,3)) && !gap.dead.size,'the queue emptied and reopened across the gap');
console.log('Raid watch recovers missed launches only after independent confirmation of the new visit.');
