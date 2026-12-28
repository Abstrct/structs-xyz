import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { TxResponse } from '../src/chain/combat';
import type { RawPlayer, StructFull } from '../src/chain/lcd';
import { txEvents, type LiveTx } from '../src/chain/live';
import type { Arena } from '../src/game/bridgeFight';
import type { OwnedStruct, PlayerState } from '../src/game/empire';
import { harborBeats, raidBeats, lastStand } from '../src/game/harborBattle';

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
