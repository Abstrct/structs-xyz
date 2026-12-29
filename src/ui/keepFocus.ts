/* Menus that repaint themselves (the Academy's tiles, the Code Lab's list, the ops pages) replace
 * the very button that has focus. A keyboard or pad player would then find the cursor back at the
 * top of the page, so the cursor is put back where it was in the new paint:
 *   1. a control with a stable key (data-k, e.g. "job:12:cancel") goes back to the same key;
 *   2. failing that, to the same thing's other control ("job:12:retry" once 12 is cancelled);
 *   3. failing that, to the caller's fallback (after a quiz answer, its Next button);
 *   4. an unkeyed control (a tile, a tab) goes back to the same place among the unkeyed ones.
 * A keyed control is never landed on by position, so a press can't hit another move's Cancel. */

const CONTROLS = 'button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';
// Chrome can return rectangles for the contents of a closed disclosure.
// The summary itself (including its children) is still reachable.
export const blockedControl = (el: HTMLElement) => el.closest(':disabled,[hidden],[inert],details:not([open]) > :not(summary)');
export const topModal = () => [...document.querySelectorAll<HTMLElement>('.modal-back')].at(-1);

/** A page or dialog can reveal controls beyond the current viewport. */
export function stops(scope: HTMLElement) {
  const scroll = scope.matches('[data-pad-scroll],.modal-back');
  return [...scope.querySelectorAll<HTMLElement>(CONTROLS)].filter(el => {
    if (blockedControl(el)) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.right < 0 || r.left > innerWidth || (!scroll && (r.bottom < 0 || r.top > innerHeight))) return false;
    return getComputedStyle(el).visibility !== 'hidden';
  });
}

/** Bumpers and trapped Tab walk the same controls, including disclosures. */
export function stepFocus(panel: HTMLElement, back: boolean, focus = (el: HTMLElement) => el.focus()) {
  const all = stops(panel);
  if (!all.length) return;
  const at = all.indexOf(document.activeElement as HTMLElement);
  const next = back ? Math.max(0, at) - 1 : at + 1;
  focus(all[(next + all.length) % all.length]);
}

/** Focusable now: not disabled, not hidden, laid out. */
const usable = (el: HTMLElement) => !blockedControl(el) && el.getClientRects().length > 0;
const unkeyed = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(CONTROLS)].filter((el) => !el.dataset.k && usable(el));
const keyed = (key: string) => `[data-k="${CSS.escape(key)}"]`;

/** A live update may repaint the opener while a review holds focus. Only
 * return to that exact action in the same drawer, never to its neighbour. */
export function rememberFocus() {
  const el = document.activeElement as HTMLElement | null;
  const key = el?.dataset.k;
  const scope = el?.closest('.modal-back,[data-pad-scroll],.screen');
  return () => {
    const opener = el?.isConnected ? el : key ? scope?.querySelector<HTMLElement>(keyed(key)) : null;
    opener?.focus({ preventScroll: true });
  };
}

/** Run `repaint` over `root`, keeping focus as above if it was inside. */
export function keepFocus(root: HTMLElement, repaint: () => void, fallback?: () => HTMLElement | null) {
  const was = document.activeElement as HTMLElement | null;
  if (!was || was === root || !root.contains(was)) { repaint(); return; }
  const summary = was.matches('summary') && was.parentElement?.dataset.k;
  const key = summary || was.dataset.k || '';
  const place = key ? -1 : unkeyed(root).indexOf(was);
  repaint();
  const now = document.activeElement;
  if (now && now !== document.body) return;
  const find = (sel: string) => [...root.querySelectorAll<HTMLElement>(sel)].find(usable) ?? null;
  let to: HTMLElement | null = null;
  if (key) {
    to = find(keyed(key) + (summary ? ' > summary' : ''));
    const group = key.includes(':') ? key.slice(0, key.lastIndexOf(':') + 1) : '';
    if (!to && group) to = find(`[data-k^="${CSS.escape(group)}"]`);
    if (!to && fallback) { const f = fallback(); if (f && usable(f)) to = f; }
  } else if (place >= 0) {
    const list = unkeyed(root);
    to = list[Math.min(place, list.length - 1)] ?? null;
  }
  to?.focus({ preventScroll: true });
}
