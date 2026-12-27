import { CHARGE, OPENING, WIDTH, type Run, type Segment } from '../../game/mastery/engine';
import { abyss, box, cue, dot, layer, light, line, noise, poly, setPainting, shade, strata, tau, type Brush } from './rigArt';

const cx = WIDTH/2;
const green = '#4dffca', orange = '#ffb741', red = '#ff485e', icy = '#99efff';

// All motion cues except the actual window and beam progress can be suppressed.
function spray(c: Brush, x: number, y: number, age: number, color: string, big = false) {
  if (age > 1) return;
  const rand = noise(777);
  c.save();
  c.globalAlpha = 1-age*age;
  for (let j=0; j<(big ? 60 : 7); j++) {
    const a = rand()*4.4-.65, d = (rand()*.7+.3)*(big ? 183 : 30);
    const dx = Math.cos(a)*d, dy = -Math.sin(a)*d;
    const u = x+dx*age, v = y+dy*age+d*.9*age*age;
    line(c,j%3 ? color : '#fff2ce',rand()*(big?4:2)+.6,u,v,u-dx*.055,v-dy*.055);
  }
  c.restore();
}

function jaw(c: Brush, h: number, tone: string, active: boolean, locked: boolean) {
  poly(c,abyss,0,0,-22,0,-31,10,-31,h-10,-22,h,0,h);
  poly(c,'#506686',-3,2,-16,2,-23,10,-23,h-10,-15,h-2,-3,h-2);
  poly(c,'#abc0d4',-3,2,-16,2,-23,10,-20,11,-14,6,-3,6);
  poly(c,'#243652',-3,6,-14,6,-20,12,-20,h-11,-11,h-6,-3,h-6);
  box(c,'#071224',-17,11,8,h-22);
  for (let i=14; i<h-11; i+=6) box(c,'#51617c',-16,i,5,2);
  box(c,tone,-4,1,4,h-2);
  if (active || locked) {
    box(c,'#ffffffb0',-1.3,1,1.3,h-2);
    light(c,-2,h/2,27,tone+'73');
    if (active) {
      // Sight teeth, always outside the physical gap.
      const mid = h/2;
      poly(c,abyss,-28,mid-12,-10,mid-12,-3,mid,-10,mid+12,-28,mid+12);
      poly(c,tone,-25,mid-8,-12,mid-8,-5,mid,-12,mid+8,-25,mid+8,-18,mid);
    } else {
      const h2 = Math.min(12,h*.23);
      for (const y of [4,h-h2-4]) box(c,tone,-7,y,4,h2);
    }
  }
}

// A fixed cheek plate at either edge of the rack signals the next lock.
// Checks and crosses distinguish locked states even without colour.
function plate(c: Brush, h: number, tone: string, active: boolean, locked: boolean, aligned: boolean) {
  box(c,abyss,0,0,11,h);
  box(c,'#35435b',1,1,8,h-2);
  box(c,'#a1a8bb',7,1,2,h-2);
  poly(c,abyss,0,-1,15,-1,24,8,24,h-8,15,h,0,h);
  box(c,tone,2,3,3,h-6);
  const y = h/2;
  if (locked) {
    if (aligned) {
      line(c,tone,3,8,y-1,13,y+4); line(c,tone,3,12,y+4,20,y-5);
    } else {
      line(c,tone,3,9,y-5,19,y+5); line(c,tone,3,9,y+5,19,y-5);
    }
  } else if (active) poly(c,tone,9,y-8,20,y,9,y+8);
  else dot(c,'#55647d',13,y,3);
}

function gate(c: Brush, rock: HTMLCanvasElement, s: Segment, h: number, active: boolean, age: number) {
  const tone = s.locked ? s.clear ? green : red : active ? s.clear ? green : orange : '#6582a7';
  for (const dir of [1,-1]) {
    const edge = cx + dir*(s.x-cx)-OPENING/2;
    c.save();
    if (dir<0) { c.translate(WIDTH,0); c.scale(-1,1); }
    c.drawImage(rock,edge-360,0,360,h);
    if (active) {
      box(c,tone+'16',0,0,edge,h);
      box(c,tone,0,0,edge,2); box(c,tone,0,h-2,edge,2);
      box(c,'#fffdda9c',0,0,edge,.9);
    } else if (s.locked) {
      box(c,tone+'18',0,0,edge,h);
      box(c,tone+'b0',0,h-1.4,edge,1.4);
    }
    c.save(); c.translate(edge,0);
    jaw(c,h,tone,active,s.locked);
    if (age<1) spray(c,-5,h/2,age,tone);
    c.restore();
    plate(c,h,tone,active,s.locked,s.clear);
    c.restore();
  }
}

function lance(c: Brush, run: Run, top: number, target: number, row: number, t: number, still: boolean) {
  const y = top*.73, h = target-y, r = run.beamW/2;
  const {shot, shotTick, hit} = run, burst = shot==='blast', struck = shot==='hit';
  const color = struck ? red : '#ffbd4a', finish = hit<0 ? target : top+row*hit+3;
  const charge = shot==='charge' ? shotTick/CHARGE : 0;
  const beam = shot==='fire' ? 1 : burst || struck ? Math.max(0,1-shotTick/18) : 0;
  const pulse = .5+.5*Math.sin(t*5);
  c.save();
  box(c,'#55deff22',cx-r,y,2*r,h);
  for (const sign of [-1,1]) {
    const x = cx+sign*r;
    box(c,'#00182c9e',x-1.6,y,3.2,h);
    c.setLineDash([6,4]); c.lineDashOffset = -t*24;
    line(c,icy,1.5,x,y,x,target);
  }
  c.restore();
  // Impact locator on the ore seam.
  c.strokeStyle = '#eaffff'; c.lineWidth = 1.6;
  for (let i=0;i<4;i++) {
    const a = i*tau/4 + t*.6;
    c.beginPath(); c.arc(cx,target,17+pulse,a,a+1); c.stroke();
  }
  dot(c,'white',cx,target,2.7);
  light(c,cx,top*.27,12+8*pulse,'#56faff91');
  light(c,cx,y,23+43*charge+37*beam,color+'e8');
  box(c,'#ffedac',cx-r,y-2,2*r,2);
  if (charge) {
    dot(c,'#fffaf3',cx,y,r*charge);
    if (!still) for (let i=0;i<24;i++) {
      const a = i*2.4, l = (60+i)*((1+i*.32-charge)%1);
      line(c,'#ffe5b5',1.3,cx+Math.cos(a)*l,y+Math.sin(a)*l,cx+Math.cos(a)*l*.7,y+Math.sin(a)*l*.7);
    }
  }
  if (beam) {
    const l = run.beam * (finish-y), w = Math.max(.5,r*beam);
    box(c,'#ff6a1926',cx-w*3,y,w*6,l);
    box(c,color+'7e',cx-w*1.6,y,w*3.2,l);
    box(c,color,cx-w,y,w*2,l);
    box(c,'#fffccf',cx-w*.65,y,w*1.3,l);
    box(c,'white',cx-w*.33,y,w*.66,l);
    light(c,cx,y+l,55,color); dot(c,'#fff',cx,y+l,w);
  }
  if (burst || struck) {
    if (!still) {
      const age = shotTick/50;
      if (age<1) {
        c.save(); c.globalAlpha = (1-age)**2;
        light(c,cx,finish,112,color);
        c.beginPath(); c.arc(cx,finish,18+age*135,0,tau);
        c.strokeStyle = color; c.lineWidth = 6-5*age; c.stroke(); c.restore();
        spray(c,cx,finish,age,burst ? icy : red,true);
      }
    }
    const u = Math.max(top*.88,finish-(still ? 34 : 14+shotTick*.63));
    const label = burst ? '+'+run.gain : 'CLIPPED';
    c.font = '900 italic 25px "DC Display",sans-serif';
    c.textAlign = 'center'; c.lineJoin = 'round'; c.lineWidth = 7;
    c.strokeStyle = abyss; c.strokeText(label,cx,u); c.fillStyle = burst ? '#fff7b8':'#ff97a2'; c.fillText(label,cx,u);
  }
}

export function createRig(canvas: HTMLCanvasElement, offshore=false) {
  const c = canvas.getContext('2d', { alpha: false })!;
  let sky: HTMLCanvasElement | undefined;
  let rock: HTMLCanvasElement[] = [];
  function dispose() {
    if (sky) sky.width=0;
    for (const stratum of rock) stratum.width=0;
    sky = undefined; rock = [];
  }
  function paint(run: Run, nowMs: number, reducedMotion = false, progress = 1, ghost?: Run) {
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (!cw || !ch) return;
    const dpr = Math.min(2,window.devicePixelRatio || 1,1100/cw,1350/ch);
    const w = Math.round(cw*dpr), h = Math.round(ch*dpr), density = w/WIDTH;
    const height = h/density;
    const top = Math.min(115,height*.2), pit = height - Math.min(100,height*.17);
    if (!sky || canvas.width !== w || canvas.height !== h) {
      dispose();
      canvas.width = w; canvas.height = h;
      // Supersample the opening close-up even on a 1× screen. Bound the
      // surface for unusually tall browser windows.
      const skyScale = Math.max(density,Math.min(2.25,1536/height));
      sky = layer(WIDTH,height,skyScale,q => setPainting(q,height,top,pit,offshore));
      rock = Array.from({length:5},(_,i) => layer(360,100,Math.max(1,density),q => strata(q,i)));
    }
    const t = reducedMotion ? 0 : nowMs*.001;
    const p = reducedMotion ? 1 : progress;
    const row = (pit-top)/run.segments.length;
    c.setTransform(density,0,0,density,0,0);
    c.save();
    if (p<1) {
      // Open on the sun behind the gantry. Follow the emitter down the
      // shaft while each pair of jaws travels to its starting position.
      const zoom = 1+2.15*(1-cue(p,.05,.78));
      const focus = 103+97*cue(p,0,.44);
      c.translate(focus*(1-zoom),0); c.scale(zoom,zoom);
    }
    c.drawImage(sky,0,0,WIDTH,height);
    for (let i=0;i<run.segments.length;i++) {
      const s = run.segments[i];
      const start = .27+.37*i/run.segments.length;
      const glide = cue(p,start,start+.24);
      const jaw = glide===1 ? s : { ...s, x:s.x+(1-glide)*((i%2?45:355)-s.x) };
      c.save(); c.translate(0,top+i*row);
      gate(c,rock[i%rock.length],jaw,row-2,i===run.cursor,s.locked && !reducedMotion ? (run.tick-s.lockedAt)/18 : 1);
      // Violet marks belong to the previous operator. Never project a lock
      // from a different shaft onto the current set of jaws.
      const echo=ghost?.blasts===run.blasts && ghost.segments[i];
      if (echo && echo.locked && run.shot==='aim') {
        const age=ghost!.tick-echo.lockedAt;
        const color='#d5a4ff';
        const x=WIDTH-34, y=row*.5;
        poly(c,abyss,x-8,y,x,y-10,x+8,y,x,y+10);
        poly(c,color,x-5,y,x,y-7,x+5,y,x,y+7);
        if (age<20 && !reducedMotion) {
          c.globalAlpha=(1-age/20)*.8;
          for(const dir of [-1,1]){
            const edge=echo.x+dir*OPENING/2;
            line(c,color,2,edge,5,edge,row-7);
          }
        }
      }
      c.restore();
    }
    if (!reducedMotion) for (let i=0;i<31;i++) {
      const y = height-(t*(18+i%7*5)+i*107)%height;
      const x = (i*117)%WIDTH+Math.sin(i+t)*6;
      box(c,y<pit ? '#ffab5499':'#98f5ffff',x,y,1.4,2.6);
    }
    lance(c,run,top,pit+(height-pit)*.33,row,t,reducedMotion);
    if (p<1) {
      const y = top*.73+cue(p,.25,.96)*(height-top*.73);
      c.globalAlpha = cue(p,.16,.29)*(1-cue(p,.82,.96));
      box(c,shade(c,y-34,34,'#3bd8ff00','#49f0ff44'),0,y-34,400,34);
      line(c,'#acffff',1.7,0,y,400,y); light(c,cx,y,35,'#a6ffff');
      if (p>.74) light(c,cx,pit+(height-pit)*.33,58,'#94fdff');
    }
    c.restore();
  }
  return { paint, dispose };
}
