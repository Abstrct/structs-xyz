/* Alerts for everyone you command: fire on your structs, raids on your worlds, ore stolen,
 * hostile fleets in orbit, a grid tipping offline. In-app always; a desktop notification
 * too when the tab is hidden and alerts are allowed (Settings → Raid alerts). */
import { noteVolley } from './lastVolley';
import { txq } from '../wallet/queue';
import { live, type LiveTx } from '../chain/live';
import { big } from '../chain/lcd';
import { empire, type PlayerState } from './empire';
import { store } from '../chain/store';
import { displayName, pilotName, worldName } from './helionNames';
import { commander } from '../chain/commander';
import { notices, notify } from '../core/notices';
import { audio } from '../core/audio';
import { goTo } from '../core/nav';

export const ALERT_KINDS: [string, string][] = [['atk', 'Under attack'], ['raid', 'Raids on your planets'], ['theft', 'Ore stolen'], ['fleet', 'Enemy fleets nearby'], ['power', 'Running out of power']];
const MUTE_KEY = 'structs.alerts.muted';
const colony = (p: PlayerState) => displayName(p.name, displayName(p.planet?.Planet.name, 'Your colony'));
export function mutedKinds(): Set<string> { try { const v: unknown = JSON.parse(localStorage.getItem(MUTE_KEY) || '[]'); return new Set(Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : []); } catch { return new Set(); } }
export function setMuted(kind: string, muted: boolean) {
  const m = mutedKinds();
  if (muted) m.add(kind); else m.delete(kind);
  try { localStorage.setItem(MUTE_KEY, JSON.stringify([...m])); } catch { /* ignore */ }
}

// The feed groups repeat reports. Ring only once per group, including
// desktop notifications while the tab is hidden. Losses have receipt keys.
function fire(key: string, title: string, body: string, path: string, urgent = true, attack?: string) {
  const label = path.startsWith('/combat/') ? 'Replay' : path.startsWith('/planet/') ? 'View planet' :
    path.startsWith('/economy/') ? 'View grid' : 'Command';
  const entry = notify({ source: 'Defense', level: urgent ? 'urgent' : 'update', text: title + ' · ' + body, key, attack,
    action: { label, run: () => goTo(path) } });
  if (!urgent || entry.count > 1) return;
  if (!notices.quiet) audio.play('alert');
  if (commander.desktopAlerts && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    try { new Notification(title, { body, tag: 'structs-' + key }); } catch { /* unavailable on some phones */ }
  }
}

// Accept numeric and named raidStatus values. "ongoing"
// means shields were restored. The raider may still be in orbit.
const raids = [
  ['initiated', 'Raid started', true], ['attackerDefeated', 'Raider defeated', false],
  ['ongoing', 'Shields restored', false], ['raidSuccessful', 'Raid lost', true],
  ['demilitarized', 'Raid ended', false], ['attackerRetreated', 'Raider withdrew', false],
  ['shieldsVulnerable', 'Shields down', true],
] as const;

interface Incident { raid?: typeof raids[number]; ore?: bigint; fleet?: string; raidFleet?: string; pilot?: string; shots: number; lost: number; replay?: number }

/** One report per affected commander in a transaction. Fleet arrival, raid
 * status and ore transfer often describe the same incident in any order. */
function defense(tx: LiveTx) {
  if (!empire.players.size) return;
  const affected = new Map<PlayerState, Incident>();
  const incident = (p: PlayerState) => {
    if (!affected.has(p)) affected.set(p, { shots: 0, lost: 0 });
    return affected.get(p)!;
  };
  const host = (id: string) => id && [...empire.players.values()].find(p => p.planetId === id && empire.commands(p.playerId));
  const mine = (id: string) => id && empire.commands(id) && empire.players.get(id);
  let index = 0;
  let muted: Set<string> | undefined;
  const enabled = (kind: string) => !(muted ??= mutedKinds()).has(kind);
  for (const { type, data } of tx.events) {
    if (!data) continue;
    if (type === 'EventAttack') {
      const event = index++;
      const a = data.eventAttackDetail ?? data;
      if (!Array.isArray(a.eventAttackShotDetail) || empire.isMine(a.attackerStructId) || (a.attackerPlayerId && empire.commands(a.attackerPlayerId))) continue;
      for (const shot of a.eventAttackShotDetail) {
        const p = mine(shot?.targetPlayerId);
        if (!p || !enabled('atk')) continue;
        const x = incident(p);
        x.shots++;
        const lost = shot.targetDestroyed || (shot.blockerDestroyed && empire.ownerOf(shot.blockedByStructId) === p);
        if (lost) x.lost++;
        if (x.replay == null || lost) x.replay = event;
      }
    } else if (type === 'EventRaid') {
      const r = data.eventRaidDetail ?? data, p = host(r.planetId);
      if (!p || !enabled('raid')) continue;
      const status = raids.find(([name], i) => r.status === name || r.status === i || r.status === String(i));
      if (status && incident(p).raid?.[0] !== 'raidSuccessful') {
        const x=incident(p);
        x.raid=status;
        x.raidFleet=r.fleetId;
      }
    } else if (type === 'EventOreTheft') {
      const t = data.eventOreTheftDetail ?? data, p = mine(t.victimPlayerId);
      if (!p || !enabled('theft')) continue;
      const x = incident(p);
      x.ore = (x.ore ?? 0n) + big(t.amount);
    } else if (type === 'EventFleet') {
      const f = data.fleet ?? data;
      if (!f.id || !(f.status === 'away' || Number(f.status) === 1) || empire.isMine(f.id) || (f.owner && empire.commands(f.owner))) continue;
      const p = host(f.locationId);
      if (p && enabled('fleet')) {
        const x=incident(p);
        x.fleet=f.id;
        x.pilot=f.owner;
      }
    }
  }
  for (const [p, x] of affected) {
    const loss = x.ore != null || x.raid?.[0] === 'raidSuccessful' || x.lost > 0;
    const planet = x.raid || x.fleet || x.ore != null;
    const urgent = loss || x.shots > 0 || (x.raid?.[2] ?? true);
    const title = x.raid?.[1] ?? (x.ore != null ? 'Ore stolen' : x.shots ? 'Under fire' : 'Fleet in orbit');
    const owner=x.raidFleet && x.raidFleet!==x.fleet?store.fleets.get(x.raidFleet)?.owner:x.pilot;
    const who=owner && pilotName(owner,'');
    const place=planet?displayName(p.planet?.Planet.name,colony(p)):colony(p);
    const arrival=who && (!x.raid || x.raid[0]==='initiated') && owner!==p.playerId;
    const body = [arrival?who+'’s fleet is over '+worldName(p.planetId,p):place, x.ore===0n?'No ore taken':x.ore != null && x.ore + ' ore taken', x.shots && x.shots + ' incoming shot' + (x.shots === 1 ? '' : 's'),
      x.lost && x.lost + ' destroyed'].filter(Boolean).join(' · ');
    const path = !planet && /^[0-9a-f]{64}$/i.test(tx.hash)
      ? '/combat/' + tx.hash + (x.replay ? '/event/' + x.replay : '')
      : planet && /^2-[1-9]\d*$/.test(p.planetId) ? '/planet/' + p.planetId : '/command/' + p.playerId;
    const id = loss ? tx.hash || tx.height + '-' + tx.time : x.raid?.[0] ?? (x.shots ? 'fire' : x.fleet);
    fire(p.playerId + ':' + id, title, body, path, urgent, !planet && x.shots ? p.playerId + ':' + tx.hash : undefined);
  }
}

let started = false;
export function startAlerts() {
  if (started) return;
  started = true;
  const commanded = (id: string) => empire.players.has(id) && empire.commands(id);
  txq.onSettled(j => {
    if (j.status === 'success' && j.hash && j.height && j.events) noteVolley(j.hash, j.height, j.events, commanded);
  });
  live.onTx((tx) => {
    noteVolley(tx.hash, tx.height, tx.events, commanded);
    defense(tx);
  });
  // Only transitions after the first read are actionable.
  const wasOnline = new Map<string, boolean>();
  empire.onChange(() => {
    for (const id of wasOnline.keys()) if (!commanded(id)) wasOnline.delete(id);
    for (const p of empire.players.values()) {
      // A station refresh temporarily holds orders by clearing online.
      // Compare only confirmed balances, including after a reconnect.
      if (!empire.commands(p.playerId) || p.gridPending) continue;
      const before = wasOnline.get(p.playerId);
      wasOnline.set(p.playerId, p.online);
      if (before != null && before !== p.online && !mutedKinds().has('power')) {
        fire('power:' + p.playerId, p.online ? 'Power restored' : 'Grid offline', colony(p), '/economy/power/' + p.playerId, !p.online);
      }
    }
  });
}
