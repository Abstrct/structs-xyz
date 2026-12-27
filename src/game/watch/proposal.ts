import { hullsFor, type Brief } from './brief';
import type { yardTrip } from './return';
import type { Sighting } from './scout';
import { counterFits, historyFor, sameScan } from './shift';

type Trip = Pick<NonNullable<ReturnType<typeof yardTrip>>, 'via' | 'planet' | 'owner' | 'hull' | 'layer'>;

function conflict(a: Sighting, b: Sighting) {
  return a.at === b.at ? !sameScan(a, b) : a.at < b.at ? a.height > b.height : a.height < b.height;
}

/** Resolve only from the journal's canonical, validated rows. The yard binds
 * this comparison to a flight. Never place its local key in a battle URL. */
export function proposal(trip: Trip | undefined, book: { sightings: Sighting[]; reports: Brief[] }) {
  if (trip?.via !== 'flight' || !trip.planet || !trip.owner) return;
  const { planet, owner, hull, layer } = trip;
  // Pick the planet first. A change of owner must invalidate the old pin.
  const [current, ...older] = book.sightings.filter(s => s.target.planetId === planet).sort((a, b) => b.at - a.at);
  const known = ({ height, at, target: t }: Sighting) => Number.isSafeInteger(height) && height > 0 &&
    Number.isSafeInteger(at) && at > 0 && !!t.command && t.layer === layer && typeof t.hidden === 'boolean' &&
    (t.defence === 'offline' || (t.defence === 'armed' && t.health > 0));
  if (!current || current.target.playerId !== owner || !known(current) ||
      !hullsFor(layer, current.target.hidden).includes(hull)) return;

  const designs = book.reports.filter(b => b.role === 'maker' && b.sight?.target.planetId === planet &&
    b.sight.target.playerId === owner);
  const { plan, fits } = historyFor(current, designs);
  const source = plan?.sight;
  // Don't resurrect an older design when the latest draft conflicts with
  // this scan, or resolve a tie by whichever tab happened to write first.
  if (!plan || !source || !fits || !known(source) || !counterFits(plan, source) ||
      !Number.isSafeInteger(plan.at) || plan.at < source.at || designs.some(b => b !== plan && b.at >= plan.at) ||
      older.some(s => conflict(s, current) || conflict(s, source) ||
        (s.at >= source.at && s.target.playerId !== owner))) return;
  return { hull: plan.hull, planet, block: current.height, planBlock: source.height,
    matched: hull === plan.hull, key: JSON.stringify([plan, current]) };
}
