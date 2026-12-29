/** Keep bulk work off the critical path for input and animation. Only
 * yield between batches. The caller publishes the finished result. */
export async function batches<T>(rows: readonly T[], step: number, consume: (batch: readonly T[]) => void, stop: () => boolean) {
  let until = performance.now() + 4;
  for (let i = 0; i < rows.length; i += step) {
    if (i && performance.now() >= until) {
      // A chain of boosted yield() continuations can still run ahead
      // of animation for several frames. Let input and paints go first.
      await (globalThis.scheduler?.postTask?.(() => {}, {priority:'background'}) ??
        new Promise<void>(resolve => setTimeout(resolve, 0)));
      until = performance.now() + 4;
    }
    if (stop()) return;
    consume(rows.slice(i, i + step));
  }
}
