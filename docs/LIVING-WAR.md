# The Living War · Answer the Call

At 05:00 Lyra has eight ore and one visitor slot. The escort you want is eight minutes from the dock. Somebody else is eight minutes out.

![Black Sunrise in the browser. Two approaches at dawn.](black-sunrise.jpg)

## Take four stations

Open **Team → Black Sunrise** or `/sunrise`. A guest can play the whole operation. The exercise uses fictional scans and dock times, the game’s weapon ranges and the local battle simulator.

1. **Scout** Lyra or Cinder. Compare ore, traffic and the defender.
2. **Fit an escort.** Check which layer the guns reach. A delayed launch can cost you the last open slot.
3. **Fly the trial.** Your flagship has two hull points. Pick an order, then execute it. The attack runs through the same simulator used by [Turning Point](TURNING-POINT.md).
4. **Command the fleet.** Read the last scan, check range and decide whether to launch or hold. Keeping the fleet home can be a successful outcome.

Tap an option and confirm. On a keyboard use 1–3 to select and Enter to confirm. The D-pad and A work too. You can leave mid-operation and resume on this browser. In the debrief, choose a station to replay from there. Try solving both routes.

**Save to War Table** starts a fictional campaign with your callsign, four decisions and a playable pilot call. Share the campaign if you want another pilot to try that exact encounter. Progress in the exercise grants no resources, ships or live victories. [See the phone view](black-sunrise-phone.jpg).

## Start a call on a network planet

Select **Plan** in the Galaxy Map, or open **Team → War Table → New**. Choose a network planet and an objective. Pick the planet on the chart and choose the radio icon **Calls → Raise a call**. Choose your station and the station you need, edit the question and log it. The answer can lead straight into the next request.

| Station | A useful answer |
| --- | --- |
| Scout | **Scan planet** and ask for a counter to the reported layer. Attach the time and nearby block. |
| Manufacturer | Compare construction and operating power. Pick an escort, request a pilot and choose **Test this escort** to send a gunnery trial with that design and target layer. |
| Pilot | **Fly the order** and **Send my order**. Describe the tradeoff. Ask the commander whether the approach still makes sense. |
| Fleet Commander | **Scan planet** again. Compare the visitors and flagship with the previous reading. Recommend a hold or a fresh raid review. Explain the recommendation. |

A gold ring shows a world with an open call. Select it to reach the latest request there. **Calls** lists all open requests in this campaign, including worlds beyond the current chart. An answer is a direct reply from the requested station on the requested world. Different crews can answer in parallel. Other replies remain in the story.

When replying, use the optional **Credit** field to tell the author what their report changed. A note, acknowledgement or simulated order stays local until you share it. **Share** copies the whole campaign or lets you review a post to an existing guild lobby. **Campaigns** previews and merges new copies. Read the [sharing and storage limits](WAR-TABLE.md#hand-over-the-watch) before sending coordinates or flight recordings. Older XYZ versions may need an update to open a campaign with calls.

## Come home

![Mira returns to a follow-up from Ana and one ore at home in a test profile](living-war-briefing.jpg)

New signals light the radio on arrival or while you play. Open [**Your Shift**](LIVING-GALAXY.md) on Homeworld to see what changed at home and who needs help. Alongside your followed campaigns you can see one open call from a guild campaign you haven’t joined yet.

- **Preview call** shows the guild post, the callsign asking for help and the station they need. **Follow campaign** saves a local copy and takes you to the request on the map. Answer at that station, then choose **Share** when you want the crew to see your work.
- **Review copy** checks an incoming guild snapshot. Review before merging. A retracted message or a changed session cancels acceptance from the lobby.
- **Answer call** opens the relevant dispatch on the map.
- **See impact** follows the replies to the work you logged on this device. You can return to older exchanges through **War Table → Calls → Your impact**, including replies in archived campaigns.

![The connected reports behind a decision to hold the fleet](living-war-debrief.jpg)

The **Operation debrief** follows one thread. Branch buttons open alternate replies. **Replay thread** plays that path on the map. **All reports** returns to the campaign. Compatible observations show reported changes. Reveal a pilot’s result to reconstruct it from the recorded inputs. When two orders share the same scenario, compare them from the same starting state.

### What the game knows

Your Shift reads local history and up to 24 distinct campaign snapshots among the latest 500 loaded messages of your joined guild lobby. **Check earlier calls** can load older messages on demand [within those limits](WAR-TABLE.md#hand-over-the-watch). The crew has to share their copies. An incomplete history can miss work.

Callsigns, timestamps, credit and old observations are player reports. No replies are inferred from nearby network events. A direct reply can quote the author’s effect on a plan. Later replies are follow-ups.

The browser separates guests, commanders and endpoints. Clearing local storage can erase progress and attribution. Shared copies never carry your local authorship marks. No assignment reserves a slot, tracks someone’s presence, builds a ship, moves a fleet or signs a transaction. Use fresh reads and the existing order review for live action. No changes to `structsd` are needed.

### Studio checks

- `npm test` covers 36 Black Sunrise paths, 23 hull and layer pairs, canonical snapshots, merging, local attribution and return signals.
- `npm run build`, then `STUDIO_DIST=dist npm run test:living` plays the exercise and the four-station handoff. Set `STUDIO_LIVING_SHOTS=studio/reports/living` for captures.
- `STUDIO_DIST=dist npm run test:war` covers the map, sharing, lobby changes and the personal debrief. The guild test builds a separate local fixture.
- `STUDIO_DIST=dist npm run cert -- /sunrise /war /command` checks the three entry scenes. Chrome phone profiles emulate the viewport and touch input. The screenshots above use the running game with synthetic data.

### Artwork

The built-in ImageGen tool produced [the eclipse painting](../public/img/sunrise.webp), encoded as WebP at quality 81.

<details><summary>Original prompt</summary>

Use case: stylized-concept. Paint a lavish original 16:9 wide cinematic title illustration for Black Sunrise, a Japanese theatrical cel-anime space strategy game. Seen from space above a huge dark ocean-blue planet, at x=73% y=43% the black silhouette of a small round moon is eclipsing an intense amber sun, making a spectacular golden ring of fire just above the sharply curving horizon. Rim light gilds sweeping cloud banks, thin lines of night cities glimmer on the dark side. THREE small, exquisite angular ivory, tangerine and dark navy armored starships in formation bank toward the eclipse on the RIGHT, seen from just behind, cyan ion drives with fine trails, one detailed hero escort at x=74% y=60% large enough to appreciate its panels, nozzles, asymmetric wings, hard shadows and gold gleaming edges, two smaller distant wingmen. A sense of stillness before the battle. Rich midnight sapphire sky with scattered fine stars, jewel palette, hand inked industrial design, late 1990s Japanese painted gouache science-fiction film background, very high production values. Powerful simple graphic silhouettes and intentional negative space. Left 45 percent is entirely quiet dark navy night sky with just stars and the night side of the planet. Golden dawn and all ships stay in the right half. Absolutely no text, letters, diagrams, branding, UI or borders. Full bleed landscape widescreen.

</details>
