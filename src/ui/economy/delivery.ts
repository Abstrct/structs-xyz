/* Allocation routing and the power a player actually receives. Opening a
 * contract never connects its feed. Reconstruct both from the live records. */
import { h } from '../../core/dom';
import { review } from './deliveryReview';
import { empire } from '../../game/empire';
import { feedNeeded, gridHealth, stationFlow, termsOf } from '../../game/economy';
import { eco, type AllocRow, type Mine, type ProviderRow, type SubRow } from './data';
import { act, btn, disclose, M, powerText, preview, select, type EcoCtx } from './kit';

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

export const marginText = (mw: bigint) => mw < 0n ? powerText(-mw) + ' short' : powerText(mw) + ' spare';

export function impact(ctx: EcoCtx, s: SubRow | undefined, feed: bigint, sale = 0n): string {
  const flow = s && stationFlow(s, feed, sale);
  if (!s || !flow) return 'Share uncertain. Refresh the grid.';
  if (!s.connections) return 'No players connected. Nobody gains power yet.';
  const recipients = s.connections === 1n ? '1 player' : s.connections + ' players';
  const own = ctx.me?.player.substationId === s.id;
  const margin = own ? rigMargin(ctx) : null;
  return recipients + ' · ' + powerText(s.share) + ' → ' + powerText(flow.share) + ' each' +
    (flow.capped ? ' (cap)' : '') + (margin == null ? own ? ' · Check your grid' : ' · Your share stays the same' :
      ' · ' + marginText(margin + flow.change) + (ctx.rig && !ctx.rig.online ? ' with ' + ctx.rig.type!.defaultCosmeticName : ''));
}

/** Suggested gross capacity to meet the rig's shortfall. Never an order. */
export function suggested(ctx: EcoCtx, p: ProviderRow) {
  const s = eco.galaxy?.subs.get(ctx.me?.player.substationId || '');
  const margin = rigMargin(ctx);
  if (!s || s.closing || s.id === p.substationId || margin == null || margin >= 0n) return null;
  const t = termsOf(p);
  const need = feedNeeded(s, -margin, t.unit);
  if (!need) return null;
  return need < t.capMin ? ((t.capMin + t.unit - 1n) / t.unit) * t.unit : need;
}

export function discloseConnect(ctx: EcoCtx, a: AllocRow, subs: SubRow[]) {
  const me = ctx.me!;
  return disclose(ctx, 'cn:' + a.id, 'Connect', () => {
    const allowed = subs.filter(x => x.id !== a.sourceObjectId && !x.closing);
    const s = select(ctx, 'cn-v:' + a.id, [['', 'Choose a station'], ...allowed.map((x): [string, string] =>
      [x.id, (x.id === me.player.substationId ? 'Your station · ' : '') + (x.name || x.id) + ' · ' + x.connections + ' connected'])],
      { label: 'Feed', value: me.player.substationId });
    const target = () => allowed.find(x => x.id === s.sel.value);
    const go = btn('Connect', () => {
      const dest = target();
      if (!dest) return;
      const msgs=[M('MsgSubstationAllocationConnect', { allocationId: a.id, destinationId: dest.id })];
      void act(ctx, {
        title: 'Connect power', label: 'Connect ' + a.id + ' → ' + dest.id,
        text: 'Send ' + powerText(a.power) + ' to ' + (dest.name || dest.id) + '. ' + impact(ctx, dest, a.power),
        msgs, beforeQueue:()=>review(me,msgs,dest,[a.controller,a.sourceObjectId,a.power].join('/')),
      });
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
