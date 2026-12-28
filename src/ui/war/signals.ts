/** Homeworld uses the same lobby window and locally authored history as the
 * War Table. Reading this briefing never posts, merges, or marks chat read. */
import { comms } from '../../chat/matrix';
import { TIMELINE_CAP, type Room } from '../../chat/model';
import { routeUrl } from '../../core/nav';
import { answers, openCalls } from '../../game/calls';
import { decodeOp, libraryKey, MAX_CODE, MAX_LIBRARY, MAX_ENTRIES, mergeOps, readLibrary, type Entry, type Operation } from '../../game/campaign';
import { empire } from '../../game/empire';
import { watchKey } from '../../game/watch/store';
import { wallet } from '../../wallet/wallet';
import { channel } from '../watch/chat';
import { action, name, shortRole, stations } from './kit';

export { watchKey };
export const crew = { comms, empire, wallet };

export interface Signal {
  id: string; title: string; detail: string; campaign: string; at: number;
  glyph: string; path: string; kind: 'impact' | 'call' | 'incoming';
  author: string; role: Entry['role']; world: string; request?: Entry['request'];
  sender?: string; discovery?: boolean;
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

type Proposal = { op: Operation; hash: string; sender: string; edited: boolean; event: string };
const prefix = 'Guild Watch · War Table · ';
const cache = new WeakMap<Room, Proposal[]>();
const empty: Proposal[] = [];
const copies = MAX_LIBRARY;

/** Use the same history horizon as the chat client. Keep the expensive
 * decoder bounded separately from ordinary chatter. Never resurrect a
 * cached campaign unless its exact post still exists in the joined room. */
export function incoming() {
  const room = channel(crew)?.room;
  if (!room) return empty;
  const previous = cache.get(room) ?? empty;
  const results: Proposal[] = [];
  const ids = new Set<string>();
  const base = routeUrl('/war');
  const timeline = room.timeline;
  let attempts = 0;
  for (let i = timeline.length - 1; i >= Math.max(0, timeline.length - TIMELINE_CAP); i--) {
    const m = timeline[i];
    if (typeof m.id !== 'string' || !m.id.startsWith('$') || ids.has(m.id)) continue;
    ids.add(m.id);
    if (m.kind !== 'text' || m.msgtype && m.msgtype !== 'm.text' || m.html !== undefined || m.replyTo || m.thread || m.stamp ||
        m.local || m.pending || m.failed || typeof m.sender !== 'string' || !m.sender.trim() || typeof m.body !== 'string' ||
        m.body.length > MAX_CODE + base.length + 160 || !m.body.includes('#op=')) continue;
    const lines = m.body.split('\n');
    const url = lines.at(-1)!;
    if (lines.length > 2 || lines.length === 2 && !lines[0].startsWith(prefix) || !url.startsWith(base + '#op=')) continue;
    const hash = url.slice(base.length);
    if (results.some(item => item.hash === hash)) continue;
    if (++attempts > copies * 2) break;
    const old = previous.find(item => item.hash === hash);
    const op = old?.op ?? decodeOp(hash);
    if (!op || Math.max(op.at, op.entries.at(-1)?.at ?? 0) > Date.now() + 300_000) continue;
    results.push(old && old.event === m.id && old.sender === m.sender && old.edited === !!m.edited ? old :
      { op, hash, event: m.id, sender: m.sender, edited: !!m.edited });
    if (results.length >= copies) break;
  }
  if (results.length === previous.length && results.every((r, i) => r === previous[i])) return previous;
  cache.set(room, results);
  return results;
}

function earlier(r: Room) {
  return !!r.prevBatch && !r.reachedStart && r.timeline.length < TIMELINE_CAP && incoming().length < copies;
}

export function canCatchUp() {
  const dest = channel(crew);
  return !!dest && earlier(dest.room);
}

/** An explicit request for up to four older pages. No sign-in, room join,
 * read receipt or automatic merge. Stop at the first page with new leads. */
export async function catchUp(valid = () => true): Promise<number> {
  const dest = channel(crew), session = comms.session;
  const check = () => {
    const now = channel(crew);
    if (!valid() || !dest || !now || comms.session !== session || now.room !== dest.room ||
        now.roomId !== dest.roomId || now.account !== dest.account || now.player !== dest.player ||
        now.guild !== dest.guild || now.alias !== dest.alias || now.me !== dest.me) throw Error('Guild lobby changed.');
    return now.room;
  };
  const room = check(), initial = new Set(incoming().map(p => p.hash));
  for (let i = 0; i < 4 && earlier(room); i++) {
    const token = room.prevBatch;
    await comms.paginate(room.id, Math.min(50, TIMELINE_CAP - room.timeline.length));
    check();
    const found = incoming().filter(p => !initial.has(p.hash)).length;
    if (found || room.prevBatch === token) return found;
  }
  return 0;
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

/** An older copy in the same room may already contain an answer to the
 * newest request. Keep the preview and its map focus on the same open call. */
export function invitation(op: Operation, lobby = incoming()): ReturnType<typeof lead> {
  if (op.entries.length >= MAX_ENTRIES) return;
  const e = openCalls(op).find(call => !lobby.some(other => other.op.id === op.id &&
    answers(other.op, call).length && mergeOps(op, other.op)));
  if (e) return { e, rank: 2 };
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
  if (rank === 2 && e.request) return e.author + ' needs a ' + stations[e.request].name;
  return 'New dispatch from ' + e.author;
}

/** One lead per followed campaign and a single invitation from the joined
 * guild. All lobby copies remain unverified proposals until reviewed. */
export function signals(): Signal[] {
  const scope = watchKey(), lobby = incoming();
  const library = readLibrary(scope);
  const ranked: { signal: Signal; rank: number }[] = [];
  const add = (op: Operation, best: NonNullable<ReturnType<typeof lead>>, proposal?: Proposal, discovery?: boolean) => {
    const { e, rank, source } = best;
    const kind = proposal ? 'incoming' : source ? 'impact' : 'call';
    const request = e.request && op.entries.length < MAX_ENTRIES && !answers(op, e).length ? e.request : undefined;
    const detail = [proposal && (proposal.edited ? 'Lobby · Edited' : 'Lobby'),
      rank === 2 ? name(e.world) : request ? shortRole[request] + ' needed' : action(e), e.note].filter(Boolean).join(' · ');
    ranked.push({ rank, signal: {
      id: [kind, op.id, op.at, e.id, e.at].join(':'), campaign: op.title, at: e.at, kind,
      author: e.author, role: e.role, world: e.world, sender: proposal?.sender, discovery,
      request,
      title: headline(e, rank, source), detail, glyph: stations[e.request || e.role].glyph,
      path: proposal ? '/war/inbox' + proposal.hash : '/war/' + op.id + '/' + e.id,
    } });
  };
  for (const op of library) {
    if (op.closed) continue;
    let best = lead(scope, op), proposal: Proposal | undefined, view = op;
    for (const p of lobby) {
      if (p.op.id !== op.id || p.sender === comms.me) continue;
      const combined = mergeOps(op, p.op);
      if (!combined || combined.entries.length === op.entries.length) continue;
      const candidate = lead(scope, combined, op);
      if (!candidate || best && (candidate.rank < best.rank ||
          candidate.rank === best.rank && candidate.e.at <= best.e.at)) continue;
      best = candidate;
      proposal = p;
      view = combined;
    }
    if (best) add(view, best, proposal);
  }
  // Room order, not callsign or client clocks, decides which copy to
  // inspect first. Never revive an archived campaign or superseded call.
  const known = new Set(library.map(op => op.id));
  for (const p of lobby) {
    const op = p.op;
    if (known.has(op.id)) continue;
    known.add(op.id);
    if (p.sender === comms.me) continue;
    const call = invitation(op, lobby);
    if (!call) continue;
    add(op, call, p, true);
    break;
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
  // A quiet room may emit no further events before an existing session expires.
  if (rows.length && comms.session?.expires_at) check();
  return () => {
    clearTimeout(timer);
    clearTimeout(expiry);
    off.forEach(f => f());
    window.removeEventListener('storage', storage);
    document.removeEventListener('visibilitychange', sync);
  };
}
