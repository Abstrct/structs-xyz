import { h, showTooltip, hideTooltip } from '../core/dom';
import { GLOSSARY, termByKey, type Term } from '../data/glossary';
import { lessonById } from '../data/learn';
import { academy } from '../game/academy';

/** A word that explains itself: dotted underline, hover or tap for the plain meaning. */
export function term(key: string, label?: string, cls = ''): HTMLElement {
  wireTerms();
  const t = termByKey.get(key);
  return h('span', { class: 'term' + (cls ? ' ' + cls : ''), 'data-term': key, tabindex: 0, role: 'button', 'aria-label': t ? `${label || t.word}: ${t.short}` : label || key }, label || t?.word || key);
}

function tipFor(t: Term): HTMLElement {
  return h('div', { class: 'term-tip' }, h('div', { class: 't-label c-player' }, t.word), h('div', { class: 't-tiny' }, t.short));
}

let wired = false;
/** One set of listeners for every term on the page, whenever it was made. The tooltip is shared
 * with the 3D screens' hovers, so these only ever hide a tip a term put up. */
function wireTerms() {
  if (wired) return;
  wired = true;
  let showing = false;
  const at = (el: Element) => { const r = el.getBoundingClientRect(); return [r.left, r.bottom] as const; };
  const show = (el: Element, x?: number, y?: number) => {
    const t = termByKey.get((el as HTMLElement).dataset.term || '');
    if (!t) return;
    const [ax, ay] = x === undefined ? at(el) : [x, y!];
    showTooltip(ax, ay, tipFor(t), 'player');
    showing = true;
    academy.mark('glossary');
  };
  const hide = () => { if (showing) { showing = false; hideTooltip(); } };
  document.addEventListener('pointerover', (e) => { const el = (e.target as Element)?.closest?.('.term'); if (el && e.pointerType === 'mouse') show(el, e.clientX, e.clientY); });
  document.addEventListener('pointerout', (e) => { const el = (e.target as Element)?.closest?.('.term'); if (el && !el.contains(e.relatedTarget as Node)) hide(); });
  document.addEventListener('focusin', (e) => { const el = (e.target as Element)?.closest?.('.term'); if (el) show(el); });
  document.addEventListener('focusout', (e) => { if ((e.target as Element)?.closest?.('.term')) hide(); });
  // A tap on a term shows its meaning instead of clicking whatever it sits in; a tap elsewhere hides it.
  document.addEventListener('click', (e) => { const el = (e.target as Element)?.closest?.('.term'); if (el) { e.stopPropagation(); show(el); } else hide(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
}

/** The glossary as a list (the Academy's tab and the manual's). `filter` narrows by word or meaning. */
export function glossaryList(filter = '', onLesson?: (lessonId: string) => void): HTMLElement {
  const q = filter.trim().toLowerCase();
  const rows = GLOSSARY.filter((t) => !q || t.word.toLowerCase().includes(q) || t.short.toLowerCase().includes(q));
  return h('div', { class: 'gloss-list' }, ...(rows.length ? rows.map((t) => h('div', { class: 'gloss-row' },
    h('div', { class: 'gloss-word' }, t.word),
    h('div', { class: 'gloss-short' }, t.short),
    t.lesson && onLesson ? h('button', { class: 'gloss-lesson', onclick: () => onLesson(t.lesson!) }, (academy.isDone(t.lesson) ? '✓ ' : '') + 'Lesson: ' + (lessonById.get(t.lesson)?.title || '')) : null))
    : [h('div', { class: 't-tiny c-hint' }, 'No word matches that. Try “alpha”, “charge” or “hash”.')]));
}
