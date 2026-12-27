# The Concourse

The lobby at `/lobby`. Your PFP is a droid you walk around a round plaza in, the deck's chat channel plays out as speech balloons over people's droids, and a kiosk for each hub opens that hub's places. The design canvas **Structs × PSO Design Plan** holds the plan, boards 00–14.

## Getting in

- **Commanders** start on [Homeworld](HOMEWORLD.md) by default. Choose **Settings → Start in → Concourse** to go straight to the lobby. Existing lobby and title preferences still apply.
- **A visitor** starts with Battle focused. **Join** opens the hangar under the plaza. Choose **Restore** if you already have a recovery phrase.
  1. Build a droid. Step through each portrait layer, roll a new combination or undo the last change. Drag the model to turn it around and tap it for an emote.
  2. Pick a public game name using 3–20 letters (A–Z), numbers, hyphens or underscores.
  3. Choose a guild. The largest eligible guild appears first.
  4. Review the commander, guild and Alpha sent. **Join & launch** signs the guild request. The request carries the selected droid in `pfp_client_render_attributes`.
- **The arrival bay** shows the guild's progress. Try a lesson or practice battle while waiting. Return to the lobby to check a stalled request, retry or pick another guild.
- **Once the commander lands**, save the recovery phrase in the vault. **Concourse** takes the lift upstairs. **Go to base** opens the campaign at `/command`. If the automatic planet check fails, retry from the base with **Claim home**. **Map** opens the planet at `/planet/<id>`.
- **Players only:** a Matrix user without a commander (`@1-…`) gets no droid, balloon or log line here. The full Comms panel is unchanged.

## Code

| Where | What |
|---|---|
| `src/data/portrait.ts` | The flat portrait, crowd sprite and 3D droid share five layer indices and the same fallback seed. |
| `src/data/droidParts.ts` | The portrait selects part families and an aura. Spire and Twin bodies hover. The other four families walk. |
| `src/gfx/droid/kit.ts` and `armor.ts` | Shaped plates, lenses and joint hardware share one rigidly skinned mesh and one draw call. |
| `src/gfx/droid/droid.ts` | Each family has a part recipe, enamel colours and a bone layout for its gait. |
| `src/gfx/droid/skin.ts` | Paints the lenses, instruments, shoulder markings and illuminated surfaces into 256 × 192 texture atlases. The original portrait layers still form the flat bust. |
| `src/gfx/droid/actor.ts` | One droid in the world: shared builds per PFP, gaits, talking, eight emotes, and the flat-bust sprite for far or low-end crowds. |
| `src/screens/lobby/layout.ts` | The plaza's plan, pure: stations, colliders, the spawn, each person's seeded home spot, and `clampWalk`. |
| `src/screens/lobby/world.ts` | The hall: a floor painted per deck, hull walls under tall windows onto a planet, ceiling ribs carrying light, the central pillar with the chevron in its capsule, a counter per hub (attendant, monitor), the warp pad, the news screen, the Academy console, the deck lift, and the hangar below. `setTheme()` recolours it for each deck. |
| `src/screens/lobby/lobby.ts` | The screen: hangar or plaza, walking, the camera, stations, the HUD, the Mirror, profile cards and the Instructor. |
| `src/screens/lobby/crowd.ts` | Who's on the deck and where they stand, plus the local mute and block lists. |
| `src/screens/lobby/talk.ts` | Decks (channels), the five-line log, the input (with the recovery-phrase guard), stamps and phrases. |
| `src/screens/lobby/tags.ts` | Nameplates, balloons, typing dots and edge chips, in the DOM. |
| `src/screens/lobby/menus.ts` | The window kit: station dialogs, the ring menu, decks, stamps, emotes, phrases, profile cards, part rows. |
| `src/screens/lobby/setup.ts` | Player setup and the arrival bay. |
| `src/styles/dc-concourse.css` | The window kit, HUD and balloons. |
| `src/styles/hangar.css` | The setup console and preview stage. The camera frames the space beside the console on desktop and above it on phones. |

`scripts/droid.test.ts` checks every family combination against the 1,800 triangle budget. `scripts/lobby.test.ts` covers room state, stamps and the plaza plan. Run `npm run test:droids` to check framing, rotation and emotes in the desktop and phone hangar. Set `STUDIO_DROID_SHOTS` to keep the frames.

Run `node scripts/studio/hangar.mjs` for the offline browser journey from a fresh profile to the campaign. Set `STUDIO_HANGAR_SHOTS` to a directory to capture each step. The test uses a simulated guild directory, a keyless account and an in-memory queue.

## The look

The hall follows the Dreamcast-era lobbies: high-key light, pale hull panelling, periwinkle floors with maroon bands, magenta, cyan and amber light strips, and green CRT monitors. We studied a PSO disc for proportions and palette only. Every shape and texture here is drawn in code; nothing from the disc ships. Each deck gets its own floor, band and light colour (`THEMES` in world.ts), the way the old lobbies did.

Bloom only takes the lamps. Light strips burn at `LAMP` (2.6× white) and the lobby's bloom threshold is 1. Lit paint peaks around 0.85, so it never blooms. The camera stays inside the wall (`CAM_R`) and stops short of the pillar.

The HUD has my plate (aura gem, name, power in use, charge) at the top left, the deck plate under it, and the three nearest droids under the map.

## Controls

In the hangar, use the arrow keys or D-pad to change parts and select a guild. X rolls a droid or a name. Escape or B goes back. Start advances to review. On the review screen, Start focuses **Join & launch**. A, Enter or a tap on the button confirms.

### Plaza controls

| Action | Keyboard | Pad | Touch |
|---|---|---|---|
| Walk | WASD or arrows (Shift runs) | Left stick or d-pad | Left thumb |
| Look | Drag | Right stick | Drag on the right |
| Use | E or Space | A | Tap the station |
| Talk | Enter | Start | Talk |
| Stamp | X, or 1–8 | X | Stamp |
| Menu | R | Y | Menu |
| Face ahead | F | L or R | Walk: the camera swings in behind you |

The lobby reads the pad itself while you walk (`capturePad` in `src/core/pad.ts`). Any window on top gives the pad back, and so does focus anywhere else: the top bar, a guide card, a toast or the Comms dock. From the top bar, Escape (B) or a click on the 3D view goes back to walking.

## Talking

- **Joining decks:** the plaza shows one deck (channel) at a time; the deck lift or the deck plate switches. The lobby never joins a room on its own: if you aren't on that channel (you left it, or signed in with a pasted token), the chat note offers **Join**, so a leave sticks as it does in Comms.
- **Sending:**
  - Stamps are limited to one a second.
  - Anything that looks like a recovery phrase asks first, and is sent only if you confirm.
- **Mute and block:** both are local to this browser. They're on each droid's card, and the ring menu's **People** lists everyone you've muted or blocked, with the way back.

## Where people stand

- **Phase 1:** everyone has a home spot seeded from their Matrix id. No server is needed.
- **Phase 2:** when you stand still, the client writes a room state event, `xyz.structs.lobby.spot`, keyed by your Matrix id. It holds `{x, z, yaw, t}` and is sent at most every 6 s. Everyone else then walks your droid there.

The rooms must allow the event first. A room admin adds it to each deck room's power levels (#sn-corp, #help, #infrastructure):

```
"events": { "xyz.structs.lobby.spot": 0 }
```

You can add it in Element via `/devtools` › Explore room state › `m.room.power_levels` › Edit. Or PUT the whole `m.room.power_levels` content back with that key added. Until then the server answers M_FORBIDDEN, the client stops asking for that visit, and Phase 1 holds.

## Dev

On a dev server, `/lobby?plaza` walks into the plaza without a commander. `&crowd=14` adds a pretend deck of real commanders' PFPs who chat on a timer. Nothing is sent anywhere, and builds drop it (`src/screens/lobby/dev.ts`).
