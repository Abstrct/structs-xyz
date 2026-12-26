/* Byte-for-byte check of src/wallet/encode.ts against the reference webapp's generated codecs
 * (structs-webapp tools/proto/generate.cjs output, pinned to the same structsd release).
 * Needs a sibling checkout: ../structs-webapp with `npm ci --prefix src`. Not part of `pnpm test`.
 *   tsx scripts/wire.check.ts [path-to-structs-webapp] */
import { join, resolve } from 'node:path';
import { encodeMsg, type Msg } from '../src/wallet/encode';
import { PROTO_REF } from '../src/wallet/schema.gen';

const webapp = resolve(process.argv[2] || join(import.meta.dirname, '../../structs-webapp'));
const tx = await import(join(webapp, 'src/js/ts/structs.structs/types/structs/structs/tx.ts'));

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const A = 'structs1vjtmfykv3w55l9x0ham5mpjduwkayu7pwuj447', V = 'structs15hmv434p2pm64kqgdfl09g4y7q7j9kp5dm8tth', VAL = 'structsvaloper1q2w3e4r5t6y7u8i9o0p';
const cases: [string, Record<string, unknown>, Record<string, unknown>][] = [
  ['MsgVaultSend', { creator: A, ownerId: '1-11', recipientOwnerId: '1-12', amount: [{ denom: 'ualpha', amount: '3000000' }] }, { creator: A, ownerId: '1-11', recipientOwnerId: '1-12', amount: [{ denom: 'ualpha', amount: '3000000' }] }],
  ['MsgPlayerSend', { creator: A, from_address: A, to_address: V, amount: [{ denom: 'ualpha', amount: '1000000' }] }, { creator: A, fromAddress: A, toAddress: V, amount: [{ denom: 'ualpha', amount: '1000000' }] }],
  ['MsgReactorInfuse', { creator: A, validator_address: VAL, amount: { denom: 'ualpha', amount: '18446744073709551615' }, ownerId: '1-11' }, { creator: A, delegatorAddress: '', validatorAddress: VAL, amount: { denom: 'ualpha', amount: '18446744073709551615' }, ownerId: '1-11' }],
  ['MsgReactorDefuse', { creator: A, delegator_address: A, validator_address: VAL, amount: { denom: 'ualpha', amount: '5' } }, { creator: A, delegatorAddress: A, validatorAddress: VAL, amount: { denom: 'ualpha', amount: '5' }, ownerId: '' }],
  ['MsgReactorCancelDefusion', { creator: A, delegator_address: V, validator_address: VAL, amount: { denom: 'ualpha', amount: '7' }, creation_height: '3413693', ownerId: '1-11' }, { creator: A, delegatorAddress: V, validatorAddress: VAL, amount: { denom: 'ualpha', amount: '7' }, creationHeight: 3413693n, ownerId: '1-11' }],
  ['MsgGuildRankPurchase', { creator: A, guildId: '0-5', targetRank: '99', maxPrice: '25000000', expectedRank: '101' }, { creator: A, guildId: '0-5', targetRank: 99n, maxPrice: 25000000n, expectedRank: 101n }],
  ['MsgGuildMembershipJoinByRankPurchase', { creator: A, guildId: '0-5', targetRank: '99', maxPrice: '18446744073709551615', expectedGuildId: '' }, { creator: A, guildId: '0-5', targetRank: 99n, maxPrice: 18446744073709551615n, expectedGuildId: '' }],
  ['MsgGuildUpdateRankPurchase', { creator: A, guildId: '0-5', basePrice: '10000000', stepIncrease: '5000000', minimumRank: '1', joinByRankPurchaseEnabled: true }, { creator: A, guildId: '0-5', basePrice: 10000000n, stepIncrease: 5000000n, minimumRank: 1n, joinByRankPurchaseEnabled: true }],
  ['MsgStructGeneratorInfuse', { creator: A, structId: '5-1', infuseAmount: '2000000ualpha' }, { creator: A, structId: '5-1', infuseAmount: '2000000ualpha' }],
  ['MsgPlayerSend', { creator: A, from_address: V, to_address: A, amount: [{ denom: 'ualpha', amount: '1' }], fromOwnerId: '1-11' }, { creator: A, fromAddress: V, toAddress: A, amount: [{ denom: 'ualpha', amount: '1' }], fromOwnerId: '1-11' }],
  ['MsgStructOreMinerComplete', { creator: A, structId: '5-14', proof: 'ab', nonce: '18446744073709551615' }, { creator: A, structId: '5-14', proof: 'ab', nonce: '18446744073709551615' }],
  ['MsgSubstationUpdateConnectionCapacityMaximum', { creator: A, substationId: '4-1', connectionCapacityMaximum: '20000' }, { creator: A, substationId: '4-1', connectionCapacityMaximum: 20000n }],
  ['MsgProviderDelete', { creator: A, providerId: '10-1', batchSize: '16' }, { creator: A, providerId: '10-1', batchSize: 16 }],
  ['MsgProviderCreate', { creator: A, substationId: '4-1', rate: { denom: 'ualpha', amount: '1' }, accessPolicy: 'openMarket', providerCancellationPenalty: '0.1', consumerCancellationPenalty: '0', capacityMinimum: '1000000', capacityMaximum: '18446744073709551615', durationMinimum: '100', durationMaximum: '50000', rateCapacity: '1000000' },
    { creator: A, substationId: '4-1', rate: { denom: 'ualpha', amount: '1' }, accessPolicy: 0, providerCancellationPenalty: '100000000000000000', consumerCancellationPenalty: '0', capacityMinimum: 1000000n, capacityMaximum: 18446744073709551615n, durationMinimum: 100n, durationMaximum: 50000n, rateCapacity: 1000000n }],
  ['MsgFleetDepotBuy', { creator: A, depotId: '12-1', typeId: '9', denom: 'uguild.0-1', maximumTotal: '110', deliveryMode: 'fleet', operatingAmbit: 'land', slot: '1', quantity: '1' }, { creator: A, depotId: '12-1', typeId: 9n, denom: 'uguild.0-1', maximumTotal: 110n, deliveryMode: 'fleet', operatingAmbit: 2, slot: 1n, quantity: 1n }],
  ['MsgFleetDepotSell', { creator: A, depotId: '12-1', structId: '5-9', denom: 'uguild.0-1', minimumTotal: '90', referenceHeight: '4944686', proof: 'cd', nonce: '7' }, { creator: A, depotId: '12-1', structId: '5-9', denom: 'uguild.0-1', minimumTotal: 90n, referenceHeight: 4944686n, proof: 'cd', nonce: '7' }],
  ['MsgVaultIBCTransfer', { creator: A, ownerId: '1-11', sourceChannel: 'channel-0', receiver: 'cosmos1x', amount: { denom: 'ualpha', amount: '1' }, timeoutTimestamp: '1798329600000000000' }, { creator: A, ownerId: '1-11', sourceChannel: 'channel-0', receiver: 'cosmos1x', amount: { denom: 'ualpha', amount: '1' }, timeoutTimestamp: 1798329600000000000n }],
  ['MsgAddressRegister', { creator: A, playerId: '1-11', address: V, proofPubKey: 'ab', proofSignature: 'cd', permissions: '33554431' }, { creator: A, playerId: '1-11', address: V, proofPubKey: 'ab', proofSignature: 'cd', permissions: 33554431n }],
];

let bad = 0;
for (const [name, ours, theirs] of cases) {
  const T = tx[name];
  if (!T) { console.log(`?? ${name}: not in the webapp codecs`); bad++; continue; }
  // ts-proto takes Long or bigint depending on its options; fromPartial normalises either.
  const ref: Uint8Array = T.encode(T.fromPartial(theirs)).finish();
  const mine = encodeMsg({ typeUrl: `/structs.structs.${name}`, value: ours } as Msg);
  const ok = hex(ref) === hex(mine);
  if (!ok) bad++;
  console.log(`${ok ? 'ok' : 'XX'} ${name}${ok ? '' : `\n   ref  ${hex(ref)}\n   ours ${hex(mine)}`}`);
}
console.log(`${cases.length - bad}/${cases.length} match (client schema ${PROTO_REF})`);
process.exit(bad ? 1 : 0);
