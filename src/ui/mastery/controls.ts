import { h } from '../../core/dom';
import { capturePad } from '../../core/pad';
import { neutral } from '../../game/mastery/tape';
import { clamp } from '../../game/mastery/station';

// A pointer owns one control until release. The stick, trigger and playfield
// may all be held at once. Press edges survive taps shorter than a frame.
export function controls(canvas: HTMLCanvasElement, strip: HTMLElement, stick: boolean, buttons: string[],
  enabled: () => boolean, pause: () => void, signal: AbortSignal) {
  const keys = new Set<string>(), touches = new Map<number, number>();
  const state = neutral();
  let player = -1, joystick = -1, sx = 0, sy = 0, px = 0, py = 0, pad = 0, start = false;
  const opts = { signal };
  const update = () => {
    const arrow = (a: string, b: string) => Number(keys.has(a) || keys.has(b));
    state.dx = clamp(sx + px + arrow('arrowright','d') - arrow('arrowleft','a'), -1,1);
    state.dy = clamp(sy + py + arrow('arrowdown','s') - arrow('arrowup','w'), -1,1);
    let mask = pad;
    for (const k of keys) mask |= bit(k);
    for (const b of touches.values()) mask |= b;
    state.press |= mask & ~state.held;
    state.held = mask;
  };
  const bit = (k: string) => k===' '||k==='enter'?1:k==='r'?2:/^[1-5]$/.test(k)?1<<(Number(k)-1):0;
  function key(e: KeyboardEvent) {
    if (!enabled() || e.altKey || e.ctrlKey || e.metaKey) return;
    const k=e.key.toLowerCase();
    if (k==='escape'||k==='p') {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.type==='keydown' && !e.repeat) pause();
      return;
    }
    // Playback has no live switches. Keep its speed and exit buttons
    // accessible with normal keyboard and gamepad navigation.
    if (!buttons.length) return;
    if (!bit(k) && !['arrowup','arrowdown','arrowleft','arrowright','a','s','d','w'].includes(k)) return;
    if ((k==='enter'||k===' ') && e.target instanceof HTMLButtonElement && !strip.contains(e.target)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.type==='keydown') keys.add(k); else keys.delete(k);
    update();
  }
  window.addEventListener('keydown', key, {signal, capture:true});
  window.addEventListener('keyup', key, {signal, capture:true});
  const release = capturePad(pads=>{
    const p=pads[0];
    if (!enabled()) return false;
    const pushed = (i:number) => !!p?.buttons[i]?.pressed;
    if (pushed(9) && !start) { start=true; pause(); return true; }
    start=pushed(9);
    if (!buttons.length) return false;
    const axis = (i:number)=>Math.abs(p?.axes[i]||0)>.2?p.axes[i]:0;
    px = Number(pushed(15))-Number(pushed(14))||axis(0);
    py = Number(pushed(13))-Number(pushed(12))||axis(1);
    pad=[0,2,3,4,5].reduce((v,n,i)=>v|(Number(pushed(n))<<i),0);
    if (pushed(1)) { pause(); return true; }
    update();
    return true;
  });
  signal.addEventListener('abort',release,{once:true});
  function hold(el: HTMLElement, begin: (e: PointerEvent)=>void, end: (e: PointerEvent)=>void) {
    el.addEventListener('pointerdown', e=>{
      if (e.button!==0 || !enabled()) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId); begin(e); update();
    },opts);
    el.addEventListener('lostpointercapture', e=>{end(e); update();},opts);
  }
  function position(e: PointerEvent) {
    const r=canvas.getBoundingClientRect();
    state.x=clamp(Math.round((e.clientX-r.left)*480/r.width),0,480);
    state.y=clamp(Math.round((e.clientY-r.top)*540/r.height),0,540);
  }
  hold(canvas,e=>{
    if (player!==-1) return;
    player=e.pointerId; state.tap=state.down=true; position(e);
  },e=>{ if (player===e.pointerId){player=-1;state.down=false;} });
  canvas.addEventListener('pointermove', e=>{
    if (player===e.pointerId || (player===-1 && e.pointerType==='mouse')) position(e);
  },opts);
  const knob=h('i');
  if (stick) {
    const base=h('div',{class:'sm-stick','aria-label':'Steer'},knob);
    const steer=(e: PointerEvent)=>{
      if (e.pointerId!==joystick) return;
      const r=base.getBoundingClientRect();
      let x=e.clientX-r.left-r.width/2, y=e.clientY-r.top-r.height/2;
      const magnitude=Math.max(Math.hypot(x,y),r.height*.36);
      sx=x/magnitude; sy=y/magnitude; knob.style.transform='translate('+20*sx+'px,'+20*sy+'px)';
      update();
    };
    hold(base,e=>{joystick=e.pointerId;steer(e);},e=>{
      if (e.pointerId===joystick) { joystick=-1; sx=sy=0; knob.style.transform=''; }
    });
    base.addEventListener('pointermove',steer,opts); strip.append(base);
  }
  const triggers = buttons.map((name,i)=>{
    const b = h('button', { type:'button', 'data-trigger': i, title:name+' · '+(i?String(i+1):'Space') },name);
    hold(b,e=>touches.set(e.pointerId,1<<i),e=>touches.delete(e.pointerId));
    b.addEventListener('click',e=>{ if (e.detail===0 && enabled()) state.press|=1<<i; },opts);
    strip.append(b); return b;
  });
  return {
    state,
    clear() {
      player=joystick=-1; touches.clear(); keys.clear(); pad=sx=sy=px=py=0;
      Object.assign(state,neutral()); knob.style.transform='';
    },
    paint(names:string[], echo:number) {
      triggers.forEach((b,i)=>{
        if (b.textContent!==names[i]) b.textContent=names[i];
        b.classList.toggle('held', !!(state.held & 1<<i));
        b.classList.toggle('echo', !!(echo & 1<<i));
      });
    },
  };
}
