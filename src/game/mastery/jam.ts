/** We Be Jammin' · the Observer's orbital display. Multiple ships can be
 * protected with one pulse. Interceptions use the moving satellite's actual
 * radius, including during the brief active tail of the pulse. */
import { clamp, seconds, type Brush, type Factory } from './station';
import { dot, glow, line, panel, poly, text } from './art';
import { cue, layer, noise, shade, tau } from '../../ui/mastery/rigArt';

const ORBIT = 202, RANGE = 99, CRUISE = 68;
const sky = '#071329', ice = '#7decff', coral = '#ff756b', sun = '#ffd277';
type Point = {x:number; y:number};
type Ship = Point & { angle:number; radius:number; red:boolean; ambit:number; hp:number; timer:number; fast:boolean };
type Missile = Point & { from:Ship; to:Ship; time:number; age:number; arc:number; heading:number };
type Spark = Point & { age:number; color:string };
const distance = (a: Point, b: Point) => Math.hypot(a.x-b.x,a.y-b.y);
const place = (a: number, d: number): Point => ({ x:240+Math.cos(a)*d, y:250+Math.sin(a)*d });

/** Globe painting, camera locked above the equator. */
function globe(c: Brush) {
  const rnd = noise(6173);
  c.fillStyle = shade(c,0,540,'#010819','#10294b','#030a1c');
  c.fillRect(0,0,480,540);
  for (let i=0; i<450; i++) {
    const x = rnd()*480, y = rnd()*540;
    dot(c,x,y,.2+rnd()*.9,i%5 ? '#bddeffaa':'#ffdb98');
    if (!(i%29)) glow(c,x,y,6,'#9bd2ffb3');
  }
  glow(c,240,250,175,'#48d1ff');
  c.translate(240,250);
  dot(c,0,0,111,'#105ea1','#84eeff',3);
  c.save();
  c.clip(); c.lineJoin='round';
  // Shelf, coastline and storm fronts. Contours are generated only once.
  for (const [u,v,r] of [[-51,-62,51],[-11,43,37],[95,7,46],[-86,34,13],[9,-90,27]]) {
    const points:number[]=[];
    for (let i=0;i<93;i++) {
      const a = i*tau/93;
      const d = r*(.9+.21*Math.cos(5*a)+.1*Math.sin(12*a)+(rnd()-.5)*.16);
      points.push(u+d*Math.cos(a),v+1.3*d*Math.sin(a));
    }
    poly(c,points,'#379588','#298cb7',8);
    poly(c,points,'#439f91','#a3c2a2',1.4);
    for (let j=0;j<25;j++) {
      const a = rnd()*tau, d = rnd()*r*.76;
      const x = u+d*Math.cos(a), y = v+d*Math.sin(a), w = 1+r*rnd()*.19;
      poly(c,[x-w,y+w,x,y-w,x+w,y+w*.7],'#316b7b');
      poly(c,[x-w,y+w,x,y-w,x,y],'#8fba96');
    }
  }
  for (let i=0;i<120;i++) {
    const x = rnd()*242-121, y = rnd()*196-96, w = rnd()*35+10;
    c.save(); c.translate(x,y); c.rotate(Math.sin(x*.045+y*.03)*.37);
    poly(c,[0,0,w*.3,-2,w*.44,-1.5,w*.69,-3,w,0,w*.32,1],'#d6fcff87');
    if (i%3) line(c,w*.45,2,w*1.12,2.3,'#efffff66',1);
    c.restore();
  }
  const night = c.createRadialGradient(-64,-87,12,-44,-59,183);
  night.addColorStop(0,'#b3ffff69'); night.addColorStop(.55,'#0b3a764c'); night.addColorStop(.85,'#030b27e6'); night.addColorStop(1,'#071328');
  c.fillStyle = night; c.fillRect(-112,-112,224,224);
  for (let i=0;i<76;i++) {
    const x = 97*rnd(), y = 104*rnd();
    dot(c,x,y,.8,'#ffdb9977');
  }
  c.restore();
  c.beginPath(); c.arc(0,0,110,3,4.9); c.strokeStyle = '#cdffff'; c.lineWidth = 3; c.stroke();
  glow(c,-72,-86,27,'#ecfffa');
  for (let i=0;i<8;i++) {
    c.rotate(tau/8);
    poly(c,[ORBIT-5,0,ORBIT,-3,ORBIT+5,0,ORBIT,10],'#90e1ffcc');
  }
  c.setLineDash([3,5]);
  dot(c,0,0,ORBIT,'','#b1eaff99',1.5);
  dot(c,0,0,151,'','#84b7ff77',1);
}

function token(c: Brush, s: Ship, threat: boolean) {
  c.save(); c.translate(s.x,s.y);
  const color = s.red ? coral : ice;
  if (!s.hp) {
    c.globalAlpha = .66;
    dot(c,0,0,13,sky,'#778397');
    line(c,-5,-5,5,5,'#c8daec',2); line(c,5,-5,-5,5,'#c8daec',2);
    c.restore(); return;
  }
  if (s.fast) for (let i=0;i<9;i++) {
    c.save(); c.rotate(tau*i/9); poly(c,[-5,-14,0,-23,5,-14],sun); c.restore();
  }
  dot(c,0,0,18,sky,'#031027',1);
  if (threat) {
    c.setLineDash([5,4]); dot(c,0,0,21,'','#ff8d51',2); c.setLineDash([]);
  }
  for (let k=0; k<3;k++) {
    c.beginPath(); c.arc(0,0,15,-1.5+tau*k/3,-1.64+tau*(k+1)/3);
    c.strokeStyle = k<s.hp ? color : '#30425f'; c.lineWidth=3; c.stroke();
  }
  if (s.ambit===0) {
    poly(c,[-10,1,-4,1,-2,-6,4,-6,5,1,10,1,5,7,-6,7],color);
    line(c,-7,0,-4,0,color,3);
  } else if (s.ambit===1) {
    panel(c,-9,0,18,7,color,'',3); panel(c,-6,-6,9,7,color,'',2); line(c,0,-5,9,-8,color,2.4);
  } else if (s.ambit===2) poly(c,[0,-10,11,5,2,1,0,8,-2,1,-11,5],color);
  else poly(c,[0,-11,8,8,0,4,-8,8],color);
  c.restore();
}

function observer(c: Brush, pos: Point, angle: number, speed: number, charge: number, pulse: number, still: boolean) {
  c.save(); c.translate(pos.x,pos.y);
  c.setLineDash([6,5]); dot(c,0,0,RANGE,charge===1 ? '#ffc14a13':'',charge===1 ? '#ffde84cb':'#ffd79144',2); c.setLineDash([]);
  if (pulse) dot(c,0,0,still ? RANGE : RANGE*(1-pulse/14),'#ffdb8840',sun,3);
  c.rotate(angle+Math.PI/2);
  if (!still && Math.abs(speed-CRUISE)>3) {
    const d = speed>CRUISE ? -1 : 1;
    poly(c,[0,-6,d*(19+Math.abs(speed-CRUISE)*.18),0,0,6],ice);
  }
  dot(c,0,0,22,sky,'#835a3a',2.5);
  c.beginPath(); c.arc(0,0,22,-Math.PI/2,-Math.PI/2+tau*charge);
  c.strokeStyle = sun; c.lineWidth=3; c.stroke();
  for (const j of [-1,1]) {
    panel(c,-8,j*12-5,16,10,'#3260ac',ice,1);
    line(c,-2,j*7,-2,j*16,ice,1); line(c,3,j*7,3,j*16,ice,1);
  }
  panel(c,-6,-7,12,14,sun,'',2);
  poly(c,[10,0,17,-7,17,7],'#ffefe6'); dot(c,9,0,2,'#fff');
  c.restore();
}

export const create: Factory = ({ mode, random, sound }) => {
  const ships: Ship[] = [], shots: Missile[] = [], sparks: Spark[] = [];
  let angle = -Math.PI/2, speed = CRUISE, pos = place(angle,ORBIT);
  let recharge = 0, cooldown = 1, pulse = 0, caught = 0, jams = 0, lost = 0, kills = 0;
  let spawn = 480, pointer:Point|undefined, dragged = false, message = '', toast = 0;
  let skyArt: HTMLCanvasElement|undefined;
  const alive = (red:boolean) => ships.filter(s => !!s.hp && s.red===red);
  const add = (a:number,red:boolean,ambit:number,timer:number,fast=false) => {
    const radius = ambit>=2 ? 151 : 110;
    ships.push({ ...place(a,radius), angle:a, radius, hp:3, red, ambit, timer, fast });
  };
  const spark = (p:Point,color:string) => sparks.push({ x:p.x, y:p.y, color, age:0 });
  for (let i=0;i<8;i++) {
    const a = i*tau/8 - Math.PI/2, red = i%2===1;
    const layer = Math.floor(i/2)%2, time = 34+i*41;
    add(a,red,layer,time); add(a,red,layer+2,time+305);
  }
  function reinforce(t:number) {
    const attackers = alive(true);
    if (attackers.length>=30) return;
    const fast = t>=45 && attackers.filter(e=>e.fast).length<2 && random()<.15;
    const ambit = fast ? 2 : Math.floor(random()*4);
    for (let i=0;i<40;i++) {
      const a = random()*tau, loc = place(a,ambit>=2?151:110);
      if (ships.every(s => distance(loc,s) >= (s.red || !s.hp ? 37 : 66))) {
        add(a,true,ambit,60,fast); spark(loc,coral); return;
      }
    }
  }
  return {
    tick:0, left:seconds(mode,360,150)*60, score:0, done:false,
    buttons:['Jam','Slow','Fast'], status:'Tap to jam orange missiles',
    get stats(): [string,number][] { return [['Jammed',jams],['Downed',kills],['Saved',8-lost]]; },
    step(k) {
      this.left--; this.score = Math.floor(this.tick/60);
      const t = this.tick/60;
      if (toast) toast--;
      if (recharge) recharge--;
      let power = k.dx || Number(!!(k.held&4))-Number(!!(k.held&2)), jam = !!(k.press&1);
      if (k.tap) { pointer = {x:k.x,y:k.y}; dragged = false; }
      if (pointer) {
        if (distance(k,pointer)>8) dragged = true;
        if (dragged) power = clamp((k.x-pointer.x)/75,-1,1);
        if (!k.down) { jam ||= !dragged; pointer = undefined; }
      }
      speed = clamp(speed+(power ? 3*power : clamp(CRUISE-speed,-.85,.85)),22,247);
      angle += speed/(60*ORBIT); pos = place(angle,ORBIT);
      if (jam && !recharge && !pulse) {
        pulse = 12; caught = 0; sound('shield');
      }
      for (let i=sparks.length-1;i>=0;i--) if (++sparks[i].age>24) sparks.splice(i,1);
      if (--spawn<=0) {
        reinforce(t); spawn = Math.max(120,600-4*t);
      }
      for (let i=ships.length-1;i>=0;i--) {
        const s = ships[i];
        if (!s.hp) { if (s.red) ships.splice(i,1); continue; }
        if (--s.timer>0) continue;
        const possible = alive(!s.red);
        if (!possible.length) { s.timer = 60; continue; }
        const to = possible[Math.floor(random()*possible.length)];
        // Follow the short arc around the globe. Even surface-to-surface
        // ordnance must pass through the satellite's interception belt.
        const arc = (to.angle-s.angle+tau*2.5)%tau-tau*.5;
        const length = Math.hypot(Math.abs(arc)*146,84);
        const flight = (2+length/31+1.4*Math.abs(to.ambit-s.ambit))*48;
        const time = Math.round(flight*(s.red?1.5:1)/(s.fast?2:1));
        shots.push({x:s.x,y:s.y,from:s,to,time,age:0,arc,heading:0});
        s.timer = Math.round((s.red ? 10 : 12)*60+random()*300);
        if (s.red) s.timer = Math.round(s.timer/(1+t/60));
      }
      for (let i=shots.length-1;i>=0;i--) {
        const m = shots[i], {from,to} = m;
        if (!to.hp) { shots.splice(i,1); continue; }
        const part = ++m.age/m.time;
        const radius = from.radius+(to.radius-from.radius)*part+43*Math.sin(Math.PI*part);
        const next = place(from.angle+m.arc*part,radius);
        m.heading = Math.atan2(next.y-m.y,next.x-m.x);
        m.x = next.x; m.y = next.y;
        if (pulse && from.red && distance(pos,m)<=RANGE) {
          spark(m,sun); caught++; jams++;
        } else if (part>=1) {
          if (!--to.hp) {
            if (to.red) kills++; else lost++;
            sound('explosion');
          } else if (!to.red) sound('impact');
          spark(to,from.red?coral:ice);
        } else continue;
        shots.splice(i,1);
      }
      if (pulse && --pulse===0) {
        recharge = cooldown = (caught ? 60 : 180)+lost*12;
        toast = 50; message = caught ? 'JAMMED ×'+caught : 'MISSED';
        sound(caught ? 'confirm' : 'deny');
      }
      this.status = pulse ? 'Pulse live' : recharge ? 'Charging · '+(recharge/60).toFixed(1)+'s'
        : shots.some(m=>m.from.red && distance(m,pos)<=RANGE) ? 'In range · Jam now' : 'Jam orange missiles in the ring';
      this.done = lost===8;
    },
    intro(c,p) {
      skyArt ??= layer(480,540,2,globe);
      // A close pass over the terminator, then pull out to acquire targets.
      const rise = cue(p,0,.79), z = 1+2.5*(1-rise);
      c.save();
      c.translate(240,250+300*(1-rise));
      c.rotate(.27*(rise-1));
      c.scale(z,z); c.translate(-240,-250);
      c.drawImage(skyArt,0,0,480,540);
      const phase = angle-4.2*(1-cue(p,0,.92));
      for (const [i,s] of ships.entries()) {
        c.save();
        const at = .24+i*.026, lock = cue(p,at,at+.18);
        c.globalAlpha = lock;
        token(c,s,false);
        if (lock<1) {
          c.globalAlpha *= 1-lock;
          dot(c,s.x,s.y,48-31*lock,'',s.red?coral:ice,3);
        }
        c.restore();
      }
      for (let i=1;i<28;i++) {
        const q = place(phase-.036*i,ORBIT);
        c.globalAlpha = (1-i/28)*(1-cue(p,.7,.9)); dot(c,q.x,q.y,3,ice);
      }
      c.globalAlpha=1;
      observer(c,place(phase,ORBIT),phase,CRUISE+160*(1-rise),rise,0,false);
      c.restore();
      if (p>.84) {
        c.save(); c.globalAlpha = cue(p,.84,1);
        this.paint(c,false); c.restore();
      }
    },
    paint(c,reduced) {
      skyArt ??= layer(480,540,2,globe);
      c.drawImage(skyArt,0,0,480,540);
      const targets = new Set(shots.filter(m=>m.from.red).map(m=>m.to));
      for (const s of ships) token(c,s,targets.has(s));
      for (const m of shots) {
        const enemy = m.from.red;
        const color = enemy ? m.age/m.time>.72 ? '#ff5535' : '#ffac38' : ice;
        c.save(); c.translate(m.x,m.y); c.rotate(m.heading);
        c.globalAlpha = enemy ? 1 : .7;
        c.setLineDash([3,4]); line(c,0,0,-Math.min(55,distance(m,m.from)),0,color,1.5); c.setLineDash([]);
        if (enemy) glow(c,0,0,13+8*m.age/m.time,color);
        poly(c,[-7,-3,3,-3,m.from.fast ? 12 : 8,0,3,3,-7,3],color,sky,1);
        line(c,-5,0,3,0,'#fff',1.6); c.restore();
      }
      observer(c,pos,angle,speed,1-recharge/cooldown,pulse,reduced);
      for (const s of sparks) {
        c.save(); c.globalAlpha = 1-s.age/25;
        dot(c,s.x,s.y,reduced?14:5+s.age,'',s.color,3);
        glow(c,s.x,s.y,28,s.color); c.restore();
      }
      if (toast) {
        panel(c,175,232,130,36,sky, caught ? sun:coral);
        text(c,message,240,251,18,caught ? sun:coral);
      }
      panel(c,0,0,480,22,'#030d1dce','',0);
      text(c,'FLEET  '+(8-lost)+'/8',13,13,15,ice,'left');
      text(c,jams+' JAMMED',467,13,15,sun,'right');
      panel(c,0,485,480,55,sky,'',0);
      text(c,'SLOW',12,513,16,'#aecbea','left');
      text(c,'FAST',468,513,16,'#aecbea','right');
      panel(c,73,508,334,10,'#29486b');
      const x = 73+334*(speed-22)/225;
      panel(c,73,508,Math.max(1,x-73),10,sun);
      line(c,141,504,141,522,ice,2); dot(c,x,513,7,'white',sun);
    },
  };
};
