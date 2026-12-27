import type { PulseEvent } from './pulse';
import { sourceWindow } from './visits';

export type Observation = PulseEvent & { token: string };
export type CrewAction = Observation & { playerId: string; role: Exclude<Observation['role'], 'guild'> };
export interface Member {
  id: string;
  name: string;
  rows: Observation[];
  signals: Observation[];
  design?: Observation;
}

const stations = ['scout', 'maker', 'captain'] as const;
const latest = (a: Observation, b: Observation) => b.at - a.at || b.height - a.height;
function player(id?: string): id is string {
  return !!id && /^1-[1-9]\d{0,19}$/.test(id) && (id.length !== 22 || id.slice(2) <= '18446744073709551615');
}

export function onShift(e: Observation, now: number): e is CrewAction {
  return e.role !== 'guild' && player(e.playerId) && sourceWindow(e.at, now) === 'chart';
}

/** Highlight one action per active station. A quieter station can fall
 * back to its latest seen action while another still has unread work. */
export function briefing(events: Observation[], seen: ReadonlySet<string>, now: number): Observation[] {
  const unread: Partial<Record<Observation['role'], Observation>> = {}, read: typeof unread = {};
  for (const e of events) {
    if (!onShift(e, now)) continue;
    const picks = seen.has(e.token) ? read : unread;
    const old = picks[e.role];
    if (!old || latest(e, old) < 0) picks[e.role] = e;
  }
  return stations.flatMap(role => unread[role] ?? read[role] ?? []);
}

/** Pulse alone can vouch for an event's location or transaction. Paths
 * may instead point to a current home or fleet. Offer the original report
 * first, then favor other stations, showing each pilot only once. */
export function related(feed: Observation[], selected: Observation, now: number, origin?: string) {
  if (!selected.context || !onShift(selected, now)) return [];
  const others = feed.filter((e): e is CrewAction => e.context === selected.context && e.playerId !== selected.playerId &&
    e.token !== selected.token && onShift(e, now));
  const from = origin && others.find(e => e.token === origin);
  const first = from || others.find(e => e.role !== selected.role) || others[0];
  if (!first) return [];
  const rest = others.filter(e => e.playerId !== first.playerId);
  const missing = (e: CrewAction) => e.role !== first.role && e.role !== selected.role;
  const second = rest.find(missing);
  if (second) return [first, second];
  // The only manufacturer may also have the most recent raid. Let
  // another pilot cover Fleet unless that raid is the way back.
  if (!from) {
    const swap = others.find(missing);
    const substitute = swap && rest.find(e => e.role === first.role);
    if (substitute) return [substitute, swap];
  }
  return rest.length ? [first, rest[0]] : [first];
}

/** Pulse supplies current roster receipts in reverse time order. Keep the
 * newest dated example of each activity. A missing date can appear in the
 * log but cannot put someone ahead of a confirmed action. */
export function observedCrew(events: Observation[], now: number) {
  const members = new Map<string, Member>();
  let next = Infinity;
  for (const e of events) {
    const id = e.playerId;
    if (!player(id)) continue;
    let person = members.get(id);
    if (!person) {
      person = { id, name: e.playerName || id, rows: [], signals: [] };
      members.set(id, person);
    }
    person.rows.push(e);
    if (e.at > now) next = Math.min(next, e.at);
    if (sourceWindow(e.at, now) === 'unclear') continue;
    if (!person.signals.some(s => s.role === e.role)) person.signals.push(e);
    if (e.hull && !person.design) person.design = e;
  }
  // Choose distinct contributors across the three stations. A pilot who
  // scouted AND built a ship must not displace the only other scout.
  // Only the three most recent candidates per station can be needed.
  const recent = [...members.values()].flatMap(p => p.signals).sort(latest);
  const options = stations.map(role => recent.filter(e => e.role === role).slice(0, 3));
  let best: Observation[] = [], score = 0;
  function match(i: number, picked: Observation[], sum: number) {
    if (i === options.length) {
      if (picked.length > best.length || (picked.length === best.length && sum > score)) {
        best = picked;
        score = sum;
      }
      return;
    }
    for (const e of options[i]) {
      if (!picked.some(p => p.playerId === e.playerId)) match(i + 1, [...picked, e], sum + e.at);
    }
    match(i + 1, picked, sum);
  }
  match(0, [], 0);
  const faces = new Map<string, Observation>();
  for (const e of [...best,...recent]) {
    if (faces.size === 3) break;
    if (!faces.has(e.playerId!)) faces.set(e.playerId!, e);
  }
  return { members, faces, next };
}
