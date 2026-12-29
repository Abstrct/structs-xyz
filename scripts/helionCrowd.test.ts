/** Keep watch on the last two pilots in a crowded galaxy. Use --sample
 * for a local before/after timing. Only the scan counts gate the build. */
import assert from 'node:assert/strict';
import { store } from '../src/chain/store';
import { live } from '../src/chain/live';
import type { RawPlayer, RawFleet } from '../src/chain/lcd';
import type { PlayerState } from '../src/game/empire';
import { voyageNetwork } from '../src/game/voyageNetwork';
import { wallet } from '../src/wallet/wallet';

const total=16_000, here='0-5', elsewhere='0-3';
const pilot=(i:number,guildId=elsewhere)=>({
  id:'1-'+i,name:i===total?'Atlas':'Guest',guildId,planetId:'2-'+i,fleetId:'9-'+i,
} as RawPlayer);
const fleet=(i:number,planet=i)=>({
  id:'9-'+i,owner:'1-'+i,locationType:'planet',locationId:'2-'+planet,
  status:i===planet?'onStation':'away',
} as RawFleet);
const mine=pilot(total-1,here), last=pilot(total,here), testGuild=pilot(total-2,elsewhere);
const players=Array.from({length:total-2},(_,i)=>pilot(i+1)).concat(mine,last);
const fleets=Array.from({length:total},(_,i)=>fleet(i+1));
const now=Date.now();
const me={...mine,playerId:mine.id,account:-1,readAt:now,readHeight:2} as unknown as PlayerState;
Object.defineProperty(wallet,'active',{value:null});
live.lastBlockAt=now;
live.state='live';
const start=performance.now();
await store.hydrate({players,fleets,guilds:[]});
const feed=()=>voyageNetwork(me,[],[],now);
assert.equal(feed().memberCount,2);
assert.match(feed().crew[0]?.line,/Atlas’s fleet is at home/);
const warm=performance.now();
let scans=0;
for (const map of [store.players,store.fleets]) {
  const iterator=map.values.bind(map);
  Object.defineProperty(map,'values',{value:()=>{scans++;return iterator();}});
}
const began=performance.now();
for(let i=0;i<200;i++) {
  // A guild change on another world shouldn't require a second census.
  const other=pilot(i+1,'0-62');
  store.players.set(other.id,other);
  assert.equal(feed().crew[0]?.playerId,last.id);
}
const elapsed=performance.now()-began;
if (process.argv.includes('--sample')) console.log(JSON.stringify({
  total,reads:200,scans,hydrateMs:+(warm-start).toFixed(2),refreshMs:+elapsed.toFixed(2),
}));
else assert.equal(scans,0,'quiet crews should not scan the full galaxy');

// A replacement fleet row changes both sides of a visit. It must never
// appear twice, or inherit the pilot's previous guild membership.
const visitor=fleet(total-2,total);
store.fleets.set(visitor.id,visitor);
assert.equal(feed().crew[0]?.title,'Visitor at a guild home');
store.players.set(testGuild.id,pilot(total-2,here));
assert.equal(feed().crew[0]?.title,'Fleet away');
assert.equal(feed().memberCount,3);
store.players.set(testGuild.id,testGuild);
assert.equal(feed().crew[0]?.title,'Visitor at a guild home');
store.fleets.set(visitor.id,fleet(total-2));
assert.equal(feed().crew[0]?.title,'On station');
store.players.set(last.id,pilot(total,elsewhere));
assert.deepEqual(feed().crew,[]);
store.players.set(last.id,last);
store.fleets.set(last.fleetId,fleet(total,3));
assert.equal(feed().crew[0]?.title,'Fleet away');
store.fleets.delete(last.fleetId);
assert.deepEqual(feed().crew,[]);
store.players.delete(last.id);
assert.equal(feed().memberCount,1);
store.players.clear();
store.fleets.clear();
assert.deepEqual(feed().crew,[]);
assert.equal(feed().memberCount,0);
console.log('Crowded roster, changing guilds and visiting fleets passed.');
