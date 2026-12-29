/** Live operations are a camera mode of the bridge. Picking a hull or a
 * planet changes the preview. Only the named action button can issue an order. */
import { live } from '../chain/live';
import { audio } from '../core/audio';
import { h, toast } from '../core/dom';
import { blocksToDuration, formatPower } from '../core/util';
import { AMBIT_NAME, STRUCT_TYPES, WEAPON_SYSTEMS, hasWeapon, reachLabel, rigKind, roleOf, typeOf, type Ambit,
  weaponField, weaponLabel, type WeaponSystem } from '../data/catalogue';
import { formatDraw } from '../game/actions';
import { rigCaption } from '../game/helionLife';
import { currentReading, readyStep } from '../game/bridge';
import { friendly, lostContact, type Salvo } from '../game/bridgeFight';
import { cost, operationBlock, type Review } from '../game/bridgeReadiness';
import { moveSites, wards, yardSites, type YardOrder } from '../game/bridgeYard';
import { empire, raidReport, type OwnedStruct, type PlayerState } from '../game/empire';
import { displayName, pilotName, worldName } from '../game/helionNames';
import { ordersFor, type Site } from '../game/landfall';
import { recallReason } from '../game/homeworld';
import { coverage, raidAssessment, type Target } from '../game/targets';
import { workDelay } from '../game/voyage';
import type { TacticalView } from '../gfx/voyage';
import { icon } from '../ui/icons';
import { txq } from '../wallet/queue';
import { wallet } from '../wallet/wallet';
import { attackBlock, asOwned, defenses } from './planetActions';
import { HelionTargeting, batteryReport, flight, guardLine, leaving, layerChoices, moveLine, position,
  type Selection, type Station } from './helionTargeting';
import '../styles/helionOrders.css';

export { isWorld, type Selection, type Station, type OrderHost } from './helionTargeting';
type Unit=TacticalView['units'][number];
type Pair=[string,string];
type Click=()=>void;
export const glyph=(id:string,size=17)=>h('span',{class:'hl-glyph',html:icon(id,size)});
const tap=(key:string,text:string,run:Click,symbol='',style='',block='')=>h('button',{
  type:'button','data-k':key,class:'ho-tap '+style,onclick:run,disabled:!!block,title:block || text,
},symbol && glyph(symbol),h('span',null,text));
const label=(s:OwnedStruct)=>s.type?.defaultCosmeticName || 'Unknown unit';
const state=(s:OwnedStruct)=>!s.built?'Building':!s.online?'Off':s.hidden?'Hidden':s.health+' HP';
const unitName=(s:OwnedStruct)=>[label(s),AMBIT_NAME[s.ambit as Ambit],state(s)].join(' · ');
const model=(s:OwnedStruct,side:Unit['side']='own',selected=false):Unit=>({id:s.id,ambit:s.ambit,typeId:s.typeId,health:s.health,built:s.built,online:s.online,hidden:s.hidden,side,selected});
const units=(p:PlayerState)=>[...p.structs.values()].filter(s=>!!s.type && !s.destroyed &&
  (s.locationId===p.planetId || s.locationId===p.fleetId));
const highlight=(s:string)=>h('span',{class:'hl-tag'},s);
const facts=(pairs:Pair[])=>h('div',{class:'hl-facts'},pairs.map(([k,v])=>h('div',null,h('span',null,k),h('b',null,v))));
const summary=(category:string,title:string,line:string,stats:Pair[])=>h('section',{class:'ho-summary'},
  highlight(category),h('h2',null,title),h('p',null,line),facts(stats));
const pane=(...rows:(HTMLElement | undefined | false | null)[])=>h('section',{class:'ho-actions'},rows);
const group=(...items:(HTMLElement | undefined | false | null)[])=>h('div',{class:'ho-group'},items);
export const option=(k:string,title:string,value:string,pairs:Pair[],select:(s:string)=>void)=>{
  const input=h('select',{'aria-label':title,'data-k':k,'data-current':value,onchange:()=>select(input.value)},
    pairs.map(([id,name])=>h('option',{value:id},name)));
  input.value=value;
  return h('label',{class:'ho-select'},h('span',null,title),input,glyph('down',14));
};
const fleetUnit=(s:OwnedStruct)=>s.type?.category==='fleet';
const options=(list:OwnedStruct[]):Pair[]=>list.map(s=>[s.id,unitName(s)]);
const canFire=(s:OwnedStruct)=>!!s.type && WEAPON_SYSTEMS.some(ws=>hasWeapon(s.type!,ws));
const liveShip=(p:PlayerState)=>p.structs.get(p.fleet?.commandStruct || '');
const hint=(s:string)=>h('p',{class:'ho-hint'},s);

interface Frame { title:string; scene:TacticalView; left:HTMLElement; right:HTMLElement; note?:string }
export class HelionOrders extends HelionTargeting {
  // The same station can be reused for another ship, site or destination.
  // Revoke the previous choice even if the pilot changes it back before
  // its last network read finishes. Passive scan updates do not count.
  serial=0;
  private edited() { this.serial++; this.host.update(); }
  private typeId=14;
  private site='';
  private unit='';
  private ward='';
  private shortlist:Target[]=[];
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
  get inspectedId() { return this.unit; }
  private weapon?:WeaponSystem;
  private enemy='';
  override close() {
    super.close();
    this.passage=undefined;
    this.unit=this.ward=this.site=this.enemy='';
    this.weapon=undefined;
  }
  override open(p:PlayerState,mode:Station,opt:Selection={}) {
    super.open(p,mode,opt);
    this.unit=opt.unit || '';
    this.tool=opt.manage?'manage':'guard';
    if (mode==='build') {
      const owned=units(p);
      const unbuilt=[1,14,15,19,16].find(id=>!owned.some(u=>u.typeId===id));
      this.typeId=opt.type || unbuilt || 3;
    }
  }
  private select(id:string) {
    this.unit=id;
    this.ward=this.site=this.enemy='';
    this.picks=[]; this.weapon=undefined;
    this.edited();
  }
  private plan(type:number) { this.typeId=type; this.site=''; this.edited(); }
  private change(mode:Station,p:PlayerState,o?:Selection) { this.open(p,mode,o); this.edited(); }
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
  private retry=()=>tap('rescan',this.loading?'Scanning…':'Scan again',()=>{this.serial++;void this.scan();},'refresh','',this.loading?'Scan underway':'');
  private pickSite(sites:Site[],command=false) {
    const layers=layerChoices(sites,this.site);
    const selected=layers.find(x=>x.id===this.site) || layers[0];
    if (selected) this.site=selected.id;
    return {selected,chooser:selected && option('site','Layer',this.site,layers.map(x=>[x.id,position(x,command)]),id=>{this.site=id;this.edited();})};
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
      p.fleet?.status==='away'?'Bring your fleet home before building.':'No open pad fits this design.';
    const available=selected?position(selected,t.id===1):'No open pad';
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
    const switchTool=(tool:'guard'|'manage'|'move',text:string,symbol:string)=>tap('tool-'+tool,text,()=>{
      this.tool=tool;
      if (tool==='move') this.beginMove(p);
      this.edited();
    },symbol,this.tool===tool?'on':'');
    const tabs=group(switchTool('guard','Guard','shield'),switchTool('manage','Systems','power'),switchTool('move','Move','target'));
    const action=(kind:Exclude<YardOrder['kind'],'defend'|'build'|'move'>,title:string)=>
      this.review(p,{order:{kind,id:unit.id},label:title});
    let line=roleOf(t), choices:HTMLElement, detail:HTMLElement|undefined;
    const extra:Pair=['Guarding',guard?label(guard):hasGuard?'Assigned':'None'];
    if (moving) {
      const {selected,chooser}=this.pickSite(moveSites(p,unit.id,txq.jobs),t.id===1);
      detail=chooser;
      line=selected?moveLine(p,unit,selected,this.approaches(p,unit),this.loading):'No open position.';
      choices=selected?this.review(p,{order:{kind:'move',id:unit.id,ambit:selected.ambit,slot:selected.slot},label:'Move '+label(unit)}):
        group(hint('No open move for this machine.'),tap('manage','Systems',()=>{this.tool='manage';this.edited();},'power'));
    } else if (managing) {
      const rig=rigKind(t);
      const eligible=rig && readyStep(this.host.reading(),rig,unit.id);
      if (!unit.built) {
        const wait=workDelay(p.builds.get(unit.id)?.firstLegalHeight,live.height);
        line=wait?'Under construction · At least '+wait+' to go.':'Under construction. Follow progress in Orders.';
        choices=group(this.queue(),action('cancel','Scrap build'));
      } else {
        if (rig) line=currentReading(p)?rigCaption(p,unit,live.now(),!!eligible):'Checking shift';
        if (unit.typeId===1 && unit.online) line='Switching off leaves your hold without fleet cover.';
        const defense=batteryReport(p,unit);
        if (defense) line=defense;
        const on=unit.online?action('off','Switch off'+(defense?' · −'+t.planetaryShieldContribution+' shield':'')):
          !rig?action('on','Switch on'+(defense?' · +'+t.planetaryShieldContribution+' shield':'')):
          eligible?tap('start-step',(rig==='mine'?'Mine':'Refine')+' · ⚡ '+t.activateCharge,()=>this.host.step(rig,unit.id),'power','primary'):
          hint('Check the rig for power and cover.');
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
        line=(ward?guardLine(unit,ward):'Choose a nearby machine to protect, or build another escort.')+
          leaving(p,unit,this.host.lost).text;
        detail=ward && option('ward','Protect',ward.id,options(friends),id=>{this.ward=id;this.edited();});
        choices=group(ward?this.review(p,{order:{kind:'defend',id:unit.id,ward:ward.id},label:'Assign guard'}):hint('No ally in reach.'),
          hasGuard && (!ward || p.account>=0 && wallet.unlocked) && action('clear','Stand down'));
      }
    }
    return {title:managing?'Unit systems':moving?'Reposition':'Defense detail',scene,
      left:summary(t.type+' · '+AMBIT_NAME[unit.ambit as Ambit],label(unit),line,[['Status',state(unit)],['Guards',String(unit.defenders.length)],
        managing?['Draw',formatDraw(t.passiveDraw)]:extra]),
      right:pane(tabs,group(choose,detail),choices)};
  }
  private selectGuard(id:string) { this.unit=id; this.site=''; this.edited(); }
  /** A radioed or typed planet id only starts a scan. */
  chart(p:PlayerState,aside:HTMLElement) {
    this.serial++;
    const session=this.session;
    void import('./helionScout').then(({showScout})=>{
      if (session!==this.session || !aside.isConnected) return;
      showScout(p,aside,this.shortlist,list=>{this.shortlist=list;},id=>{
        if (!aside.isConnected || session!==this.session) return;
        this.host.close();
        this.change('raid',this.host.reading(),{planet:id});
      });
    }).catch(()=>{if(aside.isConnected) aside.append(h('p',null,'Chart unavailable. Try again.'));});
  }
  private raid(p:PlayerState):Frame {
    const ship=liveShip(p),away=flight(p),here=away===this.planet && !!away;
    const scene:TacticalView={kind:'raid',units:ship && !ship.destroyed?[model(ship)]:[],planet:this.planet || p.planetId};
    const target=this.target;
    const destination=displayName(target?.worldName,worldName(this.planet,p));
    const title=here?'Raid in progress':target?'Scout report':this.planet?'Scouting '+destination:'Raid planning';
    if (!currentReading(p)) return {title,scene,left:summary('Fleet','Signal lost',
      'Wait for the fleet to report back before sailing.',[]),right:pane(this.queue())};
    const chart=tap('chart',this.planet?'Change target':'Find a target',this.host.chart,'find',this.planet?'':'primary');
    const recall=!!away && tap('return','Recall fleet',this.host.recall,'back','',p.account<0?'Watching':recallReason(p,txq.jobs));
    if (!target) return {title,scene,left:summary(away?'Deployed at '+worldName(away,p):worldName(p.planetId,p),this.failure?'Scan interrupted':
      this.loading?'Scanning orbit':away?'Underway':'Plot a raid',this.failure || (this.loading?'Looking for the flagship and rival fleets.':
        'Choose a planet to scout. Sailing leaves the hold without fleet cover. An online enemy flagship keeps the raid clock from starting.'),
      [['Home ore',String(p.ore)],['Flagship',ship?state(ship):'Absent'],['Ships',String(units(p).filter(s=>fleetUnit(s) && s.online).length)]]),
      right:pane(chart,group(this.planet?this.retry():tap('equip','Review fleet',()=>this.change('defend',p,{unit:ship?.id,manage:true}),'ship'),
        away?recall:this.queue()),here && tap('fight','Enter battle',()=>this.host.fight(),'battle','primary'))};
    const own=p.playerId===target.playerId || !!p.guildId && target.guildId===p.guildId;
    const analysis=raidAssessment(p,target,false,own);
    const combat=target.defence==='armed';
    const shield=target.shield+' · '+target.cannons+(target.cannons===1?' gun':' guns');
    const report=combat?'Flagship '+target.health+' HP in '+(AMBIT_NAME[target.layer as Ambit] || 'orbit')+(target.hidden?' · Hidden':'')+' · '+target.guards+(target.guards===1?' guard. ':' guards. '):
      'Flagship '+target.defence+'. ';
    const guns=coverage(p,target.layer,target.hidden);
    const risk=analysis.hold.filter(v=>!v.includes('already here')).slice(0,2);
    const warning=analysis.leaving?'You’ll give up your place at '+worldName(analysis.leaving,p)+'. ':'';
    const raid=here && target.playerId===p.target?.Planet.owner && target.visitor===p.target?.Planet.locationListStart?
      raidReport(p):undefined;
    const hold=workDelay(raid?.firstLegalHeight,live.height);
    const clock=raid?.status==='queued'?'Another fleet is ahead.':
      combat?raid?'Check the flagship again.':'Disable the flagship to start the raid clock.':
      !raid?'Check the fleet and shields in battle.':
      p.gridPending?'Checking station power.':!p.online?'Restore power to finish the raid.':
      raid.status==='eligible'?'Hold orbit until the ore is secure.':hold?'Earliest breach in '+hold+'.':'Check raid progress in Orders.';
    const reason=here?clock:risk.join(' ') || (combat?'Prepare to fight on arrival.':'Inspect defenses before committing.');
    const wait=target.firstBlock?'Earliest breach ~'+blocksToDuration(target.firstBlock)+' after shield drop.':'Shield prevents looting.';
    const action=this.passage && !here?hint('Preparing to depart…'):here?tap('fight','Enter battle',()=>this.host.fight(),'battle','primary'):
      this.review(p,{order:{kind:'launch',target},label:'Launch raid'});
    return {title,scene,
      left:summary([destination,displayName(target.name,'')].filter(Boolean).join(' · '),here?'Fleet on site':target.ore+' ore stored',report+warning+reason,
        [['Shield',shield],['Visitors',target.visitors+'/'+target.capacity],['Home',p.ore+' ore']]),
      right:pane(group(chart,this.retry()),group(hint(here?'Fleet in orbit':
        (combat?guns.guns+' of '+guns.ships+' ships in range. ':'')+wait),recall || this.queue()),action)};
  }
  private toggle(id:string,limit:number) {
    this.enemy=id;
    this.picks=this.picks.includes(id)?this.picks.filter(x=>x!==id):
      this.picks.length>=limit?[...this.picks.slice(1),id]:[...this.picks,id];
    audio.play('select',.45);
    this.edited();
  }
  pin(id:string,p:PlayerState) {
    if (this.mode==='raid') {this.host.chart();return;}
    if (this.mode==='build') {
      const family=STRUCT_TYPES.filter(t=>t.category===typeOf(this.typeId).category);
      this.plan(family[(family.findIndex(t=>t.id===this.typeId)+1)%family.length].id);return;
    }
    if (this.mode==='defend') {
      if (id===this.unit) {this.tool=this.tool==='manage'?'guard':'manage';this.edited();}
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
    const title='Battle over '+displayName(f?.planet.name,worldName(this.planet,p));
    const scene:TacticalView={kind:'battle',planet:this.planet,units:[]};
    const controls=group(tap('guard','Defend',()=>this.change('defend',p),'shield'),
      tap('sortie',flight(p)?'Raid status':'Raid',()=>this.change('raid',p),'ship'),this.retry());
    const list=units(p).filter(s=>fleetUnit(s) && canFire(s) && !this.host.lost(s.id) && (!f || f.structs.has(s.id)));
    const enemies=f?[...f.structs.values()].filter(s=>s.Struct.owner!==p.playerId && !this.host.lost(s.Struct.id) && !s.structAttributes?.isDestroyed && !!typeOf(s.Struct.type)):[];
    const reach=(id:string,w:WeaponSystem)=>enemies.filter(s=>!friendly(p,f!,s.Struct.owner) && !attackBlock(f!,id,s.Struct.id,w));
    const shooter=list.find(s=>s.id===this.unit) || list.find(s=>s.online && WEAPON_SYSTEMS.some(w=>hasWeapon(s.type!,w) && reach(s.id,w).length)) ||
      list.find(s=>s.online) || list[0];
    if (shooter) scene.units.push({...model(shooter),label:p.account>=0?'Your ship':label(shooter)});
    if (!currentReading(p)) return {title,scene,left:summary('Fleet contact',...lostContact,[]),right:pane(this.queue())};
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
          label:p.account>=0 && s.Struct.owner===p.playerId?'Your ship':undefined,
          ambit:s===a?shot.fromLayer:shot.toLayer}));
        scene.shot=shot;
      }
    }
    const choose=option('shooter','Fire from',shooter.id,options(list),id=>this.select(id));
    const weaponSelect=option('weapon','Weapon',weapon,weapons.map(w=>[w,weaponLabel(t,w)+' · ⚡ '+weaponField(t,w,'Charge')]),
      w=>{this.weapon=w as WeaponSystem;this.picks=[];this.enemy='';this.edited();});
    const shots=weaponField(t,weapon,'Shots') || 1;
    const stats:Pair[]=[['Volley',shots+' × '+weaponField(t,weapon,'Damage')],['Range',reachLabel(t,weapon)],['Charge',String(empire.charge(p))]];
    const opponent=target && asOwned(target);
    const pilot=target && f.pilots.get(target.Struct.owner);
    const blocked=target && (friendly(p,f,target.Struct.owner)?'Friendly or unverified pilot.':attackBlock(f,shooter.id,target.Struct.id,weapon));
    const threat=opponent?opponent.health+' HP · '+AMBIT_NAME[opponent.ambit as Ambit]+' · '+defenses(f,opponent,shooter,weapon).line+'. ':'';
    const recoil=Number(weaponField(t,weapon,'RecoilDamage') || 0);
    const selected=this.picks.map(id=>label(asOwned(f.structs.get(id)!)));
    const risk=(shooter.hidden?' Firing reveals your ship.':'')+(recoil?' Recoil '+recoil+'.':'');
    const caption=shot?'':f.issue || this.failure || (!shooter.online?'Switch on your ship before firing.':blocked ||
      (this.picks.length===needed?'Locked on '+selected.join(', ')+'.':needed>1?'Select '+needed+' distinct targets.':'Tap an enemy marker to lock on.')+risk);
    const chooseTarget=target && option('target','Inspect',target.Struct.id,sorted.map(e=>[e.Struct.id,(this.picks.includes(e.Struct.id)?'✓ ':'')+
      unitName(asOwned(e))]),id=>{this.enemy=id; this.edited();});
    const lock=target && tap('lock',this.picks.includes(target.Struct.id)?'Unlock':'Lock target',()=>this.toggle(target.Struct.id,needed),'target',
      this.picks.includes(target.Struct.id)?'on':'',shot?'Exchange underway':blocked || '');
    return {title,scene,note:this.report,
      left:summary(label(shooter)+(target?' → '+displayName(pilot?.name,pilotName(target.Struct.owner)):''),opponent?label(opponent):'Clear orbit',
        opponent?threat+caption:f.issue || 'No opposing units in this orbit. Scout a raid or prepare your defenses.',stats),
      right:pane(group(choose,weaponSelect),target?group(chooseTarget,lock):controls,
        !shooter.online?tap('wake','Power up',()=>this.change('defend',p,{manage:true,unit:shooter.id}),'power','primary'):
        !target?this.queue():shot?hint(shot.line):this.picks.length<needed?group(hint(this.picks.length+' / '+needed+' locked'+(selected.length?' · '+selected.join(', '):'')),this.retry()):
        this.review(p,{order,arena:f,label:'Fire '+weaponLabel(t,weapon)}))};
  }
}
