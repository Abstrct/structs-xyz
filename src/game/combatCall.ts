/** The theatre can explain a recorded exchange, even if its historical board
 * has been pruned. Never infer the result of the raid from one attack. */
import { missed, type CombatRecord, type RawAttack, type RawShot } from '../chain/combat';

export type Impact = 'Target' | 'Guard' | 'Neither';
export const callPath = (r: CombatRecord) => '/combat/' + r.hash + '/call/' + (r.evt ?? 0);

/** This question concerns only the direct shot. Return fire is separate. */
function firstVolley(a: RawAttack): RawShot | undefined {
  const shots = a.eventAttackShotDetail || [];
  // A burst repeats one target. Only its final row carries damage and loss.
  let end = 0;
  while (shots[end + 1] && shots[end + 1].targetStructId === shots[0].targetStructId) end++;
  return shots[end];
}

export function firstImpact(a: RawAttack): Impact | null {
  const s = firstVolley(a);
  if (!s?.targetStructId) return null;
  if (missed(s)) return 'Neither';
  if (s.blocked) return 'Guard';
  if (s.targetDestroyed || Number(s.damage) > 0 || Number(s.targetHealthAfter) < Number(s.targetHealthBefore)) return 'Target';
  return s.damage === '0' ? 'Neither' : null;
}

/** Limit the preview to the two named participants. In particular, a guard
 * from a block or counter in this event must never appear before the call. */
export function sightline(a: RawAttack): RawAttack {
  const s = a.eventAttackShotDetail?.[0];
  return { ...a, eventAttackShotDetail: !s ? [] : [{ ...s, blocked: false, blockedByStructId: '', eventAttackDefenderCounterDetail: [] }] };
}

const fallen = (a: RawAttack) => a.attackerHealthAfter === '0' || a.planetaryDefenseCannonDamageDestroyedAttacker ||
  a.recoilDamageDestroyedAttacker || a.eventAttackShotDetail?.some(s => s.targetCounterDestroyedAttacker ||
    s.eventAttackDefenderCounterDetail?.some(c => c.counterDestroyedAttacker));

function weight(a: RawAttack) {
  let score = fallen(a) ? Number(a.attackerStructTypeId) === 1 ? 100 : 65 : 0;
  for (const s of a.eventAttackShotDetail || []) {
    if (s.targetDestroyed) score = Math.max(score, Number(s.targetStructTypeId) === 1 ? 100 : 60);
    if (s.blocked) score = Math.max(score, Number(s.targetStructTypeId) === 1 ? 80 : s.blockerDestroyed ? 55 : 40);
    if (missed(s)) score = Math.max(score, 20);
    score = Math.max(score, Math.min(19, Number(s.damage) || 0));
  }
  return score;
}

/** One highlight among available attacks. Prefer the later of equal moments. */
export function pivotal(rows: CombatRecord[]) {
  let at = 0, best = -1;
  rows.forEach((r, i) => {
    const n = weight(r.attack);
    if (n >= best) { at = i; best = n; }
  });
  return at;
}

export function explainVolley(a: RawAttack) {
  const shots = a.eventAttackShotDetail || [], s = firstVolley(a);
  const impact = firstImpact(a);
  let action = 'No direct hit was recorded.';
  if (!s) return { impact, words: action };
  if (s.evadedByPlanetaryDefenses) action = 'Planetary defenses intercepted the shot.';
  else if (s?.evaded) action = 'The ' + s.targetStructType + ' evaded the shot.';
  else if (impact === 'Guard') action = 'The ' + s.blockedByStructType + ' blocked the shot' + (s.blockerDestroyed ? ' and fell.' : '.');
  else if (impact === 'Target') action = 'The ' + s.targetStructType + ' took the hit' + (s.targetDestroyed ? ' and fell.' : '.');
  const lost = shots.slice(shots.indexOf(s) + 1).find(x => x.targetDestroyed);
  const counter = shots.some(x => x.targetCounterDestroyedAttacker || x.eventAttackDefenderCounterDetail?.some(c => c.counterDestroyedAttacker));
  const end = a.planetaryDefenseCannonDamageDestroyedAttacker ? 'Planetary cannon fire destroyed the attacker.' :
    a.recoilDamageDestroyedAttacker ? 'Recoil destroyed the attacker.' :
    counter ? 'Counterfire destroyed the attacker.' :
    fallen(a) ? 'The attacker was also lost.' :
    lost ? 'A later shot destroyed the ' + lost.targetStructType + '.' : '';
  return { impact, words: [action, end].filter(Boolean).join(' ') };
}
