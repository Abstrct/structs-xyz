/** Project a commander reading onto the playfield. A pad is identified by
 * its real site until a machine occupies it, then by that machine's ID. */
import { AMBITS, AMBIT_FLAG, COMMAND_SHIP_ID, RIG_TYPES, STRUCT_TYPES, type Ambit } from '../data/catalogue';
import type { TxJob } from '../wallet/queue';
import { yardBlock, yardSites } from './bridgeYard';
import { validId } from './depotId';
import type { OwnedStruct, PlayerState } from './empire';
import { ordersFor } from './landfall';

export type Yard='planet'|'fleet';
export interface Pad {
  id:string;
  yard:Yard;
  ambit:Ambit;
  slot:number;
  command:boolean;
  unit?:OwnedStruct;
  starting?:number;
  types:number[];
  blocked?:string;
  loss?:string;
}

const refresh='Position unconfirmed. Refresh the planet and fleet.';
const reserved='Position reserved by a pending order.';
const occupied='Waiting for the machine at this position.';

// Keep the hologram on its pad while the crew prepares the site. An
// order reserves space but never gives us a real machine to command.
function reservation(p:PlayerState,pad:Pad,jobs:TxJob[]):Pad {
  if (p.account>=0) for (const j of ordersFor(p,jobs)) {
    if (j.account!==p.account || j.signer && j.signer!==p.address) continue;
    for (const m of j.msgs) {
      if (!m.typeUrl.endsWith('.MsgStructBuildInitiate') || m.value.operatingAmbit!==pad.ambit ||
          Number(m.value.slot)!==pad.slot || m.value.playerId!==p.playerId) continue;
      const t=STRUCT_TYPES.find(t=>t.id===Number(m.value.structTypeId));
      if (t?.category===pad.yard && (t.id===COMMAND_SHIP_ID)===pad.command && (t.possibleAmbit & AMBIT_FLAG[pad.ambit]))
        return {...pad,blocked:reserved,starting:t.id};
    }
  }
  return {...pad,blocked:reserved};
}

function occupant(p:PlayerState,pad:Pad,id:string):Pad {
  const s=validId(id,'5-') && p.structs.get(id);
  const location=pad.yard==='fleet'?p.fleetId:p.planetId;
  if (!s || s.id!==id || s.typeId!==s.type?.id || (s.status & 256) ||
      s.type.category!==pad.yard || s.locationType!==pad.yard || s.locationId!==location ||
      (s.typeId===COMMAND_SHIP_ID)!==pad.command || !AMBITS.includes(s.ambit as Ambit) ||
      !(s.type.possibleAmbit & AMBIT_FLAG[s.ambit as Ambit]) ||
      (!pad.command && (s.ambit!==pad.ambit || s.slot!==pad.slot))) return {...pad,blocked:occupied};
  if (s.destroyed || (s.status & 32))
    return {...pad,loss:s.type.defaultCosmeticName,blocked:'Waiting for the wreck to clear.'};
  return {...pad,id,unit:s,ambit:s.ambit as Ambit};
}

/** Include unfinished builds and orders which landed after the last reading.
 * Power and charge can recover without changing the site's compatibility. */
function blueprints(p:PlayerState,yard:Yard,ambit:Ambit,jobs:TxJob[]) {
  const family=STRUCT_TYPES.filter(t=>t.category===yard && t.id!==COMMAND_SHIP_ID && (t.possibleAmbit & AMBIT_FLAG[ambit]));
  const counts=new Map<number,number>();
  const count=(id:number)=>counts.set(id,(counts.get(id) || 0)+1);
  for (const s of p.structs.values()) if (!s.destroyed) count(s.typeId);
  if (p.account>=0) for (const job of ordersFor(p,jobs)) for (const m of job.msgs)
    if (m.typeUrl.endsWith('.MsgStructBuildInitiate')) count(Number(m.value.structTypeId));
  const types=family.filter(t=>!t.buildLimit || (counts.get(t.id) || 0)<t.buildLimit).map(t=>t.id);
  return {example:family[0]?.id,types};
}

export function layerPads(p:PlayerState,yard:Yard,ambit:Ambit,jobs:TxJob[]):Pad[] {
  const b=yard==='planet'?p.planet?.Planet:p.fleet;
  if (!b || !AMBITS.includes(ambit)) return [];
  const slots=Array.isArray(b[ambit])?b[ambit]:[];
  const raw=(b as Partial<Record<`${Ambit}Slots`,string>>)[`${ambit}Slots`];
  const declared=Number(raw ?? slots.length);
  // A corrupt counter must never cause an unbounded allocation. Keep all
  // supplied entries visible, but don't infer vacancies from a count alone.
  const sane=Number.isSafeInteger(declared) && declared>=0 && declared<=Math.max(256,slots.length);
  const size=sane?Math.max(declared,slots.length):slots.length;
  const location=yard==='planet'?p.planetId:p.fleetId;
  const {example,types}=blueprints(p,yard,ambit,jobs);
  // Ordinary hulls on one layer share occupancy and reservations. Query
  // the keeper-matching site rules once for the whole layer.
  const open=new Set(example?yardSites(p,example,jobs).map(s=>s.id):[]);
  let publicSites:Set<string>|undefined;
  const claims=new Set<number>();
  for (const s of p.structs.values()) if (!s.destroyed && s.typeId!==COMMAND_SHIP_ID &&
      s.locationId===location && s.ambit===ambit) claims.add(s.slot);
  return Array.from({length:size},(_,slot):Pad=>{
    const pad:Pad={id:location+':'+ambit+':'+slot,yard,ambit,slot,command:false,types:[]};
    if (b.owner!==p.playerId || b.id!==location || !sane || slot>=declared || typeof slots[slot]!=='string')
      return {...pad,blocked:refresh};
    if (slots[slot]) return occupant(p,pad,slots[slot]);
    if (claims.has(slot)) return {...pad,blocked:refresh};
    if (example && !open.has(pad.id)) {
      publicSites??=new Set(yardSites(p,example,[]).map(s=>s.id));
      return publicSites.has(pad.id)?reservation(p,pad,jobs):{...pad,blocked:refresh};
    }
    if (!types.length) return {...pad,blocked:'No compatible blueprints remaining in this layer.'};
    return {...pad,types:types.slice()};
  });
}

/** The command position follows the flagship across layers without ever
 * consuming a regular hull slot, including ordinary slot zero. */
export function flagshipPad(p:PlayerState,ambit:Ambit,jobs:TxJob[]):Pad|undefined {
  const f=p.fleet;
  if (!f || !AMBITS.includes(ambit)) return;
  const pad:Pad={id:p.fleetId+':'+ambit+':command',yard:'fleet',ambit,slot:0,command:true,types:[]};
  if (f.id!==p.fleetId || f.owner!==p.playerId || typeof f.commandStruct!=='string') return {...pad,blocked:refresh};
  if (f.commandStruct) return occupant(p,pad,f.commandStruct);
  for (const s of p.structs.values()) if (!s.destroyed && s.typeId===COMMAND_SHIP_ID) return {...pad,blocked:refresh};
  if (yardSites(p,COMMAND_SHIP_ID,jobs).some(s=>s.id===pad.id)) return {...pad,types:[COMMAND_SHIP_ID]};
  const free=yardSites(p,COMMAND_SHIP_ID,[]).some(s=>s.id===pad.id);
  return free?reservation(p,pad,jobs):{...pad,blocked:refresh};
}

export function defaultLayer(p:PlayerState,yard:Yard,jobs:TxJob[]):Ambit {
  const layers=AMBITS.map(ambit=>layerPads(p,yard,ambit,jobs));
  if (p.account<0) {
    const contacts=layers.flat().filter(pad=>pad.unit);
    return contacts.find(pad=>RIG_TYPES.has(pad.unit!.typeId))?.ambit || contacts[0]?.ambit ||
      (yard==='planet'?'land':flagshipPad(p,'space',jobs)?.ambit || 'space');
  }
  const openings=layers.map(layer=>layer.find(pad=>pad.types.length)).filter((pad):pad is Pad=>!!pad);
  const ready=(pad:Pad,typeId:number)=>!yardBlock(p,{kind:'build',typeId,ambit:pad.ambit,slot:pad.slot},jobs);
  if (yard==='planet') for (const id of RIG_TYPES) {
    const rig=openings.find(pad=>pad.types.includes(id));
    if (rig && ready(rig,id)) return rig.ambit;
  }
  const available=openings.find(pad=>pad.types.some(id=>ready(pad,id)));
  const rig=openings.find(pad=>pad.types.some(id=>RIG_TYPES.has(id)));
  return available?.ambit || rig?.ambit || openings[0]?.ambit || layers.flat().find(pad=>pad.unit)?.ambit ||
    (yard==='planet'?'land':'space');
}
