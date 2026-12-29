import { displayName, pilotName } from '../../game/helionNames';
/* The energy market: providers sell a substation's spare power for a rate per block, for every
 * whole step of power (their rate capacity); an agreement locks steps × duration × rate as collateral up front and delivers the
 * power as an allocation you connect to your own substation. Cheapest power first, priced per
 * kW·day (guild tokens converted at their bank's ratio). Provider-side tools sit below. */
import { h } from '../../core/dom';
import { LCD_URL } from '../../chain/lcd';
import { live } from '../../chain/live';
import { checkRent, depotLoss, reviewEnd, routeHeld } from './deliveryReview';
import { afterJoin, discloseConnect, impact, marginText, rigMargin, suggested, tradeAmount, tradePower, tradeUnit, verified } from './delivery';
import { earlyReturn, exitRoute } from './rentalExit';
import { store } from '../../chain/store';
import { guildLabel } from '../../guild/directory';
import { blocksToDuration } from '../../core/util';
import {
  agreementCost, agreementProblems, blocksPerDay, capacityChangeProblems, decOf, decPct, durationIncreaseCost, extendProblems, formatDecimal, gridHealth, guildOfDenom, stationFlow,
  parseDecimal, parsePower, ratePerKwDay, rescaledDuration, resizeRefund, termsOf, big0, MW_PER_KW,
} from '../../game/economy';
import { eco, amountOf, balancesOf, type AgreementRow, type AllocRow, type Coin, type ProviderRow } from './data';
import { act, amount, btn, chip, disclose, empty, field, fromVault, kids, M, powerText, preview, section, select, spendable, tile, enlistCta, type EcoCtx } from './kit';
import { icon } from '../icons';

const POLICY: Record<string, [string, '' | 'player' | 'enemy' | 'warn' | 'neutral']> = { openMarket: ['open', 'player'], guildMarket: ['guild', 'neutral'], closedMarket: ['closed', 'enemy'] };
const POLICY_HINT: Record<string, string> = { openMarket: 'Open: anyone can rent', guildMarket: 'Guild only: players with the provider-open permission', closedMarket: 'Closed: no new rentals' };

/** An amount of `denom` at 6 places with its unit name. */
const amt = (v: bigint, denom: string, maxFrac = 2) => `${formatDecimal(v, 6, { maxFrac, group: true })} ${eco.denomLabel(denom)}`;

/** Alpha per one base unit of a denom (bank ratio), as [numerator, denominator]. */
function alphaRate(denom: string): [bigint, bigint] | null {
  if (denom === 'ualpha') return [1n, 1n];
  const gid = guildOfDenom(denom);
  const b = gid ? eco.bank(gid) : null;
  return b && b.supply > 0n ? [b.collateral, b.supply] : null;
}
const inAlpha = (v: bigint, denom: string) => { const r = alphaRate(denom); return r ? (v * r[0]) / r[1] : null; };

function perDay() { return blocksPerDay(eco.galaxy?.blockSeconds ?? 1.6); }
/** Collateral comes out of the player's vault (v0.22), with any shortfall collected from its keys first. */
const freeOn = (p: ProviderRow) => { const sub = eco.galaxy?.subs.get(p.substationId); return sub && !sub.incomplete && !sub.closing ? (sub.capacity > sub.load ? sub.capacity - sub.load : 0n) : null; };
const dur = (blocks: bigint) => blocksToDuration(Number(blocks), eco.galaxy?.blockSeconds);

const until = (a: AgreementRow) => {
  const height = Math.max(live.height || 0, eco.galaxy?.height || 0);
  return !height ? null : a.endBlock > BigInt(height) ? a.endBlock - BigInt(height) : 0n;
};
const byEnd = (a: AgreementRow, b: AgreementRow) => Number(a.endBlock - b.endBlock);
let providerView:typeof import('./bridgeProvider')|undefined;

/** Start with power already paid for. Keep the actual forms and their
 * payment, delivery and permissions checks shared with the full market. */
export function bridgeMarket(ctx:EcoCtx, tab:string) {
  const me=ctx.me!, g=eco.galaxy!, place=g.subs.get(me.player.substationId);
  const shop=tab==='market', selling=tab==='supplying';
  const margin=rigMargin(ctx), name=ctx.rig?.type?.defaultCosmeticName;
  const future=afterJoin(place,margin);
  const list=g.agreements.filter(a=>a.owner===me.playerId).sort(byEnd);
  const loose=g.allocs.filter(a=>a.controller===me.playerId && !a.destinationId);
  const feeds=loose.filter(a=>!routeHeld(me,a));
  const waiting=new Set(feeds.map(a=>a.id));
  const path=(key:string)=>'/economy/'+key+(name?'/'+ctx.arg:'');
  const title=(s:string)=>h('b',{class:'hl-tag'},s);
  if (!selling) ctx.host.append(h('section',{class:'trade-balance','data-short':String(margin!=null && margin<0n)},
    title((name&&!ctx.rig?.online ? name+' · After startup' : pilotName(me.playerId,displayName(me.player.name,'Home'))+' · Grid')),
    h('strong',null,margin==null?'Check station':marginText(margin)),
    h('p',null,place ? displayName(place.name,'Home station')+' · '+place.connections+' connected · '+tradePower(place.share)+' each' : 'No home station found.'),
    future && h('p',{class:future.short?'warn':'t-tiny'},future.text)));
  const link=(key:string,label:string)=>{
    const button=btn(label,()=>ctx.navigate(path(key)),tab===key?'solid':'');
    button.dataset.k='trade-'+key;
    button.setAttribute('aria-pressed',String(tab===key));
    return button;
  };
  ctx.host.append(h('div',{class:'trade-tabs'},link('power','My supply'),link('market','Find power'),
    (selling || g.providers.some(p=>p.owner===me.playerId)) && link('supplying','Supplying')));
  if (!selling && feeds.length!==loose.length) ctx.host.append(h('p',{class:'warn',role:'status'},
    'A feed is unavailable. Refresh to check its route.'));
  if (selling) {
    const view=h('div',null,'Checking outgoing power…');
    ctx.host.append(view);
    // Render synchronously on subsequent live repaints. An intermediate
    // loading line would lose the focused control and the scroll position.
    if (providerView) return providerView.showProviders(view,ctx,g);
    void import('./bridgeProvider').then(module=>{
      providerView=module;
      if (ctx.current?.() && view.isConnected) ctx.repaint();
    }).catch(()=>{view.textContent='Could not read outgoing power. Refresh to retry.';});
    return;
  }
  if (shop) {
    const offers=g.providers.filter(p=>p.owner!==me.playerId && !p.shut && p.accessPolicy!=='closedMarket' &&
      p.substationId!==me.player.substationId && (freeOn(p) ?? 0n)>0n)
      .map(p=>({p,price:inAlpha(ratePerKwDay(big0(p.rate.amount),perDay(),termsOf(p).unit),p.rate.denom)}))
      .sort((a,b)=>a.price==null?Number(b.price!=null):b.price==null?-1:Number(a.price-b.price));
    if (waiting.size) ctx.host.append(btn('Check unconnected feeds first',()=>ctx.navigate(path('power'))));
    ctx.host.append(title('Offers · Rate per kW per day'),
      h('p',null,offers.length?'Billing starts when you rent. Connect the feed to share 90% of its power.':'No spare power on offer.'),
      ...offers.map(({p,price})=>offerCard(ctx,p,price)));
    return;
  }
  list.sort((a,b)=>Number(waiting.has(b.allocationId))-Number(waiting.has(a.allocationId)));
  if (!feeds.length && !list.length) ctx.host.append(h('p',null,'No spare feeds. Compare rentals or ask your crew.'));
  for (const a of list) ctx.host.append(agreementRow(ctx,a));
  for (const a of feeds) {
    if (list.some(r=>r.allocationId===a.id)) continue;
    const link=discloseConnect(ctx,a,[...g.subs.values()]);
    ctx.host.append(h('div',{class:'eco-item'},title('Unconnected · '+powerText(a.power)),
      place && place.id!==a.sourceObjectId && !place.closing && h('p',null,impact(ctx,place,a.power)),link.button,link.holder));
  }
}

export function mountMarket(ctx: EcoCtx) {
  const g = eco.galaxy!;
  const pd = perDay();
  const filter = ctx.drafts.get('mk:filter') || 'all';
  const myGuild = ctx.me?.player.guildId;
  const sort = ctx.drafts.get('mk:sort') || 'price';
  const order = select(ctx, 'mk:sort', [['price', 'Lowest price'], ['room', 'Most spare power'], ['exit', 'Lowest exit fee']], { value: sort, label: 'Compare' });
  order.sel.addEventListener('change', () => { order.sel.blur(); ctx.repaint(); });
  const rows = g.providers
    .filter((p) => filter === 'all' || (filter === 'open' && p.accessPolicy === 'openMarket') || (filter === 'guild' && p.accessPolicy === 'guildMarket' && !!myGuild && guildOf(p) === myGuild))
    .map((p) => ({ p, price: inAlpha(ratePerKwDay(big0(p.rate.amount), pd, termsOf(p).unit), p.rate.denom) }))
    .sort((a, b) => a.price == null && b.price == null ? 0 : a.price == null ? 1 : b.price == null ? -1 : Number(a.price - b.price));
  const best = rows.find(({ p, price }) => price != null && p.accessPolicy === 'openMarket' && !p.shut && p.owner !== ctx.me?.playerId &&
    (freeOn(p) || 0n) >= (termsOf(p).capMin || termsOf(p).unit));
  if (sort === 'room') rows.sort((a, b) => Number((freeOn(b.p) ?? -1n) - (freeOn(a.p) ?? -1n)));
  if (sort === 'exit') rows.sort((a, b) => Number(a.p.consumerPenalty - b.p.consumerPenalty));
  const sources = new Map(g.providers.filter(p => !p.shut && p.accessPolicy !== 'closedMarket').map(p => [p.substationId, freeOn(p)]));
  const free = [...sources.values()].reduce<bigint>((sum, value) => sum + (value || 0n), 0n);
  const rented = g.agreements.some(a => a.owner === ctx.me?.playerId);

  const filters = h('div', { class: 'row wrap eco-filters' }, ...(['all', 'open', 'guild'] as const).map((f) => h('button', {
    class: 'btn ghost mini' + (filter === f ? ' active' : ''), title: f === 'all' ? 'Every offer' : f === 'open' ? 'Open to everyone' : 'My guild’s offers', 'data-k': 'filter:' + f,
    onclick: () => { ctx.drafts.set('mk:filter', f); ctx.repaint(); },
  }, f === 'all' ? 'All' : f === 'open' ? 'Open' : 'Guild')));

  ctx.host.replaceChildren(...kids(
    h('div', { class: 'eco-tiles' },
      tile('Best price', best?.price != null ? formatDecimal(best.price, 6, { maxFrac: 3, group: true }) : '—', best ? `the cheapest open offer, ${best.p.id}: alpha per kW·day` : 'no open offers', 'player', 'alpha'),
      tile('Sellers', String(g.providers.length), `${g.providers.filter((p) => p.accessPolicy === 'openMarket').length} open to all`, '', 'market'),
      tile('Rented', String(g.agreements.length), `rentals running now: ${powerText(g.agreements.reduce((a, x) => a + x.capacity, 0n))} under contract`, '', 'queue'),
      Object.assign(tile('Blocks per day', pd.toLocaleString(), `${(g.blockSeconds).toFixed(2)} s each, measured`, '', 'clock'), { className: 'eco-tile x-only' })),
    rented ? myAgreements(ctx) : null,
    section('Power shop', `Prices are in alpha per kilowatt per day. Sellers have ${powerText(free)} to spare right now.`, [
      h('div', { class: 'row wrap' }, filters, order.el),
      ctx.me ? h('div', { class: 't-tiny' }, 'Rent first, then connect. Billing starts immediately. Your station shares 90% of incoming power.') : null,
      rows.length ? h('div', { class: 'eco-cards' }, ...rows.map(({ p, price }) => offerCard(ctx, p, price))) : empty('No offers', 'No offers match this filter.'),
    ], { tone: 'player', icon: 'market', tools: h('span', { class: 'dct-chip', title: 'Prices are alpha per kilowatt of power per day' }, h('span', { html: icon('alpha', 14) }), '/ kW·day') }),
    ctx.me ? rented ? null : myAgreements(ctx) : enlistCta('Renting power'),
    ctx.me ? myProviders(ctx) : null,
    ctx.me ? becomeProvider(ctx) : null,
  ));
}

const guildOf = (p: ProviderRow) => store.players.get(p.owner)?.guildId || '';

/* ── Offers ─────────────────────────────────────────────────────────────── */

function offerCard(ctx: EcoCtx, p: ProviderRow, price: bigint | null) {
  const unit=ctx.bridge ? tradeUnit(p.rate.denom) : eco.denomLabel(p.rate.denom);
  const cost=ctx.bridge ? tradeAmount : amt;
  const avail = freeOn(p);
  const need = suggested(ctx, p);
  const t = termsOf(p);
  const rate=cost(ratePerKwDay(t.rate, perDay(), t.unit),p.rate.denom);
  const [pol, tone] = p.shut ? [p.shut, 'enemy'] : POLICY[p.accessPolicy] || [p.accessPolicy, ''];
  const owner = store.players.get(p.owner);
  const mine = ctx.me?.playerId === p.owner;
  const loop = ctx.me?.player.substationId === p.substationId;
  const rent = ctx.me && !mine && (p.accessPolicy === 'openMarket' || p.accessPolicy === 'guildMarket') && !p.shut ? disclose(ctx, 'rent:' + p.id, 'Rent', () => rentForm(ctx, p), 'solid mini') : null;
  const terms = `Capacity ${powerText(t.capMin)} – ${powerText(t.capMax)}${t.unit > 1n ? ` in steps of ${powerText(t.unit)}` : ''} · duration ${dur(t.durMin)} – ${dur(t.durMax)} · sold ${powerText(p.load)} · cancel penalties: provider ${decPct(p.providerPenalty)}%, you ${decPct(p.consumerPenalty)}%`;
  // A shop card: the seller, the price big, and what is free now. The terms are its hover (and Expert mode).
  return h('div', { class: 'eco-card offer' + (mine ? ' home' : ''), title: terms },
    h('div', { class: 'spread' },
      ctx.bridge ? h('b',null,pilotName(p.owner,displayName(eco.galaxy!.subs.get(p.substationId)?.name,'Independent supplier'))+' · '+pol) :
      h('div', { class: 'col', style: 'gap:1px; min-width:0' },
        h('span', { class: 't-label-lg eco-ell', title: `${owner?.name || p.owner}${guildOf(p) ? ' · ' + guildLabel(guildOf(p)).name : ''} · offer ${p.id} on substation ${p.substationId}` }, owner?.name || p.owner),
        h('span', { class: 't-tiny c-hint x-only' }, `${p.id} · ${p.substationId}${guildOf(p) ? ' · ' + guildLabel(guildOf(p)).name : ''}`)),
      // Who may rent, as a badge: open (a tick), guild only (the team), closed (a lock).
      h('span', { class: 'dct-policy ' + tone, title: p.shut ? `No new rentals: this offer is ${p.shut}` : POLICY_HINT[p.accessPolicy] || pol, 'aria-label': pol, html: icon(p.shut ? 'lock' : p.accessPolicy === 'openMarket' ? 'check' : p.accessPolicy === 'guildMarket' ? 'team' : 'lock', 15) })),
    h('div', { class: 'eco-price', title: 'Rate per kilowatt per day' },
      h('span', { class: 'eco-big c-player' }, ctx.bridge ? rate :
        [h('span', { class: 'eco-tile-ico k-alpha', html: icon('alpha', 20) }),price != null ? formatDecimal(price, 6, { maxFrac: 3, group: true }) : '?']),
      // The token price is a detail beside an alpha price, but the only price when there is none.
      p.rate.denom !== 'ualpha' && (!ctx.bridge || price!=null) ? h('span', { class: 't-tiny c-hint' + (price != null ? ' x-only' : '') },
        ctx.bridge ? '≈ '+tradeAmount(price!, 'ualpha') : `paid in ${unit}: ${rate} per kW·day`) : null),
    h('div', { class: 'dct-stats' },
      amount('power', avail == null ? '—' : powerText(avail), 'Free now', avail === 0n ? 'c-enemy' : ''),
      h('span', { class: 'x-only' }, amount('power', `${powerText(t.capMin)} – ${powerText(t.capMax)}`, 'Capacity')),
      amount('clock', `${dur(t.durMin)} – ${dur(t.durMax)}`, 'Duration')),
    h('div', { class: 't-tiny c-hint' }, unit + ' · ' + decPct(p.consumerPenalty) + '% early exit'),
    loop ? h('div', { class: 't-tiny c-warn' }, 'Your station sells this power. It cannot feed itself.') :
      need && rent ? h('div', { class: 't-tiny' }, avail == null || need > t.capMax || need > avail ?
        'One rental won’t cover the gap.' : 'To cover the gap · ' + powerText(need)) : null,
    rent ? h('div', { class: 'row eco-row-acts' }, rent.button) : null, rent?.holder);
}

function rentForm(ctx: EcoCtx, p: ProviderRow) {
  const showAmount=ctx.bridge ? tradeAmount : amt;
  const me = ctx.me!;
  const t = termsOf(p);
  const pd = perDay();
  const source = eco.galaxy!.subs.get(p.substationId);
  const home = eco.galaxy!.subs.get(me.player.substationId);
  const avail = freeOn(p);
  const need = suggested(ctx, p);
  const delivery = (c: bigint) => !home || home.closing ? 'Choose a receiving station after renting.' :
    home.id === p.substationId ? 'Route elsewhere. ' + impact(ctx, source, 0n, c) :
      'If routed home · ' + impact(ctx, home, c);
  const problems = (c: bigint, b: bigint) => {
    const issues = agreementProblems(t, c, b, avail, p.accessPolicy, bal);
    if (!me.funds || avail == null || eco.galaxyError) issues.push('Refresh to verify funds and supply.');
    if (ctx.arg?.startsWith('5-') && (rigMargin(ctx) == null || !home || home.closing || home.id === p.substationId))
      issues.push('Check the rig’s station before renting.');
    return issues;
  };
  const bal = spendable(me, p.rate.denom).total;
  const cap = field(ctx, 'rent-c:' + p.id, { value: need && need <= t.capMax && avail != null && need <= avail ? formatDecimal(need, 6) : undefined, placeholder: formatDecimal(t.capMin > MW_PER_KW ? t.capMin : MW_PER_KW, 6), unit: 'kW', label: 'Power', hint: `How much power: ${powerText(t.capMin)} – ${powerText(t.capMax)}${t.unit > 1n ? `, in steps of ${powerText(t.unit)}` : ''}` });
  const days = field(ctx, 'rent-d:' + p.id, { value:ctx.bridge && pd>=t.durMin && pd<=t.durMax?'1':undefined, placeholder: '1', unit: 'days', label: 'Time', hint: `For how long: ${dur(t.durMin)} – ${dur(t.durMax)}` });
  const blocksOf = () => { const d = parseDecimal(days.input.value, 4); return d == null ? null : (d * pd) / 10_000n; };
  let revision=0;
  for (const i of [cap.input,days.input]) i.addEventListener('input',()=>revision++);
  const go = btn('Rent it', async () => {
    const c = parsePower(cap.input.value), b = blocksOf();
    if (!c || !b || problems(c, b).length) return;
    const quote=++revision;
    go.disabled=true;
    const risk=await depotLoss(source,0n,c);
    if (quote!==revision || !go.isConnected) return;
    go.disabled=false;
    if (ctx.me!==me || parsePower(cap.input.value)!==c || blocksOf()!==b || problems(c,b).length) return;
    const cost = agreementCost(c, b, t.rate, t.unit);
    const pay = fromVault(me, cost, [M('MsgAgreementOpen', { providerId: p.id, duration: b.toString(), capacity: c.toString() })], p.rate.denom);
    const legs=pay.plan?.legs || [];
    const note=!ctx.bridge ? pay.note : legs.length ?
      ' Move '+showAmount(legs.reduce((sum,leg)=>sum+leg.amount,0n),p.rate.denom,6)+' from linked accounts into your vault first.' :
      ' Paid from your vault.';
    void act(ctx, {
      title: ctx.bridge?'Rent from '+pilotName(p.owner,displayName(source?.name,'this supplier')):'Open agreement',
      identities:[p.owner,p.id,p.substationId,p.rate.denom,...legs.map(l=>showAmount(l.amount,p.rate.denom,6)+' from '+l.from)].join(' · '),
      label: `Rent ${powerText(c)} from ${p.id} for ${dur(b)}`,
      text: `Pay ${showAmount(cost, p.rate.denom, 6)} now for ${tradePower(c)} over ≈ ${dur(b)}.${note} Billing starts before you connect. Ending early costs ${decPct(p.consumerPenalty)}% of the unused balance.`,
      outcome:delivery(c),warning:risk && 'Supplier · '+risk.text,
      msgs: pay.msgs, beforeQueue: () => checkRent(me,p,pay.msgs,source,home,risk?.stamp),
    });
  }, 'solid mini');
  const pv = preview([cap.input, days.input], () => {
    const c = parsePower(cap.input.value), b = blocksOf();
    if (c == null || b == null) return { lines: ['Capacity (kW) and duration (days)'], ok: false };
    const probs = problems(c, b);
    if (c <= 0n || b <= 0n || c % t.unit) return { lines: probs, ok: false, tone: 'enemy' };
    const cost = agreementCost(c, b, t.rate, t.unit);
    const alpha = inAlpha(cost, p.rate.denom);
    return {
      lines: [`≈ ${dur(b)} · pay now ${showAmount(cost, p.rate.denom, 6)}${alpha != null && p.rate.denom !== 'ualpha' ? ` (≈ ${formatDecimal(alpha, 6, { maxFrac: 3, group: true })} alpha)` : ''}`,
        `Available ${showAmount(bal, p.rate.denom, 6)} · ${decPct(p.consumerPenalty)}% fee on unused time`, delivery(c), ...probs],
      ok: !probs.length, tone: probs.length ? 'enemy' : '',
    };
  }, go);
  const extra=ctx.bridge && suggested(ctx,p,true);
  const previewSize=(n:bigint,group:string)=>{
    const pick=btn(group+' · '+tradePower(n),()=>{
      cap.input.value=formatDecimal(n,6);
      cap.input.dispatchEvent(new Event('input'));
    });
    pick.dataset.k='size-'+p.id+'-'+n;
    return pick;
  };
  const form=h('div', { class: 'eco-form' }, h('div', { class: 'eco-form-grid' }, cap.el, days.el), pv, h('div', { class: 'row' }, go));
  if (!extra || avail==null || extra>t.capMax || extra>avail || extra===need) return form;
  return h('div',{class:'trade-power'},h('div',{class:'trade-tabs',role:'group','aria-label':'Compare rental sizes'},
    need ? previewSize(need,'Today') : null,previewSize(extra,'One more pilot')),form);
}

/* ── Your agreements ────────────────────────────────────────────────────── */

function myAgreements(ctx: EcoCtx) {
  const me = ctx.me!;
  const g = eco.galaxy!;
  const list = g.agreements.filter((a) => a.owner === me.playerId).sort(byEnd);
  const waiting = new Set(g.allocs.filter(a => !a.destinationId).map(a => a.id));
  list.sort((a, b) => Number(waiting.has(b.allocationId)) - Number(waiting.has(a.allocationId)));
  return section('Renting', list.length ? 'Power you rent. Capacity changes keep your collateral and re-price the time left.' : 'Power you rent shows here.', [
    list.length ? h('div', { class: 'col', style: 'gap:6px' }, ...list.map((a) => agreementRow(ctx, a))) : empty('No rentals', 'You rent no power. Pick an offer above.'),
  ], { icon: 'power' });
}

/** Keep the decision about the colony as it is now. A selected rig's
 * hypothetical startup draw must not inflate the loss on a live feed. */
function rentalCard(ctx:EcoCtx,a:AgreementRow,p:ProviderRow|null,feed:AllocRow|undefined,left:bigint|null,exit?:string) {
  const me=ctx.me!, g=eco.galaxy!, source=g.subs.get(p?.substationId || '');
  const seller=displayName(source?.name,pilotName(p?.owner || '','Rented feed'));
  const name=seller+' · '+tradePower(a.capacity);
  const staleKey='return:'+a.id, busy='ending:'+a.id;
  const card=h('div',{class:'eco-item'},h('div',{class:'spread'},h('b',null,name)));
  const warn=(line:string)=>{card.append(h('p',{class:'warn',role:'status'},line));return card;};
  if (!p || left==null) return warn('Rental unknown. Refresh to check delivery.');
  if (left<=1n) return warn('Rental ending. Refresh to check delivery.');
  const height=Number(a.endBlock-left);
  if (ctx.drafts.get(staleKey)===String(g.loadedAt) || Date.now()-g.loadedAt>120_000 || height>g.height+60)
    return warn('Refresh to check the return and power loss.');
  if (!feed) return warn('Feed unavailable. Refresh to check delivery.');
  const closing=p.shut==='closing';
  card.firstElementChild!.append(h('b',null,closing?'Supply ending':dur(left)+' left'));
  const dest=g.subs.get(feed.destinationId), home=!!dest && dest.id===me.player.substationId;
  let effect='No power delivered.';
  if (feed.destinationId) {
    const flow=dest && stationFlow(dest,-feed.power);
    if (!dest || !flow || dest.closing) return warn('Other routes may lose power. Check the receiving station before ending delivery.');
    const grid=home && verified(me) ? gridHealth(me.grid) : null;
    const dark=grid?.online && grid.headroom+flow.change<0n;
    const share=dest.connections ? dest.connections+' connected · '+
      tradePower(dest.share)+' → '+tradePower(flow.share)+' each' : 'No connections';
    effect=displayName(dest.name,'Receiving station')+' · '+share+
      (grid?' · '+marginText(grid.headroom+flow.change):'')+'.'+(dark?' Your colony would lose power.':'');
    card.append(h('p',{class:dark?'warn':'t-tiny'},'When supply ends · '+effect));
  } else card.append(h('p',{class:'t-tiny'},'Billing · Not connected'));
  if (exit) card.append(h('p',{class:closing?'warn':'t-tiny'},exit));
  if (!feed.destinationId && feed.controller===me.playerId && !p.shut) {
    const link=discloseConnect(ctx,feed,[...g.subs.values()]);
    const station=g.subs.get(me.player.substationId);
    if (station && !station.closing && station.id!==feed.sourceObjectId)
      card.append(h('p',null,'At home · '+impact(ctx,station,feed.power)));
    card.append(link.button,link.holder);
  }
  const terms=exit && source && (!home || verified(me)) && exitRoute(me.playerId,a,p,feed,source,dest);
  if (!terms || !source) return warn('Refresh to check the return and power loss.');
  const stop=btn('End rental',async()=>{
    if (ctx.drafts.has(busy)) return;
    ctx.drafts.set(busy,'1');
    stop.disabled=true;
    const msgs=[M('MsgAgreementClose',{agreementId:a.id})], at=Date.now();
    try {
      const risk=await depotLoss(dest,-feed.power);
      if (!stop.isConnected || ctx.me!==me) return;
      await act(ctx,{
        title:'End rental',tone:'enemy',ok:'End rental',label:'End rental',
        identities:[a.id,p.id,p.owner,p.rate.denom,source.id,feed.id,feed.destinationId].filter(Boolean).join(' · '),
        text:'Stop '+tradePower(a.capacity)+' from '+seller+'? '+exit+' Return adjusts until service stops.',
        outcome:effect,warning:risk?.text,
        msgs,beforeQueue:async()=>{
          try { return await reviewEnd(me,msgs,a,source,dest,terms,height,at,risk?.stamp); }
          catch (error) { ctx.drafts.set(staleKey,String(g.loadedAt));throw error; }
        },
      });
    } finally {ctx.drafts.delete(busy);ctx.repaint();}
  },'danger');
  stop.dataset.k='end-rental:'+a.id;
  stop.disabled=ctx.drafts.has(busy);
  card.append(stop);
  return card;
}

function agreementRow(ctx: EcoCtx, a: AgreementRow) {
  const showAmount=ctx.bridge ? tradeAmount : amt;
  const g = eco.galaxy!;
  const p = eco.provider(a.providerId);
  const rate = p ? big0(p.rate.amount) : 0n;
  const denom = p?.rate.denom || 'ualpha';
  const left = until(a);
  const remaining = left || 0n;
  const unit = p ? termsOf(p).unit : 1n;
  const held = agreementCost(a.capacity, remaining, rate, unit);
  const alloc = g.allocs.find((x) => x.id === a.allocationId && !(ctx.bridge && routeHeld(ctx.me!,x)));
  const ready = !!(p && remaining && !eco.galaxyError);
  const height=a.endBlock-remaining;
  const estimate=p && ready ? earlyReturn(p,a,height) : undefined;
  const value=(v:bigint)=>showAmount(v,denom,6);
  const exit=!estimate ? 'Return unknown. Refresh before ending this rental.' :
    estimate.closing ? 'Supplier closing · ≈ '+value(estimate.refund)+' back ('+value(estimate.unused)+' unused + '+
      value(estimate.compensation)+' compensation). No exit fee.' :
    'End early · ≈ '+value(estimate.refund)+' back · '+value(estimate.fee)+' fee.';
  if (ctx.bridge) return rentalCard(ctx,a,p,alloc,left,estimate && exit);
  const dest = g.subs.get(alloc?.destinationId || '');
  const loss = !alloc ? 'Feed unavailable. Refresh to check delivery.' :
    !alloc.destinationId ? 'No power delivered.' : impact(ctx, dest, -alloc.power);
  const link = ready && alloc && !alloc.destinationId && alloc.controller === ctx.me?.playerId
    ? discloseConnect(ctx, alloc, [...g.subs.values()]) : null;
  const close = btn('End', () => void act(ctx, {
    title: 'End agreement', tone: 'enemy', ok: 'End it', label: `End ${a.id}`,
    text: `${exit} The ${powerText(a.capacity)} feed ends. ${loss}`,
    msgs: [M('MsgAgreementClose', { agreementId: a.id })],
  }), 'ghost mini danger');
  const capF = disclose(ctx, 'ag-c:' + a.id, 'Resize', () => {
    const f = field(ctx, 'ag-cv:' + a.id, { placeholder: formatDecimal(a.capacity, 6), unit: 'kW', label: 'New power', hint: 'New capacity for this rental' });
    /** What no longer makes a whole block comes back, less the cancellation penalty (v0.24). */
    const back = (c: bigint) => { const r = resizeRefund(remaining, a.capacity, c, rate, unit, p?.consumerPenalty ?? 0n); return r.cut ? ` The part that doesn’t fill a block is cancelled: about ${amt(r.refund, denom, 6)} back${r.fee ? `, after a ${amt(r.fee, denom, 6)} penalty` : ''}.` : ''; };
    const go = btn('Apply', () => {
      const c = parsePower(f.input.value);
      if (!c || c === a.capacity || (p && capacityChangeProblems(termsOf(p), a.capacity, c, remaining, freeOn(p)).length)) return;
      const up = c > a.capacity;
      const nd = rescaledDuration(remaining, a.capacity, c);
      void act(ctx, {
        title: up ? 'Increase capacity' : 'Decrease capacity', label: `${a.id} → ${powerText(c)}`,
        text: `${a.id} goes from ${powerText(a.capacity)} to ${powerText(c)}. No new collateral: the ${remaining.toLocaleString()} blocks left re-price to about ${nd.toLocaleString()} whole blocks (≈ ${dur(nd)}).${back(c)}`,
        msgs: [M(up ? 'MsgAgreementCapacityIncrease' : 'MsgAgreementCapacityDecrease', { agreementId: a.id, [up ? 'capacityIncrease' : 'capacityDecrease']: (up ? c - a.capacity : a.capacity - c).toString() })],
      });
    }, 'solid mini');
    const pv = preview([f.input], () => {
      const c = parsePower(f.input.value);
      if (c == null || c <= 0n) return { lines: ['New capacity'], ok: false };
      if (!p) return { lines: [`Provider ${a.providerId} is gone`], ok: false, tone: 'enemy' };
      const probs = capacityChangeProblems(termsOf(p), a.capacity, c, remaining, freeOn(p));
      return { lines: [`Time left becomes ≈ ${dur(rescaledDuration(remaining, a.capacity, c))} (estimate)`, back(c).trim(), ...(dest ? [impact(ctx, dest, c - a.capacity)] : []), ...probs], ok: !probs.length, tone: probs.length ? 'enemy' : '' };
    }, go);
    return h('div', { class: 'eco-form inline' }, f.el, pv, go);
  });
  const durF = disclose(ctx, 'ag-d:' + a.id, 'Extend', () => {
    const f = field(ctx, 'ag-dv:' + a.id, { placeholder: '1', unit: 'days', label: 'Add', hint: 'Days to add to this rental' });
    const blocks = () => { const d = parseDecimal(f.input.value, 4); return d == null ? null : (d * perDay()) / 10_000n; };
    const bal = spendable(ctx.me, denom).total;
    const probsOf = (b: bigint) => (p ? extendProblems(termsOf(p), a.startBlock, a.endBlock, b) : [`Provider ${a.providerId} is gone`]);
    const go = btn('Extend', () => {
      const b = blocks();
      if (!b || probsOf(b).length) return;
      const extend = [M('MsgAgreementDurationIncrease', { agreementId: a.id, durationIncrease: b.toString() })];
      const pay = ctx.me ? fromVault(ctx.me, durationIncreaseCost(a.capacity, b, rate, unit), extend, denom) : { msgs: extend, note: '' };
      void act(ctx, {
        title: 'Extend agreement', label: `Extend ${a.id} by ${dur(b)}`,
        text: `Add ${b.toLocaleString()} blocks (≈ ${dur(b)}) to ${a.id} at ${powerText(a.capacity)}: ${amt(durationIncreaseCost(a.capacity, b, rate, unit), denom, 6)} more collateral leaves your vault now.${pay.note}`,
        msgs: pay.msgs,
      });
    }, 'solid mini');
    const pv = preview([f.input], () => {
      const b = blocks();
      if (b == null || b <= 0n) return { lines: ['Days to add'], ok: false };
      const cost = durationIncreaseCost(a.capacity, b, rate, unit);
      const probs = [...probsOf(b), ...(cost > bal ? [`Not enough: your vault and keys hold ${amt(bal, denom, 6)}`] : [])];
      return { lines: [`${b.toLocaleString()} blocks · ${amt(cost, denom, 6)}`, ...probs], ok: !probs.length, tone: probs.length ? 'enemy' : '' };
    }, go);
    return h('div', { class: 'eco-form inline' }, f.el, pv, go);
  });
  return h('div', { class: 'eco-item' },
    h('div', { class: 'spread' }, h('span', { class: 'eco-id' }, `${a.id} · from ${a.providerId}`), h('span', { class: 'eco-num c-player' }, powerText(a.capacity))),
    h('div', { class: 'dct-stats' },
      left == null ? chip('Time unknown', 'warn') : remaining > 0n ? amount('clock', dur(remaining) + ' left', 'Time left') : chip('expired', 'warn'),
      ready ? amount('lock', '≈ ' + amt(held, denom, 6), 'Collateral left') : null,
      alloc?.destinationId ? amount('send', dest?.name || alloc.destinationId, 'Receiving station') :
        ready && alloc ? chip('Billing · Not connected', 'warn') : null),
    ready ? h('div', { class: 't-tiny' }, exit) : null,
    h('div', { class: 't-tiny' }, alloc?.destinationId ? 'At expiry · ' + loss : loss),
    ready ? h('div', { class: 'row wrap eco-row-acts' }, link?.button, p?.shut ? null : capF.button, p?.shut ? null : durF.button, estimate && close) : null,
    link?.holder, ready && !p?.shut ? capF.holder : null, ready && !p?.shut ? durF.holder : null);
}

/* ── Provider side ──────────────────────────────────────────────────────── */

type Pools = { earnings: Coin[]; collateral: Coin[]; earningsAddr: string };
/** Provider pool balances, re-read whenever the galaxy is (after our own transactions settle,
 * on Refresh, and when the chain reports economic changes); the old figures show meanwhile. */
const pools = new Map<string, { data: Pools | null; at: number; loading: boolean }>();
async function readPools(id: string) {
  const addr = async (kind: string) => {
    const r = await fetch(`${LCD_URL}/structs/${kind}/${encodeURIComponent(id)}`).then((x) => x.json()) as { internalAddressAssociation?: { address: string }[] };
    return r.internalAddressAssociation?.[0]?.address || '';
  };
  const [e, c] = await Promise.all([addr('provider_earnings_address'), addr('provider_collateral_address')]);
  const [earnings, collateral] = await Promise.all([e ? balancesOf(e) : [], c ? balancesOf(c) : []]);
  return { earnings, collateral, earningsAddr: e };
}

function myProviders(ctx: EcoCtx) {
  const me = ctx.me!;
  const g = eco.galaxy!;
  const list = g.providers.filter((p) => p.owner === me.playerId);
  if (!list.length) return null;
  return section('Selling', 'Power you sell. Earnings accrue as agreements run; withdraw them to your wallet.', [
    h('div', { class: 'col', style: 'gap:8px' }, ...list.map((p) => {
      const entry = pools.get(p.id);
      if (!entry || (entry.at !== g.loadedAt && !entry.loading)) {
        const at = g.loadedAt;
        pools.set(p.id, { data: entry?.data ?? null, at, loading: true });
        void readPools(p.id).then((r) => { pools.set(p.id, { data: r, at, loading: false }); ctx.repaint(); })
          .catch(() => { pools.set(p.id, { data: entry?.data ?? null, at, loading: false }); });
      }
      const pool = pools.get(p.id)?.data ?? null;
      const earned = pool ? amountOf(pool.earnings, p.rate.denom) : null;
      const escrow = pool ? amountOf(pool.collateral, p.rate.denom) : null;
      const ags = g.agreements.filter((a) => a.providerId === p.id).sort(byEnd);
      const room = freeOn(p);
      const t = termsOf(p);
      const upd = (key: string, label: string, short: string, msg: string, fieldName: string, unit: 'kW' | 'days', current: bigint) => disclose(ctx, key + p.id, short, () => {
        const f = field(ctx, key + 'v:' + p.id, { placeholder: unit === 'kW' ? formatDecimal(current, 6) : (Number(current) / Number(perDay())).toFixed(2), unit, label: short, hint: label });
        const value = () => (unit === 'kW' ? parsePower(f.input.value) : (() => { const d = parseDecimal(f.input.value, 4); return d == null ? null : (d * perDay()) / 10_000n; })());
        const go = btn('Update', () => {
          const v = value();
          if (v == null) return;
          void act(ctx, { title: label, label: `${p.id}: ${label.toLowerCase()} → ${unit === 'kW' ? powerText(v) : dur(v)}`, text: `Provider ${p.id}'s ${label.toLowerCase()} becomes ${unit === 'kW' ? powerText(v) : `${v.toLocaleString()} blocks (≈ ${dur(v)})`}. Running agreements keep their terms.`, msgs: [M(msg, { providerId: p.id, [fieldName]: v.toString() })] });
        }, 'solid mini');
        const pv = preview([f.input], () => { const v = value(); return v == null ? { lines: [unit === 'kW' ? 'Power' : 'Days'], ok: false } : { lines: [unit === 'kW' ? powerText(v) : `${v.toLocaleString()} blocks`], ok: true }; }, go);
        return h('div', { class: 'eco-form inline' }, f.el, pv, go);
      });
      const cmin = upd('pv-cmin:', 'Minimum capacity', 'Min kW', 'MsgProviderUpdateCapacityMinimum', 'newMinimumCapacity', 'kW', t.capMin);
      const cmax = upd('pv-cmax:', 'Maximum capacity', 'Max kW', 'MsgProviderUpdateCapacityMaximum', 'newMaximumCapacity', 'kW', t.capMax);
      const dmin = upd('pv-dmin:', 'Minimum duration', 'Min days', 'MsgProviderUpdateDurationMinimum', 'newMinimumDuration', 'days', t.durMin);
      const dmax = upd('pv-dmax:', 'Maximum duration', 'Max days', 'MsgProviderUpdateDurationMaximum', 'newMaximumDuration', 'days', t.durMax);
      [cmin, cmax, dmin, dmax].forEach((d, i) => { d.button.title = 'Change the ' + ['minimum capacity', 'maximum capacity', 'minimum duration', 'maximum duration'][i]; });
      const pol = select(ctx, 'pv-pol:' + p.id, [['openMarket', 'Open market'], ['guildMarket', 'Guild market'], ['closedMarket', 'Closed']], { value: p.accessPolicy, label: 'Access', hint: 'Who may rent from this provider' });
      pol.sel.addEventListener('change', () => {
        // Not a draft: the select always shows the policy the chain has, never a pending wish.
        ctx.drafts.delete('pv-pol:' + p.id);
        if (pol.sel.value === p.accessPolicy) return;
        void act(ctx, { title: 'Access policy', label: `${p.id} → ${pol.sel.value}`, text: `Provider ${p.id} becomes ${POLICY[pol.sel.value]?.[0] || pol.sel.value}. ${pol.sel.value === 'guildMarket' ? 'Only players holding the provider-open permission can rent.' : pol.sel.value === 'closedMarket' ? 'No new agreements; running ones continue.' : 'Any player can rent.'}`, msgs: [M('MsgProviderUpdateAccessPolicy', { providerId: p.id, accessPolicy: pol.sel.value })] })
          .then((ok) => { if (!ok) pol.sel.value = p.accessPolicy; });
      });
      return h('div', { class: 'eco-item' },
        h('div', { class: 'spread' }, h('span', { class: 'eco-id' }, `${p.id} · sells ${p.substationId}`), p.shut ? h('span', { title: p.shut === 'closing' ? 'Being retired: rentals settle 32 at a time. Press Delete again until it is gone.' : 'The chain is holding its revenue: its records need repair' }, chip(p.shut, 'enemy')) : chip((POLICY[p.accessPolicy] || [p.accessPolicy])[0], (POLICY[p.accessPolicy] || ['', ''])[1])),
        h('div', { class: 'eco-tiles' },
          tile('Earned', earned == null ? '…' : amt(earned, p.rate.denom), 'swept so far · more accrues each block', earned ? 'player' : '', 'star'),
          tile('Escrow', escrow == null ? '…' : amt(escrow, p.rate.denom), 'consumers’ collateral', '', 'lock'),
          tile('Spare', room == null ? '—' : powerText(room), 'Shared across all offers on this station', '', 'power'),
          tile('Rentals', String(ags.length), `agreements running: ${powerText(p.load)}`, '', 'queue'),
          tile('Rate', amt(ratePerKwDay(t.rate, perDay(), t.unit), p.rate.denom), `per kW·day · sold in steps of ${powerText(t.unit)}`, '', 'market')),
        h('div', { class: 'row wrap eco-row-acts' },
          btn('Withdraw', () => void act(ctx, {
            title: 'Withdraw earnings', label: `Withdraw ${p.id} earnings`,
            text: `Sweep provider ${p.id}'s earnings into its owner's vault: at least ${earned != null ? amt(earned, p.rate.denom, 6) : 'what the earnings pool holds'}, plus whatever has accrued from running agreements since the last checkpoint (the chain sweeps that first).`,
            // v0.22: an empty destination pays the owner's vault, where the rest of the game spends from.
            msgs: [M('MsgProviderWithdrawBalance', { providerId: p.id })],
          }), earned ? 'solid mini' : 'mini'),
          pol.el, cmin.button, cmax.button, dmin.button, dmax.button,
          btn('Delete', () => void act(ctx, {
            title: 'Delete provider', tone: 'enemy', ok: 'Delete', label: `Delete ${p.id}`,
            text: `Retire provider ${p.id}.${ags.length ? ` Its ${ags.length} running agreement${ags.length > 1 ? 's end' : ' ends'} and consumers are refunded with the ${decPct(p.providerPenalty)}% provider penalty.${ags.length > 32 ? ' The chain settles 32 at a time: press Delete again until it is gone.' : ''}` : ''} What it still holds is paid into its owner’s vault. This can’t be undone.`,
            msgs: [M('MsgProviderDelete', { providerId: p.id })],
          }), 'ghost mini danger')),
        cmin.holder, cmax.holder, dmin.holder, dmax.holder,
        ags.length ? h('div', { class: 't-tiny c-hint' }, ags.map((a) => { const left = until(a); return `${powerText(a.capacity)} to ${store.playerName(a.owner)} · ${left == null ? 'Time unknown' : left ? dur(left) + ' left' : 'Expired'}`; }).join(' · ')) : null);
    })),
  ], { tone: 'neutral' });
}

function becomeProvider(ctx: EcoCtx) {
  const me = ctx.me!;
  const g = eco.galaxy!;
  const owned = [...g.subs.values()].filter((s) => s.owner === me.playerId);
  const f = disclose(ctx, 'prov-new', 'Start selling', () => {
    const sub = select(ctx, 'pn:sub', owned.map((s) => [s.id, `${s.id} · ${powerText(s.capacity - s.load > 0n ? s.capacity - s.load : 0n)} free`]), { label: 'Substation', hint: 'The substation whose spare power you sell' });
    const denoms: [string, string][] = [['ualpha', 'alpha (ualpha)'], ...g.banks.filter((b) => b.supply > 0n).map((b): [string, string] => [b.denom, `${b.unit} (${b.denom})`])];
    const denom = select(ctx, 'pn:denom', denoms, { label: 'Paid in', value: me.player.guildId ? `uguild.${me.player.guildId}` : 'ualpha' });
    // v0.24: one payment of the rate buys `step` of power for a block; it never changes afterwards.
    const rate = field(ctx, 'pn:rate', { placeholder: '1', mode: 'numeric', unit: 'per step·block', label: 'Rate', hint: 'Base units of the coin (a millionth of one), per step of power, per block' });
    const step = field(ctx, 'pn:step', { placeholder: '1', unit: 'kW', label: 'Step', hint: 'How much power one payment buys. Renters take whole steps. It can’t be changed later' });
    const pol = select(ctx, 'pn:pol', [['openMarket', 'Open market'], ['guildMarket', 'Guild market'], ['closedMarket', 'Closed (set up first)']], { label: 'Access', hint: 'Who may rent' });
    const pp = field(ctx, 'pn:pp', { placeholder: '0', unit: '%', label: 'Your penalty', hint: 'What you forfeit if you cancel a rental early' });
    const cp = field(ctx, 'pn:cp', { placeholder: '0', unit: '%', label: 'Their penalty', hint: 'What a renter forfeits if they cancel early' });
    const cmin = field(ctx, 'pn:cmin', { placeholder: '1', unit: 'kW', label: 'Min capacity' });
    const cmax = field(ctx, 'pn:cmax', { placeholder: '1000', unit: 'kW', label: 'Max capacity' });
    const dmin = field(ctx, 'pn:dmin', { placeholder: '0.1', unit: 'days', label: 'Min duration' });
    const dmax = field(ctx, 'pn:dmax', { placeholder: '30', unit: 'days', label: 'Max duration' });
    const days = (v: string) => { const d = parseDecimal(v, 4); return d == null ? null : (d * perDay()) / 10_000n; };
    /** "5" (%) → "0.05" (LegacyDec fraction); null outside 0–100. */
    const frac = (v: string) => { const x = parseDecimal(v || '0', 16); return x == null || x > 10n ** 18n ? null : formatDecimal(x, 18) || '0'; };
    const read = () => ({
      r: /^\d+$/.test(rate.input.value.trim()) ? BigInt(rate.input.value.trim()) : null,
      u: parsePower(step.input.value || '1'),
      p1: frac(pp.input.value), p2: frac(cp.input.value),
      c1: parsePower(cmin.input.value || '1'), c2: parsePower(cmax.input.value || '1000'), d1: days(dmin.input.value || '0.1'), d2: days(dmax.input.value || '30'),
    });
    const go = btn('Create provider', () => {
      const v = read();
      if (!v.r || !v.u || v.p1 == null || v.p2 == null || !v.c1 || !v.c2 || !v.d1 || !v.d2) return;
      void act(ctx, {
        title: 'Create provider', label: `Sell ${sub.sel.value} at ${v.r} ${denom.sel.value} per ${powerText(v.u)}·block`,
        text: `Offer substation ${sub.sel.value}'s spare power at ${v.r} ${denom.sel.value} per ${powerText(v.u)} per block (${amt(ratePerKwDay(v.r, perDay(), v.u), denom.sel.value)} per kW·day), ${POLICY[pol.sel.value]?.[0]} access, ${powerText(v.c1)}–${powerText(v.c2)} for ${dur(v.d1)}–${dur(v.d2)}. Cancel penalties: yours ${decPct(decOf(v.p1))}%, consumers' ${decPct(decOf(v.p2))}%.`,
        msgs: [M('MsgProviderCreate', {
          substationId: sub.sel.value, rate: { denom: denom.sel.value, amount: v.r.toString() }, accessPolicy: pol.sel.value,
          providerCancellationPenalty: v.p1, consumerCancellationPenalty: v.p2,
          capacityMinimum: v.c1.toString(), capacityMaximum: v.c2.toString(), durationMinimum: v.d1.toString(), durationMaximum: v.d2.toString(), rateCapacity: v.u.toString(),
        })],
      });
    }, 'solid mini');
    const pv = preview([sub.sel, denom.sel, rate.input, step.input, pp.input, cp.input, cmin.input, cmax.input, dmin.input, dmax.input], () => {
      if (!owned.length) return { lines: ['You need a substation of your own to sell from (Power tab).'], ok: false, tone: 'warn' };
      const v = read();
      const errs: string[] = [];
      if (!v.r || v.r <= 0n) errs.push('Rate: a whole number ≥ 1 (base units per step per block)');
      if (!v.u || v.u <= 0n) errs.push('Step: a power, like 1 kW');
      else if (v.c1 && v.c2 && v.c2 - (v.c2 % v.u) < v.c1) errs.push('No whole step fits the capacity range');
      if (v.p1 == null || v.p2 == null) errs.push('Penalties are percentages from 0 to 100');
      if (!v.c1 || !v.c2 || v.c1 > v.c2) errs.push('Capacity range: min ≤ max');
      if (!v.d1 || !v.d2 || v.d1 > v.d2) errs.push('Duration range: min ≤ max');
      const priced = v.r && v.u ? inAlpha(ratePerKwDay(v.r, perDay(), v.u), denom.sel.value) : null;
      return { lines: [v.r && v.u ? `${amt(ratePerKwDay(v.r, perDay(), v.u), denom.sel.value)} per kW·day${priced != null && denom.sel.value !== 'ualpha' ? ` ≈ ${formatDecimal(priced, 6, { maxFrac: 3, group: true })} alpha` : ''}` : '', ...errs], ok: !errs.length, tone: errs.length ? 'enemy' : '' };
    }, go);
    return h('div', { class: 'eco-form' }, h('div', { class: 'eco-form-grid' }, sub.el, denom.el, rate.el, step.el, pol.el, pp.el, cp.el, cmin.el, cmax.el, dmin.el, dmax.el), pv, h('div', { class: 'row' }, go));
  }, 'mini');
  return section('Sell power', owned.length ? `You own ${owned.length} substation${owned.length > 1 ? 's' : ''}: list one on the market.` : 'Selling needs a substation of your own (create one on the Power tab).', [h('div', { class: 'row' }, f.button), f.holder], { icon: 'market' });
}
