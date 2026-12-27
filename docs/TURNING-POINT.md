# Turning Point · Battle Stations

Your flagship has two hull points left. An enemy Starfighter has a missile lock. You have one order.

![Last Light at the instant before the first volley](turning-point.jpg)

## Play a minute

Open **Battle → Turning Point** (`/turn`). A new pilot can play all three challenges immediately.

| Challenge | Situation |
| --- | --- |
| Last Light | Decide whether to protect the flagship or shoot first. |
| Riptide | A SAM Launcher is tracking your Command Ship. Which layers can it reach? |
| Crossfire | A flagship is about to climb out of range. Your Cruiser has one chance. |

Tap a target or choose a card to preview an order. Tap the target again to cycle through matching cards. **Execute** commits the order in the simulator. Use **Pause** or **½×** to study an interception. Compare **Your call** and **Original** to see which ship took damage and why. **Retry** returns to the same instant. Green chapter marks remember successful drills on this browser.

On a keyboard, **1–3** select an order and focus Execute. Press **Enter** to play it. **Space** pauses the exchange. **Esc** closes sharing, skips playback, resets a result or clears the selection.

On a controller, move with the **D-pad**, press **A** to preview and **A** again to execute. **Start** pauses. Press **B** to back out. In a recorded attack, walk between the answers with the D-pad and use the on-screen arrows to switch volleys.

[Open the portrait view](turning-point-phone.jpg)

## Bring back a battle

- **In training**, finish a fight. Look for **Turning Point** in the debrief. The simulator ranks exchanges by flagship damage, losses and direct hits. It offers a turn only when legal alternatives produce different hull totals. In a supported replay, drag the time bar or use its arrow keys. Pause on another playable volley to change the suggested turn.
- **On a contested planet**, look for **Battle Stations** while your active commander has a fleet on the field. The count describes visible hostile hulls with a line of fire on your flagship. Power, charge and targets can change. **Aim** arms a weapon. **Guard** selects a defender in your flagship’s layer. Neither button places an order. Selecting a valid target on the live map uses the usual vault and order queue. Use **Cancel** to stand down before picking a target.
- **Back at Homeworld**, **Last volley** opens the latest observed attack for that commander when the fleet is home and more urgent controls are clear. The browser remembers the network, commander, transaction hash, block and attack index. It cannot fill in attacks missed while offline.
- **In Combat**, open **Turning Point** or press **T**. The archive picks a highlight from the available attacks. Guess who takes the first direct volley, then watch the receipt play out. A blocked shot, a counter and the destruction of the attacker can all belong to the same exchange. Use the arrows to step between recorded attacks. If the record cannot support a prediction, watch the volley directly.

A recorded attack shows the participating units, even when the original planet snapshot is unavailable. Its outcome is fixed. **Refight** uses an approximate local fleet setup when available. It leaves out planetary defenses. A single volley cannot establish who won the raid.

## Fly for your guild

Open a [War Table](WAR-TABLE.md) pilot dispatch and choose **Fly the order**. Play before comparing your call with the other pilot’s decision. **Send my order** opens a local draft with your own choice, even when you last watched the crew replay. Choose **Log dispatch** to keep it. Use **Share** at the table to send a copy to the next shift.

To post an unsolved exercise, use **Challenge guild → War Table**.

## Challenge the next shift

Use **Challenge guild → Copy link** or review **Post to guild**. The latter names your commander and joined guild lobby, which may be public. Changing commanders, rooms or chat sessions during confirmation cancels the post. The archive’s **Guild** button prepares a chat draft. Choose the room and send it yourself. In Guild Watch, open **Handoffs → Turning Point** to find up to five distinct challenges from the last 100 lobby messages.

| Link | What the next player receives |
| --- | --- |
| `/turn/intercept`, `/turn/riptide`, `/turn/crossfire` | The exercise, with a fresh choice. |
| `/turn#play=…` | A turn number, the two opening fleets, seed and original simulator orders. A standoff may also include its duration and reason. Anyone with the URL can inspect the inputs. |
| `/combat/<hash>/call/<index>` | The address of a public attack. The game looks it up and hides the result until the viewer makes a call. |

The simulator recreates the lead-in and plays the alternative in the original order slot. If the player sat out that block, the exercise lets them act first. The comparison ends after one exchange. **Full replay** follows the recorded orders. Shared practice omits the replay title, declared winner and the sender’s new answer. It grants no rank, rewards or authority over a fleet. A challenge can be edited by anyone with the data. The client validates the inputs again when opened.

## Artwork

The built-in image generation tool produced the [orbital background](../public/img/last-light.webp), encoded as WebP at quality 87. Three.js draws the ships, targeting lines, guard interceptions, projectiles, damage and terrain. Reduced motion keeps the camera steady and limits effects.

<details>
<summary>Original image prompt</summary>

Use case: stylized-concept. Create a single original, exceptionally beautiful hand-painted 1990s theatrical Japanese anime science-fiction background painting for a strategy game's 3D space battlefield. Landscape wide cinematic 16:9, edge to edge. Low orbit high above a stormy blue ocean planet at the very last light of sunset. Camera looking out into immense empty deep midnight cobalt space with delicate small stars. A huge curved planetary limb sweeps from the lower left edge at 76% height to the right edge at about 45% height, with an exquisitely thin electric cyan atmosphere. Far below, sculptural, windswept ocean clouds on the nightside edged by twilight, fine scattered clusters of glowing amber city lights tracing coastal islands. A single brilliant warm orange-white sun barely crests the horizon at 72% from left, bathing the rim with apricot light, subtle horizontal anamorphic rays. In the upper middle left a distant understated indigo moon with a sharp pale gold crescent rim. Distant wisps of cool sapphire interstellar dust. The middle band of the composition must be quiet very dark rich inky blues for gameplay. Precise, clean gouache on cel, art directed, beautiful value grouping, sweeping shapes, intimate sense of sublime scale, high contrast, reserved light. A clean empty landscape plate ONLY. Absolutely NO spaceships, spacecraft, people, stations, explosions, UI, text, symbols, frames, panels or borders.

</details>
