/** Field generator service deck. A loose cable lies where it was dropped.
 * Only the line under tension moves, from the claw back to its wall socket. */
import { clamp, seconds, type Brush, type Factory, type Game } from './station';
import { dot, glow, line, panel, poly, text } from './art';
import { cue } from '../../ui/mastery/rigArt';

interface Point { x: number; y: number }
interface Wire { color: string; slot: number; path: Point[]; socket: Point; linked: boolean; start: Point[] }
interface Grip { wire: Wire; index: number }
type Obstacle = Point & { kind: 'rift' | 'pit' | 'crate' };
const colors = ['#ffac4d', '#56f3ec', '#c8a1ff', '#affc70', '#ff6c89'];
const names = ['Diamond', 'Circle', 'Triangle', 'Square', 'Star'];
const span = 14;
const distance = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);
const spawn = () => ({ x: 240, y: 316 });
const copy = (points: Point[]) => points.map(p => ({ ...p }));

function symbol(c: Brush, i: number, x: number, y: number, tint: string) {
  if (i === 0) poly(c, [x, y-8, x+7, y, x, y+8, x-7, y], tint);
  if (i === 1) dot(c, x, y, 6.3, tint);
  if (i === 2) poly(c, [x, y-8, x+8, y+6, x-8, y+6], tint);
  if (i === 3) panel(c, x-6, y-6, 12, 12, tint, '', 1);
  if (i === 4) poly(c, [x,y-9,x+2,y-3,x+9,y-3,x+4,y+1,x+6,y+8,x,y+4,x-6,y+8,x-4,y+1,x-9,y-3,x-2,y-3], tint);
}

function constrain(p: Point, fixed: Point, radius: number, outside = false) {
  const d = distance(p, fixed);
  if (outside ? d < radius : d > radius) {
    p.x = fixed.x + (d ? (p.x - fixed.x) / d : 1) * radius;
    p.y = fixed.y + (d ? (p.y - fixed.y) / d : 0) * radius;
  }
}

// Project link constraints, alternating directions so the plug follows a
// tight turn and the sheath slips around crates. Stop when the claw stops.
function pull({ wire, index }: Grip, bot: Point, crates: Point[]) {
  const path = wire.path;
  const end = path[index];
  const limit = index * span;
  constrain(bot, path[0], limit);
  if (distance(end, bot) < .01) return;
  for (let pass = 0; pass < 4; pass++) {
    Object.assign(end, bot);
    for (let j = index - 1; j > 0; j--) constrain(path[j], path[j + 1], span);
    for (let j = 1; j < path.length; j++) {
      const p = path[j];
      if (j !== index && j < path.length - 1) {
        p.x += (path[j - 1].x + path[j + 1].x - 2 * p.x) * .045;
        p.y += (path[j - 1].y + path[j + 1].y - 2 * p.y) * .045;
      }
      constrain(p, path[j - 1], span);
      for (const box of crates) constrain(p, box, 24, true);
    }
  }
  Object.assign(bot, end);
}

export const create: Factory = ({ mode, random, sound }) => {
  let bot = spawn(), grip: Grip | undefined, goal: Point | undefined;
  let wires: Wire[] = [], objects: Obstacle[] = [], crates: Point[] = [];
  let level = 1, health = 3, safe = 0, pickup: Grip | undefined, message = '', until = 0;
  let lastLink: Point | undefined, spark = -100;

  function load() {
    bot = spawn(); goal = grip = pickup = undefined;
    const n = Math.min(5, 2 + level);
    const jitter = (d: number) => (random() * 2 - 1) * d;
    const pitch = 434 / n;
    wires = Array.from({ length: n }, (_, i) => {
      const x = 23 + pitch * (i + .5);
      const y = 236 + jitter(31);
      const socket = { x: x + jitter(pitch * .28), y: 458 + jitter(18) };
      const path = Array.from({ length: 38 }, (_, j) => {
        const u = j / 37;
        return { x: x + Math.sin(u * Math.PI * 5) * 27 * Math.sin(Math.PI * u), y: 46 + u * (y - 46) };
      });
      return { path, start: copy(path), slot: i, color: colors[i], socket, linked: false };
    });
    objects = [];
    // Keep a traversable corridor from every plug to its matching socket.
    for (let i = 1; i < n; i++) {
      const x = 23 + i * pitch;
      const z = random() < .5 ? 272 : 388;
      const free = (p: Point) => distance(p, bot) > 53 && wires.every(w =>
        w.path.every(k => distance(p, k) > 33) && distance(w.socket, p) > 41);
      const obstacle: Obstacle = { x, y: z + jitter(19), kind: i % 2 ? 'rift' : 'pit' };
      if (free(obstacle)) objects.push(obstacle);
      const box: Obstacle = { x, y: 661 - z + jitter(17), kind: 'crate' };
      if (free(box)) objects.push(box);
      if (level > 1) objects.push({ x, y: 120 + jitter(36), kind: 'rift' });
    }
    crates = objects.filter(o => o.kind === 'crate');
  }

  function nearest(p: Point, radius: number): Grip | undefined {
    let best = radius, found: Grip | undefined;
    for (const w of wires) if (!w.linked) {
      for (let i = w.path.length - 1; i >= 3; i--) {
        const d = distance(p, w.path[i]) + (i === w.path.length - 1 ? 0 : 11);
        if (d <= best) { best = d; found = { wire: w, index: i }; }
      }
    }
    return found;
  }

  function attach(g: Grip) {
    grip = g;
    goal = pickup = undefined;
    Object.assign(bot, g.wire.path[g.index]);
    sound('select');
  }

  function say(g: Game, value: string) { message = value; until = g.tick + 73; }
  load();
  return {
    left: seconds(mode, 90) * 60, tick: 0, done: false, score: 0, stick: true,
    status: 'Tap a plug or move to grab it', buttons: ['Grab'],
    get stats() { return [['Wires', this.score], ['Boards', level - 1], ['Lives', health]] as Game['stats']; },
    step(c) {
      this.left--;
      if (safe) safe--;
      if (c.press & 1) {
        const g = nearest(bot, 30);
        if (grip) { grip = undefined; goal = undefined; sound('tick'); }
        else if (g) attach(g);
        else { say(this, 'Move closer to a plug'); sound('deny'); }
      }
      if (c.tap || c.down) {
        if (c.tap) pickup = grip ? undefined : nearest(c, 34);
        const target = pickup ? pickup.wire.path[pickup.index] : c;
        goal = { x: target.x, y: target.y };
      }
      if (c.dx || c.dy) goal = pickup = undefined;
      const dx = goal ? goal.x - bot.x : c.dx, dy = goal ? goal.y - bot.y : c.dy;
      const speed = 3.3 / Math.max(goal ? 3.3 : 1, Math.hypot(dx, dy));
      bot.x = clamp(bot.x + dx * speed, 32, 448);
      bot.y = clamp(bot.y + dy * speed, 78, 494);
      for (const box of crates) constrain(bot, box, 34, true);
      if (goal && distance(bot, goal) < 4) {
        if (pickup) attach(pickup);
        goal = undefined;
      }
      if (grip) pull(grip, bot, crates);

      if (!safe && objects.some(o => o.kind !== 'crate' && (distance(o, bot) < 28 ||
        grip?.wire.path.some(p => distance(p, o) < 19)))) {
        health--; safe = 90;
        if (grip) grip.wire.path = copy(grip.wire.start);
        bot = spawn(); goal = grip = pickup = undefined;
        this.done = !health;
        sound('impact');
        say(this, health ? 'Overload · avoid the rifts' : 'Claw offline');
      }

      if (grip) {
        const w = grip.wire;
        if (distance(w.path.at(-1)!, w.socket) <= 18) {
          w.linked = true;
          pull({ wire: w, index: w.path.length - 1 }, { ...w.socket }, crates);
          this.score++;
          spark = this.tick; lastLink = w.socket;
          goal = grip = undefined;
          sound('confirm');
          if (wires.every(k => k.linked)) {
            if (mode === 'classic') this.left = Math.min(360 * 60 - this.tick, this.left + 600);
            say(this, mode === 'classic' ? 'Board live · +10 s' : 'Board live · next circuit');
            sound('warp'); level++; load();
          } else say(this, names[w.slot] + ' online · +1');
        }
      }
      const reach = nearest(bot, 30);
      this.buttons[0] = grip ? 'Release' : 'Grab';
      this.status = until > this.tick ? message : grip ?
        (grip.index < grip.wire.path.length - 1 ? 'Release and grab the plug' : names[grip.wire.slot] + ' → matching socket') :
        reach ? 'Grab ' + names[reach.wire.slot].toLowerCase() + ' line' : 'Tap a plug or move to grab it';
    },

    intro(c,p) {
      // Start tight on the severed lines. A test pulse identifies the plugs,
      // then the corresponding contacts light up across the board.
      const z = 1 + 1.85 * (1-cue(p,.05,.78));
      c.save();
      c.translate(240*(1-z), (88+190*cue(p,0,.8))*(1-z));
      c.scale(z,z);
      this.paint(c,false);
      for (const w of wires) {
        const k = cue(p, .04*w.slot, .5+.04*w.slot);
        const pos = w.path[Math.floor(k*(w.path.length-1))];
        const q = cue(p,.54,.81), x = pos.x + (w.socket.x-pos.x)*q, y = pos.y + (w.socket.y-pos.y)*q;
        c.globalAlpha = 1-cue(p,.87,1);
        glow(c,x,y,36,w.color+'cd');
        dot(c,x,y,3.5,'#fff');
        if (q === 1) dot(c,x,y,19+30*cue(p,.8,1),'',w.color,3);
      }
      c.restore();
    },
    paint(c, reduced) {
      const pulse = reduced ? .5 : .5 + .5 * Math.sin(this.tick * .115);
      const clock = reduced ? 0 : this.tick;
      const cyan = '#64ffdb';
      panel(c, 0, 0, 480, 540, '#071220', '', 0);
      panel(c, 13, 32, 454, 486, '#142943', '#417499', 11);
      for (let x = 20; x <= 420; x += 40) for (let y = 40; y <= 480; y += 40) {
        panel(c, x, y, 39, 39, '#102039', '', 3);
        line(c, x + 4, y + 3, x + 10, y + 3, '#2b415a');
      }
      text(c, 'BUS   ' + String(level).padStart(2, '0'), 22, 17, 18, '#c9e8ff', 'left');
      text(c, 'FIELD GENERATOR', 240, 17, 17, '#81a5c1');
      for (let i = 0; i < 3; i++) panel(c, 390 + 23*i, 11, 19, 11, i < health ? cyan : '#5b3347', '', 2);
      for (const o of objects) {
        const { x, y } = o;
        if (o.kind === 'crate') {
          panel(c, x-18, y-15, 36, 36, '#080f1d');
          panel(c, x-18, y-18, 36, 36, '#4d556a', '#808f9d', 6);
          panel(c, x-13, y-13, 26, 26, '#252f47', '#131c2b', 3);
          for (const sign of [-1, 1]) line(c, x-10, y-sign*10, x+10, y+sign*10, '#707e93', 4);
        } else {
          const color = o.kind === 'rift' ? '#cf79ff' : '#fd668a';
          glow(c, x, y, 38, color + '88');
          dot(c, x, y, 16, '#070413', color, 2);
          c.save(); c.translate(x,y); c.rotate(clock*.03);
          for (let i = 0; i < 3; i++) {
            c.rotate(Math.PI*2/3);
            c.beginPath(); c.arc(0,0,21,0,1.1); c.stroke();
            dot(c,21,0,2,'#fff');
          }
          c.restore();
          text(c, '!', x, y, 21, color);
        }
      }
      for (const w of wires) {
        const {x, y} = w.socket;
        const on = grip?.wire === w;
        if (on || w.linked) glow(c, x, y, 44 + pulse*8, w.color + '99');
        panel(c, x-22, y-22, 44, 44, '#071220', w.color, 10);
        dot(c, x,y,16, w.linked ? w.color : '#1c3453', w.color);
        symbol(c, w.slot, x, y, w.linked ? '#0d1524' : w.color);
        if (on) {
          c.setLineDash([5,8]); line(c,bot.x,bot.y,x,y,w.color+'a0',2); c.setLineDash([]);
          dot(c, x,y,25 + pulse*6, '', w.color);
        }
      }
      const close = !grip && nearest(bot, 30);
      for (const w of [...wires.filter(w => w !== grip?.wire), ...(grip ? [grip.wire] : [])]) {
        const p = w.path, plug = p.at(-1)!;
        const active = w === grip?.wire || w === pickup?.wire;
        const near = close && w === close.wire;
        c.lineJoin = 'round'; c.lineCap = 'round';
        c.beginPath(); c.moveTo(p[0].x, p[0].y);
        for (const k of p) c.lineTo(k.x, k.y);
        c.strokeStyle = active ? '#ffc46b' : '#030e1e'; c.lineWidth = 14; c.stroke();
        c.strokeStyle = w.color; c.lineWidth = 8; c.stroke();
        c.strokeStyle = '#ffffff88'; c.lineWidth = 2; c.stroke();
        if (w.linked) {
          const pt = p[Math.floor(clock*.4) % p.length];
          dot(c, pt.x, pt.y, 4, '#fff');
        }
        panel(c, p[0].x-18, 34, 36, 21, '#0a162c', w.color, 3);
        line(c,p[0].x-11,42,p[0].x+11,42,w.color,6);
        if (!w.linked) {
          if (active || near) dot(c,plug.x,plug.y,20+pulse*3,'', near ? cyan : w.color);
          panel(c,plug.x-8,plug.y+7,16,13,'#d1e1ff','#080e1b',2);
          panel(c,plug.x-14,plug.y-14,28,28,w.color,'#071220');
          symbol(c,w.slot,plug.x,plug.y,'#091322');
        }
      }
      if (goal && distance(bot,goal)>12) dot(c,goal.x,goal.y,8,'',cyan);
      if (!safe || reduced || Math.floor(this.tick / 6) % 2 === 0) {
        const { x,y } = bot;
        dot(c,x,y,26,'',grip ? '#ffd574' : close ? cyan : '#89aece70',2);
        panel(c,x-15,y-36,30,29,'#e6f1ff','#101d32');
        panel(c,x-11,y-29,22,9,'#071423');
        line(c,x-6,y-25,x+6,y-25,safe ? '#f76f74' : cyan,4);
        for (const s of [-1,1]) {
          const d = s * (grip ? 14 : 19);
          line(c,x+s*10,y-13,x+d,y-3,'#ffb94c',6);
          line(c,x+d,y-3,x+d,y+9,'#ffdd96',4);
        }
      }
      if (lastLink && this.tick - spark < 27 && !reduced) {
        c.globalAlpha = 1 - (this.tick - spark)/27;
        dot(c,lastLink.x,lastLink.y,18+(this.tick-spark)*2,'','#ffffff',3);
        c.globalAlpha = 1;
      }
    },
  };
};
