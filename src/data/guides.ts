import { touchScreen } from '../core/touch';

/* ── Screen guides: the first time you open a screen ───────────────────────── */

export interface Guide { title: string; what: string; tries: string[]; lesson?: string }

/* A card's words depend on how the player is playing: a pad, keys and a mouse, or a finger (the
 * battle screen speaks the same way). {hubs} is where the six hub buttons are: along the bottom on
 * an upright phone (mobile.css), at the top everywhere else. Each card is 25 words or fewer. */
type Mode = 'pad' | 'keys' | 'touch';
type Say = string | ({ keys: string } & Partial<Record<Mode, string>>);
/** Browser-free: under node (tests) it reads as keys and a mouse, hubs at the top. */
function inputMode(): Mode {
  if (typeof document === 'undefined') return 'keys';
  if (document.body?.classList.contains('pad')) return 'pad';
  return touchScreen() ? 'touch' : 'keys';
}
const hubsAt = () => (typeof matchMedia === 'function' && matchMedia('(max-width: 760px) and (pointer: coarse) and (min-height: 561px)').matches ? 'bottom' : 'top');
const said = (x: Say) => (typeof x === 'string' ? x : x[inputMode()] ?? x.keys).replace('{hubs}', hubsAt());
/** A guide whose words are chosen when the card opens. */
function guide(title: string, what: Say, tries: [Say, Say, Say], lesson?: string): Guide {
  return { title, ...(lesson ? { lesson } : {}), get what() { return said(what); }, get tries() { return tries.map(said); } };
}
/** The common verbs: click / tap / A ("Click a reactor to see its fuel." · "A on a reactor shows its fuel."). */
const press = (thing: string, toDo: string, shows: string): Say => ({ keys: `Click ${thing} ${toDo}`, touch: `Tap ${thing} ${toDo}`, pad: `A on ${thing} ${shows}` });

/** Keyed by router screen name. */
export const GUIDES: Record<string, Guide> = {
  lobby: guide('Concourse', 'Walk, talk, and use the kiosks.', [
    { keys: 'WASD walks. E uses a kiosk.', touch: 'Left thumb walks. Tap a kiosk.', pad: 'Stick walks. A uses a kiosk.' },
    { keys: 'Enter talks. X sends a stamp.', touch: 'Tap Talk, or Stamp.', pad: 'Start talks. X sends a stamp.' },
    'Every kiosk opens a hub.'], 'concourse'),
  galaxy: guide('Galaxy Map', 'Every planet, live. Red arcs: raids.', [
    { keys: 'Six buttons at the top open every screen.', touch: 'Six buttons at the {hubs} open every screen.', pad: 'Press Back: six hubs open every screen.' },
    { keys: 'Drag to spin, scroll to zoom.', touch: 'Drag to spin, pinch to zoom.', pad: 'D-pad moves, A presses.' },
    'New? Battle › Training is safe.']),
  planet: guide('Planet Map', 'One world up close, live.', [
    { keys: 'Point at a ship to see its job.', touch: 'Tap a ship to see its job.', pad: 'The panel lists its ships.' },
    { keys: 'Fight a copy: no risk.', pad: 'A fights a copy: no risk.' },
    { keys: 'Click the planet bar for its stats.', touch: 'Tap the planet bar for its stats.', pad: 'The d-pad moves between buttons.' }], 'units'),
  combat: guide('Battle Replays', 'Real attacks, replayed shot by shot.', [
    'Pick any fight from the list.',
    { keys: 'Press ▶ Fight (or E) for the whole raid.', touch: 'Tap ▶ Fight for the whole raid.', pad: 'A on ▶ Fight plays the whole raid.' },
    'Refight: can you do better?'], 'replay'),
  grid: guide('Power Grid', 'Where power comes from.', [
    { keys: 'Point at a beam: who powers whom.', touch: 'Tap a beam: who powers whom.', pad: 'Beams: who powers whom.' },
    { keys: 'Click a substation to see its share.', touch: 'Tap a substation to see its share.', pad: 'Substations share power out.' },
    { keys: 'Click a reactor to see its fuel.', touch: 'Tap a reactor to see its fuel.', pad: 'Reactors turn fuel into power.' }], 'grid'),
  turn: guide('Turning Point', 'A single decision in a local battle.', [
    'Preview an order. Play it when ready.',
    'Replay both outcomes to see the difference.',
    'Share the challenge with your guild.'], 'guards'),
  sim: guide('Training Battles', 'Practice fights. Nothing can be lost.', [
    'Pick the enemy’s size, then Start.',
    { keys: 'Click a ship, a weapon, then red brackets.', touch: 'Tap a ship, a weapon, then red brackets.', pad: 'D-pad picks, A fires at red brackets.' },
    'Sink their Command Ship.'], 'firstwin'),
  codex: guide('Unit Guide', 'Every unit: what it hits, what hits it.', [
    { keys: 'Click any unit in the list.', touch: 'Tap any unit along the bottom.', pad: 'D-pad through the units.' },
    { keys: 'Drag the model to turn it.', touch: 'Drag the model to turn it.', pad: 'A on Fly tries it in battle.' },
    'Matchups: who beats whom.'], 'units'),
  command: guide('Homeworld', 'Your planet is your base.', [
    'Select a machine to build or power it.',
    'Select the fleet to plan a raid.',
    'Map opens the world. Deck shows every slot.']),
  economy: guide('Trade', 'Energy, fuel, the market, banks and sending alpha.', [
    'Power: is supply bigger than use?',
    'Market: compare prices before you buy.',
    'Banks: tokens backed by alpha.'], 'power'),
  intel: guide('News & Rankings', 'What is happening in the galaxy right now.', [
    'Activity: events as they happen.',
    'Boards rank the top commanders.',
    press('a guild', 'to see its members.', 'shows its members.')]),
  comms: guide('Chat', 'Talk with your guild.', [
    'Use Matrix already? Paste its token here.',
    'Be kind. Never share your recovery phrase.',
    'Type @ to mention someone.'], 'keys'),
  war: guide('War Table', 'Write a campaign with your guild.', [
    'Pick a planet. Open Calls to ask a station for help.',
    'Answer a call and share a copy with your crew.',
    'Merge their replies and follow the decisions you helped shape.',
  ]),
  spectate: guide('Watching a world', 'This pilot keeps command of the fleet.', [
    'Select a ship to see its layer and reach.',
    'Follow a contact to another world.',
    'Return to your bridge to give orders.',
  ]),
  live: guide('Helion', 'Your orders here change your world.', [
    'Pick an open pad to preview a machine. Choose Build to start construction.',
    'Pick a ship. Guard ally assigns cover. Attack lets you choose a target.',
    'Select a rig to check your next shift or compare escorts with Find cover.',
  ]),
  helion: guide('Helion · The Last Hour', 'A hostile fleet is in orbit. Your crew has one hour.', [
    'Inspect the fleet and the refinery before you give an order.',
    'Talk to the crew. How much time can you afford to spend?',
    'Check what survived the shift. Your choices here stay on this device.',
  ]),
  mastery: guide('Struct Mastery', 'Operate a machine in a local simulation.', [
    'Practice any drill for thirty seconds. Build the matching Struct to play Classic and Daily.',
    'Race your best recording on today’s course. Everyone gets the same setup until midnight UTC.',
    'Review a score or replay before sharing with your guild. Playing never changes production.',
  ]),
  sunrise: guide('Black Sunrise', 'Take four stations in a fictional operation.', [
    'Scout the approach and fit an escort.',
    'Fly a test and decide whether to risk the fleet.',
    'Take the debrief to the War Table to challenge a friend.',
  ]),
  watch: guide('Guild Watch', 'Take a shift for your guild.', [
    'Choose Brief me to catch up on recent crew activity.',
    'Pick a station. Try a drill or work in the field.',
    'Use Handoffs to share reports. Recheck before acting.']),
  guild: guide('Guild Hall', 'Your team and its ranks.', [
    'See every member and their rank.',
    'Ask to join another guild.',
    'Permissions: who can play for you.']),
  forge: guide('Code Lab', 'Every move as code.', [
    'Pick a message from the list.',
    { keys: 'Press Example, then read it as code.', touch: 'Tap Example, then read it as code.', pad: 'A on Example, then read the code.' },
    'Dry run tests it (needs a commander).'], 'message'),
  ops: guide('Engine Room', 'The machinery behind your base.', [
    'Proof Engine: puzzles your computer solves.',
    'Robot Helpers: players that work for you.',
    'Robot Rules: read their program, change it.'], 'hash'),
  academy: guide('Academy', 'Learn by playing. Lessons earn XP.', [
    'Pick a track: Strategy, Economics or Technology.',
    { keys: 'Press “Try it” to jump there.', touch: 'Tap “Try it” to jump there.', pad: 'A on Try it jumps there.' },
    'Answer quizzes to finish lessons.']),
};
