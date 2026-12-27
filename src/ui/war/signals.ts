/** Homeworld uses the same lobby window and locally authored history as the
 * War Table. Reading this briefing never posts, merges, or marks chat read. */
import { comms } from '../../chat/matrix';
import { routeUrl } from '../../core/nav';
import { answers, openCalls } from '../../game/calls';
import { decodeOp, libraryKey, MAX_CODE, MAX_LIBRARY, MAX_ENTRIES, mergeOps, readLibrary, type Entry, type Operation } from '../../game/campaign';
import { empire } from '../../game/empire';
import { watchKey } from '../../game/watch/store';
import { wallet } from '../../wallet/wallet';
import { channel } from '../watch/chat';
import { action, name, stations } from './kit';

export { watchKey };
export const crew = { comms, empire, wallet };

export interface Signal {
  id: string; title: string; detail: string; campaign: string; at: number;
  glyph: string; path: string; kind: 'impact' | 'call' | 'incoming';
}

// Preserve existing author marks. Callsigns are player-supplied, and never
// treated as identity. Seen and author marks don't travel with an operation.
const author = 'xyz.authored:', read = 'xyz.war.seen:';
const memory = new Map<string, string>();
const key = (scope: string, op: Operation, e: Entry) => scope + ':' + op.id + ':' + e.id;
function has(k: string, e: Entry) {
  try { return (memory.get(k) ?? localStorage.getItem(k)) === String(e.at); }
  catch { return false; }
}
function remember(k: string, e: Entry) {
  const at = String(e.at);
  if (has(k, e)) return;
  try { localStorage.setItem(k, at); memory.delete(k); }
  catch {
    memory.set(k, at);
    if (memory.size > MAX_LIBRARY * MAX_ENTRIES * 2) memory.delete(memory.keys().next().value!);
  }
}
export const authored = (scope: string, op: Operation, e: Entry) => has(author + key(scope, op, e), e);
export const rememberAuthor = (scope: string, op: Operation, e: Entry) => remember(author + key(scope, op, e), e);
export const seen = (scope: string, op: Operation, e: Entry) => has(read + key(scope, op, e), e);
export const markSeen = (scope: string, op: Operation, e: Entry) => remember(read + key(scope, op, e), e);
export function forgetMarks(scope: string, op: Operation) {
  for (const e of op.entries) for (const prefix of [author, read]) {
    const k = prefix + key(scope, op, e);
    memory.delete(k);
    try { localStorage.removeItem(k); } catch { /* Blocked storage. */ }
  }
}

type Proposal = { op: Operation; hash: string; sender: string; edited: boolean };
const prefix = 'Guild Watch · War Table · ';
let previous: Proposal[] = [];

/** Recheck the latest 100 messages on access, including edits, tombstones
 * and retractions. Only reuse decoding of identical canonical fragments. */
export function incoming() {
  const room = channel(crew)?.room;
  const results: Proposal[] = [];
  const ids = new Set<string>();
  const base = routeUrl('/war');
  for (const m of room?.timeline.slice(-100).reverse() || []) {
    if (typeof m.id !== 'string' || !m.id.startsWith('$') || ids.has(m.id)) continue;
    ids.add(m.id);
    if (m.kind !== 'text' || m.msgtype && m.msgtype !== 'm.text' || m.html !== undefined || m.replyTo || m.stamp ||
        m.local || m.pending || m.failed || typeof m.sender !== 'string' || !m.sender.trim() || typeof m.body !== 'string' || m.body.length > MAX_CODE + base.length + 160) continue;
    const lines = m.body.split('\n');
    const url = lines.at(-1)!;
    if (lines.length > 2 || lines.length === 2 && !lines[0].startsWith(prefix) || !url.startsWith(base + '#op=')) continue;
    const hash = url.slice(base.length);
    if (results.some(item => item.hash === hash)) continue;
    const old = previous.find(item => item.hash === hash);
    const op = old?.op ?? decodeOp(hash);
    if (!op || Math.max(op.at, op.entries.at(-1)?.at ?? 0) > Date.now() + 300_000) continue;
    results.push(old && old.sender === m.sender && old.edited === !!m.edited ? old : { op, hash, sender: m.sender, edited: !!m.edited });
    if (results.length >= 10) break;
  }
  if (results.length !== previous.length || results.some((r, i) => r !== previous[i])) previous = results;
  return previous;
}

// Choose the newest at equal priority. A follow-up must descend through
// explicit reply links. Sharing a planet, time or callsign is insufficient.
export function lead(scope: string, op: Operation, existing?: Operation) {
  const old = new Set(existing?.entries.map(e => e.id));
  const byId = new Map(op.entries.map(e => [e.id, e]));
  const mine = new Set((existing ?? op).entries.filter(e => authored(scope, op, e)).map(e => e.id));
  const calls = new Set(op.entries.length < MAX_ENTRIES ? openCalls(op).map(e => e.id) : []);
  // Surface a potential answer before prompting someone to do the same
  // job again. Only an explicit merge can close the local call.
  const filled = new Set(existing && openCalls(existing).flatMap(call => answers(op, call).map(e => e.id)));
  let best: { e: Entry; rank: number; source?: Entry } | undefined;
  for (const e of op.entries) {
    if (old.has(e.id) || mine.has(e.id) || !existing && seen(scope, op, e)) continue;
    let source = e.parent && byId.get(e.parent);
    while (source && !mine.has(source.id)) source = source.parent && byId.get(source.parent);
    const rank = source ? source.id === e.parent ? 5 : 4 : filled.has(e.id) ? 3 : calls.has(e.id) ? 2 : existing ? 1 : 0;
    if (rank && rank >= (best?.rank || 0)) best = { e, rank, source: source || undefined };
  }
  return best;
}

function headline(e: Entry, rank: number, source?: Entry) {
  if (source) {
    const item = source.request ? 'call' : { scout: 'report', maker: 'design', captain: 'decision', pilot: 'flight' }[source.role];
    // Only the explicit parent gets credit for changing a plan.
    if (source.id === e.parent && e.effect) {
      if (e.effect === 'tested') return e.author + ' tested your ' + item;
      return 'Your ' + item + ' ' + e.effect + ' ' + e.author + '’s plan';
    }
    return e.author + (source.id === e.parent ? ' replied to your ' : ' followed up on your ') + item;
  }
  if (rank === 3) return e.author + ' answered a call';
  if (rank === 2 && e.request) return stations[e.request].name + ' needed at ' + name(e.world);
  return 'New dispatch from ' + e.author;
}

/** One lead per campaign. Lobby snapshots must be compatible with a
 * followed campaign. They remain unverified proposals until reviewed. */
export function signals(): Signal[] {
  const scope = watchKey(), lobby = incoming();
  const ranked: { signal: Signal; rank: number }[] = [];
  for (const op of readLibrary(scope)) {
    if (op.closed) continue;
    let best = lead(scope, op), proposal: Proposal | undefined;
    for (const p of lobby) {
      if (p.op.id !== op.id || p.sender === comms.me) continue;
      const combined = mergeOps(op, p.op);
      if (!combined || combined.entries.length === op.entries.length) continue;
      const candidate = lead(scope, combined, op);
      if (!candidate || best && (candidate.rank < best.rank ||
          candidate.rank === best.rank && candidate.e.at <= best.e.at)) continue;
      best = candidate;
      proposal = p;
    }
    if (!best) continue;
    const { e, rank, source } = best;
    const assignment = rank === 2;
    const kind = proposal ? 'incoming' : source ? 'impact' : 'call';
    const detail = [proposal && (proposal.edited ? 'Lobby · Edited' : 'Lobby'), assignment ? e.author : action(e), e.note].filter(Boolean).join(' · ');
    ranked.push({ rank, signal: {
      id: [kind, op.id, op.at, e.id, e.at].join(':'), campaign: op.title, at: e.at, kind,
      title: headline(e, rank, source), detail, glyph: stations[e.request || e.role].glyph,
      path: proposal ? '/war/inbox' + proposal.hash : '/war/' + op.id + '/' + e.id,
    } });
  }
  return ranked.sort((a, b) => b.rank - a.rank || b.signal.at - a.signal.at).map(r => r.signal);
}

/** Coalesce busy lobby changes. Typing, presence and unrelated rooms
 * should never force another pass over the local campaign library. */
export function watchSignals(refresh: () => void) {
  let timer = 0, expiry = 0, scope = watchKey(), rows = incoming();
  const check = (force = false) => {
    clearTimeout(timer);
    clearTimeout(expiry);
    timer = 0;
    if (document.hidden) return;
    const next = incoming(), owner = watchKey();
    const until = comms.session?.expires_at;
    if (until && until > Date.now() && next.length)
      expiry = window.setTimeout(check, Math.min(2_147_483_647, until - Date.now() + 1));
    if (!force && scope === owner && rows === next) return;
    scope = owner;
    rows = next;
    refresh();
  };
  const queue = () => {
    if (!timer && !document.hidden) timer = window.setTimeout(check, 220);
  };
  const sync = () => check(true);
  const storage = (e: StorageEvent) => {
    if (!e.key || e.key === libraryKey(scope) || e.key.startsWith(author + scope + ':') || e.key.startsWith(read + scope + ':')) sync();
  };
  const off = [wallet.onChange(sync), empire.onChange(queue), comms.onState(() => check()), comms.onChange(queue)];
  window.addEventListener('storage', storage);
  document.addEventListener('visibilitychange', sync);
  return () => {
    clearTimeout(timer);
    clearTimeout(expiry);
    off.forEach(f => f());
    window.removeEventListener('storage', storage);
    document.removeEventListener('visibilitychange', sync);
  };
}
