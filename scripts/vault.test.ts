/* structsd v0.22 client contracts that need no network:
 *   1. funding plans: the vault first, then only the shortfall, from retained addresses in order;
 *   2. sends: player/guild ids go vault to vault, a literal address gets exactly that address;
 *   3. the address-registration consent text, byte for byte as the chain rebuilds it;
 *   4. signed bodies carry their expiry (timeout_height) and keep exact uint64 values;
 *   5. retired MsgGuildCreate charter fields are refused before signing. */
import { collectMsgs, funded, planFunding, retainedCandidates, transferMsg, type Funds } from '../src/chain/vault';
import { addressRegisterProofInput, joinProxyProofInput } from '../src/wallet/proofs';
import { txBody } from '../src/wallet/tx';
import { readFields } from '../src/wallet/proto';
import { encodeMsg, validateMsg } from '../src/wallet/encode';
import { MSGS, PROTO_REF } from '../src/wallet/schema.gen';
import { rankPrice, rankSaleOf } from '../src/game/economy';

let fails = 0;
const ok = (cond: unknown, msg: string) => { if (!cond) { fails++; console.error('FAIL', msg); } else console.log('ok  ', msg); };
const A = 'structs1vjtmfykv3w55l9x0ham5mpjduwkayu7pwuj447', K = 'structs1003uad2sg9ey3jxte3nvdekxwa6r2gkrqkddea', V = 'structs15hmv434p2pm64kqgdfl09g4y7q7j9kp5dm8tth';

ok(PROTO_REF === 'v0.24.0', `schema generated from structsd ${PROTO_REF}`);
for (const m of ['MsgVaultSend', 'MsgGuildRankPurchase', 'MsgGuildMembershipJoinByRankPurchase', 'MsgGuildUpdateRankPurchase']) ok(MSGS[m], `${m} is in the schema`);
ok(MSGS.MsgReactorInfuse.fields.some((f) => f.name === 'ownerId'), 'reactor messages take an owner selector');

/* ── 1. Funding ─────────────────────────────────────────────────────────── */
// The migration guide's example: 3 alpha, 2 in the vault, 5 on a retained address → collect 1, not 5.
let p = planFunding(3_000_000n, 2_000_000n, [{ address: A, amount: 5_000_000n }]);
ok(p.fromVault === 2_000_000n && p.legs.length === 1 && p.legs[0].from === A && p.legs[0].amount === 1_000_000n && p.missing === 0n, 'collects only the shortfall (1 of 5 alpha)');
p = planFunding(1_000_000n, 2_000_000n, [{ address: A, amount: 5_000_000n }]);
ok(!p.legs.length && p.fromVault === 1_000_000n, 'a covered spend collects nothing');
p = planFunding(10n, 3n, [{ address: A, amount: 4n }, { address: K, amount: 0n }, { address: V, amount: 9n }]);
ok(p.legs.length === 2 && p.legs[0].amount === 4n && p.legs[1].from === V && p.legs[1].amount === 3n && p.missing === 0n, 'walks retained addresses in order, skipping empty ones');
p = planFunding(100n, 10n, [{ address: A, amount: 20n }]);
ok(p.missing === 70n, 'reports what is still missing');
ok(planFunding(18446744073709551616n, 18446744073709551615n, [{ address: A, amount: 1n }]).legs[0].amount === 1n, 'exact past uint64 (native coin totals have no such limit)');
ok(JSON.stringify(retainedCandidates('1-11', A, [K, A], [{ destinationType: 'reactor', destinationId: '3-1', fuel: '1', power: '1', commission: '0', playerId: '1-11', address: V, ratio: '1', defusing: '0' }])) === JSON.stringify([A, K, V]), 'retained candidates: primary first, the rest sorted and unique');

const funds: Funds = { ownerId: '1-11', vault: { ownerId: '1-11', address: V, provisioned: true }, coins: [{ denom: 'ualpha', amount: '2000000' }], retained: [{ address: A, coins: [{ denom: 'ualpha', amount: '5000000' }] }], retainedComplete: true, readAt: 0 };
const spend = transferMsg(funds, '1-12', 3_000_000n);
const g = funded(funds, 3_000_000n, [spend]);
ok(g.msgs.length === 2 && g.msgs[0].typeUrl.endsWith('MsgPlayerSend') && g.msgs[0].value.from_address === A && g.msgs[0].value.to_address === V && g.msgs[1] === spend, 'collection leg first, then the spend, in one group');
ok((g.msgs[0].value.amount as { amount: string }[])[0].amount === '1000000', 'the leg moves 1,000,000 ualpha');
ok(collectMsgs(planFunding(1n, 5n, []), V).length === 0, 'no legs, no messages');

/* ── 2. Sends ───────────────────────────────────────────────────────────── */
ok(spend.typeUrl === '/structs.structs.MsgVaultSend' && spend.value.ownerId === '1-11' && spend.value.recipientOwnerId === '1-12' && JSON.stringify(spend.value.amount) === '[{"denom":"ualpha","amount":"3000000"}]', 'a player gets MsgVaultSend with ownerId, recipientOwnerId and a coin list');
ok(transferMsg(funds, '0-5', 1n).value.recipientOwnerId === '0-5', 'a guild id is a vault too');
const lit = transferMsg(funds, K, 7n);
ok(lit.typeUrl === '/structs.structs.MsgPlayerSend' && lit.value.from_address === V && lit.value.fromOwnerId === '1-11' && lit.value.to_address === K, 'a literal address gets exactly that address, from the vault (never the signing key)');
// The owner selectors survive encoding (field 2 and 3 are the owner ids).
const vs = readFields(encodeMsg({ typeUrl: '/structs.structs.MsgVaultSend', value: { creator: A, ...spend.value } }));
ok(new TextDecoder().decode(vs.get(2)![0] as Uint8Array) === '1-11' && new TextDecoder().decode(vs.get(3)![0] as Uint8Array) === '1-12', 'ownerId and recipientOwnerId are on the wire');
const inf = readFields(encodeMsg({ typeUrl: '/structs.structs.MsgReactorInfuse', value: { creator: A, ownerId: '1-11', validator_address: 'structsvaloper1x', amount: { denom: 'ualpha', amount: '1' } } }));
ok(!inf.has(2) && new TextDecoder().decode(inf.get(5)![0] as Uint8Array) === '1-11', 'a vault infusion: owner selector set, no delegator address');

/* ── 3. Consents ────────────────────────────────────────────────────────── */
ok(addressRegisterProofInput('structstestnet-111', '1-11', A, '0') === `CHAINstructstestnet-111|REGISTERADDRESSPLAYER1-11ADDRESS${A}NONCE0`, 'registration consent text (types.AddressRegisterProofInput)');
ok(addressRegisterProofInput('c', '1-1', A, 18446744073709551615n).endsWith('NONCE18446744073709551615'), 'the nonce stays exact');
ok(joinProxyProofInput('0-5', A) === `GUILD0-5ADDRESS${A}NONCE0`, 'proxy join consent is unchanged');

/* ── 4. Expiry on the wire ──────────────────────────────────────────────── */
const body = readFields(txBody([{ typeUrl: '/structs.structs.MsgPlanetExplore', value: { creator: A, playerId: '1-11' } }], '', 3_413_760n));
ok(body.get(3)?.[0] === 3_413_760n, 'TxBody.timeout_height is field 3');
ok(!readFields(txBody([], '')).has(3), 'no expiry, no field (old bodies re-encode unchanged)');

/* ── 5. Retired fields ──────────────────────────────────────────────────── */
ok(validateMsg({ typeUrl: '/structs.structs.MsgGuildCreate', value: { creator: A, reactorId: '3-1', proof: 'abc' } }).some((e) => /retired/.test(e)), 'a charter proof on MsgGuildCreate is refused before signing');
ok(!validateMsg({ typeUrl: '/structs.structs.MsgGuildCreate', value: { creator: A, reactorId: '3-1', endpoint: 'https://x/guild.json', entrySubstationId: '4-1' } }).length, 'the paid founding path validates');

/* ── 6. Rank sales (types.CalculateGuildRankPurchasePrice) ─────────────── */
// The reference: entry 101, 10 + 5 tokens per step → the first two steps cost 10 and 15 whole tokens.
const sale = rankSaleOf({ entryRank: '101', rankPurchaseBasePrice: '10000000', rankPurchaseStepIncrease: '5000000', rankPurchaseMinimumRank: '1', joinByRankPurchaseEnabled: true })!;
const q1 = rankPrice(sale, 101n, 99n), q2 = rankPrice(sale, 100n, 99n), qj = rankPrice(sale, null, 99n);
ok(q1.ok && q1.price === 25_000_000n, 'member at 101 buying rank 99: 25 tokens');
ok(q2.ok && q2.price === 15_000_000n, 'the second step alone: 15 tokens');
ok(qj.ok && qj.price === 25_000_000n && rankPrice(sale, null, 101n).ok, 'admission starts from the entry rank (entry itself is free)');
ok(!rankPrice(sale, 99n, 99n).ok && !rankPrice(sale, 99n, 100n).ok && !rankPrice(sale, 101n, 0n).ok, 'only a strictly better rank inside the range');
ok(rankPrice(sale, 150n, 100n).ok && (rankPrice(sale, 150n, 100n) as { price: bigint }).price === 10_000_000n, 'ranks worse than entry have no paid progress');
ok(rankSaleOf({ entryRank: '101', rankPurchaseMinimumRank: '0' }) === null, 'minimum rank 0: no sales');
ok(!rankPrice({ ...sale, joinEnabled: false }, null, 99n).ok, 'admission needs its own switch');
const huge = rankSaleOf({ entryRank: '18446744073709551615', rankPurchaseBasePrice: '18446744073709551615', rankPurchaseStepIncrease: '0', rankPurchaseMinimumRank: '1' })!;
ok(!rankPrice(huge, 18446744073709551615n, 18446744073709551613n).ok, 'a price past uint64 is refused, not wrapped');

if (fails) { console.error(`vault: ${fails} check(s) failed`); process.exit(1); }
console.log('vault: all checks passed');
