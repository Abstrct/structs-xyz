import { dailyKey, type Mode } from './engine';
import type { Station } from './catalogue';
import { MAX_TAPE, type Flight } from './tape';

export interface Result { score: number; code: string; day: string }
export interface Records { plays: number; today?: Result; best?: Result; practice?: Result; daily?: Result; recent: number[] }
const volatile = new Map<string, Records>();
const storageKey = (owner: string, s: Station) => 'xyz.mastery.v1:' + owner + ':' + s.id;
const score = (v: number) => Number.isSafeInteger(v) && v >= 0 && v <= 1_000_000;
const valid = (v?: Result) => v && score(v.score) && typeof v.day === 'string' && /^\d{4}-\d\d-\d\d$/.test(v.day) &&
  typeof v.code === 'string' && v.code.length <= MAX_TAPE ? v : undefined;

export function records(owner: string, s: Station): Records {
  const key = storageKey(owner, s);
  try {
    const r = volatile.get(key) || JSON.parse(localStorage.getItem(key) || 'null');
    if (r) return {
      plays:score(r.plays) ? r.plays : 0, best:valid(r.best), practice:valid(r.practice), daily:valid(r.daily),
      today:valid(r.today)?.day === dailyKey() ? valid(r.today) : undefined,
      recent:Array.isArray(r.recent) ? r.recent.slice(0, 10).filter(score) : [],
    };
  } catch { /* Storage can be disabled or corrupt. */ }
  return { plays:0, recent:[] };
}
export const personal = (r: Records, m: Mode) => m === 'classic' ? r.best : m === 'daily' ? r.today : r.practice;
export function finish(owner: string, f: Flight) {
  if (!f.state.done || f.source || !score(f.state.score)) throw new Error('Only completed local runs can enter your log.');
  const key = storageKey(owner, f.station), r = records(owner, f.station);
  const mode = f.tape.mode, now = dailyKey(), day = mode === 'daily' ? f.tape.seed : now;
  const res: Result = { score:f.state.score, code:f.code, day };
  const prev = personal(r, mode);
  const improved = (!prev || res.score > prev.score) && (mode !== 'daily' || day === now);
  if (improved) r[mode === 'classic' ? 'best' : mode === 'daily' ? 'today' : 'practice'] = res;
  if (mode === 'daily' && (!r.daily || res.score > r.daily.score)) r.daily = res;
  r.plays++;
  if (mode === 'classic') r.recent = [res.score, ...r.recent.slice(0, 9)];
  try { localStorage.setItem(key, JSON.stringify(r)); volatile.delete(key); }
  catch { volatile.set(key, r); }
  return { prev, improved, res, temporary:volatile.has(key) };
}
