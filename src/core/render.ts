/** Rendering policy only. Never scale the DOM, input coordinates, or simulation clocks. */
export type Quality = 'auto' | 'high' | 'low';
export type Look = 'dc' | 'modern';

type View = {
  width: number; height: number; dpr: number; maxSide: number;
  coarse: boolean; software: boolean; look: Look; quality: Quality;
};

/** Hard ceiling on the number of pixels allocated across the HDR chain. A tablet in
 * landscape and portrait has the same budget, even if its device pixel ratio is 3+. */
export function renderRatio(v: View, scale: number) {
  const { width, height, dpr, maxSide, software, coarse, quality, look } = v;
  const budget = software ? 480_000
    : quality === 'low' ? 900_000
    : quality === 'high' ? (coarse ? 1_600_000 : 4_000_000)
    : coarse ? 1_000_000 : 2_500_000;
  const cap = Math.min(dpr, software || quality === 'low' ? 1 : 2, maxSide / Math.max(width, height));
  const base = Math.min(cap, Math.sqrt(budget / (width * height)));
  if (look === 'dc') return Math.min(base, 480 / height);
  // Don't turn a small window into a postage stamp on a busy machine.
  return Math.min(base, Math.max(base * scale, Math.sqrt(240_000 / (width * height))));
}

/** Measure sustained frame pressure, not one shader compile or a tab switch.
 * Each step sheds about a third of the shaded pixels. Recovery is deliberately
 * slower so the render targets aren't constantly reallocated near the threshold. */
export class FrameBudget {
  private level = 0;
  private frames = 0;
  private seconds = 0;
  private trend = 0;
  get scale() { return 1 - 0.15 * this.level; }
  get strained() { return this.level >= 2; }

  reset(restore = false) {
    if (restore) this.level = 0;
    this.frames = this.seconds = this.trend = 0;
  }

  /** Returns true exactly when the renderer needs to resize. */
  sample(dt: number): boolean {
    if (!(dt > 0 && dt < 0.5)) return false;
    this.frames++;
    this.seconds += dt;
    if (this.seconds < 1.5) return false;
    const fps = this.frames / this.seconds;
    this.seconds = this.frames = 0;
    if (fps < 42 && this.level < 3) this.trend = Math.min(0, this.trend) - 1;
    else if (fps >= 56 && this.level > 0) this.trend = Math.max(0, this.trend) + 1;
    else this.trend = 0;
    if (this.trend > -2 && this.trend < 6) return false;
    this.level += this.trend < 0 ? 1 : -1;
    this.trend = 0;
    return true;
  }
}
