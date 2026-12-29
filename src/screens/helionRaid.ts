/** The orbit belongs to a confirmed visit. Keep the last complete scan
 * on screen during combat, then reconcile the receipt against the LCD. */
import { live, type LiveTx } from '../chain/live';
import { lcd } from '../chain/lcd';
import { audio } from '../core/audio';
import { h } from '../core/dom';
import { AMBIT_NAME, reachLabel, roleOf, typeOf, weaponField, weaponLabel, type Ambit, type WeaponSystem } from '../data/catalogue';
import { controls, currentReading } from '../game/bridge';
import { aimRules, fireKey, lostContact, type Arena } from '../game/bridgeFight';
import type { RaidWatch } from '../game/raidWatch';
import { empire, type OwnedStruct, type PlayerState } from '../game/empire';
import { beatCaption, type HarborBeat } from '../game/harborBattle';
import { displayName, pilotName, worldName } from '../game/helionNames';
import { shiftMode } from '../game/helionLife';
import { recallReason } from '../game/homeworld';
import { homeDistress } from '../game/raidHome';
import { raidClock } from '../game/voyage';
import { RaidStage, approach } from '../gfx/raidStage';
import { prepareHull } from '../gfx/hull/recipes';
import type { FieldPiece } from '../gfx/voyage';
import { txq } from '../wallet/queue';
import { asOwned, defenses } from './planetActions';
import { callsign } from '../game/callsign';
import { bar, check, finishHere, info, key, markReplies, sight, sightKey, unit, weapons } from './helionControls';
import type { FieldHost, Picture } from './helionField';
import '../styles/helionRaid.css';

export { RaidWatch, deployed } from '../game/raidWatch';

const roles:Record<number,string>={1:'Flagship',14:'Extractor',15:'Refinery',16:'Shield',17:'Jammer',19:'Cannon'};
const formation=(s:OwnedStruct)=>s.typeId===1?0:ready(s)?1:2;
const ready=(s:OwnedStruct)=>s.built && s.online && !s.destroyed && s.health>0;
const integer=(v:unknown)=>/^\d{1,16}$/.test(String(v))?String(v):'—';
const pageSize=3;
const moving='Defenses changed · Checking orbit';
type Line='orbit'|'surface'|'visitors';
function breach(p:PlayerState,f:Arena) {
  const r=raidClock(p,live.height,f.attributes.planetaryShield);
  if (r?.line && p.target?.Planet.id===f.planet.id && p.target.Planet.owner===f.planet.owner &&
      f.planet.locationListStart===p.fleetId && r.start===f.attributes.blockStartRaid) return r;
}
function objective(p:PlayerState,f:Arena,flag?:OwnedStruct) {
  const ahead=f.fleets.filter(x=>x.status==='away').findIndex(x=>x.id===p.fleetId);
  if (ahead>0) return ahead+(ahead===1?' fleet ahead':' fleets ahead')+' · Only adjacent fleets in reach';
  if (flag && ready(flag)) return 'Disable the flagship to breach the shields';
  return breach(p,f)?.line || 'No active flagship · Checking the breach';
}

export class HelionRaid {
  readonly phase='raid';
  get inspectedId() {return this.source;}
  readonly stage:RaidStage;
  readonly planet:string;
  private fleet:string;
  private arena?:Arena;
  private request?:AbortController;
  private next=0;
  private failure='';
  private source:string;
  private inspected='';
  private machinery?:{field:Arena;id:string;read:AbortController;until:number};
  private comparing=false;
  beacon='';
  private weapon?:WeaponSystem;
  private targets:string[]=[];
  private facts='';
  private ownPage=0;
  private page=0;
  private line?:Line;
  private installations:number[]=[];
  private entries=new Map<string,()=>void>();
  private queue:HarborBeat[]=[];
  get awaiting() {return this.visit.awaiting;}
  private get dead() {return this.visit.dead;}
  get result() {return this.visit.result;}
  private report='';
  private until=0;
  serial=0;

  constructor(private host:FieldHost,p:PlayerState,id:string,origin:string,private visit:RaidWatch,stage?:RaidStage) {
    this.planet=visit.planet;
    this.fleet=visit.fleet;
    this.source=p.account<0?'':id;
    if (p.account<0) this.inspected=id;
    this.stage=stage ?? new RaidStage(origin,this.planet);
    if (origin) audio.play('warp',.52);
    void this.scan();
  }
  here(p:PlayerState) {return this.visit.here(p);}
  compareHome=()=>{
    const p=this.host.reading();
    if (!this.beacon || !this.here(p) || !controls(p) || !currentReading(p) || !homeDistress(p,live.now(),this.host.lost) ||
        this.stage.beat || this.stage.travelling || this.result) return;
    this.clear();this.source=this.report='';this.weapon=undefined;
    this.comparing=!this.comparing;
    this.change();
  };
  interrupt() {
    this.installations.length=0;
    this.comparing=false;this.beacon='';
    this.request?.abort();this.request=undefined;
    this.clear();this.entries.clear();this.arena=undefined;this.next=0;
    this.finishExchange();
  }
  close(keep=false) {
    this.serial++;this.request?.abort();this.machinery?.read.abort();
    if (this.stage.beat) this.visit.impact(this.stage.beat);
    for (const b of this.queue) this.visit.impact(b);
    this.entries.clear();
    if (keep) return this.stage.detach();
    this.stage.dispose();
  }
  private change() {this.serial++;this.host.update();}
  private clear() {this.targets=[];this.facts=this.inspected='';this.machinery?.read.abort();this.machinery=undefined;}
  // An online bit can outlast a job or an empty hold. Only move the reel
  // when inspecting a working rig, and never delay the arrival or aim scan.
  private working(field:Arena,s:OwnedStruct) {
    const {id,typeId}=s;
    if (this.machinery?.field===field && this.machinery.id===id) return this.machinery.until>live.now();
    this.machinery?.read.abort();
    const probe=this.machinery={field,id,read:new AbortController(),until:0};
    void lcd.production(id,probe.read.signal).then(({window:w,production:v})=>{
      if (probe.read.signal.aborted || field!==this.arena || this.inspected!==id ||
          v.structId!==id || v.playerId!==field.planet.owner || v.planetId!==field.planet.id ||
          v.kind!==typeId-13 || v.job?.day!==w.day || !v.underRaid || shiftMode(v,true)!=='held') return;
      probe.until=Number(w.deadline)*1000;
      this.host.update();
    }).catch(()=>{});
    return false;
  }
  private say(text:string) {this.report=text;this.until=Date.now()+4800;}
  private async scan() {
    if (this.request || this.stage.beat || this.result) return;
    const ctl=this.request=new AbortController();
    this.host.update();
    try {
      const f=await this.visit.read(ctl.signal);
      if (ctl.signal.aborted) return;
      const me=this.host.reading();
      const present=f.fleets.some(x=>x.id===this.fleet && x.owner===me.playerId && x.status==='away');
      this.failure=f.issue || (!present?'Waiting for the fleet to reach orbit.':!this.visit.scan(f,me)?moving:'');
      if (!this.failure) {
        this.arena=f;
        if (this.visit.news) {this.say(this.visit.news);this.visit.news='';}
      }
    } catch {
      if (!ctl.signal.aborted) this.failure='Signal lost. Scan again to locate the fleet.';
    } finally {
      if (!ctl.signal.aborted) {
        this.request=undefined;
        if (this.failure) {
          const passive=this.visit.grid.pending && !this.weapon && this.inspected;
          this.clear();this.serial++;
          if (passive) this.inspected=passive;
        }
        this.next=Date.now()+(this.visit.moving || this.visit.grid.pending?1800:this.failure?9000:this.awaiting.size?2500:22000);
        this.host.update();
      }
    }
  }
  recheck=(reason?:string)=>{this.clear();if (reason) this.say(reason);this.change();void this.scan();};
  queued() {this.clear();this.change();}
  relaunch() {
    this.host.volley();
    this.report=this.source=this.failure='';this.weapon=undefined;
    this.interrupt();
  }
  receive(p:PlayerState,tx:LiveTx,beats:HarborBeat[],lost:boolean) {
    if (!beats.length && !this.result && !this.visit.moving && !this.visit.grid.pending) return this.relaunch();
    this.request?.abort();this.request=undefined;
    const observing=!this.weapon && !this.targets.length && this.inspected;
    this.host.volley();this.clear();this.entries.clear();
    if (!beats.length && !this.result) {
      if (!this.visit.moving) {
        if (observing) this.inspected=observing;
        this.failure='Checking defense power';
        this.next=Date.now()+300;this.change();return;
      }
      this.failure=moving;this.comparing=false;this.source=this.report='';this.weapon=undefined;
      this.arena=undefined;this.next=0;this.change();
      return;
    }
    this.stage.travel=approach;
    // During a rebuild or a fresh visit, the old roster is useful
    // for confirming losses only. Nothing is on screen to animate.
    if (lost || !this.arena) {
      this.visit.away(p,beats);
      this.next=0;this.change();return;
    }
    this.queue.push(...beats);
    if (!this.stage.beat) this.advance();
    if (document.hidden || !currentReading(p) || Date.now()-tx.time>10000 || this.queue.length>12) this.finishExchange();
    else if (beats.length) this.host.witnessed(tx.hash);
    this.change();
  }
  private advance() {
    const b=this.stage.beat;
    if (b) this.visit.impact(b);
    this.stage.time=0;
    this.stage.beat=this.queue.shift();
    if (!this.stage.beat) {
      this.next=0;
      void empire.refresh(this.host.reading().playerId);
    }
    // End gestures that began on a ship before this impact.
    this.change();
  }
  finishExchange=()=>{
    this.stage.travel=approach;
    while (this.stage.beat) this.advance();
    this.change();
  };
  tick(dt:number) {
    if (!this.host.fresh()) {
      if (this.arena || this.request) this.interrupt();
      return;
    }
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
    else if (this.installations.length && !this.request && !this.result && !document.hidden) {
      // Skip cached types even if a fresh HUD rebuilds the list next tick.
      while (this.installations.length && prepareHull(this.installations[0])) this.installations.shift();
    }
  }
  back=()=>{
    if (this.stage.beat || this.stage.travelling) this.finishExchange();
    else if (this.comparing) {this.comparing=false;this.change();}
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
    this.installations.length=0;
    const connected=!!p.fleet && currentReading(p),watch=p.account<0;
    if (watch && (this.source || this.weapon || this.targets.length)) {
      this.source='';this.weapon=undefined;this.clear();
    }
    const raid=this.stage,f=connected?this.arena:undefined,b=raid.beat, planet=this.planet;
    const home=connected && !this.result && !raid.travelling && !b && !watch && controls(p) && homeDistress(p,live.now(),this.host.lost);
    this.beacon=home?(home.label?home.label+' held · '+home.progress:home.arrival):'';
    if (!home && !b) this.comparing=false;
    const name=Array.from(displayName(f?.planet.name,worldName(planet,p))).slice(0,24).join('');
    const pieces:FieldPiece[]=[];
    const picture=(hud:HTMLElement,note=''):Picture=>({view:{kind:'raid',planet,pieces},hud,raid,version:f?.readAt,note});
    const scan=key('raid-scan','Scan','refresh',()=>this.recheck(),'hf-icon','',this.request?'Scanning':'');
    const recall=p.account>=0 && key('return','Recall','back',this.host.recall,'','',recallReason(p,txq.jobs));
    const simple=(title:string,line:string,sub:string,...actions:Parameters<typeof bar>)=>
      picture(h('div',{class:'hf-hud'},info(title,line,sub),bar(...actions)));
    const flight=()=>simple('Approaching '+name,'Scanning for defenses…','Fleet inbound',
      key('fight','Skip flight','play',this.finishExchange));
    const waiting=this.failure || (this.visit.moving || this.visit.grid.pending?moving:this.awaiting.size?'Scanning for damage…':
      f && Date.now()-f.readAt>=60_000?'Orbit changed. Scan again.':'');
    const compare=home && ((flag?:OwnedStruct)=>{
      this.entries.clear();
      const inspect=()=>{
        const now=this.host.reading();
        const check=controls(now) && currentReading(now) && this.here(now) && homeDistress(now,live.now(),this.host.lost);
        if (!check || now.planetId!==p.planetId || check.rig?.id!==home.rig?.id) {
          this.comparing=false;this.say('Home changed. Check orbit again.');this.change();return;
        }
        this.host.home(check.rig?.id);
      };
      const danger=this.host.breach();
      return simple(home.arrival,(home.reset?home.reset+'. ':'')+home.ore+(danger?danger+'. ':'')+'Recall gives up this raid.',
        f && !waiting?name+' · '+integer(f.storedOre)+' ore · '+objective(p,f,flag):name+' · Checking defenses',
        key('raid-stay','Stay','ship',this.back),
        key('raid-home',home.rig?'Visit rig':'See home','planet',inspect),recall);
    });
    if (!f || this.result && !b) {
      const fallback=[...p.structs.values()].filter(s=>s.locationId===this.fleet && s.type && !s.destroyed && !this.dead.has(s.id))
        .map(s=>({...s,health:this.awaiting.get(s.id) ?? s.health}));
      pieces.push(...fallback.sort((a,b)=>formation(a)-formation(b)).slice(0,3).map(s=>({...unit(s),label:callsign(s,fallback)})));
      if (raid.travelling) return flight();
      if (this.result) return simple(this.result,'Awaiting fleet position',name,!watch && this.hostButton());
      if (this.comparing && compare) return compare();
      if (!connected) return simple(...lostContact,name,!watch && this.hostButton());
      return simple(this.failure?'Scan interrupted':'Scanning orbit',this.failure || 'Locating ships and defenses…',name,scan,recall);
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
    const actor=watch?undefined:own.find(s=>s.id===this.source);
    if (this.source && (!actor || !ready(actor))) {this.source='';this.clear();this.weapon=undefined;this.serial++;}
    // Stealth changes which ships can lock a target. Keep the same
    // callsigns when the pilot switches guns, layers or pages.
    const nameOf=(s:OwnedStruct)=>callsign(s,ships);
    const weaponsHere=actor && this.source?weapons(actor):[];
    const rules=aimRules(p,f);
    const blocked=(s:OwnedStruct,w:WeaponSystem)=>rules.blocked(this.source,s.id,w);
    const w=this.weapon??=weaponsHere.find(g=>available.some(s=>!blocked(s,g))) || weaponsHere[0];
    const limit=w && actor?Number(weaponField(actor.type!,w,'Targets')) || 1:1;
    const facts=()=>fireKey(p,f,{kind:'fire',id:this.source,weapon:w!,targets:this.targets});
    if (this.targets.length && (this.facts!==facts() || this.targets.some(id=>!rivals.some(s=>s.id===id && w && !blocked(s,w))))) {
      this.clear();this.serial++;this.say('Orbit changed. Choose your targets again.');
    }
    const page=(list:OwnedStruct[],index:number)=>list.slice(index*pageSize,index*pageSize+pageSize);
    // Only prepare the first installation line from the confirmed scan.
    // Keep this off the tap that opens orbit, even on a touch screen.
    if (!waiting && this.line!=='surface' && !b)
      this.installations=page(surface,0).map(s=>s.typeId);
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
    const aiming=actor && w && !waiting && !b && !raid.travelling && !this.comparing && controls(p);
    const guns=Number(f.attributes.defensiveCannonQuantity || 0);
    const aimAt=aiming && sight(f,actor,w,rivals,blocked,nameOf,id=>this.dead.has(id));
    const captain=(s:OwnedStruct)=>{
      const id=f.structs.get(s.id)!.Struct.owner;
      return displayName(f.pilots.get(id)?.name,pilotName(id,s.locationId===this.fleet?'Attacker':id===f.planet.owner?'Defender':'Visitor'));
    };
    // The visitor can see a running machine and a blockade, never the
    // owner's local work, completion time or private orders.
    const rig=(s:OwnedStruct)=>!waiting && (s.typeId===14 || s.typeId===15) && s.built && !!f.planet.locationListStart;
    const supply=f.power?.get(f.planet.owner);
    for (const s of friendlyLine) {
      const piece=unit(s,'own',(watch?this.inspected:this.source)===s.id?'selected':ready(s)?undefined:'blocked');
      piece.label=this.comparing?displayName(p.name,'Your fleet'):nameOf(s);
      pieces.push(piece);
      if (!b) this.entries.set(s.id,()=>{
        if (watch) {this.inspected=this.inspected===s.id?'':s.id;return;}
        if (!ready(s) || !weapons(s).length) {this.say(nameOf(s)+' · No weapon ready');return;}
        this.clear();this.source=this.source===s.id?'':s.id;this.weapon=undefined;
      });
    }
    for (const s of enemyLine) {
      const locked=this.targets.includes(s.id), why=w && blocked(s,w);
      const ally=rules.ally(s.id);
      const visitor=s.typeId===1 && visitors.includes(s);
      const piece:FieldPiece=unit(s,ally?'ally':'target',this.inspected===s.id?'selected':ally || why?'blocked':aiming?locked?'locked':'ready':undefined);
      if (f.power?.get(f.structs.get(s.id)!.Struct.owner)===false) piece.powerCut=true;
      if (this.inspected===s.id && !w && rig(s) && s.online && supply && this.working(f,s)) piece.held=true;
      if (aimAt && !why) aimAt.mark(piece,s);
      else if (!waiting && !w) piece.guards=defenses(f,s).guards.filter(id=>!this.dead.has(id));
      if (ally) piece.value='Ally';
      else if (s.hidden) piece.value='Stealth';
      else if (why) piece.value='Out';
      else if (s.built && s.online) piece.value=(s.id===command || visitor) && !locked?'Flagship':s.health+' HP';
      // Both sides can have an identical flagship. The alarm is about a
      // third pilot at home, while these ships remain over the raid target.
      piece.label=this.comparing || visitor?captain(s):nameOf(s);
      pieces.push(piece);
      if (!b) this.entries.set(s.id,()=>{
        if (waiting) {this.say(waiting);return;}
        if (watch || !w || why || ally) {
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
      const landed=raid.time>=raid.impact, hit=landed && b.guard || b.to;
      const line=beatCaption(b,landed,(actor,short)=>{
        if (!actor.typeId) return name;
        const s=ships.find(x=>x.id===actor.id);
        // A wreck can still be the origin of a destruction blast.
        if (!s) return typeOf(actor.typeId).defaultCosmeticName;
        return (short?'':captain(s)+'’s ')+nameOf(s);
      });
      const title=landed && b.guard?'Intercept':b.kind==='counter'?'Counterfire':b.kind==='cannon'?'Planetary cannon':
        b.kind==='blast'?'Destruction blast':b.kind==='recoil'?'Recoil':landed && b.miss?
        b.miss==='planet'?'Planetary intercept':'Evasion':b.from.side==='home'?'Salvo':'Incoming fire';
      return simple(title,line,name+(hit.ambit?' / '+AMBIT_NAME[hit.ambit]:''),
        key('raid-resume',watch?'Resume watch':'Resume command','play',this.finishExchange));
    }
    if (this.comparing && compare) return compare(flag);
    const chosen=this.targets.map(id=>rivals.find(s=>s.id===id)!);
    const target=chosen.at(-1);
    if (target) markReplies(pieces);
    const focus=enemyLine.find(s=>s.id===this.inspected) || (watch?friendlyLine.find(s=>s.id===this.inspected):undefined);
    const dark=!queued && defended && this.line==='orbit' && f.power?.get(f.planet.owner)===false;
    const finish=!watch && !waiting && !queued && !defended && !target && breach(p,f)?.status==='eligible' &&
      finishHere(this.host,p,p.fleetId);
    const text=finish?'Finish the raid to bring your fleet home.':waiting || (dark?'Their grid is down · The flagship still holds orbit.':objective(p,f,flag));
    const sub=name+' · '+integer(f.storedOre)+' ore · Shield '+integer(f.attributes.planetaryShield)+' · Guns '+integer(guns);
    const buttons=weaponsHere.map(g=>key('arm-'+g,weaponLabel(actor!.type!,g),'missile',()=>{
      this.clear();this.weapon=g;this.change();
    },g===w?'cool':'',weaponField(actor!.type!,g,'Shots')+' × '+weaponField(actor!.type!,g,'Damage')+' · '+reachLabel(actor!.type!,g)));
    const recoil=actor && w && Number(weaponField(actor.type!,w,'RecoilDamage'));
    const risk=(actor?.hidden?' · Firing reveals you':'')+(recoil?' · Recoil '+recoil:'');
    const inspecting=target || focus;
    const ownerName=displayName(f.pilots.get(f.planet.owner)?.name,'');
    const aim=inspecting?[nameOf(inspecting),roles[inspecting.typeId],inspecting.health+'\u00a0HP'].filter(Boolean).join(' · '):actor && w?nameOf(actor):
      this.visit.moving?'Fleet contact':queued?'Select your ship':f.defenderAway && ownerName?ownerName+'’s fleet is away':
      defended?'Select your ship':finish?'Breach open':'Hold orbit';
    const detail=focus && (rules.ally(focus.id)?'Friendly pilot':
      w?blocked(focus,w) || 'In range · Select to lock':focus.id===command?text:
      rig(focus)?(supply==null?'Power unknown':!supply?'Grid offline':!focus.online?'Rig idle':
        pieces.some(s=>s.id===focus.id && s.held)?(focus.typeId===14?'Mining':'Refining'):'Rig online')+
        ' · Orbit blocks credit':roleOf(focus.type!));
    const pilot=inspecting && Array.from(captain(inspecting)).slice(0,22).join('');
    const hint=target && aimAt?[pilot,AMBIT_NAME[target.ambit as Ambit],aimAt.line(target),
      limit>1 && chosen.length+'/'+limit+' locked'].filter(Boolean).join(' · '):
      focus?(visitors.includes(focus)?pilot+' · ':'')+(focus.hidden && w && actor?.ambit!==focus.ambit?'':AMBIT_NAME[focus.ambit as Ambit]+' · ')+detail:
      aiming && (defended || queued)?pieces.some(s=>s.forecast)?['Select '+(limit>1?limit+' targets':'a target'),
        dark && 'Enemy grid down',sightKey(pieces)].filter(Boolean).join(' · '):'No target in range here':text;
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
      else this.say('No other contacts in this orbit.');
    });
    const tabs=(Object.keys(lines) as Line[]).filter(l=>lines[l].length).map(l=>{
      const selected=this.line===l;
      const suffix=selected && count(lines[l])>1?' '+(this.page+1)+'/'+count(lines[l])+' ›':' '+lines[l].length;
      return h('button',{'data-k':'raid-'+l,'aria-pressed':String(selected),onclick:()=>changeLine(l)},labels[l]+suffix);
    });
    const more=count(own)>1 && h('button',{'data-k':'raid-wing',onclick:()=>{
      this.clear();this.source='';this.weapon=undefined;this.ownPage++;this.change();
    }},'Wing '+(this.ownPage+1)+'/'+count(own)+' ›');
    const strip=h('div',{class:'hr-strip'},more,tabs,scan);
    if (watch) {
      const status=focus?captain(focus)+' · '+AMBIT_NAME[focus.ambit as Ambit]+' · '+
        (rig(focus)?detail+' · ':'')+defenses(f,focus).line:
        queued?'Waiting for a place in orbit.':defended?'The defending flagship holds orbit.':'No active defending flagship in sight.';
      return picture(h('div',{class:'hr-command'},strip,
        h('div',{class:'hf-hud'},focus && key('field-back','Back','back',this.back,'hf-icon'),
          info(focus?aim:'Raid watch',status,sub))),waiting || this.report);
    }
    return picture(h('div',{class:'hr-command'},
      strip,
      h('div',{class:'hf-hud'},!!(this.source || focus) && key('field-back','Back','back',this.back,'hf-icon'),
        info(aim,hint+risk,sub),bar(...buttons,fire || finish || ((!w || !defended && !queued) && this.hostButton()),!w && recall,
          !w && key('raid-plan','Scout','find',()=>this.host.station('raid'))))),waiting || this.report);
  }
  private hostButton() {return key('raid-orders','Orders','queue',this.host.orders);}
}
