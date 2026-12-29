import { lcd, type Grid, type RawAllocation, type RawProvider, type RawSubstation } from '../../chain/lcd';
import type { Msg } from '../../wallet/encode';
import { txq } from '../../wallet/queue';
import { agreementProblems, big0, decOf, stationFlow, termsOf } from '../../game/economy';
import { depotRisk } from './depotRisk';
import { gridAmount, knownLoad, readPrimary } from '../../game/gridPower';
import { agreementRow, getJson, providerRow, stationRow, type AgreementRow, type AllocRow, type Mine,
  type ProviderRow, type RawAgreement, type RawProviderFull, type SubRow } from './data';
import { earlyReturn, exitRoute } from './rentalExit';
import type { EcoCtx } from './kit';

// The signing key is a hard ceiling. Object standing can come from ownership,
// a direct grant, or the player's current rank. No destination grant is needed.
async function authority(me: Pick<Mine, 'address'|'playerId'>, id: string, owner: string, bit: number) {
  const key = await lcd.address(me.address);
  const mask = bit === 2048 || bit === 4 ? bit : bit | 16;
  if (key.address !== me.address || key.playerId !== me.playerId || (BigInt(key.permissions) & BigInt(mask)) !== BigInt(mask))
    throw Error(bit === 4 ? 'You need permission to end this rental.' :
      bit === 2048 ? 'Choose a key that can connect this allocation.' : 'Choose a key that can pay for this offer.');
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
  target:Station; receiving?:Station; terms:string; grid?:string;
  exit?:{provider:string; feed:string; height:number; at:number; grid?:string};
  yards?:string;
  call?:string;
}
async function checkStation(s: Station) {
  const { Substation: sub, gridAttributes } = await lcd.entity<{ Substation: RawSubstation; gridAttributes?: Grid }>('substation', s.id);
  const fresh = stationRow(sub, gridAttributes || {});
  if (fresh.id !== s.id || fresh.closing || fresh.incomplete || station(fresh).terms!==s.terms)
    throw Error('This grid changed. Refresh to see the new share.');
  return fresh;
}

function checkPending(me: Pilot) {
  if (txq.active.some(job => job.playerId === me.playerId && job.msgs.some(m => /Msg(Agreement|SubstationAllocation|Allocation)/.test(m.typeUrl))))
    throw Error('Another power order is in progress.');
}

// The allocation directory can lag its individual record. A rejected
// route stays unavailable across drawers until an explicit read matches.
type Pilot=Pick<Mine,'address'|'playerId'>;
// Only this signed-in tab can vouch for a live guild call. Persist neither
// its room nor its messages. A reload or a change of signer fails closed.
const calls=new Map<string,(order:DeliveryReview)=>Promise<boolean>>();
const held=new Map<string,symbol>();
const routeKey=(me:Pilot,id:string)=>[me.playerId,me.address,id].join('/');
const connect='/structs.structs.MsgSubstationAllocationConnect';
export const routeTerms=(f:AllocRow)=>[f.controller,f.sourceObjectId,f.power].join('/');
export function routeHeld(me:Pilot,f:AllocRow) {
  return !f.destinationId && (held.has(routeKey(me,f.id)) || txq.active.some(j=>j.playerId===me.playerId &&
    j.msgs.some(m=>m.typeUrl===connect && m.value.allocationId===f.id)));
}
function hold(me:Pilot,id:string) {
  held.set(routeKey(me,id),Symbol());
}
txq.onSettled(job=>{
  const r=job.review;
  if (r?.kind==='delivery' && r.call) calls.delete(r.call);
  if (r?.kind==='delivery' && job.status!=='cancelled') {
    for (const m of job.msgs) if (m.typeUrl===connect)
      hold({address:r.address,playerId:r.player},String(m.value.allocationId));
  }
});
async function checkIdle(me:Pilot,id:string,terms:string,destination?:string) {
  const { Allocation: f, gridAttributes }=await lcd.entity<{ Allocation: RawAllocation; gridAttributes: Grid }>('allocation',id);
  if (f?.id!==id || f.destinationId || f.sourceObjectId===destination ||
      [f.controller,f.sourceObjectId,gridAttributes?.power].join('/')!==terms)
    throw Error('Feed changed. Check its route again.');
  await authority(me,id,f.controller,2048);
}
export async function recheckRoutes(me:Pilot,feeds:AllocRow[]) {
  for (const f of feeds) {
    const key=routeKey(me,f.id),marker=held.get(key);
    if (!marker || f.destinationId || f.controller!==me.playerId) continue;
    try {
      await checkIdle(me,f.id,routeTerms(f));
      if (held.get(key)===marker) held.delete(key);
    } catch { /* A failed read does not prove availability. */ }
  }
}

const end='/structs.structs.MsgAgreementClose';
const gridTerms=(g:Mine['grid'])=>[g.capacity,g.load,g.structsLoad].join('/');

// A power forecast goes stale if machinery comes online, even when the
// station and its supplier have not changed at all.
async function checkDraw(player:string,grid:Grid|undefined,expected:string|undefined) {
  const usable=gridAmount(grid?.capacity)?await readPrimary(player,BigInt(grid.capacity)):undefined;
  if (usable===undefined || !grid || !knownLoad(grid) || expected!==[usable,grid.load,grid.structsLoad].join('/'))
    throw Error('Your power changed. Check the new share before sending the order.');
}

// Opening charges the supplier before delivery. Closing removes the feed
// from the receiver. An empty station stores a hypothetical first share.
export function depotLoss(s:SubRow|null|undefined,feed:bigint,sale=0n) {
  if (!s?.connections) return;
  const next=stationFlow(s,feed,sale);
  return next ? depotRisk(s.id,s.share,next.share) : {stamp:'?',text:'Depot power unverified.'};
}
async function checkYards(r:DeliveryReview,s:SubRow|null,feed:bigint,sale=0n) {
  if ((await depotLoss(s,feed,sale))?.stamp!==r.yards)
    throw Error('Depot power changed. Check the rental again.');
}

// MsgAgreementClose has no minimum refund field. Authorize the displayed
// service terms briefly, with the amount explicitly estimated at settlement.
async function exitReady(r:DeliveryReview,id:string,source:SubRow,receiver:SubRow|null,grid?:Grid) {
  const x=r.exit;
  if (!x || !r.terms || !Number.isSafeInteger(x.height) || x.height<=0 || !Number.isSafeInteger(x.at) || x.at>Date.now()) return false;
  const home=receiver?.id===r.home;
  const [{Agreement},{Provider,gridAttributes},{Allocation,gridAttributes:power},tip]=await Promise.all([
    lcd.entity<{Agreement:RawAgreement}>('agreement',id),
    lcd.entity<{Provider:RawProviderFull; gridAttributes:Grid}>('provider',x.provider),
    lcd.entity<{Allocation:RawAllocation; gridAttributes:Grid}>('allocation',x.feed),
    lcd.latestHeight(),
    home && checkDraw(r.player,grid,x.grid),
    authority({address:r.address,playerId:r.player},id,r.player,4),
  ]);
  if (!Agreement || !Provider || !Allocation || !gridAttributes || !power?.power) return false;
  const a=agreementRow(Agreement),p=providerRow(Provider,gridAttributes);
  const feed={...Allocation,creator:'',power:big0(power.power)};
  if (a.id!==id || p.id!==x.provider || feed.id!==x.feed ||
      exitRoute(r.player,a,p,feed,source,receiver || undefined)!==r.terms)
    throw Error('Rental or route changed. Refresh before ending delivery.');
  await checkYards(r,receiver,-feed.power);
  if (!Number.isSafeInteger(tip.height) || tip.height<x.height || tip.height-x.height>20 ||
      Date.now()-x.at>45_000 || BigInt(tip.height+1)>=a.endBlock || !earlyReturn(p,a,BigInt(tip.height)))
    throw Error('Return estimate expired. Check the rental again.');
  return true;
}

export async function deliveryReady(r:DeliveryReview, msgs:Msg[]) {
  if (!msgs.length || r.msgs!==messages(msgs,r.address)) return false;
  const me={address:r.address,playerId:r.player};
  const last=msgs[msgs.length-1];
  const [dest,{Player,gridAttributes},receiving] = await Promise.all([checkStation(r.target),lcd.player(r.player),
    r.receiving ? checkStation(r.receiving) : null]);
  if (Player.id!==r.player || (Player.substationId || '')!==r.home) throw Error('Station changed. Review delivery again.');
  if (last.typeUrl===end || r.exit)
    return msgs.length===1 && last.typeUrl===end && exitReady(r,String(last.value.agreementId),dest,receiving,gridAttributes);
  if (r.grid) await checkDraw(r.player,gridAttributes,r.grid);
  if (last.typeUrl===connect) {
    const id=String(last.value.allocationId);
    if (msgs.length!==1 || dest.id!==last.value.destinationId) return false;
    await checkIdle(me,id,r.terms,dest.id);
    return r.call===undefined || !!await calls.get(r.call)?.(r);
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
  await Promise.all([authority(me,f.id,f.owner,f.accessPolicy==='guildMarket'?262144:0),
    checkYards(r,dest,0n,c)]);
  return true;
}
/** Bind a single station contribution to its recipient and reading.
 * A managed pilot can supply the feed under a distinct active commander. */
export async function reviewCall(me:Pilot,home:string,feed:AllocRow,dest:SubRow,open:()=>Promise<boolean>,operator=me.address) {
  checkPending(me);
  if (feed.controller!==me.playerId || feed.destinationId || routeHeld(me,feed)) throw Error('Feed unavailable');
  const msgs=[{typeUrl:connect,value:{allocationId:feed.id,destinationId:dest.id}}];
  const call=crypto.randomUUID();
  const r:DeliveryReview & {operator:string}={kind:'delivery',player:me.playerId,address:me.address,home,call,operator,
    msgs:messages(msgs,me.address),target:station(dest),terms:routeTerms(feed)};
  calls.set(call,async order=>'operator' in order && order.operator===operator && order.player===r.player && order.address===r.address &&
    order.msgs===r.msgs && order.terms===r.terms && order.target.terms===r.target.terms && open());
  try {
    if (!await deliveryReady(r,msgs)) throw Error('Call changed');
    checkPending(me);
    if (typeof window!=='undefined') window.setTimeout(()=>calls.delete(call),45_000);
    return {msgs,review:{...r}};
  } catch (e) {
    calls.delete(call);
    hold(me,feed.id);
    throw e;
  }
}
export async function review(me:Mine, msgs:Msg[], target:SubRow, terms:string, receiving?:SubRow,exit?:DeliveryReview['exit'],yards?:string) {
  const r:DeliveryReview={kind:'delivery',player:me.playerId,address:me.address,home:me.player.substationId || '',
    msgs:messages(msgs,me.address),target:station(target),receiving:receiving && station(receiving),terms,exit,yards};
  if (!exit && me.powerVerified && (target.id===r.home || receiving?.id===r.home)) r.grid=gridTerms(me.grid);
  if (!await deliveryReady(r,msgs)) throw Error('Review the offer again.');
  checkPending(me);
  return r;
}

export function reviewEnd(me:Mine,msgs:Msg[],a:AgreementRow,source:SubRow,receiver:SubRow|undefined,
  terms:string,height:number,at:number,yards?:string) {
  return review(me,msgs,source,terms,receiver,{provider:a.providerId,feed:a.allocationId,height,at,
    grid:receiver?.id===me.player.substationId ? gridTerms(me.grid) : undefined},yards);
}

export async function reviewRoute(ctx:EcoCtx,feed:AllocRow,msgs:Msg[],dest:SubRow) {
  try { return await review(ctx.me!,msgs,dest,routeTerms(feed)); }
  catch (error) {
    if (ctx.bridge) {
      hold(ctx.me!,feed.id);
      ctx.drafts.delete('open:cn:'+feed.id);
      ctx.repaint();
    }
    throw error;
  }
}

// A background directory refresh may replace both stations beneath the
// quote. Recheck the rows that actually supplied the displayed shares.
export async function checkRent(me:Mine,p:ProviderRow,msgs:Msg[],source?:SubRow,home?:SubRow,yards?:string) {
  if (!source || source.id!==p.substationId || source.incomplete || source.closing || home && home.id!==me.player.substationId)
    throw Error('Supply unavailable. Refresh the offers.');
  return review(me,msgs,source,offer(p),home?.id!==source.id?home:undefined,undefined,yards);
}
