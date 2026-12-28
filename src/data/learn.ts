/* The learning layer, in words: how the screens group into hubs, what every screen is for, the
 * glossary, and the Academy's lessons. Plain language first — the game's audience includes
 * thirteen-year-olds meeting strategy, economics and programming for the first time — but every
 * line stays true to the chain's rules. Browser-free: tests import it under node. */

/* ── Hubs: the top bar groups every screen into six places ─────────────────── */

export type HubId = 'base' | 'battle' | 'explore' | 'trade' | 'team' | 'lab';

export interface HubItem {
  /** A route (opens the screen) or a client action (the command line). */
  path?: string;
  action?: 'palette';
  label: string;
  /** One line: what you do there, for someone who has never seen it. */
  desc: string;
  /** Needs a commander (keys) to do much; still opens without one. */
  needsKeys?: boolean;
}

export interface Hub {
  id: HubId;
  label: string;
  /** The hub's promise, in a few words. */
  tagline: string;
  /** Its colour: every hub has one, so a place is recognisable at a glance. */
  color: string;
  /** The Academy track that teaches what the hub does. */
  track?: TrackId;
  items: HubItem[];
}

export const HUBS: Hub[] = [
  {
    id: 'base', label: 'Base', tagline: 'Your planet, your robots, your next move', color: '#43CDB6',
    items: [
      { path: '/command', label: 'Homeworld', desc: 'Build your colony, mine ore, refine alpha and launch a raid.' },
      { path: '/ops/record', label: 'Rank & Missions', desc: 'Your rank, your XP and the mission ladder from first build to first raid.' },
      { path: '/live', label: 'Live bridge', desc: 'See what changed at home, inspect your fleet and follow your guild’s moves.' },
      { path: '/helion', label: 'Helion', desc: 'The Last Hour · Defend your crew and secure the ore before reset. A local story.' },
      { path: '/mastery', label: 'Struct Mastery', desc: 'Operate your machines. Try nine drills, race a ghost and challenge your guild.' },
      { path: '/command/practice', label: 'Practice flight', desc: 'Play a simulated first raid on Helion without a wallet.' },
      { path: '/ops/queue', label: 'Moves in Progress', desc: 'Every move you have sent, and whether it landed.', needsKeys: true },
    ],
  },
  {
    id: 'battle', label: 'Battle', tagline: 'Practise tactics, then watch real fights', color: '#EE7D69', track: 'strategy',
    items: [
      { path: '/sim', label: 'Training Battles', desc: 'Your fleet against the computer. No account needed.' },
      { path: '/sim/daily', label: 'Daily Challenge', desc: 'One new battle a day, the same for every player. Beat it, then share it.' },
      { path: '/turn', label: 'Turning Point', desc: 'Take command for one exchange, then challenge your guild to play it.' },
      { path: '/combat', label: 'Battle Replays', desc: 'Every real attack in the galaxy, replayed shot by shot.' },
      { path: '/codex', label: 'Unit Guide', desc: 'All 22 units: what each one hits, and what hits it.' },
    ],
  },
  {
    id: 'explore', label: 'Explore', tagline: 'The whole galaxy, live', color: '#94A4E4',
    items: [
      { path: '/galaxy', label: 'Galaxy Map', desc: 'Every planet and commander, updating as the game happens.' },
      { path: '/grid', label: 'Power Grid', desc: 'Where the galaxy’s energy comes from, and who it flows to.' },
      { path: '/intel', label: 'News & Rankings', desc: 'Live events, raids, leaderboards and charts.' },
    ],
  },
  {
    id: 'trade', label: 'Trade', tagline: 'Energy, money and the market', color: '#EBAA49', track: 'economics',
    items: [
      { path: '/economy/power', label: 'Power', desc: 'How much energy you make versus how much you use.', needsKeys: true },
      { path: '/economy/fuel', label: 'Fuel', desc: 'Reactors, and the alpha you can put in them to make power.' },
      { path: '/economy/market', label: 'Energy Market', desc: 'Buy or sell energy. Compare prices to find a good deal.' },
      { path: '/economy/depot', label: 'Fleet Depot', desc: 'Build and deliver your first shipment or outfit your fleet.' },
      { path: '/economy/banks', label: 'Banks', desc: 'Guild tokens, the alpha behind them, and swapping between them.' },
      { path: '/economy/transfers', label: 'Send & Balances', desc: 'What you own, and sending alpha to another player.', needsKeys: true },
    ],
  },
  {
    id: 'team', label: 'Team', tagline: 'Your guild and your friends', color: '#B794F0',
    items: [
      { path: '/lobby', label: 'Concourse', desc: 'Walk the lobby as your droid and talk with other commanders out loud.' },
      { path: '/war', label: 'War Table', desc: 'Build a guild campaign together. Rewind the story and play a crewmate’s orders.' },
      { path: '/sunrise', label: 'Black Sunrise', desc: 'Answer the call at four stations. Fly the approach and bring your story to the War Table.' },
      { path: '/watch', label: 'Guild Watch', desc: 'Scout a planet, test a ship or call a hold. Pass the watch to your guild.' },
      { path: '/comms', label: 'Chat', desc: 'Talk with your guild. Every planet and fleet has its own channel too.' },
      { path: '/guild', label: 'Guild Hall', desc: 'Your team: members, ranks, invites and who may act for you.' },
      { path: '/intel/guilds', label: 'All Guilds', desc: 'Every guild in the galaxy, with its members and power.' },
    ],
  },
  {
    id: 'lab', label: 'Lab', tagline: 'Code, robots and how the machine works', color: '#7FD88A', track: 'technology',
    items: [
      { action: 'palette', label: 'Command Line', desc: 'Type commands like a programmer: “build extractor”, “sail 2-7”. Shortcut: press the / key.' },
      { path: '/forge', label: 'Code Lab', desc: 'Every one of the game’s 110 messages as a form. See exactly what a move sends.' },
      { path: '/ops/replicants', label: 'Robot Helpers', desc: 'Make replicants: extra players that mine and fight for you.', needsKeys: true },
      { path: '/ops/orders', label: 'Robot Rules', desc: 'Standing orders: program what your robots do on their own.', needsKeys: true },
      { path: '/ops/proofs', label: 'Proof Engine', desc: 'Watch your computer solve the hash puzzles that finish builds.' },
      { path: '/ops/health', label: 'System Health', desc: 'Every connection the game uses, measured live.' },
    ],
  },
];

/** The hub a route belongs to (null for the Academy, which sits beside the hubs). The player's own
 * home planet is My Base's view, so it belongs to Base; any other planet is Explore. */
export function hubFor(path: string, homePlanet?: string | null): HubId | null {
  const p = path.replace(/\/+$/, '') || '/';
  if (homePlanet && p === '/planet/' + homePlanet) return 'base';
  if (p.startsWith('/academy')) return null;
  if (p === '/live' || p.startsWith('/live/') || p === '/helion' || p.startsWith('/command') || p.startsWith('/mastery') || p === '/ops' || p.startsWith('/ops/record') || p.startsWith('/ops/queue')) return 'base';
  if (p.startsWith('/ops')) return 'lab';
  if (p.startsWith('/forge')) return 'lab';
  if (p.startsWith('/sim') || p.startsWith('/turn') || p.startsWith('/combat') || p.startsWith('/codex')) return 'battle';
  if (p.startsWith('/economy')) return 'trade';
  if (p.startsWith('/sunrise') || p.startsWith('/war') || p.startsWith('/watch') || p.startsWith('/comms') || p.startsWith('/guild') || p.startsWith('/intel/guild') || p.startsWith('/lobby')) return 'team';
  return 'explore';
}

/** The friendly name of the screen a route opens (for the guide card and the page). */
export function placeFor(path: string): { hub: HubId | null; label: string } {
  const hub = hubFor(path);
  const p = path.replace(/\/+$/, '') || '/';
  if (p.startsWith('/academy')) return { hub, label: 'Academy' };
  if (p.startsWith('/planet') || p.startsWith('/player')) return { hub, label: 'Planet Map' };
  let best: HubItem | null = null;
  for (const hb of HUBS) for (const it of hb.items) if (it.path && (p === it.path || p.startsWith(it.path + '/')) && (!best || it.path.length > best.path!.length)) best = it;
  if (!best && p.startsWith('/ops')) best = HUBS[0].items[1];
  if (!best && p.startsWith('/economy')) best = HUBS[3].items[0];
  return { hub, label: best?.label || 'Galaxy Map' };
}

/* ── The Academy ───────────────────────────────────────────────────────────── */

export type TrackId = 'strategy' | 'economics' | 'technology';

/** How a lesson is finished: by doing something (seen a route, a record, an event) or by a quiz. */
export type LessonCheck =
  | { route: string }
  | { stat: 'wins' | 'flagships' | 'dailyWins' | 'gauntlet' | 'battles'; min: number }
  | { event: 'palette' | 'glossary' | 'help' | 'expert' | 'concourse' };

export interface Quiz { q: string; choices: string[]; answer: number; why: string }

export interface Lesson {
  id: string;
  title: string;
  /** Two or three sentences: the idea, in plain words. */
  learn: string;
  xp: number;
  /** Where "Try it" goes (a route, or 'palette' for the command line). */
  go?: string;
  check?: LessonCheck;
  // Keep only the answer key for career progress on other screens.
  quiz?: Pick<Quiz, 'answer'>;
}

export interface Track { id: TrackId; label: string; tagline: string; color: string; badge: string; lessons: Lesson[] }

export const TRACKS: Track[] = [
  {
    id: 'strategy', label: 'Strategy', tagline: 'Think like a commander', color: '#EE7D69', badge: 'Strategist',
    lessons: [
      { id: 'units', title: 'Meet your units', xp: 30, go: '/codex', check: { route: '/codex' },
        learn: 'Every struct has a job: some shoot down planes, some sink ships, some guard, some only mine. Open the Unit Guide and look at one.' },
      { id: 'ambits', title: 'Space, air, land and water', xp: 40, go: '/codex',
        learn: 'Space · Air · Land · Water\nWeapons must reach the target’s layer.',
        quiz: { answer: 0 } },
      { id: 'charge', title: 'Charge: patience is power', xp: 40, go: '/sim',
        learn: 'Charge goes up by one every block (a second or two). Big moves need more, and almost every move resets it to zero.',
        quiz: { answer: 0 } },
      { id: 'firstwin', title: 'Win a practice battle', xp: 60, go: '/sim', check: { stat: 'wins', min: 1 },
        learn: 'Training battles use the real combat rules, but nothing can be lost. Destroy the enemy Command Ship to win.' },
      { id: 'guards', title: 'Guards and blocking', xp: 40, go: '/sim',
        learn: 'Tell a unit to guard another in the same layer: shots at the protected unit hit the guard instead, and guards shoot back.',
        quiz: { answer: 0 } },
      { id: 'stealth', title: 'Hide and seek', xp: 40, go: '/codex',
        learn: 'A hidden (stealth) unit can only be targeted by enemies in its own layer. Attacking reveals it.',
        quiz: { answer: 0 } },
      { id: 'flagship', title: 'Take down a Command Ship', xp: 60, go: '/sim', check: { stat: 'flagships', min: 1 },
        learn: 'Every fleet is led by a Command Ship. Sink a raiding fleet’s Command Ship and that whole fleet is beaten, so go for the leader.' },
      { id: 'replay', title: 'Watch a real battle', xp: 30, go: '/combat', check: { route: '/combat' },
        learn: 'Every shot of every real battle is saved on the blockchain. Watching them is how commanders learn new tricks.' },
      { id: 'daily', title: 'Beat the Daily Challenge', xp: 80, go: '/sim/daily', check: { stat: 'dailyWins', min: 1 },
        learn: 'One new battle every day, the same for every player: same fleets, same dice. Win it, then compare with friends.' },
      { id: 'gauntlet', title: 'Run the Gauntlet', xp: 80, go: '/sim', check: { stat: 'gauntlet', min: 2 },
        learn: 'Five battles in a row: ships you lose stay lost and damage carries over. Clear two rounds to pass.' },
      { id: 'concourse', title: 'Say hi on the Concourse', xp: 30, go: '/lobby', check: { event: 'concourse' },
        learn: 'Commanders meet in the lobby. Walk up to someone, then say hi or send a stamp: good allies start with a hello.' },
    ],
  },
  {
    id: 'economics', label: 'Economics', tagline: 'Make your empire rich', color: '#EBAA49', badge: 'Economist',
    lessons: [
      { id: 'alpha', title: 'Alpha Matter: the galaxy’s money', xp: 30,
        learn: 'Extractors dig ore out of your planet. Refineries turn ore into Alpha Matter, the money every robot wants. Both work one step a day, so check in daily.',
        quiz: { answer: 0 } },
      { id: 'risk', title: 'Protect what you own', xp: 40,
        learn: 'Raiders can steal ore from your hold, never refined alpha. Refining one ore takes six daily steps, so keep a refinery running.',
        quiz: { answer: 0 } },
      { id: 'power', title: 'Power: supply and demand', xp: 40, go: '/economy/power',
        learn: 'Machines use power (load). Keep load at or under your capacity. Go over and your grid is offline until you fix it.',
        quiz: { answer: 0 } },
      { id: 'grid', title: 'Follow the power', xp: 30, go: '/grid', check: { route: '/grid' },
        learn: 'Power flows from reactors to substations to players. Each new player on a substation thins everyone’s share.' },
      { id: 'scarcity', title: 'Nothing lasts forever', xp: 40,
        learn: 'Each planet holds a limited amount of ore. When the last of it is dug up, explore for a new one: the machines you leave behind are lost.',
        quiz: { answer: 0 } },
      { id: 'market', title: 'Shop the energy market', xp: 30, go: '/economy/market', check: { route: '/economy/market' },
        learn: 'Players sell spare energy for alpha, priced per kilowatt per day. A lower price is a better deal, if the seller can deliver.' },
      { id: 'unitprice', title: 'Price per unit', xp: 40, go: '/economy/market',
        learn: 'The total cost is kilowatts × days × price. Work it out before you buy: that’s how you spot a good deal.',
        quiz: { answer: 0 } },
      { id: 'banks', title: 'Banks and exchange rates', xp: 40, go: '/economy/banks',
        learn: 'A guild token is worth the alpha in its bank divided by the number of tokens. That’s the exchange rate.',
        quiz: { answer: 0 } },
    ],
  },
  {
    id: 'technology', label: 'Technology', tagline: 'How the machine works', color: '#7FD88A', badge: 'Engineer',
    lessons: [
      { id: 'blocks', title: 'Blocks: the game’s heartbeat', xp: 30,
        learn: 'Structs runs on a blockchain, a shared record everyone can read. Every second or two a new block of moves lands.',
        quiz: { answer: 0 } },
      { id: 'hash', title: 'Proof of work: puzzle power', xp: 40, go: '/ops/proofs',
        learn: 'To finish a build, your computer guesses millions of numbers a second until one’s hash is small enough. A build’s puzzle opens after a wait, then gets easier.',
        quiz: { answer: 0 } },
      { id: 'commandline', title: 'Type your first command', xp: 30, go: 'palette', check: { event: 'palette' },
        learn: 'Programmers type instead of clicking. Press / (or Ctrl+K) and type a verb plus details, like “build extractor”.' },
      { id: 'message', title: 'Look inside a real move', xp: 40, go: '/forge/MsgStructAttack', check: { route: '/forge/' },
        learn: 'Every move is a message with named fields, like a function call with arguments. The Code Lab shows each one as code.' },
      { id: 'ifthen', title: 'Robot rules: if this, then that', xp: 40, go: '/ops/orders',
        learn: 'Robot helpers run a program of if-then rules. You set its numbers, like “keep 2 alpha, send the rest home.”',
        quiz: { answer: 0 } },
      { id: 'readcode', title: 'Read the robots’ program', xp: 40, go: '/ops/orders',
        learn: 'Robot Rules shows your helpers’ orders as a program. It runs top to bottom, and the first rule that fits is the move.',
        quiz: { answer: 0 } },
      { id: 'keys', title: 'Your secret key', xp: 40,
        learn: 'Your commander is controlled by a 24-word recovery phrase. Anyone with those words controls it, so never share them.',
        quiz: { answer: 0 } },
      { id: 'hood', title: 'Look under the hood', xp: 30, go: 'expert', check: { event: 'expert' },
        learn: 'Switch on Expert mode (the three-dot menu, top right) to see the real data: block numbers, hashes and raw event names.' },
      { id: 'health', title: 'Engineers watch their systems', xp: 30, go: '/ops/health', check: { route: '/ops/health' },
        learn: 'The game talks to many services. System Health measures each one live, so you can find out what is slow.' },
    ],
  },
];

export const LESSONS: Lesson[] = TRACKS.flatMap((t) => t.lessons);
export const lessonById = new Map(LESSONS.map((l) => [l.id, l]));
export const trackOf = (lessonId: string) => TRACKS.find((t) => t.lessons.some((l) => l.id === lessonId));
/** XP for finishing a whole track. */
export const BADGE_XP = 150;
