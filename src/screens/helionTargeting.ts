/** Scans, aiming and confirmed volleys for both forms of control. The
 * field and raid scenes can load these without loading the list interface. */
import { live, txEvents, type LiveTx } from '../chain/live';
import { audio } from '../core/audio';
import { AMBIT_NAME, guardReplies, type Ambit } from '../data/catalogue';
import { currentReading } from '../game/bridge';
import { combatFacts, DefenseGrid, readArena, volleys, type Arena, type Volley } from '../game/bridgeFight';
import { guardDuty } from '../game/bridgeYard';
import type { Review } from '../game/bridgeReadiness';
import { formatDecimal, gridHealth } from '../game/economy';
import { empire, type OwnedStruct, type PlayerState } from '../game/empire';
import { worldName } from '../game/helionNames';
import { approaches, type Approach } from '../game/helionMove';
import type { Site } from '../game/landfall';
import { scout, ScoutError, type Scout } from '../game/targets';
import { getTx } from '../wallet/tx';

export type Station='build'|'defend'|'raid'|'battle';
export interface Selection { unit?:string; type?:number; planet?:string; contact?:string; replay?:string; event?:number; manage?:boolean }
export interface OrderHost {
  fresh:()=>boolean;
  /** The actual commander reading, before hiding confirmed casualties. */
  reading:()=>PlayerState;
  volley:()=>void;
  lost:(id:string)=>boolean;
  update:()=>void;
  orders:()=>void;
  chart:()=>void;
  close:()=>void;
  vault:()=>void;
  recall:()=>void;
  fight:(id?:string,origin?:string)=>void;
  step:(kind:'mine'|'refine',id:string,visitor?:string)=>void;
  send:(review:Review)=>void;
}

export const isWorld=(id?:string)=>!!id && /^2-[1-9]\d*$/.test(id);
export const flight=(p:PlayerState)=>p.fleet?.status==='away'?p.fleet.locationId:'';

// Show the planet's last confirmed defenses and spare watts alongside the
// proposed switch. A queued order must never change either reading.
export function batteryReport(p:PlayerState,s:OwnedStruct) {
  const a=p.planet?.planetAttributes;
  if (s.typeId!==19 || !s.built || !a || s.locationId!==p.planetId || p.planet?.Planet.id!==p.planetId ||
      !currentReading(p)) return;
  const {headroom}=gridHealth(p);
  const number=(value?:string)=>/^\d+$/.test(value || '')?value:'—';
  return 'Shield '+number(a.planetaryShield)+' · Guns '+number(a.defensiveCannonQuantity || '0')+' · '+
    formatDecimal(headroom<0n?-headroom:headroom,3,{group:true})+' W '+(headroom<0n?'short':'free');
}

export const position=(site:Site,command=false)=>AMBIT_NAME[site.ambit]+(command?' · Flagship':'');
// Equivalent empty pads used to crowd other layers out of the move preview.
// Keep the same concrete site as long as it remains available.
export function layerChoices(sites:Site[],selected:string) {
  const layers=new Map<Ambit,Site>();
  for (const site of sites) if (!layers.has(site.ambit) || site.id===selected) layers.set(site.ambit,site);
  return [...layers.values()];
}
export function interceptors(p:PlayerState,s:OwnedStruct,ambit=s.ambit) {
  return s.defenders.filter(id=>{
    const d=p.structs.get(id);
    return d?.type?.canDefend && '5-'+d.protectedStructIndex===s.id && d.built && d.online && d.health>0 && !d.destroyed && d.ambit===ambit &&
      d.locationId===p.fleetId && (d.locationId===s.locationId || s.locationId===p.fleet?.locationId);
  }).length;
}
export function moveLine(p:PlayerState,s:OwnedStruct,site:Site,map?:Map<Ambit,Approach>,loading=false) {
  if (s.typeId!==1) return 'Move to '+position(site)+'.';
  const before=map?.get(s.ambit as Ambit), after=map?.get(site.ambit);
  const guns=after?.guns;
  const reach=!guns ? loading?'Scanning…':'Range unknown' : guns.length ?
    'In reach of '+guns.slice(0,2).join(' + ')+(guns.length>2?' +'+(guns.length-2):'') :
    before?.guns.length?'Out of their reach':'No guns in range';
  return reach+' · '+(!map && s.defenders.some(id=>!p.structs.has(id))?'Cover uncertain':
    'Interceptors '+(before?.cover ?? interceptors(p,s))+' → '+(after?.cover ?? interceptors(p,s,site.ambit)));
}
/** Assignment and interception are different. A distant guard can lose
 * counterfire duty without taking away the last local block. */
export function leaving(p:PlayerState,s:OwnedStruct,lost:(id:string)=>boolean) {
  if (!s.protectedStructIndex) return {text:''};
  const post=guardDuty(p,s);
  if (!post || lost(post.ward.id) || post.escorts.some(g=>lost(g.id))) return {text:' Current cover uncertain.'};
  const {ward,escorts}=post;
  const blocks=(g:OwnedStruct)=>g.built && g.online && g.health>0 && g.ambit===ward.ambit &&
    (g.locationId===ward.locationId || p.fleet?.locationId===p.planetId);
  const n=escorts.filter(blocks).length;
  const risk=!n && blocks(s) ? ward.id : undefined;
  const name=ward.type!.defaultCosmeticName;
  return {risk,text:risk?' Leaves '+name+' exposed. Last interceptor.':
    ' Leaves '+name+(n?' with '+n+' interceptor'+(n===1?'':'s')+'.':'. No block lost.')};
}
type Escort = Pick<OwnedStruct,'type'|'ambit'>;
const replies=(unit:Escort,ward:OwnedStruct)=>guardReplies(unit.type!,unit.ambit as Ambit,ward.ambit as Ambit)
  .filter(a=>!ward.hidden || a===ward.ambit);
export function guardLine(unit:Escort,ward:OwnedStruct) {
  const from=unit.ambit as Ambit;
  const reach=replies(unit,ward).map(a=>AMBIT_NAME[a]);
  const action=from===ward.ambit?'Can intercept in '+AMBIT_NAME[from]:'Different layers. Cannot intercept';
  return (ward.built?'':'Once built · ')+action+' · '+(reach.length?'Can counter shots from '+reach.join(', '):'No counterfire')+'.';
}
export function postGuard(unit:OwnedStruct,ward:OwnedStruct):Review {
  const block=unit.ambit===ward.ambit, secondary=!block && !replies(unit,ward).length;
  const label=block?'Assign guard':secondary?'Assign anyway':'Assign counterfire';
  return {order:{kind:'defend',id:unit.id,ward:ward.id},label,secondary};
}

export class HelionTargeting {
  mode:Station='build';
  protected tool:'guard'|'manage'|'move'='guard';
  protected planet='';
  private contact?:string;
  protected target?:Scout;
  protected failure='';
  protected loading=false;
  private request?:AbortController;
  private scanAt=0;
  get version() { return this.arena?.readAt || this.scanAt; }
  private actor='';
  private grid=new DefenseGrid();
  protected roster?:Arena;
  protected get arena() {return !this.grid.pending || this.shots.length ? this.roster:undefined;}
  protected picks:string[]=[];
  protected shots:Volley[]=[];
  private shotAt=0;
  protected report='';
  private replaying=false;
  private witnessed=new Set<string>();
  private lastFire=0;
  private unsubscribe?:()=>void;
  protected session=0;
  constructor(protected host:OrderHost) {}
  // Both interaction styles use this orbit's scan, subscriptions and receipts.
  get exchange() {
    return {arena:this.arena,loading:this.loading,failure:this.failure,planet:this.planet,
      shot:this.shots[0],report:this.report};
  }
  // Keep the chosen ship and destination. Only a new scan can arm them.
  interrupt() {
    this.request?.abort();
    this.picks=[]; this.failure=''; this.loading=false; this.scanAt=0;
    this.target=this.roster=undefined;
    this.grid=new DefenseGrid();
  }
  close() {
    this.interrupt();
    this.unsubscribe?.(); this.unsubscribe=undefined;
    this.session++;
    this.shots=[]; this.report='';
    this.planet='';
    this.contact=undefined;
  }
  open(p:PlayerState,mode:Station,opt:Selection={}) {
    this.close();
    this.actor=p.playerId;
    this.mode=mode;
    if (mode==='raid' || mode==='battle') {
      const away=flight(p);
      this.planet=opt.planet || away || (mode==='battle'?p.planetId:'');
      this.contact=opt.contact;
      if (mode==='battle') this.unsubscribe=live.onTx(tx=>this.received(tx));
      if (this.planet) void this.scan();
      if (opt.replay) void this.replay(opt.replay,opt.event);
    }
  }
  beginMove(p:PlayerState) {
    this.mode='defend'; this.tool='move';
    this.roster=undefined;
    this.planet=flight(p) || p.planetId;
    void this.scan(true);
  }
  approaches(p:PlayerState,ship:OwnedStruct) {
    if (ship.typeId===1 && this.arena && currentReading(p))
      return approaches(p,ship,this.arena,this.host.lost);
  }
  protected async scan(quiet=false) {
    const planet=this.planet;
    if (!isWorld(planet) || !currentReading(this.host.reading())) return;
    this.request?.abort();
    const ctl=this.request=new AbortController();
    this.failure='';
    this.loading=true;
    this.scanAt=Date.now();
    if (!quiet) this.host.update();
    try {
      if (this.mode!=='raid') {
        const next=await readArena(planet,ctl.signal);
        if (ctl.signal.aborted) return;
        if (!this.grid.scan(next)) return;
        const old=this.arena;
        // The target's own row can stay identical while a guard goes dark
        // or the defending fleet brings a cannon online. Retire list locks
        // on the same formation changes as the world and the final review.
        if (old && this.picks.length && JSON.stringify(combatFacts(old))!==JSON.stringify(combatFacts(next))) {
          this.picks=[]; this.report='Battle changed. Aim again.'; this.shotAt=Date.now();
        }
        this.roster=next;
      } else {
        const target=await scout(planet,ctl.signal);
        // A route from Encounters follows a specific pilot. Never let a
        // fresh scan of the same coordinates arm a different destination.
        if (this.contact) {
          if (target.playerId!==this.contact) throw new ScoutError('The pilot moved. Scout their current home again.');
          if (target.ore<=0 || !target.firstBlock) throw new ScoutError('No ore is within reach here.');
        }
        if (!ctl.signal.aborted) this.target=target;
      }
    } catch (error) {
      if (ctl.signal.aborted) return;
      this.failure=error instanceof ScoutError?error.message:'Lost contact with '+worldName(planet,this.host.reading())+'. Scan again or choose another world.';
      this.roster=undefined; this.target=undefined; this.picks=[];
    } finally { if (!ctl.signal.aborted) {this.loading=false; this.host.update();} }
  }
  recheck() {
    this.picks=[];
    if (this.planet) void this.scan();
  }
  // A skipped harbor scene should go straight back to targeting, even
  // when the list view still has a few frames of the same volley left.
  finishExchange() {
    if (!this.shots.length) return;
    this.shots=[];
    this.report='';
    this.scanAt=0;
    void empire.refresh(this.actor);
  }
  private presentShot() {
    const hit=this.shots[0];
    this.report=(this.replaying?'Replay · ':'')+hit.line+(hit.toLayer?' · '+AMBIT_NAME[hit.toLayer as Ambit]:'');
    if (!this.replaying && !hit.miss && !document.hidden && this.planet!==empire.players.get(this.actor)?.planetId)
      audio.play(hit.blocked?'shield':'impact',.5);
  }
  /** Age and delivery are separate. After an exchange keep the participants
   * on screen long enough to show the witnessed shots before reading new HP. */
  tick() {
    if (this.mode==='defend' && this.tool!=='move') return;
    if (!this.host.fresh()) {
      if (this.loading || this.arena || this.target) {this.interrupt();this.host.update();}
      return;
    }
    const now=Date.now();
    if (this.shots.length && now-this.shotAt>950) {
      this.shots.shift(); this.shotAt=now;
      if (!this.shots.length) { this.scanAt=0; void empire.refresh(this.actor); }
      else this.presentShot();
      this.host.update();
    }
    if (!this.shots.length && this.report && now-this.shotAt>7000) {this.report='';this.host.update();}
    if (!this.shots.length && this.planet && !this.loading && !this.failure &&
        now-this.scanAt>(this.grid.pending?1800:this.mode==='raid'?45_000:25_000)) void this.scan(true);
  }
  private received(tx:LiveTx,replay=false,event?:number) {
    const arena=replay ? undefined : this.roster;
    if (!replay && (!arena || arena.planet.id!==this.planet || arena.issue || !this.host.fresh() ||
        !Number.isSafeInteger(tx.height) || tx.height<1 || !Array.isArray(tx.events) ||
        !/^[\da-f]{64}$/i.test(tx.hash) || this.witnessed.has(tx.hash.toUpperCase()))) return;
    const hits=volleys(tx,this.actor,event,arena);
    const grid=!replay && this.grid.receive(arena,tx);
    if (!hits.length && !grid) return;
    if (!replay) {
      const hash=tx.hash.toUpperCase();
      if (!grid && tx.height<this.lastFire) return;
      if (hits.length) this.lastFire=Math.max(this.lastFire,tx.height);
      if (this.witnessed.size>=64) this.witnessed.delete(this.witnessed.values().next().value!);
      this.witnessed.add(hash);
      this.host.volley();
      if (!hits.length) {
        this.picks=[];
        if (!this.shots.length) this.recheck();
        return;
      }
    }
    this.replaying=replay;
    this.shotAt=Date.now();
    // A present-day position is useful for a live shot, never for a replay.
    const layer=(id:string)=>this.arena?.structs.get(id)?.Struct.operatingAmbit;
    this.shots=hits.slice(0,12).map(hit=>replay?{...hit,id:hit.id+'-replay-'+this.shotAt}:
      {...hit,fromLayer:hit.fromLayer || layer(hit.from),toLayer:hit.toLayer || layer(hit.to)});
    this.presentShot();
    this.picks=[];
    this.host.update();
  }
  private async replay(hash:string,event?:number) {
    const session=this.session;
    if (!/^[0-9a-f]{64}$/i.test(hash)) return;
    try {
      const result=await getTx(hash);
      if (session!==this.session) return;
      if (!result || result.code || !result.events) throw Error('Receipt unavailable.');
      this.received({...txEvents(result),height:result.height,hash,time:Date.now()},true,event);
      if (!this.shots.length) this.report='No shots involving this commander.';
    } catch {
      if (session!==this.session) return;
      this.report='No battle report yet.';
    }
    this.shotAt=Date.now();
    this.host.update();
  }
}
