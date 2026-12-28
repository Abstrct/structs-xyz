/* Guild Watch shares plain text through an existing Chat session. No room joins,
 * sign-ins or sends can be triggered by opening a report or reading the inbox. */
import type { comms } from '../../chat/matrix';
import type { Outgoing } from '../../chat/format';
import { hiddenRoom, powerOf, type Room } from '../../chat/model';
import { pack, unpack, type Brief, type Role } from '../../game/watch/brief';
import { challengePath } from '../../game/turnLinks';
import { readRelay } from '../../game/watch/patrol';

export interface Crew {
  comms: Pick<typeof comms, 'state' | 'session' | 'myPlayerId' | 'myGuildId' | 'me' | 'guildLobby' | 'roomByAlias' | 'send'> & Partial<Pick<typeof comms,'nameOf'>>;
  wallet: { unlocked: boolean; active: { address: string; playerId?: string } | null };
  empire: { commander: { playerId: string; guildId: string } | null };
}

/** Only the current commander's joined guild lobby. Chat and gameplay can
 * select different wallet accounts, even when they share a player ID. */
export function channel({ comms, wallet, empire }: Crew) {
  const s = comms.session;
  if (!s?.access_token || comms.state !== 'live' || (s.expires_at !== null && !(s.expires_at > Date.now()))) return null;
  const p = empire.commander, a = wallet.active;
  if (!a?.address || a.address !== s.account || !comms.me || comms.me !== s.user_id ||
      !a.playerId || a.playerId !== p?.playerId || a.playerId !== comms.myPlayerId ||
      !p.guildId || p.guildId !== comms.myGuildId() || p.guildId !== s.guildId) return null;
  const alias = comms.guildLobby(), room = alias && comms.roomByAlias(alias);
  if (!alias || !room || !room.id || room.membership !== 'join' || room.encrypted || room.isDirect ||
      room.tombstone || hiddenRoom(room)) return null;
  return { room, roomId: room.id, alias, player: a.playerId, account: a.address, guild: p.guildId, me: comms.me };
}

function writable(crew: Crew) {
  const dest = crew.wallet.unlocked && channel(crew);
  if (!dest) return null;
  const p = dest.room.power;
  return p && powerOf(dest.room, dest.me) < (p.events?.['m.room.message'] ?? p.events_default ?? 0) ? null : dest;
}

const prefix = 'Guild Watch · ';

export async function postBrief(crew: Crew, title: string, url: string, connected: () => boolean,
  confirm: (dest: { player: string; alias: string; guild: string }) => Promise<boolean>) {
  return postToLobby(crew, { msgtype: 'm.text', body: prefix + title + '\n' + url }, connected, confirm);
}

/** Guild Watch reports and Helion replies share the same audience check. */
export async function postToLobby(crew: Crew, message: Outgoing, connected: () => boolean,
  confirm: (dest: { player: string; alias: string; guild: string }) => Promise<boolean>,
  accepted?: (eventId:string)=>void) {
  const dest = writable(crew), session = crew.comms.session;
  if (!dest || !connected() || message.replyTo && message.replyTo.roomId !== dest.roomId ||
      message.guildWatch && (message.guildWatch.guild!==dest.guild || message.replyTo)) return 'unavailable';
  if (!await confirm(dest)) return 'cancelled';
  // Matrix updates rooms in place. Compare primitive snapshots as well as
  // references in case the room was replaced, or a new session signed in.
  const next = writable(crew);
  if (!next || !connected() || session !== crew.comms.session || dest.account !== next.account ||
      dest.guild !== next.guild || dest.player !== next.player || dest.me !== next.me ||
      dest.alias !== next.alias || dest.roomId !== next.roomId || dest.room !== next.room) return 'changed';
  // Matrix appends a local echo synchronously and then confirms its event id.
  // Follow only that exact row, never a similar message from another device.
  const before=dest.room.timeline.at(-1);
  const delivery=crew.comms.send(dest.roomId, message);
  const echo=dest.room.timeline.at(-1);
  const txn=echo!==before && echo?.pending && echo.sender===dest.me ? echo.txnId : undefined;
  await delivery;
  if (txn && echo && !echo.pending && !echo.failed && echo.txnId===txn && echo.id.startsWith('$') &&
      dest.room.byId.get(echo.id)===echo && session===crew.comms.session && dest.room===channel(crew)?.room)
    accepted?.(echo.id);
  return { alias: dest.alias };
}

type Row = { hash: string; brief: Brief; sender: string; at: number; edited: boolean };

/** Typing and receipts also bump room.rev. Recheck the current 100-message
 * window, retaining only verified payloads still present in this room. */
export function reportReader(reportUrl: string) {
  let room: Room | undefined, rows: Row[] = [];
  return (next?: Room) => {
    if (room !== next) { rows = []; room = next; }
    if (room) rows = readWindow(room, reportUrl, rows);
    return rows;
  };
}

export function sharedReports(room: Room, reportUrl: string) {
  return readWindow(room, reportUrl, []);
}

/** Only bare, same-site exercise links. Check the original text before any
 * URL normalization and return the exercise coordinates, never the link. */
export function practiceLinks(room: Room, watchUrl: string) {
  const rows: { role: Role; day: number; sender: string; edited: boolean }[] = [];
  const ids = new Set<string>();
  for (const m of room.timeline.slice(-100).reverse()) {
    if (typeof m.id !== 'string' || !m.id.startsWith('$') || ids.has(m.id)) continue;
    ids.add(m.id);
    if (m.kind !== 'text' || (m.msgtype && m.msgtype !== 'm.text') || m.html !== undefined || m.replyTo || m.stamp ||
        m.local || m.pending || m.failed || typeof m.sender !== 'string' || !m.sender.trim() ||
        typeof m.body !== 'string' || m.body.length > watchUrl.length + 24 || !m.body.startsWith(watchUrl)) continue;
    const relay = readRelay('/watch' + m.body.slice(watchUrl.length));
    if (!relay || rows.some(r => r.role === relay.role)) continue;
    rows.push({ ...relay, sender: m.sender, edited: !!m.edited });
    if (rows.length === 3) break;
  }
  return rows;
}

/** Never use a message's title, HTML or URL for navigation. Only accept the
 * exact local report route, followed by a portable, canonical report. */
function readWindow(room: Room, reportUrl: string, previous: Row[]) {
  const rows: Row[] = [], verified = new Map(previous.map(row => [row.hash, row]));
  const ids = new Set<string>(), seen = new Set<string>();
  for (const m of room.timeline.slice(-100).reverse()) {
    if (typeof m.id !== 'string' || !m.id || ids.has(m.id)) continue;
    ids.add(m.id);
    if (m.kind !== 'text' || typeof m.sender !== 'string' || !m.sender || m.pending || m.failed || m.local || m.body.length > 5000 ||
        !m.body.startsWith(prefix)) continue;
    const [title, url, extra] = m.body.split('\n');
    if (extra !== undefined || title.length <= prefix.length || !url?.startsWith(reportUrl)) continue;
    const hash = url.slice(reportUrl.length);
    if (seen.has(hash)) continue;
    seen.add(hash);
    const old = verified.get(hash);
    const brief = old?.brief ?? unpack(hash);
    if (!brief || (old ? brief.at > Date.now() + 300_000 : pack(brief) !== hash)) continue;
    const at = Number.isSafeInteger(m.ts) && m.ts > 0 && m.ts <= 8.64e15 ? m.ts : 0;
    rows.push(old && old.sender === m.sender && old.at === at && old.edited === !!m.edited ?
      old : { hash, brief, sender: m.sender, at, edited: !!m.edited });
  }
  return rows.length === previous.length && rows.every((r, i) => r === previous[i]) ? previous : rows;
}

/** Latest challenge per link in the current lobby. Like patrols these
 * invitations never affect unread field-work counts or pilot credit. */
export function turnInvites(room: Room, site: string) {
  const rows: { path: string; sender: string; edited: boolean }[] = [];
  const ids = new Set<string>();
  for (const m of room.timeline.slice(-100).reverse()) {
    if (typeof m.id !== 'string' || !m.id.startsWith('$') || ids.has(m.id)) continue;
    ids.add(m.id);
    if (m.kind !== 'text' || (m.msgtype && m.msgtype !== 'm.text') || m.html !== undefined || m.replyTo || m.stamp ||
        m.local || m.pending || m.failed || typeof m.sender !== 'string' || !m.sender.trim() ||
        typeof m.body !== 'string' || m.body.length > 20500) continue;
    const body = m.body.split('\n');
    if (body.length > 2 || (body.length === 2 && !body[0].startsWith(prefix + 'Turning Point'))) continue;
    const path = challengePath(body[body.length - 1], site);
    if (!path || rows.some(r => r.path === path)) continue;
    rows.push({ path, sender: m.sender, edited: !!m.edited });
    if (rows.length === 5) break;
  }
  return rows;
}
