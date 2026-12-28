# Playing in the 3D world

Open **My bridge**, **Watch live** or `/live`. Imagine you have enough power for one more extractor. You pick a pad on the pier, see the extractor take shape and check the power left over. Then a visitor reaches the front of the queue. Do you send your escort to protect the extractor, cover your flagship, or risk a shot at the visitor?

Tap **Build** once to start. The hologram stays on its pad while the crew prepares the site. Tap it to see **Orders**. Once construction is underway, the machine shows **Building**.

This example uses an isolated test commander. In play, the fleet, ore, visitors, weapons and available actions come from the current world. A visiting pilot might never attack.

![Hardshell under construction on the chosen pad with three other sites available](helion-hardshell.jpg)

## Watch the harbor

In **Fleet**, compare the same flagship on Water, Land, Air and Space. A single-layer formation gets a matching horizon. The waterline breaks into ripples, the quay has painted footings, paired trails hang over the cloud deck and an orbit ring tracks Space. Mixed formations keep a wide overview. Read the marker on each hull to check its own layer. A ship and its guard can occupy different layers, which can cost you the interception. Try the [five-second exercise](HELION-STUDIO.md#five-seconds-over-the-harbor).

On an active planet, open **Bridge menu → Watch harbor**. Drag to orbit, pinch or scroll to zoom and press **R** to recenter. Tap once, press **H** or press **Esc** to bring back the controls. You can then select a passing ship or a machine. Hovering over a hull slows the patrol for picking.

![The extractor feeds its skip, the refinery vents and two home ships cross the channel](helion-patrol.jpg)

**During a shift**, look for a cyan pilot light on a ready rig. Once a step starts, the extractor reels turn and the cutter throws ore into the skip. The refinery lights its furnaces in sequence, cycles coolant through the tanks and vents steam. The lamps on each pad show reported progress. A mint strip marks today's credit. A stroke of the cutter earns nothing on its own.

**Look up** to see up to two visible, operational ships from your home fleet on patrol. They leave when the fleet sails. The flight path illustrates presence. Check **Fleet** to see actual defense assignments.

![A visitor approaches from the right. The patrol turns, searchlights sweep the water and striped gates cover both rig outlets.](helion-watch.jpg)

**When a visitor arrives**, the lights turn red, the tram stops, searchlights sweep the channel and the patrol turns to face the approach. A radar contact stands in for an unidentified hull. Stripes across a working rig mean submission is blocked. Watch for the gates to clear as the patrol resumes. An arrival alone tells you nothing about the visitor's intent. Select the contact to investigate.

**When the grid fails**, the cutters, exhaust and patrol stop. Old rig reports cannot start a new animation. **Reduce motion** holds the scene still while preserving the warning colors, gate markings and formation.

These images use a local test commander. [Live readings](../src/game/helionLife.ts) drive the same scene in play. Run `npm run build` and `STUDIO_DIST=dist npm run test:helion-life` for the [isolated browser playthrough](../scripts/studio/helionLife.mjs). With Chrome and FFmpeg installed, `STUDIO_DIST=dist npm run reel:helion-life` records a silent preview in `studio/reports/helion-life.mp4`.

## A battle over home

Follow **Now**, watch the harbor or aim at a ship in home orbit. When a confirmed attack reaches the bridge, look for the muzzle flash. Cyan fire comes from home. Amber fire comes from the visiting fleet. The label above the action names the weapon when the attack record identifies it.

**Read the shot.** A guided missile curves toward its target. An Archer shell climbs out of the barrel and drops onto the firing line. Look under a banking bomber for the falling plasma bomb. A fighter on an attack run closes the distance behind a fan of tracers. Watch for the final hit before counting the damage.

![A Skylight crosses in front of the flagship and catches an incoming missile over the refinery](helion-block.jpg)

**Keep your view.** The camera brings both sides into frame and follows the shot. It returns to your previous view after the exchange. Drag or zoom during the action to keep a new harbor angle. The targeting board remembers its own angle. If you turn your phone while holding the screen, lift your finger and start a new gesture. The exchange keeps playing.

**Watch who moves.** A guard crosses the line of fire and a shield forms around it. The guard can take damage even if its charge is untouched. A ship that evades ducks clear and the shot carries on past it. A shield over a building means planetary defenses stopped the shot.

**Follow the barrels.** If the battery answers, a lone Lookout turns and lifts or lowers its guns to follow the attacker. If several cannons could have fired or the original turret is gone, the shot comes from offscreen. A replacement stays out of the replay.

![A Breakaway tank rolls in front of a Longshot launcher to intercept a shell from an Archer](helion-armor.jpg)

**Follow the fight down to the quay.** A tank can roll across the service road to protect a launcher. Look past the pier for the wakes of ships trading fire. A cruiser can hit an extractor from the water and take a shot from the planetary battery in return. Combat positions illustrate the exchange. Check the fleet’s current defense assignments before moving a guard.

**Watch what survives.** A hit knocks a flying ship off course. A destroyed hull breaks apart. The ship it saved can fire straight back. At half health or less, a patrolling ship trails smoke and a damaged installation burns. Bring the controls back with **H** or a tap to see the names and reported damage.

**Check your escort.** Once the fleet updates, tap the red HP marker on a wounded guard. You can see who it protects and decide whether to change the assignment. Select **Now** to return to the harbor. An online rig in critical condition also shows its remaining HP in red in place of step progress. Select it to review its defenses.

![Skylight at 1 HP in the harbor, its assignment protecting Spearpoint and the later loss in the ship log](helion-escort.jpg)

**Look for the target on the pier.** The harbor has three inspection pads. A machine under fire can take a pad even if it was outside your view. If it falls, the wreck stays on its foundation as the cannon answers. **Now** follows surviving machines while the colony catches up. Check **Build** for an actual opening. Replaying the attack shows the original target, even if you have rebuilt there.

**Check orbit after a kill.** If the visitor’s flagship goes down, its fleet can still be in the queue. A radar contact takes the ship’s place until the fleet moves on or a replacement arrives. Wait for the gates to open before submitting work.

**Replace a lost guard.** A fallen escort leaves the patrol and its flagship’s guard count drops. In **Fleet**, the berth can still carry the escort’s name and **Lost** while you wait for the next fleet reading. Once a **+** appears, tap the opening to preview a replacement. A replay of the earlier loss will still show the original ship.

**Resume controls** or **Esc** returns to play immediately. Rig inspections and blueprint choices keep their focus. If a new exchange interrupts the final targeting check after you tap **Fire**, Helion clears your aim and holds the shot. Check which targets and guards survived, then aim again. **Reduce motion** shows a still pose for each beat.

**Catch up after a barrage.** The queued count tells you how many exchanges are waiting. The camera can shorten a long sequence or skip routine shots to keep up. Open **Log → Replay over harbor** for the latest home exchange. If that attack destroyed a hull, you can also tap the loss notice in the orbit view. Under **Confirmed losses**, choose a ship or machine to see the shot that destroyed it. **Direct encounters** holds other recent events. Entries marked **Replay** play that attack over the harbor, even when several attacks landed together.

The [attack record](../src/game/harborBattle.ts) determines the participants, interceptions, counterfire, damage and losses. The camera supplies the flight paths and timing. Neither watching nor replaying changes health, issues orders or pauses live play. A visiting fleet can leave without firing a shot.

### Watch an offline raid

Run `npm run build` and then `npm run preview:harbor-battle`. Open [the local spectator view](http://127.0.0.1:5197/) and choose **Watch raid**. Drag to orbit, pinch or scroll to zoom, and tap the world to hide or restore the controls. **Hold after shot** gives you time to inspect the damage between exchanges. Press **R** to center the camera. The [local viewer](../scripts/studio/harborPreview.mjs) uses the game renderer and a simulated raid. It runs as a spectator with no account or order entry.

The images show an isolated battle. Run `STUDIO_DIST=dist npm run test:harbor-battle` for the [desktop and phone playthrough](../scripts/studio/harborBattle.mjs). Use `npm run preview:harbor-battle -- --check` to test the spectator view. With Chrome and FFmpeg installed, `STUDIO_DIST=dist npm run reel:harbor-battle` records the silent sequence in `studio/reports/harbor-battle.mp4`.

To see the player’s view, run `STUDIO_DIST=dist npm run reel:harbor-battle -- --phone`. This records a 33.5-second portrait clip in `studio/reports/harbor-phone.mp4`. Follow the wounded escort from the intercept to its assignment, replay its loss and preview a replacement once its berth opens.

| Add to the test command | What the playthrough checks |
| --- | --- |
| `-- --camera` | [Camera framing, gestures, phone rotation and return to your bearing](../scripts/studio/harborCamera.mjs) |
| `-- --flight` | [Weapon mounts, escort controls and a captured exchange with two defenders and a bomber](../scripts/studio/harborFlight.mjs) |
| `-- --surface` | [Land, sea and coastal attacks](../scripts/studio/harborSurface.mjs) |
| `-- --pier` | [Damaged, lost and replaced installations](../scripts/studio/harborPier.mjs) |
| `-- --rush` | [Overlapping volleys, missed shots, replays and resuming play](../scripts/studio/harborRush.mjs) |
| `-- --review` | [Interrupted shots, lost guards and delayed openings on both boards](../scripts/studio/harborReview.mjs) |

## Lead a raid

In **Raid**, scout a world and compare the ore there with what your fleet would leave unguarded at home. Tap **Launch raid** to send the fleet. When your fleet reports the destination, the camera follows your flagship and its wing into orbit. The flight is a short cinematic. **Skip flight** takes command immediately and reduced motion skips it automatically. If you leave, **Fleet** rejoins the encounter.

![A frigate on Rill crosses the line of fire to protect its flagship during an isolated raid](helion-raid.jpg)

**Read the defenses.** Tap the planet to switch between ships and installations, or use **Orbit** and **Surface**. Select an enemy first to inspect it. An amber line shows a guard assignment between visible units. Tap the active group again to page through larger formations. **Wing** rotates through your own ships. If another visitor is ahead of you, check **Visitors** for the fleets within reach.

**Take the shot.** Pick your ship, choose a weapon and tap a target. Try the battleship’s Mass Accelerator against a cannon or its Plasma Missile against an orbital shield. A lock only sets your aim. Tap **Fire** to send the order. A guard may intercept, a gun may answer and a damaged ship may keep fighting. You can skip the exchange with **Resume command**. If the world scan trails a confirmed hit, wait for it to catch up or tap the scan arrow.

**Decide when to leave.** At the head of the queue, disable the defending flagship to start the raid clock. If it comes back online, check the clock again. **Orders** shows raid progress. The timer estimates the earliest breach. Hold orbit until your crew reports the haul. To withdraw earlier, clear your aim and select **Recall**. Helion checks that you want to give up your place.

### Try the offline raid

Run `npm run build` and `npm run preview:helion-raid`. Open [the practice raid](http://127.0.0.1:5198/) in a fresh browser profile. Launch against Rill, select Skylight and target the flagship. Watch its frigate intercept, then try a different target or keep pressing the flagship. **Restart** resets the exercise. This local scenario uses simulated receipts, a shorter wait in orbit and a temporary commander without keys. It cannot send orders to the network.

## Reading the scene

| What you select | What changes | What to check before committing | Game message |
| --- | --- | --- | --- |
| **Planet** or **Fleet** → a cyan **+** | Compatible blueprints appear. A hologram occupies the chosen pad while you compare them. | The layer, construction draw, operating load and available power. The flagship has a dedicated command position. | `MsgStructBuildInitiate` |
| An exposed rig → **Find cover** → **Build escort** → a hull | **Test cover** projects a threat and three escort designs. Switch the attacking layer and compare which escorts could return fire. | An escort plan belongs to the chosen berth. A build still needs power and an assignment. | The drill sends nothing. **Build** uses `MsgStructBuildInitiate`. |
| An exposed rig → **Find cover** → **Find escort** | The depot shows ships that can use an open berth in the right layer. When the delivery lands, **Arrived** marks the purchased ship. | The quote, online draw and which object the ship should protect. Purchase and assignment are separate decisions. | `MsgFleetDepotBuy`, then `MsgStructDefenseSet` |
| A ship → **Guard ally** → an ally | A line connects them. A shield previews same-layer interception. | A guard on another layer can only counter within range. Moving the fleet can separate it from its assignment. | `MsgStructDefenseSet` or `MsgStructDefenseClear` |
| A movable flagship → **Move** → a layer | Open destinations surround the ship. | Which ships can reach the new layer and which allies would lose interception. | `MsgStructMove` |
| **Fleet** → **Raid** → a world | A scan shows its defenders, ore and visitor queue. The camera follows the confirmed move into orbit. | Whether there is room in orbit and what you leave exposed at home. | `MsgFleetMove` |
| A ship → **Attack** → weapon → opposing hulls | A red lock and a sight line show the aim. Select a dimmed contact to learn why you cannot fire at it. | Layer, guards, charge, number of targets, recoil and whether firing will reveal you. | `MsgStructAttack` |

![An escort can intercept for the flagship. The air unit occupies another layer.](helion-field-guard.jpg)

**Tap the model or its label.** Drag to orbit. Tap empty space or press **Esc** to back out one step. Use the arrows to see additional positions. On a short screen, scroll within the blueprint choices to see the rest. **Bridge menu → List controls** also offers selectors for building, defense and weapons. **Systems** holds power, stealth and construction controls. Use **Orders** to follow progress and **Log** to check outcomes.

**Preview freely.** Choosing a pad, blueprint, ship or target only changes the preview. Tap **Build**, **Assign guard**, **Move ship** or **Fire** to act immediately. Helion checks the selected units and positions in the background. A change can stop the order. A confirmed exchange shows what happened, including misses and interceptions.

![A locked shot against Lyra’s flagship before firing](helion-field-attack.jpg)

## Which ship do I send?

If two Breakaways are flying together, look for **Breakaway A** and **Breakaway B**. These letters distinguish matching ships in the current formation. They can change as ships leave it. Moving a guard can expose another ship. Look for the split gold shield and read who would lose their last interceptor.

Use **Test cover** from a proposed build or a crew suggestion. Pick another escort in the sky or use left and right. Change the incoming layer with up and down. Back restores the original design. The crew’s suggestion leaves the assignment to you. [Try the same approach twice over Greybox](HELION-STUDIO.md#try-an-escort) in offline practice.

Turning the page to another group of allies clears an unfinished assignment. Turning away from the target of a single shot releases the lock. A weapon that needs several targets can keep its earlier picks across pages. Check the number locked before firing.

## Making the choice easy to see

| Technique | What to look for in Helion |
| --- | --- |
| [Volumetric light](../src/gfx/helionAir.ts) | Warm bands cut through moving mist on the far side of the harbor. A small volume models gaps in the collector. The foreground stays clear for choosing a pad. |
| [Physically based materials](../src/gfx/helionFinish.ts) | As you orbit, scratches catch the light, bare edges shine through paint and canopy glass stays smooth. A shared procedural texture varies normals, roughness and metal exposure. |
| [Planar reflections](../src/gfx/helionMirror.ts) | A mirrored camera captures the actual quay and skyline. Ripples distort the reflection. Capture size and cadence are capped, with a smaller target on touch devices. |
| [Atmospheric perspective](../src/gfx/helionBay.ts) | Distant structures lose contrast and color in cool haze. The warm selection ring reads against the blue harbor. |
| [Depth of field](../src/gfx/helionFocus.ts) | Picking a hull or preview meters focus from its camera distance. Only the background softens. Nearby choices and text stay legible. |

For the full lens effect, use **Settings → Picture quality → High** with **Dreamcast picture** off on a hardware renderer. The renderer can drop the lens under load. Low quality and software rendering keep the procedural water. **Reduce motion** removes the animated focus transition.

## Other game feel decisions

The [Game Dev Cheat Sheet](https://gamedev-cheatsheet.com/) is useful for deciding which techniques belong in a live strategy game. These are the decisions behind this field.

- **Pointing** uses a ray through the camera, generous pick surfaces including the center of hollow rings, and camera-facing symbols. A small movement allowance separates tapping from dragging. Labels give a second route to the same object.
- **Feedback** follows selection, command and resolution. Lights ease toward the pointer using elapsed time. Preview hulls and shields can be dismissed. Damage belongs to a receipt. Freezing the scene, buffering a shot for later or granting temporary immunity would give misleading feedback about a live exchange.
- **Rendering** reuses a small pool of pad meshes, batches the distant wharf, limits the mist to the channel and filters a shared mipmapped finish at distance. The focus shader replaces an existing pass when active. Each field shows at most four choices plus a lead so targets stay large.
- **Simulation** stays with the game rules. The arrangement illustrates layers and legal assignments. Distances between models do not define weapon reach. Navigation meshes, pathfinding, projectile collision and platforming grace periods would make sense for a different interaction.

For implementation details, follow [slot projection](../src/game/fieldSlots.ts) → [field controls](../src/screens/helionField.ts) → [3D markers](../src/gfx/voyageField.ts) and [order checks](../src/game/bridgeOrders.ts). The [browser playthrough](../scripts/studio/helionField.mjs) captures the proposed messages without signing or broadcasting.
