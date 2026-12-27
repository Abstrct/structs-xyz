import { h } from '../../core/dom';
import { audio } from '../../core/audio';
import type { Engine } from '../../core/engine';
import { unit } from '../../game/mastery/catalogue';
import { HZ } from '../../game/mastery/engine';
import { quiet, type Flight } from '../../game/mastery/tape';
import { button, clock, metric, para, row, small } from './ui';
import { controls } from './controls';
import { structPortrait } from '../../gfx/hull/portrait';
import type { createRig } from './rig';

const set = (el: HTMLElement, value:string) => { if (el.textContent !== value) el.textContent=value; };

export function operate(engine: Engine, root: HTMLElement, f: Flight, ghost: Flight | undefined,
  rigFactory: typeof createRig | undefined, signal:AbortSignal, machine:string, owner:string, offshore:boolean, quit:()=>void, finish:()=>void) {
  const s=f.station, mode=f.source?'Replay':f.tape.mode;
  const canvas = h('canvas', { class:'sm-glass', 'aria-label':s.title+' · '+s.help });
  const score=metric('Score','0'), time=metric('Clock',''), split=metric(ghost?'Ghost':'Mode', mode);
  const stop=button('pause','Pause','pause',pause), hint=h('strong',{class:'sm-hint'});
  const info=h('aside',{class:'sm-info'},small(machine), h('h2',null,s.title),para(s.help),para(s.tip));
  const strip=h('div',{class:'sm-triggers'}), face=h('div',{class:'sm-count'}), scope=h('div',{class:'sm-scope'},canvas,face);
  const hud=h('header',null,time,score,split,stop);
  const paused=h('div',{class:'sm-break',hidden:true});
  const model=h('img',{alt:'',draggable:false});
  void structPortrait(s.type).then(url=>{ if(!signal.aborted && url)model.src=url; });
  const stats=f.stats.map(([name,v])=>metric(name,v));
  const compact=stats.map(el=>el.cloneNode(true) as HTMLElement);
  scope.append(h('aside',{class:'sm-mobile-id'},small(machine),h('b',null,s.title)),
    h('aside',{class:'sm-mobile-stats'},...compact));
  const telemetry=h('aside',{class:'sm-telemetry'},h('div',{class:'sm-orbit'},model),
    small(owner),row(...stats));
  const stage=h('div',{class:'sm-play', 'data-game':s.id},info,hud,scope,hint,strip,telemetry,paused);
  if (ghost) {
    split.classList.add('echo');
    info.append(para(f.mine?'Violet marks show the ghost’s locks on this shaft.':'Violet traces show the ghost’s taps and switches.'));
  }
  const rig=rigFactory?.(canvas,offshore), c=canvas.getContext('2d')!;
  let lead=2, idle=false, ended=false, fraction=0, speed=1, flash=0;
  const keys=controls(canvas,strip,!f.source&&!!f.game?.stick,f.source?[]:f.buttons,()=>!idle&&!ended,pause,signal);
  const active = document.activeElement;
  if (active instanceof HTMLElement) active.blur();
  if (f.source) {
    const rate=button('rate','1× speed','replay',()=>{ speed=speed===4?1:speed*2; set(rate.querySelector('span')!,speed+'× speed'); });
    strip.append(rate,button('quit','End replay','back',quit));
  }
  root.append(stage);
  function resume() {
    idle=false; paused.hidden=true; paused.replaceChildren(); keys.clear(); audio.play('select');
    hud.inert=strip.inert=false;
    if (lead<=0) lead=.8;
  }
  function pause() {
    if (idle||ended) return;
    idle=true;keys.clear(); paused.hidden=false;
    hud.inert=strip.inert=true;
    const play=button('resume','Resume','ship',resume,'primary');
    paused.replaceChildren(h('article',null,small('Paused · '+mode),h('h2',null,s.title),para(s.help),para(s.tip),
      row(play,button('leave','Leave drill','back',quit))));
    play.focus({preventScroll:true});
  }
  document.addEventListener('visibilitychange',()=>{ if(document.hidden) pause(); },{signal});
  window.addEventListener('blur',pause,{signal});
  window.addEventListener('keydown', e=>{
    if (idle && e.key==='Escape' && !document.querySelector('.modal-back')) {e.preventDefault();resume();}
  },{signal});
  signal.addEventListener('abort',()=>rig?.dispose(),{once:true});

  let nextStat = 0;
  let trace=0, mask=0, lastX=0, lastY=0;
  function draw() {
    const v=f.state, secs=Math.ceil(v.left/HZ), p=1-lead/2;
    const reduced=engine.reduceMotion;
    if(rig && f.mine) rig.paint(f.mine, performance.now(), reduced, reduced||v.tick?1:p,ghost?.mine);
    if(f.game) {
      const w=Math.max(1,Math.min(1200,Math.round(canvas.clientWidth*Math.min(2,devicePixelRatio))));
      const height=Math.round(w*540/480);
      if (canvas.width!==w || canvas.height!==height){canvas.width=w;canvas.height=height;}
      c.save(); c.setTransform(w/480,0,0,height/540,0,0);
      if(p<1 && !v.tick && !reduced && f.game.intro) f.game.intro(c,p);
      else f.game.paint(c,reduced);
      if(trace>v.tick && ghost?.game) {
        c.strokeStyle='#e6baff'; c.lineWidth=3;
        c.beginPath(); c.arc(lastX,lastY,reduced?12:12+(trace-v.tick)*.6,0,Math.PI*2);
        c.stroke();
      }
      c.restore();
    }
    set(time.lastElementChild as HTMLElement,clock(secs)); time.classList.toggle('warn',secs<=10);
    set(score.lastElementChild as HTMLElement,unit(s,v.score));
    if (ghost) {
      const n=f.mine?.blasts||0;
      const splitTick=ghost.source?.mine?.splits[n-1];
      const delta = f.mine&&splitTick?(f.mine.splits[n-1]-splitTick)/HZ:null;
      set(split.lastElementChild as HTMLElement,delta!=null && f.mine && v.tick-f.mine.splits[n-1]<80 ?
        (delta>0?'+':'')+delta.toFixed(1)+'s' : unit(s,ghost.state.score));
    }
    if(v.tick>=nextStat) {
      nextStat=v.tick+6;
      f.stats.forEach(([,value],i)=>{
        set(stats[i].lastElementChild as HTMLElement,String(value));
        set(compact[i].lastElementChild as HTMLElement,String(value));
      });
    }
    set(hint,lead>0?machine:f.status);
    hint.classList.toggle('warn',!!f.mine?.bad);
    face.hidden=lead<=0; if(lead>0) set(face,String(Math.ceil(lead)));
    if(!f.source) keys.paint(f.buttons,trace>v.tick?mask:0);
  }
  draw();
  return () => {
    if (idle || ended) return;
    if (document.querySelector('.modal-back, .guide-card, .hub-menu, .more-menu')) {pause();return;}
    const dt=engine.realDt;
    if (lead>0) {
      const old=Math.ceil(lead);
      lead=Math.max(0,lead-dt);
      if (old!==Math.ceil(lead)) audio.play(lead>0?'tick':'confirm');
      keys.clear(); draw(); return;
    }
    const was=f.state.score;
    fraction+=dt*HZ*speed;
    while(fraction>=1&&!f.state.done) {
      f.step(keys.state);
      const e=ghost?.source?.events.get(ghost.state.tick+1);
      if(e&&(e.tap||e.press||e.down)){
        trace=f.state.tick+12;
        mask=e.held|e.press;
        lastX=e.down||e.tap?e.x:-100;
        lastY=e.y;
      }
      ghost?.step(keys.state);
      quiet(keys.state); fraction--;
    }
    if(f.state.score>was) flash=.22;
    flash-=dt;score.classList.toggle('gain',flash>0);
    draw();
    if (f.state.done) { ended=true; finish(); }
  };
}
