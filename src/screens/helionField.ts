/** Orders start with a physical position or a hull. Keep the actual IDs until
 * the pilot cancels or confirms. Never substitute a new occupant or target. */
import { audio } from '../core/audio';
import { h } from '../core/dom';
import { formatPower } from '../core/util';
import { AMBITS, AMBIT_NAME, WEAPON_SYSTEMS, hasWeapon, reachLabel, rigKind, roleOf, typeOf, weaponField, weaponLabel,
  type Ambit, type WeaponSystem } from '../data/catalogue';
import { formatDraw } from '../game/actions';
import { readyStep } from '../game/bridge';
import { fireKey, friendly } from '../game/bridgeFight';
import { cost, operationBlock, type Review } from '../game/bridgeOrders';
import { moveSites, wards } from '../game/bridgeYard';
import type { OwnedStruct, PlayerState } from '../game/empire';
import { defaultLayer, flagshipPad, layerPads, type Pad, type Yard } from '../game/fieldSlots';
import { structPortrait } from '../gfx/hull/portrait';
import type { FieldView, FieldPiece, TacticalView } from '../gfx/voyage';
import { icon } from '../ui/icons';
import { txq } from '../wallet/queue';
import { wallet } from '../wallet/wallet';
import { HelionOrders, guardLine, moveLine, type OrderHost, type Station, type Selection } from './helionOrders';
import { asOwned, attackBlock, defenses } from './planetActions';
import '../styles/helionField.css';

export interface FieldHost extends OrderHost {
  station:(mode:Station,opt?:Selection)=>void;
  inspect:(s:OwnedStruct)=>void;
  support:(id:string)=>void;
  witnessed:(hash:string)=>void;
}
type Mode='browse'|'build'|'unit'|'guard'|'attack'|'move';
export interface Picture { view:FieldView; raid?:import('../gfx/raidStage').RaidStage; hud:HTMLElement; shot?:TacticalView; note?:string; version?:number }
type Item=HTMLElement|false|undefined|null;
const badge=(name:string,n=19)=>h('span',{class:'hl-glyph',html:icon(name,n)});
export const key=(k:string,text:string,i:string,fn:()=>void,style='',help='',block='')=>h('button',{
  class:'hf-key '+style,type:'button','data-k':k,onclick:fn,title:block||help||text,disabled:!!block,
},i?badge(i):null,h('span',null,text,help && h('small',null,help)));
export const info=(name:string,hint:string,sub='')=>h('div',{class:'hf-info','aria-live':'polite'},sub && h('small',null,sub),
  h('h2',null,name),hint && h('p',null,hint));
export const bar=(...bits:Item[])=>h('div',{class:'hf-bar'},bits);
export const nameOf=(s:OwnedStruct)=>s.type?.defaultCosmeticName || s.id;
const where=(pad:Pad)=>AMBIT_NAME[pad.ambit]+(pad.command?' · Command':' · Slot '+(pad.slot+1));
export const unit=(s:OwnedStruct,side:FieldPiece['side']='own',state?:FieldPiece['state']):FieldPiece & TacticalView['units'][number]=>({
  side,state,id:s.id,ambit:s.ambit,label:nameOf(s),typeId:s.typeId,health:s.health,built:s.built,online:s.online,hidden:s.hidden,
  value:!s.built?'Building':!s.online?'Off':s.hidden?'Hidden':s.health+'/'+s.type!.maxHealth,
});
export const blank=(pad:Pad):FieldPiece=>({id:pad.id,ambit:pad.ambit,label:pad.loss || (pad.command?'Flagship':'Slot '+(pad.slot+1)),
  value:pad.loss?'Lost':pad.blocked?(pad.blocked.includes('pending')?'Pending':'—'):'Build',state:pad.blocked?'blocked':'open'});
const place=(pad:Pad):FieldPiece=>{
  if (pad.unit) return unit(pad.unit);
  if (!pad.starting) return blank(pad);
  const t=typeOf(pad.starting);
  return {id:pad.id,ambit:pad.ambit,label:t.defaultCosmeticName,typeId:t.id,built:false,health:t.maxHealth,state:'blocked',value:'Starting'};
};
export const weapons=(s:OwnedStruct)=>WEAPON_SYSTEMS.filter(w=>hasWeapon(s.type!,w));
const planetOf=(p:PlayerState)=>p.fleet?.locationId || p.planetId;
const perPage=4;
const pickLayer=(s:OwnedStruct)=>s.ambit as Ambit;

export function check(host:OrderHost,p:PlayerState,review:Review) {
  const {order,label}=review;
  if (p.account<0) return key('field-vault','Choose commander','key',host.vault,'prime','Preview only');
  if (!wallet.unlocked) return key('field-vault','Unlock','key',host.vault,'prime');
  const why=operationBlock(host.reading(),order,review.arena);
  const c=cost(p,order);
  return key('commit-'+order.kind,label+(c?' · ⚡ '+c:''),order.kind==='fire'?'target':order.kind==='defend'?'shield':'check',
    ()=>host.send(review),'prime',why,why);
}

export class HelionField {
  private mode:Mode='browse';
  private source='';
  private site='';
  private plan=0;
  private blueprintId=0;
  private targets:string[]=[];
  private weapon?:WeaponSystem;
  private page=0;
  private layer:Ambit;
  private reader:HelionOrders;
  private entries=new Map<string,()=>void>();
  private origin:string;
  private notice='';
  private until=0;
  private epoch=0;
  private shot='';
  private lockFacts='';
  private player:PlayerState;
  constructor(private host:FieldHost,p:PlayerState,readonly yard:Yard,id='',attack=false,blueprint=0) {
    this.reader=new HelionOrders(host);
    this.origin=this.address(p);
    this.layer=defaultLayer(p,yard,txq.jobs);
    this.player=p;
    if (blueprint && yard==='planet' && !id) {
      const site=[this.layer,...AMBITS.filter(a=>a!==this.layer)].flatMap(a=>layerPads(p,yard,a,txq.jobs))
        .find(pad=>pad.types.includes(blueprint));
      if (site) {
        this.blueprintId=blueprint;this.layer=site.ambit;this.page=Math.floor(site.slot/perPage);
      } else this.say('No compatible pad is free. Check the colony.');
    }
    const item=id && p.structs.get(id);
    if (item && !item.destroyed && item.type) {
      this.layer=pickLayer(item);
      this.source=id; this.mode='unit';
      if (attack) this.beginAttack();
      else if (item.typeId!==1) this.page=Math.floor(item.slot/perPage);
    } else if (id) {
      const site=AMBITS.flatMap(a=>layerPads(p,yard,a,txq.jobs)).find(pad=>pad.id===id);
      if (site && site.types.length) {
        this.layer=site.ambit; this.mode='build'; this.site=id; this.page=Math.floor(site.slot/perPage);
      }
    }
  }
  private address(p:PlayerState) {return [p.playerId,p.planetId,p.fleetId,p.fleet?.locationId].join('/');}
  get phase() {return this.mode;}
  get serial() {return this.epoch;}
  get selected() {return this.source || this.site;}
  get inspectedId() {return this.source;}
  finishExchange() {this.reader.finishExchange();}
  close() {this.epoch++; this.reader.close(); this.entries.clear();}
  tick() {
    if (this.mode==='attack') this.reader.tick();
    if (this.notice && Date.now()>this.until) {this.notice='';this.host.update();}
  }
  private say(message:string) {this.notice=message;this.until=Date.now()+4500;}
  private changed() {
    this.epoch++;
    this.host.update();
    audio.play('select',.38);
  }
  private reset() {
    this.reader.close();
    this.blueprintId=this.plan=this.page=0;this.lockFacts='';
    this.site=this.source=this.shot='';
    this.mode='browse';this.targets=[];this.weapon=undefined;
  }
  recheck() {
    this.targets=[];
    if (this.mode==='attack') this.reader.recheck();
    this.host.update();
  }
  queued() {
    if (this.mode==='attack') this.targets=[];
    else {const page=this.page;this.reset();this.page=page;}
    this.changed();
  }
  back=()=>{
    if (this.targets.length) this.targets=[];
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
    if (action) {this.notice='';action();this.changed();}
  }
  private select(s:OwnedStruct) {
    this.mode='unit';this.source=s.id;this.site='';this.plan=0;this.targets=[];
  }
  private beginAttack() {
    this.mode='attack';this.page=0;this.targets=[];this.weapon=undefined;this.lockFacts='';
    this.reader.open(this.player,'battle',{unit:this.source});
  }
  private pages(size:number) {
    const total=Math.ceil(size/perPage);
    this.page=Math.min(this.page,Math.max(0,total-1));
    if (total<2) return;
    const step=(n:number)=>{this.page=(this.page+n+total)%total;this.changed();};
    return h('div',{class:'hf-pages'},key('field-prev','Previous','back',()=>step(-1),'hf-icon'),
      h('b',null,(this.page+1)+' / '+total),key('field-next','Next','back',()=>step(1),'hf-icon next'));
  }
  private actions(body:HTMLElement,...buttons:Item[]) {
    return h('div',{class:'hf-hud'},this.mode!=='browse' && key('field-back','Back','back',this.back,'hf-icon'),body,bar(...buttons));
  }
  private station=(s:OwnedStruct)=>this.host.station('defend',{unit:s.id,manage:true});
  private layers(p:PlayerState) {
    return h('div',{class:'hf-layers','aria-label':'Layers'},AMBITS.map(a=>{
      const pads=layerPads(p,this.yard,a,txq.jobs);
      const open=pads.filter(s=>s.types.length).length;
      const title=AMBIT_NAME[a]+' · '+open+' open of '+pads.length;
      return h('button',{type:'button','data-k':'layer-'+a,title,'aria-pressed':String(a===this.layer),
        onclick:()=>{this.layer=a;this.page=0;this.changed();}},badge(a,16),AMBIT_NAME[a],
        h('i',{'aria-hidden':'true'},pads.slice(0,8).map(s=>h('i',{class:s.unit?'filled':s.blocked?'closed':'free'}))));
    }));
  }
  frame(p:PlayerState):Picture {
    this.entries.clear();this.player=p;
    if (this.address(p)!==this.origin) {
      this.reset(); this.origin=this.address(p);this.epoch++;this.say('Fleet position changed. Choose a new order.');
    }
    const pads=layerPads(p,this.yard,this.layer,txq.jobs);
    const command=this.yard==='fleet'?flagshipPad(p,this.layer,txq.jobs):undefined;
    const all=command?[command,...pads]:pads;
    const actor=all.find(pad=>pad.id===this.source)?.unit;
    const site=all.find(pad=>pad.id===this.site);
    if (this.source && !actor || this.site && (!site?.types.length || this.plan && !site.types.includes(this.plan))) {
      this.reset();this.epoch++;this.say('Position changed. Choose a new order.');
    }
    const result=actor && this.mode==='attack'?this.attack(p,actor):
      actor && this.mode==='guard'?this.guard(p,actor):
      actor && this.mode==='move'?this.move(p,actor):this.browse(p,pads,command,actor,site);
    result.note=this.notice || result.note;
    return result;
  }
  private browse(p:PlayerState,pads:Pad[],command?:Pad,actor?:OwnedStruct,site?:Pad):Picture {
    const pager=this.pages(pads.length);
    const draw=(pad:Pad):FieldPiece=>{
      const item=place(pad);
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
        this.plan=pad.types.includes(this.blueprintId)?this.blueprintId:0; this.blueprintId=0;
      });
      if (this.source===pad.id) item.state='selected';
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
      pieces:pads.slice(this.page*perPage,(this.page+1)*perPage).map(draw)};
    if (this.mode==='build' && site) return {view,hud:this.blueprint(p,site)};
    if (actor && this.mode==='unit') return {view,hud:this.command(p,actor)};
    const fleet=this.yard==='fleet', free=pads.filter(s=>s.types.length).length;
    const sub=(fleet?'Fleet':p.planet?.Planet.name || 'Planet')+'  /  '+AMBIT_NAME[this.layer];
    const staffed=command?.unit || pads.some(s=>s.unit);
    const title=command?.types.length?'Build your flagship':free?fleet && staffed?'Select a ship or pad':'Choose a pad':staffed?fleet?'Select a ship':'Select a machine':'Change layer';
    const hint=command?.types.length?'Select the command position to begin.':free?
      (free===1?'One open position':free+' open positions')+' · Select a + to build.':
      pads.some(s=>s.unit)?fleet?'Select a ship for orders or try another layer.':'Select a machine or try another layer.':'No open pads in this layer.';
    if (this.blueprintId) {
      const fits=pads.some(pad=>pad.types.includes(this.blueprintId));
      return {view,hud:this.actions(info('Place '+typeOf(this.blueprintId).defaultCosmeticName,
        fits?'Select a + to preview the build.':'No space here. Try another layer.',sub),this.layers(p),pager,
        key('field-all','All plans','build',()=>{this.blueprintId=0;this.changed();}))};
    }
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
  private command(p:PlayerState,s:OwnedStruct) {
    const t=s.type!,rig=rigKind(t),run=rig && readyStep(this.host.reading(),rig,s.id);
    const ready=s.built && s.online;
    const cover=[...p.structs.values()].find(other=>other.defenders.includes(s.id));
    const line=(!s.built?'Under construction':!s.online?'Offline':s.hidden?'Hidden':s.health+'/'+t.maxHealth+' HP')+
      (cover?' · Guarding '+nameOf(cover):' · '+s.defenders.length+' guards')+
      (s.built && !s.online?' · '+formatDraw(t.passiveDraw)+' to run':'');
    const choose=(what:'guard'|'move'|'attack')=>{
      if (what==='attack' && p.fleet?.status==='away' && s.locationId===p.fleetId) return this.host.fight(s.id);
      if (what==='attack') this.beginAttack();
      else {this.mode=what;this.page=0;}
      this.changed();
    };
    return this.actions(info(nameOf(s),line,t.type+' / '+s.ambit),
      ready && t.canDefend && key('order-guard','Defend','shield',()=>choose('guard'),'cool'),
      ready && weapons(s).length>0 && key('order-attack','Attack','battle',()=>choose('attack'),'hot'),
      ready && t.movable && key('order-move','Move','send',()=>choose('move')),
      !!run && !!rig && key('order-step',(rig==='mine'?'Mine':'Refine')+' · ⚡ '+t.activateCharge,'power',()=>this.host.step(rig,s.id),'prime'),
      !!rig && p.account>=0 && key('rig-support','Support','power',()=>this.host.support(s.id)),
      ready && t.category==='planet' && p.account>=0 && check(this.host,p,{order:{kind:'off',id:s.id},
        label:'Switch off'+(t.planetaryShieldContribution?' · −'+t.planetaryShieldContribution+' shield':'')}),
      !ready && !rig && s.built && check(this.host,p,{order:{kind:'on',id:s.id},label:'Power up'}),
      (t.category==='planet' || !s.built) && key('order-report','Report','book',()=>this.host.inspect(s)),
      key('order-more','Systems','gear',()=>this.station(s)));
  }
  private guard(p:PlayerState,s:OwnedStruct):Picture {
    const candidates=wards(p,s.id).sort((a,b)=>Number(b.ambit===s.ambit)-Number(a.ambit===s.ambit) ||
      Number(b.id===p.fleet?.commandStruct)-Number(a.id===p.fleet?.commandStruct));
    const pager=this.pages(candidates.length);
    const target=candidates.find(x=>x.id===this.targets[0]);
    if (!target && this.targets.length) {this.targets=[];this.say('Guard position changed. Pick again.');}
    const pieces=candidates.slice(this.page*perPage,(this.page+1)*perPage).map(w=>{
      this.entries.set(w.id,()=>{this.targets=target===w?[]:[w.id];});
      return {...unit(w,'ally',target===w?'locked':'ready'),intercept:s.ambit===w.ambit,
        value:w.ambit===s.ambit?'Cover':'No block'};
    });
    const replacing=s.protectedStructIndex?' Replaces the current assignment.':'';
    const hint=target?guardLine(s,target)+replacing:pieces.length?'Select an ally to protect. Cover marks the same layer.':'No new guard assignment in reach.';
    const assigned=[...p.structs.values()].find(x=>x.defenders.includes(s.id));
    this.entries.set(s.id,this.back);
    return {view:{kind:'guard',planet:planetOf(p),lead:unit(s,'own','selected'),pieces},
      hud:this.actions(info(target?'Protect '+nameOf(target):'Choose an ally',hint,nameOf(s)+' / '+s.ambit),
        pager,target?check(this.host,p,{order:{kind:'defend',id:s.id,ward:target.id},label:'Assign guard'}):
          assigned?check(this.host,p,{order:{kind:'clear',id:s.id},label:'Stand down'}):
          !pieces.length?key('field-systems','Systems','gear',()=>this.station(s)):undefined)};
  }
  private move(p:PlayerState,s:OwnedStruct):Picture {
    const sites=moveSites(p,s.id,txq.jobs);
    const target=sites.find(x=>x.id===this.targets[0]);
    const pieces=sites.slice(0,4).map(x=>{
      this.entries.set(x.id,()=>{this.targets=target===x?[]:[x.id];});
      const pad:FieldPiece={id:x.id,ambit:x.ambit,label:AMBIT_NAME[x.ambit],value:'Move',state:'open'};
      if (target===x) Object.assign(pad,{typeId:s.typeId,state:'preview',label:nameOf(s),value:'Preview',built:false});
      return pad;
    });
    this.entries.set(s.id,this.back);
    return {view:{kind:'fleet',planet:planetOf(p),lead:unit(s,'own','selected'),pieces},
      hud:this.actions(info(target?'Move to '+AMBIT_NAME[target.ambit]:'Choose a layer',target?moveLine(p,s,target):pieces.length?'Preview weapon reach and guard coverage.':'No open destination.',nameOf(s)+' / '+s.ambit),
        target && check(this.host,p,{order:{kind:'move',id:s.id,ambit:target.ambit,slot:target.slot},label:'Move ship'}))};
  }
  private attack(p:PlayerState,s:OwnedStruct):Picture {
    const {arena:f,loading,planet,shot,failure,report}=this.reader.exchange;
    const view:FieldView={kind:'attack',planet,lead:unit(s,'own','selected'),pieces:[]};
    this.entries.set(s.id,this.back);
    const retry=key('field-rescan','Scan','refresh',()=>this.recheck());
    if (!f || failure || f.issue || !f.structs.has(s.id) || this.host.lost(s.id)) return {view,
      hud:this.actions(info(loading?'Scanning orbit':'No firing solution',
        failure || f?.issue || (loading?'Locating fleets and guards…':'Check your fleet position.'),nameOf(s)+' / '+planet),!loading && retry)};
    if (shot) {
      if (this.shot!==shot.id) {this.targets=[];this.shot=shot.id;this.epoch++;}
      const units=[f.structs.get(shot.from),f.structs.get(shot.to)];
      const seen=units.every(x=>x && typeOf(x.Struct.type));
      return {view,shot:seen?{kind:'battle',planet,shot,units:units.map((x,i)=>({
        ...unit(asOwned(x!),x!.Struct.owner===p.playerId?'own':'target'),ambit:i?shot.toLayer:shot.fromLayer}))}:undefined,
        hud:this.actions(info('Exchange',shot.line,shot.toLayer || 'Layer unknown'))};
    }
    const rivals=[...f.structs.values()].filter(x=>x.Struct.owner!==p.playerId && !this.host.lost(x.Struct.id) && !x.structAttributes?.isDestroyed && !!typeOf(x.Struct.type));
    const block=(id:string,w:WeaponSystem)=>friendly(p,f,f.structs.get(id)!.Struct.owner)?'Friendly pilot':attackBlock(f,s.id,id,w);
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
    this.targets=this.targets.filter(id=>choices.some(x=>x.foe.id===id && !x.why));
    for (const {foe,why} of choices.slice(this.page*perPage,(this.page+1)*perPage)) {
      const id=foe.id, locked=this.targets.includes(id);
      this.entries.set(id,()=>{
        if (why) {this.say(nameOf(foe)+' · '+why);return;}
        this.targets=locked?this.targets.filter(x=>x!==id):[...this.targets.slice(Math.max(0,this.targets.length+1-limit)),id];
        this.lockFacts=facts();
      });
      const item=unit(foe,'target',why?'blocked':locked?'locked':'ready');
      if (why) item.value=why==='Friendly pilot'?'Ally':'Out';
      view.pieces.push(item);
    }
    const stats=(arm:WeaponSystem)=>weaponField(s.type!,arm,'Shots')+' × '+weaponField(s.type!,arm,'Damage');
    const buttons=arms.map(arm=>key('arm-'+arm,weaponLabel(s.type!,arm),'missile',()=>{
      this.targets=[];this.weapon=arm;this.page=0;this.changed();
    },arm===w?'cool':'',stats(arm)+' · '+reachLabel(s.type!,arm)));
    const chosen=this.targets.map(id=>asOwned(f.structs.get(id)!));
    const target=chosen.at(-1);
    const pilot=target && f.pilots.get(f.structs.get(target.id)!.Struct.owner);
    const recoil=Number(weaponField(s.type!,w,'RecoilDamage'));
    const risk=(s.hidden?' Firing reveals your ship.':'')+(recoil?' Recoil '+recoil+'.':'');
    const locked=chosen.length===limit;
    const text=target?target.health+' HP · '+target.ambit+' · '+defenses(f,target,s,w).line+(pilot?' · '+(pilot.name || pilot.id):''):
      !choices.length?'No opposing units. Scout a raid or return to the fleet.':
        choices.every(x=>x.why)?'No target in range. Select a hull to see why.':'Choose '+(limit>1?limit+' targets':'a target')+' in orbit.';
    const title=target?nameOf(target):choices.length?'Acquire target':'Clear orbit';
    const fire=locked && check(this.host,p,{order:{kind:'fire',planet,id:s.id,weapon:w,targets:[...this.targets]},arena:f,label:'Fire'});
    return {view,version:f.readAt,note:report,hud:this.actions(info(title,text+risk,nameOf(s)+' / '+(limit>1?chosen.length+' of '+limit+' locked':planet)),
      pager,...(choices.length?buttons:[key('field-raid','Scout','ship',()=>this.host.station('raid'))]),fire || retry)};
  }
}
