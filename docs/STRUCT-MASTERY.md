# Struct Mastery

The last gap in the shaft is about to cross the beam. You can wait for a clean lock or gamble your streak on one more shot before time runs out.

![Four clean locks send a laser down an offshore extractor on Helion](mine-blaster.jpg)

## Get in the machine

- On [Homeworld](HOMEWORLD.md), select a built extractor and choose **Mine Blaster**. From a refinery, choose **Refinery drill**. **Homeworld** brings you back to that production station.
- On **Deck**, select a compatible machine and choose **Struct Mastery**. The station shows the machine’s serial number, location and operating environment. Open **Stations** to switch drills.
- From **Base → Struct Mastery** or `/mastery`, anyone can try **Practice** for 30 seconds, even before joining a guild. A completed, surviving structure of the matching type unlocks **Daily** and **Classic** for its commander. It can be powered down.

The simulations run entirely in the browser. They leave your production, power, combat stats and orders alone. There is no transaction, fee or resource reward.

![The station for Helion’s Lasersword 5-14](struct-mastery.jpg)

## Nine jobs on seven machines

| Machine | Drill | Daily | First move |
| --- | --- | ---: | --- |
| Ore Extractor · 14 | Mine Blaster | 1:00 | Tap as the top gap lines up with the beam. Lock the rows in order. Reset a bad lock before the last row fires. |
| Ore Refinery · 15 | Machine Chemical Romance | 1:30 | Walk to the crusher. Read the symbols, mix the recipe at the synthesizer and bring the flask back. |
| Planetary Defense Cannon · 19 | Last Line of Defense | 1:30 | Hold fire over a raider. Watch all four fronts and intercept the big ships before they escape. |
| Jamming Satellite · 17 | We Be Jammin’ | 2:30 | Drag to change orbital speed. Pulse when incoming missiles enter the ring. A miss takes longer to recharge. |
| Orbital Shield Generator · 16 | Don’t Hack the Planet | 1:30 | Hold the opposite wave as a pulse crosses the gate. Match its height to keep your streak. |
| Orbital Shield Generator · 16 | Containment | 3:00 | Select the flood and ban it. Free up CPU before scanning for the next infection. |
| Ore Bunker · 18 | Bunker Clean-Up | 1:30 | Drive the sweeper through the dust. Brake near volatile ore. You have three hits. |
| Ore Bunker · 18 | Running the Gauntlet | 1:30 | Choose a load and deliver it on the right. Avoid the impact marks on the return trip. Heavy cargo earns more and takes longer to stop. |
| Field Generator · 20 | Reconnect | 1:30 | Grab a plug and guide it to the socket with the same symbol. Keep the cable clear of anomalies. |

<p>
  <img width="30%" src="jam-phone.jpg" alt="Intercepting missiles above the planet">
  <img width="30%" src="bunker-phone.jpg" alt="Sweeping the ore bunker">
  <img width="30%" src="reconnect-phone.jpg" alt="Connecting the first cable on the generator">
</p>

**Touch and mouse** work on the playfield and on the labeled controls below it. On a phone, rotate sideways to put controls beside the field. **Keyboard** uses arrows or WASD, Space or 1 for the main action, 2–5 for additional actions and R for Reset in Mine Blaster. **Gamepad** uses the stick or D-pad, A, X, Y and the two shoulders. Pause with Escape, P, B or Start to read tips. Switching away also pauses the clock.

## Beat your last shift

Each UTC date gives everyone the same Daily course for that game. Classic has its own clock and scoring rules. A clean blast in Classic buys five more seconds. Chain four shots for a ×4 multiplier. Some Classic games can extend to six minutes.

The **Logbook** keeps separate bests for Practice, Classic, today's Daily and the best Daily across dates. It also shows your last ten Classic scores. The records and ghost preference are local to this browser and commander. If storage is unavailable, new records last for the tab.

Turn **Race ghost** on to play the same course as your best run. Violet marks show the other run’s locks, taps or switches. In Mine Blaster, compare times at each shaft. **Copy replay** creates a link anyone can watch at 1×, 2× or 4×. A viewer with access to the mode can also race it. Older daily links remain watchable after midnight UTC.

## Play with your guild

**Guild → Classic** ranks the current roster’s submitted bests. **Submit best** reviews the score, player and guild before it sends anything. XYZ replays the run locally and checks ownership and the signed-in guild device. The existing guild API stores the high score for this player, game slug and interface (`structs-xyz`). It receives no recording. XYZ reads the roster, checks up to 20 players at a time with three requests in flight, and shows how many it could check. Use **Check more** to extend the list. Equal scores share a place.

**Guild → Today** is a friendly race among recent challengers. **Challenge guild** asks before posting a replay link to the guild lobby. XYZ scans the latest 100 available lobby messages for up to ten matching plain, unedited replay posts. It simulates the inputs for today’s course and shows each sender’s best score. A post can disappear when retracted or when it leaves that window. Anyone can forward a link, so the sender may be different from the original player. Very long recordings can be copied locally but may exceed the lobby limit.

These are casual competitions. The existing API stores all-time scores. It has no daily reset or server-side proof of play. The replay fragment contains the course and controls. It omits account details, the local machine ID and any claimed score.

## Development

[Station definitions](../src/game/mastery/catalogue.ts) map each drill to a struct type. The [flight recorder](../src/game/mastery/tape.ts) loads individual games on demand and steps them at 60 Hz independently of rendering. Keep drawing separate from the course random stream. Version changes to the simulation or input format so a link cannot silently replay a different run.

- `npm run typecheck` and `npm test` cover input timing, scoring, round trips, saved records, eligibility and guild requests.
- `npm run build` then `STUDIO_DIST=dist npm run test:mastery` exercises the four browser sizes, replay invitations and isolated guild fixtures. Set `STUDIO_MASTERY_SHOTS=studio/reports/mastery` for captures and `STUDIO_MASTERY_PERF=1` for two-second animation samples. Use `STUDIO_MASTERY_WIDTHS=320` to isolate the smallest profile.
- `STUDIO_DIST=dist npm run test:homeworld` checks both station round trips, a clean offshore strike, production records and the order queue. The screenshots above use synthetic commanders or guests.
- `npm run studio -- --only=build` checks the largest cold drill and station image alongside the shared bundle budgets.

## Credits and artwork

Game concepts, names and rules come from [playstructs/structs-minigames at f96db1c](https://github.com/playstructs/structs-minigames/tree/f96db1cf86f8c5ee5f6f0398dee90ba198069f53) under the [Apache License 2.0](structs-minigames-LICENSE.txt). XYZ reinterprets the games with its own TypeScript simulations, rendering, controls, scoring, challenges and integration with Homeworld.

The [nine station illustrations](../public/img/mastery/) use the built-in ImageGen tool. Each source atlas contains three panels in catalogue order. The WebP files use 1024 × 504 crops starting at y = 4, 516 and 1028, encoded at quality 79. The active playfields are drawn in code. The original generation prompts follow.

<details><summary>Panels 1–3</summary>

Use case: stylized-concept. Create a game art atlas. TALL portrait image 2:3. Exactly THREE independent horizontal widescreen anime key art paintings stacked vertically from edge to edge, equal 1/3 height panels, zero gap, absolutely no borders, text or logos. Each painting individually composes as a dramatic wide 2:1 panoramic landscape. In all THREE paintings keep main subject around x=68% on the right half and quieter open space on left. AAA sci-fi anime space industry, bold ink linework, precise mechanical design and cel shading, lush watercolor backgrounds, gleaming edge lights, crystalline lighting effects, volumetric atmosphere, vivid midnight/navy shadows, painted 1990s Japanese movie posters. All original designs. No people. TOP THIRD: Deep inside an underground blue rock mining shaft, a huge badass industrial tangerine and ivory armored laser drill fires a brilliant golden vertical laser from above into glowing faceted turquoise crystals at the bottom of screen sending off hot sparks, rock fractures and luminous fragments. MIDDLE THIRD: In a sprawling orange lit lava refinery, an adorable angular orange service droid holds up a glass reagent canister of incandescent pink fluid among a maze of pipes and glowing chemical vats, showers of sparks. BOTTOM THIRD: A heroic colossal white and blue naval twin-barreled planetary defense railgun from a rocky coastal fort fires golden flak skyward at a squadron of sleek invading jets overhead in a pale teal sky over an ocean at sunset.

</details>

<details><summary>Panels 4–6</summary>

Use case: stylized-concept. Create a game art atlas. TALL portrait image 2:3. Exactly THREE independent horizontal widescreen anime key art paintings stacked vertically from edge to edge, equal 1/3 height panels, zero gap, absolutely no borders, text or logos. Each painting individually composes as a dramatic wide 2:1 panoramic landscape. In all THREE paintings keep main subject around x=68% on the right half and quieter open space on left. AAA sci-fi anime space industry, bold ink linework, precise mechanical design and cel shading, lush watercolor backgrounds, gleaming edge lights, crystalline lighting effects, volumetric atmosphere, vivid midnight/navy shadows, painted 1990s Japanese movie posters. All original designs. No people. TOP THIRD: Orbital view of an extraordinary ivory and golden angular jamming satellite in close perspective above the arc of a blue cloud-covered Earthlike world, firing turquoise expanding circular waves into a swarm of red missile trails against deep space. MIDDLE THIRD: A gigantic faceted turquoise hexagonal planetary energy dome shimmering over the capital city at night, intercepting an incoming magenta energy waveform. BOTTOM THIRD: An armored futuristic underground data vault with rows of glowing cyan server towers. At center-right a luminous bright orange spiked polyhedral computer virus hologram surrounded by glimmering rays of data, emergency red lights, cobalt blue shadows.

</details>

<details><summary>Panels 7–9</summary>

Use case: stylized-concept. Create a game art atlas. TALL portrait image 2:3. Exactly THREE independent horizontal widescreen anime key art paintings stacked vertically from edge to edge, equal 1/3 height panels, zero gap, absolutely no borders, text or logos. Each painting individually composes as a dramatic wide 2:1 panoramic landscape. In all THREE paintings keep main subject around x=68% on the right half and quieter open space on left. AAA sci-fi anime space industry, bold ink linework, precise mechanical design and cel shading, lush watercolor backgrounds, gleaming edge lights, crystalline lighting effects, volumetric atmosphere, vivid midnight/navy shadows, painted 1990s Japanese movie posters. All original designs. No people. TOP THIRD: a compact orange and ivory robotic sweeper on speedy caterpillar treads with large round scrubbing brushes drifts past giant glowing mint ore storage cylinders in a dusty underground bunker, low angle, dynamic dust trails. MIDDLE THIRD: racing across the battlefront at sunset, an orange and white armored ore hauler carries glowing teal power cells through a storm of falling missiles, distant water towers, black smoke and explosions. BOTTOM THIRD: an adorable floating yellow maintenance robot with a single large glowing blue camera eye on a tether uses its metal claw to repair huge bundled multicolored loose wires spilling from a power panel against a dark violet room; vivid short circuit electricity sparks.

</details>
