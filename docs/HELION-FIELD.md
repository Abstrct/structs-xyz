# Playing in the 3D world

Open **Play live** or `/live`. Imagine you have enough power for one more extractor. You pick a pad on the pier, see the extractor take shape and check the power left over. Then a visitor reaches the front of the queue. Do you send your escort to protect the extractor, cover your flagship, or risk a shot at the visitor?

This example uses an isolated test commander. In play, the fleet, ore, visitors, weapons and available actions come from the current world. A visiting pilot might never attack.

![The exact pad holds the chosen extractor. The other three sites remain open.](helion-field-build.jpg)

## Reading the scene

| What you select | What changes | What to check before committing | Reviewed message |
| --- | --- | --- | --- |
| **Planet** or **Fleet** → a cyan **+** | Compatible blueprints appear. A hologram occupies the chosen pad while you compare them. | The layer, slot, construction draw, operating load and available power. The flagship has a dedicated command position. | `MsgStructBuildInitiate` |
| A ship → **Defend** → an ally | A line connects them. A shield previews same-layer interception. | A guard on another layer can only counter within range. Moving the fleet can separate it from its assignment. | `MsgStructDefenseSet` or `MsgStructDefenseClear` |
| A movable flagship → **Move** → a layer | Open destinations surround the ship. | Which ships can reach the new layer and which allies would lose interception. | `MsgStructMove` |
| **Fleet** → **Raid** → a world | A scan shows its defenders, ore and visitor queue. **Enter battle** opens targeting on arrival. | Whether there is room in orbit and what you leave exposed at home. | `MsgFleetMove` |
| A ship → **Attack** → weapon → opposing hulls | A red lock and a sight line show the aim. Select a dimmed contact to learn why you cannot fire at it. | Layer, guards, charge, number of targets, recoil and whether firing will reveal you. | `MsgStructAttack` |

![An escort can intercept for the flagship. The air unit occupies another layer.](helion-field-guard.jpg)

**Tap the model or its label.** Drag to orbit. Tap empty space or press **Esc** to back out one step. Use the arrows to see additional positions. On a short screen, scroll within the blueprint choices to see the rest. **Bridge menu → List controls** also offers selectors for building, defense and weapons. **Systems** holds power, stealth and construction controls. Use **Orders** to follow proofs and **Log** to check outcomes.

**A lock is a prediction.** You can change targets or back out without issuing an order. The commander reviews the exact IDs before queuing. A changed slot or changed combat evidence can invalidate the choice. A confirmed exchange shows what happened, including misses and interceptions.

![A locked shot against Lyra’s flagship before review](helion-field-attack.jpg)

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
- **Feedback** follows selection, review and resolution. Lights ease toward the pointer using elapsed time. Preview hulls and shields can be dismissed. Damage belongs to a receipt. Freezing the scene, buffering a shot for later or granting temporary immunity would give misleading feedback about a live exchange.
- **Rendering** reuses a small pool of pad meshes, batches the distant wharf, limits the mist to the channel and filters a shared mipmapped finish at distance. The focus shader replaces an existing pass when active. Each field shows at most four choices plus a lead so targets stay large.
- **Simulation** stays with the game rules. The arrangement illustrates layers and legal assignments. Distances between models do not define weapon reach. Navigation meshes, pathfinding, projectile collision and platforming grace periods would make sense for a different interaction.

For implementation details, follow [slot projection](../src/game/fieldSlots.ts) → [field controls](../src/screens/helionField.ts) → [3D markers](../src/gfx/voyageField.ts) and [order checks](../src/game/bridgeOrders.ts). The [browser playthrough](../scripts/studio/helionField.mjs) captures the proposed messages without signing or broadcasting.
