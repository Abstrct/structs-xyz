# Notifications

Open the **bell** to catch up without leaving the current screen. **Priority** shows defense alerts and requests for review. **All** includes receipts, milestones and public activity. Opening a view marks the entries it shows as read. If something arrives while you’re reading, **Show new** refreshes the list when you choose. Escape returns focus to the bell.

## Which events deserve an interruption?

The review found 213 direct calls to `toast()` across 47 source files and 22 calls to `banner()` before this change. A battle anywhere in the galaxy could put a red **Watch** offer on screen for seven seconds, as often as once every 20 seconds. A single raid against a commander could announce both the loss and the ore taken. The feed separates urgency from how often the network sends reports.

| Situation | Importance | What the player sees and why |
| --- | --- | --- |
| Incoming fire, hostile arrival, raid start, shields down, raid loss, theft or grid failure affecting a commander you control | Urgent | A red count and one brief warning. A response may still protect the colony. The feed links to the planet, replay, grid or commander. |
| Order failed, outcome unknown, ship lost during your attack, queued moves waiting for the vault, or initial connection failure | Attention | An amber count and a **Review** entry. Check the Queue or destination before acting again. Raw errors stay with the order. |
| Direct message or mention outside the room you’re viewing | Attention | A **Review** entry names the sender and opens Comms. Ordinary conversation stays in chat. |
| Successful orders, proof receipts, production steps, promotions, lessons, missions, restored power or shields, enemy withdrawal | Update | A mint dot signals unread results. The Queue and service record retain the details. |
| Sampled public battles or activity around a pinned commander outside your control | Ambient | A feed entry with no badge or warning. Open a replay or profile at your convenience. |
| Campaign replies, colony decisions and guild handoffs | Station badge | New transmissions light **Homeworld → [Your Shift](LIVING-GALAXY.md)**. Guild Watch keeps its station inbox. Open either when ready to make a decision. |
| Copy, validation, an immediate blocked action or a local confirmation | Current interaction | One short message near the edge. An ordinary success leaves an actionable warning in place. |
| Countdown, overtime, knockout and battle result | Combat cue | The active battle can take centre stage. The next cue replaces the previous one. |
| Signing, spending, accepting a shared campaign or taking another consequential action | Explicit decision | The relevant review screen owns consent. Feed buttons only open destinations. They never sign, retry or accept an order. |

## How delivery works

- The count combines unread urgent and attention entries, up to **9+**. An urgent entry takes colour precedence. Warnings pass taps through and never take focus. On Homeworld they briefly replace the resource readout. Active battles, running Mastery drills, menus and dialogs keep their controls clear.
- Defense combines reports from one transaction for each affected commander. Repeated reports with the same source, level and grouping key within 30 seconds of the last report update the text and count. Distinct loss receipts stay separate.
- **Quiet on** suppresses the in-game warning and notification sounds. The feed and badge keep working. **Settings → Alerts for your commanders** lets you mute individual defense categories. With browser permission, **Desktop notifications** can report defense events, pinned commander activity and direct calls in Comms while the tab is hidden. This switch is independent of Quiet.
- The feed lives in this tab’s memory, with up to 60 entries including at most eight ambient items. Reloading, forgetting the vault or choosing **Clear all** clears the feed. Quiet is a browser preference. Message bodies stay in Comms and signed orders stay in the Queue. Clearing the feed leaves those records intact.

## Verification

`npm test` covers incident grouping, destinations, mute settings, retention and stale entries. `npm run test:notifications` sends a burst of synthetic events to the Homeworld shipyard and checks touch targets, focus, filters, Quiet, navigation and clearing with no orders submitted. Set `STUDIO_NOTICE_SHOTS` to save frames. `npm run test:war` checks the briefing badge and opening the transmissions by hand.
