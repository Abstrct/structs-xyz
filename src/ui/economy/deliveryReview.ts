import { lcd, type Grid, type RawAllocation, type RawProvider, type RawSubstation } from '../../chain/lcd';
import type { Msg } from '../../wallet/encode';
import { txq } from '../../wallet/queue';
import { agreementProblems, decOf, termsOf } from '../../game/economy';
import { eco, getJson, stationRow, type Mine, type ProviderRow, type SubRow } from './data';
import type { EcoCtx } from './kit';

// The signing key is a hard ceiling. Object standing can come from ownership,
// a direct grant, or the player's current rank. No destination grant is needed.
async function authority(me: Pick<Mine, 'address'|'playerId'>, id: string, owner: string, bit: number) {
  const key = await lcd.address(me.address);
  const mask = bit === 2048 ? bit : bit | 16;
  if (key.address !== me.address || key.playerId !== me.playerId || (BigInt(key.permissions) & BigInt(mask)) !== BigInt(mask))
    throw Error(bit === 2048 ? 'Choose a key that can connect this allocation.' : 'Choose a key that can pay for this offer.');
  if (!bit || owner === me.playerId || (owner.startsWith('0-') && (await lcd.guild(owner)).owner === me.playerId)) return;
  const grant = id + '@' + me.playerId;
  const { permissionRecord: r } = await lcd.entity<{ permissionRecord?: { permissionId: string; value: string } }>('permission', grant);
  if (r && (r.permissionId ?? grant) === grant && (BigInt(r.value) & BigInt(bit))) return;
  const { Player: p } = await lcd.player(me.playerId);
  if (p.id === me.playerId && /^0-\d+$/.test(p.guildId)) {
    type Rank = { objectId: string; guildId: string; rank: string; permissions: string };
    const data = await getJson<{ guildRankPermissionRecords?: Rank[]; guild_rank_permission_records?: Rank[] }>(
      '/structs/guild_rank_permission/object/' + id + '/guild/' + p.guildId);
    if ((data.guildRankPermissionRecords ?? data.guild_rank_permission_records ?? []).some(x =>
      (x.objectId ?? id) === id && (x.guildId ?? p.guildId) === p.guildId && Number(x.permissions) === bit &&
      BigInt(x.rank) > 0n && BigInt(p.guildRank) <= BigInt(x.rank))) return;
  }
  throw Error(bit === 2048 ? 'You need permission on this allocation.' : 'You need access to this provider.');
}

// Only serializable decision facts cross the signing-tab boundary.
type Station = { id:string; terms:string };
const station = (s:SubRow):Station => ({
  id:s.id, terms:[s.owner,s.raw,s.share,s.connections,s.max,s.load,s.incomplete,s.closing].join('/')
});
const offer = (p:ProviderRow) => [p.id,p.owner,p.substationId,p.accessPolicy,p.rate.denom,p.rate.amount,
  termsOf(p).unit,p.consumerPenalty,p.providerPenalty].join('/');
const messages = (msgs:Msg[], address:string) => JSON.stringify(msgs.map(m=>({
  typeUrl:m.typeUrl,value:{...m.value,creator:m.value.creator || address}
})));
export interface DeliveryReview {
  kind:'delivery'; player:string; address:string; home:string; msgs:string;
  target:Station; receiving?:Station; terms:string;
}
async function checkStation(s: Station) {
  const { Substation: sub, gridAttributes } = await lcd.entity<{ Substation: RawSubstation; gridAttributes?: Grid }>('substation', s.id);
  const fresh = stationRow(sub, gridAttributes || {});
  if (fresh.id !== s.id || fresh.closing || fresh.incomplete || station(fresh).terms!==s.terms)
    throw Error('This grid changed. Refresh to see the new share.');
  return fresh;
}

function checkPending(me: Mine) {
  if (txq.active.some(job => job.playerId === me.playerId && job.msgs.some(m => /Msg(Agreement|SubstationAllocation|Allocation)/.test(m.typeUrl))))
    throw Error('Another power order is in progress.');
}

export async function deliveryReady(r:DeliveryReview, msgs:Msg[]) {
  if (!msgs.length || r.msgs!==messages(msgs,r.address)) return false;
  const me={address:r.address,playerId:r.player};
  const last=msgs[msgs.length-1];
  const [dest,{Player}] = await Promise.all([checkStation(r.target),lcd.player(r.player),
    r.receiving ? checkStation(r.receiving) : null]);
  if (Player.id!==r.player || (Player.substationId || '')!==r.home) throw Error('Station changed. Review delivery again.');
  if (last.typeUrl==='/structs.structs.MsgSubstationAllocationConnect') {
    const id=String(last.value.allocationId);
    if (msgs.length!==1 || dest.id!==last.value.destinationId) return false;
    const { Allocation: f, gridAttributes }=await lcd.entity<{ Allocation: RawAllocation; gridAttributes: Grid }>('allocation',id);
    if (f?.id!==id || f.destinationId || f.sourceObjectId===dest.id ||
        [f.controller,f.sourceObjectId,gridAttributes?.power].join('/')!==r.terms)
      throw Error('Feed changed. Check its route again.');
    await authority(me,id,f.controller,2048);
    return true;
  }
  if (last.typeUrl!=='/structs.structs.MsgAgreementOpen' || msgs.slice(0,-1).some(m=>m.typeUrl!=='/structs.structs.MsgPlayerSend')) return false;
  type Offer = RawProvider & { consumerCancellationPenalty: string; providerCancellationPenalty: string };
  const id=String(last.value.providerId);
  const {Provider:f}=await lcd.entity<{Provider:Offer}>('provider',id);
  const c=BigInt(String(last.value.capacity)), b=BigInt(String(last.value.duration));
  if (f?.id!==id || f.substationId!==dest.id || f.closing || f.reserveSetAside ||
      [f.id,f.owner,f.substationId,f.accessPolicy,f.rate.denom,f.rate.amount,termsOf(f).unit,
       decOf(f.consumerCancellationPenalty),decOf(f.providerCancellationPenalty)].join('/')!==r.terms ||
      agreementProblems(termsOf(f),c,b,dest.capacity-dest.load,f.accessPolicy,null).length)
    throw Error('Offer changed. Refresh and compare again.');
  await authority(me,f.id,f.owner,f.accessPolicy==='guildMarket'?262144:0);
  return true;
}
export async function review(me:Mine, msgs:Msg[], target:SubRow, terms:string, receiving?:SubRow) {
  const r:DeliveryReview={kind:'delivery',player:me.playerId,address:me.address,home:me.player.substationId || '',
    msgs:messages(msgs,me.address),target:station(target),receiving:receiving && station(receiving),terms};
  if (!await deliveryReady(r,msgs)) throw Error('Review the offer again.');
  checkPending(me);
  return r;
}

export async function checkRent(ctx: EcoCtx, p: ProviderRow, msgs:Msg[]) {
  const me = ctx.me!, g = eco.galaxy!, source = g.subs.get(p.substationId), home = g.subs.get(me.player.substationId);
  if (!source || source.incomplete || source.closing) throw Error('Supply unavailable. Refresh the offers.');
  return review(me,msgs,source,offer(p),home!==source?home:undefined);
}
