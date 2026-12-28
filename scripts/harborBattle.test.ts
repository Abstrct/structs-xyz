import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { TxResponse } from '../src/chain/combat';
import { txEvents, type LiveTx } from '../src/chain/live';
import type { OwnedStruct, PlayerState } from '../src/game/empire';
import { harborBeats } from '../src/game/harborBattle';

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

const rig={id:'5-14',locationId:planetId,typeId:14};
p.structs.set(rig.id,rig as OwnedStruct);
const shot={targetPlayerId:p.playerId,targetStructId:rig.id,targetHealthBefore:'6',targetHealthAfter:'4',damage:'2'};
const attack={attackerPlayerId:'1-2136',attackerStructId:'5-90',attackerStructTypeId:'1',
  attackerStructLocationId:'9-2136',attackerHealthBefore:6,activeWeaponry:'guidedWeaponry'};
const packet=(...events:unknown[])=>({...tx,hash:tx.hash.toLowerCase(),
  events:events.map(data=>({type:'EventAttack',data}))});
function read(s:object,a:object={}) {
  return harborBeats(p,packet(null,{eventAttackDetail:{...attack,eventAttackShotDetail:[s],...a}}));
}
assert.equal(read(shot)[0].to.location,planetId);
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
