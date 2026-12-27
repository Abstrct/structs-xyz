/* Run with node --import tsx scripts/watch-return.test.ts. No browser or network. */
import assert from 'node:assert/strict';
import { wallet } from '../src/wallet/wallet';
import { carriedPlan, leaveYard, returnToYard, takeFlightNotes, yardTrip } from '../src/game/watch/return';
import { BattleSession } from '../src/screens/battle/session';
import { Chain } from '../src/sim/chain';
import { chainSetup } from '../src/sim/fleets';
import { watchTrial, watchTrialFor } from '../src/sim/trials';

const location = { pathname: '/watch/maker/2-42', hash: '' };
const tab = new Map<string, string>();
let account: { address: string; playerId?: string } | null = null;
let state: Record<string, unknown> | null = null;
let blocked = false;
const history = {
  get state() { return state; },
  replaceState(next: Record<string, unknown>) { state = next; },
  pushState(_: unknown, __: unknown, path: string) { state = null; location.pathname = path; location.hash = ''; },
};
Object.defineProperties(globalThis, {
  window: { value: new EventTarget() }, location: { value: location }, history: { value: history },
  sessionStorage: { get() {
    if (blocked) throw Error('Blocked');
    return { getItem: (k: string) => tab.get(k) ?? null, setItem: (k: string, v: string) => tab.set(k, v),
      removeItem: (k: string) => tab.delete(k) };
  } },
});
Object.defineProperty(wallet, 'active', { get: () => account });
const info = { hull: 10, layer: 'air', via: 'flight', planet: '2-42', owner: '1-42',
  watts: 85, simulated: true, open: true } as const;
const launch = () => leaveYard('/sim/test', info);
const key = 'xyz.watch.trip.v1';
launch();
assert.equal(location.pathname, '/sim/test');
const entry = state;
assert.equal(yardTrip()?.planet, '2-42');
state = null;
assert.equal(yardTrip(), undefined, 'copied URL must not use a local return');
state = entry;

// Let the picket destroy our flagship. The debrief uses the starting
// formation on either outcome, including a defeat with no flight credit.
const flight = watchTrialFor(10, 'air');
const { setup } = chainSetup(flight.units, 'defeat', { player: 9, computer: 9 });
const session = new BattleSession(new Chain(setup), 'easy', 'defeat', 2000);
session.start();
for (let i = 0; i < 250 && !session.finished; i++) session.update(1000);
assert.equal(session.finished?.winner, 'cpu');
const back = watchTrial(flight.title!, flight.units)!;
const result = { winner: session.finished!.winner, turns: session.finished!.height - session.startHeight, attacks: 0, damage: 0 };
returnToYard(back.id, back.layer, result);
assert.equal(location.pathname, '/watch/maker/2-42');
assert.equal(yardTrip()?.watts, 85);
assert.deepEqual(yardTrip()?.result, result);
assert.equal(JSON.parse(tab.get(key)!).result, undefined);
const returned = { ...result, refit: { hull: 9, slot: 1, before: 2, after: 0,
  winner: 'you' as const, turns: 12, lostBefore: true, lostAfter: false, countersBefore: 0, countersAfter: 2 } };
launch();
returnToYard(back.id, back.layer, returned);
assert.deepEqual(yardTrip()?.result, returned);
assert.equal(JSON.parse(tab.get(key)!).result, undefined, 'refit outcome must stay in memory');
assert.equal(location.pathname, '/watch/maker/2-42', 'the practice swap never replaces a pinned design');
const ticket = yardTrip()!.token;
assert.equal(takeFlightNotes('scout', 'wrong ticket'), false);
const played = tab.get(key)!;
for (const edit of [{owner:'1-77'}, {planet:'2-77'}, {via:'depot'}, {at:Date.now()-15000}]) {
  tab.set(key, JSON.stringify({...JSON.parse(played),...edit}));
  assert.equal(yardTrip()?.result,undefined);
  assert.equal(takeFlightNotes('captain', ticket),false);
}
tab.set(key,played);
assert.equal(takeFlightNotes('captain', ticket),true);
assert.equal(location.pathname, '/watch/captain/2-42');
assert.equal(yardTrip()?.result,returned);
assert.deepEqual(Object.keys(history.state!), ['yard']);
launch();
assert.equal(yardTrip()?.result, undefined);
tab.set(key, JSON.stringify({ ...JSON.parse(tab.get(key)!), result: { ...returned, winner: 'you' } }));
assert.equal(yardTrip()?.result, undefined, 'a stored draft cannot award a result');
state = entry;
assert.equal(yardTrip(), undefined, 'old history must not borrow a more recent return');
launch();
returnToYard(10, 'space');
assert.equal(location.pathname, '/watch/maker/space-10');
assert.equal(yardTrip(), undefined);
launch();
returnToYard(10);
assert.equal(location.pathname, '/watch/maker/free', 'a flight cannot stand in for a depot');
leaveYard('/economy/depot/hull-10', { ...info, via: 'depot' });
returnToYard(10);
assert.equal(location.pathname, '/watch/maker/2-42');
assert.equal(yardTrip()?.open, true);
leaveYard('/economy/depot/12-5-hull-10', { ...info, via: 'depot', depot: '12-5' });
returnToYard(10);
assert.equal(location.pathname, '/watch/maker/2-42');
assert.equal(yardTrip()?.depot, '12-5');
const listing = JSON.parse(tab.get(key)!);
for (const depot of ['12-0', '12-05', '0-5', '12-18446744073709551616', '12-5/hull-10', ['12-5']]) {
  tab.set(key, JSON.stringify({ ...listing, depot }));
  assert.equal(yardTrip(), undefined, 'invalid depot in return ticket');
}
tab.set(key, JSON.stringify({ ...listing, via: 'flight' }));
assert.equal(yardTrip(), undefined, 'a flight cannot carry a depot ticket');

for (const tamper of [{ at: Date.now() - 20 * 60_000 }, { at: Date.now() + 60000 }, { scope: 'other network' },
  { planet: '2-42/../../ops' }, { owner: '0-1' }, { layer: 'land' }, { hull: 14 }, { watts: 144 },
  { watts: 151 }, { watts: '80' }, { simulated: 1 }, { open: 'true' }, { via: 'trade' }]) {
  launch();
  tab.set(key, JSON.stringify({ ...JSON.parse(tab.get(key)!), ...tamper }));
  assert.equal(yardTrip(), undefined, JSON.stringify(tamper));
}
launch();
tab.set(key, '{');
assert.equal(yardTrip(), undefined);
launch();
account = { address: 'A', playerId: '1-12' };
assert.equal(yardTrip(), undefined);
launch();
account.address = 'B';
assert.equal(yardTrip(), undefined);
launch();
account.playerId = '1-13';
assert.equal(yardTrip(), undefined);
blocked = true;
launch();
returnToYard(10, 'air');
assert.equal(location.pathname, '/watch/maker/2-42');
assert.equal(yardTrip()?.watts, 85);
const plan = { planet: '2-42', hull: 5, block: 159, planBlock: 111, matched: false, key: 'test signature' };
let available = true;
const pack = () => leaveYard('/sim/flight', info, () => available ? plan : undefined);
const check = () => carriedPlan(10, 'air');
pack();
assert.deepEqual(check(), plan, 'memory fallback when storage is blocked');
assert.equal(carriedPlan(5,'air'),undefined);
assert.equal(carriedPlan(10,'space'),undefined);
available = false;
assert.equal(check(),undefined);
available = true;
launch();
assert.equal(check(),undefined,'ordinary flight cleared the previous plan');
blocked = false;
pack();
assert.deepEqual(check(),plan);
assert.ok(!tab.get(key)?.includes(plan.key) && !JSON.stringify(state)?.includes(plan.key));
const packedEntry = state;
state = null;
assert.equal(check(),undefined,'URL opened outside the yard');
state = packedEntry;
const trip = tab.get(key)!;
for (const change of [{ planet:'2-45' }, { owner:'1-43' }, { at:Date.now()-1200000 }, { via:'depot' }, { hull:5 }]) {
  tab.set(key, JSON.stringify({...JSON.parse(trip),...change}));
  assert.equal(check(),undefined);
}
tab.set(key,trip);
assert.deepEqual(check(), plan);
account.address = 'C';
assert.equal(check(),undefined,'changed wallet');
leaveYard('/economy/depot/hull-10', { ...info, via:'depot' }, () => plan);
assert.equal(check(),undefined);
console.log('Watch design returns passed for defeat, cold links, wrong destination, corrupted data, expiry, owner scope and blocked storage.');
