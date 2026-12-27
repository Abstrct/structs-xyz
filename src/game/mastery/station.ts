// Simulations run at a fixed 60 Hz. Draw must never change game state or use the scenario RNG.
import type { Mode } from './engine';
import type { audio } from '../../core/audio';

export type Cue = Parameters<typeof audio.play>[0];
export type Brush = CanvasRenderingContext2D;
export interface Controls {
  x: number; y: number; // cursor in 480 x 540 world coordinates
  down: boolean; tap: boolean; // canvas pointer held, just pressed
  dx: number; dy: number; // arrow / WASD / virtual stick / pad direction, -1..1
  held: number; press: number; // buttons bitmask (1, 2, 4, 8, 16), held or just pressed
}
export interface Game {
  score: number; // integer
  left: number; // ticks remaining, managed by your game. 0 ends the run
  tick: number; // ticks elapsed. Host increments just before step
  done: boolean; // end early at defeat
  status: string; // short dynamic cue in HUD, up to 36 characters
  stats: [string, number | string][]; // up to 3 named stats shown on results
  step(c: Controls): void;
  intro?(ctx: Brush, progress: number): void;
  paint(ctx: Brush, reduced: boolean): void; // 480 x 540, host handles scaling
  buttons: string[]; // 0 to 5 labels, may update. First is Space, others use 2–5. Also supports 1 for first
  stick?: boolean; // display a 2D touch joystick in controls strip
}
export interface Options {
  mode: Mode;
  random(): number;
  sound(cue: Cue): void;
}
export type Factory = (options: Options) => Game;
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const seconds = (mode: Mode, classic: number, daily = 90) => mode === 'practice' ? 30 : mode === 'daily' ? daily : classic;
