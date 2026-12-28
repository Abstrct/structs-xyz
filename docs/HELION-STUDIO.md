# Helion · Studio handoff

The [2027 roadmap](vision/ROADMAP.md) proposes a schedule. This handoff maps local work since `db2e3da` to each month. **All four quarterly playtests and deployment remain open.**

## Play the shift

From the [project root](../README.md#run-it), install dependencies with `pnpm install --frozen-lockfile` if needed. Rebuild after changing the game. The preview reads `dist/`.

```sh
npm run build
npm run preview:helion-shift
```

Open [127.0.0.1:5199](http://127.0.0.1:5199/) in a fresh guest window. Look for **Offline practice**. The [preview host](../scripts/studio/raidPreview.mjs) blocks external connections and the [practice commander](../scripts/studio/landfall.mjs) intercepts orders. **Next** loads a [staged scene](../scripts/studio/shiftFixture.mjs) without settling orders, sending chat or paying Alpha.

![Nova has two ore, a dark fifth-step refinery and Lyra in orbit. The three choices are to inspect Lyra, fight or manage power.](helion-shift.jpg)

1. **Blockade** · Open **Manage power**. Greybox is at 5/6 and 200 W short. Open **Ask the crew → Coverage**, then return to the rig. Try **Manage power → Lookout → Switch off**. The harbor loses its cannon and 13 shield. Lyra stays in orbit.
2. **Clear orbit** · Power is available and the visitor has left. Check whether Greybox is online and whether the last step counted.
3. **Last vein** · Choose **Review departure**, then **Explore new world**. Name the unfinished work and cargo, then cancel. Staying is a valid choice.
4. **New world** · With two ore aboard, choose **Plan refinery** and select a Land pad. Tap **Build Greybox** to put the site under construction. Pick **04 · Empty hold** from the scene list and compare the recommended first build.

The practice host stages power and construction changes locally. Changing chapters resets these choices. The time skip, enemy departure and second landing are scripted. Use the private chain check below to test actual construction and mining.

For a separate rehearsal, choose **Practice** on the normal `/helion` title. Try Water against the SAM, add Leviathan, then try Land. The rehearsal leaves the story save alone. **Enlist** opens the actual signup path.

## Five seconds over the harbor

Run `npm run test:helion-layers` and open the generated `studio/reports/layers/index.html` locally. Choose **Phone** or **Desktop**, leave **Grayscale** on and press **Show a frame**. After five seconds call out Spearpoint’s layer, whether its escort can intercept and which primary weapon can reach it. Use **Reveal** to see the answer. **Compare all four layers** opens the stills together. There are no sounds or network requests.

The [capture script](../scripts/studio/layerRead.mjs) uses the actual 3D guard preview. Each escort shares the flagship’s layer. The two hypothetical attackers stay constant. A Land SAM reaches Air and Space. A Water Leviathan reaches Space and Water. The [catalogue](../src/data/catalogue.ts) determines the answers. This is a readability test. It does not measure a stranger’s first attempt until someone runs it with them.

| Formation | What to look for | Threat |
| --- | --- | --- |
| Water · Hydra | Broken waterline and wake, harbor at eye level | Leviathan |
| Land · Breakaway | Marked rectangular footing on the quay | Neither |
| Air · Skimmer | Twin trails over a cloud deck | SAM |
| Space · Skylight | Orbit line above the planetary limb | Both |

## Monthly review

| Month | Available locally and where to inspect it | Still needed before acceptance |
| --- | --- | --- |
| Jan | [Rig and camera return](../src/game/helionShift.ts) within the tab for up to 24 hours. A changed attempt marks the rig’s new shift. | Baseline all six journeys. Disconnect, swap commander and replace the rig mid-detour. Verify no old aim or pending click survives. |
| Feb | [Skippable Riptide](../src/game/riptide.ts), practice build and [watch or enlist](../src/screens/helion.ts). [Private chain test](../scripts/devnet/campaign.mjs) verified a fresh landing, one build and mining credit. | Interrupt signup and observe an unaided first build, an accurate wait and a next-day return. |
| Mar | [Layer previews](../src/screens/helionField.ts), [raid groups](../src/screens/helionRaid.ts), [guard, counter and receipt tests](../scripts/bridgeFight.test.ts) and [eight device stills](#five-seconds-over-the-harbor). | Replay a loss after replacing the hull. Test silent grayscale recognition with players. |
| Apr | [Power & support](../src/screens/helionSupply.ts) compares loads. Lookout frees 600 W at the cost of 13 shield and cannon fire. | Check stale readings and actual protection after a deliberate shutdown. |
| May | [Offer and allocation checks](../src/ui/economy/deliveryReview.ts) and [delivery fixture](../scripts/studio/delivery.mjs) cover disconnected rentals, exit fees, changed rights and prices. | Reload after payment and connect the feed. Verify actual share, activation and supplier commitments against the network. |
| Jun | [Guild calls](../src/game/helionCrew.ts) bind replies to the original lobby event. [Tests](../scripts/helionCrew.test.ts) use a stub. | Two people on separate devices need to send, answer and find the same call. Confirm the rig outcome independently. |
| Jul | [Coverage and Members](../src/screens/helionCrew.ts) list recent calls, sightings and requests. [Order review](../src/wallet/orderReview.ts) rechecks authority. | Test absent leaders, changed rank and withdrawn volunteers. Check that an expired call leaves the [guild chart](../src/game/helionDispatch.ts) on both devices. |
| Aug | [Helper previews](../src/game/replicantPlan.ts) and [pause tests](../scripts/helionReplicants.test.ts). Fresh settings leave standing orders and delegation off. Existing settings carry over. | Test one authorized helper first. Verify actual grants, recurring transfers and a partial failure with a locked signer. |
| Sep | [Depot review](../src/ui/economy/depot.ts) shows guard loss, capacity, bid and currency. [Tests](../scripts/depot.test.ts) reject changed hulls. | Sale proof still comes from `structsd`. Verify support, bid expiry, retired hull, stock and vault payment before claiming a sale. |
| Oct | [Repeatable shorelines](../src/gfx/helionShore.ts) and [surf](../src/core/audio.ts). Each commander can recall up to 32 [dated encounters](../src/game/helionMemory.ts) on this device. | Ask returning players to identify two worlds and distinguish a recorded encounter from a current threat. |
| Nov | [Departure and arrival](../src/game/voyage.ts) account for unfinished work and cargo. [Tests](../scripts/voyage.test.ts) compare openings. | Interrupt a real transition. Reconcile the fleet, hold, abandoned sites and second build after reconnect. |
| Dec | [Offline shift](../scripts/studio/helionShift.mjs) checks the detour, cancellation and staged landing at desktop and phone widths. | Run the full week, quiet return, multi-role crisis and second landing on reference devices. Rehearse rollback before rollout. |

## Team briefs

The first pass used specialist agents in waves. Creative direction and UI design reviewed what players could infer from the field. The game design lead and copywriter worked on the rehearsal. The 3D engine, terrain and model designers worked on the layers, coast and machinery. UI engineering worked with the chain and Guild API specialists on power, calls, helpers and sales. The project manager and technical writer mapped the handoffs. The QA lead, pilot and operator testers and private chain tester challenged those paths from six player perspectives.

For the next playtest, start with one player decision, agree on the evidence with the relevant protocol expert, then split scene, controls and copy. Bring the integrated build to QA every two weeks. Keep existing routes available during review.

| Role and review surface | Deliverable | Exit check |
| --- | --- | --- |
| Visionary / creative director · [bridge](../src/screens/voyage.ts) | Direct one uninterrupted playthrough. Give a candid keep, cut or “burn it down” verdict on each detour. | The world is the interface. A player touches the affected thing, sees the consequence and can get back. Cut ceremony while keeping deliberate review of cost, grants, publication and loss. |
| Game design lead · [rules](vision/RULES.md) | Write a small decision table with legal actions, cost, delay and failure. | Holding, acting and retrying each have an observable outcome. A preview earns nothing. |
| Project manager · [calendar](vision/ROADMAP.md#twelve-playable-monthly-builds) | Record owner, dependency, build, evidence and open blocker per month. Schedule one real handoff monthly. | Each quarter has a recorded decision to proceed, narrow scope or hold, with a recovery route. |
| 3D engine developer · [field](../src/gfx/voyageField.ts) | Supply a camera and picking regression test plus frame timings. | Picking survives resize and reduced motion. Replacing a scene releases resources and stays within [budgets](../studio/budgets.json). |
| UI developer · [bridge](../src/screens/voyage.ts) | Deliver the scene action, list equivalent and a test for stale state. | A double tap, actor change or reconnect cannot repeat an order. Focus returns to the source. |
| UI designer · [field controls](../src/styles/helionField.css) | Show the same choice at 320 px and desktop in color and grayscale. | Layer, allegiance, reach and focus remain distinct with sound and motion off. |
| Terrain designer · [bay](../src/gfx/helionBay.ts) | Pair orbit and harbor views of two worlds and extend the [shore test](../scripts/helionWorld.test.ts). | Revisits match. No coastline hides the shipping channel, pads or attack line. |
| Model designer · [hulls](../src/gfx/hull/recipes.ts) | Produce a four-layer contact sheet of one flagship and escort. | Silhouettes and waterline or footing survive low quality. A preview leaves the real hull in place. |
| Technical writer · [field guide](HELION-FIELD.md) | Document entry, return, recovery and evidence for each changed journey. | A fresh reader can reproduce it and tell practice, observation and command apart. |
| Game copywriter · [reports](../src/game/voyage.ts) | Supply short action, wait, refusal and receipt lines for the same event. | Name the actor and cost. Never credit a volunteer for a coincident change or promise an unconfirmed payout. |
| QA / testing lead · [studio](STUDIO.md) | Attach a failing reproduction, fixed run and device results to the build. | Retest the original failure, cancellation and one adjacent route. Record skipped checks explicitly. |
| `structsd` expert · [delivery checks](../src/ui/economy/deliveryReview.ts) and [depot](../src/ui/economy/depotData.ts) | Compare deployed keeper rules, signer rights and resulting state on a [private devnet](../scripts/devnet/README.md). | Verify allocation versus player connection rights, helper grants and sale support at the target version. |
| Guild API expert · [session](../src/guild/session.ts), [Matrix](../src/chat/matrix.ts) and [send](../src/ui/watch/chat.ts) | Trace sign-in, lobby audience, original event and reply with two accounts. | Switch guild or expire the session during review. No post crosses rooms. Chain authority is checked separately. |

## Six specialist playtests

Give each tester only the task. Record the build, device, input, first unaided action, time, wrong assumptions, forced exits and next-day recall. Capture one anonymized result per row with the expected and observed outcome. A deliberate refusal can pass.

| Tester | Task | Evidence to collect |
| --- | --- | --- |
| [New commander](../scripts/studio/helion.mjs) | Save Spearpoint and find the first live build. | Time to first deliberate move and the exact point where orders become real. |
| [Returning pilot](../scripts/studio/helionField.mjs) | Inspect the visitor, preview a dive, then protect or expose the hold. | A still marked with the legal threat and the escort that can intercept. |
| [Guild leader](../scripts/studio/helionOperators.mjs) | Find an unanswered call, lose a grant and revisit a membership request. | Correct audience, expiry, volunteer status and blocked decision. |
| [Replicant builder](../src/screens/ops.ts) | Compare three roles, pause a group and reload. | Per-helper result, who can still act and which jobs already left. |
| [Energy trader](../scripts/economy.test.ts) | Connect a 1 kW feed to four equal, uncapped connections on an otherwise empty station. Add a fifth. | Four shares deliver 225 W each, leaving 25 W spare at Greybox. Five deliver 180 W each, leaving a 20 W deficit. |
| [Shipbuilder](../src/ui/economy/depot.ts) | Compare the last guard with a funded bid that changes during construction. | Lost cover, currency and a fresh quote or a decision to keep the escort. |

## Verification and release

**Browser evidence** · All 11 scenarios passed across six profiles in the integrated browser run. Follow-up runs covered the landing race, revised first-build guidance, a change of cargo, the ship link, offline shutdown and construction. These checks use Chrome with synthetic players. They provide no human success rate.

**Download budget** · The [budget file](../studio/budgets.json) allows 36 KiB more across the entire catalogue and tightens the entry from 392 to 368 KiB gzip. Existing game route limits are unchanged. The local build measured 361 KiB for the entry, 473 for the bridge, 513 for the interactive field, 533 for the full raid and 1,261 overall. The raid and overall limits have very little room left. Keep detailed tools off the initial path and measure each route again before adding more.

**Private chain evidence** · On a disposable `structsd` v0.24.0 network with the local mock guild, a new player opened the bridge during landing with the flagship already assigned. Previewing the first land pad queued nothing. One tap built Lasersword. The node confirmed the site and the first mining credit after a visit to Support. Separate campaign runs refined one Alpha, prepared a Tank for patrol and verified fleet arrival over a second world. See [private test instructions](../scripts/devnet/README.md#campaign-journey-on-a-disposable-devnet) for `npm run test:devnet:helion` and `npm run test:devnet:campaign`. These checks use accelerated days and disposable identities.

Run from the repository root with Node 24 and Chrome. To check the preview controls and network isolation, leave the server running and use `node scripts/studio/shiftPreviewCheck.mjs` in a second terminal. The following checks run independently of that server.

```sh
npm run typecheck
npm test
npm run studio -- --only=helion
```

- **Automation** · Keep `studio/reports/index.html` and `studio/reports/helion.json` with the build. Check each role for failed or pending fixtures. See the [runner](../scripts/studio/run.mjs), [CI](../.github/workflows/ci.yml) and separate [persona lab](PERSONAS.md) for coverage.
- **Human targets** · Recruit separately, obtain consent and omit identities, chat and keys from reports. Q1 targets 8/10 first-timers moving intentionally within 60 seconds and identifying the live boundary, plus 8/10 naming layer and threat from a five-second still. Q2 targets 8/10 buyers explaining delivery and restoring service or identifying the blocker, plus 4/5 pairs finding the right audience and call. Q3 needs a four-role crew night and every operator to explain pause scope. Q4 needs a real-calendar cohort, 8/10 explaining the changed opening and everyone identifying departure losses.
- **Devices and access** · Nominate a desktop and lower-end phone. Measure ten busy minutes against 60 and 30 fps respectively, including frame spikes, input delay and heat. Test 320 px touch, both orientations, keyboard, physical controller, larger text, screen reader, reduced motion, low quality and reconnect.
- **Release** · Live checks require authorized test accounts, guild sessions and a verified network version. Plan an opt-in rollout with [deployment access](CI-AND-DEPLOY.md) and rollback per journey. Stop on a wrong actor or audience, unintended order, unauthorized grant or transfer, misleading payout or unexplained loss.
