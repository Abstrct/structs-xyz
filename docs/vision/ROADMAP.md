# Helion 2027 · From the first order to the next world

**Proposed production plan · January–December 2027** · Baseline `db2e3da` · [Interactive year](roadmap.html) · [Six perspectives](roadmap.html#crew) · [Four layers](roadmap.html#layers) · [Power exercise](roadmap.html#power)

The starting conditions below describe the baseline. See the [studio handoff](../HELION-STUDIO.md) for the [playable offline shift](../HELION-STUDIO.md#play-the-shift), local changes by month, team briefs and outstanding release checks. [After the first colony](NEXT.md) takes the same six roles into shared play and recovery. [The last interceptor](COVER.md) follows a crew suggestion through a field exercise and the choice to borrow, build or buy a guard.

*At dawn, the drill stops. Mira has enough ore for one last run. She can tear down the colony now or wait for an ally who may never come. When the fleet lifts off, she should be able to name the ship she saved, the person who answered and the machine she chose to leave behind.*

The year should earn that departure. By December a player should be able to learn a move, run a colony, depend on someone else, become useful to them and choose a different opening on the next planet. Each quarter ends with a story the team can play on an ordinary phone.

[![The proposed twelve monthly builds and four quarterly playtests](roadmap.jpg)](roadmap.html)

[Current experience](#where-we-actually-are) · [Player roles](#who-is-playing) · [Combat layers](#make-the-four-layers-unmistakable) · [Calendar](#twelve-playable-monthly-builds) · [January kickoff](#the-first-four-weeks) · [Migration scope](#a-deliberate-boundary-for-the-rest-of-the-client)

## Where we actually are

The harbor and raid are our strongest minutes. Construction stays on the chosen pad. Working rigs move. A visitor changes the lights and halts the tram. An escort crosses the shot, takes damage and may disappear from patrol. Follow the fleet away and give the attack order in enemy orbit. **The weak part is the week between those minutes.** The crew can be in another tool, a successful purchase can leave the rig dark, and the next planet can look much like the last.

| Player promise | What works today | What still breaks the experience |
| --- | --- | --- |
| I know whose world this is | [The Last Hour](../HELION.md), guest observation, [Landfall](../CAMPAIGN.md), a live commander | A guest can step from Mira’s authored emergency into watching a stranger. The skill transfers. The inventory does not. Teach the first live move with the same gesture and an unmistakable change of identity. |
| I can read and command a fight | [Live field and raids](../HELION-FIELD.md), patrols, guards, targeting, damage, replays, direct orders | Formation, ownership and operating layer can suggest three different answers. Recovery after a loss and useful return from practice need one continuous path. |
| I can sustain my colony | Live build, production, warnings, work estimates and [standing priority](../../src/game/bridge.ts) | [Manage power](../../src/screens/voyage.ts) opens unit controls. The [grid](../../src/ui/economy/power.ts) and [rental](../../src/ui/economy/market.ts) tools contain the rest of the decision. |
| My crew needs me | [Guild Watch](../GUILD-WATCH.md), [War Table](../WAR-TABLE.md), [Your Shift](../LIVING-GALAXY.md), local exercises, chat and reports | The original ask, intended audience, volunteer, reply and resulting change can separate. Forwarded plans can go stale. |
| I can specialize | [Replicants](../../src/game/replicants.ts), [Guild Hall](../../src/screens/guild.ts), markets, depot and expert tools | These are substantial existing systems. A busy operator needs comparison, exceptions and bulk controls. The live bridge gives them little of that today. |
| I recognize my home | [Adaptive optics](../HELION-FIELD.md#making-the-choice-easy-to-see), [planet globes and harbor](../../src/gfx/voyage.ts), arrival and damage effects | The bay is a curated set. A playthrough needs persistent landmarks, a changing skyline, recognizable rivals and a way to remember the cost of departure. |

The [earlier study](README.md) gives us storyboards, the [first eight days](SECOND-READ.md) and a decision map. The [v0.24 register](MESSAGES.md) found 76 dedicated client paths, 33 Forge-only forms and one governance request across 110 requests. Those numbers cover the wider client. They cannot measure Helion completion or player enjoyment. Track the journeys below instead. These are source observations and proposed tests. We have no human baseline yet.

## Who is playing?

**Simplify the first minute. Change the scale of the work for specialists.** A new player might be an experienced trader. A guild leader might be learning to fight. Let people pick what matters this shift and change it mid-incident. Keep the same colony, clock, language, alerts and outcome history. Offer guidance per task. Access always follows the active commander's verified rights.

Extend the bridge’s existing Auto, Colony, Fleet and Guild preferences with Power and Replicants. Any player can skip hints, open the full list or return to the scene. A priority changes which issue comes first during quiet time. It cannot hide immediate danger, change actor, authorize spending or start automation.

### Six people see the same emergency

Greybox is at 5/6. A visitor holds the last step. The rig is off and needs 500 W to start. Mira has 300 W free. Her flagship is still protecting the hold. Restoring power and clearing the sky solve separate problems. [Switch perspectives](roadmap.html#crew).

| Perspective | Opening shot and decision | Deeper controls and payoff |
| --- | --- | --- |
| New commander | One machine, five lit marks, the visitor’s shadow. Inspect the dark mark. Try a guard in practice or ask for help. | Explain one cause per tap. Show what can happen today and when to return. Keep trade terms and doctrine out of the opening. |
| Returning pilot | Start at the last change. Compare the front visitor, its verified home, active guards, exposed ore and time left. Stay, cover, raid or hold. | Compare firing lines, try a recorded counter and return to a fresh lock. Zero loot can accompany a useful intervention. |
| Guild leader | Pull out to a map of affected worlds. Who asked, who volunteered, where is coverage thin and when does the call expire? | Filter unanswered calls, group by threat or power source, preview affected members and rights. See an attributed reply alongside independently observed results. |
| Replicant builder | See a row of colonies grouped by exception. Which helper is about to sweep Alpha, rally or leave a world? | Compare roles, loadouts, next acts and blockers. Preview a change on one helper, pause selected future actions, then inspect every partial result. |
| Energy trader | Open on a shortage or expiring agreement. Show delivered watts, exact price, duration, collateral and early exit costs. | Buyers compare remedies. Providers see remaining supply, commitments, access policy and expiry. Keep dense sortable tables, saved filters and keyboard selection. Follow delivery to the affected rig. |
| Shipbuilder | See a funded bid, the requested counter and the last escort holding the line. Keep it or prepare a sale? | Test the matchup, inspect storage, compare the buyer’s terms and see the guard lost on sale. Return to the crew with a delivery, an alternate fit or a reason to wait. |

**Keep the world under the work.** A ship is best chosen in the sky. Thirty expiring agreements are best compared in a table. Let that table take the screen, keep the affected worlds and active commander in its header, and return to the same machine with one action. Never make replaying a flight the price of checking a quote.

## Make the four layers unmistakable

The [catalogue](../../src/data/catalogue.ts) and [field picker](../../src/screens/helionField.ts) share Space → Air → Land → Water, icons and reach rules. [Training](../../src/screens/battle/view.ts) already uses distinct heights. The live [field projection](../../src/gfx/voyageField.ts) drops operating layer from its pieces, [harbor staging](../../src/gfx/harborBattle.ts) often uses hull type, and the [raid](../../src/screens/helionRaid.ts) groups by location. A Water submersible can sit under **Orbit** while a Space shield sits under **Surface**. The flagship stays available when browsing other layers. It needs its actual layer pinned.

Separate three questions everywhere. **Who** owns or hosts it? **Where** does it operate? **What** can reach it? Use **Defending fleet / Installations / Visitors** for raid groups. Use the same four named layer marks in the world, list, roster, scan, lock, move preview, crew report, training and replay. Keep affiliation, selection and danger in their existing colors. Preserve the [star, cloud, peaks and waves](../../src/ui/icons.ts) in grayscale.

| Layer | World and camera | What survives silent, still or low quality |
| --- | --- | --- |
| Space | Curved limb, slow parallax and coast after thrust. Pull wide above the atmosphere. | Star, orbital arc, altitude above clouds. Independent of fleet or planet ownership. |
| Air | Fast banking against a cloud deck, contrails, moving shadow and wind. Follow along the horizon. | Cloud, vertical drop line to a shadow, clear separation from orbit. |
| Land | Low oblique angle, fixed foundations, tracks, recoil dust and hard contact shadows. | Peaks, solid footings and a road edge. A launcher on Land can fire above it. |
| Water | Waterline camera, wake or submerged silhouette, buoy lights, spray and muffled propulsion. | Waves, broken waterline and a keel or floating platform. A Water refinery still looks like Greybox. |

**First playable test** · Take [Riptide](../../src/sim/turning.ts) further. A Land SAM threatens the flagship in Air. Climb to Space and the lock holds. Dive into Water and it breaks. Now introduce Leviathan, whose missile reaches Water and Space. Moving into Land evades both weapons in this example. Recompute escort cover at each stop. [Try the layer study](roadmap.html#layers).

A solid shield means an eligible guard can intercept a blockable shot in the same layer. A dashed return arrow means a counter is possible against this attacker. Check range and eligibility separately. Show both when both apply. A crossed lock gives the actual reason, including stealth or visitor order. Use the recorded layer for history. If it is missing, show unknown. Camera distance has no bearing on range.

## Twelve playable monthly builds

Dates assume one cross-functional team working on one main journey at a time. Leads are disciplines. The person responsible for each milestone should be named at kickoff. Art, sound, accessibility, testing and recovery cases are part of each build. The last week of each quarter is reserved for integration, observation and fixes.

### Q1 · First command

| Month and lead | What the player can do | What the team demonstrates |
| --- | --- | --- |
| **Jan · Gameplay engineering** | Return to a 5/6 rig, inspect the visitor, follow a report and get back to the exact rig. Open any scene knowing whether this is practice, watching or live command. | Preserve selected object, purpose and safe camera through a detour. Swap commanders, lose connectivity or replace the rig. Old aim and authority never survive. Baseline the six journeys and bring field and raid fixtures into CI. |
| **Feb · Game design** | Save a ship in a short skippable rehearsal. Carry that gesture through enlistment into a real first build, observe a credited step or an accurate wait and leave with a reason to return. | A guest may finish, retry, watch or join. Test a quiet first visit, no guild response, an interrupted signup and next-day recovery. Existing commanders can go straight home. |
| **Mar · Combat and tech art** | Read all four layers, preview a flagship move and guard, fight in both directions, lose a ship, rebuild and review the loss. | Run Riptide, Water Leviathan against Space Shieldwall, a Land and Water rig pair, a cleared berth and a delayed scan. Replay the old hull after its replacement. |

**Quarter test** · At least 8 of 10 first-time players make an intentional practice move within 60 seconds and correctly say when an action becomes live. In a separate five-second still test, at least 8 of 10 identify the flagship layer and a valid threat with sound and color removed. Investigate every unintended order.

### Q2 · Keep the lights on

| Month and lead | What the player can do | What the team demonstrates |
| --- | --- | --- |
| **Apr · Economy engineering** | Tap a dark machine. Compare pausing a load, routing existing supply, seeking help or waiting. See who loses coverage. | A 200 W deficit, a capped connection, a stale reading and the loss of 13 shield when a 600 W Lookout goes offline. Switch off the machine only after the player chooses. |
| **May · Economy and UX** | Compare offers, approve the cost, connect the resulting allocation, check the new share and return to Greybox. A supplier can review spare capacity and expiry. | A rental alone leaves the rig dark. Test a vanished quote, changed rights, five-way dilution and early close. Preserve a paid but unconnected allocation across reload. |
| **Jun · Social gameplay** | Send one scoped request from the affected rig, answer from another commander’s world and return to the original question. | Two people on separate devices. One stays home. Show a draft, explicit send, stale forwarded copy, no answer, reply and actual credited or missed step. Acknowledge help without guessing causation. |

**Quarter test** · At least 8 of 10 buyers explain what reaches the rig and either restore service or identify the remaining blocker. Four of five pairs find the right audience and original request without coaching. Nobody mistakes an agreement for delivery or a volunteer for an issued order.

### Q3 · The guild at work

| Month and lead | What the player can do | What the team demonstrates |
| --- | --- | --- |
| **Jul · Guild systems** | Work from a shared chart of threatened worlds, deadlines and unfilled calls. Review a membership request, inspect effective rights and request coverage. | A changed rank, withdrawn volunteer, absent leader and an expiring call. Verify permissions again at action time. Members keep control of their own fleets. |
| **Aug · Automation engineering** | Build a productive, bait or raiding replicant. Preview the next decision by actor, compare a group, isolate one exception and pause future work. | Show delegation and recurring transfers before enabling them. Test one helper first, a locked signer, a partial failure, a pause across reload and an order already in flight. |
| **Sep · Shipyard and trade** | Answer a crew request with a tested design. Compare a build, patrol and funded depot sale, then follow the actual ship or proceeds home. | A bid changes during construction. Keep the escort or re-quote. Include depot capacity, lost guard, exact denomination and sale preparation. Gate in-client sale work on validated support. |

**Quarter test** · Run a crew night with a leader, pilot, builder and trader. Each person must show what they changed and who benefited. Every operator must identify which actors can still act after a pause. A wrong actor, audience, grant or transfer stops release.

### Q4 · The next world

| Month and lead | What the player can do | What the team demonstrates |
| --- | --- | --- |
| **Oct · World art and narrative** | Recognize a returning contact, compare encounters, replay a turning point and fly home to a recognizable skyline. | Give two planets distinct silhouettes, coastlines, light and sound from the same identity used in orbit. Separate recorded events, local observations and a player’s own words. No invented dialogue or revenge quest. |
| **Nov · Gameplay and progression** | Wait for the last credit or leave a spent vein. See the actual loss, take the surviving fleet and hold to a fresh world, then choose a new first build. | Compare two carried ore with an empty hold. Leave the last refinery behind. Recover from an interrupted transition. Show one remembered encounter with its source and date. |
| **Dec · Release and QA** | Play a full first week, a quiet shift, a multi-role crisis and a second landing without a forced trip to the old console for the scoped journeys. | Rehearse on the supported device matrix. Stage a small opt-in release, verify recovery and expand only after the critical cases pass. Keep established routes available. |

**Quarter test** · In a returning cohort, at least 8 of 10 explain why their second opening differs. Everyone can identify what is lost before leaving. A player who stays is a valid success. Run a real-calendar cohort alongside accelerated fixtures.

## The first four weeks

1. **Reproduce the break.** Record a new guest, a returning commander and an operator trying today's flows. Ask each to name the next meaningful action, the affected player and the evidence they would trust. Capture when they leave the scene, reconstruct a filter or give up. Inventory every bridge exit against the [decision map](index.html#map/shift).
2. **Make one round trip reliable.** Use an offline two-world fixture. A 5/6 refinery is blocked, two calls arrive, the player checks a ship and returns. Preserve commander, world, rig, attempt window, observation time, selected view, source request and return camera. Never restore a pending click. Check again after a reload, lost access, visited home changing or a new attempt.
3. **Prototype the hardest picture.** Reuse the actual flagship in all four layers. Make a readable still first, then add wakes, contact shadows, contrails, engine sound and controller feedback. Test the silhouette before the HUD. In parallel fix two misleading expectations listed below.
4. **Show the whole incident.** Invite a pilot back the next day. Can they distinguish a held job from a credited one, find an unanswered call, read the ship’s layer and return without a guide? Record one uninterrupted run on a phone and a controller. Compare with week one. Scope February from the observed misses.

**Two early corrections.** [The existing allocation dialog](../../src/ui/economy/power.ts#L374) says the destination grant is required. The v0.24 keeper checks authority on the [allocation](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/msg_server_substation_allocation_connect.go) for a valid feed. [Moving a player](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/msg_server_substation_player_connect.go) checks both sides. Confirm the deployed version. Separately, [replicant defaults](../../src/game/replicants.ts#L50) enable standing orders and full delegation on creation while commander autopilot defaults off. Explain each scope before birth and make new grants a deliberate choice. Preserve existing settings during migration.

## A deliberate boundary for the rest of the client

| Destination | Scope this year | What stays available |
| --- | --- | --- |
| In the world | Placement, production, defense, combat, fleet movement, home exposure, changes since last visit, urgent crew asks and departure | List equivalents for small screens, accessibility and speed. One named action commits a routine order. |
| Attached to a world or commander | Grid and market comparisons, group exceptions, shared chart, selected membership actions, depot fit and quotes | Reuse existing rules and orders. Retain context, a fresh reading and a direct way back. Keep explicit review for spending, grants, recurring authority, publication and losses. |
| Reachable for a purpose | Guild communication, Galaxy, Intel, replays, Academy, Mastery, campaign challenges and practice | Open the specific question or object. Keep browsing, chat administration, rankings and full drills independently accessible. |
| Specialist tools | Link to detailed reactor and fuel management, banks, transfers, advanced guild policy, key management, proof tuning, health and Forge | Maintain supported deep links and recovery. No blanket conversion of every form into a cockpit prop. Governance and new protocol mechanisms are outside this plan. |

Use one set of eligibility and cost rules for every entry point. A preview may be stale. Revalidate the precise actor, location, target, terms and rights as the player acts. Track attempt, accepted result and observed consequence separately. If a stale action fails, take the player back to the affected thing. A view can be retired only after comparable capability, error recovery, keyboard and touch access, saved links and a reversible rollout have been demonstrated.

### The example every team should play

[Greybox needs 200 W](roadmap.html#power). Mira has 300 W free with Lookout running. A 1 kW rental feeding an otherwise empty station contributes 900 W after losses. With four equal uncapped connections, 225 W reaches her, leaving 25 W after startup. Add an empty depot as the fifth and Mira gets 180 W, **20 W short**. Switching off Lookout frees 600 W and costs 13 shield plus the cannon response to eligible attacks on installations. None of these choices removes the visitor. [Power and production assumptions](RULES.md#one-shortage-can-explain-two-stories) · [Share calculation](../../src/game/economy.ts)

That single situation makes the jobs matter to one another. A trader can sell a useful feed. A leader can postpone the depot. A builder can protect headroom by pausing future work on the affected account. A pilot can risk an empty-handed trip to pressure the visitor’s home. The sixth lamp lights only on a credited step. One ore becomes one gram of Alpha on payout. Never award a fictional rescue for a coincident departure.

## What the art and sound teams ship

| Review | The moment to direct | What the player should infer |
| --- | --- | --- |
| March | Hold the camera while the flagship dives. A vapor trail gives way to spray. The launcher loses its tone and the guard symbol changes. | “I broke that lock and left my escort behind.” On a still screen, the waterline, broken lock and layer badges say the same thing. |
| June | Trace a selected feed from the station to Greybox. The motor starts only on activation. The harbor gate stays red until the visitor moves on. | “I have enough power. The blockade is still costing me time.” Four audible states cover idle, working, held and credited. Give each a matching visible mark. |
| September | A yard crew tests a launcher. A confirmed sale leaves an empty berth and the guard line goes dark. An expired bid leaves the ship where it was. | “We got paid. Who covers the flagship now?” Let the sound of the remaining patrol carry the quiet beat after a sale. |
| December | Match the departing shoreline to the planet seen from orbit. On approach to the next world the familiar flagship crosses a new silhouette. | “My fleet came with me. My refinery stayed behind.” Present a short recorded history on demand. Preserve the camera when a player skips the flight. |

Review these as uninterrupted sequences with ordinary loading times, interruptions and failed actions. Keep one reference capture per quarter on both hardware tiers. Give consequential events priority over ambient motion and radio chatter. A quiet home should sound safe enough to leave.

## Studio commitments

- **Direction.** Keep the browser and Three.js delivery path for this plan. Give each important action an anticipation cue, immediate response, resolved outcome and persistent trace. At the harbor, an idle cutter, a quiet radio and an injured ship can carry a scene. Preserve camera control, skip and reduced motion. Use the same moment in a blind sound-off test. A separate engine evaluation earns time only if a measured constraint prevents a required scene on target hardware.
- **People and cadence.** Plan for one team with gameplay and economy engineering, UX and research, technical art, sound and QA coverage. Name one accountable lead per month, show a playable build every two weeks and test one real handoff monthly. Prototype later-quarter risks early. Verify helper permissions and sale support before committing August or September scope. If capacity is tight, cut extra planet variants, provider editing, bulk templates and native sale preparation in that order. Keep accurate previews, partial-failure handling and a route to existing tools.
- **Evidence.** The targets above are proposed release checks with small samples. Rotate the order of existing and proposed versions. Recruit first-timers, returning players and working guilds alongside the [automated personas](../PERSONAS.md). Record task success without hints, time to a meaningful decision, forced exits, wrong assumptions, voluntary retries and next-day recall. Ask “What changed because of you?” and “What would you try differently?” Track a deliberate hold or refusal as a possible success. Use consented sessions and anonymous counts, excluding identifiers, chat and keys.
- **Quality.** Add fixture-backed live harbor, combat, raid and specialist journeys to [studio certification](../STUDIO.md) and [CI](../../.github/workflows/ci.yml). Test touch at 320 px, portrait and landscape, keyboard, controller, larger text, screen reader, reduced motion, low quality and reconnect. Retain [route budgets](../../studio/budgets.json) and load specialist views on demand. Nominate real reference devices in January. Target stable 60 fps on desktop and 30 fps on the lower-end phone through a ten-minute busy encounter. Measure frame-time spikes, input feedback and heat as well as averages.
- **Release decision.** Recheck commander changes, stale readings, lost access, duplicate taps, real expiry, quiet servers and simultaneous combat at home and away every quarter. Block a release for an unintended order, an unauthorized change, a misleading payout or an unexplained destructive loss. Ship narrower journeys when necessary. Show the alternative path clearly, and keep rollback per journey.

The [interactive companion](roadmap.html) works locally without a server. The scenarios are design exercises with invented circumstances and catalogue-based examples. They issue no orders. Recheck the examples with `node --import tsx docs/vision/check.mjs` and run `node --import tsx docs/vision/roadmap-check.mjs` with Chrome to exercise the board.
