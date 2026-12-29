# After the first colony

[Year plan](ROADMAP.md) · [Two fronts](FRONTIER.md) · [Studio checks](../HELION-STUDIO.md) · [Private test worlds](../../scripts/devnet/README.md#campaign-journey-on-a-disposable-devnet)

## Play the same morning from both shores

Nova wakes to the sound of the harbor going quiet. Vela has just arrived over Sundown. Yesterday, Nova saw Vela take a shipment. Today the hold is empty. The danger is losing the last shift at Greybox. Vela sees a shield, a flagship and very little to steal. Either player can decide to leave.

Every sentence in that opening needs a source. Preserve the silence when there is no recorded meeting. A contact from another guild is a visitor until there is evidence of a raid. Check how much power reaches Nova’s share of the grid. Even if the shortfall disappears, Nova still has to start Greybox.

The first year plan asked whether the player could make each move in Helion. The next question is whether a second person sees the consequences, understands who caused them and can act on the same world.

The [Both shores review](BOTH-SHORES.md) follows those consequences through fourteen private encounters. Use the [offline pairs](../HELION-STUDIO.md#both-shores) to ask what people expect the other pilot to see.

## What to try next

The six builds below now have local exercises. [Two fronts](FRONTIER.md), [Homecoming](HOMECOMING.md) and [The last interceptor](COVER.md) follow the design through three more reviews. Take the same incident through the next three sessions. Change one fact at a time so the team can tell what helped.

1. **Can I read the fight?** Start with the shipbuilder in [First move](../HELION-STUDIO.md#first-move), then run the [guard drill](../HELION-STUDIO.md#try-an-escort). With Skylight alone, the bomber takes damage and Greybox loses two health. Add Longshot and Greybox keeps all six. Ask the player to predict both results before each flight. If players treat a counter as protection, change the guard line and the impact moment first. Repeat in grayscale.
2. **Whose problem is it?** Repeat the same shortage with a second person on a different device. Have one pilot answer the call without changing the grid. Offer power, then add one more connection. Each person should be able to name who still needs to start a machine. If the caller believes the first reply fixed the rig, separate the volunteer and power readings further. Check the [quarterly targets](ROADMAP.md#q2--keep-the-lights-on) before adding more actions.
3. **Will I come back?** Leave the pilot free to stay over Rill or answer the alarm at home in [Two fronts](../HELION-STUDIO.md#play-both-sides-of-the-alarm). Record what they expect to find on return. In a separate persistent test world, let a night pass with the browser closed. Compare a quiet night, an actual loss and a loss with missing history. The pilot should be able to explain the change without inventing a culprit. Give them a chance to act before asking what they intend to do tomorrow.

### Follow up on the Sundown tests

- **Combat and QA** · Repeat the [station outage](BOTH-SHORES.md#what-a-power-cut-looks-like-in-battle) with two people. Pause after the lights go out. Ask each pilot whether the next shot will draw a reply and whether the ore is open to a raid. Then let the officer restore power while the attacker is still aiming.
- **Engine and mobile** · On a physical phone, record a cold start, the first Fleet switch and a switch after ten minutes. Compare the moment the alarm appears with the first frame where a target can be selected. The [desktop measurements](BOTH-SHORES.md#how-quickly-can-i-get-back-to-the-fight) show where to look for missed taps and late callbacks.
- **Roster and crew** · Open a saved, busy sky and immediately look for a pilot whose fleet just moved. Track the first usable command, the first correct position and the last name loaded separately. Preserve the two intervening fleet movements while shortening the [saved roster delay](BUSY-SKY.md).

### Conditions for a useful run

- Run the [busy shift](../HELION-STUDIO.md#repeat-the-busy-shift) on a quiet reference desktop and a physical phone before interpreting hesitation as confusion. On a loaded development Mac, two ten-minute runs completed 46 desktop loops and 45 phone-size loops without losing the rendering context. Browser callbacks averaged 44.4 and 43.4 per second respectively. The longest gaps were 2.77 seconds in defenses and 5.45 seconds in orbit. Capture a trace if a stall recurs, including the transition into the scene and a blank-page comparison. Both current samples used the same desktop GPU.
- Separate a missing report from a quiet night. The [return search](../../src/game/helionReturn.ts) checks the latest 64 transactions in the absence. When that page fills, it also looks for up to 32 attacks, 32 completed raids and, when a fleet has moved, 32 fleet moves in the same interval. It keeps up to eight personal reports, with a confirmed ore loss among the first three. A change in roster alone cannot tell us who fired. Compare a withdrawal with an empty raid, then drop the first report and let the player check again.
- During [membership review](../../src/screens/helionAdmissions.ts), test a withdrawn request and a changed station. A withdrawal and identical resubmission between two reads can look like one request. Ask the protocol team for a stable application revision before claiming the two can always be distinguished.

## Next six builds

| Build and owner | What a player should experience | How the team can tell it worked |
| --- | --- | --- |
| 1 · Two shores, combat and QA | Select the named visitor in the sky. See a hit, counterfire and a retreat from both sides. After a loss, find the berth that needs rebuilding. | Play [two commanders](../../scripts/devnet/duel.mjs) on one private node. Compare recipients, hull change and order count on both screens. Break connectivity during aim. A new lock takes a new tap. |
| 2 · What survived, campaign and world art | Return to the damaged harbor and recognize the last visitor. After departure, see the flagship reach a different coast. Make a first choice based on what survived. | Compare [the crossing](../../scripts/studio/helionCrossing.mjs) with a private departure interrupted by a reload. Test missing reports, a quiet return, empty cargo, carried ore and a raider arriving mid-flight. A replay cannot start a second landing. |
| 3 · The cost of joining, economy and guilds | An invitation names the crew, the new rank and the effect on the home grid. A trader can keep someone’s rig alive by providing the missing share. | Match the [invitation](../../scripts/devnet/invitation.mjs) and [rental](../../scripts/devnet/rental.mjs) estimates to actual balances on both sides. Change the invitation or route while it is open. A stale decision sends nothing. |
| 4 · A crew night, social gameplay and automation | One pilot asks for help at the rig. Another taps the call on the globe. An operator pauses one helper before the next move. Everyone can tell whether the call was answered and whether the rig actually ran. | Compare the [two-client relay](../../scripts/studio/helionRelay.mjs) with a consenting pair on separate devices. Include no answer, a withdrawn offer, a different lobby and one failed helper in a group. A signed order must always belong to the pilot the player saw. |
| 5 · The last escort, shipyard and trading | Compare the price of a hull with what its departure would expose. Keep the escort or take delivery of a replacement. Watch the correct guard line change. | Verify stock, funds, placement and active patrol against an isolated node. Reprice a bid before commitment. In [the handover](../../scripts/devnet/exchange.mjs), compare the exposed flagship and the second pilot’s new ship. Ask both pilots what changed hands. |
| 6 · A week at home, QA and research | Come back without a reminder and know what changed. Take a short shift on a phone, then stay through a long battle on desktop. | Repeat the original [quarter tests](ROADMAP.md#twelve-playable-monthly-builds) with people. Include a quiet day, daylight and low contrast, muted audio, reduced motion, physical controls, lost connection and recovery. Record missed inputs and frame spikes alongside player decisions. |

## Questions for each playtest

Ask the player to describe what happened before naming the controls. Stop after five seconds on an unfamiliar scene. Let them make one move. Ask again after a detour and after a night away.

| Pilot | Question | What would make us change the design |
| --- | --- | --- |
| New commander | Which move here will affect your own world? | The player believes a practice order was sent, or waits for a second confirmation after placing a real machine. |
| Returning pilot | What changed while you were away? | A replay is mistaken for an incoming attack, or the pilot cannot return to the rig they were working on. |
| Guild lead | Who still needs help? | A volunteer is counted as a repaired connection or a private request reaches the wrong audience. |
| Replicant builder | Who will still act after you pause? | A queued move looks cancelled, or a changed pilot inherits a previous decision. |
| Energy trader | How much reaches the rig after the next pilot joins? | A player quotes a contract’s gross supply as their own usable power. |
| Shipbuilder | Which ship are you giving up and who loses cover? | The same model in another layer is selected or a changed bid still looks actionable. |

## Evidence to retain

- Record observable intent, the affected pilot and world, the order count and the outcome. Keep one before and one after frame. Exclude keys, identities and private lobby text from shared evidence.
- Keep simulated outcomes, private chain receipts and human observations in separate columns. An accelerated day verifies the rules. It cannot establish a reason to come back tomorrow.
- Allow detail views for account recovery and deliberate administration. Keep routine commands at the site, ship, world or crew that needs them. Use names and visible positions. Keep internal addresses in routing, matching and diagnostics.
