/** The same visible formation gets the same names in the depot, the
 * field and a raid. Never use the name as a reference for an order. */
import type { OwnedStruct, PlayerState } from './empire';

export function callsign(s:OwnedStruct,roster:Iterable<OwnedStruct>,fallback='Unknown unit') {
  const name=s.type?.defaultCosmeticName || fallback;
  if (s.destroyed) return name;
  const peers=[];
  for (const x of roster)
    if (x.typeId===s.typeId && x.locationId===s.locationId && !x.destroyed) peers.push(x);
  if (peers.length<2) return name;
  peers.sort((a,b)=>a.blockStartBuild-b.blockStartBuild || a.id.length-b.id.length || a.id.localeCompare(b.id));
  const rank=peers.findIndex(x=>x.id===s.id);
  return rank<0?name:name+' '+String.fromCharCode(65+rank);
}

export const hullName=(p:PlayerState,s:OwnedStruct)=>callsign(s,p.structs.values());
