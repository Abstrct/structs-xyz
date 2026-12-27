/* The guild's mini-game API stores one high score per interface and game.
 * It has no reset, replay or aggregate route. Rank the current roster's
 * submitted records, keep daily challenges separate and limit read fan-out. */
import type { RosterRow } from '../../guild/api';
import { session } from '../../guild/session';
import { wallet } from '../../wallet/wallet';
import { empire } from '../empire';
import { machine, stations, type Station } from './catalogue';

const CLIENT = 'structs-xyz';
const CHANGE = 'Commander or guild changed. Reopen the board.';
const OFFLINE = 'Guild scores unavailable. Check your guild connection.';
const BATCH = 20;

interface ScoreRow { game_name: string; score: number; updated_at: string }
export interface Standing { player: string; name: string; score: number; rank: number; at: number }
export interface Board {
  guild: string; player: string; rows: Standing[]; checked: number; total: number;
  more?: (signal?: AbortSignal) => Promise<Board>;
}
export interface Review { guild: string; player: string; game: string; score: number }

function valid(score: number, station: Station) {
  const ceiling = station.unit === '%' ? 100 : station.unit === 's' ? station.classic : 1_000_000;
  return Number.isInteger(score) && score >= 0 && score <= ceiling;
}

function deadline(signal?: AbortSignal) {
  if (signal && !AbortSignal.any) return signal;
  const timeout = AbortSignal.timeout(15_000);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function destination(game: string) {
  const api = session.api(), p = empire.commander, a = wallet.active;
  const station = stations.find(s => s.id === game);
  if (!station) throw new Error('Unknown game.');
  if (!p?.guildId || !a?.address || a.playerId !== p.playerId || p.address !== a.address) throw new Error('Join a guild with this commander first.');
  if (!api || api.guildId !== p.guildId) throw new Error('Connect to your guild to see scores.');
  const { playerId: player, guildId: guild, address } = p;
  const check = () => {
    const commander = empire.commander, active = wallet.active;
    if (api !== session.api() || player !== commander?.playerId || guild !== commander.guildId ||
        address !== commander.address || player !== active?.playerId || address !== active.address) throw new Error(CHANGE);
  };
  return { api, player, guild, address, check, station };
}

function rank(entries: Standing[]) {
  let rank = 0;
  return entries.sort((a, b) => b.score - a.score || a.at - b.at || a.player.localeCompare(b.player))
    .map((entry, i, all) => {
      if (!i || entry.score !== all[i - 1].score) rank = i + 1;
      return { ...entry, rank };
    });
}

export async function readBoard(game: string, signal?: AbortSignal): Promise<Board> {
  const { api, player, guild, check, station } = destination(game);
  const roster = await api.call<RosterRow[]>(`guild/${encodeURIComponent(guild)}/roster`, { signal: deadline(signal), cache: 'no-store' })
    .catch(() => { throw new Error(OFFLINE); });
  check();
  if (!Array.isArray(roster.data)) throw new Error(OFFLINE);
  const members = new Map<string, string>();
  for (const m of roster.data) {
    if (m?.guild_id !== guild || typeof m.id !== 'string' || !/^1-\d+$/.test(m.id)) continue;
    members.set(m.id, typeof m.username === 'string' && m.username.trim() ? m.username.trim().slice(0, 60) : m.id);
  }
  if (!members.has(player)) throw new Error('Your guild roster has not caught up yet.');
  const ids = [player, ...Array.from(members.keys()).filter(id => id !== player)];

  async function page(from: number, prev: Standing[], checked: number, signal?: AbortSignal): Promise<Board> {
    const end = Math.min(ids.length, from + BATCH), rows = prev.slice();
    const budget = deadline(signal);
    let cursor = from, failed = 0;
    const worker = async () => {
      while (cursor < end && failed < 4 && !budget.aborted) {
        signal?.throwIfAborted();
        check();
        const id = ids[cursor++];
        const result = await api.call<ScoreRow[]>(`player/${id}/mini-game/${CLIENT}`, { signal: budget, cache: 'no-store' })
          .catch(() => null);
        if (!Array.isArray(result?.data)) { failed++; continue; }
        const record = result.data.find(r => r?.game_name === game);
        if (record && !valid(record.score, station)) { failed++; continue; }
        checked++;
        if (record) rows.push({ player: id, name: members.get(id)!, score: record.score, rank: 0,
          at: Date.parse(record.updated_at) || 0 });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    signal?.throwIfAborted();
    check();
    if (!checked) throw new Error(OFFLINE);
    return { guild, player, total: ids.length, checked, rows: rank(rows),
      more: cursor < ids.length ? nextSignal => page(cursor, rows, checked, nextSignal) : undefined };
  }
  return page(0, [], 0, signal);
}

/** A session cookie may predate an account switch. The address state route
 * returns the authenticated player and refuses another player's device. */
interface Device {
  indexed?: { address: string; player_id: string; guild_id: string; status: string };
  chain?: { address: string; player_id: string; registered_player_id: string };
}

export async function postScore(game: string, score: number, eligible: () => boolean,
  confirm: (review: Review) => Promise<boolean>): Promise<number | null> {
  const { api, guild, player, address, check, station } = destination(game);
  if (!valid(score, station)) throw new Error('Score outside the guild’s range.');
  const ready = () => {
    check();
    if (!wallet.unlocked) throw new Error('Unlock your wallet to post a score.');
    if (!eligible() || !machine(empire.commander, station)) throw new Error('Choose an eligible run on your own machine.');
  };
  ready();
  if (!await confirm({ guild, player, game, score })) return null;
  ready();
  const device = await api.call<Device>(`player-address/${encodeURIComponent(address)}/state`, { signal: deadline(), cache: 'no-store' })
    .catch(() => null);
  const d = device?.data?.indexed, c = device?.data?.chain;
  if (d?.address !== address || d.player_id !== player || d.guild_id !== guild || d.status !== 'approved' ||
      c?.player_id !== player || c.address !== address || c.registered_player_id !== player)
    throw new Error('Couldn’t verify your guild sign-in for this commander.');
  ready();
  const response = await api.call<ScoreRow & { interface_name: string }>('player/mini-game/progress', {
    method: 'PUT', signal: deadline(), headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ interface_name: CLIENT, game_name: game, score }),
  }).catch(() => null);
  check();
  const row = response?.data;
  if (row?.interface_name !== CLIENT || row.game_name !== game || !valid(row.score, station) || row.score < score)
    throw new Error('No score confirmation. Refresh the board to check.');
  return row.score;
}
