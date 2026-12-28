/** Optional stations share canvas art and controls. Load them together on
 * the first station change, leaving the first mine and live play alone. */
import type { Factory } from './station';
import { create as refinery } from './refinery';
import { create as defense } from './defense';
import { create as jam } from './jam';
import { create as wave } from './wave';
import { create as containment } from './containment';
import { create as cleanup } from './cleanup';
import { create as convoy } from './convoy';
import { create as reconnect } from './reconnect';

export const drills = new Map<string, Factory>([
  ['machine-chemical-romance', refinery],
  ['last-line-of-defense', defense],
  ['we-be-jammin', jam],
  ['dont-hack-the-planet', wave],
  ['containment', containment],
  ['bunker-clean-up', cleanup],
  ['running-the-gauntlet', convoy],
  ['reconnect', reconnect],
]);
