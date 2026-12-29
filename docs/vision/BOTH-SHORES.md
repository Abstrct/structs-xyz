# Both shores

[Year plan](ROADMAP.md) · [Last interceptor](COVER.md) · [Play the pairs](../HELION-STUDIO.md#both-shores) · [Run the worlds](../../scripts/devnet/README.md#independent-private-worlds)

Nova has an empty hold and a ruined flagship berth. Vela has one ore and a reason to build a refinery. They just finished the same battle. **The next useful move should be different for each of them.**

## Follow the ore

These are connected game rules. The exercises use separate disposable worlds, accelerated days and a simulated guild service. Follow the solid arrows to see what changes and the dashed arrows to see what another pilot could choose.

```mermaid
flowchart TD
  A[Lasersword earns its third mining credit] --> B[Ore stored at home]
  B --> C{Who holds orbit?}
  C -->|Colony clear| D[Run Greybox]
  D --> E[Refining credit]
  E -->|Sixth credit| S[One ore becomes one Alpha]
  C -->|Visitor arrives| F[Shift held]
  F -.-> G[Defend the flagship or recall the fleet]
  G -->|Orbit cleared| T{Is Greybox running?}
  T -->|Yes, same shift| E
  T -.->|No, owner chooses| D
  F -->|Flagship lost| H[Empty berth]
  H -.-> I[Build a new Spearpoint]
  H -->|Raid completes with ore| J[One transfer recorded]
  J --> K[Defender loses ore]
  J --> L[Raider gains ore]
  K -.-> M[Scout the raider or rebuild]
  L -.-> N[Inspect or plan a refinery]
  D -->|Power short| O[Request help at the rig]
  O -.-> P[Volunteer connects an idle feed]
  P --> Q[Shared supply recalculated]
  Q -.-> D
  Q -.-> R[Check connected depots]
```

## When the shift is at stake

Put Vela above Sundown before Nova starts mining. Leave both cameras on Lasersword. **The last fleet in orbit can cost Nova a day even if nobody fires.**

| At Sundown | In Vela’s sights | What can change next |
| --- | --- | --- |
| Nova sees **Defend** and the cost of **Mine**. | The extractor sits idle. | Nova can save the charge and power, or start work while the day is still open. |
| Nova starts mining. The reel turns and the amber bars close. | The same rig comes online. | Work can continue. Credit stays blocked. Vela can stay, attack or recall. |
| Vela leaves before reset. | Vela’s fleet returns home. | If the machine is still running with power and ore available, the original attempt can earn credit. An idle rig still needs a command. |
| Lasersword reaches one of three. | Sundown still has no ore to steal. | Nova returns for another shift. Only the third credit puts ore in storage. |

Run [blockade and return-shift](../../scripts/devnet/duel.mjs) as a pair. The first has one `MsgStructActivate` during the blockade. The second has one after Nova returns and inspects the idle rig. Only an explicit tap at a blocked machine can accept that risk. Check the owner, first fleet, shift and available power again before sending. A normal start or helper order cannot silently become a blocked start.

On the other shore, a change in `EventStructAttribute` prompts a new formation reading. Vela sees the public online state and grid supply. Inspecting the rig checks for a current shift before the reel starts turning and the label changes to **Mining** or **Refining**. Vela cannot see Nova’s local progress. If the readings disagree, hold aim until a new scan settles the difference. Confirm the credited step from production and the attempt before showing the result.

Reverse the timing in `npm run test:devnet:deferred`. Nova has already done the work when Vela arrives. Nova resumes orders and sees **Orbit blocked**. The original completion must remain unsigned until Vela leaves. Check that its first attempt earns one credit, without another activation. A new day, a different shift or a withdrawn assignment retires unsent work. A missing reading waits for verification. An order already sent still needs a receipt.

Try the same arrival with `npm run test:devnet:cancel-finish`. This time Nova cancels the completion. When Vela leaves, the motor comes to rest. Two lights and a hollow diamond above the empty socket mean the pilot can finish this shift. The clock still runs. Even after 13 blocks in clear orbit, Nova has earned nothing. Select **Finish shift** and watch the first socket light up. A visitor can see public activity and credit. Only the pilot doing the work gets the diamond.

In `npm run test:devnet:manual-fronts`, both pilots make this choice. Nova finishes construction on the pad. Vela comes back from checking home and sees the breach open. Sundown still holds the ore even though its flagship is gone. **Finish raid** brings the fleet home. Compare the loss at Sundown with the gain at Morning Star. One `MsgPlanetRaidComplete` and one `EventOreTheft` account for both changes.

## When the harbor goes quiet

The absence begins at the last trusted reading. A changed queue proves only that the first visitor changed. A matching move can establish that Vela withdrew. A completed raid can establish zero loot. Neither implies that the flagship was destroyed.

The [ship log](../../src/game/helionReturn.ts) keeps the original start and end of the search through a retry. If the first page fills, look separately for attacks, raid outcomes and relevant fleet moves. A partial report stays partial. Keep any verified loss near the top and offer replay only for recorded combat. Check the owner, home and fleet before showing a late result. A return to Lasersword follows the original machine, day and attempt, even if the player has selected another pilot in between.

### The fight between two visitors

In `npm run test:devnet:intervention`, Nova comes back to a different visitor. Leave Nova on the bridge in `npm run test:devnet:live-intervention`. The last shot should tell the same story in both cases. Lyra destroyed Vela’s flagship. Nova never fired that shot. The game checks the incoming attack, the defeated flagship and the change at the front of orbit before naming the victor.

The live notice lasts up to a minute and the latest shot stays in the log for that session. **Replay the final hit** shows the recorded ships. **Check orbit** follows the current visitor. A target selected before Vela fell cannot carry over to Lyra. Neither player has promised to protect Nova.

## What carries across the water

| Player and first question | What changed | What the player can try | Where the answer comes from |
| --- | --- | --- | --- |
| New commander · Will this spend anything? | The first tap previews a site. Construction begins on the named build action. | Select a second pad, compare the layer and draw, then place one machine. | [Field](../../src/screens/helionField.ts) · `MsgStructBuildInitiate`, `MsgStructBuildComplete` |
| Returning pilot · Can I still save the shift? | An empty berth, missing ore and a credit already earned are separate facts. | Replay the shot, scout the pilot’s current home or rebuild at the berth. | [Night return](../../scripts/devnet/duel.mjs) · `MsgStructAttack`, `MsgPlanetRaidComplete`, `EventOreTheft` |
| Guild lead · Can we afford another connection? | Nimbus has power to spare at Horizon. Each share on Harbor drops from 300 W to 225 W. | Check the 75 W shortage at the yard before approving. Inspect it after the pilot arrives. | [Admission](../../scripts/devnet/admission.mjs) · `MsgGuildMembershipRequest`, `MsgGuildMembershipRequestApprove` |
| Replicant builder · Did the pause work? | A Gambit build already started can finish and the ship comes online. The paused pilot cannot initiate the next job. | Compare the pilots, restore power and check which ship starts. | [Crew exercise](../../scripts/devnet/helperTeam.mjs) · pilot settings, `MsgStructBuildInitiate` and `MsgStructBuildComplete` |
| Trader · Who depends on this rental? | The seller gives up power at purchase. The receiving station gains power at connection. | Check the seller’s yard, connect, then review how a return changes every share and the exit fee. | [Rental](../../scripts/devnet/rental.mjs) · `MsgAgreementOpen`, `MsgSubstationAllocationConnect`, `MsgAgreementClose` |
| Shipbuilder · Who will intercept the next hit? | Breakaway leaves Reef’s formation. The depot draws another 300 W. Shoal receives an unassigned hull. | Find a replacement on the flagship’s layer. Inspect the new ship before giving it a duty. | [Handover](../../scripts/devnet/exchange.mjs) · `MsgFleetDepotSell`, `MsgFleetDepotBuy` |

## When to interrupt a player

- Looking home keeps the raid alive. Returning preserves known damage. A new reading must establish who is still in orbit before targeting becomes available.
- Tapping a different destination while the final scout report is in flight abandons the previous launch. Returning to the same destination takes a fresh press. A phone lock or lost connection also retires an unfinished check.
- A confirmed hit can arrive before the next full scan. Keep the lower health until the scan catches up. A guard in another layer can return fire without intercepting the hit. Losing the pilot’s power can silence both weapons and escorts even when the flagship still holds orbit.
- A promise of help, connected supply, a running rig and a credited shift deserve different reports. Only the owner starts the machine. `MsgStructOreMinerComplete` and `MsgStructOreRefineryComplete` establish the completed steps.
- If a station share changes while the pilot is away, compare the two readings and lead back to current demand. A smaller share alone cannot establish who joined or why.
- Retain both names in the encounter history. In the pilot’s own view, say who took the ore and show the change from this raid. A later visit establishes where that pilot lives now.

## What a power cut looks like in battle

In the [two-pilot duel](../../scripts/devnet/duel.mjs), Nova needs 75 W. A station officer limits the connection to 74.999 W while Vela is aiming. Nova can still see Vela over Sundown. **Spearpoint holds orbit, but it cannot answer the shot.** The first choice at home is whether to cut demand or seek help.

Vela loses the old lock. The flagship stays visible and targetable, with dark engines and no counterfire forecast. Vela takes aim again and deals 2 damage without losing health. At 75 W, Nova can return fire. Both pilots and the private node agree on the hits.

A change to one connection can affect several pilots. Compare the final share in each `EventGrid` receipt with each pilot’s own demand. Only a fresh formation can confirm the next attack. Keep the cannon count separate from its threat to this weapon.

## How quickly can I get back to the fight?

Measured against `a76543f` on 29 December 2026 using [the same fight](../../scripts/studio/helionCombatTiming.mjs) in isolated Chrome profiles. Each build ran one warmup and 20 measured trips per condition. The test used Metal, a 390 × 844 touch viewport, 3× pixel density and 4× CPU slowdown. It timed touch release through the first matching frame submitted by the CPU. It cannot measure phone hardware or when pixels reached a display.

| What changed | Pushed median | Updated median | Pushed 95th percentile | Updated 95th percentile |
| --- | ---: | ---: | ---: | ---: |
| Fleet → fresh targets, local reads | 112.6 ms | 92.8 ms | 115.1 ms | 109.2 ms |
| Fleet → fresh targets, 80 ms added to each read | 513.6 ms | 341.0 ms | 515.8 ms | 344.3 ms |
| Fleet → existing home alarm, delayed reads | 513.6 ms | 71.0 ms | 515.8 ms | 75.9 ms |
| New danger at home → alarm during battle, delayed reads | 349.3 ms | 14.2 ms | 351.2 ms | 16.6 ms |
| Lock a target, delayed reads | 50.5 ms | 48.1 ms | 54.3 ms | 58.1 ms |

The alarm can appear while the ships are still being verified. The old formation suggests which records to request in parallel. Each return reads every ship again, verifies the current fleet order and checks the defending station. That adds one read per trip, from 16 to 17 in this fight. No trip issued a duplicate request or ran more than six at once. Recheck the slower tail when locking a target on hardware.

### What a short run missed

An early build reused the current target labels while aiming but held on to detached buttons from previous views. All 20 retired buttons survived two browser collections after five visits. Moving their handlers out of the function replacing the labels released all 20 in both touch and desktop checks.

The [ten-minute loop](../../scripts/studio/helionEndurance.mjs) ran at 1× pixel density and 4× CPU slowdown. The touch profile made 46 trips and 644 inputs. Desktop made 49 trips and 686 inputs. The 95th percentile from delivery of the Fleet click to the second animation callback went from 38.5 to 32.4 ms on touch and from 38.6 to 33.6 ms on desktop. This clock starts later than the combat measurement above.

The intermediate builds showed 15 phone and 24 desktop animation timestamp gaps above 50 ms. The pushed and corrected builds showed zero. Actual callback delivery still exceeded 50 ms twice on touch and three times on desktop in the corrected runs. All five occurred in the first seven seconds. The longest was 56 ms. No WebGL context was lost.

### When another fleet joins the line

On 29 December the team repeated the [touch exercise](../../scripts/studio/helionCombatTiming.mjs) against `c67aa99` with Iris behind Nova in orbit. Iris shares a station with Vela, the defender. A change in the escort on each trip makes a stale target easy to catch. The [formation read](../../src/game/bridgeFight.ts) uses the previous visitor list to start the next lookup early. It still follows the current links in both directions and checks the ships and power before enabling a shot.

Each row covers 20 measured trips per build in Chrome 159 on Metal. The 390 × 844 touch viewport used 3× density and 4× CPU slowdown. Times in milliseconds run from touch release through submission of the first matching draw. The arrows compare the pushed build with the new formation read.

| Visitors and delay per read | Fresh targets, median | Fresh targets, 95th percentile | Existing home alarm, 95th percentile |
| --- | ---: | ---: | ---: |
| One, local | 106.2 → 106.5 | 111.7 → 108.6 | 80.5 → 78.0 |
| One, 80 ms | 339.7 → 337.4 | 362.4 → 371.7 | 94.2 → 106.0 |
| Two, 80 ms | 505.0 → 424.0 | 524.4 → 458.9 | 90.9 → 112.7 |
| Two, 80 ms, new build first | 506.6 → 423.2 | 510.7 → 425.6 | 80.7 → 75.7 |
| Two, 80 ms, final review build first | 506.7 → 424.2 | 514.7 → 426.7 | 80.6 → 79.7 |

The gain with two visitors is about one round trip. In the final pair the median time between the first and last detail read fell from 431.3 to 348.6 ms. The alarm result varied. In the slower trial the 95th percentile for dispatching a tap rose from 40 to 63 ms before the game handled it. The reverse run showed little difference in dispatch. Check on a physical device before making a claim about the alarm.

Each return made 17 reads for one visitor and 21 for two on both builds, with no duplicate requests and at most six outstanding. No measured interval between frames exceeded 50 ms on the repeated trips.

### The first lock

The first trip deserves its own test. In a separate ten-minute loop at 1× density and 4× slowdown, the updated build handled all 644 touch inputs and 686 mouse inputs. No retired buttons survived collection. The largest gap between frame timestamps on touch fell from 266.7 to 33.4 ms, but two callbacks still ran late on each layout. One coincided with the first view of the destination. The other coincided with locking the flagship.

The [frame profiler](../../scripts/studio/sceneProfile.mjs) includes work triggered by a tap before the next update. In three successive five-lap runs we changed how orbit opens and how the charge cost appears.

| First lock, milliseconds | Touch, pin update | Touch, layout | Mouse, pin update | Mouse, layout |
| --- | ---: | ---: | ---: | ---: |
| Formation read in place | 7.4 | 22.8 | 8.0 | 24.9 |
| Retain the button and change its health text | 0.5 | 24.1 | 1.6 | 24.0 |
| Use the game’s charge glyph on Fire | 0.1 | 5.3 | 0.2 | 4.6 |

The flagship button keeps focus through the change from role to health. A change of layer still replaces the hit area. Separating sky upload from shader compilation also took the first preparation frame from 40.1 to 31.5 ms of measured work on touch. Opening Fleet itself still produced a 53 ms gap between callbacks. These are instrumented single visits on a desktop GPU. Use the [long loop](../HELION-STUDIO.md#repeat-the-busy-shift) without instrumentation to check sustained play.

We tried fetching the battle interface as soon as a commander was known to be away. Three fresh browser profiles with each approach produced the same median of 61.4 ms from the Fleet click to the first orbit draw. The median time to visible defenders was 116.7 ms on demand and 117.8 ms with preloading. These local reads cannot tell us the cost of a cold download on cellular. Helion still loads the interface on demand. If the phone locks before the view opens, the pilot can choose the destination again on waking.

The [single-lap comparison](../HELION-STUDIO.md#repeat-the-busy-shift) alternated the two builds across five fresh profiles per input and build. These are medians in milliseconds from click delivery to CPU submission at 4× CPU slowdown and 1× density. **Lock** starts at the click on the enemy flagship. The other two clocks start when the pilot opens Fleet.

| Input | Fleet → first orbit draw | Fleet → visible defenders | Lock → Fire enabled |
| --- | ---: | ---: | ---: |
| Touch · `c67aa99` → review | 63.5 → 63.3 | 121.9 → 117.5 | 48.0 → 23.8 |
| Mouse · `c67aa99` → review | 65.1 → 64.8 | 115.6 → 115.4 | 46.8 → 25.8 |

In both layouts the slowest new lock took less time than the fastest reference lock. Opening the view itself showed little change. The slowest mouse visit took 134 ms to show defenders, up from 118.5 ms with the reference. These are local instrumented runs with a small sample.

### An alarm after ten minutes

In four ten-minute sessions the final review build handled **2,632 inputs over 188 trips**. Each trip inspects a rig, meets a blockade, locks a target over Rill, checks the trouble at home, returns to Rill, locks an installation and leaves the field. The [endurance exercise](../HELION-STUDIO.md#repeat-the-busy-shift) keeps orders paused and never fires. It also drops the previous set of target buttons before measuring memory. No retired buttons survived collection and no graphics context was lost.

Each row compares `c67aa99` with the review build in Chrome on Metal at 1× density and 4× CPU slowdown. The first pairs used the earlier reference sessions. For the repeats we ran the review build immediately before the reference build. **Fleet** counts the return from checking home. The click clock starts when the browser delivers the click and stops at the second animation callback. This excludes the delay before dispatch and can end before every defense is verified.

| Input and run | Trips in review build | All clicks p95, ms | Fleet p95, ms | Longest frame timestamp gap, ms | Callbacks arriving over 50 ms apart |
| --- | ---: | ---: | ---: | ---: | ---: |
| Touch · first | 45 | 37.7 → 39.8 | 34.7 → 36.3 | 266.7 → 33.4 | 7 → 1 |
| Touch · repeat | 46 | 40.7 → 42.4 | 38.0 → 38.4 | 50.0 → 50.1 | 3 → 2 |
| Mouse · first | 49 | 38.5 → 42.0 | 35.8 → 39.0 | 50.0 → 50.0 | 3 → 1 |
| Mouse · repeat | 48 | 45.0 → 45.4 | 43.5 → 40.7 | 50.0 → 50.0 | 3 → 2 |

The long gap on the reference phone run did not repeat. The review build had one 50.1 ms frame interval during the first blockade. Its six late callbacks all fell within the first six seconds, the longest at 70 ms on desktop. During the returns from home the largest frame interval was 16.8 ms on either layout. The consistent gain is the time to verified targets with two visitors. Ordinary click response still needs attention, particularly during the first battle.

### Opening a busy sky

The [roster exercise](../../scripts/studio/helionRoster.mjs) simulated 16,000 pilots and fleets at 4× CPU slowdown. Two movements landed during the refresh. All three runs per build recovered every pair, including those moves, with zero frames using the wrong fleet positions. The median of the longest intervals between draws during reconnect fell from 413.9 to 35.2 ms.

Reloading from local storage is a different case. The median first command frame held at about 0.70 seconds. The longest interval between draws fell from 313.0 to 169.1 ms, but the first frame with the entire restored roster arrived later, from 1.02 to 1.56 seconds. Decoding in smaller batches keeps controls available while the names and positions load. Finishing that work faster without blocking input remains a priority.

In a separate [cold start](../../scripts/studio/helionArrival.mjs), the median first command frame came at 1.02 seconds, down from 1.10. Holding font files for 1.4 seconds moved the pushed build to 1.79 seconds. Helion now draws the command view while fonts finish loading. The median with the same delay was 1.06 seconds. Each figure uses three fresh profiles and a local commander snapshot.

### Download size

The [production budget](../../studio/budgets.json) counts each shared asset once on the path that first needs it. All sizes below are KiB compressed with gzip. The catalogue includes screens a pilot may never visit.

| Path | `a76543f` | `c67aa99` | Current review |
| --- | ---: | ---: | ---: |
| Entry | 347.67 | 341.95 | 332.58 |
| Live bridge | 454.99 | 447.35 | 442.10 |
| Raid in orbit | 516.47 | 503.59 | 499.35 |
| Combined catalogue | 1,345.71 | 1,348.87 | 1,349.15 |

The officer’s membership decision grew by about 9 KiB in `c67aa99` with the station and depot checks. This review kept the 1,350 KiB catalogue limit and every route limit. Less than one KiB remains across the catalogue. The [busy sky tests](BUSY-SKY.md) measure when commands and names become usable.

## What still needs a player

Give two people the [offline pairs](../HELION-STUDIO.md#both-shores), then let them play. Record what each person predicted, their first action and what they expected the other pilot to see. Repeat on a physical phone before judging touch latency. A simulated 390 px viewport uses a desktop GPU. A scripted week can check credits and carryover. Only a person choosing to come back can tell us whether the next shift was worth waiting for.
