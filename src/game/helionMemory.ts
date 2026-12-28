/** A small, per-commander index of direct exchanges seen on this device.
 * No locations inferred from a pilot's present home, no orders or free-form
 * URLs in storage. The original transaction is fetched again for replay. */
import { LCD_URL } from '../chain/lcd';
import type { VoyageSignal } from './voyageNetwork';

type Contact=Pick<VoyageSignal,'id'|'at'|'playerId'|'title'|'line'|'name'>;
const shot=/^shot:([A-F0-9]{64}):([0-9]{1,6})$/;
const theft=/^theft:[A-F0-9]{64}:[0-9]{1,6}$/;
const pilot=/^1-[1-9][0-9]{0,19}$/;
const text=(s:unknown)=>typeof s==='string' && s.length>0 && s.length<=320 && !/[\p{Cc}\p{Cf}]/u.test(s);
const key=(id:string)=>'structs.encounters.1:'+LCD_URL+':'+id;
const cache=new Map<string,Contact[]>();

function valid(id:string,c:Contact) {
  return c && typeof c.id==='string' && (shot.test(c.id) || theft.test(c.id)) &&
    c.playerId!==id && !!c.playerId && pilot.test(c.playerId) && Number.isSafeInteger(c.at) && c.at>0 &&
    c.at<=Date.now()+60000 && text(c.name) && text(c.line) && text(c.title);
}
export function remembered(id:string) {
  if (!pilot.test(id)) return [];
  const k=key(id);
  try {
    const items=JSON.parse(localStorage.getItem(k) || '[]');
    if (Array.isArray(items)) return items.slice(0,32).filter((c:Contact)=>valid(id,c)) as Contact[];
  } catch { /* Storage can be disabled. */ }
  return cache.get(k) || [];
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
  cache.set(k,items);
  try {localStorage.setItem(k,JSON.stringify(items));} catch { /* Keep the session copy. */ }
  return items;
}
export function replayPath(c:Contact) {
  const match=shot.exec(c.id);
  return match?'/combat/'+match[1]+'/event/'+match[2]:undefined;
}
export function earlierContact(id:string,other:string,exclude:readonly string[]) {
  return remembered(id).find(c=>c.playerId===other && !exclude.includes(c.id));
}
