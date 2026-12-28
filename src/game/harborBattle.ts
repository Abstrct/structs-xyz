/** An EventAttack is enough to stage the exchange. The commander snapshot
 * supplies the orbit for fleet IDs, never an outcome or a predicted order. */
import type { RawAttack, RawCounter, RawShot } from '../chain/combat';
import type { LiveTx } from '../chain/live';
import { typeOf } from '../data/catalogue';
import { validId } from './depotId';
import type { PlayerState } from './empire';

export interface HarborActor {
  id:string; typeId:number; side:'home'|'visitor'; location:string;
  before?:number; after?:number; destroyed?:boolean;
}
export interface HarborBeat {
  id:string; from:HarborActor; to:HarborActor; guard?:HarborActor;
  kind:'shot'|'counter'|'recoil'|'cannon'|'blast';
  weapon:string; mount?:string; miss?:'evade'|'planet'; damage:number; projectiles?:number;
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
// An own slot can fill in omitted fields. A destroyed hull may already have
// vanished from that slot, so a complete receipt can also stand on its own.
function actor(p:PlayerState,home:boolean,row:object,prefix:'attackerStruct'|'targetStruct'|'blockedByStruct'|'counterByStruct'):HarborActor|undefined {
  const field=(name:string)=>(row as Record<string,unknown>)[prefix+name];
  const id=field('Id');
  if (!validId(id,'5-')) return;
  const own=p.structs.get(id);
  const typeId=amount(field('TypeId') ?? own?.typeId);
  const location=field('LocationId') ?? own?.locationId;
  if (!typeId || !validId(location,'9-') && !validId(location,'2-')) return;
  const category=typeOf(typeId)?.category;
  if (category!==(location.startsWith('2-')?'planet':'fleet') ||
      (field('LocationType')!=null && field('LocationType')!==category) ||
      (own && (!home || own.typeId!==typeId || own.locationId!==location))) return;
  if (home) {
    const f=p.fleet;
    if (location!==p.planetId && !(location===p.fleetId && f?.id===location && f.owner===p.playerId &&
        f.status==='onStation' && f.locationId===p.planetId && (!f.locationType || f.locationType==='planet'))) return;
  } else if (location===p.fleetId || category!=='fleet') return;
  return {id,typeId,location,side:home?'home':'visitor'};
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
  const out:HarborBeat[]=[], planet=p.planet?.Planet;
  if (!planet || planet.id!==p.planetId || planet.owner!==p.playerId ||
      (planet.status && !['active','0'].includes(planet.status)) ||
      !validId(p.planetId,'2-') || !validId(p.playerId,'1-') || !Array.isArray(tx.events) ||
      !Number.isSafeInteger(tx.height) || tx.height<=0 || typeof tx.hash!=='string' || !/^[\da-f]{64}$/i.test(tx.hash)) return out;
  let event=0;
  for (const e of tx.events) {
    if (e?.type!=='EventAttack') continue;
    const prefix=tx.hash.toUpperCase()+':'+(event++)+':', start=out.length;
    const a=(e.data?.eventAttackDetail ?? e.data) as RawAttack;
    if (!validId(a?.attackerPlayerId,'1-') || !Array.isArray(a.eventAttackShotDetail)) continue;
    const incoming=a.attackerPlayerId!==p.playerId;
    const shooter=actor(p,!incoming,a,'attackerStruct');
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
      if (!validId(s?.targetPlayerId,'1-') || (s.targetPlayerId===p.playerId)!==incoming ||
          [s.blocked,s.evaded,s.evadedByPlanetaryDefenses].some(v=>v!=null && typeof v!=='boolean')) continue;
      const target=actor(p,incoming,s,'targetStruct');
      if (!target || target.id===shooter.id) continue;
      const visitor=incoming?shooter:target;
      // Fleet vs fleet has no planet ID. Only the front of the local queue
      // can engage a stationed fleet. A direct hit on this pier is explicit.
      if ((incoming?target:shooter).location!==p.planetId && visitor.location!==planet.locationListStart) continue;
      const defender=(unit?:HarborActor)=>unit && unit.id!==target.id && unit.id!==shooter.id &&
        (incoming || unit.location===visitor.location) ? unit : undefined;
      const guard=s.blocked===true ? defender(actor(p,incoming,s,'blockedByStruct')) : undefined;
      const miss=s.evadedByPlanetaryDefenses===true?'planet':s.evaded===true?'evade':undefined;
      if (s.blocked && (!guard || miss)) continue;
      target.before=amount(s.targetHealthBefore) || undefined;
      if (guard) guard.before=amount(s.blockerHealthBefore) || undefined;
      const result=guard ? hit(guard,s.damage,s.blockerDestroyed,amount(s.blockerHealthAfter)) :
        miss ? {unit:target,loss:0} : hit(target,s.damage,s.targetDestroyed,amount(s.targetHealthAfter));
      const fire=()=>out.push({id:id(),kind:'shot',projectiles:i-first+1,from:{...shooter},to:guard?target:result.unit,
        guard:guard && result.unit,miss,damage:result.loss,...armament(shooter,a.weaponSystem,a.weaponControl,a.activeWeaponry)});
      // Evasion resolves before the guards answer. A lethal counter can
      // cancel a pending hit, but cannot erase an already recorded dodge.
      if (miss) fire();
      if (Array.isArray(s.eventAttackDefenderCounterDetail)) for (const c of s.eventAttackDefenderCounterDetail as Counter[]) {
        const source=c && defender(actor(p,incoming,c,'counterByStruct'));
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
    if (incoming && a.planetaryDefenseCannonDamageToAttacker===true && amount(a.planetaryDefenseCannonDamage))
      answer('cannon',{id:p.planetId,typeId:0,side:'home',location:p.planetId},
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
