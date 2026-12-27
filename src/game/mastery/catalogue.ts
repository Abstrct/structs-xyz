import type { PlayerState } from '../empire';
import type { Mode } from './engine';

export interface Station {
  id: string; title: string; type: number; icon: string; color: string;
  daily: number; classic: number; unit: string; stars: number[];
  goal: string; help: string; tip: string;
}

export const stations: Station[] = [
  { id: 'mine-blaster', title: 'Mine Blaster', type: 14, icon: 'mine', color: '#ffcb62',
    daily: 60, classic: 90, unit: 'pts', stars: [600, 1500, 3000],
    goal: 'Align the shaft. Fire the laser.',
    help: 'Tap when the gap crosses the beam. Lock every row from the top down to fire. Space locks, R resets.',
    tip: 'Red lock? Reset before firing to save your streak. Clean shots build up to ×4.' },
  { id: 'machine-chemical-romance', title: 'Machine Chemical Romance', type: 15, icon: 'alpha', color: '#ff9eae',
    daily: 90, classic: 120, unit: 'pts', stars: [270, 675, 1080],
    goal: 'Keep three machines fed with the right chemicals.',
    help: 'Tap or use arrows to walk. Visit a machine, copy the symbols at the mixer and return the flask.',
    tip: 'Read the timers first. Serve the shortest queue before mixing your next batch.' },
  { id: 'last-line-of-defense', title: 'Last Line of Defense', type: 19, icon: 'target', color: '#ffcb78',
    daily: 90, classic: 360, unit: 'pts', stars: [400, 900, 1600],
    goal: 'Hold four fronts against an invasion fleet.',
    help: 'Tap or hold on a target to fire. On keys, aim with arrows and fire with Space.',
    tip: 'Cruisers and command ships cost three health if they escape. Concentrate your fire.' },
  { id: 'we-be-jammin', title: 'We Be Jammin’', type: 17, icon: 'news', color: '#6af3fa',
    daily: 150, classic: 360, unit: 's', stars: [75, 110, 145],
    goal: 'Race the missiles in orbit. Jam them before impact.',
    help: 'Speed up or slow down with arrows. Tap or hit Space when a missile is inside your pulse.',
    tip: 'Catch two in one pulse. A miss costs more time to recharge.' },
  { id: 'dont-hack-the-planet', title: 'Don’t Hack the Planet', type: 16, icon: 'shield', color: '#81f5de',
    daily: 90, classic: 360, unit: 'pts', stars: [150, 800, 2200],
    goal: 'Cancel hostile waves on the beat.',
    help: 'Hold the opposite wave as each pulse hits the gate. Use the four pads or ↑ and ↓ with Space for half strength.',
    tip: 'After eight pulses look for shorter waves. A perfect streak climbs to ×50.' },
  { id: 'containment', title: 'Containment', type: 16, icon: 'chip', color: '#ff9078',
    daily: 180, classic: 360, unit: 's', stars: [120, 150, 180],
    goal: 'Keep the shield online until reinforcements arrive.',
    help: 'Select a row by touch or arrows. Ban floods, kill high CPU threats and scan growing processes.',
    tip: 'A busy CPU slows your scan. Make room before starting it.' },
  { id: 'bunker-clean-up', title: 'Bunker Clean-Up', type: 18, icon: 'robot', color: '#8afabc',
    daily: 90, classic: 90, unit: '%', stars: [45, 65, 85],
    goal: 'Sweep the vault without hitting volatile ore.',
    help: 'Drag to steer or use arrows. Brake with Space. Three impacts destroy your sweeper.',
    tip: 'Drive fast to scrub a wider path, then brake into tight corners.' },
  { id: 'running-the-gauntlet', title: 'Running the Gauntlet', type: 18, icon: 'flag', color: '#ffb353',
    daily: 90, classic: 180, unit: 'pts', stars: [9, 27, 54],
    goal: 'Haul ore between bunkers under fire.',
    help: 'Choose a load, then hold right to deliver. Return left for more. Stay clear of burning ground.',
    tip: 'Full loads pay nine points but take longer to brake. Read the impact marks.' },
  { id: 'reconnect', title: 'Reconnect', type: 20, icon: 'power', color: '#c9adff',
    daily: 90, classic: 90, unit: 'plugs', stars: [3, 7, 12],
    goal: 'Patch the broken grid around live anomalies.',
    help: 'Tap a plug, then its matching socket. Or steer with arrows and grab with Space.',
    tip: 'Keep the whole cable clear of tears. A snag can cost you a life.' },
];

export const home = (s: Station) => '/mastery/' + s.id;
export const picture = (s: Station) => '/img/mastery/' + (stations.indexOf(s) + 1) + '.webp';
export const unit = (s: Station, n: number) => n.toLocaleString() + (s.unit === '%' || s.unit === 's' ? s.unit : ' ' + (n === 1 && s.unit === 'plugs' ? 'plug' : s.unit));
export const badges = (s: Station, n: number) => s.stars.filter(x => n >= x).length;
export const duration = (s: Station, mode: Mode) => mode === 'practice' ? 30 : s[mode];
export function machine(p: PlayerState | null, s: Station, id?: string) {
  if (!p || p.account < 0) return;
  const list = [...p.structs.values()].filter(r => r.typeId === s.type && r.built && !r.destroyed);
  return id ? list.find(r => r.id === id) : list[0];
}
