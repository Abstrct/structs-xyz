/* Containment. The orbital shield has 64 cells. A scan clears an entire
 * infection, but competes for resources with the threat it must contain. */
import { clamp, seconds, type Brush, type Factory } from './station';
import { dot, glow, line, panel, poly, text } from './art';
import { cue } from '../../ui/mastery/rigArt';

type Kind = 'crew' | 'flood' | 'worm' | 'drain' | 'leak';
interface Task {
  kind: Kind; name: string; born: number; suspended: number;
  cpu: number; mem: number; copies: number; accent: string;
}
const cyan = '#54ffea', gold = '#ffda70', red = '#ff7873', steel = '#799ec1';
const accents = ['#9edaff', '#dfa2ff', '#72efd3', '#ffcc7c', '#8f9eff', '#ff9289'];
const threats: Kind[] = ['flood', 'worm', 'leak', 'drain'];
const rowTop = 163, rowH = 51, visible = 6;
const radar = (c: Brush, t: number, pressure: number, alert: boolean) => {
  c.save(); c.translate(76, 73);
  const tint = alert ? red : cyan;
  glow(c, 0, 0, 76, tint + '55');
  dot(c, 0, 0, 62, '#091829', '#294e6c', 2);
  for (let i = 0; i < 30; i++) {
    c.rotate(Math.PI / 15); line(c, 0, -59, 0, i % 5 ? -55 : -50, '#426c86');
  }
  const start = -Math.PI / 2;
  c.strokeStyle = tint; c.lineWidth = 4; c.beginPath();
  c.arc(0, 0, 62, start, start + (1 - pressure) * 2 * Math.PI); c.stroke();
  dot(c, 0, 0, 44, '#1d4473', '#89dfff');
  c.save(); c.clip();
  const shade = c.createLinearGradient(-40, -27, 35, 28);
  shade.addColorStop(0, '#58d1ee'); shade.addColorStop(.55, '#2270ac'); shade.addColorStop(1, '#050d24');
  c.fillStyle = shade; c.fillRect(-46, -46, 92, 92);
  c.translate(4, 1); c.rotate(-.36);
  for (let i = -3; i <= 3; i++) {
    c.beginPath(); c.ellipse(0, 0, 10 + Math.abs(i * 11), 44, 0, 0, Math.PI * 2);
    c.lineWidth = 1; c.strokeStyle = '#8dfff459'; c.stroke();
    c.beginPath(); c.ellipse(0, i * 13, 45, 7, 0, 0, Math.PI);
    c.strokeStyle = '#b9fff058'; c.stroke();
  }
  for (let i = 0; i < 7; i++) {
    const q = i * 5;
    dot(c, ((t * .12 + i * 9) % 87) - 43, Math.sin(q) * 26, 2.4, '#c1fbff');
  }
  c.restore();
  c.rotate(t * .009);
  c.beginPath(); c.arc(0, 0, 52, 0, 1); c.strokeStyle = tint; c.lineWidth = 2; c.stroke();
  dot(c, 52, 0, 3, '#fff'); glow(c, 52, 0, 11, '#cfffffda');
  c.restore();
};

export const create: Factory = ({ mode, random, sound }) => {
  const tasks: Task[] = [
    { name: 'SHIELD CORE', cpu: 11, mem: 12 },
    { name: 'FLIGHT SYNC', cpu: 8, mem: 10 },
    { name: 'CREW RADIO', cpu: 9, mem: 8 },
  ].map((p, i) => ({ ...p, kind: 'crew', born: 0, suspended: 0, copies: 1, accent: accents[i] }));
  let focus = tasks[0], scan: Task | undefined, progress = 0;
  let blocked = 0, cleared = 0, errors = 0, spawned = 0, next = 0, cpu = 45, mem = 32;
  let penalty = 0, banLock = 0, repeat = 0, feedback = '', expires = 0;
  const channels = ['FALCON', 'SENTRY', 'ORBIT', 'DUSK', 'VESPER', 'ECHO', 'NOVA'];
  const spawn = (tick: number) => {
    const kind = threats[spawned < 4 ? spawned : Math.floor(random() * 4)];
    const tag = channels[Math.floor(random() * channels.length)] + '-' + (spawned + 1);
    const name = kind === 'flood' ? tag : kind === 'leak' ? 'FL1GHT SYNC' : kind === 'drain' ? 'SHIELD C0RE' : 'SPLINTER';
    const p: Task = { kind, name, born: tick, suspended: 0, copies: 1,
      cpu: kind === 'drain' ? 57 : kind === 'flood' ? 17 : 8,
      mem: kind === 'flood' ? 2 : kind === 'drain' ? 5 : 4, accent: accents[(spawned + 3) % accents.length] };
    if (tasks.every(r => r.kind === 'crew') || tasks.length >= visible && tasks.indexOf(focus) >= visible - 1) focus = p;
    tasks.unshift(p);
    spawned++;
    next = tick + Math.floor(Math.max(130, 820 - tick / 21) * (.78 + random() * .38));
  };
  spawn(0);
  const remove = (p: Task) => {
    tasks.splice(tasks.indexOf(p), 1);
    if (focus === p) focus = tasks[0];
  };
  const hint = () => focus.kind === 'crew' ? 'Select a suspicious signal' :
    focus.kind === 'flood' ? 'Ban this flood source' :
    focus.kind === 'drain' && !focus.suspended ? 'Kill CPU spike, then Scan' :
    focus === scan ? 'Scanning ' + focus.name :
    focus.suspended ? 'Scan before restart' : 'Scan to clear infection';
  const say = (msg: string, tick: number) => { feedback = msg; expires = tick + 92; };
  return {
    tick: 0, score: 0, left: seconds(mode, 360, 180) * 60, done: false,
    status: 'Ban the incoming flood', buttons: ['Kill', 'Scan', 'Ban', 'Next'],
    get stats(): [string, number][] { return [['Blocked', blocked], ['Purged', cleared], ['Mistakes', errors]]; },
    step(c) {
      const tick = this.tick;
      this.left--; this.score = Math.floor(tick / 60);
      if (tick >= next) { spawn(tick); sound('alert'); }
      if (tick === 10800) sound('confirm');
      if (penalty) penalty--;
      if (banLock) banLock--;
      const dir = Math.sign(c.dy || c.dx);
      if (!dir) repeat = 0;
      if (c.tap) {
        const row = Math.floor((c.y - rowTop) / rowH);
        if (row >= 0 && row < visible && tasks[row]) {
          focus = tasks[row]; sound('select'); expires = 0;
        }
      }
      if ((c.press & 8) || dir && tick >= repeat) {
        const size = Math.min(visible, tasks.length);
        focus = tasks[(tasks.indexOf(focus) + size + (dir || 1)) % size];
        repeat = tick + 13; sound('select'); expires = 0;
      }

      const wrong = (s: string) => { say(s, tick); sound('deny'); errors++; };
      if (c.press & 4) {
        if (banLock) say('Ban locked · ' + Math.ceil(banLock / 60) + 's', tick);
        else if (focus.kind !== 'flood') { wrong('Friendly · ban locked for 5s'); banLock = 300; }
        else { remove(focus); blocked++; sound('shield'); say('Traffic normalized', tick); }
      } else if (c.press & 2) {
        if (scan) say('Scan already running', tick);
        else if (focus.kind === 'flood') wrong('Flood source · use Ban');
        else {
          scan = focus; progress = 0; sound('charge');
          say('Scanning ' + focus.name, tick);
        }
      } else if (c.press & 1) {
        if (focus.kind === 'crew') { wrong('System reboot · CPU surge'); penalty = 300; }
        else if (focus.kind === 'flood') wrong('Flood source · use Ban');
        else if (focus.suspended) say('Suspended · use Scan', tick);
        else {
          focus.suspended = 600; focus.copies = 1; focus.mem = 4; sound('impact');
          say('Stopped for 10s · Scan now', tick);
        }
      }

      cpu = (scan ? 8 : 0) + (penalty ? 37 : 0);
      mem = scan ? 4 : 0;
      const ramp = Math.max(1, 1 + (tick - 10800) / 5400);
      for (const p of tasks) {
        if (p.suspended && --p.suspended) { p.born = tick; continue; }
        const age = (tick - p.born) / 60;
        if (p.kind === 'flood') p.mem = 2 + Math.floor(.64 * ramp * age);
        if (p.kind === 'worm') p.copies = 1 + Math.floor(age * ramp / 8);
        if (p.kind === 'leak') p.mem = 4 + Math.floor(.78 * age * ramp);
        mem += p.mem * p.copies; cpu += p.cpu * p.copies;
      }
      if (scan) {
        progress += clamp((105 - cpu) / 55, .1, 1) / 230;
        if (progress >= 1) {
          if (scan.kind === 'crew') wrong('Scan complete · friendly');
          else { remove(scan); cleared++; sound('confirm'); say('Infection cleared', tick); }
          scan = undefined; progress = 0;
        }
      }
      if (mem >= 64) { this.done = true; sound('explosion'); }
      this.status = this.done ? 'Shield breach' : !this.left && tick >= 10800 ? 'Fleet secured' :
        this.left === 0 ? 'Training complete' : expires > tick ? feedback :
        tasks.length === 3 ? 'Stable · next wave in ' + Math.ceil((next - tick) / 60) + 's' : hint();
    },
    intro(c, p) {
      // Trace the first incoming signal from orbit to the console.
      this.paint(c, false);
      const close = 1-cue(p,.16,.72);
      c.save();
      c.globalAlpha = 1-cue(p,.44,.76);
      panel(c,0,0,480,540,'#030b1a');
      const x = 76 + 164*close, y = 73 + 154*close;
      c.translate(x,y); c.scale(1+1.62*close,1+1.62*close); c.translate(-76,-73);
      radar(c,p*320-240,.5,false);
      c.restore();
      const lock = cue(p,.6,.94);
      c.save(); c.globalAlpha = Math.sin(Math.PI*lock);
      panel(c,9,rowTop,462,46,'#ff805428',gold);
      line(c,12,rowTop+46*lock,468,rowTop+46*lock,gold,3);
      c.restore();
    },
    paint(c, reduced) {
      const t = reduced ? 0 : this.tick, danger = mem >= 53;
      const bg = c.createLinearGradient(0, 0, 0, 540);
      bg.addColorStop(0, danger ? '#391b33' : '#10294a'); bg.addColorStop(1, '#040e22');
      c.fillStyle = bg; c.fillRect(0, 0, 480, 540);
      for (let i = 0; i < 56; i++)
        dot(c, (37 * i + t * .05) % 480, (i * 13.16) % 150, 1, '#99caff55');
      radar(c, t, clamp(mem / 64, 0, 1), danger);
      for (const [i, task] of tasks.entries()) if (task.kind !== 'crew' && !task.suspended) {
        const angle = task.born * .022 + i * .6 - 1.1;
        c.save(); c.translate(76 + Math.cos(angle) * 57, 73 + Math.sin(angle) * 57);
        c.rotate(angle); glow(c, 0, 0, 11, '#ff6374ca');
        poly(c, [-6,0, 4,-4, 4,4], red, '#ffd2c6', 1); c.restore();
      }
      text(c, this.tick >= 10800 ? 'FLEET IN ORBIT' : 'ORBITAL SHIELD', 160, 21, 21, '#fff', 'left');
      text(c, this.tick >= 10800 ? 'OT' : 'ETA  ' + Math.ceil((10800 - this.tick) / 60) + 's', 460, 21, 21, gold, 'right');
      text(c, 'MEMORY', 160, 49, 17, steel, 'left');
      text(c, mem + ' / 64', 460, 49, 19, danger ? red : '#fff', 'right');
      const bars: string[] = [];
      for (const p of tasks) if (!p.suspended) for (let i = 0; i < p.mem * p.copies; i++) bars.push(p.accent);
      for (let i = 0; i < 64; i++) {
        c.fillStyle = bars[i] || (i < mem ? gold : '#294567');
        c.fillRect(160 + (i % 32) * 9.4, 65 + Math.floor(i / 32) * 13, 7.2, 10);
      }
      const cpuColor = cpu >= 90 ? red : cyan;
      text(c, cpu > 100 ? 'CPU · THROTTLED' : 'CPU', 160, 105, 17, cpuColor, 'left');
      text(c, cpu + '%', 460, 105, 18, cpuColor, 'right');
      line(c, 160, 126, 460, 126, '#284660', 6);
      line(c, 160, 126, 160 + 3 * Math.min(100, cpu), 126, cpuColor, 6);
      text(c, 'PROCESS', 21, 149, 16, steel, 'left');
      text(c, 'SIGNAL', 271, 149, 16, steel);
      text(c, 'CPU', 380, 149, 16, steel);
      text(c, 'MEM', 440, 149, 16, steel);
      for (let i = 0; i < visible; i++) {
        const p = tasks[i], top = rowTop + i * rowH, y = top + 23;
        if (!p) {
          line(c, 18, y, 461, y, '#193352', 1);
          for (let j = 0; j < 30; j++) {
            const k = 18 + j * 15;
            line(c, k, y, k, y + 5 * Math.sin(i * 10 + j * 6 + t / 30), '#2e5478');
          }
          continue;
        }
        const selected = p === focus;
        panel(c, 9, top, 462, 46, selected ? '#14475b' : '#0f2039', selected ? cyan : '#29496c', 7);
        if (p === scan) panel(c, 10, top + 1, 460 * progress, 44, '#42bf9959');
        if (selected) poly(c, [16,y-8, 24,y, 16,y+8], cyan);
        line(c, 33, y-13, 33, y+13, p.accent, 4);
        text(c, p.name, 45, y, 20, selected ? '#fff' : '#b1c8dc', 'left', 148);
        const label = p.suspended ? 'OFF ' + Math.ceil(p.suspended / 60) + 's' :
          p.kind === 'flood' ? 'FLOOD' : p.kind === 'leak' ? 'GROWING' :
          p.kind === 'worm' ? 'COPY ×' + p.copies : p.kind === 'drain' ? 'SURGE' : 'STEADY';
        const color = p.kind === 'crew' ? steel : p.suspended ? cyan : p.kind === 'drain' ? red : gold;
        text(c, label, 271, y, 18, color, 'center', 116);
        text(c, (p.suspended ? 0 : p.cpu * p.copies) + '%', 380, y, 19, '#d6e8ff');
        text(c, p.suspended ? 0 : p.mem * p.copies, 440, y, 19, '#d6e8ff');
      }
      panel(c, 9, 473, 462, 59, '#0e2038', danger ? red : '#36536e', 7);
      text(c, this.status, 240, 491, 21, this.done ? red : '#fff', 'center', 435);
      if (scan) {
        text(c, 'SCAN', 26, 515, 16, cyan, 'left');
        line(c, 87, 515, 448, 515, '#244565', 5); line(c, 87, 515, 87 + 361 * progress, 515, cyan, 5);
      } else text(c, banLock ? 'BAN OFFLINE   ' + Math.ceil(banLock / 60) + 's' :
        blocked + ' BLOCKED    /    ' + cleared + ' PURGED', 240, 515, 16, steel);
    },
  };
};
