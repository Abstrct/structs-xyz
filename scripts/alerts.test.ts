import assert from 'node:assert/strict';
import { empire, type PlayerState } from '../src/game/empire';
import { live, type LiveTx, type ChainTxEvent } from '../src/chain/live';

// Drive the actual subscriptions with offline receipts. No wallet, network or OS alerts.
const prefs = new Map([['structs.alerts', '1']]);
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (key: string) => prefs.get(key) ?? null,
  setItem: (key: string, value: string) => prefs.set(key, value),
} });
let desktop = 0, sounds = 0, path = '';
class Desktop { static permission = 'granted'; constructor() { desktop++; } }
Object.assign(globalThis, {
  window: Object.assign(new EventTarget(), { Notification: Desktop }), Notification: Desktop,
  document: Object.assign(new EventTarget(), { hidden: true }),
  location: { pathname: '/command', hash: '' },
  history: { pushState: (_a: unknown, _b: string, to: string) => { path = to; } },
});
const { startAlerts, setMuted } = await import('../src/game/alerts');
const { audio } = await import('../src/core/audio');
const { notices } = await import('../src/core/notices');
let receive!: (tx: LiveTx) => void, refresh!: () => void, height = 0;
audio.play = () => { sounds++; };
live.onTx = fn => { receive = fn; return () => true; };
empire.onChange = fn => { refresh = fn; fn(); return () => true; };
empire.commands = id => id === '1-1';
const pilot = { playerId: '1-1', name: 'Nova', planetId: '2-1', online: true } as PlayerState;
empire.players.set(pilot.playerId, pilot);
empire.players.set('1-2', { playerId: '1-2', planetId: '2-2' } as PlayerState);
startAlerts();
function emit(...events: ChainTxEvent[]) {
  const hash = (++height).toString(16).padStart(64, '0');
  receive({ hash, height, events, time: Date.now() });
  return hash;
}
const totals = () => [notices.rows.length, sounds, desktop];
const latest = () => notices.rows[0];
const attack = (targetPlayerId = '1-1', targetDestroyed = false, attackerPlayerId = '1-2') =>
  ({ type: 'EventAttack', data: { attackerPlayerId, eventAttackShotDetail: [{ targetPlayerId, targetDestroyed }] } });
const raid = (status: string | number) => ({ type: 'EventRaid', data: { eventRaidDetail: { planetId: '2-1', status } } });
const theft = (amount: string, victimPlayerId = '1-1') =>
  ({ type: 'EventOreTheft', data: { eventOreTheftDetail: { amount, victimPlayerId } } });
const fleet = { type: 'EventFleet', data: { fleet: { id: '9-2', owner: '1-2', locationId: '2-1', status: 'away' } } };

emit(attack('1-2'), attack('1-1', false, '1-1'), theft('12', '1-2'));
assert.deepEqual(totals(), [0, 0, 0], 'ignore unrelated and self-inflicted attacks');
emit(attack()); emit(attack());
assert.equal(latest().count, 2);
assert.deepEqual(totals(), [1, 1, 1]);
const hash = emit(attack(), attack('1-1', true));
assert.equal(latest().attack, '1-1:' + hash);
assert.match(latest().text, /2 incoming shots · 1 destroyed/);
latest().action?.run();
assert.equal(path, '/combat/' + hash + '/event/1');
emit(attack('1-1', true));
assert.deepEqual(totals(), [3, 3, 3], 'never suppress a new loss during a burst');
emit(theft('4'), fleet, raid('3'), theft('11', '1-2'), theft('2'), attack());
assert.equal(latest().attack, undefined, 'A separate raid or theft needs its warning even during combat');
assert.match(latest().text, /Raid lost · Nova · 6 ore taken/);
latest().action?.run();
assert.equal(path, '/planet/2-1');
assert.deepEqual(totals(), [4, 4, 4], 'one cue for a raid and its transfers');
setMuted('raid', true);
emit(raid('raidSuccessful'), theft('5'));
assert.match(latest().text, /^Ore stolen/);
setMuted('theft', true);
emit(raid('raidSuccessful'), theft('7'));
assert.deepEqual(totals(), [5, 5, 5]);
setMuted('raid', false);
emit(raid('raidSuccessful'), theft('8'));
assert.doesNotMatch(latest().text, /ore/);
for (const status of ['ongoing', 'attackerRetreated', 'demilitarized', 'attackerDefeated']) {
  emit(raid(status));
  assert.equal(latest().level, 'update');
}
assert.deepEqual(totals(), [10, 6, 6]);
emit(raid(6));
assert.equal(latest().level, 'urgent');
const beforePower=totals();
pilot.gridPending=true;
pilot.online=false;refresh();refresh();
assert.deepEqual(totals(),beforePower,'A new connection only invalidates an old power reading');
pilot.gridPending=false;
pilot.online=true;refresh();
assert.deepEqual(totals(),beforePower,'A healthy reading needs neither an outage nor a recovery alert');
pilot.gridPending=true;
pilot.online=false;refresh();
assert.deepEqual(totals(),beforePower);
pilot.gridPending=false;
notices.toggleQuiet();
pilot.online = false; refresh(); refresh();
assert.equal(latest().level, 'urgent');
assert.equal(latest().key, 'power:1-1');
latest().action?.run();
assert.equal(path, '/economy/power/1-1');
const outage=totals();
pilot.gridPending=true;
pilot.online=true;refresh();
assert.deepEqual(totals(),outage,'Keep the last confirmed outage until power actually returns');
pilot.gridPending=false;
pilot.online = true; refresh();
assert.equal(latest().level, 'update');
assert.equal(latest().key, 'power:1-1');
assert.equal(notices.rows.filter(n=>n.key==='power:1-1' && n.unread).length,2);
assert.deepEqual(totals(), [13, 7, 8], 'quiet silences sound independently of desktop preference');
notices.toggleQuiet();
prefs.delete('structs.alerts');
emit(fleet); emit(fleet);
assert.match(latest().text, /^Fleet in orbit/);
assert.deepEqual(totals(), [14, 8, 8]);
empire.ownerOf = id => id === '5-1' ? pilot : null;
const blocked = attack();
Object.assign(blocked.data.eventAttackShotDetail[0], { blockerDestroyed: true, blockedByStructId: '5-1' });
receive({ hash: '../not-a-replay', height: ++height, events: [blocked], time: Date.now() });
assert.match(latest().text, /1 destroyed/);
latest().action?.run();
assert.equal(path, '/command/1-1', 'a malformed hash cannot change destinations');
const {store}=await import('../src/chain/store');
pilot.planet={Planet:{name:'Sundown',id:pilot.planetId}} as PlayerState['planet'];
store.players.set('1-2',{id:'1-2',name:'Vela'} as import('../src/chain/lcd').RawPlayer);
const raidAt=(fleetId:string)=>({type:'EventRaid',data:{planetId:'2-1',status:'initiated',fleetId}});
emit(fleet,raidAt('9-2'));
assert.match(latest().text,/Vela’s fleet is over Sundown/);
emit(raidAt('9-8'),fleet);
assert.doesNotMatch(latest().text,/Vela|9-8/,'another fleet arriving in that block is not the raider');
setMuted('theft',false);
emit(raid('raidSuccessful'),theft('0'));
assert.match(latest().text,/Sundown · No ore taken/);
console.log('Defense incident grouping, severity, destinations and mute preferences passed.');
