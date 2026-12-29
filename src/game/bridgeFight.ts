/** A bridge battle uses the planet map's combat rules. The roster can tell
 * us where to look, but only fresh LCD reads can authorize a selection. */
import type { RawAttack, RawShot } from '../chain/combat';
import { gridRecord, lcd, type PlanetAttributes, type RawFleet, type RawPlanet, type RawPlayer, type StructFull } from '../chain/lcd';
import type { LiveTx } from '../chain/live';
import { AMBITS, COMMAND_SHIP_ID, hasWeapon, typeOf, weaponField, WEAPON_SYSTEMS, type WeaponSystem } from '../data/catalogue';
import { attackBlock, readyBlock, type Field } from '../screens/planetActions';
import type { TxJob } from '../wallet/queue';
import { controls, currentReading } from './bridge';
import { validId } from './depotId';
import { empire, type PlayerState } from './empire';
import { gridAmount, knownLoad, powered, readPower, readPrimary, readStation } from './gridPower';
import { ordersFor } from './landfall';
import { machineName, pilotName } from './helionNames';
import { friendlyRoster } from './targets';

export const lostContact=['Signal lost','Choose a target when the fleet reports back.'] as const;

export interface Arena extends Field {
  pilots: Map<string, RawPlayer>;
  attributes: PlanetAttributes;
  storedOre?:string;
  defenderAway?:boolean;
  /** Minimum station share for this pilot to respond on this reading. */
  needs?:Map<string,bigint>;
  lastActions: Map<string, number>;
  /** Start of the scan, so a delayed response cannot refresh old positions. */
  readAt: number;
  /** A partial scan can be inspected but cannot be used to fire. */
  issue: string;
}
export type Salvo = { kind:'fire'; id:string; weapon:WeaponSystem; targets:string[] };

// An orbit can include several stations, and a single station can feed
// several pilots with different loads. Invalidate an aim only if the final
// share in a receipt changes who can answer it. Never use it to arm a shot.
export class DefenseGrid {
  private latest=new Map<string,{height:number,share:bigint,until:number}>();
  private switches=new Map<string,{height:number,on:boolean,until:number}>();
  pending=false;
  receive(f:Arena|undefined,tx:LiveTx) {
    if (!f) return false;
    let changed=false;
    const seen=new Set<string>();
    for (let i=tx.events.length-1;i>=0;i--) {
      const e=tx.events[i], g=e?.type==='EventGrid' && gridRecord(e.data);
      // A machine can start or stop without changing the station share.
      // Treat the final online bit as a reason to rescan, never as a lock.
      if (e?.type==='EventStructAttribute') {
        const r=e.data?.structAttributeRecord ?? e.data;
        const id=/^1-(5-[1-9]\d*)$/.exec(r?.attributeId)?.[1];
        if (!id || seen.has(id) || !/^\d{1,5}$/.test(r?.value)) continue;
        const a=f.structs.get(id)?.structAttributes, old=this.switches.get(id);
        if (!a || old && tx.height<old.height) continue;
        seen.add(id);
        const on=!!(Number(r.value)&4);
        let until=old?.until || 0;
        if (on!==(until?old!.on:!!a.isOnline)) {
          this.pending=changed=true;
          until=Date.now()+9000;
        }
        this.switches.set(id,{height:tx.height,on,until});
        continue;
      }
      if (!f.needs || !g || g.field!=='connectionCapacity' || !gridAmount(g.value)) continue;
      const id=g.objectId, old=this.latest.get(id);
      if (seen.has(id) || old && tx.height<old.height) continue;
      seen.add(id);
      const share=BigInt(g.value);
      let until=old?.until || 0;
      for (const [pilot,need] of f.needs) {
        if (f.pilots.get(pilot)?.substationId!==id) continue;
        if ((share>=need)!==(old?.until ? old.share>=need : f.power?.get(pilot))) {
          this.pending=changed=true;
          until=Date.now()+9000;
        }
        this.latest.set(id,{height:tx.height,share,until});
      }
    }
    return changed;
  }
  scan(f:Arena) {
    // A slow first read may still predate the event. Check the new
    // formation's loads. After a gap, trust a wholly new scan over an
    // old event, since a later correction could have gone unheard.
    for (const [id,g] of this.latest) {
      let present=false;
      for (const [pilot,p] of f.pilots) {
        if (p.substationId!==id) continue;
        present=true;
        const need=f.needs?.get(pilot);
        if (g.until>f.readAt && (need==null ? !f.power?.has(pilot) : (g.share>=need)!==f.power?.get(pilot))) return false;
      }
      if (!present) this.latest.delete(id);
    }
    for (const [id,s] of this.switches) {
      const a=f.structs.get(id)?.structAttributes;
      if (!a || a.isDestroyed) this.switches.delete(id);
      else if (s.until>f.readAt && !!a.isOnline!==s.on) return false;
    }
    for (const s of this.switches.values()) s.until=0;
    for (const g of this.latest.values()) g.until=0;
    this.pending=false;
    return true;
  }
}

const ship = (id:unknown) => validId(id,'5-');
const pilot = (id:unknown) => validId(id,'1-');
const fleet = (id:unknown) => validId(id,'9-');
const planet = (id:unknown) => validId(id,'2-');
const active = (p:RawPlanet) => p.status === 'active' || p.status === '0';

/** Walk the chain's queue. Never invent the home fleet from the player's
 * number or fill a gap with a cached ship from a different block. */
export async function readArena(planetId:string, signal?:AbortSignal, previous?:Arena):Promise<Arena> {
  signal?.throwIfAborted();
  if (!planet(planetId)) throw Error('Invalid planet.');
  const readAt = Date.now();
  // On a return trip the last formation can suggest request addresses,
  // never answers. Start those reads together. Only consume them where
  // the new planet, pilot and visitor chain independently name each ID.
  const hint=previous && !previous.issue && previous.planet.id===planetId &&
    previous.readAt<=readAt && readAt-previous.readAt<60_000 ? previous : undefined;
  const resident=hint?.planet.owner, guard=resident && hint?.pilots.get(resident)?.fleetId;
  const front=hint?.planet.locationListStart;
  // Count power checks and remote escorts against the same six connections
  // as the hulls. Release one before scheduling a dependent lookup.
  const waiting:(()=>void)[]=[];
  let free=6;
  async function request<T>(start:()=>Promise<T>) {
    if (free) free--;
    else await new Promise<void>(resolve=>waiting.push(resolve));
    try { signal?.throwIfAborted(); return await start(); }
    finally { if (waiting.length) waiting.shift()!(); else free++; }
  }
  // A shared station gets one fresh reading for everyone in this scan.
  // Target review and signing each start their own scan.
  const shares=new Map<string,ReturnType<typeof readStation>>();
  const source={
    readStation(id:string,cancel?:AbortSignal) {
      if (!shares.has(id)) shares.set(id,request(()=>readStation(id,cancel)));
      return shares.get(id)!;
    },
    readPrimary:(id:string,mw:bigint,cancel?:AbortSignal)=>mw?request(()=>readPrimary(id,mw,cancel)):Promise.resolve(0n),
  };
  let deadline:AbortSignal|undefined;
  const powerSignal=(cancel?:AbortSignal)=>{
    const limit=deadline??=AbortSignal.timeout(1200);
    return cancel && AbortSignal.any?AbortSignal.any([cancel,limit]):limit;
  };
  // The outgoing visitor may no longer answer. Only wait for lookups
  // named by today's formation and release the others with the scan.
  const look=hint?new AbortController():undefined;
  const stop=()=>{
    signal?.removeEventListener('abort',stop);
    look?.abort();
  };
  if (look) signal?.addEventListener('abort',stop,{once:true});
  const snapshot=request(()=>lcd.planet(planetId,signal));
  const host=pilot(resident)?request(()=>lcd.player(resident!,look?.signal)).catch(()=>undefined):undefined;
  const station=fleet(guard)?request(()=>lcd.fleet(guard!,look?.signal)).catch(()=>undefined):undefined;
  const leader=fleet(front) && front!==guard?request(()=>lcd.fleet(front!,look?.signal)).catch(()=>undefined):undefined;
  // The sixth connection can check a second visitor in the same round.
  // Only the fresh forward and backward links decide whether it belongs.
  const behind=front && hint?.fleets.find(f=>f.id===front)?.locationListBackward;
  const second=fleet(behind) && behind!==guard && behind!==front?
    request(()=>lcd.fleet(behind!,look?.signal)).catch(()=>undefined):undefined;
  const supply=resident && hint?.pilots.get(resident)?.substationId;
  if (resident!==empire.commander?.playerId && supply && validId(supply,'4-'))
    void source.readStation(supply,powerSignal(look?.signal)).catch(()=>{});
  const {Planet:w,planetAttributes}=await snapshot.catch(error=>{stop();throw error;});
  if (signal?.aborted || !w || w.id !== planetId || !pilot(w.owner)) {
    stop();
    signal?.throwIfAborted();
    throw Error('Could not verify the planet and its owner.');
  }
  const power=new Map<string,boolean>();
  let residentPower:Promise<void>|undefined;
  const field:Arena = { planet:w, pilots:new Map(), power, lastActions:new Map(), attributes:planetAttributes || {}, readAt,
    fleets:[], structs:new Map(), issue:active(w) ? '' : 'This planet is no longer active.' };
  const partial = (reason:string) => { field.issue ||= reason; };
  async function read<T>(task:()=>Promise<T>) {
    try {
      const result = await request(task);
      signal?.throwIfAborted();
      return result;
    } catch {
      signal?.throwIfAborted();
      partial('A radar contact is unclear. Scan again.');
    }
  }
  async function commander(id:string, fleetId?:string) {
    const report = id===resident ? await host : await read(()=>lcd.player(id,signal));
    const p = report?.Player;
    if (!p || p.id !== id || typeof p.fleetId !== 'string' || (fleetId && p.fleetId !== fleetId) ||
        (!fleetId && p.planetId !== planetId) || (p.guildId !== '' && !validId(p.guildId,'0-'))) {
      partial('Could not identify the pilot.');
      return;
    }
    field.pilots.set(id,p);
    if (id===w.owner) field.storedOre=report.gridAttributes?.ore;
    const last = report.gridAttributes?.lastAction;
    if (last != null) field.lastActions.set(id,Number(last));
    // ReadinessCheck tests the pilot's power independently of a hull's
    // online bit. Overlap the resident's check with fleet and hull reads.
    const g=report.gridAttributes, local=empire.commander;
    if (local?.playerId===id && currentReading(local)) {
      if (!local.gridPending) power.set(id,local.online);
    } else if (g && knownLoad(g) && gridAmount(g.capacity) && (!p.substationId || validId(p.substationId,'4-'))) {
      // One budget for the whole orbit, including later visitors. A slow
      // station can delay the scan only for the remainder of this window.
      const check=readPower(report,powerSignal(signal),source).then(grid=>{
        if (grid.gridPending) return;
        power.set(id,powered(grid));
        if (p.substationId) (field.needs??=new Map()).set(id,grid.load+grid.structsLoad-grid.capacity);
      },()=>{});
      if (fleetId) await check;
      else residentPower=check;
    }
    return p;
  }
  const formation=(id:string)=>id===guard?station:id===front?leader:id===behind?second:read(()=>lcd.fleet(id,signal));
  async function home() {
    const owner = await commander(w.owner);
    if (!owner?.fleetId) return;
    const f = fleet(owner.fleetId) ? await formation(owner.fleetId) : undefined;
    if (!f || f.id !== owner.fleetId || f.owner !== owner.id || f.locationType !== 'planet' ||
        !planet(f.locationId) || f.status !== (f.locationId === planetId ? 'onStation' : 'away')) {
      partial('The home fleet changed during the scan.');
      return;
    }
    return f;
  }
  async function visitors() {
    const queue: RawFleet[] = [];
    const owners = new Set([w.owner]);
    const seen = new Set<string>();
    const count = w.locationListCount ? Number(w.locationListCount) : undefined;
    let next = w.locationListStart;
    while (next) {
      if (!fleet(next) || seen.has(next) || (count != null && queue.length >= count)) {
        partial('Could not verify the full visitor queue.');
        break;
      }
      seen.add(next);
      const f = await formation(next);
      if (!f || f.id !== next || !pilot(f.owner) || owners.has(f.owner) || f.status !== 'away' ||
          f.locationType !== 'planet' || f.locationId !== planetId ||
          (f.locationListForward || '') !== (queue.at(-1)?.id || '')) {
        partial('The visitor queue changed during the scan.');
        break;
      }
      queue.push(f);
      owners.add(f.owner);
      next = f.locationListBackward;
    }
    if ((count != null && count !== queue.length) ||
        (w.locationListLast && w.locationListLast !== queue.at(-1)?.id))
      partial('The visitor count changed during the scan.');
    return queue;
  }
  const [homeFleet, queue] = await Promise.all([home(),visitors()]).catch(error=>{stop();throw error;});
  signal?.throwIfAborted();
  field.defenderAway=homeFleet?.status==='away';
  field.fleets = homeFleet?.locationId === planetId ? [homeFleet,...queue] : queue;
  const slots = new Map<string,{where:RawFleet | RawPlanet; ambit?:string; slot?:number}>();
  function add(id:string, where:RawFleet | RawPlanet, ambit?:string, slot?:number) {
    if (!id) return;
    if (!ship(id) || slots.has(id)) partial('The formation changed. Scan again.');
    else slots.set(id,{where,ambit,slot});
  }
  for (const c of [w,...field.fleets]) {
    if ('commandStruct' in c) add(c.commandStruct,c);
    for (const ambit of AMBITS) {
      const list = c[ambit];
      if (!Array.isArray(list)) { partial('The formation is incomplete.'); continue; }
      list.forEach((id,i)=>add(id,c,ambit,i));
    }
  }
  // Bound concurrent requests and preserve slot order despite different
  // response times. Aborting a scan stops work that has not started yet.
  const work = [
    ...queue.map(f=>async()=>{await commander(f.owner,f.id);}),
    ...[...slots].map(([id,{where,ambit,slot}])=>async()=>{
      const record = await read(()=>lcd.struct(id,signal));
      const s = record?.Struct, flags = record?.structAttributes;
      if (!record || !s || s.id !== id || !flags || s.owner !== where.owner || s.locationId !== where.id ||
          s.locationType !== (where === w ? 'planet' : 'fleet') || !AMBITS.some(a=>a === s.operatingAmbit) ||
          (ambit ? s.operatingAmbit !== ambit || Number(s.slot) !== slot : Number(s.type) !== COMMAND_SHIP_ID) ||
          typeOf(s.type)?.category !== s.locationType || (record.structDefenders && !Array.isArray(record.structDefenders))) {
        partial('A unit moved during the scan.');
        return;
      }
      // Older replies omit derived booleans. The raw status also carries
      // stealth, which affects cross-layer visibility while picking.
      if (flags.status != null) {
        const status = Number(flags.status);
        if (!Number.isSafeInteger(status) || status < 0) partial('A unit’s status is unknown.');
        else for (const [key,mask] of [['isBuilt',2],['isOnline',4],['isHidden',16],['isDestroyed',32]] as const) {
          if (flags[key] != null && flags[key] !== !!(status & mask)) partial('A unit changed during the scan.');
          flags[key] = !!(status & mask);
        }
      }
      field.structs.set(id,record);
    }),
  ];
  async function scan(tasks:(()=>Promise<void>)[]) {
    let cursor = 0;
    await Promise.all(Array.from({length:Math.min(tasks.length,6)}, async()=>{
      while (cursor < tasks.length) {
        signal?.throwIfAborted();
        await tasks[cursor++]();
      }
    }));
    signal?.throwIfAborted();
  }
  await Promise.all([scan(work),residentPower]).finally(stop);
  signal?.throwIfAborted();

  // A planet's defense links persist after fleets sail away. The keeper's
  // IsProtecting check skips these guards. Only omit a verified remote hull,
  // never a local slot whose read failed or an unaccounted-for visitor.
  const remote = new Map<string,Promise<RawFleet|undefined>>();
  async function elsewhere(id:string,owner:string) {
    if (homeFleet?.id===id) return homeFleet;
    if (field.pilots.has(owner) || field.fleets.some(f=>f.id===id)) return;
    const [f,report] = await Promise.all([read(()=>lcd.fleet(id,signal)),read(()=>lcd.player(owner,signal))]);
    const pilot=report?.Player;
    if (!f || !pilot || pilot.id!==owner || pilot.fleetId!==id || !planet(pilot.planetId) ||
        f.status!==(f.locationId===pilot.planetId?'onStation':'away')) return;
    return f;
  }
  async function departed(id:string,ward:string) {
    const guard=await read(()=>lcd.struct(id,signal));
    const s=guard?.Struct, a=guard?.structAttributes;
    const status=Number(a?.status);
    if (!s || s.id!==id || !a || a.protectedStructIndex!==ward.slice(2) || !pilot(s.owner) ||
        !Number.isSafeInteger(status) || !(status&2) || (status&(32|256)) || a.isDestroyed || a.isShippedOut ||
        s.locationType!=='fleet' || !fleet(s.locationId) || !typeOf(s.type)?.canDefend) return false;
    if (!remote.has(s.locationId)) remote.set(s.locationId,elsewhere(s.locationId,s.owner));
    const f=await remote.get(s.locationId);
    if (!f || f.id!==s.locationId || f.owner!==s.owner || f.locationType!=='planet' ||
        !planet(f.locationId) || f.locationId===planetId) return false;
    const ambit=AMBITS.find(a=>a===s.operatingAmbit);
    return !!ambit && (Number(s.type)===COMMAND_SHIP_ID ? f.commandStruct===id :
      /^\d+$/.test(s.slot) && f[ambit]?.[Number(s.slot)]===id);
  }
  const extra:(()=>Promise<void>)[]=[];
  const absent=new Set<string>();
  for (const [id,s] of field.structs) for (const guard of s.structDefenders || []) {
    if (slots.has(guard)) continue;
    if (!ship(guard) || s.Struct.locationType!=='planet' || absent.has(guard)) {
      partial('A guard is missing from the scan.');
      continue;
    }
    absent.add(guard);
    extra.push(async()=>{
      if (!await departed(guard,id)) partial('We lost sight of an escort. Scan again.');
    });
  }
  if (!field.issue && extra.length) await scan(extra);
  const result = new Map<string,StructFull>();
  for (const id of slots.keys()) {
    const s = field.structs.get(id);
    if (!s) continue;
    result.set(id,!field.issue && absent.size && s.structDefenders ?
      {...s,structDefenders:s.structDefenders.filter(guard=>!absent.has(guard))} : s);
  }
  field.structs = result;
  return field;
}

export function friendly(p:PlayerState,f:Field,ownerId:string,linked=friendlyRoster()):boolean {
  const owner = (f as Partial<Arena>).pilots?.get(ownerId);
  return ownerId === p.playerId || !owner || owner.id !== ownerId ||
    (!!p.guildId && p.guildId === owner.guildId) || linked(ownerId,owner.guildId);
}

/** Never invite a lock which review would veto for risking an ally.
 * Take one roster per preview, even for a vault with many helpers. */
export function aimRules(p:PlayerState,f:Field) {
  const linked=friendlyRoster();
  const ally=(id:string)=>friendly(p,f,f.structs.get(id)?.Struct.owner || '',linked);
  return {ally,blocked(shooter:string,target:string,w:WeaponSystem) {
    if (ally(target)) return 'Friendly pilot';
    return attackBlock(f,shooter,target,w) || (f.structs.get(target)?.structDefenders?.some(ally)?'Friendly guard':null);
  }};
}

function placed(f:Field,id:string) {
  const record = f.structs.get(id);
  if (!record || record.Struct.id !== id) return false;
  const {Struct:s,structAttributes:a} = record, hull = typeOf(s.type);
  const loc = s.locationType === 'planet' ? f.planet : f.fleets.find(x=>x.id === s.locationId);
  const layer = AMBITS.find(x=>x === s.operatingAmbit);
  if (!hull || !layer || !loc || loc.id !== s.locationId || loc.owner !== s.owner ||
      hull.category !== s.locationType || !a || a.isShippedOut || Number(a.status) & 256) return false;
  if (hull.id === COMMAND_SHIP_ID) return 'commandStruct' in loc && loc.commandStruct === id;
  return loc[layer]?.[Number(s.slot)] === id;
}

/** At signing, pass the other jobs only. The order under review does not
 * compete with itself for charge. */
export function fireBlock(p:PlayerState,f:Field,o:Salvo,jobs:TxJob[]):string {
  if (!controls(p)) return 'Only the active commander can fire.';
  const arena = f as Partial<Arena>;
  if (!currentReading(p) || !arena.readAt || Date.now()-arena.readAt >= 60_000 || arena.readAt > Date.now()+1000)
    return 'Refresh the battlefield and commander before firing.';
  if (arena.issue) return arena.issue;
  const me = arena.pilots?.get(p.playerId);
  if (!me || me.id !== p.playerId || me.fleetId !== p.fleetId || me.planetId !== p.planetId ||
      me.guildId !== p.guildId || !active(f.planet)) return 'Commander or planet changed. Refresh the battlefield.';
  const last = arena.lastActions?.get(p.playerId);
  if (last != null && last !== p.lastAction) return 'The charge reading changed. Refresh before firing.';
  if (o.kind !== 'fire' || !ship(o.id) || !WEAPON_SYSTEMS.includes(o.weapon)) return 'Choose a weapon.';
  const a = f.structs.get(o.id), own = p.structs.get(o.id);
  if (!a || !placed(f,o.id) || a.Struct.owner !== p.playerId || own?.id !== o.id ||
      own.locationId !== a.Struct.locationId || own.typeId !== Number(a.Struct.type) ||
      own.ambit !== a.Struct.operatingAmbit || own.type?.id !== own.typeId) return 'Select one of your current ships.';
  const here = f.fleets.find(x=>x.id === p.fleetId);
  if (!here || here.owner !== p.playerId || a.Struct.locationType !== 'fleet' || a.Struct.locationId !== p.fleetId ||
      p.fleet?.id !== here.id || p.fleet.owner !== p.playerId || p.fleet.status !== here.status ||
      p.fleet.commandStruct !== here.commandStruct || p.fleet.locationId !== f.planet.id || here.locationId !== f.planet.id)
    return 'Your fleet is no longer in this orbit.';
  const why = readyBlock(a,p);
  if (why) return why;
  if (!own.built || !own.online || own.destroyed || own.status & (32|256) ||
      Number(a.structAttributes?.status) & 32 || !(Number(a.structAttributes?.health) > 0))
    return 'Waiting for the ship to report ready.';
  const hull = typeOf(a.Struct.type);
  if (!hull || !hasWeapon(hull,o.weapon)) return 'That weapon is unavailable.';
  const count = weaponField(hull,o.weapon,'Targets') || 1;
  if (!Array.isArray(o.targets) || new Set(o.targets).size !== o.targets.length) return 'Choose distinct targets.';
  if (o.targets.length !== count) return 'Choose '+count+' target'+(count === 1 ? '.' : 's.');
  for (const id of o.targets) {
    const target = f.structs.get(id)?.Struct;
    if (!ship(id) || !target || !placed(f,id)) return 'The target has left the battlefield.';
    if (friendly(p,f,target.owner)) return 'Choose a verified target outside your fleet and guild.';
    const reason = attackBlock(f,o.id,id,o.weapon);
    if (reason) return reason;
    const victim = f.structs.get(id)!;
    if (Number(victim.structAttributes?.status) & 32 || !(Number(victim.structAttributes?.health) > 0) ||
        victim.structDefenders?.some(guard=>!placed(f,guard))) return 'Check the target and its guards again.';
    if (victim.structDefenders?.some(guard=>friendly(p,f,f.structs.get(guard)!.Struct.owner)))
      return 'A friendly guard could intercept this shot.';
  }
  if (ordersFor(p,jobs).some(j=>j.lane === 'action' ||
      j.msgs.some(m=>/\.(MsgStruct\w+|MsgFleetMove|MsgFleetDepot\w+|MsgPlanetExplore|MsgPlanetRaidComplete)$/.test(m.typeUrl))))
    return 'Wait for the previous order to settle.';
  const cost = Number(weaponField(hull,o.weapon,'Charge'));
  const charge = empire.charge(p);
  if (!Number.isSafeInteger(charge) || charge < cost) return 'Requires '+cost+' charge.';
  return '';
}

/** Bind the review to the orbit, pilots and combat facts. Advancing a
 * block, updating a portrait or earning charge does not change a choice. */
export function combatFacts(f:Field) {
  const arena = f as Partial<Arena>, w = f.planet;
  const actors = [...(arena.pilots?.keys() || [])].sort().map(id=>{
    const a = arena.pilots!.get(id)!;
    return [id,a.id,a.guildId,a.planetId,a.fleetId,a.primaryAddress,f.power?.get(id)];
  });
  const units = [...f.structs.keys()].sort().map(id=>{
    const {Struct:s,structAttributes:x,structDefenders:guards} = f.structs.get(id)!;
    return [id,s.id,s.owner,s.type,s.locationType,s.locationId,s.operatingAmbit,s.slot,
      x?.health,x?.status,x?.isBuilt,x?.isOnline,x?.isHidden,x?.isDestroyed,x?.isLocked,x?.protectedStructIndex,guards || []];
  });
  return [
    w.id,w.status,w.owner,w.locationListStart,w.locationListLast,w.locationListCount,w.locationListExtra,AMBITS.map(a=>w[a]),
    Object.entries(arena.attributes || {}).filter(([key])=>!key.startsWith('ore') && !key.startsWith('blockStartOre')).sort(),
    f.fleets.map(x=>[x.id,x.owner,x.status,x.locationType,x.locationId,x.locationListForward,x.locationListBackward,
      x.commandStruct,AMBITS.map(a=>x[a])]),
    arena.issue,actors,units,
  ];
}

export function fireKey(p:PlayerState,f:Field,o:Salvo):string {
  return JSON.stringify([
    o.kind,o.id,o.weapon,o.targets,p.playerId,p.account,p.address,p.planetId,p.fleetId,p.guildId,p.lastAction,p.online,
    ...combatFacts(f),
  ]);
}

export type Volley = { id:string; from:string; to:string; fromLayer?:string; toLayer?:string; blocked?:boolean; miss?:boolean; line:string };

/** EventAttack rows are receipts, including misses, guard interceptions
 * and counters. A historical replay has no present-day arena constraint. */
export function volleys(tx:LiveTx, playerId:string, onlyEvent?:number, arena?:Arena):Volley[] {
  const rows:Volley[] = [];
  const unit=(id:string,type:string,fallback:string)=>typeOf(type || arena?.structs.get(id)?.Struct.type || 0)?.defaultCosmeticName || machineName(id,undefined,fallback);
  if (!pilot(playerId) || typeof tx.hash!=='string' || !/^[\da-f]{64}$/i.test(tx.hash) || !Array.isArray(tx.events)) return rows;
  // A commander can be fighting over two planets in one transaction.
  // readArena already checked the slots and each fleet's actual orbit.
  // A short receipt can use that roster, but must never contradict it.
  const here=(row:object,prefix:string,owner?:string)=>{
    if (!arena) return true;
    const get=(key:string)=>(row as Record<string,unknown>)?.[prefix+key];
    const id=get('Id'), s=typeof id==='string' && arena.structs.get(id)?.Struct;
    return !!s && (!owner || owner===s.owner) && (get('LocationId') ?? s.locationId)===s.locationId &&
      (get('LocationType') ?? s.locationType)===s.locationType;
  };
  let index = 0;
  for (const event of tx.events) {
    if (event?.type !== 'EventAttack') continue;
    const n=index++;
    if (onlyEvent!==undefined && n!==onlyEvent) continue;
    const key = tx.hash.toUpperCase()+':'+n;
    const a = (event.data?.eventAttackDetail ?? event.data) as RawAttack | null;
    if (!a || !pilot(a.attackerPlayerId) || !ship(a.attackerStructId) || !Array.isArray(a.eventAttackShotDetail) ||
        !here(a,'attackerStruct',a.attackerPlayerId)) continue;
    const from = a.attackerStructId, start = rows.length;
    const gun=unit(from,a.attackerStructTypeId,'');
    const attacker=gun ? (a.attackerPlayerId===playerId && empire.commander?.playerId===playerId?'Your ':
      pilotName(a.attackerPlayerId,'') ? pilotName(a.attackerPlayerId)+'’s ' : 'Attacking ')+gun : 'the attacker';
    const fromLayer=AMBITS.find(x=>x===a.attackerStructOperatingAmbit);
    a.eventAttackShotDetail.forEach((shot:RawShot,i)=>{
      if (!pilot(shot?.targetPlayerId) || !ship(shot.targetStructId) ||
          (a.attackerPlayerId !== playerId && shot.targetPlayerId !== playerId)) return;
      if (!here(shot,'targetStruct',shot.targetPlayerId) || (shot.blocked && !here(shot,'blockedByStruct')) ||
          (Array.isArray(shot.eventAttackDefenderCounterDetail) &&
            shot.eventAttackDefenderCounterDetail.some(c=>!here(c,'counterByStruct')))) return;
      const id = key+':'+i;
      const outcome = (amount:string, destroyed:boolean) =>
        (/^\d{1,10}$/.test(amount) ? ' · '+amount+' damage' : '')+(destroyed === true ? ' · Destroyed' : '');
      let stopped = false;
      if (Array.isArray(shot.eventAttackDefenderCounterDetail)) {
        shot.eventAttackDefenderCounterDetail.forEach((c,j)=>{
          if (!ship(c?.counterByStructId)) return;
          stopped ||= c.counterDestroyedAttacker === true;
          rows.push({id:id+':guard:'+j,from:c.counterByStructId,to:from,fromLayer:AMBITS.find(x=>x===c.counterByStructOperatingAmbit),toLayer:fromLayer,
            line:unit(c.counterByStructId,c.counterByStructTypeId,'The guard')+' countered '+attacker+outcome(c.counterDamage,c.counterDestroyedAttacker)});
        });
      }
      if (stopped) return;
      const blocked = shot.blocked === true;
      const to = blocked ? shot.blockedByStructId : shot.targetStructId;
      const wardLayer=AMBITS.find(x=>x===shot.targetStructOperatingAmbit);
      const toLayer=blocked?AMBITS.find(x=>x===shot.blockedByStructOperatingAmbit):wardLayer;
      if (!ship(to)) return;
      const target=unit(shot.targetStructId,shot.targetStructTypeId,'the target');
      const hit=blocked?unit(to,shot.blockedByStructTypeId,'the guard'):target;
      const miss = shot.evadedByPlanetaryDefenses === true || shot.evaded === true;
      const line = shot.evadedByPlanetaryDefenses === true ? 'Planetary defenses stopped fire from '+attacker :
        miss ? hit+' evaded fire from '+attacker : (blocked ? hit+' intercepted fire from '+attacker : attacker+' fired on '+hit)
        +outcome(shot.damage,blocked ? shot.blockerDestroyed : shot.targetDestroyed);
      rows.push({id,from,to,fromLayer,toLayer,blocked,miss,line:line[0].toUpperCase()+line.slice(1)});
      if (shot.targetCountered === true) rows.push({id:id+':counter',from:shot.targetStructId,to:from,
        fromLayer:wardLayer,toLayer:fromLayer,
        line:target[0].toUpperCase()+target.slice(1)+' countered '+attacker+outcome(shot.targetCounteredDamage,shot.targetCounterDestroyedAttacker)});
      if (shot.postDestructionDamageToAttacker === true) rows.push({id:id+':blast',from:to,to:from,fromLayer:toLayer,toLayer:fromLayer,
        line:'Destruction of '+hit+' damaged '+attacker+outcome(shot.postDestructionDamage,false)});
    });
    // Recoil and planetary fire resolve once per attack, after all projectiles.
    // The receipt doesn't name a cannon. Annotate the last relevant row
    // without manufacturing another ship or playing a second impact.
    if (rows.length===start) continue;
    const after:string[]=[];
    const recoil=a.recoilDamageToAttacker===true && /^[1-9]\d{0,19}$/.test(a.recoilDamage);
    const cannon=a.planetaryDefenseCannonDamageToAttacker===true && /^[1-9]\d{0,19}$/.test(a.planetaryDefenseCannonDamage);
    if (recoil) after.push(a.recoilDamage+' recoil');
    if (cannon) after.push(a.planetaryDefenseCannonDamage+' cannon');
    if (after.length) {
      const destroyed=(recoil && a.recoilDamageDestroyedAttacker===true) ||
        (cannon && a.planetaryDefenseCannonDamageDestroyedAttacker===true);
      rows[rows.length-1].line+=' · '+attacker+' took '+after.join(' + ')+' damage'+(destroyed?' · Destroyed':'');
    }
  }
  return rows;
}
