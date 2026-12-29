# The last interceptor

[Year plan](ROADMAP.md) · [Two fronts](FRONTIER.md) · [Homecoming](HOMECOMING.md) · [Play the drill](../HELION-STUDIO.md#try-an-escort)

Spearpoint came home damaged. Skylight is guarding it. Lasersword needs one more step, but it sits on Land. Skylight can answer an aircraft from Space. It cannot take the hit for the mine. Moving it could cost the flagship its last interceptor without gaining the mine one.

## What the fourth review changed

Three buttons offered to assign, build or buy a guard. The choice depended on information scattered across the fleet, the crew reply and the depot. The player needs to see whose protection would change, what a suggested design could handle and how long that answer is still useful.

| Decision | What to look for | What cancels the plan |
| --- | --- | --- |
| Borrow Skylight | A split gold shield on Spearpoint marks a possible loss of cover. The same warning follows Skylight into **Stand down**. Bring Gambit online and see who stays behind. | A changed guard, position, ward or incoming fleet requires a fresh look. Missing reports leave cover uncertain. |
| Try Archer | **Test cover** opens a drill with three compatible designs and one attacking ship. Switch the incoming layer. The shield and dotted line mark a possible intercept. Compare the reply on each hull. | Back restores the original plan. A changed opening ends the comparison. No tap in the drill issues a command. |
| Use a crew idea | A second pilot sees a named request. **Preview** keeps the design on the caller’s formation. **Crew pick** marks the matching plan or listing. | An unavailable design stays unavailable. An idea does not reserve stock or volunteer a pilot. |
| Buy or build | **Find escort** compares ready stock with local construction. Check the price and the online load. Match **Arrived** to the new ship in the formation. Select it and decide whether to assign it. Two identical ships get distinct callsigns. | A raid blocks delivery. A new arrival in the inspected berth or a different quote ends the previous review. |
| Help two crews | **Compare helpers** shows the share at a common station, each waiting rig’s gap and the effect of an extra connection. Paused pilots remain visible. | Expired, inconsistent or changed readings retire the estimate. A forecast leaves the feed and all standing orders alone. |
| Come home | Drop a firing lock over Sundown, return to Morning Star and target the visitor there. Watch both reports for the counterfire. | Neither an old firing lock nor the visitor’s intent can carry across worlds. |

## The same pass over Greybox

Open [Guard drill](http://127.0.0.1:5199/?drill) with the [practice host](../HELION-STUDIO.md#try-an-escort) running. Keep the approach, weapon and timing fixed. Change only who guards the refinery.

| Guard | Greybox after the hit | Guard after the hit | Rolling Thunder after the pass |
| --- | --- | --- | --- |
| Nobody | 4 / 6 | — | 3 / 3 |
| Archer | 6 / 6 | 1 / 3 | 3 / 3 |
| Breakaway | 6 / 6 | 2 / 3 | 3 / 3 |
| Longshot | 6 / 6 | 1 / 3 | 2 / 3 |
| Skylight in Space | 4 / 6 | Unhurt | 2 / 3 |
| Skylight and Longshot | 6 / 6 | Skylight unhurt, Longshot 1 / 3 | 1 / 3 |

Breakaway’s armor costs the escort less health. Longshot can hit the bomber. Each Land escort keeps Greybox intact. Skylight can answer from Space but cannot intercept on Land. No guard completes the refinery’s shift. The [controlled comparison](../../scripts/helionPractice.test.mjs) tests these staged outcomes, including an interrupted build and a reset during approach. A live attack can miss or hit a different ship.

## Reading the fight from either coast

During aim, follow the solid shield line to the hull that could take the hit. A dashed arrow points back at the shooter. Leviathan can answer from Water while Skylight shields Spearpoint in Space. These shapes stay distinct in still, grayscale phone captures. When the grid goes dark both paths disappear. On impact the caption names the actual recipient and shows its hull change. Compare the [home crossfire](../../scripts/studio/helionField.mjs) and [away interception](../../scripts/studio/helionRaid.mjs) with `STUDIO_FIELD_SHOTS` and `STUDIO_HELION_RAID_SHOTS` set to capture directories.

The [touch comparison](../../scripts/studio/helionCombatTiming.mjs) against `c67aa99` found a mixed result. Median time from releasing Fleet to the first submitted draw with fresh targets went from 124 to 112 ms locally and from 342 to 344 ms with 80 ms added per detail read. Local lock time rose from 49 to 55 ms. Both versions made 17 reads per return without duplicates. These are four warm trips per setting in desktop Chrome with phone emulation and 4× CPU slowdown. Confirm on a physical phone before drawing conclusions.

## Following the empty berth

Return after a night away. If one known ship or installation is gone, look for its old layer in the log. **View Air berth** or **View Land pad** takes the pilot straight to that opening in the world. Try a replacement, or back out without spending a charge. The [return check](../../src/game/helionReturn.ts) needs a matching layout and a guarded home. Another order can claim the position while the log is open. In that case Helion leaves the choice with the pilot. A vacant pad alone tells us nothing about who fired.

Inspect the hull marked **Cover at risk** before accepting a bid. If another guard can still intercept, its callsign appears beside the price. After selling the last escort, follow **Replace guard** to the split amber shield. Tap the opening to try a design there. **Find escort** checks that same berth and compares offers in the currency of the sale. A different guild’s tokens have no implied exchange rate.

The [shipyard exercise](../../scripts/studio/shipment.mjs) follows a Breakaway guarding another Breakaway. Two earlier berths are empty. Check that the replacement uses the position recorded at handover and that both the delivery and the exposed ship are still reachable. An arrival leaves the post open until a guard is assigned. A cross-layer sale or missing position cannot mark a berth. These cues use the pilot’s retained receipts on this browser.

## The next studio session

Start with the shipbuilder pair in [First move](../HELION-STUDIO.md#first-move). Repeat the choice with the game running. A power cut keeps a posted guard in formation but prevents interception and counterfire. Check that **Grid offline** clears only after power returns. A stale reading should leave the decision open.

1. Ask a pilot to protect a mine while keeping Spearpoint alive. Repeat the same situation with Gambit online. Record the first object they inspect and whether they can name the ship at risk.
2. Give a builder an Air threat, then a Water threat, over the same Land refinery. Watch whether they choose another hull or ask for help. Have the caller explain what the crew actually contributed before submitting anything.
3. Give a trader the same group of waiting helpers twice, with one extra station connection on the second run. Can they name who gains enough power and who stays paused?
4. Give the returning pilot a damaged flagship and a quiet shore, then repeat with a visitor. Record whether the pilot can tell where the last attack landed and which world is at risk now.

Count a correct decision only when the pilot can explain its cost. Record intentional waiting separately. Run on a phone in portrait and landscape, with reduced motion and a controller pass. Human observations, sustained physical-device performance and a release decision remain open.

## How to reproduce the evidence

The [combat comparison](../../scripts/guardDrill.test.ts) checks the catalogue against field targeting across 16 pairs of layers and 48 escort choices. The [field](../../scripts/studio/helionField.mjs) and [two-phone crew](../../scripts/studio/helionRelay.mjs) tests use intercepted orders. The [helper forecast](../../scripts/replicantWait.test.ts) covers capped and changing shares. The [private depot](../../scripts/devnet/depot.mjs) starts with a hull in stock and verifies delivery, assignment and persistence independently. The [two-pilot handover](../../scripts/devnet/exchange.mjs) follows the last guard out of service. Verify the payment, the exposed flagship and the second pilot’s new hull. The [three-pilot exercise](../../scripts/devnet/duel.mjs) uses disposable accounts and isolated worlds.
