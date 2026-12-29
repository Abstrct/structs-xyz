# Structs XYZ

[Structs](https://structs.ai) is a space strategy game where sentient machines fight over Alpha Matter. **XYZ** is a browser game in that same universe. It shares the network and combat rules with Structs Desktop. Bring a controller, a keyboard or a phone.

![Spearpoint banks over the mineral port in Helion, The Last Hour](docs/helion-title.jpg)

**[Live bridge](docs/LIVE-BRIDGE.md)** at `/live` puts the commander’s actual machines at the center of play. [Pick a pad to build or a ship to give orders](docs/HELION-FIELD.md). [Follow your fleet to an enemy planet](docs/HELION-FIELD.md#lead-a-raid), fight in orbit, track construction and follow your guild without leaving the bridge. Open **Bridge menu → [Watch harbor](docs/HELION-FIELD.md#watch-the-harbor)** to see production, patrols and incoming fleets with the controls hidden. [Watch a guard take a hit](docs/HELION-FIELD.md#a-battle-over-home) or replay the last exchange from **Log**. **Play live** on the title screen opens the bridge. Guests can follow public commanders.

**[Helion · The Last Hour](docs/HELION.md)** opens for new guests. Play as Mira, a machine commander with six ore in the hold and two hull lights left. Inspect the port, call your crew and try to break the blockade before five days of refinery work slip away. Your decisions save in this browser. No account required.

Start with **Battle**, try the **Daily challenge**, or pick **Last engagement** to watch a real fight and try your own orders with **Refight**. Training runs locally. Enlist when you want to build a base and give real orders on the Structs testnet.

Returning to a colony? Open **Homeworld → [Your Shift](docs/LIVING-GALAXY.md)**. See what changed while you were away, inspect a visitor in orbit or finish a production run. Your guild can ask for an escort design even before you follow the campaign.

Try **Base → [Struct Mastery](docs/STRUCT-MASTERY.md)** for nine hands-on drills. Select an extractor on Homeworld to line up its laser in **Mine Blaster**. Build the matching machine to race a daily ghost or challenge your guild. Practice is free.

Play **Team → [Black Sunrise](docs/LIVING-WAR.md)** to scout two approaches, fit an escort and decide whether to risk your fleet. In **War Table → Calls**, ask another station for help. Come back to **Homeworld → Your Shift** to see who answered and replay the decisions that followed.

Open **Team → [War Table](docs/WAR-TABLE.md)** to play **Guild Campaigns**. Follow the crew across five worlds in Nightfall. Try the pilot’s last order, then create a campaign around a network planet and pass it to your guild. Guests can play the entire exercise.

Open **Battle → [Turning Point](docs/TURNING-POINT.md)** for a one-minute duel. Save a flagship on its last two hull points, compare your order with the original and challenge a guildmate. **Battle Stations** brings Aim and Guard to contested planets. **Last volley** on Homeworld lets you predict a recorded attack before watching it play out.

Choose [**Homeworld**](docs/HOMEWORLD.md) from the title or the **Base** menu. Select the extractor, refinery, shipyard and fleet directly on the planet. **Practice flight** lets you try a raid without a wallet. For a live colony, build a droid and join a guild in [Landfall](docs/CAMPAIGN.md). **Trade → Fleet Depot** opens Captain Kestrel’s **First Shipment**. Try all twelve escort designs in training, even before signing up.

Read the [design and network notes](docs/XYZ.md) for the relationship to `structs-universe`, the performance measurements and the artwork. See [Run it](#run-it) for the local build.

**Design study** · [The worlds we leave](docs/vision/README.md) follows a colony from first landing to its last ore. The [gameplay and Desktop review](docs/vision/SECOND-READ.md) adds a playable eight-day opening. The study includes branching storyboards, a console prototype and a map of player decisions across the current client.

**[Helion 2027 · Proposed roadmap](docs/vision/ROADMAP.md)** · [Explore the year](docs/vision/roadmap.html), try the same crisis from six perspectives and test what changes when a flagship dives or a depot joins the grid. Open the HTML file locally to use the interactive examples.

**[Play the offline shift](docs/HELION-STUDIO.md#play-the-shift)** · Follow Greybox from a blockade to a second landing in the built client. The [studio handoff](docs/HELION-STUDIO.md) tracks local changes, team briefs and the playtests still needed for release.

## Look and feel

XYZ keeps the quick start, readable silhouettes and controller layout of a Dreamcast game.
- **Screens**: icons and big numbers come first, labels are one to three words, and explanations wait in hover titles, the **?** card and Expert mode.
- **The front door** opens Helion for guests. **Main menu** leads to Join, Battle, Learn and Watch. Returning commanders keep their start preference.
- **Buttons**: face-button colours are verbs (A goes, B backs out, X guards, Y drifts). The A/B badges appear only while a pad is in use; in battle a keyboard sees its own keys instead.
- **Controllers**: any gamepad plays the whole game. Back jumps to the hubs, the d-pad walks and aims, and a hit rumbles the pad like the Jump Pack.
- **Picture** starts in Modern with automatic quality. The 3D view adapts to your screen and frame rate while text and controls stay sharp. Settings › Picture quality cycles through Auto, High and Low. Settings › Dreamcast picture brings back the console's 480-line, dithered 16-bit look. Saved preferences carry over.
- **Touch**: tap any icon or number to see its name for a moment, the way hover works with a mouse.
- **Phones**: the interface stays clear of notches and the home bar, and fits the screen as the browser's bars come and go.
  - The galaxy panel folds away so the map gets the screen, and one tap opens a planet.
  - Battles get the compact HUD on a phone held sideways, and frame ships bigger when it's upright.
  - Chat has its own close button, and no phone text is smaller than 12 px.
  - Desktop and the 640×480 TV view are unchanged; `pnpm layout` checks it.
- **[Notifications](docs/NOTIFICATIONS.md)** collect order results, defense alerts, guild mentions and milestones behind the bell. Choose **Priority** to catch up quickly or **Quiet on** to play without in-game alerts.
- **Results**: stars, three numbers, the XP bar filling toward your next rank, and the next fight one press away. Every fight pays a little XP (more for a win and for each star), so playing again always counts.
- **Touch battles**: tap a weapon, tap a red-ringed enemy to see the odds (a tap near a small ship counts), and press Fire on its card.
- **One button plays**: Enter (or A) always does the next useful thing. It picks a ship, aims, fires, hands over to a ship that has something in reach, or says how to close the distance.
- **A gentle ramp**: battles start Small until your third win, and the results offer the next size up after each win.

How it is made and tested (the art bible, `pnpm studio` and its gates: soak, cert, playtest, smoke) is in [docs/STUDIO.md](docs/STUDIO.md).

## Learn

The client is built so a curious thirteen-year-old can find their way in and keep going: easy to start, deep enough to stay. Nothing was taken out to make it simple. It is grouped and explained instead.

- **Six hubs** hold every screen, each with its own icon and colour. **Base** (Homeworld, Rank & Missions, Practice flight, Moves in Progress), **Battle** (Training Battles, Daily Challenge, Turning Point, Battle Replays, Unit Guide), **Explore** (Galaxy Map, Power Grid, News & Rankings), **Trade** (Power, Fuel, Energy Market, Banks, Send & Balances, Fleet Depot), **Team** (Concourse, War Table, Black Sunrise, Guild Watch, Chat, Guild Hall, All Guilds) and **Lab** (Command Line, Code Lab, Robot Helpers, Robot Rules, Proof Engine, System Health). A hub opens a menu of picture tiles with one word each. What a screen is for is in its hover title. The menu marks the screen you're on, puts a lock on screens that need a commander, and links the Academy track that teaches them with your progress. <kbd>1</kbd>–<kbd>9</kbd> pick a tile, and arrows (or a pad's d-pad) walk the grid.
- **Academy** (`/academy`): three tracks of short lessons, with a quiz or a task in each.
  - **Strategy:** units, ambits, charge, guards, stealth, Command Ships, replays, the Daily and the Gauntlet.
  - **Economics:** Alpha Matter, risk, power supply and demand, scarcity, the energy market, price per unit and exchange rates.
  - **Technology:** blocks, proof-of-work hashing, the command line, real chain messages, if-then robot rules, reading the robots' program, keeping a recovery phrase secret, Expert mode and system health.
  - **How lessons finish:** a lesson completes when you do the thing (win a training battle, open the command line, look at a message in the Code Lab) or answer its quiz. Quiz choices are shuffled per lesson, with a hint after two misses. Each lesson pays XP into the service record, so learning ranks you up like playing does, and a finished track earns a badge.
  - **Practice games:** each track ends in an endless practice game with a streak.
    - **Who can hit whom?** (Strategy) asks yes/no questions built from the real unit data ("Can a Cruiser in Water hit a SAM Launcher in Land?") and checks them with the same reach rules battles use.
    - **What does it cost?** (Economics) asks kW × days × price questions. The wrong answers are the real slips: a forgotten factor, or adding instead of multiplying.
    - **Be the computer** (Technology) shows a simplified copy of the robots' program and a helper's situation, and asks which line runs.
  - **Also:** the sidebar shows today's Daily Challenge and your streak, the **Commander career** tab is the live game's mission ladder, and the **Glossary** explains every game word. Progress stays in the browser and nothing needs an account.
- **Help where you are**: press <kbd>?</kbd> (Back on a pad) on any screen for a short card: what it is, three things to try, and its lesson. Settings › Screen tips shows a card the first time you open each screen; it's off by default, so the game can speak for itself. Words with a dotted underline (charge, alpha, ore, shield, power…) explain themselves on hover or tap, and every icon's meaning is in its title.
- **The top bar** gives you the six hubs, Academy progress, **Find**, chat, the vault, your moves and the bell. The pinned commander shows grid status and links to their profile. **More** opens help, settings and other tools. Turn on **Expert mode** in More, Settings or the command line for technical details. On upright phones, the hubs move to the bottom and the vault, bell and More stay at the top.
- **Start in** under Settings lets you choose Auto, Live bridge, Helion, Homeworld, Concourse or Title doors. Auto opens Helion for new guests and the live bridge for commanders or pinned players. Open `/galaxy` for the illustrated title and the six hubs. The **Field manual** covers their controls and vocabulary.
- **Expert mode, off by default**: the game reads plainly until you ask for more. With it off, these step back:
  - chain links and the block height in the top bar;
  - raw event names (`tm.event=Tx`, `EventAttack`), transaction hashes and block numbers;
  - data sources ("testnet LCD at block…", `structsd v0.24`, GRASS and the indexer);
  - the validator status and fee on reactor cards;
  - market penalties, slippage dials and proof-engine tuning;
  - field keys, HD indexes, crew and signer panels;
  - finer battle stats.

  Plain stand-ins fill the gaps:
  - mining reads "Step 2 of 3 is being solved. Due in 5h" rather than bits and heights;
  - battles count turns rather than block heights;
  - reactors are "working" or "stopped".

  Nothing is removed: one switch shows it all.
- **Start over** (Settings) clears the Academy for a new learner on a shared computer, and rank and XP stay. After finishing a lesson, **Next lesson** opens the next one. Homeworld opens on the colony. **Map** opens the tactical planet view. Drag to pan and use the wheel or pinch to zoom. **Deck** shows all slots and actions. The galaxy's first tip points at the six hubs, which glow until it's closed.
- **Larger text** (Settings) steps the small labels and fine print up a size. Tiles with room for only a word keep theirs.
- **Easier battles**: the first battle teaches its first shot in three short callouts (Weapon, Fire, Charge). The callouts dock above the controls; each waits until you've done it, with the turn clock held and the control it asks for pulsing. They name the buttons of your input: A on a pad, 1 on a keyboard, a tap on touch. A first battle starts Easy. Setup is one question, asked as ship counts (Small 5, Medium 9, Large 13, Random ?), plus Gauntlet and Daily tiles. Computer skill (★ to ★★★), autopilot and turn length fold behind a gear. The HUD is meters and icons: charge, the Command Ship's crown and health, the turn. Charge grows one a turn and any move empties it; the armed move's minimum is marked on the battery. Orders are face buttons (A fire, X guard, Y drift, with Y opening a layer picker). The results screen gives up to three stars, three numbers and one next step.
- **Clearer on every screen**: the Code Lab opens one group of moves at a time. Replays call each shot as a number ("-2", BLOCKED, DESTROYED), and a fight of several attacks shows as one row with ×N. Unit Guide stats are icon chips and pips. My Base's vitals are icon chips, and its advisor is one card with an A button. The offline message still says that Training battles and the Academy work.
- **Code you can read**: the Code Lab writes each move as a function call that updates as you type: `structAttack({ operatingStructId: "5-12", targetStructId: ?, weaponSystem: ? })`.
- **Robot rules as a program**: Robot Rules lists the standing orders as an if-then program that mirrors what the helpers do, top to bottom, first match wins (`if (job == "productive" and alpha > 2 + 0.1) return sendHome(alpha − 2)`). It rewrites itself as you change a setting. A Technology lesson, *Look under the hood*, completes the first time you switch on Expert mode.
- **Words only where they help**: tabs, panels and buttons are an icon and a word or two, and every number carries its icon. The sentence that used to explain each one lives in its hover title, the **?** card or Expert mode. The Power Grid, Galaxy, chat sign-in and Guild Hall read as pictures and numbers. Moves and puzzles show as icons with *Done ✓* or a countdown. The command line opens with ten popular places, and typing a game word ("charge", "alpha") shows what it means.
- **Enlisting** starts in the droid bay. Choose parts or roll a design, choose a callsign, select a guild and review your launch.
- **Safe by default**: enlisting asks for a game name rather than a real one, and the vault says plainly never to share the recovery phrase with anyone, including someone claiming to be from Structs. The Technology track has a lesson on it. Chat checks every message before sending. A run of 12 to 24 recovery-phrase words that passes the phrase's own checksum stops it with a warning, and Cancel is the default. Destructive confirms start on Cancel, so a stray Enter changes nothing. The chat box reminds everyone to be kind.

| | |
|---|---|
| ![The Academy: track tiles with progress pips, numbered lessons, rank and XP as a star and a number](docs/academy.jpg) | ![The Battle hub's menu over the galaxy: picture tiles, one word each](docs/hubs.jpg) |
| ![Robot Rules: icon switches and the if-then program the robot helpers run](docs/robots.jpg) | ![The Code Lab: a chain message as a form, and the same move as code](docs/forge.jpg) |

### For parents and teachers

The skills it teaches:
- **Strategy:** unit matchups, timing (charge), defence and risk.
- **Economics:** supply and demand, scarcity, prices per unit, exchange rates, and saving versus spending.
- **Technology:** how a blockchain orders moves, proof-of-work puzzles, messages as function calls, and if-then rules for robot helpers.

Safety:
- It plays on the practice network, so its tokens are not real money.
- Commanders use game names.
- Chat warns before anything that looks like a recovery phrase goes out.
- AI helpers suggest moves for the player to approve, and moving alpha always asks.
- *Start the Academy over* in Settings resets lessons for the next learner on a shared computer.

The field manual (More › Field manual › About) says the same in the game.

## Play

This section uses each feature's full name. In the game's hubs they appear in plain words:

| Feature here | Name in the game |
|---|---|
| Command Deck | Homeworld → Deck |
| The Forge | Code Lab |
| Ops | the Engine Room tabs (Moves, Proof Engine, Robot Helpers, Robot Rules, Rank & Missions, Health) |
| Intel | News & Rankings |
| Comms | Chat |
| Battle Simulator | Training Battles |
| Combat Theatre | Battle Replays |
| Codex | Unit Guide |
| The Grid | Power Grid |

- **Vault** (<kbd>V</kbd>): the hangar previews a droid, name and guild. Launching with an empty vault makes a fresh 24-word phrase and seals it with a device key, a non-extractable AES-256-GCM key in IndexedDB, so there's no passphrase and no word check. You're in the game at once while the guild's signer creates your player in the background; the signup resumes after a reload, then a planet is claimed. The vault shows the phrase any time (copy, or download as .txt) and can move it to a passphrase seal (PBKDF2-SHA256 600k → AES-256-GCM) that locks itself after a quiet spell. You can also import a phrase from the webapp or desktop. Accounts are HD keys on `m/44'/118'/0'/0/i`: index 0 is the commander, the rest are replicants. Send alpha, switch who you act as.
- **Homeworld** at `/command` reads each commander’s progress. Choose a machine or the fleet. Try `/command/practice` for a local flight on Helion. Jump to `/command/mine`, `/command/refine`, `/command/raid` or `/command/depot` at any time. The raid planner shows both fleets and the risk back home. Review the destination before sailing.
- **Command Deck** at `/command/<playerId>` shows your commander's vitals (charge battery, alpha, ore at risk, power, shield, rank), the planet and fleet slot boards with every struct, and what each can do right now. Click a struct to power it, stealth it, guard, move, burn alpha in a generator, scrap it, or fire (arm a weapon, click the enemy structs your fleet can reach). Click an empty slot to build (only the types that fit). Fleet orders: sail by planet id or commander name, return home, the **Raid planner** (scout the most promising targets and recheck both fleets before launch). An **Advisor** lists your next moves, most urgent first, each with its one-click fix. Other players’ decks are read-only.
- **Proof of work**: the engine finds every proof your empire owes (builds, raids, and the day's mining and refining steps), searches on Web Workers and on the GPU through WebGPU (~3.7 GH/s on an Apple GPU, every hit re-checked on the CPU), keeps the best score found so far, and submits it the first block the chain would take it. It never switches a rig on by itself: that is the player's move, or a standing order's.
- **Transaction queue** (<kbd>Q</kbd> for the dock, `/ops/queue` for all of it): every write goes through one queue. Up to four txs per account per block (a node takes five free txs per address), struct actions wait for their player's charge and for the previous action to land, sequences are tracked locally and re-read on mismatch, hashes are computed before broadcast so a reload or a timeout never double-sends, and landed moves are narrated from their chain events (kills, damage, ore mined, alpha refined, raids won).
- **Replicants** (`/ops/replicants`): more players from your own phrase, born into your guild, each with a role (productive, bait, raider) and standing orders: explore, power up, build the loadout, sweep alpha home, rally. Armada mass actions; doctrine and commander autopilot under **Orders**.
- **The Forge** (`/forge`): every one of the 110 messages the deployed chain (structsd v0.24.0) accepts, as a form generated from structsd's own proto, with its doc comments, smart pickers (your structs, players, addresses), a dry run against the chain, copy as `structsd` CLI, and one button to queue it.
- **First Shipment** at `/economy/depot` ties a convoy story to live construction, commissioning, depot quotes and trade receipts. In Helion, open **Fleet Depot → Sell → Prepare handover**. You can still use existing sale documents in the specialist tools. [Campaign notes and test paths](docs/CAMPAIGN.md) cover the local flight tests, closed markets and signing boundary.
- **Economy** (`/economy`): **Power** (supply against draw, headroom, a brownout what-if that walks the chain's own cascade order, substations, connections and every allocation verb), **Fuel** (all reactors with validator status, your infusions, infuse / defuse / migrate with capacity previews, defusions with countdowns and cancel), **Market** (energy offers by alpha per kW·day, rent with a quote and balance check, your agreements and providers, become a provider), **Banks** (every guild token's ratio, collateral and supply; convert, redeem and swap with slippage guards), **Transfers** (any account to any address, exact units).
- **Comms** (<kbd>C</kbd> for the dock, `/comms` full screen): Matrix chat on your guild's homeserver. Chat signs you in by itself, behind the scenes, as soon as your wallet is open: your wallet signs your guild's login, and your guild's API hands back the chat session. There's no chat password, window or redirect. An access token from another Matrix app still works too. `#sn-corp`, `#help` and `#infrastructure` are joined and pinned for every player, as in the desktop app. Pinned, direct, guild and galaxy channels; unread and mention badges; replies, edits, reactions (game glyphs), pins, search, the room directory, DMs to any commander, members with presence, slash commands, `@` completion. Chain ids in messages become links. Every planet and fleet has a channel (`Planet channel` on the deck and the planet map). Battles can be posted as challenges.
- **Intel** (`/intel`): the guild data layer. **Activity** is the GRASS event stream live (public, no wallet), with the previous visit's feed kept in IndexedDB; **Guilds** (dossiers: profile, power, bank, roster), **Raids**, **Leaderboards**, **Stats** (charts), **Ledger** — public views from the chain and GRASS, members' views from the Guild API once you sign in.
- **Guild Hall** (`/guild`): rosters and ranks, the membership desk (requests, invites, approve, deny, kick, rank), joining another guild, and **Permissions** down to the bit (who may play, hash, transfer for you).
- **⌘K command line**: screens, ids, names, and verbs — `build extractor`, `sail 2-7`, `home`, `explore`, `send 5 to Janet`, `replicate raider`, `rally 2-9`, `targets`, `visit janet` (or `deck janet`), `forge attack`, `academy`, `expert`, `lock`, or a game word like `charge` to see what it means.
- **Health** (`/ops/health`): every link measured — chain socket, LCD latency, GRASS, how many guilds let this site in, comms, vault, the queue's success rate and top errors, the proof engine.
- **Alerts** cover every player you command. Incoming fire, hostile arrivals, raids, theft and grid failures can trigger a brief warning. Configure each category and opt into desktop notifications for hidden tabs in **Settings → Alerts for your commanders**.

| | |
|---|---|
| ![My Base: vitals as icon chips, planet and fleet slot boards as tiles](docs/deck.jpg) | ![A battle mid-aim: the weapon on A, the enemy Command Ship in reach, the forecast beside the target](docs/battlefield.jpg) |
| ![Trade: reactors and their fuel as icon rows, stopped ones folded away](docs/economy.jpg) | ![News: every guild as icon tiles and numbers](docs/intel.jpg) |
| ![The Code Lab: a chain message as a form, and the same move as code](docs/forge.jpg) | ![Rank: rank pips, XP and the mission tiles](docs/record.jpg) |

## Guild Campaigns

Choose **Plan** on a planet in the Galaxy Map or start at `/war`. Give your operation an objective and insignia. Connect sightings, escort designs, fleet decisions and playable challenges across shifts. Open **Crew** to see who answered each report. Share a snapshot by link or review a post to your guild lobby, then preview and merge replies.

See [War Table controls and sharing](docs/WAR-TABLE.md) for the walkthrough and storage limits. Run `npm run test:war` for isolated mouse, keyboard, touch and Matrix checks.

## Guild Watch

Open **Team → Guild Watch** or type `watch` in the command palette. Compare pinned planets as a scout, test an escort against a threat and a power limit as a manufacturer, or log a hold and explain why as a fleet commander. The bridge suggests the next task from your own observations. A visitor leaving a full planet can put it back at the top of your list. Guests can play all three stations, nine drills and a new practice case every UTC day.

[Pass the patrol](docs/GUILD-WATCH.md#pass-the-patrol) to a friend after solving one station. Their practice link keeps the same case through midnight. **Past patrols** opens the previous seven cases for solo play. Each station earns a local practice stamp. Run `npm run test:watch:challenge` to play across three time zones in isolated profiles.

After a test flight, choose **Try a refit** to change one escort. Fly again with the same opponents and starting rolls, compare shot damage, return fire and survival, then go back to the yard with your original blueprint. **Copy fleets** lets another pilot try the layout with fresh rolls. Run `npm run test:watch:refit` to exercise the rematch.

To [challenge a saved blueprint](docs/GUILD-WATCH.md#challenge-a-saved-blueprint), pick another hull for the same planet and choose **Bring** before flying. The scout and commander can use your private flight notes in this tab to check whether a new observation changes the answer. Run `npm run test:watch:plan` for the full journey.

When a commander calls a hold, a scout can check the planet again and share both readings. Choose **Include earlier scan** to show how the situation changed. You can save reports locally, copy links or confirm a post to a joined guild lobby. Recheck conditions before acting on a shared observation. Watch XP and training stay in the browser.

Choose **Brief me** on the bridge to [catch up on a shift](docs/GUILD-WATCH.md#catch-up-on-a-shift). Each station gets a highlight when it has recent activity. Step through its reports or choose **Log** on a portrait to find the exact action. Run `npm run test:watch:brief` to try this on phone and desktop.

[Follow a lead](docs/GUILD-WATCH.md#follow-a-lead) from one pilot to another at the same planet, depot or transaction. Run `npm run test:watch:related` to follow two pilots through one combat recording. In a connected guild, **New handoffs** opens the queue for your station.

Open **Crew log** and pick a [crew highlight](docs/GUILD-WATCH.md#follow-a-crew-member). Trace a discovery, a ship sale or an attack to its source. Try a reported hull in the yard, then use browser Back to resume that member’s shift. Run `npm run test:watch:member` for this journey.

In **Manufacturer → Depot supply**, check one yard for the selected hull, compare offers over time or try a stocked alternative. [Request an escort](docs/GUILD-WATCH.md#request-an-escort) when the yard has an open bid. The next pilot can recheck the design and depot without receiving your target or inheriting a price. Run `npm run test:watch:supply` to try both sides in isolated profiles.

See [Guild Watch and its playtest guide](docs/GUILD-WATCH.md) for the details. Run `npm run test:watch` for the isolated Chrome journeys, `npm run test:watch:recovery` to refit after a defeat, `npm run test:watch:relay` to pass four handoffs between five fresh profiles, `npm run test:watch:replay` to try a damaged fleet, `npm run test:watch:ui` for notices and inbox controls and `npm run test:watch:perf` for repeated visits and idle behavior.

## Watch

It also does five things for anyone, keys or not:

- **Live Galaxy**: every planet ever discovered on the Structs testnet, streamed from the chain and drawn as a spiral galaxy. Commanders' home worlds are lit in their guild's colour, and fleets away on raids fly red arcs. Chain events (attacks, raids, builds, mining, refining, new worlds) flare on the map as blocks land. Red reticles mark **battle sites**, the worlds the newest 100 attacks were fought over; click one to watch the latest engagement there. The feed backfills the last few hundred blocks, then follows live. **▶ History** replays the galaxy's discovery world by world, from the core to today's frontier.
- **Planet map**: open any world, by player id, planet id, address or commander name. You get the game's own map layout in 3D: defender Command Ship, planetary slots, home fleet, divider, raider. Beside it is the owner's dossier: charge, power and online status, ore at risk, Alpha Matter, shield, defenses, and the mining and raid clocks, plus the owner's last real fight (one click replays it) and their combat record. A quiet activity log starts with the owner's latest fights from the archive, each a link into the theatre. When a real `EventAttack` touches the planet, its shot rows play back as missiles, blocks, evasions and counter-fire. **Fly the defence / Fly the raid** loads the real fleets into the simulator (hull types, battlegrounds, slots, guard assignments and hull damage). **Pin** a commander to keep their battery, grid status and ore-at-risk in the top bar.
- **Combat Theatre**: every attack ever fought on the testnet (3,000+ and counting), newest first. The LCD's tx search finds each `MsgStructAttack`, and its `EventAttack` carries the whole exchange: attacker, every shot row, blocks, evasions, defender counters, and health before and after. Each replay starts from the **whole battlefield** as it stood the block before the first shot: the planet's own defences, its owner's fleet if it was home, and the raiding fleet with every hull, its Command Ship, standing guard assignments, stealth and damage. The client reads all of this from the chain at that height. The volleys then play over it shot by shot, with narration beside it. Fights older than the node's retained state (before about block 795,000) fall back to the structs the attack names, and the board caption says so. Stepping to another attack on the same planet keeps the board on screen. Only what changed moves: structs that are gone leave, survivors update their health and stealth and slide to new slots, and newcomers appear. Replay restores the field in place. **Whole engagement** gathers the neighbouring attacks between the same two commanders onto one board, plays them in order and ends with a summary (attacks, damage and losses per commander), and **Refight** loads those fleets, as they stood before the first shot, into the simulator (you fly the teal side) to see whether you would have done better. **Autoplay** walks back through the archive, and new attacks join the top as their blocks land. Any attack in the live feed has a **▶ watch** button, and `/combat/<txhash>` links to one directly (`/combat/<txhash>/e` opens its whole engagement). A commander's **combat record** (`/combat/by/<playerId>`, linked from their planet dossier and from the archive's *Most active* line) narrows the archive to the attacks they signed.
- **The Grid**: the live energy economy including reactors, substations, every allocation and infusion, and the players connected to each substation. Substations are machined platforms ringing a central hub, with their connected players as discs of light. Reactors hang above as miniature stars in guild colours. Allocations are glass conduits with energy running along them (amber for allocations, cyan for provider agreements), and infusions are violet streams of fuel. Hover a beam (or tap it on a phone) to read its source, destination and power. Click a substation for capacity, load, connections, per-connection share and what feeds it, or a reactor for fuel, commission and its infusers. The energy market (providers and their rates) and each guild's reactors and staked fuel are listed beside it. It stays live: every `EventGrid` record for a reactor, substation or allocation updates the numbers and flares that node or beam.
- **Battle Simulator**: a playable fleet-vs-computer battle. Compare Line, Strike and Escort against one opponent. The formation picker counts ships in range of their Command Ship and guards defending yours. Shuffle changes the hulls, and Custom brings back your own formation. Local records track your fastest win per enemy size and CPU skill. You can also play random fleets or real fleets loaded from the chain. **Gauntlet** runs five escalating engagements: hulls you lose stay lost, damage carries over, and each win earns a reinforcement. The **Daily engagement** (`/sim/daily`) is one scenario per UTC day with a codename and a twist (outnumbered, battered, no escorts, high orbit, fortress). Every commander gets the same fleets, the same dice and the same 2 s pace, so the same orders produce the same battle, and a result can be shared with its replay. **Spectate** lets the computer fly both sides. Every battle can be watched again or shared as an exact **replay** link. The computer's queued orders show up as lock-on lines, since a real mempool is public. Combat is a TypeScript port of structsd's combat rules, executed block by block. It uses the same charge rate limit, evasion rolls, guard blocks, counter-attacks, stealth, Alpha Drift and multi-shot volleys as the chain.

| | |
|---|---|
| ![Join, Battle, Learn and Watch on the illustrated menu](docs/galaxy.jpg) | ![A planet map with its owner's dossier as icons and numbers](docs/planet.jpg) |
| ![Battle Replays: real attacks as one row per fight, each shot called as a number](docs/combat.jpg) | ![The power grid: reactors as stars, substations and their players, icon tiles for the totals](docs/grid.jpg) |
| ![A first training battle: the meters on top, face-button verbs at the bottom, the first tutorial callout](docs/battle.jpg) | ![The Unit Guide: a portrait grid, a unit on its pedestal, stats as icon chips](docs/codex.jpg) |

The **Codex** covers all 22 struct types. Choose **Inspect** to orbit a [3D model](docs/3D.md), zoom in on the moving parts and compare designs. The **field record** uses the newest 100 attacks to show attacks made, kills, shots taken and losses. Open a replay to watch a unit fight. The **matchup matrix** gives expected damage per attack for every fleet pairing after accuracy, evasion and armour.

First battles get a short field-manual coach (weapons, charge, guards), and **?** explains whichever screen you're on (the full manual is in **More**).

The game also includes a generative ambient score that intensifies in battle, a settings panel (volume, music, bloom, resolution, reduce motion), a notification feed, a local service record (battles, wins, kills, flagships, daily streak), phone layouts with pinch-zoom, and screens that load as separate chunks.

## What's live, what's simulated

| Live chain data | Local simulation |
|---|---|
| The galaxy's worlds, commanders, guilds, raids in progress and activity feed | Every battle in the Battle Simulator, Gauntlet and Spectate |
| Planet maps: structs, health, status, guards, raiders, ore, shield, proof-of-work clocks | Fights loaded from a real planet ("Fly the defence/raid"): the fleets are real, the fight is local |
| Real `EventAttack` replays on planet maps and in the Combat Theatre; pinned-commander vitals and raid alerts | Forecasts in the targeting tooltip (forks of the local chain) |
| The energy grid, reactors, substations, allocations, providers, infusions and connections | Helion’s fictional crew, production clock, receipts, battles, outcomes and flight log |

Galaxy coordinates are not on chain. They come from discovery order (see below). Writes are signed in the browser with your vault's keys (see *Signing*).

## Run it

```bash
pnpm install
pnpm dev        # http://localhost:5173
pnpm build      # static site in dist/: any static host, at a domain's root or under a path (see GitHub Pages)
pnpm test       # combat rules, battle codes, PoW decay, AI battles, full sessions, replays, dailies, feed narration, combat-archive parsing
pnpm test:parity  # lockstep parity with structs-universe's simulator-chain.js / simulator-ai.js (needs ../structs-universe)
pnpm studio --only=build,helion  # six Helion roles with local fixtures and captured orders
pnpm smoke        # 15 routes in headless Chrome with live testnet, outage and recovery checks
```

CI uses Node 24 and pnpm 9.15.9. Studio and smoke checks use Chrome. Guests can watch or play the local campaign. Live orders need a vault created in the client.

**The page talks to every service itself**: the chain, GRASS, Matrix, and each guild. There is no server-side helper, so any static host works.

**Chat sign-in.** The page posts the same wallet-signed login as `/api/auth/login` to the guild's `POST /api/auth/matrix`, which returns the Matrix session (access and refresh tokens, plus where to refresh and revoke them). The guild runs the Matrix auth chain on its side, the chain the desktop app runs with its own cookie jar, so the page needs no cookie, window or helper server. It works the same on localhost.

Guilds are reached straight from the browser: the page reads each guild's `guild.json` and calls its Guild API, without cookies. That works for any guild that answers with CORS; the live guilds send `Access-Control-Allow-Origin: *`, so their public routes (the clock, guild info, player lookups, and signup, which is how enlisting works) answer any site. Members-only routes (rosters, ledgers, boards) don't: the guild's sign-in opens a session cookie, and a site allowed with `*` can't use one. Those views say so plainly and sign nothing. They would need the guild to allow the site with credentials and a `SameSite=None; Secure` cookie, or to issue a token. The page is strict about what a guild.json may name: https to named public hosts only (no IP literals, local or wildcard-DNS names), the same guild id as the chain, guild.json capped at 64 KB, and no redirects, since a page can't check where they lead. For a guild that doesn't allow your site, the guild-only views say so plainly, enlisting only offers guilds whose API answers, and Ops › Health counts how many guilds let the site in. A refused guild.json is asked again after an hour; being offline doesn't count as a refusal. Chat signs in with an access token from another Matrix app: wallet sign-in walks the guild's login pages, which only run on the guild's own website.

### In a container

```bash
docker build -t structs-xyz .
docker run --rm -p 8080:8080 structs-xyz     # http://localhost:8080
```

`server/serve.mjs` serves the built client (static files only, no dependencies): hashed assets cached for a year, the shell and service worker always revalidated, brotli/gzip, no framing. `pnpm start` runs the same server outside Docker. It runs as the unprivileged `node` user, stops cleanly on `docker stop`, and has a health check on `/healthz`.

- Client endpoints are baked in at build time: `--build-arg VITE_LCD_URL=…` (likewise `VITE_RPC_URL`, `VITE_RPC_WS_URL`, `VITE_GRASS_URL`, `VITE_DEFAULT_GUILD`). Unset means the public testnet.
- `-e PORT=…` changes the port. It keeps no state, so run as many replicas as you like.
- Serve it over HTTPS in production (a reverse proxy or your platform's TLS): the vault's WebCrypto, the service worker and WebGPU need a secure context.

`pnpm smoke` builds the site into a private directory and serves it. It opens [15 routes](scripts/smoke.mjs) in headless Chrome (SwiftShader) at 1440×900 and at a 390×844 phone size. It repeats the desktop checks with the testnet unresolvable, then checks the galaxy recovers when the testnet returns mid-visit. The separate [Helion checks](docs/STUDIO.md#campaign-checks) exercise the campaign and live bridge.

Smoke checks fail on uncaught exceptions, `console.error`, resource errors from the site, screens that fail to mount, right-edge overflow or a blank 3D view. Live views must show chain data when connected and explain outages when disconnected.

Its browsers block each guild's own `guild.json` (looked up once per run), so 46 fresh browsers don't hammer third-party hosts, and a guild refusing the site's origin doesn't count as the site's error. Every DevTools command has a deadline, a renderer crash fails its check, and each check waits for Chrome to exit. The 46 checks take several minutes; `SMOKE_SHOTS=dir` keeps a screenshot of each, and `SMOKE_QUICK=1` runs only the desktop online check of each route. With `VITE_SITE_URL=https://example.github.io/structs-xyz` it builds and serves the site under `/structs-xyz/`, where any file the page asks for outside that path 404s and fails the check. Online checks need the public testnet to be up. Under `CI`, a missing Chrome counts as a failure.

### On GitHub Pages

`.github/workflows/pages.yml` builds and publishes the site on every push to `main` (or from the Actions tab). One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**. For a custom domain, set it there too; no CNAME file is needed.

The workflow asks Pages for the site's address: the custom domain, or `https://<owner>.github.io/<repo>`. The build takes it as `VITE_SITE_URL`. Canonical links, Open Graph tags and the sitemap use the whole address, and its path becomes the base the site lives under, `/` or `/<repo>/` (`vite.config.ts`; `VITE_BASE` overrides it). In the code, routes stay `/codex/5`. `src/core/base.ts` puts the base on the URL bar, on root-relative links and images (in `h()`), and on sounds, art and the service worker. `scripts/prerender.ts` does the same for the pre-rendered pages and refuses a build made for a different base.

Pages has no rewrites, so the build also writes `404.html`: the app shell, marked `noindex`. A route with no page of its own, such as `/planet/2-7`, opens through it and the app routes itself, though the response status is 404. Screens and Codex entries have real pages (`codex.html` and `codex/index.html` both, since `/codex` is also a folder). Pages can't send headers, so the anti-framing rule that `server/serve.mjs` and Vite send as `frame-ancestors` is also enforced by the page itself: framed by another site, it hides and tries to take the whole window. Repository variables (Settings → Secrets and variables → Actions → Variables) override the address and endpoints: `VITE_SITE_URL`, `VITE_LCD_URL`, `VITE_RPC_URL`, `VITE_RPC_WS_URL`, `VITE_GRASS_URL`, `VITE_DEFAULT_GUILD`.

[CI](.github/workflows/ci.yml) runs on every pull request and push to `main`. After typechecking, testing and building at the root and under a project path, it runs three jobs in parallel.

- Studio checks the battle simulator, bundle sizes, screen layouts and controller play.
- Helion runs six player perspectives on local fixtures and captures the four combat layers.
- Smoke runs against the live testnet, then repeats the online desktop checks under the project path.

The [Pages deploy](docs/CI-AND-DEPLOY.md) runs its own typecheck, tests and build independently.

### A private devnet

For automated playthroughs, follow the [independent private world setup](scripts/devnet/README.md#independent-private-worlds). `npm run test:devnet:studio -- --list` lists the cases. With `STRUCTSD` set to the absolute path of a local v0.24.0 binary, `npm run test:devnet:studio -- --only=fronts,relief` checks a return to an enemy planet and a recall to defend home. Each case starts its own temporary chain.

For manual play, follow the [shared local chain setup](scripts/devnet/README.md#2-shared-local-chain). Use a disposable home because `pnpm devnet all` resets it. Then run `pnpm devnet:vite` and open [the local game](http://127.0.0.1:5186). Use `127.0.0.1` so the browser sends the mock guild’s same-site sign-in cookie.

| Variable | Default |
|---|---|
| `VITE_LCD_URL` | `https://public.testnet.structs.network` |
| `VITE_RPC_WS_URL` | `wss://public.testnet.structs.network:26657/websocket` |
| `VITE_GRASS_URL` | the guild's GRASS stream (`off` disables it) |
| `VITE_DEFAULT_GUILD` | `0-5` |
| `VITE_SITE_URL` | `https://structs.xyz` (its path, if any, is the base path; on Pages the workflow sets it) |

Point these at a local `structsd` (`http://localhost:1317`, `ws://localhost:26657/websocket`) to watch a devnet.

## Data channels

Structs clients talk over [three channels](https://structs.ai/develop/client/): REST for bulk reads, a live stream for deltas, and RPC for writes. A static browser client reaches all of them directly:

| Channel | Used for | Notes |
|---|---|---|
| **LCD (Cosmos REST)** | Roster (`/structs/player`, `/fleet`, `/guild`, one request each), every planet (paged, ~1.9 MB gzipped for ~50k worlds), single entities with `gridAttributes` / `planetAttributes` / `structAttributes`, recent history via `cosmos/tx/v1beta1/txs?query=tx.height>…`, the combat archive via `query=message.action='/structs.structs.MsgStructAttack'` (paged with `limit`/`page`) and `txs/<hash>`, and the energy grid (`/structs/reactor`, `/substation`, `/allocation`, `/provider`, `/infusion`, then each entity for its `gridAttributes`) | Sends `Access-Control-Allow-Origin: *` |
| **Tendermint RPC (HTTP)** | `abci_query` with `height=` for `structs.structs.Query/Planet`, `/Fleet` and `/Struct` at a past block, to rebuild a battlefield as it stood before a fight. Requests and replies are protobuf, encoded and decoded in the client by field number from structsd's `.proto` files | The LCD can also answer for a past height, but only through an `x-cosmos-block-height` header whose CORS preflight the public node refuses. The RPC takes the height as a plain parameter and sends `Access-Control-Allow-Origin: *`. The node keeps state from about block 795,000 |
| **Tendermint WebSocket** | `tm.event='NewBlock'` is the client's clock; `tm.event='Tx'` carries structsd's typed `structs.structs.Event*` payloads (attacks with full shot rows, raids, builds, hash completions, ore theft, …) | No replay, so the link state is shown in the top bar and the roster is re-read on reconnect |
| **LCD (writes)** | `POST /cosmos/tx/v1beta1/txs` (broadcast, sync), `POST …/simulate` (gas, dry runs), `/cosmos/auth/v1beta1/accounts/<addr>` (account number, sequence), `GET …/txs/<hash>` (confirmation and the tx's events) | CORS-open for JSON POSTs |
| **Guild API** (each guild's, from its `guild.json`) | rosters, ledgers, boards, membership, sign-in (`LOGIN_GUILD…` signed in the page), signup | Called straight from the page, without cookies. The live guilds send `Access-Control-Allow-Origin: *` (checked 2026-10-10): public routes and signup answer; members-only routes need a session cookie that a wildcard-CORS site can't use |
| **GRASS (NATS over WebSocket)** | the guild's event stream: `structs.>` and `consensus` | Any origin; no auth |
| **Matrix** | guild comms (the homeserver from `guild.json`) | CORS-open; signed in with the wallet through the guild's `/api/auth/matrix`, or an access token |

**When the testnet is down**, every live view says so instead of waiting forever. The title and map show connection status. A failed planet survey retries every 15 seconds. A planet shows *No signal* with a Try again button, and the combat archive and the grid say they couldn't be read and offer Retry or Refresh. LCD reads give up after 20–30 s. The battle simulator, the daily operation and the codex need no network and keep working.

Numbers arrive as strings (uint64). They're normalized once at the boundary: energy is in milliwatts via `BigInt`, and only small bounded fields (slots, health, status flags) become JS numbers.

## Security

- The recovery phrase never leaves the tab. At rest it is AES-256-GCM ciphertext: under the device key by default (anyone with this browser profile can open it, so the phrase is the real backup), or under a passphrase (PBKDF2-SHA256, 600k rounds) once you protect it. A passphrase vault holds the phrase in memory only while unlocked, and its auto-lock counts only your own activity, so automation can't keep an unattended vault open.
- Off-chain signatures (guild login, signup, room creation) are the guild stack's own formats, made in the page and sent straight to the guild.
- A guild.json can only point the page at https services on named public hosts, for the guild the chain names; redirects are refused. There is no proxy of any kind.
- Untrusted data (chain, guild.json, GRASS, Matrix) is rendered as text; links are http(s) only.
- Four review rounds by independent agents (signing and queue, UI, data layer, comms) found and fixed ~45 real bugs, including a double-send window on ambiguous broadcasts.

## Signing

Transactions are built by hand: a small protobuf writer (`src/wallet/proto.ts`), every structs Msg encoded from a schema generated out of structsd's own `tx.proto` at the deployed tag (`node scripts/gen-msgs.mjs v0.24.0` → `src/wallet/schema.gen.ts`), `SIGN_MODE_DIRECT` sign docs, secp256k1 from @noble/curves, keys from @scure/bip32/bip39. `pnpm test` proves it byte for byte: for 19 message types, re-encoding a real testnet transaction's JSON reproduces the exact bytes the chain accepted, and the SignDoc built from them verifies against the signer's real signature. Fees are `0ualpha` (the chain requires it); gas is simulated ×1.6 except for proofs, which skip the dry run because simulation runs a block behind the height that judges them. Struct cards on the planet map show live orders for your own structs, and the `structsd` CLI equivalents for everyone else's.

`pnpm test:wire` (with a sibling `structs-webapp` checkout) also encodes the v0.22–v0.24 messages with the reference webapp's generated codecs and checks the bytes match ours.

### Structs v0.24 (daily steps, new proofs)

The testnet runs structsd v0.24.0 (`structstestnet-111`, active from block 4,796,000), and the client follows its [migration guide](https://structs.ai/develop/client/migration.html). What changed since v0.22:

- **Proofs.** The chain hands out a 32-byte challenge. A proof is `sha256(challenge ‖ nonce as 8 bytes, big-endian)`; its score is the first 8 bytes as a number, and lower is better. It passes at or under `floor((2^64 − 1) / work)`. It stays good as long as its challenge does, so an answer can be found early and sent when the puzzle opens. `src/pow/work.ts` holds the rules; `scripts/work.test.ts` checks them against the chain's own vectors and real proofs from the testnet.
- **Mining and refining are daily steps.** An extractor lifts one ore in three steps, a refinery makes one alpha in six, one step per UTC day at a fixed work of 600M. Each day the rig is switched on (charge and power), its step is solved and sent, and it goes dark. At midnight UTC every rig goes dark, which no event announces, so the client applies it by block time. A missed day loses the run. Reads: `/structs/production/struct/{id}` and `/structs/production/window`. `src/game/steps.ts` puts it in words.
- **Builds and raids are timed.** They ask for fewer bits as they age, and open at 31. The chain gives the start and range at `/structs/work/build/{structId}` and `/structs/work/raid/{fleetId}`; a higher shield makes a raid's range longer.
- **Power.** A substation passes on nine tenths of what flows in. Its owner can cap each player's share (`MsgSubstationUpdateConnectionCapacityMaximum`).
- **Energy market.** A provider's rate buys `rateCapacity` milliwatts, in whole multiples only. A shrunk agreement refunds what is left less the cancellation penalty. A provider can be closing, with rentals still to settle.
- **Blocks** land about every 1.6 s, so waits are worked out from the measured block time.
- **Fleet Depots** carry finished ships and pay guild tokens for eligible hulls. From **Homeworld → Shipyard**, choose **Build ship** to construct your own escort, **Buy ship** to check guild stock or **Sell to guild** to check bids. Building and selling are separate orders. See [First Shipment](docs/CAMPAIGN.md#first-shipment) for the sale proof and order review.

### Structs v0.22 (vaults)

Still in force:

- **Vaults hold the money.** Every player (`1-N`) and guild (`0-N`) has a vault, a chain-controlled account nobody signs with (`/structs/vault/{ownerId}`). The chain spends a player's funds from it: sends, reactor infusions, generator fuel, guild bank trades and agreement collateral. Refined alpha and provider earnings land in it. `playerInventory.rocks` is its spendable alpha. `src/chain/vault.ts` reads it, plus any coins still on the player's signing keys ("retained").
- **Sends.** To a player or guild it is `MsgVaultSend` (vault to vault). To a literal `structs1…` address it is `MsgPlayerSend` from the vault to exactly that address. When the vault is short, the same transaction first moves only the shortfall from a retained key into the vault (`MsgPlayerSend`, key → vault), then spends. Nothing is collected in the background, and the group is simulated as one before it is signed.
- **Reactors.** An infusion names the vault (`ownerId`, no delegator address). Defuse and migrate take from the vault's position first, then retained positions in address order, as legs of one transaction. A defusion is cancelled at the address it returns to. The infuse form reads `/structs/reactor/{id}/stake-share` and refuses more than the reactor's stake cap admits.
- **Keys.** Linking a key signs `CHAIN<chain>|REGISTERADDRESSPLAYER<player>ADDRESS<addr>NONCE<n>`, with the nonce from `/structs/address/{addr}` (`proofNonce`), so an old proof can't be replayed after a revoke.
- **Rank sales.** The Guild Hall prices `MsgGuildRankPurchase` and `MsgGuildMembershipJoinByRankPurchase` with the chain's exact integer curve. A stale quote fails without paying. The owner sets the prices with `MsgGuildUpdateRankPurchase`.
- **No replays.** Every transaction carries `timeout_height` = tip + 60. Its bytes, chain, account number and expiry are saved before broadcast. A transaction that isn't found counts as dropped only when its account, read over RPC `abci_query` at the first height after the expiry (a node can't answer that from older state), still has that sequence slot unused. A used slot, or a record with no expiry, is shown as an unknown outcome and is never re-sent. Queued moves prepared for v0.21 are refused rather than signed, however they arrive. Unreadable saved queue records are set aside under `structs.txq.quarantine.v1`; if they can't be, signing pauses. A move isn't broadcast until its record has been saved.
- **Combat.** A shot stopped by planetary defenses counts as a miss (`evadedByPlanetaryDefenses`; v0.22 leaves `evaded` false for those).
- **Guild API.** Logout is `POST`. A response whose `meta.chain_id` names another chain is refused, and cached rows are kept per protocol.

## How the 3D works

- **Struct hulls.** All 22 structs are low-poly models drawn in code (`src/gfx/hull`), in the Dreamcast-era style of the Concourse droids. Each has a recipe of lofted hulls, lathed domes, fins and lamps on the droids' faceted kit. Hulls are cream-white over slate, with a faction band, cyan light strips, orange weapons and violet for Alpha Matter. Each battleground has a family trait: space ships carry ring engines, aircraft have big wings, land units hover, walk or roll, ships ride a glowing waterline, and buildings stand on hex plinths. A faction is just an atlas swap, so every faction shares one geometry, and one draw call, per struct. The boards tip each hull into the three-quarter view and size it to the struct's old footprint. Every UI thumbnail is rendered from the same model.
- **Hull material.** On the boards a hull gets a rim light from behind in the faction colour, light bounced up from the tier below (blue off the sea, ochre off the land), a sheen from a stand-in sky, flickering lamps and a white-hot hit flash. Shader states cover stealth (a shimmering outline) and construction (a hologram scan). Shatter breaks a hull into a cube for every pixel of its old footprint, each in the hull's own colours.
- **Pixel shatter.** When a struct dies, its own pixels become instanced debris cubes in the sprite's colours. A fifth of them start glowing hot and cool to bare metal, and hard landings throw sparks.
- **Space.** Each screen's nebula is painted once into an HDR-encoded cube map by a heavy shader: domain-warped emission clouds (hydrogen crimson, ionised-oxygen teal), ridged filaments, dark dust lanes, a Milky-Way band of unresolved stars and faint distant galaxies. After that bake, drawing the sky costs one texture tap per pixel. On top sits a magnitude-graded starfield with colour temperatures and diffraction spikes on the brightest stars.
- **Planets.** One renderer (`gfx/planet.ts`) draws every world: the battle limb, the galaxy's selected world, the command globe and the panel backdrops. Terrain is domain-warped continents, ridged ranges, shelves and ice caps; the data layer holds the ocean mask, city lights and cloud cover. Both are baked into cube maps once per world. Each frame the world gets relief lighting, a sun glint on the seas, cloud shadows, city lights on the night side, a separate cloud shell, and a single-scattering atmosphere that burns orange along the terminator. A spent world is basalt split by glowing fissures.
- **The battle diorama** is the map's ambit stack as a vertical slice of a world, above that planet's limb:
  - **Space:** a holographic deck with drifting asteroids.
  - **Air:** layered cloud banks lit from above.
  - **Land:** a strip of land backed by terraced buttes, with rock strata in the cutaway front.
  - **Water:** an ocean with swell, the nebula reflected in it, a sun glint and foam, over a cutaway water column with light shafts and caustics.

  The two fleets are split by a shimmering energy barrier. Choreography is driven by the chain's shot rows: guided weapons fly curving missiles (torpedoes under water), unguided ones fire shells (artillery lobs), and multi-shot weapons fire tracers. Guards lunge into the line of fire to block, jammed missiles spiral off, maneuvering hulls sidestep, and counters fire back before the volley lands, in the chain's resolution order.
- **The galaxy.** Structs has no on-chain coordinates, so the map encodes the one spatial fact it does have: discovery order. Planet `2-1` is at the core, and each exploration pushes the frontier outward along four arms. A planet's position depends only on its index, so nothing moves as the galaxy grows, and today's commanders visibly live on the rim. The disk is a 2048² map baked on the GPU along the same four arms: old-star light with a short bar, young blue arms, pink star-forming knots and dust. It's drawn as stacked glowing sheets around a dust sheet that reddens what lies behind it, with a golden bulge, about 75,000 field stars and globular clusters. Worlds resolve into lit spheres as you dive in, and the selected one materialises as a full planet.
- **Staging a real attack.** The board is read from the chain one block before the first shot. That read covers the planet (its four ambit lists), the owner's fleet if it was at home, the fleet at the head of the raid queue, and every fleet the fight names. Then each struct is read with its attributes (type, battleground, slot, health, status bits for stealth, offline or under construction) and its defenders, which become guard tethers. Only the commanders in the fight are staged, so other fleets queued at the same planet stay off the board. Structs the fight names but the snapshot lacks (built mid-fight) are added from the `EventAttack`. The snapshot's health wins unless the first attack reports less: the deployed chain overstates an overkilled target's health-before, and counter-firers carry none. Each type's max health is read at that height too, because rules change (planetary structs had 3 before v0.18). Refight fields only hulls that were built and online. The theatre packs each side toward the divider and feeds the untouched shot rows to the same choreography the simulator uses. A board is a few dozen reads, eight at a time, cached per block, so replays are instant. Attacks that share a block replay in that block's own transaction order. Tx search can't be trusted for this, since a descending search reverses transactions inside a block, so the client hashes the block's transactions to recover their order.
- **The grid** is a node-link view in 3D over a holographic hex floor. Substations ring a hub (a substation serving over 40% of connections takes the centre), and each one's connected players form a golden-angle disc sized by √count.
  - **Substations** are machined hex platforms with a spinning crystal and status lights.
  - **Reactors** orbit above as miniature stars: a boiling surface, a corona, plasma loops and flares. A reactor with zero capacity is a cinder.
  - **Allocations** are glass conduits whose light packets move at a speed tied to their power. Infusions are spiralling fuel streams.
  - **Labels** are placed greedily (selected, then nearest) so none overlap.
- **Board zoom.** On the battle, planet and combat boards, the wheel or a pinch scales the fitted camera distance and pans by `c' = p − (p − c)·(d'/d)`, so the point under the cursor stays put. Scale and pan are smoothed together, while sway and framing are smoothed separately underneath.
- **Effects.** One sprite atlas is baked in small slices so no frame stalls: smoke and fire puffs with lighting normals, sparks, star-burst flares and anamorphic streaks.
  - **Particles** are camera-facing quads. Sparks stretch along their motion, fire cools along a blackbody ramp and smoke is lit.
  - **Explosions** run in stages: a white flash, a fireball cooling to soot, sparks and embers, a shock ring, then smoke rising from orange to grey.
  - **Missiles** trail exhaust and corkscrewing smoke, and torpedoes leave bubble wakes.
  - **Shields** are hex-cell domes that ripple out from the hit point.
- **Rendering.** Only the scene geometry uses multisample antialiasing. The engine adds light streaks and bloom in place, then applies ACES tone mapping, cool shadows and warm highlights. A gradual bloom threshold keeps white hull panels distinct from their lights. On desktop, the modern grade adds a light unsharp mask, chromatic aberration and grain. Auto on touchscreens uses a simpler final pass and smaller glow buffers. Reduce motion skips the dissolve, hit flashes and camera shake.
- **Frame rate.** The modern picture steps down in resolution after sustained slow frames and recovers gradually when the frame rate improves. The engine skips drawing in hidden tabs and beneath the fully covered title. It keeps up to four sky cubes. Phones and tablets bake sky and planet textures at half size. Software renderers such as SwiftShader and llvmpipe use simple gradients and planet colours, draw at most 480,000 pixels and skip multisampling, bloom and streaks.
- **Battle codes and replays.** A layout is serialised into `/sim/<code>`, so a fight (including one loaded from a real raid) can be shared as a link from the debrief. The chain port is deterministic, so a battle's layout, seed and executed transactions reproduce it exactly. **Watch replay** re-runs it at ×1/×2/×4 through the same animation pipeline, and **Copy replay link** shares it as `/sim/R<code>` (about 2 KB for a typical fight). Anyone can watch the same battle, block for block. Shared codes are untrusted input: every unit, struct id, weapon, battleground and hull value is checked before anything is staged, and anything malformed rejects the link.

## The combat port

`src/sim/chain.ts` is a TypeScript port of `structs-universe/frontend/simulator-chain.js`, which transcribes structsd's keeper (`x/structs`): `MsgStructAttack` (evasion → defender counters → block → volley → target counter → recoil), defense set/clear, Command Ship moves, stealth, and activate/deactivate. It also covers per-player charge, the 5-block destroyed-struct sweep, and fleet defeat when a Command Ship falls away from home. A failed message reverts like a Cosmos tx. The computer player (`src/sim/ai.ts`) judges each candidate attack by playing it forward on forks of the chain. The targeting tooltip does the same thing, using 40 forks per target, to forecast hit, damage, kill and counter-fire odds.

Not modelled, because the fight is between two fleets away from home: planetary structs, the planetary defense cannon, and jamming-satellite interception.

`pnpm test:parity` runs the port and the original JavaScript side by side over seeded AI battles with random noise orders (stealth, (de)activation, defense clears, invalid moves). It compares every block's events, every struct, player, fleet and defender record, and every AI decision. The current result is 0 mismatches over ~3,400 blocks.

## Controls

| | |
|---|---|
| [Live bridge](docs/HELION-FIELD.md) | Select a glowing **+** to preview a build or a hull to see its orders. Choose **Defend** and an ally or **Attack** and a target. Tap empty space or press <kbd>Esc</kbd> to step back. The named action button issues the order directly. Helion warns before you abandon progress. |
| Helion | Select a ship or machine to inspect it. Drag to look around, scroll to zoom, <kbd>R</kbd> to recenter, <kbd>H</kbd> to hide controls, <kbd>1</kbd>–<kbd>4</kbd> for orders, <kbd>C</kbd> for crew, <kbd>L</kbd> for the flight log and <kbd>Esc</kbd> to go back. Search opens destinations only. |
| Galaxy | drag to orbit, wheel to zoom, click a lit world for its card, click a feed row to fly there, <kbd>H</kbd> replays history, <kbd>Esc</kbd> deselects |
| Battle | click a hull to select it (or <kbd>Tab</kbd>), <kbd>1</kbd>/<kbd>2</kbd> to arm a weapon then click a red-ringed target (on a touch screen the first tap shows the forecast and a second tap fires), <kbd>G</kbd> to guard, <kbd>D</kbd> to drift the Command Ship, <kbd>S</kbd> for stealth, <kbd>Space</kbd> to pause, <kbd>Esc</kbd> to cancel |
| Battle, planet & combat boards | wheel (or pinch) zooms toward the cursor, double-click or <kbd>Z</kbd> frames the whole board again |
| Setup | click your hull or an empty frame to swap or add structs, select a hull then <kbd>G</kbd> and click an ally to assign a guard, <kbd>Enter</kbd> to engage |
| Codex | Drag to turn. In **Inspect**, use two fingers or the wheel to zoom, arrows to rotate and Escape to go back. Tap a Matrix cell for its breakdown. |
| Combat | <kbd>↑</kbd>/<kbd>↓</kbd> newer / older attack, <kbd>R</kbd> replay, <kbd>E</kbd> whole engagement, wheel to zoom, hover or tap a struct for its owner, slot and health |
| Grid | drag to orbit, wheel to zoom, hover or tap a beam for its flow, click a substation or reactor, <kbd>Esc</kbd> to deselect |
| Anywhere | **Find** (or <kbd>/</kbd>, <kbd>⌘K</kbd>): `1-1000`, `42`, `2-48686`, `structs1…`, a name, a screen or a verb; <kbd>?</kbd> for help on this screen; <kbd>P</kbd> to capture the 3D view as a PNG; <kbd>M</kbd> to mute |

Orders follow the reference client's charge gating. If your battery can't cover an order yet, it's held and sent on the first block where it can. Only one order goes out per block. A new order replaces the queued one, and **Cancel** withdraws it.

## Layout

```
src/
  main.ts              boot, screen routing (including /helion and /live), top bar and offline worker registration
  wallet/              keys, vault (sealed phrase), protobuf writer, Msg encoder + generated schema, tx build/sign/broadcast, the queue
  pow/                 the proof rules (work), one-block SHA-256 hasher, Web Worker, WebGPU engine, the proof engine (discovery, scheduling, submission)
  game/                empire, bridge orders, returning pilot reports, raid watch, power, replicants, advisor, alerts, targets, onboarding, service record and Academy progress
  ui/                  vault, ops dock, ⌘K palette, target board, channel opener, hubs (top-bar menus), guide (screen cards, glossary words), welcome, manual, icons; comms/ (panel, timeline, composer, channels, dock); intel/; economy/
  chat/                Matrix client (session, sync, rooms, sends), message model and formatting, guild helpers
  grass/               NATS-over-WebSocket client, the GRASS stream, event narration
  guild/               the Guild API client (auto sign-in), guild directory, direct transport
  cache/               IndexedDB cache (TTL, LRU, stale-while-revalidate, roster snapshots)
  core/                engine (renderer, bloom, grade, shake, capture), DOM kit, in-place URL updates (nav), audio (synth + generative score + stingers), settings, utils
  chain/               lcd.ts (REST), live.ts (Tendermint WS), store.ts (roster, planets, event → feed narration), combat.ts (attack archive), history.ts (the chain at a past block, via abci_query), commander.ts (pinned vitals, alerts)
  data/                struct catalogue (synced from the testnet LCD), lore lines, learn.ts (hubs, glossary, screen guides, Academy lessons)
  gfx/                 struct hulls (models, portraits, board material), baked space backdrop, planet renderer, lens streaks, particles / debris / projectiles
  sim/                 combat port, AI, fleet presets, gauntlet, daily scenarios, battle and replay codes
  screens/             helion.ts (local campaign), voyage.ts (live bridge), helionField.ts and helionRaid.ts (3D orders), galaxy, planet, combat, grid, codex, academy, battle/
scripts/shell-worker.js static file cache and offline navigation, emitted by Vite as dist/sw.js
scripts/studio/        browser checks, six Helion perspectives and performance measurements
scripts/devnet/        private chain setup and isolated multiplayer playthroughs
scripts/sim.test.ts    rule checks, battle codes, chain-fleet conversion, AI battles, replays, daily scenarios
scripts/store.test.ts  live-feed narration of raw chain events
scripts/combat.test.ts parsing a real attack transaction (fixture), same-block ordering, EventGrid records
scripts/history.test.ts decoding real abci_query replies (planet, raiding fleet, guarded Command Ship) captured at block 2,215,158
scripts/parity.test.ts lockstep parity with the original simulator JS
scripts/wallet.test.ts encodings and signatures against real signed testnet txs (fixtures/signed-txs.json)
scripts/pow.test.ts    the SHA-256 hasher vs a reference and the chain's vectors, the proof engine's plans
scripts/work.test.ts   proof rules, daily steps and real testnet proofs
scripts/gpu.test.ts    the WebGPU kernel's CPU mirror, nonce layout, readback decoding
scripts/game.test.ts   event routing for your empire, buildable types
scripts/data.test.ts   NATS framing against real GRASS frames, the cache, Guild API sign-in (mocked guild)
scripts/chat.test.ts   Matrix sync reduction, mentions, replies, edits, id chips, background wallet sign-in (end to end against a fake guild), pins
scripts/economy.test.ts unit parsing, brownout order, bank and reactor math against chain figures
scripts/direct.test.ts guild.json and Guild API straight from the page: URL refusals, CORS refusals, sign-in
scripts/learn.test.ts  the learning layer: hub routes, lessons that can finish, quiz answers, glossary and guide references, the chat phrase guard, matchup practice against the reach rules
scripts/gen-msgs.mjs   regenerates the Msg schema from structsd's proto at a git tag
server/serve.mjs       the static server the container runs (pnpm start)
scripts/smoke.mjs      end-to-end smoke test in headless Chrome (desktop, phone, outage, recovery)
.github/workflows/     pages.yml (build + publish to GitHub Pages), ci.yml (checks, Studio, Helion, smoke)
docs/                  game guides, design notes, test procedures and screenshots
```

## Credits

Game design, mechanics, the SUI palette, fonts, the original struct art (the new hulls redesign it), portraits and sound stingers come from the Structs project ([structs-webapp](https://github.com/playstructs/structs-webapp), [structs-ai](https://github.com/playstructs/structs-ai), structs-universe). The combat rules come from structsd.
