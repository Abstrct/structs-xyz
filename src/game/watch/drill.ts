/** Fictional training situations from The raid we called off. No roster or
 * wallet dependencies. Only the maker's reach and power use catalogue rules. */
import { AMBIT_NAME, AMBITS, ambitsOf, typeOf, type Ambit } from '../../data/catalogue';
import { formatPower } from '../../core/util';
import { canHit } from '../practice';
import type { Role } from './brief';

export interface Reading {
  label: string;
  value: string;
  before?: string;
}
export interface Call {
  label: string;
  reason: string;
  correct: boolean;
  icon: string;
  typeId?: number;
  detail?: string;
}
export interface Drill {
  id: string;
  title: string;
  prompt: string;
  readings: Reading[];
  calls: Call[];
}
export const call = (icon: string, label: string, correct: boolean, reason: string): Call => ({ icon, label, correct, reason });
export const read = (label: string, value: string, before?: string): Reading => ({ label, value, before });
const names = (layers: Ambit[]) => layers.map(a => AMBIT_NAME[a]).join(' + ');

/** A single fleet slot, visible targets and one hull. The builder must be
 * able to supply each phase of the build, then keep the hull online. */
export function fitHull(id: number, slot: Ambit, threats: Ambit[], freeMilliwatts: number) {
  const t = typeOf(id);
  if (!t || t.category !== 'fleet' || !ambitsOf(t.possibleAmbit).includes(slot)) return null;
  const reach = AMBITS.filter(a => canHit(t, slot, a));
  const missed = threats.filter(a => !reach.includes(a));
  const peak = Math.max(t.buildDraw, t.passiveDraw);
  return { reach, missed, peak, fits: !missed.length && peak <= freeMilliwatts };
}

export function yard(slug: string, title: string, slot: Ambit, threats: Ambit[], watts: number, ids: number[]): Drill {
  const available = watts * 1000;
  const calls = ids.map((id): Call => {
    const t = typeOf(id);
    const fit = fitHull(id, slot, threats, available)!;
    const reason = fit.missed.length
      ? `${t.type} cannot reach ${names(fit.missed)} from ${AMBIT_NAME[slot]}.`
      : fit.peak > available
        ? `The guns reach. You still need ${formatPower(fit.peak - available)} more power for this design.`
        : `${t.type} covers ${names(threats)}. Build draw is ${formatPower(t.buildDraw)} and online draw is ${formatPower(t.passiveDraw)}.`;
    return { typeId: id, icon: slot, label: t.type, detail: `${names(fit.reach)} · ${formatPower(fit.peak)}`, correct: fit.fits, reason };
  });
  return {
    id: 'watch-drill-maker-' + slug, title,
    prompt: 'Pick one hull to cover every visible threat. Cards show weapon reach and peak draw.',
    readings: [read('Open slot', AMBIT_NAME[slot]), read('Threat', names(threats)), read('Free power', formatPower(available))], calls,
  };
}

export const drills: Record<Role, Drill[]> = {
  scout: [
    {
      id: 'watch-drill-scout-departure', title: 'Empty orbit',
      prompt: 'Your fleet stays home to guard ore. Which change should you flag for the next watch?',
      readings: [read('Ore', '4', '4'), read('Flagship', 'Away', 'Home'), read('Visitor slot', 'Free', 'Free')],
      calls: [
        call('shield', 'All defenses down', false, 'The flagship left. Planetary guns and other defenses may still be active.'),
        call('ship', 'Flagship left', true, 'Only the flagship moved. That opens a window worth checking before anyone sails.'),
        call('team', 'A visitor left', false, 'The slot was already empty. Neither reading shows a visitor.'),
      ],
    },
    {
      id: 'watch-drill-scout-gaps', title: 'A broken signal',
      prompt: 'Eleven hours later, part of the scan fails. Which update can the next crew trust?',
      readings: [read('Ore', 'No read', '4'), read('Flagship', 'Away', 'Away'), read('Visitor slot', 'No read', 'Free')],
      calls: [
        call('ore', 'Four ore confirmed', false, 'Four is the old count. The latest scan says nothing about the ore.'),
        call('flag', 'Slot still free', false, 'The old report cannot hold a slot. A visitor may have arrived.'),
        call('news', 'Away, two gaps', true, 'You confirmed the flagship is away. Ask for fresh ore and visitor readings.'),
      ],
    },
    {
      id: 'watch-drill-scout-recall', title: 'A late return',
      prompt: 'Compare the last complete report with the new scan. What goes in your warning?',
      readings: [read('Ore', '4', '4'), read('Flagship', 'Home', 'Away'), read('Visitor slot', 'Full', 'Free')],
      calls: [
        call('news', 'Fleet back, slot full', true, 'Two things changed. The flagship returned and a visitor took the last slot.'),
        call('ship', 'Flagship still away', false, 'That was the old sighting. The fresh scan places the flagship at home.'),
        call('ore', 'Visitor took the ore', false, 'The count is still four. Occupying a slot proves no theft.'),
      ],
    },
  ],
  maker: [
    yard('air-cover', 'Cover the sky', 'land', ['air'], 80, [8, 10, 9]),
    yard('orbital-feint', 'The flagship moves to space', 'water', ['space'], 130, [13, 11, 12]),
    yard('split-escort', 'Two fronts, one hull', 'water', ['water', 'air'], 105, [11, 13, 12]),
  ],
  captain: [
    {
      id: 'watch-drill-captain-refinery', title: 'One step from Alpha',
      prompt: 'Secure your last ore before risking the fleet. The refinery is ready for its final step.',
      readings: [read('Home ore', '1'), read('Refinery', '5 / 6'), read('Target intel', '11 h old')],
      calls: [
        call('ship', 'Sail for four ore', false, 'Your last ore remains exposed at home and the target count is hours old.'),
        call('mine', 'Extract more ore', false, 'Adding ore increases the amount a successful raider could take.'),
        call('alpha', 'Finish refining', true, 'Wait for the receipt. Once refined, that ore is Alpha and out of reach of ore raiders.'),
      ],
    },
    {
      id: 'watch-drill-captain-window', title: 'An alternate window',
      prompt: 'Suppose home is secure. Review a sortie only if a fresh scan shows ore, an absent flagship and room to enter.',
      readings: [read('Ore', '4'), read('Flagship', 'Away'), read('Visitor slot', 'Free')],
      calls: [
        call('target', 'Review the sortie', true, 'All three checks pass. Recheck the target and home risk before issuing any order.'),
        call('clock', 'Wait for a slot', false, 'The fresh scan already shows a free slot. You can review the order now.'),
        call('flag', 'Reserve the slot', false, 'A sighting cannot reserve entry. Another fleet could arrive first.'),
      ],
    },
    {
      id: 'watch-drill-captain-recall', title: 'The raid we called off',
      prompt: 'Back on the original watch, the final scan arrives. Your escort can only hit land. Make the call.',
      readings: [read('Ore', '4'), read('Flagship', 'Air · home'), read('Visitor slot', 'Full')],
      calls: [
        call('ship', 'Go for the ore', false, 'There is no room to enter. The returning flagship is also beyond your escort’s reach.'),
        call('shield', 'Call off the raid', true, 'The slot is full and your escort cannot cover air. Save both reports for a refight.'),
        call('team', 'Join the queue', false, 'All visitor slots are occupied. Wait for a departure and scout again.'),
      ],
    },
  ],
};

const known = new Set(Object.values(drills).flat().map(d => d.id));

/** Training progress is the subset of one-time service record awards. */
export function drillProgress(missions?: readonly string[]) {
  return new Set(Array.isArray(missions) ? missions.filter((id): id is string => known.has(id)) : []);
}
