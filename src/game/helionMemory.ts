/** A small, per-commander index of direct exchanges seen on this device.
 * No locations inferred from a pilot's present home, no orders or free-form
 * URLs in storage. The original transaction is fetched again for replay. */
import { lcd, LCD_URL } from '../chain/lcd';
import { validId } from './depotId';
import type { PlayerState } from './empire';
import type { VoyageSignal } from './voyageNetwork';

type Contact=Pick<VoyageSignal,'id'|'at'|'playerId'|'title'|'line'|'name'>;
const shot=/^shot:([A-F0-9]{64}):([0-9]{1,6})$/;
const theft=/^theft:[A-F0-9]{64}:[0-9]{1,6}$/;
const pilot=/^1-[1-9][0-9]{0,19}$/;
const text=(s:unknown)=>typeof s==='string' && s.length>0 && s.length<=320 && !/[\p{Cc}\p{Cf}]/u.test(s);
const key=(id:string)=>'structs.encounters.1:'+LCD_URL+':'+id;
const cache=new Map<string,{items:Contact[];unsaved:boolean}>();

function valid(id:string,c:Contact) {
  return c && typeof c.id==='string' && (shot.test(c.id) || theft.test(c.id)) &&
    c.playerId!==id && !!c.playerId && pilot.test(c.playerId) && Number.isSafeInteger(c.at) && c.at>0 &&
    c.at<=Date.now()+60000 && text(c.name) && text(c.line) && text(c.title);
}
export function remembered(id:string) {
  if (!pilot.test(id)) return [];
  const k=key(id),session=cache.get(k);
  // A full store can still be read, but cannot have this tab's newest receipt.
  if (session?.unsaved) return session.items;
  try {
    const items=JSON.parse(localStorage.getItem(k) || '[]');
    if (Array.isArray(items)) return items.slice(0,32).filter((c:Contact)=>valid(id,c)) as Contact[];
  } catch { /* Storage can be disabled. */ }
  return session?.items || [];
}
export function rememberContacts(id:string,signals:VoyageSignal[]) {
  const k=key(id), items=remembered(id);
  if (!pilot.test(id)) return [];
  for (const c of signals) {
    if (c.source!=='Encounter' || !valid(id,c) || items.some(s=>s.id===c.id)) continue;
    const {id:event,at,playerId,title,line,name}=c;
    items.push({id:event,at,playerId,title,line,name});
  }
  items.sort((a,b)=>b.at-a.at);
  items.length=Math.min(32,items.length);
  const session={items,unsaved:false};
  cache.set(k,session);
  try {localStorage.setItem(k,JSON.stringify(items));} catch {session.unsaved=true;}
  return items;
}
export function replayPath(c:Contact) {
  const match=shot.exec(c.id);
  return match?'/combat/'+match[1]+'/event/'+match[2]:undefined;
}

/** A cargo receipt names two pilots. Look up the other pilot only on
 * request and check the same owner again from the planet side. Never
 * attach today's location or cargo to a past encounter. */
export async function scoutContact(p:PlayerState,id:string,signal:AbortSignal) {
  if (!validId(id,'1-') || id===p.playerId) return;
  const [{Player:owner},{scout}]=await Promise.all([lcd.player(id,signal),import('./targets')]);
  if (owner.id!==id || !validId(owner.planetId,'2-') || owner.planetId===p.planetId) return;
  const target=await scout(owner.planetId,signal);
  if (target.playerId===id && target.guildId===owner.guildId && target.ore>=0 && target.shield>=0) return target;
}
export function earlierContact(id:string,other:string,exclude:readonly string[]) {
  return encountersWith(id,other).find(c=>!exclude.includes(c.id));
}

/** Personal observations stay in a separate, local notebook. They cannot
 * manufacture an encounter, a replay link or an order. */
const notesKey=(id:string)=>'structs.pilotNotes.1:'+LCD_URL+':'+id;
type Note={other:string; text:string; at:number};
const notes=new Map<string,Note[]>();
export function notebook(id:string) {
  if (!pilot.test(id)) return [];
  const k=notesKey(id);
  try {
    const raw=JSON.parse(localStorage.getItem(k) || '[]');
    if (Array.isArray(raw)) return raw.slice(0,32).filter((n:Note)=>n && pilot.test(n.other) &&
      n.other!==id && text(n.text) && n.text.length<=180 && Number.isSafeInteger(n.at)) as Note[];
  } catch { /* A missing disk copy does not invalidate the session. */ }
  return notes.get(k) || [];
}
export function pilotNote(id:string,other:string) {
  return notebook(id).find(n=>n.other===other)?.text || '';
}
export function savePilotNote(id:string,other:string,value:string) {
  if (!pilot.test(id) || !pilot.test(other) || other===id) return false;
  const line=value.trim();
  if (line && (!text(line) || line.length>180)) return false;
  const rows=notebook(id).filter(n=>n.other!==other);
  if (line) rows.unshift({other,text:line,at:Date.now()});
  if (rows.length>32) return false;
  const k=notesKey(id);
  try {
    if (rows.length) localStorage.setItem(k,JSON.stringify(rows));
    else localStorage.removeItem(k);
    notes.set(k,rows);
    return true;
  } catch { return false; }
}

/** Only the directly involved pilot can compare past exchanges. Stored
 * records are ordered by event time and deduplicated against this visit. */
export function encountersWith(id:string,other:string,live:VoyageSignal[] = []) {
  if (!pilot.test(id) || !pilot.test(other) || other===id) return [];
  const known=new Set<string>();
  const bouts=[...live.filter(s=>s.source==='Encounter'), ...remembered(id)];
  return bouts.filter(c=>{
    if (c.playerId!==other || !valid(id,c) || known.has(c.id)) return false;
    known.add(c.id);
    return true;
  }).sort((a,b)=>b.at-a.at).slice(0,32);
}
