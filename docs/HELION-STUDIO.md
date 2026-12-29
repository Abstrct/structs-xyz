# Helion · Studio handoff

The [2027 roadmap](vision/ROADMAP.md) proposes a schedule. This handoff maps local work since `db2e3da` to each month. **All four human playtests and deployment remain open.** [After the first colony](vision/NEXT.md#what-to-try-next) sets out the next playtests. Follow the decisions from [a raid interrupted](vision/FRONTIER.md) to [the fight at home](vision/HOMECOMING.md) and [the last interceptor](vision/COVER.md).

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

For another choice, select **Last watts** in the practice menu. Greybox needs one step to refine Alpha. Lasersword needs one to extract ore. The colony has enough power for one. Compare the rigs, start either one and inspect the idle machine. **Reset** lets you try the other choice. Expect 150 W left and a 350 W gap for the other rig.

The practice host stages power and construction changes locally. Changing chapters resets these choices. The time skip, enemy departure and second landing are scripted. Use the private chain check below to test actual construction and mining.

For a separate rehearsal, choose **Practice** on the normal `/helion` title. Try Water against Longshot, the Land SAM launcher, add Leviathan, then try Land. The rehearsal leaves the story save alone. **Enlist** opens the actual signup path.

## Try an escort

With the shift preview running, open [Guard drill](http://127.0.0.1:5199/?drill) or select it from the scene list. You have a suggestion to build Archer. Before spending any power, choose **Test cover**.

1. Watch the incoming aircraft. Which ships can take the hit? Which can also shoot back? Pick Longshot and look for the difference.
2. Change the threat to **Land**. Breakaway approaches the same rig. Try Water and Space, then pick the attacking ship to cycle through the four approaches.
3. Use the arrow keys or a D-pad. Left and right cycle through the escorts. Up and down change the approach. Escape or B returns to **Test cover**. Pressing A here runs the comparison again.
4. Choose **Flyby** before posting anyone. Rolling Thunder hits Greybox. Wait for **Inspect** and check its health. The refinery was one step from finishing when the bomber arrived. Check whether that last step counted.
5. **Reset**. Use **Find cover → Build escort**, pick a design in the scene and build it. Construction takes a few seconds in this exercise. Select the finished ship and **Power up**. Pick it again and **Assign guard**. Check that the shield belongs to Greybox.
6. Try the same **Flyby**. Which ship took the hit? Who returned fire? Read the strip above the harbor while inspecting Greybox. It names the damaged unit, the ships that replied and Rolling Thunder’s remaining health. Reset between Archer, Breakaway and Longshot. The gun at Lookout is off for every flight. Only assigned guards can reply.
7. On a fresh run, assign Skylight in Space before building Longshot. Try the flight with Skylight alone, then with both guards. Check the health of Greybox and the bomber each time. The practice fleet has one Land berth. Other commands outside the guard exercise leave the rehearsal alone.

The [escort exercise](vision/COVER.md) uses weapon reach and interception rules. **Test cover** works from a live plan too. It never submits an order. **Flyby** appears only on this offline host. The [practice scenario](../scripts/studio/guardFixture.mjs) stages one successful hit and a withdrawal, regardless of whether the bomber takes return fire. The live game uses reported outcomes.

## The last escort

Start in a [disposable world](../scripts/devnet/README.md#independent-private-worlds) with `npm run test:devnet:handover`. The two pilots should be able to explain the same trade from opposite ends of the shipyard.

1. Reef has one guard on Spearpoint. Inspect Breakaway’s duty and compare the shipyard bid with leaving it on patrol. Choose **Prepare handover**. Cancel while it’s working. Who still protects Spearpoint?
2. Prepare again. Decline one review. A review can stay open while the guild changes the bid. Try accepting the old amount. The guard should remain at its post and the balances should stay put.
3. Review the new offer. Only **Retire and sell** should commit the sale. Reef receives 0.031 guild tokens and frees 75 W. The yard now carries the design in stock and draws 300 W more.
4. Reopen the depot. **Last guard sold** leads to Spearpoint. Select **Find cover** to compare replacements. Going there should never place an order.
5. Shoal buys from the same yard for 0.039. Inspect the delivery. It has full health and no duty. The old ship’s guard order belonged to Reef.

The [handover](../src/ui/economy/handover.ts) borrows the existing work budget. Closing the yard abandons the preparation. The [order review](../src/ui/economy/depotData.ts) checks the quote, the ship and the protected unit’s guard list again before dispatch and before signing. `npm run test:devnet:exchange` exercises prepared documents separately. Both cases use disposable pilots, local test balances and an isolated v0.24.0 chain.

## Play both sides of the alarm

After building the game, start `npm run preview:helion-frontier`. Open [the local rehearsal](http://127.0.0.1:5217/) in a fresh guest window. Look for **Offline practice** and **Restart**. This preview stages the raid and the interruption, intercepts the orders and blocks outside connections.

1. Launch for Rill. Pick Skylight and line up Spearpoint. When Lyra reaches Helion, read the red signal above the fight. It tells you how much of the extractor’s shift is at stake.
2. Open the signal. The sights release. **Visit rig** takes you to Lasersword, held at 2/3. **Rejoin raid** returns to Rill and lets you pick a fresh target.
3. Try **Recall**. Back out once, then commit to the return. Look for two ore and a visitor still over the harbor. A fleet arriving tells you who is present. It cannot tell you whether they have fired.
4. Pick a returning ship or use **Defend**. Aim at Lyra’s flagship. Watch the damage after each hit. You can return to the pier and choose another hull. After the last shot, inspect Lasersword. It is working on its last step. It still needs to finish.
5. **Restart** and choose **Stay**. Aim again. Break the flagship, finish the raid and check the ten ore back at Helion. Lyra is still there. Compare the health of your ships before choosing a defender. [Bringing the fleet home](vision/HOMECOMING.md) follows that decision into the crew and the shipyard.

After a build, `npm run test:helion-frontier` opens its own temporary preview and takes both routes in isolated guest profiles. The phone run uses touch input. The `Rejoin raid` control belongs to the game, so this rehearsal also tests the route back to the fight. See [Two fronts](vision/FRONTIER.md) for the six questions to ask after play.

For independent pilots, run the [private chain scenarios](../scripts/devnet/README.md). In `test:devnet:relief`, three pilots check a recall while the second fleet is still at home. In `test:devnet:fronts`, the raider spends part of the exchange at home. Check the damaged ship against both pilots’ readings before picking a new target. Then compare both ore balances after the raid.

## Follow a change across two screens

[Both shores](vision/BOTH-SHORES.md) maps a commander’s decision to the report the other player receives, the evidence behind it and the next action.

Use two guest profiles for the crew exercise. The [relay](../scripts/studio/helionRelay.mjs) supplies both pilots and a local guild. After building, run `STUDIO_DIST=dist STUDIO_SILENT=1 npm run test:helion-relay -- --power --escort`. The [private worlds](../scripts/devnet/README.md#independent-private-worlds) exercise actual game orders on disposable chains.

| Decision | What the other pilot can verify | What can change |
| --- | --- | --- |
| **Answer a power request** | Open **Watch** from the request. A current call takes the volunteer to the named rig on the caller’s world. **Return to call** keeps the conversation. | If the shift changed or the rig vanished, the visitor can still look around. No empty pad is selected. The visitor cannot start the machine. |
| **Route a feed** | The caller can check incoming power, the current share and the estimated balance without that feed. An open blue arc on the caller’s dock marks a rig ready to start. A running circuit closes. | A third pilot can dilute the share. A raid can still hold a step. The crew checks the shift separately for credit. A fresh reading replaces the previous estimate. |
| **Restart a rig** | With a verified delivery, the caller can start the named rig from the call. Follow the camera to that machine. If only one of two shifts can run, inspect the choice first. | Change station share, rig assignment or blockade before the tap. No order should survive a lost requirement. A start leaves the request open and only a credited step counts. |
| **Admit a pilot** | Compare the applicant’s home with the first matching help call and any depot losing cover at that station. After approval, reopen the confirmed posting and follow **Inspect depot** to the affected yard. | Change the caller’s load or depot stock during review. Check the new balance. A missing reading leaves the reserve unknown. A single yard link requires one verified outage. |
| **Rent power** | Check the seller’s depot when the bill starts. Check the receiver’s depot when supply ends. A connection can belong to a yard, even when its operator belongs to another guild. | Change the amount before the quote arrives. Then change the stock while a price is on screen. The previous offer must not spend anything. |
| **Pause a helper** | Watch the producer and the raider separately. Check the hull already under construction and the next order after power returns. | Work already accepted can finish. Power returning cannot resume a paused helper. |
| **Pick a target** | A cloaked ship keeps its callsign when you switch shooters. Inspect it to see which layer can lock it. | A fresh scan can clear a lock. A press held across a volley must never select the ship behind the animation. |
| **Return after a fight** | Open the ship log. Compare the hold, hulls, guards and power share. Use a recorded encounter to scout the other pilot’s current home. | A missing installation can be a scrap. A fuller hold can be mining. Only a confirmed encounter identifies an opponent. A new scout checks the current owner before offering an order. |

The incoming power check reads one page of at most 16 recent connections and verifies up to two candidate feeds against current ownership and station data. A blank result leaves the supplier unknown. The [yard check](../src/ui/economy/depotRisk.ts) reads up to 32 depots on the affected station when its share would fall. A partial list or inconsistent supply leaves depot power unverified. A warning predicts the effect of one decision at current stock levels. Another pilot can still change the outcome before settlement.

The [return watch](../src/game/helionReturn.ts) checks 64 recent transactions and shows up to eight encounters. A full or truncated page can trigger narrower searches for attacks and completed raids, plus fleet movements when a known visitor leaves the front of the queue or the player returns from a raid. Each search is limited to 32 transactions in the original absence. A confirmed loss of ore keeps a place in the three visible rows even after a second search. Older actions can still fall outside this window. A partial surface reading waits for the next complete layout. Replays never issue orders.

In [the withdrawal](../scripts/devnet/duel.mjs), Vela leaves without firing. Drop the first history response. The returning pilot can see that the queue changed and use **Check again** from the ship log. The retry should identify Vela, leave the hold untouched and offer no replay. Compare this to **intervention**, where the final shot belongs to Lyra and a new ship is already overhead. A search with no matches, an unavailable report and a partial report have different wording. None proves that last night was peaceful.

When testing a return, hold back the full colony reading while a faster event changes the hold or damages an escort. Reopening the game must preserve the pilot’s previous watch until the next complete reading. Test both a hidden tab and a reload. Drop just the station response too. The cargo comparison should still work, and the power panel should wait for a new reading before recommending a shutdown.

With a controller, open **Menu** on the live bridge, move down to **Destinations**, expand it and choose **Galaxy**. The first press must skip links inside closed sections. The [controller tour](../scripts/studio/padtour.mjs) takes this route to return to the hub row. From **Lab → Robot Helpers → Rules**, check the three build plans, then open **Read the program** for the Academy exercise. Changing a setting should keep the program open.

## First move

Run `npm run studio:helion-moments` to build the game and run all six automated perspectives. A passing run makes a single offline file at `studio/reports/first-move/index.html`. Its [twelve frames](../scripts/studio/moments.mjs) come from that build. No server, wallet, audio or account is needed to open it. For visual debugging, set `STUDIO_MOMENTS_DIR` to an existing local folder before the run to retain the source captures in a fresh subfolder.

1. Give the player the device and let them choose a role. Each role gets two separate scenes. The first choice cannot change the second scene.
2. Let them explain what they see. They can point to their next action, describe it, wait or say they are unsure. **Enlarge** keeps the proposed tap aligned to the picture, including on small phones. Avoid naming a control or coaching the decision.
3. Review both frames together. The mark records the location of a proposed tap. Ask what it would cost and who else would be affected. Waiting can be a good choice. Score the explanation separately from the response time.
4. Use **All roles** to pause after one answer and **Continue** to return to the second scene. **Save observations** downloads even an incomplete pair. The file includes the prompts, elapsed seconds, number of views, tap locations and observer ratings. Timing starts when the image loads and ends at the recorded choice. It includes any time spent speaking or zooming. When the player revisits an unanswered frame, the timer covers only the last viewing. Exclude repeats from first-impression comparisons. Save and reload between people to clear the in-memory notes. The sheet collects no participant names or account details and sends nothing.

Run `npm run test:helion-moments` to [check the sheet](../scripts/studio/momentsCheck.mjs) on desktop and in portrait and landscape phone views. It checks keyboard responses, taps on enlarged images after scrolling, marker positions, partial saves, resume and clearing the page. The test intercepts its own download. It leaves no observations behind.

These are stills. Compare the results with the same person's choices in the playable exercises. Test the [quarterly targets](vision/ROADMAP.md) with real play, especially the transition from practice to live orders.

## Both shores

Can two people agree on what just changed? This [second observer sheet](../scripts/studio/shores.mjs) pairs 28 stills from fourteen private games. In some pairs the camera changes pilots. In others it stays with the same commander until the decision plays out. Ask each person to explain the first view before revealing the second. Compare their predictions with what each pilot can actually do.

| Encounter | Listen for |
| --- | --- |
| The second visitor | A recorded kill and the threat still overhead belong to different moments. |
| The call from home | Checking home preserves the raid. Recalling the fleet ends it. |
| One load of ore | The empty hold and the chance to build a refinery belong to different pilots. |
| The missing shift | The last hit has already landed. Replaying it leaves the berth empty. |
| A quiet harbor | A gap in the reports leaves the cause unknown. The second reading shows a withdrawal. |
| Back to Lasersword | Orbit clears first. Nova inspects the extractor, starts mining and earns one credit. |
| An engine in the dark | Vela sees the extractor start. Work can begin under blockade, but the step cannot count until orbit clears. |
| An empty socket | The diamond means ready. Only the first lit socket confirms a credit. |
| A shot from behind | The new visitor took out the old one. Nova still needs to choose a target. |
| The open breach | The ore remains at Sundown until Vela finishes the raid. |
| Standing orders | A paused pilot can finish a ship already under construction. |
| The spare feed | Connecting power helps the caller. The next move belongs to the rig owner. |
| A place in Horizon | A recruit can have power to spare while the shared depot loses protection. |
| The last escort | The buyer gets a hull. The seller’s old guard assignment ends. |

Follow the [private world setup](../scripts/devnet/README.md#independent-private-worlds) and set `STRUCTSD` to the absolute path to v0.24.0. Run these commands in the same shell.

```sh
export STUDIO_PRIVATE_SHOTS=studio/reports/shore-captures
npm run test:devnet:studio
npm run studio:helion-shores
npm run test:helion-shores
```

Open `studio/reports/both-shores/index.html` offline. For a shorter capture, use `npm run test:devnet:studio -- --recheck --only=intervention,relief,fronts,night,withdrawal,return-shift,blockade,cancel-finish,live-intervention,manual-fronts,team,help-power,admission,handover` and `npm run studio:helion-shores -- --recheck`. All fourteen cases must pass in that run. The sheet copies only the named gameplay stills. Use the same tap, zoom and local save procedure as [First move](#first-move). Ask the players to repeat their decisions in a playable session before drawing conclusions about attention, timing or difficulty.

## Five seconds over the harbor

Run `npm run test:helion-layers` and open the generated `studio/reports/layers/index.html` locally. Choose **Phone** or **Desktop**, leave **Grayscale** on and press **Show a frame**. After five seconds name both ships’ layers, whether the escort can intercept and which primary weapons can reach Spearpoint. Use **Reveal** to check your answer. **Compare all four layers** opens the stills together. There are no sounds or network requests.

The [capture script](../scripts/studio/layerRead.mjs) uses the actual 3D guard preview. **Balanced flight** gives four matching and four mixed formations in random order. A second and third flight rotate the mismatches. **Same layer** isolates the four distinct horizons. **All formations** crosses each flagship layer with each escort layer. In a pair over the harbor, the higher ship appears above the lower one when the display has room. Read the individual ship badges. A square deck marks Land and a wake marks Water. The two hypothetical attackers stay constant. Longshot fires from Land into Air and Space. Leviathan fires from Water into Space and Water.

Ask about a third shot after the reveal. If Spearpoint dives into Water, can Breakaway answer Archer on Land? Archer can fire across the water, but its artillery prevents a reply. Breakaway can neither intercept that shot nor fire back. The order is legal and still costs charge. A later move into Land can make the assignment useful. The [guard checks](../scripts/guardDrill.test.ts) compare 64 guard positions against the field rules. The preview lists a layer if at least one weapon there can draw a reply. An individual shot can still bypass the guard.

Reverse the order of selection. The pier should stay under the tank and the ship should stay over the inlet. Look for **Assign guard** on a matching layer, **Assign counterfire** when the escort can only shoot back, and a subdued **Assign anyway** when neither helps yet. Cut the power. Both the recommendation and target should disappear. Restore it and make a fresh selection.

| Formation | What to look for | Threat |
| --- | --- | --- |
| Water · Hydra | Broken waterline and wake, harbor at eye level | Leviathan |
| Land · Breakaway | Marked rectangular footing on the quay | Neither |
| Air · Skimmer | Twin trails over a cloud deck | Longshot |
| Space · Skylight | Orbit line above the planetary limb | Both |

## Monthly review

| Month | Available locally and where to inspect it | Still needed before acceptance |
| --- | --- | --- |
| Jan | [Rig and camera return](../src/game/helionShift.ts) within the tab for up to 24 hours. A changed attempt marks the rig’s new shift. [Remember a rig](../scripts/devnet/remember.mjs) brings back a chosen machine after a missed day and a full browser exit. | Baseline all six journeys. Disconnect, swap commander and replace the rig mid-detour. Verify no old aim or pending click survives. |
| Feb | [Skippable Riptide](../src/game/riptide.ts), practice build and [watch or enlist](../src/screens/helion.ts). [Private chain test](../scripts/devnet/campaign.mjs) verified a fresh landing, both rigs, one ore and one Alpha. | Interrupt signup and observe an unaided first build, an accurate wait and a next-day return. |
| Mar | [Layer previews](../src/screens/helionField.ts), [movement](../scripts/studio/helionMove.mjs) and [two opposing pilots](../scripts/devnet/duel.mjs). Separate browsers saw the same hits at Sundown and a confirmed return to Morning Star. | Test recognition without sound or color on real devices. Verify first-time players can recover after losing a flagship. |
| Apr | [A private shutdown](../scripts/devnet/lookout.mjs) freed 600 W and cost 13 shield and the only gun. Returning to Greybox showed 400 W left after startup. Restoring Lookout reversed the change. | Test whether players recognize the newly exposed coast and remember to restore cover. |
| May | [Rental](../scripts/devnet/rental.mjs) covered purchase, routing, dilution, exit and supplier retirement against a private node. [Offer checks](../scripts/studio/delivery.mjs) reject changed terms. | Disconnect between purchase and connection, then confirm that another device can identify the missing feed. |
| Jun | [Two local phones](../scripts/studio/helionRelay.mjs) send and answer a named call. A [visiting pilot](../scripts/devnet/helpCall.mjs) watched a real shift advance without control of its owner’s rig and returned to the same request. | Two people on separate devices must find the right audience without coaching. Include an unanswered call. |
| Jul | [Guild invitations](../src/screens/helionGuilds.ts) compare rank and power. An [officer](../scripts/devnet/admission.mjs) handled a withdrawal, a changed grant, denial and approval across two active worlds. A [private pilot](../scripts/devnet/invitation.mjs) withdrew a request, rejected a revoked offer and changed guilds with the forecast power. | Have an officer on another device answer a new pilot. Check absence, changed rank and an expired call. |
| Aug | A [private helper](../scripts/devnet/helper.mjs) completed a single authorized build through a pause. A [Producer and a Raider](../scripts/devnet/helperTeam.mjs) faced a 300 W cap. The paused Raider finished an existing Gambit. Only the Raider’s two authorized messages advanced the three account sequences. [Group tests](../scripts/studio/helionHelpers.mjs) isolate one blocked actor among fourteen. | Exercise delegated actions, locked signing and a partially completed group on separate devices. |
| Sep | [Depot review](../src/ui/economy/depot.ts) shows guard loss, capacity, bid and currency. [Purchase from initial stock](../scripts/devnet/depot.mjs) rejects a changed price, follows the delivered ship into service and checks its guard assignment after reload. | In [the handover](#the-last-escort), verify that the original guard leaves the formation and the buyer receives a new hull. Ask both pilots who now needs cover. |
| Oct | [Repeatable shorelines](../src/gfx/helionShore.ts) and [surf](../src/core/audio.ts). Each commander can recall up to 32 [dated encounters](../src/game/helionMemory.ts) on this device. | Ask returning players to identify two worlds and distinguish a recorded encounter from a current threat. |
| Nov | A [private crossing](../scripts/devnet/campaign.mjs) survived a reload. The old world closed, the original flagship and five ore arrived and Greybox was built on the new shore. [Flight](../scripts/studio/helionCrossing.mjs) checks interruptions. | Compare a second real opening with an empty hold. Check that a returning player understands why another mine would be useful. |
| Dec | [Offline shift](../scripts/studio/helionShift.mjs) checks the detour, cancellation and staged landing at desktop and phone widths. | Run a real-calendar week, quiet return, multi-role crisis and second landing on reference devices. Rehearse rollback before rollout. |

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

## Six-player immersion review

The same world should give each player a useful move. These are findings from isolated browser playthroughs. The six players are test scenarios. Human comprehension still needs its own study.

| Perspective | Where play stopped | What to try now |
| --- | --- | --- |
| New commander | The most prominent arrival action opened another pilot’s world. The first exercise ended before the player could place a building. | Dive under the lock, put a mine on the practice pier and choose **Take command** after enlistment. A preview keeps the order queue empty. |
| Returning pilot | A friendly world offered a scouting run. Planet numbers obscured the destination. Earlier attacks had to be found in the general log. | Inspect Lyra over Helion, compare **Encounters**, then choose **View formation** for Mora and come back to the original mine. |
| Guild leader | A list of names and events made it hard to tell which call still needed a pilot. A reply could be mistaken for coverage. | Filter the calls by need and world. Check the withdrawal of a volunteer, inspect the affected colony and return to the same request. |
| Replicant builder | Controls filled the small screen before the first helper’s next action. | Inspect Kestrel, compare roles, pause a helper, decline a proposed transfer rule and check which work remains. |
| Energy trader | A rental could look like a fix even when the feed was disconnected. The power tools left the scene. | Start with Greybox, compare the delivered share with the missing 200 W, check existing feeds, then compare offers. From the supplier side compare commitments and loss of a feed. |
| Shipbuilder | A design selection could disappear between the depot and the fleet. Guard duty was hard to distinguish from the hull being sold. | Carry Breakaway to an open Land berth, inspect the defense that would be lost and decide whether to keep the escort. |

### Checks for each replay

- Ask who owns the fleet, where it is, what just happened and what decision follows. Pilot, world and machine names should answer those questions. Keep hull, price, time, yield, charge, power and capacity visible wherever they change the choice.
- Check an unnamed world, two identical ships and an expired report. Use a description when no name is available. A known association is enough to say **Mora’s world**. A visit alone cannot establish hostile intent.
- Record a machine before a trip and compare its state after returning. Restore the view and recheck the action. A changed pilot, asset, quote, lobby or authority must end a stale decision.
- Keep the private notebook separate from recorded exchanges. Test a return visit, a note edit, a note removal and a commander change. The game only offers a replay for a recorded shot.

## Verification and release

**Two tabs** · Queue a mining step and cancel it in the other tab while the first prepares to send. The second must wait for the first tab’s answer. Once cancelled, clear the history and change tabs. The rig should still offer **Finish** when the blockade lifts. Change the helper before sending. The old assignment must never earn a new signature. The [queue test](../scripts/queuePause.test.ts) also checks an interrupted handoff and a cancellation that arrives too late. The [work test](../scripts/work.test.ts) simulates a stalled save and a missed completion.

**Renderer coverage** · The production [material filter](../vite.config.ts) drops seven unused built-in shader programs. The lobby environment uses Lambert lighting. Keep Lambert alongside Standard and Physical. Clearcoat remains available. Three unused iridescence and transmission includes keep their registry keys with empty bodies. The build checks for references to the omitted features. [Shader tests](../scripts/shaders.test.ts) load the production registries and check retained programs, uniform names and nested shader includes. Restore the corresponding material and chunks before adding a new shading model, enabling shadow maps or using these optics.

**Browser evidence** · The [six profiles](../scripts/studio/run.mjs) share a set of desktop and phone playthroughs. Check the report from a single build for the current pass count. A player, guild response, market or order inside these Chrome fixtures is simulated. The controller checks use synthetic gamepad inputs. Neither test supplies a human success rate.

**Download budget** · The [budget file](../studio/budgets.json) measures the entry separately from every cold route and from the combined catalogue. Optional guides, pilot history, guard selection, the scout chart, providers and specialist stations load on demand. Check the guard and raid paths as well as their shared field before adding a new import. The combined allowance grew from 1,262 KiB compressed at `982d827` to 1,346 KiB at `a76543f`. The in-game sale, return search and reconnect changes share another 4 KiB across the catalogue, bringing the total to 1,350 KiB. The existing entry and play-path limits remain in force. The shipyard with handover preparation counts against the same 514 KiB limit as the depot. [Shader checks](../scripts/shaders.test.ts) protect the Three.js includes, preprocessor directives, loop expansion and token boundaries. The [optional Mastery games](../src/game/mastery/drills.ts) now share a single lazy download. Measure its first use separately from the shell.

**Build assumptions** · The [renderer plugin](../vite.config.ts) omits Three.js asset serialization in production. The game constructs those assets from local recipes and keeps the math types intact. The build checks for use of ObjectLoader and MaterialLoader. Revisit the plugin before introducing scene-file import, export or saved Three.js objects. Opening the crew drawer now brings the lobby entry, scout, escort and shift report with it. Only the first power check or officer decision loads its specialist controls. Helion’s menus share one on-demand stylesheet, separate from the two combat views. On a slow first visit to Planet, select Fleet immediately. The new view should wait for its controls, retry the sheet if it fails and respect the last destination.

**Private chain evidence** · A fresh pilot on disposable `structsd` v0.24.0 with the local guild previewed a land pad without queuing a build, placed Lasersword with one tap and inspected power. The pilot stayed on `/live` for three mining shifts, built Greybox and completed six refining shifts. The node confirmed one stored ore, then an empty hold and one additional Alpha. The second run checked visible step counts, the wait for the next shift and the absence of a second action on a credited day. The [private checks](../scripts/devnet/README.md#campaign-journey-on-a-disposable-devnet) use 24-second days. The separate campaign suite also exercises a Tank patrol and fleet arrival over another world.

The [crossing](../scripts/devnet/shifts.mjs) follows five ore to a new shore. The pilot cancels the first departure, then reloads during the one that goes through. Check the new refinery site and the lost buildings on the old planet. The [power rental](../scripts/devnet/rental.mjs) and [membership](../scripts/devnet/admission.mjs) cases follow a different kind of loss. A depot falls short while the hull is still in stock. The supplier’s 40 W shortage, the receiver’s 150 W shortage and the applicant’s 75 W warning are three separate decisions.

[Independent private worlds](../scripts/devnet/README.md#independent-private-worlds) check more than the opening campaign. The named battle over Sundown used separate Chrome profiles and two guilds. During the [power cut](vision/BOTH-SHORES.md#what-a-power-cut-looks-like-in-battle), a station officer reduced Nova’s share to 74.999 W. Vela lost aim before firing. The next shot landed without a counter. On restoring 75 W, Nova could answer. In [a cold return](../scripts/devnet/duel.mjs) Chrome exited before the final shot. The defender recovered the two missed events and the empty berth. A missing or incomplete history leaves only the observed changes. Both pilots saw damage on their respective machines and the node confirmed the withdrawing fleet at home. A second duel ended in the loss and rebuilding of the flagship. With ore aboard, both private pilots saw the same transfer after three mining shifts. The raider returned to a refinery plan. A third exercise took Vela from a firing lock over Sundown to defending Morning Star. Both clients saw a hit at home, and the returning flagship took counterfire. Sundown stayed intact. The signup service was a loopback fixture. The [two-phone relay](../scripts/studio/helionRelay.mjs) used a local chat server.

Run from the repository root with Node 24 and Chrome. To check the preview controls and network isolation, leave the server running and use `npm run test:helion-shift` in a second terminal. The following checks run independently of that server.

```sh
npm run typecheck
npm test
npm run studio -- --only=helion
```

### Arrive, reconnect and play through an outage

Use production builds on disk. Unset `STUDIO_URL`. Each check opens a disposable Chrome profile with a loopback host. Run them individually.

```sh
STUDIO_DIST=dist STUDIO_CPU_THROTTLE=4 STUDIO_DPR=3 STUDIO_FONT_MS=500 npm run test:helion-arrival
STUDIO_DIST=dist STUDIO_CPU_THROTTLE=4 STUDIO_DPR=3 STUDIO_FONT_MS=0 STUDIO_FONT_NETWORK_MS=1400 npm run test:helion-arrival
STUDIO_DIST=dist STUDIO_CPU_THROTTLE=4 STUDIO_DPR=3 npm run test:helion-handoff
STUDIO_DIST=dist STUDIO_CPU_THROTTLE=4 STUDIO_DPR=3 STUDIO_ROSTER_MS=40 npm run test:helion-roster
STUDIO_DIST=dist npm run test:helion-offline
```

* **First landing.** Set `STUDIO_FONT_NETWORK_MS` to delay the font files themselves and check controls after the typeface changes. Open `/live` and change pilots while holding a control. Watch for a world still showing the previous owner or a press that carries through the change. Repeat with `STUDIO_FONT_MS=0`. The delay holds the font promises at boot. To alternate two builds, use `STUDIO_DIST=before/dist:after/dist STUDIO_LAPS=3`. Use `STUDIO_DIAGNOSTICS=1` separately for nested timings of the first live frame, the first command and the next pilot's first draw. These stop at CPU submission.
* **Story to home.** Take My bridge from the title to Nova's harbor. Go back and repeat. Check both cameras' framing, first usable control, settled texture count and uploads of the homeworld artwork.
* **Busy sky.** During a refresh of 16,000 pilots and their fleets, two fleet movements arrive before the older pages finish. Check that the game keeps both movements through a reload with networking held. Inspect draw gaps alongside the time spent saving and restoring public data. Several measurements nest inside the same task.
* **Lost connection.** Start the story with an unrelated script still loading. Clear the HTTP cache and restart with the game host unavailable. Attempt a move to an unvisited view, then reconnect, visit the live guest view and try again without service. Verify the story resumes, the guest remains unable to issue orders and private reads bypass the shell. Drop styles alone, retry and press Back before styles arrive. Then lose the field controls on Home and go straight to Fleet. Both the shared controls and the orbit strip must work without reloading or sending an order. The same campaign must remain open. Retry once more and verify the live bridge layout. Repeat with the scripts unavailable. Add `STUDIO_ALT_DIST=next/dist` to deploy a second build on the same path. Check its new build stamp even when the JavaScript is unchanged.

### Repeat the busy shift

Run the [stability check](../scripts/studio/helionEndurance.mjs) twice against the same local production build, one browser at a time.

```sh
npm run build
STUDIO_DIST=dist STUDIO_SILENT=1 npm run test:helion-endurance
STUDIO_DIST=dist STUDIO_SILENT=1 npm run test:helion-endurance -- --phone
```

Each ten-minute run returns to the harbor after a blockade, two raid views and an alarm at home. Inspect `studio/reports/endurance/desktop.json` and `phone.json`. Compare resources at the same point in successive visits. The check fails on a lost rendering context, a blocked journey or missing measurements. A passing run can still miss the frame-time targets below. The phone view uses a desktop browser at mobile dimensions.

To investigate a hitch, run `STUDIO_DIST=dist STUDIO_SILENT=1 npm run test:helion-endurance -- --quick --control`. Append `--phone` to repeat at the smaller size. These write separate `-quick.json` reports.

- Compare browser animation callbacks during play with the two 15-second blank-page samples under `controls`. Stalls with the game unloaded warrant another run on an idle machine. Smooth controls on their own cannot isolate a GPU or script problem.
- Check visibility changes. For each of the eight largest gaps over 50 ms, compare the scenes on either side, the most recent render size and the time overlapping a browser long task. A gap can span a scene transition.
- Click timing runs from delivery of the click to the second animation callback. It excludes time spent waiting for the event to reach the page. Verify input to display latency separately on the device.
- Compare `minutes[].gaps` (animation timestamps) with `minutes[].late` (actual callback delivery over 50 ms). The callback can arrive late even when the timestamp advances normally. `lateCallbacks` retains the eight largest delivery delays, elapsed time since the last input and timing from overlapping long animation frames where supported. These timings overlap. Do not add them together.
- Look at the document, node and listener counts on successive returns to the same harbor. Some detached DOM is normal between browser collections. Run `STUDIO_DIST=dist STUDIO_SILENT=1 npm run test:helion-endurance -- --touch --quick --pins` separately to check retention. It makes five trips, holds only weak references to Planet buttons and asks the disposable browser to collect garbage before timing starts. All retired buttons must become collectible. Repeat without `--touch` for the desktop check.

### Play through a hit on a phone

Use a local production build. Run one browser at a time and keep the desktop otherwise idle.

```sh
STUDIO_DIST=dist STUDIO_SILENT=1 npm run test:helion-recovery
STUDIO_DIST=dist STUDIO_SILENT=1 STUDIO_CPU_THROTTLE=4 STUDIO_DPR=3 STUDIO_LAPS=5 node scripts/studio/helionCombatTiming.mjs
```

The recovery check rotates the view during counterfire, switches the page out of sight and forces WebGL to restart. A finger held on the rig before the restart must never select a new position. A hit during the interruption must survive recovery even when the next scan trails the fighting. Hold the rig’s final reading across a blackout and again across a tab switch. Only a new press can start the mine. Repeat the combat checks as a spectator with reduced motion.

The timing run measures from touch release through the first frame submitted with the requested change. Inspect the dispatch delay, time to click, handler cost and frame time separately. Keep results from the same browser, render scale, emulated display density and CPU setting together. These measurements end before the GPU finishes and the screen presents the frame. Verify the feel on a physical device before making a mobile performance claim.

### Compare two builds

Use `STUDIO_RTT_MS=80` with the combat timing command to add 80 ms to each individual rejoin read. Look at `rejoinReads` for the number of reads, peak concurrency, duplicate requests, time until the alarm and time until the formation is ready. The exercise replaces damaged ships between laps and changes one surface defense. The defending pilot’s station supplies the last 175 W needed for a response. Rejoining also reads that station. Expect one fresh reading, no duplicate addresses and at most six requests in flight. A new pilot report decides which station counts. Changing stations can discard a speculative reading, and a missing or late supply report leaves defense power unknown. A cached target, a premature lock or a network write fails the run.

For a separate diagnostic pass, set `STUDIO_DIAGNOSTICS=1`. Check resource creation and disposal per lap, the first draw and impact in each phase, and time spent laying out controls. The measurements overlap. Disable diagnostics again for the timing comparison.

For paired combat timings, send each run’s JSON to its own file. Here `before/dist` and `after/dist` are two local production builds.

```sh
export STUDIO_SILENT=1 STUDIO_CPU_THROTTLE=4 STUDIO_DPR=3 STUDIO_LAPS=20 STUDIO_RTT_MS=80
STUDIO_DIST=before/dist node scripts/studio/helionCombatTiming.mjs > before.json
STUDIO_DIST=after/dist node scripts/studio/helionCombatTiming.mjs > after.json
npm run studio:helion-compare -- before.json after.json --combat
unset STUDIO_CPU_THROTTLE STUDIO_DPR STUDIO_LAPS STUDIO_RTT_MS
```

Repeat the pair with `STUDIO_VISITORS=2` on both runs. Iris arrives behind Nova over Rill while Lyra threatens Nova’s home. The escort’s health changes during every trip. The first selectable formation must show the new health, the correct fleet order and power for both visitors. Iris and Vela draw from the same station. Expect three pilot reads, three fleet reads, one station read and at most six simultaneous requests. The comparison rejects pairs with different visitor counts.

The two alarm readings answer different questions. The first measures how quickly a new threat appears during combat. The second starts when the player taps **Fleet** with an existing threat at home. Check when the alarm reappears and when fresh targets become available. Both timings end at frame submission. Add `--json` for measured fields only. The comparator rejects instrumented runs and mismatched test settings.

Use the same current harness, host, browser, GPU backend and viewport on both builds. Set `STUDIO_DIST` to each production directory in turn. Use a fresh output folder for each build. This example writes the candidate measurements.

```sh
export STUDIO_DIST=dist STUDIO_SILENT=1 STUDIO_ENDURANCE_DIR=studio/reports/after
npm run test:helion-endurance -- --control
npm run test:helion-endurance -- --phone --control
npm run test:helion-endurance -- --quick --profile
npm run test:helion-endurance -- --phone --quick --profile
npm run studio:helion-compare -- studio/reports/before studio/reports/after
```

The [comparison](../scripts/studio/helionCompare.mjs) accepts either pair separately. Add `--json` to emit only measured fields. Keep the two long runs free of instrumentation. The [optional profiler](../scripts/studio/sceneProfile.mjs) counts five complete laps, including the opening visits. Compare hull fittings, buffers, programs and bytes uploaded per rendered frame. The live world can keep up to eight detached hulls. Leaving the voyage clears them. Use the long run to check that the retained set stays bounded.

To put the page under CPU pressure, repeat both profiles with `STUDIO_CPU_THROTTLE=4` and `--control`, using separate output directories. This leaves the host GPU in place. For touch input at phone size, use `--touch` in place of `--phone` on both builds. Both modes write the phone report, so give touch its own directory. The comparison rejects mismatched input modes. With 20 or fewer clicks in a phase, the reported p95 is its slowest sample. Compare elapsed time and the number of pauses per thousand callbacks before comparing counts.

Inspect the first trip to orbit separately. The renderer can prepare a confirmed destination before the pilot opens the field. The [projection check](../scripts/helionProjection.test.ts) separates sky upload, shader compilation and terrain generation across main views. A reflection skips this work. Switching pilots or losing the WebGL context invalidates the prepared destination. The [harbor exercise](../scripts/studio/helionLife.mjs) forces a context loss with models offscreen. Check that the fleet, labels and release of cached resources survive recovery. Run it separately from the timed comparisons.

Each profiled phase retains its eight most expensive frames in `slowest`. Sort by `elapsed` to include work triggered directly by a tap between draws. Read the timings as nested calls. A tap or update can include a paint, which can include layout and labels. A draw can include sky upload or globe preparation. Adding every column would count the same work twice. Compare the times with `lateCallbacks` to locate browser delays outside the measured functions.

For repeated first visits, run one lap per fresh browser profile. Give each trial its own `STUDIO_ENDURANCE_DIR`.

```sh
STUDIO_DIST=dist STUDIO_ENDURANCE_DIR=studio/reports/opening-1 STUDIO_CPU_THROTTLE=4 npm run test:helion-endurance -- --touch --opening
```

In `phone-opening-profile.json`, read `profile.arrival`. Both `firstDrawMs` and `targetsMs` start at delivery of the Fleet click. The first stops when the orbit view draws, the second when the defender’s flagship label is visible. `lockMs` starts at the target click and ends with a draw that has Fire enabled. All three end at CPU submission. This run uses a local defender, never presses Fire and excludes the delay before the browser dispatches the click.

Use `npm run studio:helion-compare -- studio/reports/opening-1 studio/reports/opening-2` to compare two visits. The **first orbit** row lists all three clocks. The table of frame gaps uses the timestamps supplied by the browser. **Callback arrivals** measures when the game actually received each callback. A 17 ms frame interval can accompany a 70 ms wait for the callback. Read the total, then the count after the first minute to separate an opening hitch from a problem that persists. The detailed list keeps the eight longest delays. The total includes every delay over 50 ms.

The `choice` phase includes the home alarm, a look at home and the return to enemy defenses. The comparison breaks out four rows from `frontSwitches`. Each covers callbacks from the indicated click up to the next click. These rows overlap the phase totals. Older reports leave them blank.

| Click | What to check |
| --- | --- |
| `home-alarm` | The comparison opens and clears the previous shot. |
| `raid-home` | The threatened rig comes into view. |
| `tab-fleet` | The raid opens again with fresh targets and no selected attacker. |
| `raid-surface` | Shieldwall, Observer and the cannon appear together before the next pick. |

At 4× CPU slowdown, compare the worst gap on `raid-surface` with the worst gap and click time in `orbit`. Helion prepares the first page of scanned installations over several frames in orbit. Check both transitions so that speeding up the return never costs the pilot a slower first lock. A quick tap should finish the same models immediately, with their normal shading and pick areas.

The [roster check](../scripts/helionCrowd.test.ts) uses 16,000 synthetic pilots and counts full scans. The [refresh checks](../scripts/empireRefresh.test.ts) cover overlapping requests and late replies. Neither simulates thousands of connected browsers. To run the screen and controller tests without a public endpoint, use `STUDIO_OFFLINE=1 STUDIO_SILENT=1 STUDIO_JOBS=1 npm run studio -- --only=build,cert,playtest,padtour`.

### Release checklist

- **Automation** · Keep `studio/reports/index.html` and `studio/reports/helion.json` with the build. Check each role for failed or pending fixtures. See the [runner](../scripts/studio/run.mjs), [CI](../.github/workflows/ci.yml) and separate [persona lab](PERSONAS.md) for coverage.
- **Human targets** · Recruit separately, obtain consent and omit identities, chat and keys from reports. Q1 targets 8/10 first-timers moving intentionally within 60 seconds and identifying the live boundary, plus 8/10 naming layer and threat from a five-second still. Q2 targets 8/10 buyers explaining delivery and restoring service or identifying the blocker, plus 4/5 pairs finding the right audience and call. Q3 needs a four-role crew night and every operator to explain pause scope. Q4 needs a real-calendar cohort, 8/10 explaining the changed opening and everyone identifying departure losses.
- **Devices and access** · Nominate a desktop and lower-end phone. Measure ten busy minutes against 60 and 30 fps respectively, including frame spikes, input delay and heat. Test 320 px touch, both orientations, keyboard, physical controller, larger text, screen reader, reduced motion, low quality and reconnect.
- **Release** · Live checks require authorized test accounts, guild sessions and a verified network version. Plan an opt-in rollout with [deployment access](CI-AND-DEPLOY.md) and rollback per journey. Stop on a wrong actor or audience, unintended order, unauthorized grant or transfer, misleading payout or unexplained loss.
