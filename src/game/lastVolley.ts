/** The most recent attack we actually observed for this pilot. Store
 * only a pointer, never damage, winners, names or inferred offline events.
 * The theatre fetches and checks the receipt on open. */
import { LCD_URL } from '../chain/lcd';
import type { RawAttack } from '../chain/combat';

interface Volley { hash: string; index: number; height: number }
const recent = new Map<string, Volley>();
const keyFor = (id: string) => 'xyz.volley.1:' + LCD_URL + ':' + id;
const valid = (x: Volley) => x && typeof x.hash === 'string' && /^[0-9a-f]{64}$/i.test(x.hash) &&
  Number.isSafeInteger(x.height) && x.height > 0 && Number.isInteger(x.index) && x.index >= 0 && x.index < 100000;

export function lastVolley(id: string) {
  const key = keyFor(id);
  let hit = recent.get(key);
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (valid(saved) && (!hit || hit.height < saved.height)) hit = saved;
  } catch { /* A patchy connection or private browsing still permits play. */ }
  return hit && { path: '/combat/' + hit.hash + '/call/' + hit.index, height: hit.height };
}

export function noteVolley(hash: string, height: number, events: readonly { type: string; data: unknown }[], commands: (id: string) => boolean) {
  let index = 0;
  for (const e of events) {
    if (e.type !== 'EventAttack') continue;
    const hit = { hash, height, index: index++ };
    if (!valid(hit)) return;
    const raw = e.data as RawAttack & { eventAttackDetail?: RawAttack };
    const a = raw?.eventAttackDetail || raw;
    if (!a?.attackerPlayerId || !Array.isArray(a.eventAttackShotDetail) || !a.eventAttackShotDetail.length) continue;
    for (const id of new Set([a.attackerPlayerId, ...a.eventAttackShotDetail.map(s => s?.targetPlayerId)])) {
      if (!id || !commands(id) || (lastVolley(id)?.height ?? 0) > height) continue;
      const key = keyFor(id);
      recent.set(key, hit);
      try { localStorage.setItem(key, JSON.stringify(hit)); } catch { /* In memory only. */ }
    }
  }
}
