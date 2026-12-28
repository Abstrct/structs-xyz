import { displayName } from '../../game/helionNames';
/* Allocation routing and the power a player actually receives. Opening a
 * contract never connects its feed. Reconstruct both from the live records. */
import { h } from '../../core/dom';
import { store } from '../../chain/store';
import { reviewRoute, routeHeld } from './deliveryReview';
import { empire } from '../../game/empire';
import { gridHealth, guildOfDenom, stationFlow, termsOf } from '../../game/economy';
import { nextPilot, rentalSize, tradePower, marginText } from './crewShare';
export { tradePower, marginText } from './crewShare';
import { eco, type AllocRow, type Mine, type ProviderRow, type SubRow } from './data';
import { act, btn, disclose, M, powerText, preview, select, tokenText, type EcoCtx } from './kit';

// Guild metadata can arrive after the offer. Keep the issuer visible
// without assuming an unknown voucher also has six decimal places.
export function tradeUnit(denom:string) {
  if (denom==='ualpha') return 'Alpha';
  const guild=guildOfDenom(denom);
  return guild ? displayName(eco.bank(guild)?.unit,displayName(store.guildName(guild),'Guild')+' tokens') : 'voucher units';
}
export function tradeAmount(value:bigint,denom:string) {
  const unit=tradeUnit(denom);
  return denom==='ualpha' || guildOfDenom(denom) ? tokenText(value,unit,6) : value+' '+unit;
}

export function verified(me: Mine) {
  const g = eco.galaxy;
  if (!me.powerVerified || !g || eco.galaxyError || Date.now() - Math.min(me.loadedAt, g.loadedAt) > 120_000) return false;
  const s = g.subs.get(me.player.substationId);
  return !me.player.substationId || !!(s?.connections && s.share === me.grid.connectionCapacity && stationFlow(s, 0n));
}

export function rigMargin(ctx: EcoCtx) {
  const me = ctx.me;
  if (!me || !verified(me)) return null;
  if (ctx.arg?.startsWith('5-') && !ctx.rig) return null;
  return gridHealth(me.grid).headroom - BigInt(ctx.rig && !ctx.rig.online ? ctx.rig.type!.passiveDraw : 0);
}

export function resolveRig(me: Mine | null, id?: string) {
  if (!me || !id || !/^5-\d+$/.test(id)) return;
  const p = empire.players.get(me.playerId);
  const rig = p?.structs.get(id);
  if (p && Date.now() - p.readAt < 90_000 && rig?.type && rig.built && !rig.destroyed &&
      rig.materialized && rig.locationId === me.player.planetId) return rig;
}


export function afterJoin(s:SubRow|undefined,margin:bigint|null,feed=0n) {
  const next=s && !s.closing && margin!=null && nextPilot(s,margin,feed);
  if (next) return {short:next.margin<0n,text:'If one more pilot joins · '+tradePower(next.share)+' each · '+marginText(next.margin)};
}

export function impact(ctx: EcoCtx, s: SubRow | undefined, feed: bigint, sale = 0n): string {
  const flow = s && stationFlow(s, feed, sale);
  if (!s || !flow) return 'Share uncertain. Refresh the grid.';
  if (!s.connections) return 'No players connected. Nobody gains power yet.';
  const recipients = s.connections === 1n ? '1 player' : s.connections + ' players';
  const own = ctx.me?.player.substationId === s.id;
  const margin = own ? rigMargin(ctx) : null;
  const extra=ctx.bridge && feed>0n && afterJoin(s,margin,feed);
  return recipients + ' · ' + tradePower(s.share) + ' → ' + tradePower(flow.share) + ' each' +
    (flow.capped ? ' (cap)' : '') + (margin == null ? own ? ' · Check your grid' : ' · Your share stays the same' :
      ' · ' + marginText(margin + flow.change) + (ctx.rig && !ctx.rig.online ? ' with ' + ctx.rig.type!.defaultCosmeticName : ''))+
      (extra ? '. '+extra.text : '');
}

/** Suggested gross capacity to meet the rig's shortfall. Never an order. */
export function suggested(ctx: EcoCtx, p: ProviderRow, joining=false) {
  const s = eco.galaxy?.subs.get(ctx.me?.player.substationId || '');
  const margin = rigMargin(ctx);
  if (!s || s.closing || s.id === p.substationId || margin == null) return null;
  const t = termsOf(p);
  return rentalSize(s,margin,t.unit,t.capMin,joining);
}

const station=(ctx:EcoCtx,x:SubRow)=>ctx.bridge ? displayName(x.name,'Unnamed station') : x.name || x.id;
/** Both the rental screen and an at-risk supplier use the same review and
 * signer checks. No connection is submitted from a forecast itself. */
export function connectPower(ctx:EcoCtx,a:AllocRow,dest:SubRow) {
  const me = ctx.me!;
  if (!me || a.destinationId || a.power<=0n || dest.closing || dest.id===a.sourceObjectId || !stationFlow(dest,a.power) ||
      ctx.bridge && routeHeld(me,a)) return;
  const msgs=[M('MsgSubstationAllocationConnect', { allocationId: a.id, destinationId: dest.id })];
  return act(ctx, {
    title: 'Connect power', identities: a.id+' → '+dest.id, label: 'Connect ' + a.id + ' → ' + dest.id,
    text: 'Send ' + powerText(a.power) + ' to ' + station(ctx,dest) + '. ' + impact(ctx, dest, a.power),
    msgs, beforeQueue:()=>reviewRoute(ctx,a,msgs,dest),
  });
}
export function discloseConnect(ctx: EcoCtx, a: AllocRow, subs: SubRow[]) {
  const me = ctx.me!;
  return disclose(ctx, 'cn:' + a.id, 'Connect', () => {
    const allowed = subs.filter(x => x.id !== a.sourceObjectId && !x.closing);
    const s = select(ctx, 'cn-v:' + a.id, [['', 'Choose a station'], ...allowed.map((x): [string, string] =>
      [x.id, (x.id === me.player.substationId ? 'Your station · ' : '') + station(ctx,x) + ' · ' + x.connections + ' connected'])],
      { label: 'Feed', value: me.player.substationId });
    const target = () => allowed.find(x => x.id === s.sel.value);
    const go = btn('Connect', () => {
      const dest = target();
      if (dest) void connectPower(ctx,a,dest);
    }, 'solid mini');
    const pv = preview([s.sel], () => {
      const dest = target();
      if (!dest) return { lines: ['Choose a destination other than the source.'], ok: false };
      const flow = stationFlow(dest, a.power);
      return { lines: [impact(ctx, dest, a.power)], ok: !!flow && a.power > 0n, tone: flow?.change ? '' : 'warn' };
    }, go);
    return h('div', { class: 'eco-form' }, s.el, pv, go);
  }, 'solid mini');
}
