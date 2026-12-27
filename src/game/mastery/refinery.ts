/* Machine Chemical Romance. Three live requests, one runner, a two-place
 * synthesizer. A machine stays readable while the droid is in transit. */
import { clamp, seconds, type Brush, type Factory } from './station';
import { dot, glow, line, panel, poly, text } from './art';
import { cue } from '../../ui/mastery/rigArt';

const ink = '#071425', trim = '#516d85', cyan = '#66feee', gold = '#ffdb78';
const colors = ['#69e4ff', '#ff9452', '#d7a2ff'];
const titles = ['CRUSHER', 'SMELTER', 'CENTRIFUGE'];
const bay = (i: number) => 80 + i * 160;
const symbols = ['●', '▲', '◆'];
const floor = 217, bench = 352;
const brewTime = 150;
type Vessel = { bay: number; left: number };

function formula(c: Brush, digits: string, x: number, y: number, pitch: number) {
  for (let i = 0; i < digits.length; i++) {
    const d = Number(digits[i]), fill = colors[d], cx = x + (i - (digits.length - 1) / 2) * pitch;
    const r = Math.min(10, pitch * .4);
    if (d === 0) dot(c, cx, y, r, fill);
    else if (d === 1) poly(c, [cx, y - r, cx + r, y + r, cx - r, y + r], fill);
    else poly(c, [cx, y - r, cx + r, y, cx, y + r, cx - r, y], fill);
  }
}

function flask(c: Brush, x: number, y: number, i: number, full = 1) {
  const color = colors[i];
  c.save(); c.translate(x, y);
  glow(c, 0, 1, 25, color + '82');
  poly(c, [-5,-16, 5,-16, 5,-7, 14,9, 12,14, -12,14, -14,9, -5,-7], ink, '#caefff', 2);
  const h = 12 - 17 * full, r = 5 + (1 - full) * 6;
  poly(c, [-r,h, r,h, 12,10, 10,12, -10,12, -12,10], color);
  line(c, -6, -15, 6, -15, color, 4); line(c, -8, 3, -5, -3, '#fff', 2);
  c.restore();
}

function machine(c: Brush, i: number, t: number, active: boolean) {
  const color = colors[i];
  c.save(); c.translate(bay(i), 135);
  for (const s of [-1, 1]) {
    panel(c, 49 * s - 11, -52, 22, 94, '#0c2036', trim);
    panel(c, 49 * s - 6, -48, 12, 80, '#7893a8');
    line(c, 49 * s - 3, -48, 49 * s - 3, 33, '#bed1db', 3);
    for (const y of [-34, -18, 9]) panel(c, s * 49 - 10, y, 20, 6, '#203953', trim, 1);
  }
  poly(c, [-61,-38, 42,-38, 62,-17, 62,31, 48,43, -46,43, -62,29], '#455970', '#89aec1');
  poly(c, [-57,-33, 37,-33, 56,-13, 56,26, 42,38, -43,38, -57,24], '#15253d');
  if (i === 0) {
    for (const dir of [-1, 1]) {
      c.save(); c.translate(dir * 25, 2); c.rotate(dir * t * .026);
      for (let j = 0; j < 9; j++) {
        c.rotate(Math.PI * 2 / 9);
        panel(c, -5, -25, 10, 10, '#a4c5d6', '', 1);
      }
      dot(c, 0, 0, 20, '#537f98', '#d4edfd', 2);
      dot(c, 0, 0, 13, '#0a192b', color); dot(c, 0, 0, 7, '#7da5c3');
      c.restore();
    }
  } else if (i === 1) {
    glow(c, 0, 10, 75, '#ff662bbd');
    panel(c, -37, -19, 74, 50, '#ee6422', '#ffb242');
    for (let k = -2; k <= 2; k++) {
      const h = Math.cos(t * .12 + k * 5) * 11;
      poly(c, [k*12-12, 27, k*12+2, h-12, k*12+15, 27], '#ffcc59');
    }
    for (let k = -2; k <= 2; k++) line(c, k*15, -22, k*15, 30, '#4d2931', 4);
    line(c, -34, 24, 34, 24, '#fff0ab', 6);
  } else {
    dot(c, 0, 1, 34, '#152036', '#95b1ca', 3); dot(c, 0, 1, 29, '#392e5b', color);
    c.save(); c.rotate(t * .054);
    for (let k = 0; k < 6; k++) {
      c.rotate(Math.PI / 3);
      poly(c, [0, -25, 12, -21, 6, -4, -4, -5], color);
    }
    c.restore(); dot(c, 0, 0, 9, '#57779b', '#d9f9ff');
  }
  panel(c, -57, 38, 114, 11, '#192a43', trim, 2);
  if (active) glow(c, 0, 46, 48, color + '88');
  line(c, -49, 44, 49, 44, active ? color : trim, 4);
  c.restore();
}

function runner(c: Brush, x: number, y: number, flaskId: number, gait: number) {
  c.save(); c.translate(x, y);
  c.beginPath(); c.ellipse(0, 6, 28, 9, 0, 0, Math.PI * 2); c.fillStyle = '#010714a6'; c.fill();
  for (const sign of [-1, 1]) {
    panel(c, sign * 11 - 7, -9 + gait * sign, 14, 16, '#97bdca', ink, 3);
    panel(c, sign * 21 - 5, -22 - gait * sign, 10, 17, '#e18a35', ink);
  }
  panel(c, -16, -29, 32, 25, '#e6edf3', ink);
  panel(c, -10, -19, 20, 10, '#385166'); line(c, -6, -15, 6, -15, cyan, 3);
  panel(c, -21, -49, 42, 28, '#ffb73b', ink, 10);
  panel(c, -18, -42, 36, 17, '#0a2230', '#ebf4ff', 7);
  dot(c, -7, -34, 3, cyan); dot(c, 7, -34, 3, cyan);
  panel(c, -23, -47, 46, 6, '#ffdd79');
  if (flaskId >= 0) flask(c, 31, -22, flaskId);
  c.restore();
}

export const create: Factory = ({ mode, random, sound }) => {
  const stations = titles.map((_, i) => ({ recipe: '', due: 0, read: false, cooldown: i * 180, span: 0 }));
  const rack: Vessel[] = [];
  let x = 240, y = 292, tx = x, ty = y, moving = false;
  let carried = -1, mix = '', delivered = 0, misses = 0, cooked = 0, message = '', until = 0;
  let online = -1, activated = -120;

  function request(i: number, tick: number) {
    const r = stations[i], n = Math.min(8, 3 + Math.floor(tick / 1800));
    let code = '';
    for (let j = 0; j < n; j++) code += Math.floor(random() * 3);
    // Every live request is unique, even if the seed yielded a collision.
    while (stations.some(o => o.recipe === code)) code = ((Number(code[0]) + 1) % 3) + code.slice(1);
    r.recipe = code; r.read = false;
    r.due = r.span = Math.round(60 * Math.max(25, 32 + random() * 13 - tick / 300));
  }
  request(0, 0);
  const assigned = (i: number) => carried === i || rack.some(f => f.bay === i);
  const pending = () => stations.findIndex((r, i) => r.due && r.read && !assigned(i));
  const target = () => carried >= 0 ? carried : pending() >= 0 || rack.length ? 3 : stations.findIndex(r => r.due);
  const atBench = () => y >= bench - 14 && Math.abs(x - 240) < 95;
  const signal = (s: string, tick: number) => { until = tick + 72; message = s; };
  return {
    score: 0, tick: 0, left: seconds(mode, 120, 90) * 60, done: false, status: 'Tap the crusher to read its code',
    buttons: [...symbols, 'Undo', 'Mix'],
    get stats(): [string, number][] { return [['Delivered', delivered], ['Mixed', cooked], ['Errors', misses]]; },
    step(c) {
      this.left--;
      const miss = () => {
        misses++; sound('deny');
        if (mode === 'classic') this.left = Math.max(0, this.left - 600);
        else this.score = Math.max(0, this.score - 25);
      };
      for (const [i, r] of stations.entries()) {
        if (r.due && --r.due === 0) {
          miss(); r.cooldown = 220; r.recipe = '';
          if (carried === i) carried = -1;
          const index = rack.findIndex(f => f.bay === i);
          if (index >= 0) rack.splice(index, 1);
          signal(titles[i] + ' · ORDER EXPIRED', this.tick);
        } else if (!r.due && --r.cooldown <= 0) request(i, this.tick);
      }
      const brew = rack.find(f => f.left);
      if (brew && --brew.left === 0) { cooked++; this.score += 25; sound('ping'); }

      if (c.tap || c.down) {
        if (c.y <= floor) { tx = bay(clamp(Math.floor(c.x / 160), 0, 2)); ty = floor; }
        else if (c.y >= bench) { tx = 240; ty = bench; }
        else { tx = clamp(c.x, 30, 450); ty = c.y; }
      }
      if (c.dx || c.dy) {
        tx = clamp(x + c.dx * 6, 30, 450); ty = clamp(y + c.dy * 6, floor, bench);
      }
      const dist = Math.hypot(tx - x, ty - y), speed = Math.min(1, 4.4 / (dist || 1));
      x += (tx - x) * speed; y += (ty - y) * speed; moving = dist > 1;
      if (y <= floor + 12) {
        const i = Math.floor(x / 160), r = stations[i];
        if (r.due && !r.read) {
          r.read = true; this.score += 10; sound('select');
        } else if (r.due && carried === i) {
          this.score += 100; delivered++; carried = -1; r.recipe = ''; r.due = 0;
          activated = this.tick; online = i;
          r.cooldown = 180 + Math.floor(random() * 240);
          if (mode === 'classic') this.left = Math.min(21600 - this.tick, this.left + 600);
          signal('+100  ·  ' + titles[i] + ' ONLINE', this.tick); sound('confirm');
        }
      }
      if (atBench()) {
        if (carried < 0 && rack[0]?.left === 0) { carried = rack.shift()!.bay; sound('select'); }
        for (let j = 0; j < 3; j++) if (c.press & (1 << j) && mix.length < 8) { mix += j; sound('tick'); }
        if (c.press & 8) mix = mix.slice(0, -1);
        if (c.press & 16) {
          const i = stations.findIndex((r, j) => r.read && r.due && r.recipe === mix && !assigned(j));
          if (rack.length === 2) signal('RACK FULL', this.tick);
          else if (pending() < 0 || !mix) signal(!mix && pending() >= 0 ? 'ENTER SYMBOLS FIRST' : 'READ A CODE FIRST', this.tick);
          else if (i < 0) { signal('CODE MISMATCH', this.tick); miss(); mix = ''; }
          else { rack.push({ bay: i, left: brewTime }); mix = ''; sound('charge'); }
        }
      } else if (c.press) { tx = 240; ty = bench; }
      const i = target();
      this.status = carried >= 0 ? 'Deliver to ' + titles[i] : i === 3 ? !atBench() ? 'Walk to mixer' :
        pending() >= 0 ? 'Copy symbols, then Mix' : 'Brewing · collect flask' :
        i < 0 ? 'Waiting for next order' : 'Read ' + titles[i] + ' code';
    },
    intro(c, p) {
      // Pull away from the furnace as each of the three cells powers up.
      const z = 1 + 1.85 * (1 - cue(p, .06, .82));
      c.save();
      c.translate(240 * (1-z), (90 + 145 * cue(p, 0, .7)) * (1-z));
      c.scale(z,z);
      this.paint(c, false);
      for (const i of [1,0,2]) {
        const a = [.26, .02, .37][i], q = cue(p, a, a+.42);
        machine(c, i, 80*q-80, true);
        c.globalAlpha = Math.sin(q * Math.PI);
        glow(c, bay(i), 151, 95, colors[i] + 'e3');
        for (let j = -5; j <= 5; j++) {
          const x = bay(i) + j*13*q;
          const y = 162 - Math.sin(q*Math.PI*.78)*(60 + j*j%13*5);
          line(c, x, y, x-j*.32, y+6, '#fff6cf', 1.5);
        }
        c.globalAlpha = 1;
      }
      c.restore();
    },
    paint(c, reduced) {
      const t = reduced ? 0 : this.tick, dest = target();
      const g = c.createLinearGradient(0, 0, 0, 540);
      g.addColorStop(0, '#0e1d32'); g.addColorStop(.63, '#16405b'); g.addColorStop(1, '#02091b');
      c.fillStyle = g; c.fillRect(0, 0, 480, 540);
      for (let i = -3; i <= 3; i++) {
        const x0 = 240 + i * 73, x1 = 240 + i * 100;
        line(c, x0, 190, x1, 386, '#08162a', 4);
        line(c, x0 + 2, 190, x1 + 2, 386, '#285674', 2);
      }
      for (let i = 0; i < 5; i++) {
        const y = 200 + i * 41;
        line(c, 0, y, 480, y, '#0a213b', 3); line(c, 0, y+2, 480, y+2, '#285674', 2);
        for (let j = -2; j <= 2; j++) {
          const x = 240 + j * (74 + i * 5.7);
          line(c, x-6, y-5, x+6, y-5, '#537793', 2);
        }
      }
      for (let j = 0; j < 2; j++) {
        panel(c, 7 + 436 * j, 214, 30, 144, ink, trim);
        for (let k = 0; k < 7; k++) line(c, 12 + 436 * j, 225 + k * 19, 32 + 436 * j, 235 + k * 19, '#4d7991', 7);
      }
      for (const [i, r] of stations.entries()) {
        const color = colors[i], cx = bay(i);
        const pool = c.createLinearGradient(0, 178, 0, 288);
        pool.addColorStop(0, color + (dest === i ? '65' : '30')); pool.addColorStop(1, color + '00');
        c.fillStyle = pool; c.beginPath(); c.moveTo(cx-48,180); c.lineTo(cx+48,180);
        c.lineTo(cx+68,288); c.lineTo(cx-68,288); c.fill();
        if (!reduced && r.due) for (let j = 0; j < 6; j++) {
          const f = (t + j * 19) % 110 / 110;
          dot(c, cx + Math.cos(i + j * 18 + f) * 46, 251 - 58 * f, .8 + f, color + 'a3');
        }
        machine(c, i, t, r.due > 0);
        panel(c, cx - 74, 6, 148, 83, ink, dest === i ? gold : trim);
        text(c, titles[i], cx - 66, 26, 19, color, 'left', 97);
        if (r.due) {
          text(c, Math.ceil(r.due / 60), cx + 66, 26, 20, r.due < 480 ? '#ff8373' : '#fff', 'right');
          line(c, cx - 65, 79, cx - 65 + 130 * r.due / r.span, 79, r.due < 480 ? '#fc6557' : color, 4);
          if (r.read && !assigned(i)) formula(c, r.recipe, cx, 55, Math.min(25, 133 / r.recipe.length));
          else text(c, !r.read ? '?   READ' : carried === i ? 'DELIVER' : 'BREWING', cx, 54, 21, gold);
        } else text(c, 'ONLINE', cx, 56, 20, cyan);
      }
      if (dest >= 0) {
        const dx = dest === 3 ? 240 : bay(dest), dy = dest === 3 ? 356 : floor;
        c.save(); c.setLineDash([5, 10]); c.lineDashOffset = -t / 2;
        line(c, x, y, dx, dy, '#ffc968', 3); c.restore();
        const l = dy + (dest === 3 ? -1 : 1) * (10 + 3 * Math.sin(t * .1));
        poly(c, [dx-16,l-6, dx,l+6, dx+16,l-6, dx+16,l+2, dx,l+15, dx-16,l+2], gold, ink);
      }
      runner(c, x, y, carried, moving ? Math.sin(t * .32) * 4 : 0);
      if (this.tick - activated < 62) {
        const f = reduced ? .5 : (this.tick - activated) / 62;
        glow(c, bay(online), 140, 90, colors[online] + '4d');
        text(c, '+100', bay(online), 154 - 42 * f, 29, '#fff');
      }
      panel(c, 6, 376, 468, 158, '#091629', atBench() ? cyan : trim, 10);
      for (let i = 0; i < 2; i++) {
        const v = rack[i], cx = 48 + i * 74;
        panel(c, cx - 32, 392, 64, 125, '#152d49', trim, 8);
        panel(c, cx - 25, 406, 50, 83, ink, '#3b5f7c');
        if (v) {
          const f = 1 - v.left / brewTime;
          glow(c, cx, 451, 50, colors[v.bay] + '82'); flask(c, cx, 462, v.bay, f);
          for (let j = 0; j < 4; j++) dot(c, cx + 12 * Math.sin(j * 5), 445 - (t * .5 + j * 9) % 30, 2, colors[v.bay]);
          line(c, cx - 26, 503, cx - 26 + f * 52, 503, colors[v.bay], 4);
        } else text(c, '0' + (i + 1), cx, 449, 25, trim);
      }
      text(c, 'SYNTHESIZER', 315, 405, 23, cyan);
      panel(c, 174, 424, 284, 49, '#10263c', trim);
      if (mix) formula(c, mix, 316, 449, 30);
      else text(c, atBench() && pending() >= 0 ? 'ENTER CODE' : 'MIXER', 316, 449, 19, '#89acc3');
      text(c, this.tick < until ? message : this.status, 316, 502, 20, gold, 'center', 286);
    },
  };
};
