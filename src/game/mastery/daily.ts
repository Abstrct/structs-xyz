/* The lobby challenge ranks shared replays. Neither score nor authorship
 * travels in a tape. The sender is the chat account posting that run. */
import { comms } from '../../chat/matrix';
import type { Room } from '../../chat/model';
import { routeUrl } from '../../core/nav';
import { channel } from '../../ui/watch/chat';
import { wallet } from '../../wallet/wallet';
import { empire } from '../empire';
import type { Factory } from './station';
import { home, type Station } from './catalogue';
import { dailyKey } from './engine';
import { read, scoreOf } from './tape';

export const MAX_POST = 45_000;
export interface DailyRank { sender: string; score: number; code: string }
const crew = { comms, wallet, empire };

function idle() {
  return new Promise<void>(resolve => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 80 });
    else setTimeout(resolve, 0);
  });
}

// Take immutable snapshots. A retracted post, session change or rollover
// during replay must not make an old copy appear on the current board.
function posts(room: Room | undefined, s: Station, day: string) {
  const ids = new Set<string>(), links: { id: string; sender: string; code: string }[] = [];
  if (!room) return links;
  const begin = Date.parse(day), end = begin + 86_400_000;
  const prefix = 'Guild Watch · Struct Mastery · ' + s.title + ' · ' + day + '\n' + routeUrl(home(s)) + '#run=';
  for (const m of room.timeline.slice(-100).reverse()) {
    if (typeof m.id !== 'string' || !m.id.startsWith('$') || ids.has(m.id)) continue;
    ids.add(m.id);
    if (m.kind !== 'text' || m.msgtype && m.msgtype !== 'm.text' || m.html !== undefined ||
        m.replyTo || m.thread || m.stamp || m.local || m.edited || m.pending || m.failed ||
        typeof m.sender !== 'string' || !m.sender.trim() || !Number.isSafeInteger(m.ts) || m.ts < begin || m.ts >= end ||
        typeof m.body !== 'string' || m.body.length > prefix.length + MAX_POST || !m.body.startsWith(prefix)) continue;
    links.push({ id: m.id, sender: m.sender, code: m.body.slice(prefix.length) });
    if (links.length === 10) break;
  }
  return links;
}

/** A receipt, typing event or off-topic post must not restart a simulation.
 * Check for changes only while the daily board is on screen. */
export function watchDaily(s: Station, refresh: () => void, signal: AbortSignal) {
  if (signal.aborted) return;
  let room = channel(crew)?.room, session = comms.session, links = posts(room, s, dailyKey());
  let timer: ReturnType<typeof setTimeout> | undefined, queued = false;
  const check = () => {
    clearTimeout(timer);
    timer = undefined;
    queued = false;
    if (signal.aborted) return;
    const next = channel(crew)?.room, list = posts(next, s, dailyKey());
    const changed = room !== next || session !== comms.session || links.length !== list.length ||
      list.some((p, i) => p.id !== links[i].id || p.code !== links[i].code || p.sender !== links[i].sender);
    room = next; links = list; session = comms.session;
    const expiry = session?.expires_at;
    if (room && expiry) timer = setTimeout(check, Math.min(2_147_483_647, expiry - Date.now() + 1));
    if (changed) refresh();
  };
  const off = comms.onChange(delta => {
    if (queued || room && delta && !delta.changed.has(room.id)) return;
    queued = true;
    clearTimeout(timer);
    timer = setTimeout(check, 200);
  });
  const state = comms.onState(check);
  signal.addEventListener('abort', () => { off(); state(); clearTimeout(timer); }, { once: true });
}

export async function dailyBoard(s: Station, factory: Factory | null, signal: AbortSignal): Promise<DailyRank[]> {
  signal.throwIfAborted();
  const dest = channel(crew), session = comms.session;
  if (!dest || !factory && s.id !== 'mine-blaster') return [];
  const day = dailyKey();
  const current = () => {
    const d = channel(crew);
    return d && session === comms.session && dest.room === d.room && dest.roomId === d.roomId &&
      dest.guild === d.guild && dest.me === d.me && dest.account === d.account && day === dailyKey();
  };
  const links = posts(dest.room, s, day), scores = new Map<string, number>();
  for (const { code } of links) {
    if (scores.has(code)) continue;
    await idle();
    signal.throwIfAborted();
    if (!current()) return [];
    const tape = read(s, code);
    if (tape?.mode !== 'daily' || tape.seed !== day) continue;
    const score = scoreOf(s, factory, tape);
    if (score !== null && Number.isSafeInteger(score) && score >= 0) scores.set(code, score);
  }
  const best = new Map<string, DailyRank>();
  for (const { sender, id, code } of posts(dest.room, s, day)) {
    const score = scores.get(code);
    if (score === undefined || !links.some(p => p.id === id && p.sender === sender && p.code === code)) continue;
    if (score > (best.get(sender)?.score ?? -1)) best.set(sender, { sender, score, code });
  }
  return [...best.values()].sort((a, b) => b.score - a.score || a.sender.localeCompare(b.sender));
}
