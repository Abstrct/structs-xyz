# The studio

This guide covers the visual rules, automated playthroughs and performance checks. The [CI guide](CI-AND-DEPLOY.md) lists which checks run on every pull request and which require a local setup.

## Campaign checks

Run `npm run test:helion-layers` for the [five-second recognition exercise](HELION-STUDIO.md#five-seconds-over-the-harbor). The Helion CI job includes the page and its eight captures under `layers/` in the reports artifact. Open `index.html` beside its images. Each frame uses the same flagship. Operators preview the guard and stop before issuing an order.

Run `pnpm studio --only=helion` for the [six Helion perspectives](vision/ROADMAP.md#who-is-playing). This builds once, checks the route budgets and serves that build on loopback. Every browser uses a temporary profile. The fixtures supply colony data, intercept orders and simulate signup without real keys. The checks cover practice, enlistment and recovery, reopening offline, an accelerated first week, a quiet bridge, harbor combat, field and raid controls, a power shortage, guild access, a helper pause, delivery, the depot and a second landing.

For orders confirmed by a node, follow the [private world setup](../scripts/devnet/README.md#independent-private-worlds). With `STRUCTSD` set, `npm run test:devnet:studio -- --only=week,crossing` runs the two production journeys on separate disposable chains.

Open `studio/reports/helion.json` for the status of each role and the evidence from each completed check. A shared check runs once. A failure blocks every role that depends on it. Pending roles still need a result. The CI job uploads these results as `helion-reports`. The automated runs use Chrome with simulated inputs and viewport sizes. The roadmap’s human playtests, real-calendar cohort, reference devices and opt-in release still require separate verification.

Run `npm run test:turn` for [Turning Point](TURNING-POINT.md). It plays three drills, generates a challenge from a training victory, opens the shared turn in another profile, tests a fake guild lobby, predicts an archived volley and returns from Battle Stations to Homeworld. Set `STUDIO_TURN_SHOTS`, `STUDIO_CALL_SHOTS` and `STUDIO_STATION_SHOTS` to screenshot directories. Run `npm run cert -- /turn` for the opening shot at three sizes.

Run `STUDIO_TURN_STRESS=1 node --import tsx scripts/turning.test.ts` to play 60 seeded battles across four presets. The test checks each alternative and rebuilds the chosen exchange from its orders. It times the selection of a playable moment separately from the battle and rendering.

Run `npm run test:homeworld` for [Homeworld](HOMEWORLD.md) practice, launch from a saved sighting, return checks and repeated visits. Set `STUDIO_HOME_SHOTS` to keep screenshots. The guest and practice routes also run in cert.

Run `npm run test:campaign` for the droid bay and guild retry, colony days and construction, live raid planner and Fleet Depot. The four journeys use isolated data and intercept writes. Set `STUDIO_HANGAR_SHOTS` and `STUDIO_LANDFALL_SHOTS` to a screenshot directory to inspect critical states. The regular cert includes the guest base and depot. [Landfall](CAMPAIGN.md) covers actions, artwork and live verification.

## Art and controls

[The XYZ design notes](XYZ.md) cover the reference client, cover illustration and load budgets. The shared visual rules live in `src/styles/dc.css` and `src/ui/icons.ts`. Title, fleet setup and combat each have a dedicated style sheet.

- **Clarity.** Keep actions short. Give numbers a unit or icon and make the meaning available by touch, hover and keyboard. More detail belongs in the help card or Expert mode.
- **Colour.** Deep navy instruments use fine blue-grey edges. Mint marks friendly ships and red marks enemies. Gold crowns identify the objective. Orange draws attention to a primary action.
- **Identity.** The boot and title screens use the XYZ wordmark. The in-game bar and app icon carry the Structs chevron.
- **Face buttons are verbs.** A (red) goes, B (blue) backs out, X (yellow) is the alternate, Y (green) opens the menu. The same color does the same job on every screen, and `.dc-face.a|b|x|y` draws the badge. A badge always sits next to a word or icon, never alone, because on a touch-only screen badges are hidden until a pad is used (`body.pad`).
- **Type.** Exo 2 Black Italic for labels and numbers, M PLUS Rounded for words. Both are OFL fonts kept in `public/fonts`.
- **Hardware.**
  - Modern and Auto are the defaults for a new browser. Auto keeps the console mesh budget and caps the 3D view at 2.5 million pixels on desktop and 1 million on coarse pointers. Controls stay at native resolution.
  - Settings › Picture quality cycles through Auto, High and Low. High allows larger buffers and more detailed meshes on newly built screens. Low caps resolution at 1× and skips multisampling. Software rendering caps the scene at 480,000 pixels and disables glow.
  - In Modern, two slow intervals below 42 fps lower the resolution. Six intervals at 56 fps or better recover one step. Each interval lasts about 1.5 seconds. Hidden tabs, the covered title and scripted time steps don't count toward recovery.
  - Settings › Dreamcast picture draws about 480 lines in 16-bit color with a 4×4 ordered dither. This mode omits film grain, lens streaks and chromatic aberration.
- **The controller.** Any standard gamepad plays the whole game (`src/core/pad.ts`):
  - A presses the control in focus, or Enter. B is Escape.
  - X is guard, Y is drift, L/R are previous/next ship, Start is Space.
  - Back is the Menu button: it jumps to the hubs in the top bar from any screen, even one that keeps the d-pad for itself (replay stepping, unit browsing). In a window on top it backs out instead. `?` help is the bar's ? button.
  - The d-pad aims in battle and moves focus elsewhere.
  - On a keyboard, arrows aim and Enter fires.
  - Hits and blasts rumble a pad that supports it, like the Jump Pack.
- **[Notifications](NOTIFICATIONS.md)** use the top-bar bell. The badge shows a count for urgent alerts and requests for review, a dot for routine updates and no badge for public activity. Run `npm run test:notifications` to check delivery during play and `npm run test:droids` to check the [hangar](CONCOURSE.md) on desktop and phone.
- **Waiting looks like receiving.** While the testnet answers, a screen shows its outline under a sweeping scan, a signal meter where each number will land, and a "Receiving" pill (`src/styles/dc-polish.css`, the `.dcp-*` kit). Values kept from a last visit show dimmed and say so (LAST VISIT), never as live. When the chain can't be reached, the screen says "No signal" and offers the way on.
- **No hover, no guessing.** Where nothing can hover (touch, a pad in hand), stat icons carry their word, small, beside the number (`.dcb-cap`, `.dw-cap`). Ships the armed weapon can hit wear breathing red brackets that face the camera, and a tap reaches the nearest ship within 44 px.
- **Touch peek.** On a touch screen, tapping anything with a hover title (an icon, a number, a stat tile) shows that title for a moment (`src/ui/peek.ts`). Put the explanation in `title` and touch players get it too.
- **Teach by doing.** The first battle is coached: one short callout per step, pinned near the control it is about, and the clock waits for you. Results show the XP bar filling toward the next rank.
- **The hubs are named.** Each hub in the top bar is its icon and its one-word name. When the bar runs short of room only the hub you're in keeps its name, then none do (`src/styles/dc-nav.css`, stepped by `data-fit` in `main.ts`).
- **Phones.** On an upright phone, the six hubs move to a bar along the bottom, each with an icon above its name. Tap a hub to open a sheet. The top bar keeps the logo, vault, notification bell and More. The Academy and chat move into More. A fight takes the whole screen while the battle HUD is up. The battle deck packs closer (`FIELD.compact` in `src/screens/battle/env.ts`) so the ships draw about a third bigger.
  - Everything a phone needs lives in `src/styles/mobile.css`, loaded last. That covers the safe-area insets for notches and home indicators, the visible height (`--vh`, which is `100dvh`), taps without double-tap zoom, and touch layouts.
  - Every rule there is either zero on a desktop or scoped to touch (`pointer: coarse` / `hover: none`). Width alone isn't enough, because the 640×480 TV view is narrow too.
  - Code follows the same rule: `touchScreen()` and `touchWords()` in `src/core/touch.ts`, and `inputMode()` in battle.
  - After a phone change, `pnpm layout` (STUDIO_VIEW=desktop and tv) compares desktop and TV frames in a repeatable offline guest session. The notification count can change without changing the identity of the bell.

## Gates

`pnpm studio` runs them all in order and writes `studio/reports/index.html`. `pnpm studio --quick` runs a short pass (a smaller soak and a desktop-only cert, no parity). `--only=cert,playtest` picks stages, and `--smoke` adds the live-testnet smoke test.

| Gate | Tool | Fails on |
|---|---|---|
| lint | `tsc` (game and tools) | any type error |
| unit | `pnpm test` ([suite list](../package.json)) | any failed assertion |
| parity | `pnpm test:parity` | the combat port drifting from the original simulator |
| soak | `pnpm soak` (`scripts/studio/soak.test.ts`) | an exception or broken invariant (health, charge, destroyed units acting, slots, guards), nondeterminism (replay and refight must match exactly), or an unfinished battle in about 400 seeded AI-vs-AI battles |
| build | `vite build` | a build error, or a bundle over `studio/budgets.json` › `bundle` |
| helion | `pnpm studio --only=helion` | any failed Helion browser fixture across the six roles. Skipped by `--quick` |
| cert | `pnpm cert` (`scripts/studio/cert.mjs`) | an exception or console error, a screen that never mounts (it waits out the boot screen first, so a loaded machine doesn't measure NOW LOADING), a blank 3D view, or anything running past the right edge, on any screen at TV (640×480), desktop or phone. Also over budget on words, tiny targets, unnamed controls, triangles or text size: these are listed in `budgets.json › enforce` and fail. FPS only warns, since CI draws on a software GPU. |
| padtour | `pnpm padtour` (`scripts/studio/padtour.mjs`) | the playtest's virtual-controller bot, using only the d-pad, A and Back, failing to reach any hub tile from the title, or a tile landing anywhere but the screen its link names |
| playtest | `pnpm playtest` (`scripts/studio/playtest.mjs`) | the bot, holding a virtual controller, failing to get from the title to a finished battle: PRESS START, Battle door, Start, then A until the debrief. On the phone it then puts the pad down and plays by touch (tap Again, then a weapon, whose first tap must also aim and pin a card with Fire; tap another enemy, whose card must open; then the card's Fire): the shot must go in. |
| layout (opt-in, `--layout`, local only) | `pnpm layout` (`scripts/studio/layout.mjs`) | the desktop or TV frame (top bar, hubs, panels, bars, buttons) moving more than 2 px from the baseline saved with `--save`. Run it after any phone-only change. Not in CI, because a Linux runner's fonts measure differently. |
| personas (opt-in, `--personas`) | `pnpm personas` ([PERSONAS.md](PERSONAS.md)) | twenty player profiles (a rookie, a pad player at the TV, a phone commuter, keyboard-only, low vision, colour blind, a screen reader, tremor, a speedrunner, chaos, an old laptop, a dead network and more) scoring stability, playability, fun, accessibility and beauty; `--engine=firefox` or `both` also plays them in Firefox and compares compatibility and efficiency: any blocker, or a pillar more than 8 points under the saved baseline |
| smoke | `pnpm smoke` | a screen without chain data online, without an outage message offline, or not recovering when the testnet returns |

### Cert budgets (`studio/budgets.json`)

- **words**: visible words on a screen at desktop and TV sizes (numbers are free). The default is 46 including hub names, and reading screens (Academy, Code Lab, News) get 90.
- **minFontPx**: the smallest text a player must read.
- **tiny**: buttons smaller than 24 px (40 px on touch screens).
- **tris / calls**: one frame's GPU cost, summed over every pass (`Engine.stats`). 60k triangles is the Dreamcast's ~3M polygons a second at 50–60 fps.
- **fps**: two seconds of frames at desktop size.

Routes can also name an in-play state after `#`, defined in `budgets.json › states` as an action plus a wait. `/sim#fight` is a battle nine seconds in, and `/galaxy#hud` is the live galaxy with the title closed. This way the screens players spend their time on are measured, not just the first arrival.

The first cert run is the baseline (`studio/baseline/cert.json`), and every report shows each number's change against it. `STUDIO_BASELINE=1 pnpm cert` saves a new one.

## Tools

- `node scripts/studio/render.mjs` checks the covered title, a training battle at desktop and phone sizes, all picture settings, and recovery after simulated WebGL context loss. Use `STUDIO_GL=swiftshader` to test software rendering.
- `pnpm shoot /route@tv+9 /sim@phone` saves screenshots to `studio/reports/shots/` for art review.
  - `STUDIO_EVAL` runs a page action first, and `STUDIO_AFTER` waits that many ms after it.
- `STUDIO_URL=http://localhost:5173` points cert, shoot and playtest at a running dev server instead of a fresh build. A dev server hot-reloads while files change, so use a build for gate runs. It also injects CSS in import order, while the build links CSS chunks in its own order. A rule that wins in dev can lose in the build: `.panel-screen` lost to `.screen` and slid eight screens under the top bar. Selectors that must win carry the extra class (`.screen.panel-screen`), and gates always run on a build.
- `SOAK_N`, `SOAK_SEED` and `SOAK_ONLY=17,58` size the soak and replay single failing battles. Every failure prints its repro line.
- The soak doubles as the balance lab, since its tables give win rates by preset, difficulty and gauntlet round. Jobs `38 + 43k` are gauntlet runs, and the gauntlet's five rounds were tuned on them so it ramps: the Hard autopilot clears round 3 about two runs in three and round 4 about half the time, and round 5 is the boss.
- Headless Chrome uses the real GPU on a Mac (ANGLE Metal) and SwiftShader elsewhere; `STUDIO_GL` overrides it.
- **CI's speed, here.** `STUDIO_GL=swiftshader STUDIO_CPU_THROTTLE=20` draws at CI's 1–3 fps on a Mac. Use it before trusting a bot or a timing change: a gate that only passes at 60 fps will fail in CI.
- **The bots' controller** (`PAD_STUB` and `padPress` in `scripts/studio/cdp.mjs`): a press is a pulse that exactly one of `pad.ts`'s polls sees. Never hold a bot's button for "N frames". At a few fps that outlasts the d-pad's 320 ms auto-repeat, and one RIGHT becomes two.

## Roles

The studio works as a lead plus parallel specialists, each with a written brief, a scope of files, and the gates above as the definition of done.

- **Design** keeps the art bible on the design canvas.
- **Art/UX** passes take one area of screens each, add their CSS in `src/styles/dc-<area>.css`, and report words before and after.
- **QA** owns the soak, the playtest bot and the cert.
- **Review** runs scoped read-only reviewers after each big change. They look for concrete bugs with file:line and a failing scenario.

## CI

`.github/workflows/ci.yml` runs typecheck, the tests and both builds on every push and pull request. The `studio` job runs soak, build, cert and playtest under SwiftShader and keeps `studio/reports` as an artifact for 14 days.
