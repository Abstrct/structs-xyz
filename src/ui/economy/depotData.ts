/** Fleet Depot v0.24. Posted prices are indicative. A side is tradable only
 * when its fill permits it. Every order gets a new account-specific quote. */
import { toOwned, type OwnedStruct } from '../../game/empire';
import { LCD_URL, lcd, type StructFull } from '../../chain/lcd';
import { coinAmount } from '../../chain/vault';
import { validDepot, validId } from '../../game/depotId';
import { AMBITS, AMBIT_FLAG, typeOf } from '../../data/catalogue';
import type { Msg } from '../../wallet/encode';
import { formation } from './depotArrival';

interface RawListing { typeId: string; bid: string; ask: string; maximum: string; stock: string }
interface RawFill { typeId: string; bidQuantity: string; askQuantity: string }
export interface View {
  depot: { id: string; substationId: string; listings: RawListing[] };
  guildId: string; denom: string; vaultAddress: string; closing?: boolean;
  supply: string; draw: string; height: string; fills: RawFill[];
}
export interface Listing { typeId: number; ask: bigint; bid: bigint; maximum: bigint; stock: bigint; take: bigint; sell: bigint }
export interface Depot {
  id: string; guildId: string; denom: string; vault: string; rows: Listing[];
  substationId?: string; powered: boolean; closing: boolean; draw: bigint; supply: bigint; height: bigint;
}
export type Order =
  | { kind: 'buy'; slot: number }
  | { kind: 'import'; receiver: Depot; quantity: string }
  | { kind: 'sell'; structId: string; referenceHeight: string; nonce: string; proof: string };
export interface Quote {
  denom: string; total: string; unitPrice: string; requiredPower: string; drawAfter: string;
  supply: string; height: string; blockedReason?: string;
}
interface SaleWork { structId: string; typeId: string; playerId: string; referenceHeight: string; height: string; expiresAt: string; blockedReason?: string }
export interface Actor { playerId: string; address: string }
export const QUOTE_MS = 45_000;
export type Sale = Extract<Order, { kind: 'sell' }>;
type SaleHull = Pick<OwnedStruct, 'id' | 'typeId' | 'locationId' | 'ambit' | 'slot' | 'health' |
  'online' | 'built' | 'destroyed' | 'protectedStructIndex' | 'defenders'>;
export interface DepotReview {
  kind: 'sale'; player: string; address: string; depot: string; denom: string;
  at: number; height: string; total: string; power: string; order: Sale; hull: SaleHull;
  post?:ReturnType<typeof formation>; callsign?:string;
}
const UINT64_MAX = 18446744073709551615n;
const must = (ok: boolean, problem: string) => { if (!ok) throw new Error(problem); };
const uint = (v: string) => {
  must(typeof v === 'string' && /^(0|[1-9]\d{0,19})$/.test(v) && BigInt(v) <= UINT64_MAX, 'Expected a whole amount in base units.');
  return BigInt(v);
};

export { validDepot };

export function readView(v: View): Depot {
  const { id, substationId } = v.depot, { closing = false } = v;
  const draw = uint(v.draw), supply = uint(v.supply), height = uint(v.height);
  must(validDepot(id) && v.guildId === '0-' + id.slice(3) && v.denom === 'uguild.' + v.guildId
    && typeof v.vaultAddress === 'string' && /^structs1[a-z0-9]+$/.test(v.vaultAddress)
    && height > 0n && typeof closing === 'boolean' && (substationId === '' || validId(substationId, '4-')), 'Unverified depot, vault or currency.');
  const powered = !closing && !!substationId && supply > 0n && supply >= draw;
  const invalid = 'Invalid hull listing.';
  must(v.fills.length <= 12 && v.depot.listings.length <= 12, invalid);
  const fills = new Map(v.fills.map(f => [f.typeId, f]));
  must(fills.size === v.fills.length, invalid);
  const seen = new Set<number>();
  const rows = v.depot.listings.map(r => {
    const typeId = Number(uint(r.typeId)), f = fills.get(r.typeId);
    must(typeId >= 2 && typeId <= 13 && !seen.has(typeId) && (!powered || !!f), invalid);
    fills.delete(r.typeId);
    seen.add(typeId);
    const bid = uint(r.bid), ask = uint(r.ask), maximum = uint(r.maximum), stock = uint(r.stock);
    const take = f ? uint(f.bidQuantity) : 0n, sell = f ? uint(f.askQuantity) : 0n;
    // Lowering intake leaves stock intact. A full depot can still sell.
    must(!powered || ((!sell || (ask > 0n && sell <= stock && ask * sell <= UINT64_MAX))
      && (!take || (bid > 0n && stock + take <= maximum && bid * take <= UINT64_MAX))), 'Inconsistent depot inventory.');
    return { typeId, bid, ask, maximum, stock, take: powered ? take : 0n, sell: powered ? sell : 0n };
  });
  must(!fills.size, invalid);
  return { id, guildId: v.guildId, denom: v.denom, vault: v.vaultAddress, substationId, powered, closing, draw, supply, height, rows };
}

export const ambitOf = (typeId: number) => AMBITS.find(a => !!(typeOf(typeId).possibleAmbit & AMBIT_FLAG[a]))!;

export async function loadDepots(): Promise<Depot[]> {
  const views = await lcd.list<View>('fleet-depot', 'depots', { limit: 100 });
  const list: Depot[] = [];
  for (const v of views) {
    try { list.push(readView(v)); } catch { /* never trade a row whose authority or amounts could not be read */ }
  }
  if (views.length && !list.length) throw new Error('Could not verify any depot listings.');
  // Busy yards first, then powered yards with room to configure a market.
  const score = (d: Depot) => d.rows.filter(r => r.sell || r.take).length + Number(d.powered);
  return list.sort((a, b) => score(b) - score(a));
}

async function query<T>(path: string, signal = AbortSignal.timeout(12000)): Promise<T> {
  const response = await fetch(LCD_URL + '/structs/' + path, { cache: 'no-store', signal });
  if (!response.ok) throw new Error(`Depot read failed (${response.status}). Refresh and try again.`);
  return response.json();
}

export async function supplyAt(id: string, signal: AbortSignal): Promise<Depot> {
  const invalid = 'Unverified depot.';
  must(validDepot(id), invalid);
  signal.throwIfAborted();
  const body = await query<View | { view: View }>('fleet-depot/' + id, signal);
  signal.throwIfAborted();
  const depot = readView('view' in body ? body.view : body);
  must(depot.id === id, invalid);
  return depot;
}

const reasons: Record<string, string> = {
  invalid_quantity_or_power: 'Check the quantity and the depot’s power.',
  insufficient_stock: 'That stock has gone.', intake_limit: 'No room or power for that shipment.',
  closed_or_overflow: 'The listing is closed or the order is too large.',
  not_home_online: 'Return home and restore power.', planet_unavailable: 'You need an active home planet without visitors.',
  command_required: 'Bring the Command Ship online.', ship_capacity: 'Check your fleet limit and spare power.',
  ineligible_hull: 'Select a finished, online ship in your fleet.', damaged_or_unaccounted_ship: 'Only an undamaged hull can ship.',
};
export class DepotBlocked extends Error {}
function checkBlock(reason?: string) {
  if (reason) throw new DepotBlocked(reasons[reason] || 'The chain refused this order · ' + reason);
}

export async function checkKey(actor: Actor, mask: number) {
  const a = await lcd.address(actor.address);
  must(validId(actor.playerId, '1-') && a.playerId === actor.playerId && a.address === actor.address && (uint(a.permissions) & BigInt(mask)) === BigInt(mask),
    mask === 1 ? 'Choose a key with Play permission.' : mask === 16 ? 'Choose a key with Transfer permission.' : 'Choose a key with Play and Transfer permissions.');
}

interface Rank { objectId?: string; guildId?: string; rank: string; permissions: string }
interface Ranks { guildRankPermissionRecords?: Rank[]; guild_rank_permission_records?: Rank[] }
async function checkReceiver(d: Depot, playerId: string) {
  const guild = await lcd.guild(d.guildId);
  must(guild?.id === d.guildId, 'Receiving guild unavailable.');
  if (guild.owner === playerId) return;
  const grant = d.id + '@' + playerId;
  const { permissionRecord } = await query<{ permissionRecord?: { permissionId?: string; value: string } }>('permission/' + encodeURIComponent(grant));
  if (permissionRecord && (permissionRecord.permissionId ?? grant) === grant && (Number(permissionRecord.value) & 16)) return;
  const [ranks, { Player: p }] = await Promise.all([
    query<Ranks>(`guild_rank_permission/object/${d.id}/guild/${d.guildId}`),
    lcd.player(playerId),
  ]);
  const rows = ranks.guildRankPermissionRecords ?? ranks.guild_rank_permission_records ?? [];
  const ranked = p.id === playerId && p.guildId === d.guildId && Number(p.guildRank) > 0 && rows.some(r =>
    (r.objectId ?? d.id) === d.id && (r.guildId ?? d.guildId) === d.guildId && Number(r.permissions) === 16 && Number(p.guildRank) <= Number(r.rank));
  must(ranked, 'Import requires Transfer permission on the receiving depot.');
}

function sameGuards(expected:string[], actual?:string[]) {
  if (!Array.isArray(expected) || !Array.isArray(actual) || expected.length!==actual.length) return false;
  const ids=new Set(actual);
  return expected.every(id=>validId(id,'5-') && ids.delete(id));
}

const changed='Ship or guard assignment changed. Check the berth again.';
function checked(player:string,id:string,read:StructFull) {
  const s=toOwned(read),a=read.structAttributes;
  must(s.id===id && read.Struct.owner===player && s.materialized && !(s.status&(32|256)) &&
    !a?.isDestroyed && !a?.isShippedOut,changed);
  return s;
}

export function verifySaleHull(playerId:string,hull:SaleHull,read:StructFull) {
  const s=checked(playerId,hull.id,read);
  must(hull.online && hull.built && !hull.destroyed && hull.health===s.type?.maxHealth &&
    read.Struct.type===String(hull.typeId) && s.locationType==='fleet' && s.locationId===hull.locationId &&
    s.ambit===hull.ambit && Number(read.Struct.slot)===hull.slot && s.built && s.online && s.health===hull.health &&
    s.protectedStructIndex===hull.protectedStructIndex && sameGuards(hull.defenders,s.defenders),changed);
  return s;
}

// Assignment IDs alone miss a flagship changing layers or a wingmate
// going dark. Repeat the same bounded check at review, approval and signing.
export async function verifySaleFormation(player:string,hull:SaleHull,post?:DepotReview['post']) {
  const ward=hull.protectedStructIndex ? '5-'+hull.protectedStructIndex : '';
  const ids=post?[ward,...post.guards]:[hull.id];
  must(!!ward===!!post && ward!==hull.id && ids.length<=18 && ids.includes(hull.id) && sameGuards(ids,ids),changed);
  const units=new Map<string,OwnedStruct>();
  await Promise.all(ids.map(async id=>{
    const read=await lcd.struct(id);
    units.set(id,id===hull.id?verifySaleHull(player,hull,read):checked(player,id,read));
  }));
  if (post) must(JSON.stringify(formation(units.get(ward),hull.locationId,units))===JSON.stringify(post),changed);
}

export function saleReady(work: SaleWork, order: Pick<Sale,'structId'|'referenceHeight'>, playerId: string, type: number) {
  checkBlock(work.blockedReason);
  must(work.structId === order.structId && work.playerId === playerId && work.typeId === String(type) && work.referenceHeight === order.referenceHeight,
    'Sale work belongs to a different ship, player or block.');
  must(uint(work.referenceHeight) <= uint(work.height) && uint(work.height) < uint(work.expiresAt), 'This proof has expired. Prepare a new one.');
}

export async function saleWork(ship:string, playerId:string, type:number, signal:AbortSignal) {
  must(validId(ship,'5-') && validId(playerId,'1-'),'Check the ship again.');
  const info=await query<SaleWork & { version:string; work:string; challenge:string; limit:string }>(
    'fleet-depot/sell-work/'+ship, signal);
  saleReady(info,{structId:ship,referenceHeight:info.referenceHeight},playerId,type);
  must(info.version==='structs/fleet-depot-sell/v1' && uint(info.referenceHeight)>0n &&
    uint(info.work)>0n && uint(info.limit)>0n && Number.isSafeInteger(Number(info.expiresAt)),
    'Could not verify this handover.');
  return info;
}

export function roomForSale(d: Depot, row: Listing) {
  return row.stock < row.maximum && d.draw + 4n * BigInt(typeOf(row.typeId).passiveDraw) <= d.supply;
}

export function terms(d: Depot, row: Listing, order: Order) {
  const n = order.kind === 'import' ? uint(order.quantity) : 1n;
  const sale = order.kind === 'sell';
  const price = sale ? row.bid : row.ask, total = price * n;
  must(d.powered, 'This depot needs power.');
  must(n > 0n && price > 0n && n <= (sale ? row.take : row.sell), sale ? 'No open bid for this hull.' : 'Quantity exceeds available stock.');
  must(total <= UINT64_MAX, 'Order exceeds the network limit.');
  if (order.kind === 'import') {
    const dest = order.receiver;
    const rack = dest.rows.find(r => r.typeId === row.typeId);
    must(d.id !== dest.id && dest.powered && !!rack && rack.stock + n <= rack.maximum, 'Choose another powered depot with room for this order.');
    must(dest.draw + BigInt(typeOf(row.typeId).passiveDraw) * 4n * n <= dest.supply, 'The receiving depot lacks power for storage.');
  } else if (order.kind === 'buy') {
    must(Number.isInteger(order.slot) && order.slot >= 0 && order.slot <= 3, 'Choose a free fleet slot.');
  } else {
    must(roomForSale(d, row), 'The depot needs room and power for this ship.');
    must(/^5-\d+$/.test(order.structId) && /^[a-f0-9]{64}$/.test(order.proof) && /^\d{1,20}$/.test(order.nonce)
      && uint(order.referenceHeight) > 0n, 'Provide the reference block, proof and decimal nonce from the sale work.');
  }
  return { n, total, price };
}

export class QuoteChanged extends Error {}
export function prepareOrder(d: Depot, r: Listing, order: Order, quote: Quote): { msg: Msg; total: bigint; power: bigint; height: bigint } {
  checkBlock(quote.blockedReason);
  const { total, price, n } = terms(d, r, order);
  const height = uint(quote.height);
  if (height<d.height || height<=0n || quote.denom!==d.denom || uint(quote.total)!==total || uint(quote.unitPrice)!==price)
    throw new QuoteChanged('The quote changed. Refresh the listing before ordering.');
  const shared = { depotId: d.id, denom: d.denom };
  const msg = order.kind === 'sell'
    ? { typeUrl: '/structs.structs.MsgFleetDepotSell', value: { ...shared, structId: order.structId, minimumTotal: String(total),
      referenceHeight: order.referenceHeight, proof: order.proof, nonce: order.nonce } }
    : { typeUrl: '/structs.structs.MsgFleetDepotBuy', value: { ...shared, typeId: String(r.typeId), maximumTotal: String(total),
      deliveryMode: order.kind === 'import' ? 'depot' : 'fleet', quantity: String(n),
      ...(order.kind === 'import' ? { recipientDepotId: order.receiver.id, operatingAmbit: 'none', slot: '0' }
        : { operatingAmbit: ambitOf(r.typeId), slot: String(order.slot), recipientDepotId: '' }) } };
  return { msg, total, power: uint(quote.requiredPower), height };
}

export async function reviewOrder(actor: Actor, d: Depot, r: Listing, order: Order) {
  const { n, total } = terms(d, r, order);
  const { playerId } = actor;
  await checkKey(actor, order.kind === 'import' ? 16 : 17);
  const args = new URLSearchParams({ typeId: String(r.typeId) });
  let payer = '';
  let work: SaleWork | undefined;
  if (order.kind === 'import') {
    const receiver = order.receiver;
    await checkReceiver(receiver, playerId);
    payer = receiver.vault;
    args.set('recipientDepotId', receiver.id); args.set('quantity', String(n)); args.set('operatingAmbit', 'none');
  } else {
    args.set('playerId', playerId);
    if (order.kind === 'buy') {
      args.set('operatingAmbit', ambitOf(r.typeId)); args.set('slot', String(order.slot));
      const vault = await lcd.vault(playerId);
      must(vault.ownerId === playerId && !!vault.address, 'Player vault unavailable.');
      payer = vault.address;
    } else {
      args.set('structId', order.structId);
      work = await query<SaleWork>(`fleet-depot/sell-work/${order.structId}?referenceHeight=${order.referenceHeight}`);
      saleReady(work, order, playerId, r.typeId);
    }
  }
  if (payer) must(coinAmount(await lcd.spendable(payer), d.denom) >= total, 'Insufficient spendable tokens in the paying vault.');
  const quote = await query<Quote>(`fleet-depot/${d.id}/quote?${args}`);
  if (work) must(uint(quote.height) >= uint(work.height) && uint(quote.height) < uint(work.expiresAt),
    'The quote and sale work are no longer current. Request a new quote.');
  return prepareOrder(d, r, order, quote);
}

// Preserve exactly what the operator saw. Queue storage survives the originating
// tab and cannot serialize the listing's bigint fields or a live player record.
export function saleReview(actor: Actor, d: Depot, order: Sale, hull: SaleHull, quote: ReturnType<typeof prepareOrder>, at: number, post?:DepotReview['post']): DepotReview {
  const { id, typeId, locationId, ambit, slot, health, online, built, destroyed, protectedStructIndex, defenders } = hull;
  return { kind: 'sale', player: actor.playerId, address: actor.address, depot: d.id, denom: d.denom,
    at, height: String(quote.height), total: String(quote.total), power: String(quote.power), order: { ...order }, post:post && structuredClone(post),
    hull: { id, typeId, locationId, ambit, slot, health, online, built, destroyed, protectedStructIndex, defenders: [...defenders] } };
}

export async function saleStillReady(plan: DepotReview, msg: Msg): Promise<boolean> {
  const current = () => {
    const age = Date.now() - plan.at;
    return Number.isSafeInteger(plan.at) && age >= 0 && age <= QUOTE_MS;
  };
  try {
    const { address, player, hull, order } = plan;
    if (!current() || !address || msg.value.creator !== address || msg.typeUrl !== '/structs.structs.MsgFleetDepotSell' ||
        order.kind !== 'sell' || !validId(hull.id, '5-') || hull.id !== order.structId) return false;
    const d = await supplyAt(plan.depot, AbortSignal.timeout(12000));
    const row = d.rows.find(r => r.typeId === hull.typeId);
    if (!row || d.denom !== plan.denom) return false;
    const fresh = await reviewOrder({ playerId: player, address }, d, row, order);
    const expected = fresh.msg.value;
    if (fresh.height < uint(plan.height) || fresh.total !== uint(plan.total) || fresh.power !== uint(plan.power) ||
        Object.keys(msg.value).length !== Object.keys(expected).length + 1 ||
        !Object.entries(expected).every(([k, v]) => msg.value[k] === v)) return false;
    await verifySaleFormation(player,hull,plan.post);
    return current();
  } catch { return false; }
}
