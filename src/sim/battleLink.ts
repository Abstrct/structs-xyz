/** Shared with the live depot. Making a test-flight link needs only a
 * layout and the URL format, without the simulator or its presets. */
import { COMMAND_SHIP_ID, type Ambit } from '../data/catalogue';
import type { BattleCode, Side } from './fleets';

export const unitId = (side: Side, typeId: number, ambit: Ambit, slot: number) => side + '-' + (typeId === COMMAND_SHIP_ID ? 'cmd' : ambit + '-' + slot);

export function encodeBattle(c: BattleCode): string {
  // Hull damage rides along as an optional sixth field (older codes simply have five).
  const o = { u: c.units.map((u) => (u.health != null ? [u.id, u.type, u.ambit, u.slot, u.protects, u.health] : [u.id, u.type, u.ambit, u.slot, u.protects])), d: c.difficulty, b: c.blockMs, t: c.title };
  return btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
