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

## 2. Chain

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
# Choose a longer run if needed. Each starts a new pilot.
npm run test:devnet:week
npm run test:devnet:crossing
npm run test:devnet:campaign
bash scripts/devnet/setup.sh stop
```

The test requires the default local ports, the devnet chain ID and the loopback mock guild. It supplies its own private Vite build and Chrome profiles. In `test:devnet:campaign` the first profile claims a planet, orders both rigs and repeats real activations until one ore becomes one Alpha. Then it builds a Tank through the shipyard, activates it only if needed and goes on patrol. The second profile scouts a local planet outside the ore shortlist, checks the friendly warning, deploys and verifies the move on chain. It ends at arrival. The test does not sell a ship or claim raid loot.

The independent `test:devnet:helion` check starts a fresh commander through the lobby and opens the live bridge. The fleet already has its flagship. The player previews a mine, commits once, inspects power, and starts mining. The check verifies the finished Lasersword and its first credited step directly against the private node. The new commander stays in `/live` for the entire sequence after signup.

Two longer checks also play through the bridge. Run each on a fresh disposable chain if you need fixed planet assignments or a completely independent history.

- `npm run test:devnet:week` stays with Lasersword for three mining shifts, builds Greybox and refines for six more shifts. The test compares the selected rig’s step and return time with the current shift. It checks the player’s ore and Alpha against the node before and after refining. Days are accelerated. No mock credits are injected.
- `npm run test:devnet:crossing` works the five ore on the first world. It cancels one departure, submits the next and reloads the browser after acceptance. It expects the previous colony to have closed and the same flagship and cargo to reach the new world. It follows the recommendation to build Greybox on the new shore. This longer route can take about ten minutes.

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

Run `npm run test:devnet:studio` to play each case in turn, or pass `-- --only=duel,lookout` to choose cases. Add `--recheck` after the case list to preserve the original run and save the follow-up separately in `studio/reports/helion-private-recheck.json`. Use `-- --list` to list them without launching a browser. Each case builds its own isolated game. The runner records progress, duration and outcome in `studio/reports/helion-private.json`. Failed checks leave the remaining cases runnable and cause a failing exit code. Use a new screenshot directory per case if retaining individual captures.

| Command | What is exercised in the browser | Independent evidence |
| --- | --- | --- |
| `npm run test:devnet:relief` | Nova, Vela and Lyra share two fronts on three isolated browsers. Vela has a shot lined up when Lyra appears at home. | Opening the warning clears aim. Staying costs no order. Recall clears Sundown while Lyra remains at Morning Star. Compare the return volley on both ships and verify Lyra’s withdrawal. |
| `npm run test:devnet:duel` | Two pilots name their worlds. One accepts a second guild’s invitation and deploys. Both fire in the scene. The visitor returns. | Compare the hits and recipient on both screens, check health and the fleet’s home position. |
| `npm run test:devnet:rebuild` | Continue the duel to a lost flagship and select its cleared berth to replace it. | Compare both destruction reports and the cleared command position. The old hull can disappear before the next query. Verify the new hull, owner, ambit and fleet. |
| `npm run test:devnet:cargo` | Play three accelerated mining shifts before the duel. Follow the stolen ore home to a refinery preview. | Check one raid completion, the defender’s empty hold and the exact gain on the other account. The preview sends no order. |
| `npm run test:devnet:lookout` | On a capped grid, pause Lookout, check Greybox and bring the gun back. | Compare the 200 W shortfall and 400 W projected surplus with actual free power and shield and cannon counts. |
| `npm run test:devnet:help-call` | Ask for help at Lasersword. Visit, watch a shift and return to the same request. | Two independent node pilots and a local chat fixture. Verify the visitor issued no order and only a real credit advanced the work. |
| `npm run test:devnet:help-power` | Vela offers a spare, prepaid feed. Cancel it, change the destination’s load and review again. | Confirm an explicit connection only after a fresh review, the new share for Nova, no additional payment and a separate first mining credit. |
| `npm run test:devnet:depot` | Find an escort from the formation, reject a price change and buy a hull. Put it on guard and reload. | One ship in initial inventory. Check buyer balance, delivered hull and guard assignment. No sale or sale proof is exercised. |
| `npm run test:devnet:night` | Close the defender’s Chrome process for the last hit. Reopen at Sundown. Refresh the same commander while its history is in flight and compare both records. | The old pilot sees the spent hold and the original opponent, can review the engagement and choose the empty command berth. No automatic replay or second order. |
| `npm run test:devnet:remember` | Remember Lasersword, exit Chrome and miss an entire accelerated day. | Compare the new attempt, retained player choice and on-chain credit count. Opening the view never starts a shift. |
| `npm run test:devnet:admission` | Visit a candidate and return to the request. Withdraw, change rights while approving, cancel a review and decide fresh requests. | Recheck the signer and candidate, rank, roster and both station shares. Withdrawing or losing approval rights sends nothing. |
| `npm run test:devnet:invitation` | Ask, withdraw, review a revoked invitation, decline another and join Horizon. | Inspect the signing pilot, entry rank, both stations and power per connection. A revoked offer sends nothing. |
| `npm run test:devnet:team` | Run a Producer and a Raider under a 300 W limit. Pause the Raider after a Gambit build is queued and restore supply with orders paused. | Verify each account independently. Only the two expected Raider messages may advance its sequence. |
| `npm run test:devnet:helper` | Create a producer. Pause it, inspect its planet, return, allow a build and pause again. | Verify the separate pilot, first construction and completion. Confirm the paused helper issues no follow-up activation or second build. |
| `npm run test:devnet:rental` | Rent, route and compare power after a new member joins. End a rental early, then repeat while the supplier is closing. | Recompute each power share and both debits and refunds, including the fee or compensation, from committed heights. |

Set `STUDIO_DUEL_SHOTS` to a local output directory to retain views from both sides of the fight. The two browsers are driven by a script. The signup service is a local substitute. The orders and colony state come from the disposable node.
