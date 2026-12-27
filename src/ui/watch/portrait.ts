import { h } from '../../core/dom';

// The bridge never needs a renderer. Keep a cold or offline yard playable
// even when only the hull names and firing data are available.
export function portrait(id: number, size?: number) {
  const img = h('img', { alt: '', draggable: false });
  void import('../../gfx/hull/portrait').then(async ({ structPortrait }) => {
    if (!img.isConnected) return;
    const url = await structPortrait(id, 'base', 'player', size);
    if (url) img.src = url;
    else img.remove();
  }).catch(() => img.remove());
  return img;
}
