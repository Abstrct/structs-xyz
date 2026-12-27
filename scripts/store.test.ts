/* The live feed's narration of raw chain events, offline. */
import { store, type FeedItem } from '../src/chain/store';
import { live } from '../src/chain/live';
import { lcd, LcdError } from '../src/chain/lcd';

let failures = 0;
const check = (c: unknown, m: string) => { if (!c) { failures++; console.error('FAIL', m); } };
const items: FeedItem[] = [];
store.onFeed((i) => items.push(i));
const ingest = (events: { type: string; data: unknown }[], extra: Record<string, unknown> = {}) =>
  (store as unknown as { ingest(tx: unknown): void }).ingest({ height: 100, hash: 'H', events, time: Date.now(), ...extra });

// Before the roster loads, nobody counts as a new commander and no world as a discovery.
ingest([{ type: 'EventPlayer', data: { id: '1-7', name: 'Early' } }, { type: 'EventPlanet', data: { id: '2-888888', owner: '1-7', status: 'active' } }]);
check(!items.some((i) => i.kind === 'player' || i.kind === 'explore'), 'no fake arrivals before the roster loads');
store.players.delete('1-7');
store.coreLoaded = true;

// A small world: two commanders, one fleet away raiding the other.
store.players.set('1-1', { id: '1-1', name: 'Alice', planetId: '2-10', guildId: '0-1', primaryAddress: 'structs1alice' } as never);
store.players.set('1-2', { id: '1-2', name: 'Bob', planetId: '2-20', guildId: '0-1', primaryAddress: 'structs1bob' } as never);
store.byAddress.set('structs1alice', '1-1');
store.homeOf.set('2-20', '1-2');
store.fleets.set('9-1', { id: '9-1', owner: '1-1', status: 'onStation', locationId: '2-10' } as never);

ingest([{ type: 'EventAttack', data: { eventAttackDetail: { attackerPlayerId: '1-1', attackerStructType: 'Tank', attackerStructLocationId: '9-1', eventAttackShotDetail: [{ targetStructType: 'Cruiser', targetPlayerId: '1-2', damage: '2', targetDestroyed: true }] } } }]);
check(items.at(-1)?.kind === 'attack' && /Alice's Tank fired on Cruiser of Bob: 2 dmg — DESTROYED/.test(items.at(-1)!.text) && items.at(-1)?.planetId === '2-10', 'attack narrated: ' + items.at(-1)?.text);

ingest([{ type: 'EventFleet', data: { id: '9-1', owner: '1-1', status: 'away', locationId: '2-20' } }]);
check(items.at(-1)?.kind === 'fleet' && items.at(-1)?.toPlanetId === '2-20', 'fleet departure narrated');

ingest([{ type: 'EventRaid', data: { eventRaidDetail: { fleetId: '9-1', planetId: '2-20', status: 'raidSuccessful' } } }]);
check(items.at(-1)?.kind === 'raid' && /Alice breached planet 2-20/.test(items.at(-1)!.text), 'raid narrated: ' + items.at(-1)?.text);
const beforeRaid = items.length;
ingest([
  { type: 'EventHashSuccess', data: { category: 'raid', objectId: '9-1', planetId: '2-20' } },
  { type: 'EventRaid', data: { fleetId: '9-1', planetId: '2-20', status: 'raidSuccessful' } },
]);
check(items.length === beforeRaid + 1 && items.at(-1)?.playerId === '1-1', 'one raid and its proof trigger one alert credited to the attacker');

const mining = { action: 'credited', production: { playerId: '1-1', kind: 1, required: 3, planetId: '2-10' }, creditedStep: 2, payout: false };
ingest([{ type: 'EventProduction', data: mining }]);
check(items.at(-1)?.text === 'Alice finished mining step 2/3' && items.at(-1)?.kind !== 'mine', 'a daily step does not increase mined totals');
const beforeMine = items.length;
ingest([
  { type: 'EventProduction', data: { ...mining, creditedStep: 3, payout: true } },
  { type: 'EventOreMine', data: { playerId: '1-1', amount: '1' } },
]);
check(items.length === beforeMine + 1 && items.at(-1)?.kind === 'mine', 'the last step reports only its actual payout');
const trade = { playerId: '1-1', typeId: '3', depotId: '12-1', structId: '5-42', planetId: '2-10' };
ingest([{ type: 'EventFleetDepotShipIn', data: trade }, { type: 'EventFleetDepotShipOut', data: { eventFleetDepotShipOutDetail: trade } }]);
check(items.at(-2)?.text === 'Alice bought a Starfighter at depot 12-1' && items.at(-1)?.text === 'Alice sold a Starfighter at depot 12-1', 'depot trades name the hull and depot');

ingest([{ type: 'EventPlanet', data: { id: '2-999999', owner: '1-2', status: 'active', space: [], air: [], land: [], water: [], maxOre: '5' } }]);
check(items.at(-1)?.kind === 'explore' && /Bob discovered planet 2-999999/.test(items.at(-1)!.text), 'exploration narrated');

ingest([{ type: 'EventStruct', data: { id: '5-7', type: '14', owner: '1-1', locationType: 'planet', locationId: '2-10', operatingAmbit: 'land' } }], { action: '/structs.structs.MsgStructBuildInitiate' });
check(/Alice began building Ore Extractor \(land\)/.test(items.at(-1)!.text), 'build start narrated');

ingest([{ type: 'EventHashSuccess', data: { eventHashSuccessDetail: { callerAddress: 'structs1alice', category: 'build', objectId: '5-7' } } }], { signer: 'structs1alice' });
check(/Alice completed an Ore Extractor/.test(items.at(-1)!.text), 'build completion names the struct: ' + items.at(-1)?.text);

ingest([{ type: 'EventOreTheft', data: { eventOreTheftDetail: { thiefPlayerId: '1-1', victimPlayerId: '1-2', amount: '3' } } }]);
check(/Alice stole 3 ore from Bob/.test(items.at(-1)!.text) && items.at(-1)?.planetId === '2-20', 'ore theft narrated');

// An exploration commits the player (with the new planetId) before the planet, in one tx.
ingest([{ type: 'EventPlayer', data: { id: '1-2', name: 'Bob', planetId: '2-1000001', guildId: '0-1', primaryAddress: 'structs1bob' } }, { type: 'EventPlanet', data: { id: '2-1000001', owner: '1-2', status: 'active', space: [], air: [], land: [], water: [], maxOre: '5' } }]);
check(items.at(-1)?.kind === 'explore' && /2-1000001/.test(items.at(-1)!.text), 'exploration narrated when the player event comes first');
check(!store.homeOf.has('2-20') && store.homeOf.get('2-1000001') === '1-2', 'the previous planet no longer looks occupied');

// History (backfill) neither moves fleets nor invents departures, and lands in block order.
const n0 = items.length;
(store as unknown as { replayAt: number }).replayAt = Date.now() - 60000;
ingest([{ type: 'EventFleet', data: { id: '9-1', owner: '1-1', status: 'onStation', locationId: '2-10' } }], { height: 50 });
ingest([{ type: 'EventOreTheft', data: { eventOreTheftDetail: { thiefPlayerId: '1-2', victimPlayerId: '1-1', amount: '1' } } }], { height: 50 });
(store as unknown as { replayAt: number }).replayAt = 0;
check(store.fleets.get('9-1')?.status === 'away' && !items.slice(n0).some((i) => i.kind === 'fleet'), 'history leaves the live fleet state alone');
check(store.feed.findIndex((i) => i.height === 50) < store.feed.findIndex((i) => i.height === 100), 'history is filed before newer live items');

// Junk never throws.
ingest([{ type: 'EventAttack', data: null }, { type: 'EventRaid', data: 'garbage' }, { type: 'EventUnknown', data: {} }]);

// The WebSocket can deliver more recent player, fleet and guild records mid-read.
const alice = store.players.get('1-1')!;
const roster = { Player: [alice], Fleet: [store.fleets.get('9-1')], Guild: [] };
globalThis.fetch = async () => Response.json(roster);
const reading = store.loadCore();
ingest([
  { type: 'EventPlayer', data: { ...alice, primaryAddress: 'structs1new', planetId: '2-333' } },
  { type: 'EventFleet', data: { id: '9-1', owner: '1-1', locationId: '2-333', status: 'onStation' } },
  { type: 'EventGuild', data: { id: '0-2' } },
]);
await reading;
check(store.homeOf.get('2-333') === '1-1' && !store.byAddress.has('structs1alice') && store.byAddress.get('structs1new') === '1-1', 'live owner and address changes survive a slow roster read');
check(store.fleets.get('9-1')?.locationId === '2-333' && store.guilds.has('0-2'), 'new fleets and guilds survive a slow roster read');

// An LCD outage during reconnection must leave the last good board intact and retryable.
globalThis.fetch = async () => new Response('{}', { status: 503 });
for (const f of (live as unknown as { reconnectL: Set<() => void> }).reconnectL) f();
const failed = await store.loadCore().then(() => false, () => true);
check(failed && store.playerPlanet('1-1') === '2-333', 'a failed reconnect does not erase the old board');
globalThis.fetch = async () => Response.json(roster);
await store.loadCore();
check(store.playerPlanet('1-1') === '2-10' && !store.homeOf.has('2-333'), 'a later call can retry the failed refresh');
check(store.members('0-1') === 1, 'guild membership matches the roster');
ingest([{ type: 'EventPlayer', data: { ...alice, guildId: '0-5' } }]);
check(store.members('0-1') === 0 && store.members('0-5') === 1, 'guild membership updates live');

// A discovery arrives before the planet survey reaches its page. Neither its slot
// nor its active state may regress when the older page arrives.
const worlds = Array.from({ length: 20 }, (_, i) => ({ id: '2-' + (i + 1), owner: '1-1', status: 'active', land: Array(i % 6).fill('5-7') }));
let page = 0;
globalThis.fetch = async () => {
  page++;
  return Response.json({ Planet: worlds.slice((page - 1) * 10, page * 10), pagination: { next_key: page === 1 ? 'more' : '' } });
};
const survey = store.loadPlanets();
ingest([{ type: 'EventPlanet', data: { ...worlds[18], status: 'spent' } }]);
const first = store.planets.get('2-19');
await survey;
check(page === 2 && store.planetsProgress === 20 && store.planets.get('2-19') === first && first?.active === false, 'survey pages never overwrite a newer planet event');
const stable = store.planets.get('2-6')?.row;
ingest([{ type: 'EventPlanet', data: { ...worlds[5], status: 'spent' } }]);
ingest([{ type: 'EventPlanet', data: { ...worlds[1], air: Array(7).fill('5-8') } }]);
const active = [...store.planets.values()].filter(p => p.active);
const ranked = active.sort((a, b) => b.structs - a.structs || a.index - b.index).slice(0, 8);
check(store.planets.get('2-6')?.row === stable && new Set([...store.planets.values()].map(p => p.row)).size === store.planets.size, 'the dense map slots stay unique and stable');
check(active.length === store.activePlanets.size && ranked.every((p, i) => store.busiestPlanets[i] === p), 'depleted worlds and new busy bases update the tour and active count');

// The node can cap pages below pagination.limit. Follow the cursor past the old
// 200-page boundary, but reject a cyclic cursor instead of publishing a partial map.
let pageNo = 0, received = 0;
globalThis.fetch = async () => Response.json({ Planet: [++pageNo], pagination: { next_key: pageNo < 205 ? String(pageNo) : null } });
const streamed = await lcd.list('planet', 'Planet', { streamOnly: true, onPage: rows => { received += rows.length; } });
check(received === 205 && !streamed.length, 'all planet pages stream exactly once');
globalThis.fetch = async () => Response.json({ Planet: [], pagination: { next_key: 'repeat' } });
check(await lcd.list('planet', 'Planet').then(() => false, error => error instanceof LcdError), 'a cursor loop is not a completed survey');

if (failures) { console.error(failures + ' failure(s)'); process.exit(1); }
console.log('store ok', items.length, 'items');
