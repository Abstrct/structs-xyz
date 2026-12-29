/** Compare the last manned watch with the first complete reading back.
 * A change is an observation. Only a successful transaction naming this
 * player can supply an opponent or a replay. Neither can trigger an order. */
import { LCD_URL } from '../chain/lcd';
import { txEvents, type LiveTx } from '../chain/live';
import { formatPower } from '../core/util';
import { AMBITS, type Ambit, typeOf } from '../data/catalogue';
import type { PlayerState } from './empire';
import { voyagePosition } from './voyage';
import { encounters, type VoyageSignal } from './voyageNetwork';
import { rememberContacts } from './helionMemory';
import { machineName } from './helionNames';

type Hull = {id:string; type:number; site:string; hp:number; guards:string[]};
interface Reading {
  height:number; at:number; planet:string; fleet:string; ore:number;
  command:string; station:string; grid:string; home:boolean; front:string; hulls:Hull[]; layout:string;
  pads?:string; retryAt?:number;
}
export interface ReturnReport {
  replay?:ReturnType<typeof import('./harborBattle').lastStand>;
  since:number; lines:string[]; inspect?:string; rebuild?:boolean; receipts:VoyageSignal[];
}
const ship=(id:string)=>typeof id==='string' && /^5-[1-9]\d{0,19}$/.test(id);
const natural=(n:number)=>Number.isSafeInteger(n) && n>=0;

function read(p:PlayerState,old?:Reading):Reading|undefined {
  const point=voyagePosition(p);
  if (!point || !natural(p.ore) || typeof point.fleet.commandStruct!=='string' ||
    point.fleet.commandStruct && !point.ship) return;
  // Missing rows or unresolved occupants must not consume the last complete watch.
  const {fleet:f,planet:w}=point;
  // Older watches can have just the fleet. Once the surface is known,
  // a partial planet must never replace its last verified layout.
  const surface=old?.planet===w.id && old.pads || AMBITS.some(a=>w[a]);
  for (const site of surface?[f,w]:[f]) for (const a of AMBITS) {
    const kind=site===f?'fleet':'planet';
    const row=site[a], capacity=(site as Partial<Record<`${Ambit}Slots`,string>>)[`${a}Slots`];
    if (!Array.isArray(row) || !row.length && (site===f || capacity!=='0') || Number(capacity ?? row.length)!==row.length) return;
    for (const [i,id] of row.entries()) {
      if (id==='') continue;
      const s=p.structs.get(id);
      if (!ship(id) || !s || s.id!==id || s.typeId===1 || s.type?.category!==kind || s.type.id!==s.typeId ||
          s.locationType!==kind || s.locationId!==site.id || s.ambit!==a || s.slot!==i) return;
    }
  }
  const hulls:Hull[]=[];
  for (const s of p.structs.values()) if (s.built && !s.destroyed && s.health>0 &&
      (s.locationId===p.fleetId || s.locationId===p.planetId) && ship(s.id)) {
    const site=s.locationId===f.id?f:w;
    if ((s.typeId===1?f.commandStruct:site[s.ambit as Ambit]?.[s.slot])!==s.id) return;
    if (!Array.isArray(s.defenders) || !s.defenders.every(ship)) return;
    hulls.push({id:s.id,type:s.typeId,site:s.locationId,hp:s.health,guards:[...s.defenders].sort()});
  }
  return {height:p.readHeight,at:p.readAt,planet:p.planetId,fleet:p.fleetId,ore:p.ore,
    home:!point.away,front:point.planet.locationListStart || '',command:f.commandStruct,station:p.substationId,
    grid:p.gridPending?'':String(p.connectionCapacity),hulls,
    layout:AMBITS.map(a=>f[a].length).join(','),pads:surface?AMBITS.map(a=>w[a].length).join(','):undefined};
}

function compare(p:PlayerState,old:Reading,next:Reading) {
  if (!old || old.planet!==next.planet || old.fleet!==next.fleet || !natural(old.height) || old.height>=next.height ||
    !natural(old.at) || next.at<=old.at || !natural(old.ore) || !Array.isArray(old.hulls)) return;
  const lines:string[]=[];
  const report:ReturnReport={since:old.at,lines,receipts:[]};
  let assignment:string|undefined;
  if (ship(old.command) && old.hulls.some(h=>h?.id===old.command && h.type===1 && h.site===old.fleet) &&
      next.command==='' && !next.hulls.some(h=>h.type===1)) {
    lines.push('Flagship berth empty');
    report.rebuild=true;
  }
  // A sale, scrap or battle can all remove a hull. Only describe the roster change.
  for (const kind of ['fleet','planet'] as const) {
    const fleet=kind==='fleet', key=fleet?'layout':'pads';
    if (!next[key] || old[key]!==next[key]) continue;
    const missing=old.hulls.filter(h=>h?.site===old[kind] && h.type!==1 &&
      ship(h.id) && natural(h.hp) && h.hp>0 && natural(h.type) && typeOf(h.type)?.category===kind && !p.structs.has(h.id));
    if (missing.length) lines.push((missing.length===1?typeOf(missing[0].type).defaultCosmeticName:
      missing.length+(fleet?' ships':' installations'))+(fleet?' · No longer in formation':' · No longer on this world'));
  }
  const losses=lines.length;
  for (const h of next.hulls) {
    const before=old.hulls.find(b=>b?.id===h.id && b.type===h.type && b.site===h.site);
    if (!before) continue;
    const name=machineName(h.id,p,'Ship');
    if (natural(before.hp) && before.hp>h.hp) {
      lines.push(name+' · '+before.hp+' → '+h.hp+' HP');
      report.inspect??=h.id;
    }
    if (!Array.isArray(before.guards) || !before.guards.every(ship)) continue;
    if (before.guards.length>h.guards.length) {
      lines.push(name+' · '+before.guards.length+' → '+h.guards.length+' guards');
      report.inspect??=h.id;
    } else if (before.guards.length===h.guards.length && before.guards.some(id=>!h.guards.includes(id))) {
      lines.push(name+' · Escort assignment changed');
      assignment??=h.id;
    }
  }
  if (old.ore!==next.ore) lines.push('Stored ore · '+old.ore+' → '+next.ore);
  if (old.station && old.station===next.station && /^\d{1,23}$/.test(old.grid) && /^\d{1,23}$/.test(next.grid) && old.grid!==next.grid)
    lines.push('Grid share · '+formatPower(BigInt(old.grid))+' → '+formatPower(p.connectionCapacity));
  // Offer the ward for inspection. A change of duty alone does not
  // warrant a battle search or imply that an interceptor is ready.
  // A returning fleet and a fuller hold warrant one look. An extractor
  // could have finished in the meantime, so only a receipt can name a raid.
  const arrival=old.home===false && next.home && next.ore>old.ore;
  const history=old.retryAt || losses || report.inspect || next.ore<old.ore || arrival;
  report.inspect??=assignment;
  return lines.length || old.retryAt?{report,history}:undefined;
}

/** One bounded read, newest first. Missing or truncated history is not
 * evidence of peace. Never forward this to the live alert or FX streams. */
export async function missedEncounters(p:PlayerState,from:number,to:number,signal:AbortSignal,shots:LiveTx[]=[]) {
  const q=encodeURIComponent('tx.height>'+from+' AND tx.height<='+to);
  const res=await fetch(LCD_URL+'/cosmos/tx/v1beta1/txs?query='+q+'&order_by=ORDER_BY_DESC&limit=64',{signal,redirect:'error'});
  if (!res.ok) return [];
  const {tx_responses:rows}=await res.json();
  if (!Array.isArray(rows)) return [];
  const records=new Map<string,VoyageSignal>();
  for (const t of rows.slice(0,64)) {
    const height=Number(t?.height),time=Date.parse(t?.timestamp);
    if (!natural(height) || height<=from || height>to || !natural(time) || time>Date.now()+60000 ||
        t.code!==0 && t.code!=='0' || !Array.isArray(t.events) || typeof t.txhash!=='string') continue;
    const tx={hash:t.txhash,height,time,...txEvents(t)};
    const direct=encounters(p,tx);
    if (direct.some(s=>s.id.startsWith('shot:'))) shots.push(tx);
    for (const item of direct)
      records.set(item.id,{...item,urgent:false,title:item.id.startsWith('shot:')?'Recorded exchange':item.title});
  }
  return [...records.values()].sort((a,b)=>b.height!-a.height!).slice(0,8);
}

export class ReturnWatch {
  report?:ReturnReport;
  unread=false;
  private key='';
  private last?:Reading;
  private savedAt=0;
  private retry?:Reading;
  private resuming=true;
  private request?:AbortController;

  // Until the first receipt search settles, keep the original watch on
  // disk too. A second interruption consumes the retry, even on reload.
  private save() {
    const reading=this.retry || this.last!;
    this.savedAt=reading.at;
    try { localStorage.setItem(this.key,JSON.stringify(reading)); } catch { /* In-memory return still works. */ }
  }
  away() {
    // A reload must resume at the last height seen on screen, even if
    // unchanged refreshes were kept in memory for the past minute.
    if (!this.resuming && !this.retry && this.last && this.last.at>this.savedAt) this.save();
    this.resuming=true;
    this.request?.abort();
    this.request=undefined;
    if (this.retry) {this.last=this.retry;this.retry=undefined;}
  }

  observe(p:PlayerState,valid:()=>boolean,changed:()=>void) {
    if (p.account<0 || !p.address || globalThis.document?.hidden || !valid()) return;
    const key='xyz.helion.watch.1:'+LCD_URL+':'+p.playerId+':'+p.account+':'+p.address;
    if (key!==this.key) {
      this.away();
      this.key=key;
      this.last=this.report=undefined;
      this.unread=false;
      try { this.last=JSON.parse(localStorage.getItem(key) || 'null'); } catch { /* No previous watch. */ }
      this.savedAt=this.last?.at || 0;
    }
    // A partial first reading must never keep a previous colony's
    // report or its in-flight replay alive.
    if (this.last && (this.last.planet!==p.planetId || this.last.fleet!==p.fleetId)) {
      this.away();
      this.report=undefined;
      this.unread=false;
    }
    const next=read(p,this.last);
    if (!next) return;
    const old=this.last;
    if (old && natural(old.height) && natural(old.at) && old.at<=Date.now()+1000 &&
        (old.height>next.height || old.at>next.at || old.retryAt && old.retryAt>next.height)) return;
    // Live patches can change cargo and hulls on the cached reading.
    // Preserve the watch until we have a new height to search through.
    if (this.resuming && old?.height===next.height && old.planet===next.planet && old.fleet===next.fleet) return;
    if (this.resuming && old && next.height>old.height) {
      const changes=compare(p,old,next);
      if (changes) {
        const {report,history}=changes;
        // Another change may have cancelled the original difference.
        // In that case show nothing unless we find a direct encounter.
        this.report=report.lines.length?report:undefined;
        this.unread=!!this.report;
        if (history) {
          if (!old.retryAt) this.retry={...old,retryAt:next.height};
          const req=this.request=new AbortController();
          const timer=setTimeout(()=>req.abort(),8000);
          const finish=()=>{
            if (this.request===req && this.retry) {this.retry=undefined;this.save();}
          };
          const shots:LiveTx[]=[];
          void missedEncounters(p,old.height,next.height,req.signal,shots).then(async items=>{
            finish();
            if (req.signal.aborted || !items.length || !valid() || this.request!==req || this.key!==key ||
                p.planetId!==next.planet || p.fleetId!==next.fleet) return;
            if (!report.lines.length) {
              report.lines.push('Stored ore · '+next.ore);
              this.report=report;this.unread=true;
            }
            report.receipts=items;
            rememberContacts(p.playerId,items);
            changed();
            if (report.rebuild && shots.length && old.front) {
              const {lastStand}=await import('./harborBattle');
              if (!req.signal.aborted && this.report===report && this.key===key && valid() &&
                  p.planetId===next.planet && p.fleetId===next.fleet) {
                report.replay=shots.map(tx=>lastStand(p,tx,old)).find(Boolean);
                if (report.replay) changed();
              }
            }
          }).catch(()=>{ /* Keep observed changes. */ }).finally(()=>{clearTimeout(timer);finish();});
        }
      }
    }
    if (!old || next.height>old.height) this.resuming=false;
    this.last=next;
    // Advance the in-memory checkpoint even when throttling disk writes.
    if (old && next.at-this.savedAt<60000 && old.height<=next.height &&
        JSON.stringify({...old,height:next.height,at:next.at})===JSON.stringify(next)) return;
    this.save();
  }
}
