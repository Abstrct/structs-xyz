import { roles, type Role } from './brief';
import { readRelay, relayPath } from './patrol';

export const relayKey = 'xyz.watch.relay.v1';
const valid = (day: number) => typeof day === 'number' && readRelay(relayPath('scout', day));
// Oldest first. A bit per station records practice only, separate from patrol XP.
type Cases = [number, number][];
let memory: Cases = [];
function merge(saved: unknown, updates: Cases) {
  const days = new Map<number, number>();
  for (const row of [...(Array.isArray(saved) ? saved.slice(-32) : []), ...updates]) {
    if (!Array.isArray(row) || row.length !== 2) continue;
    const [day, mask] = row;
    if (!valid(day) || !Number.isInteger(mask) || mask < 1 || mask > 7) continue;
    const merged = (days.get(day) || 0) | mask;
    days.delete(day);
    days.set(day, merged);
  }
  return [...days].slice(-32);
}

function archive() {
  let saved;
  try {
    const raw = localStorage.getItem(relayKey);
    if (raw && raw.length <= 1024) saved = JSON.parse(raw);
  } catch { /* Restricted browser storage. */ }
  return merge(saved, memory);
}

export function relayProgress(day: number): Set<Role> {
  const mask = new Map(archive()).get(day) || 0;
  return new Set(roles.filter((_, i) => mask & (1 << i)));
}

export async function finishRelay(role: Role, day: number): Promise<void> {
  const i = roles.indexOf(role);
  if (i < 0 || !valid(day)) return;
  const save = () => {
    memory = merge(memory, [[day, 1 << i]]);
    try { localStorage.setItem(relayKey, JSON.stringify(archive())); memory = []; }
    catch { /* Keep only unsaved clears for the next attempt. */ }
  };
  try {
    if (globalThis.navigator?.locks) return await navigator.locks.request(relayKey, save);
  } catch { /* Private profiles may refuse the lock. */ }
  save();
}
