/** An EventAttack is enough to stage the exchange. The commander snapshot
 * supplies the orbit for fleet IDs, never an outcome or a predicted order. */
import type { RawAttack, RawCounter, RawShot } from '../chain/combat';
import type { LiveTx } from '../chain/live';
import { AMBITS, AMBIT_FLAG, type Ambit, typeOf } from '../data/catalogue';
import type { Arena } from './bridgeFight';
import { validId } from './depotId';
import type { PlayerState } from './empire';

export interface HarborActor {
  id:string; pilot?:string; typeId:number; side:'home'|'visitor'; location:string; ambit?:Ambit;
  before?:number; after?:number; destroyed?:boolean;
}
export interface HarborBeat {
  id:string; from:HarborActor; to:HarborActor; guard?:HarborActor;
  kind:'shot'|'counter'|'recoil'|'cannon'|'blast';
  weapon:string; mount?:string; miss?:'evade'|'planet'; damage:number; projectiles?:number;
}

/** Trace the intended shot first. At impact, identify who actually took
 * the hit. A guard's health never belongs to the hull it protected. */
export function beatCaption(b:HarborBeat,landed:boolean,name:(actor:HarborActor,short?:boolean)=>string) {
  const hit=b.guard || b.to;
  const line=b.kind==='recoil'?name(hit):name(b.from)+' → '+name(b.to);
  if (!landed) return line;
  if (b.miss) return b.miss==='planet'?name(b.from)+' was stopped short of '+name(b.to):
    name(b.to)+' evaded '+name(b.from);
  const health=hit.before!=null && hit.after!=null ? hit.before===hit.after?'No damage':
    hit.before+'\u00a0→\u00a0'+hit.after+'\u00a0HP':b.damage+' damage'+(hit.after!=null?' · '+hit.after+' HP':'');
  const who=b.guard?name(hit)+' took the hit for '+name(b.to,!!hit.pilot && hit.pilot===b.to.pilot):line;
  return who+' · '+health+(hit.destroyed?' · Destroyed':'');
}

// The LCD sends uints as strings. Never coerce null, a blank or false to 0 HP.
function amount(value:unknown) {
  if (typeof value==='string' && /^(0|[1-9]\d{0,9})$/.test(value)) return Number(value);
  if (typeof value==='number' && Number.isSafeInteger(value) && value>=0) return value;
}
function armament(from:HarborActor,system?:string,control?:string,active?:string) {
  const mode=control || (typeof active==='string' && active.replace(/Weaponry$/,''));
  const weapon=mode==='guided' ? mode : mode==='unguided' || mode==='attackRun' ? 'unguided' : '';
  const type=typeOf(from.typeId);
  // Old receipts can omit the mount. Never infer it from the hull alone.
  const mount=system==='primaryWeapon' && type.primaryWeaponControl===weapon ? type.primary_weapon_label :
    system==='secondaryWeapon' && type.secondaryWeaponControl===weapon ? type.secondary_weapon_label : undefined;
  return {weapon,mount};
}

// The same four identity fields appear under different prefixes on the wire.
// Use the arena's pre-hit slots for raids. At home, a complete receipt
// can still identify a destroyed hull that has already left its slot.
type Role='attackerStruct'|'targetStruct'|'blockedByStruct'|'counterByStruct';
function actor(p:PlayerState,home:boolean,row:object,prefix:Role,raid?:Arena):HarborActor|undefined {
  const field=(name:string)=>(row as Record<string,unknown>)[prefix+name];
  const id=field('Id');
  if (!validId(id,'5-')) return;
  const own=p.structs.get(id);
  const known=raid?.structs.get(id)?.Struct;
  const typeId=amount(field('TypeId') ?? known?.type ?? own?.typeId);
  const location=field('LocationId') ?? known?.locationId ?? own?.locationId;
  if (!typeId || !validId(location,'9-') && !validId(location,'2-')) return;
  const category=typeOf(typeId)?.category;
  if (category!==(location.startsWith('2-')?'planet':'fleet') ||
      (field('LocationType')!=null && field('LocationType')!==category) ||
      (own && (!home || own.typeId!==typeId || own.locationId!==location))) return;
  if (raid) {
    // A pilot can be fighting in two orbits at once. Bind even a fully
    // specified receipt to a participant in this scan, including guards.
    if (!known || known.id!==id || !validId(known.owner,'1-') || known.locationId!==location || known.locationType!==category ||
        amount(known.type)!==typeId || (known.owner===p.playerId)!==home ||
        (field('OperatingAmbit')!=null && field('OperatingAmbit')!==known.operatingAmbit) ||
        (field('Slot')!=null && amount(field('Slot'))!==amount(known.slot))) return;
    if (category==='planet') {
      if (location!==raid.planet.id || known.owner!==raid.planet.owner) return;
    } else {
      const fleet=raid.fleets.find(f=>f.id===location);
      if (!fleet || fleet.owner!==known.owner || fleet.locationType!=='planet' || fleet.locationId!==raid.planet.id ||
          fleet.status!==(fleet.owner===raid.planet.owner?'onStation':'away') ||
          (home && location!==p.fleetId)) return;
    }
  } else if (home) {
    const f=p.fleet;
    if (location!==p.planetId && !(location===p.fleetId && f?.id===location && f.owner===p.playerId &&
        f.status==='onStation' && f.locationId===p.planetId && (!f.locationType || f.locationType==='planet'))) return;
  } else if (location===p.fleetId || category!=='fleet') return;
  // A surviving ship can move between impact and playback. Never fill a
  // historical gap from its current location or the replacement's slot.
  const ambit=AMBITS.find(a=>a===field('OperatingAmbit') && (typeOf(typeId).possibleAmbit & AMBIT_FLAG[a]));
  const source=prefix==='attackerStruct'?(row as RawAttack).attackerPlayerId:
    prefix==='targetStruct'?(row as RawShot).targetPlayerId:undefined;
  const pilot=known?.owner || (validId(source,'1-')?source:undefined);
  return {id,typeId,location,side:home?'home':'visitor',ambit,...(pilot?{pilot}:{})};
}

// HP loss can be smaller than the nominal damage on a finishing blow.
function hit(unit:HarborActor,damage:unknown,killed:boolean,after?:number) {
  const before=unit.before, dealt=amount(damage);
  if (killed===true) after=0;
  if (before!=null && after==null && dealt!=null) after=Math.max(0,before-dealt);
  const loss=before!=null && after!=null ? Math.max(0,before-after) : dealt ?? 0;
  return {unit:{...unit,after,destroyed:killed===true || after===0 && loss>0},loss};
}

type Shot=RawShot & {
  targetCounterWeaponSystem?:string; targetCounterWeaponControl?:string; targetCounterActiveWeaponry?:string;
  postDestructionDamageDestroyedAttacker?:boolean;
};
type Counter=RawCounter & {counterByStructWeaponSystem?:string;counterByStructWeaponControl?:string;counterByStructActiveWeaponry?:string};

export function harborBeats(p:PlayerState,tx:LiveTx):HarborBeat[] {
  const planet=p.planet?.Planet;
  if (!planet || planet.id!==p.planetId || planet.owner!==p.playerId ||
      (planet.status && !['active','0'].includes(planet.status))) return [];
  return exchange(p,tx);
}

/** A closed game can miss the last hit. Require the same home and fleet,
 * the previously observed enemy at the front, and the exact old flagship.
 * Never fetch an old ship's type or layer from the current roster. */
export function lastStand(p:PlayerState,tx:LiveTx,old:{planet:string;fleet:string;front?:string;command:string;home?:boolean}) {
  if (!old.home || !validId(old.front,'9-') || !validId(old.command,'5-') || !p.planet ||
      old.planet!==p.planetId || old.fleet!==p.fleetId || p.fleet?.commandStruct!=='' ||
      p.fleet.locationId!==p.planetId || p.planet.Planet.locationListStart) return;
  const beats=harborBeats({...p,structs:new Map(),planet:{...p.planet,
    Planet:{...p.planet.Planet,locationListStart:old.front!}}},tx);
  const fatal=beats.find(b=>b.from.location===old.front && b.to.id===old.command &&
    b.to.typeId===1 && b.to.location===old.fleet && b.to.destroyed);
  if (!fatal) return;
  const event=fatal.id.split(':')[1];
  const record=tx.events.filter(e=>e.type==='EventAttack')[Number(event)]?.data;
  const attack=(record?.eventAttackDetail ?? record) as RawAttack;
  if (!attack.eventAttackShotDetail.some(s=>s.targetStructId===old.command && s.targetPlayerId===p.playerId &&
      s.targetDestroyed===true)) return;
  return {height:tx.height,beats:beats.filter(b=>b.id.split(':')[1]===event)};
}

/** Two visiting fleets. Only a defeat in this transaction places the
 * shot over this home. Replay just the impact from the shooter's side. */
export function intervention(p:PlayerState,tx:LiveTx,old:{planet:string;front:string;raider?:string;flag?:string}) {
  const home=p.planet?.Planet;
  if (!home || home.id!==old.planet || home.owner!==p.playerId || old.planet!==p.planetId ||
      home.locationListStart===old.front || !old.flag || !old.raider || old.raider===p.playerId ||
      !Number.isSafeInteger(tx.height) || tx.height<=0 || !/^[\da-f]{64}$/i.test(tx.hash)) return;
  let defeated=false,index=-1,beat:HarborBeat|undefined;
  for (const {type,data} of tx.events) {
    if (type==='EventRaid') {
      const r=data?.eventRaidDetail ?? data;
      if (r?.fleetId!==old.front) continue;
      if (defeated || r.planetId!==old.planet || !['attackerDefeated','1'].includes(String(r.status))) return;
      defeated=true;
    }
    if (type!=='EventAttack') continue;
    index++;
    const a=(data?.eventAttackDetail ?? data) as RawAttack;
    if (!Array.isArray(a?.eventAttackShotDetail)) return;
    for (const s of a.eventAttackShotDetail) {
      if (s?.targetDestroyed!==true || s.targetStructId!==old.flag &&
          !(s.targetStructLocationId===old.front && amount(s.targetStructTypeId)===1)) continue;
      const from=actor(p,false,a,'attackerStruct'),to=actor(p,false,s,'targetStruct');
      const hp=amount(s.targetHealthBefore),damage=amount(s.damage),before=amount(a.attackerHealthBefore);
      if (beat || a.eventAttackShotDetail.length!==1 || a.attackerStructLocationType!=='fleet' || s.targetStructLocationType!=='fleet' ||
          !from?.pilot || !from.ambit || from.pilot===p.playerId || from.pilot===old.raider ||
          from.location===old.front || from.id===old.flag || !to?.ambit || to.typeId!==1 ||
          to.id!==old.flag || to.location!==old.front || to.pilot!==old.raider ||
          !before || !hp || !damage || damage<hp || amount(s.targetHealthAfter)!==0 ||
          s.blocked || s.evaded || s.evadedByPlanetaryDefenses) return;
      beat={id:tx.hash.toUpperCase()+':'+index+':0',kind:'shot',damage:hp,
        from:{...from,side:'home',before},
        to:{...to,before:hp,after:0,destroyed:true},...armament(from,a.weaponSystem,a.weaponControl,a.activeWeaponry)};
    }
  }
  if (defeated && beat) return {height:tx.height,beats:[beat],visitors:true};
}

/** Sides follow the camera's pilot. In a raid, home means the pilot's
 * expedition and visitor includes the defending planet and its guns. */
export function raidBeats(f:Arena,p:PlayerState,tx:LiveTx):HarborBeat[] {
  const w=f.planet, me=f.pilots.get(p.playerId);
  if (f.issue || !validId(w.id,'2-') || !validId(w.owner,'1-') || !['active','0'].includes(w.status) ||
      w.id===p.planetId || w.owner===p.playerId || !validId(p.fleetId,'9-') ||
      !me || me.id!==p.playerId || me.fleetId!==p.fleetId || me.planetId!==p.planetId ||
      (p.target && (p.target.Planet.id!==w.id || p.target.Planet.owner!==w.owner))) return [];
  for (const fleet of [p.fleet,f.fleets.find(x=>x.id===p.fleetId)]) {
    if (!fleet || fleet.id!==p.fleetId || fleet.owner!==p.playerId || fleet.status!=='away' ||
        fleet.locationType!=='planet' || fleet.locationId!==w.id) return [];
  }
  return exchange(p,tx,f);
}

function exchange(p:PlayerState,tx:LiveTx,raid?:Arena):HarborBeat[] {
  const out:HarborBeat[]=[], planet=raid?.planet ?? p.planet?.Planet;
  if (!planet || !validId(p.planetId,'2-') || !validId(p.playerId,'1-') || !Array.isArray(tx.events) ||
      !Number.isSafeInteger(tx.height) || tx.height<=0 || typeof tx.hash!=='string' || !/^[\da-f]{64}$/i.test(tx.hash)) return out;
  const owner=(id:string,reported:string)=>{
    if (!raid) return reported;
    const pilot=raid.structs.get(id)?.Struct.owner;
    return reported==null || reported===pilot ? pilot : undefined;
  };
  let event=0;
  for (const e of tx.events) {
    if (e?.type!=='EventAttack') continue;
    const prefix=tx.hash.toUpperCase()+':'+(event++)+':', start=out.length;
    const a=(e.data?.eventAttackDetail ?? e.data) as RawAttack;
    if (!Array.isArray(a?.eventAttackShotDetail)) continue;
    const attacker=owner(a.attackerStructId,a.attackerPlayerId);
    if (!validId(attacker,'1-')) continue;
    const incoming=attacker!==p.playerId;
    const shooter=actor(p,!incoming,a,'attackerStruct',raid);
    if (!shooter) continue;
    shooter.before=amount(a.attackerHealthBefore) || undefined;
    const id=()=>prefix+(out.length-start);
    let stopped=false;
    let received:HarborActor|undefined;
    const answer=(kind:HarborBeat['kind'],from:HarborActor,damage:string,killed=false,system?:string,control?:string,active?:string)=>{
      if (stopped || amount(damage)==null && killed!==true) return;
      const {unit,loss}=hit(shooter,damage,killed);
      out.push({id:id(),kind,from:{...from},to:unit,...armament(from,system,control,active),damage:loss});
      received=unit;
      shooter.before=unit.after;
      stopped=unit.destroyed;
    };
    const shots=a.eventAttackShotDetail as Shot[];
    for (let i=0;i<shots.length && !stopped;i++) {
      // A burst repeats one target. Only its last row carries the aggregate
      // damage, guard health and counterfire. Never apply each pellet twice.
      const first=i;
      while (shots[i+1] && shots[i+1].targetStructId===shots[i]?.targetStructId &&
        shots[i+1].targetPlayerId===shots[i]?.targetPlayerId) i++;
      const s=shots[i];
      const pilot=owner(s?.targetStructId,s?.targetPlayerId);
      if (!validId(pilot,'1-') || (pilot===p.playerId)!==incoming ||
          [s.blocked,s.evaded,s.evadedByPlanetaryDefenses].some(v=>v!=null && typeof v!=='boolean')) continue;
      const target=actor(p,incoming,s,'targetStruct',raid);
      if (!target || target.id===shooter.id) continue;
      if (raid && i>first && shots.slice(first,i).some(row=>!actor(p,incoming,row,'targetStruct',raid))) continue;
      const visitor=incoming?shooter:target;
      // Fleet vs fleet has no planet ID. Only the front of the local queue
      // can engage a stationed fleet. A direct hit on this pier is explicit.
      if (!raid && (incoming?target:shooter).location!==p.planetId && visitor.location!==planet.locationListStart) continue;
      const defender=(unit?:HarborActor)=>{
        if (!unit || unit.id===target.id || unit.id===shooter.id) return;
        if (!raid) return incoming || unit.location===visitor.location ? unit : undefined;
        // A docked fleet can cover the planet, but two separate fleets
        // cannot cover each other even when sharing the same orbit.
        if (unit.location===target.location || unit.location===planet.id || target.location===planet.id) return unit;
      };
      const guard=s.blocked===true ? defender(actor(p,incoming,s,'blockedByStruct',raid)) : undefined;
      const miss=s.evadedByPlanetaryDefenses===true?'planet':s.evaded===true?'evade':undefined;
      if (s.blocked && (!guard || miss)) continue;
      const counters=Array.isArray(s.eventAttackDefenderCounterDetail) ?
        (s.eventAttackDefenderCounterDetail as Counter[]).map(c=>({c,source:c && defender(actor(p,incoming,c,'counterByStruct',raid))})) : [];
      if (raid && counters.some(x=>!x.source)) continue;
      target.before=amount(s.targetHealthBefore) || undefined;
      if (guard) guard.before=amount(s.blockerHealthBefore) || undefined;
      const result=guard ? hit(guard,s.damage,s.blockerDestroyed,amount(s.blockerHealthAfter)) :
        miss ? {unit:target,loss:0} : hit(target,s.damage,s.targetDestroyed,amount(s.targetHealthAfter));
      const fire=()=>out.push({id:id(),kind:'shot',projectiles:i-first+1,from:{...shooter},to:guard?target:result.unit,
        guard:guard && result.unit,miss,damage:result.loss,...armament(shooter,a.weaponSystem,a.weaponControl,a.activeWeaponry)});
      // Evasion resolves before the guards answer. A lethal counter can
      // cancel a pending hit, but cannot erase an already recorded dodge.
      if (miss) fire();
      for (const {c,source} of counters) {
        if (source) answer('counter',source,c.counterDamage,c.counterDestroyedAttacker,
          c.counterByStructWeaponSystem,c.counterByStructWeaponControl,c.counterByStructActiveWeaponry);
        if (c?.counterDestroyedAttacker===true) { stopped=true; break; }
      }
      if (stopped) break;
      if (!miss) fire();
      if (s.postDestructionDamageToAttacker===true && result.unit.destroyed)
        answer('blast',result.unit,s.postDestructionDamage,s.postDestructionDamageDestroyedAttacker);
      if (s.targetCountered===true && (guard || !result.unit.destroyed))
        answer('counter',{...target,before:guard?target.before:result.unit.after},s.targetCounteredDamage,
          s.targetCounterDestroyedAttacker,s.targetCounterWeaponSystem,s.targetCounterWeaponControl,s.targetCounterActiveWeaponry);
    }
    // These effects resolve once for the whole attack. No cannon ID is
    // reported, so the source is the planet itself, never a guessed gun.
    if (out.length===start) continue;
    if (a.recoilDamageToAttacker===true && amount(a.recoilDamage))
      answer('recoil',shooter,a.recoilDamage,a.recoilDamageDestroyedAttacker);
    if ((raid ? !incoming : incoming) && a.planetaryDefenseCannonDamageToAttacker===true && amount(a.planetaryDefenseCannonDamage))
      answer('cannon',{id:planet.id,typeId:0,side:raid?'visitor':'home',location:planet.id},
        a.planetaryDefenseCannonDamage,a.planetaryDefenseCannonDamageDestroyedAttacker);
    // Some older receipts omit the attacker's opening HP. Its final reading
    // belongs only to the last impact on that hull.
    if (received && received.after==null) {
      received.after=amount(a.attackerHealthAfter);
      received.destroyed=received.after===0;
    }
  }
  return out;
}
