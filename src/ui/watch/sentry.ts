import { contact } from './names';
import { h } from '../../core/dom';
import { changes, observe, sightingStatus, type Sighting } from '../../game/watch/scout';
import { REFRESH_AFTER } from '../../game/watch/shift';
import { watchKey } from '../../game/watch/store';
import { action, buttons, note, stamp } from './kit';

const INTERVAL = 90_000;
const DURATION = 600_000;

/** A deliberately short, visible-tab watch. One outstanding read at most,
 * and no background writes, alerts outside the app, or orders. A change
 * ends the watch so that the next refresh can't erase the comparison. */
export function sentry(s: Sighting, use: (fresh: Sighting, changed: boolean) => void) {
  let timer = 0, generation = 0, running = false;
  let pending: AbortController | undefined;
  let detach: (() => void) | undefined;
  const key = watchKey();
  const detail = note('');
  const feedback = h('div', { class: 'gw-sentry-note', role: 'status' });
  const meter = h('div', { class: 'gw-samples', 'aria-hidden': 'true' });
  const btn = action('Watch for changes', 'sentry', toggle);
  const root = buttons(btn, detail, meter, feedback);
  root.classList.add('gw-sentry');
  btn.title = 'Read this planet every 90 seconds for ten minutes while visible';
  const stop = () => {
    generation++;
    running = false;
    detach?.();
    detach = undefined;
    pending?.abort();
    pending = undefined;
    window.clearInterval(timer);
    timer = 0;
    root.classList.remove('watching');
    btn.setAttribute('aria-pressed', 'false');
    btn.textContent = 'Watch for changes';
    detail.textContent = '';
    meter.replaceChildren();
    feedback.replaceChildren();
  };
  function toggle() {
    if (running) { stop(); return; }
    running = true;
    let clock = Date.now();
    const end = clock + DURATION;
    const run = ++generation;
    let due = clock + INTERVAL, count = 0, latest = s;
    const slots = Math.floor(DURATION / INTERVAL);
    const samples = () => meter.replaceChildren(...Array.from({ length: slots },
      (_, i) => h('i', { class: i < count ? 'checked' : '' })));
    samples();
    root.classList.add('watching');
    btn.setAttribute('aria-pressed', 'true');
    btn.textContent = 'Stop watch';
    feedback.replaceChildren();
    const tick = async () => {
      if (run !== generation) return;
      if (!root.isConnected) { stop(); return; }
      const now = Date.now();
      if (now < clock) {
        stop();
        feedback.append(note('Device clock moved back. Check the time and restart the watch.', true));
        return;
      }
      clock = now;
      if (now >= end) {
        stop();
        samples();
        feedback.append(note('Watch ended · ' + count + (count === 1 ? ' check.' : ' checks.')));
        if (count) {
          feedback.append(note('No changes observed. ' + sightingStatus(latest) + ' · ' +
            latest.target.ore + ' ore · ' + stamp(latest.at, true)));
          const finished = generation;
          const fresh = () => {
            const age = Date.now() - latest.at;
            return age >= 0 && age < REFRESH_AFTER;
          };
          if (fresh()) {
            feedback.append(action('Pin last check', 'keep-check', () => {
              if (finished !== generation || !root.isConnected || key !== watchKey() || document.hidden) return;
              if (fresh()) use(latest, false);
              else {
                feedback.replaceChildren(note('Last check expired. Scan again.'));
                btn.focus();
              }
            }));
          }
        }
        return;
      }
      if (document.hidden || navigator.onLine === false) {
        clearInterval(timer);
        timer = 0;
        pending?.abort();
        pending = undefined;
        detail.textContent = 'Paused · waiting for this tab and a connection';
        return;
      }
      if (key !== watchKey()) { stop(); return; }
      if (!timer) timer = window.setInterval(tick, 1000);
      if (pending) return;
      if (now < due) {
        detail.textContent = 'Visible tab · next check in ' + Math.ceil((due - now) / 1000) + 's · ' + Math.ceil((end - now) / 60000) + 'm left';
        return;
      }
      const attempt = pending = new AbortController();
      detail.textContent = 'Checking ' + contact(s.target).world + '…';
      try {
        const next = await observe(s.target.planetId, attempt.signal);
        if (attempt.signal.aborted || !root.isConnected || key !== watchKey() || Date.now() >= end) return;
        if (next.height < latest.height || next.at <= latest.at || next.at < clock) throw new Error('Check the planet manually.');
        count++;
        if (changes(s, next).length) {
          stop();
          use(next, true);
          return;
        }
        latest = next;
        samples();
        feedback.replaceChildren(note(count + '/' + slots + ' · No change · ' + stamp(next.at, true)));
      } catch {
        if (attempt.signal.aborted) return;
        stop();
        feedback.append(note('Watch paused after an incomplete read. Check again.', true));
      } finally {
        if (attempt === pending) {
          due = Date.now() + INTERVAL;
          pending = undefined;
        }
      }
    };
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('online', tick);
    window.addEventListener('offline', tick);
    detach = () => {
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('online', tick);
      window.removeEventListener('offline', tick);
    };
    void tick();
  }
  return { root, stop };
}
