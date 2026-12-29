import { displayName } from '../../game/helionNames';
/** First Shipment. The convoy story is local. The guild stock, orders, owned
 * ships, construction and proof status all come from the network. */
import '../../styles/depot.css';
import { h, toast, portrait as droid } from '../../core/dom';
import { audio } from '../../core/audio';
import { live } from '../../chain/live';
import { pow } from '../../pow/pow';
import { store } from '../../chain/store';
import { txq } from '../../wallet/queue';
import { wallet } from '../../wallet/wallet';
import { empire, type PlayerState, type OwnedStruct } from '../../game/empire';
import { act as command, buildBlock, reservedSlots } from '../../game/actions';
import { ordersFor, powerReason } from '../../game/landfall';
import { firstShipment, shipmentStage, trackShipment, type Shipment } from '../../game/depot';
import { returnToYard, yardTrip } from '../../game/watch/return';
import { testStars, trialFor } from '../../sim/trials';
import { encodeBattle } from '../../sim/battleLink';
import { AMBITS, AMBIT_NAME, roleOf, typeOf, type Ambit } from '../../data/catalogue';
import { structPortrait } from '../../gfx/hull/portrait';
import { icon } from '../icons';
import { openVault } from '../vault';
import { act, blank, field, powerText, select, spendable, tokenText, tradeError, type EcoCtx } from './kit';
import { tradePower } from './crewShare';
import { ambitOf, checkKey, DepotBlocked, loadDepots, QuoteChanged, QUOTE_MS, reviewOrder, saleReview, verifySaleFormation, type Depot, type Listing, type Order } from './depotData';
import { checkBid, openBid, otherBids, yardPlan, type YardPlan } from './yardPlans';
import { hullName } from '../../game/callsign';
import { arrivedHull, exposedWard, formation, lastInterceptor } from './depotArrival';

let cache: Depot[] | undefined, readAt = 0, revision = 0;
let loading: Promise<void> | undefined;
export function needsRefresh() { return !loading && Date.now() - readAt >= 20_000; }
export function invalidate() { readAt = 0; revision++; }
txq.onSettled(j => { if (j.msgs.some(m => m.typeUrl.includes('FleetDepot'))) invalidate(); });

const glyph = (name: string, size = 18) => h('span', { class: 'fd-ico', 'aria-hidden': 'true', html: icon(name, size) });
function portrait(typeId: number) {
  const img = h('img', { alt: '', draggable: false });
  void structPortrait(typeId).then(url => { if (url) img.src = url; });
  return h('span', { class: 'fd-art', 'aria-hidden': 'true' }, img);
}
function button(text: string, key: string, run: () => void, cls = 'ghost') {
  return h('button', { class: 'btn ' + cls, 'data-k': 'depot:' + key, onclick: run }, text);
}
const say = (text: string) => h('p', { class: 'fd-note' }, text);
const busy = new Set<string>();
// A tab-local watch belongs to one commander. Entering a 3D blueprint
// records the current bid only. Construction and sale remain separate.
const plans = new Map<string, YardPlan>();
const actor = (me: NonNullable<EcoCtx['me']>) => me.playerId+'/'+me.address;
const tokens = (value:bigint) => tokenText(value,'guild tokens',6);
const listing = (depot:string, type:number) => '/economy/depot/'+depot+'-sell-'+type;
const modes = ['Build', 'Buy', 'Sell', 'Import'] as const;
type Mode = typeof modes[number];
const seen=new WeakSet<object>();
function receipts(p:PlayerState) {
  const arrived=arrivedHull(p,txq.jobs), loss=exposedWard(p,txq.jobs);
  // A new purchase can arrive while the former ward is still exposed.
  // Keep both routes at the station until someone actually takes guard duty.
  const out=[];
  if (arrived && (!loss || arrived.job.height!>=loss.job.height!)) out.push({...arrived,sale:''});
  if (loss) out.push({...loss,sale:loss.unguarded?'Last guard sold':'Last interceptor sold',
    hint:loss.retired+' sold · '+tokens(loss.paid)+(loss.unguarded?' · Unguarded':' · No interceptor')});
  return out.map(({id,name,type,hint,sale,job})=>({id,label:'Inspect '+name,hint,type,sale,job,dismiss:()=>{seen.add(job);}}));
}
export function delivery(p:PlayerState) {
  const item=receipts(p)[0];
  if (!item) return;
  const {job,...card}=item;
  if (!seen.has(job) && Date.now()-job.updatedAt<=120_000) return card;
}
function inspectCard(key:string,tag:string,risk:boolean,item:{type:number;label:string;hint:string},onclick:()=>void) {
  return h('button',{class:'fd-arrival','data-k':'depot:'+key,'data-risk':String(risk),onclick},
    portrait(item.type),h('span',{class:'hl-tag'},tag),h('b',null,item.label),h('small',null,item.hint));
}

/** A dispatch changes with the live hull and the player's local test record.
 * The flight log is always available, including between depot offers. */
function dispatch(stage: Shipment) {
  const stars = testStars();
  const hull = stage.typeId ? typeOf(stage.typeId).type : 'escort';
  const [title, log] = {
    select: ['Silent running', '“Kestrel here. We cut the lights three days ago. Raiders are following our ore convoy. Can your yard build us an escort?”'],
    build: ['Cold iron', `“A ${hull}. Good choice. Run it through the simulator while the crew welds. If you can take the flagship down, I’ll stamp the plans.”`],
    online: ['First spark', `“I can see the ${hull} from the bridge. Give it power. When those lights go green, we run for the far gate.”`],
    ship: ['Through the gate', '“The raiders broke off when they saw your transponder. Keep the escort for patrol or send it on to a buyer. Another convoy leaves at dawn.”'],
    complete: ['Lights on', '“The depot sent a receipt. My crew switched the running lights back on. You should see the line of freighters behind us.”'],
  }[stage.stage];
  return h('section', { class: 'fd-radio', 'aria-label': 'Convoy dispatch' },
    droid({ background: 3, arms: 9, body: 14, neck: 3, head: 32 }),
    h('div', null, h('strong', null, 'Capt. Kestrel · ', title), say(log),
      h('span', { class: 'fd-star' }, stars.size === 12 ? '★ All 12 designs cleared. Welcome to the test crew.'
        : '★ ' + stars.size + '/12 · Win a test flight with each design. Stars stay on this device.')));
}

export function mountDepot(ctx: EcoCtx) {
  const trip = yardTrip();
  let viewingHull=false;
  const show = (...content: HTMLElement[]) => {
    const owner=ctx.bridge && !ctx.arg && !viewingHull && ctx.current?.() && empire.commander;
    if (owner && ctx.me?.address===owner.address) content.unshift(...receipts(owner).map(item=>
      inspectCard(item.sale?'exposed':'delivery',item.sale || 'Latest delivery',!!item.sale,item,()=>{
        const current=empire.commander;
        if (current && ctx.current?.() && receipts(current).some(x=>x.job===item.job && x.id===item.id)) {
          item.dismiss();
          ctx.navigate('/live/'+current.playerId+'/'+item.id);
        } else ctx.repaint();
      })));
    if (!ctx.bridge && trip?.via === 'depot' && ctx.arg === (trip.depot ? trip.depot + '-' : '') + 'hull-' + trip.hull) {
      content.unshift(button('‹ Back to Watch', 'watch', () => returnToYard(trip.hull), 'secondary'));
    }
    ctx.host.replaceChildren(...content);
  };
  if (needsRefresh()) {
    const stamp = revision;
    loading = loadDepots().then(rows => {
      if (stamp === revision) cache = rows;
    }, () => {
      if (stamp === revision) cache = undefined;
    }).finally(() => {
      if (stamp === revision) readAt = Date.now();
      loading = undefined;
    });
  }
  if (loading) void loading.then(() => { if (ctx.host.isConnected) ctx.repaint(); });
  if (ctx.bridge && ctx.arg==='escort') return escorts(ctx,ctx.bridge);
  if (loading) {
    // On entry or explicit refresh, never show yesterday's buyer while
    // checking whether the watched bid can still be filled.
    if (!cache || (ctx.bridge && !readAt)) return show(blank('ship', 'Checking the shipyards…'));
  }
  if (!cache?.length) {
    const guidance = say(cache ? 'No depot listings yet. Build an escort at home.' :
      'No answer from the depots. You can still build ships at home.');
    if (ctx.bridge) {
      show(guidance,button('Build at shipyard','base',()=>ctx.bridge!.build(0),'solid'));
      return;
    }
    show(blank('ship', cache ? 'No fleet depots' : 'Depots unavailable', null,
      ['Retry', () => { invalidate(); ctx.repaint(); }]), guidance,
      button('Build at shipyard', 'base', () => ctx.navigate('/command/depot')));
    return;
  }
  const me = ctx.me, pid = me?.playerId;
  const story = pid && !ctx.bridge ? firstShipment(pid) : { stage: 'select' } as Shipment;
  const watch = ctx.bridge && me && !ctx.arg ? plans.get(actor(me)) : undefined;
  const home = cache.find(d => d.guildId === me?.player.guildId);
  // Homeworld starts a fresh visit to one guild's offers. The URL carries
  // the chosen tab or ship, so older drafts can't skip the listings.
  const trade = /^(?<depot>12-[1-9]\d{0,19})-(?<side>buy|sell)(?:-(?:(?<tab>space|air|land|water)|(?<type>[2-9]|1[0-3])(?:-(?<mode>build|buy|sell|import))?))?$/.exec(ctx.arg || '')?.groups;
  const intent = trade && (trade.side === 'buy' ? 'Buy' : 'Sell');
  const plan = /^(?:(12-[1-9]\d{0,19})-)?hull-([2-9]|1[0-3])$/.exec(ctx.arg || '');
  const exact = plan?.[1], hull = plan?.[2];
  const wanted = trade ? trade.depot : hull ? exact : ctx.arg || watch?.depot || story.depotId;
  const trading = (y: Depot) => y.rows.some(r => r.take || r.sell);
  const open = cache.find(trading);
  const d = cache.find(d => d.id === wanted) ?? (home && (trading(home) || !open) ? home : open ?? cache[0]);
  if (ctx.arg && (!hull || exact) && d.id !== wanted) {
    show(blank('ship', 'Depot unavailable', null, ['Browse depots', () => ctx.navigate('/economy/depot')]));
    return;
  }
  const pick = h('select', { class: 'input fd-yard', 'aria-label': 'Fleet Depot', 'data-k': 'depot:yard' },
    ...cache.map(y => h('option', { value: y.id, selected: y.id === d.id },
      `${ctx.bridge ? yardName(y) : store.guildName(y.guildId)+' · '+y.id}${!y.powered ? ' · offline' : !y.rows.some(r => r.sell || r.take) ? ' · closed' : ''}`)));
  const change = () => { audio.play('select'); ctx.repaint(); };
  const catalogue = (id: string) => '/economy/depot/' + id + (trade ? '-' + trade.side : '');
  pick.onchange = () => { pick.blur(); ctx.navigate(catalogue(pick.value)); };
  // Keep a Watch blueprint separate from an existing shipment draft.
  const scope = 'depot:' + d.id + (hull ? ':hull-' + hull : '');
  const player = pid ? empire.players.get(pid) : undefined;
  // An observed trade refers to one listing. Never substitute a different
  // depot, a pending draft or a different hull when reopening that link.
  const id = trade ? trade.type : exact ? hull
    : ctx.drafts.get(scope) ?? hull ?? (story.depotId === d.id && story.stage !== 'complete' ? story.typeId : null);
  const row = d.rows.find(r => r.typeId === Number(id));
  const browse = () => ctx.navigate(catalogue(d.id));
  if ((exact || trade?.type) && !row) {
    show(blank('ship', 'Listing unavailable', (ctx.bridge ? yardName(d) : d.id) + ' · ' + typeOf(Number(id)).type, ['View depot', browse]));
    return;
  }
  const guild = home === d ? 'your guild' : 'this guild';
  const offered = (r: Listing) => intent === 'Buy' ? r.sell : intent === 'Sell' ? r.take : r.take || r.sell;
  const first = d.rows.find(offered);
  const key = `fd:${d.id}:${id}:` + (intent ? intent + ':' : '');
  const mode = trade ? modes.find(m => m.toLowerCase() === trade.mode) ?? intent : ctx.drafts.get(key + 'mode');
  const stage = row && story.stage !== 'complete' ? shipmentStage({ depotId: d.id, typeId: row.typeId }, player) : story;
  const closed = !open;
  let heading = 'First Shipment';
  let line = closed ? 'Markets closed. You can still build Kestrel’s escort for your fleet.'
    : `Build a ship for your fleet, buy one ready to fly, or sell one to stock ${guild}’s Fleet Depot.`;
  if (mode === 'Buy') {
    heading = 'Buy for your fleet';
    line = (row ?? first)?.sell ? `Buy a finished ship from ${guild}’s Fleet Depot with guild tokens. It arrives online in an empty fleet slot.`
      : 'No ships for sale' + (row ? ' of this type.' : ' here.') + ' You can still build one yourself.';
  } else if (mode === 'Sell') {
    heading = 'Supply ' + guild;
    line = (row ?? first)?.take ? `Sell an undamaged, online ship to ${guild}’s Fleet Depot for guild tokens. Use a ship you own or build one.`
      : 'No open bids' + (row ? ' for this ship.' : ' here.') + ' Build for your fleet now and check back before selling.';
  } else if (mode === 'Import') {
    heading = 'Import depot stock';
    line = 'Move ships to another Fleet Depot. The receiving depot pays the seller in the seller’s guild tokens.';
  } else if (mode === 'Build' && trade) {
    heading = 'Build for your fleet';
    line = `Keep the ship for patrol or sell it to ${guild}’s Fleet Depot if a bid is open when it’s ready.`;
  } else if (stage.stage === 'complete') line = `Kestrel’s log · Shipment confirmed at ${stage.depotId} · block ${stage.height}`;
  else if (row) {
    const building = player && [...player.structs.values()].some(s => s.typeId === row.typeId && s.locationId === player.fleetId && !s.built && !s.destroyed);
    line = stage.stage === 'ship' ? (row.take ? 'Sea trials passed. Review the bid before handover.' : 'Sea trials passed. Patrol while you wait for a buyer.')
      : stage.stage === 'online' ? 'Assembly complete. Bring your escort online.'
      : building ? 'Assembly underway. Keep the game open while the crew works.'
      : row.take ? 'Kestrel found a buyer. Build a hull and check the bid again.'
      : row.sell ? 'No bids here. Buy an escort or choose another yard.'
      : closed ? 'Markets closed. Build and power up an escort for patrol.'
      : 'No trade here. Build for your fleet or choose another yard.';
  }
  const step = stage.stage === 'complete' ? 4 : !row ? 1 : stage.stage === 'ship' ? 3 : 2;
  const listening = ctx.drafts.get('fd:radio') === '1';
  const radio = button('Dispatch', 'radio', () => {
    ctx.drafts.set('fd:radio', listening ? '0' : '1');
    change();
  });
  radio.setAttribute('aria-expanded', String(listening));
  radio.prepend(glyph('news'));
  const title = h('div', { class: 'fd-head' },
    h('div', { class: 'fd-title' }, h('h2', null, heading),
      h('span', { class: 'fd-step', 'aria-label': 'First Shipment · Stage ' + step + ' of 4' },
        ...[1, 2, 3, 4].map(i => h('i', { class: i <= step ? 'lit' : '' })))),
    say(line), h('div', { class: 'fd-tools' }, pick, radio));
  const board = h('div', { class: 'fd' }, ctx.bridge ?
    h('div',{class:'fd-head'},h('span',{class:'hl-tag'},home===d?'Guild shipyard':'Visiting yard'),pick) : title,
    listening ? dispatch(stage) : null);
  if (ctx.bridge && !d.closing && d.draw>d.supply) {
    board.append(h('p',{class:'c-warn'},tradePower(d.draw-d.supply)+' short · Trade halted. Stored ships risk sabotage.'));
    if (me && d.substationId && d.substationId===me.player.substationId)
      board.append(button('Check station supply','supply',()=>ctx.navigate('/economy/market')));
  }
  viewingHull=!!row;
  show(board);
  if (row) {
    const back = () => {
      if (trade) ctx.navigate(catalogue(d.id) + '-' + ambitOf(row.typeId));
      else { ctx.drafts.set(scope, ''); change(); }
    };
    const switchMode = (name: Mode) => {
      if (trade) ctx.navigate(catalogue(d.id) + '-' + row.typeId + (name === intent ? '' : '-' + name.toLowerCase()));
      else { ctx.drafts.set(key + 'mode', name); ctx.repaint(); }
    };
    board.append(detail(ctx, cache, d, row, player, { key, mode, switchMode, back: exact ? browse : back, exact: !!exact }));
    return;
  }
  if (watch && me) board.append(bidUpdate(ctx, cache, actor(me), watch));
  const best = first ?? d.rows[0];
  const category = (trade ? trade.tab : ctx.drafts.get(scope + ':group')) ??
    (watch ? ambitOf(watch.typeId) : best ? ambitOf(best.typeId) : 'space');
  const choose = (r: Listing) => {
    if (trade) return ctx.navigate(catalogue(d.id) + '-' + r.typeId);
    ctx.drafts.set(scope, String(r.typeId));
    if (pid && !ctx.bridge) trackShipment(pid, d.id, r.typeId);
    change();
  };
  const tabs = h('div', { class: 'fd-groups' }, ...AMBITS.map(a => {
    const enabled = d.rows.some(r => ambitOf(r.typeId) === a && offered(r));
    return h('button', { class: 'fd-group', 'aria-pressed': String(a === category), 'data-k': 'depot:group:' + a,
      onclick: () => {
        if (trade) ctx.navigate(catalogue(d.id) + '-' + a);
        else { ctx.drafts.set(scope + ':group', a); change(); }
      } }, glyph(a), AMBIT_NAME[a], enabled ? h('i', { title: 'Open listing' }) : null);
  }));
  const stars = testStars();
  const cards = d.rows.filter(r => ambitOf(r.typeId) === category).sort((a, b) => a.typeId - b.typeId).map(r => {
    const t = typeOf(r.typeId);
    if (ctx.bridge) {
      const mine=player && [...player.structs.values()].filter(s=>s.locationId===player.fleetId && !s.destroyed && s.typeId===t.id).length;
      return h('button',{class:'fd-card','data-k':'depot:ship:'+t.id,onclick:()=>choose(r)},
        portrait(t.id),h('strong',null,t.defaultCosmeticName),h('span',null,t.type+' · '+powerText(BigInt(t.passiveDraw))),
        h('small',null,[mine?mine+' in fleet':'',openBid(d,r)?r.take+' wanted':'',r.sell?r.sell+' for sale':''].filter(Boolean).join(' · ')||'Build for patrol'),
        openBid(d,r) && h('small',{class:'fd-bid'},'Bid · '+tokens(r.bid)));
    }
    const stock = intent === 'Buy' ? r.sell ? r.sell + ' available' : 'None for sale'
      : intent === 'Sell' ? r.take ? r.take + ' wanted' : 'No open bid' : String(r.stock);
    return h('button', { class: 'fd-card', 'data-k': 'depot:ship:' + r.typeId, onclick: () => choose(r) },
      h('span', { class: 'fd-serial' }, String(r.typeId).padStart(2, '0'),
        stars.has(r.typeId) ? h('b', { class: 'fd-star', title: 'Flight test passed' }, '★') : null,
        h('span', null, glyph('ship'), stock)),
      portrait(r.typeId), h('strong', null, t.type),
      offered(r) ? h('span', { class: 'fd-prices' },
        intent === 'Sell' ? h('span', null, 'Per ship') : h('span', { title: 'Buy for your fleet' }, 'Buy ', h('b', null, r.sell ? String(r.ask) : '—')),
        intent === 'Buy' ? h('span', null, 'Per ship') : h('span', { title: 'Sell to this depot' }, 'Sell ', h('b', null, r.take ? String(r.bid) : '—')))
        : h('span', { class: 'fd-prices fd-build', title: 'Choose this design for your fleet' },
          h('span', null, glyph('build'), 'Build'), h('span', null, glyph('power'), h('b', null, powerText(BigInt(t.buildDraw))))));
  });
  board.append(tabs, h('div', { class: 'fd-cards' }, ...cards));
  if (!ctx.bridge) board.append(
    h('div', { class: 'fd-foot' }, h('span', null, d.denom, ' · #', String(d.height)),
      h('span', { class: 'fd-star', title: 'Win a test flight for each hull. Saved on this device.' }, '★ ', stars.size + '/12'),
      h('span', { class: d.powered ? '' : 'c-warn' }, glyph('power'), d.powered ? `${tradePower(d.draw)} / ${tradePower(d.supply)}` : 'Offline')));
  if (!cards.length) board.append(say('No listings in this battleground.'));
}

const yardName = (y:Depot)=>displayName(store.guildName(y.guildId),y.guildId===empire.commander?.guildId ? 'Home shipyard' : 'Visiting shipyard');

// This visit belongs to the formation underneath the drawer. Never substitute
// another yard, design or mode if an exact offer disappears during a refresh.
function escorts(ctx:EcoCtx,bridge:NonNullable<EcoCtx['bridge']>) {
  const ward=bridge.escort?.(), drafts=ctx.drafts;
  if (ward) drafts.set('ward',ward.name);
  const board=h('div',{class:'fd'},button('Reassess '+(drafts.get('ward') || 'formation'),'reassess',bridge.close));
  ctx.host.replaceChildren(board);
  if (!ward || !ctx.current?.()) {
    drafts.delete('escort');
    return board.append(say('Formation changed. Check the guard again.'));
  }
  if (loading || !cache) return board.append(say(loading?'Checking the shipyards…':'Shipyards unavailable. Refresh to retry.'));
  const selected=drafts.get('escort'), back=()=>{drafts.delete('escort');ctx.repaint();};
  const layer=AMBIT_NAME[ward.layer];
  let found=false;
  board.append(h('b',{class:'hl-tag'},layer+' escorts for '+ward.name));
  const sale=ward.sale;
  if (sale) board.append(say(sale.retired+' sold for '+tokens(sale.paid)+'.'));
  const cards=h('div',{class:'fd-cards'});
  const yards=sale ? [...cache].sort((a,b)=>Number(b.denom===sale.denom)-Number(a.denom===sale.denom)) : cache;
  for (const d of yards) for (const row of d.rows) {
    const t=typeOf(row.typeId), key='escort:'+d.id+':'+t.id;
    if (!d.powered || !row.sell || !t.canDefend || ambitOf(t.id)!==ward.layer || !ward.types.includes(t.id)) continue;
    if (ward.pick===t.id) found=true;
    // Other guilds pay in their own currency. Only compare like for like.
    const gap=sale && sale.denom===d.denom ? row.ask-sale.paid : undefined;
    const delta=gap==null ? '' : gap===0n ? 'Matches sale price' :
      tokens(gap>0n?gap:-gap)+(gap>0n?' above':' below')+' sale price';
    if (selected) {
      if (selected!==key) continue;
      const current=()=>!!ctx.current?.() && drafts.get('escort')===key && !!bridge.escort?.()?.types.includes(t.id);
      return board.append(say(yardName(d)+(delta?' · '+delta:'')),detail({...ctx,current},cache,d,row,empire.commander || undefined,
        {key,mode:'Buy',back,exact:false,switchMode:()=>{}}));
    }
    cards.append(h('button',{class:'fd-card','data-k':'depot:'+key,onclick:()=>{
      if (ctx.current?.()) drafts.set('escort',key);
      ctx.repaint();
    }},portrait(t.id),h('strong',null,t.defaultCosmeticName),ward.pick===t.id && h('small',{class:'hl-tag'},'Crew pick'),
    h('span',null,yardName(d)+' · '+tokens(row.ask)),
    gap!=null && h('small',{class:gap>0n?'fd-bid warn':'fd-bid'},delta),
    h('small',null,powerText(BigInt(t.buildDraw))+' to build · '+powerText(BigInt(t.passiveDraw))+' online')));
  }
  if (ward.pick && !found) board.append(say('Crew pick · '+typeOf(ward.pick).defaultCosmeticName+' unavailable.'));
  if (selected) board.append(say('Offer unavailable.'),button('Compare escorts','back',back));
  else board.append(cards.childElementCount?cards:say('No '+layer+' escorts in stock. Check your build options at home.'));
}

function buyers(ctx:EcoCtx, all:Depot[], depot:string, type:number) {
  const bids=otherBids(all,depot,type);
  if (!bids.length) return null;
  const key='buyers:'+depot+':'+type, open=ctx.drafts.get(key)==='1';
  return h('div',{class:'fd-buyers'},h('b',{class:'hl-tag'},'Other buyers · Each pays its own tokens'),
    ...bids.slice(0,open?undefined:2).map(({yard,row})=>
      button(yardName(yard)+' · '+tokens(row.bid)+' · '+row.take+' wanted','bid:'+yard.id,
        ()=>ctx.navigate(listing(yard.id,type)))),
    bids.length>2 && button(open?'Show fewer':'See all '+bids.length+' bids','buyers',()=>{
      ctx.drafts.set(key,open?'0':'1');ctx.repaint();
    }));
}
function bidUpdate(ctx:EcoCtx, all:Depot[], key:string, watch:YardPlan) {
  const {yard,row,status}=checkBid(watch,all);
  const design=typeOf(watch.typeId).defaultCosmeticName;
  const old=tokens(watch.bid);
  const line=status==='unknown'?'Buyer unconfirmed. Last bid · '+old:
    status==='closed'?'Bid closed. Was '+old:
    status==='same'?'Still offering '+old:
    (status==='lower'?'Bid fell':'Bid rose')+' from '+old+' to '+tokens(row!.bid);
  return h('section',{class:'fd-watch',role:'status'},
    h('b',{class:'hl-tag'},design+' · '+(yard?yardName(yard):'Planned sale')),
    h('span',{class:status==='closed'||status==='lower'?'warn':''},line),
    h('div',{class:'trade-tabs'},
      yard && row && button(status==='closed'?'View ship':'Check bid','resume',()=>ctx.navigate(listing(yard.id,watch.typeId)),'solid'),
      button('Forget bid','forget',()=>{plans.delete(key);ctx.repaint();})),
    (!yard || !row) && buyers(ctx,all,watch.depot,watch.typeId));
}
interface Ticket { key: string; mode?: string; switchMode: (mode: Mode) => void; back: () => void; exact: boolean }
function detail(ctx: EcoCtx, all: Depot[], d: Depot, row: Listing, p: PlayerState | undefined, ticket: Ticket) {
  const { key, exact } = ticket;
  const t = typeOf(row.typeId), ambit = ambitOf(t.id), me = ctx.me;
  const hulls = p ? [...p.structs.values()].filter(s => s.typeId === t.id && s.locationId === p.fleetId && !s.destroyed) : [];
  const bid = ctx.bridge ? openBid(d,row) : !!row.take;
  const mode = ticket.mode || (hulls.some(s => s.online) && bid ? 'Sell' : 'Build');
  const visit=ctx.bridge?.handover;
  const stop=()=>{
    if (!visit) return;
    visit.draft?.control.abort();
    visit.draft=undefined;
    visit.selected=undefined;
  };
  const back=()=>{stop();ticket.back();};
  const switchMode=(name:Mode)=>{if (name!==mode) stop();ticket.switchMode(name);};
  const building = mode === 'Build' && hulls.find(s => !s.built);
  const offline = mode === 'Build' && !building && hulls.find(s => !s.online);
  const actions = h('div', { class: 'fd-actions' });
  const escort=ctx.bridge && ctx.arg==='escort';
  const tabs = escort ? null : h('div', { class: 'fd-modes' }, ...modes.map(name =>
    h('button', { 'data-k': 'depot:mode:' + name, 'aria-pressed': String(name === mode),
      onclick: () => switchMode(name) }, name)));
  const manifest = h('div', { class: 'fd-detail' },
    h('div', { class: 'fd-plan' },
      h('div', { class: 'fd-lab' }, button(exact ? '‹ Depot' : '‹ Hulls', 'back', back),
        !ctx.bridge && button((testStars().has(t.id) ? '★ ' : '') + 'Test flight', 'trial',
          () => ctx.navigate('/sim/' + encodeBattle(trialFor(t.id))), 'secondary')),
      portrait(t.id), h('h3', null, ctx.bridge ? t.defaultCosmeticName : t.type),
      h('div', { class: 'fd-facts' }, h('span', null, glyph(ambit), AMBIT_NAME[ambit]),
        h('span', null, glyph('power'), powerText(BigInt(t.passiveDraw))),
        h('span', null, glyph('health'), t.maxHealth + ' HP')),
      ctx.bridge && say(roleOf(t))),
    h('div', { class: 'fd-ticket' }, tabs, actions));
  const price=(n:bigint)=>ctx.bridge?tokens(n):n+' '+d.denom;
  const offer = mode === 'Sell'
    ? bid ? `Depot pays ${price(row.bid)} per ship` : 'No open bid'
    : offline ? `Activate · ${t.activateCharge} charge · ${powerText(BigInt(t.passiveDraw))}`
    : mode === 'Build' ? `Build · ${t.buildCharge} charge · ${powerText(BigInt(t.buildDraw))}`
    : row.sell ? `Price · ${price(row.ask)} · ${row.sell} available` : 'No stock for sale';
  actions.append(h('strong', { class: 'fd-offer' }, offer));
  const refused=key+mode+':refused';
  if (ctx.drafts.has(refused)) actions.append(h('p',{class:'warn',role:'status'},'The quote changed. No order sent. Review the new terms.'));
  if (ctx.bridge && (mode==='Build' || mode==='Sell')) {
    const other=buyers(ctx,all,d.id,row.typeId);
    if (other) manifest.append(other);
  }
  if (mode === 'Sell' && !ctx.bridge || mode === 'Buy' && !row.sell && !escort) {
    actions.append(button('Build this design', 'build-design', () => switchMode('Build'), 'secondary'));
  }
  if (!me) {
    const awaiting = wallet.accounts.some(a => a.playerId);
    actions.append(say(awaiting ? 'Waiting for your commander.' : 'Enlist a commander to place an order.'));
    if (!awaiting) actions.append(button('Enlist', 'enlist', () => ctx.navigate('/lobby'), 'solid'));
    return manifest;
  }
  const pid = me.playerId;
  const msg = h('div', { class: 'fd-problem', role: 'status' });
  const blocked = (why: string, label = 'Base', route = '/command/' + pid) => {
    actions.append(say(why));
    if (!escort) actions.append(button(label, 'blocked', () => ctx.navigate(route)));
    return manifest;
  };
  if (!wallet.unlocked) {
    actions.append(button('Unlock vault', 'unlock', () => openVault(), 'solid'));
    return manifest;
  }
  if (!empire.commands(pid)) return blocked('Choose a commander you control.');
  const patrol=hulls.find(s=>s.built && s.online);
  if (!escort && !bid && patrol) {
    actions.append(button(ctx.bridge?'Keep on patrol':'Take on patrol', 'patrol',
      () => ctx.navigate(ctx.bridge?'/live/'+pid+'/'+patrol.id:'/command/raid')));
  }
  // A normal colony refresh during confirmation still needs to render
  // the selected guard. A changed formation invalidates the draft below.
  if (pending(pid) || busy.has(pid) && !(mode==='Sell' && visit?.draft?.ready))
    return blocked('Fleet order in progress.', 'Orders', '/ops/queue');
  const confirmActor = () => {
    const a = wallet.account(me.account);
    if (ctx.current?.()===false || !wallet.unlocked || !a || a.playerId !== pid || a.address !== me.address || !empire.commands(pid) || pending(pid))
      throw new Error('Commander or queue changed. Review the order again.');
  };
  const submit = (label: string, fn: () => Promise<void>, danger = false) => {
    const btn = button(label, 'review', async () => {
      if (busy.has(pid)) return;
      busy.add(pid);
      btn.disabled = true;
      msg.textContent = 'Checking order…';
      try {
        confirmActor();
        await fn();
        msg.textContent = '';
      } catch (e) {
        if (msg.isConnected) msg.textContent = tradeError(ctx,e);
        else toast(tradeError(ctx,e), 'warn');
      } finally {
        busy.delete(pid);
        btn.disabled = pending(pid);
        if (!ctx.host.isConnected || btn.disabled) ctx.repaint();
      }
    }, danger ? 'danger' : 'solid');
    btn.disabled=busy.has(pid);
    actions.append(msg, btn);
  };
  const callSign = (s:OwnedStruct) => ctx.bridge && p ? hullName(p,s) : t.defaultCosmeticName;
  const name = (id:string) => {
    const ship=p?.structs.get(id);
    return p && ship ? hullName(p,ship) : ctx.bridge ? 'another ship' : id;
  };
  const postFor = (hull: OwnedStruct) => hull.protectedStructIndex && p ?
    formation(p.structs.get('5-'+hull.protectedStructIndex),p.fleetId,p.structs) : undefined;
  const loss = (hull: OwnedStruct, post:ReturnType<typeof postFor>) => {
    const ward = hull.protectedStructIndex ? '5-' + hull.protectedStructIndex : '';
    const other=post?.blocks.find(id=>id!==hull.id);
    return (ward ? name(ward) + ' loses this guard. ' : 'No guard duty. ') +
      (post?.guards.length===1 ? 'No other guards are assigned. ' :
        lastInterceptor(post,hull.id) ? 'This is its last interceptor. ' :
        other ? name(other)+' can still intercept. ' : '') +
      (hull.defenders.length ? 'Released guards · ' + hull.defenders.map(name).join(', ') + '. ' : '') +
      'Frees ' + powerText(BigInt(t.passiveDraw)) + (ctx.bridge ? ' and a ' : ' and ') + AMBIT_NAME[ambit] + (ctx.bridge ? ' berth.' : ' slot ' + (hull.slot + 1) + '.');
  };
  const review = async (order: Order, active?:()=>boolean) => {
    if (active && !active()) {ctx.repaint();return;}
    ctx.drafts.delete(refused);
    const changed=(e:unknown)=>{
      if (!ctx.bridge || !ctx.current?.() || !(e instanceof QuoteChanged)) return false;
      ctx.drafts.set(refused,'1');
      invalidate();
      ctx.repaint();
      return true;
    };
    const hull = order.kind === 'sell' ? hulls.find(s => s.id === order.structId) : undefined;
    const post = hull && postFor(hull);
    const quote = async () => {
      const q = await reviewOrder(me, d, row, order);
      if (order.kind === 'sell') {
        if (!hull) throw Error('Choose a ship again.');
        await verifySaleFormation(pid,hull,post);
      }
      return q;
    };
    let offer;
    try { offer = await quote(); }
    catch (e) { if (changed(e)) return; throw e; }
    const { msg: tx, total, power, height } = offer;
    confirmActor();
    const at = Date.now();
    const reviewed = order.kind === 'sell' && hull ? saleReview(me, d, order, hull, offer, at,post) : undefined;
    if (reviewed && hull && ctx.bridge) reviewed.callsign=callSign(hull);
    if (active ? !active() : !ctx.host.isConnected) throw new Error('Listing refreshed. Please review the current price.');
    const sell = order.kind === 'sell', importing = order.kind === 'import';
    const label = ctx.bridge ? (sell?'Sell ':importing?'Import ':'Buy ')+(reviewed?.callsign || t.defaultCosmeticName) : sell ? 'Sell ' + order.structId : importing ? 'Import ' + order.quantity + ' × ' + t.type : 'Buy ' + t.type;
    const cost = ctx.bridge?price(total)+' ('+yardName(d)+')':price(total);
    const subject=ctx.bridge ? hull ? callSign(hull) : t.defaultCosmeticName : t.type;
    const from=ctx.bridge ? yardName(d) : d.id;
    const text = sell
      ? `Permanently retire ${subject}${ctx.bridge?'':' '+order.structId}. ${loss(hull!,post)} ${from} pays your vault at least ${cost}.`
      : importing ? `Move ${order.quantity} × ${subject} from ${from} to ${ctx.bridge?yardName(order.receiver):order.receiver.id}. The receiving depot’s vault pays at most ${cost} total.`
      : `Buy one online ${subject} from ${from} into ${ctx.bridge?'an open '+ambit+' berth':ambit+' slot '+(order.slot+1)}. Your vault pays at most ${cost}.`;
    // act checks current() again after approval and after the final
    // asynchronous quote, immediately before queueing the sale.
    await act(active ? {...ctx,current:active} : ctx, { title: label, identities:[d.id,d.denom,sell ? order.structId : importing ? order.receiver.id : ambit+' '+(order.slot+1)].join(' · '), text: text + ` ${powerText(power)} required. Stock is not reserved.`,
      ok: sell ? 'Retire and sell' : importing ? 'Approve import' : 'Approve purchase', tone: sell ? 'enemy' : 'player',
      ticket:order.kind==='buy'?ctx.bridge?.escort?.()?.ticket:undefined,
      label, msgs: [tx], beforeQueue: async () => {
        confirmActor();
        if (Date.now() - at > QUOTE_MS) throw new Error('Request a fresh quote before ordering.');
        let fresh;
        try {
          fresh = await quote();
          if (fresh.height < height || fresh.power !== power || fresh.total !== total)
            throw new QuoteChanged('Listing changed. Request a fresh quote.');
        } catch (e) {
          // The pilot has already reviewed a price. Do not leave a refused
          // offer on screen until the next scheduled market refresh.
          if (changed(e)) return false;
          throw e;
        }
        confirmActor();
        if (Date.now() - at > QUOTE_MS) throw new Error('Request a fresh quote before ordering.');
        if (reviewed) return { ...reviewed, height: String(fresh.height) };
      } });
  };
  // Freight moves between depot vaults. No deployed fleet is needed.
  if (mode === 'Import') {
    if (!row.sell) { actions.append(say('Choose a source depot with stock for sale.')); return manifest; }
    const destinations = all.filter(dest => dest.id !== d.id && dest.powered && dest.rows.some(r => r.typeId === row.typeId && r.maximum > r.stock));
    if (!destinations.length) { actions.append(say('No other powered depot has room.')); return manifest; }
    const dest = select(ctx, key + 'dest', destinations.map(y => [y.id, ctx.bridge ? yardName(y) : store.guildName(y.guildId) + ' · ' + y.id]), { label: 'Receiving depot' });
    const qty = field(ctx, key + 'count', { label: 'Quantity', value: '1', mode: 'numeric' });
    actions.append(dest.el, qty.el, say('The receiving depot pays. You need its Transfer permission.'));
    submit('Quote import', () => review({ kind: 'import', receiver: destinations.find(y => y.id === dest.sel.value)!, quantity: qty.input.value }));
    return manifest;
  }
  if (!p || !p.fleet || p.playerId !== pid || p.fleet.id !== p.fleetId || p.fleet.owner !== pid) return blocked('Waiting for a fleet you command.');
  const commandOrder = async (activate: OwnedStruct | undefined, slot: number) => {
    await checkKey(me, 1);
    confirmActor();
    // The permission read can outlive this design, fleet or selected slot.
    if (document.hidden || !manifest.isConnected || empire.players.get(pid) !== p ||
        p.fleet?.id !== p.fleetId || p.fleet.owner !== pid || (activate
          ? p.structs.get(activate.id) !== activate || p.fleet[ambit]?.[slot] !== activate.id || powerReason(p, activate)
          : !slots(p, ambit).includes(slot) || buildBlock(p, t))) throw new Error('Fleet changed. Check the slot and try again.');
    const actor = { ...p, account: me.account, address: me.address };
    const job = activate ? command.activate(actor, activate) : command.build(actor, t, ambit, slot);
    trackShipment(pid, d.id, t.id);
    toast(ctx.bridge && activate ? 'Powering up '+callSign(activate) : job.label, 'player');
    audio.play('confirm');
  };
  if (mode === 'Build') {
    if (building) return blocked(`${t.type} under construction.`, 'Check progress', '/ops/proofs');
    if (offline) {
      const reason = powerReason(p, offline);
      if (reason) return blocked(reason);
      actions.append(say(`${AMBIT_NAME[ambit]}${ctx.bridge?'':' · Slot '+(offline.slot+1)} · Ready to power up.`));
      submit('Activate ' + (ctx.bridge ? callSign(offline) : t.type), () => commandOrder(offline, offline.slot));
      return manifest;
    }
    const why = buildBlock(p, t);
    if (why) return blocked(why);
    if (t.buildLimit && hulls.length >= t.buildLimit) return blocked('You have reached this type’s build limit.');
  } else {
    if (mode === 'Sell' && bid && !ctx.bridge) {
      actions.append(say(`Depot · ${row.stock}/${row.maximum} stored · needs ${tradePower(4n * BigInt(t.passiveDraw))} of ${tradePower(d.supply - d.draw)} spare.`));
    }
    if (!d.powered || !(mode === 'Sell' ? bid : row.sell)) {
      actions.append(say(!d.powered ? 'This depot is offline. Your fleet builds independently.' : 'Check another ship or depot for offers.'));
      return manifest;
    }
    if (p.fleet.locationId !== p.planetId || p.fleet.status === 'away') return blocked('Return your fleet home first.');
    if (p.gridPending) return blocked('Checking station power.');
    if (!p.online) return blocked('Restore power first.');
    const planet=p.planet?.Planet;
    if (!planet || !['active','0'].includes(planet.status)) return blocked('Trade needs an active home planet.');
    if (planet.locationListStart || planet.locationListLast || Number(planet.locationListCount))
      return blocked(mode==='Sell'?'Clear orbit before handover.':'Clear orbit before delivery.');
  }
  if (mode === 'Build' || mode === 'Buy') {
    // The comparison already resolved a particular opening on the field.
    // Both the depot and the formation must still agree on that berth.
    if (mode==='Buy' && ctx.bridge) {
      const flag=p.structs.get(p.fleet.commandStruct);
      if (!flag?.built || flag.destroyed || !flag.online) return blocked('Your flagship must be online for delivery.');
      actions.append(say('Arrives online. Assign a guard after delivery.'));
    }
    const reserved=ctx.bridge?.escort?.()?.slot;
    const free = slots(p, ambit).filter(i=>!escort || i===reserved);
    if (!free.length) return blocked('No open ' + AMBIT_NAME[ambit] + ' berth in your fleet.');
    const slot = select(ctx, key + 'slot', free.map(i => [String(i), AMBIT_NAME[ambit] + ' · ' + (i + 1)]), { label: 'Fleet slot' });
    if (mode==='Build' && ctx.bridge) {
      actions.append(say(bid ? 'Current bid · '+price(row.bid)+'. Bids can close while you build. Return with an undamaged ship to sell.' : 'No buyer here. You can still build for patrol.'),
        button('Choose '+AMBIT_NAME[ambit]+' berth','place',()=>{
          if (ctx.current?.()===false) return;
          if (bid) plans.set(actor(me),yardPlan(d,row));
          ctx.bridge!.build(t.id);
        },'solid'));
      return manifest;
    }
    if (!ctx.bridge) actions.append(slot.el);
    if (mode === 'Build') {
      actions.append(say('Build in your fleet. No guild tokens spent.' + (row.take ?
        ` Current bid · ${row.bid} ${d.denom}. Recheck after construction.` : ' No open bid. Keep the ship on patrol.')));
      submit('Build ' + t.type, async () => {
        slot.sel.disabled = true;
        try { await commandOrder(undefined, Number(slot.sel.value)); }
        finally { slot.sel.disabled = pending(pid); }
      });
    } else {
      const balance = spendable(me, d.denom).vault;
      if (!me.funds) return blocked('Vault unreadable. Refresh to retry.', 'Vault', '/economy/transfers');
      if (balance < row.ask) return blocked(`Your vault needs ${price(row.ask-balance)} more.`, 'Banks', '/economy/banks/' + d.guildId);
      actions.append(say('Vault · '+price(balance)));
      submit('Quote purchase', () => review({ kind: 'buy', slot: Number(slot.sel.value) }));
    }
  } else {
    const eligible = hulls.filter(s => s.online && s.built && s.health === t.maxHealth && p.fleet?.[ambit]?.[s.slot] === s.id);
    if (!eligible.length) { actions.append(say('You need an undamaged ship of this type online at home. Building a ship does not reserve a bid.')); return manifest; }
    const pick = select(ctx, key + 'hull', eligible.map(s => [s.id, ctx.bridge
      ? callSign(s) + ' · ' + (s.protectedStructIndex ? 'Guarding '+name('5-'+s.protectedStructIndex) : 'No guard duty')
      : s.id + ' · ' + AMBIT_NAME[ambit] + ' ' + (s.slot + 1)]), { label: 'Retire hull' });
    pick.sel.onchange = () => { stop(); pick.sel.blur(); ctx.repaint(); };
    const ship = pick.sel.value, prefix = key + ship;
    const ref = field(ctx, prefix + ':block', { label: 'Reference block', mode: 'numeric' });
    const proof = field(ctx, prefix + ':proof', { label: 'Sale proof', mode: 'text' });
    const nonce = field(ctx, prefix + ':nonce', { label: 'Nonce', mode: 'numeric' });
    // A damaged twin still has a callsign. Show which ship can leave
    // even when only one of the pair qualifies for a sale.
    if (!ctx.bridge || hulls.length>1) actions.append(pick.el);
    const hull=eligible.find(s=>s.id===ship)!, post=postFor(hull);
    if (hull.protectedStructIndex && !post?.guards.includes(hull.id))
      return blocked('Check guard duty again before selling.', 'Check guard duty', '/live/'+pid+'/'+ship);
    const ward=ctx.bridge && post && p.structs.get('5-'+hull.protectedStructIndex);
    if (ward && post) {
      const risk=post.guards.length===1 || lastInterceptor(post,hull.id);
      actions.append(inspectCard('ward',risk?'Cover at risk':'Guard duty',risk,
        {type:ward.typeId,label:'Inspect '+name(ward.id),hint:loss(hull,post)},()=>ctx.navigate('/live/'+pid+'/'+ward.id)));
    } else actions.append(say(loss(hull,post)));
    actions.append(button('Keep on patrol', 'keep', () => ctx.navigate('/live/' + pid + '/' + ship)));
    if (ctx.bridge && visit) {
      const unlock=prefix+':prepare', open=ctx.drafts.get(unlock)==='1';
      const focus=JSON.stringify([pid,me.account,me.address,d.id,ship,hull.protectedStructIndex,hull.defenders,post]);
      const draft=visit.draft?.key===focus ? visit.draft : undefined;
      if (!open) {
        visit.selected=focus;
        const selected=()=>visit.selected===focus && !!ctx.current?.();
        if (draft && !draft.error && !(draft.ready && live.height>=draft.ready.expires)) {
          const ready=draft.ready;
          if (ready) {
            actions.append(say(callSign(hull)+' is ready for handover. Check the latest bid before selling.'));
            submit('Review sale',()=>review(ready.order,()=>selected() && visit.draft===draft &&
              !draft.control.signal.aborted && draft.ready===ready && live.height<ready.expires),true);
          } else actions.append(say('Preparing '+callSign(hull)+'… Keep the shipyard open. Your ship stays on duty.'));
          actions.append(button('Cancel handover','cancel-handover',()=>{if (visit.draft===draft) stop();ctx.repaint();}));
          return manifest;
        }
        if (!pow.settings.enabled) actions.append(say('Work is paused. Resume it in Orders to prepare this handover.'),
          button('Open orders','orders',ctx.bridge.orders,'solid'));
        else actions.append(say(draft?.error || (draft ? 'Handover expired. Prepare again.' :
          'A sale retires this ship permanently. You’ll review the bid first.')),
          button('Prepare handover','handover',async()=>{
            if (!ctx.host.isConnected || !selected() || visit.draft!==draft || !pow.settings.enabled) return;
            const control=new AbortController();
            const job:NonNullable<typeof visit.draft>={key:focus,control};
            visit.draft=job;
            ctx.repaint();
            const active=()=>!control.signal.aborted && visit.draft===job && selected();
            try {
              const {prepareSale}=await import('./handover');
              job.ready=await prepareSale(me,ship,t.id,control.signal,active);
            } catch (e) {
              job.error=e instanceof DepotBlocked ? tradeError(ctx,e) :
                txq.signerHere?'Handover paused. Check your connection and work settings, then try again.':
                'Prepare the handover in the window running your fleet.';
            }
            if (active()) ctx.repaint();
          },'solid'));
      }
      actions.append(button(open?'Back to shipyard':'Use existing sale documents','prepare',()=>{
        ctx.drafts.set(unlock,open?'0':'1');ctx.repaint();
      }));
      if (!open) return manifest;
    }
    actions.append(say('Sale removes the ship permanently. Prepare the sale in structsd.'),
      h('code', null, 'structsd tx structs fleet-depot-sell-compute --proof-only -- ' + ship), ref.el, proof.el, nonce.el);
    submit('Quote sale', () => review({ kind: 'sell', structId: ship, referenceHeight: ref.input.value.trim(), nonce: nonce.input.value.trim(), proof: proof.input.value.trim() }), true);
  }
  return manifest;
}

function pending(pid: string) {
  const p = empire.players.get(pid);
  const jobs = p ? ordersFor(p, txq.jobs) : txq.active.filter(j => j.playerId === pid);
  return jobs.some(j => j.msgs.some(m => /Msg(FleetDepot(Buy|Sell)|FleetMove|PlanetExplore|Struct(BuildInitiate|Activate|Move))$/.test(m.typeUrl)));
}

function slots(p: PlayerState, ambit: Ambit): number[] {
  const fleet = p.fleet;
  if (!fleet) return [];
  const taken = reservedSlots(p.playerId);
  const ids = fleet[ambit] || [];
  const count = Math.max(ids.length, Number((fleet as unknown as Record<string, string>)[ambit + 'Slots'] || 0));
  return [0, 1, 2, 3].filter(i => i < count && !ids[i] && !taken.has(`fleet:${ambit}:${i}`));
}
