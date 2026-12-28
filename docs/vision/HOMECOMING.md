# Bringing the fleet home

[Year plan](ROADMAP.md) · [Two fronts](FRONTIER.md) · [Play the rehearsal](../HELION-STUDIO.md#play-both-sides-of-the-alarm)

Nova is back at Helion. There may be two ore on the pier or ten. Lyra is still in orbit. One of Nova’s ships took a hit over Rill. Two lamps on Lasersword are lit. The decision at home depends on all four facts.

## What the third review changed

The previous rehearsal ended with the visitor in the sky. That frame asked the best question in the game and offered only **Restart**. On a quiet landing, **Inspect home** could arm the flagship. A missing flagship could also bury the visitor in the opening report. Guild members could suggest checking a report without attaching anything.

The next builds follow one object through the whole decision. When an escort arrives at a rig, for instance, the pilot should recognize which rig they wanted to protect, which escort they received and whether it actually stands guard.

## Playable sequence

| Pass | Player intent | What the player should see | Acceptance check |
| --- | --- | --- | --- |
| Shore leave | I want to look around. | Inspect the quiet shore from the opening. The ground and empty pads take focus. | Inspect another layer, return and plan a refinery with no order. See [the shift](../../scripts/studio/helionShift.mjs). |
| Alarm | I need to know if the fleet made it home. | See a visitor ahead of the empty berth. See a changed escort even when the guard count stays the same. | Cold return with no flagship, pilot change, reordered guards, malformed readings and a new guard. Keep earlier observations separate from the present. |
| Return fire | I can save the last step if I can clear orbit. | Start with the cargo and hull damage from the raid. Pick a returning ship. See counterfire and decide who takes the next shot. Revisit the same unfinished machine. | [Two routes](../../scripts/studio/frontierPreviewCheck.mjs) plus an [escort loss](../../scripts/helionPractice.test.mjs). One aimed shot per order. Clearing a hold earns no production credit. |
| Another pair of eyes | I need a ship that can protect this refinery. | From a rig, ask for an escort design. A second pilot can inspect the pad, offer a named hull on the right layer and leave the decision with its owner. | [Two phones](../../scripts/studio/helionRelay.mjs) with `--power --escort`. Reject a changed pad after review. The suggested hull is a preview. No reservation, assignment or volunteer count can follow from sharing it. |
| Spare power | I can start one rig or offer power to somebody else. | Compare the two shifts and the gap for the other rig. In the crew call, see how a third pilot would affect today's offer. A helper’s own shortfall stays visible even when paused. | One 500 W start with 650 W free leaves 150 W. At Sundown the proposed feed leaves 250 W spare for Nova with two connected, then a 100 W deficit with three. Recheck the station before connecting. |
| Last escort | I need to replace a wounded guard. | Compare a matching ship already at a depot with building locally. Return to the machine whose protection matters. | Retire the comparison on a changed ward, actor, berth or price. Keep delivery separate from protection. The first irreversible decision belongs to the buyer. |

## What would make us change course

Run two sessions without coaching. On the first, let the player choose which fleet to fight. On the second, change only the condition of the returning escort. If the pilot issues the same orders without noticing the damage, move the health cue closer to the point of aim. If a caller sees the suggested escort and believes it is already guarding, stop there and change the preview. Repeat both comparisons in reduced motion and grayscale.

Keep three sets of evidence. Browser fixtures show interactions and scripted outcomes. The disposable chain can prove who issued a real order and which colony changed. Human sessions establish whether the choice was clear and worth repeating. A real-device sustained watch, permanent hull sales and a release decision remain open.
