# Landfall

Your first strategic decision is how long to leave ore at home. Refining takes time. Sailing removes fleet cover. A new escort can join a raid, stay at home or go to a buyer. The four operations run in parallel so a player can learn to fly a prototype while a rig is working.

[Homeworld](HOMEWORLD.md) puts these decisions on the planet. Choose **Practice flight** to learn on Helion or **Create droid** to join a guild.

![Homeworld flight deck and the four stations](homeworld.jpg)

Screenshots here use isolated Chrome profiles and example commanders. Depot quotes and raid prizes in these illustrations are fixtures.

## From the hangar to the front

| Where | What the player decides | What proves it happened |
| --- | --- | --- |
| [Hangar](hangar-phone.jpg) at `/lobby` | Rotate the droid, change parts, try a roll or undo it. Choose a callsign and a reachable guild. Review the public details before Join & launch. | The guild submits the signup. XYZ resolves the address to a player and checks for an existing planet before requesting one. |
| `/command` | Choose a job or resume the one in front of you. Map shows the world. Deck opens the full boards. Back up the vault before changing devices. | The active account, planet, fleet, pending orders, production window and slot contents determine which actions are offered. |
| `/command/mine` | Pick a land or water slot, review build draw and charge, queue construction and start each eligible mining step. | The production view supplies the required count and deadline. The regular three-step run yields one ore. |
| Refinery at `/command/refine` | Build early or wait for ore. Power the rig each eligible day. | Six daily steps normally convert one stored ore into one Alpha. A missed day resets the run. A visitor can prevent submission even when activation is legal. |
| `/command/raid` | Check escort coverage, sort by openings, ore or shield, or enter a planet ID. Inspect the opposing flagship, visitors and ore at risk back home. | Sending a fleet requires confirmation and another read of both sides. A full queue stops a launch. Changed stakes require a new review. Arrival opens the way to command on the planet. Victory is separate. |

**Waiting has a cost.** Live construction, production and raids still use the normal puzzle engine and queue. Keep the game open, check power and check auto-submit. A signed order can fail. The Queue shows why. Prototype battles run locally and cannot advance a daily step.

![A scouted target and the risk of leaving home](raid-planner.jpg)

## First Shipment

Captain Kestrel has cut the convoy's running lights. Raiders have been following the ore freighters for three days. She needs an escort.

At **Homeworld → Shipyard**, choose what you want to do with the ship.

| Action | What happens |
| --- | --- |
| **Build ship** | Pick one of twelve designs and a compatible fleet slot. Check power and charge, then press **Build** to start construction directly. The finished ship belongs to you. You can keep it even if the depot is closed. |
| **Buy ship** | Check your guild’s Fleet Depot for stock. A successful purchase spends guild tokens and places a powered ship in an empty compatible slot. |
| **Sell to guild** | Check your guild’s bids. Build for the guild or select a ship you already own. A successful sale retires that ship, adds one to depot stock and pays you guild tokens. The ship must be powered and undamaged. Check for a funded bid again before selling. |

Building never commits a sale or reserves a price. **All depots** lets you compare other guilds. To follow Kestrel’s convoy from the start, use the depot’s full catalogue.

1. Enter **Trade → Fleet Depot** at `/economy/depot`. Read **Dispatch**, choose a yard and inspect a design. Check whether the depot is powered and whether anyone is trading.
2. **Test flight** gives you two prototypes and a Command Ship against a flagship and its picket. Your prototype has a shot at the flagship. A win under manual command with the original layout earns one of twelve local stars. Return to the shipyard or play again.
3. Select a free slot and press **Build** to start construction. Keep the game open while the crew works. If the hull comes online automatically, take it on patrol. Otherwise activate it when the grid can carry it. The **Sea trials** milestone recognizes an online hull of the tracked design.
4. Review a fresh offer. Buy an online escort, sell a hull to an open bid or import stock into a second depot with the appropriate permission. Each order shows who pays and a maximum or minimum total. Selling retires the selected hull. In Helion, **Prepare handover** uses the game’s existing work settings. Keep the shipyard open. The ship stays on duty while the crew prepares. Check the current bid, the guard assignments and the berth you will free before choosing **Retire and sell**. The specialist screen at `/economy/depot` accepts proof-only output from the official v0.24 `structsd` client.
5. A successful Fleet Depot transaction in the commander's queue records the block and closes **First Shipment**. A closed market can keep this last step open. The ship, patrol and simulator remain useful.

Kestrel's messages and convoy are fiction. The game creates no extra convoy entity, currency, ownership claim or artificial bid. The shipment log is keyed by network and player in browser storage. Stars and career XP are local to the browser. Sea trials and First Shipment award 100 and 150 career XP respectively. The existing protocol controls every ship, payment and battle outcome.

![Example powered yard and synthetic offers](shipyard.jpg)

## Verify the paths

- `npm run test:homeworld` checks practice, departure, a Guild Watch pin, raid review and recall with an isolated commander.
- `npm run test:campaign` exercises the browser journeys with fixtures, including refusal, retry, account changes, daily transitions, stale targets, closed markets, test flights, blocked quotes and cancellation. It needs no player keys.
- `npm run test:devnet:campaign` is an opt-in write test for a [disposable loopback devnet](../scripts/devnet/README.md). Use short production days for the full run. It creates fresh local identities and checks actual inventory and fleet state. It never sends a public order.
- `npm run test:wire` compares the serialized messages with the reference codecs. The [studio](STUDIO.md) measures UI, rendering and bundles separately.

## Artwork

The built-in image generation tool produced [Landfall](../public/img/landfall.webp), [Sortie](../public/img/sortie.webp) and [Shipyard](../public/img/shipyard.webp). The images were encoded for delivery as 1680-pixel WebP files at quality 78. All controls, operational data, characters' names and machine portraits are rendered separately.

<details>
<summary>Landfall art direction and original prompt</summary>

Create a single ultrawide cinematic 2.8:1 landscape key art illustration, no words. Original premium hand-painted science fiction strategy game from Japan, luminous theatrical cel animation background with confident detailed inked mecha hard surfaces, gorgeously composed graphic shapes and soaring light, like lavish physical 1999 console box art brought to modern fidelity. A tiny new frontier colony at the edge of the galaxy, seen from a high rocky overlook at blue hour. The star is an iconic mechanical ore extractor and industrial refinery ON THE RIGHT at 73 percent width, with three raked angular white armored stabilizer legs around a tall central tower, dark graphite machinery and exposed pipes, hazard orange panels, emerald turquoise glowing vents and a dramatic golden stream of sparks where the drill bites into violet rock. Small glowing mining drones, structures, gantries and tiny lamps all around its feet show scale. One sleek white-orange angular frigate and two tiny escort craft flying over the base, leaving thin brilliant twin turquoise vapor trails. Behind it lies a receding alpine alien landscape of sapphire mountain ridges, the thin glowing crescent of a colossal ice-blue planet curving overhead in the star filled navy sky, sharp orange sun breaking through from the distant horizon behind the installation. Warm tangerine edge light on metal and long blue shadows. Focus all vivid light and action on the right. Leftmost 40 percent has very quiet negative space, deep dark navy cliffs in shadow dissolving into deep blue atmospheric mist (this portion will have game type overlaid later). Wide cinematic panorama, keep the main subject in the middle horizontal band so it can crop into a wide banner. Feel epic, mysterious, yearning for adventure. Full bleed, no borders, absolutely no text, letters, symbols, logos or interface. No people.

</details>

<details>
<summary>Sortie art direction and original prompt</summary>

A single ultrawide panoramic cinematic key art illustration, 2.8:1 ratio landscape. Original premium hand-painted science fiction strategy game from Japan, luminous theatrical cel animation background with confident detailed inked mecha hard surfaces, gorgeously composed graphic shapes and soaring light, like lavish physical 1999 console box art brought to modern fidelity. In the depths of space a fleet of three industrial white graphite and safety orange allied ships are hurtling into the atmosphere above a curved alien ocean planet to start a raid. Our main beautiful fast battlecruiser ON THE RIGHT at 73% width, dramatic foreshortened three-quarter back view flying from lower right to upper left, vivid cluster of hot tangerine thruster engines trailing bright curved orange contrails toward the right edge, turreted spine, white aerodynamic armored shell, blue-green cockpit, exposed graphite mechanisms, smaller needle fighters in formation streaking toward a tiny enemy orbital space station. Blue ice planet limb and a crescent yellow moon in starry cobalt space, delicate comet trails and distant red tracer fire. Gold light from a brilliant sun along the planet rim offset right. Feel like the thrilling moment just before the first shot. Focus all vivid light and action on the right. Leftmost 40 percent has very quiet negative space, very deep dark navy space disappearing into the shadow side of the planet (this portion will have game type overlaid later). Keep main subject in the middle horizontal band so it can crop into a wide banner. Cinematic, heroic, daring. Full bleed, no borders, absolutely no text, letters, symbols, logos or interface. No people.

</details>

<details>
<summary>Shipyard art direction and original prompt</summary>

A single ultrawide cinematic 2.8:1 landscape illustration. Original premium hand-painted science fiction strategy game from Japan, luminous theatrical cel animation background with confident detailed inked mecha hard surfaces, gorgeously composed graphic shapes and soaring light, like lavish physical 1999 console box art brought to modern fidelity. Fleet Depot, inside a cavernous orbital shipyard, seen from a lofty gantry. A single beautiful angular battlecruiser on the assembly line, supported by a vast steel dry dock with amber safety rails and suspended trusses, suspended in the gulf of a neon lit production bay ON THE RIGHT at 72 percent width. A huge orange industrial robotic welding arm in the right foreground reaches down working on fitting a gleaming white armor panel to the black graphite mechanical spine of the cruiser, sending showers of brilliant orange sparks into a blue-black gulf. Turquoise running lights along the cruiser, white hull plating with tangerine stripes and exquisitely detailed exposed machinery. Tiny silhouettes of industrial droids and cargo tugs at work nearby, giving it enormous scale. Dramatic light from a dazzling blue planet outside through the open hangar doors, tiny distant pinprick stars. Deep ink blue shadows. Focus all vivid light and activity on the right. Leftmost 40 percent has very quiet negative space, deep dark navy walls in shadow dissolving into dark atmospheric mist (this portion will have game type overlaid later). Wide cinematic panorama, keep main subject in the middle horizontal band so it can crop into a wide banner. Proud, purposeful, thrilling. Full bleed, no borders, absolutely no text, letters, symbols, logos or interface. No people.

</details>
