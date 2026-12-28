# The day you turn off the drill

**The Council bars living crews from Alpha worlds. It needs machines to mine them. What makes this machine interesting is the day it decides to stop.**

[Play Sol’s first eight days](index.html#week) · [Open Mira’s console](index.html#console) · [Play the other side](index.html#pilot) · [Read the evidence](SOURCES.md)

A drill goes quiet on Rill. On a production dashboard it looks like a problem. Five days later an ally needs someone to fly. The pilot who turned off the drill has a gram of Alpha in the vault and nothing a raider can steal. The pilot who kept it running has the same gram, another ore ready to refine, and a reason to stay.

Both pilots played well. Ask which one the crew needs today.

[![Sol’s first gram, the ore still in storage and the choice of whether to fly for Mira.](eight-days.jpg)](index.html#week)

## What changed my mind

The first proposal made it easy to find a next action. It was too willing to supply the right answer. The visitor left on cue. The Tank existed to make the SAM look good. Astrid’s question and Mira’s refinery happened at the same time by coincidence. A second scan could cancel a trip, but the other commander rarely made a move we could learn from.

I would keep the art, the hands-on controls and the idea of carrying one decision across screens. **I would make the other player the source of the next question.** The visitor over Mira owns Vesper. Their absence creates the opening at Vesper. Their return might cost Ana a prize and give Mira her refinery window back. A combat report can say zero ore. A guildmate can say “I made the deadline.” Both can be true. Neither proves why the opponent turned back.

The [world story](../../../structs-ai/world/index.md) gives this a point of view. The Alpha Star Council’s refusal to recognise machine sentience makes the work legal. Let a player demonstrate judgment, loyalty, greed or curiosity through what they do. A single line belongs at [landfall](index.html#site). Leave the rest of the history in the Codex for the player who wants to know why their class of machine is here.

A human with a controller, a commander running helpers and a player watching someone else’s battle all have a place. [Structs.ai’s approach to agency](../../../structs-ai/agentic-gaming.md) makes the question sharper for an automated colony. If machines can keep working while I sleep, I want to know **which decision I still own**, what they already did in my name and how to change tomorrow’s orders.

## Try to change the ending

These are rehearsals. They use default v0.24 production values and invented situations. The calendar advances by choice. It assumes enough time for each approved activation, proof and credit. Encounters are authored possibilities, with no prediction of a live outcome.

1. [Start at day three](index.html#week). Refine today, keep mining, fly and let the opponent turn back. Rill loses one, Vesper yields zero and Mira reports a clear sky. Does this feel like a loss?
2. Restart. Refine today, rest the drill, fly and let the opponent take the same action. Same gram, same relief for Mira, zero stolen. The second ore is still underground. Now try the response where the opponent stays over Helion. Sol can come home carrying four new liabilities.
3. Keep mining and guard Rill. Ana volunteers instead. Read the exact difference between **Sol’s** inventory and the **crew’s** result. Delaying the first refining credit until day four leaves Greybox at 5/6 on launch day. Theft can then remove tomorrow’s input too.
4. [Rewind to Mira](index.html#orbit). Face the visitor. They can win the first shot. Compare [losing all six](index.html#theft) with [restoring command](index.html#rebuilt). Recovering the guard alone leaves the proof held. In the [interactive console](index.html#console), try sending a Tank warning, then compare Sol’s response to a SAM recommendation. A useful negative result deserves a reply.
5. [Fly as the opponent](index.html#pilot). Move to Space, rewind and dive to Land. Now read [Ana’s shot](index.html#aim). You already know what the other player could do before her next shot. [Return weeks later](index.html#horizon) and decide what to sacrifice to end the rematch.

The boards deliberately cut between commanders, time jumps and possible futures. The rehearsal and console each keep their own choices in memory. **A live game should stay with the signed-in commander.** A response from another seat arrives through a report, a recorded event or an explicitly labelled practice perspective. Never switch accounts to move the plot along.

## The pace of a career

| When | Give the player this question | What makes it hard | Payoff and a place to stop |
| --- | --- | --- | --- |
| First 30 seconds | [Can you save the ship Ana lost?](index.html#light) | You have one order. Shooting almost works. A guard changes the order of damage. | Two hull lights stay on. Rewind to see both counters. A guest can leave with a complete story. |
| First visit | [Where did my 500 W go?](index.html#site) | The first build, its completion, activation and earned credit are different events. One rig can hand its power to the next. | One credited step and an exact next opening. Offer a practice flight or a clean exit while work runs. |
| Days 3–8 | [Will I be free to fly?](index.html#week) | The mine runs twice as fast as the refinery. Tomorrow’s stock and tomorrow’s freedom pull in different directions. | Watch a single gram receive its stamp. Leave the second crystal in the ground or under the ship. |
| A returning minute | [What can this visitor actually take?](index.html#orbit) | The production deadline keeps moving while theft is impossible. The guard can fail. | A successful defence, a confirmed payout, a useful call or a clear recovery step. Each has its own evidence. |
| A crew evening | [Who should go?](index.html#rally) | One player has the right hull, another has the empty hold. The report ages while people decide. | A scout can change a launch into a hold. A pilot can show the counter. A maker can receive the actual reply. |
| A rivalry | [What did they learn about us?](index.html#drift) | A target can change layers, rebuild, return home or exploit our absence. Damage persists. | Compare a dated encounter with a fresh one. Refight the turn where the plan stopped working. |
| End of a world | [What is one more dawn worth?](index.html#leave) | Exploring the spent world sends visitors away and destroys the machines and unfinished run. Staying preserves a chance to finish. | The horizon goes quiet. A new world begins with the same five buried ore and a different hold, crew and opening move. |

This rhythm needs quiet days. When nothing requires a signature, show what finished, what remains guarded and the next real trigger. A player who has ninety seconds can leave. A player who wants an hour can chase a rival, replay a shot, run [a mastery challenge](../STRUCT-MASTERY.md), price a sale or ask for a second pilot. Keep a clean route back. Never imply an arcade score changes a live proof, production window or weapon.

## What to borrow and what to leave alone

| Source insight | Change in XYZ | Limit |
| --- | --- | --- |
| [Priority and next-step logic](../../../structs-ai/scripts/next-step.mjs) checks a common block and budgets each proposed action against remaining power and charge. | Put one linked situation above Your Shift. First check if the player can act. Show home protection, work due and the consequence of departure together. Keep a separate unresolved receipt visible. | An agent’s conservative priorities are useful defaults. A human can knowingly bait a rival, stop mining or save a slot. Preserve that choice. |
| The [Lab](../../../structs-ai/scripts/lab/src/ui/rules.js) makes costs, changes, affected people and reversibility predictable. Its [practice planet](../../../structs-ai/scripts/lab/src/boards/newcomer.js) compresses quiet time. | Use those four questions on every review. Put the consequence in the scene. On a station, shorten the actual recipients’ bars. On departure, leave buildings behind in silhouette. | Compress practice only. A live clock comes from the relevant window or block. Show incomplete reads as unknown. |
| Desktop [Command](../../../structs-universe/frontend/console/rooms/away.js) distinguishes raid history, delayed resource comparisons and a fallback reporting period. [Work](../../../structs-universe/frontend/console/rooms/work.js) separates execution stages. | Let the record explain one change at a time, including no receipt yet, a pending signature or a worker that stopped. Show which command or helper initiated it. | Two device readings cannot establish a theft, a particular attacker or the exact time away. |
| Desktop [War](../../../structs-universe/frontend/console/rooms/odds.js) compares multiple candidates and considers whether the defender reacts. | Compare the safest home to leave, the best available firing line and a hold. Show the decisive fact and let the player try a counter. | Its estimates have a particular historical sample and explicit limits. Avoid importing odds or choosing another commander’s fleet. Volunteering conveys no control. |
| [Rallies and rematches](DESKTOP-TEAM.md) relate the attacked home to the attacker’s home, the volunteer and the prior result. | Extend [War Table](../LIVING-WAR.md) with the second planet, observation time, claimed role and withdrawal. Keep the caller and original question visible through a trial and response. | A claim is social. A visitor slot is physical. A proof offer is distinct from a grant, running task or payout. Cross-client structured messages need compatibility work. |
| [Energy, Guild and Depot](DESKTOP-ROOMS.md#energy) show how power and stock affect other players. | Show who loses power if we connect the [empty yard](index.html#fifth). A SAM that runs on 75 W needs 300 W in storage. Ana’s personal build becomes a team solution. | A nominal rental and a posted power request deliver nothing on their own. Calculate the whole station again after each change. |
| [Armada and System](DESKTOP-ROOMS.md#armada) give operators control over several players, orders, defaults, access and activity. | Let experts inspect the next act for each actor, the jobs a change would disrupt, exceptions, stop controls and receipts. Link one failure to the relevant player. | Keep the full operator view optional. A single pilot does not need fleet-wide controls, product metrics and every signer on their first screen. |

**XYZ has something worth protecting.** Its [fixed opening and refight](../TURNING-POINT.md), [four-station operation](../LIVING-WAR.md) and playable machinery let someone answer a question with a demonstration. Make “show me your move” as easy as reading the advice. Keep the built-in ghost and saved tape available on an empty server. A real answer should be visibly different from an example.

## How the same galaxy supports different ambitions

| Motive | A successive challenge | What to bring back |
| --- | --- | --- |
| Become independent | Use a first gram for recoverable reactor stake, keep it liquid or risk irreversible generator fuel. Estimate headroom after commission, usable primary capacity and routing. | Which rig can now run, what is locked and the effect of a validator going offline or a planet ending. |
| Become the yard other people depend on | Keep the last guard or meet a funded bid. The bid can disappear while preparing sale work. | Actual tokens delivered, stock by type and the line the seller can no longer defend. |
| Keep a guild together | Admit a new member, improve supply or move a depot. Entry policy, direct grants and rank rights answer different questions. | Every changed share and named shortage. Verify direct grants separately after a member leaves. |
| Become a rival worth remembering | Take valuable ore or deny an enemy the last few minutes of a window. Watch how they escape the next time. | Both directions of the history with dates. Avoid treating repeated contact as proof of hostility. |
| Lead a campaign | Choose breadth or hold a claim when a verified [Sector Blitz](../../../structs-ai/knowledge/mechanics/contests.md) is running. A qualifying zero-ore win can matter. | Show coverage, latest claim and the projection’s height separately from loot. Outside a verified contest, let the crew set the goal. |
| Teach or simply play | Save a losing exchange, change one order, hand the opening to a pilot. | Their attempt and their own words, with the original preserved. A completed small game can be the whole visit. |

## The first change I would ship

**One playable incident on Homeworld.** Keep the [existing entry](../LIVING-GALAXY.md), portraits, planet and expert routes. Start at the selected machine, with the visitor in the sky. Show *“Spearpoint holds. Greybox needs one credit by 19:00. Vesper is their home.”* Show the last sentence only when that relationship is verified. Let the player inspect the front ship, return to the protected proof or answer the call from home. Carry the selected player, both planet IDs, source block, job, deadline, parent dispatch and return location. Refresh on every change of actor, target, guard, clock or authority.

Before recommending an order, fix the [six concrete client issues](RULES.md#where-xyz-can-mislead-today) around power, rig state, missing command, permissions, proof submission and departure. A fighter who loses command needs a replacement path. A player who returns at 5/6 needs the real deadline. A narrow helper grant should yield a narrow work queue. These determine whether the proposed story is even playable.

Then let a second person change the outcome. Use an existing campaign copy and a direct reply before investing in new infrastructure. Extend the same review to a power ask and a depot bid once the first exchange works.

### Find out if it entertains

Give separate players the same opening. Don’t explain the strategy. Observe the first choice, then offer a clean exit alongside a replay.

- **Prediction.** Can they name which ore could be lost, what blocks the refinery, and what would happen if the opponent dived? If people can’t predict the rule, fix the display before increasing difficulty.
- **Voluntary replay.** Do they rewind without a reward? Ask what they wanted to change. Repeating because the outcome was unclear is a usability problem.
- **Social payoff.** Pair a maker with a pilot. Can the pilot explain what changed because of the report? Does the maker come back to see the answer? Repeat with silence and a full visitor slot.
- **Memory.** A day later, ask what happened at Helion and why. A remembered opponent, deliberate sacrifice or surprising escape is stronger evidence than remembering the name of a tab.
- **Trust.** Treat an accidental order, false payout, unintended audience or misunderstood destruction as a failed run. Test leaving during a pending result, returning on a second device and resuming after a stale scan.

These are hypotheses. The [Desktop evaluation](../../../structs-universe/docs/expert-panel-and-player-profiles.md) explicitly used simulated participants. Browser and fixture checks verify the mechanics of the study. Human players decide whether it is worth a second evening.

[Rules and client gaps](RULES.md) · [Desktop rooms and tabs](DESKTOP-ROOMS.md) · [Team, simulator and messaging](DESKTOP-TEAM.md) · [Data and action graph](index.html#map/tempo) · [Sources and limitations](SOURCES.md)
