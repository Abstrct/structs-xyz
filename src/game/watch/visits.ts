/* Arrival order and block time are unrelated. An observation can arrive
 * late, without a time or with a corrected time. Only acknowledge its stable
 * ID. Keep two pulse windows of compact local markers, never the report. */
import { hash32 } from '../../core/util';

const limit = 1024;
export const visitId = (id: string) => hash32(id).toString(36) + '.' + hash32('!' + id).toString(36);

export function readVisits(raw: string | null) {
  // Old exit timestamps have no evidence that any particular row was read.
  const ids = raw && raw.length <= limit * 16 ? raw.split(',') : [];
  return new Set(ids.filter(id => /^[a-z0-9]{1,7}\.[a-z0-9]{1,7}$/.test(id)).slice(-limit));
}

export function markVisits(known: Set<string>, observed: string[]) {
  return new Set([...new Set([...known, ...observed])].slice(-limit));
}

/** Only eligible rows in this view, never the entire backing feed. */
export function eligible(displayed: Iterable<string>, exposed: Set<string>, seen: Set<string>) {
  return [...displayed].filter(id => exposed.has(id) && !seen.has(id));
}

const hour = 3_600_000;
const shift = 8 * hour;
const day = 24 * hour;
const shiftStart = (at: number) => Math.floor(at / shift) * shift;

// Only epoch milliseconds expressible in the log's four-digit UTC year.
export const eventTime = (at: number) => Number.isSafeInteger(at) && at > 0 && at < 253402300800000 ? at : 0;
// Match pulseHours: 23 whole UTC hours plus the current partial hour.
export const chartStart = (now: number) => (Math.floor(now / hour) - 23) * hour;
export function sourceWindow(at: number, now: number) {
  if (!eventTime(at) || at > now) return 'unclear';
  return at < chartStart(now) ? 'earlier' : 'chart';
}

// A number pins an absolute, half-open UTC shift. Its identity must survive
// midnight, new receipts, a corrected block time and an empty result.
export type LogPeriod = string | number;
export function matchesTime(period: LogPeriod, at: number, unseen: boolean, now: number) {
  if (period === 'all') return true;
  if (period === 'new') return unseen;
  const window = sourceWindow(at, now);
  if (typeof period === 'number') return unseen && window !== 'unclear' && shiftStart(at) === period;
  if (period === '1' || period === '24') return window !== 'unclear' && at > now - Number(period) * hour;
  return unseen && window === period;
}

export function eventDay(at: number, now: number) {
  const days = Math.floor(now / day) - Math.floor(at / day);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : new Date(at).toISOString().slice(0, 10);
}

export function shiftLabel(start: number, now: number) {
  const from = start % day / hour;
  return eventDay(start, now) + ' · ' + String(from).padStart(2, '0') + '–' + String(from + 8).padStart(2, '0') + ' UTC';
}

/** Pulse is already sorted newest first. Catch up in source order within
 * one shift. Unknown times are never candidates for the oldest action. */
export function crewView<T extends { token: string; role: string; at: number }>(
  events: T[], seen: ReadonlySet<string>, category: string, period: LogPeriod, now: number, withShifts = true,
) {
  const counts = { chart: 0, earlier: 0, unclear: 0 };
  const filtered: T[] = [], unclear: T[] = [], shifts: number[] = [];
  let unseen = 0, future = Infinity;
  for (const e of events) {
    const unread = !seen.has(e.token);
    if (unread) unseen++;
    if (e.at > now) future = Math.min(future, e.at);
    if (category && e.role !== category) continue;
    const window = sourceWindow(e.at, now);
    if (unread) {
      counts[window]++;
      if (withShifts && window !== 'unclear') {
        const start = shiftStart(e.at);
        if (shifts.at(-1) !== start) shifts.push(start);
      }
    }
    if (matchesTime(period, e.at, unread, now)) (window === 'unclear' ? unclear : filtered).push(e);
  }
  if (typeof period === 'number') filtered.reverse();
  else filtered.push(...unclear);
  shifts.reverse();
  const next = typeof period === 'number' ? shifts.find(at => at > period) : undefined;
  return { counts, filtered, unseen, future, shifts, next };
}
