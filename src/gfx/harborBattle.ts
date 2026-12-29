/** A short reconstruction over the live quay. Every shot and every casualty
 * comes from an EventAttack. All movement here is local to the camera. */
import * as THREE from 'three';
import type { LiveTx } from '../chain/live';
import { pilotName } from '../game/helionNames';
import { audio } from '../core/audio';
import { AMBIT_NAME, typeOf } from '../data/catalogue';
import type { PlayerState } from '../game/empire';
import { harborBeats, type HarborActor, type HarborBeat } from '../game/harborBattle';
import { HarborFire } from './harborFire';
import { finishHull } from './helionFinish';
import type { Craft } from './voyage';

const V=THREE.Vector3;
const {smoothstep}=THREE.MathUtils;
const {min,sin,exp}=Math;
const side=(a:HarborActor)=>a.side==='home' ? -1 : 1;
function pilotOf(a:HarborActor) {
  const pilot=a.pilot && pilotName(a.pilot,'');
  return pilot && pilot.length<=18?pilot:'';
}
function name(a:HarborActor) {
  if (!a.typeId) return 'Planetary cannon';
  const pilot=pilotOf(a);
  const owner=pilot?pilot+'’s ':a.side==='visitor'?'Visiting ':'';
  return owner+typeOf(a.typeId).defaultCosmeticName;
}
const receiver=(b:HarborBeat)=>b.guard || b.to;
const involved=(b:HarborBeat|undefined,a:HarborActor)=>b && (b.from.id===a.id || b.to.id===a.id);
// Fixed hulls retain their contact pose on old receipts. Buildings keep
// their foundations even when an extractor is operating offshore.
const land=(m?:HarborActor)=>m && m.typeId<14 && (m.ambit?m.ambit==='land':m.typeId>=8 && m.typeId<11);
const water=(m?:HarborActor)=>m && m.typeId<14 && (m.ambit?m.ambit==='water':m.typeId>=11);
// Barrel tips, launch rails and bomb bay in the local hull recipes.
// Mirror paired tubes so the nearer mount is visible on both sides.
const ports=[[],[.356,-.138,.744],[1.387,.469,.092],[.52,-.069,.415],
  [.527,.047,.466],[.038,-.117,.45],[.137,-.104,.123],[.056,.029,.586],
  [1.303,1.493,0],[1.351,.57,0],[-.027,1.278,0],[.64,.688,.054],[.66,.372,.077],[.659,.207,0]];

type Exchange={beats:HarborBeat[];height:number;cannon?:string;visitors?:boolean};

export class HarborBattle {
  readonly root=new THREE.Group();
  private fire=new HarborFire(this.root);
  private light=new THREE.PointLight(0xff652b,0,8);
  private seen=new Map<string,Exchange>();
  recent?:Exchange;
  loss='';
  private current?:Exchange;
  // The roster can keep a wreck in its slot for several blocks. Death is
  // final for the struct ID, never for the berth or the fleet using it.
  readonly fallen=new Set<string>();
  private index=0;
  private places=new WeakMap<HarborActor,number>();
  private reserved?:number;
  private extras=new Map<string,Craft>();
  readonly actors:Craft[]=[];
  private restore:(()=>void)[]=[];
  private origin=new V();
  private aim=new V();
  private end=new V();
  private normal=new V();
  private shield=new V();
  private lastBlast=new V();
  private ruin?:THREE.Vector3;
  private lastTick=0;
  queue:Exchange[]=[];
  replaying=false;
  landed=false;
  time=0;
  zoom=0;
  pan=0;
  lane:'sky'|'road'|'channel'|'shore'|'mixed'|'pier'='sky';
  readonly center=new V();

  constructor(parent:THREE.Scene,private fit:(typeId:number,hostile:boolean)=>Craft,
              private discard:(pool:Map<string,Craft>)=>void) {
    this.root.visible=false;
    this.root.add(this.light);
    parent.add(this.root);
  }

  get active() {return this.current?.beats[this.index];}
  get engaged() {return this.active && (this.time || this.index);}
  get installation() {return (this.current || this.recent)?.beats.find(b=>b.to.typeId>=14)?.to.id;}
  get latest() {return this.recent?.height;}

  // Keep the attacker in view as the battery answers. A road unit
  // crosses in front of the pier, a flyer banks away over the channel.
  private firingLane(a:HarborActor,y?:number) {
    const p=this.shield;
    return water(a) ? p.set(1.85,y??-.59,-6.88) : land(a) ? p.set(1.44,y??.65,4.42) : p.set(1.12,3.92,-3.81);
  }
  sight(id:string,still:boolean) {
    if (this.current?.cannon!==id || this.fallen.has(id)) return;
    const firing=this.active!.kind==='cannon';
    const next=this.current.beats[this.index+Number(!firing)];
    if (next?.kind!=='cannon') return;
    const weight=still ? 1 : firing ? 1-smoothstep(this.time,1.36,1.91) : smoothstep(this.time,.22,1.25);
    return {point:this.firingLane(next.to),weight};
  }
  get title() {
    const b=this.active!,hit=receiver(b);
    // In a recorded duel the camera follows the visitor who fired, not the home pilot.
    if (this.replaying && this.current?.visitors) {
      const from=pilotOf(b.from), to=pilotOf(hit);
      if (from && to) return this.landed?to+'’s flagship lost':from+' fires';
    }
    if (this.landed && hit.destroyed && !b.guard && b.kind==='shot')
      return typeOf(hit.typeId).defaultCosmeticName+(hit.side==='home'?' lost':' destroyed');
    if (this.landed && b.miss) return b.miss==='planet' ? 'Planetary intercept' : 'Evasive action';
    return this.landed && b.guard ? 'Intercept' : b.kind==='counter' ? 'Counterfire' :
      b.kind==='recoil' ? 'Recoil' : b.kind==='blast' ? 'Blast damage' :
      b.kind==='cannon' ? 'Planetary fire' : b.from.side==='home' ? 'Opening fire' : 'Incoming fire';
  }
  get caption() {
    const b=this.active!, hit=receiver(b);
    const line=b.kind==='recoil' ? name(hit) : name(b.from)+' → '+name(b.to);
    if (!this.landed) return line;
    if (b.miss) return b.miss==='planet' ? name(b.from)+' was stopped short of '+name(b.to) :
      name(b.to)+' evaded '+name(b.from);
    const health=hit.before!=null && hit.after!=null ? hit.before===hit.after ? 'No damage' :
      hit.before+'\u00a0→\u00a0'+hit.after+'\u00a0HP' : b.damage+' damage';
    return (b.guard ? name(hit)+' took the hit for '+name(b.to) : line)+' · '+health+(hit.destroyed?' · Destroyed':'');
  }
  get label() {
    const c=this.current!;
    const mount=this.active?.mount;
    const ambit=receiver(this.active!).ambit;
    return (this.replaying?'Replay':mount || 'Home orbit')+' · '+(ambit?AMBIT_NAME[ambit]:'Layer unknown')+
      (c.beats.length>1?' · '+(this.index+1)+' / '+c.beats.length:'')+
      (this.queue.length?' · '+this.queue.length+' queued':'');
  }

  receive(p:PlayerState,tx:LiveTx,watch:boolean) {
    if (typeof tx.hash!=='string') return;
    const hash=tx.hash.toUpperCase();
    if (this.seen.has(hash)) return;
    const beats=harborBeats(p,tx);
    if (!beats.length) return;
    // The receipt credits the battery as a whole. Only anchor its muzzle
    // to a particular turret if exactly one was operational at the time.
    const guns=[...p.structs.values()].filter(s=>s.locationId===p.planetId && s.typeId===19 &&
      s.built && s.online && !s.destroyed);
    const cannon=Number(p.planet?.planetAttributes?.defensiveCannonQuantity)===1 && guns.length===1 ? guns[0].id : undefined;
    if (this.seen.size>=64) this.seen.delete(this.seen.keys().next().value!);
    const item={height:tx.height,beats,cannon};
    this.seen.set(hash,item);
    // A late block can confirm a death but cannot take over the camera
    // or replace the latest replay. Several transactions can share a block.
    if (this.recent && tx.height<this.recent.height) return this.remember(beats);
    this.recent=item;
    const casualty=beats.map(receiver).find(m=>m.destroyed);
    this.loss=casualty ? name(casualty)+' destroyed · Ship log' : '';
    if (!watch) return this.remember(beats);
    if (this.replaying) this.stop();
    if (!this.active) this.begin(this.recent);
    else {
      // Keep at most two beats between the current and newest exchanges.
      // Prefer a confirmed loss over routine fire, in original order.
      while (this.queue.reduce((n,x)=>n+x.beats.length,0)>2) {
        const i=this.queue.findIndex(x=>!x.beats.some(b=>receiver(b).destroyed));
        this.remember(this.queue.splice(i<0 ? 0 : i,1)[0].beats);
      }
      this.queue.push(this.recent);
    }
    return true;
  }

  private remember(beats:HarborBeat[]) {
    for (const b of beats) {
      const hit=receiver(b);
      if (hit.destroyed) this.fallen.add(hit.id);
      if (this.fallen.size>128) this.fallen.delete(this.fallen.values().next().value!);
    }
  }

  /** Retire casualties and both sides of their guard assignments in
   * reports and on the field. Never change the slot arrays or the
   * commander reading used for order review. */
  reports(p:PlayerState) {
    let view=p;
    if (this.fallen.size) for (const [id,s] of p.structs) {
      const lost=this.fallen.has(id), released=this.fallen.has('5-'+s.protectedStructIndex);
      if (!lost && !released && !s.defenders.some(d=>this.fallen.has(d))) continue;
      if (view===p) view={...p,structs:new Map(p.structs)};
      view.structs.set(id,lost ? {...s,destroyed:true,online:false,health:0,defenders:[]} :
        {...s,protectedStructIndex:released?0:s.protectedStructIndex,defenders:s.defenders.filter(d=>!this.fallen.has(d))});
    }
    return view;
  }

  /** An individual log row addresses one attack within a transaction. */
  recording(id:string) {
    const item=this.seen.get(id.split(':')[1]);
    if (!item) return;
    const beats=item.beats.filter(b=>('shot:'+b.id).startsWith(id+':'));
    if (!beats.length) return;
    const key=beats.find(b=>receiver(b).destroyed) || beats.find(b=>b.kind==='shot') || beats[0];
    const hit=receiver(key);
    const headline=key.miss==='planet' ? 'Planetary intercept' : name(hit)+
      (hit.destroyed ? ' destroyed' : key.miss ? ' evaded' : key.guard ? ' intercepted' :
        key.damage ? ' hit' : ' under fire');
    return {...item,beats,headline,loss:!!hit.destroyed};
  }

  replay(exchange=this.recent) {
    if (!exchange || this.active) return;
    this.replaying=true;
    this.begin(exchange);
  }

  private begin(exchange:Exchange) {
    this.current=exchange;
    this.landed=false;
    this.lastTick=Date.now();
    this.time=this.index=0;
    this.root.visible=true;
  }

  /** Undo choreography before the ordinary patrol, interaction or snapshot
   * reconciliation touches the same model. Never write through to the LCD. */
  resetPose() {
    for (const restore of this.restore) restore();
    this.restore.length=this.actors.length=0;
  }
  private clear() {
    this.resetPose();
    this.reserved=undefined;
    this.ruin=undefined;
    for (const m of this.extras.values()) m.root.removeFromParent();
    this.discard(this.extras);
    this.fire.clear();
    this.pan=this.zoom=this.light.intensity=0;
    this.current=undefined;
    this.root.visible=false;
  }
  stop() {
    if (this.current && !this.replaying) this.remember(this.current.beats);
    for (const item of this.queue) this.remember(item.beats);
    this.clear();
    this.queue.length=0;
    this.replaying=false;
  }
  dispose() {
    this.stop();
    this.fire.dispose();
    this.root.removeFromParent();
  }

  // Reuse the real actors at the pier. A fighter outside the two patrol
  // berths, or a casualty already gone from the snapshot, gets a temporary
  // receipt model. It has no selection surface or order controls.
  private find(pool:Map<string,Craft>,a:HarborActor) {
    if (!a.typeId) return;
    const live=pool.get(a.id) || pool.get(a.location);
    if (live && a.typeId>=14) this.places.set(a,live.position.x);
    if (live && live.typeId===a.typeId && (!live.flag || live.flag===a.id)) return live;
    let m=this.extras.get(a.id);
    if (!m) {
      m=this.fit(a.typeId,a.side==='visitor');
      finishHull(m.body.material,a.id);
      this.extras.set(a.id,m);
      this.root.add(m.root);
      m.air=a.typeId<8 && !water(a) && !land(a);
      for (const jet of m.jets) jet.visible=m.air;
      m.root.scale.setScalar(m.air ? 1.72 : water(a) ? 2.82 : 1.88);
      if (m.air) m.root.position.set(side(a)*11,4.1,-4.3);
      m.root.rotation.set(0,a.side==='home' ? -.34 : Math.PI+.44,0,'YXZ');
    }
    if (a.typeId>=14) {
      // The LCD can remove a casualty before the shot starts. Reconstruct
      // it on its inspection pad without firing at today's occupant.
      const x=this.reserved=this.places.get(a) ?? (a.typeId===15 ? 0 : a.typeId===19 ? 4 : -4);
      m.root.position.set(x,.01,x ? .3 : 1.1);
      m.root.rotation.y=a.typeId===14 ? .4 : a.typeId===19 ? -2.65 : -.48;
      m.root.scale.setScalar(2.79);
    }
    m.root.visible=true;
    return m;
  }

  /** Fleet meshes pivot at their centres. Keep keel and tracks in contact
   * with the scene, including when an escort is scaled down for a pass. */
  private station(m:Craft,a:HarborActor,guard?:number) {
    const {position:p,scale}=m.root;
    const sea=water(a),road=this.lane==='road';
    if (guard!=null) scale.multiplyScalar(.8);
    p.y=sea ? -.93-m.body.position.y*scale.x : (road ? -.28 : -.14)+m.height*scale.x*.5;
    p.z=sea ? -6.88 : road ? 4.42 : -1.48;
    p.x=side(a)*(sea && this.lane==='shore' ? 1.85 : sea || road ? 3.55 : 2.04);
    if (guard!=null) {
      p.x=side(a)*(sea || road ? 1.88-1.59*guard : 1.13-1.1*guard);
      p.z+=(road ? .9 : sea ? -1.62 : -.45)*(1-guard);
    }
  }

  private save(m:Craft) {
    const {root:r,fx}=m;
    const p=r.position.clone(), q=r.quaternion.clone(), size=r.scale.x, shade=fx.uShade.value,flash=fx.uFlash.value;
    const hp=m.health;
    fx.uFlash.value=0;
    this.restore.push(()=>{
      r.position.copy(p);r.quaternion.copy(q);r.scale.setScalar(size);r.visible=true;
      fx.uShade.value=shade;fx.uFlash.value=flash;
      m.health=hp;
      if (m.typeId===1) m.meter?.(hp ?? 0);
    });
  }

  private participant(m:Craft,hp?:number,a?:HarborActor) {
    this.save(m);
    this.actors.push(m);
    if (hp!=null || this.replaying) {
      m.health=hp;
      if (m.typeId===1) m.meter?.(hp ?? 0);
    }
    if (a?.typeId===1) {
      const air=!water(a) && !land(a);
      if (m.air!==air) {
        const jets=m.jets.map(j=>j.visible);
        this.restore.push(()=>{m.air=!air;m.jets.forEach((j,i)=>j.visible=jets[i]);});
        m.air=air;
        for (const jet of m.jets) jet.visible=air;
        if (!air) m.root.rotation.x=m.root.rotation.z=0;
      }
    }
  }

  /** Bring both lines abreast of the channel. Keep water and land units
   * at the surface and rigs fixed to their foundations. */
  private frame(m:Craft,a:HarborActor,point:THREE.Vector3,move:number,evade:number) {
    const r=m.root;
    this.participant(m,a.before,a);
    if (m.air) {
      const sign=side(a);
      const altitude=a.ambit==='space'?4.12:a.ambit==='air'?3.4:3.74;
      r.position.lerp(point.set(sign*3.18,altitude+sign*.19-evade*.68,-1.56+evade*.62),move);
      const yaw=sign===1 ? Math.PI+.38 : -.31;
      r.quaternion.slerp(new THREE.Quaternion().setFromEuler(
        new THREE.Euler(.3+evade*1.32,yaw+.36*evade,.04-evade*.13,'YZX')),move);
      r.scale.lerp(point.setScalar(a.typeId===1?2.64:2.24),move);
    } else if (a.typeId<14) this.station(m,a);
    point.copy(r.position);
    if (a.typeId>=14) point.y+=r.scale.x*m.height*.65;
  }

  draw(pool:Map<string,Craft>,dt:number,still:boolean):void {
    const b=this.active;
    if (!b) return;
    if (document.hidden || Date.now()-this.lastTick>5000) {this.stop();return;}
    this.lastTick=Date.now();
    const hit=receiver(b), dead=!!hit.destroyed;
    const impact=b.kind==='recoil' ? .32 : b.guard ? .89 : .78;
    const duration=impact+(dead ? 1.61 : 1.18);
    const prev=this.time;
    this.time+=dt*(this.queue.length ? 1.55 : 1);
    if (this.time>=duration) {
      if (dead && !this.replaying) this.remember([b]);
      this.clearActors();
      // A single transaction may contain many attacks. Finish the current
      // impact before catching up, and apply all remaining confirmed losses.
      if (++this.index>=this.current!.beats.length || this.queue.length && this.index>=3) {
        if (this.active) this.remember(this.current!.beats);
        const next=this.queue.shift();
        this.clear();
        if (!next) {this.replaying=false;return;}
        this.begin(next);
      } else if (this.active?.kind==='shot') {
        // Another target in the same receipt may need a different pad.
        this.reserved=undefined;
        this.ruin=undefined;
      }
      this.time=0;
      return this.draw(pool,0,still);
    }

    const t=still ? impact+.094 : this.time, age=t-impact;
    this.landed=age>=0;
    const release=1-smoothstep(t,duration-.45,duration);
    const approach=smoothstep(t,0,.36), move=approach*release;
    // Hold the lens through a linked exchange. The aircraft can change
    // places for a counter without the camera pulling out and back in.
    const last=this.current!.beats[this.index-1],next=this.current!.beats[this.index+1];
    this.zoom=(last ? 1 : approach)*(next ? 1 : release);
    // Stay on a ship as it switches between taking fire and answering.
    // A bomber behind a sacrificed escort must not fly away and re-enter.
    const track=(a:HarborActor)=>(involved(last,a) ? 1 : approach)*(involved(next,a) ? 1 : release);
    const {origin,aim,end,normal,shield,light}=this;
    const home=b.from.side==='home', blast=b.kind==='blast';
    const from=b.kind==='recoil' || blast ? undefined : this.find(pool,b.from);
    const to=this.find(pool,b.to)!;
    const guard=b.guard && this.find(pool,b.guard);
    const battery=b.kind==='cannon' || b.to.typeId>=14;
    const source=from && b.from;
    const sea=water(source) || water(b.to) || water(b.guard);
    const ground=land(source) || land(b.to) || land(b.guard);
    if (sea) this.lane=battery ? 'shore' : water(source) && water(b.to) ? 'channel' : 'mixed';
    else if (ground) this.lane=land(source) && land(b.to) || battery && (!source || land(source)) ? 'road' : 'mixed';
    else this.lane=battery ? 'pier' : 'sky';
    const victim=guard || to;
    const evade=b.miss==='evade' ? smoothstep(t,.28,.73)*release : 0;
    this.frame(to,b.to,aim,track(b.to),evade);
    if (from) {
      const answer=next?.kind==='cannon' && next.to.id===b.from.id;
      this.frame(from,b.from,origin,track(b.from),0);
      // A bomber presses on after release. A fighter banks into the
      // strafing run and pulls up as the last tracer reaches the target.
      if (from.typeId===6 || from.typeId===3 && (b.projectiles || 0)>1) {
        const pass=smoothstep(t,.2,1.23), bank=sin(pass*Math.PI)*move;
        origin.x-=side(b.from)*1.87*pass*move;
        origin.z+=.84*bank;
        origin.y-=.39*bank;
        from.root.position.copy(origin);
        from.root.rotation.x+=.71*bank;
        from.root.rotation.z+=.29*(pass-.5)*move;
      }
      if (answer) {
        const u=smoothstep(age,.34,1.13);
        origin.copy(from.root.position.lerp(this.firingLane(b.from,origin.y),u));
      }
    }
    else if (blast) origin.copy(this.lastBlast);
    else if (b.kind==='recoil') origin.copy(aim);
    else {
      const id=this.current!.cannon || '',gun=pool.get(id);
      aim.copy(to.root.position.lerp(this.firingLane(b.to,aim.y),release));
      // Without the original turret, let the shot enter from outside
      // the frame. Never put a muzzle flash on the replacement.
      if (gun?.active && gun.joints?.muzzle && !this.fallen.has(id) && gun.position.x!==this.reserved)
        gun.body.localToWorld(origin.copy(gun.joints.muzzle));
      else origin.set(-24,1.42,aim.z);
    }

    if (this.lane==='channel' && from) {
      // Both vessels make headway through the answering shot.
      origin.x=from.root.position.x=side(b.from)*(3.82-.3*(t+(this.index ? 1.96 : 0)));
      aim.x=to.root.position.x=-origin.x;
      to.root.rotation.set(0,home ? Math.PI : 0,0,'YXZ');
    }
    this.center.lerpVectors(origin,aim,.5);
    // Leave room for the full height of the battery throughout the reply.
    if (this.lane==='shore') this.center.set(0,0,-2.32);
    if (this.lane==='road' && battery) this.center.set(0,1.11,2.94);
    if (this.lane==='pier') this.center.set(0,2.29,-.3);
    // Keep the recorded condition of the stricken installation through
    // the battery's answer, even when the colony read still predates it.
    if (b.kind==='cannon' && last) {
      const rig=receiver(last);
      if (rig.typeId>=14 && rig.after) {
        this.participant(this.find(pool,rig)!,rig.after);
      }
    }
    // Keep uninvolved aircraft clear of the firing lane. Today's visitor
    // may not have been present for a replay, even in the same fleet.
    let left=0;
    for (const [id,m] of pool) if (this.fallen.has(m.flag || id) && m!==from && m!==to && m!==guard ||
        m.typeId>=14 && m.position.x===this.reserved ||
        this.replaying && m.flag && m!==from && m!==to && m!==guard) {
      this.save(m);
      m.root.visible=false;
    } else if (m.air && m!==from && m!==to && m!==guard) {
      this.save(m);
      const x=m.flag ? 5.6 : -5.6+left++*2.42;
      m.root.position.lerp(normal.set(x,5.42,this.lane==='sky' ? -5.9 : -10),this.zoom);
      m.root.scale.multiplyScalar(1-.34*this.zoom);
    }

    normal.subVectors(aim,origin).normalize();
    if (from && ports[from.typeId]) {
      const kick=smoothstep(t,.22,.26)*(1-smoothstep(t,.26,.55));
      if (from.air) from.root.position.addScaledVector(normal,-.19*kick);
      else {
        from.root.rotation.set(0,Math.atan2(-normal.z,normal.x),0,'YXZ');
        from.root.position.x-=normal.x*.11*kick;
      }
      const i=from.typeId;
      origin.fromArray(ports[i]);
      if (b.weapon==='guided') {
        if (i===2) origin.set(.117,.427,.072);
        if (i===11) origin.set(-.155,.316,.448);
      }
      if (!home) origin.z*=-1;
      from.body.localToWorld(origin);
      normal.subVectors(aim,origin).normalize();
    }
    let radius=.6;
    end.copy(aim);
    if (guard) {
      this.participant(guard,hit.before,hit);
      const r=guard.root;
      const u=smoothstep(t,.066,.66)*release;
      if (guard.air) {
        // Bank into the foreground so a crossing escort never clips its charge.
        shield.lerpVectors(aim,origin,.47);
        r.position.lerp(shield,u);
        r.position.z+=1.84*sin(u*Math.PI);
        r.position.y-=.46*sin(u*Math.PI);
        r.rotation.x+=u*.21+sin(u*Math.PI)*.93;
        r.scale.lerp(shield.setScalar(1.78),u);
      } else if (guard.typeId<14) {
        this.station(guard,hit,u);
        // Cover a pier from the service gap beside it. The central stack
        // would otherwise hide a tank reacting to fire from the water.
        if (battery && land(hit) && this.lane!=='road')
          r.position.x=(aim.x>0 ? 1 : -1)*(3.36-1.32*u);
      }
      end.copy(r.position);
      if (guard.typeId>=14) end.y+=r.scale.x*guard.height*.55;
      radius=r.scale.x*.59;
      normal.subVectors(end,origin).normalize();
      end.addScaledVector(normal,-radius);
    } else if (b.miss==='planet') {
      end.lerp(origin,.35);
      radius=min(1.8,aim.distanceTo(end));
    } else if (evade) end.y+=1.14*evade;
    else if (!dead && b.kind!=='recoil') end.addScaledVector(normal,-to.root.scale.x*.29);

    // Transfer attention from the muzzle to the actual point of contact,
    // including an intervening shield. Leave room for both ends of the shot.
    const gaze=THREE.MathUtils.lerp(origin.x,end.x,smoothstep(t,.18,impact));
    this.pan=still ? 0 : .12*move*THREE.MathUtils.clamp(gaze,-3.5,3.5);
    const r=victim.root;
    if (age>=0 && (b.damage || dead)) {
      const pulse=exp(-6*age);
      victim.fx.uFlash.value=still ? .22 : pulse;
      victim.fx.uShade.value*=1-.42*release;
      if (hit.after!=null) victim.health=hit.after;
      if (hit.typeId===1 && hit.after!=null) victim.meter?.(hit.after);
      if (!still && hit.typeId<14) {
        const kick=sin(min(1,age/.62)*Math.PI)*exp(-age*2);
        if (victim.air) {
          r.position.addScaledVector(normal,.84*kick);
          r.rotation.z+=.39*kick*side(hit);
          r.rotation.x+=.45*kick;
        } else {
          r.position.x+=normal.x*.36*kick;
          r.rotation.x+=(water(hit) ? .46 : .11)*kick;
        }
      }
      if (dead) {
        if (prev<impact) {
          this.lastBlast.copy(r.position);
          if (hit.typeId>=14) this.ruin??=r.position.clone();
        }
        if (!still) {
          const fall=smoothstep(age,0,.49);
          if (hit.typeId>=14) r.scale.y*=1-fall;
          else {
            r.position.y-=fall*fall*1.51;
            r.rotation.x+=fall*2.9;
            r.scale.multiplyScalar(1-fall);
          }
          r.visible=fall<1;
        }
      }
    }
    const launch=t<.22 ? smoothstep(t,0,.22) : exp(-11*(t-.22));
    light.position.copy(age<0 ? origin : end);
    light.color.setHex(age<0 && home || age>=0 && (guard || b.miss==='planet') && !home ? 0x56faff : 0xff762e);
    light.intensity=age<0 ? launch*7 : evade ? 0 : (dead?35:15)*exp(-5*age);
    this.fire.draw({origin,end,aim,time:t,impact,duration,home,blocked:!!guard,damage:b.damage,
      destroyed:dead,still,radius,kind:b.kind,miss:b.miss,weapon:b.weapon,projectiles:b.projectiles,ruin:this.ruin,
      boats:this.lane==='channel' && from ? [from.root,to.root] : undefined,
      shooter:from?.typeId});
    if (!this.replaying) {
      if (prev<.22 && this.time>=.22 && b.kind!=='recoil')
        audio.play(b.kind==='cannon'?'cannon':b.weapon==='guided'?'missile':'laser',.48);
      if (prev<impact && this.time>=impact)
        audio.play(dead?'explosion':evade?'evade':guard || b.miss?'shield':'impact',.53);
    }
  }
  private clearActors() {
    for (const m of this.extras.values()) m.root.visible=false;
    this.fire.clear();
    this.light.intensity=0;
  }
}
