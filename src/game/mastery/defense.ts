/** Last Line of Defense · four moving ambits share a single cannon. */
import { clamp, seconds, type Brush, type Factory } from './station';
import { dot, glow, line, panel, poly, text } from './art';
import { cue, layer, noise, shade, tau } from '../../ui/mastery/rigArt';

const ink = '#06142b', gold = '#ffd473', red = '#fc5449', pearl = '#fff0cb', blue = '#8beaff';
const classes = [
  { name:'Battleship',     range:29, speed:110, value:30,  hp:3 },
  { name:'Stealth bomber', range:33, speed:90,  value:20,  hp:3 },
  { name:'Tank',           range:38, speed:72,  value:10,  hp:3 },
  { name:'Cruiser',        range:55, speed:58,  value:100, hp:12 },
  { name:'Command ship',   range:27, speed:0,   value:200, hp:12 },
];
const labels = ['SPACE','AIR','LAND','WATER'];
const lanes = [67,187,313,429];
type Target = { kind:number; lane:number; x:number; y:number; hp:number; age:number; hurt:number; hidden:boolean };
type Burst = { x:number; y:number; age:number; points:number };

function front(c: Brush) {
  const rnd = noise(4434);
  c.fillStyle = shade(c,0,338,'#020819','#0a204d','#255780','#dc7971','#ffa35c','#fdb269');
  c.fillRect(0,0,480,540);
  for (let i=0;i<150;i++) dot(c,480*rnd(),110*rnd(),.3+rnd(),i%2 ? '#c5eaffb3' : '#ffddc577');
  // Orbital horizon, sunset and blast-lit clouds.
  glow(c,342,105,82,'#a8f3ff');
  dot(c,240,826,741,'#2a5d8e','#59aaff',5);
  dot(c,240,826,737,'#194379','#ccf9ff',2);
  glow(c,344,92,26,'#ffffff');
  glow(c,112,219,86,'#ffbf67'); dot(c,112,219,20,pearl);
  for (let i=0;i<37;i++) {
    const x = rnd()*510-70, y = 128+rnd()*101, w = 24+rnd()*67;
    poly(c,[x,y,x+w*.23,y-6,x+w*.48,y-4,x+w*.58,y-10,x+w*.71,y-5,x+w,y],'#e4ad9a70');
    line(c,x+w*.24,y-1,x+w,y-1,'#ffd8ad6e',1.5);
  }
  for (let i=0;i<3;i++) {
    for (let x=-50;x<520;x+=42) {
      const y = 201+i*25+rnd()*26;
      poly(c,[x,273,x+46,y,x+105,273],['#91506a','#5f365b','#3a2a4e'][i]);
      poly(c,[x+12,260,x+46,y,x+40,239],'#ffd09844');
    }
  }
  c.fillStyle = shade(c,244,112,'#4a2a54','#a54a52','#fc9957');
  c.fillRect(0,244,480,118);
  for (let x=0;x<480;x+=17) {
    const y = 256+rnd()*55;
    panel(c,x,y,18,344-y,'#362847','',0);
    line(c,x+3,y,x+3,y-15,'#503658',2);
    dot(c,x+3,y-15,1.4,red);
    for (let j=0;j<3;j++) line(c,x+3,y+9+j*6,x+11,y+9+j*6,'#ff9e5d',2);
  }
  poly(c,[0,305,47,284,122,315,225,306,334,288,411,311,480,285,480,333,0,333],'#232840');
  c.fillStyle = '#171f33'; c.fillRect(0,332,480,36);
  for (let x=0;x<480;x+=25) {
    line(c,x,346,x+19,346,'#6d5460',2);
    line(c,x+12,330,x+16,336,'#ff9a5d',3);
  }
  c.fillStyle = shade(c,365,132,'#5baac0','#136089','#16315b','#09192d');
  c.fillRect(0,365,480,132);
  for (let i=0;i<130;i++) {
    const x = 480*rnd(), y = 379+117*rnd(), w = 26*rnd()+8;
    poly(c,[x,y,x+w*.58,y-3,x+w,y,x+w/2,y+2],i%4?'#90e4ff33':'#f0fff177');
  }
  for (let i=0;i<4;i++) panel(c,0,i*121,480,3,ink,'',0);
}

function fronts(c: Brush) {
  for (let i=0;i<4;i++) {
    const y = i*121;
    poly(c,[0,y,84,y,74,y+23,0,y+23],ink);
    text(c,labels[i],9,y+13,15,blue,'left');
    const sign = i%2 ? -1:1;
    const x = 66-sign*2;
    poly(c,[x,y+9,x+sign*5,y+13,x,y+17],gold);
  }
}

function drawUnit(c: Brush, t: Target, still:boolean) {
  const { kind, hurt, hidden, x, y, hp } = t;
  c.save(); c.translate(x,y);
  if (hidden) c.globalAlpha=.3;
  if (kind===4) {
    // Command ships warp to a new location after each appearance.
    glow(c,0,0,41,'#ffaf30');
    dot(c,0,0,28,'',gold,1.3);
  }
  c.save(); c.scale(t.lane%2?-1:1,1);
  const hull = hurt ? '#ffffe8' : red;
  if (kind===2) {
    panel(c,-34,1,66,17,'#324360',ink,4);
    for (let i=0;i<6;i++) dot(c,-26+i*10.5,9,5,'#536582',ink,2);
    poly(c,[-37,-8,12,-9,31,-3,34,4,-35,4],hull,ink,2);
    line(c,-28,-5,-7,-5,pearl,2);
    line(c,5,-14,38,-18,ink,8); line(c,5,-15,38,-19,'#abc3d1',3);
    poly(c,[-20,-9,-15,-21,4,-21,12,-9],hull,ink,2);
    panel(c,-11,-17,8,4,blue,'',1);
  } else if (kind===3) {
    poly(c,[-48,-6,-6,-8,15,-13,54,-12,37,14,-42,14],hull,ink,2);
    poly(c,[-43,4,35,4,48,-7,36,12,-41,12],'#7f2b3d');
    line(c,-44,2,36,2,pearl,3);
    poly(c,[-34,-8,-27,-18,16,-18,26,-10],pearl,ink,2);
    panel(c,-18,-29,15,14,hull,ink,2); line(c,-11,-32,-11,-40,ink,3);
    line(c,-17,-25,-4,-25,ink,3); line(c,10,-16,37,-21,ink,5);
    for (let i=-48;i<40;i+=17) poly(c,[i,16,i+6,10,i+22,16,i+4,17],blue);
  } else {
    const boost = still ? 0 : Math.sin(t.age*.58)*4;
    for (const j of [-1,1]) {
      poly(c,[-17,j*5,-36-boost,j*9,-17,j*11],'#ffa33b');
      poly(c,[-15,j*6,-31-boost,j*8,-15,j*10],'#ffffdd');
    }
    if (kind===1) {
      poly(c,[-31,-24,28,0,-31,22,-14,0],hull,ink,2);
      poly(c,[-26,16,-15,1,24,1],ink);
      line(c,-21,-17,-6,-9,pearl,3);
    } else {
      poly(c,[-19,-13,0,-13,27,0,1,13,-19,13,-13,0],hull,ink,2);
      poly(c,[-18,-10,-12,-18,0,-18,10,-10],pearl,ink,2);
    }
    poly(c,[-18,-7,4,-7,31,0,4,7,-18,7],kind===4 ? gold : pearl,ink,2);
    poly(c,[-16,2,24,2,4,6,-17,6],'#97777b');
    panel(c,-7,-5,13,6,blue,ink,1);
  }
  c.restore();
  if (!hp) { c.restore(); return; } // Intro flyby.
  const yBar = kind===3 ? -45 : -31;
  panel(c,-24,yBar,48,7,ink,'',2);
  const w = 44/classes[kind].hp;
  for (let i=0;i<hp;i++) panel(c,-22+w*i,yBar+2,w-1,3,kind===4 ? gold:'#ff9670','',0);
  if (hidden) {
    c.globalAlpha = 1;
    c.setLineDash([4,4]); dot(c,0,0,30,'','#f5ebdb',2);
  }
  c.restore();
}

function flare(c: Brush, b: Burst, still:boolean) {
  const u = b.age/39;
  c.save(); c.translate(b.x,b.y);
  c.globalAlpha = 1-u*u;
  glow(c,0,0,still ? 26 : 52*(1-u),gold);
  if (!still) for (let i=0;i<13;i++) {
    c.rotate(tau/13);
    const d = (i%2 ? 57:39)*u;
    line(c,d,0,d+11,0,i%2 ? gold:pearl,3);
  }
  const label = (b.points>0 ? '+' : '') + b.points;
  c.font = '900 21px "DC Display",sans-serif'; c.textAlign = 'center'; c.textBaseline='middle';
  const y = still ? 0 : -24*u;
  c.lineWidth = 5; c.strokeStyle = ink; c.strokeText(label,0,y);
  text(c,label,0,y,21,b.points>0 ? gold:'#ff8091');
  c.restore();
}

export const create: Factory = ({ mode, random, sound }) => {
  const targets:Target[] = [], sparks:Burst[] = [];
  const schedule = [1,144,66,1320,3000], gap = [390,420,360];
  let hp = 10, fired = 0, hits = 0, downed = 0, last = -12, flash = 0;
  let mx=240, my=270, x=240, y=270, shotX=0, shotY=0;
  let art: HTMLCanvasElement|undefined;

  function warp(t:Target) {
    t.lane = Math.floor(random()*4);
    t.x = 65+350*random();
    t.y = lanes[t.lane];
  }
  function aim() {
    // Pick the closest of overlapping targets. The bomber's cloaked
    // silhouette is a tracking aid and never absorbs the player's shots.
    let best: Target | undefined, nearest = Infinity;
    for (const t of targets) {
      if (t.hidden) continue;
      const d = Math.hypot(t.x-x,(t.y-y)*1.14);
      if (d <= classes[t.kind].range+5 && d<nearest) { best=t; nearest=d; }
    }
    return best;
  }

  return {
    tick:0, left:seconds(mode,360,90)*60, done:false, score:0,
    status:'Tap or hold on incoming ships', buttons:['Fire'],
    get stats():[string,string|number][] {
      return [['Downed',downed],['Accuracy',Math.round(100*hits/Math.max(1,fired))+'%'],['Hull',hp+'/10']];
    },
    step(k) {
      this.left--;
      const t = this.tick, elapsed = t/60, ramp = Math.min(3.5,1+elapsed/180);
      if (flash) flash--;
      for (let i=sparks.length-1;i>=0;i--) if (++sparks[i].age>=39) sparks.splice(i,1);
      if (k.tap || k.down || k.x!==mx || k.y!==my) { x = k.x; y=k.y; }
      mx = k.x; my=k.y;
      x = clamp(x+k.dx*7,0,480); y = clamp(y+k.dy*7,0,486);
      for (let i=0;i<5;i++) {
        if (t<schedule[i]) continue;
        const unit = { kind:i, lane:i, hp:classes[i].hp, age:0, hurt:0, hidden:false,
          x:i%2 ? 500 : t===1 ? 38 : -23, y:lanes[i] };
        if (i===4) warp(unit);
        targets.push(unit);
        schedule[i] = i<3 ? t+Math.round(gap[i]*(.76+.48*random())/(1+elapsed/120)) : Infinity;
      }
      for (let i=targets.length-1;i>=0;i--) {
        const s = targets[i], {kind} = s, u = classes[kind];
        s.age++;
        if (s.hurt) s.hurt--;
        if (kind===4) {
          if (!(s.age%149)) warp(s);
          s.hidden = s.age%149>=120;
        } else {
          s.hidden = kind===1 && s.age%127>=84;
          s.x += (kind%2 ? -1 : 1)*u.speed*ramp/60;
          if (kind===3) s.y = lanes[kind]+Math.sin(s.age*.055)*6;
        }
        if (kind===4 ? s.age>=716 : s.x < -u.range || s.x>480+u.range) {
          const damage = kind>=3 ? 3 : 1;
          hp = Math.max(0,hp-damage);
          sparks.push({ x:clamp(s.x,25,455), y:s.y, points:-damage, age:0 });
          flash = 21; sound('alert'); targets.splice(i,1);
          if (kind>=3) schedule[kind]=t+Math.round((kind===3?1320:1080)+random()*600);
        }
      }
      if (hp && ((k.tap || k.press&1) && t-last>=4 || (k.down || k.held&1) && t-last>=12)) {
        fired++; last=t; shotX=x; shotY=y;
        const s = aim();
        if (s) {
          hits++; s.hurt=5; s.hp--;
          if (s.hp) sound('gatling');
          else {
            downed++;
            const points = classes[s.kind].value;
            this.score += points;
            sparks.push({x:s.x,y:s.y,age:0,points});
            if (s.kind>=3) schedule[s.kind]=t+Math.round((s.kind===3?1320:1080)+random()*600);
            targets.splice(targets.indexOf(s),1); sound('explosion');
          }
        } else sound('cannon');
      }
      this.done = hp===0;
      const a = aim();
      this.status = !hp ? 'Perimeter breached' : a ? classes[a.kind].name+' · '+a.hp+(a.hp===1?' hit left':' hits left') :
        flash ? 'Breach · '+hp+' hull left' : targets.some(s=>s.kind===4) ? 'Command ship on scope' : 'Tap or hold on incoming ships';
    },
    intro(c,p) {
      // Establish the four fronts with a low pass over the colony. The
      // three flyby craft never enter the list of live targets.
      art ??= layer(480,540,2,front);
      const z = 1+1.9*(1-cue(p,0,.84));
      const focus = 329-216*cue(p,0,.64);
      c.save();
      c.translate(focus*(1-z),0); c.scale(z,z);
      c.drawImage(art,0,0,480,540);
      c.restore();
      if (p<.79) {
        for (const i of [-1,1,0]) {
          const at = p-.1*Math.abs(i);
          const x = 660-1230*at, y = 174+155*at+90*i;
          c.save();
          c.translate(x,y); c.rotate(-.135);
          const s = (1.8+2.4*p)*(i ? .57:1);
          c.scale(s,s);
          for (const k of [-1,1]) {
            poly(c,[15,k*4,89,k*10,19,k*10],'#ffaf5588');
            line(c,22,k*7,66,k*9,'#fff3d6',1.4);
          }
          drawUnit(c,{ kind:1, lane:1, x:0, y:0, hp:0, age:p*120, hidden:false, hurt:0 },false);
          c.restore();
        }
      }
      if (p>.74) {
        c.save(); c.globalAlpha = cue(p,.74,.95);
        this.paint(c,false); c.restore();
      }
    },
    paint(c,reduced) {
      art ??= layer(480,540,2,front);
      c.drawImage(art,0,0,480,540);
      fronts(c);
      for (const s of targets) drawUnit(c,s,reduced);
      for (const b of sparks) flare(c,b,reduced);
      if (flash && !reduced) {
        c.strokeStyle='#ff5454'; c.lineWidth=flash*.45;
        c.strokeRect(0,0,480,480);
      }
      const tracking = aim(), color = tracking ? gold : blue;
      if (this.tick-last<6) {
        line(c,240,500,shotX,shotY,'#42d6ff88',7);
        line(c,240,500,shotX,shotY,'white',2); glow(c,shotX,shotY,18,blue);
      }
      dot(c,x,y,21,'',ink,4); dot(c,x,y,21,'',color,1.8);
      for (const sign of [-1,1]) {
        line(c,x,y+sign*15,x,y+sign*27,color,3);
        line(c,x+sign*15,y,x+sign*27,y,color,3);
      }
      dot(c,x,y,2,color);
      panel(c,0,482,480,58,ink,'',0);
      c.save(); c.translate(240,515); c.rotate(Math.atan2(y-515,x-240));
      panel(c,0,-8,39,16,'#69819e',ink,2);
      panel(c,17,-5,21,10,pearl,'',1);
      panel(c,27,-5,4,10,'#ec6832','',1);
      panel(c,35,-4,5,8,blue,'',1);
      c.restore();
      dot(c,240,515,22,'#617693',ink,2);
      dot(c,240,515,16,'#f7f6e3'); dot(c,240,515,10,ink); dot(c,240,515,6,blue);
      text(c,'HULL',10,511,16,'#d3f3ff','left');
      for (let i=0;i<10;i++) panel(c,62+13*i,503,10,17,i<hp ? hp<4 ? red : blue:'#264063','',1);
      text(c,downed+' DOWNED',468,512,17,gold,'right');
    },
  };
};
