# Two fronts

[Year plan](ROADMAP.md) · [After the first colony](NEXT.md) · [Bringing the fleet home](HOMECOMING.md) · [Studio findings](../HELION-STUDIO.md)

Vela has a clear shot at Nova’s flagship. A second pilot, Lyra, appears over Morning Star. The sightline to the target stays steady. The warning above it belongs to home. Vela can finish the shot, look in on the last shift, or give up the raid and sail home.

That moment gives the next round of work a test. Can a pilot explain **what they stand to lose somewhere else** before committing? A visit establishes presence. Only a witnessed attack, loss or completed shift establishes the outcome.

## What the second review found

The [six builds](NEXT.md#next-six-builds) connect individual orders to their results. In a long session each screen still tended to answer one question in isolation. A field of targets said little about a colony left undefended. Two machines could each promise a start on the same 650 W. A volunteer could answer a call and still leave the requester guessing about the sky. The first three changes below put these choices together.

## The playable sequence

| Order | Player decision | How the world answers | Evidence to collect |
| --- | --- | --- | --- |
| 1 · Two fronts | Stay over Rill or answer a visitor at home? | A home signal shows the closest unfinished shift and its verified progress. Inspecting the signal drops the firing lock. Compare raid timing, exposed ore and the reset. Stay, visit the rig or recall. | [Three private pilots](../../scripts/devnet/duel.mjs) with `--relief` see the arrival and recall independently. [Simulated raid](../../scripts/studio/helionRaid.mjs) rechecks a changed visitor queue and verifies an interrupted shot stays unsent. |
| 2 · The last watts | Finish Greybox or start Lasersword? | Offer both machines at the point of choice. Show how much each start would leave. Follow the selected rig across Land and Water. Retire the comparison if power changes or the reading expires. | [Shift playthrough](../../scripts/studio/helionShift.mjs) starts with two individually affordable rigs. One deliberate activation, no automatic fallback. Exact fit removes the warning. |
| 3 · Eyes on the colony | Trust a sighting, ask for a fresh look or visit? | A volunteer can check privately, then choose whether to send a count and time. The caller keeps the offer and can recheck independently. | [Two phones](../../scripts/studio/helionRelay.mjs) compare one reported visitor with zero on recheck. [Private pilots](../../scripts/devnet/helpCall.mjs) separate an answer from a credited shift. |
| 4 · What the pilot sees | Which defense can reach me and which machine needs me? | Put guard routes, weapon reach and return fire on the correct hulls. Show work, holds and earned steps on the rig. Let shape carry the distinction when color or motion is absent. | Check the target under camera drag, keyboard focus, touch and reduced motion. No aim preview may queue a shot. Hide operating signals on stale or private readings. |
| 5 · Rehearsal | Can I change my mind safely when the stakes change? | Rehearse a full crossing between orbits in a local practice game. Keep the controls, sightlines and consequences consistent with command. Keep the practice label visible. | Try both outcomes in clean guest profiles. Reject stored identities, block external traffic and ensure the player can restart. |
| 6 · A sustained watch | Can another pilot follow the same sequence without a guide? | A long session should survive an interruption, lost focus, a changed offer and a tactical retreat. Preserve where the pilot was looking. Discard authorizations that no longer apply. | Repeat the busiest moments over ten minutes. Record visible frame timing, input latency, rendering cost, stability, wrong decisions and recoveries. Test the nominated phone separately. |

## Six seats in the same encounter

| Pilot | First thing to show | Leave this choice with the player |
| --- | --- | --- |
| First colony | The available pad and the hull that fits | Start a build or inspect another layer. A first visit must never sign anything. |
| Returning commander | A current visitor before a remembered shift, then any recorded loss | Replay a verified exchange, pick a replacement, or keep the escort on duty. |
| Guild leader | Which crew member is waiting, what they asked for and the current observation | Recheck, respond, or leave the request available to someone else. |
| Replicant builder | Separate the helper lacking power from the helper that already started work | Pause one, inspect one, or restore standing orders only after a deliberate choice. |
| Energy trader | The recipient’s actual share, the station load and the next connected pilot | Compare the spare feed, keep it in reserve or commit after checking the terms. |
| Shipwright | The exposed machine and the surviving guard before any ship changes hands | Keep the escort or sell and check the newly exposed unit. [The last escort](../HELION-STUDIO.md#the-last-escort) follows a second pilot’s purchase after the sale. |

## Limits of the evidence

[Local scenarios](../../scripts/devnet/README.md) exercise disposable chain accounts, accelerated production windows where needed and a simulated guild service. The screenshot gallery shows scripted sequences. The four human playtests, actual lower-end hardware measurements and a production rollout still need separate evidence.

A remembered signal belongs to the same pilot and colony. A disconnected world can present its last observation. It cannot promise live timing. Never infer a pilot’s intent from their guild or from an old encounter.
