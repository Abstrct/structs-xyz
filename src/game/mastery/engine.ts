/**
 * Struct Mastery · Mine Blaster. The timing drill designed by playstructs
 * (github.com/playstructs/structs-minigames, Apache-2.0), implemented here
 * as a fixed-clock simulation. No rendering, network or wall clock while
 * running. Only the versioned course and accepted inputs travel in a replay.
 */
import { rngFor } from '../../core/util';

export const HZ = 60, WIDTH = 400, OPENING = 64;
export const CHARGE = 21, AFTER_BLAST = 66, AFTER_HIT = 60;
export const MAX_CODE = 4096;
const LIMIT = HZ * 360, COOLDOWN = 8;
const modes = ['daily', 'classic', 'practice'] as const;
export type Mode = typeof modes[number];
export type Act = 'lock' | 'reset';
export interface Segment {
  x: number; clear: boolean; locked: boolean; lockedAt: number;
  pattern: 'sine' | 'bounce' | 'lurch';
  center: number; amplitude: number; phase: number; speed: number;
}

export interface Run {
  mode: Mode; seed: string; tick: number; left: number; done: boolean;
  score: number; streak: number; bestStreak: number; mult: number;
  blasts: number; hits: number; resets: number; locks: number; cleanLocks: number;
  splits: number[]; inputs: { tick: number; act: Act }[];
  shot: 'aim' | 'charge' | 'fire' | 'hit' | 'blast'; shotTick: number;
  cursor: number; segments: Segment[]; beamW: number; hit: number;
  beam: number; bad: boolean; gain: number;
}

export const dailyKey = (d = new Date()) => d.toISOString().slice(0, 10);
export const length = { daily: 60, classic: 90, practice: 30 };

/** A half-wave rational approximation. Only basic IEEE arithmetic enters
 * collision tests, so near-edge recordings agree between JS engines. */
function sine(phase: number) {
  const h = 2 * (phase - Math.floor(phase));
  const x = h >= 1 ? h - 1 : h;
  const f = x * (1 - x);
  return (h >= 1 ? -16 : 16) * f / (5 - 4 * f);
}

function move(r: Run) {
  const age = r.shotTick / HZ;
  // Integrate the speed ramp analytically. Seeking, ghost and realtime agree.
  const t = r.mode === 'practice' ? age : age * (1 + (r.tick / HZ - age / 2) / 150);
  for (const s of r.segments) {
    if (s.locked) continue;
    const u = s.phase + s.speed * t;
    const wave = s.pattern === 'bounce' ? 1 - 4 * Math.abs(u - Math.floor(u + .25) - .25)
      : sine(s.pattern === 'lurch' ? u - .07 * sine(2 * u) : u);
    s.x = s.center + s.amplitude * wave;
    s.clear = Math.abs(s.x - WIDTH / 2) * 2 <= OPENING - r.beamW;
  }
}

function aim(r: Run) {
  const practice = r.mode === 'practice';
  const n = practice ? 3 : Math.min(8, 4 + Math.floor(r.blasts / 3));
  const random = rngFor('mine-v1/' + r.mode + '/' + r.seed + '/' + r.blasts);
  r.beamW = practice ? 14 : Math.max(8, Math.round(14 + 12 * random() - (n - 4) * 2.5));
  const patterns = ['sine', 'bounce', 'lurch'] as const;
  const count = practice || r.blasts < 2 ? 1 : r.blasts < 5 ? 2 : 3;
  r.segments = Array.from({ length: n }, (_, i) => {
    const guide = practice && !r.blasts;
    return {
      x: 0, clear: false, locked: false, lockedAt: -1,
      pattern: patterns[Math.floor(random() * count)],
      center: practice ? WIDTH / 2 : 190 + random() * 20,
      amplitude: practice ? 70 : 70 + random() * 55,
      phase: (i % 2) * .5 + (guide ? .25 : .15 + random() * .2),
      speed: ((i % 2) ? -1 : 1) * (guide ? [.19, .29, .22][i] : practice ? .18 + random() * .07 :
        (.22 + random() * .20) * (1 + r.blasts * .07)),
    };
  });
  r.shot = 'aim'; r.cursor = r.shotTick = r.beam = r.gain = 0;
  r.hit = -1; r.bad = false;
  move(r);
}

export function start(mode: Mode, seed = mode === 'daily' ? dailyKey() : mode === 'practice' ? 'school' : Date.now().toString(36)): Run {
  const r: Run = {
    mode, seed, tick: 0, left: length[mode] * HZ, done: false,
    score: 0, streak: 0, bestStreak: 0, mult: 1,
    blasts: 0, hits: 0, resets: 0, locks: 0, cleanLocks: 0,
    splits: [], inputs: [], shot: 'aim', shotTick: 0, segments: [],
    cursor: 0, beamW: 0, hit: -1, beam: 0, bad: false, gain: 0,
  };
  aim(r);
  return r;
}

/** Accept at most one input per clamp cycle. Reset costs elapsed time only. */
export function input(r: Run, act: Act): boolean {
  if (r.done || r.shot !== 'aim' || r.tick - (r.inputs.at(-1)?.tick ?? -COOLDOWN) < COOLDOWN) return false;
  if (act === 'reset') {
    if (!r.cursor) return false;
    r.resets++;
    aim(r);
  } else {
    const s = r.segments[r.cursor++];
    s.locked = true;
    s.lockedAt = r.tick;
    r.locks++;
    if (s.clear) r.cleanLocks++;
    else if (!r.bad) { r.hit = r.cursor - 1; r.bad = true; }
    if (r.cursor === r.segments.length) {
      r.shot = 'charge';
      r.shotTick = 0;
    }
  }
  r.inputs.push({ tick: r.tick, act });
  return true;
}

function impact(r: Run) {
  if (r.bad) {
    r.shot = 'hit';
    r.hits++;
    r.streak = 0;
    r.gain = -Math.min(r.score, 50);
  } else {
    r.shot = 'blast';
    r.blasts++;
    r.splits.push(r.tick);
    r.bestStreak = Math.max(r.bestStreak, ++r.streak);
    r.gain = r.mult * 100;
    if (r.mode === 'classic') r.left = Math.min(r.left + 5 * HZ, Math.max(0, LIMIT - r.tick));
  }
  r.score += r.gain;
  r.mult = Math.min(4, 1 + r.streak);
}

/** Jump from one transition to the next. The final lock commits the shot
 * before the buzzer. An airborne beam resolves even with no time left. */
function seek(r: Run, to: number) {
  while (!r.done && r.tick < to) {
    const duration = r.shot === 'charge' ? CHARGE : r.shot === 'fire' ?
      (r.bad ? 3 + Math.floor(17 * r.hit / r.segments.length) : 20)
      : r.shot === 'hit' ? AFTER_HIT : r.shot === 'blast' ? AFTER_BLAST : Infinity;
    const flight = r.shot === 'charge' || r.shot === 'fire';
    const step = Math.min(to - r.tick, duration - r.shotTick, flight ? Infinity : r.left);
    r.tick += step;
    r.left = Math.max(0, r.left - step);
    r.shotTick += step;
    if (r.shot === 'aim') move(r);
    if (r.shot === 'fire') r.beam = r.shotTick / duration;
    if (r.shotTick === duration) {
      r.shotTick = 0;
      if (r.shot === 'charge') r.shot = 'fire';
      else if (r.shot === 'fire') impact(r);
      else aim(r);
    }
    r.done = !r.left && r.shot !== 'charge' && r.shot !== 'fire';
  }
}

/** Absolute tick. An input stamped N runs at the start of step N → N+1,
 * just as on the live machine. Use playback to jump backwards. */
export function advance(r: Run, toTick: number, recording?: Run): void {
  const to = Math.floor(toTick);
  if (recording && recording !== r) {
    for (let i = r.inputs.length; i < recording.inputs.length; i++) {
      const a = recording.inputs[i];
      if (a.tick >= to) break;
      seek(r, a.tick);
      if (r.tick !== a.tick || !input(r, a.act)) return;
    }
  }
  seek(r, to);
}

export function playback(recording: Run, toTick: number) {
  const r = start(recording.mode, recording.seed);
  advance(r, toTick, recording);
  return r;
}

/** Base64url v1. The first byte selects version and mode. The seed and
 * action count precede signed-by-action delta ticks (7 data bits per byte).
 * No submitted score, player identifier, planet or extractor in the code. */
export function encode(r: Run): string {
  if (!r.done || !/^[a-zA-Z0-9_-]{1,48}$/.test(r.seed)) return '';
  let bytes = String.fromCharCode(16 + modes.indexOf(r.mode), r.seed.length, r.inputs.length >> 8, r.inputs.length & 255) + r.seed;
  let last = 0;
  for (const { tick, act } of r.inputs) {
    let v = (tick - last) * 2 + Number(act === 'reset');
    last = tick;
    while (v >= 128) { bytes += String.fromCharCode((v & 127) | 128); v >>>= 7; }
    bytes += String.fromCharCode(v);
  }
  return btoa(bytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function decode(code: string): Run | null {
  if (typeof code !== 'string' || code.length > MAX_CODE || !/^[\w-]+$/.test(code)) return null;
  try {
    const bytes = atob(code.replaceAll('-', '+').replaceAll('_', '/'));
    const mode = modes[bytes.charCodeAt(0) - 16];
    const n = bytes.charCodeAt(2) * 256 + bytes.charCodeAt(3);
    let i = 4 + bytes.charCodeAt(1);
    const seed = bytes.slice(4, i);
    if (!mode || !/^[a-zA-Z0-9_-]{1,48}$/.test(seed) || n > bytes.length - i) return null;
    if (mode === 'daily' && (!/^\d{4}-\d\d-\d\d$/.test(seed) || dailyKey(new Date(seed)) !== seed)) return null;
    const r = start(mode, seed);
    for (let j = 0; j < n; j++) {
      let v = 0;
      for (let shift = 0; ; shift += 7) {
        if (shift > 14 || i >= bytes.length) return null;
        const b = bytes.charCodeAt(i++);
        v |= (b & 127) << shift;
        if (b < 128) break;
      }
      seek(r, r.tick + (v >>> 1));
      if (!input(r, v & 1 ? 'reset' : 'lock')) return null;
    }
    if (i !== bytes.length) return null;
    seek(r, Infinity);
    return encode(r) === code ? r : null;
  } catch { return null; }
}
