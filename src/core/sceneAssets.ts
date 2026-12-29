import { asset } from './base';

// A failed link can still have a CSSStyleSheet, and the bundler treats even
// failed preloads as already requested. Remember resource errors for the
// sheets this import actually added. A different panel can open in parallel.
const missed = new Map<string, HTMLLinkElement[]>();
const loading = new Map<string, Promise<void>>();

function watch(group: string, link: HTMLLinkElement) {
  return new Promise<void>(resolve => {
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => {
      const sheets = missed.get(group) ?? [];
      sheets.push(link);
      missed.set(group, sheets);
      resolve();
    }, { once: true });
  });
}

function replace(group: string, old: HTMLLinkElement) {
  const link = old.cloneNode() as HTMLLinkElement;
  const job = watch(group, link);
  old.replaceWith(link);
  return job;
}

/** Group screens that share a stylesheet (see the CSS groups in vite.config).
 * On a deliberate retry, keep the cascade order and wait for all repairs
 * before the new scene can take input. No retries while the player is away. */
export function withStyles<T>(group: string, load: () => Promise<T>): Promise<T> {
  // Practice needs only the shared sheet. Keep it playable if just the
  // live bridge is missing from the installed game's cache.
  for (const name of group === 'live' ? ['helion', group] : [group]) {
    const pending = loading.get(name);
    if (pending) return pending.then(() => withStyles(group, load));
    const retry = missed.get(name);
    if (!retry) continue;
    missed.delete(name);
    const repair = Promise.all(retry.map(link => replace(name, link))).then(() => {
      if (missed.has(name)) throw Error('Style unavailable');
    }).finally(() => loading.delete(name));
    loading.set(name, repair);
    return repair.then(() => withStyles(group, load));
  }
  // Vite appends its preload links synchronously before returning the import
  // promise. Scope listeners to that batch, never to unrelated requests.
  const head = document.head;
  const before = head.lastElementChild;
  const job = load();
  const styles = location.origin + asset('/assets/');
  for (let el = head.lastElementChild; el && el !== before; el = el.previousElementSibling) {
    if (el instanceof HTMLLinkElement && el.rel === 'stylesheet' && el.href.startsWith(styles)) {
      // Another view can open during the first download. Vite skips URLs
      // already in the document, even if they have yet to return. Only
      // wait for the sheet so unrelated scripts can't delay that view.
      const name = el.href.startsWith(styles + 'helion-') ? 'helion' : group;
      const waiting: Promise<void> = Promise.all([loading.get(name), watch(name, el)]).then(() => {
        if (loading.get(name) === waiting) loading.delete(name);
      });
      loading.set(name, waiting);
    }
  }
  return job;
}
