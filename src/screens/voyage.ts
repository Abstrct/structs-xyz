import type { HelionRaid } from './helionRaid';
import type { HelionField, FieldHost } from './helionField';
import { defaultLayer, layerPads, type Yard } from '../game/fieldSlots';
import type { HelionOrders, Selection, Station } from './helionOrders';
import type { Review } from '../game/bridgeOrders';
import { commander } from '../chain/commander';
import { LCD_URL } from '../chain/lcd';
import { live, type LiveTx } from '../chain/live';
import { store } from '../chain/store';
import { audio } from '../core/audio';
import { dismissConfirms, h, portrait, toast, ui } from '../core/dom';
import type { Engine, Screen } from '../core/engine';
import { AMBITS, AMBIT_NAME, rigKind } from '../data/catalogue';
import { BridgeLog, controls, currentReading, leadStory, orderLabel, orderStatus, priorities, readyStep, reviewStep, type Priority } from '../game/bridge';
import { formatDecimal } from '../game/economy';
import { empire, type PlayerState, type OwnedStruct } from '../game/empire';
import { forgetShift, rememberShift, resumeShift, savedShift, type Shift } from '../game/helionShift';
import { formatPower } from '../core/util';
import { replicants } from '../game/replicants';
import { recallFleet, recallReason } from '../game/homeworld';
import { landingSource, observeVoyage, voyage, voyagePosition, type VoyageBeat, type VoyageChange } from '../game/voyage';
import { watchVoyageNetwork, type VoyageNetwork, type VoyageSignal } from '../game/voyageNetwork';
import { VoyageWorld, type VoyageLens } from '../gfx/voyage';
import { icon } from '../ui/icons';
import { keepFocus } from '../ui/keepFocus';
import { dismissAttackBanner } from '../ui/noticeBell';
import { togglePalette } from '../ui/reference';
import { openVault } from '../ui/vault';
import { txq } from '../wallet/queue';
import { wallet } from '../wallet/wallet';
import '../styles/helion.css';
import '../styles/voyage.css';

const tabs = {
  now:['Now','target'], home:['Planet','planet'], fleet:['Fleet','ship'], guild:['Guild','flag'], sector:['Contacts','explore'],
};
type Tab = keyof typeof tabs;
const drawers={ orders:'Orders',chart:'Scout a world', menu:'Bridge menu', log:'Ship log', scenes:'All reports', pilots:'Watch a player', goal:'Standing priority',
  supply:'Power & support',crew:'Guild command' };
type Drawer = keyof typeof drawers;
type Story=VoyageBeat|VoyageSignal;
type Move={label:string;hint:string;run:()=>void;key:string};
const glyph=(i:string, size=19)=>h('span',{class:'hl-glyph',html:icon(i,size)});
const tag=(s:string)=>h('span',{class:'hl-tag'},s);
const tool=(i:string,label:string,run:()=>void,cls='',short=false)=>h('button',{class:'hl-tool '+cls,
  'data-k':label,'aria-label':label,title:label,onclick:run},glyph(i),!short && h('span',null,label));
const row=(i:string,label:string,hint:string,run:()=>void,key=label)=>h('button',{class:'hl-row','data-k':key,onclick:run},
  glyph(i),h('span',null,label,hint && h('small',null,hint)),glyph('play',13));
const link=(path:string,label:string,hint:string)=>({path,label,hint});
const pilots=/^1-[1-9]\d*$/;
const empty=():VoyageNetwork=>({guild:'',memberCount:0,crew:[],nearby:[]});
const age=(ms:number)=>{
  const s=Math.max(0,(Date.now()-ms)/1000);
  return s<60?'just now':s<3600?Math.floor(s/60)+'m ago':s<86400?Math.floor(s/3600)+'h ago':Math.floor(s/86400)+'d ago';
};
const network=LCD_URL.includes('testnet')?'Testnet':new URL(LCD_URL,location.href).hostname;
function featured() {
  let selected='', score=-1;
  for (const p of store.players.values()) {
    if (!pilots.test(p.id) || !p.planetId) continue;
    const f=store.fleets.get(p.fleetId);
    const points=(p.name?1:0)+(p.guildId?1:0)+(f?.commandStruct?2:0)+
      (f?[f.space,f.air,f.land,f.water].flat().filter(Boolean).length:0);
    if (points>score) { selected=p.id; score=points; }
  }
  return selected;
}
function station(p:PlayerState,s:OwnedStruct):VoyageBeat {
  const where=s.locationId===p.fleetId?'fleet':'home';
  const state=s.destroyed?'Destroyed':!s.built?'Under construction':s.online?'Online':'Offline';
  const guards=s.defenders.length;
  return {id:'unit-'+s.id,chapter:(s.type?.type || 'Struct')+' · '+s.id,title:s.type?.defaultCosmeticName || s.id,
    line:(!s.built?'Check the build before relying on this machine.':!s.online?'Review available power and the cost of switching on.':
      guards?guards+' assigned to defend this machine. Inspect their range and health on deck.':'No defenders assigned. Check which machines can cover this position.'),
    facts:[['Ambit',s.ambit],['Hull',String(s.health)],['Status',state]],structId:s.id,lens:where,priority:0,
    choices:[link('/command/'+p.playerId+'/'+s.id,'Inspect deck','Review '+s.id),
      link('/planet/'+(where==='home'?p.planetId:p.fleet?.locationId),'Inspect orbit','See this position on the map')]};
}

export class VoyageScreen implements Screen {
  private world=new VoyageWorld();
  readonly scene=this.world.scene;
  readonly camera=this.world.camera;
  get focalDepth() { return this.world.focalDepth; }
  readonly bloom={strength:.39,radius:.52,threshold:.89};
  readonly streaks=.22;
  constructor(private engine:Engine, private navigate:(path:string)=>void) {}
  private root=h('div',{class:'screen helion voyage'});
  private hud=h('div',{class:'hl-display'});
  private head=h('div',{class:'vy-head'});
  private dock=h('section',{class:'hl-dock','aria-label':'Current report'});
  private station?:HelionOrders;
  private field?:HelionField|HelionRaid;
  private hover='';
  private request=0;
  private latestOrder='';
  private stopWork?:()=>void;
  private belt=h('nav',{class:'vy-belt','aria-label':'Live operations'});
  private bottom=h('div',{class:'vy-bottom'});
  private pins=h('div',{class:'vy-pins'});
  private markers:{id:string;el:HTMLButtonElement}[]=[];
  private bounds=new ResizeObserver(()=>this.frame());
  private active=false;
  private off:(()=>void)[]=[];
  private watching='';
  private explicit='';
  private guest='';
  private id='';
  private scope=0;
  private p?:PlayerState;
  private journal?:BridgeLog;
  private changes:string[]=[];
  private turn?:VoyageChange;
  private net=empty();
  private watch?:ReturnType<typeof watchVoyageNetwork>;
  private beats:VoyageBeat[]=[];
  private tab:Tab='now';
  private selected='';
  private focus='';
  private panel?:Drawer;
  private restore='';
  private dirty=false;
  private read=false;
  private next=0;
  private waited=0;
  private top=0;
  private floor=0;
  private width=1;
  private height=1;
  private cancelGesture?:()=>void;
  private lastHead='';
  private lastDock='';
  private lastPins='';
  private lastLead='';
  private get pending() {return this.dock.ariaBusy==='true';}
  private set pending(value:boolean) {this.dock.ariaBusy=value?'true':null;}
  private firing=false;
  private bookmark?:Shift;
  private landing='';
  private reportUnit='';
  private encounter='';
  private updatedRig='';
  private selectedRig(p:PlayerState) {
    const id=this.field?.inspectedId || this.station?.inspectedId || this.focus || this.reportUnit;
    const s=p.structs.get(id);
    return s && !s.destroyed && s.locationId===p.planetId && rigKind(s.type)?s:undefined;
  }
  private saveRig=(external=false)=>{
    const p=this.p;
    if (!p || !controls(p) || !currentReading(p)) return;
    const rig=this.selectedRig(p);
    if (rig) this.bookmark=rememberShift(p,rig,this.world.bearing());
    else if (external && !resumeShift(p,this.bookmark)) this.bookmark=rememberShift(p,undefined,this.world.bearing());
  };
  private backToRig=()=>{
    const p=this.p, mark=this.bookmark;
    if (!mark || !p || !controls(p) || !currentReading(p)) return;
    const saved=resumeShift(p,mark);
    if (!saved || this.world.battle?.fallen.has(saved.unit.id)) {
      forgetShift();this.bookmark=undefined;this.choose('home','','',true,false);return;
    }
    this.choose('home','',saved.unit.id,false,false);
    this.world.restoreBearing(mark.view);
    if (saved.changed) {this.updatedRig=saved.unit.id; this.dirty=true;}
  };

  enter(params:Record<string,string>) {
    this.active=true;
    this.explicit=pilots.test(params.player)?params.player:'';
    this.landing=this.explicit?(/^5-[1-9]\d*$/.test(params.unit)?params.unit:''):'resume';
    this.bookmark=savedShift();
    this.guest='';
    this.hud.hidden=false;
    this.root.classList.toggle('hl-still',this.engine.reduceMotion);
    document.body.classList.add('voyage-mode');
    this.bottom.replaceChildren(this.belt,this.dock);
    this.hud.replaceChildren(this.head,this.pins,this.bottom);
    this.root.replaceChildren(this.surface(),this.hud);
    ui().append(this.root);
    this.bounds.observe(this.head); this.bounds.observe(this.bottom);
    const sync=()=>{this.read=true; this.dirty=true;};
    const visibility=()=>{
      if (document.hidden && this.world.battle?.active) this.skip();
      if (document.hidden && this.field?.phase==='raid') this.field.finishExchange();
      sync();
    };
    const draw=()=>{this.dirty=true;};
    this.off=[empire.onChange(sync),wallet.onChange(sync),commander.onChange(draw),store.onCore(sync),
      live.onState(sync),live.onBlock(draw),txq.onChange(draw)];
    window.addEventListener('keydown',this.keys);
    window.addEventListener('storage',sync);
    const leave=()=>this.saveRig();
    window.addEventListener('pagehide',leave);
    this.off.push(()=>window.removeEventListener('pagehide',leave));
    this.off.push(()=>window.removeEventListener('storage',sync));
    document.addEventListener('visibilitychange',visibility);
    this.off.push(()=>document.removeEventListener('visibilitychange',visibility));
    this.paint();
  }
  exit() {
    this.active=false;
    this.off.splice(0).forEach(f=>f());
    this.bounds.disconnect();
    window.removeEventListener('keydown',this.keys);
    this.reset('');
    this.root.remove();
    document.body.classList.remove('voyage-mode');
    document.body.style.removeProperty('--bridge-top');
    audio.setIntensity(.25);
  }
  private reset(id:string) {
    this.scope++;
    this.park(); this.latestOrder='';
    if (this.pending) dismissConfirms();
    this.pending=false;
    this.close();
    this.watch?.close(); this.watch=undefined;
    if (this.watching) empire.unwatch(this.watching);
    this.watching='';
    this.id=id; this.net=empty(); this.p=undefined; this.beats=[]; this.changes=[]; this.turn=undefined;
    this.updatedRig=this.reportUnit=this.encounter='';
    this.journal=id?new BridgeLog(id):undefined;
    this.tab='now'; this.focus=this.selected=this.lastHead=this.lastDock=this.lastLead=this.lastPins='';
    this.waited=Date.now();
    this.world.release();
    this.read=true;
  }
  private sync() {
    const identity=this.explicit || wallet.active?.playerId || commander.id;
    if (!identity && !this.guest && store.coreLoaded) this.guest=featured();
    const id=identity || this.guest;
    // An imported or removed account may keep the same player id while
    // changing which subsystem owns the subscription.
    const watch=!!id && !empire.commands(id);
    if (id!==this.id || !this.waited || watch!==!!this.watching) {
      this.reset(id);
      if (watch) { this.watching=id; empire.watch(id); }
      else if (id && empire.players.get(id)?.account===-1) void empire.refresh(id);
    }
    if (!this.read) return;
    this.read=false;
    const raw=empire.players.get(id);
    if (!raw || raw.playerId!==id) {
      if (this.p) {this.close(); this.park();}
      this.p=undefined; this.beats=[]; this.watch?.close(); this.watch=undefined; this.net=empty(); return;
    }
    const owner=controls(raw);
    if (this.p && owner!==(this.p.account>=0)) {
      this.scope++; this.park(); this.latestOrder='';
      if (this.pending) dismissConfirms();
      this.pending=false;
      this.close();
      this.watch?.close(); this.watch=undefined;
      this.net=empty();
      this.lastDock='';
    }
    const p=this.p=owner?raw:{...raw,account:-1};
    if (this.landing && this.landing!=='bearing' && owner && currentReading(p)) {
      const saved=resumeShift(p,this.bookmark);
      const s=this.landing==='resume'?saved?.unit:p.structs.get(this.landing);
      const inFleet=this.landing!=='resume' && s?.locationId===p.fleetId;
      if (s && !s.destroyed && (inFleet || s.locationId===p.planetId) && !this.field && !this.station && !this.panel && this.tab==='now') {
        this.tab=inFleet?'fleet':'home';this.focus=s.id;
        if (this.landing==='resume' && saved?.changed) this.updatedRig=s.id;
      }
      if (this.landing==='resume' && !saved) {this.bookmark=undefined;forgetShift();}
      this.landing=this.landing==='resume' && this.focus?'bearing':'';
    }
    const news=observeVoyage(p,turn=>{this.turn=turn;});
    if (news.length) {
      this.journal?.note(p,news);
      this.changes=news;
      if (!document.hidden) audio.play('ping',.4);
    }
    if (!this.watch) this.watch=watchVoyageNetwork(p,v=>{
      this.net=v; this.dirty=true;
      this.encounter='';
      const owner=this.p;
      if (!owner || !controls(owner)) return;
      const visitor=v.nearby.find(c=>c.id==='orbit:'+owner.planetId+':'+owner.planet?.Planet.locationListStart);
      const receipts=this.watch?.receipts || [];
      if (!visitor && !receipts.length) return;
      void import('../game/helionMemory').then(({rememberContacts,earlierContact})=>{
        if (!this.active || this.net!==v || !this.p || !controls(this.p) || this.p.playerId!==owner.playerId) return;
        if (receipts.length) rememberContacts(owner.playerId,receipts);
        if (!visitor?.playerId) return;
        const old=earlierContact(owner.playerId,visitor.playerId,receipts.map(c=>c.id));
        if (old) {
          this.encounter='Last exchange · '+new Date(old.at).toLocaleDateString()+' · '+old.title;
          this.dirty=true;
        }
      }).catch(()=>{ /* Local history is optional. */ });
    },this.attack);
    else this.watch.update(p);
  }
  private attack=(p:PlayerState,tx:LiveTx)=>{
    if (!currentReading(p) || !p.planet || !['active','0'].includes(p.planet.Planet.status)) return;
    const scope=this.scope, request=this.request;
    // Fetch the combat renderer only for a direct encounter. Neither a
    // roster change nor a queue notification contains firing evidence.
    void import('../gfx/harborBattle').then(({HarborBattle})=>{
      if (!this.active || this.scope!==scope || this.p?.planetId!==p.planetId) return;
      const battle=this.world.stage(HarborBattle);
      const here=this.field ? this.field.phase==='attack' && p.fleet?.locationId===p.planetId :
        this.station ? this.station.mode==='battle' && this.station.exchange.planet===p.planetId :
        (this.tab==='now' || this.tab==='home') && !this.focus;
      const age=Date.now()-tx.time;
      if (battle.receive(p,tx,here && !document.hidden && !this.panel && !this.pending &&
          request===this.request && age>=0 && age<10000 && currentReading(this.p)))
        dismissAttackBanner(p.playerId+':'+tx.hash);
      // A single block can deliver a whole fleet's fire before the next
      // frame. Compose the quay and its controls once for that frame.
      this.dirty=true; this.next=0;
    }).catch(error=>console.warn('Harbor exchange unavailable',error));
  };
  private skip=()=>{
    this.request++;
    this.world.battle?.stop();
    this.resume();
  };
  private resume() {
    this.field?.finishExchange();
    this.station?.finishExchange();
    this.paint();
  }
  private park() {
    this.firing=false;
    this.world.battle?.stop();
    this.request++;
    this.field?.close();
    this.field=undefined;
    this.highlight('');
    this.root.removeAttribute('data-field');
    this.station?.close();
    this.station=undefined;
    this.root.removeAttribute('data-operation');
  }
  private returnToBridge=()=>{
    if (this.tab==='home' || this.tab==='fleet') { this.choose(this.tab);return; }
    this.close(); this.park(); this.world.center(); this.paint();
  };
  private host():FieldHost {
    return {
      reading:()=>this.p!,
      update:()=>{this.dirty=true;this.next=0;},
      lost:id=>!!this.world.battle?.fallen.has(id),
      volley:()=>{
        // A volley can land between tapping Fire and the final scan.
        if (!this.firing) return;
        this.firing=false;
        this.request++;
        toast('Incoming fire · Aim again','warn');
      },
      orders:()=>this.open('orders'),chart:()=>this.open('chart'),close:this.close,vault:()=>this.vault(),
      step:(kind,id)=>this.review((p,active)=>reviewStep(p,kind,id,active)),
      recall:()=>this.review((p,active)=>recallFleet(p,active)),send:review=>this.issueOrder(review),
      inspect:s=>this.choose(s.locationType==='planet'?'home':'fleet','',s.id),
      support:()=>this.open('supply'),
      station:this.start,fight:this.engage,
      witnessed:hash=>{
        if (!this.panel && !this.pending && this.p) dismissAttackBanner(this.p.playerId+':'+hash);
      },
    };
  }
  private enterField=async(yard:Yard,id='',attack=false,blueprint=0)=>{
    if (!this.p?.planet || !this.p.fleet || this.pending) return;
    this.close();
    this.saveRig();
    const req=++this.request;
    try {
      const {HelionField}=await import('./helionField');
      if (this.request!==req || !this.active || !this.p) return;
      this.park();
      this.tab=yard==='planet'?'home':'fleet'; this.focus=this.selected='';
      this.field=new HelionField(this.host(),this.p,yard,id,attack,blueprint);
      audio.play('select',.44);
      this.paint();
    } catch(error) {
      console.warn('Field unavailable',error);
      toast('Could not open the playfield. Try again.','warn');
    }
  };
  private action(mode:Station) {
    const p=this.p;
    if (mode==='build' && (!p || !voyagePosition(p))) return;
    if (!this.station && mode==='raid' && p?.fleet?.status==='away') return this.engage();
    if (!p?.planet || !p.fleet || mode==='raid' || this.station) return this.start(mode);
    if (mode==='build') return this.enterField(p.fleet.commandStruct?'planet':'fleet');
    if (mode==='defend') return this.enterField('fleet');
    return this.engage();
  }
  private engage=(id='',origin='')=>{
    const p=this.p;
    if (p?.fleet?.status==='away') return this.deploy(id,origin);
    if (!p?.planet || !p.fleet) return this.start('battle');
    const lead=p.structs.get(p.fleet.commandStruct);
    if (lead?.built && lead.online && !lead.destroyed) return this.enterField('fleet',lead.id,true);
    return this.enterField('fleet');
  };
  private deploy=async(id:string,origin:string)=>{
    if (!this.p || this.pending) return;
    const req=++this.request, destination=this.p.fleet?.locationId;
    const station=this.station, session=station?.exchange.planet;
    try {
      const {HelionRaid,deployed}=await import('./helionRaid');
      if (req!==this.request || !this.active || !this.p || this.pending || this.panel ||
          session!==station?.exchange.planet || !deployed(this.p,destination)) return;
      this.park();
      this.tab='fleet'; this.focus=this.selected='';
      if (origin) this.latestOrder='';
      this.field=new HelionRaid(this.host(),this.p,id,this.engine.reduceMotion?'':origin);
      this.paint();
    } catch (err) {
      console.warn('Raid unavailable',err);
      if (req===this.request) toast('Could not open orbit. Try Battle again.','warn');
    }
  };
  private start=async(mode:Station,opt:Selection={})=>{
    if (!this.p || this.pending) return;
    this.close();
    const req=++this.request;
    try {
      const {HelionOrders}=await import('./helionOrders');
      if (!this.active || this.request!==req || !this.p) return;
      this.park();
      this.station=new HelionOrders(this.host());
      this.station.open(this.p,mode,opt);
      audio.play('select',.5);
      this.paint();
    } catch { if (this.request===req) toast('Unable to open the station. Try again.','warn'); }
  };
  private issueOrder(data:Review) {
    const station=this.station,field=this.field,serial=field?.serial;
    const req=this.request;
    void this.review(async(p,valid)=>{
      this.firing=data.order.kind==='fire';
      const active=()=>valid() && station===this.station && req===this.request && field===this.field && field?.serial===serial;
      try {
        const {issue}=await import('../game/bridgeOrders');
        if (!active()) return;
        const job=await issue(p,data,active);
        if (!job || !active()) return;
        this.latestOrder=job.id;
        if (data.order.kind==='launch') station?.launched(job.id,p,data.order.target.planetId);
        field?.queued();
        audio.play('confirm');
      } catch (err) {
        if (!active()) return;
        audio.play('deny',.5);
        toast((err as Error).message || 'Order interrupted. Try again.','warn',4500);
        station?.recheck();field?.recheck();
        void empire.refresh(p.playerId);
      } finally { if (req===this.request) this.firing=false; }
    });
  }
  private paintBelt(p?:PlayerState) {
    this.belt.hidden=!p || !!this.field;
    if (!p) return;
    const count=p.account<0?0:txq.active.filter(x=>x.playerId===p.playerId && x.account===p.account).length;
    const mode=this.station?.mode;
    const landed=!!voyagePosition(p);
    const key=String(mode)+':'+count+':'+landed;
    if (this.belt.dataset.state===key) return;
    this.belt.dataset.state=key;
    const button=(s:Station,label:string,i:string)=>h('button',{'data-k':'play-'+s,'aria-pressed':String(mode===s),
      disabled:s==='build' && !landed && mode!==s,
      onclick:()=>this.station?.mode===s?this.returnToBridge():this.action(s)},glyph(i),label);
    keepFocus(this.belt,()=>this.belt.replaceChildren(button('build','Build','build'),button('defend','Defend','shield'),
      button('raid','Raid','ship'),button('battle','Battle','battle'),
      h('button',{'data-k':'play-orders',class:'vy-count','aria-label':'Orders',title:'Orders',onclick:()=>this.open('orders')},
        glyph('queue'),count>0 && h('b',null,count))));
  }
  private go=(path:string)=>{
    if (this.p && this.p.account>=0 && !controls(this.p)) {
      this.read=true; this.close(); this.paint();
      toast('Commander updated. Review the new report.','warn');
      return;
    }
    const p=this.p;
    if (p) {
      const [,route,id,arg,index]=path.split('/');
      if (route==='ops' && (id==='queue' || id==='proofs')) {this.open('orders');return;}
      if (route==='combat') {void this.start('battle',{replay:id,event:arg==='event'?Number(index):undefined});return;}
      if (route==='planet') {
        if (id===p.fleet?.locationId) {void this.engage();return;}
        const local=id===p.planetId;
        void this.start(local?'battle':'raid',{planet:id});return;
      }
      if (route==='command') {
        if (id==='raid') {void this.action('raid');return;}
        if (id==='mine' || id==='refine') {
          const type=id==='mine'?14:15;
          const unit=[...p.structs.values()].find(s=>s.typeId===type && s.locationId===p.planetId && !s.destroyed);
          if (unit) void this.start('defend',{unit:unit.id,manage:true});
          else void this.enterField('planet','',false,type);
          return;
        }
        if (id && pilots.test(id) && id!==this.id) {this.saveRig(true);this.navigate('/live/'+id);}
        else if (!p.planetId) this.issueOrder({order:{kind:'explore'},label:'Claim home'});
        else if (!arg && !this.focus && !p.fleet?.commandStruct) void this.enterField('fleet');
        else void this.start('defend',{unit:arg || this.focus || p.fleet?.commandStruct,manage:true});
        return;
      }
      if (path==='/support' && controls(p)) {this.open('supply');return;}
      if (path==='/crew') {this.open('crew');return;}
    }
    this.saveRig(true);
    this.navigate(path);
  };
  private choose(tab:Tab, selected='', focus='', overview=false, remember=true) {
    this.landing='';
    if (remember) this.saveRig();
    if (!overview && tab==='fleet' && !selected && !focus && this.p?.fleet?.status==='away') {
      void this.engage(); return;
    }
    if (!overview && (tab==='home' || tab==='fleet') && !selected && !focus && this.p?.planet && this.p.fleet) {
      void this.enterField(tab==='home'?'planet':'fleet'); return;
    }
    this.close();
    this.park();
    this.tab=tab; this.selected=selected; this.focus=focus;
    this.world.center();
    audio.play('select',.5);
    this.paint();
  }
  private lens(b:VoyageBeat):VoyageLens {
    return ['fleet','battle','yard'].includes(b.lens)?'fleet':'home';
  }
  private reports(tab:Tab):Story[] {
    if (tab==='guild') return this.net.crew;
    if (tab==='sector') return this.net.nearby;
    if (tab==='now') return this.beats;
    return this.beats.filter(b=>this.lens(b)===tab);
  }
  private story(p:PlayerState,lead:Story):Story {
    if (this.tab==='now') return lead;
    const s=p.structs.get(this.focus);
    if (s && !s.destroyed) return this.beats.find(b=>b.structId===s.id && ['rig','mine','yard'].includes(b.id)) || station(p,s);
    const list=this.reports(this.tab);
    const selected=list.find(b=>b.id===this.selected);
    if (!selected) { this.selected=''; this.focus=''; }
    const report=selected || list[0];
    if (report) return report;
    if (this.tab==='guild' || this.tab==='sector') {
      const guild=this.tab==='guild';
      return {id:'quiet',chapter:guild?this.net.guild || 'Guild':'Orbit contacts',title:guild?'No recent calls':'No confirmed contacts',
        line:guild?this.net.guild?'No calls or member reports here yet. Open Guild Watch to follow the roster.':'No guild listed for this player. Look through the guilds to find a crew.':
          'Contacts appear when a fleet or an event connects another pilot to home or the fleet’s destination.',
        facts:[['Home',p.planetId || '—'],['Fleet',p.fleet?.locationId || '—']],lens:'chart',priority:0,
        choices:guild?[link(this.net.guild?'/watch':'/guild',this.net.guild?'Guild Watch':'Browse guilds','Find players and activity')]:
          [link(p.planetId?'/planet/'+p.planetId:'/galaxy','Explore orbit','Inspect the local system')]};
    }
    return this.beats[0];
  }
  private pin(id:string) {
    if (this.world.battle?.active) return;
    const pin=this.world.pins.find(x=>x.id===id), p=this.p;
    if (!p || this.pending) return;
    if (this.field) {this.field.pick(id);return;}
    if (!pin) return;
    if (pin.kind==='slot') {void this.enterField('planet',id);return;}
    if (this.station) {this.station.pin(id,p);return;}
    if (id===this.focus) { this.choose(this.tab); return; }
    if (pin.kind==='struct') {
      const unit=p.structs.get(id);
      if (unit) void this.enterField(unit.locationId===p.fleetId?'fleet':'planet',id);
    } else if (pin.kind==='fleet') void this.enterField('fleet',p.fleet?.commandStruct);
    else if (pin.kind==='visitor') {
      const contact=this.net.nearby.find(s=>s.id==='orbit:'+p.planetId+':'+id);
      if (contact) this.choose('sector',contact.id);
      else this.go('/planet/'+p.planetId);
    }
    else {
      const tab=this.root.dataset.lens==='guild'?'guild':'sector';
      const signal=(tab==='guild'?this.net.crew:this.net.nearby).find(v=>v.planetId===id);
      if (signal) this.choose(tab,signal.id,id);
      else if (id===p.planetId && ['sector','guild'].includes(this.tab)) this.choose('home');
      else this.go('/planet/'+id);
    }
  }
  private highlight(id:string) {
    if (this.hover===id) return;
    this.hover=id;
    this.world.hover(id);
    for (const m of this.markers) m.el.classList.toggle('hf-hover',m.id===id);
    this.root.classList.toggle('vy-pointing',!!id);
  }
  private surface() {
    let pointer:{x:number;y:number;id:number;drag:boolean;valid:()=>boolean}|undefined;
    const cancel=()=>{pointer=undefined;this.world.holding=false;this.highlight('');};
    let span=0;
    this.cancelGesture=()=>{span=0;cancel();};
    const pinch=(e:TouchEvent)=>{
      const fingers=e.targetTouches;
      if (fingers.length!==2 || this.panel || this.pending || !span && e.type!=='touchstart') {
        if (span) this.world.holding=false;
        span=0;
        return;
      }
      if (pointer) cancel();
      const a=fingers[0],b=fingers[1];
      const gap=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
      if (span && gap && gap!==span) this.world.dolly(1000*Math.log(span/gap));
      span=gap;
      this.world.holding=!!span;
    };
    const layer=h('div',{class:'hl-world',
      ontouchstart:pinch,ontouchmove:pinch,ontouchend:pinch,ontouchcancel:pinch,
      onpointerdown:(e:PointerEvent)=>{
        if (e.button!==0 || !e.isPrimary || this.panel || this.pending) return;
        this.world.holding=true;
        this.highlight('');
        // A shot can arrive or finish between press and release. Never
        // interpret a tap against controls that appeared under the finger.
        const beat=this.world.battle?.active, serial=this.field?.serial, request=this.request, hidden=this.hud.hidden;
        pointer={x:e.clientX,y:e.clientY,id:e.pointerId,drag:false,valid:()=>
          !this.panel && !this.pending && hidden===this.hud.hidden &&
          request===this.request && serial===this.field?.serial && beat===this.world.battle?.active};
        layer.setPointerCapture(e.pointerId);
      },
      onpointermove:(e:PointerEvent)=>{
        if (!pointer && e.pointerType==='mouse' && !this.hud.hidden && !this.world.battle?.active) {
          this.highlight(this.world.pick(e.clientX,e.clientY) || '');return;
        }
        if (pointer?.id!==e.pointerId) return;
        if (this.panel || this.pending) return cancel();
        const x=e.clientX-pointer.x,y=e.clientY-pointer.y;
        if (!pointer.drag && Math.abs(x)+Math.abs(y)<6) return;
        pointer.drag=true;
        pointer.x=e.clientX; pointer.y=e.clientY;
        this.world.drag(x,y);
      },
      onpointerup:(e:PointerEvent)=>{
        if (pointer?.id!==e.pointerId) return;
        this.world.holding=false;
        const tap=!pointer.drag && pointer.valid(); pointer=undefined;
        if (!tap) return;
        if (this.hud.hidden) { this.hide(); return; }
        if (this.world.battle?.active) { this.skip();return; }
        const id=this.world.pick(e.clientX,e.clientY);
        if (id) this.pin(id);
        else if (this.field && !this.pending) this.field.back();
        else if (this.focus && !this.station) this.choose(this.tab);
      },
      onpointerleave:()=>this.highlight(''),
      onpointercancel:cancel,
      onlostpointercapture:cancel,
      ondblclick:()=>this.world.center(),
      onwheel:(e:WheelEvent)=>{if(!e.ctrlKey && !this.panel && !this.pending) this.world.dolly(e.deltaY);},
    });
    return layer;
  }
  private paint() {
    if (!this.active) return;
    this.sync();
    this.dirty=false; this.next=Date.now()+350;
    const p=this.p, battle=this.world.battle, view=p && battle?.reports(p) || p;
    let b:Story, lead:Story|undefined;
    let lens:VoyageLens='home';
    if (view) {
      this.beats=voyage(view,txq.jobs,live.now(),this.changes,this.turn,landingSource(view));
      const goal=this.journal!.priority;
      if (p && controls(p) && currentReading(p) && p.planet && !['sync','landing'].includes(this.beats[0].id)) {
        if (goal==='power' && !this.beats.some(x=>x.id==='power')) {
          const left=p.capacity+p.connectionCapacity-p.load-p.structsLoad;
          const rig=this.beats.find(b=>b.structId && ['mine','rig'].includes(b.id) && !p.structs.get(b.structId)?.online);
          this.beats.push({id:'power',chapter:'Power',title:formatPower(left<0n?-left:left)+(left<0n?' short':' free'),priority:1,lens:'home',supportId:rig?.structId,
            line:rig?.line || 'Check your station share and the next agreements due to end.',
            facts:[['Own',formatPower(p.capacity)],['Grid',formatPower(p.connectionCapacity)],['Draw',formatPower(p.load+p.structsLoad)]],
            choices:[link('/support','Manage power','Compare active loads'),link('/economy/market'+(rig?.structId?'/'+rig.structId:''),'Energy market','Quotes and agreements')]});
        } else if (goal==='replicants' && p.account===0) {
          const roster=replicants.roster;
          this.beats.push({id:'replicants',chapter:'Replicants',title:roster.length?roster.length+' in the crew':'Build a helper',
            priority:1,lens:'home',line:'Review the next order for each helper. Check recurring transfers and rallies.',
            facts:[['Standing orders',replicants.doctrine.enabled?'On':'Paused'],['Commander',replicants.doctrine.commanderAutopilot?'Auto':'Manual']],
            choices:[link('/ops/replicants','Replicants','Inspect helpers'),link('/ops/orders','Standing orders','Review shared settings')]});
        }
      }
      lead=leadStory(this.beats,this.net,this.journal!.priority);
      b=this.story(view,lead);
      lens=this.tab==='now'?'source' in b?(this.net.crew.includes(b)?'guild':'sector'):this.lens(b):this.tab;
      if (this.lastLead && lead.id!==this.lastLead && 'priority' in lead && lead.priority>=90 && !document.hidden)
        audio.play('alert',.6);
      this.lastLead=lead.id;
    } else {
      const lost=Date.now()-this.waited>9000 || live.state==='down';
      b={id:'loading',priority:0,chapter:'Helion',lens:'home',
        title:lost?'Waiting for a signal':'Approaching orbit',
        line:lost?'No current planet or fleet report. Check the connection or choose another commander.':
          this.id?'Reading the planet, fleet and production reports for '+this.id+'.':'Looking for a public world to watch. Sign in to take command of your own.',
        facts:[],choices:lost?[link('/ops/health','Check signal','View connections'),link('/helion','Play the story','Local campaign')]:
          [link('/lobby','Choose a commander','Join or sign in')]};
    }
    if (battle?.active) lens='home';
    this.root.dataset.tab=this.tab; this.root.dataset.report=b.id;
    this.root.dataset.lens=lens;
    this.root.dataset.mode=p && p.account>=0?'command':'watch';
    const signals=lens==='guild'?this.net.crew:this.net.nearby;
    const worlds=[...new Set([('source' in b?b.planetId:''),...signals.map(s=>s.planetId),
      lens==='sector'?p?.fleet?.locationId:''].filter((x):x is string=>!!x))].slice(0,4);
    if (p && this.field?.phase==='raid' && !this.field.here(p)) {
      const result=this.field.result;
      this.park();this.tab='now';
      toast(result || 'Fleet position changed. Check the latest report.',result?'player':'warn',5500);
      this.paint();return;
    }
    if (p && !this.pending && !this.panel) this.station?.follow(p);
    const operation=view && this.station?.frame(view);
    const field=view && this.field?.frame(view);
    if (battle?.active && p) {
      this.world.show(p,'home');
    } else if (field && this.field) {
      this.root.dataset.field=this.field.phase;
      if (field.shot) this.world.tactics(field.shot);
      else this.world.field(field.view,field.raid);
    } else if (operation && this.station) {
      this.root.dataset.operation=this.station.mode;
      this.world.tactics(operation.scene);
    } else {
      const open=p && lens==='home' && p.planet && !this.focus?
        layerPads(p,'planet',defaultLayer(p,'planet',txq.jobs),txq.jobs).filter(x=>x.types.length).slice(0,3):[];
      this.world.show(p || null,lens,this.focus,worlds,open.map(pad=>({id:pad.id,label:'Slot '+(pad.slot+1),value:'Build',state:'open'})));
    }
    const connected=p && currentReading(p);
    this.world.observe(p,!!connected);
    if (this.landing==='bearing') {
      if (this.bookmark && this.focus===this.bookmark.machine) this.world.restoreBearing(this.bookmark.view);
      this.landing='';
    }
    this.reportUnit='choices' in b && !this.field && !this.station ? b.structId || b.supportId || '' : '';
    const origin=p && !operation && controls(p) && connected && resumeShift(p,this.bookmark)?.unit;
    const back=origin && origin.id!==(this.field?.inspectedId || this.focus) && !this.world.battle?.fallen.has(origin.id)?origin:undefined;
    this.pins.hidden=!!battle?.active || !!field?.raid?.travelling || !!field?.raid?.beat;
    if (battle?.active) this.belt.hidden=true;
    else this.paintBelt(p);
    this.placePins();
    const urgent=!!lead && ('urgent' in lead?lead.urgent:lead.priority>=90);
    const status=!p?'Linking':p.account<0?'Watching':wallet.unlocked?'Command':'Locked';
    const meters=p?[String(p.ore),formatDecimal(p.alpha,6)+' g',empire.charge(p).toLocaleString('en-US')]:[];
    const heading=JSON.stringify([!!field,operation?.title,status,connected,lens,p?.fleet?.locationId,p?.name,p?.planetId,p?.account,p?.planet?.Planet.name,p?.target?.Planet.name,this.tab,meters,urgent,
      this.net.crew.some(s=>!!s.at || !!s.marker),this.net.nearby.length,this.focus,this.net.guild,!!this.changes.length,back?.id]);
    if (this.lastHead!==heading) {
      this.lastHead=heading;
      const meter=(i:string,value:string,label:string)=>h('div',{class:'hl-meter hl-'+i,title:label+' · '+value},
        glyph(i),h('b',null,value),h('small',null,label));
      const name=p?.name || this.id || 'Structs';
      keepFocus(this.head,()=>this.head.replaceChildren(
        h('header',{class:'hl-head'},
          tool('more','Bridge menu',()=>this.open('menu'),'voyage-menu',true),
          h('button',{class:'vy-name','data-k':'pilot',onclick:()=>this.open('pilots'),title:name+' · '+this.id},
            h('strong',null,name),h('span',{class:connected?'':'is-stale'},status+(p && !connected?' · Last known position':''))),
          h('div',{class:'hl-meters'},p && [meter('ore',meters[0],'Ore'),meter('alpha',meters[1],'Alpha'),meter('charge',meters[2],'Charge')]),
          h('div',{class:'hl-tools'},tool('book','Log',()=>this.open('log'),this.changes.length?'vy-new':''),
            tool(p && p.account>=0?'queue':'key',p && p.account>=0?'Orders':'Sign in',
              ()=>p && p.account>=0?this.open('orders'):this.vault(),'vy-deck'),
            tool('eye','Hide controls (H)',()=>this.hide(),'vy-eye',true))),
        h('nav',{'aria-label':'Bridge views'},(Object.keys(tabs) as Tab[]).map(t=>{
          const [title,symbol]=tabs[t];
          const dot=t==='now' && urgent || t==='guild' && this.net.crew.some(s=>!!s.at || !!s.marker) || t==='sector' && this.net.nearby.length;
          return h('button',{'data-k':'tab-'+t,'aria-pressed':String(!operation && t===this.tab),class:dot?'vy-dot':'',
            onclick:()=>this.choose(t)},glyph(symbol,17),title);
        })),
        operation?h('div',{class:'vy-location'},
          tool('back','Bridge',this.returnToBridge,'vy-up'),h('span',null,operation.title),
          p && h('span',{class:'vy-charge'},glyph('charge',15),meters[2])):
        h('div',{class:'vy-location'},h('span',null,glyph(lens==='fleet'?'ship':lens==='guild'?'flag':'planet',16),
          lens==='fleet'?p?.fleet?.status==='away'?'Fleet · '+(p.target?.Planet.name || p.fleet.locationId):'Home fleet':lens==='guild'?this.net.guild || 'Guild':
            lens==='sector'?'Linked orbits':p?.planet?.Planet.name || p?.planetId || 'Orbit'),
          back?tool('back',back.type?.defaultCosmeticName || 'Return',this.backToRig,'vy-up'):
            this.focus && tool('back','Overview',()=>this.choose(this.tab),'vy-up'),
          this.tab==='guild' && p && p.account>=0 && tool('team','Crew',()=>this.open('crew'),'vy-up'),
          p && tool('grid','Reports',()=>this.open('scenes'),'vy-list'))));
    }
    if (battle?.active) {
      const key=battle.active.id+battle.replaying;
      if (this.lastDock!==key) {
        this.lastDock=key;
        this.dock.replaceChildren(h('div',{class:'hl-text','aria-live':'polite'}),
          h('button',{class:'hl-tool','data-k':'skip-harbor',onclick:this.skip},glyph('back'),
            h('span',null,battle.replaying?'Back to live':'Resume controls')));
      }
      // Let the ships tell the result first. Keep the same button under
      // the player's pointer as the name and damage change on impact.
      const report=this.dock.firstElementChild as HTMLElement;
      const phase=String(battle.landed)+battle.queue.length;
      if (report.dataset.hit!==phase) {
        report.dataset.hit=phase;
        report.replaceChildren(tag(battle.label),h('h2',null,battle.title),h('p',null,battle.caption));
      }
      this.frame();
      return;
    }
    if (field && p && this.field) {
      const job=this.latestOrder && p.account>=0?txq.jobs.find(j=>j.id===this.latestOrder && j.playerId===p.playerId && j.account===p.account):undefined;
      const alert=!connected?'Last reading · Refresh':field.note ||
        (job && !(field.raid && (job.status==='success' || field.raid.beat)) && Date.now()-job.updatedAt<12000?orderLabel(p,job)+' · '+orderStatus(job):'');
      const signature=JSON.stringify([this.field.serial,this.request,field.hud.outerHTML,field.version,alert]);
      if (signature!==this.lastDock) {
        this.lastDock=signature;
        keepFocus(this.dock,()=>this.dock.replaceChildren(field.hud,...(alert?[h('button',{
          class:'hl-event','data-k':'notice',onclick:()=>!connected?this.refresh():this.open('orders')},
          glyph(connected?'news':'refresh',16),h('span',null,alert))]:[])));
      }
      this.frame();
      return;
    }
    if (operation && p) {
      const job=this.latestOrder && p.account>=0?txq.jobs.find(j=>j.id===this.latestOrder && j.playerId===p.playerId && j.account===p.account):undefined;
      const notify=!connected?'Last reading · Refresh':operation.note ||
        (job && Date.now()-job.updatedAt<20000?orderLabel(p,job)+' · '+orderStatus(job):
          urgent && this.station?.mode!=='battle'?'Now · '+lead?.title:'');
      const key=JSON.stringify([operation.title,operation.left.outerHTML,operation.right.outerHTML,notify,this.station?.version]);
      if (key!==this.lastDock) {
        this.lastDock=key;
        keepFocus(this.dock,()=>this.dock.replaceChildren(operation.left,operation.right,...(notify?[h('button',{
          class:'hl-event','data-k':'notice',onclick:()=>!connected?this.refresh():notify.startsWith('Now · ')?this.choose('now'):this.open('orders')},
          glyph(connected?'news':'refresh',16),h('span',null,notify))]:[])));
      }
      this.frame();
      return;
    }
    const visitor=b.id==='orbit'?this.net.nearby.find(s=>s.id==='orbit:'+p?.planetId+':'+p?.planet?.Planet.locationListStart):undefined;
    const actions=this.moves(p,b,visitor);
    const other='source' in b?b:undefined;
    const face=other?other.pfp:p?.pfp;
    if (this.updatedRig!==this.focus) this.updatedRig='';
    const chapter=this.updatedRig?'New shift · '+(p?.structs.get(this.focus)?.type?.defaultCosmeticName || 'Production'):'source' in b?b.source+(b.at?' · '+age(b.at):''):visitor?visitor.name+' · First in orbit':b.chapter;
    const actor=other?other.name:p?.name || '';
    const facts='source' in b?[[b.playerId?'Pilot':b.marker?'Sender':b.id.startsWith('call:')?'Callsign':'Guild',b.name],...(b.planetId?[['Planet',b.planetId]]:[]),...(lens==='guild' && this.net.memberCount?[['Roster',String(this.net.memberCount)]]:[])]:b.facts;
    const notice=p && !connected?'Last read '+age(p.readAt)+' · Refresh':
      urgent && this.tab!=='now' && lead?.id!==b.id?'Now · '+lead?.title:
      b.id==='orbit' && battle?.loss ? battle.loss :
      this.encounter && (visitor || b.id==='orbit:'+p?.planetId+':'+p?.planet?.Planet.locationListStart)?this.encounter:
      this.changes.length && b.id!=='arrival'?this.changes[0]:'';
    const dock=JSON.stringify([b,face,actor,chapter,facts,notice,actions,!!this.focus,this.tab,p?.account,connected]);
    if (dock!==this.lastDock) {
      this.lastDock=dock;
      keepFocus(this.dock,()=>this.dock.replaceChildren(
        h('div',{class:'hl-comms','aria-live':'polite'},
          h('div',{class:'hl-story'},p && h('button',{class:'hl-face','data-k':'face',title:actor,
            onclick:()=>this.open(other?'scenes':'pilots')},portrait(face,'hl-portrait',other?other.playerId || other.name:this.id),h('b',null,actor)),
            h('div',{class:'hl-text'},tag(chapter),h('h2',null,b.title),h('p',null,b.line))),
          h('div',{class:'hl-facts'},facts.map(([k,v])=>h('div',null,h('span',null,k),h('b',null,v))))),
        h('div',{class:'hl-choices','data-count':actions.length},
          actions.map((a,i)=>h('button',{class:'hl-choice','data-k':a.key,onclick:a.run},
            h('kbd',null,i+1),h('span',null,h('b',null,a.label),h('small',null,a.hint)),glyph('play',14)))),
        ...(notice?[h('button',{class:'hl-event','data-k':'notice',onclick:()=>{
          if (!connected) this.refresh();
          else if (urgent && this.tab!=='now' && lead?.id!==b.id) this.choose('now');
          else this.open('log');
        }},glyph(!connected?'refresh':urgent?'target':'news',16),h('span',null,notice))]:[])));
      audio.setIntensity(urgent ? .62 : .3);
    }
    this.frame();
  }
  private moves(p:PlayerState|undefined,b:Story,visitor?:VoyageSignal) {
    const moves:Move[]=[];
    const add=(key:string,label:string,hint:string,run:()=>void)=>moves.push({key,label,hint,run});
    const jump=(path:string,label:string,hint:string)=>{
      if (p && path==='/command/'+p.playerId && !this.focus && !p.fleet?.commandStruct) {
        label='Build flagship';hint='Restore fleet cover';
      } else if (path.startsWith('/command/1-')) {label='Unit systems';hint='Power, guards and positioning';}
      if (p && controls(p) && (path==='/command/mine' || path==='/command/refine')) {
        const type=path==='/command/mine'?14:15;
        if (![...p.structs.values()].some(s=>s.locationId===p.planetId && s.typeId===type && !s.destroyed)) {
          label=type===14?'Plan extractor':'Plan refinery';
          hint='Choose a site to preview';
        }
      }
      if (path.startsWith('/planet/') && p) {
        const local=path==='/planet/'+p.planetId || path==='/planet/'+p.fleet?.locationId;
        label=local?'Battle view':'Scout world';hint=local?'Check range and opposing fleets':'Inspect defenses and visitor slots';
      }
      if (path==='/economy/power' && p && controls(p)) {label='Manage power';hint='Review active machinery';path='/support';}
      if (path.startsWith('/combat/')) {label='Battle report';hint='Read the recorded exchange';}
      add(path,label,hint,()=>this.go(path));
    };
    if (!p) {
      if (b.id==='loading' && b.title!=='Approaching orbit') add('retry','Retry','Read this world again',()=>this.refresh());
      else add('watch','Watch a player','Browse public worlds',()=>this.open('pilots'));
    }
    if ('source' in b) {
      if (b.id.startsWith('help:')) add('open-request',b.label,b.source,()=>this.open('crew',b.id.slice(5)));
      else jump(b.path,b.label,b.source);
      if (b.playerId && b.playerId!==this.id && pilots.test(b.playerId)) jump('/live/'+b.playerId,'Follow '+b.name,'Watch this commander’s world');
      if (p && p.account>=0 && this.net.crew.includes(b)) jump('/comms','Contact guild','Open chat to coordinate');
      else add('reports','All reports','Trace the other contacts',()=>this.open('scenes'));
      return moves;
    }
    const unit=p && b.structId?p.structs.get(b.structId):undefined;
    const kind=rigKind(unit?.type);
    if (p && unit && kind && readyStep(p,kind,unit.id)) {
      add('step-'+unit.id,wallet.unlocked?(kind==='mine'?'Start mining':'Start refining'):'Unlock to start',unit.type!.defaultCosmeticName+' · ⚡ '+unit.type!.activateCharge,
        ()=>this.review((current,active)=>reviewStep(current,kind,unit.id,active)));
    }
    if (p && p.account>=0 && b.id==='departure' && p.fleet?.status==='onStation' && p.online)
      add('explore','Explore new world','Leave the current colony behind',()=>this.issueOrder({order:{kind:'explore'},
        label:'Explore new world'}));
    const recall=p && controls(p) && currentReading(p) && ['fleet','orbit'].includes(b.id) && !recallReason(p,txq.jobs);
    for (const c of b.choices) {
      if (visitor && c.path==='/planet/'+p?.planetId) {
        add('contact-'+visitor.id,'Inspect '+visitor.name,'Check the front fleet and its pilot',()=>this.choose('sector',visitor.id));
      } else if (b.id==='orbit' && c.path.startsWith('/command/1-') && p) {
        add('engage','Battle stations','Target the fleet in orbit',p.fleet?.locationId===p.planetId?this.engage:()=>this.start('battle',{planet:p.planetId}));
      } else if (recall && c.path==='/command/raid') {
        add('recall',wallet.unlocked?'Recall fleet':'Unlock for recall','Give up your place in this raid',
          ()=>this.review((current,active)=>recallFleet(current,active)));
      } else jump(c.path,c.label,c.hint);
    }
    if (p && p.account>=0 && kind && unit && !moves.some(m=>m.key==='/support')) {
      moves.splice(2,0,{key:'support',label:'Power & crew',hint:'Review loads or ask for help',run:()=>this.open('supply')});
    }
    if (p && controls(p) && kind==='refine' && this.beats.some(x=>x.id==='departure') && !visitor) {
      moves.splice(1,0,{key:'last-vein',label:'Review departure',hint:'See what stays behind',run:()=>this.choose('home','departure')});
    }
    if (p && !visitor && moves.length<3 && b.id==='orbit' && this.net.nearby.length)
      add('contacts','Identify visitors','Follow the orbit reports',()=>this.choose('sector'));
    const list=this.reports(this.tab);
    if (p && moves.length<3 && list.length>1 && !this.focus && list.includes(b)) {
      const next=list[(list.indexOf(b)+1)%list.length];
      if ('priority' in next) add('next-'+next.id,next.chapter,next.title,()=>this.choose(this.lens(next),next.id));
    }
    return moves.slice(0,3);
  }
  private async review(action:(current:PlayerState,active:()=>boolean)=>Promise<void>) {
    if (!wallet.unlocked) { this.vault(); return; }
    if (this.pending || !this.p || !controls(this.p)) return;
    const scope=this.scope, id=this.p.playerId;
    const active=()=>this.active && this.scope===scope && this.id===id;
    this.pending=true;
    try { await action(this.p,active); }
    finally { if (active()) { this.pending=false; this.read=this.dirty=true; this.next=0; } }
  }
  private refresh() {
    this.close();
    this.waited=Date.now();
    if (this.id) void empire.refresh(this.id);
    else if (!store.coreLoaded) void store.loadCore().catch(()=>{});
    this.read=this.dirty=true;
    toast('Requesting a new report…');
  }
  private vault() { this.close(); openVault(); }
  private open(panel:Drawer,eventId?:string) {
    if (!this.panel) this.restore=(document.activeElement as HTMLElement)?.dataset?.k || 'Bridge menu';
    this.stopWork?.(); this.stopWork=undefined;
    this.panel=panel;
    this.hud.inert=true;
    this.root.querySelector('.hl-curtain')?.remove();
    const aside=h('aside',{class:'hl-drawer',role:'dialog','aria-modal':'true','aria-label':drawers[panel],'data-pad-scroll':''},
      h('header',null,tool('back','Close',this.close,'',true),h('h2',null,drawers[panel])));
    const p=this.p, journal=this.journal;
    const route=(i:string,name:string,hint:string,path:string)=>row(i,name,hint,()=>this.go(path));
    if ((panel==='supply' || panel==='crew') && p && controls(p)) {
      this.saveRig();
      const rig=this.selectedRig(p)?.id || resumeShift(p,this.bookmark)?.unit.id;
      const fresh=()=>aside.isConnected && this.panel===panel && !!this.p && controls(this.p) &&
        this.p.playerId===p.playerId && this.p.planetId===p.planetId && this.p.address===p.address;
      const go=(path:string)=>{if (fresh()) this.go(path);};
      const job=panel==='crew'?import('./helionCrew').then(({showCrew})=>{
        if (fresh()) this.stopWork=showCrew(aside,p,{go,close:this.close,rig,eventId,chart:()=>this.choose('guild')});
      }):import('./helionSupply').then(({showSupply})=>{
        if (fresh()) this.stopWork=showSupply(aside,p,{go,rig,crew:()=>this.open('crew'),unit:id=>void this.enterField('planet',id)});
      });
      void job.catch(()=>{if (aside.isConnected) aside.append(h('p',null,'Unable to open the station. Reopen to retry.'));});
    } else if (panel==='chart' && p && this.station) this.station.chart(p,aside);
    else if (panel==='orders' && p) {
      void import('./helionWork').then(({showWork})=>{
        if (aside.isConnected && this.p?.playerId===p.playerId)
          this.stopWork=showWork(aside,p,()=>this.vault());
      }).catch(()=>{if (aside.isConnected) aside.append(h('p',null,'Unable to read orders. Reopen to retry.'));});
    } else if (panel==='menu') {
      aside.append(tag(p && p.account>=0?'In command · '+this.id:'Watching · '+(this.id || 'Public network')));
      if (p?.planet && ['active','0'].includes(p.planet.Planet.status))
        aside.append(row('planet','Watch harbor','Hide controls · Tap to return',()=>{
          this.choose('home','','',true);
          this.hide();
        },'watch-harbor'));
      if (p && p.account>=0) {
        const saved=resumeShift(p,this.bookmark);
        if (saved) aside.append(row('back','Return to '+saved.unit.type?.defaultCosmeticName,'Inspect the current shift',this.backToRig,'return-rig'));
        aside.append(route('base','Unit systems','Power, guards and positioning','/command/'+this.id),
          row('power','Power & support','Station share, active loads and energy market',()=>this.open('supply'),'power'),
          row('team','Guild command','Requests, coverage and membership',()=>this.open('crew'),'crew'),
          ...(p.account===0?[route('robot','Replicants','Review helpers and standing orders','/ops/replicants')]:[]),
          route('build','Fleet Depot','Build, patrol or sell an escort','/economy/depot'));
      }
      else if (wallet.active?.playerId) aside.append(route('base','Return to my bridge',wallet.active.playerId,'/live'));
      aside.append(row('key',wallet.state==='empty'?'Sign in or enlist':'Accounts','Choose the active commander',()=>this.vault()),
        row('eye','Watch a player','Follow a public world',()=>this.open('pilots')));
      if (p && journal) aside.append(row('target','Standing priority',priorities[journal.priority],()=>this.open('goal')),
        row('grid','All reports','Inspect ships, machines and calls',()=>this.open('scenes')),
        row('book','Ship log','Readings, events and orders',()=>this.open('log')));
      if (p) aside.append(tag('List controls'),
        ...(['build','defend','battle'] as const).map(mode=>row(mode==='defend'?'shield':mode,
          mode==='build'?'Blueprints':mode==='defend'?'Defense systems':'Weapon controls','Choose from a list',()=>this.start(mode),'list-'+mode)));
      aside.append(tag('Destinations'),
        route('explore','Galaxy','Inspect the wider map','/galaxy'),route('team','Guild Watch','Scout and coordinate','/watch'),
        route('chat','Comms','Open channels','/comms'),route('queue','Orders','Track work and orders','/ops/queue'),
        row('find','All screens','Find a place to go',()=>{this.close(); togglePalette(this.navigate);}),
        route('play','Helion · The Last Hour','Local story campaign','/helion'),tag('View'),
        row('refresh','Refresh',p?'Last report '+age(p.readAt):'Request a new report',()=>this.refresh()),
        row('target','Center view','Drag to orbit · Pinch or scroll to zoom · R',()=>{this.close();this.world.center();}),
        row('eye','Hide controls','Tap the scene to return · H',()=>this.hide()),
        row('gear','Settings','Sound, picture and opening screen',()=>{this.close();window.dispatchEvent(new Event('structs:settings'));}),
        route('terminal','Network health',network+' · '+live.state,'/ops/health'));
    } else if (panel==='goal' && journal) {
      aside.append(h('p',null,'Choose which report opens in Now. Emergencies still come first. This choice never issues an order.'));
      const hints={auto:'Follow the highest priority report.',colony:'Keep mining and refining steps moving.',fleet:'Check the flagship, escorts and raid queue.',guild:'Follow the latest calls and member activity.',
        power:'Check machine draw and expiring power.',replicants:'Manage the next action for each helper.'};
      for (const k of Object.keys(priorities) as Priority[]) if (k==='replicants'?p?.account===0:k!=='power'||p && p.account>=0) aside.append(row(journal.priority===k?'check':'target',priorities[k],hints[k],
        ()=>{journal.save(k); this.choose('now');},'goal-'+k));
    } else if (panel==='pilots') {
      if (wallet.active?.playerId) aside.append(route('base','My bridge',wallet.active.playerId,'/live'));
      else aside.append(row('key','Sign in or enlist','Command your own world',()=>this.vault()));
      const input=h('input',{class:'input',type:'search',placeholder:'Player name, 1-… or planet 2-…','aria-label':'Find a player'});
      const results=h('div');
      const show=()=>{
        const q=input.value.trim().toLowerCase();
        const list=[...store.players.values()].filter(x=>pilots.test(x.id) && (!q?!!x.planetId:
          [x.name,x.id,x.planetId].some(v=>v?.toLowerCase().includes(q)))).sort((a,b)=>
          Number(b.id===q || b.planetId===q)-Number(a.id===q || a.planetId===q)).slice(0,30);
        results.replaceChildren(...list.map(x=>route('planet',x.name || x.id,x.id+' · '+(x.planetId || 'No planet'),'/live/'+x.id)));
        if (pilots.test(q) && !list.some(x=>x.id===q)) results.prepend(route('eye','Watch '+q,'Request the public report','/live/'+q));
        if (!results.childElementCount) results.append(h('p',null,store.coreLoaded?'No matching pilots.':'Waiting for the public roster…'));
      };
      input.addEventListener('input',show);
      show();
      aside.append(tag('Public worlds'),input,results);
    } else if (panel==='scenes' && p) {
      for (const t of ['home','fleet','guild','sector'] as const) {
        const records=this.reports(t);
        aside.append(tag(t==='guild' && this.net.guild?this.net.guild:tabs[t][0]));
        for (const b of records) aside.append(row(tabs[t][1],b.title,'source' in b?b.name+' · '+b.source:b.chapter+' · '+b.line,
          ()=>this.choose(t,b.id),t+'-'+b.id));
        if (t==='home' || t==='fleet') {
          const location=t==='fleet'?p.fleetId:p.planetId;
          for (const s of p.structs.values()) if (s.locationId===location && !s.destroyed && !this.world.battle?.fallen.has(s.id))
            aside.append(row(t==='fleet'?'ship':'build',s.type?.defaultCosmeticName || s.id,
              [s.id,s.ambit,!s.built?'Building':s.online?'Online':'Offline',s.health+' HP'].join(' · '),()=>this.choose(t,'',s.id),s.id));
        }
        if (!records.length) aside.append(row('explore','Open '+tabs[t][0],'No current reports',()=>this.choose(t)));
      }
    } else if (panel==='log' && journal && p) {
      aside.append(tag(p.name+' · '+this.id),h('p',null,'Observations compare readings on this device. A change alone can’t tell us who caused it.'));
      const battle=this.world.battle, exchange=battle?.recent;
      if (battle) battle.loss='';
      const replay=(item=exchange)=>{
        this.choose('home','','',true);
        battle?.replay(item);
        this.paint();
      };
      if (exchange) aside.append(row('play','Replay over harbor','Last home exchange',
        ()=>replay(),'replay-harbor'));
      if (p.account>=0) aside.append(route('queue','Track orders','Check progress and failures','/ops/queue'));
      const losses:HTMLElement[]=[],contacts:HTMLElement[]=[];
      for (const s of this.watch?.receipts || []) {
        const clip=battle?.recording(s.id);
        const button=clip ? row('play',clip.headline,'Replay · '+(s.urgent?'':s.name+' · ')+s.line,()=>replay(clip),s.id) :
          route('battle',s.title+' · '+s.name,s.source+' · '+s.line,s.path);
        if (clip?.loss) {
          button.classList.add('vy-loss');
          losses.push(button);
        } else contacts.push(button);
      }
      if (losses.length) aside.append(tag('Confirmed losses'),...losses);
      if (contacts.length) aside.append(tag('Direct encounters'),...contacts);
      if (controls(p)) {
        const past=h('div',{class:'vy-past'});
        aside.append(past);
        void import('../game/helionMemory').then(({remembered,replayPath})=>{
          if (!past.isConnected || !this.p || !controls(this.p) || this.p.playerId!==p.playerId) return;
          const front=this.net.nearby.find(c=>c.id==='orbit:'+p.planetId+':'+p.planet?.Planet.locationListStart)?.playerId;
          const items=remembered(p.playerId).filter(c=>!this.watch?.receipts.some(s=>s.id===c.id))
            .sort((a,b)=>Number(b.playerId===front)-Number(a.playerId===front));
          if (!items.length) return;
          past.append(tag('Earlier encounters · saved here'));
          for (const c of items.slice(0,8)) {
            const path=replayPath(c);
            const when=new Date(c.at).toLocaleDateString();
            const label=(front===c.playerId?'In orbit now · ':'')+c.name+' · '+when;
            past.append(path?route('play',label,c.line+' Replay exchange',path):
              h('div',{class:'hl-row'},h('span',null,label,h('small',null,c.line))));
          }
        }).catch(()=>{ /* Keep the current reports available. */ });
      }
      if (losses.length || contacts.length) aside.append(tag('History'));
      const entries=journal.entries(p,store.feed,txq.jobs);
      if (!entries.length) aside.append(h('p',null,'Watching for changes around your planet.'));
      for (const e of entries) {
        const caption=[e.source,age(e.at)].filter(Boolean).join(' · ');
        if (e.path) aside.append(route('news',e.text,caption,e.path));
        else aside.append(h('div',{class:'hl-row'},h('span',null,e.text,h('small',null,caption))));
      }
      this.changes=[]; this.turn=undefined;
      this.dirty=true;
    }
    this.root.append(h('div',{class:'hl-curtain',onclick:(e:Event)=>{if(e.target===e.currentTarget)this.close();}},aside));
    aside.querySelector('button')?.focus({preventScroll:true});
  }
  private close=()=>{
    if (!this.panel) return;
    this.stopWork?.(); this.stopWork=undefined;
    this.panel=undefined;
    this.hud.inert=false;
    this.root.querySelector('.hl-curtain')?.remove();
    this.hud.querySelector<HTMLButtonElement>('[data-k="'+CSS.escape(this.restore)+'"]')?.focus({preventScroll:true});
  };
  private hide() { this.close(); this.highlight(''); this.hud.hidden=!this.hud.hidden; this.frame(); }
  private keys=(e:KeyboardEvent)=>{
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented || this.pending ||
        document.querySelector('.modal-back,.palette,.pal-back,.vault-back,.guide-back')) return;
    if (e.key==='Escape') {
      if (this.hud.hidden) this.hide();
      else if (this.panel) this.close();
      else if (this.world.battle?.active) this.skip();
      else if (this.field) {if (!this.field.back()) this.choose('now');}
      else if (this.station) this.returnToBridge();
      else if (this.focus) this.choose(this.tab);
      else this.open('menu');
    } else if (this.panel || (e.target as HTMLElement)?.matches('input,textarea,select,[contenteditable]')) return;
    else if (e.key.toLowerCase()==='h') this.hide();
    else if (e.key.toLowerCase()==='r') this.world.center();
    else if (this.hud.hidden) return;
    else if (e.key.toLowerCase()==='l') this.open('log');
    else if (e.key.toLowerCase()==='q') this.open('orders');
    else if (/^[123]$/.test(e.key)) this.dock.querySelectorAll<HTMLButtonElement>('.hl-choice')[Number(e.key)-1]?.click();
    else return;
    e.preventDefault();
  };
  private placePins() {
    const calls=this.root.dataset.lens==='guild'?this.net.crew.filter(s=>s.marker):[];
    const key=JSON.stringify([this.world.pins,calls.map(s=>[s.planetId,s.marker])]);
    if (key===this.lastPins) return;
    this.lastPins=key;
    this.highlight('');
    this.markers=this.world.pins.map(({id,label,value,kind,state,ambit})=>{
      if (kind==='planet') value=calls.find(c=>c.planetId===id)?.marker || value;
      const layer=AMBITS.find(a=>a===ambit), name=layer && AMBIT_NAME[layer];
      const title=label+' · '+value+(name && name!==label?' · '+name:'');
      const open=state==='open', move=open && value==='Move';
      return {id,el:h('button',{
        class:'hl-pin'+(kind==='visitor'?' is-red':''),'data-state':state,'data-kind':kind,'data-ambit':layer,
        'aria-label':title+(kind==='slot'?'':' · '+id),
        onpointerenter:()=>this.highlight(id),onpointerleave:()=>this.highlight(''),
        onfocus:()=>this.highlight(id),onblur:()=>this.highlight(''),'data-k':'pin-'+id,title,onclick:()=>this.pin(id)},
        open?glyph(move && layer || 'build',14):layer?null:h('i'),h('span',null,move?value:label),
        h('b',null,layer && !open && glyph(layer,12),move?name:layer && this.field && !open?
          name+(state==='preview'?'':' '+value):value))};
    });
    keepFocus(this.pins,()=>this.pins.replaceChildren(...this.markers.map(m=>m.el)));
  }
  private frame() {
    if (!this.active) return;
    this.top=this.hud.hidden?0:this.head.getBoundingClientRect().bottom;
    this.floor=this.hud.hidden?this.height:Math.min(this.bottom.getBoundingClientRect().top,
      this.dock.querySelector('.hl-event')?.getBoundingClientRect().top ?? this.height);
    this.world.frame(this.top,this.height-this.floor);
    document.body.style.setProperty('--bridge-top',this.top+'px');
  }
  resize(w:number,h:number) {
    // A rotation changes the coordinates beneath any held fingers.
    // A render-scale change leaves them intact.
    if (w!==this.width || h!==this.height) this.cancelGesture?.();
    this.width=w; this.height=h;
    this.world.resize(w,h); this.frame();
  }
  update(dt:number) {
    if (!this.active) return;
    this.station?.tick(); this.field?.tick(dt);
    if (Date.now()>=this.next && (this.dirty || Date.now()>this.next+4000)) this.paint();
    const beat=this.world.battle?.active;
    const landed=this.world.battle?.landed;
    this.world.update(dt,this.engine.reduceMotion);
    if (beat && !this.world.battle?.active) this.resume();
    else if (beat!==this.world.battle?.active || landed!==this.world.battle?.landed) this.paint();
    if (this.hud.hidden) return;
    const half=this.field?(this.width<600?44:57):this.width<=360?44:this.width<600?52:72;
    for (const {id,el} of this.markers) {
      const {x,y,visible}=this.world.project(id);
      el.hidden=!visible || y<this.top-36 || y>this.floor+36 || this.floor-this.top<46;
      if (el.hidden) continue;
      const px=Math.max(half,Math.min(this.width-half,x)), py=Math.max(this.top,Math.min(this.floor-43,y));
      el.style.transform='translate3d('+Math.round(px)+'px,'+Math.round(py)+'px,0) translateX(-50%)';
    }
  }
}
