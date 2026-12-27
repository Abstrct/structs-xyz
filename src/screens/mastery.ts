import { PerspectiveCamera, Scene } from 'three';
import '../styles/mastery.css';
import { audio } from '../core/audio';
import { copyText, h, toast, ui } from '../core/dom';
import { goTo, replaceRoute, routeUrl } from '../core/nav';
import type { Engine, Screen } from '../core/engine';
import { typeOf } from '../data/catalogue';
import { wallet } from '../wallet/wallet';
import { empire } from '../game/empire';
import { watchKey } from '../game/watch/store';
import { comms } from '../chat/matrix';
import { postBrief, channel } from '../ui/watch/chat';
import { structPortrait } from '../gfx/hull/portrait';
import { dailyKey, type Mode } from '../game/mastery/engine';
import { machine, picture, home, stations, unit, type Station } from '../game/mastery/catalogue';
import { Flight, load, read, replay, scoreOf, type Tape } from '../game/mastery/tape';
import type { Factory } from '../game/mastery/station';
import { finish, personal, records, type Result } from '../game/mastery/record';
import { postScore, readBoard, type Board } from '../game/mastery/guild';
import { dailyBoard, MAX_POST, watchDaily } from '../game/mastery/daily';
import { operate } from '../ui/mastery/operation';
import { button, clock, medal, metric, para, row, small } from '../ui/mastery/ui';

const crew = { wallet, empire, comms };
const err = (e:unknown) => e instanceof Error ? e.message : 'Connection lost. Try again.';
const path = (s:Station, code:string) => routeUrl(home(s))+'#run='+code;
const title = (t:string) => h('h1',null,t);
const display = (s:Station, r?:Result) => r ? unit(s,r.score) : '—';
function portrait(id:number) {
  const img=h('img',{alt:'',draggable:false});
  void structPortrait(id).then(src=>{if(src)img.src=src;});
  return img;
}

export class MasteryScreen implements Screen {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera();
  readonly occluded = true;
  private root!: HTMLElement;
  private surface!: HTMLElement;
  private station=stations[0];
  private serial='';
  private owner='';
  private signature='';
  private day='';
  private dayCheck=0;
  private off:(()=>void)[]=[];
  private page=new AbortController();
  private run?:()=>void;
  private ghost=true;
  flight?:Flight;

  constructor(private engine:Engine) {}

  enter(params:Record<string,string>) {
    this.root=h('div',{class:'screen mastery','data-pad-scroll':''});
    ui().append(this.root);
    this.serial=params.machine||'';
    const assigned=empire.commander?.structs.get(this.serial);
    this.station=stations.find(s=>s.id===params.station) || stations.find(s=>assigned?.typeId===s.type) ||
      stations.find(s=>machine(empire.commander,s)) || stations[0];
    if(params.station==='station' && assigned) replaceRoute(home(this.station)+'/'+assigned.id);
    this.owner=watchKey();
    this.signature=this.identity();
    this.day=dailyKey();
    this.ghost=this.ghostPreference();
    this.off=[wallet.onChange(this.sync),empire.onChange(this.sync)];
    window.addEventListener('keydown',this.keys);
    if(params.code) void this.invite(params.code);
    else this.landing();
  }

  private identity() {
    const p=empire.commander;
    return [watchKey(),wallet.active?.address,p?.guildId,p?.planetId,...(p?[...p.structs.values()].filter(s=>s.built&&!s.destroyed&&s.typeId>=14).map(s=>s.id).sort():[])].join('/');
  }

  private sync=()=>{
    if(!this.root?.isConnected)return;
    const identity=this.identity();
    if(identity===this.signature)return;
    const switched=this.owner!==watchKey();
    this.owner=watchKey();
    this.signature=identity;
    if(switched) { this.serial=''; this.ghost=this.ghostPreference(); }
    if(!switched && this.flight && (this.flight.source || this.flight.tape.mode==='practice' || this.rig()))return;
    if(this.flight)toast('Station changed. This drill stopped.','warn');
    this.landing();
  };
  private rig() {
    return machine(empire.commander,this.station,this.serial) ?? machine(empire.commander,this.station);
  }
  private active() {return this.owner===watchKey() && !!this.rig() && this.root.isConnected;}
  private ghostPreference() {
    try { return localStorage.getItem('xyz.mastery.ghost:'+this.owner)!=='off'; }
    catch { return true; }
  }
  private keys=(e:KeyboardEvent)=>{
    if(e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || this.flight ||
      document.querySelector('.modal-back,.hub-menu,.guide-card,.more-menu') ||
      e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if(e.key==='Escape' && this.root.dataset.view!=='landing') {
      e.preventDefault();
      const cancel=this.root.querySelector<HTMLButtonElement>('[data-m=cancel]');
      if(cancel) cancel.click(); else this.landing();
    }
  };

  private set(view:string) {
    this.page.abort();this.page=new AbortController();this.run=undefined;this.flight=undefined;
    const s=this.station;
    this.root.dataset.view=view;
    this.root.style.setProperty('--signal',s.color);
    this.root.classList.toggle('long',s.title.length>17);
    const photo=this.root.querySelector<HTMLImageElement>('.sm-scene');
    const art=photo?.dataset.game===s.id?photo:h('img',{class:'sm-scene',src:picture(s),'data-game':s.id,alt:'',draggable:false});
    this.surface=h('main',{class:'sm-main'});
    this.root.replaceChildren(art,h('div',{class:'sm-shade'}),this.surface);
    return this.page.signal;
  }
  private back=()=>button('back','Station','back',this.landing);
  private guildButton=()=>button('guild','Guild','team',()=>this.guild(false));
  private select(s:Station) {
    if(s.type!==this.station.type)this.serial='';
    this.station=s;
    replaceRoute(home(s)+(this.serial?'/'+this.serial:''));
    audio.play('select');this.landing();
  }

  private landing=()=>{
    const s=this.station, p=empire.commander, m=this.rig(), t=typeOf(s.type), r=records(this.owner,s);
    const i=stations.indexOf(s), cycle=(n:number)=>this.select(stations[(i+n+stations.length)%stations.length]);
    this.set('landing');
    const head=h('header',{class:'sm-head'},
      button('home','Homeworld','back',()=>goTo(s.type===14?'/command/mine':s.type===15?'/command/refine':'/command')),
      small('Struct Mastery'));
    const interactive=h('section',{class:'sm-intro'},
      h('div',{class:'sm-id'},portrait(s.type),h('div',null,small(t.defaultCosmeticName+' · '+t.type),
        h('b',null,m?m.id+'  /  '+(m.locationId===p?.planetId?p.planet?.Planet.name||m.locationId:m.locationId)+'  ·  '+m.ambit:'Simulator'))),
      title(s.title),h('strong',{class:'sm-tag'},s.goal),para(s.type===14?'Tap to lock each gap over the beam.':s.help));
    if(m){
      const daily=button('daily','Daily · '+clock(s.daily),'daily',()=>void this.start('daily'),'primary');
      const classic=button('classic','Classic · '+clock(s.classic),'record',()=>void this.start('classic'));
      interactive.append(row(daily,classic),h('div',{class:'sm-note'},small('Today  '+display(s,r.today)),small('Best  '+display(s,r.best))));
    } else {
      const link=!p?'/command':s.type===14?'/command/mine':s.type===15?'/command/refine':'/command/'+p.playerId;
      interactive.append(row(button('practice','Practice · 0:30','ship',()=>void this.start('practice'),'primary'),
        button('build','Build','build',()=>goTo(link))),
        h('div',{class:'sm-note'},'Build to unlock Daily and Classic.'));
    }
    interactive.append(row(m?button('practice','Practice','target',()=>void this.start('practice')):null,
      button('records','Logbook','rules',()=>this.log()),this.guildButton()));
    const bar=h('footer',{class:'sm-selector'},
      button('prev','Previous station','back',()=>cycle(-1),'round'),
      button('systems','Stations  '+String(i+1).padStart(2,'0')+' / 09','chip',()=>this.systems()),
      button('next','Next station','back',()=>cycle(1),'round'),
      small('Simulation'));
    this.surface.append(head,interactive,bar);
  };

  private systems() {
    this.set('systems');
    const strip=h('div',{class:'sm-systems'});
    for (const type of new Set(stations.map(s=>s.type))){
      const list=stations.filter(s=>s.type===type);
      const open=machine(empire.commander,list[0]);
      strip.append(h('section',null,portrait(type),h('div',null,small(typeOf(type).type+(open?' · '+open.id:' · Training')),
        row(...list.map(s=>button(s.id,s.title,s.icon,()=>this.select(s),s===this.station?'chosen':''))))));
    }
    this.surface.append(this.back(),title('Base systems'),strip);
  }

  private log() {
    const s=this.station,r=records(this.owner,s);
    this.set('log');
    const entry=(name:string,result?:Result)=>h('div',{class:'sm-entry'},metric(name,display(s,result)),
      result?small(result.day):null,result?button('watch','Replay','replay',()=>this.watch(result.code)):null);
    const peak=Math.max(1,...r.recent);
    this.surface.append(this.back(),small(s.title+'  /  '+r.plays+' runs'),title('Logbook'),
      entry('Daily · Today',r.today),entry('Daily · Record',r.daily),entry('Classic',r.best),entry('Practice',r.practice),
      medal(s,Math.max(r.best?.score||0,r.daily?.score||0)),
      ...(r.recent.length?[small('Recent Classic runs · Newest at right'),h('div',{class:'sm-chart'},[...r.recent].reverse().map(n=>
        h('div',null,small(String(n)),h('i',{style:{height:Math.max(2,n/peak*38)+'px'}}))))]:[]),
      row(button('ghost',this.ghost?'Race ghost · On':'Race ghost · Off','target',()=>{
        this.ghost=!this.ghost;
        try { localStorage.setItem('xyz.mastery.ghost:'+this.owner,this.ghost?'on':'off'); } catch { /* tab only */ }
        this.log();
      }),this.guildButton()),
      para('Records stay on this browser. Daily courses change at midnight UTC.'));
  }

  private async invite(code:string) {
    const s=this.station, tape=read(s,code), signal=this.set('invite');
    this.surface.append(this.back(),small(s.title),title('Flight recorder'));
    if (!tape) { this.surface.append(para('This recording is incomplete or from a different version.')); return; }
    const wait=para('Checking the recording…');this.surface.append(wait);
    try {
      const score=scoreOf(s,await load(s.id),tape);
      if(signal.aborted)return;
      if(score===null)throw new Error();
      const expired=tape.mode==='daily' && tape.seed!==dailyKey();
      wait.replaceWith(metric((tape.mode==='daily'?tape.seed+' UTC':tape.mode)+' · Shared run',unit(s,score)),
        para(s.help),row(button('watch','Watch','replay',()=>this.watch(code),'primary'),
          !expired&&(tape.mode==='practice'||this.rig())?button('race','Race ghost','target',()=>void this.start(tape.mode,undefined,tape)):null),
        para(expired?'This daily has ended. The recording is still playable.':'Only the inputs travel. Anyone can forward this recording.'));
    } catch { if(!signal.aborted)setError(wait); }
  }
  private watch(code:string) {
    const source=read(this.station,code);
    if(!source) { toast('Recording unavailable','warn');return; }
    void this.start(source.mode,source);
  }

  private async start(mode:Mode,source?:Tape,match?:Tape) {
    const s=this.station,m=this.rig();
    if(!source && mode!=='practice' && !this.active()) {this.landing();return;}
    const signal=this.set('loading');
    this.surface.append(small('Connecting · '+s.title));
    try {
      const [factory,rig]=await Promise.all([load(s.id),s.id==='mine-blaster'?import('../ui/mastery/rig'):undefined]);
      if(signal.aborted)return;
      if(!source && mode!=='practice' && (!this.active() || (mode==='daily' && match && match.seed!==dailyKey()))) {this.landing();return;}
      const best=personal(records(this.owner,s),mode);
      const rival=match ?? (this.ghost && best ? read(s,best.code) : null);
      const tape=rival?.mode===mode && (mode!=='daily'||rival.seed===dailyKey()) ? rival : undefined;
      const sound=(cue:Parameters<typeof audio.play>[0])=>audio.play(cue);
      const f=this.flight=source?replay(s,factory,source,sound):new Flight(s,factory,mode,tape?.seed,sound);
      const ghost=!source && tape?replay(s,factory,tape):undefined;
      this.root.dataset.view='running';this.surface.replaceChildren();audio.play('warp');
      this.run=operate(this.engine,this.surface,f,ghost,rig?.createRig,signal,
        source?'Recording':m?typeOf(s.type).defaultCosmeticName+' '+m.id:'Practice · '+typeOf(s.type).defaultCosmeticName,
        source?'Flight recorder':(empire.commander?.name || 'Training crew')+'  /  '+typeOf(s.type).defaultCosmeticModelNumber,
        m?.ambit==='water',this.landing,()=>this.debrief(f,ghost,factory));
    }catch(e){
      if(!signal.aborted) {this.landing();toast('Station unavailable. Reload and try again.','warn');console.error(e);}
    }
  }

  private debrief(f:Flight,ghost:Flight|undefined,factory:Factory|null) {
    if(f.source) {
      this.set('complete');
      this.surface.append(this.back(),small(f.station.title+' · Playback'),title('End of replay'),
        metric('Score',unit(f.station,f.state.score)),row(...f.stats.map(([k,v])=>metric(k,v))),
        button('again','Replay','replay',()=>void this.start(f.tape.mode,f.source)));
      return;
    }
    if(this.owner!==watchKey() || f.tape.mode!=='practice'&&!this.active()) {this.landing();return;}
    const s=f.station, mode=f.tape.mode, { res, prev, improved, temporary }=finish(this.owner,f);
    const date=mode==='daily'?' · '+res.day:'';
    this.set('complete');audio.play(improved?'confirm':'ping');
    // In a survival game the other operator may still have time left.
    const target=ghost?.state.done?ghost.state.score:ghost?.source?scoreOf(s,factory,ghost.source):null;
    const note=target!=null?'Ghost '+unit(s,target)+' · '+(res.score>target?'+':'')+(res.score-target):prev?'Previous best '+unit(s,prev.score):'First run';
    let tip=s.tip;
    if (f.mine && ghost?.source?.mine) {
      const ref=ghost.source.mine.splits;
      const splits=f.mine.splits.slice(0,ref.length).map((t,i)=>
        { const old=ref[i]-(ref[i-1]||0), current=t-(f.mine!.splits[i-1]||0);return {shaft:i+1,saved:old-current}; });
      const best=splits.sort((a,b)=>b.saved-a.saved)[0];
      if(best?.saved>0)tip='You drilled shaft '+best.shaft+' '+(best.saved/60).toFixed(2)+'s faster than the ghost.';
    }
    this.surface.append(this.back(),small(s.title+'  /  '+mode+date),
      title(improved&&prev?'New best':mode==='practice'?'Drill complete':'Shift complete'),
      h('div',{class:'sm-score'},unit(s,res.score)),small(note),
      ...(mode!=='practice'?[medal(s,res.score)]:[]),row(...f.stats.map(([k,v])=>metric(k,v))),
      para(tip),row(button('again','Retry','target',()=>void this.start(mode),'primary'),
        button('replay','Replay','replay',()=>this.watch(res.code)),this.guildButton()),
      row(button('copy','Copy replay','send',()=>copyText(path(s,res.code),'Replay link copied')),
        mode==='daily' && res.day===dailyKey()?this.postButton(res):mode==='classic'?this.submitButton():null));
    if(temporary)this.surface.append(para('Storage unavailable. This run stays in this tab.'));
  }

  private review(text:string) {
    const signal=this.page.signal, main=this.surface;
    main.inert=true;
    return new Promise<boolean>(resolve=>{
      const overlay=h('div',{class:'sm-break',role:'dialog','aria-modal':'true','aria-label':'Review submission'});
      const close=(ok:boolean)=>{main.inert=false;overlay.remove();resolve(ok);};
      const cancel=button('cancel','Cancel','back',()=>close(false));
      signal.addEventListener('abort',()=>close(false),{once:true});
      overlay.append(h('article',null,small('Review · '+this.station.title),para(text),row(cancel,button('confirm','Confirm','send',()=>close(true),'primary'))));
      this.root.append(overlay);cancel.focus();
    });
  }

  private submitButton() {
    const s=this.station,best=records(this.owner,s).best, signal=this.page.signal;
    if(!best||!this.active())return null;
    const submit=button('submit','Submit best','record',async()=>{
      submit.disabled=true;
      try {
        const f=await load(s.id), tape=read(s,best.code);
        const valid=()=>this.active()&&!signal.aborted&&records(this.owner,s).best?.code===best.code;
        if(!valid())return;
        if(!tape||tape.mode!=='classic'||scoreOf(s,f,tape)!==best.score)throw new Error('The record no longer matches its replay.');
        const score=await postScore(s.id,best.score,valid,d=>this.review('Send your Classic best of '+unit(s,d.score)+' as '+d.player+' to guild '+d.guild+'? The guild stores your highest score. Your replay stays here.'));
        if(!signal.aborted&&score!=null){toast('Guild best · '+unit(s,score),'player');this.guild(false);}
      }catch(e){if(!signal.aborted)toast(err(e),'warn');}
      finally {submit.disabled=false;}
    });
    return submit;
  }

  private postButton(res:Result) {
    const s=this.station,signal=this.page.signal;
    if(!this.active()||res.code.length>MAX_POST)return null;
    const post=button('post','Challenge guild','chat',async()=>{
      post.disabled=true;
      try {
        const valid=()=>!signal.aborted&&this.active()&&res.day===dailyKey();
        const result=await postBrief(crew,'Struct Mastery · '+s.title+' · '+res.day,path(s,res.code),valid,
          d=>this.review('Post your daily replay ('+unit(s,res.score)+') to '+d.alias+' as '+d.player+'? Anyone with the link can replay and forward it.'));
        if(signal.aborted||result==='cancelled')return;
        if(typeof result==='string')toast(result==='changed'?'Guild or session changed. Review again.':'Join your guild chat to post a challenge.','warn');
        else {toast('Challenge sent to '+result.alias,'player');this.guild(true);}
      }catch(e){if(!signal.aborted)toast(err(e),'warn');}
      finally {post.disabled=false;}
    });
    return post;
  }

  private guild(daily:boolean) {
    const s=this.station,r=records(this.owner,s),signal=this.set(daily?'today':'guild');
    const list=h('section',{class:'sm-standings','aria-live':'polite'},para('Reading guild standings…'));
    const toggle=row(button('all','Classic','record',()=>this.guild(false),daily?'':'chosen'),
      button('today','Today','daily',()=>this.guild(true),daily?'chosen':''));
    const action=daily?r.today&&this.postButton(r.today):this.submitButton();
    this.surface.append(this.back(),small(s.title),title('Guild standings'),toggle);
    if(action)this.surface.append(action);
    this.surface.append(list);
    const show=(e:unknown)=>{ if(!signal.aborted)list.replaceChildren(para(err(e)),button('connect','Guild Hall','team',()=>goTo('/guild'))); };
    if(daily){
      watchDaily(s,()=>this.guild(true),signal);
      if(!channel(crew)) { list.replaceChildren(para('Join your guild chat to race today’s shared runs.'),button('chat','Open chat','chat',()=>goTo('/comms')));return;}
      void load(s.id).then(f=>dailyBoard(s,f,signal)).then(rows=>{
        if(signal.aborted)return;
        list.replaceChildren(small(dailyKey()+' UTC · Shared runs'),...rows.map(r=>h('div',{class:'sm-entry'},
          h('b',{title:r.sender},'#'+(rows.findIndex(x=>x.score===r.score)+1)+'  '+(r.sender===comms.me?'You':r.sender.split(':')[0])),
          small(unit(s,r.score)),button('race','Race','target',()=>void this.invite(r.code)))),
          para(rows.length?'Best per sender from up to ten replays in 100 recent lobby messages. A replay can be forwarded.':'No replays yet. Share a daily run to set the pace.'));
      }).catch(show);
      return;
    }
    const paint=(board:Board)=>{
      if(signal.aborted)return;
      list.replaceChildren(small(board.checked+' of '+board.total+' players checked · Guild '+board.guild),
        ...board.rows.map(r=>h('div',{class:'sm-entry'+(r.player===board.player?' mine':'')},
          h('b',null,'#'+r.rank+'   '+r.name+(r.player===board.player?' · You':'')),small(unit(s,r.score)))),
        para(board.rows.length?'All-time Classic bests submitted by players.':'No Classic records here yet.'));
      if(board.more){
        const more=button('more','Check more','down',()=>{more.disabled=true;void board.more!(signal).then(paint).catch(show);});
        list.append(more);
      }
    };
    void readBoard(s.id,signal).then(paint).catch(show);
  }

  update() {
    this.run?.();
    if(this.dayCheck>Date.now())return;
    this.dayCheck=Date.now()+1000;
    const day=dailyKey();
    if(day!==this.day){this.day=day;if(['landing','today','log'].includes(this.root.dataset.view||''))this.landing();}
  }
  exit() {
    this.off.forEach(off=>off());this.off=[];this.page.abort();this.run=undefined;this.flight=undefined;
    window.removeEventListener('keydown',this.keys);
    this.root.remove();
  }
}
function setError(el:HTMLElement) {el.textContent='The recording could not be played.';}
