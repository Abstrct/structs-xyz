import { queueFull, sameRaid } from '../targets';
import { comparable, parseBrief, type Brief, type Role } from './brief';
import { parseSighting, type Sighting } from './scout';

/** A scan can answer a hold only after it was logged. Even then it describes
 * the target alone. Only the commander's own review can check the home fleet. */
export function followHold(call: Extract<Brief, { role: 'captain' }>, current: Sighting):
  { title: string; detail: string; role: Role } | undefined {
  const prior = parseBrief(call), next = parseSighting(current);
  if (prior?.role !== 'captain' || prior.call !== 'hold' || !next ||
      next.at <= prior.at || !comparable(prior.sight, next)) return;

  const a = prior.sight.target, b = next.target, reason = prior.reason;
  const home = reason === 'home', escort = reason === 'escort';
  const delta = (x: number, y: number) => (x === y ? '' : x + ' → ') + y;
  const full = queueFull(b), was = queueFull(a);
  const slots = full ? was ? 'Visitor slots still full' : 'Visitor slots filled'
    : was ? 'A visitor slot reopened' : 'Visitor slot still open';
  const ore = b.ore ? delta(a.ore, b.ore) + ' ore at target' : 'No ore at target';
  const shield = !b.firstBlock ? 'Shield blocks raids' : a.shield === b.shield ? '' : 'Shield ' + delta(a.shield, b.shield);
  // The bridge shows only the title. A free berth is not enough to raid.
  const blocked = full ? slots : !b.ore ? ore : !b.firstBlock ? shield : '';
  const title = home ? 'Home still unverified' : escort ? 'Escort still unverified'
    : blocked || (reason === 'slot' || was ? slots
      : (reason === 'intel' ? 'Requested scan' : 'Since the hold') + (sameRaid(a, b) ? ' · no change' : ' · target changed'));
  const armed = b.defence === 'armed', sameShip = a.command === b.command;
  const present = armed || b.defence === 'offline';
  const flagship = present && (a.defence === 'away' || a.defence === 'missing') ? 'Flagship returned · '
    : present && !sameShip ? 'New flagship · ' : 'Flagship ';
  const role = home ? 'captain' : blocked ? 'scout' : escort && armed ? 'maker' : 'captain';
  const detail = [
    slots,
    !full && b.queued && 'Visitors ' + b.visitors + '/' + b.capacity,
    b.visitor && b.visitor !== a.visitor && 'New front visitor ' + b.visitor,
    ore, shield,
    a.guildId !== b.guildId && 'Guild changed',
    flagship + (armed ? 'online in ' + b.layer : b.defence),
    armed && (b.hidden ? 'Concealed, match ' + b.layer : sameShip && a.hidden && 'No longer concealed'),
    sameShip && a.health !== b.health && 'HP ' + delta(a.health, b.health),
    a.cannons !== b.cannons && 'Cannons ' + delta(a.cannons, b.cannons),
    (a.guards || b.guards) && 'Guard links ' + delta(a.guards, b.guards) +
      (b.guards ? ' (readiness unknown)' : ''),
    role === 'maker' && 'Test a design',
    home ? 'Review home visitors, ore and fleet' : role === 'scout' ? 'Check again before fleet review'
      : escort ? 'Verify online escorts in your fleet' : 'Review your fleet',
  ].filter(part => part && part !== title).join(' · ');
  return { title, detail, role };
}
