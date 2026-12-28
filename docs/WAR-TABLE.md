# Guild Campaigns · War Table

Mika sees a Starfighter that should have left orbit. Tunde has one escort to spare. Ana calls off the raid. Sol flies the approach in a simulator and loses the flagship. Would your order bring them home?

![The Nightfall exercise with its five worlds, flight recorder and dispatch timeline](war-table.jpg)

## Answer the Call

Open **Calls** at the top of the chart. Choose **Raise a call** to request a scout, manufacturer, pilot or commander on this world. Use **Debrief** to follow a chain of replies or **Your impact** to find a reply across campaigns. [Play Black Sunrise and try the four stations](LIVING-WAR.md).

## Play Nightfall

Choose **Team → War Table** or open `/war`. Nightfall is a fictional exercise you can play as a guest. If you have a campaign underway, find Nightfall in **Campaigns**.

1. Press the circular arrow to replay the watch. Tap any planet to catch up with its latest dispatch. Step with the arrows, select a callsign on the timeline, or drag the gold marker on larger displays. Drag space to pan. Pinch or scroll to zoom. **Recenter** restores the chart.
2. Pick Eden and use **Test escort** to try Tunde’s Starfighter in [Guild Watch](GUILD-WATCH.md). Pick Saffron to read the commander's call. Follow **From Mika** back to the report that changed it.
3. Select Vesper and **Fly the order**. [Turning Point](TURNING-POINT.md) keeps Sol’s decision off the screen until you try yours. Choose an order and **Execute**. Replay **Your call** and **Crew call** to compare the results from the same starting state.
4. Choose **Send my order**, give yourself a callsign and **Log dispatch**. You can explain your reasoning without spoiling the order. Only your local copy changes. The next pilot can now fly against your decision too.

[Open the portrait view](war-table-phone.jpg)

## Start a real operation

Select **Plan** on a planet in the Galaxy Map, or use **New** at the War Table. Choose a name, insignia, objective and rally point. Use **Network planets** for public planet IDs or **Fictional exercise** for an invented story. The two stay separate. One shared objective gives independent shifts a reason to work together.

A useful first objective is *Find out whether the flagship returns before the visitor slot fills. If either happens, call a hold and bring an escort plan.*

| Station | What to leave | What the next person can do |
| --- | --- | --- |
| Scout | Choose **Scan planet** for a fresh public read or attach a saved sighting. | Scan again. Compatible readings show changes in slots, ore, guards, shields and the flagship. |
| Manufacturer | Pick a threat layer and an escort that can reach it, or attach a Guild Watch blueprint. | Test the escort in the yard and report how it performed. |
| Commander | Recommend **Hold the fleet** or **Review the raid**. Explain what would change the call. | Recheck the target and the cost of leaving home in Guild Watch. |
| Pilot | Attach a drill, a saved simulator order or a link to a recorded attack challenge. | Try the decision, compare outcomes or predict the recorded volley. |

**Add dispatch** replies to the selected report. To start a separate thread, open the three dots and choose **Write without replying**. Change the planet in the composer to take the story elsewhere. From Guild Watch, use **War Table** beside a saved report to pick a destination. Depot orders stay separate.

The chart fits up to five worlds at a time. The timeline reaches every dispatch. Planet positions and animated paths illustrate the progression of reports. They carry no travel times, territory or movement orders. The public roster can supply extra worlds to explore. A lit marker flags recent public activity in this browser. Open **Details → Recent activity** to inspect events and replay available attacks. Those events stay out of the shared story until someone writes about them. A charted planet ID alone says nothing about its current owner, ore or defences. Check a fresh observation before committing a fleet.

Select **Crew** or the title to see whose work prompted a response. Open a callsign to return to its moments on the timeline. Honours belong to the story. Players can use the same callsign, and observations, timestamps, orders and credit in a shared story are unverified.

## Hand over the watch

**Share → Copy link** captures a complete snapshot, including the objective, coordinates, dispatches, observations and any attached replay seeds, fleets and orders. Anyone with the link can read, alter or forward it. Hiding a choice until after an attempt is a courtesy in the game UI. The data is readable.

If you already have a joined guild lobby in Chat, **Review guild post** shows the player, guild and room before sending. The lobby can be public. Changing the session, commander or room during review cancels the send. The War Table uses existing Matrix messages and public game reads. It never signs a transaction, issues a fleet order, joins a room or changes structsd.

**Campaigns** and [Your Shift](LIVING-WAR.md#come-home) look for up to 24 distinct campaign snapshots among the latest 500 loaded guild lobby messages. When the lobby has more history and there’s room in that window, **Check earlier calls** requests up to four pages of 50 events each. It stops at the first page with another snapshot. You can also paste a campaign link directly into **Campaigns**.

Review the new dispatches and choose **Follow campaign** or **Merge**. The merge keeps independent replies and refuses rewritten entries or a changed objective. A reply to a dispatch you logged on this device takes you straight to that exchange. If the crew needs your station, choose **Answer** or **Fly the order**. Save the reply locally and use **Share** to bring the next shift up to date. The **Posted** label appears after a successful lobby post.

### What persists

- Progress lives in this browser, scoped to the network endpoint and active player or guest. A link like `/war/<id>` opens that device’s copy. Use **Share** for another person or device. A storage warning means the copy may last only in the current tab.
- Archiving closes your local campaign to new writing. Reopen it in **Campaigns**. Removing it frees a slot and leaves copies elsewhere intact.
- Each library holds 24 campaigns. A chapter holds 48 dispatches or a 48 KiB encoded fragment, whichever comes first. Repeated attachments take one slot in the payload. Start another campaign for a longer story. Some messaging clients may truncate long links.

## Verification

Run `npm test` for portable data, local storage, merge and simulator rules. Run `npm run build` and `STUDIO_DIST=dist npm run test:war` for isolated browser journeys. The suite exercises gestures, replay, paired orders, role handoffs, two observations, saved state, temporary Matrix rooms, stale sessions and conflict handling. `STUDIO_WAR_SHOTS=studio/reports/war` saves screenshots. The test profiles use synthetic reads and no signing keys.

## Artwork

The built-in ImageGen tool produced the [observatory background](../public/img/observatory.webp), encoded as WebP at quality 88. Three.js renders the worlds, atmosphere, star field, fleet markers and arcs. The desktop and phone images above are captures from the running game.

<details>
<summary>Original image prompt</summary>

Use case: stylized-concept. Create an exceptionally detailed original hand-painted Japanese theatrical anime science-fiction background. A very wide, panoramic, elegant starship observatory at night seen from the commander's eye level, looking out into vast dark cosmos. Absolutely NO TEXT, symbols, user interface, diagrams, people, spaceships, stars shaped like symbols, characters, insignia, logos or borders. This is an empty matte painting that will later have a live navigable holographic galaxy rendered on it. Quiet, rich near-black blue midnight space fills the image. Wisps of exquisite deep cobalt and petrol teal stardust, several very fine specks of gold, pale blue tiny distant stars. In the far distance near upper right edge, an immense dark violet planet cropped off the top right corner with a breathtaking, tiny sharp amber sunrise at the edge of its very thin curved glowing blue atmospheric rim. NO other planets or moons. Leave the entire middle 75% very dark, empty and serene. At the extreme bottom left and bottom right corners only, frame this view with dramatically foreshortened slivers of a gigantic orbital space observatory structure. Dark anodized blue-black mechanical ribs, overlapping hull plates, intricately greebled titanium highlights, warm amber pin lights and fine cyan lighting strips. This framing is kept very subtle and mostly in silhouette. Camera looking out as if standing in the bridge, no furniture. Rich inky blacks, precise clean shapes, early 1990s hand-painted gouache on cel, delicate rim light, reserved elegant AAA sci-fi art direction. Evocative awe and stillness, contrast at the edges only. Horizontal wide 16:9, edge to edge. Entirely text-free.

</details>
