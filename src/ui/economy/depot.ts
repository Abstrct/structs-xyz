/** First Shipment. The convoy story is local. The guild stock, orders, owned
 * ships, construction and proof status all come from the network. */
import '../../styles/depot.css';
import { h, toast, portrait as droid } from '../../core/dom';
import { audio } from '../../core/audio';
import { lcd } from '../../chain/lcd';
import { store } from '../../chain/store';
import { txq } from '../../wallet/queue';
import { wallet } from '../../wallet/wallet';
import { empire, type PlayerState, type OwnedStruct } from '../../game/empire';
import { act as command, buildBlock, reservedSlots } from '../../game/actions';
import { ordersFor, powerReason } from '../../game/landfall';
import { firstShipment, shipmentStage, trackShipment, type Shipment } from '../../game/depot';
import { returnToYard, yardTrip } from '../../game/watch/return';
import { testStars, trialFor } from '../../sim/trials';
import { encodeBattle } from '../../sim/fleets';
import { AMBITS, AMBIT_NAME, typeOf, type Ambit } from '../../data/catalogue';
import { structPortrait } from '../../gfx/hull/portrait';
import { icon } from '../icons';
import { openVault } from '../vault';
import { act, blank, field, powerText, select, spendable, type EcoCtx } from './kit';
import { ambitOf, checkKey, loadDepots, QUOTE_MS, reviewOrder, saleReview, verifySaleHull, type Depot, type Listing, type Order } from './depotData';

let cache: Depot[] | undefined, readAt = 0, error = '';
let loading: Promise<void> | undefined;
export function needsRefresh() { return !loading && Date.now() - readAt >= 20_000; }
export function invalidate() { readAt = 0; }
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
const readable = (e: unknown) => e instanceof Error ? e.message : 'Could not read the order.';
const busy = new Set<string>();
const modes = ['Build', 'Buy', 'Sell', 'Import'] as const;
type Mode = typeof modes[number];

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
  const show = (...content: HTMLElement[]) => {
    if (trip?.via === 'depot' && ctx.arg === (trip.depot ? trip.depot + '-' : '') + 'hull-' + trip.hull) {
      content.unshift(button('‹ Back to Watch', 'watch', () => returnToYard(trip.hull), 'secondary'));
    }
    ctx.host.replaceChildren(...content);
  };
  if (needsRefresh()) {
    loading = loadDepots().then(rows => { cache = rows; error = ''; }, e => {
      cache = undefined;
      error = readable(e);
    }).finally(() => { readAt = Date.now(); loading = undefined; });
  }
  if (loading) {
    if (!cache) show(blank('ship', 'Reading fleet depots…'));
    void loading.then(() => { if (ctx.host.isConnected) ctx.repaint(); });
    if (!cache) return;
  }
  if (!cache?.length) {
    show(blank('ship', error ? 'Depots unavailable' : 'No fleet depots', error || null,
      ['Retry', () => { invalidate(); ctx.repaint(); }]), say(error || 'This network has no depot listings yet.'),
      button('Build at shipyard', 'base', () => ctx.navigate('/command/depot')));
    return;
  }
  const me = ctx.me, pid = me?.playerId;
  const story = pid ? firstShipment(pid) : { stage: 'select' } as Shipment;
  const home = cache.find(d => d.guildId === me?.player.guildId);
  // Homeworld starts a fresh visit to one guild's offers. The URL carries
  // the chosen tab or ship, so older drafts can't skip the listings.
  const trade = /^(?<depot>12-[1-9]\d{0,19})-(?<side>buy|sell)(?:-(?:(?<tab>space|air|land|water)|(?<type>[2-9]|1[0-3])(?:-(?<mode>build|buy|sell|import))?))?$/.exec(ctx.arg || '')?.groups;
  const intent = trade && (trade.side === 'buy' ? 'Buy' : 'Sell');
  const plan = /^(?:(12-[1-9]\d{0,19})-)?hull-([2-9]|1[0-3])$/.exec(ctx.arg || '');
  const exact = plan?.[1], hull = plan?.[2];
  const wanted = trade ? trade.depot : hull ? exact : ctx.arg || story.depotId;
  const trading = (y: Depot) => y.rows.some(r => r.take || r.sell);
  const open = cache.find(trading);
  const d = cache.find(d => d.id === wanted) ?? (home && (trading(home) || !open) ? home : open ?? cache[0]);
  if (ctx.arg && (!hull || exact) && d.id !== wanted) {
    show(blank('ship', 'Depot unavailable', null, ['Browse depots', () => ctx.navigate('/economy/depot')]));
    return;
  }
  const pick = h('select', { class: 'input fd-yard', 'aria-label': 'Fleet Depot', 'data-k': 'depot:yard' },
    ...cache.map(y => h('option', { value: y.id, selected: y.id === d.id },
      `${store.guildName(y.guildId)} · ${y.id}${!y.powered ? ' · offline' : !y.rows.some(r => r.sell || r.take) ? ' · closed' : ''}`)));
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
    show(blank('ship', 'Listing unavailable', d.id + ' · ' + typeOf(Number(id)).type, ['View depot', browse]));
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
  const board = h('div', { class: 'fd' }, title, listening ? dispatch(stage) : null);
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
  const best = first ?? d.rows[0];
  const category = (trade ? trade.tab : ctx.drafts.get(scope + ':group')) ?? (best ? ambitOf(best.typeId) : 'space');
  const choose = (r: Listing) => {
    if (trade) return ctx.navigate(catalogue(d.id) + '-' + r.typeId);
    ctx.drafts.set(scope, String(r.typeId));
    if (pid) trackShipment(pid, d.id, r.typeId);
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
  board.append(tabs, h('div', { class: 'fd-cards' }, ...cards),
    h('div', { class: 'fd-foot' }, h('span', null, d.denom, ' · #', String(d.height)),
      h('span', { class: 'fd-star', title: 'Win a test flight for each hull. Saved on this device.' }, '★ ', stars.size + '/12'),
      h('span', { class: d.powered ? '' : 'c-warn' }, glyph('power'), d.powered ? `${powerText(d.draw)} / ${powerText(d.supply)}` : 'Offline')));
  if (!cards.length) board.append(say('No listings in this battleground.'));
}

interface Ticket { key: string; mode?: string; switchMode: (mode: Mode) => void; back: () => void; exact: boolean }
function detail(ctx: EcoCtx, all: Depot[], d: Depot, row: Listing, p: PlayerState | undefined, ticket: Ticket) {
  const { key, switchMode, back, exact } = ticket;
  const t = typeOf(row.typeId), ambit = ambitOf(t.id), me = ctx.me;
  const hulls = p ? [...p.structs.values()].filter(s => s.typeId === t.id && s.locationId === p.fleetId && !s.destroyed) : [];
  const mode = ticket.mode || (hulls.some(s => s.online) && row.take ? 'Sell' : 'Build');
  const building = mode === 'Build' && hulls.find(s => !s.built);
  const offline = mode === 'Build' && !building && hulls.find(s => !s.online);
  const actions = h('div', { class: 'fd-actions' });
  const tabs = h('div', { class: 'fd-modes' }, ...modes.map(name =>
    h('button', { 'data-k': 'depot:mode:' + name, 'aria-pressed': String(name === mode),
      onclick: () => switchMode(name) }, name)));
  const manifest = h('div', { class: 'fd-detail' },
    h('div', { class: 'fd-plan' },
      h('div', { class: 'fd-lab' }, button(exact ? '‹ Depot' : '‹ Hulls', 'back', back),
        button((testStars().has(t.id) ? '★ ' : '') + 'Test flight', 'trial',
          () => ctx.navigate('/sim/' + encodeBattle(trialFor(t.id))), 'secondary')),
      portrait(t.id), h('h3', null, t.type),
      h('div', { class: 'fd-facts' }, h('span', null, glyph(ambit), AMBIT_NAME[ambit]),
        h('span', null, glyph('power'), powerText(BigInt(t.passiveDraw))),
        h('span', null, glyph('health'), t.maxHealth + ' HP'))),
    h('div', { class: 'fd-ticket' }, tabs, actions));
  const offer = mode === 'Sell'
    ? row.take ? `Depot pays ${row.bid} ${d.denom} · buying ${row.take}` : 'No open bid'
    : offline ? `Activate · ${t.activateCharge} charge · ${powerText(BigInt(t.passiveDraw))}`
    : mode === 'Build' ? `Build · ${t.buildCharge} charge · ${powerText(BigInt(t.buildDraw))}`
    : row.sell ? `Price · ${row.ask} ${d.denom} · ${row.sell} available` : 'No stock for sale';
  actions.append(h('strong', { class: 'fd-offer' }, offer));
  if (mode === 'Sell' || (mode === 'Buy' && !row.sell)) {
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
    actions.append(say(why), button(label, 'blocked', () => ctx.navigate(route)));
    return manifest;
  };
  if (!wallet.unlocked) {
    actions.append(button('Unlock vault', 'unlock', () => openVault(), 'solid'));
    return manifest;
  }
  if (!empire.commands(pid)) return blocked('Choose a commander you control.');
  if (!row.take && hulls.some(s => s.built && s.online)) {
    actions.append(button('Take on patrol', 'patrol', () => ctx.navigate('/command/raid')));
  }
  if (busy.has(pid) || pending(pid)) return blocked('Fleet order in progress.', 'Orders', '/ops/queue');
  const confirmActor = () => {
    const a = wallet.account(me.account);
    if (!wallet.unlocked || !a || a.playerId !== pid || a.address !== me.address || !empire.commands(pid) || pending(pid))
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
        if (msg.isConnected) msg.textContent = readable(e);
        else toast(readable(e), 'warn');
      } finally {
        busy.delete(pid);
        btn.disabled = pending(pid);
        if (!ctx.host.isConnected || btn.disabled) ctx.repaint();
      }
    }, danger ? 'danger' : 'solid');
    actions.append(msg, btn);
  };
  const loss = (hull: OwnedStruct) => {
    const ward = hull.protectedStructIndex ? '5-' + hull.protectedStructIndex : '';
    const name = (id: string) => p?.structs.get(id)?.type?.defaultCosmeticName || id;
    return (ward ? name(ward) + ' loses this guard. ' : 'No guard duty. ') +
      (hull.defenders.length ? 'Released guards · ' + hull.defenders.map(name).join(', ') + '. ' : '') +
      'Frees ' + powerText(BigInt(t.passiveDraw)) + ' and ' + AMBIT_NAME[ambit] + ' slot ' + (hull.slot + 1) + '.';
  };
  const review = async (order: Order) => {
    const hull = order.kind === 'sell' ? hulls.find(s => s.id === order.structId) : undefined;
    const quote = async () => {
      const q = await reviewOrder(me, d, row, order);
      if (order.kind === 'sell') {
        if (!hull) throw Error('Choose a ship again.');
        verifySaleHull(pid, hull, await lcd.struct(hull.id));
      }
      return q;
    };
    const offer = await quote();
    const { msg: tx, total, power, height } = offer;
    confirmActor();
    const at = Date.now();
    const reviewed = order.kind === 'sell' && hull ? saleReview(me, d, order, hull, offer, at) : undefined;
    if (!ctx.host.isConnected) throw new Error('Listing refreshed. Please review the current price.');
    const sell = order.kind === 'sell', importing = order.kind === 'import';
    const label = sell ? 'Sell ' + order.structId : importing ? 'Import ' + order.quantity + ' × ' + t.type : 'Buy ' + t.type;
    const cost = total + ' ' + d.denom;
    const text = sell
      ? `Permanently retire ${t.type} ${order.structId}. ${loss(hull!)} Depot ${d.id} pays your vault at least ${cost}.`
      : importing ? `Move ${order.quantity} × ${t.type} from ${d.id} to ${order.receiver.id}. The receiving depot’s vault pays at most ${cost} total.`
      : `Buy one online ${t.type} from ${d.id} into ${ambit} slot ${order.slot + 1}. Your vault pays at most ${cost}.`;
    await act(ctx, { title: label, text: text + ` ${powerText(power)} required. Stock is not reserved.`,
      ok: sell ? 'Retire and sell' : importing ? 'Approve import' : 'Approve purchase', tone: sell ? 'enemy' : 'player',
      label, msgs: [tx], beforeQueue: async () => {
        confirmActor();
        if (Date.now() - at > QUOTE_MS) throw new Error('Request a fresh quote before ordering.');
        const fresh = await quote();
        if (fresh.height < height || fresh.power !== power || fresh.total !== total) throw Error('Listing changed. Request a fresh quote.');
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
    const dest = select(ctx, key + 'dest', destinations.map(y => [y.id, store.guildName(y.guildId) + ' · ' + y.id]), { label: 'Receiving depot' });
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
    toast(job.label, 'player');
    audio.play('confirm');
  };
  if (mode === 'Build') {
    if (building) return blocked(`${t.type} under construction.`, 'Check progress', '/ops/proofs');
    if (offline) {
      const reason = powerReason(p, offline);
      if (reason) return blocked(reason);
      actions.append(say(`${AMBIT_NAME[ambit]} · Slot ${offline.slot + 1} · Ready to power up.`));
      submit('Activate ' + t.type, () => commandOrder(offline, offline.slot));
      return manifest;
    }
    const why = buildBlock(p, t);
    if (why) return blocked(why);
    if (t.buildLimit && hulls.length >= t.buildLimit) return blocked('You have reached this type’s build limit.');
  } else {
    if (mode === 'Sell' && row.take) {
      actions.append(say(`Depot · ${row.stock}/${row.maximum} stored · needs ${powerText(4n * BigInt(t.passiveDraw))} of ${powerText(d.supply - d.draw)} spare.`));
    }
    if (!d.powered || !(mode === 'Sell' ? row.take : row.sell)) {
      actions.append(say(!d.powered ? 'This depot is offline. Your fleet builds independently.' : 'Check another ship or depot for offers.'));
      return manifest;
    }
    if (!p.online || p.fleet.locationId !== p.planetId || p.fleet.status === 'away') return blocked('Return your fleet home and restore power first.');
  }
  if (mode === 'Build' || mode === 'Buy') {
    const free = slots(p, ambit);
    if (!free.length) return blocked('No open ' + ambit + ' slots in your fleet.');
    const slot = select(ctx, key + 'slot', free.map(i => [String(i), AMBIT_NAME[ambit] + ' · ' + (i + 1)]), { label: 'Fleet slot' });
    actions.append(slot.el);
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
      if (balance < row.ask) return blocked(`Your vault needs ${row.ask - balance} more ${d.denom}.`, 'Banks', '/economy/banks/' + d.guildId);
      actions.append(say(`Vault · ${balance} ${d.denom}`));
      submit('Quote purchase', () => review({ kind: 'buy', slot: Number(slot.sel.value) }));
    }
  } else {
    const eligible = hulls.filter(s => s.online && s.built && s.health === t.maxHealth && p.fleet?.[ambit]?.[s.slot] === s.id);
    if (!eligible.length) { actions.append(say('You need an undamaged ship of this type online at home. Building a ship does not reserve a bid.')); return manifest; }
    const pick = select(ctx, key + 'hull', eligible.map(s => [s.id, s.id + ' · ' + ambit + ' ' + (s.slot + 1)]), { label: 'Retire hull' });
    pick.sel.onchange = () => { pick.sel.blur(); ctx.repaint(); };
    const ship = pick.sel.value, prefix = key + ship;
    const ref = field(ctx, prefix + ':block', { label: 'Reference block', mode: 'numeric' });
    const proof = field(ctx, prefix + ':proof', { label: 'Sale proof', mode: 'text' });
    const nonce = field(ctx, prefix + ':nonce', { label: 'Nonce', mode: 'numeric' });
    actions.append(pick.el, say(loss(eligible.find(s => s.id === ship)!)),
      button('Keep on patrol', 'keep', () => ctx.navigate('/live/' + pid + '/' + ship)),
      say('Sale removes the ship permanently. Prepare the sale in structsd.'),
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
