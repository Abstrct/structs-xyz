# A busy sky

[Next playtests](NEXT.md) · [Previous measurements](BOTH-SHORES.md#opening-a-busy-sky) · [Studio exercise](../../scripts/studio/helionRoster.mjs)

A pilot changes guilds, settles a new world and moves their fleet twice. You see the second jump. A moment later, an older list of ships arrives. If the fleet jumps back even for one frame, the wrong world looks threatened.

The [galaxy store](../../src/chain/store.ts) keeps the last complete roster available while it indexes incoming pages. Each movement updates that visible roster immediately. Before swapping in the new index, the game carries over the latest changes to pilots, fleets and guilds. A failed page leaves the previous view in place.

On a reload, the [saved roster](../../src/cache/idb.ts) arrives in small groups. The game can read the next group while it works out who lives where and which fleets are away. A live sighting can reach the player before the last name loads. A complete network scan that wins the race retires the remaining saved data. The saved list describes the last visit. A commander still needs a fresh reading to aim.

## Play the three interruptions

Use a local production build and an installed Chrome or Chromium with the [roster exercise](../../scripts/studio/helionRoster.mjs). Run from the project root.

```sh
npm run build
STUDIO_DIST=dist STUDIO_CPU_THROTTLE=4 STUDIO_DPR=3 STUDIO_ROSTER_MS=40 node scripts/studio/helionRoster.mjs
```

| Visit | What happens | What to check |
| --- | --- | --- |
| `reconnect` | Two movement reports arrive before older fleet pages finish. | The second destination survives the last page. `marks.core` records publication and `marks.committed` records completion of the cache write. |
| `warm` | The game reloads with network reads for pilots and fleets held. | Compare `marks.command`, `marks.pilot` and `marks.commandAfterCore`. The last saved destination must be available with the complete roster. |
| `duringRestore` | The game reloads again. Two newer movements arrive during decoding. | Watch `marks.pilotAfterMove1` and `marks.pilotAfterMove2`. Neither the saved location nor the first move should replace the second. |

Each visit checks all 16,000 pilot and fleet pairs, including their names, homes, guilds, positions and away status. A wrong position for the tracked pilot on a sampled frame, an unexpected order or an incomplete roster fails the run. The exercise uses synthetic public records and a local commander in a fresh browser profile. It blocks external requests and signing.

### Follow the visitor on the guild chart

After the third visit, the exercise opens **Guild**. Sable is visiting Isla’s world. The next reports place Sable over Rune’s world and then Pax’s. Each time, the test waits for both the sentence naming the host and the **Scout world** button pointing to that same world. It never presses Scout. A visit alone says nothing about Sable’s intentions.

The [guild watch](../../src/game/voyageNetwork.ts) follows both the host and the visiting fleet. When a transaction changes several positions, the [bridge](../../src/screens/voyage.ts) can draw the final position on its next frame. Reports from unrelated worlds still arrive in groups.

Open **Crew → Coverage** and follow the same fleet. Moving twice in one update should change the card and its destination together. If Sable visits Rill, **Inspect orbit** should open Rill, even when Sable lives elsewhere. Close Coverage and move again. The closed drawer should do no more work.

## What the clock can tell us

Reconnect timing begins when the connection returns. Each reload starts its own clock at navigation. The command clock stops at the first submitted frame with the command view active and the loading screen dismissed. The pilot clock checks when that view has the correct name, home, guild and fleet position available. It cannot tell us when a person noticed the fleet or whether they knew which pilot to help. `commandGaps` measures intervals between draws from the first command frame onward. Save time overlaps ongoing play.

### Measured on 29 December 2026

These are medians from three runs per version, using the same exercise against two isolated production builds. The second build adds roster and chart changes to `c67aa99`. The order was previous, updated, updated, previous, previous, updated. Each run started with a fresh Chrome profile. All 16,000 pairs matched on every visit. The tracked pilot had zero frames with an incorrect position in the roster.

| Measurement in milliseconds | Previous | Updated |
| --- | ---: | ---: |
| Reconnect to complete public roster | 773.6 | 538.9 |
| Last page decoded to complete public roster | 278.8 | 34.1 |
| Reconnect to completed disk write | 961.8 | 795.2 |
| Reload to first command frame | 779.5 | 756.1 |
| Reload to the saved position and complete roster | 1,776.2 | 1,469.2 |
| Second reload to first live position in a command frame | 685.1 | 685.4 |
| Second reload to complete roster | 1,432.2 | 1,335.4 |
| Guild open, Sable moves to Rune’s world, text and button agree | 286.1 | 38.6 |
| Guild open, Sable moves to Pax’s world, text and button agree | 349.6 | 32.1 |

With the updated chart, the text and button matched on the first animation callback after each of the six moves. Previously, the first move took a median of 16 extra callbacks and the second took 20. This check reads the browser layout. It cannot measure when pixels appeared on a display.

There are tradeoffs. The save phase itself grew from 193.9 to 255.1 ms. It finishes earlier overall because indexing begins while pages are still arriving. The 95th percentile of draw gaps after the first command on a saved reload held at 24.8 ms. One updated run had two gaps over 50 ms, the longest at 56.1 ms. The other two updated runs and all three previous runs had none on that visit.

The test used Chrome 159 on a Mac with Metal graphics, a 390 × 844 touch viewport, 3× pixel density, 4× CPU slowdown and 40 ms of added delay per public page during reconnect. The desktop GPU, local fixture and synthetic delay limit what these numbers can tell us about a real phone and connection.

### Whose fleet does a guest see?

The final `guest` check runs the [opening selection](../../src/screens/voyage.ts) on the same roster without a chosen commander. Nova wins first. Giving Sable one more ship creates a tie, so Nova keeps the opening. A second ship gives Sable the lead. This checks a pilot near the end of the list even when the first candidate has a strong fleet.

In three additional runs per version, counting occupied slots directly across Space, Air, Land and Water reduced the median first selection from 25.7 to 11.2 ms. With Sable winning, it went from 23.7 to 8.5 ms. The exercise isolates the choice by giving the test view the expected subscription. It excludes opening that world, loading its ships and drawing the scene.

## Tap before the first report

On an account helping twenty other pilots, open a link to a world near the back of the list. The [refresh queue](../../src/game/empire.ts) gives the commander first choice of the four reads in progress, then the pilot on screen. Switching to someone else lets the abandoned visit go. If the crew still works for that pilot, their regular updates continue. The [scheduler exercise](../../scripts/empireRefresh.test.ts) deliberately holds all four connections while the player switches twice.

Add `--guests` to run nine more openings on the saved sky.

```sh
STUDIO_DIST=dist STUDIO_CPU_THROTTLE=4 STUDIO_DPR=3 STUDIO_ROSTER_MS=40 node scripts/studio/helionRoster.mjs --guests
```

In seven visits, the guest arrives before the roster. The first holds focus in **Watch a player** as the name Sable and a fleet over Pax’s world come into view. The next two tap **Planet** and **Fleet** before the first pilot appears. The fourth changes from Planet to Guild. In the fifth, the guest opens the log with **L** and signs in before the first report. The guest log closes and the new commander starts on **Now** without inheriting the guest’s tap.

The sixth visit holds the pilot’s report long enough to see a globe. **Last known home** identifies the place in the public roster. **View planet** selects the surface for when the report arrives. The game waits through a quick response before spending time on a globe. For a slow one, it prepares the shaders and the surface on separate frames. The exercise checks that the pin is reachable on a phone layout. It records the time to the pin and the longest draw interval during the approach.

The seventh guest taps **Log** before a pilot has been picked. The log offers **Watch a player** while waiting. The first report fills the same drawer and keeps focus in place. A spectator should only see public observations.

The eighth visit follows a direct link to the commander’s bridge with the fonts held back. The game loop must start before the 700 ms font deadline. The commander opens the raid chart and looks for Sable while both the saved roster and live reports are still loading. Releasing the saved roster should reveal Sable without another tap. When the planet name comes in, the selected result keeps focus. A new search replaces the previous one, and closing the chart leaves the fleet at home. The [chart tests](../../scripts/targets.test.ts) count requests after two early closures. Only the remaining visit should read the lists. Opening Scout alone should never start downloading every structure in the galaxy.

The last visit starts a commander without a colony. Tap the rotating beacon to scan again. It requests one reading and spends nothing. **Claim home** remains a separate decision. A world on a saved chart must never unlock the build controls. The commander can still reach the crew and review orders.

Once the commander lands, the beacon gives way to the colony. The test then drops the planet reading while the commander still has a known home. **Scan again** stays available and building waits for the new report. A second claim would be a mistake.

## What still needs a person

On a physical phone, ask a returning commander to find a guildmate whose fleet just moved. Let them decide whether to follow it or stay home. Record the first tap, the destination they expect to see and any moment when the old destination reappears. Repeat after a weak connection drops during the search. Ask which reading they would trust before committing a ship.
