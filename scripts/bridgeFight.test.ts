/** Offline bridge battle checks. No vault, socket or order submission. */
import assert from 'node:assert/strict';
import { lcd, type RawFleet, type RawPlanet, type RawPlayer, type StructFull } from '../src/chain/lcd';
import { live, type LiveTx } from '../src/chain/live';
import { aimRules, fireBlock, fireKey, friendly, readArena, volleys, type Arena, type Salvo } from '../src/game/bridgeFight';
import { empire, type PlayerState } from '../src/game/empire';
import { asOwned, attackBlock, defenses } from '../src/screens/planetActions';
import type { OrderHost } from '../src/screens/helionTargeting';
import type { TxJob } from '../src/wallet/queue';
import { wallet } from '../src/wallet/wallet';

globalThis.fetch = async()=>{ throw Error('Unexpected network access'); };
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>null}});
const world = {id:'2-40',owner:'1-1',status:'active',locationListStart:'9-201',locationListLast:'9-301',
  locationListCount:'2',space:[],air:[],land:['5-1'],water:[]} as unknown as RawPlanet;
const pilot = (id:string, guildId:string, fleetId:string, planetId:string) => ({id,guildId,fleetId,planetId} as RawPlayer);
const pilots = [pilot('1-1','0-1','9-101',world.id),pilot('1-2','0-2','9-201','2-2'),pilot('1-3','','9-301','2-3')];
const squad = (p:RawPlayer, commandStruct:string, space:string[], next='', previous='') => ({
  id:p.fleetId, owner:p.id, locationType:'planet', locationId:world.id, commandStruct, space, land:[],air:[],water:[],
  status:p.id === world.owner ? 'onStation':'away',locationListForward:previous,locationListBackward:next,
} as RawFleet);
const home = squad(pilots[0],'5-10',['5-11']);
const first = squad(pilots[1],'5-20',['5-21'],'9-301');
const last = squad(pilots[2],'5-30',[],'','9-201');
function hull(id:string, type:number, at:RawPlanet|RawFleet, layer = 'space', guards:string[] = []):StructFull {
  return {
    Struct:{id,type:String(type),owner:at.owner,locationId:at.id,locationType:at===world?'planet':'fleet',
      operatingAmbit:layer,slot:'0',creator:'',index:id.slice(2)},
    structAttributes:{status:'7',health:'3',isBuilt:true,isOnline:true,isDestroyed:false,isHidden:false},
    structDefenders:guards,
  };
}
const units = [hull('5-1',14,world,'land'),hull('5-10',1,home),hull('5-11',4,home),hull('5-20',1,first,'space',['5-21']),
  hull('5-21',3,first),hull('5-30',1,last)];
const find = <T>(x:T|undefined) => {assert.ok(x);return structuredClone(x);};
let missing = '';
const reads:string[]=[];
lcd.planet = async id=>{assert.equal(id,world.id); return {Planet:find(world),planetAttributes:{defensiveCannonQuantity:'0'}};};
lcd.player = async id=>({Player:find(pilots.find(p=>p.id===id)),gridAttributes:{capacity:'0',load:'0',structsLoad:'0'}});
lcd.fleet = async id=>{ reads.push(id); return find([home,first,last].find(f=>f.id===id)); };
lcd.struct = async id=>{
  if (id===missing) throw Error('Unavailable');
  return find(units.find(x=>x.Struct.id===id));
};
const controller = new AbortController();
controller.abort();
await assert.rejects(readArena(world.id,controller.signal),{name:'AbortError'});
await assert.rejects(readArena('2-4/../player'),/Invalid/);
const field = await readArena(world.id);
assert.equal(field.issue,'');
assert.deepEqual(field.fleets.map(f=>f.id),[home.id,first.id,last.id]);
assert.equal(reads.includes('9-1'),false,'the owner record determines the fleet id');
assert.deepEqual([...field.structs.keys()],units.map(x=>x.Struct.id),'slot order survives concurrent reads');

// A return can overlap addresses from a complete scan. All evidence
// still comes from new reads and the ordinary queue and slot checks.
{
  const original={planet:lcd.planet,player:lcd.player,fleet:lcd.fleet};
  const calls:string[]=[];
  let resume!:()=>void;
  const gate=new Promise<void>(resolve=>{resume=resolve;});
  lcd.planet=async(id,signal)=>{calls.push(id);await gate;return original.planet(id,signal);};
  lcd.player=async(id,signal)=>{calls.push(id);return original.player(id,signal);};
  lcd.fleet=async(id,signal)=>{calls.push(id);return original.fleet(id,signal);};
  const revisit=readArena(world.id,undefined,field);
  assert.deepEqual(calls,[world.id,world.owner,home.id,first.id,last.id]);
  resume();
  const latest=await revisit;
  assert.ok(!latest.issue && latest.structs.size===field.structs.size);
  assert.equal(calls.length,new Set(calls).size,'one read per identity');
  assert.notEqual(latest.structs.get('5-10'),field.structs.get('5-10'),'no previous hull reused');
  const stale=structuredClone(field);
  stale.planet.locationListStart='9-800';
  stale.pilots.get(world.owner)!.fleetId='9-801';
  const discarded:string[]=[];
  lcd.fleet=async(id,signal)=>{
    if (!['9-800','9-801','9-802'].includes(id)) return original.fleet(id,signal);
    return new Promise((_resolve,reject)=>signal!.addEventListener('abort',()=>{
      discarded.push(id);reject(signal!.reason);
    },{once:true}));
  };
  const restored=await readArena(world.id,undefined,stale);
  assert.deepEqual(discarded.sort(),['9-800','9-801'],'stalled, displaced fleets are cancelled without waiting for a timeout');
  assert.equal(restored.issue,'','unused responses cannot poison the actual formation');
  assert.deepEqual(restored.fleets,field.fleets);
  const changed=structuredClone(field);
  changed.fleets[1].locationListBackward='9-802';
  discarded.length=0;
  const replacement=await readArena(world.id,undefined,changed);
  assert.deepEqual(discarded,['9-802'],'a displaced second visitor never stalls the new shot');
  assert.deepEqual(replacement.fleets,field.fleets,'the fresh link chooses the new pilot');
  calls.length=0;
  const promoted=structuredClone(field);
  promoted.planet.locationListStart=last.id;
  promoted.fleets[2].locationListBackward=first.id;
  assert.deepEqual((await readArena(world.id,undefined,promoted)).fleets,field.fleets);
  assert.equal(calls.length,new Set(calls).size,'one lookup per fleet even after the queue reverses');
  lcd.planet=async()=>{throw Error('Planet missing');};
  discarded.length=0;
  await assert.rejects(readArena(world.id,undefined,stale),/Planet missing/);
  assert.equal(discarded.length,2,'failed planet query also closes its speculative fleet reads');
  lcd.planet=async(id,signal)=>{calls.push(id);return original.planet(id,signal);};
  for (const change of [{issue:'partial'},{planet:{...world,id:'2-9'}},{readAt:Date.now()-61_000}]) {
    calls.length=0;
    const cold=readArena(world.id,undefined,{...field,...change});
    assert.deepEqual(calls,[world.id]);
    await cold;
  }
  const abort=new AbortController();
  const departing=readArena(world.id,abort.signal,field);
  abort.abort();
  await assert.rejects(departing,{name:'AbortError'});
  lcd.fleet=async(id,signal)=>{
    if (id===home.id) throw Error('No new formation');
    return original.fleet(id,signal);
  };
  assert.ok((await readArena(world.id,undefined,field)).issue,'a missing new answer must never use the old fleet');
  Object.assign(lcd,original);
}

// A Land SAM and Water Leviathan have different locks. Only the escort
// in Space can block for a Space flagship, even when both can counter.
const layers=structuredClone(field);
const flag=layers.structs.get('5-20')!;
const sam=hull('5-12',10,home,'land'), sub=hull('5-13',13,home,'water');
const shield=hull('5-16',16,world,'space');
for (const s of [sam,sub,shield]) layers.structs.set(s.Struct.id,s);
for (const [layer,samHits,subHits] of [['air',true,false],['space',true,true],['land',false,false],['water',false,true]] as const) {
  flag.Struct.operatingAmbit=layer;
  assert.equal(!attackBlock(layers,'5-12','5-20','primaryWeapon'),samHits);
  assert.equal(!attackBlock(layers,'5-13','5-20','primaryWeapon'),subHits);
}
const submarine=hull('5-22',13,first,'water');
layers.structs.set('5-22',submarine);
assert.equal(attackBlock(layers,'5-22','5-16','primaryWeapon'),null);
flag.Struct.operatingAmbit='space';
flag.structDefenders!.push('5-22');
const response=()=>defenses(layers,asOwned(flag),asOwned(units[1]),'primaryWeapon');
assert.deepEqual(response().guards,['5-21']);
assert.deepEqual(response().counters,['5-20','5-21','5-22']);
const casualty=defenses(layers,asOwned(flag),asOwned(units[1]),'primaryWeapon',id=>id==='5-21');
assert.deepEqual(casualty.guards,[]);
assert.deepEqual(casualty.counters,['5-20','5-22'],'the Water escort can fire back without intercepting in Space');
submarine.structAttributes!.isOnline=false;
assert.deepEqual(response().counters,['5-20','5-21']);

// A cannon is a planetary response, even when aiming at a space-based
// installation. Unverified power cannot draw an arrow or promise safety.
{
  const board=structuredClone(layers);
  board.attributes.defensiveCannonQuantity='1';
  const raider=board.structs.get('5-22')!;
  raider.structAttributes!.isOnline=true;
  const forecast=(ward=shield)=>defenses(board,asOwned(ward),asOwned(raider),'primaryWeapon');
  assert.equal(forecast(units[1]).cannon,false);
  assert.equal(forecast().cannon,true);
  assert.match(forecast().line,/Cannon fire possible/);
  assert.doesNotMatch(forecast().line,/No counterfire/);
  board.power!.delete(world.owner);
  assert.equal(forecast().cannon,false);
  assert.equal(forecast().line,'Defense power unknown');
  board.power!.set(world.owner,false);
  assert.equal(forecast().line,'No power to respond');
}

const accounts = [{index:0,address:'local',playerId:world.owner}];
Object.defineProperty(wallet,'accounts',{get:()=>accounts});
live.state='live';
live.height=110;
live.lastBlockAt=Date.now();
const p = {
  playerId:world.owner, address:'local', account:0, guildId:'0-1', fleet:home, fleetId:home.id,
  planetId:world.id, planet:{Planet:world}, readAt:Date.now(), readHeight:108, lastAction:100, online:true,
  structs:new Map(units.filter(x=>x.Struct.owner===world.owner).map(x=>[x.Struct.id,asOwned(x)])),
} as PlayerState;
empire.players.set(p.playerId,p);
const fire:Salvo={kind:'fire',id:'5-10',weapon:'primaryWeapon',targets:['5-20']};
const why = (f:Arena = field, o:Salvo = fire, jobs:TxJob[] = []) => fireBlock(p,f,o,jobs);
assert.equal(why(),'');
assert.ok(fireBlock({...p},field,fire,[]),'a replaced snapshot cannot authorize a shot');
assert.ok(fireBlock({...p,account:-1},field,fire,[]));
assert.ok(why({...field,readAt:Date.now()-61_000}));
assert.match(why({...field,lastActions:new Map([[p.playerId,110]])}),/charge/);
assert.match(why(field,{...fire,targets:[]}),/target/);
assert.match(why(field,{...fire,targets:['5-20','5-20']}),/distinct/);
assert.match(why(field,{...fire,targets:['5-30']}),/reach/);
assert.match(why(field,{...fire,id:'5-20'}),/your current/);
assert.match(why(field,{...fire,weapon:'secondaryWeapon'}),/weapon/);
assert.match(why(field,fire,[{playerId:p.playerId,status:'waiting',lane:'action',msgs:[]} as unknown as TxJob]),/previous/);
assert.equal(why(field,fire,[{playerId:'1-3',status:'pending',lane:'action'} as TxJob]),'');
p.lastAction=109;
assert.match(why(),/charge/);
p.lastAction=100;
p.online=false;
assert.match(why(),/grid offline/);
p.online=true;
assert.equal(friendly(p,field,'1-2'),false);
assert.ok(friendly(p,field,'1-6'),'unverified identity is excluded');
accounts.push({index:1,playerId:'1-2',address:'second'});
assert.match(why(),/guild/,'never target the other pilot in the same vault');
accounts.pop();
const guild = structuredClone(field);
guild.pilots.get('1-2')!.guildId=p.guildId;
assert.match(why(guild),/guild/);
const intercept = structuredClone(field);
intercept.structs.get('5-20')!.structDefenders=['5-11'];
assert.match(why(intercept),/friendly guard/);
assert.equal(aimRules(p,intercept).blocked('5-10','5-20','primaryWeapon'),'Friendly guard');
assert.equal(aimRules(p,field).blocked('5-10','5-20','primaryWeapon'),null);
const moved = structuredClone(field);
moved.structs.get('5-20')!.Struct.operatingAmbit='air';
assert.match(why(moved),/range/);
moved.structs.get('5-20')!.structAttributes!.isHidden=true;
assert.match(why(moved,{...fire,id:'5-11'}),/stealthed · Attack from Air/);
moved.structs.get('5-20')!.Struct.operatingAmbit='space';
assert.equal(attackBlock(moved,'5-11','5-20','primaryWeapon'),null,'same-layer stealth still allows a lock');

const key = fireKey(p,field,fire);
live.height++;
assert.equal(fireKey(p,await readArena(world.id),fire),key,'a later block alone does not invalidate combat facts');
for (const mutate of [
  (f:Arena)=>{f.structs.get('5-20')!.structAttributes!.health='1';},
  (f:Arena)=>{f.structs.get('5-21')!.structAttributes!.isOnline=false;},
  (f:Arena)=>{f.structs.get('5-20')!.structDefenders=[];},
  (f:Arena)=>{f.fleets[1].locationListForward='9-301';},
  (f:Arena)=>{f.attributes.defensiveCannonQuantity='1';},
  (f:Arena)=>{f.pilots.get('1-2')!.guildId='0-3';},
  (f:Arena)=>{f.structs.get('5-10')!.Struct.owner='1-9';},
]) {
  const changed=structuredClone(field);
  mutate(changed);
  assert.notEqual(fireKey(p,changed,fire),key);
}
assert.notEqual(fireKey(p,field,{...fire,targets:['5-21']}),key);
// An attacker can lose its station share at home without a single
// change to the hulls, their assigned escorts, or the firing ship.
{
  const player=lcd.player, read=globalThis.fetch;
  let share='225000', complete=true;
  lcd.player=async id=>id!==first.owner ? player(id) : {Player:{...pilots[1],substationId:'4-2'},
    gridAttributes:{capacity:'100000',load:'50000',structsLoad:'225000'}};
  globalThis.fetch=async url=>{
    const path=new URL(String(url)).pathname;
    if (path==='/structs/owner/1-2/reactor-diversity') return Response.json({stored:{ownerId:first.owner},
      storedCapacity:'100000',usablePrimaryCapacity:'50000',infusionInventoryComplete:complete});
    if (path==='/structs/substation/4-2') return Response.json({Substation:{id:'4-2'},gridAttributes:{connectionCapacity:share}});
    return read(url);
  };
  const scan=()=>readArena(world.id,undefined,field);
  const ward=asOwned(units[3]), shooter=asOwned(units[1]);
  const risk=(f:Arena)=>defenses(f,ward,shooter,'primaryWeapon');
  const armed=await scan();
  assert.deepEqual(risk(armed).guards,['5-21']);
  assert.deepEqual(risk(armed).counters,['5-20','5-21']);
  assert.equal(fireKey(p,armed,fire),key,'the power margin alone does not change readiness');
  share='224999';
  const dark=await scan();
  assert.deepEqual(dark.structs,armed.structs);
  assert.equal(why(dark),'','the live flagship can still be targeted');
  assert.deepEqual(risk(dark).guards,[]);
  assert.deepEqual(risk(dark).counters,[]);
  assert.equal(risk(dark).line,'No power to respond');
  assert.equal(defenses(dark,ward).line,risk(dark).line,'spectators see the same outage');
  const outage=fireKey(p,dark,fire);
  assert.notEqual(outage,key);
  for (const [s,ready] of [['?',true],['225000',false]] as const) {
    share=s;complete=ready;
    const uncertain=await scan();
    assert.equal(risk(uncertain).line,'Defense power unknown');
    assert.deepEqual(risk(uncertain).guards,[]);
    assert.deepEqual(risk(uncertain).counters,[]);
    assert.notEqual(fireKey(p,uncertain,fire),key);
    assert.notEqual(fireKey(p,uncertain,fire),outage);
  }
  complete=true;
  assert.equal(fireKey(p,await scan(),fire),key);
  globalThis.fetch=read;
  lcd.player=player;
}
// Two visitors depending on one grid must see a single reading. Track
// concurrent requests, including primary capacity and station share.
{
  const player=lcd.player, struct=lcd.struct, read=globalThis.fetch;
  let busy=0,peak=0,stations=0;
  async function delay<T>(go:()=>Promise<T>) {
    peak=Math.max(peak,++busy);
    await new Promise<void>(resolve=>setImmediate(resolve));
    try { return await go(); } finally { busy--; }
  }
  lcd.struct=id=>delay(()=>struct(id));
  lcd.player=id=>delay(async()=>{
    const report=await player(id);
    if (id!==world.owner) {
      report.Player.substationId='4-2';
      report.gridAttributes={capacity:'1',structsLoad:id===first.owner?'101':'102',load:'0'};
    }
    return report;
  });
  globalThis.fetch=url=>delay(async()=>{
    const path=new URL(String(url)).pathname;
    if (path==='/structs/substation/4-2') {
      stations++;
      return Response.json({Substation:{id:'4-2'},gridAttributes:{connectionCapacity:String(99+stations)}});
    }
    const owner=/owner\/(1-[23])\/reactor-diversity$/.exec(path);
    if (owner) return Response.json({stored:{ownerId:owner[1]},storedCapacity:'1',
      usablePrimaryCapacity:'1',infusionInventoryComplete:true});
    return read(url);
  });
  const one=await readArena(world.id,undefined,field);
  assert.ok(!one.issue);
  assert.equal(stations,1);
  assert.equal(one.power!.get(first.owner),true);
  assert.equal(one.power!.get(last.owner),false,'sharing the station does not imply equal demand');
  const two=await readArena(world.id,undefined,one);
  assert.equal(stations,2,'no shared promise survives the scan');
  assert.equal(two.power!.get(last.owner),true);
  assert.equal(peak,6);
  assert.equal(busy,0);
  globalThis.fetch=read;
  lcd.player=player;
  lcd.struct=struct;
}
missing='5-21';
const partial=await readArena(world.id);
assert.ok(partial.structs.has('5-20'));
assert.match(why(partial),/radar contact/,'a missing guard is not an opening');
missing='';
const abort = new AbortController();
const available = lcd.struct;
lcd.struct = (id,signal)=>{abort.abort(); return available(id,signal);};
await assert.rejects(readArena(world.id,abort.signal),{name:'AbortError'});
lcd.struct = available;
last.locationListBackward=first.id;
assert.ok(why(await readArena(world.id)),'a cyclic queue disables fire');
last.locationListBackward='';
last.locationListForward='9-999';
assert.ok(why(await readArena(world.id)),'visitor links must agree in both directions');
last.locationListForward=first.id;
home.status='away';
home.locationId='2-70';
const vacant=await readArena(world.id);
assert.equal(vacant.issue,'');
assert.deepEqual(vacant.fleets.map(f=>f.id),[first.id,last.id]);
assert.ok(!vacant.structs.has('5-10'),'the owner fleet is absent while away');

// The extractor retains the registration when the frigate leaves. Only
// physical presence makes it a combat guard. A failed lookup is not proof.
const plant=units[0], frigate=units[2], visitor=units[3];
plant.structDefenders=[frigate.Struct.id];
frigate.structAttributes!.protectedStructIndex=plant.Struct.index;
visitor.Struct.operatingAmbit='land';
const awayScan=await readArena(world.id);
assert.equal(awayScan.issue,'');
assert.deepEqual(awayScan.structs.get(plant.Struct.id)?.structDefenders,[]);
assert.deepEqual(awayScan.structs.get(visitor.Struct.id)?.structDefenders,['5-21'],'the active local guard stays in the scan');
assert.deepEqual(plant.structDefenders,['5-11'],'the defense assignment itself remains on the world');
accounts[0].playerId=first.owner;
const attacker={...p,playerId:first.owner,fleet:first,fleetId:first.id,planetId:pilots[1].planetId,guildId:pilots[1].guildId,
  structs:new Map([[visitor.Struct.id,asOwned(visitor)]])};
empire.players.set(first.owner,attacker);
const salvo:Salvo={kind:'fire',id:visitor.Struct.id,weapon:'primaryWeapon',targets:[plant.Struct.id]};
assert.equal(fireBlock(attacker,awayScan,salvo,[]),'','the head visitor can fire on an undefended installation');
const locked=fireKey(attacker,awayScan,salvo);
missing=frigate.Struct.id;
assert.ok((await readArena(world.id)).issue,'a missing remote hull is not proof of its location');
missing='';
frigate.structAttributes!.protectedStructIndex='999';
assert.ok((await readArena(world.id)).issue,'the remote assignment must still point to this machine');
frigate.structAttributes!.protectedStructIndex=plant.Struct.index;
home.space[0]='';
assert.ok((await readArena(world.id)).issue,'the remote hull must occupy its reported slot');
home.space[0]=frigate.Struct.id;
home.status='onStation';
home.locationId=world.id;
const back=await readArena(world.id);
assert.equal(back.issue,'');
assert.deepEqual(back.structs.get(plant.Struct.id)?.structDefenders,['5-11']);
assert.notEqual(fireKey(attacker,back,salvo),locked,'a returning guard invalidates an earlier shot review');
home.space[0]='';
assert.ok((await readArena(world.id)).issue,'a local hull missing from the slots disables fire');
home.space[0]=frigate.Struct.id;
accounts[0].playerId=world.owner;
empire.players.delete(first.owner);

// A former visitor can also have registered to defend a machine here.
const former=pilot('1-4','0-4','9-401','2-4');
const departed=squad(former,'5-40',[]);
departed.locationId=former.planetId;
departed.status='onStation';
const escort=hull('5-40',1,departed);
escort.structAttributes!.protectedStructIndex=plant.Struct.index;
pilots.push(former);
units.push(escort);
plant.structDefenders!.push(escort.Struct.id);
const fleetRead=lcd.fleet;
lcd.fleet=async id=>id===departed.id?find(departed):fleetRead(id);
const oldLink=await readArena(world.id);
assert.equal(oldLink.issue,'');
assert.deepEqual(oldLink.structs.get(plant.Struct.id)?.structDefenders,['5-11']);
assert.ok(!oldLink.pilots.has(former.id) && !oldLink.structs.has(escort.Struct.id));
departed.locationId=world.id;
departed.status='away';
assert.ok((await readArena(world.id)).issue,'an unlisted fleet in this orbit requires a new scan');
lcd.fleet=fleetRead;

const shot={targetPlayerId:'1-1',targetStructId:'5-10',blocked:true,blockedByStructId:'5-11',damage:'2',
  eventAttackDefenderCounterDetail:[{counterByStructId:'5-11',counterDamage:'1'}]};
const attack={attackerPlayerId:'1-2',attackerStructId:'5-20',eventAttackShotDetail:[
  shot,{targetPlayerId:'1-3',targetStructId:'5-30',evaded:true},
]};
const receipt:LiveTx={hash:'ab'.repeat(32),height:120,time:Date.now(),events:[
  {type:'EventAttack',data:null},{type:'EventAttack',data:{eventAttackDetail:attack}},
]};
const rows=volleys(receipt,p.playerId);
assert.deepEqual(rows.map(x=>[x.from,x.to]),[['5-11','5-20'],['5-20','5-11']]);
assert.equal(rows[1].blocked,true);
assert.equal(rows[1].toLayer,undefined);
const layered=volleys({...receipt,events:[{type:'EventAttack',data:{...attack,attackerStructOperatingAmbit:'water',
  eventAttackShotDetail:[{...shot,blockedByStructOperatingAmbit:'air',targetStructOperatingAmbit:'air',
    eventAttackDefenderCounterDetail:[{counterByStructId:'5-12',counterByStructOperatingAmbit:'land'}]}]}}]},p.playerId);
assert.deepEqual(layered.map(r=>[r.fromLayer,r.toLayer]),[['land','water'],['water','air']]);
assert.match(rows[1].line,/2 damage/);
assert.deepEqual(volleys(receipt,p.playerId),rows,'receipt identifiers survive duplicate delivery');
assert.equal(volleys(receipt,'1-4').length,0);
assert.match(volleys(receipt,'1-3')[0].line,/evaded/);
assert.equal(volleys(receipt,'1-3')[0].miss,true);
assert.equal(volleys(receipt,'1-2').length,3);
assert.deepEqual(volleys({...receipt,hash:'bad'},p.playerId),[]);
assert.deepEqual(volleys({...receipt,events:[{type:'MsgStructAttack',data:attack}]},p.playerId),[]);
const stopped={...shot,eventAttackDefenderCounterDetail:[{counterByStructId:'5-11',counterDamage:'3',counterDestroyedAttacker:true}]};
const final=volleys({...receipt,events:[{type:'EventAttack',data:{...attack,eventAttackShotDetail:[stopped]}}]},p.playerId);
assert.equal(final.length,1,'a lethal guard counter cannot be followed by an invented impact');
assert.match(final[0].line,/Destroyed/);
const answered={...attack,recoilDamageToAttacker:true,recoilDamage:'1',
  planetaryDefenseCannonDamageToAttacker:true,planetaryDefenseCannonDamage:'2',planetaryDefenseCannonDamageDestroyedAttacker:true,
  eventAttackShotDetail:[{...shot,blocked:false,eventAttackDefenderCounterDetail:[]},
    {...shot,blocked:false,eventAttackDefenderCounterDetail:[],targetCountered:true,targetCounteredDamage:'1'}]};
const answer=(data:unknown)=>({type:'EventAttack',data});
const after=volleys({...receipt,events:[answer(answered)]},'1-2');
assert.equal(after.length,3,'two projectiles, one counter, no invented cannon shot');
assert.equal(after.filter(r=>r.line.includes('recoil')).length,1);
assert.match(after[2].line,/countered the attacker.*the attacker took 1 recoil \+ 2 cannon damage · Destroyed/);
const fatal={...answered,recoilDamageDestroyedAttacker:true,planetaryDefenseCannonDamageToAttacker:false};
const recoil=volleys({...receipt,events:[answer(fatal)]},'1-1');
assert.match(recoil.at(-1)!.line,/the attacker took 1 recoil damage · Destroyed$/);
const cannon=volleys({...receipt,events:[answer({...answered,recoilDamageToAttacker:false,
  planetaryDefenseCannonDamageDestroyedAttacker:false})]},'1-1');
assert.match(cannon.at(-1)!.line,/the attacker took 2 cannon damage$/);
const other={...answered,attackerPlayerId:'1-3',eventAttackShotDetail:[{targetPlayerId:'1-4',targetStructId:'5-40'}]};
assert.deepEqual(volleys({...receipt,events:[...receipt.events,answer(other)]},p.playerId),rows,
  'a separate engagement in the same transaction cannot change an earlier report');
assert.deepEqual(volleys({...receipt,events:[...receipt.events,answer({...answered,eventAttackShotDetail:[]})]},p.playerId),rows);
const two={...receipt,events:[...receipt.events,...receipt.events]};
assert.deepEqual(volleys(two,p.playerId,0),[],'malformed events still reserve their index');
assert.deepEqual(volleys(two,p.playerId,1),rows);
assert.deepEqual(volleys(two,p.playerId,3),rows.map(r=>({...r,id:r.id.replace(':1:',':3:')})));
assert.deepEqual(volleys(two,p.playerId,4),[],'unavailable event cannot replay another encounter');

// The same commander can be defending a mine and attacking a second
// world in the same block. Preserve the original event and shot numbers.
const mine={targetPlayerId:p.playerId,targetStructId:'5-1',targetStructLocationId:world.id,damage:'1'};
const mixed={...receipt,events:[answer(attack),answer({eventAttackDetail:{...attack,
  attackerStructLocationId:first.id,eventAttackShotDetail:[shot,mine]}})]};
const atHome=(data:unknown)=>volleys({...receipt,events:[answer(data)]},p.playerId,undefined,vacant);
const incoming={...attack,eventAttackShotDetail:[mine]};
const overMine=volleys(mixed,p.playerId,undefined,vacant);
assert.deepEqual(overMine.map(r=>r.id),[receipt.hash.toUpperCase()+':1:1']);
assert.deepEqual(atHome({...incoming,attackerStructLocationId:last.id}),[]);
assert.deepEqual(atHome({...incoming,attackerPlayerId:last.owner}),[]);
for (const target of [
  {...mine,targetStructLocationType:'fleet'}, {...mine,targetStructLocationId:'2-70'},
  {...mine,blocked:true,blockedByStructId:'5-11'},
  {...mine,eventAttackDefenderCounterDetail:[{counterByStructId:'5-11',counterDamage:'2'}]},
]) assert.deepEqual(atHome({...attack,eventAttackShotDetail:[target]}),[]);
assert.equal(volleys(receipt,p.playerId,undefined,field).length,2,'local guard intercepts when stationed');
assert.equal(volleys(receipt,p.playerId,undefined,vacant).length,0,'the departed fleet is elsewhere');
assert.deepEqual(volleys({...receipt,events:[answer({...attack,
  eventAttackShotDetail:[{...mine,targetPlayerId:last.owner}]})]},first.owner,undefined,vacant),[],
  'a pilot cannot claim another player’s installation in a shot');

// Use the actual live subscription and targeting state, without a socket.
Object.assign(globalThis,{window:{addEventListener(){}},document:{hidden:true}});
const { HelionTargeting }=await import('../src/screens/helionTargeting');
let scope=vacant, cancelled=0, updates=0;
class Aim extends HelionTargeting {
  protected override async scan() {this.roster=scope;}
  lock(id:string) {this.picks=[id];}
  get locks() {return this.picks;}
}
const originalTx=live.onTx;
let receive:(tx:LiveTx)=>void=()=>assert.fail('missing subscription');
live.onTx=fn=>{receive=fn;return ()=>true;};
const aim=new Aim({fresh:()=>true,volley:()=>{cancelled++;},update:()=>{updates++;}} as OrderHost);
const deployed={...p,fleet:{...home,status:'away',locationId:'2-70'}};
aim.open(deployed,'battle',{planet:world.id});
aim.lock('5-20');
receive({...receipt,height:999,hash:'ff'.repeat(32)});
assert.deepEqual([cancelled,updates,aim.locks,aim.exchange.shot],[0,0,['5-20'],undefined]);
receive(mixed);
receive(mixed);
assert.deepEqual([cancelled,updates,aim.locks,aim.exchange.shot],[1,1,[],{...overMine[0],fromLayer:'space',toLayer:'land'}],
  'a remote event cannot advance the live height fence and a mixed receipt plays its local row only once');
aim.close();
scope=field;
aim.open(attacker,'battle');
aim.lock('5-10');
const assault={attackerPlayerId:former.id,attackerStructId:'5-40',attackerStructLocationId:former.fleetId,
  eventAttackShotDetail:[{targetPlayerId:first.owner,targetStructId:'5-25',targetStructLocationId:attacker.planetId}]};
const elsewhere={...receipt,hash:'cc'.repeat(32),events:[answer(assault)]};
receive(elsewhere);
assert.deepEqual([cancelled,updates,aim.locks,aim.exchange.shot],[1,1,['5-10'],undefined]);
receive({...elsewhere,events:[answer(assault),answer(attack)]});
assert.equal(cancelled,2,'the unrelated receipt must not consume the hash');
assert.deepEqual(aim.locks,[]);
aim['received'](elsewhere,true,0);
assert.equal(aim.exchange.shot.to,'5-25','an explicit replay follows the historical event even after the fleet moved');
assert.equal(cancelled,2,'replays do not interrupt live orders');
aim.close();
live.onTx=originalTx;
console.log('ok   Bridge battlefield, fire review, incomplete scans, target filtering and confirmed volleys');
