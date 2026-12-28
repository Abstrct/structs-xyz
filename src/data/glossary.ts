/* ── Glossary ──────────────────────────────────────────────────────────────── */

export interface Term { key: string; word: string; short: string; lesson?: string }

/** The words the game uses, explained the way you would to a friend. */
export const GLOSSARY: Term[] = [
  { key: 'alpha', word: 'Alpha Matter', short: 'The galaxy’s money. You make it by refining ore. Robots run on it, and nobody can steal it from your wallet.', lesson: 'alpha' },
  { key: 'ore', word: 'Ore', short: 'Raw rock dug out of your planet by an Ore Extractor. Ore in your hold can be stolen by raiders until you refine it.', lesson: 'risk' },
  { key: 'refine', word: 'Refine', short: 'Turning ore into Alpha Matter in a refinery: one step a day, six steps for one alpha. Refined alpha is safe from raiders.', lesson: 'alpha' },
  { key: 'daily-step', word: 'Daily step', short: 'Mining and refining go one step a day, until midnight UTC: three steps mine one ore, six refine one alpha. Miss a day and the run starts over.', lesson: 'alpha' },
  { key: 'struct', word: 'Struct', short: 'Any machine you build: ships, cannons, extractors, generators. Each one has a job.', lesson: 'units' },
  { key: 'ambit', word: 'Ambit', short: 'One of the four layers of a battlefield: space, air, land and water. A weapon can only hit the layers it reaches.', lesson: 'ambits' },
  { key: 'charge', word: 'Charge', short: 'Your action energy. It counts the blocks since your last move. Big moves need more charge, and almost every move resets it to zero.', lesson: 'charge' },
  { key: 'block', word: 'Block', short: 'One tick of the game clock, every second or two. Each block carries everyone’s moves, in order.', lesson: 'blocks' },
  { key: 'power', word: 'Power', short: 'How fast energy flows, measured in watts (W) and kilowatts (kW). Capacity is what you can supply; load is what your machines use.', lesson: 'power' },
  { key: 'online', word: 'Online / offline', short: 'Your grid is online while load stays at or under capacity. Go over it and you are offline: you cannot act until you fix it.', lesson: 'power' },
  { key: 'shield', word: 'Shield', short: 'Your planet’s defence against raids. A stronger shield makes the raid puzzle harder to solve.', lesson: 'risk' },
  { key: 'fleet', word: 'Fleet', short: 'Your ships, led by a Command Ship. It can stay home to defend or sail to another planet.', lesson: 'flagship' },
  { key: 'command-ship', word: 'Command Ship', short: 'The leader of a fleet. Destroy it while its fleet is away from home and that fleet loses the battle.', lesson: 'flagship' },
  { key: 'guard', word: 'Guard', short: 'A unit told to protect another. If it is in the same layer, it blocks shots aimed at the unit it protects, and it fires back.', lesson: 'guards' },
  { key: 'stealth', word: 'Stealth', short: 'A hidden unit can’t be targeted from other battlefield layers, only from its own.', lesson: 'stealth' },
  { key: 'raid', word: 'Raid', short: 'Sailing your fleet to another planet, beating its defenders, then solving the raid puzzle to take its ore.', lesson: 'risk' },
  { key: 'hash', word: 'Hash / proof of work', short: 'A puzzle your computer solves by guessing millions of times a second. Solving it finishes builds, daily mining and refining steps, and raids.', lesson: 'hash' },
  { key: 'replicant', word: 'Replicant', short: 'An extra player made from your own key. It follows the rules you give it, like a robot helper.', lesson: 'ifthen' },
  { key: 'guild', word: 'Guild', short: 'A team of players. Guilds share power, chat together and can have their own bank.' },
  { key: 'reactor', word: 'Reactor', short: 'A big power plant. Players put alpha in as fuel, and it gives out energy.', lesson: 'grid' },
  { key: 'substation', word: 'Substation', short: 'Shares power out to the players connected to it. More connections means a thinner share each.', lesson: 'grid' },
  { key: 'market', word: 'Energy market', short: 'Where players sell spare energy for alpha. Prices are in alpha per kilowatt per day.', lesson: 'market' },
  { key: 'token', word: 'Guild token', short: 'A guild’s own coin. Each one is backed by alpha in the guild’s bank.', lesson: 'banks' },
  { key: 'message', word: 'Message', short: 'A move, written as a command with named fields, like a function call in code. Your browser signs it and sends it to the chain.', lesson: 'message' },
  { key: 'chain', word: 'Blockchain', short: 'The shared record of every move in the game. Everyone can read it, and nobody can secretly change it.', lesson: 'blocks' },
  { key: 'vault', word: 'Vault', short: 'Where your commander’s key lives, sealed inside this browser.', lesson: 'keys' },
  { key: 'phrase', word: 'Recovery phrase', short: '24 secret words that ARE your commander. Anyone who has them controls it. Never share them, not even with friends.', lesson: 'keys' },
  { key: 'testnet', word: 'Testnet', short: 'The practice version of the Structs network. Its tokens are for playing, not real money.' },
  { key: 'turn', word: 'Turn', short: 'In a training battle, one block of game time: 2 seconds, or 6 at real game speed. Charge goes up by one every turn.', lesson: 'charge' },
  { key: 'commandline', word: 'Command line', short: 'A box where you type commands instead of clicking, like “build extractor” or “sail 2-7”. Press / to open it.', lesson: 'commandline' },
  { key: 'expert', word: 'Expert mode', short: 'A switch in the More menu that shows the technical details: block numbers, raw events and where data comes from. Off by default.', lesson: 'hood' },
  { key: 'ids', word: 'IDs: 1-…, 2-…, 0-…', short: 'Everything has a number. Players start with 1-, planets with 2-, guilds with 0-, fleets with 9-.' },
];

export const termByKey = new Map(GLOSSARY.map((t) => [t.key, t]));
