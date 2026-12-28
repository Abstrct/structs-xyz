import type { Engine, Screen } from '../core/engine';
import { audio } from '../core/audio';
import { h, ui } from '../core/dom';
import { PFP_PARTS, layerUrl } from '../data/portrait';
import { icon } from '../ui/icons';
import { fitName, helionBeat, type HelionBeat, type HelionState } from '../game/helion';
import type { Rehearsal } from '../game/riptide';
import { FlightLog, latest, type Voyage } from '../game/helionLog';
import { HelionWorld, type Anchor, type View } from '../gfx/helion';
import '../styles/helion.css';

type Speaker = HelionBeat['speaker'];
type Panel = 'crew'|'log'|'menu'|'restart'|'branch';
type Station = 'rig'|'mine'|'cannon'|'fleet'|'orbit'|'here'|'there';
const faces = {
  Mira: [4,8,2,5,38], Ana: [1,3,19,1,61], Sol: [2,12,10,1,16], Astrid: [3,18,24,3,77],
};
const roles = { Mira: 'Your core', Astrid: 'North Star · Intel', Sol: 'North Star · Pilot', Ana: 'North Star · Pilot' };
const stations = {
  mine: ['Lasersword','mine-blaster'], rig: ['Greybox','machine-chemical-romance'], cannon: ['Lookout','last-line-of-defense'],
};
const glyph = (name:string, size = 19) => h('span',{class:'hl-glyph',html:icon(name,size)});
const tag = (text:string) => h('span',{class:'hl-tag'},text);
function portrait(who: Speaker) {
  return h('div',{class:'hl-portrait','aria-hidden':'true'}, PFP_PARTS.map((p,i) =>
    h('img',{ src:layerUrl(p,faces[who][i]), alt:'', draggable:false })));
}
function button(cls:string, name:string, go:()=>void, symbol?:string, short = false) {
  return h('button',{type:'button', class:cls, title:name, 'aria-label':name, onclick:go},
    symbol && glyph(symbol), !short && h('span',null,name));
}
const tap = (name:string, symbol:string, go:()=>void, mini = false) => button('hl-tool',name,go,symbol,mini);

function advice(s:HelionState, who:Speaker) {
  if (who === 'Mira') {
    if (s.world === 'Rill') return s.mine ? 'Five buried. At last, room to grow again.' : 'We brought ' + s.ore + ' ore. Every gram in the vault made the crossing.';
    if (s.stage === 'pending') return 'Greybox is humming. Keep an eye on that sixth light.';
    if (s.auto) return 'Greybox will start on its own when the last visitor leaves.';
    if (s.paid && s.day === 1) return 'That gram is safe. We can start the next run tomorrow.';
    if (s.stolen && !s.ore) return 'We lost the hold. They couldn’t touch the vault.';
    return s.visitor ? 'I need a clear sky for Greybox. Keep the flagship alive to protect the hold.' : 'One ore for the last stamp. Once that gram reaches the vault, no raider can touch it.';
  }
  if (who === 'Astrid') {
    if (s.crewReport) return s.crewReport;
    if (s.day > 1) return s.world === 'Rill' ? 'New contact on Rill. It’s us.' : 'One month, same flag. Vesper knows when your stamps fall due.';
    if (!s.visitor) return 'Orbit is empty. Check the clock at Greybox.';
    if (s.launched) return s.pilot + ' is on the way to Vesper. I’ll keep the lane in view.';
    return s.elapsed >= 36 ? 'Vesper has no free berth. Every second counts over Helion.' : 'One eye on Helion, one on their home. There’s still a way into Vesper.';
  }
  if (s.pilot === who && s.crewReport) return s.crewReport;
  if (s.pilot === who && s.launched) return 'I took ' + fitName(s.fit) + ' to Vesper. ' + (s.trialLayer === 'Land' ? 'I’ve got your dive warning.' : 'I’ll watch for their return.');
  if (who === 'Ana') return s.pilot === 'Sol' ? 'I’ll watch Sol’s home. There’s one ore in his hold.' : 'My hold is empty. I can leave home without putting any ore at risk.';
  return s.guard ? 'Gambit guards Spearpoint in Space. Dive and you leave your escort behind.' : 'I’m closer to Vesper. Sending me means leaving an ore unguarded back home.';
}

function inspect(s:HelionState, id:Station): Omit<HelionBeat,'choices'|'lens'> {
  const blocked = s.visitor ? 'Blockaded' : 'Clear';
  const chapter = 'Station view · Clock held';
  switch (id) {
    case 'mine': return {chapter,title:'Lasersword',speaker:'Mira',
      line: !s.buried ? 'We cut the last vein. We can stay to refine what’s left, or take it with the fleet.' :
        'Three daily cuts lift one ore. The drill and Greybox keep separate counts. A visitor holds up both.',
      facts:[['Underground',s.buried+' ore'],['Mining',s.mine+'/3'],['Orbit',blocked]]};
    case 'rig': return {chapter,title:'Greybox',speaker:'Mira',
      line:s.stage==='pending' ? 'The furnace is roaring. When that sixth light comes on, one ore leaves the hold and a gram of Alpha goes into the vault.' :
        'Six daily stamps turn one ore into a gram of Alpha. A visitor stops today’s stamp, even when the ore itself is guarded.',
      facts:[['Refining',s.refine+'/6'],['Start',s.auto?'Automatic':'Manual'],['Orbit',blocked]]};
    case 'cannon': return {chapter,title:'Lookout',speaker:'Ana',
      line:'This cannon protects buildings. It can’t guard Spearpoint. Keep Gambit close when the fleet takes fire.',
      facts:[['Battery','Planetary'],['Status',s.cannon?'Online':'Offline'],['Protection','Buildings']]};
    case 'fleet': return {chapter,title:'Spearpoint',speaker:'Sol',
      line: !s.hp ? 'The flagship is gone. That outline is a rebuild plan. The ore is exposed until a replacement comes online.' :
        'Our flagship protects the hold. Gambit can intercept a hit while both ships are in Space. Moving costs three charge.',
      facts:[['Hull',s.hp+'/6'],['Layer',s.layer],['Escort',s.guard && s.layer==='Space'?'Guarding':s.escortHp+'/3 hull']]};
    case 'orbit': return {chapter,title:'The visitor',speaker:'Astrid',
      line:'Their flagship can change layers. A weapon that reaches Space can lose its target in a single dive. Check the firing line again after they move.',
      facts:[['Hull',s.enemyHp+'/6'],['Layer',s.enemyLayer],['Our hull',s.hp+'/6']]};
    case 'here': return {chapter,title:s.world,speaker:'Mira',line:advice(s,'Mira'),
      facts:[['Stored',s.ore+' ore'],['Vault',s.alpha+' g'],['Greybox',s.refine+'/6']]};
    case 'there': return {chapter,title:'Vesper',speaker:'Astrid',line:advice(s,'Astrid'),
      facts:[['Last sighting','4 ore'],['Berth',s.elapsed<36?'Open':'Full'],['Pilot',s.pilot]]};
  }
}

/** The screen never touches a wallet. Even a replay branches through the same local orders. */
export class HelionScreen implements Screen {
  private world = new HelionWorld();
  readonly scene = this.world.scene;
  readonly camera = this.world.camera;
  readonly bloom = {strength:.39,radius:.52,threshold:.89};
  readonly streaks = .22;
  private log = new FlightLog();
  private root = h('div',{class:'screen helion'});
  private cover = true;
  private practice?:Rehearsal;
  private station?:Station;
  private panel?:Panel;
  private playback?:{ run:Voyage; i:number };
  private clean = false;
  private pins: {id:Anchor; el:HTMLElement}[] = [];
  private sound?:HTMLButtonElement;
  private muted?:boolean;
  private height = 1;
  private top = 0;
  private bottom = 0;
  private observer = new ResizeObserver(()=>this.layout());
  private touch?:{x:number;y:number;id:number;moved:number};
  private pass?:{ index:number; caption:HTMLElement };
  private width = 1;
  private pinHeight = 40;
  private get state() { return this.playback ? this.playback.run.states[this.playback.i] : latest(this.log.current); }

  constructor(private engine:Engine, private navigate:(path:string)=>void, private hasCommander=()=>false) {}

  enter() {
    document.body.classList.add('helion-mode');
    ui().append(this.root);
    this.cover = true;
    this.practice = undefined;
    this.station = this.panel = this.playback = undefined;
    this.clean = false;
    this.pass = undefined;
    this.paint();
    window.addEventListener('keydown',this.keys);
  }
  exit() {
    document.body.classList.remove('helion-mode');
    window.removeEventListener('keydown',this.keys);
    this.observer.disconnect();
    this.root.remove();
    this.touch = undefined;
    audio.setIntensity(.3);
  }
  resize(w:number,h:number) {
    this.width = w;
    this.height = h;
    this.world.resize(w,h);
    this.layout();
  }
  private layout() {
    this.pinHeight = this.pins.find(p=>!p.el.hidden)?.el.offsetHeight || 40;
    this.top = this.root.querySelector('.hl-head')?.getBoundingClientRect().bottom ?? 0;
    this.bottom = this.height-(this.root.querySelector('.hl-event,.hl-dock:not(:has(.hl-event))')?.getBoundingClientRect().top ?? this.height);
    this.world.frame(this.top,this.bottom);
  }
  update(dt:number) {
    this.world.update(dt,this.engine.reduceMotion);
    if (this.pass) {
      const index = this.world.shotIndex, hit = this.state.volley[index];
      if (hit && index !== this.pass.index) {
        this.pass.index = index;
        const name = (id:string)=> id==='wing' ? 'Gambit' : id==='ship' ? 'Spearpoint' : 'Vesper';
        this.pass.caption.textContent = name(hit.from)+' → '+name(hit.to)+'   −'+hit.damage+(hit.destroyed?'  /  Lost':'');
        audio.play(hit.destroyed?'explosion':hit.from==='rival'?'cannon':'laser');
        this.engine.addShake(hit.destroyed ? .26 : .075);
      }
      if (this.world.resolved || this.engine.reduceMotion) this.paint();
    }
    for (const {id,el} of this.pins) {
      const {x,y,visible} = this.world.project(id);
      const floor = this.height-this.bottom;
      el.hidden = !visible || y < this.top-35 || y > floor+36 || x<0 || x>this.width;
      const py = Math.min(floor-this.pinHeight-6,Math.max(this.top,y));
      el.style.transform = 'translate3d('+Math.round(x)+'px,'+Math.round(py)+'px,0) translateX(-50%)';
    }
    if (this.sound && this.muted !== audio.muted) {
      this.muted = audio.muted;
      this.sound.replaceChildren(glyph(this.muted ? 'mute' : 'sound'));
      this.sound.title = this.muted ? 'Enable sound (M)' : 'Mute sound (M)';
      this.sound.setAttribute('aria-label',this.sound.title);
    }
  }
  private open(panel?:Panel) {
    audio.play('select',.55);
    this.panel = panel;
    this.paint();
  }
  private back = () => {
    if (this.practice) {
      if (this.practice.step==='preview') return this.order('change');
      if (this.practice.step==='blueprint') return this.order('plans');
      this.practice=undefined;
      this.paint();
      this.root.querySelector<HTMLButtonElement>('.hl-drill')?.focus();
      return;
    }
    if (this.panel) return this.open();
    if (this.clean) this.clean = false;
    else if (this.station) this.station = undefined;
    else if (this.playback) { this.playback = undefined; this.panel = 'log'; }
    else if (!this.cover) this.panel = 'menu';
    else return;
    audio.play('select');
    this.paint();
  };
  private keys = (e:KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.repeat || document.querySelector('.modal-back')) return;
    if (this.pass) {
      if (['Escape','Enter',' '].includes(e.key)) { e.preventDefault(); this.paint(); }
      return;
    }
    let run: (()=>void)|undefined;
    if (e.key === 'Escape') run = this.back;
    else if (!this.panel) {
      const focus = document.activeElement;
      const onButton = focus instanceof HTMLButtonElement && this.root.contains(focus);
      if (e.key === ' ' || e.key === 'Enter') {
        if (onButton) run = ()=>focus.click();
        else run = ()=>this.root.querySelector<HTMLButtonElement>('.hl-start,.hl-next,.hl-choice')?.click();
      } else if (/^[1-4]$/.test(e.key)) run = ()=>this.root.querySelectorAll<HTMLButtonElement>('.hl-choice')[+e.key-1]?.click();
      else if (this.practice) return;
      else if (e.key === 'h' || e.key === 'H') run = ()=>this.toggleHUD();
      else if (e.key === 'l' || e.key === 'L') run = ()=>this.open('log');
      else if (e.key === 'c' || e.key === 'C') run = ()=>this.open('crew');
      else if (e.key === 'r' || e.key === 'R') run = ()=>this.world.center();
    }
    if (run) { e.preventDefault(); run(); }
  };
  private toggleHUD() { this.clean = !this.clean; this.paint(); }
  private look(id:Station) {
    this.station = id;
    audio.play('ping',.6);
    this.paint();
  }
  private start(reset = false) {
    if (reset || latest(this.log.current).ending) this.log.start();
    this.cover = this.clean = false;
    this.station = this.panel = this.playback = undefined;
    audio.play('warp',.58);
    this.paint();
  }
  private order(id:string) {
    if (this.practice) {
      const next=this.practice.order(id);
      if (next===this.practice) return;
      this.practice=next;
      audio.play(next.step==='result'?next.state.hp?'evade':'impact':next.step==='finish'?'charge':'select');
      this.paint(next.step==='preview'||next.step==='finish'||next.step==='result'&&!next.state.hp);
      return;
    }
    const before = this.state;
    if (!this.log.order(id)) return;
    this.station = undefined;
    if (before.stage === 'fight' && !this.engine.reduceMotion) {
      this.playPass(before);
      return;
    }
    const fx = this.state.effect;
    audio.play(({shot:'laser',hit:'impact',guard:'shield',kill:'explosion',move:'evade',arrival:'alert',
      launch:'warp',withdraw:'warp',theft:'deny',payout:'confirm',build:'charge',scan:'ping',none:'select'} as const)[fx]);
    if (fx === 'kill' || fx === 'hit' || fx === 'shot') this.engine.addShake(fx === 'kill' ? .28 : .11);
    if (fx === 'payout' || fx === 'launch' || fx === 'kill') this.engine.addFlash(.22,fx==='kill' ? 0xff956a : 0x87ffff);
    this.paint(true);
  }

  private playPass(from:HelionState) {
    this.observer.disconnect();
    this.pins = [];
    const caption = h('b',null,'Pass '+(from.turn+1));
    this.pass = {index:-1,caption};
    this.root.replaceChildren(h('div',{class:'hl-pass'},tag('Resolving orders'),caption,
      button('hl-tool','Skip',()=>this.paint(),'play')));
    this.world.frame(0,0);
    this.world.show('battle',this.state,true,from);
    if (!this.state.volley.length) audio.play('evade');
  }

  private utilities() {
    this.muted = undefined;
    this.sound = tap('Sound','sound',()=>window.dispatchEvent(new Event('structs:mute')),true);
    return [this.sound,tap('Settings','gear',()=>window.dispatchEvent(new Event('structs:settings')),true)];
  }
  private title() {
    const next = this.log.current.ids.length && !this.state.ending;
    const live=this.hasCommander();
    const drill=button('hl-drill '+(live||next?'hl-galaxy':'hl-start'),'Practice',async()=>{
      drill.disabled=true;
      try {
        const {Rehearsal}=await import('../game/riptide');
        if (!drill.isConnected) return;
        this.practice=new Rehearsal();
        audio.play('alert',.45);
        this.paint();
      } catch {
        drill.disabled=false;
        drill.querySelector('span:last-child')!.textContent='Retry practice';
      }
    },'target');
    const story=button('hl-story-start '+(next&&!live?'hl-start':'hl-galaxy'),
      next?'Continue':this.state.ending?'Fly again':'Begin story',()=>this.start(),'play');
    const bridge=button('hl-live '+(live?'hl-start':'hl-galaxy'),live?'My bridge':'Watch live',
      ()=>this.navigate('/live'),live?'ship':'eye');
    return h('div',{class:'hl-cover'},
      h('header',{class:'hl-top'},h('img',{src:'/img/structs-xyz.svg',alt:'Structs XYZ'}),
        h('div',{class:'hl-tools'},...this.utilities())),
      h('div',{class:'hl-poster'},
        h('div',{class:'hl-kicker'},h('i'), 'Story campaign'),
        h('h1',null,'Helion'),
        h('div',{class:'hl-sub'},'The Last Hour'),
        h('div',{class:'hl-synopsis'}, next ? helionBeat(this.state).chapter+' · '+helionBeat(this.state).title :
          'One hour to break the blockade. Six ore in the hold. Two hull lights left.'),
        h('div',{class:'hl-actions'},...(live?[bridge,story]:next?[story,drill]:[drill,story])),
        h('div',{class:'hl-onboarding'},live?drill:bridge,
          live?h('span',null,'Save Spearpoint'):button('hl-link','Enlist',()=>this.navigate('/lobby'),'join'))),
      h('footer',{class:'hl-foot'},button('hl-link hl-galaxy','Main menu',()=>this.navigate('/galaxy'),'explore'),
        !!this.log.current.ids.length && button('hl-link','Flight log',()=>this.open('log'),'book'),
        h('span',null,this.log.saved ? 'Local story  /  Autosave' : 'Session only')));
  }
  private instruments(s:HelionState) {
    if (this.practice) {
      const live=this.hasCommander();
      return h('header',{class:'hl-head hl-training'},
        tap(this.practice.step==='finish'?'Done':'Skip','back',()=>{this.practice=undefined;this.paint();}),
        tag('Practice · Mira'),
        h('div',{class:'hl-tools'},
          tap(live?'My bridge':'Watch',live?'ship':'eye',()=>this.navigate('/live')),
          !live && tap('Enlist','join',()=>this.navigate('/lobby'))));
    }
    const meter = (key:string, value:string, unit:string) => h('div',{class:'hl-meter hl-'+key},glyph(key),
      h('b',null,value),h('small',null,unit));
    return h('header',{class:'hl-head'},
      button('hl-tool hl-menu','Story menu',()=>this.open('menu'),'pause',true),
      h('div',{class:'hl-place'},h('strong',null,s.world),tag('Day '+s.day)),
      h('div',{class:'hl-meters'},
        meter('ore',s.ore+'','Ore'), meter('alpha',s.alpha+' g','Alpha'),
        s.ending ? meter('check','End','') : s.stage === 'receipt' || s.world === 'Rill' ? meter('clock','Dawn','') :
          meter('clock',s.minutes+'m','To dawn')),
      h('div',{class:'hl-tools'},
        tap('Crew','team',()=>this.open('crew')),tap('Flight log','book',()=>this.open('log')),
        tap('Hide controls (H)','eye',()=>this.toggleHUD(),true)));
  }

  private label(id:Anchor, label:string, value:string, go?:()=>void, danger=false) {
    const el = h('button',{class:'hl-pin'+(danger?' is-red':''),'data-anchor':id, onclick:go, disabled:!go},
      h('i'),h('span',null,label),h('b',null,value));
    this.pins.push({id,el});
    return el;
  }
  private markers(view:View,s:HelionState) {
    if ((this.station && this.station !== 'here') || this.clean) return [];
    if (this.practice) {
      if (view==='berth') {
        const {step,blueprint}=this.practice;
        const mine=blueprint.id===14;
        const id=mine?'mine':'fleet';
        return [step==='pad'||step==='plan'?this.label(id,mine?'Land':'Flagship',step==='pad'?'+ Build':'Here',
          step==='pad'?()=>this.order('pad'):undefined):this.label(id,blueprint.defaultCosmeticName,step==='finish'?'Built':'Preview')];
      }
      return [this.label('fleet',s.layer,s.hp?'Spearpoint':'Lost'),this.label('fit','Land','Longshot',undefined,true),
        ...this.practice.twin?[this.label('sub','Water','Leviathan',undefined,true)]:[]];
    }
    const pins:HTMLElement[] = [];
    const pin = (id:Station,name:string,status:string,warn=false) =>
      pins.push(this.label(id,name,status,()=>this.look(id),warn));
    if (view === 'home') {
      if (s.world === 'Helion' || s.mine) pin('mine','Drill',s.buried ? s.mine+'/3' : 'Spent');
      if (s.world === 'Helion' || s.refine) pin('rig','Greybox',s.refine+'/6');
      if (s.cannon) pin('cannon','Lookout','On');
    }
    if (view === 'battle' || view === 'home') {
      if (s.hp) pin('fleet','Spearpoint',s.hp+'/6');
      if (s.visitor && s.stage!=='relief') pin('orbit',s.stage==='wake'?'Visitor':'Vesper',s.enemyHp+'/6',true);
    } else if (view === 'chart') {
      pin('here','Helion',s.ore+' ore'); pin('there','Vesper','4 ore',true);
    } else if (view === 'yard') {
      pins.push(this.label('fit',fitName(s.fit),'Land'),this.label('orbit','Target',s.trialLayer,undefined,true));
    }
    return pins;
  }
  private choice(i:number,label:string,hint:string,go:()=>void,id:string) {
    const preview = id==='test-sam' ? 'SAM' : id==='test-tank' ? 'Tank' : id==='greybox' || id==='extractor' ? id : undefined;
    const highlight = (on:boolean) => {
      this.world.preview = on ? preview : undefined;
      const gun = this.root.querySelector('[data-anchor="fit"] span');
      if (gun && !this.practice) gun.textContent = fitName(on && (preview==='SAM' || preview==='Tank') ? preview : this.state.fit);
    };
    return h('button',{ class:'hl-choice','data-order':id, onclick:go,
      onpointerenter:()=>highlight(true),onpointerleave:()=>highlight(false),onfocus:()=>highlight(true),onblur:()=>highlight(false) },
      h('kbd',null,i+1),this.practice?.step==='choose' && glyph(id),h('span',null,h('b',null,label),h('small',null,hint)),glyph('play',14));
  }
  private dock(s:HelionState, beat:HelionBeat) {
    const info = this.station ? inspect(s,this.station) : beat;
    const {chapter,title,speaker,line,facts} = info;
    const choices:HTMLElement[] = [];
    const replay = this.playback;
    if (this.station) {
      choices.push(this.choice(0,'Return to orders',beat.title,this.back,'return'));
      const related = this.station==='orbit' ? ['trace','fire','wing'] : this.station==='fleet' ? ['link','guard','move'] :
        this.station==='rig' ? ['count','auto','send','confirm'] : this.station==='there' ? ['sail'] : [];
      if (!replay) for (const action of beat.choices.filter(c=>related.includes(c.id))) {
        choices.push(this.choice(choices.length,action.label,action.hint,()=>this.order(action.id),action.id));
      }
      if (this.station === 'mine' || this.station === 'rig' || this.station === 'cannon') {
        const [rig,drill] = stations[this.station];
        choices.push(this.choice(choices.length,'Train on '+rig,'Open the arcade · leave story',()=>this.navigate('/mastery/'+drill),'practice'));
      }
    } else if (replay) {
      const {i,run} = replay;
      if (i < run.ids.length) choices.push(this.choice(0,'Next scene',run.states[i+1].event,()=>this.revisit(run,i+1),'next'));
      if (i > 0) choices.push(this.choice(choices.length,'Previous scene','Rewind one decision',()=>this.revisit(run,i-1),'previous'));
      if (!s.ending) choices.push(this.choice(choices.length,'Play from here','Start a new branch',()=>this.open('branch'),'branch'));
      choices.push(this.choice(choices.length,'Flight log','Close replay',this.back,'close'));
    } else if (this.practice?.step==='finish') {
      const live=this.hasCommander();
      choices.push(this.choice(0,live?'My bridge':'Enlist',live?'Return to your fleet':'Start your own fleet',()=>this.navigate(live?'/live':'/lobby'),'bridge'));
      if (!live) choices.push(this.choice(1,'Watch live','View another fleet',()=>this.navigate('/live'),'watch'));
      beat.choices.forEach(({label,hint,id})=>choices.push(this.choice(choices.length,label,hint,()=>this.order(id),id)));
    } else if (s.ending) {
      choices.push(this.choice(0,'Review the flight','Replay or change a decision',()=>this.open('log'),'log'),
        this.choice(1,'Fly again','Begin a new watch',()=>this.start(true),'again'),
        this.hasCommander()?this.choice(2,'My bridge','Return to your fleet',()=>this.navigate('/live'),'live'):
          this.choice(2,'Enlist','Start your own fleet',()=>this.navigate('/lobby'),'live'));
    } else {
      beat.choices.forEach(({label,hint,id},i)=>choices.push(this.choice(i,label,hint,()=>this.order(id),id)));
    }
    const status = replay ? 'Replay  /  '+(replay.i+1)+' of '+replay.run.states.length+'   ·   ' : '';
    return h('section',{class:'hl-dock','aria-label':'Orders'},
      h('div',{class:'hl-comms','aria-live':'polite'},
        h('div',{class:'hl-story'},
          this.practice?h('div',{class:'hl-face'},portrait('Mira'),h('b',null,'Mira')):
            h('button',{class:'hl-face',onclick:()=>this.open('crew'),'aria-label':'View crew'},portrait(speaker),h('b',null,speaker)),
          h('div',{class:'hl-text'},tag(status+chapter+(s.stage==='fight' ? ' · '+s.charge+' charge' : '')),h('h2',null,title),h('p',null,line))),
        h('div',{class:'hl-facts'},facts.map(([k,v])=>h('div',null,h('span',null,k),h('b',null,v))))),
      h('div',{class:'hl-choices','data-count':choices.length},choices),
      !this.station && h('div',{class:'hl-event','aria-live':'polite'},glyph(s.stage==='wake'?'clock':s.effect==='payout'?'alpha':'news',16),
        s.stage==='wake' && !this.practice ? 'You are Mira. Inspect any machine or ship. Only orders advance time.' : s.event));
  }

  private revisit(run:Voyage, i:number) {
    const prior = this.playback;
    this.playback = {run,i};
    this.station = this.panel = undefined;
    this.clean = false;
    audio.play('tick');
    if (!this.engine.reduceMotion && prior?.run===run && i===prior.i+1 && run.states[i-1].stage==='fight') {
      return this.playPass(run.states[i-1]);
    }
    this.paint(true);
  }
  private history() {
    const run = this.log.current;
    const current = run.states.map((s,i) => {
      const prev = i && helionBeat(run.states[i-1]);
      const action = prev && prev.choices.find(c=>c.id===run.ids[i-1])?.label;
      return h('button',{class:'hl-row',onclick:()=>this.revisit(run,i),'data-step':i},
        h('em',null,String(i+1).padStart(2,'0')),h('span',null,h('b',null,action || 'Wake on Helion'),small(s.event)),glyph('replay'));
    }).reverse();
    const past = this.log.archive.map((v,i)=>{
      const s = latest(v);
      return h('button',{class:'hl-row',onclick:()=>this.revisit(v,0),'data-voyage':i},glyph('record'),
        h('span',null,h('b',null,s.ending),small(s.world+' · '+s.alpha+' g Alpha · '+s.ore+' ore · '+v.ids.length+' orders')),glyph('play'));
    });
    function small(text:string) { return h('small',null,text); }
    return [tag(this.log.saved ? 'On this device · select a moment' : 'Session only · storage unavailable'),
      ...current, ...past.length ? [tag('Completed flights · last eight'),...past] : []];
  }
  private drawer() {
    const panel = this.panel!;
    const heading = {menu:'Story menu',crew:'North Star',log:'Flight log',restart:'Restart story?',branch:'Play from here?'}[panel];
    const contents:HTMLElement[] = [];
    const link = (name:string,ic:string,go:()=>void) => contents.push(button('hl-row',name,go,ic));
    if (panel === 'menu') {
      contents.push(tag(this.log.saved ? 'Local story · saved on this device' : 'Session only · unable to save'));
      link('Resume','play',this.back);
      link('Overlook the bay','base',()=>{ this.panel=undefined; this.look('here'); });
      link('Flight log','book',()=>this.open('log'));
      link('Restart story','refresh',()=>this.open('restart'));
      link(this.hasCommander()?'My bridge':'Watch live','ship',()=>this.navigate('/live'));
      if (!this.hasCommander()) link('Enlist','join',()=>this.navigate('/lobby'));
      link('Main menu','explore',()=>this.navigate('/galaxy'));
      link('Title screen','back',()=>{ this.cover=true; this.playback=this.panel=this.station=undefined; this.paint(); });
      contents.push(h('div',{class:'hl-tools'},...this.utilities()),
        h('p',null,'Select a machine to inspect it. Drag to look around, scroll to zoom. R resets the camera. H hides the controls. Use 1–4 for orders and Esc to go back. Only orders advance the story clock.'));
    } else if (panel === 'crew') {
      contents.push(tag('Guild channel · day '+this.state.day));
      for (const who of Object.keys(roles) as Speaker[]) {
        contents.push(h('div',{class:'hl-message'},portrait(who),h('div',null,h('b',null,who),tag(roles[who]),h('p',null,advice(this.state,who)))));
      }
      link('Return to the bridge','back',this.back);
    } else if (panel === 'log') {
      contents.push(...this.history());
    } else {
      const selected = panel === 'branch' ? this.playback : undefined;
      contents.push(h('p',null,'This replaces your current watch. Completed flights stay in the log. Your live account is unaffected.'));
      link(selected ? 'Play this branch' : 'Start over','play',()=>{
        this.log.start(selected ? selected.run.ids.slice(0,selected.i) : []);
        this.start();
      });
      link('Cancel','back',this.back);
    }
    return h('div',{class:'hl-curtain',onclick:(e:Event)=>{ if(e.target===e.currentTarget) this.back(); }},
      h('aside',{class:'hl-drawer',role:'dialog','aria-modal':'true','aria-label':heading,'data-pad-scroll':''},
        h('header',null,tap('Close','back',this.back,true),h('h2',null,heading)),contents));
  }

  private paint(animate=false) {
    this.pass = undefined;
    this.observer.disconnect();
    this.pins = [];
    this.touch = undefined;
    const s = this.practice?.state ?? this.state, beat = this.practice?.beat ?? helionBeat(s);
    const title = this.cover && !this.playback && !this.practice;
    const view:View = this.practice?.view ?? (title ? 'title' : this.station === 'here' ? 'home' : this.station === 'there' ? 'chart' : this.station || beat.lens);
    this.root.dataset.stage = this.practice?.step ?? (title ? 'title' : s.stage);
    this.root.dataset.mode = this.practice?'practice':title?'title':this.playback?'replay':'story';
    this.root.dataset.lens = view;
    this.root.classList.toggle('hl-still',this.engine.reduceMotion);
    this.world.show(view,s,animate,undefined,this.practice);
    audio.setIntensity(view === 'battle' ? .84 : title ? .2 : .44);
    const layer = h('div',{class:'hl-world',
      onpointerdown:(e:PointerEvent)=>{
        if (e.button!==0) return;
        this.touch={x:e.clientX,y:e.clientY,id:e.pointerId,moved:0};
        layer.setPointerCapture(e.pointerId);
      },
      onpointermove:(e:PointerEvent)=>{
        const start=this.touch;
        if (!start || start.id!==e.pointerId) return;
        start.moved+=Math.abs(e.clientX-start.x)+Math.abs(e.clientY-start.y);
        this.world.drag(e.clientX-start.x,e.clientY-start.y);
        start.x=e.clientX; start.y=e.clientY;
      },
      onpointerup:(e:PointerEvent)=>{
        if (!this.touch || this.touch.id!==e.pointerId || this.touch.moved>6) return;
        const hit = this.world.pick(e.clientX,e.clientY,this.pins.map(pin=>pin.id));
        this.pins.find(pin=>pin.id===hit)?.el.click();
      },
      onlostpointercapture:()=>{ this.touch=undefined; },
      onwheel:(e:WheelEvent)=>{ if(!e.ctrlKey) this.world.dolly(e.deltaY); },
      ondblclick:()=>this.world.center(),
    });
    const display = h('div',{class:'hl-display',inert:!!this.panel},layer);
    if (this.clean) display.append(button('hl-tool hl-restore','Show controls',()=>this.toggleHUD(),'eye'));
    else if (title) display.append(this.title());
    else {
      display.append(this.instruments(s),...this.markers(view,s),this.dock(s,beat));
      if (!this.log.saved && !this.practice) display.append(h('span',{class:'hl-unsaved'},'Session only'));
    }
    this.root.replaceChildren(display);
    if (this.practice) {
      const heading=display.querySelector('h2')!;
      heading.tabIndex=-1;
      heading.focus({preventScroll:true});
    }
    if (this.panel) {
      const drawer = this.drawer();
      this.root.append(drawer);
      drawer.querySelector('button')?.focus({preventScroll:true});
    }
    this.layout();
    for (const el of this.root.querySelectorAll('.hl-head,.hl-dock')) this.observer.observe(el);
  }
}
