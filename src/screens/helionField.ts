/** Orders start with a physical position or a hull. Keep the actual IDs until
 * the pilot cancels or confirms. Never substitute a new occupant or target. */
import { audio } from '../core/audio';
import { h } from '../core/dom';
import { formatPower } from '../core/util';
import { AMBITS, AMBIT_FLAG, AMBIT_NAME, reachLabel, rigKind, roleOf, typeOf, weaponField, weaponLabel,
  type Ambit, type WeaponSystem } from '../data/catalogue';
import { formatDraw } from '../game/actions';
import { live } from '../chain/live';
import { critical, rigCaption, rigMarker, rigReading } from '../game/helionLife';
import { defendedShift, homeOrbit, survivingRig } from '../game/raidHome';
import { homePosition, recallReason, visitorCount } from '../game/homeworld';
import { rememberRig, rememberedRig } from '../game/rememberRig';
import { rigChoice, shiftWatts } from '../game/rigChoice';
import { controls, currentReading, readyStep } from '../game/bridge';
import { aimRules, fireKey, lostContact } from '../game/bridgeFight';
import { moveSites, wards, yardKey } from '../game/bridgeYard';
import type { OwnedStruct, PlayerState } from '../game/empire';
import { defaultLayer, flagshipPad, layerPads, type Pad, type Yard } from '../game/fieldSlots';
import { displayName, pilotName, worldName } from '../game/helionNames';
import { firstVisitor } from '../game/voyageNetwork';
import { structPortrait } from '../gfx/hull/portrait';
import type { FieldView, FieldPiece, TacticalView } from '../gfx/voyage';
import { txq } from '../wallet/queue';
import { pow } from '../pow/pow';
import { sameBlockade } from '../wallet/productionReview';
import { callsign, hullName } from '../game/callsign';
import { exposedWard } from '../ui/economy/depotArrival';
import { badge, bar, check, finishHere, info, key, markReplies, nameOf, sight, sightKey, unit, weapons, type Item } from './helionControls';
import { HelionTargeting, batteryReport, guardLine, leaving, interceptors, layerChoices, moveLine, postGuard, type OrderHost, type Station, type Selection } from './helionTargeting';
import { asOwned } from './planetActions';
import '../styles/helionField.css';

export type EscortLookup=()=>{name:string;layer:Ambit;types:number[];slot:number;pick?:number;ticket:{id:string};
  sale?:{retired:string;denom:string;paid:bigint}}|undefined;
export interface FieldHost extends OrderHost {
  home:(id?:string)=>void;
  returning:()=>boolean;
  breach:()=>string;
  station:(mode:Station,opt?:Selection)=>void;
  inspect:(s:OwnedStruct)=>void;
  support:(id:string)=>void;
  call:(id:string)=>{open:()=>void;status:string}|undefined;
  escort:(check:EscortLookup)=>void;
  witnessed:(hash:string)=>void;
}
type Mode='browse'|'build'|'unit'|'guard'|'attack'|'move';
export interface Picture { view:FieldView; raid?:import('../gfx/raidStage').RaidStage; hud:HTMLElement; shot?:TacticalView; note?:string; version?:number|string; recovery?:boolean }
// A registered guard can stay switched on while its owner's grid is down.
export const guardStatus=(p:PlayerState)=>!currentReading(p) || p.online==null?'Checking guards':p.online?'':'Grid offline';
const where=(pad:Pad)=>AMBIT_NAME[pad.ambit]+(pad.command?' · Flagship':pad.yard==='fleet'?' · Fleet':' · Planet');
export const blank=(pad:Pad):FieldPiece=>({id:pad.id,ambit:pad.ambit,label:pad.loss || (pad.command?'Flagship':pad.yard==='fleet'?'Berth':'Pad'),
  value:pad.loss?'Lost':pad.blocked?(pad.blocked.includes('pending')?'Pending':'—'):'Build',state:pad.blocked?'blocked':'open'});
const place=(pad:Pad):FieldPiece=>{
  if (pad.unit) return unit(pad.unit);
  if (!pad.starting) return blank(pad);
  const t=typeOf(pad.starting);
  return {id:pad.id,ambit:pad.ambit,label:t.defaultCosmeticName,typeId:t.id,built:false,health:t.maxHealth,state:'blocked',value:'Starting'};
};
const planetOf=(p:PlayerState)=>p.fleet?.locationId || p.planetId;
const perPage=4;
const pickLayer=(s:OwnedStruct)=>s.ambit as Ambit;

export class HelionField {
  private cover?:import('./helionCover').HelionCover;
  private mode:Mode='browse';
  private source='';
  private site='';
  private plan=0;
  private blueprintId=0;
  private targets:string[]=[];
  private weapon?:WeaponSystem;
  private page=0;
  private layer:Ambit;
  private reader:HelionTargeting;
  private entries=new Map<string,()=>void>();
  private replacement='';
  private origin:string;
  private notice='';
  private until=0;
  private epoch=0;
  private shot='';
  private defended:ReturnType<typeof defendedShift>;
  private lockFacts='';
  private lostFlagship='';
  private player:PlayerState;
  constructor(private host:FieldHost,p:PlayerState,readonly yard:Yard,id='',attack=false,blueprint=0,rig?:string) {
    this.reader=new HelionTargeting(host);
    this.origin=this.address(p);
    this.layer=defaultLayer(p,yard,txq.jobs);
    this.player=p;
    // On return, show the surviving hull before advertising an empty pad.
    // A deliberate plan or selection always wins. Never move a view in use.
    if (!id && !blueprint && p.account>=0 && currentReading(p)) {
      const hurt=[...p.structs.values()].find(s=>critical(s) && s.locationId===(yard==='fleet'?p.fleetId:p.planetId) &&
        !host.lost(s.id) && layerPads(p,yard,pickLayer(s),txq.jobs).some(site=>site.unit===s));
      if (hurt) {this.layer=pickLayer(hurt);this.page=Math.floor(hurt.slot/perPage);}
    }
    if (blueprint && !id && p.account>=0) {
      const site=[this.layer,...AMBITS.filter(a=>a!==this.layer)].flatMap(a=>{
        const command=yard==='fleet' && blueprint===1 && flagshipPad(p,a,txq.jobs);
        return command?[command]:layerPads(p,yard,a,txq.jobs);
      })
        .find(pad=>pad.types.includes(blueprint));
      if (site) {
        this.blueprintId=blueprint;this.layer=site.ambit;this.page=Math.floor(site.slot/perPage);
      } else this.say(yard==='fleet'?'No open berth fits this ship. Check your fleet.':'No open pad fits this design. Check the colony.');
    }
    const item=id && p.structs.get(id);
    if (item && !item.destroyed && item.type) {
      this.layer=pickLayer(item);
      this.source=id; this.mode='unit';
      if (attack && p.account>=0) this.beginAttack(rig);
      else if (item.typeId!==1) this.page=Math.floor(item.slot/perPage);
    } else if (id && p.account>=0) {
      const site=AMBITS.flatMap(a=>layerPads(p,yard,a,txq.jobs)).find(pad=>pad.id===id);
      if (site && site.types.length) {
        this.layer=site.ambit; this.mode='build'; this.site=id; this.page=Math.floor(site.slot/perPage);
      }
    }
  }
  private address(p:PlayerState) {return [p.playerId,p.planetId,p.fleetId,p.fleet?.locationId].join('/');}
  get phase() {return this.cover?'guard':this.mode;}
  steer(key:string) {return this.cover?.steer(key);}
  get serial() {return this.epoch;}
  get selected() {return this.source || this.site;}
  get inspectedId() {return this.source;}
  dismissIdea() {
    if (!this.cover?.idea) return;
    this.cover=undefined;this.entries.clear();this.epoch++;this.host.update();
  }
  dropAim() {
    this.targets=[];this.entries.clear();this.cover?.clear();
    this.epoch++;
  }
  interrupt() {
    this.dismissIdea();
    this.dropAim();
    this.reader.interrupt();
  }
  finishExchange() {this.reader.finishExchange();}
  close() {this.epoch++; this.reader.close(); this.entries.clear();}
  tick() {
    if (this.mode==='attack' || this.mode==='move') this.reader.tick();
    if (this.notice && Date.now()>this.until) {this.notice='';this.host.update();}
  }
  private say(message:string) {this.notice=message;this.until=Date.now()+4500;}
  private changed() {
    this.epoch++;
    this.host.update();
    audio.play('select',.38);
  }
  private reset() {
    this.cover=undefined;
    this.reader.close();
    this.blueprintId=this.plan=this.page=0;this.lockFacts='';
    this.site=this.source=this.shot='';
    this.mode='browse';this.targets=[];this.weapon=undefined;
  }
  recheck(reason?:string) {
    if (reason) this.say(reason);
    this.targets=[];
    this.cover?.clear();
    if (this.mode==='attack' || this.mode==='move') this.reader.recheck();
    this.host.update();
  }
  queued() {
    if (this.cover) this.cover.clear();
    else if (this.mode==='attack') this.targets=[];
    // Keep watching a switched machine. Only the new colony reading can
    // show the resulting power, shield and cannon count.
    else if (this.mode!=='unit') {const page=this.page;this.reset();this.page=page;}
    this.changed();
  }
  back=()=>{
    if (this.cover) {
      if (!this.cover.back()) this.cover=undefined;
    } else if (this.targets.length) this.targets=[];
    else if (this.mode==='build' && this.plan) this.plan=0;
    else if (['guard','attack','move'].includes(this.mode)) {
      this.reader.close(); this.mode='unit'; this.page=0; this.weapon=undefined;
      const s=this.player.structs.get(this.source);
      if (s && s.typeId!==1) this.page=Math.floor(s.slot/perPage);
    } else if (this.mode==='browse') return false;
    else {const page=this.page;this.reset();this.page=page;}
    this.notice='';
    this.changed();return true;
  };
  pick(id:string) {
    if (!id) {this.back();return;}
    const action=this.entries.get(id);
    if (action && id===this.replacement) return void this.findCover(undefined,id);
    if (action) {this.notice='';action();this.changed();}
  }
  private select(s:OwnedStruct) {
    this.mode='unit';this.source=s.id;this.site='';this.plan=0;this.targets=[];
  }
  private beginAttack(rig?:string) {
    this.mode='attack';this.page=0;this.targets=[];this.weapon=undefined;this.lockFacts='';
    this.defended=currentReading(this.player)?defendedShift(this.player,live.now(),this.host.lost,rig):undefined;
    this.reader.open(this.player,'battle',{unit:this.source});
  }
  private pages(size:number) {
    const total=Math.ceil(size/perPage);
    this.page=Math.min(this.page,Math.max(0,total-1));
    if (total<2) return;
    const step=(n:number)=>{
      if (this.mode==='guard') {this.targets=[];this.lockFacts='';}
      this.page=(this.page+n+total)%total;this.changed();
    };
    return h('div',{class:'hf-pages'},key('field-prev','Previous','back',()=>step(-1),'hf-icon'),
      h('b',null,(this.page+1)+' / '+total),key('field-next','Next','back',()=>step(1),'hf-icon next'));
  }
  private actions(body:HTMLElement,...buttons:Item[]) {
    return h('div',{class:'hf-hud'},this.mode!=='browse' && key('field-back','Back','back',this.back,'hf-icon'),body,bar(...buttons));
  }
  private station=(s:OwnedStruct)=>this.host.station('defend',{unit:s.id,manage:true});
  private layers(p:PlayerState) {
    const visiting=p.account<0;
    const lead=visiting && this.yard==='fleet'?flagshipPad(p,'space',txq.jobs):undefined;
    return h('div',{class:'hf-layers','aria-label':'Layers'},AMBITS.map(a=>{
      const pads=layerPads(p,this.yard,a,txq.jobs).filter(pad=>!visiting || pad.unit);
      if (lead?.unit && lead.ambit===a) pads.unshift(lead);
      const open=pads.filter(s=>s.types.length).length;
      const title=AMBIT_NAME[a]+' · '+(visiting?pads.length+' visible':open+' open of '+pads.length);
      return h('button',{type:'button','data-k':'layer-'+a,title,'aria-pressed':String(a===this.layer),
        onclick:()=>{if (visiting) this.reset();this.layer=a;this.page=0;this.changed();}},badge(a,16),AMBIT_NAME[a],
        h('i',{'aria-hidden':'true'},pads.slice(0,8).map(s=>h('i',{class:s.unit?'filled':s.blocked?'closed':'free'}))));
    }));
  }
  frame(p:PlayerState):Picture {
    if (this.targets.length && !currentReading(p)) this.interrupt();
    this.entries.clear();
    this.replacement='';
    const previous=this.player.fleet?.commandStruct;
    if (this.yard==='fleet' && previous && this.host.lost(previous))
      this.lostFlagship=this.player.structs.get(previous)?.type?.defaultCosmeticName || 'Flagship';
    this.player=p;
    if (this.address(p)!==this.origin) {
      // A returning fleet changes what the pilot can do for this rig.
      // Preserve only a living selection at the very same home.
      const rig=this.mode==='unit' && this.yard==='planet' && !this.cover && this.origin.startsWith(
        [p.playerId,p.planetId,p.fleetId,''].join('/')) && p.structs.get(this.source);
      this.lostFlagship='';this.reset(); this.origin=this.address(p);this.epoch++;
      if (rig && rigKind(rig.type) && rig.locationId===p.planetId && !rig.destroyed && !this.host.lost(rig.id))
        this.select(rig);
      else this.say(p.account<0?'Fleet position changed.':'Fleet position changed. Choose a new order.');
    }
    const pads=layerPads(p,this.yard,this.layer,txq.jobs);
    let command=this.yard==='fleet'?flagshipPad(p,this.layer,txq.jobs):undefined;
    if (p.account<0 && (!command?.unit || command.ambit!==this.layer)) command=undefined;
    if (command?.loss) this.lostFlagship=command.loss;
    if (this.lostFlagship && command?.unit) {
      if (this.mode==='browse' && !this.source && !this.site) this.select(command.unit);
      this.lostFlagship='';
    }
    const all=command?[command,...pads]:pads;
    const actor=all.find(pad=>pad.id===this.source)?.unit;
    if (this.cover?.idea && this.cover.idea.ward!==this.ward(p,actor)) {
      this.dismissIdea();
      this.say('Rig changed. Check the crew request again.');
    }
    const site=all.find(pad=>pad.id===this.site);
    if (this.source && !actor || this.site && (!site?.types.length || this.plan && !site.types.includes(this.plan))) {
      this.reset();this.epoch++;
      if (this.lostFlagship) this.notice='';
      else this.say(p.account<0?'Position changed.':'Position changed. Choose a new order.');
    }
    const result=actor && this.cover?this.cover.frame(p,actor,this.entries):
      actor && this.mode==='attack'?this.attack(p,actor):
      actor && this.mode==='guard'?this.guard(p,actor):
      actor && this.mode==='move'?this.move(p,actor):this.browse(p,pads,command,actor,site);
    result.note=this.notice || result.note;
    return result;
  }
  private browse(p:PlayerState,pads:Pad[],command?:Pad,actor?:OwnedStruct,site?:Pad):Picture {
    // A visitor follows contacts. Empty berths have no interaction on another world.
    if (p.account<0) {
      pads=pads.filter(pad=>pad.unit);
      if (actor && actor!==command?.unit) this.page=Math.floor(pads.findIndex(pad=>pad.unit===actor)/perPage);
    }
    const pager=this.pages(pads.length);
    const sale=actor && p.account>=0 && currentReading(p) ? exposedWard(p,txq.jobs,actor.id) : undefined;
    const draw=(pad:Pad):FieldPiece=>{
      const item=place(pad);
      if (pad.unit) item.label=hullName(p,pad.unit);
      if (this.lostFlagship && pad.command && pad.types.length) item.value='Rebuild';
      const s=pad.unit;
      if (s && critical(s)) {
        item.state='critical';
        item.value=(s.online?'':'Off · ')+s.health+' HP';
      } else if (s && pow.readyAt(p,s.id) && currentReading(p)) item.value='Ready';
      else if (s?.built && rigKind(s.type)) {
        const step=currentReading(p) && rigReading(p,s,live.now());
        item.value=step?rigMarker(step):'Checking';
      }
      this.entries.set(pad.id,()=>{
        if (pad.starting) {this.host.orders();return;}
        if (pad.blocked) {this.say(pad.blocked);return;}
        if (pad.unit) {
          this.blueprintId=0;
          if (this.source===pad.id) {this.source='';this.mode='browse';}
          else this.select(pad.unit);
          return;
        }
        if (this.site===pad.id) {this.site='';this.mode='browse';this.plan=0;return;}
        this.source=''; this.site=pad.id; this.mode='build';
        this.plan=pad.command && this.lostFlagship && pad.types.includes(1)?1:pad.types.includes(this.blueprintId)?this.blueprintId:0; this.blueprintId=0;
      });
      if (this.source===pad.id) item.state=sale?'risk':'selected';
      if (sale && pad.yard==='fleet' && !pad.command && pad.ambit===actor?.ambit && pad.slot===sale.slot &&
          pad.types.some(id=>typeOf(id).canDefend) && !guardStatus(p)) {
        this.replacement=pad.id;
        return {...item,state:'risk',label:sale.retired,value:'Replace'};
      }
      if (this.site===pad.id) {
        item.state='selected';item.value='Here';
        if (this.plan) {
          const t=typeOf(this.plan);
          Object.assign(item,{typeId:t.id,built:false,health:t.maxHealth,label:t.defaultCosmeticName,state:'preview',value:'Preview'});
        }
      }
      return item;
    };
    const view:FieldView={kind:this.yard,planet:this.yard==='planet'?p.planetId:planetOf(p),lead:command && draw(command),
      pieces:pads.slice(this.page*perPage,(this.page+1)*perPage).filter(pad=>!!pad.unit || !pad.types.length ||
        !this.lostFlagship && (!this.blueprintId || pad.types.includes(this.blueprintId))).map(draw)};
    if (this.mode==='build' && site) return {view,hud:this.blueprint(p,site)};
    if (actor && this.mode==='unit') return {view,hud:this.command(p,actor,sale?.retired || '')};
    const fleet=this.yard==='fleet', free=pads.filter(s=>s.types.length).length;
    const sub=(fleet?'Fleet':worldName(p.planetId,p))+'  /  '+AMBIT_NAME[this.layer];
    if (p.account<0) return {view,hud:this.actions(info(fleet?'Fleet watch':'Colony watch',
      command || pads.length?'Select a unit to inspect it.':'No units visible on this layer.',sub),this.layers(p),pager)};
    if (command && this.lostFlagship) {
      const open=command.types.length && currentReading(p);
      const title=command.starting?'Rebuilding '+this.lostFlagship:this.lostFlagship+' lost';
      const hint=command.starting?'The crew is preparing the flagship.':open?'Select the flagship berth to restore cover.':
        command.loss?'Waiting for the wreck to clear.':'Checking the flagship berth…';
      return {view,recovery:true,hud:this.actions(info(title,[this.host.breach(),hint].filter(Boolean).join(' · '),sub),this.layers(p),pager,
        !!command.starting && key('field-orders','Orders','queue',this.host.orders),
        !!open && p.account>=0 && key('field-rebuild','Rebuild','build',()=>this.pick(command.id),'prime'))};
    }
    const staffed=command?.unit || pads.some(s=>s.unit);
    const buildAt=fleet?'berth':'pad', select=fleet?'Select a ship':'Select a machine';
    const title=command?.types.length?'Build your flagship':
      staffed?select+(free?' or '+buildAt:''):free?'Choose a '+buildAt:'Change layer';
    const hint=command?.types.length?'Select the flagship berth to begin.':free?'Tap a + to see what you can build.':
      staffed?select+' or try another layer.':'No open '+buildAt+'s in this layer.';
    if (this.blueprintId) {
      const fits=command?.types.includes(this.blueprintId) || pads.some(pad=>pad.types.includes(this.blueprintId));
      return {view,hud:this.actions(info('Place '+typeOf(this.blueprintId).defaultCosmeticName,
        fits?'Select a + to preview the build.':'No space here. Try another layer.',sub),this.layers(p),pager,
        key('field-all','All plans','build',()=>{this.blueprintId=0;this.changed();}))};
    }
    const choice=!fleet && rigChoice(p);
    if (choice && view.pieces.some(piece=>piece.id===choice.first.id || piece.id===choice.other.id))
      return {view,hud:this.actions(info('Mine or refine first?',
        shiftWatts(choice.headroom)+' free · '+shiftWatts(choice.short)+' more to run both. '+choice.reset+'. Select a rig.',sub),
        this.layers(p),pager)};
    return {view,hud:this.actions(info(title,hint,sub),this.layers(p),pager,fleet && key('field-raid','Raid','ship',()=>this.host.station('raid')))};
  }
  private blueprint(p:PlayerState,pad:Pad) {
    if (!this.plan) return this.actions(info('Choose a blueprint',pad.types.length+' available · Select to preview.',where(pad)),
      h('div',{class:'hf-plans'},pad.types.map(id=>{
        const t=typeOf(id), pic=h('img',{alt:'',draggable:false});
        void structPortrait(id,'base','player',128).then(src=>{if(src)pic.src=src;});
        return h('button',{'data-k':'plan-'+id,title:roleOf(t),onclick:()=>{this.plan=id;this.changed();}},
          pic,h('span',null,t.defaultCosmeticName,h('small',null,t.type),h('b',null,formatDraw(t.buildDraw))));
      })));
    const t=typeOf(this.plan), free=formatPower(p.capacity+p.connectionCapacity-p.structsLoad-p.load);
    const detail=formatDraw(t.buildDraw)+' to build · '+formatDraw(t.passiveDraw)+' online · '+free+' free';
    return this.actions(info(t.defaultCosmeticName,roleOf(t)+' '+detail,where(pad)+' / '+t.type),
      key('plans','Change','build',this.back),check(this.host,p,{order:{kind:'build',typeId:t.id,slot:pad.slot,ambit:pad.ambit},
        label:'Build '+t.defaultCosmeticName}));
  }
  private ward(p:PlayerState,s?:OwnedStruct) {
    if (s && s.built && !s.destroyed && s.health>0 && !this.host.lost(s.id) && rigKind(s.type) &&
        s.locationId===p.planetId && p.planet?.Planet.id===p.planetId && p.planet.Planet.owner===p.playerId &&
        controls(p) && currentReading(p) && p.fleet?.locationId===p.planetId)
      return [p.guildId,p.day?.day,s.id,s.typeId,s.ambit,s.slot,s.health,s.online,...s.defenders].join('/');
  }
  async findCover(idea?:{typeId:number;layer:'land'|'water'},opening='') {
    const epoch=this.epoch;
    const s=this.player.structs.get(this.source);
    const ward=idea && this.ward(this.player,s);
    try {
      const {HelionCover}=await import('./helionCover');
      if (this.epoch!==epoch) return;
      if (idea) {
        const t=typeOf(idea.typeId);
        if (!ward || s?.ambit!==idea.layer || !t?.canDefend || t.category!=='fleet' || t.id===1 ||
            !(t.possibleAmbit & AMBIT_FLAG[idea.layer])) return;
      }
      this.cover=new HelionCover(this.host,this.back,()=>this.changed(),idea && ward?{typeId:idea.typeId,ward}:undefined,opening);
    } catch {
      if (this.epoch!==epoch) return;
      this.say('Couldn’t reach the fleet. Try again.');
    }
    if (!idea) this.changed();
    return !!this.cover;
  }
  private command(p:PlayerState,s:OwnedStruct,retired:string) {
    const t=s.type!,rig=rigKind(t),visitor=p.planet?.Planet.locationListStart || undefined;
    const run=rig && p.account>=0 && !this.host.lost(s.id) && readyStep(this.host.reading(),rig,s.id,visitor);
    const ready=s.built && s.online;
    const ward=p.structs.get('5-'+s.protectedStructIndex);
    const cover=ward?.defenders.includes(s.id) && ward;
    const count=interceptors(p,s), guard=(cover || s.defenders.length) && guardStatus(p);
    const now=live.now();
    const choice=run && !visitor?rigChoice(p,s.id):undefined;
    const finish=p.account>=0 && (!s.built || rig) && finishHere(this.host,p,s.id);
    const shift=run && visitor?run.progress+'/'+run.required+' done · Start now, clear orbit for credit':
      choice?choice.first.count+' · '+choice.first.remaining+' · '+choice.reset:
      rig && s.built && (currentReading(p)?rigCaption(p,s,now,!!run || !!finish):'Checking shift');
    const saved=rig && rememberedRig(p,now);
    const marked=saved && saved.id===s.id;
    const credit=rig && p.account>=0 && currentReading(p)?rigReading(p,s,now):undefined;
    const call=credit && this.host.call(s.id);
    // Today's credit closes the shift, not the defense of the colony.
    const response=!!rig && !!visitor && this.defense(p,s);
    const end=credit?.solvedToday && credit.activationBlocker!=='bound_elsewhere' && credit.attempt && p.day?.day?
      new Date(Number(p.day.deadline)*1000):undefined;
    let next='';
    if (credit && end && Number.isFinite(end.getTime())) {
      const left=credit.required-credit.progress, length=end.getSeconds()?8:5;
      next=' · '+(credit.progress?left+' credit'+(left===1?'':'s')+' left':'Next run · '+left+' credits')+
        ' · '+end.toTimeString().slice(0,length)+' local / '+end.toISOString().slice(11,11+length)+' UTC';
    }
    const line=(shift && critical(s)?s.health+' HP · ':'')+
      (shift || (finish?'Ready to finish':!s.built?'Under construction':!s.online?'Offline':s.hidden?'Stealth':s.health+'/'+t.maxHealth+' HP'))+
      (guard?' · '+guard:(cover?' · Guarding '+hullName(p,cover):'')+
        (count?' · '+count+' interceptor'+(count===1?'':'s'):s.defenders.some(id=>!p.structs.has(id))?' · Checking guards':
          s.defenders.length?' · No interceptors':cover && !retired?'':' · Unguarded'))+
      (s.built && !s.online && (!shift || run)?' · '+formatDraw(t.passiveDraw)+' to run':'')+
      (visitor?this.host.breach()?' · '+this.host.breach():'':next)+
      (retired?' · '+retired+' sold':'');
    const choose=(what:'guard'|'move'|'attack')=>{
      if (what==='attack' && p.fleet?.status==='away' && s.locationId===p.fleetId) return this.host.fight(s.id);
      if (what==='attack') this.beginAttack();
      else {
        this.mode=what;this.page=0;
        if (what==='move') this.reader.beginMove(p);
      }
      this.changed();
    };
    const defense=batteryReport(p,s);
    const status=info(hullName(p,s),defense?line+' · '+defense:line,t.type+' / '+AMBIT_NAME[pickLayer(s)]);
    if (p.account<0) return this.actions(status,this.layers(p));
    let compare:HTMLElement|undefined;
    if (choice) {
      const {first,other,short}=choice;
      status.append(h('p',{class:'hf-choice'},'Leaves '+shiftWatts(first.left)+' · '+other.name+' '+shiftWatts(short)+' short'));
      compare=key('compare-rig','View '+other.name,other.kind==='mine'?'mine':'alpha',()=>{
        const current=this.host.reading(), pair=rigChoice(current,s.id);
        if (this.source!==s.id || pair?.other.id!==other.id || this.host.lost(other.id))
          return this.recheck('Shift changed. Check the colony.');
        this.layer=pair.other.layer;this.page=Math.floor(pair.other.slot/perPage);
        this.select(current.structs.get(other.id)!);
        this.changed();
      },'cool',other.count+' · '+other.remaining);
    }
    const toggle=()=>{
      const current=this.host.reading(), unit=current.structs.get(s.id);
      if (this.selected!==s.id || !controls(current) || current.playerId!==p.playerId || current.address!==p.address || current.account!==p.account ||
          current.planetId!==p.planetId || !unit || unit.typeId!==s.typeId || this.host.lost(s.id) ||
          !marked && (!currentReading(current) || Number(current.day?.deadline)*1000!==end?.getTime()) ||
          !rememberRig(current,unit,live.now(),!!marked)) this.say('Couldn’t change the saved shift. Try again.');
      this.changed();
    };
    return this.actions(status,
      response,finish,
      ready && t.canDefend && key('order-guard','Guard ally','shield',()=>choose('guard'),'cool'),
      ready && weapons(s).length>0 && key('order-attack','Attack','battle',()=>choose('attack'),'hot'),
      ready && t.movable && key('order-move','Move','send',()=>choose('move')),
      !!run && !!rig && key(visitor?'start-held-'+visitor:'order-step',rig==='mine'?'Mine':'Refine',
        'power',()=>this.host.step(rig,s.id,visitor),visitor?'cool':'prime',visitor?'Credit held':'','',t.activateCharge),
      compare,
      call && key('rig-call','Back to call','team',call.open,'cool',call.status),
      !!(next || marked) && key('remember-rig',(marked?'Forget ':'Remember ')+nameOf(s),'clock',toggle,'cool',
        marked?'Saved here':saved?'Replace '+saved.name:'On this browser'),
      (s.built || s.materialized) &&
        key('order-cover',count?'View cover':retired?'Replace guard':'Find cover','shield',()=>void this.findCover(),'cool'),
      !!rig && key('rig-support','Support','power',()=>this.host.support(s.id)),
      ready && t.category==='planet' && check(this.host,p,{order:{kind:'off',id:s.id},
        label:'Switch off'+(t.planetaryShieldContribution?' · −'+t.planetaryShieldContribution+' shield':'')}),
      !ready && !rig && s.built && check(this.host,p,{order:{kind:'on',id:s.id},
        label:'Power up'+(t.planetaryShieldContribution?' · +'+t.planetaryShieldContribution+' shield':'')}),
      (t.category==='planet' || !s.built) && key('order-report','Report','book',()=>this.host.inspect(s)),
      key('order-more','Systems','gear',()=>this.station(s)));
  }
  private defense(p:PlayerState,rig:OwnedStruct) {
    // A held shift can precede a confirmed visitor. Don't suggest
    // giving up a raid before we know there's a fleet to face.
    const fleet=p.fleet,front=p.planet?.Planet.locationListStart;
    if (!fleet || !front || !homePosition(p) || !currentReading(p) || !sameBlockade(p.planet!.Planet,front,fleet.id) ||
        p.gridPending || !p.online || this.host.lost(rig.id) || this.host.returning()) return;
    const ship=p.structs.get(fleet.commandStruct);
    if (!ship?.built || ship.typeId!==1 || ship.locationId!==fleet.id || !ship.online || ship.destroyed || this.host.lost(ship.id)) return;
    const away=fleet.status==='away', at=fleet.locationId;
    const respond=()=>{
      const current=this.host.reading();
      if (!controls(current) || !currentReading(current) || !homePosition(current) || !current.online || current.gridPending ||
          current.playerId!==p.playerId || current.planetId!==p.planetId || current.fleetId!==fleet.id ||
          current.fleet?.locationId!==at || current.fleet.commandStruct!==ship.id || this.host.lost(ship.id) ||
          !sameBlockade(current.planet!.Planet,front,current.fleetId) || !current.structs.has(rig.id) ||
          this.host.lost(rig.id) || this.host.returning()) return this.recheck('Orbit changed. Check the colony.');
      if (away) this.host.recall();
      else this.host.fight();
    };
    if (away) return key('rig-recall','Recall fleet','back',respond,'hot','Ends raid',recallReason(p,txq.jobs));
    const visitor=firstVisitor(p);
    return key('rig-defend','Defend','battle',respond,'prime',visitorCount(p)>1?'Fleets in orbit':
      (visitor?pilotName(visitor.owner,'Fleet'):'Fleet')+' in orbit');
  }
  private guard(p:PlayerState,s:OwnedStruct):Picture {
    const status=guardStatus(p) || (!s.online?'Guard offline':'');
    if (status) {
      this.targets=[];
      this.lockFacts='';
      return {version:p.readAt,view:{kind:'guard',planet:planetOf(p),lead:unit(s),pieces:[]},
        hud:this.actions(info(status,'Check power before choosing a post.',hullName(p,s)),
          key('field-systems','Systems','gear',()=>this.station(s)))};
    }
    const candidates=wards(p,s.id).sort((a,b)=>Number(b.ambit===s.ambit)-Number(a.ambit===s.ambit) ||
      Number(b.id===p.fleet?.commandStruct)-Number(a.id===p.fleet?.commandStruct));
    const pager=this.pages(candidates.length);
    const facts=(ward:string)=>yardKey(p,{kind:'defend',id:s.id,ward});
    const visible=candidates.slice(this.page*perPage,(this.page+1)*perPage);
    const target=visible.find(x=>x.id===this.targets[0] && facts(x.id)===this.lockFacts);
    if (!target && this.targets.length) {this.targets=[];this.say('Guard position changed. Pick again.');}
    const pieces=visible.map(w=>{
      this.entries.set(w.id,()=>{this.targets=target===w?[]:[w.id];this.lockFacts=facts(w.id);});
      return {...unit(w,'ally',target===w?'locked':'ready'),label:hullName(p,w),intercept:s.ambit===w.ambit,
        value:w.ambit===s.ambit?'Cover':'No block'};
    });
    const {risk,text}=leaving(p,s,this.host.lost);
    const lead=unit(s,'own','selected');
    lead.label=hullName(p,s);
    if (risk) {lead.label+=' · '+s.health+' HP';lead.value='Last guard';}
    const hint=(target?guardLine(s,target):pieces.length?'Choose an ally. Only a guard in the same layer can intercept.':'No new guard assignment in reach.')+text;
    const assigned=p.structs.get('5-'+s.protectedStructIndex)?.defenders.includes(s.id);
    this.entries.set(s.id,this.back);
    return {version:p.readAt,view:{kind:'guard',planet:planetOf(p),lead,pieces},
      hud:this.actions(info(target?(s.ambit===target.ambit?'Protect ':'')+hullName(p,target):'Choose an ally',hint,hullName(p,s)+' / '+AMBIT_NAME[pickLayer(s)]),
        pager,target?check(this.host,p,postGuard(s,target)):
          assigned?check(this.host,p,{order:{kind:'clear',id:s.id},label:'Stand down'}):
          !pieces.length?key('field-systems','Systems','gear',()=>this.station(s)):undefined)};
  }
  private move(p:PlayerState,s:OwnedStruct):Picture {
    const sites=layerChoices(moveSites(p,s.id,txq.jobs),this.targets[0]);
    const target=sites.find(x=>x.id===this.targets[0]);
    const map=this.reader.approaches(p,s);
    const contested=map && [...map.values()].some(a=>a.guns.length);
    const signs=(layer:Ambit)=>{
      const at=map?.get(layer);
      return {exposed:contested?!!at?.guns.length:undefined,intercept:!!at?.cover};
    };
    const pieces=sites.slice(0,4).map(x=>{
      this.entries.set(x.id,()=>{this.targets=target===x?[]:[x.id];});
      const pad:FieldPiece={id:x.id,ambit:x.ambit,label:AMBIT_NAME[x.ambit],value:'Move',state:'open',...signs(x.ambit)};
      if (target===x) Object.assign(pad,{typeId:s.typeId,state:'preview',label:'Preview',value:hullName(p,s),built:false});
      return pad;
    });
    this.entries.set(s.id,this.back);
    const {loading}=this.reader.exchange;
    const title=target?'Move to '+AMBIT_NAME[target.ambit]:'Choose a layer';
    const here=map?.get(pickLayer(s))?.guns;
    const hint=target?moveLine(p,s,target,map,loading):!pieces.length?'No open destination.':
      here?.length?'In reach of '+here.slice(0,2).join(' + ')+'. Check an escape route.':
      contested?'Square sights mark weapon reach. A shield marks cover.':'Preview weapon reach and guard coverage.';
    return {view:{kind:'fleet',planet:planetOf(p),lead:{...unit(s,'own','selected'),label:hullName(p,s),...signs(pickLayer(s))},pieces,destination:target?.ambit},
      hud:this.actions(info(title,hint,hullName(p,s)+' / '+AMBIT_NAME[pickLayer(s)]+(target?' → '+AMBIT_NAME[target.ambit]:'')),
        !map && !loading && key('move-scan','Scan again','refresh',()=>this.reader.recheck()),
        target && check(this.host,p,{order:{kind:'move',id:s.id,ambit:target.ambit,slot:target.slot},label:'Move ship'}))};
  }
  private attack(p:PlayerState,s:OwnedStruct):Picture {
    const {arena:f,loading,planet,shot,failure,report}=this.reader.exchange;
    const lead=unit(s,'own','selected');
    lead.label=p.account<0?'Firing ship':'Your ship';
    const view:FieldView={kind:'attack',planet,lead,pieces:[]};
    const orbit=displayName(f?.planet.name,worldName(planet,p));
    this.entries.set(s.id,this.back);
    if (!currentReading(p)) return {view,hud:this.actions(info(...lostContact,hullName(p,s)+' / '+orbit))};
    const retry=key('field-rescan','Scan','refresh',()=>this.recheck());
    if (!f || failure || f.issue || !f.structs.has(s.id) || this.host.lost(s.id)) return {view,
      hud:this.actions(info(loading?'Scanning orbit':'No firing solution',
        failure || f?.issue || (loading?'Locating fleets and guards…':'Check your fleet position.'),hullName(p,s)+' / '+orbit),!loading && retry)};
    if (shot) {
      if (this.shot!==shot.id) {this.targets=[];this.shot=shot.id;this.epoch++;}
      const units=[f.structs.get(shot.from),f.structs.get(shot.to)];
      const seen=units.every(x=>x && typeOf(x.Struct.type));
      return {view,shot:seen?{kind:'battle',planet,shot,units:units.map((x,i)=>({
        ...unit(asOwned(x!),x!.Struct.owner===p.playerId?'own':'target'),
        label:p.account>=0 && x!.Struct.owner===p.playerId?'Your ship':undefined,ambit:i?shot.toLayer:shot.fromLayer}))}:undefined,
        hud:this.actions(info('Exchange',shot.line,shot.toLayer || orbit))};
    }
    const state=homeOrbit(p,f,live.now());
    if (state==='changed' || state==='checking') {
      if (this.targets.length) {this.targets=[];this.epoch++;}
      // A visitor can move between scans. Follow the newer colony reading
      // once, then leave a manual scan if the readings still disagree.
      if (!loading && f.readAt<p.readAt) this.reader.recheck();
      return {view,hud:this.actions(info(state==='changed'?'Orbit changed':'Checking orbit',
        'Checking for visitors before taking aim.',orbit),!loading && retry)};
    }
    const rivals=[...f.structs.values()].filter(x=>x.Struct.owner!==p.playerId && !this.host.lost(x.Struct.id) && !x.structAttributes?.isDestroyed && !!typeOf(x.Struct.type));
    if (!rivals.length) {
      if (this.targets.length) {this.targets=[];this.epoch++;}
      const resume=()=>{
        const current=this.host.reading(), now=live.now(), exchange=this.reader.exchange;
        if (!this.defended || exchange.arena!==f || exchange.loading || exchange.shot ||
            !controls(current) || !currentReading(current) || this.address(current)!==this.origin ||
            this.host.lost(this.defended.id) || homeOrbit(current,f,now)!=='clear') return;
        return survivingRig(current,f,this.defended,now);
      };
      const active=!loading && state==='clear' && resume();
      const title=loading?'Checking orbit':state==='occupied'?'Fleet still in orbit':state==='held'?'Shift still held':'Orbit clear';
      const line=active?hullName(p,active.rig)+' · '+rigMarker(active.step):
        state==='held'?'Waiting for the rig to report.':'No opposing ships in sight.';
      return {view,version:f.readAt,note:report,hud:this.actions(info(title,line,orbit),
        active?key('field-rig','Visit rig','planet',()=>{
          const next=resume();
          if (next) this.host.home(next.rig.id);
          else this.recheck('Shift changed. Check the colony.');
        }):!loading && state==='clear' && key('field-raid','Scout','ship',()=>this.host.station('raid')), !loading && retry)};
    }
    const rules=aimRules(p,f);
    const block=(id:string,w:WeaponSystem)=>rules.blocked(s.id,id,w);
    const arms=weapons(s);
    if (!arms.length) return {view,hud:this.actions(info('No weapons','Choose another ship.',nameOf(s)))};
    const w=this.weapon??=arms.find(ws=>rivals.some(r=>!block(r.Struct.id,ws))) || arms[0];
    const facts=()=>fireKey(p,f,{id:s.id,kind:'fire',targets:this.targets,weapon:w});
    if (this.targets.length && this.lockFacts!==facts()) {
      this.targets=[];this.epoch++;this.say('Orbit changed. Lock your target again.');
    }
    const limit=Number(weaponField(s.type!,w,'Targets')) || 1;
    const choices=rivals.map(x=>({foe:asOwned(x),why:block(x.Struct.id,w)}))
      .sort((a,b)=>Number(!!a.why)-Number(!!b.why) || Number(b.foe.typeId===1)-Number(a.foe.typeId===1));
    const pager=this.pages(choices.length);
    const visible=choices.slice(this.page*perPage,(this.page+1)*perPage);
    const known=choices.map(x=>x.foe);
    const aim=sight(f,s,w,known,(foe,arm)=>block(foe.id,arm),foe=>callsign(foe,known),this.host.lost);
    const pilot=(id:string)=>{
      const owner=f.structs.get(id)!.Struct.owner;
      return displayName(f.pilots.get(owner)?.name,pilotName(owner,'')).slice(0,22);
    };
    const contact=(foe:OwnedStruct)=>{
      const who=pilot(foe.id);
      return (who?who+'’s ':'')+callsign(foe,known);
    };
    // A multi-target weapon can require more than one page. For a
    // single shot the target must always be in the pilot's sight.
    this.targets=this.targets.filter(id=>(limit>1?choices:visible).some(x=>x.foe.id===id && !x.why));
    for (const {foe,why} of visible) {
      const id=foe.id, locked=this.targets.includes(id);
      this.entries.set(id,()=>{
        if (why) {this.say(contact(foe)+' · '+why);return;}
        this.targets=locked?this.targets.filter(x=>x!==id):[...this.targets.slice(Math.max(0,this.targets.length+1-limit)),id];
        this.lockFacts=facts();
      });
      const item=unit(foe,why==='Friendly pilot'?'ally':'target',why?'blocked':locked?'locked':'ready');
      if (f.power?.get(f.structs.get(id)!.Struct.owner)===false) item.powerCut=true;
      // One flagship per visitor. Keep each escort's own callsign on its pin.
      item.label=(item.side==='target' && foe.typeId===1 && pilot(id)) || callsign(foe,known);
      if (why) item.value=why==='Friendly pilot'?'Ally':foe.hidden?'Stealth':'Out';
      else aim.mark(item,foe);
      view.pieces.push(item);
    }
    const stats=(arm:WeaponSystem)=>weaponField(s.type!,arm,'Shots')+' × '+weaponField(s.type!,arm,'Damage');
    const buttons=arms.map(arm=>key('arm-'+arm,weaponLabel(s.type!,arm),'missile',()=>{
      this.targets=[];this.weapon=arm;this.page=0;this.changed();
    },arm===w?'cool':'',stats(arm)+' · '+reachLabel(s.type!,arm)));
    const chosen=this.targets.map(id=>asOwned(f.structs.get(id)!));
    const target=chosen.at(-1);
    if (target) markReplies(view.pieces);
    const recoil=Number(weaponField(s.type!,w,'RecoilDamage'));
    const risk=(s.hidden?' Firing reveals your ship.':'')+(recoil?' Recoil '+recoil+'.':'');
    const locked=chosen.length===limit;
    const text=target?target.health+' HP · '+AMBIT_NAME[pickLayer(target)]+' · '+aim.line(target):
        choices.every(x=>x.why)?'No target in range. Select a hull to see why.':
        choices.length===1 && limit===1?contact(choices[0].foe)+' in orbit · '+aim.line(choices[0].foe):
        ['Choose '+(limit>1?limit+' targets':'a target')+' in orbit',sightKey(view.pieces)].filter(Boolean).join(' · ');
    const title=target?contact(target):'Acquire target';
    const fire=locked && check(this.host,p,{order:{kind:'fire',planet,id:s.id,weapon:w,targets:[...this.targets]},arena:f,label:'Fire'});
    return {view,version:f.readAt,note:report,hud:this.actions(info(title,text+risk,hullName(p,s)+' / '+(limit>1?chosen.length+' of '+limit+' locked':orbit)),
      pager,...buttons,fire || retry)};
  }
}
