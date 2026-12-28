import { store } from '../../chain/store';
import { chartName, displayName, pilotName, reportText } from '../../game/helionNames';
import type { Scout } from '../../game/targets';
import type { Change } from '../../game/watch/scout';

export const affiliation = (id: string) => displayName(store.guildName(id), 'Unknown guild');

/** Labels never become lookup keys. A saved pilot can have moved on since
 * the sighting, so prefer the name on that reading to the current roster. */
export function contact({ planetId, playerId, name, guildId }: Pick<Scout,'planetId'|'playerId'|'name'|'guildId'>) {
  const pilot = displayName(name, pilotName(playerId));
  const world = chartName(planetId);
  return {
    world: world || (pilot === 'Unknown pilot' ? 'Uncharted world' : pilot + '’s world'),
    crew: (world ? pilot + ' · ' : '') + affiliation(guildId),
  };
}

/** A local ordinal only when two choices actually have the same label. */
export function distinct(names: string[]) {
  const seen = new Set<string>(), repeated = new Set<string>();
  for (const name of names) (seen.has(name) ? repeated : seen).add(name);
  return names.map((name, i) => repeated.has(name) ? name + ' · Contact ' + (i + 1) : name);
}

export function changeLine(c: Change) {
  if (c.label === 'Flagship identity') return 'Flagship replaced';
  const before = reportText(c.before), after = reportText(c.after);
  return c.label + (before === after ? ' changed' : ' · ' + before + ' → ' + after);
}
