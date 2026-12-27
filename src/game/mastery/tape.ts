import { rngFor } from '../../core/util';
import { advance, dailyKey, decode, encode, HZ, input, start, type Run, type Mode } from './engine';
import { clamp, type Controls, type Factory, type Game, type Cue } from './station';
import type { Station } from './catalogue';

// Replays are versioned input tapes. The URL carries neither a score nor a commander.
// One change at most per tick, with cursor and stick precision identical on playback.
export const MAX_TAPE = 202000;
export type Tape = { mode: Mode; seed: string; mine?: Run; events: Map<number, Controls> };
export const neutral = (): Controls => ({ x:240, y:270, down:false, tap:false, dx:0, dy:0, held:0, press:0 });
const stamp = (c: Controls) => c.held | c.press << 5 | +c.tap << 10 | +c.down << 11;
const axis = (c: Controls) => (c.dx * 7 + 7) | (c.dy * 7 + 7) << 4;
const silent = () => {};
export const quiet = (c: Controls) => { c.press = 0; c.tap = false; };

export async function load(id: string): Promise<Factory | null> {
  switch (id) {
    case 'mine-blaster': return null;
    case 'machine-chemical-romance': return (await import('./refinery')).create;
    case 'last-line-of-defense': return (await import('./defense')).create;
    case 'we-be-jammin': return (await import('./jam')).create;
    case 'dont-hack-the-planet': return (await import('./wave')).create;
    case 'containment': return (await import('./containment')).create;
    case 'bunker-clean-up': return (await import('./cleanup')).create;
    case 'running-the-gauntlet': return (await import('./convoy')).create;
    case 'reconnect': return (await import('./reconnect')).create;
    default: throw new Error('Unknown station');
  }
}

function write(station: Station, tape: Tape) {
  if (tape.mine) return encode(tape.mine);
  let raw = '', last = 0;
  for (const [tick, c] of tape.events) {
    const flags = stamp(c), point = (c.x << 10) + c.y;
    let diff = tick - last;
    while (diff > 127) { raw += String.fromCharCode(128 | (diff & 127)); diff >>>= 7; }
    raw += String.fromCharCode(diff, flags & 255, (flags >> 8) | (point >>> 16) << 4, point >> 8 & 255, point & 255, axis(c));
    last = tick;
  }
  return ['v1', station.id, tape.mode, tape.seed, btoa(raw).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')].join('.');
}

export function read(s: Station, code: string): Tape | null {
  if (!code || code.length > MAX_TAPE) return null;
  if (s.id === 'mine-blaster') {
    const mine = decode(code);
    return mine && { mode:mine.mode, seed:mine.seed, mine, events:new Map() };
  }
  try {
    const [version, id, mode, seed, data] = code.split('.');
    if (version !== 'v1' || id !== s.id || mode !== 'daily' && mode !== 'classic' && mode !== 'practice' ||
      !/^[\w-]{1,32}$/.test(seed) || mode === 'daily' && dailyKey(new Date(seed)) !== seed) return null;
    const raw = atob(data.replaceAll('-','+').replaceAll('_','/'));
    const events = new Map<number, Controls>();
    let tick = 0, i = 0;
    while (i < raw.length) {
      let gap = 0, b, shift = 0;
      do {
        if (shift > 14) return null;
        b = raw.charCodeAt(i++); gap |= (b & 127) << shift; shift += 7;
      } while (b & 128);
      if (!gap || (tick += gap) > 360 * HZ || i + 5 > raw.length) return null;
      const low = raw.charCodeAt(i++), high = raw.charCodeAt(i++), bits = low | (high & 15) << 8;
      const point = high >> 4 << 16 | raw.charCodeAt(i++) << 8 | raw.charCodeAt(i++);
      const x = point >> 10, y = point & 1023, axes = raw.charCodeAt(i++), dx = ((axes & 15) - 7) / 7, dy = ((axes >> 4) - 7) / 7;
      if (x > 480 || y > 540 || dx > 1 || dy > 1) return null;
      events.set(tick, { x, y, dx, dy, down:!!(bits & 2048), tap:!!(bits & 1024), held:bits & 31, press:bits >> 5 & 31 });
    }
    const tape: Tape = { mode, seed, events };
    return write(s, tape) === code ? tape : null;
  } catch { return null; }
}

export class Flight {
  readonly game?: Game;
  readonly mine?: Run;
  readonly tape: Tape;
  private prev = neutral();

  constructor(readonly station: Station, factory: Factory | null, mode: Mode, seed?: string,
    private sound: (cue: Cue) => void = silent, readonly source?: Tape) {
    seed ??= mode === 'daily' ? dailyKey() : mode === 'practice' ? 'school' : Date.now().toString(36);
    if (factory) this.game = factory({ mode, random:rngFor('xyz/v1/' + station.id + '/' + mode + '/' + seed), sound });
    else this.mine = start(mode, seed);
    this.tape = { mode, seed, mine:this.mine, events:new Map() };
  }
  get state() { return this.game ?? this.mine!; }
  get buttons() { return this.game?.buttons ?? ['Lock', 'Reset']; }
  get status() {
    if (this.game) return this.game.status;
    const m = this.mine!;
    if (m.shot === 'aim') return m.bad ? 'Clipped edge · Reset to save streak' :
      'Shaft ' + (m.blasts + 1) + '   /   Lock ' + (m.cursor + 1) + ' of ' + m.segments.length + '   /   ×' + m.mult;
    return { charge:'Locked · Charging', fire:'Beam live', hit:'Wall strike  ' + m.gain, blast:'Vein struck  +' + m.gain + '   /   ×' + m.mult }[m.shot];
  }
  get stats(): Game['stats'] {
    if (this.game) return this.game.stats;
    const m = this.mine!;
    return [['Blasts', m.blasts], ['Best chain', m.bestStreak], ['Clean locks', m.cleanLocks + '/' + m.locks]];
  }
  get code() { return this.state.done ? write(this.station, this.tape) : ''; }

  step(raw: Controls) {
    if (this.state.done) return;
    if (this.mine) {
      const m = this.mine, phase = m.shot;
      if (!this.source && (raw.tap || (raw.press & 3))) {
        const reset = !!(raw.press & 2);
        if (input(m, reset ? 'reset' : 'lock')) this.sound(reset ? 'evade' : m.segments[m.cursor-1].clear ? 'select' : 'deny');
      }
      advance(m, m.tick + 1, this.source?.mine);
      if (m.shot !== phase) this.sound(({ charge:'charge', fire:'laser', blast:'explosion', hit:'impact', aim:'ping' } as const)[m.shot]);
      return;
    }
    const g = this.game!, tick = ++g.tick;
    if (this.source) {
      const event = this.source.events.get(tick);
      if (event) this.prev = { ...event };
    } else {
      const x = clamp(Math.round(raw.x), 0, 480), y = clamp(Math.round(raw.y), 0, 540);
      const dx = Math.round(clamp(raw.dx, -1, 1) * 7) / 7 || 0, dy = Math.round(clamp(raw.dy, -1, 1) * 7) / 7 || 0;
      if (this.prev.x !== x || this.prev.y !== y || this.prev.dx !== dx || this.prev.dy !== dy || stamp(this.prev) !== stamp(raw)) {
        this.prev = { ...raw, x, y, dx, dy };
        this.tape.events.set(tick, { ...this.prev });
      }
    }
    g.step(this.prev);
    quiet(this.prev);
    g.left = Math.max(0, Math.min(g.left, 360 * HZ - tick));
    if (!g.left) g.done = true;
  }
}

export function replay(s: Station, factory: Factory | null, tape: Tape, sound?: (cue: Cue) => void) {
  return new Flight(s, factory, tape.mode, tape.seed, sound, tape);
}

/** Derive a score from the recording again before offering it to the guild. */
export function scoreOf(s: Station, factory: Factory | null, tape: Tape) {
  if (tape.mine) return tape.mine.score;
  const f = replay(s, factory, tape), blank = neutral();
  while (!f.state.done) f.step(blank);
  for (const tick of tape.events.keys()) if (tick > f.state.tick) return null;
  return f.state.score;
}
