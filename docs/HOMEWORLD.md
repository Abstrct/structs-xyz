# Homeworld

Choose **Homeworld** on the title or **Base → Homeworld** in the game. The active commander’s home opens at `/command`. **Settings → Start in** changes where Press Start takes a commander. Existing Concourse and title preferences still apply.

![The command ship above Helion’s extractor, refinery and shipyard](homeworld.jpg)

Select a built extractor or refinery to enter [Struct Mastery](STRUCT-MASTERY.md) on that machine. **Mine Blaster** takes you down the shaft. **Refinery drill** puts you in charge of the mixing floor. Use **Homeworld** to return to the same production station. The drills leave your ore and live orders alone.

## First flight

Open **Practice flight** at `/command/practice`. Helion is a fictional colony. You can try it with an empty vault or a connected commander. Leaving the exercise resets it.

1. Set the extractor on the ridge or offshore. Mine one ore and build a refinery. The exercise compresses the daily puzzles.
2. Refine the ore into alpha or risk leaving it exposed. Fit a Starfighter in the shipyard.
3. Preview the departure. Iona has one ore and a clear approach. Try Vesper on a second run. If the report changes, decide whether to hold position or turn back.
4. See what reached home. A successful raid returns the fleet automatically. The exercise grants no inventory, rank or victories.

[See the choice on a phone](homeworld-phone.jpg)

## Live command

[Create your droid and join a guild](CAMPAIGN.md) to start a real colony. Select an object or its label to bring up its orders. The buttons work with touch, mouse, keyboard and the game’s directional navigation.

| Station | Decision |
| --- | --- |
| Extractor · `/command/mine` | Choose a free slot and check the charge and power draw. Queue construction, then power the rig for each eligible step. |
| Refinery · `/command/refine` | Protect stored ore by turning it into alpha. The current step, daily deadline and puzzle status come from your commander and the existing proof engine. |
| Shipyard · `/command/depot` | **Build ship** starts your own escort. **Buy ship** and **Sell to guild** show stock or bids at your guild’s [Fleet Depot](CAMPAIGN.md#first-shipment). **All depots** lets you compare other guilds. |
| Fleet · `/command/raid` | Preview leaving home. Check the stored ore, any visitors and the number of online planetary cannons. Scout targets or recheck a [Guild Watch](GUILD-WATCH.md) pin. |

**Preview flight** is reversible. A pin supplies a planet ID. The planner gets a fresh report and checks both sides again after confirmation. **Take command** opens the tactical map. While away, **Recall fleet** asks you to confirm the origin and home before leaving the queue. The return uses the existing fleet move message. Pending orders remain pending until the client has read their result. No changes to `structsd` are required.

The landing apron shows the two production rigs, a yard preview, fixed cannon and a representative formation of up to four airborne escorts with the flagship. The fleet count includes other online escorts. **Map** shows the actual battlefield and **Deck** opens the complete boards at `/command/<playerId>`. The sky traffic is decorative. A hologram marks a proposed build.

## Returning

Open [**Your Shift**](LIVING-GALAXY.md) on the radio or tap the strip under the planet. Up to three decisions bring together local conditions, guild requests and replies to your work in [The Living War](LIVING-WAR.md#come-home). The [bell](NOTIFICATIONS.md) keeps defense alerts, receipts and other updates available while you play.

Homeworld keeps the last visible reading per network, player and planet in browser storage. It compares fleet location, visitor count, grid status, completed builds, daily steps, ore and alpha across observed blocks. The report cannot infer who moved ore or whether a raid succeeded. Use receipts to check the outcome. A blocked or cleared store leaves the game playable without that history.

## Verification

- `npm run test:homeworld` runs the two practice routes, connected stations, planner, recall, stale confirmations and screen cleanup in isolated Chrome profiles. Set `STUDIO_HOME_SHOTS` to keep frames.
- `npm run test:campaign` covers droid creation and guild signup, construction, daily work, raids and depot orders. Both browser suites use synthetic players and intercept orders in memory.
- `npm test` includes return gates and observation storage. The studio measures both entry screens and checks the [size limits](XYZ.md#performance-and-verification).
- A local Chrome Metal pass measured 60 fps at desktop, 640 × 480 and emulated phone sizes on the guest entry scene. With the [new models](3D.md) it used 8,578 triangles and 42 draw calls on desktop. These are lab measurements on a Mac.

## Art and rendering

The [landscape](../public/img/homeworld.webp) is an original generated plate encoded at 1672 × 941 with WebP quality 78. Models, labels, sky lights, engine trails, process effects and flight paths render separately. Homeworld shares the engine canvas. Reduced motion removes moving lights and snaps formations into place. A settled scene can skip drawing until its view changes.

<details>
<summary>Landscape generation prompt</summary>

Use case: stylized-concept. Original in-game playable backdrop clean plate, 16:9 landscape widescreen, no UI, no writing, no logos, no characters. A spectacular sweeping distant view looking outward across a new homeworld at blue hour from a high coastal landing apron. Late 1990s Japanese theatrical hand-painted science fiction anime background with razor sharp modern AAA detail. Deep gorgeous cobalt and indigo starfield occupies the upper 50%, a faint diagonal galactic dust wisp overhead, small sparse crisp stars, the bright blue crescent edge of one immense beautiful icy planet rising low behind the mountains at the FAR RIGHT third, orange sun kissing the right horizon. Hushed optimism, scale, luminous gold edge light along the ridge and reflecting in brilliant turquoise water of a fjord. Horizon across middle. Broken spires of wild mountain silhouettes recede into miles of mist and low ribbon clouds. Tiny futuristic settlement lights dot distant coast. Lower third is a wide and fairly clear empty terraced industrial landing deck running across bottom from edge to edge with a low railing and tiny runway lights, hard surface navy metal texture and a few amber chevrons, receding lines in perspective, sharply illustrated, fore- and mid-ground separation. Bottom center/right and left need open negative space for game pieces. Dynamic light, tactile, beautiful color grading like a high budget space opera background painting. NO ships in the sky, no people, no giant foreground objects, no vehicles, no text, no typography, no overlays or borders. This is a pure landscape and foreground deck on which an interactive fleet and buildings will later be rendered.

</details>
