# The worlds we leave

**A planet runs out of ore. What will the next crew know because you were here?**

**[Proposed 2027 production plan](ROADMAP.md)** · [Twelve monthly builds](roadmap.html) · [Six roles](roadmap.html#crew) · [Break the lock](roadmap.html#layers) · [The missing 200 W](roadmap.html#power)

The first playable story from this study is now in XYZ. Open **Base → Helion** or visit `/helion`. The [play guide](../HELION.md) explains what carries forward, what the simulator resolves and how to branch a replay.

For the live version, open **Play live** or visit `/live`. The [3D controls](../HELION-FIELD.md) connect the choice of a pad, guard or target to its order. The [live bridge guide](../LIVE-BRIDGE.md) explains how the visitor queue, production windows and confirmed exchanges shape the story.

**[Read the second review](SECOND-READ.md)** · [Play Sol’s first eight days](index.html#week) · [Gameplay rules](RULES.md) · [Desktop rooms](DESKTOP-ROOMS.md) · [Team play](DESKTOP-TEAM.md) · [Source coverage](SOURCES.md)

Mira gets home with an hour to spare. The ship over Helion can’t touch her six ore while her flagship holds. It can still cost her five days of work. Astrid has found the visitor’s home, Vesper. If the crew puts pressure on Vesper and the visitor turns back, Mira could finish the run. Ana could fly home empty and be the reason the crew celebrates.

Weeks later the same opponent is back. This time the mine is empty. Mira can end the blockade by leaving Helion for good. Her buildings will be lost. The pilot who flew her design is still asking for her advice.

**Make that the campaign.** The player is a machine commander in the Resource Wars. Their livelihood depends on turning finite, stealable ore into Alpha Matter. Their power and choices affect other commanders. Over several worlds they become the person a crew turns to for a particular kind of judgment.

[Open the branching storyboards](index.html) · [Try the console](index.html#console) · [Follow a decision](index.html#map/shift) · [Look up a message](index.html#messages)

[![Mira can stay over Helion and still help Astrid. The proposed console highlights the held refinery step and keeps the crew question visible.](console.jpg)](index.html#console)

Open `docs/vision/index.html` locally in a browser. No server or account is needed. The boards, console and figures are design proposals with fictional data. They cannot sign, send, join a room or connect to the network. In the boards, choose a response to follow the story. The filmstrip and arrow keys visit all 50 frames, including alternate outcomes. The eight-day rehearsal and Mira’s console are independent. Each keeps your choices until you restart or refresh. The filmstrip visits authored alternatives directly.

## Why change the experience?

The most interesting decision in [Practice flight](../../src/game/homeDrill.ts) can end with the same ore balance either way. Turn back and keep one ore. Press on, gain one at Vesper and lose one at home. A balance of **1** hides the entire story. Where receipts support it, show both movements. Where they don’t, say what was actually observed.

The same problem appears at larger scales. A pilot sees a winning volley and still has an empty hold. A builder sees a request and has no buyer. A player who rents power can still be short at the refinery. The game already has most of the evidence to explain these outcomes. We ask the player to piece it together across too many screens.

I would keep the fleet models, painted places, direct controls, arcade games, command line and six expert hubs. **Replace the competing recommendations with one decision that follows the player between those places.** The three views in the prototype cover the work at hand. The existing tools stay reachable directly.

| Here | What belongs here | What moves with the player |
| --- | --- | --- |
| **Colony** | Homeworld, orbit, the actual fleet and selected machine. Open the full Deck, map or Trade tools on the relevant object. | The planet, selected slot, deadline or deficit and the cost of leaving. |
| **Crew** | The current objective and question. War Table holds the conversation. Guild Watch supplies the scan, yard and flight tools. Concourse and Chat stay available for open conversation. | The author, sender, world, requested station and parent dispatch. A visible way back to the original question. |
| **Record** | Orders, proof work and explicit replies, each identified by source. The bell interrupts for immediate risks. The record explains the outcome later. | A receipt and object link, or the exact practice tape or reply. No inferred credit. |
| **Anywhere** | Direct entry to Battle, Watch, Mastery, Academy and Lab. Keep saved start preferences, deep links and expert shortcuts. | Preserve the starting object and mode. Return from a drill to that rig or flight, even if the original decision now needs a fresh read. |

The decision appears in the existing place. A tap on low power opens the relevant connection with **“Greybox needs 200 W”** still visible. The player sees what pausing the cannon would cost. If they rent instead, they follow the allocation through connection to an actual new reading. Only then does “Start step” become useful again.

## Five boards for a whole career

| Sequence | What the player wants now | What they are working toward | A moment worth keeping |
| --- | --- | --- | --- |
| [01 · First flight](index.html#first) | Sol has a minute and wants to beat Ana’s losing order. Guard or fire from the same opening. | Learn to read a threat, choose a guild and plan for a flight on day eight. Decide how much ore to leave underground. A guest can leave satisfied after a single turn. | On a successful guard the escort loses two hull points. The flagship loses none. Those two steady lights tell the story. |
| [02 · Keep the lights on](index.html#return) | Mira wants five days of work to count. Inspect a visitor, fight to clear the sky, rally the crew, rebuild or miss the day. | Sustain a colony. Learn which load to pause, when to buy power and what help to authorize. | Only one of six crystals enters the vault. Five remain on the apron. A miss leaves all six and a clear recovery path. |
| [03 · Cover the sky](index.html#ask) | Astrid needs an answer. Compare the two 75 W hulls from the same Land slot. | Become someone the crew trusts. Test, save, choose an audience and hand a reproducible question to a pilot. | Fly as the target. Climb into Space and the lock follows. Dive to Land and the Tank would have been the right gun. |
| [04 · The second scan](index.html#scan) | Ana wants four ore without losing the fleet. Scan again, hold when the slot fills or inspect a later opening. | Learn when to withdraw and what it takes to complete a raid. Leave the next scout a reason to return. | A hold gets a quiet ending. On the other branch the battle ends with empty cargo doors. Four crystals arrive only with settlement. |
| [05 · Leave Helion](index.html#horizon) | The rival returns to a spent world. Mira can try to outlast the blockade or leave with two stored ore. | Carry judgment, fleet and relationships across planets. Reconsider the first building when landing with ore already aboard. | The drill falls silent. The refinery stays lit. On the next world the familiar landing shot means something different. |

## Let the player disagree with the advice

These motives are hypotheses for playtesting. A player can try the same shot all evening without becoming a miner. An engineer can change the war without ever firing. Even six exposed ore can mean different things to different commanders.

| Player intent | What the player may choose | Information that changes the advice |
| --- | --- | --- |
| Protect a colony | Refine, keep the fleet home, delay a build | Which ore can be secured today, actual visitor pressure and a reliable reset time |
| Bait a rival | Leave ore exposed on purpose and watch the approach | Who can fire first, whether the cannon is online, which fleet is at the front and what could be lost |
| Raid for profit | Leave a defended home to pursue a short opening | Fresh target hold, minimum wait, queue position, ability to break the defence and the value of work delayed at home |
| Supply the guild | Build a hull, keep it for patrol or sell into a funded bid | Power slack, trade terms, external proof requirement and which firing line the seller loses |
| Operate shared infrastructure | Add capacity, accept a new member or leave a safety margin | Effective share per connection, who falls below load, leases ending and authority to make each change |
| Direct several commanders | Keep the main fleet ready while helpers work | Projected next order by actor, standing transfers, signer availability and a visible stop control |
| Improve or teach | Refight one volley, race a ghost or post a challenge | What stays fixed between attempts, what was omitted and whether another player actually responded |

Allow a player to pin one goal for the session. Use it to break ties between useful next steps. Never infer a permanent role from a purchase, a loss or a long absence. If a player dismisses a recommendation, keep the underlying risk legible at the point of commitment.

## What the console should know

Use one small set of facts to keep continuity. Retain the network, acting player, observed owner, world, selected object, source, time or block, reason for opening and return destination. When relevant, add the campaign and parent dispatch, or an order ID. A link may identify an object. It conveys no authority. A change of account, owner, network, quote, queue position or active target invalidates an affected review. Keep the draft and explain what changed.

| Evidence | What the player can safely conclude | What to show next |
| --- | --- | --- |
| **Observed** | Two compatible readings differ. No intervening sequence is known. | Previous and current values, the reading times and a link to receipts. On a fresh device show “First reading here.” |
| **Reported** | A named sender shared a copy. The author asks a specific station about a world. | Show the goal, age, sender, claimed author, visibility and **Recheck**. Silence in a limited lobby history means “No reply seen.” |
| **Practice** | This order worked in this scenario. A historical volley has a fixed outcome. | Explain the seed, changed variable and omissions. Offer to send a lesson or inspect real inventory. |
| **Saved / posted / answered** | A local draft, a delivered copy and a direct reply are separate facts. | Preview the entire audience and payload. Only a same-world direct answer from the requested station closes that call in that copy. |
| **Pending / confirmed** | A sent order can still fail. A settled order has a receipt. Its effect may still be refreshing. | Show waiting reason, signer, result height, updated object and what remains at risk. Preserve an unknown outcome until it can be checked. |

**A team is more than a roster.** The roster tells us who belongs. The substation tells us who shares capacity. A depot shows what is offered. A call tells us who asked for help. A permission says who may act. Only an explicit reply tells us what someone found useful. Keep those six meanings distinct and put each beside the decision it changes.

## How the decisions connect

[Explore all 28 decisions](index.html#map/sail). Pick a question, follow an outcome, then open a related message to see the current surface, key inputs, source file and result to verify. The graph connects things the player might inspect next. It never implies automatic execution.

[![Three inputs to a departure decision lead to holding, arriving, rechecking or verifying a move.](decision-map.jpg)](index.html#map/sail)

```mermaid
flowchart LR
    V[Vein and free site] --> B[Build and mine]
    B --> T1{Keep digging?}
    T1 -->|Rest the drill| F
    T1 -->|Take the next ore| H[Stored ore]
    H --> R[Refine one ore]
    R -->|Short on power| G[Check shared grid]
    G -->|Rent and connect or shed load| R
    R -->|Confirmed payout| A[Vaulted Alpha]
    A -->|Fuel| G
    A -->|Convert to tokens| D[Depot]
    H -->|What stays at risk?| F[Hold or sail]
    R -->|Visitor holds proof| V1[Inspect front visitor]
    V1 -->|Lost flagship| B1[Restore command]
    B1 -->|Recheck queue| R
    V1 -->|Call for help| C[Crew request]
    C -->|Compare both homes| S[Scan the target]
    S -->|Layer and guards| T[Test a design]
    T -->|Acquire for my fleet| D
    T -->|Reply with the lesson| C
    D -->|Verify online hull| F
    S -->|Capacity and prize| F
    F -->|Hold and explain| C
    F -->|Fleet present| X[Command or recall]
    X -->|Exchange recorded| P[Replay or practise]
    P --> T
    X -->|Eligible proof settles| H
    V -->|Empty ground and fleet home| L[Review lost machines and runs]
    L -->|Stay| R
    L -->|Explore| V
```

## The review behind the boards

- [The day you turn off the drill](SECOND-READ.md) explains the revised narrative, pacing, player motives and the first change to ship.
- [Gameplay rules and client gaps](RULES.md) checks the examples against structs.ai and the tagged v0.24 implementation.
- [Desktop rooms and tabs](DESKTOP-ROOMS.md) and [team play, Messages, Intel and Sim](DESKTOP-TEAM.md) compare Desktop functionality with XYZ. The [source inventory](SOURCES.md) covers both local repositories.

- [Home, industry and operations](HOME.md) covers 30 decisions across entry, identity, production, power, finance, depot, automation, support and progress.
- [Crew, combat and learning](CREW.md) covers 28 decisions across exploration, Intel, guilds, discovery, coordination, live combat, replay and practice, plus the evidence each team signal can support.
- [Message coverage](MESSAGES.md) checks all 110 active v0.24.0 requests. There are 76 dedicated paths including proofs and guild signup, 33 Forge-only forms and one governance request. A dedicated control may still need authority or an external proof.

## What I would build first

**1. Make the return trustworthy.** In a reproduced case, a visitor, an away fleet and a ready 5/6 refinery produced three local leads. With two crew calls, [the current selection](../../src/screens/homeBriefing.ts#L198) displayed the visitor and both calls. The final step disappeared. Group the fleet and visitor with the exposed hold and deadline before ranking. Surface missing evidence and unresolved orders first when they prevent a safe choice. Keep one explicit crew question, then a personal goal or independent deadline. Preserve the selected station. Let the player inspect all remaining work.

At the same time, fix the [departure warning](MESSAGES.md) on the eligible empty-vein path and reconcile recall and combat consent across surfaces. Selection should preview a target. Unlock should restore the preview. A deliberate, labelled final action should queue the order. Treat standing orders as a separate authorization with visible scope.

**2. Ship one complete handoff.** Pilot the [console sequence](index.html#console) with the existing refinery, calls, yard and receipt views. Add the return path and a persistent question before expanding to every station. Test answering from home while submission is held. Then test the missing lobby, the unposted draft, changed crew copy, missed reset and late receipt.

**3. Extend the pattern where it earns its place.** Follow one rental to usable watts and one blueprint to a verified online escort. Carry the relevant cost into each review. Add the old-world panorama and replies only after players can distinguish local memories from verified history. Keep direct expert routes fast throughout.

## How to tell whether it works

Run the current interface and proposal with separate first-time and returning players. Rotate which version they see first. Give them the situation without naming a menu. Capture the choice, the facts used, time to a useful decision, backtracking, and the point where they think a commitment occurred.

- **On a phone with 90 seconds**, can Mira explain what is blocked, what is due and how much one successful run protects? Can she help without sailing?
- **Across two devices**, can Sol find the original request, identify who can see the answer and explain which decision changed? Repeat with an older campaign copy and a filled visitor slot.
- **On a controller**, can Ana change her mind after a fresh scan, avoid an unintended order and explain what would justify a second attempt?
- **After several weeks**, can Mira name what will be destroyed, what will travel and why she might build a refinery first? Repeat with a failed planet read and active automation.

Treat an unintended order, mistaken audience, false payout or misunderstood world loss as a failed run. Compare comprehension before optimizing speed. Keep a visible focus target, text alongside every colour or sound, a still version of each effect and a direct exit. A quiet shift should have a satisfying stopping point.

## Reproduce the review

The reference client is `8eca276`. The gameplay study uses structs-ai at `d04b868e` and structs-universe at `df056c0e` including its local changes. These are source findings, authored scenarios and browser checks. Human playtests are still needed. The [phone preview](phone.jpg) uses an emulated viewport. The viewer supports mouse, touch and keyboard. Controller behaviour above is a design requirement to test in the game.

From the repository root, with dependencies installed, run `node --import tsx docs/vision/check.mjs` for message coverage, graph links and gameplay examples. Run `node docs/vision/layout.mjs` with Chrome for the responsive layout and console journeys. Pass a directory to save previews. The study reuses the game’s paintings, fonts and droid layers. [The model renderer](models.mjs) renders the existing Three.js hulls with transparent lighting for these stills. No game bundle, network protocol or stored player data changes.
