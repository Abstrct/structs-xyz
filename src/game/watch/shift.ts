/** Find the next useful task on each pinned planet. These are leads from
 * this player's notebook, never evidence that a guild member took a job. */
import { queueFull } from '../targets';
import { callReason, hullsFor, type Brief, type Role } from './brief';
import { followHold } from './follow';
import { pinnedWorlds, type Sighting } from './scout';
import type { journal } from './store';

/** Both targets have passed parseSighting and have canonical field order. A
 * timestamp match alone is insufficient across tabs reading different blocks. */
export function sameScan(a: Sighting | undefined, b: Sighting) {
  return a?.at === b.at && a.height === b.height && JSON.stringify(a.target) === JSON.stringify(b.target);
}

export type Proposal = Extract<Brief, { role: 'maker' }>;

/** A design is a suggestion, never proof of a ship in the receiving fleet. */
export function counterFits(plan: Proposal, s: Sighting) {
  const t = s.target, old = plan.sight?.target;
  return !!old && old.playerId === t.playerId && old.planetId === t.planetId &&
    plan.layer === t.layer && hullsFor(plan.layer, t.hidden).includes(plan.hull);
}

/** Choose a useful station to answer the sender. Incoming observations
 * can only suggest a task. No station can authorize another one's work. */
export function replyStation(b: Brief, checked?: Sighting): Role {
  if (!b.sight) return 'maker';
  const before = b.sight?.target, t = checked?.target ?? before;
  if (!t || !before || before.planetId !== t.planetId || before.playerId !== t.playerId) return 'scout';
  if (b.role === 'scout' && b.prior) {
    if (queueFull(t) || !t.ore || !t.firstBlock) return 'scout';
    if (queueFull(b.prior.target)) return 'captain';
  }
  if (b.role === 'captain') {
    if (b.call === 'hold' && checked) return followHold(b, checked)?.role ?? 'scout';
    if (b.call === 'review' || b.reason === 'home') return 'captain';
    if (b.reason === 'escort') return 'maker';
    return 'scout';
  }
  if (b.role === 'maker') return t.layer && b.sight && !counterFits(b, checked ?? b.sight) ? 'maker' : 'captain';
  return t.layer ? 'maker' : 'captain';
}

export function historyFor(s: Sighting, reports: Brief[]) {
  const t = s.target;
  const local = reports.filter(b => b.sight && b.sight.height <= s.height &&
    (b.sight.at < s.at || sameScan(b.sight, s)) &&
    b.sight.target.planetId === t.planetId && b.sight.target.playerId === t.playerId)
    .sort((a, b) => b.at - a.at);
  const plan = local.find(b => b.role === 'maker');
  const decision = local.find(b => b.role === 'captain');
  const fits = !!plan && counterFits(plan, s);
  return { plan, decision, fits };
}

export const REFRESH_AFTER = 10 * 60_000;

export function assignments(book: ReturnType<typeof journal>, now = Date.now()) {
  return pinnedWorlds(book.sightings).map(({ current, prior, priority, hint }) => {
    const { plan, decision, fits } = historyFor(current, book.reports);
    const t = current.target;
    const task = (role: Role, title: string, rank: number) =>
      ({ role, title, rank, current, prior, plan, decision, fits });
    const freshCall = decision?.sight.at === current.at;
    if (now < current.at || now - current.at >= REFRESH_AFTER) return task('scout', 'Time for a fresh scan', 2);
    if (!freshCall && prior && prior.target.playerId !== t.playerId) return task('scout', 'Verify the new owner', 8);
    if (!freshCall && !decision && prior && queueFull(prior.target) && !queueFull(t) && t.ore && t.firstBlock)
      return task('captain', 'A visitor slot reopened', 7);
    if (freshCall && decision.call === 'hold' && !(decision.reason === 'escort' && plan && plan.at > decision.at && fits)) {
      const role = decision.reason === 'escort' ? 'maker' : decision.reason === 'home' ? 'captain' : 'scout';
      return task(role, callReason(decision) || 'Follow up on the hold', 3);
    }
    if (freshCall && decision.call === 'review') return task('captain', 'Review requested', 3);
    if (!freshCall && decision?.call === 'hold') {
      const update = followHold(decision, current);
      if (!update) return task('scout', 'Check the target after the hold', 3);
      if (!(decision.reason === 'escort' && fits && plan && plan.at > decision.at))
        return task(update.role, update.title, priority ? 6 : 3);
    }
    if (queueFull(t)) return task('scout', 'Watch for a free slot', priority ? 6 : 2);
    if (!t.ore) return task('scout', 'Check for new ore', 1);
    if (t.layer && !fits) return task('maker', plan ? 'Refit for the new threat' : 'Cover the ' + t.layer + ' layer', priority ? 6 : 4);
    if (fits) return task('captain', 'Check the proposed escort', 5);
    if (priority) return task('captain', hint, 6);
    return prior ? task('captain', 'Assess the approach', 3) : task('scout', 'Check for a change', 1);
  }).sort((a, b) => b.rank - a.rank || b.current.at - a.current.at);
}
