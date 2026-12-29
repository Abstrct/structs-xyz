import assert from 'node:assert/strict';
import { FrameBudget, renderRatio } from '../src/core/render';
import type { Engine as RenderEngine, Screen } from '../src/core/engine';

const desktop = { width: 1440, height: 900, dpr: 2, maxSide: 8192, software: false,
  coarse: false, quality: 'auto', look: 'modern' } as const;
const phone = { ...desktop, width: 390, height: 844, dpr: 3, coarse: true };
type View = Parameters<typeof renderRatio>[0];
function pixels(view: View, scale = 1) {
  const ratio = renderRatio(view, scale);
  return Math.floor(view.width * ratio) * Math.floor(view.height * ratio);
}

assert.ok(pixels(desktop) <= 2_500_000);
assert.ok(pixels(phone) <= 1_000_000);
assert.ok(renderRatio(phone, 1) > 1, 'retain detail on a high-density phone');
assert.equal(pixels(phone), pixels({ ...phone, width: phone.height, height: phone.width }));
assert.ok(pixels({ ...desktop, software: true }) <= 480_000);
assert.ok(pixels({ ...desktop, quality: 'high' }) > pixels(desktop));
assert.ok(renderRatio({ ...phone, quality: 'low' }, 1) <= 1);
assert.equal(renderRatio({ ...desktop, dpr: 1 }, 1), 1);
assert.equal(renderRatio({ ...desktop, look: 'dc' }, 1), 480 / desktop.height);
assert.ok(renderRatio({ ...desktop, width: 9000, height: 200, maxSide: 4096 }, 1) * 9000 <= 4096);
assert.ok(pixels({ ...desktop, width: 640, height: 480, dpr: 1 }, 0.55) >= 239_000);

const budget = new FrameBudget();
function play(fps: number, seconds: number) {
  let changes = 0;
  for (let frame = 0; frame < fps * seconds; frame++) if (budget.sample(1 / fps)) changes++;
  return changes;
}
assert.equal(budget.sample(8), false, 'ignore a long pause');
assert.equal(play(30, 2), 0, 'one slow interval is not pressure');
budget.reset();
assert.equal(play(30, 4), 1);
assert.ok(budget.scale < 1 && pixels(phone, budget.scale) < pixels(phone));
assert.equal(play(50, 10), 0, 'hold at intermediate frame rates');
assert.equal(play(30, 30), 2, 'hold at the lower limit after two more steps');
assert.ok(budget.strained);
const floor = budget.scale;
budget.reset();
assert.equal(budget.scale, floor, 'tab switches do not erase adaptation');
assert.equal(play(60, 6), 0, 'avoid oscillation');
assert.equal(play(60, 30), 3, 'recover at sustained full speed');
assert.equal(budget.scale, 1);
play(30, 4);
budget.reset(true);
assert.equal(budget.scale, 1, 'a deliberate settings change starts fresh');
console.log('render: resolution limits, mobile rotation and frame adaptation passed');

// Drive the real screen lifecycle headless. A slow import can leave several
// animation frames between exit and the next screen, even if exit failed.
Object.assign(globalThis, { window: Object.assign(new EventTarget(), { devicePixelRatio: 1 }) });
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null }, configurable: true });
const { Engine } = await import('../src/core/engine');
const engine: RenderEngine = Object.assign(Object.create(Engine.prototype), {
  scenes: new Set(), perf: new FrameBudget(), elapsed: 0, resize: () => {},
});
let exits = 0;
const screen = {
  scene: {},
  update() { assert.fail('An exited screen was updated'); },
  exit() { exits++; if (exits === 2) throw Error('cleanup failed'); },
} as unknown as Screen;
engine.setScreen(screen);
const capture = engine.capture();
engine.exitScreen();
engine.advance(0.5);
assert.equal(await capture, null);
assert.equal(await engine.capture(), null);
engine.setScreen(screen);
assert.throws(() => engine.exitScreen(), /cleanup failed/);
engine.exitScreen();
engine.advance(0.5);
assert.equal(exits, 2, 'Returning to a cached screen works and failure cleanup is idempotent');
console.log('render: suspended screens, capture cancellation and failed cleanup passed');
