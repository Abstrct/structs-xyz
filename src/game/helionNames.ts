/** Display only. Orders, permissions, deduplication and routing always use
 * the original keys. Never change a player's message or a quoted price. */
import { LcdError } from '../chain/lcd';
import { store } from '../chain/store';
import { typeOf } from '../data/catalogue';
import { hullName } from './callsign';
import type { PlayerState } from './empire';

export function displayName(name:unknown,fallback:string) {
  const label=typeof name==='string' ? name.replace(/[<>\p{Cc}\p{Cf}]/gu,' ').trim().replace(/\s*\(\d+-\d+\)$/,'') : '';
  return !label || /^@?\d+-\d+(:\S+)?$/.test(label) || /^(?:(?:commander|pilot|player|world|planet|fleet|guild|station|struct) )?\d+-\d+$/i.test(label) ? fallback : label;
}
export const guildName=(g:import('../guild/directory').GuildEntry)=>
  displayName(g.meta?.name,displayName(g.chain.name,displayName(g.meta?.tag,'Unnamed guild')));

export function pilotName(id:string,fallback='Unknown pilot') {
  return displayName(store.players.get(id)?.name,fallback);
}
// A label cache has no bearing on ownership, permissions or target selection.
export const chartNames=new Map<string,string>();
export const chartName=(id:string)=>displayName(store.planets.get(id)?.name,chartNames.get(id) || '');
export function worldName(id:string,p?:PlayerState,knownOwner?:string) {
  const home=!!id && id===p?.planetId;
  const world=home ? p?.planet?.Planet : p?.target?.Planet;
  const item=store.planets.get(id);
  const name=displayName(world?.id===id ? world.name : '',chartName(id));
  if (name) return name;
  if (home) return p!.account<0 ? pilotName(p!.playerId,'Pilot')+'’s world' : 'your homeworld';
  const owner=knownOwner || store.homeOf.get(id) || item?.owner || (world?.id===id && world.owner);
  const pilot=owner && pilotName(owner,'');
  return pilot ? pilot+'’s world' : 'an uncharted world';
}
export function machineName(id:string,p?:PlayerState,fallback='the machine') {
  const s=p?.structs?.get(id), kind=s?.typeId || store.observedType(id);
  return s?.type && p ? hullName(p,s) : (kind && typeOf(kind)?.defaultCosmeticName) || fallback;
}

export function orderProblem(error:unknown,fallback:string) {
  if (!(error instanceof Error) || error instanceof LcdError || error instanceof TypeError ||
      error instanceof DOMException || /\b(?:\d+-\d+|https?|LCD|RPC|HTTP|structs1\w+)\b/i.test(error.message)) return fallback;
  return error.message || fallback;
}

/** Previous versions stored observation and encounter prose with raw keys.
 * Translate those generated lines on display. Leave dates and counts alone. */
export function reportText(text:string,p?:PlayerState) {
  return text.replace(/\b(land|water|air|space)(?: ·)? slot #?\d+\b/gi,'$1')
    .replace(/\bfleet (9-\d+) listed at home\b/gi,'Fleet $1 is at home')
    .replace(/(?<![\w-])(?:(?:guild|planet|fleet|structs?|player|reactor|substation|station|allocation|infusion|address|provider|agreement|depot) )?([0-9]{1,2}-[0-9]+)(?![\w-]|\s+(?:[kmgt]?w|ore|hp|days?|hours?|minutes?|blocks?|shots?|steps?)\b)/gi,(_,id:string)=>{
    switch(id.split('-')[0]) {
      case '0':return displayName(store.guildName(id),'the guild');
      case '1':return pilotName(id,'a pilot');
      case '2':return worldName(id,p);
      case '3':return 'the reactor';
      case '4':return 'the station';
      case '5':return machineName(id,p,'a machine');
      case '6':return 'the feed';
      case '7':return 'the infusion';
      case '8':return 'the account';
      case '9':{
        const owner=store.fleets.get(id)?.owner;
        return owner ? pilotName(owner,'A pilot')+'’s fleet' : 'a fleet';
      }
      case '10':return 'the provider';
      case '11':return 'the rental';
      case '12':return 'the depot';
      default:return _;
    }
  });
}
