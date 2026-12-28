# The Living Galaxy · Your Shift

Mira gets back to Helion after seven hours away. Her fleet is home. A visitor is still in orbit. She has six ore, the refinery is one step from producing alpha, and Astrid wants to know which escort could cover the sky over 2-42.

![Mira’s fleet, a visitor and Astrid’s request on Homeworld](your-shift-home.jpg)

## The first minute

Open **Base → Homeworld**. A strip under the planet shows changes and a crew request. The selected station stays in place. Tap the request to focus it, or **Your Shift** to start at the top. The radio in the header reopens the report after you hide the strip.

![Your Shift shows Mira's four changes and three decisions](your-shift.jpg)

- **Inspect orbit** opens the tactical planet map. Amber contacts represent visiting fleets. A held production step during a raid turns the marker red. Up to three generic shapes appear in the sky. The visitor count shows the total. Inspect the map to identify the ships.
- **Preview call** shows Astrid's post, the world, and the requested station. **Follow campaign** keeps a copy on this device and focuses the request at the [War Table](WAR-TABLE.md). A manufacturer can recommend a hull and layer, then pass the design to a pilot. **Save reply locally** keeps the answer private until you choose **Share** and review where it will go.
- **Refinery** takes Mira to the actual rig on Helion. The local weekday and time in the report show when the production window resets. Mira can check cost, remaining ore and any blockers before powering up.

On a quiet shift, a rig with today’s step secured can lead straight to its [Mastery drill](STRUCT-MASTERY.md). Playing it never advances production.

[Phone Homeworld](your-shift-home-phone.jpg) · [Phone report](your-shift-phone.jpg)

## What makes the cut

Each report offers up to three decisions. A visitor, a production hold, a power outage or a final step can lead the report. A second urgent condition or final step keeps a slot ahead of a second crew request. When there's work on both sides, the report keeps a place for the crew. A request in the strip can come from a campaign you haven't followed yet. Explicit replies to your contributions and reports on followed campaigns can also surface here.

The report waits for a tap. Opening it, closing it or hiding the strip never orders a ship, activates a machine, follows a campaign or sends chat. A changed station is checked again before opening it. The [bell](NOTIFICATIONS.md) still handles urgent incidents and receipts. The live game’s own confirmation and signing rules still apply.

## Sources and limits

**Home** uses two visible readings on this browser, scoped by network endpoint, player and planet. The report lists the observed blocks. It compares fleet location, visitor count, power, stored ore, alpha, construction and production. A finished build must have been under construction in the earlier reading. A newly acquired hull alone doesn't establish who built it. Only matching rigs contribute step comparisons. Hidden tabs, earlier blocks and incomplete fleet positions cannot advance the comparison.

A fresh device or a blocked store may have no earlier reading. The comparison cannot recover intermediate events or attribute a loss to a visitor. Check receipts for what happened.

**Guild** reads player-authored campaign copies. An active, already joined guild lobby can surface one open request from an unfollowed campaign. XYZ checks up to 500 loaded messages, 48 decode attempts and 24 distinct copies. **Check earlier calls** requests up to four earlier pages of 50 messages, stopping when a new copy appears or the available history runs out. It uses the existing chat client. A call can still fall outside that window. Campaign copies are unverified. Review the sender and current conditions before acting.

The [operation debrief](LIVING-WAR.md#come-home) follows explicit replies and credit. A new lobby copy stays separate until you accept it. The local radio badge is independent of chat read receipts. No changes to `structsd` are required.

## Reproduce the return

- `npm test` checks storage boundaries, power and production transitions, ordering, stale observations and campaign discovery.
- `npm run test:homeworld` exercises a return from Guild Watch, the station controls, small and rotated touch layouts, drills and fleet checks.
- `STUDIO_SHIFT_ONLY=1 STUDIO_WAR_SHOTS=studio/reports/shift node scripts/studio/warGuild.mjs` repeats Mira's return and an answer after 110 unrelated messages. The full `npm run test:war` also checks the campaign map, replies, posting and impact.
- `npm run build` followed by `STUDIO_DIST=dist STUDIO_JOBS=1 npm run cert -- /command /command/practice /war` checks the entry scenes.

The images show the running game with synthetic data in Chrome. Phone profiles emulate touch and viewport size. The [hangar painting](../public/img/shift.webp) was generated with ImageGen and encoded as a 1,672 × 941 WebP. The ships, working rigs, lights and arrival animation on Homeworld are rendered in the game.
