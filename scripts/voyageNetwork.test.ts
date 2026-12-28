/** Live voyage relationships are backed by public positions or receipts.
 * Run offline without opening the guild lobby, a vault, or any socket. */
import assert from 'node:assert/strict';
import type { RawFleet, RawPlayer } from '../src/chain/lcd';
import { live, type LiveTx } from '../src/chain/live';
import { store, type FeedItem } from '../src/chain/store';
import type { PlayerState } from '../src/game/empire';
import { firstVisitor, voyageNetwork, watchVoyageNetwork, type VoyageNetwork } from '../src/game/voyageNetwork';
import type { PulseEvent } from '../src/game/watch/pulse';
import type { Signal } from '../src/ui/war/signals';
import { wallet } from '../src/wallet/wallet';

const now = Date.now();
const gid = '0-1';
function pilot(n: number, name: string, guildId = '') {
  return {id:'1-'+n, fleetId:'9-'+n, planetId:'2-'+n, guildId, name} as RawPlayer;
}
function fleet(n: number, world: number, previous = '', next = '') {
  return {id:'9-'+n, owner:'1-'+n, locationId:'2-'+world, locationType:'planet',
    status:world === n ? 'onStation' : 'away', locationListForward:previous, locationListBackward:next} as RawFleet;
}
const front = fleet(2,1,'','9-3'), second = fleet(3,1,'9-2','9-2');
store.hydrate({
  players:[pilot(1,'Cove',gid),pilot(2,'<Blue>\n',gid),pilot(3,'Wave'),pilot(4,'Anchor',gid),pilot(5,'Tide')],
  fleets:[front, second, fleet(4,4)], guilds:[],
});
const me = {playerId:'1-1', account:0, address:'first', guildId:gid, planetId:'2-1', fleetId:'9-1',
  planet:{ Planet:{id:'2-1',owner:'1-1',locationListStart:'9-2'} }, fleet:fleet(1,1), readAt:now-100, readHeight:100} as PlayerState;
const pinned = {...me, account:-1};
Object.defineProperty(wallet,'active',{value:{index:0,address:'first',playerId:'1-1'}});
live.state = 'live';
live.lastBlockAt = now-50;

const orbit = voyageNetwork(me, [], [], now);
assert.equal(firstVisitor(me),front);
assert.equal(orbit.guild, 'Orbital Hydro');
assert.equal(orbit.memberCount, 3);
assert.deepEqual(orbit.nearby.map(r=>[r.name,r.urgent,r.path]), [
  ['Blue',true,'/planet/2-1'],['Wave',false,'/planet/2-1'],
], 'the chain queue determines order, and a loop cannot repeat visitors');
assert.match(orbit.nearby[0].source,/Guild fleet/);
assert.equal(orbit.nearby[0].at, me.readAt);
assert.deepEqual(orbit.crew.map(r=>[r.name,r.title,r.at]),[['Anchor','On station',0]],
  'a quiet roster is a formation to inspect, never an inferred crisis');
assert.equal(voyageNetwork(pinned, [], [], now).nearby[0].urgent,false);
assert.equal(voyageNetwork(me, [], [], now+31_000).nearby[0].urgent,false);
assert.equal(voyageNetwork({...me,readAt:now-61_000}, [], [], now).nearby[0].urgent,false);
assert.equal(voyageNetwork({...me,planetId:'2-9'}).nearby.length,0);
second.locationListForward = '9-7';
assert.equal(voyageNetwork(me).nearby.length,1,'stop at an unconfirmed queue link');
second.locationListForward = '9-2';
front.owner = '1-3';
assert.equal(firstVisitor(me),undefined);
assert.equal(voyageNetwork(me).nearby.length,0,'a conflicting owner cannot be assigned to the first fleet');
front.owner = '1-2';

const away = {...me, fleet:fleet(1,5,'','9-3'), target:{Planet:{id:'2-5',owner:'1-5',locationListStart:'9-1'}}} as PlayerState;
store.fleets.set('9-3',fleet(3,5,'9-1'));
assert.deepEqual(voyageNetwork(away).nearby.map(r=>[r.playerId,r.planetId,r.title]),[
  ['1-2','2-1','Visitor at home'],['1-5','2-5','At their world'],['1-3','2-5','Sharing orbit'],
], 'the pilot of the away fleet never appears as their own contact');
assert.equal(voyageNetwork(me).nearby.length,1,'an old target cannot follow the fleet home');
store.fleets.set('9-3',fleet(3,4));
assert.deepEqual(voyageNetwork(me).crew.map(r=>[r.name,r.path,r.urgent]),[['Anchor','/planet/2-4',false]]);

const hash = 'AB'.repeat(32);
const raid: FeedItem = {kind:'raid',text:'Wave retreated from planet 2-1',playerId:'1-3',planetId:'2-1',
  at:now-1000,height:93,tone:'enemy',replay:true};
const shot: FeedItem = {...raid,kind:'attack',hash,playerId:'1-2',planetId:'2-9',height:99,replay:false};
store.feed.push(raid, {...raid,planetId:'2-4'}, {...raid,kind:'theft'}, {...raid,kind:'fleet'},
  {...shot,planetId:'2-1',playerId:'1-4'}, {...shot,hash:'bad'}, shot, shot,
  {...shot,playerId:me.playerId}, {...shot,at:now+10,height:105});
const reports = voyageNetwork(me,[],[],now).nearby.slice(1);
assert.deepEqual(reports.map(r=>[r.playerId,r.path,r.planetId,r.urgent,r.at]),[
  ['1-2','/combat/'+hash+'/by/1-2',undefined,false,shot.at],
  ['1-3','/planet/2-1','2-1',false,0],
], 'attacks link by confirmed contact, never by guessed world. Backfill has no arrival time');
assert.match(reports[1].source,/History/);
store.feed.length = 0;

const event: PulseEvent = {id:'build',playerId:'1-4',playerName:'Old name',title:'Construction started',
  at:now-200,height:99,path:'/planet/2-4',subject:'Fighter · 2-4',role:'maker',detail:''};
const log = voyageNetwork(me,[
  {...event,id:'future',at:now+20}, {...event,id:'earlier',at:now-86_400_000},
  {...event,id:'own',playerId:'1-1'}, {...event,id:'stranger',playerId:'1-5'},
  event, {...event,id:'second'}, {...event,id:'raid',playerId:'1-2',title:'Raid update',context:'2-1',path:'/planet/2-1'},
],[],now).crew;
assert.deepEqual(log.map(r=>[r.name,r.id,r.planetId]),[['Anchor','crew:build',undefined],['Blue','crew:raid','2-1']]);
assert.match(log[0].line,/Fighter/);
assert.doesNotMatch(log[0].line,/2-4/,'a drill-through link cannot establish the site of a past action');

const call = {id:'1',kind:'incoming',author:'Blue',title:'Blue answered a call',detail:'Route found',campaign:'Across',
  at:now-20,path:'/war/inbox#op=abc'} as Signal;
const calls: Signal[] = [call,{...call,id:'2',kind:'impact',path:'/war/a/b'}];
const orders = voyageNetwork(me,[],calls,now).crew.filter(s=>s.id.startsWith('call:'));
assert.match(orders[0].source,/Unverified/);
assert.deepEqual(orders.map(r=>[r.path,r.urgent,r.playerId]),[
  ['/war/inbox#op=abc',false,undefined],['/war/a/b#impact',false,undefined],
], 'callsigns cannot grant identity or urgency');
for (const p of [pinned,{...me,account:1},{...me,address:'other'}]) {
  assert.ok(voyageNetwork(p,[],calls,now).crew.every(c=>!c.path.startsWith('/war')),'private calls stay with the active player');
}
const logs: VoyageNetwork[] = [];
const watch = watchVoyageNetwork(me, v=>logs.push(v));
watch.update({...me,readHeight:101});
assert.equal(logs.length,1,'a new block alone cannot replace the same news');
watch.update({...pinned,guildId:''});
assert.equal(logs.at(-1)?.guild,'');
assert.deepEqual(logs.at(-1)?.crew,[]);
assert.equal(logs.at(-1)?.nearby[0].urgent,false);
watch.close();
watch.update(me);
assert.equal(logs.length,2);

// Let the lazy public watch really attach. With no live height it reads
// the shared feed only. Counting listeners catches duplicate subscriptions.
const listen = store.onFeed.bind(store);
let subscriptions = 0;
store.onFeed = fn => {
  const off = listen(fn);
  subscriptions++;
  return () => { subscriptions--; return off(); };
};
store.feed.push({kind:'mine',text:'Ore',playerId:'1-4',at:now-100,height:99,tone:'hint'});
const publicWatch = watchVoyageNetwork(pinned,v=>logs.push(v));
try {
  await import('../src/game/watch/pulse');
  await new Promise<void>(resolve=>setImmediate(resolve));
  for (let i=1; i<=4; i++) publicWatch.update({...pinned,readHeight:100+i});
  assert.equal(logs.at(-1)?.crew[0]?.title,'Ore mined');
  assert.equal(subscriptions,2,'one orbit feed and one shared Guild Watch');
  publicWatch.update({...pinned,guildId:''});
  assert.equal(subscriptions,1);
  assert.deepEqual(logs.at(-1)?.crew,[]);
} finally {
  publicWatch.close();
  store.onFeed = listen;
}
assert.equal(subscriptions,0);

// The raw stream can tell us who received a shot even after a fleet moved.
const onTx = live.onTx.bind(live);
let wire: ((tx:LiveTx)=>void) | undefined;
live.onTx = f=>{wire = f; return ()=>{wire = undefined; return true;};};
const independent = {...me,guildId:''};
let attacks=0;
const exchange = watchVoyageNetwork(independent,v=>logs.push(v),()=>attacks++);
try {
  const attack = {type:'EventAttack',data:{attackerPlayerId:'1-2',eventAttackShotDetail:[
    {targetPlayerId:'1-5'},{targetPlayerId:'1-1',targetStructId:'5-88',targetDestroyed:true},
  ]}};
  const volley = {hash,height:101,time:now,events:[{type:'EventAttack',data:null},attack]};
  store.feed.push(shot);
  wire?.({...volley,hash:hash.toLowerCase(),time:now-1800});
  wire?.(volley);
  exchange.update(independent);
  const shots = logs.at(-1)!.nearby.filter(s=>s.path.startsWith('/combat/'));
  assert.equal(shots.length,1,'one exchange despite public feed, live receipt and reconnect');
  assert.equal(shots[0].at,now-1800,'A repeated hash cannot renew the warning');
  assert.equal(attacks,1);
  assert.equal(shots[0].path,'/combat/'+hash+'/event/1');
  assert.match(shots[0].line,/destroyed 5-88/);
  assert.equal(shots[0].urgent,true);
  const loss = {type:'EventOreTheft',data:{victimPlayerId:'1-1',thiefPlayerId:'1-3',amount:'19'}};
  wire?.({hash:'DE'.repeat(32),height:86,time:now-62_000,events:[loss]});
  exchange.update(independent);
  const theft = logs.at(-1)!.nearby.find(s=>s.title === 'Ore stolen')!;
  assert.equal(theft.urgent,false,'an old receipt cannot become urgent on arrival');
  assert.equal(theft.playerId,'1-3');
  assert.match(theft.line,/19 ore/);
  assert.equal(theft.planetId,undefined,'a theft receipt identifies pilots but cannot place a planet');
  const target={targetPlayerId:'1-1',targetStructId:'5-88'};
  const burst={type:'EventAttack',data:{attackerPlayerId:'1-2',eventAttackShotDetail:[
    target,target,{...target,blocked:true,blockedByStructId:'5-44',blockerDestroyed:true},
  ]}};
  wire?.({hash:'FF'.repeat(32),height:103,time:now,events:[burst]});
  wire?.({hash:'FA'.repeat(32),height:102,time:now,events:[attack]});
  exchange.update(independent);
  assert.match(exchange.receipts[0].line,/destroyed 5-44 guarding 5-88/);
  assert.deepEqual(exchange.receipts.map(r=>r.height),[103,102,101,86]);
  assert.equal(logs.at(-1)!.nearby.filter(s=>s.id.startsWith('shot:')).length,3);
  for (let i=0;i<20;i++) wire?.({hash:String(i).padStart(64,'0'),height:104+i,time:now,events:[attack]});
  assert.equal(exchange.receipts.length,12);
  assert.equal(exchange.receipts[0].height,123);
  exchange.update({...independent,account:-1});
  assert.equal(exchange.receipts.length,0);
  assert.ok(logs.at(-1)!.nearby.every(r=>!r.id.startsWith('theft:') && !r.id.startsWith('shot:')));
} finally {
  exchange.close();
  live.onTx = onTx;
}
assert.equal(wire,undefined);
console.log('ok   Voyage contacts, public receipts, quiet rosters, account isolation and teardown');
