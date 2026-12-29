# Structs XYZ

XYZ is a browser game for the same network as Structs Desktop. The design starts with a question a player can answer in one fight. *Could I have saved that flagship?* Open **Last engagement**, watch the chain record and choose **Refight** to try another plan. A visitor can go from watching to playing before creating an account.

[Desktop cover](title.jpg) · [Phone cover](title-phone.jpg) · [Training](training.jpg) · [Aiming on a phone](battle-phone.jpg)

[The raid we called off](2036.md) imagines ten years of interface design on this same network. It is a design exercise. [Landfall](CAMPAIGN.md) covers the solo campaign. [Guild Campaigns](WAR-TABLE.md) lets the crew write and replay a shared story.

[The Living War](LIVING-WAR.md) connects a returning player to the specific call, flight or follow-up their crew shared. The solo route at `/sunrise` uses the same local simulator as Turning Point.

[Struct Mastery](STRUCT-MASTERY.md) uses seven types of built structures to unlock nine local games. The guild stores Classic records through its existing mini-game API. Players can race a daily run by sharing a replay through Guild Watch.

## What the two clients share

The reference checkout is `../structs-universe`. Its Tauri shell hosts the web client, native integrations and tools for agents. XYZ uses browser storage, browser rendering and a local simulator. Each client must agree on the same authoritative game state.

| Reference | Contract for XYZ |
| --- | --- |
| Desktop's `frontend/simulator-chain.js` and `simulator-ai.js` | The TypeScript port resolves the same starting state, charges, targets, blocks and AI orders. Formation choices change legal starting slots. They never grant combat bonuses. |
| The generated message codecs in `../structs-webapp` | A live order uses the corresponding structsd v0.24 message, signed by the player's vault. Client graphics, local XP and simulator victories have no authority on chain. |
| Desktop's `src-tauri/src/mcp/perception.rs` | Broad reads can populate a shared view. The player's own operations still use fresh data. A gap invalidates the view and a late page must preserve newer live events. |
| Chain LCD and Tendermint subscriptions | LCD supplies rosters, worlds and transaction records. An advancing block establishes the live indicator. Rolled-back events cannot change the visible world. The guild indexer can supplement these sources. |

The scene uses discovery order for position. No game action depends on distance in this spiral. Rendering now allocates point slots by received rows. IDs can be sparse, and a later discovery leaves earlier positions alone. The data walk follows the server's cursor. If pagination loops or exceeds its safety limit, the survey fails explicitly so it can be retried.

## How to play the first minute

1. Press Start, choose Battle and launch. A first-time visitor with a controller can do this in three inputs.
2. The opposing Command Ship wears a crown. Follow the weapon line and compare hit chance, damage, kill chance and charge cost before firing.
3. Switch formations in training to experiment against the same opponent. Line spreads nine ships over four layers. Strike puts all nine in range of the opposing Command Ship. Escort sets three guards on yours. Editing slots or shuffling adds Custom while you compare alternatives.
4. Try the next fleet size, chase a faster win or try today's shared scenario. Daily fleets and the Gauntlet keep their own rules. Local personal records group ordinary training wins by enemy size and CPU skill.

![Training formation and four-layer board](training.jpg)

## Live operations

[Homeworld](HOMEWORLD.md) keeps the planet on screen while you switch between production, the yard and the fleet. You can preview departing, revisit a Guild Watch pin, direct a raid on the tactical map or recall the fleet. The practice flight is local and independent of your commander.

[Landfall and First Shipment](CAMPAIGN.md) take the commander from the droid bay to production, raid planning and the trade floor. Training is also a place to try the exact hull a player is considering. Kestrel’s flight stars, local service record and campaign briefings are browser features. Guild signup, inventory and fleet orders remain shared with other Structs clients.

## Performance and verification

The browser should spend work on the scene the player can see. The title stops covered 3D draws. Phones build hulls on demand, and the chat panel loads on first use. The live block stream and unread alerts remain available. The planet survey and activity backfill wait for the map or idle tour. One public testnet survey transferred 5,287,746 bytes over 137 requests. There were no planet-list requests while browsing the cover, menu and recent replay on that visit.

The [studio](STUDIO.md) measures independent gzip sizes of production JavaScript and CSS in KiB. It uses Vite's manifest to count static dependencies once per route. Fonts, HTML and live traffic are separate. The cover budget uses actual WebP and SVG bytes.

These measurements predate Helion and include **Your Shift**. For current values, run
`pnpm studio --only=build` and open `studio/reports/index.html`. The [active budgets](../studio/budgets.json)
now include separate checks for opening the live bridge, entering the field and following a raid.

| Measurement | Before at `4252788` | Before Helion | Limit at the time |
| --- | ---: | ---: | ---: |
| Initial shell | 423 | 369 | 392 |
| Shell plus galaxy | — | 456 | 470 |
| Shell plus training | — | 526 | 528 |
| Shell plus Turning Point | — | 460 | 464 |
| Shell plus droid bay | — | 449 | 464 |
| Shell plus Homeworld | — | 464 | 464 |
| Shell plus War Table | — | 423 | 424 |
| Shell plus Guild Watch | — | 443 | 448 |
| Shell plus Trade | — | 424 | 456 |
| Shell plus Trade and Fleet Depot | — | 467 | 480 |
| Shell plus Black Sunrise | — | 426 | 428 |
| Shell plus the largest Mastery drill | — | 433 | 440 |
| All chunks together | 841 | 1100 | 1102 |
| Cover art and wordmark | — | 140 | 144 |
| Homeworld artwork | — | 147 | 152 |
| Your Shift artwork | — | 137 | 152 |
| War Table artwork | — | 61 | 152 |
| Last Light artwork | — | 101 | 152 |
| Landfall / Sortie / Shipyard artwork | — | 126 / 98 / 147 | 152 each |

The starting commit exceeded the older 420 KiB shell and 760 KiB aggregate caps. The initial redesign brought the shell limit to 392 KiB and the aggregate to 864. Landfall raised the aggregate limit to 900 KiB, Guild Watch to 932 KiB and Homeworld to 944 KiB. [Turning Point](TURNING-POINT.md) added 28 KiB. [Guild Campaigns](WAR-TABLE.md) added 32 KiB, The Living War 24 KiB and Struct Mastery 52 KiB.

The [model and inspection work](3D.md), shipyard and [notification feed](NOTIFICATIONS.md) add 16 KiB of aggregate allowance. Turning Point and Black Sunrise share the updated hulls. Their route limits rose by 8 and 4 KiB respectively. Shell, image, triangle and draw-call limits stayed fixed.

[Your Shift](LIVING-GALAXY.md) adds 6 KiB to the combined allowance. The existing shell, cold route and scene limits still apply. The radio loads the report module separately. The new hangar painting loads when you open the report.

A sequential Chrome pass on this Mac measured 59–60 fps on the base, hangar, Trade, shipyard and training views at desktop, 640×480 and phone sizes. A parallel full-suite run had ten frame-rate warnings. Treat these numbers as lab measurements. The studio also measures the separate cost of the 3D scene.

On a loaded desktop Power Grid, triangles fell from 94,268 to 37,340 and draw calls from 407 to 227. The same scene on a phone viewport fell from 94,261 to 37,333 triangles. These are Chrome measurements on a Mac. Device thermals, Safari and real touch latency still need hardware testing.

| Check | How to repeat |
| --- | --- |
| Stable rules and data | `pnpm test`, `pnpm test:parity` and `pnpm test:wire`. Parity requires the Desktop checkout and wire tests use the webapp codecs. |
| Layout, input and simulation | `pnpm studio` runs the deterministic soak, screen checks, controller victories and hub tour. Uneven AI matchups are reported separately from correctness failures. |
| Guild Campaigns | `npm run test:war` checks the campaign, paired orders and a simulated guild lobby. |
| Live campaign | `npm run test:campaign` runs isolated browser checks. The [devnet](../scripts/devnet/README.md) offers opt-in local writes. |
| Network recovery | `pnpm smoke` reads the testnet with fresh profiles, including unavailable and returning connections. |
| Mobile combat | `node scripts/studio/sortie.mjs` uses touch emulation to open a daily, restore a formation, rotate during aim and reach the debrief. |
| GPU recovery | `node scripts/studio/render.mjs` checks render limits and forced context recovery. Repeat with `STUDIO_GL=swiftshader` for software rendering. |

## Cover artwork

The [First Light illustration](../public/img/first-light.webp) was made with the built-in image generation tool. The production WebP is encoded at quality 80. The [XYZ wordmark](../public/img/structs-xyz.svg) is separate vector artwork. The browser supplies the interface, including current operations, connection status and names. The illustration is decorative and the map remains usable if it fails to load.

<details>
<summary>Original image prompt</summary>

A wide 16:9 full-bleed piece of original science fiction key art for the title screen of a prestige Japanese space tactics videogame. Art only, NO writing, NO logo, NO interface, NO lettering. Remarkable hand-painted cinematic anime art, confident razor-sharp ink edges and exquisitely intricate industrial cel-shaded mechanical design with painterly deep space, luminous rim light and subtle film texture. Like a masterfully illustrated 1999 game box cover, vividly re-mastered. A striking imposing near PROFILE closeup of a sentient machine commander looking LEFT into the distance, head and massive upper chest, filling the RIGHT HALF of the frame. Its face is the focal point at x=73%, y=36%. Extremely cool purposeful silhouette: a futuristic angular white ceramic and gunmetal armored space robot helmet, a broad opaque black faceted glass visor with a single blazing thin horizontal turquoise optic slit with tiny reflections, bold vermilion-orange panel accents on the helmet and massive shoulder, delicate dark metal vents, a short swept antenna, pistons and cables in its neck. No mouth or human features. Lit in warm sunrise amber on one edge and piercing arctic blue on the other. Behind this titan on the right is the curving rim of a huge luminous pale cyan world, dramatic breathtaking turquoise atmospheric light, brilliant warm sunrise glow just to the left of its chin. A squadron of three smaller detailed swept space battleships with long thin bright orange glowing engine trails fly diagonally toward the left across the lower right quadrant in front of the robot's chest, an incredible sense of scale and energy. Scattered glittering embers and stars. IMPORTANT COMPOSITION: asymmetrical. Leave the entire LEFT 46 percent as very dark rich ink-navy deep space negative space peppered with tiny pinprick stars and subtle faint smoky blue nebula wisps, especially dark and quiet at middle left where a game title will be superimposed later. All the rich action and bright light on the right. Atmospheric blue haze, a few orange tracer streaks at the bottom edge. No grid, no panels, no typography, no text, no borders, no watermark. Landscape 16:9.

</details>
