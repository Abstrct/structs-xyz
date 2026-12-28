/** Live operations are a camera mode of the bridge. Picking a hull or a
 * planet changes the preview. Only the named action button can issue an order. */
import { live, txEvents, type LiveTx } from '../chain/live';
import { store } from '../chain/store';
import { audio } from '../core/audio';
import { h, toast } from '../core/dom';
import { blocksToDuration, formatPower } from '../core/util';
import { AMBITS, AMBIT_NAME, STRUCT_TYPES, WEAPON_SYSTEMS, canTargetAmbit, hasWeapon, reachLabel, rigKind, roleOf, typeOf, type Ambit,
  weaponField, weaponLabel, type WeaponSystem } from '../data/catalogue';
import { formatDraw } from '../game/actions';
import { currentReading, readyStep } from '../game/bridge';
import { friendly, readArena, volleys, type Arena, type Salvo } from '../game/bridgeFight';
import { cost, operationBlock, type Review } from '../game/bridgeOrders';
import { moveSites, wards, yardSites, type YardOrder } from '../game/bridgeYard';
import { empire, type OwnedStruct, type PlayerState } from '../game/empire';
import { ordersFor, type Site } from '../game/landfall';
import { recallReason } from '../game/homeworld';
import { coverage, raidAssessment, rankTargets, scout, targets, type Scout, type Sort, type Target } from '../game/targets';
import { workDelay } from '../game/voyage';
import type { TacticalView } from '../gfx/voyage';
import { icon } from '../ui/icons';
import { txq } from '../wallet/queue';
import { getTx } from '../wallet/tx';
import { wallet } from '../wallet/wallet';
import { attackBlock, asOwned, defenses } from './planetActions';
import '../styles/helionOrders.css';

export type Station='build'|'defend'|'raid'|'battle';
export interface Selection { unit?:string; type?:number; planet?:string; replay?:string; event?:number; manage?:boolean }
export interface OrderHost {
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
  step:(kind:'mine'|'refine',id:string)=>void;
  send:(review:Review)=>void;
}
type Unit=TacticalView['units'][number];
type Volley=ReturnType<typeof volleys>[number];
type Pair=[string,string];
type Click=()=>void;
const glyph=(id:string,size=17)=>h('span',{class:'hl-glyph',html:icon(id,size)});
const tap=(key:string,text:string,run:Click,symbol='',style='',block='')=>h('button',{
  type:'button','data-k':key,class:'ho-tap '+style,onclick:run,disabled:!!block,title:block || text,
},symbol && glyph(symbol),h('span',null,text));
const label=(s:OwnedStruct)=>s.type?.defaultCosmeticName || s.id;
const state=(s:OwnedStruct)=>!s.built?'Building':!s.online?'Off':s.hidden?'Hidden':s.health+' HP';
const unitName=(s:OwnedStruct)=>[label(s),s.id,s.ambit,state(s)].join(' · ');
const model=(s:OwnedStruct,side:Unit['side']='own',selected=false):Unit=>({id:s.id,ambit:s.ambit,typeId:s.typeId,health:s.health,built:s.built,online:s.online,hidden:s.hidden,side,selected});
export function moveLine(p:PlayerState,s:OwnedStruct,site:Site) {
  if (s.typeId!==1) return 'Move to '+position(site)+'.';
  const cover=(ambit:string)=>s.defenders.filter(id=>{
    const d=p.structs.get(id);
    return d?.type?.canDefend && d.built && d.online && !d.destroyed && d.ambit===ambit &&
      (d.locationId===s.locationId || d.locationId===p.fleet?.locationId);
  }).length;
  return 'Fires in '+AMBIT_NAME[site.ambit]+' · '+(s.defenders.some(id=>!p.structs.has(id))?'Cover uncertain':
    'Interceptors '+cover(s.ambit)+' → '+cover(site.ambit));
}
export function guardLine(unit:OwnedStruct,ward:OwnedStruct) {
  const t=unit.type!, from=unit.ambit as Ambit;
  const reach=AMBITS.filter(a=>(a===from?t.counterAttackSameAmbit:t.counterAttack)>0 &&
    WEAPON_SYSTEMS.some(w=>canTargetAmbit(t,w,from,a))).map(a=>AMBIT_NAME[a]);
  const action=from===ward.ambit?'Can intercept in '+AMBIT_NAME[from]:'Different layers. Cannot intercept';
  return action+' · '+(reach.length?'Counters '+reach.join(', '):'No counterfire')+'.';
}
const units=(p:PlayerState)=>[...p.structs.values()].filter(s=>!!s.type && !s.destroyed &&
  (s.locationId===p.planetId || s.locationId===p.fleetId));
const highlight=(s:string)=>h('span',{class:'hl-tag'},s);
const facts=(pairs:Pair[])=>h('div',{class:'hl-facts'},pairs.map(([k,v])=>h('div',null,h('span',null,k),h('b',null,v))));
const summary=(category:string,title:string,line:string,stats:Pair[])=>h('section',{class:'ho-summary'},
  highlight(category),h('h2',null,title),h('p',null,line),facts(stats));
const pane=(...rows:(HTMLElement | undefined | false | null)[])=>h('section',{class:'ho-actions'},rows);
const group=(...items:(HTMLElement | undefined | false | null)[])=>h('div',{class:'ho-group'},items);
const option=(k:string,title:string,value:string,pairs:Pair[],select:(s:string)=>void)=>{
  const input=h('select',{'aria-label':title,'data-k':k,'data-current':value,onchange:()=>select(input.value)},
    pairs.map(([id,name])=>h('option',{value:id},name)));
  input.value=value;
  return h('label',{class:'ho-select'},h('span',null,title),input,glyph('down',14));
};
const fleetUnit=(s:OwnedStruct)=>s.type?.category==='fleet';
function position(site:Site,command=false) {
  return AMBIT_NAME[site.ambit]+(command?' · Command': ' · Slot '+(site.slot+1));
}
const siteOptions=(choices:Site[],command=false):Pair[]=>choices.map(x=>[x.id,position(x,command)]);
const options=(list:OwnedStruct[]):Pair[]=>list.map(s=>[s.id,unitName(s)]);
const message=(error:unknown)=>(error as Error)?.message || 'No report available. Try again.';
const isWorld=(id?:string)=>!!id && /^2-[1-9]\d*$/.test(id);
const canFire=(s:OwnedStruct)=>!!s.type && WEAPON_SYSTEMS.some(ws=>hasWeapon(s.type!,ws));
const liveShip=(p:PlayerState)=>p.structs.get(p.fleet?.commandStruct || '');
const hint=(s:string)=>h('p',{class:'ho-hint'},s);
const flight=(p:PlayerState)=>p.fleet?.status==='away'?p.fleet.locationId:'';

interface Frame { title:string; scene:TacticalView; left:HTMLElement; right:HTMLElement; note?:string }
export class HelionOrders {
  mode:Station='build';
  private typeId=14;
  private site='';
  private unit='';
  private ward='';
  private tool:'guard'|'manage'|'move'='guard';
  private planet='';
  private target?:Scout;
  private shortlist:Target[]=[];
  private failure='';
  private loading=false;
  private request?:AbortController;
  private scanAt=0;
  private passage?:{job:string;fleet:string;origin:string;destination:string;at:number};
  launched(job:string,p:PlayerState,destination:string) {
    this.passage={job,fleet:p.fleetId,origin:p.fleet!.locationId,destination,at:Date.now()};
  }
  follow(p:PlayerState) {
    const trip=this.passage;
    if (!trip) return;
    const job=txq.jobs.find(x=>x.id===trip.job);
    if (this.mode!=='raid' || this.planet!==trip.destination || p.fleetId!==trip.fleet ||
        ['failed','cancelled'].includes(job?.status || '') || Date.now()-trip.at>120000) {
      this.passage=undefined;
    } else if (flight(p)===trip.destination && p.fleet?.owner===p.playerId && p.fleet.id===trip.fleet &&
        p.fleet.locationType==='planet' && p.readAt>=trip.at && currentReading(p)) {
      this.passage=undefined;
      this.host.fight(undefined,trip.origin);
    }
  }
  get version() { return this.arena?.readAt || this.scanAt; }
  get inspectedId() { return this.unit; }
  private actor='';
  private arena?:Arena;
  private weapon?:WeaponSystem;
  private picks:string[]=[];
  private enemy='';
  private shots:Volley[]=[];
  private shotAt=0;
  private report='';
  private replaying=false;
  private witnessed=new Set<string>();
  private lastFire=0;
  private unsubscribe?:()=>void;
  private session=0;
  constructor(private host:OrderHost) {}
  // Both interaction styles use this orbit's scan, subscriptions and receipts.
  get exchange() {
    return {arena:this.arena,loading:this.loading,failure:this.failure,planet:this.planet,
      shot:this.shots[0],report:this.report};
  }
  close() {
    this.request?.abort();
    this.unsubscribe?.(); this.unsubscribe=undefined;
    this.session++; this.passage=undefined;
    this.shots=[]; this.report=''; this.failure=''; this.loading=false; this.scanAt=0;
    this.target=this.arena=undefined;
    this.planet=this.unit=this.ward=this.site=this.enemy='';
    this.weapon=undefined; this.picks=[];
  }
  open(p:PlayerState,mode:Station,opt:Selection={}) {
    this.close();
    this.actor=p.playerId;
    this.mode=mode;
    this.unit=opt.unit || '';
    this.tool=opt.manage?'manage':'guard';
    if (mode==='build') {
      const owned=units(p);
      const unbuilt=[1,14,15,19,16].find(id=>!owned.some(u=>u.typeId===id));
      this.typeId=opt.type || unbuilt || 3;
    }
    if (mode==='raid' || mode==='battle') {
      const away=flight(p);
      this.planet=opt.planet || away || (mode==='battle'?p.planetId:'');
      if (mode==='battle') this.unsubscribe=live.onTx(tx=>this.received(tx));
      if (this.planet) void this.scan();
      if (opt.replay) void this.replay(opt.replay,opt.event);
    }
  }
  private select(id:string) {
    this.unit=id;
    this.ward=this.site=this.enemy='';
    this.picks=[]; this.weapon=undefined;
    this.host.update();
  }
  private plan(type:number) { this.typeId=type; this.site=''; this.host.update(); }
  private change(mode:Station,p:PlayerState,o?:Selection) { this.open(p,mode,o); this.host.update(); }
  private current(p:PlayerState,o:Selection={}) { this.change('battle',p,{planet:flight(p)||p.planetId,...o}); }
  private review(p:PlayerState,data:Review) {
    const why=operationBlock(this.host.reading(),data.order,data.arena);
    if (p.account<0) return group(hint('Watching · Preview only'), tap('signin','Choose commander',this.host.vault,'key','primary'));
    if (!wallet.unlocked) return tap('unlock','Unlock to command',this.host.vault,'key','primary');
    const charge=cost(p,data.order);
    return h('div',{class:'ho-review'},why && hint(why),
      tap('review-'+data.order.kind,data.label+(charge?' · ⚡ '+charge:''),()=>this.host.send(data),
        data.order.kind==='fire'?'target':'play','primary',why));
  }
  private queue=()=>tap('work','Orders',this.host.orders,'queue');
  private retry=()=>tap('rescan',this.loading?'Scanning…':'Scan again',()=>{void this.scan();},'refresh','',this.loading?'Scan underway':'');
  private pickSite(sites:Site[],command=false) {
    const selected=sites.find(x=>x.id===this.site) || sites[0];
    if (selected) this.site=selected.id;
    return {selected,chooser:selected && option('site','Position',this.site,siteOptions(sites,command),id=>{this.site=id;this.host.update();})};
  }
  frame(p:PlayerState):Frame {
    if (this.mode==='build') return this.build(p);
    if (this.mode==='defend') return this.defend(p);
    if (this.mode==='raid') return this.raid(p);
    return this.battle(p);
  }
  private build(p:PlayerState):Frame {
    const t=typeOf(this.typeId), category=t.category, planet=category==='planet';
    const family=STRUCT_TYPES.filter(c=>c.category===category);
    const choices=yardSites(p,t.id,txq.jobs);
    // Don't arm the next free slot under a double tap on the same plan.
    const starting=p.account>=0 && ordersFor(p,txq.jobs).some(j=>j.account===p.account && j.msgs.some(m=>m.typeUrl.endsWith('.MsgStructBuildInitiate') &&
      Number(m.value.structTypeId)===t.id));
    const {selected,chooser}=this.pickSite(choices,t.id===1);
    const count=units(p).filter(s=>s.typeId===t.id).length;
    const free=p.capacity+p.connectionCapacity-p.load-p.structsLoad;
    const item:Unit={id:'plan-'+t.id,ambit:selected?.ambit,typeId:t.id,health:t.maxHealth,side:'own',label:t.defaultCosmeticName};
    const order=selected && {kind:'build' as const,typeId:t.id,ambit:selected.ambit,slot:selected.slot};
    const categoryBtn=(id:number,name:string,symbol:string,on:boolean)=>tap('group-'+id,name,()=>this.plan(id),symbol,on?'on':'');
    const reason=t.buildLimit && count>=t.buildLimit?'Build limit reached. Inspect the existing machine.':
      p.fleet?.status==='away'?'Bring your fleet home before building.':'No free compatible slot. Check occupied and reserved positions.';
    const available=selected?position(selected,t.id===1):'No free slot';
    const draw=formatDraw(t.buildDraw);
    return {title:'Construction · Preview',scene:{kind:'build',units:[item],planet:p.planetId},
      left:summary(t.type+' · '+available,t.defaultCosmeticName,
        roleOf(t)+' '+(t.buildLimit?'Limit '+t.buildLimit+' · '+count+' owned.':t.maxHealth+' hull when built.'),
        [['To build',draw],['Online',formatDraw(t.passiveDraw)],['Free',formatPower(free)]]),
      right:pane(group(categoryBtn(14,'Planet','planet',planet),categoryBtn(3,'Fleet','ship',!planet),this.queue()),
        group(option('blueprint','Blueprint',String(t.id),family.map(c=>[String(c.id),c.defaultCosmeticName+' · '+c.type]),id=>this.plan(Number(id))),chooser),
        starting?hint('Starting '+t.defaultCosmeticName+'…'):order?this.review(p,{order,label:'Build '+t.defaultCosmeticName}):
        group(hint(reason),tap('existing','Manage',()=>this.change('defend',p,{unit:units(p).find(s=>s.typeId===t.id)?.id,manage:true}),'build')))};
  }
  private defend(p:PlayerState):Frame {
    const roster=units(p);
    const unit=roster.find(s=>s.id===this.unit) ||
      roster.find(s=>s.built && s.online && s.type?.canDefend && s.typeId!==1) ||
      roster.find(s=>s.id===p.fleet?.commandStruct) || roster[0];
    if (!unit?.type) return {title:'Home defense',scene:{kind:'defend',units:[],planet:p.planetId},
      left:summary('Defenses','Empty station','Build a Command Ship to protect your home and begin construction.',[]),
      right:pane(tap('build-first','Open shipyard',()=>this.change('build',p,{type:1}),'build','primary'))};
    this.unit=unit.id;
    const t=unit.type;
    const friends=wards(p,unit.id);
    const guard=roster.find(s=>s.defenders.includes(unit.id));
    const ward=friends.find(s=>s.id===this.ward) || friends.find(s=>s.id===p.fleet?.commandStruct && s.ambit===unit.ambit) ||
      friends.find(s=>s.ambit===unit.ambit) || friends[0];
    this.ward=ward?.id || '';
    const hasGuard=!!unit.protectedStructIndex || !!guard;
    const moving=this.tool==='move', managing=this.tool==='manage';
    const scene:TacticalView={kind:'defend',units:[model(unit)],planet:p.planetId};
    const choose=option('unit','Machine',unit.id,options(roster),id=>this.select(id));
    const switchTool=(tool:'guard'|'manage'|'move',text:string,symbol:string)=>tap('tool-'+tool,text,()=>{this.tool=tool;this.host.update();},symbol,this.tool===tool?'on':'');
    const tabs=group(switchTool('guard','Guard','shield'),switchTool('manage','Systems','power'),switchTool('move','Move','target'));
    const action=(kind:Exclude<YardOrder['kind'],'defend'|'build'|'move'>,title:string)=>
      this.review(p,{order:{kind,id:unit.id},label:title});
    let line=roleOf(t), choices:HTMLElement, detail:HTMLElement|undefined;
    const extra:Pair=['Guarding',guard?label(guard):hasGuard?'Assigned':'None'];
    if (moving) {
      const {selected,chooser}=this.pickSite(moveSites(p,unit.id,txq.jobs),t.id===1);
      detail=chooser;
      line=selected?moveLine(p,unit,selected):'No open position.';
      choices=selected?this.review(p,{order:{kind:'move',id:unit.id,ambit:selected.ambit,slot:selected.slot},label:'Move '+label(unit)}):
        group(hint('No open move for this machine.'),tap('manage','Systems',()=>{this.tool='manage';this.host.update();},'power'));
    } else if (managing) {
      const rig=rigKind(t);
      const step=p.steps.get(unit.id);
      if (!unit.built) {
        const wait=workDelay(p.builds.get(unit.id)?.firstLegalHeight,live.height);
        line=wait?'Under construction · At least '+wait+' to go.':'Under construction. Follow progress in Orders.';
        choices=group(this.queue(),action('cancel','Scrap build'));
      } else {
        if (step) line=step.progress+'/'+step.required+' steps. '+(step.solvedToday?'Complete for today.':step.underRaid?'Clear orbit to finish.':line);
        if (unit.typeId===1 && unit.online) line='Switching off leaves your hold without fleet cover.';
        const on=unit.online?action('off','Switch off'):
          !rig?action('on','Switch on'):
          readyStep(this.host.reading(),rig,unit.id)?tap('start-step',(rig==='mine'?'Mine':'Refine')+' · ⚡ '+t.activateCharge,()=>this.host.step(rig,unit.id),'power','primary'):
          hint(step?.activationBlocker?.replaceAll('_',' ') || 'Check today’s production report.');
        choices=group(on,t.stealthSystems && p.account>=0 && wallet.unlocked && (unit.hidden?action('unstealth','Reveal'):action('stealth','Hide')),
          canFire(unit)?tap('weapon','Battle',()=>this.current(p,{unit:unit.id,planet:fleetUnit(unit)?flight(p)||p.planetId:p.planetId}),'battle'):this.queue());
      }
    } else {
      const sameLayer=ward && unit.ambit===ward.ambit;
      scene.intercept=!!sameLayer && unit.online;
      if (ward && t.canDefend) scene.units.push(model(ward,'ally'));
      if (!t.canDefend) {
        line='Select a guard to cover this machine. '+roleOf(t);
        const defender=roster.find(s=>s.type?.canDefend && s.built && s.online && wards(p,s.id).some(w=>w.id===unit.id));
        choices=defender?tap('reverse','Use '+label(defender)+' as guard',()=>{this.ward=unit.id; this.selectGuard(defender.id);},'shield','primary'):
          group(hint('No available guard in this location.'),tap('reinforce','Build escort',()=>this.change('build',p,{type:3}),'build'));
      } else {
        line=ward?guardLine(unit,ward)+
          (hasGuard?' Replaces the current assignment.':''):'Choose a co-located machine to protect, or build another escort.';
        detail=ward && option('ward','Protect',ward.id,options(friends),id=>{this.ward=id;this.host.update();});
        choices=group(ward?this.review(p,{order:{kind:'defend',id:unit.id,ward:ward.id},label:'Assign guard'}):hint('No new ward in reach.'),
          hasGuard && (!ward || p.account>=0 && wallet.unlocked) && action('clear','Stand down'));
      }
    }
    return {title:managing?'Unit systems':moving?'Reposition':'Defense detail',scene,
      left:summary(t.type+' · '+unit.ambit+' · '+unit.id,label(unit),line,[['Status',state(unit)],['Guards',String(unit.defenders.length)],
        managing?['Draw',formatDraw(t.passiveDraw)]:extra]),
      right:pane(tabs,group(choose,detail),choices)};
  }
  private selectGuard(id:string) { this.unit=id; this.site=''; this.host.update(); }
  private async scan(quiet=false) {
    const planet=this.planet;
    if (!isWorld(planet)) return;
    this.request?.abort();
    const ctl=this.request=new AbortController();
    this.failure='';
    this.loading=true;
    this.scanAt=Date.now();
    if (!quiet) this.host.update();
    try {
      if (this.mode==='battle') {
        const next=await readArena(planet,ctl.signal);
        if (ctl.signal.aborted) return;
        const old=this.arena;
        if (old && this.picks.length && this.picks.some(id=>JSON.stringify(old.structs.get(id))!==JSON.stringify(next.structs.get(id)))) {
          this.picks=[]; this.report='Target status changed. Pick the targets again.'; this.shotAt=Date.now();
        }
        this.arena=next;
      } else {
        const target=await scout(planet,ctl.signal);
        if (!ctl.signal.aborted) this.target=target;
      }
    } catch (error) {
      if (ctl.signal.aborted) return;
      this.failure=message(error); this.arena=undefined; this.target=undefined; this.picks=[];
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
    this.report=(this.replaying?'Replay · ':'')+hit.line+' · '+(hit.toLayer || 'Layer unknown');
    if (!this.replaying && !hit.miss && !document.hidden && this.planet!==empire.players.get(this.actor)?.planetId)
      audio.play(hit.blocked?'shield':'impact',.5);
  }
  /** Age and delivery are separate. After an exchange keep the participants
   * on screen long enough to show the witnessed shots before reading new HP. */
  tick() {
    const now=Date.now();
    if (this.shots.length && now-this.shotAt>950) {
      this.shots.shift(); this.shotAt=now;
      if (!this.shots.length) { this.scanAt=0; void empire.refresh(this.actor); }
      else this.presentShot();
      this.host.update();
    }
    if (!this.shots.length && this.report && now-this.shotAt>7000) {this.report='';this.host.update();}
    if (!this.shots.length && this.planet && !this.loading && !this.failure &&
        now-this.scanAt>(this.mode==='raid'?45_000:25_000)) void this.scan(true);
  }
  private received(tx:LiveTx,replay=false,event?:number) {
    const hits=volleys(tx,this.actor,event);
    if (!hits.length) return;
    if (!replay) {
      const hash=tx.hash.toUpperCase();
      if (this.witnessed.has(hash) || tx.height<this.lastFire) return;
      this.lastFire=tx.height;
      if (this.witnessed.size>=64) this.witnessed.delete(this.witnessed.values().next().value!);
      this.witnessed.add(hash);
      this.host.volley();
    }
    this.replaying=replay;
    this.shotAt=Date.now();
    this.shots=hits.slice(0,12).map(hit=>replay?{...hit,id:hit.id+'-replay-'+this.shotAt}:hit);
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
  /** A radioed or typed planet id only starts a scan. */
  chart(p:PlayerState,aside:HTMLElement) {
    const input=h('input',{type:'search',class:'input',placeholder:'Pilot or planet ID, e.g. 2-42','aria-label':'Find raid destination',autocomplete:'off'});
    const results=h('div',{class:'ho-list'});
    let sorting:Sort='opening';
    const sort=option('sort','Sort',sorting,[['opening','Openings'],['ore','Most ore'],['shield','Lowest shield']],v=>{sorting=v as Sort; paint();});
    let status=this.shortlist.length?'':'Looking for ore…';
    const choose=(id:string)=>{this.host.close();this.change('raid',p,{planet:id});};
    const paint=()=>{
      const q=input.value.trim().toLowerCase();
      const seen=new Set<string>(),buttons:HTMLElement[]=[];
      const add=(id:string,title:string,text:string)=>{
        if (!isWorld(id) || id===p.planetId || seen.has(id) || buttons.length>=24) return;
        seen.add(id);
        buttons.push(h('button',{class:'hl-row','data-k':'scan-'+id,onclick:()=>choose(id)},glyph('planet'),
          h('span',null,title+' · '+id,h('small',null,text)),glyph('target')));
      };
      if (isWorld(q)) add(q,'Scan world','Read the current owner and fleet');
      for (const t of rankTargets(this.shortlist.filter(t=>!q || [t.planetId,t.name,t.playerId].some(v=>v.toLowerCase().includes(q))),sorting)) {
        if (buttons.length>=24) break;
        add(t.planetId,t.name,t.ore+' ore · Shield '+t.shield+' · '+(t.queued?'Occupied':t.defence));
      }
      if (q) for (const pilot of store.players.values()) {
        if (buttons.length>=24) break;
        if ([pilot.name,pilot.id,pilot.planetId].some(v=>v?.toLowerCase().includes(q))) add(pilot.planetId,pilot.name || pilot.id,'Scout this world');
      }
      results.replaceChildren(...(buttons.length?buttons:[h('p',null,status || 'No match. Enter a planet ID to scout it directly.')]));
    };
    input.addEventListener('input',paint);
    input.addEventListener('keydown',e=>{if (e.key==='Enter' && isWorld(input.value.trim())) choose(input.value.trim());});
    aside.append(h('p',null,'Shortlist estimates only. Select a planet to scan its defenses and visitor queue.'),
      input,sort,results);
    paint();
    void targets().then(list=>{if (aside.isConnected) {this.shortlist=list;status='';paint();}},()=>{
      if (aside.isConnected) {status='Shortlist unavailable. Enter a pilot name or planet ID.';paint();}
    });
  }
  private raid(p:PlayerState):Frame {
    const ship=liveShip(p),away=flight(p),here=away===this.planet && !!away;
    const scene:TacticalView={kind:'raid',units:ship && !ship.destroyed?[model(ship)]:[],planet:this.planet || p.planetId};
    const title=here?'Raid · '+away:this.planet?'Scouting · '+this.planet:'Raid planning';
    const chart=tap('chart',this.planet?'Change target':'Find a target',this.host.chart,'find',this.planet?'':'primary');
    const recall=!!away && tap('return','Recall fleet',this.host.recall,'back','',p.account<0?'Watching':recallReason(p,txq.jobs));
    const target=this.target;
    if (!target) return {title,scene,left:summary(away?'Deployed at '+away:'Home · '+(p.planetId || '—'),this.failure?'Scan interrupted':
      this.loading?'Scanning orbit':away?'Underway':'Plot a raid',this.failure || (this.loading?'Checking the owner, flagship and visitor queue.':
        'Choose a planet to scout. Sailing leaves the hold without fleet cover. An online enemy flagship keeps the raid clock from starting.'),
      [['Home ore',String(p.ore)],['Flagship',ship?state(ship):'Absent'],['Ships',String(units(p).filter(s=>fleetUnit(s) && s.online).length)]]),
      right:pane(chart,group(this.planet?this.retry():tap('equip','Review fleet',()=>this.change('defend',p,{unit:ship?.id,manage:true}),'ship'),
        away?recall:this.queue()),here && tap('fight','Enter battle',()=>this.host.fight(),'battle','primary'))};
    const own=p.playerId===target.playerId || !!p.guildId && target.guildId===p.guildId;
    const analysis=raidAssessment(p,target,false,own);
    const combat=target.defence==='armed';
    const shield=target.shield+' · '+target.cannons+(target.cannons===1?' gun':' guns');
    const report=combat?'Flagship '+target.health+' HP in '+target.layer+(target.hidden?' · Hidden':'')+' · '+target.guards+(target.guards===1?' guard. ':' guards. '):
      'Flagship '+target.defence+'. ';
    const guns=coverage(p,target.layer,target.hidden);
    const risk=analysis.hold.filter(v=>!v.includes('already here')).slice(0,2);
    const warning=analysis.leaving?'Leaving '+analysis.leaving+' forfeits your current visit. ':'';
    const raid=p.raid?.planetId===this.planet?p.raid:null;
    const hold=workDelay(raid?.firstLegalHeight,live.height);
    const clock=raid?.status==='eligible'?'Hold orbit until the ore is secure.':raid?.status==='waiting' && hold?'Earliest breach in '+hold+'.':
      raid?.status==='queued'?'Another fleet is ahead.':combat?'Disable the flagship to start the raid clock.':'Check raid progress in Orders.';
    const reason=here?clock:risk.join(' ') || (combat?'Prepare to fight on arrival.':'Inspect defenses before committing.');
    const wait=target.firstBlock?'Earliest breach ~'+blocksToDuration(target.firstBlock)+' after shield drop.':'Shield prevents looting.';
    const action=this.passage && !here?hint('Preparing to depart…'):here?tap('fight','Enter battle',()=>this.host.fight(),'battle','primary'):
      this.review(p,{order:{kind:'launch',target},label:'Launch raid'});
    return {title,scene,
      left:summary(target.name+' · '+target.planetId,here?'Fleet on site':target.ore+' ore stored',report+warning+reason,
        [['Shield',shield],['Queue',target.visitors+'/'+target.capacity],['Home',p.ore+' ore']]),
      right:pane(group(chart,this.retry()),group(hint(here?'Fleet in orbit':
        (combat?guns.guns+' of '+guns.ships+' ships in range. ':'')+wait),recall || this.queue()),action)};
  }
  private toggle(id:string,limit:number) {
    this.enemy=id;
    this.picks=this.picks.includes(id)?this.picks.filter(x=>x!==id):
      this.picks.length>=limit?[...this.picks.slice(1),id]:[...this.picks,id];
    audio.play('select',.45);
    this.host.update();
  }
  pin(id:string,p:PlayerState) {
    if (this.mode==='raid') {this.host.chart();return;}
    if (this.mode==='build') {
      const family=STRUCT_TYPES.filter(t=>t.category===typeOf(this.typeId).category);
      this.plan(family[(family.findIndex(t=>t.id===this.typeId)+1)%family.length].id);return;
    }
    if (this.mode==='defend') {
      if (id===this.unit) {this.tool=this.tool==='manage'?'guard':'manage';this.host.update();}
      else {this.tool='manage';this.select(id);}
      return;
    }
    const f=this.arena, target=f?.structs.get(id);
    if (!f || !target || this.shots.length) return;
    const shooter=p.structs.get(this.unit);
    if (target.Struct.owner===p.playerId) {
      const list=units(p).filter(s=>canFire(s) && f.structs.has(s.id));
      if (list.length) this.select(list[(list.findIndex(s=>s.id===this.unit)+1)%list.length].id);
      return;
    }
    if (!this.weapon || !shooter?.type) return;
    const block=attackBlock(f,shooter.id,id,this.weapon);
    if (block || friendly(p,f,target.Struct.owner)) {toast(block || 'Friendly or unverified target.','warn');return;}
    this.toggle(id,weaponField(shooter.type,this.weapon,'Targets') || 1);
  }
  private battle(p:PlayerState):Frame {
    const f=this.arena,here=flight(p) || p.planetId;
    const title='Battle · '+(this.planet || 'Orbit');
    const scene:TacticalView={kind:'battle',planet:this.planet,units:[]};
    const controls=group(tap('guard','Defend',()=>this.change('defend',p),'shield'),
      tap('sortie',flight(p)?'Raid status':'Raid',()=>this.change('raid',p),'ship'),this.retry());
    const list=units(p).filter(s=>fleetUnit(s) && canFire(s) && !this.host.lost(s.id) && (!f || f.structs.has(s.id)));
    const enemies=f?[...f.structs.values()].filter(s=>s.Struct.owner!==p.playerId && !this.host.lost(s.Struct.id) && !s.structAttributes?.isDestroyed && !!typeOf(s.Struct.type)):[];
    const reach=(id:string,w:WeaponSystem)=>enemies.filter(s=>!friendly(p,f!,s.Struct.owner) && !attackBlock(f!,id,s.Struct.id,w));
    const shooter=list.find(s=>s.id===this.unit) || list.find(s=>s.online && WEAPON_SYSTEMS.some(w=>hasWeapon(s.type!,w) && reach(s.id,w).length)) ||
      list.find(s=>s.online) || list[0];
    if (shooter) scene.units.push(model(shooter));
    if (!f || !shooter || here!==this.planet) {
      const away=!!flight(p) && here!==this.planet;
      const reason=this.failure || (this.loading?'Reading both fleets and the order of arrival.':away?'Your fleet is away. Return to fight the visitor here.':
        f?.issue || 'The fleet needs an armed ship in this orbit.');
      return {title,scene,left:summary('Fleet contact',this.failure?'Scan interrupted':this.loading?'Scanning orbit':away?'Fleet away':'No firing position',reason,[]),
        right:pane(controls,away?tap('recall','Recall fleet',this.host.recall,'back','primary',p.account<0?'Watching':recallReason(p,txq.jobs)):
          tap('build-ships','Build a ship',()=>this.change('build',p,{type:3}),'build','primary')),note:this.report};
    }
    const t=shooter.type!;
    const weapons=WEAPON_SYSTEMS.filter(w=>hasWeapon(t,w));
    if (this.unit!==shooter.id || !this.weapon || !weapons.includes(this.weapon)) {
      this.unit=shooter.id;
      this.weapon=weapons.find(w=>reach(shooter.id,w).length) || weapons[0];
      this.picks=[];
    }
    const weapon=this.weapon, available=reach(shooter.id,weapon);
    const needed=Number(weaponField(t,weapon,'Targets') || 1);
    this.picks=this.picks.filter(id=>available.some(x=>x.Struct.id===id)).slice(0,needed);
    const order:Salvo & {planet:string}={kind:'fire',planet:this.planet,id:shooter.id,weapon,targets:[...this.picks]};
    const sorted=[...new Set([...available,...enemies])];
    const target=sorted.find(e=>e.Struct.id===this.enemy) || sorted[0];
    // Locking a ship must not move it out from under the pointer.
    const visible=sorted.filter(e=>this.picks.includes(e.Struct.id) || e===target);
    for (const e of sorted) if (visible.length<3 && !visible.includes(e)) visible.push(e);
    for (const e of sorted.filter(e=>visible.includes(e)).slice(0,3))
      scene.units.push(model(asOwned(e),'target',this.picks.includes(e.Struct.id)));
    const shot=this.shots[0];
    if (shot) {
      const a=f.structs.get(shot.from),b=f.structs.get(shot.to);
      if (a && b && typeOf(a.Struct.type) && typeOf(b.Struct.type)) {
        scene.units=[a,b].map(s=>({...model(asOwned(s),s.Struct.owner===p.playerId?'own':'target',s===b),
          ambit:s===a?shot.fromLayer:shot.toLayer}));
        scene.shot=shot;
      }
    }
    const choose=option('shooter','Fire from',shooter.id,options(list),id=>this.select(id));
    const weaponSelect=option('weapon','Weapon',weapon,weapons.map(w=>[w,weaponLabel(t,w)+' · ⚡ '+weaponField(t,w,'Charge')]),
      w=>{this.weapon=w as WeaponSystem;this.picks=[];this.enemy='';this.host.update();});
    const shots=weaponField(t,weapon,'Shots') || 1;
    const stats:Pair[]=[['Volley',shots+' × '+weaponField(t,weapon,'Damage')],['Range',reachLabel(t,weapon)],['Charge',String(empire.charge(p))]];
    const opponent=target && asOwned(target);
    const pilot=target && f.pilots.get(target.Struct.owner);
    const blocked=target && (friendly(p,f,target.Struct.owner)?'Friendly or unverified pilot.':attackBlock(f,shooter.id,target.Struct.id,weapon));
    const threat=opponent?opponent.health+' HP · '+opponent.ambit+' · '+defenses(f,opponent,shooter,weapon).line+'. ':'';
    const recoil=Number(weaponField(t,weapon,'RecoilDamage') || 0);
    const selected=this.picks.map(id=>label(asOwned(f.structs.get(id)!))+' '+id);
    const risk=(shooter.hidden?' Firing reveals your ship.':'')+(recoil?' Recoil '+recoil+'.':'');
    const caption=f.issue || this.failure || (!shooter.online?'Switch on your ship before firing.':blocked ||
      (this.picks.length===needed?'Locked on '+selected.join(', ')+'.':needed>1?'Select '+needed+' distinct targets.':'Tap an enemy marker to lock on.')+risk);
    const chooseTarget=target && option('target','Inspect',target.Struct.id,sorted.map(e=>[e.Struct.id,(this.picks.includes(e.Struct.id)?'✓ ':'')+
      unitName(asOwned(e))]),id=>{this.enemy=id; this.host.update();});
    const lock=target && tap('lock',this.picks.includes(target.Struct.id)?'Unlock':'Lock target',()=>this.toggle(target.Struct.id,needed),'target',
      this.picks.includes(target.Struct.id)?'on':'',shot?'Exchange underway':blocked || '');
    return {title,scene,note:this.report,
      left:summary(label(shooter)+' · '+(pilot?.name || pilot?.id || this.planet),opponent?label(opponent):'Clear orbit',
        opponent?threat+caption:f.issue || 'No opposing units in this orbit. Scout a raid or prepare your defenses.',stats),
      right:pane(group(choose,weaponSelect),target?group(chooseTarget,lock):controls,
        !shooter.online?tap('wake','Power up',()=>this.change('defend',p,{manage:true,unit:shooter.id}),'power','primary'):
        !target?this.queue():shot?hint(shot.line):this.picks.length<needed?group(hint(this.picks.length+' / '+needed+' locked'+(selected.length?' · '+selected.join(', '):'')),this.retry()):
        this.review(p,{order,arena:f,label:'Fire '+weaponLabel(t,weapon)}))};
  }
}
