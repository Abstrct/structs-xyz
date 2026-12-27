/** Hardshell decontamination bay. The sweep width grows with momentum.
 * Dirt lives in eight-unit cells independent of canvas size and camera. */
import { clamp, seconds, type Brush, type Factory, type Game } from './station';
import { dot, glow, line, panel, poly, text } from './art';
import { cue } from '../../ui/mastery/rigArt';

const W = 824, H = 664, cell = 8, columns = W / cell;
const rooms = [
  { x: 16, y: 16, tag: 'A' }, { x: 472, y: 16, tag: 'B' },
  { x: 16, y: 400, tag: 'C' }, { x: 472, y: 400, tag: 'D' },
];
const roomW = 336, roomH = 248;
const walls = [
  [0, 0, W, 14], [0, H-14, W, 14], [0, 0, 14, H], [W-14, 0, 14, H],
  ...rooms.flatMap(({x, y}) => {
    const vx = x < W / 2 ? x+roomW : x-16;
    const hy = y < H / 2 ? y+roomH : y-16;
    return [[vx, y, 16, 80], [vx, y+168, 16, 80], [x, hy, 120, 16], [x+216, hy, 120, 16], [vx, hy, 16, 16]];
  }),
];
const cyan = '#5cf7e2', amber = '#ffb95b';
const camera = (v: number, mapSize: number, screen: number) => Math.round(clamp(v - screen / 2, 0, mapSize - screen));
const bunker = (x: number, y: number) => rooms.findIndex(r => x >= r.x && x < r.x + roomW && y >= r.y && y < r.y + roomH);

function barrel(c: Brush, x: number, y: number, damaged: boolean, pulse: number) {
  const color = damaged ? '#ff586f' : amber;
  glow(c,x,y,42,color + '42');
  dot(c,x,y,26,'','#ff954150',1);
  c.save();
  c.translate(x, y);
  for (let i = 0; i < 8; i++) {
    c.rotate(Math.PI / 4); line(c,20,0,25,0,color,3);
  }
  c.restore();
  dot(c,x,y+3,20,'#030a18');
  dot(c,x,y,18,'#563242',color,3);
  dot(c,x,y,13,'#251824',color,1);
  glow(c,x,y,17+pulse*3,color+'75');
  poly(c,[x,y-10,x+7,y,x,y+10,x-7,y],color,'#fff0c9');
  poly(c,[x,y-9,x+5,y,x,y+7],'#fff7da');
  if (damaged) poly(c,[x-13,y-15,x+5,y-2,x-4,y+2,x+12,y+15],'','#49162a',3);
}

export const create: Factory = ({ mode, random, sound }) => {
  // Every drum leaves enough clearance for a sweeper on all four sides.
  const drums = rooms.flatMap((room, i) => {
    const count = mode === 'practice' ? 1 : i === 0 ? 1 : i + 1;
    return Array.from({ length: count }, (_, j) => ({
      x: room.x + (count === 1 ? 202 : j % 2 ? 247 : 93) + random() * 18 - 9,
      y: room.y + (count <= 2 ? 123 : j < 2 ? 78 : 173) + random() * 14 - 7,
      damaged: false,
    }));
  });
  const dirty = new Uint8Array(columns * H / cell);
  const remaining = [0, 0, 0, 0];
  let total = 0;
  for (let i = 0; i < dirty.length; i++) {
    const x = (i % columns + .5) * cell, y = (Math.floor(i / columns) + .5) * cell;
    const room = bunker(x, y);
    if (room < 0 || drums.some(d => Math.hypot(x - d.x, y - d.y) <= 22)) continue;
    dirty[i] = room + 1; remaining[room]++; total++;
  }
  const contents = remaining.slice();
  let x = 69, y = 140, angle = 0, speed = 0, peak = 0, radius = 16;
  let target: { x: number; y: number } | undefined;
  let cleaned = 0, hit = 0, safe = 0, pulse = 0, dragging = 0;
  let changed = false;
  const debris: { x: number; y: number; age: number; vx: number; vy: number }[] = [];

  return {
    left: seconds(mode, 90) * 60, tick: 0, done: false, score: 0, stick: true,
    buttons: ['Brake'], status: 'Sweep four bays · avoid ore',
    get stats() { return [['Cleaned', Math.floor(cleaned*100/total) + '%'], ['Peak speed', Math.round(peak*60)], ['Knocks', hit]] as Game['stats']; },
    step(c) {
      this.left--;
      if (safe) safe--;
      if (pulse) pulse--;
      if (c.down || c.tap) {
        dragging++;
        target = { x: c.x + camera(x,W,480), y: c.y + camera(y,H,540) };
      } else {
        if (dragging > 9) target = undefined;
        dragging = 0;
      }
      if (c.dx || c.dy || (c.held & 1)) target = undefined;
      const dx = target ? target.x - x : c.dx, dy = target ? target.y - y : c.dy;
      const magnitude = Math.hypot(dx,dy);
      if (target && magnitude < 6) target = undefined;
      let drive = 0;
      if (magnitude > .07) {
        const turn = Math.atan2(dy,dx) - angle;
        const diff = Math.atan2(Math.sin(turn), Math.cos(turn));
        const rate = .115 - .017 * Math.max(0, speed);
        angle += clamp(diff, -rate, rate);
        drive = (target ? clamp(magnitude / 50, 0, 1) : Math.min(1, magnitude)) * 3;
        if (Math.abs(diff) > .95) drive *= speed < .8 ? 0 : .45;
      }
      if (c.held & 1) speed *= .72;
      else speed += clamp(drive - speed, -.13, .085);
      x += Math.cos(angle) * speed; y += Math.sin(angle) * speed;
      for (const [u,v,w,h] of walls) {
        const a = x - clamp(x,u,u+w), b = y - clamp(y,v,v+h);
        const d = Math.hypot(a,b);
        if (d > 0 && d < 17) {
          x += a * (17/d - 1); y += b * (17/d - 1);
          speed *= .78;
        }
      }
      for (const d of drums) {
        const a = x - d.x, b = y - d.y, dist = Math.hypot(a,b);
        if (dist > 36) continue;
        x = d.x + a * 37/dist; y = d.y + b * 37/dist;
        speed = -1.8; target = undefined;
        if (safe) continue;
        d.damaged = true;
        hit++; safe = 60;
        if (hit >= 3) {
          this.status = 'Bunker lost · score void';
          this.score = 0; this.done = true; sound('explosion'); return;
        }
        sound('impact');
      }
      peak = Math.max(peak, speed);
      radius = 17 + Math.max(0, speed) * 5;
      changed = false;
      for (let u = Math.floor((x-radius)/cell); u <= Math.floor((x+radius)/cell); u++) {
        for (let v = Math.floor((y-radius)/cell); v <= Math.floor((y+radius)/cell); v++) {
          const i = u + v * columns;
          if (!dirty[i] || ((u+.5)*cell - x)**2 + ((v+.5)*cell - y)**2 > radius**2) continue;
          if (!--remaining[dirty[i]-1]) { pulse = 84; sound('confirm'); }
          dirty[i] = 0; cleaned++; changed = true;
        }
      }
      if (changed && this.tick % 2 === 0) {
        const d = angle + Math.sin(this.tick * 9.35);
        debris.push({x:x + Math.cos(d)*radius, y:y + Math.sin(d)*radius, age:0, vx:-Math.cos(d)*2.5, vy:-Math.sin(d)*2.5});
      }
      while (debris[0]?.age > 16) debris.shift();
      for (const p of debris) { p.x += p.vx; p.y += p.vy; p.age++; }
      this.score = Math.floor(cleaned * 100 / total);
      if (this.score === 100) { this.status = 'Bunker clear'; this.done = true; return; }
      const region = bunker(x,y);
      this.status = safe ? (hit === 2 ? 'Critical · next hit ends run' : 'Ore cracked · two hits left')
        : pulse ? 'Bay clean · move to next bay'
          : region < 0 ? 'Transit lane · follow the map' : 'Bay ' + rooms[region].tag + ' · ' + (3 - hit) + ' hull · avoid ore';
    },
    intro(c,p) {
      // Survey the actual seeded depot before descending into bay A.
      this.paint(c, false);
      const zoom = cue(p,.31,.91), z = .53 + .47 * zoom;
      c.save();
      c.globalAlpha = 1-cue(p,.69,.96);
      panel(c,0,0,480,540,'#07182b');
      c.translate(22*(1-zoom),95*(1-zoom)); c.scale(z,z);
      for (const r of rooms) {
        panel(c,r.x,r.y,roomW,roomH,'#23425a','#447c9c');
        text(c,r.tag,r.x+roomW/2,r.y+roomH/2,96,'#75afda33');
      }
      for (const [u,v,w,h] of walls) panel(c,u,v,w,h,'#5b95b5');
      const scan = cue(p,0,.55)*H;
      for (const d of drums) if (d.y < scan) barrel(c,d.x,d.y,false,p);
      line(c,0,scan,W,scan,cyan,3);
      dot(c,x,y,15,cyan);
      dot(c,x,y,25+35*(1-zoom),'',cyan,4);
      c.restore();
    },
    paint(c,reduced) {
      const ox = camera(x,W,480), oy = camera(y,H,540);
      const t = reduced ? 0 : this.tick;
      const frame = Math.floor(t/4);
      c.save();
      c.translate(-ox,-oy);
      panel(c,0,0,W,H,'#112137','',0);
      for (let u = Math.floor(ox/48)*48; u < ox+480; u += 48) for (let v = Math.floor(oy/48)*48; v < oy+540; v += 48) {
        panel(c,u+1,v+1,46,46,'#203d57','#2b506e',3);
        line(c,u+5,v+5,u+17,v+5,'#477592');
      }
      for (let i = 0; i < 10; i++) {
        const a = 27 + i * 75;
        line(c,a,299,a+42,299,'#5483a0',3); line(c,a,365,a+42,365,'#5483a0',3);
        for (const u of [379,445]) line(c,u,a,u,a+45,'#5483a0',3);
      }
      // Batch adjacent dirty cells into scan lines, with flecks pinned to
      // world coordinates so the dust never swims under the moving camera.
      const wash = c.createLinearGradient(0,0,220,H);
      for (const [i,tint] of ['#584043cd','#9c632edd','#604130df','#b47035e6','#604443df'].entries()) wash.addColorStop(i/4,tint);
      for (let v = Math.floor(oy/cell); v < Math.ceil((oy+540)/cell); v++) {
        for (let u = Math.floor(ox/cell); u < Math.ceil((ox+480)/cell); u++) {
          if (!dirty[v*columns+u]) continue;
          const first = u;
          while (u+1 < columns && dirty[v*columns + u+1]) u++;
          c.fillStyle = wash;
          c.fillRect(first*cell,v*cell,(u-first+1)*cell,cell);
          c.fillStyle = '#eeaa51';
          for (let k = first; k <= u; k++) {
            const n = ((k+91*v)*38471 ^ ((k+v*31)*8437193 >>> 4)) >>> 0;
            if (n%5 < 2) c.fillRect(k*cell+n%7, v*cell+(n>>5)%7, n%3+1, n%2+1);
          }
        }
      }
      for (const [i,room] of rooms.entries()) {
        const vx = room.x < W/2 ? room.x + roomW+8 : room.x-8;
        const hy = room.y < H/2 ? room.y + roomH+8 : room.y-8;
        for (const offset of [-36,36]) {
          line(c,vx-6,room.y+roomH/2+offset,vx+6,room.y+roomH/2+offset,cyan,3);
          line(c,room.x+roomW/2+offset,hy-6,room.x+roomW/2+offset,hy+6,cyan,3);
        }
        text(c, 'BAY ' + room.tag, room.x+12,room.y+20,22,'#fff4d29e','left');
        if (!remaining[i]) text(c,'CLEAR',room.x+165,room.y+132,38,cyan);
      }
      for (const [u,v,w,h] of walls) {
        panel(c,u,v+3,w,h,'#060f1f');
        panel(c,u,v,w,h,'#3d5974','#97b3cb',2);
        panel(c,u+3,v+3,w-6,h-6,'#16273c','',2);
        if (w > h) {
          for (let i = 6; i < w-9; i+=29) line(c,u+i,v+h/2,u+i+5,v+h/2,'#93b5d3',3);
        } else for (let i = 6; i < h-9; i+=29) line(c,u+w/2,v+i,u+w/2,v+i+5,'#93b5d3',3);
      }
      for (const d of drums) if (d.x > ox-40 && d.x < ox+520 && d.y > oy-40 && d.y < oy+580)
        barrel(c,d.x,d.y,d.damaged,Math.sin(t*.12));
      if (target) dot(c,target.x,target.y,8,'',cyan,2);
      if (!reduced) for (const p of debris) dot(c,p.x,p.y,2,'#fcdf8c');
      c.translate(x,y); c.rotate(angle);
      const accent = safe ? '#ff5978' : cyan;
      if (speed > .3) {
        const beam = c.createLinearGradient(18,0,95,0);
        beam.addColorStop(0,'#abf9ff5e'); beam.addColorStop(1,'#92ebff00');
        c.fillStyle = beam;
        c.beginPath(); c.moveTo(16,-8); c.lineTo(95,-35); c.lineTo(95,35); c.lineTo(16,8); c.fill();
      }
      glow(c,0,0,radius+13,accent+'99');
      c.strokeStyle = accent; c.lineWidth = changed ? 3 : 1.5;
      c.beginPath(); c.arc(0,0,radius,-1.55,1.55); c.stroke();
      for (const sign of [-1,1]) {
        panel(c,-17,sign*13-5,34,10,'#06111c','#759bb6',3);
        for (let j=0;j<5;j++) line(c,-14+j*6+frame%5,sign*13-3,-14+j*6+frame%5,sign*13+3,'#4d6f90');
      }
      panel(c,-18,-12,36,24,'#edf8ff','#091527');
      panel(c,-16,-9,12,18,'#ff913d','',3);
      panel(c,2,-9,12,18,'#0c2946','',3);
      line(c,9,-5,9,5,accent,4);
      poly(c,[22,-6,28,0,22,6],accent);
      c.restore();

      // Visible on small screens. A filled bay fades as its last cells clear.
      c.save();
      if (x-ox > 320 && y-oy < 143) c.translate(-342,0);
      panel(c,352,10,117,101,'#041223ed','#41698f',8);
      for (const [i,r] of rooms.entries()) {
        const bx = 360 + r.x*.12, by = 19+r.y*.12;
        panel(c,bx,by,roomW*.12,roomH*.12,remaining[i] ? '#674630' : '#145f66','',3);
        panel(c,bx,by+26,roomW*.12*(remaining[i]/contents[i]),3,amber,'',1);
        text(c,r.tag,bx+20,by+13,15,remaining[i] ? '#ffe3ac' : cyan);
      }
      dot(c,360+x*.12,19+y*.12,4,'#fff','#04e9cd',2);
      c.restore();
      c.save();
      if (x-ox < 189 && y-oy > 450) c.translate(313,0);
      panel(c,15,494,137,31,'#041223de','#41698f');
      text(c,'HULL',27,510,17,'#d3e9fc','left');
      for (let i=0;i<3;i++) panel(c,73+i*23,504,19,11,i < 3-hit ? (hit===2 ? '#ff5978' : cyan) : '#643345','',2);
      c.restore();
      if (safe && !reduced) panel(c,2,2,476,536,'','#ff5679',2);
    },
  };
};
