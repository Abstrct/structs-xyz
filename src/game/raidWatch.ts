/** One visit to one orbit, across any number of camera changes.
 * The last roster can identify participants in an attack. Only the
 * visible field's new scan can populate targets or authorize orders. */
import type { RawAttack } from '../chain/combat';
import type { LiveTx } from '../chain/live';
import { DefenseGrid, readArena, type Arena } from './bridgeFight';
import { validId } from './depotId';
import type { PlayerState } from './empire';
import { raidBeats, type HarborBeat } from './harborBattle';
import { displayName, machineName, worldName } from './helionNames';

export function deployed(p:PlayerState,planet?:string) {
  const f=p.fleet;
  return !!f && f.id===p.fleetId && f.owner===p.playerId && f.status==='away' &&
    f.locationType==='planet' && validId(planet,'2-') && f.locationId===planet && planet!==p.planetId;
}

export class RaidWatch {
  readonly planet:string;
  readonly fleet:string;
  private owner:string;
  private account:number;
  private address:string;
  private home:string;
  private roster?:Arena;
  grid=new DefenseGrid();
  private seen=new Set<string>();
  private since:number;
  private last:number;
  private checkAt=0;
  private stale?:PlayerState['raid'];
  private arrival:number;
  private moves=new Map<string,boolean>();
  private transitions=new Map<string,number>();
  private deferred:LiveTx[]=[];
  private shieldHeight=0;
  private vulnerable?:boolean;
  private headHeight=0;
  private head='';
  // Within a deployment a hit hull can only lose health. A replacement
  // from the yard or depot has a new identity, even in the same slot.
  private wounds=new Map<string,number>();
  readonly awaiting=new Map<string,number>();
  readonly dead=new Set<string>();
  result='';
  news='';

  constructor(p:PlayerState) {
    this.planet=p.fleet!.locationId;
    this.fleet=p.fleetId;
    this.owner=p.playerId;
    this.account=p.account;
    this.address=p.address;
    this.home=p.planetId;
    this.last=this.since=p.readHeight;
    this.arrival=Number(p.target?.planetAttributes?.blockRaiderArrived) || 0;
  }
  belongs(p:PlayerState) {
    return this.owner===p.playerId && this.account===p.account && this.address===p.address &&
      this.home===p.planetId && this.fleet===p.fleetId;
  }
  here(p:PlayerState) {
    return this.belongs(p) && deployed(p,this.planet);
  }
  get moving() {return !!this.head || this.moves.size>0 || this.vulnerable!==undefined;}
  reconnect(p?:PlayerState) {
    this.moves.clear();this.vulnerable=undefined;this.head='';
    if (p) {this.grid=new DefenseGrid();this.checkAt=Date.now();this.stale=p.raid;}
  }
  private restart(height:number,arrival=0) {
    this.since=this.last=height;
    this.arrival=arrival;this.checkAt=0;this.stale=undefined;
    this.result=this.news='';this.roster=undefined;
    this.grid=new DefenseGrid();
    this.wounds.clear();this.awaiting.clear();this.dead.clear();this.seen.clear();this.reconnect();
    this.transitions.clear();this.deferred=[];
  }
  recover(p:PlayerState) {
    if (!this.checkAt || !this.here(p) || !(p.readAt>=this.checkAt) ||
        !Number.isSafeInteger(p.readHeight) || p.readHeight<=this.last) return false;
    const w=p.target?.Planet, r=p.raid, h=Number(r?.height), forward=p.fleet?.locationListForward;
    const arrival=Number(p.target?.planetAttributes?.blockRaiderArrived);
    // Only a previously empty queue gets a new arrival marker. Neither
    // promotion nor a shield cycle can prove a new visit across a gap.
    if (!this.result && !(this.arrival>0 && arrival>this.arrival && arrival>this.last)) return false;
    // readHeight can come from the socket. RaidWork independently names
    // the fleet's real position at an LCD height, even behind a shield.
    // Reject a reading still attached to the interrupted deployment.
    if (w?.id!==this.planet || !validId(w.owner,'1-') || w.owner===this.owner ||
        this.roster && w.owner!==this.roster.planet.owner ||
        w.status!=='active' && w.status!=='0' || !validId(w.locationListStart,'9-') ||
        !r || r===this.stale || r.category!=='raid' || r.objectId!==this.fleet || r.planetId!==this.planet ||
        !Number.isSafeInteger(h) || String(h)!==r.height || h<p.readHeight || arrival>h || !/^[1-9]\d{0,19}$/.test(r.workRange) ||
        !['closed','queued','waiting','eligible'].includes(r.status) ||
        (w.locationListStart!==this.fleet)!==(r.status==='queued') ||
        !!forward!==(r.status==='queued') || forward && (!validId(forward,'9-') || forward===this.fleet)) return false;
    this.restart(p.readHeight,arrival || 0);
    return true;
  }
  read(signal:AbortSignal) {
    return readArena(this.planet,signal,this.moving?undefined:this.roster);
  }
  scan(f:Arena,p?:PlayerState) {
    if (this.head && f.planet.locationListStart!==this.head) return false;
    for (const [fleet,arrived] of this.moves)
      if (f.fleets.some(x=>x.id===fleet)!==arrived) return false;
    // The flagship can power up or go dark without changing berths.
    // A stale clock must not re-arm a shot after either transition.
    if (this.vulnerable!==undefined) {
      const flag=f.fleets.find(c=>c.owner===f.planet.owner)?.commandStruct;
      const a=flag?f.structs.get(flag)?.structAttributes:undefined;
      const defending=!!a?.isOnline && !a.isDestroyed && Number(a.health)>0;
      if (f.planet.locationListStart!==this.fleet || defending===this.vulnerable ||
          (Number(f.attributes.blockStartRaid)>0)!==this.vulnerable) return false;
    }
    if (!this.grid.scan(f)) return false;
    this.reconnect();
    this.roster=f;
    this.arrival||=Number(f.attributes.blockRaiderArrived) || 0;
    if (p) for (const tx of this.deferred.splice(0)) {
      const hits=raidBeats(f,p,tx);
      if (hits.length) {this.remember(tx);this.away(p,hits);}
    }
    for (const [id,hp] of this.wounds) {
      const s=f.structs.get(id);
      const a=s?.structAttributes;
      if (!s || a?.isDestroyed || a?.health!=null && /^\d+$/.test(a.health) && Number(a.health)<=hp)
        this.awaiting.delete(id);
      else this.awaiting.set(id,hp);
    }
    return true;
  }
  receive(p:PlayerState,tx:LiveTx) {
    if (!this.belongs(p) || !Number.isSafeInteger(tx.height) || tx.height<1 || tx.height<this.since ||
        !Array.isArray(tx.events) || typeof tx.hash!=='string' || !/^[\da-f]{64}$/i.test(tx.hash) || this.seen.has(tx.hash.toUpperCase())) return;
    const ended=!!this.result;
    if (ended ? tx.height<=this.last : p.fleet && !this.here(p)) return;
    const f=this.roster;
    const beats=f && !ended?raidBeats(f,p,tx):[];
    // A shot can overtake a fleet or shield change in transit. Each
    // contact advances independently of the last animation we played.
    const late=tx.height<this.last;
    let changed=!ended && this.grid.receive(f,tx),stationed=ended,orbitUpdate:boolean|undefined,departure='';
    for (const event of tx.events) {
      // A defender can return from its own raid. If the roster hasn't
      // caught up, neither an old shot nor an old absence can be trusted.
      if (event?.type==='EventFleet') {
        const x=event.data?.fleet || event.data;
        if (!validId(x?.id,'9-') || !validId(x.owner,'1-') ||
            x.locationType!=='planet' || !validId(x.locationId,'2-')) continue;
        if (this.result) {
          // Within a single receipt require the keeper's ordered return
          // home and subsequent launch. A leading fleet update can be stale.
          if (x.id!==this.fleet || x.owner!==this.owner) continue;
          if (stationed && x.locationId===this.planet && x.status==='away') {
            this.restart(tx.height);
            this.remember(tx);
            return [];
          }
          stationed=x.locationId===this.home && x.status==='onStation';
          continue;
        }
        if (x.id===this.fleet) {
          // Only the lead fleet gets a retreat event. A queued pilot
          // leaving orbit still ends the visit and withdraws targets.
          if (!late && x.owner===this.owner) {
            if (x.status==='onStation' && x.locationId===this.home) departure='Fleet returned home';
            if (x.status==='away' && x.locationId!==this.home && x.locationId!==this.planet) departure='Fleet changed course';
          }
          continue;
        }
        if (x.owner===this.owner || x.status!=='away' && x.status!=='onStation') continue;
        const known=f?.fleets.find(y=>y.id===x.id);
        if (known && x.owner!==known.owner) continue;
        const arrived=x.locationId===this.planet;
        if (arrived && f && (x.status==='onStation')!==(x.owner===f.planet.owner)) continue;
        if (tx.height<(this.transitions.get(x.id) || 0)) continue;
        // The first sighting of a visitor can be their departure. The
        // keeper updates this planet's queue and neighboring fleets in
        // the same receipt. Ignore remote traffic without either witness.
        const prior=this.moves.get(x.id) ?? (known?true:undefined);
        if (!arrived && prior===undefined) {
          orbitUpdate??=tx.events.some(e=>{
            if (e?.type==='EventPlanet') {
              const w=e.data?.planet || e.data;
              return w?.id===this.planet && validId(w.owner,'1-') && w.owner===f?.planet.owner;
            }
            if (e?.type!=='EventFleet') return false;
            const y=e.data?.fleet || e.data;
            return y?.id===this.fleet && y.owner===this.owner && y.locationType==='planet' &&
              y.locationId===this.planet && y.status==='away';
          });
          if (!orbitUpdate) continue;
        }
        this.transitions.delete(x.id);
        this.transitions.set(x.id,tx.height);
        if (this.transitions.size>96) {
          const oldest=this.transitions.keys().next().value!;
          this.transitions.delete(oldest);
          this.moves.delete(oldest);
        }
        if (arrived!==prior) {
          this.moves.set(x.id,arrived);
          changed=true;
        }
      }
      if (this.result || event?.type!=='EventRaid') continue;
      const r=event.data?.eventRaidDetail || event.data;
      if (r?.planetId!==this.planet) continue;
      const status=String(r.status);
      // A former leader may rejoin behind us before a scan. Membership
      // alone no longer distinguishes the old formation from the new one.
      if (status==='initiated' || status==='0') {
        if (tx.height<this.headHeight || r.fleetId!==this.fleet &&
            !f?.fleets.some(x=>x.id===r.fleetId && x.status==='away')) continue;
        this.headHeight=tx.height;
        if ((this.head || f?.planet.locationListStart)!==r.fleetId) {
          this.head=r.fleetId;
          changed=true;
        }
        continue;
      }
      if (r.fleetId!==this.fleet) continue;
      if (status==='ongoing' || status==='2' || status==='shieldsVulnerable' || status==='6') {
        if (tx.height<this.shieldHeight) continue;
        this.shieldHeight=tx.height;
        this.vulnerable=status==='shieldsVulnerable' || status==='6';
        changed=true;
        continue;
      }
      if (late) continue;
      const name=displayName(f?.planet.name,worldName(this.planet,p));
      if (status==='raidSuccessful' || status==='3') {
        const victim=f?.planet.owner || (p.target?.Planet.id===this.planet && p.target.Planet.owner);
        const thefts=tx.events.filter(e=>e?.type==='EventOreTheft').map(e=>e.data?.eventOreTheftDetail || e.data)
          .filter(o=>validId(victim,'1-') && o?.thiefPlayerId===this.owner && o.victimPlayerId===victim);
        const amount=thefts.length===1?thefts[0].amount:undefined;
        this.result='Raid successful'+(!/^(0|[1-9]\d{0,15})$/.test(String(amount))?'':String(amount)==='0'?' · No ore taken':' · '+amount+' ore seized');
      } else if (status==='attackerRetreated' || status==='5') this.result='Fleet recalled from '+name;
      else if (status==='attackerDefeated' || status==='1') this.result='Fleet defeated at '+name;
      else if (status==='demilitarized' || status==='4') this.result='Demilitarized · Leaving '+name;
    }
    if (ended) return;
    this.result||=departure;
    if (this.result) this.reconnect(p);
    // A defender can fire before we identify them. Keep the first scan
    // running. Only a validated roster can confirm the hit.
    if (!beats.length && !this.result && (!f || this.moving || !p.fleet) && tx.events.some(e=>{
      if (e?.type!=='EventAttack') return false;
      const a:RawAttack=e.data?.eventAttackDetail ?? e.data;
      return Array.isArray(a?.eventAttackShotDetail) && (a.attackerStructLocationId===this.fleet ||
        a.eventAttackShotDetail.some(s=>s?.targetStructLocationId===this.fleet ||
          f?.structs.get(s?.targetStructId)?.Struct.locationId===this.fleet));
    }) && !this.deferred.some(t=>t.hash.toUpperCase()===tx.hash.toUpperCase())) {
      this.deferred.push(tx);
      if (this.deferred.length>8) this.deferred.shift();
      if (!changed) return f ? [] : undefined;
    }
    if (!beats.length && !this.result && !changed) return;
    this.remember(tx);
    if (late) {
      for (const b of beats) this.impact(b);
      return [];
    }
    return beats;
  }
  private remember(tx:LiveTx) {
    this.last=Math.max(this.last,tx.height);
    this.seen.add(tx.hash.toUpperCase());
    if (this.seen.size>96) this.seen.delete(this.seen.values().next().value!);
  }
  impact(b:HarborBeat) {
    // Interrupting the old animation can drain its last hits immediately
    // after a relaunch, before the new visit has seen a single ship.
    if (!this.roster) return;
    const hit=b.guard || b.to;
    if (hit.destroyed) this.dead.add(hit.id);
    if (hit.destroyed || hit.after!=null && b.damage>0) {
      const hp=Math.min(hit.destroyed?0:hit.after!,this.wounds.get(hit.id) ?? Infinity);
      this.wounds.set(hit.id,hp);
      this.awaiting.set(hit.id,hp);
    }
  }
  away(p:PlayerState,beats:HarborBeat[]) {
    for (const b of beats) {
      this.impact(b);
      const hit=b.guard || b.to;
      if (hit.side!=='home' || !hit.destroyed && !b.damage) continue;
      this.news=machineName(hit.id,p,'Ship')+(hit.destroyed?' lost':hit.after!=null?' · '+hit.after+' HP':' hit');
    }
  }
}
