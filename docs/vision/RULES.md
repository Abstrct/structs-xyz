# The decisions the rules give us

[Storyboards](index.html) · [Mira’s shift](index.html#console) · [Decision map](index.html#map/shift) · [Message inventory](MESSAGES.md)

**Let the player feel the difference between keeping the ore and saving the day.** Mira can win the first and lose the second without losing a single hull point. While her Command Ship holds orbit, a visitor can still keep Greybox from finishing. That gives both players a reason to fight, wait or speak to each other.

The [history of Alpha](../../../structs-ai/knowledge/lore/alpha-matter.md) explains why a machine is working here and why raiders wait for ore to come out of the ground. Guilds stamp refined Alpha. Raw ore is untraceable. Put the stamp on **one gram** when Greybox pays out. Leave the other crystals under the lights. The first time someone steals the unmarked ore, players should already know why the stamp matters.

## Three clocks on one shift

| What the commander sees | What changes the decision | A line for the console |
| --- | --- | --- |
| **Today’s production window** | The block containing the credit must precede the deadline. The default boundary is midnight UTC. Show the local equivalent and UTC together. A stopped chain can cost a day. | “Five days credited. A visitor blocks delivery. 56 minutes left.” |
| **My next order** | Charge is blocks since this player’s last charged action. Every key and helper playing that commander shares it. Spending **any** amount resets it to zero. | “Fire now, or guard now and wait five blocks to fire.” |
| **Their chance to steal** | Only the front visitor facing a vulnerable home can have an open raid clock. The shield value changes the earliest legal submission. It never predicts a payout. | “Front visitor. Spearpoint is defending. No raid clock.” |

Give each line its own behaviour. Keep the production deadline moving while a proof waits. Put the next eligible block beside the selected weapon. Show a raid countdown only once a real job exists, and label what opens at zero. A **build** also has an earliest legal block. Unlike production, waiting can make a build or raid easier. A depot sale has its own expiring window.

The [UI guide](../../../structs-ai/.cursor/skills/structs-ui/SKILL.md) describes a client that waits an extra block. The [rules](../../../structs-ai/knowledge/mechanics/building.md), [XYZ charge calculation](../../src/game/empire.ts#L117) and [v0.24 keeper](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/player_cache.go#L193-L200) agree on height minus last action. A five-bar display can show readiness. There is no five-charge storage cap or way to save up two shots.

## Sol’s first eight days

Use the first [training exchange](index.html#light) to teach a move Sol will need at home. Freeze on the two surviving lights, then let the player scrub the three beats in Space.

1. The guarding Starfighter counters for one. The attacker falls from 3 HP to 2.
2. The escort intercepts the whole two-damage volley. Its own hull falls from 3 to 1. The flagship stays at 2.
3. The ready flagship can still reach the attacker. It counters for two and finishes the fight.

**“Your escort took the hit. Spearpoint finished the attacker.”** Remove either counter and the ending changes. A guard needs the target’s layer to block, and reach to the attacker’s layer to fire back. A defender who kills the attacker first can cancel the volley. Keep [the simulator](../../src/sim/chain.ts#L386) labelled as practice. Its fleet exchange omits live planetary cannon and network effects. Use the [full combat rules](../../../structs-ai/knowledge/mechanics/combat.md) and the [catalogue](../../../structs-ai/knowledge/entities/struct-types.md) when presenting a live shot.

After enrolment, verify the player, home, fleet and gifted Command Ship. It needs 50 W spare to arrive online. Every new [planet](../../../structs-ai/knowledge/mechanics/planet.md) starts with **five buried ore and four sites in each of Space, Air, Land and Water**. The fleet has separate slots and a dedicated command position. An offshore extractor keeps all four Land sites free for later. An Ore Bunker needs Land, uses 750 W and adds 50 shield. Every stored ore is still vulnerable.

| Earliest window | What happens in a successful start | What Sol has earned |
| --- | --- | --- |
| 1 | Start the extractor build for one charge and 500 W. Finish the build. The rig arrives off. Activate for two charge, book 500 W and complete the first step. | One mining credit, zero ore. The rig releases 500 W. Use the spare capacity to build the refinery. |
| 2 | Activate and earn the second mining credit. | A run worth bringing back tomorrow. |
| 3 | Earn the third mining credit. The first ore is now exposed. With the refinery ready, start it in **this same window** and earn its first credit. | Four buried, one exposed, zero vaulted from this run. |
| 4–6 | Keep refining. Continuing to mine puts a second ore in the hold on day six. | Two exposed if both runs continued. The refinery is at four of six. |
| 7–8 | Complete the last two refinery steps. | One gram of Alpha in the player vault. One ore still exposed if both runs continued. |

This assumes default rules, sufficient time for every completion and no interruption. With just the commander and flagship drawing 75 W, **575 W total** can run either rig, one at a time. **1,075 W** can run both together. Staggering work is a real alternative to paying for power. At full pace the mine supplies two ore per refinery run. Let Sol decide whether to keep digging as the hold fills. [Production skill](../../../structs-ai/.cursor/skills/structs-production/SKILL.md) · [First credit](../../../structs-ai/examples/transcripts/01-zero-to-mining.md) · [Power budget](../../../structs-ai/knowledge/mechanics/energy.md)

## Mira’s last hour

Mira arrived at Helion with two ore and mined four here. One remains buried. A visiting fleet is now blocking both production submissions and personal depot trades. The visitor’s intent is unknown. An online, surviving Command Ship on station prevents theft even if an overloaded commander cannot respond.

**“Spearpoint holds. Greybox has 56 minutes. Drive the visitor off, watch the approach or help Astrid from here.”** Show attack only if a ready ship can reach the front visitor. Destroying its Command Ship sends that fleet home. Check who moves up before promising that the blockade has lifted.

| New evidence | Next useful interaction | What the interface must preserve |
| --- | --- | --- |
| The rig is off and eligible | Start today’s attempt even with a visitor present. | Verify ore, owner power, charge, today’s lock and activation blocker. The earliest submission is the next block. |
| The rig is on | Show whether a worker is running, paused, unavailable or holding a solution. Offer another task while it works. | One attempt, deadline and accepted signer. Switching off cancels the attempt. A restart needs new work. |
| A solution exists but delivery is blocked | Keep it through a blockade or temporary ore loss while the same job survives. | Recheck the owner, planet, rig, day, attempt, challenge, ore, power, first legal height and submission blocker. |
| The visitor leaves | Review **this** completion. Show the currently selected signer and any automatic sender. | `MsgStructOreRefineryComplete` is separate from activation. A submitted transaction can fail. Keep unresolved submissions visible across reset. |
| Credit lands | Use `action=credited`, `creditedStep` and `payout`. Show “6/6 completed” on the receipt. | On payout the live progress is **zero**, the owner is done for this window and the rig is off. Reconcile the one-ore debit and 1,000,000 ualpha credit. |
| A full window passes without credit | “The run ended. Your six ore remain. Start again when ready.” | Refresh **both** rigs. Yesterday’s 2/3 mining credit can make the next step due now. A destroyed rig loses its run. Rebuilding cannot earn a second same-kind credit that day. |

[Production fields](../../../structs-ai/api/queries/production.md) · [Attempt lifecycle](../../../structs-ai/knowledge/mechanics/hashing.md) · [Keeper credit and payout](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/production.go#L166-L228)

### When Sol helps

“Sol can submit refining proofs for Mira, including future runs. This grant adds no authority to start a rig or spend Alpha.” Show existing rights separately. `MsgPermissionGrantOnObject` adds **Hash refine** (4,194,304) on the owning **player**. The helper’s signing address must also carry the bit. Confirm the helper chose that commander and job. Leaving the guild or stopping a local worker does not revoke a direct grant. Offer `MsgPermissionRevokeOnObject` for that bit and check for any remaining authority through rank. [Permissions by message](../../../structs-ai/reference/permissions-by-message.md) · [Permission checks](../../../structs-ai/knowledge/mechanics/permissions.md)

## One shortage can explain two stories

This branch connects [Mira’s power problem](index.html#power) to [Ana’s missing ship](index.html#stock). Assume 300 W spare from Mira’s own supply. The following figures isolate the new feed with no other station load, supply or binding cap.

| Decision | Mira | North Star |
| --- | --- | --- |
| Pause the 600 W cannon | 900 W free, then 400 W after activating Greybox. | Helion loses 13 shield and an automatic response to counterable attacks on installations. The cannon never covers a shot at the flagship. |
| Rent 1 kW and connect it to a station shared by four commanders | 900 W distributed gives each 225 W. She can start with 25 W left. | Four players benefit. A fictional price of 4 ualpha per 1,000,000 mW per block for 50,000 blocks costs 0.2 g up front. Billing starts at open. |
| Connect an empty Fleet Depot as the fifth user | Each share falls to 180 W. Mira is 20 W short. If the rig was already booked, she is overloaded. | The depot draws a share even empty. A 75 W SAM needs **300 W** in storage. At 180 W the depot cannot accept it. |
| Build in Ana’s fleet instead | Keep the station decision separate. | If Ana still has 80 W free, a Land fleet slot and a ready flagship at home, the SAM fits with 5 W left. The build takes time. |

This gives the quartermaster a question worth asking *before* connecting the depot. **“Who goes offline, and can we store even one launcher?”** A stocked depot underpowered by a later change stops trading and risks sabotage. The crew can postpone connection or route more supply.

Follow `MsgAgreementOpen` to the actual allocation, then `MsgSubstationAllocationConnect` to a valid destination. The latter needs connection rights on the allocation. Connecting a **player** requires permission on both the player and the station. Recheck the destination’s actual share, expiry block and Mira’s usable headroom. For a lasting alternative, a reactor stake normally yields 960 W per gram before diversity adjustments, with delayed withdrawal. Fueling a generator consumes the Alpha. Staking alone contributes no new feed to the shared station.

A bid, an ask and deliverable stock answer different questions. Retail purchase and sale need a powered player at home with no visitors and play plus transfer rights. Purchases require a ready Command Ship. A sale can proceed without one, but requires a built, online, full-health hull, buyer funds and intake, and separate sale work. A settled sale retires the hull and clears guard links. A purchase creates a fresh ID. Price the order in the issuing guild’s exact token and show the current [backing and conversion terms](../../../structs-ai/knowledge/economy/guild-banking.md).

[Energy market](../../../structs-ai/knowledge/economy/energy-market.md) · [Connect and verify](../../../structs-ai/examples/workflows/energy-agreement-setup.md) · [Fleet Depot](../../../structs-ai/knowledge/mechanics/fleet-depot.md) · [Allocation keeper](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/msg_server_substation_allocation_connect.go#L23-L50)

## Let Vesper answer the plan

**Give the opponent one intelligent move.** In [the yard](index.html#fit), a Tank and SAM both draw 75 W and occupy Land. A Tank can fire on Land at three charge. The SAM can fire into Air or Space at five. Neither reaches Water. Astrid’s next question is where the other commander will go **after the first hit**.

Check the target ID when switching between stories. The wounded visitor in [Mira’s duel](index.html#contact) has two hull points. The full-health target in [Ana’s engagement](index.html#aim) must be a different ship. Hull damage never heals. A single clean hit could end the fight if the original visitor came home intact.

| Beat | The opponent has a choice | Ana has a choice |
| --- | --- | --- |
| First shot | A full-health flagship in Air survives a clean two-damage hit with four HP. Its own local weapon cannot counter down to Land. Check guards separately. | Spend five charge to fire. Keeping the same conditions, it takes three clean hits to destroy a full flagship. |
| Between shots | At three charge the defender can move the flagship into Land. It now threatens the SAM but has spent its own charge. It could also move to Water. | Show the firing line break **before** offering the next order. Select a different gun, reposition the flagship, call for a new plan or withdraw. |
| Flagship falls | A surviving ready escort can still attack. With no buried ore, an online owner whose fleet is home can explore and expel every visitor. | Check the queue and actual raid job. Is the prize still there? Is the home fleet needed more? |
| Raid settles | The defender loses the entire stored balance at execution, even when it has fallen to zero. | Match `MsgPlanetRaidComplete` to the raid result, actual stolen quantity and fleet back home. The prize is now exposed on Ana’s side. |

`MsgFleetMove` costs no charge but requires a powered player and online Command Ship for travel. It exposes home and stops new builds, exploration and personal depot trades while away. Pending builds and eligible rig steps can still finish. `MsgStructMove` changes the Command Ship’s layer and costs three. It keeps its [dedicated position](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/struct_cache.go#L823-L844) even when all four regular slots are full. Keep the verbs **Sail** and **Change layer** distinct. [Fleet operations](../../../structs-ai/knowledge/mechanics/fleet.md) · [Scout example](../../../structs-ai/examples/transcripts/02-raid-go-no-go.md) · [Battle and settlement](../../../structs-ai/examples/transcripts/03-combat-and-raid.md)

### After a loss, keep the player in command

At base shield 25 a fresh raid can first qualify after 18 blocks. A destroyed home flagship normally occupies its position for five blocks, then replacing it needs one charge, 50 W and at least 93 blocks after initiation. A replacement alone may be too late. Show surviving guns, a possible departure from depleted ground, and the rebuild path together. At shield 225 a fresh opening takes at least 101 blocks. That changes the race without guaranteeing the repair. A promoted visitor can inherit an older start. Use its own current `raid-work`.

Give the new flagship its own review. Confirm the wreck cleared, build type 1 in the fleet, complete work on its **new ID**, verify online status at home and reassign escorts. If the ship merely switched off, restoring power and activating it can close the raid clock much sooner. The visitor can still hold production. [Defense](../../../structs-ai/knowledge/mechanics/defense.md) · [Rebuild exception](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/fleet_cache.go#L268-L302) · [Shield gate](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/planet_cache.go#L185-L239)

### What counts for the team?

An empty raid can matter in a qualifying [Sector Blitz](../../../structs-ai/knowledge/mechanics/contests.md). Under the first contest’s rules a qualifying cross-guild win can earn 100 for new coverage and 200 for holding the latest claim. Another member repeating it on the same planet can change the holder with no increase in guild points. A later rival can take the claim while coverage remains. Show the defending sector, relevant guilds, current holder, coverage, projected height and closing block. Verify the [contest descriptor and result](../../../structs-ai/api/webapp/influence.md) before claiming credit. The documented first contest closed at block 3,957,791. Do not announce a live contest from that example.

Outside a contest, a crew answer can be its own payoff. A named pilot reporting a changed decision is stronger than a presumed assist. A guild, an agreed ally, a station customer and a player authorized to act can be four different people. Even a friendly visit can block production. [Factions and alliances](../../../structs-ai/knowledge/lore/factions.md)

## The last decision on Helion

Leave the old planet visible until the player understands why the final mining credit changes the options. An empty vein permits departure. It never forces it.

> **Leave two ore exposed or secure one first?**
>
> Stay and finish Greybox if the visitor leaves in time. Explore now and the visitors go home. Your fleet and two ore travel. The extractor, cannon, refinery and five days of refining end here.

Verify that the player is online, the current planet has zero buried ore and the fleet is home. Show **all** planetary losses, including builds in progress, fuel and interrupted work. On the next world, show five buried and two carried. Greybox first can now be the right opening. [Explore](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/msg_server_planet_explore.go#L22-L71) · [Planet completion](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/planet_cache.go#L654-L694) · [Starting conditions](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/types/keys.go#L345-L346)

## Where XYZ can mislead today

These are source findings and suggested acceptance tests. The boards illustrate a proposed experience.

| Check | What to change | Case that should pass |
| --- | --- | --- |
| [Focus](../../src/game/landfall.ts#L84) and [step text](../../src/game/steps.ts#L18) | A held refinery can lose focus to mining. An active booking alone cannot establish that a local worker is running. A timely activation alone cannot secure a credit. | Hold a 5/6 refine with the mine ready. Keep the hold and deadline visible even after opening a crew call. Pause workers and verify the wording changes. |
| [Grid read](../../src/game/empire.ts#L181), [flight check](../../src/game/targets.ts#L248) and [diversity query](../../src/chain/lcd.ts#L151) | Stored grid capacity can overstate usable supply. Use matched owner, height and stored capacity with complete infusion inventory. Add the verified station share to usable primary once, then subtract outgoing load and effective struct load. Zero spare is still online. | Stale stake pushes the reading below 500 W free. Show the actual deficit. Failed share or incomplete inventory keeps the estimate unknown. |
| [Build helper and type picker](../../src/game/actions.ts#L64) and [map helper](../../src/screens/planetActions.ts#L245) | These paths require the very Command Ship a defeated player needs to replace. The ordinary picker excludes type 1. Add the dedicated rescue above. | Lose the flagship, keep firing with a survivor, rebuild after clearance and rebind the escort to the new ID. |
| [Advice](../../src/game/advisor.ts#L61) and [power switch](../../src/game/actions.ts#L116) | Replace “Charge full” with the next possible order. Describe what a specific switch cancels or exposes, especially a production attempt, the flagship or the single allowed cannon. | Switch off the cannon. A 600 W increase and a 13-point shield loss appear together. A shot at a fleet unit never promises cannon fire. |
| [Crew selection](../../src/screens/ops.ts#L400), [work discovery](../../src/pow/pow.ts#L414) and [automatic submission](../../src/pow/pow.ts#L244) | A direct grant check for any Hash bit can lead into all four kinds of work. Filter by effective rights and explicit scope per kind. The proposed single-proof review is distinct from the current automatic submission toggle. | With refine-only authority and concurrent mine, build and refine jobs, show only the permitted completion as actionable. Sending it once leaves automation unchanged. |
| [Departure](../../src/game/actions.ts#L95) and [advisor](../../src/game/advisor.ts#L35) | Put the warning on the eligible empty-vein path. Waiting for an empty player hold is one strategy. | With two carried ore, explicitly offer stay and explore. A failed planet read cannot trigger a departure. |

**Recover in the same place.** Read the [failure reason](../../../structs-ai/api/error-codes.md) with the attempted action. A single error family can represent very different decisions.

| What failed | A useful reply | Where the player goes |
| --- | --- | --- |
| Build refused for capacity | “You already have one cannon.” Check the type limit before offering watts. | Select the existing cannon and inspect its state. |
| Shot rejected | “They moved to Land.” Use this only after a new reading confirms the move. A positioning error can also mean the fleets no longer meet. | Refresh the two fleets and queue before suggesting a different weapon. |
| A second charge action collides | “Another order used this commander’s charge.” | Show the last committed action and recalculate the wait across keys. |
| No answer after sending | “Result unknown. Checking the original order.” | Keep the transaction reference. Reconcile before enabling a retry. |

## Evidence and scope

This pass used the local **structs-ai** checkout at `d04b868` and the **structsd v0.24.0** tag at `0cc3a0b` in the adjacent `structs` checkout. Links into structs-ai assume the sibling checkout. The tagged source links identify the exact rules checked locally. The [Codex crosswalk](../../../structs-ai/reference/codex-crosswalk.md) distinguishes story names from executable rules. The examples above use authored readings and default rules. No live account, network, gameplay order or player study was involved.

The gameplay review scanned 148 tracked files across [skills](../../../structs-ai/.cursor/skills/index.md) (21, including onboarding support files), [knowledge](../../../structs-ai/knowledge/index.md) (29), [reference](../../../structs-ai/reference/index.md) (23), [schemas](../../../structs-ai/schemas/index.md) (5), [API](../../../structs-ai/api/index.md) (49), [examples](../../../structs-ai/examples/index.md) (18), [integration patterns](../../../structs-ai/patterns/README.md), [streaming](../../../structs-ai/protocols/streaming.md) and the [error catalogue](../../../structs-ai/errors.json). It combined close reading of gameplay rules, workflows and selected handlers with programmatic review of the broader corpus, including repeated command, field and error tables. Generated skill mirrors were excluded.

All 110 request names in the [XYZ inventory](messages.js) match the active RPC inputs in [the tagged transaction schema](https://github.com/playstructs/structsd/blob/v0.24.0/proto/structs/structs/tx.proto). Structs.ai lists 109 request field rows and discusses the governance-only `MsgUpdateParams` separately. That agreement establishes naming coverage. The missing Command Ship replacement path shows why a message count alone cannot measure whether a player can recover.

For implementation, use the [chain records](../../../structs-ai/schemas/records.md) and [message fields](../../../structs-ai/api/transactions/messages.md) for commitments. Use [indexed history](../../../structs-ai/knowledge/infrastructure/database-schema.md) for context and [stream events](../../../structs-ai/api/streaming/event-types.md) to prompt a fresh read. Check source heights after reconnects. A missed alert or a missing [Desktop receipt](../../../structs-ai/knowledge/infrastructure/structs-desktop.md) cannot establish what happened. Preserve unresolved orders until the committed result and affected objects can be reconciled.
