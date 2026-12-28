import { h, toast } from '../../core/dom';
import { audio } from '../../core/audio';
import { station, unpack } from '../../game/watch/brief';
import { sightingStatus } from '../../game/watch/scout';
import { typeOf } from '../../data/catalogue';
import type { Entry, Operation, Station } from '../../game/campaign';
import { icon } from '../icons';

export const stations = {
  ...station, pilot: { name: 'Pilot', glyph: 'battle', goal: 'Fly the drill', medal: 'First flight' },
};
export const roles = Object.keys(stations) as Station[];
export const shortRole: Record<Station, string> = { scout: 'Scout', maker: 'Maker', captain: 'Command', pilot: 'Pilot' };
export const assignment = (role: Station, e: Entry) => ({
  scout: 'Report a threat or opening', maker: 'Choose an escort and layer',
  captain: 'Recommend a hold or raid review', pilot: e.turn ? 'Fly the order in the simulator' : 'Attach a flight challenge',
})[role];
export const effects = { changed: 'Changed my plan', confirmed: 'Confirmed my plan', tested: 'I tested it' };
export const sim = (world: string) => world.startsWith('sim-');
export const exercise = ['Vesper', 'Lyra', 'Cinder', 'Saffron', 'Eden'];
export const name = (id: string) => sim(id) ? exercise[+id.slice(4) - 1] || 'Sim ' + id.slice(4) : id;
export const time = (at: number) => new Date(at).toISOString().slice(11, 16);
export const date = (at: number) => new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }) + ' · ' + time(at) + ' UTC';
export const glyph = (k: string, size = 18) => h('i', { html: icon(k, size), 'aria-hidden': 'true' });
export const label = (text: string) => h('small', { class: 'wt-kicker' }, text);
export const text = (value: string) => h('p', null, value);
export const row = (...kids: (Node | string | null | false)[]) => h('div', { class: 'wt-row' }, ...kids);
export const btn = (key: string, title: string, pic: string, act: () => void, primary = false) =>
  h('button', { class: 'wt-btn wt-' + key + (primary ? ' wt-primary' : ''), type: 'button', 'aria-label': title, title,
    onclick: () => { audio.play('select'); act(); } }, pic && glyph(pic), h('span', null, title));

export const insignia = ['ship', 'star', 'shield', 'alpha', 'planet', 'battle', 'flag', 'space'];
export function crest(id: number) {
  return h('i', { class: 'wt-crest', style: { color: ['#ffd27c','#8cf8ec','#ff9474','#b8a5ff'][id >> 3] } },
    glyph(insignia[id % 8], 26));
}

export function action(e: Entry) {
  if (e.call) return e.call === 'hold' ? 'Hold fleet' : 'Review raid';
  if (e.hull) return typeOf(e.hull).type + ' · ' + e.layer;
  if (e.brief) {
    const b = unpack(e.brief);
    if (b?.sight) return sightingStatus(b.sight);
  }
  if (e.attack) return 'Recorded attack';
  if (e.turn) return e.choice === undefined ? 'Flight challenge' : 'Flight recorder';
  if (e.request) return shortRole[e.request] + ' requested';
  return { scout: 'Sighting', maker: 'Blueprint', captain: 'Fleet report', pilot: 'Flight log' }[e.role];
}

// A fixed opening chapter gives different crews a common starting point for replies.
const start = Date.UTC(2025, 7, 14, 1, 12);
export const nightfall: Operation = {
  id: 'nightfall', title: 'Nightfall', goal: 'The raid we called off. Can you bring the flagship home?', emblem: 7,
  at: start, world: 'sim-1', entries: [
    { id: 'dawn', at: start, author: 'Mika', role: 'scout', world: 'sim-2',
      note: 'Manila, first watch. Cinder’s flagship just left orbit. Ten minutes to their refinery shift. We could be in and out.' },
    { id: 'flare', at: start + 5 * 60000, author: 'Mika', role: 'scout', world: 'sim-3', parent: 'dawn',
      note: 'Correction. I counted the engines twice. One Starfighter stayed behind. Our flagship has two hull points left.' },
    { id: 'keel', at: start + 9 * 60000, author: 'Tunde', role: 'maker', world: 'sim-5', parent: 'flare',
      note: 'Lagos yard here. I can spare one Starfighter. Same layer as our flagship. Make that one ship count.', hull: 3, layer: 'space' },
    { id: 'hold', at: start + 13 * 60000, author: 'Ana', role: 'captain', world: 'sim-4', parent: 'flare',
      note: 'Recife to all ships. Hold the raid. Mika caught it in time. Run the approach in the simulator before we risk that crew.', call: 'hold' },
    { id: 'blackbox', at: start + 16 * 60000, author: 'Sol', role: 'pilot', world: 'sim-1', parent: 'keel',
      note: 'I lost the flagship in one exchange. Take my seat. You get one order, then we compare flight recorders.', turn: 'intercept', choice: 0 },
  ],
};

export function fail(e: unknown) { toast(e instanceof Error ? e.message : 'Could not save the campaign.', 'warn', 4600); }

export type Table = {
  op: Operation; scope: string; world: string; preview: boolean;
  modal(title: string, ...body: HTMLElement[]): HTMLElement;
  celebrate(posted?: boolean): void;
  jump(entry: string): void;
  replay(path: Entry[]): void;
  select(op: Operation, entry?: string): void;
  save(op: Operation, entry?: string): void;
  valid(): boolean;
};
