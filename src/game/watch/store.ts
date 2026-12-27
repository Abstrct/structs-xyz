import { LCD_URL } from '../../chain/lcd';
import { wallet } from '../../wallet/wallet';
import { record } from '../record';
import { parseBrief, type Brief, type Role } from './brief';
import { parseSighting, type Sighting } from './scout';

export const marks = {
  scout: ['Pin a planet', 'Check it again', 'Save a sighting report'],
  maker: ['Match a hull', 'Win its flight or field it', 'Save a blueprint'],
  captain: ['Check a target', 'Assess mission risks', 'Log a hold or review'],
};
export const markId = (role: Role, i: number) => 'watch-field-' + role + '-' + i;
export const earn = (role: Role, i: number) => record.award(markId(role, i), 40);

interface Journal { sightings: Sighting[]; reports: Brief[] }
export const watchKey = () => 'xyz.watch.v1:' + LCD_URL + ':' + (wallet.active?.playerId || 'guest');
const memory = new Map<string, Journal>();
export const temporaryJournal = () => memory.has(watchKey());
export function journal(): Journal {
  const key = watchKey(), cached = memory.get(key);
  if (cached) return { sightings: cached.sightings.slice(), reports: cached.reports.slice() };
  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null');
    if (Array.isArray(raw?.sightings) && Array.isArray(raw?.reports)) {
      const valid = (raw.sightings as unknown[]).slice(0, 24).map(parseSighting).filter((s): s is Sighting => !!s);
      const byPlanet = new Map<string, Sighting[]>();
      for (const s of valid.sort((a, b) => b.at - a.at)) {
        const id = s.target.planetId;
        const pair = byPlanet.get(id);
        if (!pair && byPlanet.size < 12) byPlanet.set(id, [s]);
        else if (pair?.length === 1 && pair[0].at !== s.at) pair.push(s);
      }
      return {
        sightings: [...byPlanet.values()].flat(),
        reports: (raw.reports as unknown[]).slice(0, 24).map(parseBrief).filter((b): b is Brief => !!b),
      };
    }
  } catch { /* No journal yet or blocked storage. */ }
  return { sightings: [], reports: [] };
}
export function writeJournal(j: Journal) {
  const key = watchKey();
  try { localStorage.setItem(key, JSON.stringify(j)); memory.delete(key); return true; }
  catch { memory.set(key, j); return false; }
}

export function saveScout(input: Sighting, source: 'manual' | 'sentry' = 'manual'): void {
  const s = parseSighting(input);
  if (!s) throw new Error('Incomplete sighting. Try another scan.');
  const j = journal(), planet = s.target.planetId;
  const previous = j.sightings.find(p => p.target.planetId === planet);
  if (previous && (previous.at >= s.at || (s.height && previous.height > s.height))) return;
  const all = [s, ...j.sightings];
  const ids = [...new Set(all.map(p => p.target.planetId))].slice(0, 12);
  j.sightings = ids.flatMap(id => all.filter(p => p.target.planetId === id).slice(0, 2));
  writeJournal(j);
  if (source === 'sentry') return;
  earn('scout', 0);
  if (previous) earn('scout', 1);
}

export function saveReport(input: Brief) {
  const b = parseBrief(input);
  if (!b) throw new Error('Check the report before saving.');
  const j = journal();
  j.reports = [b, ...j.reports].slice(0, 24);
  const persisted = writeJournal(j);
  earn(b.role, 2);
  return persisted;
}
