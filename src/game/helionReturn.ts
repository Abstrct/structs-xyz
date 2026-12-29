/** Compare the last manned watch with the first complete reading back.
 * A change is an observation. Only a successful transaction can identify
 * the participants in a replay. Neither can trigger an order. */
import { LCD_URL, type RawFleet, type RawPlanet } from '../chain/lcd';
import { live, txEvents, type LiveTx } from '../chain/live';
import { tradePower } from './economy';
import { AMBITS, AMBIT_FLAG, type Ambit, typeOf } from '../data/catalogue';
import { layerPads, type Yard } from './fieldSlots';
import type { TxJob } from '../wallet/queue';
import type { PlayerState } from './empire';
import { voyagePosition } from './voyage';
import { encounters, firstVisitor, ownerMatches, type VoyageSignal } from './voyageNetwork';
import { rememberContacts } from './helionMemory';
import { machineName, pilotName } from './helionNames';
import { heldShift, releasedShift } from './raidHome';
import { harborAlert } from './helionLife';

type Hull = {id:string; type:number; site:string; hp:number; guards:string[]; ambit?:Ambit; slot?:number};
type Vacancy = {id:string; type:number; site:string; yard:Yard; ambit:Ambit; slot:number; layout:string};
interface Reading {
  height:number; at:number; planet:string; fleet:string; ore:number;
  command:string; station:string; grid:string; home:boolean; front:string; hulls:Hull[]; layout:string;
  pads?:string; retryAt?:number; raider?:string; flag?:string; visiting?:string;
  held?:ReturnType<typeof heldShift>;
}
export interface ReturnReport {
  replay?:ReturnType<typeof import('./harborBattle').lastStand>;
  intervention?:ReturnType<typeof import('./harborBattle').intervention>;
  history?:'checking'|'missing'|'partial'|'searched'|'found';
  shift?:Reading['held'];
  vacancies?:Vacancy[];
  since:number; lines:string[]; inspect?:string; rebuild?:boolean; station?:string; expanded?:boolean; receipts:VoyageSignal[];
}
const ship=(id:string)=>typeof id==='string' && /^5-[1-9]\d{0,19}$/.test(id);
const natural=(n:number)=>Number.isSafeInteger(n) && n>=0;

function layout(site:RawFleet|RawPlanet) {
  const widths=[];
  for (const a of AMBITS) {
    const row=site[a], capacity=(site as Partial<Record<`${Ambit}Slots`,string>>)[`${a}Slots`];
    if (!Array.isArray(row) || !row.length && capacity!=='0' || Number(capacity ?? row.length)!==row.length) return;
    widths.push(row.length);
  }
  return widths.join(',');
}

// A new order can reserve a berth while the log is open. Check the same
// position again on tap. Never substitute the next available pad.
export function vacantPad(p:PlayerState,mark:Vacancy,jobs:TxJob[]) {
  const point=voyagePosition(p);
  if (p.account<0 || point?.cover!=='Guarded' || p.structs.has(mark.id)) return;
  const {yard,ambit,slot}=mark, site=point[yard];
  if (site.id!==mark.site || layout(site)!==mark.layout) return;
  const pad=layerPads(p,yard,ambit,jobs)[slot];
  if (pad?.types.length) return pad;
}

function read(p:PlayerState,old?:Reading):Reading|undefined {
  const point=voyagePosition(p);
  if (!point || !natural(p.ore) || typeof point.fleet.commandStruct!=='string' ||
    point.fleet.commandStruct && !point.ship) return;
  // Missing rows or unresolved occupants must not consume the last complete watch.
  const {fleet:f,planet:w}=point;
  // Older watches can have just the fleet. Once the surface is known,
  // a partial planet must never replace its last verified layout.
  const surface=old?.planet===w.id && old.pads || AMBITS.some(a=>w[a]);
  const formation=layout(f), pads=surface?layout(w):undefined;
  if (!formation || surface && !pads) return;
  for (const site of surface?[f,w]:[f]) for (const a of AMBITS) {
    const kind=site===f?'fleet':'planet', row=site[a];
    if (site===f && !row.length) return;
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
    hulls.push({id:s.id,type:s.typeId,site:s.locationId,hp:s.health,guards:[...s.defenders].sort(),
      ambit:s.ambit as Ambit,slot:s.slot});
  }
  const visitor=w.locationListStart?firstVisitor(p):undefined;
  return {height:p.readHeight,at:p.readAt,planet:p.planetId,fleet:p.fleetId,ore:p.ore,
    held:heldShift(p,live.now(),point.visitors),
    raider:visitor?.owner,flag:visitor?.commandStruct,visiting:point.away?f.locationId:undefined,
    home:!point.away,front:point.planet.locationListStart || '',command:f.commandStruct,station:p.substationId,
    grid:p.gridPending?'':String(p.connectionCapacity),hulls,
    layout:formation,pads};
}

// A cleared orbit can arrive a reading before production catches up.
// Only this part of a return can wait. Never extend the history search.
function waitingForShift(p:PlayerState,shift:Reading['held'],report:ReturnReport) {
  const now=live.now(), home=p.planet!.Planet;
  if (!shift || (p.day && (p.day.day!==shift.day || p.day.deadline!==shift.deadline)) ||
      !(Number(shift.deadline)*1000>now) || home.locationListCount!=='0' || home.locationListStart || home.locationListLast) return;
  const work=releasedShift(p,shift,now);
  if (!work) {
    const s=p.structs.get(shift.id), v=p.steps.get(shift.id);
    return s?.built && !s.destroyed && s.health>0 && s.locationId===p.planetId &&
      (!v || p.retainedSteps?.has(s.id) || (v.attempt===shift.attempt && harborAlert(p,now)));
  }
  report.shift=shift;
  const {rig,step}=work;
  report.lines.push(step.solvedToday?machineName(rig.id,p)+' · Step credited':
    'Orbit clear · '+machineName(rig.id,p)+' at '+step.progress+'/'+step.required);
}

function compare(p:PlayerState,old:Reading,next:Reading) {
  if (!old || old.planet!==next.planet || old.fleet!==next.fleet || !natural(old.height) || old.height>=next.height ||
    !natural(old.at) || next.at<=old.at || !natural(old.ore) || !Array.isArray(old.hulls)) return;
  const lines:string[]=[],other:string[]=[];
  const report:ReturnReport={since:old.at,lines,receipts:[]};
  let assignment:string|undefined;
  if (ship(old.command) && old.hulls.some(h=>h?.id===old.command && h.type===1 && h.site===old.fleet) &&
      next.command==='' && !next.hulls.some(h=>h.type===1)) {
    lines.push('Flagship berth empty');
    report.rebuild=true;
  }
  // A sale, scrap or battle can all remove a hull. Only describe the roster change.
  for (const kind of ['fleet','planet'] as const) {
    const fleet=kind==='fleet', key=fleet?'layout':'pads', shape=next[key];
    if (!shape || old[key]!==shape) continue;
    const missing=old.hulls.filter(h=>h?.site===old[kind] && h.type!==1 &&
      ship(h.id) && natural(h.hp) && h.hp>0 && natural(h.type) && typeOf(h.type)?.category===kind && !p.structs.has(h.id));
    if (missing.length) other.push((missing.length===1?typeOf(missing[0].type).defaultCosmeticName:
      missing.length+(fleet?' ships':' installations'))+(fleet?' · No longer in formation':' · No longer on this world'));
    // Older watches have no coordinates. An empty space elsewhere on the
    // same layer cannot tell us where this ship or installation stood.
    if (missing.length===1) {
      const {id,type,site,ambit,slot}=missing[0];
      if (ambit && AMBITS.includes(ambit) && (typeOf(type).possibleAmbit & AMBIT_FLAG[ambit]) &&
          slot!==undefined && natural(slot) && (fleet?p.fleet!:p.planet!.Planet)[ambit]?.[slot]==='')
        (report.vacancies??=[]).push({id,type,site,ambit,slot,yard:kind,layout:shape});
    }
  }
  const losses=lines.length+other.length;
  // The flagship often reports last. Inspect it first, then the weakest survivor.
  const rank=(h:Hull)=>h.id===next.command?0:h.hp;
  for (const h of [...next.hulls].sort((a,b)=>rank(a)-rank(b) || a.id.localeCompare(b.id))) {
    const before=old.hulls.find(b=>b?.id===h.id && b.type===h.type && b.site===h.site);
    if (!before) continue;
    const name=machineName(h.id,p,'Ship'),rows=h.id===next.command?lines:other;
    if (natural(before.hp) && before.hp>h.hp) {
      rows.push(name+' · '+before.hp+' → '+h.hp+' HP');
      report.inspect??=h.id;
    }
    if (!Array.isArray(before.guards) || !before.guards.every(ship)) continue;
    if (before.guards.length>h.guards.length) {
      rows.push(name+' · '+before.guards.length+' → '+h.guards.length+' guards');
      report.inspect??=h.id;
    } else if (before.guards.length===h.guards.length && before.guards.some(id=>!h.guards.includes(id))) {
      other.push(name+' · Escort assignment changed');
      assignment??=h.id;
    }
  }
  if (old.ore!==next.ore) (next.ore<old.ore?lines:other).push('Stored ore · '+old.ore+' → '+next.ore);
  lines.push(...other);
  if (old.station && old.station===next.station && /^\d{1,23}$/.test(old.grid) && /^\d{1,23}$/.test(next.grid) && old.grid!==next.grid) {
    report.station=next.station;
    lines.push('Grid share · '+tradePower(BigInt(old.grid))+' → '+tradePower(p.connectionCapacity));
  }
  const pending=waitingForShift(p,old.held,report);
  // Offer the ward for inspection. A change of duty alone does not
  // warrant a battle search or imply that an interceptor is ready.
  // Even an empty hold can hide a completed raid. A full one could
  // just as easily be a mining payout. Only a receipt can name a raid.
  const arrival=old.home===false && next.home;
  const departed=old.raider && ship(old.flag || '') && old.front!==next.front;
  const history=old.retryAt || losses || report.inspect || next.ore<old.ore || arrival || departed;
  report.inspect??=assignment;
  return lines.length || history || pending?{report,history,departed,pending}:undefined;
}

/** Read a quiet interval once. If unrelated activity filled the page,
 * look for fighting and cargo separately inside the same watch. Fetch
 * whole transactions so a visitor defeating a rival remains one event.
 * No pilot identifiers in search queries, live alerts or automatic FX. */
export async function missedEncounters(p:PlayerState,from:number,to:number,signal:AbortSignal,moved=false) {
  const start=Date.now();
  async function search(action='',cancel=signal) {
    const q=encodeURIComponent('tx.height>'+from+' AND tx.height<='+to+
      (action?" AND message.action='/structs.structs.Msg"+action+"'":''));
    const limit=action?32:64;
    const res=await fetch(LCD_URL+'/cosmos/tx/v1beta1/txs?query='+q+'&order_by=ORDER_BY_DESC&limit='+limit,
      {signal:cancel,redirect:'error'});
    if (!res.ok) return;
    const {tx_responses:rows,total}=await res.json();
    if (Array.isArray(rows)) return {rows:rows.slice(0,limit),more:rows.length>=limit || Number(total)>rows.length};
  }
  const first=await search();
  if (!first || signal.aborted) return;
  const {rows}=first;
  let partial=first.more;
  const shots:LiveTx[]=[];
  const withdrawals:{planetId:string;fleetId:string}[]=[];
  // Leave time to display the first page even if one index is unavailable.
  if (partial && Date.now()-start<5000) {
    const timeout=AbortSignal.timeout(2000);
    const cancel=AbortSignal.any?.([signal,timeout]) ?? timeout;
    const actions=['StructAttack','PlanetRaidComplete'];
    if (moved) actions.push('FleetMove');
    const extra=await Promise.all(actions.map(k=>search(k,cancel).catch(()=>undefined)));
    if (signal.aborted) return;
    partial=extra.some(result=>!result || result.more);
    for (const result of extra) if (result) rows.push(...result.rows);
  }
  const seen=new Set<string>(), records:VoyageSignal[]=[];
  for (const t of rows) {
    const height=Number(t?.height),time=Date.parse(t?.timestamp);
    if (!natural(height) || height<=from || height>to || !natural(time) || time>Date.now()+60000 ||
        t.code!==0 && t.code!=='0' || !Array.isArray(t.events) || typeof t.txhash!=='string' ||
        !/^[a-f\d]{64}$/i.test(t.txhash)) continue;
    const hash=t.txhash.toUpperCase();
    if (seen.has(hash)) continue;
    let tx:LiveTx,direct:VoyageSignal[];
    try {
      tx={hash,height,time,...txEvents(t)};
      direct=encounters(p,tx);
    } catch { partial=true; continue; }
    seen.add(hash);
    if (moved) for (const {type,data} of tx.events) {
      if (type!=='EventRaid') continue;
      const raid=data?.eventRaidDetail ?? data;
      if (raid?.status==='attackerRetreated' || raid?.status==='5' || raid?.status===5)
        withdrawals.push({planetId:raid.planetId,fleetId:raid.fleetId});
    }
    if (direct.some(s=>s.id.startsWith('shot:')) ||
        tx.events.some(e=>e.type==='EventRaid') && tx.events.some(e=>e.type==='EventAttack')) shots.push(tx);
    for (const item of direct) {
      const row={...item,urgent:false,title:item.id.startsWith('shot:')?'Recorded exchange':item.title};
      records.push(row);
    }
  }
  return {items:recent(records),shots,partial,withdrawals};
}

function recent(records:VoyageSignal[]) {
  records.sort((a,b)=>b.height!-a.height!);
  // The log shows three rows. A long burst mustn't bury who took the ore.
  const theft=records.findIndex(r=>r.cargo?.loss && r.cargo.amount!=='0');
  if (theft>2) records.splice(2,0,...records.splice(theft,1));
  return records.slice(0,8);
}

type Interval={old:Reading;next:Reading;report:ReturnReport;departed:boolean;withdrew?:boolean;visitorLeft?:boolean;provisional?:boolean};
const watchKey=(p:PlayerState)=>'xyz.helion.watch.1:'+LCD_URL+':'+p.playerId+':'+p.account+':'+p.address;

function visitorHit(clip:ReturnReport['intervention']) {
  const shot=clip?.beats[0];
  if (shot && [shot.from,shot.to].every(a=>ownerMatches({owner:a.pilot!,id:a.location})))
    return pilotName(shot.from.pilot!,'A visitor')+' destroyed '+pilotName(shot.to.pilot!,'the raider')+'’s flagship.';
}

export class ReturnWatch {
  report?:ReturnReport;
  unread=false;
  sighting?:ReturnReport & {unread:boolean};
  private duel?:{old:Reading;tx:LiveTx;checking?:boolean};
  private key='';
  private last?:Reading;
  private savedAt=0;
  private retry?:Reading;
  private resuming=true;
  private request?:AbortController;
  private interval?:Interval;
  private pending?:ReturnReport;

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
    this.duel=undefined;
    this.pending=undefined;
    if (this.report?.history==='checking') this.report.history='missing';
    this.request?.abort();
    this.request=undefined;
    if (this.retry) {this.last=this.retry;this.retry=undefined;}
  }

  // The owner isn't a participant. Pair the defeat with the flagship
  // observed before the shot, then wait for the colony to confirm a change.
  witness(tx:LiveTx) {
    const old=this.last;
    if (this.resuming || !old?.raider || !ship(old.flag || '') || tx.height<old.height ||
        globalThis.document?.hidden || !tx.events.some(e=>e.type==='EventAttack')) return;
    for (const {type,data} of tx.events) {
      if (type!=='EventRaid') continue;
      const r=data?.eventRaidDetail ?? data;
      if (r?.planetId===old.planet && r.fleetId===old.front && ['attackerDefeated','1'].includes(String(r.status))) {
        this.duel={old,tx};
        return;
      }
    }
  }

  private confirm(p:PlayerState,next:Reading,valid:()=>boolean,changed:()=>void) {
    const duel=this.duel;
    if (!duel || duel.checking || next.height<duel.tx.height) return;
    const {old,tx}=duel, w=p.planet!.Planet;
    if (Date.now()-tx.time>60_000) {this.duel=undefined;return;}
    if (next.front===old.front || !['active','0'].includes(w.status) ||
        (next.front ? !next.raider || w.locationListCount==='0' : w.locationListCount!=='0' || w.locationListLast)) return;
    duel.checking=true;
    void import('./harborBattle').then(({intervention})=>{
      if (this.duel!==duel || !valid() || this.last?.front===old.front) return;
      const clip=intervention(p,tx,old), line=visitorHit(clip);
      if (!line) return;
      this.sighting={since:tx.time,lines:[line],receipts:[],intervention:clip,unread:true};
      changed();
    }).catch(()=>{}).finally(()=>{if(this.duel===duel) this.duel=undefined;});
  }

  // Manual checks keep the original absence bounded, even if the colony
  // has since changed again. Never infer that a quiet log means no raid.
  check(p:PlayerState,report:ReturnReport,valid:()=>boolean,changed:()=>void) {
    const span=this.interval;
    if (!span || span.report!==report || this.report!==report || this.request ||
        report.history==='found' || globalThis.document?.hidden || !valid() ||
        this.key!==watchKey(p) || p.fleetId!==span.next.fleet || p.planetId!==span.next.planet ||
        p.readHeight<span.next.height) return false;
    void this.lookup(p,span,valid,changed);
    return true;
  }

  private async lookup(p:PlayerState,span:Interval,valid:()=>boolean,changed:()=>void) {
    const {old,next,report,departed}=span;
    const req=this.request=new AbortController();
    const timer=setTimeout(()=>req.abort(),8000);
    report.history='checking';
    const current=()=>this.request===req && this.interval===span && this.key===watchKey(p) &&
      p.planetId===next.planet && p.fleetId===next.fleet && valid();
    try {
      const back=old.home===false && next.home && /^2-[1-9]\d{0,19}$/.test(old.visiting || '') && old.visiting!==old.planet;
      const result=await missedEncounters(p,old.height,next.height,req.signal,departed || back);
      if (!result || !current() || req.signal.aborted) return;
      const {items,shots,partial,withdrawals}=result;
      const withdrew=(id:string,world:string)=>withdrawals.some(r=>r.fleetId===id && r.planetId===world);
      // A fleet can leave without returning to its own world. Never infer
      // destination, lost cargo, or a defender's involvement from its move.
      if (back && !span.withdrew && withdrew(old.fleet,old.visiting!)) {
        span.withdrew=true;
        report.lines.push('Your fleet withdrew.');
      }
      if (departed && !span.visitorLeft && old.raider && old.raider!==p.playerId && old.front!==p.fleetId &&
          ownerMatches({owner:old.raider,id:old.front}) && withdrew(old.front,old.planet)) {
        span.visitorLeft=true;
        const line=pilotName(old.raider,'A visitor')+' withdrew from orbit.';
        if (report.shift && report.lines.length===1) report.lines.unshift(line);
        else report.lines.push(line);
      }
      if (items.length) {
        if (!report.lines.length) report.lines.push('Stored ore · '+next.ore);
        // Keep a known theft visible even if a second page only has shots.
        const seen=new Set(items.map(s=>s.id));
        report.receipts=recent([...items,...report.receipts.filter(s=>!seen.has(s.id))]);
        rememberContacts(p.playerId,items);
      }
      report.history=partial?'partial':report.receipts.length || span.visitorLeft || span.withdrew?'found':'searched';
      if (!shots.length || !(departed || report.rebuild && old.front)) return;
      const {lastStand,intervention}=await import('./harborBattle');
      if (!current() || req.signal.aborted) return;
      if (report.rebuild) report.replay??=shots.map(tx=>lastStand(p,tx,old)).find(Boolean);
      if (departed && !report.intervention) {
        const hits=shots.map(tx=>intervention(p,tx,old)).filter(Boolean);
        const line=hits.length===1 && visitorHit(hits[0]);
        if (line) {
          report.intervention=hits[0]!;
          report.lines.splice(3,0,line);
          if (!partial) report.history='found';
        }
      }
    } catch { /* Keep observed changes and any usable encounters. */ }
    finally {
      clearTimeout(timer);
      const show=current();
      if (this.request===req) {
        this.request=undefined;
        if (this.retry) {this.retry=undefined;this.save();}
      }
      if (show) {
        if (report.history==='checking') report.history='missing';
        if (span.provisional && report.lines.length>1) {
          report.lines.shift();
          span.provisional=false;
        }
        // A failed search shouldn't erase a chance to check a change of
        // orbit. Don't invent an encounter to make the retry reachable.
        if (!report.lines.length && (report.history==='missing' || report.history==='partial')) {
          if (departed) report.lines.push('The first fleet in orbit changed.');
          else if (old.home===false && next.home) report.lines.push('Fleet back home');
          span.provisional=!!report.lines.length;
        }
      }
      if (show && report.lines.length) {
        if (!this.report) {this.report=report;this.unread=true;}
        changed();
      }
    }
  }

  observe(p:PlayerState,valid:()=>boolean,changed:()=>void) {
    if (p.account<0 || !p.address || globalThis.document?.hidden || !valid()) return;
    const key=watchKey(p);
    if (key!==this.key) {
      this.away();
      this.key=key;
      this.last=this.report=this.sighting=this.interval=undefined;
      this.unread=false;
      try { this.last=JSON.parse(localStorage.getItem(key) || 'null'); } catch { /* No previous watch. */ }
      this.savedAt=this.last?.at || 0;
    }
    // A partial first reading must never keep a previous colony's
    // report or its in-flight replay alive.
    if (this.last && (this.last.planet!==p.planetId || this.last.fleet!==p.fleetId)) {
      this.away();
      this.last=this.report=this.sighting=this.interval=undefined;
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
        const {report,history,departed,pending}=changes;
        if (pending) {
          this.pending=report;
          next.held=old.held;
        }
        // Another change may have cancelled the original difference.
        // In that case show nothing unless we find a verified encounter.
        this.interval=undefined;
        this.report=report.lines.length?report:undefined;
        this.unread=!!this.report;
        if (history) {
          if (!old.retryAt) this.retry={...old,retryAt:next.height};
          this.interval={old,next,report,departed:!!departed};
          void this.lookup(p,this.interval,valid,changed);
        }
      }
    } else if (this.pending) {
      const report=this.pending;
      if (waitingForShift(p,old?.held,report)) next.held=old?.held;
      else {
        this.pending=undefined;
        if (report.shift) {
          this.report=report;
          this.unread=true;
          changed();
        }
      }
    }
    if (!old || next.height>old.height) this.resuming=false;
    this.last=next;
    if (this.duel) this.confirm(p,next,valid,changed);
    // Advance the in-memory checkpoint even when throttling disk writes.
    if (old && next.at-this.savedAt<60000 && old.height<=next.height &&
        JSON.stringify({...old,height:next.height,at:next.at})===JSON.stringify(next)) return;
    this.save();
  }
}
