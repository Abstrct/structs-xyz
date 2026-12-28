# Helion · The Last Hour

**You are Mira.** A foreign fleet just appeared over your refinery. Your flagship has two hull points left. Six ore sit in the hold. Five of the six lamps on Greybox are lit.

![Helion’s port, two fleets and the opening orders](helion.jpg)

## Start a watch

Open **Base → Helion**, pick **The Last Hour** on the illustrated menu, or visit `/helion`. For local development run `npm run dev` and append `/helion` to the address Vite prints.

Choose **Begin story** or **Continue** for the local campaign. **My bridge** and **Watch live** open the [live bridge](LIVE-BRIDGE.md) on the current account or a public world.

New pilots start with **Practice** highlighted. Move Spearpoint out of the SAM’s reach. Then add Leviathan and see which layer still works. If you survive, tap the open pad on the pier and build Lasersword, your first mine. If you lose Spearpoint, try replacing her on the command pad. Skip or retry without changing Mira’s story. **Enlist** takes you to signup. Choose **Take command** to enter the live bridge or **Go to base** to open the base.

Only orders advance the story clock. Take a look around before choosing.

- Select a hull or a machine to move the camera and see its condition. Drag to orbit, scroll to zoom and double-click to recenter. **H** hides the controls.
- Press **C** to check on the crew. Consider what each pilot would leave behind. The faster pilot has something to lose.
- Use the numbered orders, a mouse, touch or the controller. **Esc** or **B** steps back. The story menu holds settings, the main menu and a link to the live bridge.
- From a machine, **Train** opens its existing Struct Mastery drill. Come back through Helion and choose **Continue** to return to the last saved order.

## What can you save?

| Decision | What to watch |
| --- | --- |
| Defend or move | Spearpoint shields your stored ore while it survives. Gambit can intercept an attack in Space. Moving away can break the enemy’s lock and leave your escort exposed. |
| Wait or send help | Even a guarded hold cannot earn its last refinery stamp during a blockade. A crew raid on Vesper can draw the visitor home. Its last berth can fill while you test equipment. |
| Fit a SAM or a Tank | Both fire from Land. Check what happens when the target leaves Space before your second shot. The report you send can change who comes back with a gun. |
| Set auto-start or keep manual control | Greybox can start the moment the last visitor leaves. Starting it yourself costs two more minutes. Watch for the sixth amber light before counting a gram. |
| Defend Helion or leave | One month later the vein is empty. Damage and crew decisions carry over. Moving saves the surviving fleet, loose ore and Alpha. The machines and their unfinished work stay behind. |

![Gambit screens Mira’s damaged flagship as Spearpoint counters](helion-intercept.jpg)

## Try a different order

**Flight log** or **L** opens the current watch and up to eight completed flights. Select a moment to replay it. **Play from here** asks before replacing the current watch. Completed flights remain in the archive.

For a short comparison, reach the first pass with Gambit free. Try firing Spearpoint first. Then branch from the moment before contact and guard instead. Watch the order in which the three ships fire, then check the hold.

![Greybox pays one gram of Alpha after the last visitor leaves](helion-receipt.jpg)

## What runs locally

The crew, clock, queue, refinery payouts, raid outcomes and jump to the next world are fictional. The [campaign](../src/game/helion.ts) uses XYZ’s [Chain simulator](../src/sim/chain.ts) for the tactical passes. The [3D scene](../src/gfx/helion.ts) follows its attack events, including the order of counters and which hull absorbed a hit. Reduced motion skips the shot sequence and keeps the outcome text.

The [flight log](../src/game/helionLog.ts) stores order IDs under `structs.helion.log.v1` and reconstructs the legal sequence on load. Clearing site data removes it. If storage is unavailable the current session still works.

**Watch live** or **My bridge** leaves the story and opens `/live`. Practice and story orders do not sign, queue or submit live transactions. Existing live account services keep their own state. The story never transfers ore, Alpha or scores into a live account.

## Verify a build

- `npm run typecheck` checks the game and tools.
- `npm test` includes [campaign cases](../scripts/helion.test.ts) for combat order, limited time, theft, recovery, the rematch, departure, resource conservation and saves.
- `npm run test:helion` runs [isolated Chrome playthroughs](../scripts/studio/helion.mjs). The rehearsal covers survival, loss and both builds. Desktop and portrait touch exercise a successful watch, reload, replay branch, loss and live bridge handoff. Landscape touch checks the opening through combat. Set `STUDIO_HELION_SHOTS` to a directory to capture the scenes.
- `npm run build` builds and prerenders the project. `STUDIO_DIST=dist npm run test:helion` checks those exact files.

The [design study](vision/README.md) describes the larger campaign and live client ideas that informed this story.
