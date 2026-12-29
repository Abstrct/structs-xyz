/* Raid planner fixtures. This process has no wallet, chain or submission transport. */
import assert from 'node:assert/strict';
import { checkFleet, coverage, defence, fleetWeapons, raidAssessment, raidBlock, rankTargets, sameRaid, scout, ScoutError, targets, weaponForLayer } from '../src/game/targets';
import { type PlayerState, type OwnedStruct } from '../src/game/empire';
import { type RawFleet, type RawPlayer, type StructFull } from '../src/chain/lcd';
import { store } from '../src/chain/store';
import { galaxy, Snapshot } from '../src/chain/galaxy';
import { live } from '../src/chain/live';
import { GuildApi } from '../src/guild/api';
import { session } from '../src/guild/session';
import { setImmediate as turn } from 'node:timers/promises';
import { wallet } from '../src/wallet/wallet';
import { AMBITS, ambitsOf, STRUCT_TYPES, typeOf } from '../src/data/catalogue';
import { canHit } from '../src/game/practice';

const players = [1, 2, 3, 4, 5].map(i => ({ id: '1-' + i, planetId: '2-' + i, fleetId: '9-' + i, guildId: '0-' + (i === 4 ? 1 : i) } as RawPlayer));
const fleets = players.map((p, i) => ({ id: p.fleetId, owner: p.id, status: 'onStation', locationId: p.planetId, commandStruct: '5-' + (i + 1) } as RawFleet));
const [mine, other] = fleets;
const ship = (f: RawFleet) => ({
  Struct: { id: f.commandStruct, owner: f.owner, locationId: f.id, operatingAmbit: 'land' },
  structAttributes: { status: '7', isBuilt: true, isOnline: true, health: '6' },
} as StructFull);
const owned = (id: string, type: number) => ({ id, typeId: type, type: typeOf(type), online: true, built: true, locationId: mine.id, ambit: 'land', slot: 0 } as OwnedStruct);
const cmd = owned('5-1', 1);
const p = { playerId: mine.owner, planetId: mine.locationId, guildId: players[0].guildId, fleetId: mine.id, fleet: mine, online: true, structs: new Map([
  [cmd.id, cmd], ['5-10', owned('5-10', 9)], ['5-11', { ...owned('5-11', 9), locationId: '2-1' }],
  ['5-12', { ...owned('5-12', 9), online: false }], ['5-13', { ...owned('5-13', 9), destroyed: true }],
]) } as PlayerState;
const enemy = ship(other);
assert.equal(defence(other), 'unknown');
assert.equal(defence({ ...other, status: 'away' }, enemy), 'away');
assert.equal(defence({ ...other, commandStruct: '' }), 'missing');
assert.equal(defence(other, { ...enemy, structAttributes: { status: '1' } }), 'offline');
assert.equal(defence(other, { ...enemy, structAttributes: { isDestroyed: true } }), 'missing');
assert.equal(defence(other, enemy), 'armed');
assert.deepEqual(coverage(p, 'land'), { ships: 2, guns: 2, escorts: 1 });
assert.equal(coverage(p, 'space', true).guns, 0);
assert.deepEqual(fleetWeapons(p, 'land').escorts.map(s => s.id), ['5-10']);
assert.deepEqual(fleetWeapons(p, 'space', true).escorts, []);
const cruiser = { ...owned('5-88', 11), ambit: 'water' };
assert.equal(weaponForLayer(cruiser, 'air'), 'secondaryWeapon');
assert.equal(weaponForLayer(cruiser, 'air', true), undefined, 'concealment bars a cross-layer shot');
assert.equal(weaponForLayer(cruiser, 'water', true), 'primaryWeapon');
assert.equal(weaponForLayer({ ...cruiser, ambit: '' }, 'air'), undefined, 'no assumed firing position');
for (const type of STRUCT_TYPES.filter(t => t.category === 'fleet')) {
  for (const from of ambitsOf(type.possibleAmbit)) for (const to of AMBITS) for (const hidden of [false, true]) {
    const gun = weaponForLayer({ ...cruiser, type, typeId: type.id, ambit: from }, to, hidden);
    assert.equal(!!gun, (!hidden || from === to) && canHit(type, from, to), type.type + ' ' + from + ' → ' + to);
  }
}

store.loadCore = async () => {};
let wants=0;
galaxy.want=()=>{wants++;return null;};
await store.hydrate({ players, fleets, guilds: [] });
Object.defineProperty(wallet, 'accounts', { value: [{ playerId: mine.owner }] });
let complete = false, visitor = '', powered = true, fleetOnline = true;
let primary='2';
let count = '', extra = '', guards: string[] = [];
const structureReads: string[] = [];
globalThis.fetch = async input => {
  const url = new URL(String(input));
  const id = url.pathname.split('/').at(-1)!;
  if (url.pathname==='/structs/owner/'+p.playerId+'/reactor-diversity')
    return Response.json({stored:{ownerId:p.playerId},storedCapacity:'2',usablePrimaryCapacity:primary,infusionInventoryComplete:true});
  if (url.pathname.includes('/player/')) {
    return Response.json({ Player: players.find(x => x.id === id), gridAttributes: { ore: '12', load: powered ? '1' : '3', capacity: '2' } });
  }
  if (url.pathname.includes('/planet/')) return Response.json({
    Planet: { id, name: 'Rill', owner: id.replace('2-', '1-'), status: complete ? 'complete' : 'active',
      ...(id === '2-2' ? { locationListStart: visitor, locationListCount: count, locationListExtra: extra } : {}) },
    planetAttributes: { planetaryShield: '25' }, gridAttributes: { ore: '999' },
  });
  if (url.pathname.includes('/fleet/')) return Response.json({ Fleet: fleets.find(f => f.id === id) });
  if (url.pathname.includes('/struct/')) {
    structureReads.push(id);
    const s = ship(fleets.find(f => f.commandStruct === id)!);
    s.structAttributes!.isOnline = fleetOnline;
    s.structDefenders = guards;
    return Response.json(s);
  }
  const prefix = atob(url.searchParams.get('pagination.key') || '');
  const rows = (p: string, xs: number[]) => xs.map(i => ({ attributeId: p + i, value: String(i + 30) }));
  switch (prefix) {
    case '0-1-': return Response.json({ gridRecords: rows(prefix, [1, 2]), pagination: { next_key: btoa('0-1-3') } });
    case '0-1-3': return Response.json({ gridRecords: rows('0-1-', [3, 4, 5]) });
    case '0-2-': return Response.json({ planetAttributeRecords: rows(prefix, [1, 2, 3, 4, 5]) });
    case '11-1-': return Response.json({ gridRecords: [] });
    default: throw new Error('Unexpected read ' + url.pathname);
  }
};
fleets[2].status = 'away';
fleets[2].locationId = '2-5';
const list = await targets();
assert.deepEqual(list.map(t => t.playerId), ['1-2', '1-3', '1-5'], 'follow capped pages, skip own player and guild');
assert.equal(rankTargets(list, 'opening')[0].playerId, '1-3');
assert.equal(rankTargets(list, 'ore')[0].playerId, '1-5');
assert.equal(rankTargets(list, 'shield')[0].playerId, '1-2');
assert.equal(rankTargets(list, 'opening').at(-1)?.playerId, '1-5', 'queue behind a visiting fleet');

// Two closed charts and the one left open share a slow roster load.
// Only the open Scout may ask for the shortlist. A cold chart doesn't
// need a background download of every ship, building and grid.
{
  assert.ok(wants,'The full planner still requests a galaxy snapshot');
  wants=0;
  const read=globalThis.fetch, load=store.loadCore, api=session.api;
  const requests:string[]=[];
  globalThis.fetch=(input,init)=>{
    requests.push(atob(new URL(String(input)).searchParams.get('pagination.key') || ''));
    return read(input,init);
  };
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  store.loadCore=()=>gate;
  const cancelled={name:'AbortError'};
  const visits=[new AbortController(),new AbortController(),new AbortController()];
  const [first,second,active]=visits.map(c=>targets(c.signal));
  visits[0].abort();visits[1].abort();
  await Promise.all([assert.rejects(first,cancelled),assert.rejects(second,cancelled)]);
  release();
  assert.deepEqual(await active,list);
  assert.deepEqual(requests.sort(),['0-1-','0-1-3','0-2-','11-1-']);
  store.loadCore=load;

  // A current snapshot can answer immediately. A dropped feed makes
  // that same snapshot unusable, even if the saved rows are still here.
  const state=live.state;
  live.state='live';
  galaxy.snap=new Snapshot();
  galaxy.takenAt=Date.now();
  galaxy.snap.putAttribute('grid','0-1-2',41);
  galaxy.snap.putAttribute('planet','0-2-2',19);
  const warm=await targets(new AbortController().signal);
  assert.deepEqual(warm.map(t=>[t.playerId,t.ore,t.shield]),[['1-2',41,19]]);
  assert.equal(requests.length,4);
  live.state='down';
  assert.deepEqual(await targets(new AbortController().signal),list);
  assert.equal(requests.length,8);
  assert.equal(wants,0,'Scout should never start or extend a galaxy walk');
  live.state=state;
  galaxy.snap=null;galaxy.takenAt=0;

  // Interrupt both transports with a page in flight. Even a late first
  // page must neither start a second nor trigger a fallback request.
  const held=new Promise<void>(resolve=>{release=resolve;});
  const lcdSignals:AbortSignal[]=[];
  globalThis.fetch=async(input,init)=>{
    lcdSignals.push(init!.signal!);await held;
    return read(input,init);
  };
  const lcdRead=new AbortController(), delayed=targets(lcdRead.signal);
  await turn();
  lcdRead.abort();release();
  await assert.rejects(delayed,cancelled);
  assert.equal(lcdSignals.length,3);
  assert.ok(lcdSignals.every(s=>s.aborted));

  const guild=new GuildApi('0-1'),guildRead=new AbortController();
  const waiting=new Promise<void>(resolve=>{release=resolve;});
  const pages:string[]=[];
  guild.call=async(path,init)=>{
    pages.push(path);
    assert.equal(init?.signal,guildRead.signal);
    await waiting;
    throw Error('Interrupted');
  };
  session.api=()=>guild;
  const joined=targets(guildRead.signal);
  await turn();
  guildRead.abort();release();
  await assert.rejects(joined,cancelled);
  assert.equal(pages.length,3);
  assert.ok(pages.every(path=>path.includes('/page/1?')));
  assert.equal(lcdSignals.length,3,'Closing a guild chart should not start the LCD fallback');
  session.api=api;
  globalThis.fetch=read;
}

const t = await scout('2-2');
assert.equal(t.worldName, 'Rill', 'the scout carries the actual world name');
assert.ok(sameRaid(t, {...t, worldName:'New Rill'}), 'renaming a world does not change the destination or the risk');
assert.equal(t.ore, 12, 'only the player’s stored ore is at stake');
assert.equal(t.firstBlock, 18);
assert.equal(t.defence, 'armed');
assert.equal(raidBlock(p, t, false), '');
assert.match(raidBlock(p, t, true), /already/);
assert.match(raidBlock({ ...p, online: false }, t, false), /power/i);
assert.match(raidBlock({ ...p, structs: new Map() }, t, false), /Command Ship/);
assert.equal(raidBlock({ ...p, fleet: { ...mine, status: 'away', locationId: '2-5' } }, t, false), '', 'an away fleet can sail on');
const home = { Planet: { id: p.planetId, owner: p.playerId } } as NonNullable<PlayerState['planet']>;
const ready = { ...p, ore: 0, planet: home };
const assess = (changes: Partial<PlayerState> = {}, target = t) => raidAssessment({ ...ready, ...changes }, target, false, false);
assert.deepEqual(assess().hold, []);
assert.equal(assess().at, p.planetId);
const underway = assess({ fleet: { ...mine, status: 'away', locationId: '2-5' } });
assert.equal(underway.leaving, '2-5');
assert.deepEqual(underway.hold, [], 'changing destination is a tradeoff, not a move restriction');
const arrived = assess({ fleet: { ...mine, status: 'away', locationId: t.planetId } });
assert.equal(arrived.here, true);
assert.equal(arrived.leaving, '');
assert.match(arrived.hold[0], /already here/);
assert.match(raidAssessment(ready, t, true, false).hold[0], /orders/);
assert.match(raidAssessment(ready, t, false, true).hold[0], /Friendly/);
assert.match(assess({ ore: 7 }).hold[0], /7 ore exposed/);
assert.match(assess({ planet: { Planet: { ...home.Planet, locationListCount: '1' } } }).hold[0], /Visitors at home/);
assert.match(assess({ planet: null }).hold[0], /Incomplete/);
assert.equal(assess({ fleet: other }).escorts.length, 0, 'ignore another commander’s location and weapons');
assert.match(assess({ structs: new Map([[cmd.id, cmd]]) }).hold[0], /Only your flagship/);
assert.match(assess({}, { ...t, layer: 'air', hidden: true }).hold[0], /Concealed/);
guards = ['5-99'];
structureReads.length = 0;
const guarded = await scout(t.planetId);
assert.equal(guarded.guards, 1);
assert.ok(!sameRaid(t, guarded));
assert.deepEqual(assess({}, guarded).hold, [], 'a link cannot establish that a defender can block');
assert.deepEqual(structureReads, [t.command], 'inspection never fetches a linked guard');
guards = [];
assert.ok(sameRaid(t, { ...t, idle: 123 }));
assert.ok(!sameRaid(t, { ...t, ore: 0 }));
visitor = '9-10';
const full = await scout(t.planetId);
assert.match(assess({}, full).hold[0], /All visitor slots/);
assert.match(assess({ online: false }, full).hold.join(' '), /Restore power.*All visitor slots/);
assert.ok(!sameRaid(t, full), 'new visitor needs another review');
assert.match(raidBlock(p, full, false), /full/, 'a lone visitor fills a default planet');
count = extra = '1';
const room = await scout(t.planetId);
assert.equal(raidBlock(p, room, false), '', 'one extra slot permits a second visitor');
assert.ok(!sameRaid(full, room), 'visitor capacity changed while reviewing');
count = '2';
const capped = await scout(t.planetId);
assert.match(raidBlock(p, capped, false), /full/);
assert.ok(!sameRaid(room, capped), 'new visitor behind the same head needs another review');
assert.equal(await checkFleet(p), 12);
primary='0';
await assert.rejects(checkFleet(p), /power/, 'Stored capacity is not proof of usable supply');
primary='2';
fleetOnline = false;
await assert.rejects(checkFleet(p), /online/);
fleetOnline = true;
powered = false;
await assert.rejects(checkFleet(p), /power/);
complete = true;
await assert.rejects(scout(t.planetId), e=>e instanceof ScoutError && /no longer active/.test(e.message));
console.log('raid planner: target selection, fleet readiness, risk changes and LCD fixtures passed');
