/** Construction and fleet orders. Keep the preview independent of the active
 * wallet, charge clock and queue. The caller owns those at review and signing. */
import { lcd, type RawFleet, type RawPlanet, type StructFull } from '../chain/lcd';
import { AMBITS, AMBIT_FLAG, COMMAND_SHIP_ID, rigKind, typeOf, type Ambit, type StructType } from '../data/catalogue';
import type { TxJob } from '../wallet/queue';
import { validId } from './depotId';
import type { OwnedStruct, PlayerState } from './empire';
import { ordersFor, type Site } from './landfall';

export type YardOrder =
  | {kind:'build'; typeId:number; ambit:string; slot:number}
  | {kind:'defend'; id:string; ward:string}
  | {kind:'move'; id:string; ambit:string; slot:number}
  | {kind:'on'|'off'|'unstealth'|'stealth'|'clear'|'cancel'; id:string};

function aligned(p:PlayerState) {
  const w=p.planet?.Planet, f=p.fleet;
  return validId(p.playerId,'1-') && validId(p.planetId,'2-') && validId(p.fleetId,'9-') &&
    w?.id===p.planetId && w.owner===p.playerId && ['active','0'].includes(w.status) &&
    f?.id===p.fleetId && f.owner===p.playerId && f.locationType==='planet' && validId(f.locationId,'2-') &&
    f.status===(f.locationId===w.id?'onStation':'away');
}

function board(p:PlayerState,t:StructType) {
  return t.category==='fleet' ? p.fleet : p.planet?.Planet;
}

// Keeper MoveReadiness and BuildInitiateReadiness require both an array
// entry and a slot within the declared capacity. Never infer a blank slot.
function size(b:RawPlanet|RawFleet, a:Ambit) {
  const slots=b[a];
  if (!Array.isArray(slots)) return 0;
  const n=Number((b as unknown as Record<string,string>)[a+'Slots'] ?? slots.length);
  return Number.isSafeInteger(n) && n>0 ? Math.min(slots.length,n) : 0;
}

function unit(p:PlayerState,id:string) {
  const s=p.structs.get(id), t=s && typeOf(s.typeId);
  if (!validId(id,'5-') || !s || s.id!==id || !t || t.id!==s.type?.id || s.destroyed ||
      (s.status & (32|256)) || s.locationType!==t.category || !AMBITS.includes(s.ambit as Ambit)) return;
  const b=board(p,t), a=s.ambit as Ambit;
  if (!b || s.locationId!==b.id) return;
  if (t.id===COMMAND_SHIP_ID) return p.fleet?.commandStruct===id ? s : undefined;
  if (Number.isSafeInteger(s.slot) && s.slot>=0 && s.slot<size(b,a) && b[a][s.slot]===id) return s;
}

function openSites(p:PlayerState,t:StructType,orders:TxJob[],moving?:OwnedStruct):Site[] {
  if (!aligned(p)) return [];
  const b=board(p,t)!;
  const reserved=new Set<string>();
  for (const j of orders) for (const m of j.msgs) {
    const v=m.value;
    if (m.typeUrl.endsWith('.MsgStructBuildInitiate')) {
      const next=typeOf(Number(v.structTypeId));
      if (next?.category!==t.category) continue;
      if (next.id===COMMAND_SHIP_ID) {
        if (t.id===COMMAND_SHIP_ID) return [];
      } else reserved.add(v.operatingAmbit+':'+v.slot);
    } else if (m.typeUrl.endsWith('.MsgStructMove') && v.locationType===t.category &&
               v.structId!==p.fleet!.commandStruct) reserved.add(v.ambit+':'+v.slot);
    else if (m.typeUrl.endsWith('.MsgFleetDepotBuy') && t.category==='fleet' && !v.recipientDepotId)
      reserved.add(v.operatingAmbit+':'+v.slot);
  }
  const result:Site[]=[];
  for (const ambit of AMBITS) {
    if (!(t.possibleAmbit & AMBIT_FLAG[ambit])) continue;
    if (t.id===COMMAND_SHIP_ID) {
      // Only the ambit changes. A flagship never occupies a normal slot.
      if ((moving && moving.ambit!==ambit) || (!moving && !p.fleet!.commandStruct))
        result.push({ambit,slot:0,id:b.id+':'+ambit+':command'});
      continue;
    }
    const n=size(b,ambit);
    for (let slot=0;slot<n;slot++) {
      const key=ambit+':'+slot;
      if (b[ambit][slot]==='' && !reserved.has(key)) result.push({ambit,slot,id:b.id+':'+key});
    }
  }
  return result;
}

export function yardSites(p:PlayerState,typeId:number,jobs:TxJob[]):Site[] {
  const t=typeOf(typeId);
  return t ? openSites(p,t,p.account>=0?ordersFor(p,jobs):[]) : [];
}

export function moveSites(p:PlayerState,id:string,jobs:TxJob[]):Site[] {
  const s=unit(p,id);
  return s?.type?.movable ? openSites(p,s.type,p.account>=0?ordersFor(p,jobs):[],s) : [];
}

/** Defense registration uses co-location. Weapon reach only matters when
 * resolving a counter or interception. Even a build can have a guard. */
export function wards(p:PlayerState,id:string):OwnedStruct[] {
  const guard=unit(p,id);
  if (!aligned(p) || !guard?.type?.canDefend || !guard.built) return [];
  return [...p.structs.values()].filter(s=>
    s.id!==id && unit(p,s.id)===s && (s.built || s.materialized) &&
    (s.locationId===guard.locationId || p.fleet!.locationId===p.planetId) &&
    s.id!=='5-'+guard.protectedStructIndex && !s.defenders?.includes(id) &&
    // The keeper bounds removal cost for tradable hulls on sale.
    !(s.typeId>=2 && s.typeId<=13 && s.defenders?.length>=64));
}

const atSite=(sites:Site[],o:{ambit:string;slot:number})=>sites.some(s=>s.ambit===o.ambit && s.slot===o.slot);

function power(p:PlayerState,draw=0) {
  if (!p.online) return 'Restore power first.';
  return p.load+p.structsLoad+BigInt(draw)>p.capacity+p.connectionCapacity ? 'Not enough free power.' : '';
}

function pendingUnit(orders:TxJob[],id:string) {
  return orders.some(j=>j.msgs.some(({value:v})=>[v.structId,v.defenderStructId,v.protectedStructId,
    v.operatingStructId,v.targetStructId].some(x=>Array.isArray(x)?x.includes(id):x===id)));
}

export function yardBlock(p:PlayerState,o:YardOrder,jobs:TxJob[]):string {
  if (!(p.account>=0)) return 'Only the commander can issue orders.';
  if (!aligned(p)) return 'Refresh the planet and fleet.';
  const f=p.fleet!, orders=ordersFor(p,jobs);
  if (orders.some(j=>j.msgs.some(m=>/\.(MsgFleetMove|MsgPlanetExplore|MsgPlanetRaidComplete)$/.test(m.typeUrl))))
    return 'Fleet or planet change pending.';
  if (o.kind==='build') {
    const t=typeOf(o.typeId);
    if (!t || t.id!==o.typeId) return 'Unknown struct type.';
    if (f.status==='away') return 'Return the fleet before building.';
    if (t.id===COMMAND_SHIP_ID) {
      if (f.commandStruct) return 'The command position must be clear.';
    } else {
      const ship=unit(p,f.commandStruct);
      if (ship?.typeId!==COMMAND_SHIP_ID || !ship.built || !ship.online) return 'An online Command Ship is required.';
      if (pendingUnit(orders,ship.id)) return 'Command Ship order pending.';
    }
    if (t.buildLimit) {
      const active=[...p.structs.values()].filter(s=>!s.destroyed && s.typeId===t.id).length;
      const ordered=orders.flatMap(j=>j.msgs).filter(m=>m.typeUrl.endsWith('.MsgStructBuildInitiate') &&
        Number(m.value.structTypeId)===t.id).length;
      if (active+ordered>=t.buildLimit) return 'Build limit reached.';
      if (t.category==='planet' && AMBITS.some(a=>p.planet!.Planet[a]?.some(id=>id && !p.structs.has(id))))
        return 'Check the occupied sites before building.';
    }
    if (!atSite(openSites(p,t,orders),o)) return 'Site occupied, reserved or out of range.';
    return power(p,t.buildDraw);
  }
  const s=unit(p,o.id);
  if (!s?.type) return 'Check the machine and its position.';
  if (pendingUnit(orders,o.id)) return 'Machine order pending.';
  if (o.kind==='cancel') return !s.built && s.materialized ? '' : 'No unfinished build here.';
  if (!s.built) return 'Wait for construction to finish.';
  // A dark commander can still shed load and cancel builds.
  if (o.kind==='off') {
    if (!s.online) return 'Already offline.';
    if (rigKind(s.type)) {
      const step=p.steps.get(s.id);
      if (!step?.online || !step.job || step.job.day!==p.day?.day || step.playerId!==p.playerId ||
          step.planetId!==p.planetId || step.structId!==s.id || step.kind!==s.typeId-13)
        return 'Refresh the active production attempt first.';
    }
    return '';
  }
  if (o.kind==='on') {
    if (s.online) return 'Already online.';
    if (rigKind(s.type)) return 'Start this machine through its daily step.';
    return power(p,s.type.passiveDraw);
  }
  if (!s.online) return 'Power up the machine first.';
  const dark=power(p);
  if (dark) return dark;
  switch (o.kind) {
    case 'defend':
      if (pendingUnit(orders,o.ward)) return 'Target order pending.';
      return wards(p,o.id).some(w=>w.id===o.ward) ? '' : 'Choose another machine in defensive range.';
    case 'clear': return s.protectedStructIndex>0 ? '' : 'No guard assignment to clear.';
    case 'move': return atSite(moveSites(p,o.id,jobs),o) ? '' : 'Choose an available position.';
    case 'stealth': case 'unstealth':
      if (!s.type.stealthSystems) return 'No stealth system.';
      return !!s.hidden===(o.kind==='unstealth') ? '' : s.hidden?'Already hidden.':'Already visible.';
    default: return 'Unknown order.';
  }
}

/** What is being given up when a ship changes guard duty? A missing
 * defender or disagreement between the two readings means unknown cover.
 * Limit follow-up reads to the fleet's actual capacity. */
export function guardDuty(p:PlayerState,s:OwnedStruct) {
  const ward=unit(p,'5-'+s.protectedStructIndex);
  if (!ward || !ward.defenders.includes(s.id)) return;
  const escorts:OwnedStruct[]=[];
  const rest=ward.defenders.filter(id=>id!==s.id).sort();
  if (rest.length>16) return;
  for (const id of rest) {
    const g=unit(p,id);
    if (!g?.type?.canDefend || g.protectedStructIndex!==s.protectedStructIndex || escorts.includes(g)) return;
    escorts.push(g);
  }
  return {ward,escorts};
}

function subjects(p:PlayerState,o:YardOrder) {
  if (o.kind==='build') return o.typeId===COMMAND_SHIP_ID ? [] : [p.fleet!.commandStruct];
  const ids=o.kind==='defend' ? [o.id,o.ward] : [o.id];
  if (o.kind==='defend' || o.kind==='clear') {
    const guard=p.structs.get(o.id), duty=guard && guardDuty(p,guard);
    if (duty) return [...new Set([...ids,duty.ward.id,...duty.escorts.map(g=>g.id)])];
  }
  return ids;
}

/** Capture facts, not the block or UI state. A change of machine, defender,
 * construction start or production attempt invalidates the old review. */
export function yardKey(p:PlayerState,o:YardOrder):string {
  if (!aligned(p)) return '';
  const f=p.fleet!, w=p.planet!.Planet;
  const units=subjects(p,o).map(id=>{
    const s=unit(p,id);
    if (!s) return null;
    const step=o.kind==='off' && rigKind(s.type) ? p.steps.get(id) : undefined;
    return [s.id,s.typeId,s.locationType,s.locationId,s.ambit,s.slot,s.health,s.built,s.online,!!s.hidden,!!s.locked,
      s.protectedStructIndex||0,[...(s.defenders||[])].sort(),s.built?0:s.blockStartBuild,
      step && [step.attempt,step.job?.day,step.job?.startHeight,step.job?.challenge]];
  });
  const t=o.kind==='build'?typeOf(o.typeId):o.kind==='move'?p.structs.get(o.id)?.type:undefined;
  const b=t && board(p,t);
  const site=b && (o.kind==='build' || o.kind==='move') && AMBITS.includes(o.ambit as Ambit)
    ? t?.id===COMMAND_SHIP_ID ? f.commandStruct : b[o.ambit as Ambit]?.[o.slot] : undefined;
  // For a limited type a new occupant in another slot can exhaust its limit.
  const inventory=t?.buildLimit && t.category==='planet' ? AMBITS.map(a=>w[a]) : undefined;
  return JSON.stringify([o,p.playerId,p.account,p.address,p.planetId,p.fleetId,f.status,f.locationId,f.commandStruct,
    w.locationListStart||'',units,site,inventory]);
}

function freshUnit(p:PlayerState,id:string,raw:StructFull):OwnedStruct {
  const s=raw.Struct, a=raw.structAttributes, status=Number(a?.status);
  if (!a || s.owner!==p.playerId || s.id!==id || !Number.isSafeInteger(status) || !(status&1) ||
      (status&(32|256)) || a.isDestroyed || a.isShippedOut || !typeOf(s.type))
    throw Error('Machine ownership or status changed.');
  return {id,typeId:Number(s.type),type:typeOf(s.type),locationId:s.locationId,locationType:s.locationType,
    ambit:s.operatingAmbit,slot:Number(s.slot),health:Number(a.health),status,materialized:true,built:!!(status&2),
    online:!!(status&4),hidden:!!(status&16),destroyed:false,locked:!!(status&64),
    blockStartBuild:Number(a.blockStartBuild || 0),protectedStructIndex:Number(a.protectedStructIndex || 0),
    defenders:raw.structDefenders || [],ore:Number(raw.gridAttributes?.ore || 0)};
}

async function refreshPower(p:PlayerState,draw:number) {
  const station=p.substationId ? await lcd.entity<{gridAttributes?:{connectionCapacity?:string}}>('substation',p.substationId) : null;
  p.connectionCapacity=BigInt(station?.gridAttributes?.connectionCapacity || '0');
  // Only count primary power if this order needs it. Stale reactor stakes
  // can leave the stored capacity above the usable amount.
  if (p.load+p.structsLoad+BigInt(draw)>p.connectionCapacity) {
    const d=await lcd.diversity(p.playerId);
    if (!d.infusionInventoryComplete || d.stored.ownerId!==p.playerId || BigInt(d.storedCapacity)!==p.capacity)
      throw Error('Could not verify the power supply.');
    p.capacity=BigInt(d.usablePrimaryCapacity);
  }
  p.online=p.load+p.structsLoad<=p.capacity+p.connectionCapacity;
}

/** Independent LCD reads only. The caller checks the cached review again
 * after awaiting this, including the account and any newly queued jobs. */
export async function checkYard(p:PlayerState,o:YardOrder):Promise<void> {
  const reason=yardBlock(p,o,[]);
  if (reason) throw Error(reason);
  const key=yardKey(p,o);
  const rig=o.kind==='off' && rigKind(p.structs.get(o.id)?.type) ? o.id : undefined;
  const [{Player:owner,gridAttributes:g},planet,fleet,rows,production]=await Promise.all([
    lcd.player(p.playerId),lcd.planet(p.planetId),lcd.fleet(p.fleetId),
    Promise.all(subjects(p,o).map(async id=>freshUnit(p,id,await lcd.struct(id)))),
    rig ? lcd.production(rig) : undefined,
  ]);
  if (owner.id!==p.playerId || owner.fleetId!==p.fleetId || owner.planetId!==p.planetId)
    throw Error('Commander or home changed.');
  const fresh={...p,planet,fleet,structs:new Map(p.structs),steps:new Map(p.steps),substationId:owner.substationId};
  for (const s of rows) fresh.structs.set(s.id,s);
  if (rig && production) {
    const r=production.production;
    if (!r.online || !r.job || r.structId!==rig || r.playerId!==p.playerId || r.planetId!==p.planetId ||
        r.job.day!==production.window.day) throw Error('The production attempt changed.');
    fresh.steps.set(rig,r);
  }
  if (o.kind!=='cancel' && o.kind!=='off') {
    if (!g) throw Error('Could not verify the grid.');
    fresh.load=BigInt(g.load || '0');
    fresh.structsLoad=BigInt(g.structsLoad || '0');
    fresh.capacity=BigInt(g.capacity || '0');
    await refreshPower(fresh,o.kind==='build'?typeOf(o.typeId).buildDraw:o.kind==='on'?fresh.structs.get(o.id)!.type!.passiveDraw:0);
  }
  if (yardKey(fresh,o)!==key || yardKey(p,o)!==key) throw Error('The position changed. Choose a new order.');
  const blocked=yardBlock(fresh,o,[]);
  if (blocked) throw Error(blocked);
}
