# Both shores

[Year plan](ROADMAP.md) · [Last interceptor](COVER.md) · [Play the pairs](../HELION-STUDIO.md#both-shores) · [Run the worlds](../../scripts/devnet/README.md#independent-private-worlds)

Nova has an empty hold and a ruined flagship berth. Vela has one ore and a reason to build a refinery. They just finished the same battle. **The next useful move should be different for each of them.**

## Follow the ore

These are connected game rules. The exercises use separate disposable worlds, accelerated days and a simulated guild service. Follow the solid arrows to see what changes and the dashed arrows to see what another pilot could choose.

```mermaid
flowchart TD
  A[Lasersword earns mining credit] --> B[Ore stored at home]
  B --> C{Who holds orbit?}
  C -->|Colony clear| D[Run Greybox]
  D --> E[Refining credit]
  C -->|Visitor arrives| F[Shift held]
  F -.-> G[Defend the flagship or recall the fleet]
  G -->|Orbit cleared| D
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

## What carries across the water

| Player and first question | What changed | What the player can try | Where the answer comes from |
| --- | --- | --- | --- |
| New commander · Will this spend anything? | The first tap previews a site. Construction begins on the named build action. | Select a second pad, compare the layer and draw, then place one machine. | [Field](../../src/screens/helionField.ts) · `MsgStructBuildInitiate`, `MsgStructBuildComplete` |
| Returning pilot · Can I still save the shift? | An empty berth, missing ore and a credit already earned are separate facts. | Replay the shot, scout the pilot’s current home or rebuild at the berth. | [Night return](../../scripts/devnet/duel.mjs) · `MsgStructAttack`, `MsgPlanetRaidComplete`, `EventOreTheft` |
| Guild lead · Can we afford another connection? | Nimbus has power to spare at Horizon. Each share on Harbor drops from 300 W to 225 W. | Check the 75 W shortage at the yard before approving. Inspect it after the pilot arrives. | [Admission](../../scripts/devnet/admission.mjs) · `MsgGuildMembershipRequest`, `MsgGuildMembershipRequestApprove` |
| Replicant builder · Did the pause work? | A Gambit build already started can finish. The paused pilot cannot initiate the next job. | Compare the pilots, restore power and check which ship starts. | [Crew exercise](../../scripts/devnet/helperTeam.mjs) · pilot settings, accepted orders and `MsgStructActivate` |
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

### Opening a busy sky

The [roster exercise](../../scripts/studio/helionRoster.mjs) simulated 16,000 pilots and fleets at 4× CPU slowdown. Two movements landed during the refresh. All three runs per build recovered every pair, including those moves, with zero frames using the wrong fleet positions. The median of the longest intervals between draws during reconnect fell from 413.9 to 35.2 ms.

Reloading from local storage is a different case. The median first command frame held at about 0.70 seconds. The longest interval between draws fell from 313.0 to 169.1 ms, but the first frame with the entire restored roster arrived later, from 1.02 to 1.56 seconds. Decoding in smaller batches keeps controls available while the names and positions load. Finishing that work faster without blocking input remains a priority.

In a separate [cold start](../../scripts/studio/helionArrival.mjs), the median first command frame came at 1.02 seconds, down from 1.10. Holding font files for 1.4 seconds moved the pushed build to 1.79 seconds. Helion now draws the command view while fonts finish loading. The median with the same delay was 1.06 seconds. Each figure uses three fresh profiles and a local commander snapshot.

### Download size

The production entry shrank from 347.67 to 341.95 KiB compressed. The live path went from 454.99 to 447.35 KiB and the full raid path from 516.47 to 503.59 KiB. The officer’s membership decision grew by about 9 KiB with the station and depot checks. The combined catalogue grew from 1,345.71 to 1,348.87 KiB, within a revised 1,350 KiB allowance. The entry and individual route limits stayed fixed.

## What still needs a player

Give two people the [offline pairs](../HELION-STUDIO.md#both-shores), then let them play. Record what each person predicted, their first action and what they expected the other pilot to see. Repeat on a physical phone before judging touch latency. A simulated 390 px viewport uses a desktop GPU. A scripted week can check credits and carryover. Only a person choosing to come back can tell us whether the next shift was worth waiting for.
