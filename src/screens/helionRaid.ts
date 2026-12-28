/** The orbit belongs to a confirmed visit. Keep the last complete scan
 * on screen during combat, then reconcile the receipt against the LCD. */
import { live, type LiveTx } from '../chain/live';
import { audio } from '../core/audio';
import { h } from '../core/dom';
import { AMBIT_NAME, reachLabel, roleOf, weaponField, weaponLabel, type WeaponSystem } from '../data/catalogue';
import { currentReading } from '../game/bridge';
import { fireKey, friendly, readArena, type Arena } from '../game/bridgeFight';
import { validId } from '../game/depotId';
import { empire, type OwnedStruct, type PlayerState } from '../game/empire';
import { raidBeats, type HarborBeat } from '../game/harborBattle';
import { recallReason } from '../game/homeworld';
import { workDelay } from '../game/voyage';
import { RaidStage, approach } from '../gfx/raidStage';
import type { FieldPiece } from '../gfx/voyage';
import { txq } from '../wallet/queue';
import { asOwned, attackBlock, defenses } from './planetActions';
import { bar, check, info, key, nameOf, unit, weapons, type FieldHost, type Picture } from './helionField';
import '../styles/helionRaid.css';

export function deployed(p:PlayerState,planet?:string) {
  const f=p.fleet;
  return !!f && f.id===p.fleetId && f.owner===p.playerId && f.status==='away' &&
    f.locationType==='planet' && validId(planet,'2-') && f.locationId===planet && planet!==p.planetId;
}

const roles:Record<number,string>={1:'Flagship',14:'Extractor',15:'Refinery',16:'Shield',17:'Jammer',19:'Cannon'};
const role=(s:OwnedStruct)=>roles[s.typeId] || s.type!.type;
const formation=(s:OwnedStruct)=>s.typeId===1?0:ready(s)?1:2;
const ready=(s:OwnedStruct)=>s.built && s.online && !s.destroyed && s.health>0;
const integer=(v:unknown)=>/^\d{1,16}$/.test(String(v))?String(v):'—';
const pageSize=3;
type Line='orbit'|'surface'|'visitors';
function objective(p:PlayerState,f:Arena,flag?:OwnedStruct) {
  const ahead=f.fleets.filter(x=>x.status==='away').findIndex(x=>x.id===p.fleetId);
  if (ahead>0) return 'Queue #'+(ahead+1)+' · Only adjacent fleets in reach';
  if (flag && ready(flag)) return 'Disable the flagship to start the raid clock';
  const r=p.raid;
  if (r && r.planetId===f.planet.id && r.objectId===p.fleetId && f.planet.locationListStart===p.fleetId &&
      Number(r.startHeight)>0 && r.startHeight===f.attributes.blockStartRaid) {
    if (r.status==='eligible') return 'Hold until the ore is secure · Check Orders';
    if (r.status==='waiting') {
      const wait=workDelay(r.firstLegalHeight,live.height);
      return wait?'Earliest breach in '+wait:'Holding position · Check Orders';
    }
  }
  return 'Flagship down · Check raid progress in Orders';
}

export class HelionRaid {
  readonly phase='raid';
  get inspectedId() {return this.source;}
  readonly stage:RaidStage;
  readonly planet:string;
  private fleet:string;
  private arena?:Arena;
  private request?:AbortController;
  private unsubscribe:()=>void;
  private next=0;
  private failure='';
  private source:string;
  private inspected='';
  private weapon?:WeaponSystem;
  private targets:string[]=[];
  private facts='';
  private ownPage=0;
  private page=0;
  private line?:Line;
  private entries=new Map<string,()=>void>();
  private queue:HarborBeat[]=[];
  private seen=new Set<string>();
  private last=0;
  private awaiting=new Map<string,number>();
  private dead=new Set<string>();
  private report='';
  private until=0;
  serial=0;
  result='';

  constructor(private host:FieldHost,p:PlayerState,id:string,origin:string) {
    this.planet=p.fleet!.locationId;
    this.fleet=p.fleetId;
    this.source=id;
    this.stage=new RaidStage(origin);
    this.unsubscribe=live.onTx(tx=>this.receive(tx));
    if (origin) audio.play('warp',.52);
    void this.scan();
  }
  here(p:PlayerState) {return this.fleet===p.fleetId && deployed(p,this.planet);}
  close() {this.serial++;this.request?.abort();this.unsubscribe();this.stage.dispose();this.entries.clear();}
  private change() {this.serial++;this.host.update();}
  private clear() {this.targets=[];this.facts=this.inspected='';}
  private say(text:string) {this.report=text;this.until=Date.now()+4800;}
  private async scan() {
    if (this.request || this.stage.beat || this.result) return;
    const ctl=this.request=new AbortController();
    this.host.update();
    try {
      const f=await readArena(this.planet,ctl.signal);
      if (ctl.signal.aborted) return;
      const me=this.host.reading();
      const present=f.fleets.some(x=>x.id===this.fleet && x.owner===me.playerId && x.status==='away');
      this.failure=f.issue || (!present?'Waiting for the fleet in the visitor queue.':'');
      if (!this.failure) {
        this.arena=f;
        for (const [id,hp] of this.awaiting) {
          const s=f.structs.get(id);
          if (!s || s.structAttributes?.isDestroyed || Number(s.structAttributes?.health)<=hp) this.awaiting.delete(id);
        }
      }
    } catch (e) {
      if (!ctl.signal.aborted) this.failure=(e as Error).message || 'Scan interrupted.';
    } finally {
      if (!ctl.signal.aborted) {
        this.request=undefined;
        if (this.failure) {this.clear();this.serial++;}
        this.next=Date.now()+(this.failure?9000:this.awaiting.size?2500:22000);
        this.host.update();
      }
    }
  }
  recheck=()=>{this.clear();this.change();void this.scan();};
  queued() {this.clear();this.change();}
  private receive(tx:LiveTx) {
    const p=this.host.reading(), f=this.arena;
    if (this.result || !this.here(p) || !Number.isSafeInteger(tx.height) || tx.height<1 || !Array.isArray(tx.events) || !/^[\da-f]{64}$/i.test(tx.hash) ||
        tx.height<this.last || this.seen.has(tx.hash.toUpperCase())) return;
    for (const event of tx.events) {
      if (event.type!=='EventRaid') continue;
      const r=event.data?.eventRaidDetail || event.data;
      if (r?.planetId!==this.planet || r.fleetId!==this.fleet) continue;
      if (r.status==='raidSuccessful' || String(r.status)==='3') {
        const ore=tx.events.filter(e=>e.type==='EventOreTheft').map(e=>e.data?.eventOreTheftDetail || e.data)
          .find(o=>o?.thiefPlayerId===p.playerId && o.victimPlayerId===(f?.planet.owner || p.target?.Planet.owner));
        const amount=integer(ore?.amount ?? r.seizedOre);
        this.result='Raid successful'+(amount==='—'?'':' · '+amount+' ore seized');
      } else if (r.status==='attackerRetreated') this.result='Fleet recalled from '+this.planet;
      else if (r.status==='attackerDefeated') this.result='Fleet defeated at '+this.planet;
      else if (r.status==='demilitarized') this.result='Demilitarized · Leaving '+this.planet;
      this.next=0;
    }
    const beats=f?raidBeats(f,p,tx):[];
    if (!beats.length && !this.result) return;
    this.last=tx.height;
    this.seen.add(tx.hash.toUpperCase());
    if (this.seen.size>96) this.seen.delete(this.seen.values().next().value!);
    this.request?.abort();this.request=undefined;
    this.host.volley();this.clear();
    this.stage.travel=approach;
    this.queue.push(...beats);
    if (!this.stage.beat) this.advance();
    if (document.hidden || !currentReading(p) || Date.now()-tx.time>10000 || this.queue.length>12) this.finishExchange();
    else if (beats.length) this.host.witnessed(tx.hash);
    this.change();
  }
  private advance() {
    const b=this.stage.beat;
    if (b) {
      const hit=b.guard || b.to;
      if (hit.destroyed) this.dead.add(hit.id);
      if (hit.destroyed || hit.after!=null && b.damage>0) this.awaiting.set(hit.id,hit.after ?? 0);
    }
    this.stage.time=0;
    this.stage.beat=this.queue.shift();
    if (!this.stage.beat) {
      this.next=0;
      void empire.refresh(this.host.reading().playerId);
    }
    this.host.update();
  }
  finishExchange=()=>{
    this.stage.travel=approach;
    while (this.stage.beat) this.advance();
    this.change();
  };
  tick(dt:number) {
    const stage=this.stage, now=Date.now();
    if (stage.travelling) {
      stage.travel+=dt;
      if (!stage.travelling) {audio.play('ping',.35);this.change();}
    }
    if (this.report && now>=this.until) {this.report='';this.host.update();}
    const b=stage.beat;
    if (b) {
      if (document.hidden) return this.finishExchange();
      const before=stage.time;
      stage.time+=dt*(this.queue.length>2?1.8:1);
      if (before<.2 && stage.time>=.2 && b.kind!=='recoil') audio.play(b.weapon==='guided'?'missile':'cannon',.42);
      if (before<stage.impact && stage.time>=stage.impact) {
        const hit=b.guard || b.to;
        audio.play(b.miss?'evade':hit.destroyed?'explosion':b.guard?'shield':'impact',.55);
        this.host.update();
      }
      if (stage.time>=stage.duration) this.advance();
    } else if (now>=this.next && !this.result) void this.scan();
  }
  back=()=>{
    if (this.stage.beat || this.stage.travelling) this.finishExchange();
    else if (this.targets.length || this.inspected) {this.clear();this.change();}
    else if (this.source) {this.source='';this.weapon=undefined;this.change();}
    else return false;
    return true;
  };
  pick(id:string) {
    if (!id) {this.back();return;}
    const fn=this.entries.get(id);
    if (fn) {this.report='';fn();audio.play('select',.38);this.change();}
  }
  frame(p:PlayerState):Picture {
    this.entries.clear();
    const raid=this.stage,f=this.arena,b=raid.beat, planet=this.planet;
    const name=Array.from(f?.planet.name || p.target?.Planet.name || planet).slice(0,24).join('');
    const pieces:FieldPiece[]=[];
    const picture=(hud:HTMLElement,note=''):Picture=>({view:{kind:'raid',planet,pieces},hud,raid,version:f?.readAt,note});
    const scan=key('raid-scan','Scan','refresh',this.recheck,'hf-icon','',this.request?'Scanning':'');
    const recall=p.account>=0 && key('return','Recall','back',this.host.recall,'','',recallReason(p,txq.jobs));
    const simple=(title:string,line:string,sub:string,...actions:Parameters<typeof bar>)=>
      picture(h('div',{class:'hf-hud'},info(title,line,sub),bar(...actions)));
    const flight=()=>simple('Approaching '+name,'Scanning for defenses…','Fleet inbound',
      key('fight','Skip flight','play',this.finishExchange));
    if (!f || this.result && !b) {
      const fallback=[...p.structs.values()].filter(s=>s.locationId===this.fleet && s.type && !s.destroyed && !this.dead.has(s.id));
      pieces.push(...fallback.sort((a,b)=>formation(a)-formation(b)).slice(0,3).map(s=>unit(s)));
      if (raid.travelling) return flight();
      if (this.result) return simple(this.result,'Awaiting fleet position',name,this.hostButton());
      return simple(this.failure?'Scan interrupted':'Scanning '+name,this.failure || 'Locating ships and defenses…',planet,scan,recall);
    }
    const ships=[...f.structs.values()].map(asOwned).filter(s=>!s.destroyed && !this.dead.has(s.id));
    // A read can trail the receipt by a few blocks. Apply the exact HP
    // only to these display copies. Fire is disabled until a fresh scan.
    for (const s of ships) s.health=this.awaiting.get(s.id) ?? s.health;
    const own=ships.filter(s=>s.locationId===this.fleet).sort((a,b)=>formation(a)-formation(b));
    const rivals=ships.filter(s=>s.locationId!==this.fleet);
    const command=f.fleets.find(x=>x.owner===f.planet.owner && x.status==='onStation')?.commandStruct;
    const flag=rivals.find(s=>s.id===command);
    const orbit=rivals.filter(s=>s.locationType==='fleet' && f.structs.get(s.id)!.Struct.owner===f.planet.owner);
    const surface=rivals.filter(s=>s.locationType==='planet').sort((a,b)=>Number(b.typeId>=16)-Number(a.typeId>=16));
    const visitors=rivals.filter(s=>s.locationType==='fleet' && f.structs.get(s.id)!.Struct.owner!==f.planet.owner);
    // The first view should explain who can intercept for the flagship,
    // even when that defender is in a later slot.
    const escorts=flag && defenses(f,flag).guards;
    const priority=(s:OwnedStruct)=>s===flag?0:escorts?.includes(s.id)?1:2;
    orbit.sort((a,b)=>priority(a)-priority(b));
    const lines={orbit,surface,visitors};
    const labels={orbit:'Defending fleet',surface:'Installations',visitors:'Visitors'};
    const queued=f.planet.locationListStart!==p.fleetId;
    const defended=flag && ready(flag);
    if (!this.line || !lines[this.line].length && rivals.length) {
      this.line=queued && visitors.length?'visitors':orbit.length?'orbit':surface.length?'surface':'visitors';
      this.page=0;
    }
    const available=lines[this.line];
    const actor=own.find(s=>s.id===this.source);
    if (this.source && (!actor || !ready(actor))) {this.source='';this.clear();this.weapon=undefined;this.serial++;}
    const weaponsHere=actor && this.source?weapons(actor):[];
    const blocked=(s:OwnedStruct,w:WeaponSystem)=>friendly(p,f,f.structs.get(s.id)!.Struct.owner)?'Ally':
      attackBlock(f,this.source,s.id,w);
    const w=this.weapon??=weaponsHere.find(g=>available.some(s=>!blocked(s,g))) || weaponsHere[0];
    const limit=w && actor?Number(weaponField(actor.type!,w,'Targets')) || 1:1;
    const facts=()=>fireKey(p,f,{kind:'fire',id:this.source,weapon:w!,targets:this.targets});
    if (this.targets.length && (this.facts!==facts() || this.targets.some(id=>!rivals.some(s=>s.id===id && w && !blocked(s,w))))) {
      this.clear();this.serial++;this.say('Orbit changed. Choose your targets again.');
    }
    const waiting=this.failure || (this.awaiting.size?'Scanning for damage…':'');
    const page=(list:OwnedStruct[],index:number)=>list.slice(index*pageSize,index*pageSize+pageSize);
    const count=(list:OwnedStruct[])=>Math.ceil(list.length/pageSize) || 1;
    this.page%=count(available);this.ownPage%=count(own);
    if (actor) this.ownPage=Math.floor(own.indexOf(actor)/pageSize);
    const cast=b?[b.from.id,b.to.id,b.guard?.id]:[];
    // Keep the same bearings during a burst. Only bring in an off-screen
    // participant if its ID occurs in the receipt.
    const show=(list:OwnedStruct[],group:OwnedStruct[])=>{
      if (b) for (const s of list) if (cast.includes(s.id) && !group.includes(s)) {
        if (group.length===pageSize) group.splice(group.findIndex(x=>!cast.includes(x.id)),1);
        group.push(s);
      }
      return group;
    };
    const friendlyLine=show(own,page(own,this.ownPage));
    const enemyLine=show(rivals,page(available,this.page));
    for (const s of friendlyLine) {
      const piece=unit(s,'own',this.source===s.id?'selected':ready(s)?undefined:'blocked');
      pieces.push(piece);
      if (!b) this.entries.set(s.id,()=>{
        if (!ready(s) || !weapons(s).length) {this.say(nameOf(s)+' · No weapon ready');return;}
        this.clear();this.source=this.source===s.id?'':s.id;this.weapon=undefined;
      });
    }
    for (const s of enemyLine) {
      const locked=this.targets.includes(s.id), why=w && blocked(s,w);
      const ally=friendly(p,f,f.structs.get(s.id)!.Struct.owner);
      const piece:FieldPiece=unit(s,ally?'ally':'target',this.inspected===s.id?'selected':ally || why?'blocked':locked?'locked':w?'ready':undefined);
      if (s.locationType==='planet' || s.id===command) piece.label=role(s);
      const cover=defenses(f,s,actor,w);
      piece.guards=cover.guards.filter(id=>!this.dead.has(id));
      if (locked) piece.counters=cover.counters;
      if (ally) piece.value='Ally';
      else if (why) piece.value='Out';
      else if (s.built && s.online) piece.value=s.health+' HP';
      pieces.push(piece);
      if (!b) this.entries.set(s.id,()=>{
        if (waiting) {this.say(waiting);return;}
        if (!w || why || ally) {
          const selected=this.inspected===s.id;
          this.clear();this.inspected=selected?'':s.id;
          return;
        }
        this.inspected='';
        this.targets=locked?this.targets.filter(id=>id!==s.id):[...this.targets.slice(Math.max(0,this.targets.length+1-limit)),s.id];
        this.facts=facts();
      });
    }
    if (raid.travelling) {this.entries.clear();return flight();}
    if (b) {
      const hit=b.guard || b.to;
      const caption=(id:string)=>{
        const s=ships.find(x=>x.id===id);
        return s?(s.locationId===this.fleet?'Your ':'')+role(s):name;
      };
      const title=b.guard?'Intercept':b.kind==='counter'?'Counterfire':b.kind==='cannon'?'Planetary cannon':
        b.kind==='blast'?'Destruction blast':b.kind==='recoil'?'Recoil':b.miss?'Evasion':b.from.side==='home'?'Salvo':'Incoming fire';
      const impact=b.miss==='planet'?'Stopped by planetary defenses':b.miss?'Evaded':
        (hit.destroyed?'Destroyed':b.damage+' damage'+(hit.after!=null?' · '+hit.after+' HP':''));
      return simple(title,caption(b.from.id)+' → '+caption(hit.id)+(raid.time>=raid.impact?' · '+impact:''),name+' / '+(hit.ambit?AMBIT_NAME[hit.ambit]:'Layer unknown'),
        key('raid-resume','Resume command','play',this.finishExchange));
    }
    const chosen=this.targets.map(id=>rivals.find(s=>s.id===id)!);
    const target=chosen.at(-1);
    const focus=enemyLine.find(s=>s.id===this.inspected);
    const text=objective(p,f,flag);
    const {planetaryShield:shield,defensiveCannonQuantity:guns}=f.attributes;
    const sub=name+' · '+integer(f.storedOre)+' ore · Shield '+integer(shield)+' · Guns '+integer(guns || 0);
    const buttons=weaponsHere.map(g=>key('arm-'+g,weaponLabel(actor!.type!,g),'missile',()=>{
      this.clear();this.weapon=g;this.change();
    },g===w?'cool':'',weaponField(actor!.type!,g,'Shots')+' × '+weaponField(actor!.type!,g,'Damage')+' · '+reachLabel(actor!.type!,g)));
    const recoil=actor && w && Number(weaponField(actor.type!,w,'RecoilDamage'));
    const risk=(actor?.hidden?' · Firing reveals you':'')+(recoil?' · Recoil '+recoil:'');
    const owner=target && f.structs.get(target.id)!.Struct.owner;
    const inspecting=target || focus;
    const aim=inspecting?role(inspecting)+' · '+inspecting.health+' HP':actor && w?nameOf(actor):
      !defended && !queued?'Hold orbit':'Select your ship';
    const warning=target?.locationType==='planet' && Number(guns)>0?'Cannon fire possible':'';
    const detail=focus && (friendly(p,f,f.structs.get(focus.id)!.Struct.owner)?'Friendly pilot':
      w?blocked(focus,w):focus.id===command?text:roleOf(focus.type!));
    const pilot=owner?f.pilots.get(owner):undefined;
    const hint=target?[pilot?.name?.slice(0,22) || owner,target.ambit,defenses(f,target,actor,w).line,
      limit>1?chosen.length+'/'+limit+' locked':warning].filter(Boolean).join(' · '):
      focus?focus.ambit+' · '+detail:
      w && (defended || queued)?enemyLine.some(s=>!blocked(s,w))?'Select '+(limit>1?limit+' targets':'a target')+' in range':'No target in range here':text;
    const fire=!waiting && w && actor && chosen.length===limit && check(this.host,p,{
      order:{kind:'fire',planet,id:actor.id,weapon:w,targets:[...this.targets]},arena:f,label:'Fire'});
    const changeLine=(line:Line)=>{
      // Do not leave a single target armed behind another page.
      this.inspected='';
      if (limit===1) this.clear();
      this.page=line===this.line?(this.page+1)%count(lines[line]):0;
      this.line=line;this.change();
    };
    // A tap on the world beneath the formation descends to its emplacements.
    // Use the same selection rules as the keyboard-accessible controls.
    this.entries.set(planet,()=>{
      if (this.line!=='surface' && surface.length) changeLine('surface');
      else if (orbit.length) changeLine('orbit');
      else if (visitors.length) changeLine('visitors');
      else this.say('No other targets in this orbit.');
    });
    const tabs=(Object.keys(lines) as Line[]).filter(l=>lines[l].length).map(l=>{
      const selected=this.line===l;
      const suffix=selected && count(lines[l])>1?' '+(this.page+1)+'/'+count(lines[l])+' ›':' '+lines[l].length;
      return h('button',{'data-k':'raid-'+l,'aria-pressed':String(selected),onclick:()=>changeLine(l)},labels[l]+suffix);
    });
    const more=count(own)>1 && h('button',{'data-k':'raid-wing',onclick:()=>{
      this.clear();this.source='';this.weapon=undefined;this.ownPage++;this.change();
    }},'Wing '+(this.ownPage+1)+'/'+count(own)+' ›');
    return picture(h('div',{class:'hr-command'},
      h('div',{class:'hr-strip'},more,tabs,scan),
      h('div',{class:'hf-hud'},!!(this.source || focus) && key('field-back','Back','back',this.back,'hf-icon'),
        info(aim,hint+risk,sub),bar(...buttons,fire || ((!w || !defended && !queued) && this.hostButton()),!w && recall,
          !w && key('raid-plan','Scout','find',()=>this.host.station('raid'))))),waiting || this.report);
  }
  private hostButton() {return key('raid-orders','Orders','queue',this.host.orders);}
}
