import { tag } from './helionTools';
import type { HelionRaid, RaidWatch } from './helionRaid';
import type { HelionField, FieldHost } from './helionField';
import { defaultLayer, layerPads, type Yard } from '../game/fieldSlots';
import type { HelionOrders, Selection, Station } from './helionOrders';
import type { Review } from '../game/bridgeReadiness';
import { ordersFor } from '../game/landfall';
import { commander } from '../chain/commander';
import { live, type LiveTx } from '../chain/live';
import { displayName, pilotName, worldName, machineName, reportText, orderProblem, chartName } from '../game/helionNames';
import { occupiedSlots, store } from '../chain/store';
import { audio } from '../core/audio';
import { withStyles } from '../core/sceneAssets';
import { closeGuide } from '../ui/guide';
import { dismissConfirms, h, portrait, toast, ui } from '../core/dom';
import type { Engine, Screen } from '../core/engine';
import { AMBITS, AMBIT_NAME, rigKind } from '../data/catalogue';
import { rigChoice, shiftWatts } from '../game/rigChoice';
import { validId } from '../game/depotId';
import { BridgeLog, controls, currentReading, leadStory, orderLabel, orderStatus, readyStep, reviewStep } from '../game/bridge';
import { formatDecimal, powerReserve } from '../game/economy';
import { empire, type PlayerState, type OwnedStruct } from '../game/empire';
import { forgetShift, inAppShift, rememberShift, resumeShift, savedShift, type Shift } from '../game/helionShift';
import { rememberedRig } from '../game/rememberRig';
import { harborAlert } from '../game/helionLife';
import { formatPower } from '../core/util';
import { replicants } from '../game/replicants';
import { recallFleet, recallReason } from '../game/homeworld';
import { HomeBreach, landingSource, observeVoyage, voyage, voyagePosition, type VoyageBeat, type VoyageChange } from '../game/voyage';
import { cargoLine, watchVoyageNetwork, type VoyageNetwork, type VoyageSignal } from '../game/voyageNetwork';
import { VoyageWorld, type VoyageLens } from '../gfx/voyage';
import { icon } from '../ui/icons';
import { keepFocus, stops } from '../ui/keepFocus';
import { dismissAttackBanner } from '../ui/noticeBell';
import { openVault } from '../ui/vault';
import { txq } from '../wallet/queue';
import { pow } from '../pow/pow';
import { wallet } from '../wallet/wallet';
import '../styles/helion.css';
import '../styles/voyage.css';

const tabs = {
  now:['Now','target'], home:['Planet','planet'], fleet:['Fleet','ship'], guild:['Guild','flag'], sector:['Contacts','explore'],
};
type Tab = keyof typeof tabs;
const drawers={ history:'Encounters', orders:'Orders',chart:'Scout a world', menu:'Bridge menu', log:'Ship log', scenes:'All reports', pilots:'Watch a player', goal:'Standing priority',
  guilds:'Find a crew',world:'Homeworld',supply:'Power & support',crew:'Guild command',helpers:'Replicants',trade:'Trade' };
type Drawer = keyof typeof drawers;
type Story=VoyageBeat|VoyageSignal;
type Move={label:string;hint:string;run:()=>void;key:string};
const glyph=(i:string, size=19)=>h('span',{class:'hl-glyph',html:icon(i,size)});
const orderTitle=()=>txq.paused?'Orders paused · Review and resume':'Orders';
const orderIcon=()=>txq.paused?'pause':'queue';
const tool=(i:string,label:string,run:()=>void,cls='',short=false)=>h('button',{class:'hl-tool '+cls,
  'data-k':label,'aria-label':label,title:label==='Orders'?orderTitle():label,onclick:run},glyph(i),!short && h('span',null,label));
const link=(path:string,label:string,hint:string)=>({path,label,hint});
const pilots=/^1-[1-9]\d*$/;
const empty=():VoyageNetwork=>({guild:'',memberCount:0,crew:[],nearby:[]});
const age=(ms:number)=>{
  const s=Math.max(0,(Date.now()-ms)/1000);
  return s<60?'just now':s<3600?Math.floor(s/60)+'m ago':s<86400?Math.floor(s/3600)+'h ago':Math.floor(s/86400)+'d ago';
};
function featured() {
  let selected='', score=-1;
  for (const p of store.players.values()) {
    if (!pilots.test(p.id) || !p.planetId) continue;
    const f=store.fleets.get(p.fleetId);
    const points=(p.name?1:0)+(p.guildId?1:0)+(f?.commandStruct?2:0)+
      (f?occupiedSlots(f):0);
    if (points>score) { selected=p.id; score=points; }
  }
  return selected;
}
function station(p:PlayerState,s:OwnedStruct):VoyageBeat {
  const where=s.locationId===p.fleetId?'fleet':'home';
  const state=s.destroyed?'Destroyed':!s.built?'Under construction':s.online?'Online':'Offline';
  const guards=s.defenders.length;
  return {id:'unit-'+s.id,chapter:s.type?.type || 'Machine',title:machineName(s.id,p,'Machine'),
    line:(!s.built?'Check the build before relying on this machine.':!s.online?'Review available power and the cost of switching on.':
      guards?guards+' assigned to defend this machine. Inspect their range and health on deck.':'No defenders assigned. Check which machines can cover this position.'),
    facts:[['Layer',s.ambit],['Hull',String(s.health)],['Status',state]],structId:s.id,lens:where,priority:0,
    choices:[link('/command/'+p.playerId+'/'+s.id,'Inspect deck','Inspect '+machineName(s.id,p)),
      link('/planet/'+(where==='home'?p.planetId:p.fleet?.locationId),'Inspect orbit','See this position on the map')]};
}

export class VoyageScreen implements Screen {
  private world=new VoyageWorld((p,id)=>!!pow.readyAt(p,id));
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
  private deployment?:RaidWatch;
  private standby?:HelionRaid['stage'];
  private homeFront='';
  private followApproach=false;
  private hover='';
  private request=0;
  private latestOrder='';
  private stopWork?:()=>void;
  private arrival?:typeof import('./helionTrade').arrival;
  private belt=h('nav',{class:'vy-belt','aria-label':'Live operations'});
  private bottom=h('div',{class:'vy-bottom'});
  private pins=h('div',{class:'vy-pins'});
  private markers:{id:string;el:HTMLButtonElement;x?:number;y?:number;face:string;detail:Text}[]=[];
  private bounds=new ResizeObserver(()=>this.frame());
  private active=false;
  private off:(()=>void)[]=[];
  private watching='';
  private visit?:{pilot:string;caller:string;address:string;account:number;guild:string;world:string;call:string;seek?:(p:PlayerState)=>string|undefined};
  private explicit='';
  private guest='';
  private id='';
  private scope=0;
  private viewEpoch=0;
  private p?:PlayerState;
  private journal?:BridgeLog;
  private changes:string[]=[];
  private turn?:VoyageChange;
  private net=empty();
  private rigEvent?:string;
  private returning?:import('../game/helionReturn').ReturnWatch;
  private redrawLog?:()=>void;
  private returnChanged=()=>{this.dirty=true;this.redrawLog?.();};
  private watch?:ReturnType<typeof watchVoyageNetwork>;
  private beats:VoyageBeat[]=[];
  private readonly breach=new HomeBreach();
  private danger='';
  private tab:Tab='now';
  private selected='';
  private focus='';
  private panel?:Drawer;
  private panelValid?:()=>boolean;
  private trail:{panel:Drawer;arg?:string}[]=[];
  private panelArg?:string;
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
  private chart='';
  private lastHead='';
  private lastDock='';
  private lastPins='';
  private lastLead='';
  private get pending() {return this.dock.ariaBusy==='true';}
  private set pending(value:boolean) {this.dock.ariaBusy=value?'true':null;}
  private firing=false;
  private bookmark?:Shift;
  private queuedTab?:'home'|'fleet';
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
    const rig=this.selectedRig(p),saved=resumeShift(p,this.bookmark);
    // A temporary lead story must not replace the rig we're still locating.
    if (rig && (saved!==null || this.focus || this.field || this.station)) this.bookmark=rememberShift(p,rig,this.world.bearing());
    else if (external && saved===undefined) this.bookmark=rememberShift(p,undefined,this.world.bearing());
  };
  private backToRig=()=>{
    const p=this.p, mark=this.bookmark;
    if (!mark || !p || !controls(p) || !currentReading(p)) return;
    const saved=resumeShift(p,mark);
    if (saved===null) return;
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
    if (this.visit && this.explicit && this.visit.pilot!==this.explicit) this.visit=undefined;
    this.landing=this.explicit?(/^(?:5-[1-9]\d*|fleet)$/.test(params.unit)?params.unit:''):'resume';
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
    const sync=()=>{
      this.read=this.dirty=true;
      // Don't spend the ordinary refresh interval waiting on a first
      // reading, a change of command or a change at the head of orbit.
      const raw=empire.players.get(this.id);
      if (!this.p || !raw || !this.p.planet && raw.planet || !this.p.fleet && raw.fleet ||
          (raw.planet?.Planet.locationListStart || '')!==this.homeFront) this.next=0;
    };
    const immediate=()=>{this.next=0;sync();};
    const interrupt=()=>{
      this.disarm();
      this.field?.interrupt();
      this.station?.interrupt();
      this.firing=false;
    };
    const suspend=()=>{
      this.breach.clear();
      // No touch or unsubmitted order should cross a phone lock, tab
      // switch, blackout or disconnect, even if the read returns after resume.
      this.viewEpoch++;
      // A camera change can still be waiting for its scene assets.
      this.request++;
      this.cancelGesture?.();
      if (this.pending) {
        this.pending=this.firing=false;
        dismissConfirms();
      }
    };
    const visibility=()=>{
      if (document.hidden) {
        suspend();
        this.returning?.away();
        if (this.world.battle?.active) this.skip();
        // A short lock can leave the socket live. Retire Fire before
        // the next frame and require a fresh scan on both fronts.
        interrupt();
      } else this.cancelGesture?.();
      immediate();
    };
    const graphics=()=>{
      suspend();
      this.clearStandby();
      // An impact can arrive while WebGL is rebuilding. Resume on its
      // outcome, with fresh targets and no tap held across the blackout.
      this.world.battle?.stop();
      interrupt();
      immediate();
    };
    const draw=()=>{this.dirty=true;};
    this.off=[empire.onChange(sync),wallet.onChange(immediate),commander.onChange(draw),store.onCore(sync),
      live.onState(state=>{
        this.deployment?.reconnect(this.p);
        if (state!=='live') {
          suspend();
          this.returning?.away();
          interrupt();
        }
        immediate();
      }),live.onTx(this.raidEvent),live.onBlock(draw),txq.onChange(draw)];
    window.addEventListener('keydown',this.keys);
    window.addEventListener('storage',sync);
    const leave=()=>this.saveRig();
    window.addEventListener('pagehide',leave);
    this.off.push(()=>window.removeEventListener('pagehide',leave));
    this.off.push(()=>window.removeEventListener('storage',sync));
    document.addEventListener('visibilitychange',visibility);
    this.off.push(()=>document.removeEventListener('visibilitychange',visibility));
    for (const name of ['webglcontextlost','webglcontextrestored']) {
      this.engine.canvas.addEventListener(name,graphics);
      this.off.push(()=>this.engine.canvas.removeEventListener(name,graphics));
    }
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
  private reset(id:string, arriving=false) {
    this.breach.clear();
    closeGuide();
    this.scope++;
    this.rigEvent=undefined;
    this.arrival=undefined;
    this.returning?.away(); this.returning=undefined;
    if (id) void import('../game/helionReturn').then(({ReturnWatch})=>{
      if (this.active && this.id===id && !this.returning) {
        this.returning=new ReturnWatch();
        this.dirty=this.read=true;
      }
    }).catch(()=>{ /* The last watch is optional. */ });
    // A first public sighting can arrive mid-search or after a tap on
    // Planet or Fleet. Keep only navigation, never a gesture or an order.
    this.park(arriving && !this.panel); this.latestOrder='';
    if (this.pending) dismissConfirms();
    this.pending=false;
    if (!arriving || this.panel!=='pilots' && this.panel!=='log') this.close();
    this.watch?.close(); this.watch=undefined;
    if (this.watching) empire.unwatch(this.watching,true);
    this.watching='';
    this.id=id; this.net=empty(); this.p=undefined; this.endDeployment(); this.beats=[]; this.changes=[]; this.turn=undefined;
    this.updatedRig=this.reportUnit=this.encounter='';
    this.journal=id?new BridgeLog(id):undefined;
    if (!arriving) this.tab='now';
    this.chart=this.focus=this.selected=this.lastHead=this.lastDock=this.lastLead=this.lastPins='';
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
    if (this.visit && (wallet.active?.address!==this.visit.address || wallet.active.playerId!==this.visit.caller)) this.visit=undefined;
    const watch=!!id && !empire.commands(id);
    if (id!==this.id || !this.waited || watch!==!!this.watching) {
      this.reset(id,watch && !identity && !this.id);
      if (watch) { this.watching=id; empire.watch(id,true); }
      else if (id && empire.players.get(id)?.account===-1) void empire.refresh(id);
    }
    if (!this.read) return;
    this.read=false;
    const raw=empire.players.get(id);
    if (!raw || raw.playerId!==id) {
      if (this.p) {this.close(); this.park();}
      this.p=undefined; this.endDeployment(); this.beats=[]; this.watch?.close(); this.watch=undefined; this.net=empty(); return;
    }
    const owner=controls(raw);
    if (this.p && owner!==(this.p.account>=0)) {
      closeGuide();
      this.returning?.away();
      this.scope++; this.park(); this.latestOrder='';
      if (this.pending) dismissConfirms();
      this.pending=false;
      this.close();
      this.watch?.close(); this.watch=undefined;
      this.net=empty();
      this.lastDock='';
    }
    const newHome=this.panel==='menu' && (this.p?.planetId!==raw.planetId || this.p?.fleetId!==raw.fleetId);
    let redrawLog=!this.p;
    const p=this.p=owner?raw:{...raw,account:-1};
    this.homeFront=p.planet?.Planet.locationListStart || '';
    // An unavailable fleet read is not evidence of a return. Keep the
    // visit, but withdraw every lock until the fleet can be located.
    if (this.deployment) {
      if (!this.deployment.belongs(p) || p.fleet && !this.deployment.here(p)) this.endDeployment();
      else if (!p.fleet && this.field?.phase==='raid') this.field.interrupt();
      else if (currentReading(p) && this.deployment.recover(p) && this.field?.phase==='raid') this.field.relaunch();
    }
    if (newHome) this.open('menu');
    if (this.panelValid && !this.panelValid()) {
      dismissConfirms();
      this.close();
    }
    if (this.queuedTab && p.planet && p.fleet) {
      const tab=this.queuedTab;
      this.queuedTab=undefined;
      if (this.tab===tab && !this.panel && !this.field && !this.station && !this.pending) {
        if (tab==='fleet' && p.fleet.status==='away') void this.engage();
        else void this.enterField(tab==='home'?'planet':'fleet');
      }
    }
    if (this.landing==='fleet' && p.fleet && p.planet) {
      this.landing='';
      if (!this.panel && !this.station && !this.field && this.tab==='now') this.tab='fleet';
    } else if (this.landing && this.landing!=='fleet' && this.landing!=='bearing' && owner && currentReading(p)) {
      const resume=this.landing==='resume';
      const saved=resume?resumeShift(p,this.bookmark):undefined;
      const danger=resume && !inAppShift(this.bookmark) && harborAlert(p,live.now());
      const free=!danger && !this.field && !this.station && !this.panel && this.tab==='now';
      const s=resume?saved?.unit:p.structs.get(this.landing);
      const inFleet=!resume && s?.locationId===p.fleetId;
      if (free && s && !s.destroyed && (inFleet || s.locationId===p.planetId)) {
        this.tab=inFleet?'fleet':'home';this.focus=s.id;
        if (saved?.changed) this.updatedRig=s.id;
      }
      if (resume && saved===undefined) {this.bookmark=undefined;forgetShift();}
      if (saved!==null || !free) this.landing=resume && this.focus?'bearing':'';
    }
    // Only an in-app guild visit carries this bearing. It never travels
    // in the public URL and never steals focus from a later tap.
    const visit=this.visit;
    if (visit?.seek && this.explicit===visit.pilot && currentReading(p)) {
      const seek=visit.seek;
      visit.seek=undefined;
      const valid=(next?:PlayerState)=>this.visit===visit && next?.playerId===visit.pilot &&
        next.guildId===visit.guild && currentReading(next) && seek(next);
      const id=valid(p);
      if (id && !this.field && !this.station && !this.panel && this.tab==='now' && !this.focus)
        void this.enterField('planet',id,false,0,undefined,()=>valid(empire.players.get(visit.pilot))===id);
    }
    if (this.visit && !this.explicit && currentReading(p)) {
      const v=this.visit;
      this.visit=undefined;
      if (owner && v.caller===p.playerId && v.address===p.address && v.account===p.account &&
          v.guild===p.guildId && v.world===p.planetId && !this.field && !this.station && !this.panel)
        this.open(v.call.startsWith('helper-return:')?'helpers':'crew',v.call);
    }
    if (owner && currentReading(p) && this.returning) {
      const scope=this.scope;
      // The history request can outlive a reading. Follow only a refresh of
      // this pilot's original colony, fleet and signing account.
      const before=this.returning.report;
      this.returning.observe(p,()=>this.active && this.scope===scope && controls(this.pilot(p)!),this.returnChanged);
      redrawLog ||= before!==this.returning.report;
    }
    const news=observeVoyage(p,turn=>{this.turn=turn;});
    if (news.length) {
      this.journal?.note(p,news);
      this.changes=news;
      if (!document.hidden) audio.play('ping',.4);
    }
    if (redrawLog) this.redrawLog?.();
    if (!this.watch) this.watch=watchVoyageNetwork(p,v=>{
      this.net=v; this.dirty=true;
      // Move the chart and its scout destination together on the next draw.
      if (this.tab==='guild' || this.tab==='sector') this.next=0;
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
          this.encounter=visitor.name+' · '+old.title+' · '+new Date(old.at).toLocaleDateString();
          this.dirty=true;
        }
      }).catch(()=>{ /* Local history is optional. */ });
    },this.attack);
    else this.watch.update(p);
  }
  private raidEvent=(tx:LiveTx)=>{
    if (this.homeFront && this.p && this.p.account>=0 && currentReading(this.p)) this.returning?.witness(tx);
    const visit=this.deployment;
    if (!visit) return;
    const p=this.pilot();
    if (!p) return;
    const beats=visit.receive(p,tx);
    if (!beats) return;
    if (this.field?.phase==='raid') this.field.receive(p,tx,beats,this.engine.contextLost);
    else {
      visit.away(p,beats);
      if (visit.result && controls(p)) toast(visit.result,'player',5500);
      this.dirty=true;this.next=0;
    }
  };
  private attack=(p:PlayerState,tx:LiveTx)=>{
    if (!currentReading(p) || !p.planet || !['active','0'].includes(p.planet.Planet.status)) return;
    const scope=this.scope, request=this.request, epoch=this.viewEpoch;
    // Fetch the combat renderer only for a direct encounter. Neither a
    // roster change nor a queue notification contains firing evidence.
    void import('../gfx/harborBattle').then(({HarborBattle})=>{
      if (!this.active || this.scope!==scope || this.p?.planetId!==p.planetId) return;
      const battle=this.world.stage(HarborBattle);
      const here=this.field ? this.field.phase==='attack' && p.fleet?.locationId===p.planetId :
        this.station ? this.station.mode==='battle' && this.station.exchange.planet===p.planetId :
        (this.tab==='now' || this.tab==='home') && !this.focus;
      const age=Date.now()-tx.time;
      if (battle.receive(p,tx,here && !this.engine.contextLost && epoch===this.viewEpoch &&
          !document.hidden && !this.panel && !this.pending &&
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
  private clearStandby() {
    this.standby?.dispose();this.standby=undefined;
  }
  private endDeployment() {
    this.clearStandby();this.deployment=undefined;
  }
  private park(keepTab=false) {
    this.cancelGesture?.();
    if (!keepTab) this.queuedTab=undefined;
    this.firing=false;
    this.world.battle?.stop();
    this.request++;
    if (this.field?.phase==='raid' && this.deployment && !this.engine.contextLost)
      this.standby=this.field.close(true);
    else this.field?.close();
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
  private disarm() {
    // A second tap can reach the previous order between changing a weapon,
    // site or target and the next paint. Retire those controls immediately.
    for (const button of this.dock.querySelectorAll<HTMLButtonElement>(
      '[data-k^=commit-],[data-k^=review-],[data-k=order-step],[data-k=start-step],[data-k^=start-held-],[data-k^=finish-]')) {
      button.disabled=true;
      this.lastDock='';
    }
  }
  private host():FieldHost {
    return {
      // Frames only check age. Reads that choose a target or issue an order
      // still resolve the active account and current snapshot.
      fresh:()=>!!this.p && (this.field?.phase!=='raid' || !!this.p.fleet) && currentReading(this.p),
      reading:()=>this.pilot()!,
      home:id=>void this.enterField('planet',id),
      returning:()=>!!this.deployment?.result,
      breach:()=>this.danger,
      update:()=>{this.disarm();this.dirty=true;this.next=0;},
      lost:id=>!!this.world.battle?.fallen.has(id),
      volley:()=>{
        this.disarm();
        if (this.field?.phase!=='raid') this.field?.dropAim();
        // A volley can land between tapping Fire and the final scan.
        if (!this.firing) return;
        this.firing=false;
        this.request++;
        if (this.field?.phase!=='raid') toast('Orbit changed · Aim again','warn');
      },
      orders:()=>this.open('orders'),chart:()=>this.open('chart'),close:this.close,vault:()=>this.vault(),
      step:(kind,id,visitor)=>this.startStep(kind,id,visitor),
      recall:()=>this.review((p,active)=>recallFleet(p,active)),send:review=>this.issueOrder(review),
      inspect:s=>this.choose(s.locationType==='planet'?'home':'fleet','',s.id),
      support:()=>this.open('supply'),
      call:id=>{
        const find=()=>{
          const p=this.pilot();
          if (!p || !controls(p) || !currentReading(p)) return;
          const matching=this.net.rigCalls?.filter(c=>c.world===p.planetId && c.rig===id &&
            c.day===p.day?.day && c.until>live.now());
          return matching?.find(c=>c.id===this.rigEvent) || matching?.[0];
        };
        const call=find();
        if (call) return {status:call.status,open:()=>this.open('crew',find()?.id===call.id?call.id:undefined)};
      },
      escort:check=>this.open('trade','/economy/depot/escort',false,check),
      station:this.start,fight:this.engage,
      witnessed:hash=>{
        // An interrupted shot can still be waiting on a scan while the
        // impact is already visible. Leave unrelated and obscured alerts alone.
        if (!this.panel && !this.hud.hidden && this.p && !document.querySelector('.confirm-back, .modal-back'))
          dismissAttackBanner(this.p.playerId+':'+hash);
      },
    };
  }
  private enterField=async(yard:Yard,id='',attack=false,blueprint=0,
      idea?:{typeId:number;layer:'land'|'water';fresh:()=>boolean},valid?:()=>boolean)=>{
    if (!this.p?.planet || !this.p.fleet || this.pending) return;
    if (!idea) this.close();
    this.saveRig();
    const req=++this.request;
    try {
      const {HelionField}=await withStyles('tactics',()=>import('./helionField'));
      if (this.request!==req || !this.active || !this.p) return;
      if (valid && (!valid() || this.field || this.panel || this.station || this.tab!=='now')) return;
      const rig=attack && this.field?.phase==='unit'?this.p.structs.get(this.field.inspectedId):undefined;
      if (!idea) this.park();
      const field=new HelionField(this.host(),this.p,yard,id,attack,blueprint,rigKind(rig?.type)?rig?.id:undefined);
      if (idea) {
        const ready=await field.findCover(idea);
        if (!idea.fresh() || this.request!==req || this.pending) {field.close();return;}
        if (!ready) {field.close();toast('Check the rig and escort again.','warn');return;}
        this.close();this.park();
      }
      this.tab=yard==='planet'?'home':'fleet'; this.focus=this.selected='';
      this.field=field;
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
      const {HelionRaid,deployed,RaidWatch}=await withStyles('tactics',()=>import('./helionRaid'));
      if (req!==this.request || !this.active || !this.p || this.pending || this.panel ||
          document.hidden || this.engine.contextLost || session!==station?.exchange.planet ||
          !deployed(this.pilot()!,destination)) return;
      this.park();
      this.tab='fleet'; this.focus=this.selected='';
      if (origin) this.latestOrder='';
      if (origin || !this.deployment?.here(this.p)) this.clearStandby();
      if (!this.deployment?.here(this.p)) this.deployment=new RaidWatch(this.p);
      this.field=new HelionRaid(this.host(),this.p,id,this.engine.reduceMotion?'':origin,this.deployment,this.standby);
      this.standby=undefined;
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
      const {HelionOrders}=await withStyles('dock',()=>import('./helionOrders'));
      if (!this.active || this.request!==req || !this.p) return;
      this.park();
      this.station=new HelionOrders(this.host());
      this.station.open(this.p,mode,opt);
      audio.play('select',.5);
      this.paint();
    } catch { if (this.request===req) toast('Unable to open the station. Try again.','warn'); }
  };
  private startStep(kind:'mine'|'refine',id:string,visitor?:string,valid=()=>true) {
    return this.review(async(p,active)=>{
      const job=await reviewStep(p,kind,id,()=>active() && valid(),visitor);
      if (job && active()) {
        this.latestOrder=job.id;
        audio.play('confirm');
        return true;
      }
    });
  }
  private issueOrder(data:Review) {
    const station=this.station,field=this.field;
    const req=this.request;
    void this.review(async(p,valid)=>{
      this.firing=data.order.kind==='fire';
      const active=()=>valid() && req===this.request &&
        (data.order.kind!=='launch' || station?.exchange.planet===data.order.target.planetId);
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
        const reason=orderProblem(err,'Lost contact. Check your orders before trying again.');
        if (field) field.recheck(reason);
        else {toast(reason,'warn',4500);station?.recheck();}
        void empire.refresh(p.playerId);
      } finally { if (req===this.request) this.firing=false; }
    });
  }
  private paintBelt(p?:PlayerState) {
    this.belt.hidden=!p?.planetId || p.account<0 || !!this.field;
    if (!p || this.belt.hidden) return;
    const count=txq.active.filter(x=>pow.ownsOrder(p,x)).length;
    const mode=this.station?.mode;
    const landed=!!voyagePosition(p);
    const key=String(mode)+':'+count+':'+landed+':'+txq.paused;
    if (this.belt.dataset.state===key) return;
    this.belt.dataset.state=key;
    const button=(s:Station,label:string,i:string)=>h('button',{'data-k':'play-'+s,'aria-pressed':String(mode===s),
      disabled:s==='build' && !landed && mode!==s,
      onclick:()=>this.station?.mode===s?this.returnToBridge():this.action(s)},glyph(i),label);
    keepFocus(this.belt,()=>this.belt.replaceChildren(button('build','Build','build'),button('defend','Defend','shield'),
      button('raid','Raid','ship'),button('battle','Battle','battle'),
      h('button',{'data-k':'play-orders',class:'vy-count','aria-label':'Orders',title:orderTitle(),onclick:()=>this.open('orders')},
        glyph(orderIcon()),count>0 && h('b',null,count))));
  }
  // A block can replace the snapshot between two frames, even while
  // a drawer is loading. Follow it only within the same command scope.
  private pilot(p=this.p) {
    const now=empire.commander;
    return p && p.account>=0 && now && p.playerId===now.playerId && p.account===now.account &&
      p.address===now.address && p.guildId===now.guildId && p.planetId===now.planetId && p.fleetId===now.fleetId ? now : p;
  }
  private go=(path:string)=>{
    const p=this.pilot();
    if (p && p.account>=0 && !controls(p)) {
      this.read=true; this.close(); this.paint();
      toast('Commander updated. Review the new report.','warn');
      return;
    }
    if (p) {
      const [,route,id,arg,index]=path.split('/');
      if (route==='refresh') {this.refresh();return;}
      if (route==='pilots') {this.open('pilots');return;}
      if (route==='economy' && ['power','market','depot'].includes(id) && controls(p)) {
        this.open('trade',path);return;
      }
      if (route==='ops' && (id==='replicants' || id==='orders') && p.account===0 && controls(p)) {
        this.open('helpers',path);return;
      }
      if (route==='live' && id===p.playerId && arg==='fleet') {this.choose('fleet');return;}
      if (route==='live' && id===p.playerId && arg) {this.inspect(arg);return;}
      if (route==='player' && pilots.test(id)) {this.go('/live/'+id);return;}
      if (route==='ops' && (id==='queue' || id==='proofs')) {this.open('orders');return;}
      if (route==='combat') {void this.start('battle',{replay:id,event:arg==='event'?Number(index):undefined});return;}
      if (route==='planet') {
        if (id===p.fleet?.locationId) {this.close();void this.engage();return;}
        const local=id===p.planetId;
        void this.start(local?'battle':'raid',{planet:id});return;
      }
      if (route==='command') {
        if (id==='home') {this.choose('home');return;}
        if (id==='raid') {void this.action('raid');return;}
        if (id==='mine' || id==='refine') {
          const type=id==='mine'?14:15;
          const unit=[...p.structs.values()].find(s=>s.typeId===type && s.locationId===p.planetId && !s.destroyed);
          if (unit) this.inspect(unit.id);
          else void this.enterField('planet','',false,type);
          return;
        }
        if (id && pilots.test(id) && id!==this.id) {this.saveRig(true);this.navigate('/live/'+id);}
        else if (!p.planetId) {
          if (path==='/command' && controls(p)) this.issueOrder({order:{kind:'explore'},label:'Claim home'});
          else this.open('pilots');
        }
        else if (!arg && !p.structs.has(this.focus) && !p.fleet?.commandStruct) void this.enterField('fleet');
        else this.inspect(arg || (p.structs.has(this.focus)?this.focus:p.fleet?.commandStruct));
        return;
      }
      if (path==='/support' && controls(p)) {this.open('supply');return;}
      if ((path==='/guild/all' || path==='/guild' && !p.guildId) && controls(p)) {this.open('guilds');return;}
      if (path==='/crew' && controls(p)) {this.open('crew');return;}
    }
    this.saveRig(true);
    this.navigate(path);
  };
  private inspect=(id?:string)=>{
    const p=this.p, s=id && p?.structs.get(id);
    if (!p || !s || s.destroyed || ![p.fleetId,p.planetId].includes(s.locationId)) {
      toast('That position has changed. Pick a machine on the field.','warn');return;
    }
    void this.enterField(s.locationId===p.fleetId?'fleet':'planet',s.id);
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
    if (!overview && (tab==='fleet' || tab==='home') && !selected && !focus) this.queuedTab=tab;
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
        facts:[['Home',p.planetId?worldName(p.planetId,p):'—'],['Fleet',p.fleet?.locationId?worldName(p.fleet.locationId,p):'—']],lens:'chart',priority:0,
        choices:guild?[link(this.net.guild?'/watch':'/guild',this.net.guild?'Guild Watch':'Browse guilds','Find players and activity')]:
          [link(p.planetId?'/planet/'+p.planetId:'/galaxy','Explore orbit','Inspect the local system')]};
    }
    return this.beats[0];
  }
  private pin(id:string) {
    if (this.world.battle?.active) return;
    const pin=this.world.pins.find(x=>x.id===id), p=this.p;
    if (this.pending) return;
    if (!p) {
      if (pin?.kind==='planet' && this.watching && store.playerPlanet(this.id)===id) this.choose('home');
      return;
    }
    if (this.field) {this.field.pick(id);this.paint();return;}
    if (!pin) return;
    if (pin.kind==='signal') {this.refresh();return;}
    if (pin.kind==='slot') {void this.enterField('planet',id);return;}
    if (this.station) {this.station.pin(id,p);this.paint();return;}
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
    let pointer:{x:number;y:number;id:number;hit?:string;drag:boolean;valid:()=>boolean}|undefined;
    const cancel=()=>{pointer=undefined;this.world.holding=false;this.highlight('');};
    let span=0;
    this.cancelGesture=()=>{span=0;cancel();};
    const frozen=()=>this.engine.contextLost || document.hidden;
    const pinch=(e:TouchEvent)=>{
      const fingers=e.targetTouches;
      if (fingers.length!==2 || frozen() || this.panel || this.pending || !span && e.type!=='touchstart') {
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
        if (e.button!==0 || !e.isPrimary || frozen() || this.panel || this.pending) return;
        this.world.holding=true;
        this.highlight('');
        // A shot can arrive or finish between press and release. Never
        // interpret a tap against controls that appeared under the finger.
        const beat=this.world.battle?.active, serial=(this.field ?? this.station)?.serial, request=this.request, hidden=this.hud.hidden;
        // Keep the hull or pad the pilot touched. The camera, patrols and
        // waves keep moving until release, even with a steady finger.
        const hit=!beat && !hidden?this.world.pick(e.clientX,e.clientY):undefined;
        pointer={x:e.clientX,y:e.clientY,id:e.pointerId,hit,drag:false,valid:()=>
          !this.panel && !this.pending && hidden===this.hud.hidden &&
          request===this.request && serial===(this.field ?? this.station)?.serial && beat===this.world.battle?.active};
        layer.setPointerCapture(e.pointerId);
      },
      onpointermove:(e:PointerEvent)=>{
        if (frozen()) return;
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
        const tap=!pointer.drag && pointer.valid(), id=pointer.hit; pointer=undefined;
        if (!tap) return;
        if (this.hud.hidden) { this.hide(); return; }
        if (this.world.battle?.active) { this.skip();return; }
        if (id) this.pin(id);
        else if (this.field && !this.pending) this.field.back();
        else if (this.focus && !this.station) this.choose(this.tab);
      },
      onpointerleave:()=>this.highlight(''),
      onpointercancel:cancel,
      onlostpointercapture:cancel,
      ondblclick:()=>{if (!frozen()) this.world.center();},
      onwheel:(e:WheelEvent)=>{if(!e.ctrlKey && !frozen() && !this.panel && !this.pending) this.world.dolly(e.deltaY);},
    });
    return layer;
  }
  private paint() {
    if (!this.active) return;
    this.sync();
    this.dirty=false; this.next=Date.now()+350;
    const p=this.p, battle=this.world.battle, view=p && battle?.reports(p) || p;
    let b:Story, lead:Story|undefined;
    let lens:VoyageLens='home', preview='', approach='';
    this.danger=this.breach.time(!document.hidden && p && controls(p) && currentReading(p)?p:undefined,live.height,()=>{this.dirty=true;});
    if (view) {
      this.beats=voyage(view,txq.jobs,live.now(),this.changes,this.turn,landingSource(view),live.height,this.danger);
      const goal=this.journal!.priority;
      if (p && controls(p) && currentReading(p) && p.planet && !['sync','landing'].includes(this.beats[0].id)) {
        if (goal==='power' && !this.beats.some(x=>x.id==='power')) {
          const left=p.capacity+p.connectionCapacity-p.load-p.structsLoad;
          const rig=this.beats.find(b=>b.structId && ['mine','rig'].includes(b.id) && !p.structs.get(b.structId)?.online);
          this.beats.push({id:'power',chapter:'Power',title:powerReserve(left),priority:1,lens:'home',supportId:rig?.structId,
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
      const waiting=Date.now()-this.waited, lost=waiting>9000 || live.state==='down';
      const home=this.watching && !this.panel && store.playerPlanet(this.id);
      if (validId(home,'2-') && store.homeOf.get(home)===this.id) {
        // A quick report skips the cost of baking a globe for a single
        // frame. Until it arrives the chart can only promise a last home.
        if (waiting<300) this.dirty=true;
        else if (!this.world.approachReady(home)) {approach=home;this.dirty=true;this.next=0;}
        else preview=home;
      }
      b={id:'loading',priority:0,chapter:preview?'Last known home':'Helion',lens:'home',
        title:lost?'Waiting for a signal':'Approaching orbit',
        line:lost?'No current report. Scan again or choose another pilot.':
          this.queuedTab==='home'?'Waiting for a surface report…':
          this.id?'Locating '+pilotName(this.id,'the pilot')+'’s fleet…':
          this.queuedTab?'Looking for a fleet…':'Pick a pilot to follow or wait for a signal.',
        facts:[],choices:lost?[link('/helion','Play the story','Local campaign')]:
          [link('/lobby','Choose a commander','Join or sign in')]};
    }
    if (battle?.active) lens='home';
    const data=this.root.dataset,mode=p && p.account>=0?'command':'watch';
    if (data.tab!==this.tab) data.tab=this.tab;
    if (data.report!==b.id) data.report=b.id;
    if (data.lens!==lens) data.lens=lens;
    if (data.mode!==mode) data.mode=mode;
    const signals=lens==='guild'?this.net.crew:this.net.nearby;
    const worlds=[...new Set([('source' in b?b.planetId:''),...signals.map(s=>s.planetId),
      lens==='sector'?p?.fleet?.locationId:''].filter((x):x is string=>!!x))].slice(0,4);
    const chart=lens==='guild' || lens==='sector'?worlds.join(','):'';
    if (chart && chart!==this.chart && p) {
      const scope=this.scope;
      void import('../game/helionCharts').then(({labelChart})=>labelChart(worlds,p,()=>{
        if (this.scope===scope && this.active) {this.read=this.dirty=true;}
      })).catch(()=>{ /* A pilot's name still identifies their world. */ });
    }
    this.chart=chart;
    if (p && this.field?.phase==='raid' && !this.deployment) {
      const result=this.field.result;
      this.park();this.tab='now';
      toast(result || 'Fleet position changed. Check the latest report.',result?'player':'warn',5500);
      this.paint();return;
    }
    if (p && !this.pending && !this.panel) this.station?.follow(p);
    const operation=view && this.station?.frame(view);
    // Pending home casualties are a visual projection. Use the actual
    // commander for away orders, and host.lost for the home alarm.
    const field=view && this.field?.frame(this.field.phase==='raid'?p!:view);
    if (preview) this.world.show(null,'sector','',[preview]);
    else if (battle?.active && p) {
      this.world.show(p,'home');
    } else if (field && this.field) {
      if (data.field!==this.field.phase) data.field=this.field.phase;
      if (field.shot) this.world.tactics(field.shot);
      else this.world.field(field.view,field.raid);
    } else if (operation && this.station) {
      if (data.operation!==this.station.mode) data.operation=this.station.mode;
      this.world.tactics(operation.scene);
    } else {
      const open=p && p.account>=0 && lens==='home' && p.planet && !this.focus && !p.planet.Planet.locationListStart && b.id!=='orbit'?
        layerPads(p,'planet',defaultLayer(p,'planet',txq.jobs),txq.jobs).filter(x=>x.types.length).slice(0,3):[];
      this.world.show(p || null,lens,this.focus,worlds,open.map(pad=>({id:pad.id,ambit:pad.ambit,label:'Open pad',value:'Build',state:'open'})));
    }
    const connected=p && currentReading(p);
    this.world.observe(p,!!connected,approach);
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
    const charge=p?empire.charge(p):0;
    const meters=p?[String(p.ore),formatDecimal(p.alpha,6)+' g',charge.toLocaleString('en-US')]:[];
    const orbit=this.field?.phase==='raid'?this.field:undefined;
    const alarm=orbit?.beacon;
    const visit=this.deployment;
    const rejoin=visit && !orbit && !visit.result && !battle?.active && p?.fleet && connected && controls(p) && this.tab==='home' &&
      (visit.news || worldName(visit.planet,p));
    const unread=p && controls(p) && this.returning?.unread && this.returning.report;
    const recent=p && controls(p) && this.returning?.sighting;
    const sighting=connected && recent && recent.unread && Date.now()-recent.since<60_000 && recent.lines[0];
    const news=!!(unread || recent && recent.unread || this.changes.length);
    const heading=JSON.stringify([alarm,rejoin,this.request,this.visit?.pilot,wallet.active?.playerId,!!field,operation?.title,status,connected,lens,p?.fleet?.locationId,p?.name,p?.planetId,p?.account,p?.planet?.Planet.name,p?.target?.Planet.name,this.tab,meters,urgent,
      this.net.crew.some(s=>!!s.at || !!s.marker),this.net.nearby.length,this.focus,this.net.guild,news,back?.id,txq.paused]);
    if (this.lastHead!==heading) {
      this.lastHead=heading;
      const meter=(i:string,value:string,label:string,amount:number|bigint)=>{
        // Keep exact balances for accessible names and large displays.
        // Truncate at three significant digits so a short reading never
        // promises the next unit. Alpha starts in millionths of a gram.
        const raw=String(amount), digits=raw.length-1, scale=Math.floor(digits/3);
        const short=value.length>5 && /^\d{1,21}$/.test(raw) && formatDecimal(BigInt(raw),scale*3,{maxFrac:2-digits%3})+
          (i==='alpha'?['μg','mg','g','kg','t','kt','Mt'][scale]:' kMBTPE'[scale]);
        return h('div',{class:'hl-meter hl-'+i,title:label+' · '+value,role:'group','aria-label':label+' '+value},
          glyph(i),h('b',null,value),short && h('b',null,short),h('small',null,label));
      };
      const name=displayName(p?.name,pilotName(this.id,'Commander'));
      const away=wallet.active?.playerId && wallet.active.playerId!==this.id;
      keepFocus(this.head,()=>this.head.replaceChildren(
        h('header',{class:'hl-head'},
          tool('more','Bridge menu',()=>this.open('menu'),'voyage-menu',true),
          h('button',{class:'vy-name','data-k':'pilot',onclick:()=>this.open('pilots'),title:name},
            h('strong',null,name),h('span',{class:connected?'':'is-stale'},p && !connected?'Signal lost':status)),
          h('div',{class:'hl-meters'},p && [meter('ore',meters[0],'Ore',p.ore),meter('alpha',meters[1],'Alpha',p.alpha),meter('charge',meters[2],'Charge',charge)]),
          h('div',{class:'hl-tools'},tool('book','Log',()=>this.open('log'),news?'vy-new':''),
            !away && tool(p && p.account>=0?orderIcon():'key',p && p.account>=0?'Orders':'Sign in',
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
        h('div',{class:'vy-location'},alarm && orbit?
          h('button',{'data-k':'home-alarm',class:'hl-tool hr-alarm',onclick:()=>{
            if (!this.pending && this.field===orbit) orbit.compareHome();
          }},glyph('shield',16),h('span',null,alarm)):
          rejoin && visit?
          h('button',{'data-k':'rejoin-raid',class:'hl-tool hr-alarm'+(visit.news?'':' hr-return'),onclick:()=>{
            const now=this.pilot();
            if (!this.pending && !this.panel && visit===this.deployment && !visit.result && now &&
                controls(now) && currentReading(now) && visit.here(now)) this.choose('fleet');
          }},glyph('ship',16),h('span',null,'Rejoin raid · '+rejoin)):
          h('span',null,glyph(lens==='fleet'?'ship':lens==='guild'?'flag':'planet',16),
          lens==='fleet'?p?.fleet?.status==='away'?'Fleet · '+worldName(p.fleet.locationId,p):'Home fleet':lens==='guild'?this.net.guild || 'Guild':
            lens==='sector'?'Linked orbits':p?.planetId?lens==='home' && !field && !battle?.active && controls(p) &&
              p.planet?.Planet.owner===p.playerId && ['active','0'].includes(p.planet.Planet.status)?
              h('button',{'data-k':'world-name',class:'hl-tool',title:'Name your world',onclick:()=>this.open('world')},
                displayName(p.planet.Planet.name,'Name your world')):worldName(p.planetId,p):'Orbit'),
          away && tool('back',this.visit?(this.visit.call.startsWith('helper-return:')?'Return to helpers':
            this.visit.call.startsWith('member-return:')?'Return to request':'Return to call'):'My bridge',()=>this.go('/live'),'vy-up'),
          back && !alarm?tool('back',back.type?.defaultCosmeticName || 'Return',this.backToRig,'vy-up'):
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
      // A short breach can finish during the last exchange. Give the
      // defender the warning on impact, never in a recorded replay.
      const danger=battle.landed && !battle.replaying && this.danger;
      const phase=String(battle.landed)+battle.queue.length+!!danger;
      if (report.dataset.hit!==phase) {
        report.dataset.hit=phase;
        report.replaceChildren(tag(battle.label),h('h2',null,battle.title),h('p',null,battle.caption,
          danger && h('strong',{'aria-live':'off'})));
      }
      const warning=danger && report.querySelector('strong');
      if (warning && warning.textContent!==' · '+danger) warning.textContent=' · '+danger;
      this.frame();
      return;
    }
    const stolen=connected && p && controls(p)?this.net.nearby.find(s=>s.urgent && s.id.startsWith('theft:')):undefined;
    if (field && p && this.field) {
      const job=this.latestOrder && p.account>=0?txq.jobs.find(j=>j.id===this.latestOrder && j.playerId===p.playerId && j.account===p.account):undefined;
      const order=job?.review?.kind==='operation' && job.review.order.kind;
      // The pad, machine and impact carry their own results. A "Started"
      // banner can easily outlast a build or the first credit.
      const step=job && (job.review?.kind==='mine' || job.review?.kind==='refine') && job.review;
      const alert=!connected?'Last reading · Refresh':field.note ||
        (job && !field.raid?.beat && (!step || step.id===this.field.inspectedId) &&
          !((step || field.raid || field.recovery || order==='fire' || order==='build') && job.status==='success') && Date.now()-job.updatedAt<12000?orderLabel(p,job)+' · '+orderStatus(job):'');
      const loss=!alert && !field.raid?.travelling && !field.raid?.beat?stolen:undefined;
      const hit=!alert && !loss && this.field.phase==='attack' && sighting;
      const signature=JSON.stringify([this.field.serial,this.request,field.hud.outerHTML,field.version,alert,loss?.id,hit]);
      if (signature!==this.lastDock) {
        this.lastDock=signature;
        // Keep the cursor on the simulated approach. Returning from the
        // drill must never leave a build order under the confirm button.
        const approach='[data-k^=drill-][aria-pressed=true]';
        const active=document.activeElement;
        const following=active===document.body || this.dock.contains(active);
        const wasDrill=this.dock.querySelector(approach);
        keepFocus(this.dock,()=>this.dock.replaceChildren(field.hud,...(alert || loss || hit?[h('button',{
          class:'hl-event','data-k':loss?'hold-loss':'notice',
          onclick:()=>loss?this.open('history',loss.playerId):!connected?this.refresh():this.open(hit?'log':'orders')},
          glyph(loss?'ore':connected?'news':'refresh',16),h('span',null,loss?cargoLine(loss):hit || alert),(loss || hit) && glyph('play',12))]:[])));
        const steered=this.followApproach;
        this.followApproach=false;
        if (following && (steered || !wasDrill || active===wasDrill || !field.hud.querySelector(approach))) {
          const button=field.hud.querySelector<HTMLElement>(approach) ||
            (wasDrill && field.hud.querySelector<HTMLElement>('[data-k=cover-drill]'));
          button?.focus({preventScroll:true});
        }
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
    const actions=this.moves(p,b,visitor,urgent);
    const delivery=!urgent && !visitor && !this.focus && !this.selected && this.tab==='now' && p &&
      !p.planet?.Planet.locationListStart && currentReading(p) && controls(p) && this.arrival?.(p);
    if (delivery) {
      actions.unshift({key:'inspect-delivery',label:delivery.label,hint:delivery.hint,run:()=>{
        const pilot=this.pilot();
        if (!pilot || !controls(pilot) || this.arrival?.(pilot)?.id!==delivery.id) return;
        delivery.dismiss(); this.inspect(delivery.id);
      }});
      actions.splice(3);
    }
    const other='source' in b?b:undefined;
    const subject=other || visitor;
    const face=subject?subject.pfp:p?.pfp;
    if (this.updatedRig!==this.focus) this.updatedRig='';
    const chapter=this.updatedRig?'New shift · '+(p?.structs.get(this.focus)?.type?.defaultCosmeticName || 'Production'):'source' in b?b.source+(b.at?' · '+age(b.at):''):visitor?visitor.name+' · First in orbit':b.chapter;
    const actor=subject?subject.name:displayName(p?.name,pilotName(this.id,'Commander'));
    const haul=other?.cargo && p && controls(p)?other.cargo:undefined;
    const line=haul?cargoLine(other!):b.line;
    const facts=haul?[[haul.loss?'Raider':'Defender',actor],
      ['This raid',haul.amount==='0'?'No transfer':(haul.loss?'−':'+')+haul.amount+' ore']]:
      'source' in b?[[b.playerId?'Pilot':b.marker?'Sender':b.id.startsWith('call:')?'Callsign':'Guild',b.name],...(b.planetId?[['Planet',worldName(b.planetId,p,b.id.startsWith('station:')?b.playerId:undefined)]]:[]),...(lens==='guild' && this.net.memberCount?[['Roster',String(this.net.memberCount)]]:[])]:b.facts;
    const watch=this.tab==='now' && unread;
    const loss=this.tab==='now' && (b.id==='fleet' || b.id==='orbit' && !battle?.loss)?stolen:undefined;
    const prior=!watch && !loss && !(this.tab==='now' && sighting) && !battle?.loss && this.encounter?
      visitor || (b.id==='orbit:'+p?.planetId+':'+p?.planet?.Planet.locationListStart?other:undefined):undefined;
    const notice=p && !connected?'Last read '+age(p.readAt)+' · Refresh':
      urgent && this.tab!=='now' && lead?.id!==b.id?'Now · '+lead?.title:
      b.id==='orbit' && battle?.loss ? battle.loss :
      loss?cargoLine(loss):
      this.tab==='now' && sighting?sighting:
      watch?'While away · '+(watch.receipts[0]?.line || watch.lines[0]):
      prior?reportText(this.encounter,p!):
      b.id==='orbit' && this.changes[0]==='A fleet entered orbit'?'':this.changes.length && b.id!=='arrival'?this.changes[0]:'';
    const backup=!notice && !urgent && !visitor && !this.focus && this.tab==='now' && p && controls(p) &&
      wallet.deviceSealed && !wallet.backedUp;
    const dock=JSON.stringify([b,face,actor,chapter,facts,notice,loss?.id,prior?.playerId,backup,actions,!!this.focus,this.tab,p?.account,connected]);
    if (dock!==this.lastDock) {
      this.lastDock=dock;
      keepFocus(this.dock,()=>this.dock.replaceChildren(
        h('div',{class:'hl-comms','aria-live':'polite'},
          h('div',{class:'hl-story'},p && h('button',{class:'hl-face','data-k':'face',title:actor,
            onclick:()=>visitor?this.choose('sector',visitor.id):this.open(other?'scenes':'pilots')},portrait(face,'hl-portrait',subject?subject.playerId || subject.name:this.id),h('b',null,actor)),
            h('div',{class:'hl-text'},tag(chapter),h('h2',null,b.title),h('p',null,line))),
          h('div',{class:'hl-facts'},facts.map(([k,v])=>h('div',null,h('span',null,k),h('b',null,v))))),
        h('div',{class:'hl-choices','data-count':actions.length},
          actions.map((a,i)=>h('button',{class:'hl-choice','data-k':a.key,onclick:a.run},
            h('kbd',null,i+1),h('span',null,h('b',null,a.label),h('small',null,a.hint)),glyph('play',14)))),
        ...(notice?[h('button',{class:'hl-event','data-k':'notice',onclick:()=>{
          if (!connected) this.refresh();
          else if (urgent && this.tab!=='now' && lead?.id!==b.id) this.choose('now');
          else if (loss) this.open('history',loss.playerId);
          else if (prior) this.open('history',prior.playerId);
          else this.open('log');
        }},glyph(!connected?'refresh':loss?'ore':urgent?'target':'news',16),h('span',null,notice))]:
          backup?[h('button',{class:'hl-event','data-k':'save-commander',onclick:()=>this.vault()},
            glyph('key',16),h('span',null,'Save your recovery phrase'))]:[])));
      audio.setIntensity(urgent ? .62 : .3);
    }
    this.frame();
  }
  private moves(p:PlayerState|undefined,b:Story,visitor?:VoyageSignal,urgent=false) {
    const moves:Move[]=[];
    const add=(key:string,label:string,hint:string,run:()=>void)=>moves.push({key,label,hint,run});
    const jump=(path:string,label:string,hint:string)=>{
      if (p && p.account>=0 && path==='/command/'+p.playerId && !p.structs.has(this.focus) && !p.fleet?.commandStruct) {
        label='Build flagship';hint='Restore fleet cover';
      } else if (p && path.startsWith('/command/1-')) {
        const unit=path.split('/')[3] || (p.structs.has(this.focus)?this.focus:p.fleet?.commandStruct);
        label=unit?'Inspect '+machineName(unit,p,'unit'):'Inspect fleet';hint='Power, guards and positioning';
      }
      if (p && controls(p) && (path==='/command/mine' || path==='/command/refine')) {
        const type=path==='/command/mine'?14:15;
        if (![...p.structs.values()].some(s=>s.locationId===p.planetId && s.typeId===type && !s.destroyed)) {
          label=type===14?'Plan extractor':'Plan refinery';
          hint='Choose a site to preview';
        }
      }
      if (path.startsWith('/planet/') && p) {
        const local=path==='/planet/'+p.planetId || path==='/planet/'+p.fleet?.locationId;
        label=local?'Battle view':'Scout world';hint=local?'Check range and opposing fleets':'Inspect defenses and visiting fleets';
      }
      if (path==='/economy/power' && p && controls(p)) {label='Manage power';hint='Review active machinery';path='/support';}
      if (path.startsWith('/combat/')) {label='Battle report';hint='Read the recorded exchange';}
      add(path,label,hint,()=>this.go(path));
    };
    if (!p) {
      if (b.id==='loading' && b.title!=='Approaching orbit') add('retry','Scan again','Read this world again',()=>this.refresh());
      add('watch','Watch a player','Browse public worlds',()=>this.open('pilots'));
    }
    if ('source' in b) {
      const friendly=p && this.net.crew.includes(b);
      if (friendly && b.playerId && b.id.startsWith('station:')) jump('/live/'+b.playerId+'/fleet','View formation','See how '+b.name+' defends home');
      else if (b.id.startsWith('help:')) add('open-request',b.label,b.source,()=>this.open('crew',b.id.slice(5)));
      else jump(b.path,b.label,b.source);
      if (b.playerId && b.playerId!==this.id && pilots.test(b.playerId)) jump('/live/'+b.playerId,'Follow '+b.name,'Watch this commander’s world');
      if (friendly && p.account>=0) jump('/crew','Crew','Coordinate with your guild');
      else if (p && controls(p) && b.playerId && b.playerId!==p.playerId && !friendly)
        add('pilot-history','Encounters',b.id.startsWith('theft:')?'Scout '+b.name+' or review past exchanges':'Review past exchanges with '+b.name,
          ()=>this.open('history',b.playerId));
      else add('reports','All reports','Trace the other contacts',()=>this.open('scenes'));
      return moves;
    }
    const unit=p && b.structId?p.structs.get(b.structId):undefined;
    const kind=rigKind(unit?.type);
    if (p && unit && kind && readyStep(p,kind,unit.id)) {
      const pair=rigChoice(p,unit.id);
      if (pair) add('compare-shifts','Mine or refine?',shiftWatts(pair.short)+' short for both',()=>this.inspect(unit.id));
      else add('step-'+unit.id,wallet.unlocked?(kind==='mine'?'Start mining':'Start refining'):'Unlock to start',unit.type!.defaultCosmeticName+' · ⚡ '+unit.type!.activateCharge,
        ()=>this.startStep(kind,unit.id));
    }
    if (p && p.account>=0 && b.id==='departure' && p.fleet?.status==='onStation' && p.online) {
      if (ordersFor(p,txq.jobs).length)
        add('departure-orders','Check orders','Waiting for the last orders here',()=>this.open('orders'));
      else if (!currentReading(p) || p.planet?.Planet.status!=='complete' && p.planet?.gridAttributes?.ore!=='0')
        add('departure-scan','Check the vein','Confirm the last ore is aboard',()=>this.refresh());
      else add('explore','Explore new world','Leave the current colony behind',()=>this.issueOrder({order:{kind:'explore'},
        label:'Explore new world'}));
    }
    const recall=p && controls(p) && currentReading(p) && ['fleet','orbit'].includes(b.id) && !recallReason(p,txq.jobs);
    for (const c of b.choices) {
      if (visitor && c.path==='/planet/'+p?.planetId) {
        add('contact-'+visitor.id,'Inspect '+visitor.name,'Check the front fleet and its pilot',()=>this.choose('sector',visitor.id));
      } else if (b.id==='orbit' && c.path.startsWith('/command/1-') && p && (p.fleet?.commandStruct || p.account<0)) {
        add('engage',p.account<0?'Watch battle':'Battle stations',p.account<0?'Look at the fleets in orbit':'Target the fleet in orbit',p.fleet?.locationId===p.planetId?this.engage:()=>this.start('battle',{planet:p.planetId}));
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
    if (!urgent && !visitor && this.tab==='now' && !this.focus && !this.selected && b.id!=='departure') {
      const destination=(pilot?:PlayerState)=>pilot && controls(pilot) && currentReading(pilot) &&
        pilot.fleet?.status==='onStation' && !harborAlert(pilot,live.now()) && rememberedRig(pilot,live.now());
      const saved=destination(p);
      if (saved && !this.world.battle?.fallen.has(saved.id)) {
        const inspect=moves.findIndex(m=>m.key==='/command/'+p?.playerId+'/'+saved.id);
        if (inspect>=0) moves.splice(inspect,1);
        const visit=unit?.id===saved.id?moves.findIndex(m=>m.key==='/command/'+kind):-1;
        moves.splice(visit<0?1:visit,Number(visit>=0),{key:'return-rig',label:'Return to '+saved.name,hint:saved.hint,run:()=>{
          const fresh=destination(this.pilot());
          if (fresh && fresh.id===saved.id && !this.world.battle?.fallen.has(saved.id)) this.inspect(saved.id);
        }});
      }
    }
    const list=this.reports(this.tab);
    if (p && moves.length<3 && list.length>1 && !this.focus && list.includes(b)) {
      const next=list[(list.indexOf(b)+1)%list.length];
      if ('priority' in next) add('next-'+next.id,next.chapter,next.title,()=>this.choose(this.lens(next),next.id));
    }
    return moves.slice(0,3);
  }
  private async review<T>(action:(current:PlayerState,active:()=>boolean)=>Promise<T>) {
    if (this.engine.contextLost || document.hidden) return;
    if (!wallet.unlocked) { this.vault(); return; }
    const p=this.pilot();
    if (this.pending || !p || !controls(p)) return;
    const scope=this.scope, id=p.playerId, epoch=this.viewEpoch;
    const editor=this.field ?? this.station,serial=editor?.serial;
    const sameView=()=>this.active && this.scope===scope && this.id===id && this.viewEpoch===epoch;
    const active=()=>sameView() && editor===(this.field ?? this.station) && editor?.serial===serial;
    this.pending=true;
    try { return await action(p,active); }
    finally { if (sameView()) { this.pending=false; this.read=this.dirty=true; this.next=0; } }
  }
  private refresh() {
    this.close();
    this.waited=Date.now();
    if (this.id) void empire.refresh(this.id);
    else if (!store.coreLoaded) void store.loadCore().catch(()=>{});
    this.read=this.dirty=true;
    toast('Requesting a new report…');
  }
  private vault() {
    this.close();
    if (wallet.state==='empty') this.navigate('/lobby');
    else openVault();
  }
  /** A receipt may outlive the active pilot. Never silently switch signers. */
  showOrders(player?:string,account?:number) {
    const p=this.pilot();
    if (account===undefined && p) this.open(p.account<0?'log':'orders');
    else if (p && controls(p) && (p.account===account && player===p.playerId ||
        txq.jobs.some(j=>j.account===account && j.playerId===player && pow.ownsOrder(p,j)))) this.open('orders');
    else if (p && controls(p) && p.account===0 && account!==undefined && account>0 && player && wallet.account(account)?.playerId===player)
      this.open('helpers');
    else {
      this.open('pilots');
      toast('Choose the pilot who gave this order.','warn');
    }
  }
  directory() {
    const p=this.pilot(), home=p?.planetId, fleet=p?.fleetId, scope=this.scope;
    // Follow a refreshed snapshot during a tap, but never a change of
    // pilot, signing account, colony or fleet.
    const matching=()=>{
      const now=this.pilot(p);
      if (p && this.active && scope===this.scope && now && controls(now) && now.planetId===home && now.fleetId===fleet) return now;
    };
    const colony=()=>{const now=matching();if (now && currentReading(now)) return now;};
    return {p,colony,target:this.panelArg,journal:this.journal,net:this.net,age,tabs,go:this.go,bookmark:this.bookmark,backToRig:this.backToRig,
      returning:p && controls(p)?this.returning?.report:undefined,
      sighting:p && controls(p)?this.returning?.sighting:undefined,
      checkHistory:(report:import('../game/helionReturn').ReturnReport)=>{
        const now=colony();
        if (now && this.returning?.check(now,report,()=>!!matching(),this.returnChanged)) this.redrawLog?.();
        else toast('Wait for a fresh report from home.','warn');
      },
      stage:this.world.stage.bind(this.world),
      canReplay:()=>{
        const now=colony();
        return !!now?.planet && !now.planet.Planet.locationListStart && now.fleet?.commandStruct==='' &&
          now.fleet.locationId===home && !this.world.battle?.active;
      },
      recover:(id?:string,yard?:Yard)=>{
        const now=colony();
        if (!now) return;
        if (yard && id) void this.enterField(yard,id);
        else if (id) this.inspect(id);
        else if (now.fleet?.commandStruct==='') void this.enterField('fleet','',false,1);
      },
      receipts:this.watch?.receipts,battle:this.world.battle,navigate:this.navigate,close:this.close,start:this.start,
      choose:this.choose.bind(this),reports:this.reports.bind(this),open:this.open.bind(this),refresh:()=>this.refresh(),
      vault:()=>this.vault(),paint:()=>this.paint(),center:()=>this.world.center(),hide:()=>this.hide(),
      samePilot:()=>!!matching(),
      clearNews:()=>{
        if (this.returning) this.returning.unread=false;
        if (this.returning?.sighting) this.returning.sighting.unread=false;
        this.changes=[];this.turn=undefined;this.dirty=true;
      }};
  }
  private previous=()=>{
    const last=this.trail.pop();
    if (last) this.open(last.panel,last.arg,true);
    else this.close();
  };
  private open(panel:Drawer,eventId?:string,back=false,escort?:import('./helionField').EscortLookup) {
    if (panel==='crew' && this.field?.phase==='guard') this.field.dismissIdea();
    // Signup can assign a world between the first rendered header and
    // opening the menu. Refresh the view before deriving its links.
    if (panel==='menu' && this.read) this.sync();
    if (!this.panel) this.restore=(document.activeElement as HTMLElement)?.dataset?.k || 'Bridge menu';
    else if (!back && this.panel!==panel) {
      this.trail.push({panel:this.panel,arg:this.panelArg});
      if (this.trail.length>6) this.trail.shift();
    }
    this.stopWork?.(); this.stopWork=undefined;
    this.redrawLog=undefined;
    this.panelValid=undefined;
    this.panel=panel;
    this.panelArg=eventId;
    this.hud.inert=true;
    this.root.querySelector('.hl-curtain')?.remove();
    const aside=h('aside',{class:'hl-drawer',role:'dialog','aria-modal':'true','aria-label':drawers[panel],'data-pad-scroll':'','data-place':panel},
      h('header',null,this.trail.length>0 && tool('back','Back',this.previous,'',true),h('h2',null,drawers[panel]),
        h('button',{class:'hl-tool vy-close','data-k':'Close','aria-label':'Close',onclick:this.close},'×')));
    const p=this.pilot();
    if ((panel==='supply' || panel==='crew' || panel==='helpers' || panel==='trade' || panel==='world' || panel==='guilds') && p && controls(p)) {
      this.saveRig();
      const rig=this.selectedRig(p)?.id || resumeShift(p,this.bookmark)?.unit.id;
      const {playerId,account,address,planetId,guildId}=p;
      const fresh=this.panelValid=()=>{
        const a=this.pilot();
        return aside.isConnected && this.panel===panel && !!a && controls(a) && a.playerId===playerId &&
          a.planetId===planetId && a.address===address && a.account===account && a.guildId===guildId;
      };
      const go=(path:string)=>{if (fresh()) this.go(path);};
      const detail=(path:string)=>{if(fresh()){this.saveRig(true);this.navigate(path);}};
      const visit=(pilot:string,call:string,seek?:(p:PlayerState)=>string|undefined)=>{
        if (!fresh() || !pilots.test(pilot) || pilot===playerId) return;
        this.visit={pilot,call,seek,caller:playerId,address,account,guild:guildId,world:planetId};
        go('/live/'+pilot);
      };
      const job=panel==='guilds'?withStyles('dock',()=>import('./helionGuilds')).then(({showGuilds})=>{
        if (fresh()) this.stopWork=showGuilds(aside,p,{valid:fresh,crew:()=>go('/crew'),orders:()=>go('/ops/queue'),
          vault:()=>this.vault(),hall:()=>detail('/guild')});
      }):panel==='world'?import('./homeName').then(({showHomeName})=>{
        if (fresh()) this.stopWork=showHomeName(aside,p,{valid:fresh,vault:()=>this.vault(),close:this.close});
      }):panel==='crew'?withStyles('dock',()=>import('./helionCrew')).then(({showCrew})=>{
        if (fresh()) this.stopWork=showCrew(aside,p,{go,close:this.close,rig,eventId,visit,
          follow:(id,call)=>{if (fresh()) {this.rigEvent=call;this.inspect(id);}},
          start:async(kind,id,valid)=>{
            if (fresh() && valid() && await this.startStep(kind,id,undefined,valid) && fresh())
              this.inspect(id);
          },
          cover:(id,typeId,layer)=>{if(fresh()) void this.enterField('planet',id,false,0,{typeId,layer,fresh});},
          chart:(id?:string)=>this.choose('guild',id?'help:'+id:'')});
      }):panel==='trade'?withStyles('dock',()=>import('./helionTrade')).then(({showTrade,arrival})=>{
        if (fresh()) this.arrival=arrival;
        if (fresh() && eventId) this.stopWork=showTrade(aside,p,{path:eventId,go,detail,close:this.close,escort,
          crew:()=>go('/crew'),orders:()=>go('/ops/queue'),build:id=>{if(fresh()) void this.enterField('fleet','',false,id);}});
      }):panel==='helpers'?withStyles('dock',()=>import('./helionHelpers')).then(({showHelpers})=>{
        if (fresh() && account===0) this.stopWork=showHelpers(aside,p,{go,visit,
          returnToken:eventId?.startsWith('helper-return:')?eventId:undefined,advanced:()=>detail('/ops/replicants'),
          rules:eventId==='/ops/orders',vault:()=>{if(fresh())this.vault();}});
      }):withStyles('dock',()=>import('./helionSupply')).then(({showSupply})=>{
        if (fresh()) this.stopWork=showSupply(aside,p,{go,rig,crew:()=>go('/crew'),unit:id=>{if(fresh())this.inspect(id);}});
      });
      void job.catch(()=>{if (aside.isConnected) aside.append(h('p',null,'Unable to open the station. Reopen to retry.'));});
    } else if (panel==='chart' && p && this.station) this.stopWork=this.station.chart(p,aside);
    else if (panel==='orders' && p) {
      void withStyles('dock',()=>import('./helionSupply')).then(({showWork})=>{
        if (aside.isConnected && this.p?.playerId===p.playerId)
          this.stopWork=showWork(aside,p,()=>this.vault(),
            id=>{if(aside.isConnected && this.p?.playerId===p.playerId) this.inspect(id);},
            planet=>{if(aside.isConnected && this.p?.playerId===p.playerId) this.go('/planet/'+planet);});
      }).catch(()=>{if (aside.isConnected) aside.append(h('p',null,'Unable to read orders. Reopen to retry.'));});
    } else {
      void withStyles('dock',()=>import('./helionDirectory')).then(({showDirectory})=>{
        if (panel==='menu' && this.read) this.sync();
        if (!aside.isConnected || this.panel!==panel) return;
        this.stopWork=showDirectory(aside,panel,this.directory());
        // A late report must not reopen the drawer, reset its scroll or
        // send a controller player back to the close button.
        if (panel==='log') this.redrawLog=()=>{
          const top=aside.scrollTop;
          keepFocus(aside,()=>{
            aside.replaceChildren(aside.firstElementChild!);
            showDirectory(aside,panel,this.directory());
          },()=>aside.querySelector('[data-k="return-status"],.vy-close'));
          aside.scrollTop=top;
        };
      }).catch(()=>{if (aside.isConnected) aside.append(h('p',null,'Unable to open the bridge. Reopen to retry.'));});
    }
    this.root.append(h('div',{class:'hl-curtain',onclick:(e:Event)=>{if(e.target===e.currentTarget)this.close();}},aside));
    aside.querySelector('button')?.focus({preventScroll:true});
  }
  private close=()=>{
    if (!this.panel) return;
    if (!this.p) this.dirty=true;
    this.trail=[];
    this.redrawLog=undefined;
    this.panelValid=undefined;
    this.panelArg=undefined;
    this.stopWork?.(); this.stopWork=undefined;
    this.panel=undefined;
    this.hud.inert=false;
    this.root.querySelector('.hl-curtain')?.remove();
    this.hud.querySelector<HTMLButtonElement>('[data-k="'+CSS.escape(this.restore)+'"]')?.focus({preventScroll:true});
  };
  private hide() { this.close(); this.highlight(''); this.hud.hidden=!this.hud.hidden; this.frame(); }
  private keys=(e:KeyboardEvent)=>{
    // A held Enter can otherwise activate a new order as its button
    // replaces the one the pilot was using.
    const target=e.target instanceof Element?e.target:null;
    if (e.repeat && e.key==='Enter' && target?.closest('.voyage button')) e.preventDefault();
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented || this.pending ||
        document.querySelector('.confirm-back,.modal-back,.palette,.pal-back,.vault-back,.guide-back')) return;
    if (e.key==='Escape') {
      if (this.hud.hidden) this.hide();
      else if (this.panel) this.previous();
      else if (this.world.battle?.active) this.skip();
      else if (this.field) {if (!this.field.back()) this.choose('now');}
      else if (this.station) this.returnToBridge();
      else if (this.focus) this.choose(this.tab);
      else this.open('menu');
    } else if (this.panel || target?.matches('input,textarea,select,[contenteditable]')) return;
    else if ((!target || target===document.body) && (e.key==='Enter' || e.key===' ' || e.key==='Tab' && !e.isTrusted)) {
      // An arrival or interruption can leave the controller without a
      // cursor. The first press finds the new decision without taking it.
      if (this.hud.hidden) this.hide();
      const ready=stops(this.hud);
      const first=ready.find(b=>b.matches('.hl-choice,.hf-key.prime,[data-k=skip-harbor]')) ||
        ready.find(b=>b.matches('nav [aria-pressed=true]')) || ready[0];
      first?.focus({preventScroll:true});
    }
    else if (e.key.toLowerCase()==='h') this.hide();
    else if (e.key.toLowerCase()==='r') this.world.center();
    else if (this.hud.hidden) return;
    else if (this.field && 'steer' in this.field && this.field.steer(e.key)) this.followApproach=true;
    else if (e.key.toLowerCase()==='l') this.open('log');
    else if (e.key.toLowerCase()==='q' && this.p) this.open(this.p.account<0?'log':'orders');
    else if (/^[123]$/.test(e.key)) this.dock.querySelectorAll<HTMLButtonElement>('.hl-choice')[Number(e.key)-1]?.click();
    else return;
    e.preventDefault();
  };
  // Keep each listener's closure outside placePins. A reused pin must
  // never retain the prior array and all its detached buttons.
  private pinHandlers(id:string) {
    return {onpointerenter:()=>this.highlight(id),onpointerleave:()=>this.highlight(''),
      onfocus:()=>this.highlight(id),onblur:()=>this.highlight(''),onclick:()=>this.pin(id)};
  }
  private placePins() {
    const calls=this.root.dataset.lens==='guild'?this.net.crew:[];
    const orbit=this.field?.phase==='raid' && !this.pins.hidden;
    const key=JSON.stringify([this.world.pins,calls.map(s=>[s.planetId,s.marker,s.name]),orbit && this.request]);
    if (key===this.lastPins) return;
    this.lastPins=key;
    this.highlight('');
    const before=this.markers;
    this.markers=this.world.pins.map(({id,label,value,kind,state,ambit,forecast},i)=>{
      if (kind==='planet') {
        const call=calls.find(c=>c.planetId===id);
        if (call?.id.startsWith('station:')) {
          label=chartName(id) || call.name+'’s world';
          value='Home fleet';
        } else value=call?.marker || value;
      }
      const layer=AMBITS.find(a=>a===ambit), name=layer && AMBIT_NAME[layer];
      const title=label+' · '+value+(name && name!==label?' · '+name:'')+(forecast?' · '+forecast:'');
      const open=state==='open', move=open && value==='Move';
      // Locking the flagship replaces its role with health. Keep the
      // actual button, its layer glyph and focus through that change.
      const text=move?name || '':layer && this.field && !open?
        name+(state==='preview' && value==='Preview'?'':' '+value):value;
      const face=orbit && !open?JSON.stringify([this.request,id,kind,layer,label]):'';
      const old=this.markers[i];
      if (face && old?.face===face) {
        const el=old.el;
        if (old.detail.data!==text) old.detail.data=text;
        if (state!==el.dataset.state) {
          if (state) el.dataset.state=state;
          else delete el.dataset.state;
        }
        if (el.title!==title) {el.title=title;el.setAttribute('aria-label',title);}
        return old;
      }
      const detail=document.createTextNode(text);
      return {id,face,detail,el:h('button',{
        class:'hl-pin'+(kind==='visitor'?' is-red':''),'data-state':state,'data-kind':kind,'data-ambit':layer,
        'aria-label':title,'data-k':'pin-'+id,title,...this.pinHandlers(id)},
        open?glyph(move && layer || 'build',14):layer?null:h('i'),h('span',null,move?value:label),
        h('b',null,layer && !open && glyph(layer,12),detail))};
    });
    if (before.length!==this.markers.length || before.some((m,i)=>m!==this.markers[i]))
      keepFocus(this.pins,()=>this.pins.replaceChildren(...this.markers.map(m=>m.el)));
    else if (this.pins.contains(document.activeElement))
      this.highlight(this.markers.find(m=>m.el===document.activeElement)?.id || '');
  }
  private frame() {
    if (!this.active) return;
    this.top=this.hud.hidden?0:this.head.getBoundingClientRect().bottom;
    // An absent command bar reserves no space. A zero rectangle would
    // otherwise aim the harbor above the horizon on a return to orbit.
    this.floor=this.hud.hidden?this.height:Math.min(this.bottom.getClientRects()[0]?.top ?? this.height,
      this.dock.querySelector('.hl-event')?.getClientRects()[0]?.top ?? this.height);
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
    if (this.hud.hidden || this.pins.hidden) return;
    for (const marker of this.markers) {
      const {id,el}=marker;
      const {x,y,visible}=this.world.project(id);
      const hide=!visible || y<this.top-36 || y>this.floor+36 || this.floor-this.top<46;
      if (el.hidden!==hide) el.hidden=hide;
      if (hide) continue;
      const px=Math.round(x);
      const py=Math.round(Math.max(this.top,Math.min(this.floor-43,y)));
      if (marker.x===px && marker.y===py) continue;
      marker.x=px; marker.y=py;
      el.style.transform='translate3d('+px+'px,'+py+'px,0) translateX(-50%)';
    }
  }
}
