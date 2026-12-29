# Devnet: the client's write path against a private chain

A single-node Structs chain on localhost, at the version the public testnet runs, for proving
that signing, the tx queue and the proof engine work for real. Nothing here talks to a public
network: `pnpm devnet:vite` runs the client with `VITE_GRASS_URL=off`, so not even the guild event
stream is dialled.

## 1. Build structsd at the deployed version

Without touching your checkout of the chain repo:

```bash
git -C ../structs worktree add /tmp/structs-v0.24.0 v0.24.0
(cd /tmp/structs-v0.24.0 && go build -o /tmp/bin/structsd ./cmd/structsd)   # a few minutes the first time
git -C ../structs worktree remove /tmp/structs-v0.24.0
```

(`/cosmos/base/tendermint/v1beta1/node_info` on the testnet says which tag to build.)

For the automated [independent private worlds](#independent-private-worlds), including the week and crossing, skip the shared chain setup below. Export `STRUCTSD` with the absolute path of the v0.24.0 binary and run the chosen check from the repository root.

## 2. Shared local chain

```bash
export STRUCTSD=/tmp/bin/structsd
pnpm devnet            # = setup.sh all: init + start + bootstrap
pnpm devnet env        # addresses, player ids, URLs
pnpm devnet stop
```

- Ports: RPC 36657, LCD 31317, gRPC 39090, P2P 36656 (all 127.0.0.1; override with RPC_PORT etc.).
- `init` writes genesis with the repo's `config.yml` dev overrides (ualpha everywhere,
  `guildCharterDifficultyRange 2`, `guildCharterReactorAge 5`), LCD on with unsafe CORS, RPC
  `cors_allowed_origins ["*"]`, `timeout_commit` = `$BLOCK_TIME` (default 1s).
- `bootstrap` follows `tests/test_chain.sh`: alice (genesis validator) makes an allocation and a
  substation and founds guild `0-1` (two alpha, paid from her vault); a fresh test mnemonic
  (`.home/test-mnemonic.txt`) gets HD index 0 and 1 funded by bob, delegated (the staking hook
  creates the player) and joined to the guild; index 2 is funded but never a player; alice explores
  a planet to be a target.
- Mining and refining go one step a day. `DAY_SECONDS=100 pnpm devnet` makes the chain's day 100 s, so a
  whole mining run takes five minutes (`STEP_WORK` sets a step's work, 600M by default).
- Faster clock for builds (a refinery opens about 350 blocks in): stop, set
  `timeout_commit = "150ms"` in `.home/config/config.toml`, start (~3–5 blocks/s).

## 3. Client

```bash
pnpm devnet:vite                     # http://127.0.0.1:5186, HMR off (other edits won't reload the page mid-tx)
node scripts/devnet/cdp.mjs          # headless Chrome + control server on 127.0.0.1:9555
node scripts/devnet/e2e.mjs --wait-proof
```

`cdp.mjs` keeps one Chrome (profile in `$PROFILE` or a temp dir, so `/reload` keeps the vault and
the queue). Drive it by hand with curl:

```bash
curl -s localhost:9555/eval --data-binary @scripts/devnet/helpers.js       # window.e2e helpers
curl -s localhost:9555/eval -d 'JSON.stringify(e2e.jobs())'
curl -s localhost:9555/eval -d 'e2e.traceJobs()'                           # record every job transition with heights
curl -s localhost:9555/cdp -d '{"method":"Network.setBlockedURLs","params":{"urls":["*/cosmos/tx/v1beta1/txs"]}}'
curl -s localhost:9555/shot -d /tmp/x.png ; curl -s localhost:9555/logs ; curl -s localhost:9555/quit
```

The vault passphrase the scripts use is `devnet-pass-123`.

## 4. Guild flows (signup, replicants) without a real guild stack

- `mock-guild.mjs` is a dependency-free Guild API for one devnet guild: `/guild.json`, `/api/timestamp`,
  `/api/guild/this`, `/api/auth/signup` (202, then the guild owner's key broadcasts
  `guild-membership-join-proxy <address> <pubkey> <signature> --player-name <username>`), `/api/auth/login`
  (cookie session), `/api/auth/logout`, `/api/auth/player-address/<a>/guild/<g>/player-id`.
  `setup.sh all` starts it on 127.0.0.1:31318 (log `.home/mock-guild.log`) and points guild `0-1`'s
  on-chain endpoint at `http://127.0.0.1:31318/guild.json`. A second guild: `GUILD_ID=0-2 GUILD_SIGNER=<key>
  node scripts/devnet/mock-guild.mjs 31319` and update that guild's endpoint.
- The page calls the mock guild directly, as it calls any guild: the mock answers CORS (with
  credentials) for pages on this machine, and the page accepts a loopback guild only while it and the
  chain are both on loopback. Open the devnet at http://127.0.0.1:5186, not localhost: the mock's
  session cookie is `SameSite=Lax` like a real guild's, so the browser sends it only within the same
  site, and 127.0.0.1 on any port is one site.
- `pnpm devnet:vite` runs with `VITE_GRASS_URL=off` (no public GRASS feed).

## Campaign journey on a disposable devnet

This optional write test creates fresh identities with the local guild. Use a **new disposable devnet home** and a local binary built from v0.24.0. The setup script resets the home it is given. For the short test days used here, start the chain with these environment values in the same shell.

```bash
export DEVNET_HOME="$(mktemp -d)/node"
export STRUCTSD=/tmp/bin/structsd
BLOCK_TIME=210ms DAY_SECONDS=24 STEP_WORK=10000000 bash scripts/devnet/setup.sh all
npm run test:devnet:helion
npm run test:devnet:campaign
bash scripts/devnet/setup.sh stop
```

The test requires the default local ports, the devnet chain ID and the loopback mock guild. It supplies its own private Vite build and Chrome profiles. In `test:devnet:campaign` the first profile claims a planet, orders both rigs and repeats real activations until one ore becomes one Alpha. Then it builds a Tank through the shipyard, activates it only if needed and goes on patrol. The second profile scouts a local planet outside the ore shortlist, checks the friendly warning, deploys and verifies the move on chain. It ends at arrival. The test does not sell a ship or claim raid loot.

On the same setup, `test:devnet:helion` starts a fresh commander through the lobby and opens the live bridge. The fleet already has its flagship. The player previews a mine, commits once, inspects power and starts mining. The check verifies the finished Lasersword and its first credited step directly against the private node. The new commander stays in `/live` for the entire sequence after signup.

Two longer checks start their own [independent private worlds](#independent-private-worlds). Set `STRUCTSD` to the absolute path of a local v0.24.0 binary. These checks use separate ports and 24-second days. Skip the shared setup script for both.

- `npm run test:devnet:week` completes three mining shifts with Lasersword, builds Greybox and refines for six shifts. The [shift checks](shifts.mjs) compare the selected rig, day and step with the node, check the countdown appears after each credit and verify both the rig’s and the pilot’s progress. The hold gains one ore, then refining consumes it and adds one Alpha.
- `npm run test:devnet:crossing` mines five ore over 15 shifts. It cancels one departure, signs the next and reloads as soon as the order is pending or successful. After reopening, it verifies the committed journey, the closed colony and the arrival of the same fleet, flagship and cargo. It follows the recommendation to build Greybox on the new shore and stops with the refinery ready.

### Name a world and fly a raid

On a separate fresh chain, add a pilot called Vela. Vela commands the flagship at Rill and belongs to a different crew. Leave the ports from the first run free.

```bash
export DEVNET_HOME="$(mktemp -d)/node"
RIVAL_WORLD=1 BLOCK_TIME=450ms DAY_SECONDS=24 STEP_WORK=10000000 bash scripts/devnet/setup.sh all
npm run test:devnet:skirmish
bash scripts/devnet/setup.sh stop
```

The new pilot tries an invalid name, closes without publishing, then publishes Beacon Cove from the bridge. The test looks for a single change on the node. It searches for Vela by name, launches for Rill, selects both flagships in the scene and fires once. The test compares enemy health before and after the shot and checks that the same fleet returns to the same home. Shield, damage and recall come from the local chain. Loot and destruction are separate outcomes.

To run only the deployment check, use `node scripts/devnet/campaign.mjs --sortie`. The legacy `e2e.mjs` walkthrough predates the hangar and campaign.

### Independent private worlds

The following checks use [privateWorld.mjs](privateWorld.mjs). Set `STRUCTSD` to the absolute path of your local v0.24.0 executable. Each check creates a separate home, local accounts, a private chain ID, loopback ports and fresh Chrome profiles. It stops its own node and removes its temporary home on exit. No running dev server, existing devnet home or personal account is needed. Start these checks from the repository root.

Run `npm run test:devnet:studio` to play each case in turn. The [runner](studio.mjs) records progress, duration and outcome in `studio/reports/helion-private.json`. A failed case lets the others continue and sets a failing exit code. The following commands list the cases without starting a node or browser, run just the two longer campaigns, then repeat one case without replacing the original report.

```bash
npm run test:devnet:studio -- --list
npm run test:devnet:studio -- --only=week,crossing
npm run test:devnet:studio -- --only=crossing --recheck
```

`--recheck` writes `studio/reports/helion-private-recheck.json`. For cases that support screenshots, set `STUDIO_PRIVATE_SHOTS` to a directory. The runner creates a subdirectory for each selected case.

| Command | What is exercised in the browser | Independent evidence |
| --- | --- | --- |
| `npm run test:devnet:relief` | Nova, Vela and Lyra share two fronts on three isolated browsers. Vela has a shot lined up when Lyra appears at home. | Opening the warning clears aim. Staying costs no order. Recall clears Sundown while Lyra remains at Morning Star. Compare the return volley on both ships and verify Lyra’s withdrawal. |
| `npm run test:devnet:intervention` | With Nova's browser closed, Lyra destroys Vela's flagship over Sundown. Reopen Nova's game. | Replay the recorded hit and check who is in orbit now. The two actions must distinguish the defeated ship from the remaining threat. |
| `npm run test:devnet:live-intervention` | Leave Nova online with Vela in the sights when Lyra takes the shot. | Retire the old lock. The owner sees the recorded kill and current visitor without an automatic replay, order or new personal hit. |
| `npm run test:devnet:withdrawal` | Vela recalls while Nova is away. Lose Nova's first history read, then check again from the ship log. | The second search covers the original interval. Only then can the crew name the withdrawing pilot. Health, cargo and order count stay put. |
| `npm run test:devnet:return-shift` | Leave an extractor at Sundown with Vela in orbit. Follow the same withdrawal back to the machine. | Inspection keeps the rig idle. Only Nova's next command starts it. Check the player, planet and first mining credit against the node. |
| `npm run test:devnet:deferred` | Nova finishes the work before Vela arrives and resumes orders during the blockade. | Check the same order through three blocks. Zero attempts until Vela leaves, then one completion and one credit. |
| `npm run test:devnet:cancel-finish` | Cancel the final order while Vela holds orbit. Resume orders and wait at least 13 blocks on each side of the withdrawal. | No retries or premature payment. Finish the same shift on the rig. One activation, one credit and one lit socket. |
| `npm run test:devnet:blockade` | Nova chooses to mine with Vela overhead. Vela inspects the idle extractor and sees it switch on. | Credit stays blocked until Vela recalls. The same attempt earns one step without a second start. Neither pilot gains ore from that first step. |
| `npm run test:devnet:duel` | Vela joins Horizon and deploys. Cut station power while Vela takes aim at Sundown. Restore it at exact demand and answer the shot. | Both pilots see that the flagship holds orbit without returning fire. Compare the hits, the two health readings and the fleet’s home position. |
| `npm run test:devnet:rebuild` | Continue the duel to a lost flagship and select its cleared berth to replace it. | Compare both destruction reports and the cleared command position. The old hull can disappear before the next query. Verify the new hull, owner, ambit and fleet. |
| `npm run test:devnet:cargo` | Play three accelerated mining shifts before the duel. Follow the stolen ore home to a refinery preview. | Check one raid completion, the defender’s empty hold and the exact gain on the other account. The preview sends no order. |
| `npm run test:devnet:fronts` | While Vela inspects home, Nova hits Vela’s flagship at Sundown. Rejoin the fight, strike again and head home before the raid finishes. | The signal and the returned ship agree with Nova and the node. No sight remains locked. Check exactly three attacks, a single ore transfer, both balances and the fleet’s home position. |
| `npm run test:devnet:manual-fronts` | Turn automatic completion off for the extractor build and for the final breach. | Finish the build on its pad and the raid in orbit. Check Vela's order count and a single ore moving between the two holds. |
| `npm run test:devnet:lookout` | On a capped grid, pause Lookout, check Greybox and bring the gun back. | Compare the 200 W shortfall and 400 W projected surplus with actual free power and shield and cannon counts. |
| `npm run test:devnet:help-call` | Ask for help at Lasersword. Visit, watch a shift and return to the same request. | Two independent node pilots and a local chat fixture. Verify the visitor issued no order and only a real credit advanced the work. |
| `npm run test:devnet:help-power` | Vela offers a spare, prepaid feed. Cancel it, change the destination’s load and review again. | Confirm an explicit connection only after a fresh review, the new share for Nova, no additional payment and a separate first mining credit. |
| `npm run test:devnet:depot` | Find an escort from the formation, reject a price change and buy a hull. Put it on guard and reload. | One ship in initial inventory. Check buyer balance, delivered hull and guard assignment. This case stops before selling. |
| `npm run test:devnet:handover` | Reef prepares a sale while Breakaway guards Spearpoint. Cancel once, decline the first review and lower the bid while the next review is open. After a new review, sell and inspect the exposed flagship. Shoal buys from the same yard. | The stale price sends nothing. Verify the 0.031 payment, missing hull, released duty and power, new stock and the buyer’s 0.039 debit. The replacement is a distinct, unassigned ship. Both pilots reload. |
| `npm run test:devnet:exchange` | Repeat with existing sale documents and the original 0.032 bid. | The stock v0.24.0 program prepares the documents against the private node. Only the player’s final decision in Helion authorizes the sale. |
| `npm run test:devnet:night` | Close the defender’s Chrome process for the last hit. Reopen at Sundown. Ask the node for a single history row, refresh the same pilot during the read and check the follow-up searches for attacks, cargo and movement. | The old pilot sees the spent hold and the original opponent, can review the engagement and choose the empty command berth. No automatic replay or second order. |
| `npm run test:devnet:week` | Mine and refine with the same pilot for nine accelerated shifts. | Check each activation, completion and new credit with both the pilot and the machine. The hold gains one ore, then the vault gains one Alpha. |
| `npm run test:devnet:crossing` | Empty a world, cancel a departure, then reload after signing the next journey. | Confirm exactly one journey after signup, five carried ore, the original flagship, the old world closed and Greybox built on the new shore. |
| `npm run test:devnet:remember` | Remember Lasersword, exit Chrome and miss an entire accelerated day. | Compare the new attempt, retained player choice and on-chain credit count. Opening the view never starts a shift. |
| `npm run test:devnet:admission` | Visit an applicant. Withdraw, change rights while approving, cancel and decide a fresh request. Close and reopen the crew drawer with approval still pending. | Compare the signer, applicant, rank, roster and both station shares. Check that the applicant and officer both see the 75 W risk. Follow **Inspect depot** after settlement and verify the stored Breakaway and halted trade. |
| `npm run test:devnet:invitation` | Ask, withdraw, review a revoked invitation, decline another and join Horizon. | Inspect the signing pilot, entry rank, both stations and power per connection. A revoked offer sends nothing. |
| `npm run test:devnet:team` | Run a Producer and a Raider under a 300 W limit. Pause the Raider after a Gambit build is queued and restore supply with orders paused. | Verify each account independently. Only the two expected Raider messages may advance its sequence. |
| `npm run test:devnet:team-power` | Continue the team exercise. Build Lasersword, pause the Producer and reduce the shared supply to 500 W each. Choose the Raider as supplier, cancel once, then connect the idle 1 kW feed. | Check both helpers remain paused. Only the Raider signs the connection. Verify the new share, the original commander, the idle rig and zero shift credit. |
| `npm run test:devnet:helper` | Create a producer. Pause it, inspect its planet, return, allow a build and pause again. | Verify the separate pilot, first construction and completion. Confirm the paused helper issues no follow-up activation or second build. |
| `npm run test:devnet:rental` | Rent, route and compare power after a new member joins. End a rental early, then repeat while the supplier is closing. | Recompute shares, debits, refunds and penalties from committed heights. Check the depot’s 40 W shortfall at the seller before delivery and its 150 W shortfall at the receiver when service stops. Restore supply and check the stored ship. |

Set `STUDIO_DUEL_SHOTS` to a local output directory to retain views from different sides of the fight. A script drives the browsers. The signup service is a local substitute. The orders and colony state come from the disposable node.

The normal starting planet has room for one visitor. For `intervention` only, the harness finishes Nova's signup, exports the idle world and gives the empty colony one extra visitor place in a separate genesis. The node validates it before the rivals arrive. Both queue positions, all damage, the departure and the history come from play on this new chain. Depot, admission and rental exercises can start with a ship already in storage. These fixtures leave the default game unchanged.

For a human review, keep the named gameplay stills with `STUDIO_PRIVATE_SHOTS` and build [Both shores](../../docs/HELION-STUDIO.md#both-shores). The offline sheet pairs the consequences of eight decisions. Its taps never reach the node.
