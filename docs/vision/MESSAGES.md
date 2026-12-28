# Where a decision becomes an order

[Browse the message index](index.html#messages) · [Follow the decision map](index.html#map/shift) · [Read the design review](README.md)

**The shortest path to a better console is to finish the player’s decision.** Someone who rents power still needs to deliver it. Someone who builds a hull to fill a bid still needs a buyer. Someone who clears a raid still needs the refinery step to land. Keep the original need visible until the relevant state changes, even when that takes several messages.

## Coverage at structsd v0.24.0

The [inventory](messages.js) contains one row per active request type. Search by the exact protobuf name or the action in the viewer. To form a type URL, prefix the name with `/structs.structs.`.

| Support in the index | Count | What the player can use |
|---|---:|---|
| `live` | 76 | A dedicated console path exists. This includes 71 game or management actions, four proof completions and one guild-mediated signup. A path may have prerequisites outside the client. |
| `partial` | 33 | The schema supplies a [Forge form](../../src/screens/forge.ts). The review found no dedicated player flow. The caller must supply context, rights and values. |
| `codec` | 1 | `MsgUpdateParams` is a governance request. Forge lists it but hides the authority field. The standard player flow supplies a creator, which cannot serve as the module authority. |
| `absent` | 0 | No active Structs request type is missing from the generated schema. |

These counts describe client code paths. They do not certify that a particular account, form or live deployment can execute every request. The review used local source and issued no orders. Ordinary reads, event types, responses, unrelated Cosmos modules, practice, replay, local saves and chat posts are outside the count.

| Decision area | Dedicated | Forge only | Governance | Total |
|---|---:|---:|---:|---:|
| Colony | 7 | 2 | 0 | 9 |
| Production | 2 | 0 | 0 | 2 |
| Fleet | 2 | 0 | 0 | 2 |
| Combat | 6 | 0 | 0 | 6 |
| Depot | 2 | 4 | 0 | 6 |
| Grid | 13 | 1 | 0 | 14 |
| Fuel | 6 | 0 | 0 | 6 |
| Market | 13 | 1 | 0 | 14 |
| Bank | 4 | 3 | 0 | 7 |
| Transfers | 2 | 1 | 0 | 3 |
| Membership | 11 | 1 | 0 | 12 |
| Guild | 3 | 11 | 0 | 14 |
| Permissions | 4 | 6 | 0 | 10 |
| Identity | 1 | 3 | 0 | 4 |
| Governance | 0 | 0 | 1 | 1 |
| **Total** | **76** | **33** | **1** | **110** |

## Five places where the player can lose the thread

### 1. The last vein is empty. Do I finish refining?

**Proposed review copy** — “You’ll take 2 stored ore and your fleet. You’ll lose the refinery with 5 of 6 steps completed along with your extractor and cannon. Stay to refine / Review departure.”

That is a real choice. An empty vein by itself leaves the planet active. The final mining step moves one buried ore into the player’s hold. A successful `MsgPlanetExplore` completes the old planet and moves the fleet. Completion requires zero **buried** ore and a fleet at home. **Stored** ore belongs to the player and travels. Planetary slot occupants are destroyed, including unfinished builds. A destroyed rig loses its run. Visiting fleets are sent away.

The [Deck advisor](../../src/game/advisor.ts#L35) and [replicant policy](../../src/game/replicants.ts#L156) wait for an empty hold, a conservative strategy. The [manual confirmation](../../src/game/actions.ts#L95) warns only when buried ore remains, a case the chain refuses. At zero it can skip the loss warning entirely. Show the departure inventory on the eligible path and surface any standing order that could make this choice. Never infer depletion from an unavailable reading.

The pinned keeper sources establish the sequence.

- [Mining payout](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/production.go#L202-L227) and [player-owned storage](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/player_context.go#L36) distinguish the two ore balances.
- [Explore handler](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/msg_server_planet_explore.go#L30-L70) is the only gameplay caller of `AttemptComplete`. The [depletion check](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/planet_cache.go#L475-L477) and [planet completion](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/planet_cache.go#L654-L694) determine when the world closes.
- [Structure destruction](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/struct_cache.go#L697-L728) calls [production teardown](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/production_cache.go#L343-L390). [Player relocation](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/player_cache.go#L452-L456) and [fleet migration](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/fleet_cache.go#L436-L449) update location.

### 2. The rig is running. Will it pay?

`MsgStructActivate` can start work during a blockade. A [fleet at the head of the planet’s visitor list](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/production.go#L30-L62) blocks submission. Show the specific submission blocker, deadline and active job. After the visitor clears, recheck eligibility and wait for `MsgStructOreRefineryComplete` or `MsgStructOreMinerComplete`. Use the credited step and payout event to celebrate the right outcome.

On the other side, an attacker can win a volley without taking ore. [Raid settlement](https://github.com/playstructs/structsd/blob/v0.24.0/x/structs/keeper/msg_server_planet_raid_complete.go#L49-L155) requires the first eligible fleet, a vulnerable current planet and valid work. `MsgPlanetRaidComplete` takes stored ore and sends the fleet home. Show the actual amount and return together.

### 3. A guildmate asked for help. What did I authorize?

The owner grants the required Hash permission on their player via [Guild Hall](../../src/screens/guild.ts#L395). The helper separately adds that player in [Ops](../../src/screens/ops.ts#L400). The [proof engine](../../src/pow/pow.ts#L412) discovers eligible work. A chat request grants nothing. Stopping local help leaves the grant in place. Offer a review when the job ends. The current Revoke button removes the displayed set, so show unrelated rights that would also be lost.

### 4. I paid for power. Why is the colony still dark?

An [agreement](../../src/ui/economy/market.ts#L117) creates an allocation. Carry its ID through to [Connect](../../src/ui/economy/power.ts#L369), verify destination authority and show the share after losses, existing loads and caps. Return to the blocked struct when actual headroom is sufficient. A shared hub may still leave a particular player short.

### 5. I built the requested hull. Has the guild received it?

The [Depot sale form](../../src/ui/economy/depot.ts#L383) requires a current bid, eligible hull and sale work supplied by `structsd`. The browser’s four standard proof tasks exclude sale work. Offer a fresh quote and an honest exit if the bid closes. Only the settled sale confirms delivery. A quartermaster who needs to change the bid or connect depot power still has to use Forge.

One related naming issue can direct the player to the wrong trade. [Forge](../../src/screens/forge.ts) calls `MsgGuildBankConvertToken` “Tokens to alpha”. The [Banks flow](../../src/ui/economy/banks.ts) and protobuf define it as a swap between two guild tokens through alpha. Redemption uses `MsgGuildBankRedeem`.

## How to audit or extend the map

The review compared client revision `8eca276` with the local structsd tag `v0.24.0` at `0cc3a0b9ec0974dcfd668ab862f9ab562ec0575d`. The 110 active [service requests](https://github.com/playstructs/structsd/blob/v0.24.0/proto/structs/structs/tx.proto#L23-L176) match [MSGS](../../src/wallet/schema.gen.ts) exactly. [The generator](../../scripts/gen-msgs.mjs) selects active RPC inputs. `MsgPlayerResume` lacks an active RPC. The declarations for `MsgStructBuildCompleteAndStash`, `MsgStructStorageStash` and `MsgStructStorageRecall` have commented-out RPCs.

Each row names a primary decision area to prevent double counting. A screen may use many messages and several screens may use the same one. The `source` path points to the action builder, proxy, worker or generic form. Dedicated coverage follows callers to the UI, including [portrait edits](../../src/screens/lobby/lobby.ts) and [structure verbs](../../src/screens/planet.ts). Uncalled rename helpers, simulation cases, labels and event readers alone do not count. The `needs` and `outcome` fields give decision inputs and checks to perform after confirmation. Some are recommendations for the new console.

The viewer loads `messages.js` as a classic script defining `const messages = [...]` so it can work offline. The array is JSON-compatible. After a schema change, compare names and check for duplicates from the repository root with Node.

```sh
node --input-type=module <<'NODE'
import { readFileSync } from 'node:fs'
import { deepStrictEqual } from 'node:assert/strict'
import { MSGS } from './src/wallet/schema.gen.ts'
const source = readFileSync('docs/vision/messages.js', 'utf8')
const rows = JSON.parse(source.slice(source.indexOf('['), source.lastIndexOf(']') + 1))
deepStrictEqual(rows.map(row => row.name).sort(), Object.keys(MSGS).sort())
NODE
```
