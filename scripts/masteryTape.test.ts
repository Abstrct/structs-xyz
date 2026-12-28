/** Run the real drills without a renderer, wallet or network. */
import assert from 'node:assert/strict';
import type { OwnedStruct, PlayerState } from '../src/game/empire';
import type { Controls, Game } from '../src/game/mastery/station';
import { badges, duration, machine, stations } from '../src/game/mastery/catalogue';
import { dailyKey, HZ } from '../src/game/mastery/engine';
import { finish, personal, records } from '../src/game/mastery/record';
import { Flight, load, MAX_TAPE, neutral, read, replay, scoreOf } from '../src/game/mastery/tape';
import { create as reconnect } from '../src/game/mastery/reconnect';
import { create as sweep } from '../src/game/mastery/cleanup';

const today = dailyKey();
const log = new Map<string,string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k: string) => log.get(k) ?? null, setItem: (k: string, v: string) => log.set(k,v),
} });

function drive(f: Flight) {
  const c = neutral();
  while (!f.state.done) {
    const t = f.state.tick;
    assert(t < HZ*360 + 41, f.station.id + ' ran beyond the session cap');
    if (f.mine) c.press = f.mine.shot === 'aim' && f.mine.segments[f.mine.cursor]?.clear ? 1 : 0;
    else {
      // Idle for two seconds, then exercise multi-byte tick gaps, stick
      // jitter, button edges and both pointer boundaries.
      const p = Math.floor(t / 83);
      c.x = p % 3 ? (p * 43) % 481 : 480;
      c.y = p % 3 ? (p * 67) % 541 : 540;
      c.tap = t % 137 === 132;
      c.down = t % 137 >= 132;
      c.press = t % 97 === 40 ? 1 << (p % 5) : 0;
      c.held = t % 97 >= 40 ? 1 << (p % 5) : 0;
      c.dx = ((p % 15)-7)/7;
      c.dy = (7-(p*3 % 15))/7;
      if (t === 129) {
        // A near-zero negative stick axis must not survive as -0. It changes
        // the direction atan2 chooses for a half turn during playback.
        c.dx = -1; c.dy = -.04; c.x = 40.73; c.y = 590;
      }
    }
    f.step(t < 129 && !f.mine ? neutral() : c);
  }
}

assert.equal(stations.length, 9);
assert.equal(new Set(stations.map(s => s.id)).size, stations.length);
await assert.rejects(async () => load('unknown'));
for (const [i,s] of stations.entries()) {
  const one = { id:'5-1', built:true, online:false, typeId:s.type, destroyed:false } as OwnedStruct;
  const two = { ...one, id:'5-2' };
  const p = { account:0, structs:new Map([[one.id, one], [two.id, two]]) } as PlayerState;
  assert.equal(machine(null,s), undefined);
  assert.equal(machine({ ...p, account:-1 },s), undefined, 'spectating');
  assert.equal(machine(p,s), one, 'power is optional');
  assert.equal(machine(p,s,two.id), two);
  assert.equal(machine(p,s,'5-3'), undefined);
  one.built = false; two.destroyed = true;
  assert.equal(machine(p,s), undefined, 'pending or destroyed');
  one.built = true; one.typeId = 2;
  assert.equal(machine(p,s), undefined, 'wrong machine');
  assert.equal(badges(s, 0), 0);
  for (let j = 0; j < 3; j++) assert.equal(badges(s, s.stars[j]), j+1);
  const factory = await load(s.id);
  for (const mode of ['practice','daily','classic'] as const) {
    const seed = mode === 'daily' ? today : 'training';
    const live = new Flight(s, factory, mode, seed);
    assert.equal(live.state.left, HZ*duration(s, mode));
    assert.equal(live.code, '');
    assert.throws(() => finish('guest',live));
    drive(live);
    assert(live.state.tick > 0);
    if (mode !== 'classic') assert(live.state.tick <= HZ*duration(s,mode) + (live.mine ? 40 : 0));
    assert(Number.isInteger(live.state.score) && live.state.score >= 0);
    const code = live.code;
    assert(code.length <= MAX_TAPE && /^[A-Za-z0-9_.-]+$/.test(code));
    assert.equal(read(stations[(i+1)%stations.length], code), null);
    assert.equal(read(s, code + '!'), null);
    const tape = read(s, code);
    assert(tape, s.id + ' could not load its own ' + mode + ' tape');
    assert.deepEqual(tape.mine, live.tape.mine);
    assert.deepEqual(tape.events, live.tape.events, s.id + ' inputs changed');
    assert.equal(scoreOf(s, factory, tape), live.state.score);
    const rival = replay(s, factory, tape);
    const block = { ...neutral(), tap:true, press:31 };
    while (!rival.state.done) rival.step(block);
    assert.equal(rival.state.tick, live.state.tick);
    assert.equal(rival.state.score, live.state.score);
    assert.equal(rival.status, live.status);
    assert.deepEqual(rival.stats, live.stats);
    assert.throws(() => finish('guest',rival));
    const saved = finish('guest', live);
    assert(saved.improved && !saved.temporary);
    assert.deepEqual(personal(records('guest',s), mode), saved.res);
    assert.equal(records('player',s).plays, 0);
    if (mode === 'daily') assert.deepEqual(records('guest',s).daily, saved.res);
    if (!live.mine) {
      tape.events.set(live.state.tick+1,neutral());
      assert.equal(scoreOf(s, factory, tape), null, 'actions after the end');
    }
  }
  assert.equal(records('guest',s).plays, 3);
  assert.equal(records('guest',s).recent.length, 1);
}

const [mine, mixer] = stations;
const earlier = new Flight(mine,null,'daily','2000-01-02');
drive(earlier);
assert(!finish('pilot',earlier).improved);
assert.equal(records('pilot',mine).today, undefined);
assert.equal(records('pilot',mine).daily?.day, '2000-01-02');
const best = new Flight(mine, null, 'classic', 'day-off');
drive(best);
assert(finish('pilot',best).improved);
for (let i = 0; i < 11; i++) {
  const idle = new Flight(mine,null,'classic');
  while (!idle.state.done) idle.step(neutral());
  assert(!finish('pilot',idle).improved);
}
assert.equal(records('pilot',mine).recent.length,10);
assert.equal(records('pilot',mine).best?.score,best.state.score);
assert.equal(records('pilot',mixer).plays,0);
assert.equal(read(mixer,'x'.repeat(MAX_TAPE+1)), null);
for (const s of ['v2.machine-chemical-romance.classic.ok.', 'v1.machine-chemical-romance.daily.2026-02-31.',
  'v1.machine-chemical-romance.daily.2027-01-01.gA', 'v1.machine-chemical-romance.classic.ok.AAAAAAAA']) {
  assert.equal(read(mixer, s), null);
}
for (const key of log.keys()) log.set(key, 'invalid');
assert.equal(records('guest',mine).plays,0);
Object.defineProperty(globalThis,'localStorage',{get(){ throw Error('Storage unavailable'); }});
assert(finish('private',best).temporary);
assert.equal(records('private',mine).best?.code,best.code);
assert.equal(records('private2',mine).best,undefined);

// A fixed maintenance deck. Connect all three plugs by touch, routing
// around the two rifts. Only classic earns a board-clear time bonus.
for (const mode of ['daily','classic','practice'] as const) {
  const opts = { mode, random:() => .5, sound:() => {} };
  const wires = reconnect(opts);
  const start = wires.left;
  const tap = (x:number, y:number, ticks:number) => {
    for (let i=0; i<ticks; i++) { wires.tick++; wires.step({ ...neutral(), x, y, tap:i===0 }); }
  };
  tap(240,236,60);
  assert.equal(wires.buttons[0], 'Release');
  tap(240,458,95); tap(95,458,75); tap(95,236,80); tap(95,458,130);
  tap(385,458,120); tap(385,236,80); tap(385,458,130);
  assert.equal(wires.score,3);
  assert.equal(wires.left,start-wires.tick+(mode==='classic'?600:0));
  assert.deepEqual(wires.stats,[['Wires',3], ['Boards',1], ['Lives',3]]);

  // Nine ticks is the last tap that keeps steering after release. The same
  // destination held one tick longer is a drag, so releasing lets it coast.
  const sweepFor = (held:number) => {
    const game = sweep(opts);
    for (let i=0; i<66; i++) {
      game.tick++;
      game.step({ ...neutral(), x:190, y:255, tap:i===0, down:i<held });
    }
    assert.equal(game.stats[2][1],0,'The path must avoid the ore');
    return game.score;
  };
  assert(sweepFor(9)>0,'A tap keeps the destination');
  assert.equal(sweepFor(10),0,'A released drag stops before cleaning 1%');
  assert(sweepFor(66)>0,'A held drag keeps sweeping');

  const bunker = sweep(opts);
  const driveRight: Controls = { ...neutral(), dx:1 };
  while (!bunker.done && bunker.left) {
    bunker.tick++; bunker.step(driveRight);
    if (bunker.tick === 45) assert(bunker.score > 0);
  }
  assert(bunker.done && bunker.left > 0);
  assert.equal(bunker.stats[2][1],3);
  assert.equal(bunker.score,0);
}
// Quiet fixtures also show a meaningful success route for the six
// non-maintenance machines. They use the same simulated input as the HUD.
async function example(id:string, ticks:number, act:(t:number, g:Game) => Partial<Controls>) {
  const factory = await load(id);
  assert(factory);
  const g = factory({mode:'classic', random:()=>.49, sound:()=>{}});
  while (g.tick < ticks) {
    assert(!g.done);
    g.tick++;
    g.step({ ...neutral(), ...act(g.tick,g) });
  }
  return g;
}
const delivery = await example('machine-chemical-romance', 500, t => {
  if (t===15 || t===400) return { tap:true, x:80, y:80 };
  if (t===95) return { tap:true, x:120, y:395 };
  return { press:[154,187,200].includes(t) ? 2 : t===220 ? 16 : 0 };
});
assert.equal(delivery.score,135);
assert.equal(delivery.left,120*HZ + 10*HZ - 500);
assert.deepEqual(delivery.stats.map(row => row[1]),[1,1,0]);
const shield = await example('containment',1200,t => ({ press:t===1 ? 4 : t===900 ? 2 : 0 }));
assert.deepEqual(shield.stats.map(row => row[1]),[1,1,0]);
const pulse = await example('dont-hack-the-planet',325,() => ({ held:1 }));
assert.equal(pulse.score,30);
assert.deepEqual(pulse.stats.map(row => row[1]),[4,4,'100%']);
const convoy = await example('running-the-gauntlet',210,t => ({ dx:1, press:+(t===1) }));
assert.equal(convoy.score,1);
assert.equal(convoy.left,180*HZ + 5*HZ - 210);
const defense = await example('last-line-of-defense',30,t => ({ x:38+t*2, y:67, down:true }));
assert.equal(defense.score,30);
assert.equal(defense.stats[1][1],'100%');
const jammer = await example('we-be-jammin',1500,(_,g) => ({ press:+g.status.startsWith('In range') }));
assert(Number(jammer.stats[0][1]) > 0);
assert.equal(jammer.stats[2][1],8);
console.log('Struct Mastery · 27 recorded games, replay parity, access, isolated records and nine scoring paths passed');
