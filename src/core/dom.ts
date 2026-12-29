/* A tiny DOM kit: hyperscript, toasts, banners and a shared tooltip. */
import { withBase } from './base';
import { layerUrl, pfpAttrs, PFP_PARTS } from '../data/portrait';
import { rememberFocus, stepFocus, topModal } from '../ui/keepFocus';

type Child = Node | string | number | null | undefined | false | Child[];
type Props = Record<string, unknown> & { class?: string; style?: Partial<CSSStyleDeclaration> | string };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null) continue;
      // false means "absent" for attributes, but it is a real value for element properties (draggable, spellcheck).
      if (v === false && typeof (el as unknown as Record<string, unknown>)[k] !== 'boolean') continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style') {
        if (typeof v === 'string') el.setAttribute('style', v);
        else Object.assign(el.style, v);
      } else if (k.startsWith('on') && typeof v === 'function') {
        el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      } else if (k === 'html') {
        el.innerHTML = String(v);
      } else if ((k === 'href' || k === 'src') && typeof v === 'string' && v.startsWith('/') && !v.startsWith('//')) {
        // Root-relative links and files live under the site's base path (core/base.ts).
        el.setAttribute(k, withBase(v));
      } else if (k in el && typeof v !== 'string') {
        (el as unknown as Record<string, unknown>)[k] = v;
      } else {
        el.setAttribute(k, v === true ? '' : String(v));
      }
    }
  }
  append(el, children);
  return el;
}

function append(el: Node, children: Child[]) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el: Element) { while (el.firstChild) el.removeChild(el.firstChild); }

export const ui = () => document.getElementById('ui') as HTMLDivElement;

/* ── Toasts ─────────────────────────────────────────────────────────────── */
let toastBox: HTMLDivElement | null = null;
// The feed already has the full history. Play at most one deferred chime,
// preferring a milestone. Don't replay a backlog when a battle ends.
function gate() {
  let held = false;
  let pending: { run: () => void; big: boolean } | undefined;
  return {
    hold(on: boolean) {
      held = on;
      if (!on && pending) {
        const { run } = pending;
        pending = undefined;
        run();
      }
    },
    show(run: () => void, big = false) {
      if (!held) run();
      else if (big || !pending?.big) pending = { run, big };
    },
  };
}
export const { hold: holdNotices, show: whenNoticesShow } = gate();
export const { hold: holdRewards, show: whenRewardsShow } = gate();

/** Immediate feedback on the current interaction. Background events use
 * notify(). A confirmation should never hide an actionable failure. */
export function toast(text: string, kind: '' | 'player' | 'enemy' | 'warn' = '', ms = 3200, action?: { label: string; run: () => void; signal?: AbortSignal }) {
  if (action?.signal?.aborted) return;
  if (!action && kind !== 'warn' && kind !== 'enemy' && toastBox?.querySelector('.warn,.enemy,.has-action')) return;
  if (!toastBox || !toastBox.isConnected) { toastBox = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(toastBox); }
  const t = h('div', { class: 'toast ' + kind + (action ? ' has-action' : '') }, text,
    action ? h('button', { class: 'toast-act', onclick: () => { action.run(); t.remove(); } }, action.label) : null);
  action?.signal?.addEventListener('abort', () => t.remove(), { once: true });
  toastBox.replaceChildren(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, ms);
  return t;
}

/** Copy text and say so. The async clipboard is missing on plain-http hosts and can be refused,
 * so fall back to a hidden textarea, and as a last resort hand the text over in a prompt. */
export function copyText(text: string, ok: string, ms = 1600) {
  const fallback = () => {
    const ta = h('textarea', { readonly: true, style: 'position:fixed; left:-9999px; top:0; opacity:0' });
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch { copied = false; }
    ta.remove();
    if (copied) toast(ok, 'player', ms);
    else window.prompt('Copy this:', text);
  };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => toast(ok, 'player', ms), fallback);
  else fallback();
}

/* ── Banner ─────────────────────────────────────────────────────────────── */
export function banner(big: string, small: string, kind: 'player' | 'enemy' | 'neutral', ms = 2200) {
  const b = h('div', { class: 'banner ' + kind, role: 'status', 'aria-live': 'assertive' }, h('div', { class: 'small' }, small), h('div', { class: 'big' }, big));
  // The next combat cue supersedes the previous one.
  document.querySelectorAll('.banner').forEach(el => el.remove());
  document.body.appendChild(b);
  if (ms > 0) setTimeout(() => { b.classList.add('out'); setTimeout(() => b.remove(), 520); }, ms);
  return b;
}

/* ── Tooltip ────────────────────────────────────────────────────────────── */
let tip: HTMLDivElement | null = null;
let flashTimer = 0;
export function showTooltip(x: number, y: number, content: Node | string, kind = '') {
  // A newer tooltip outlives an older flash's countdown (flashTooltip sets its own after this).
  clearTimeout(flashTimer);
  if (!tip || !tip.isConnected) { tip = h('div', { class: 'tooltip' }); document.body.appendChild(tip); }
  tip.className = 'tooltip on ' + kind;
  clear(tip);
  tip.appendChild(typeof content === 'string' ? document.createTextNode(content) : content);
  const w = tip.offsetWidth, hgt = tip.offsetHeight;
  // Beside the pointer, flipped near an edge, and never off the screen (a phone is narrower than
  // most tooltips are flipped by). The CSS nudges it 14 px right and down, so the clamp allows for that.
  const clamp = (v: number, max: number) => Math.max(-6, Math.min(v, max));
  const px = clamp(x + 14 + w > window.innerWidth ? x - w - 28 : x, window.innerWidth - w - 22);
  const py = clamp(y + 14 + hgt > window.innerHeight ? y - hgt - 28 : y, window.innerHeight - hgt - 22);
  tip.style.left = px + 'px';
  tip.style.top = py + 'px';
}
export function hideTooltip() { if (tip) tip.classList.remove('on'); }
/** Show a tooltip for a few seconds (a touch tap's stand-in for hover). One shared timer, so a newer
 *  bubble is never hidden by an older one's countdown. */
export function flashTooltip(x: number, y: number, content: Node | string, ms = 2800) {
  showTooltip(x, y, content);
  clearTimeout(flashTimer);
  flashTimer = window.setTimeout(hideTooltip, ms);
}

/* ── Fade ───────────────────────────────────────────────────────────────── */
export function fade(on: boolean): Promise<void> {
  const f = document.getElementById('fade')!;
  f.classList.toggle('on', on);
  if (document.body.classList.contains('reduce-motion')) return Promise.resolve();
  return new Promise((r) => setTimeout(r, on ? 210 : 10));
}

/* ── Portraits ──────────────────────────────────────────────────────────── */
/** Layered pixel portrait from a player's pfpClientRenderAttributes JSON. */
export function portrait(attrs: string | Record<string, number> | null | undefined, cls = '', seed = ''): HTMLDivElement {
  const a = pfpAttrs(attrs, seed);
  const box = h('div', { class: 'pfp ' + cls });
  for (const p of PFP_PARTS) box.appendChild(h('img', { src: layerUrl(p, a[p]), alt: '', draggable: false }));
  return box;
}

/* ── Confirm ────────────────────────────────────────────────────────────── */
const openConfirms = new Set<() => void>();
/** Close every open confirm as "no" (screens call this on exit, so nothing dangles). */
export function dismissConfirms() { [...openConfirms].forEach((f) => f()); }

export function confirmBox(title: string, text: string | Node, ok = 'Confirm', tone: 'player' | 'enemy' = 'enemy', identities?: string): Promise<boolean> {
  return new Promise((resolve) => {
    const restore = rememberFocus();
    let settled = false;
    const done = (v: boolean) => {
      if (settled) return;
      settled = true;
      openConfirms.delete(cancel);
      back.remove();
      window.removeEventListener('keydown', key, true);
      restore();
      resolve(v);
    };
    const cancel = () => done(false);
    const key = (e: KeyboardEvent) => {
      if (topModal() !== back) return;
      e.stopImmediatePropagation();
      if (e.key === 'Escape') { e.preventDefault(); cancel(); }
      else if (e.key === 'Tab') { e.preventDefault(); stepFocus(back, e.shiftKey); }
      // Only a fresh press on the focused control can answer or reveal identities.
      else if ((e.key === 'Enter' || e.key === ' ') && (e.repeat || !back.contains(document.activeElement))) e.preventDefault();
    };
    const back = h('div', { class: 'modal-back confirm-back', onclick: (e: Event) => { if (e.target === back) done(false); } },
      h('div', { class: 'modal panel ' + tone, role:'dialog', 'aria-modal':'true', 'aria-label':title,
        style: 'width:min(400px, calc(100vw - 32px));max-height:90dvh;overflow-y:auto;overflow-wrap:anywhere' },
        h('div', { class: 'panel-head' }, h('span', { class: 't-label' }, title)),
        h('div', { class: 'panel-body col' },
          h('div', { class: 't-body' }, text),
          identities && h('details',{class:'confirm-identity'},h('summary',{tabindex:0,style:'cursor:pointer;padding:13px 0'},'Check identities'),
            h('div',{style:'white-space:pre-line'},identities)),
          h('div', { class: 'row', style: 'justify-content:flex-end; margin-top:6px;flex-wrap:wrap' },
            h('button', { class: 'btn ghost', style:'min-height:44px', onclick: cancel }, 'Cancel'),
            h('button', { class: 'btn ' + (tone === 'enemy' ? 'danger' : 'solid'), style:'min-height:44px', onclick: () => done(true) }, ok)))));
    document.body.appendChild(back);
    // Positive reviews can also spend funds or publish to the guild.
    back.querySelector<HTMLButtonElement>('.btn.ghost')?.focus();
    window.addEventListener('keydown', key, true);
    openConfirms.add(cancel);
  });
}
